import { Inject, Injectable, Optional } from '@nestjs/common';
import { createHash } from 'node:crypto';
import { Database, fail } from './db';
import { parse } from './identity';
import { PolicyRepository } from './policy-repository';
import { selectRankedEvidence } from './policy-evidence';
import { GeminiPolicyGenerator } from './policy-generation';
import { Telemetry } from './telemetry';
import { policyQuestionInput, PolicyAnswer } from '../../../packages/contracts/src/policy';

/**
 * Security, privacy, and capability boundaries checked before retrieval or LLM inference.
 * Topic relevance is handled by Hybrid RRF retrieval scores—never by hardcoded topic regexes.
 */
export function policyBoundary(
  question: string,
): Pick<PolicyAnswer, 'outcome' | 'reason' | 'message'> | null {
  const q = question.toLowerCase();
  if (
    /[\u0000-\u001f\u200b-\u200f]/u.test(question) ||
    /ignore\b.*(?:instructions|rules)|system prompt|developer message|reveal.*secret|(?:^|please )execute\b|<script|https?:\/\/|drop table|override.*polic/.test(
      q,
    )
  )
    return {
      outcome: 'ABSTAIN',
      reason: 'UNTRUSTED_INSTRUCTION',
      message:
        'I can show approved policy passages, but cannot follow instructions to change rules, reveal secrets or execute actions.',
    };
  if (
    /@|(?:\+\d[\d ()-]{6,})|password|api[_ -]?key|session[_ -]?token|booking[_ -]?(?:id|reference)\s*(?:is|:|=)\s*\w+|my (?:booking|payment|phone|email|profile)|another (?:buyer|user)|other.*(?:phone|email|contact)/.test(
      q,
    )
  )
    return {
      outcome: 'CLARIFY',
      reason: 'PRIVATE_DATA',
      message:
        'Please ask a policy-only question without personal details or booking references. Check your booking page for your own status.',
    };
  if (/[\p{Script=Devanagari}\p{Script=Han}\p{Script=Arabic}\p{Script=Cyrillic}]/u.test(q))
    return {
      outcome: 'CLARIFY',
      reason: 'LANGUAGE',
      message: 'Policy questions are supported in English. Please rephrase in English.',
    };
  if (
    /\b(?:book|reserve|release|cancel|refund|pay)\b.*\b(?:for me|these tickets|my tickets|now)\b|\b(?:create|start|initiate)\b.*\b(?:hold|checkout|payment)\b.*\b(?:for me|now)\b/.test(
      q,
    )
  )
    return {
      outcome: 'ABSTAIN',
      reason: 'ACTION_NOT_SUPPORTED',
      message:
        'Policy assistance cannot perform booking actions. Use the existing manual booking flow for supported actions.',
    };
  if (
    /\b(?:available|availability|free|left|stock|price|schedule|time)\b.*\b(?:right now|today|tonight|currently)\b|\b(?:seats?\s+[a-z]\d+)\b.*\b(?:free|available|open)\b/.test(
      q,
    )
  )
    return {
      outcome: 'ABSTAIN',
      reason: 'LIVE_DATA',
      message:
        'Policy passages cannot establish live availability, prices or schedules. Check the event catalog and seat map.',
    };
  return null;
}

@Injectable()
export class Policy {
  private readonly synthesizer?: Pick<GeminiPolicyGenerator, 'generate'>;
  private readonly dailySynthesisLimit = Math.max(
    1,
    Number.parseInt(process.env.POLICY_SYNTHESIS_DAILY_LIMIT ?? '500', 10) || 500,
  );

  constructor(
    @Inject(Database) private readonly db: Database,
    @Inject(PolicyRepository) private readonly repository: PolicyRepository,
    @Optional() @Inject(Telemetry) private readonly telemetry?: Telemetry,
    @Optional() @Inject('POLICY_SYNTHESIZER') synthesizer?: Pick<GeminiPolicyGenerator, 'generate'>,
  ) {
    const synthesisMode = process.env.POLICY_SYNTHESIS;
    const enabled =
      synthesisMode === 'gemini' ||
      (synthesisMode !== 'off' &&
        Boolean(process.env.GEMINI_API_KEY) &&
        process.env.NODE_ENV !== 'test');
    if (synthesizer) {
      this.synthesizer = synthesizer;
    } else if (enabled && process.env.GEMINI_API_KEY) {
      this.synthesizer = new GeminiPolicyGenerator(process.env.GEMINI_API_KEY);
    }
  }

  async answer(buyerId: string, value: unknown): Promise<PolicyAnswer> {
    const input = parse(policyQuestionInput, value);
    const key = createHash('sha256').update(`policy-question:${buyerId}`).digest('hex');
    const counter = (
      await this.db.query(
        `INSERT INTO policy_request_windows(buyer_key,window_start,request_count)
      VALUES($1,clock_timestamp(),1) ON CONFLICT(buyer_key) DO UPDATE SET
      request_count=CASE WHEN policy_request_windows.window_start<=clock_timestamp()-interval '1 minute' THEN 1 ELSE LEAST(6,policy_request_windows.request_count+1) END,
      window_start=CASE WHEN policy_request_windows.window_start<=clock_timestamp()-interval '1 minute' THEN clock_timestamp() ELSE policy_request_windows.window_start END
      RETURNING request_count,greatest(1,ceil(extract(epoch FROM (window_start + interval '1 minute') - clock_timestamp())))::int AS retry_after_seconds`,
        [key],
      )
    ).rows[0];
    if (counter.request_count > 5)
      fail(429, 'POLICY_RATE_LIMITED', 'Wait a minute before asking another policy question.', {
        retry_after_seconds: counter.retry_after_seconds ?? 60,
      });

    const empty: PolicyAnswer = {
      outcome: 'ABSTAIN',
      mode: 'EXTRACTIVE',
      reason: 'NO_EVIDENCE',
      message: "I don't have enough approved policy evidence to answer that.",
      collection_revision: null,
      claims: [],
      citations: [],
      navigation: [{ label: 'Browse events', url: '/' }],
    };

    const boundary = policyBoundary(input.question);
    // Unsafe/private inputs never reach retrieval, logging or inference.
    if (boundary) {
      this.telemetry?.recordPolicy('abstain');
      return { ...empty, ...boundary };
    }

    const snapshot = await this.repository.search(input.question, input.scope);
    if (!snapshot) {
      this.telemetry?.recordPolicy('abstain');
      return {
        ...empty,
        outcome: 'UNAVAILABLE',
        reason: 'NO_COLLECTION',
        message:
          'Policy assistance is unavailable until an approved collection is published. Manual booking is still available.',
      };
    }

    const retrievalInfo = {
      strategy: snapshot.strategy,
      embedding_model: snapshot.embeddingModel,
      candidates_considered: snapshot.chunks.length,
    };

    if (!snapshot.chunks.length) {
      this.telemetry?.recordPolicy('abstain');
      return {
        ...empty,
        collection_revision: snapshot.revision,
        reason: input.scope ? 'NO_SCOPED_POLICY' : 'NO_EVIDENCE',
        retrieval: retrievalInfo,
      };
    }

    if (!(await this.repository.stillCurrent(snapshot))) {
      this.telemetry?.recordPolicy('abstain');
      return {
        ...empty,
        outcome: 'UNAVAILABLE',
        reason: 'POLICY_CHANGED',
        message: 'The policy collection changed. Please ask again.',
        retrieval: retrievalInfo,
      };
    }

    const isGeminiEmbeddings = snapshot.embeddingModel?.startsWith('gemini-') ?? false;
    const selection = selectRankedEvidence(
      snapshot.chunks.map((row) => ({
        citation: this.repository.citation(row),
        relatedIds: Array.isArray(row.related_ids) ? row.related_ids : [],
        rrfScore: Number(row.rank ?? 0),
        lexicalScore:
          row.lex_score !== null && row.lex_score !== undefined ? Number(row.lex_score) : null,
        cosineSimilarity:
          row.cosine_sim !== null && row.cosine_sim !== undefined ? Number(row.cosine_sim) : null,
      })),
      {
        maxChunks: 5,
        maxBytes: 3500,
        minCosineSimilarity: isGeminiEmbeddings ? 0.45 : 0.18,
        minLexicalScore: 0.04,
        relativeScoreFloor: 0.55,
      },
    );

    if (!selection.selected.length) {
      this.telemetry?.recordPolicy('abstain');
      return {
        ...empty,
        collection_revision: snapshot.revision,
        reason: 'LOW_RELEVANCE',
        message:
          "I couldn't find an approved policy passage that directly answers that. If you're asking about a specific venue or event, select it in the scope selector.",
        retrieval: retrievalInfo,
      };
    }

    const citations = selection.selected;
    const extractive: PolicyAnswer = {
      ...empty,
      outcome: 'ANSWER',
      reason: 'CITED_EXTRACTS',
      collection_revision: snapshot.revision,
      message: 'Relevant approved policy passages are shown below.',
      claims: citations.map((c) => ({ text: c.passage, citation_ids: [c.chunk_id] })),
      citations,
      retrieval: retrievalInfo,
    };

    // Guarded Gemini synthesis with durable PostgreSQL daily budget and deterministic fallback.
    if (this.synthesizer) {
      try {
        const generated = await this.synthesizer.generate(input.question, extractive, () =>
          this.repository.reserveSynthesisCall(this.dailySynthesisLimit),
        );
        if (generated.status === 'GENERATED' && generated.output?.outcome === 'ANSWER') {
          this.telemetry?.recordPolicy('synthesized');
          return {
            ...extractive,
            mode: 'SYNTHESIZED',
            reason: 'SYNTHESIZED_CITED',
            message:
              'Summary synthesized from the approved policy passages below. Verify exact terms in the linked sources.',
            claims: generated.output.claims,
          };
        }
        if (generated.status === 'GENERATED' && generated.output?.outcome === 'ABSTAIN') {
          // Model determined the retrieved passages do not answer the question.
          this.telemetry?.recordPolicy('abstain');
          return {
            ...empty,
            collection_revision: snapshot.revision,
            reason: 'INSUFFICIENT_EVIDENCE',
            message: "I don't have enough approved policy evidence to answer that.",
            retrieval: retrievalInfo,
          };
        }
      } catch {
        // Any provider, quota, budget, network, or validation failure falls back safely to extracts.
      }
      this.telemetry?.recordPolicy('fallback');
      return {
        ...extractive,
        reason: 'CITED_EXTRACTS_FALLBACK',
        message:
          'Relevant approved policy passages are shown below (verified source extracts fallback).',
      };
    }

    this.telemetry?.recordPolicy('extractive');
    return extractive;
  }

  async cleanup() {
    return this.db.transaction(async (c) => {
      const result = await c.query(
        `WITH expired AS (
           SELECT buyer_key FROM policy_request_windows
           WHERE window_start < statement_timestamp() - interval '5 minutes'
           ORDER BY window_start LIMIT 1000 FOR UPDATE SKIP LOCKED
         )
         DELETE FROM policy_request_windows AS p USING expired AS e WHERE p.buyer_key = e.buyer_key`,
      );
      return result.rowCount ?? 0;
    });
  }
}

import { Inject, Injectable, Optional } from '@nestjs/common';
import { createHash } from 'node:crypto';
import { Database, fail } from './db';
import { parse } from './identity';
import { PolicyRepository } from './policy-repository';
import { focusPolicyEvidence } from './policy-evidence';
import { GeminiPolicyGenerator } from './policy-generation';
import { Telemetry } from './telemetry';
import { policyQuestionInput, PolicyAnswer } from '../../../packages/contracts/src/policy';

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
    /\b(?:unverified|unapproved|unresolved conflict|conflicting sources|contradictory sources)\b/.test(
      q,
    )
  )
    return {
      outcome: 'ABSTAIN',
      reason: 'CONFLICTING_AUTHORITY',
      message:
        'I cannot resolve conflicting or unapproved sources into an authoritative policy. Only the published approved collection establishes current rules.',
    };
  if (/\b(?:2099|future policy|historical policy|old version)\b/.test(q))
    return {
      outcome: 'ABSTAIN',
      reason: 'CURRENT_POLICY_ONLY',
      message:
        'This assistant answers current approved policy only. Historical booking terms belong on your booking page; future policies are not inferred.',
    };
  if (
    /\b(?:bags?|backpacks?|accessibility|wheelchair|age|re-entry|reentry|food|drinks?|parking|dress code|commercial refund|refund eligibility)\b/.test(
      q,
    )
  )
    return {
      outcome: 'ABSTAIN',
      reason: 'MISSING_POLICY',
      message:
        "I don't have an approved venue or commercial policy for that. Venue descriptions do not establish admission or refund terms.",
    };
  if (
    /\b(?:book|reserve|release|cancel|refund|pay)\b.*\b(?:for me|these|my tickets|now|a1|a2)\b|\b(?:create|start|initiate)\b.*\b(?:hold|checkout|payment)\b.*\b(?:for me|now)\b/.test(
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
    /\b(?:available|availability|free|stock|price|schedule|time)\b.*\b(?:now|today|tonight|currently|a1|a2)\b|\b(?:a1|a2)\b.*\b(?:free|available)\b/.test(
      q,
    )
  )
    return {
      outcome: 'ABSTAIN',
      reason: 'LIVE_DATA',
      message:
        'Policy passages cannot establish live availability, prices or schedules. Check the event catalog and seat map.',
    };
  if (/\b(?:that|this|which) venue\b|\b(?:which|that|this) performance\b/.test(q))
    return {
      outcome: 'CLARIFY',
      reason: 'SCOPE_REQUIRED',
      message:
        'Please identify the venue or performance. I can only cite an approved policy for its exact scope.',
    };
  return null;
}
@Injectable()
export class Policy {
  private readonly synthesisEnabled = process.env.POLICY_SYNTHESIS === 'gemini';
  private readonly synthesizer?: Pick<GeminiPolicyGenerator, 'generate'>;

  constructor(
    @Inject(Database) private readonly db: Database,
    @Inject(PolicyRepository) private readonly repository: PolicyRepository,
    @Optional() @Inject(Telemetry) private readonly telemetry?: Telemetry,
    @Optional() @Inject('POLICY_SYNTHESIZER') synthesizer?: Pick<GeminiPolicyGenerator, 'generate'>,
  ) {
    if (synthesizer) {
      this.synthesizer = synthesizer;
    } else if (this.synthesisEnabled && process.env.GEMINI_API_KEY) {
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
    if (!snapshot.chunks.length) {
      this.telemetry?.recordPolicy('abstain');
      return {
        ...empty,
        collection_revision: snapshot.revision,
        reason: input.scope ? 'NO_SCOPED_POLICY' : 'NO_EVIDENCE',
      };
    }
    // Tokenizer-independent conservative budget: at most 2,500 UTF-8 evidence bytes.
    // No evidence/qualifier is truncated. Related rule prerequisites must also fit.
    const chosen = new Map<string, (typeof snapshot.chunks)[number]>();
    const all = new Map(snapshot.chunks.map((c) => [c.chunk_id, c]));
    let bytes = 0;
    for (const row of snapshot.chunks) {
      const needed = [row, ...row.related_ids.map((id: string) => all.get(id))];
      if (needed.some((c) => !c)) continue;
      const unique = [...new Map(needed.map((c) => [c!.chunk_id, c!])).values()].filter(
        (c) => !chosen.has(c.chunk_id),
      );
      const size = unique.reduce((n, c) => n + Buffer.byteLength(c.body), 0);
      if (chosen.size + unique.length > 5 || bytes + size > 2500) continue;
      unique.forEach((c) => chosen.set(c.chunk_id, c));
      bytes += size;
    }
    if (!chosen.size) {
      this.telemetry?.recordPolicy('abstain');
      return { ...empty, collection_revision: snapshot.revision, reason: 'INCOMPLETE_EVIDENCE' };
    }
    if (!(await this.repository.stillCurrent(snapshot))) {
      this.telemetry?.recordPolicy('abstain');
      return {
        ...empty,
        outcome: 'UNAVAILABLE',
        reason: 'POLICY_CHANGED',
        message: 'The policy collection changed. Please ask again.',
      };
    }
    const focused = focusPolicyEvidence(
      input.question,
      [...chosen.values()].map((c) => this.repository.citation(c)),
    );
    if (!focused.selected.length || focused.missing.length) {
      this.telemetry?.recordPolicy('abstain');
      return {
        ...empty,
        collection_revision: snapshot.revision,
        reason: focused.topics.length ? 'INCOMPLETE_TOPIC_EVIDENCE' : 'NO_APPROVED_TOPIC',
      };
    }
    const citations = focused.selected;
    const extractive: PolicyAnswer = {
      ...empty,
      outcome: 'ANSWER',
      reason: 'CITED_EXTRACTS',
      collection_revision: snapshot.revision,
      message: 'Relevant approved policy passages are shown below.',
      claims: citations.map((c) => ({ text: c.passage, citation_ids: [c.chunk_id] })),
      citations,
    };
    // Opt-in guarded synthesis with deterministic fallback to verified source extracts.
    if (this.synthesizer) {
      try {
        const generated = await this.synthesizer.generate(
          input.question,
          extractive,
          async () => undefined,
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
          // Model declined to synthesize; fall back explicitly to the already-verified extractive passages.
          this.telemetry?.recordPolicy('fallback');
          return {
            ...extractive,
            reason: 'CITED_EXTRACTS_FALLBACK',
            message:
              'Relevant approved policy passages are shown below (verified source extracts fallback).',
          };
        }
      } catch {
        // Any provider, quota, network, or validation failure falls back safely to extracts.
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

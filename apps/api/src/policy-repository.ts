import { Inject, Injectable, Optional } from '@nestjs/common';
import { Database, Client, fail, Row } from './db';
import {
  canonical,
  sha256,
  validateCollection,
  PolicyCollection,
  collectionSchema,
} from './policy-artifacts';
import {
  contextualEmbeddingText,
  createPolicyEmbedder,
  toPgVector,
  type PolicyEmbedder,
} from './policy-embeddings';
import {
  POLICY_SLUG_PATTERN,
  type PolicyCitation,
  type PolicyQuestion,
  type PolicyScopeOption,
} from '../../../packages/contracts/src/policy';

export type RetrievalMode = 'hybrid' | 'lexical' | 'vector';

export interface PolicySearchOptions {
  mode?: RetrievalMode;
  limit?: number;
  minCosineSimilarity?: number;
}

export interface PolicySnapshot {
  revision: string;
  generation: number;
  at: Date;
  strategy: 'hybrid-rrf' | 'lexical' | 'vector';
  embeddingModel: string | null;
  chunks: Row[];
}

@Injectable()
export class PolicyRepository {
  private readonly embedder: PolicyEmbedder;

  constructor(
    @Inject(Database) private readonly db: Database,
    @Optional() @Inject('POLICY_EMBEDDER') embedder?: PolicyEmbedder,
  ) {
    this.embedder = embedder ?? createPolicyEmbedder();
  }

  get embeddingModelId(): string {
    return this.embedder.modelId;
  }

  async publish(collection: PolicyCollection) {
    validateCollection(collection);
    const hash = sha256(canonical(collection));

    // Check existing revision before invoking external embedding providers on idempotent republishes.
    const existing = (
      await this.db.query('SELECT content_hash FROM policy_collections WHERE revision=$1', [
        collection.revision,
      ])
    ).rows[0];
    if (existing && existing.content_hash !== hash) throw new Error('POLICY_REVISION_IMMUTABLE');

    // Pre-compute dense embeddings outside the PostgreSQL transaction so external
    // provider latency never holds database locks open.
    const embeddings = new Map<string, string>();
    if (!existing) {
      const pending: { id: string; text: string }[] = [];
      for (const d of collection.documents) {
        const scopeLabel = d.scope.kind === 'GLOBAL' ? 'GLOBAL' : `${d.scope.kind}:${d.title}`;
        for (const chunk of d.chunks) {
          pending.push({
            id: chunk.id,
            text: contextualEmbeddingText({
              scopeLabel,
              title: d.title,
              heading: chunk.heading,
              text: chunk.text,
            }),
          });
        }
      }
      if (this.embedder.embedDocuments) {
        const vectors = await this.embedder.embedDocuments(pending.map((p) => p.text));
        pending.forEach((p, idx) => embeddings.set(p.id, toPgVector(vectors[idx])));
      } else {
        for (const p of pending) {
          embeddings.set(p.id, toPgVector(await this.embedder.embedDocument(p.text)));
        }
      }
    }

    return this.db.transaction(async (c) => {
      await c.query('SELECT pg_advisory_xact_lock(606,1)');
      await this.validateActivation(c, collection);
      const old = (
        await c.query('SELECT content_hash FROM policy_collections WHERE revision=$1', [
          collection.revision,
        ])
      ).rows[0];
      if (old && old.content_hash !== hash) throw new Error('POLICY_REVISION_IMMUTABLE');
      if (!old) {
        await c.query(
          'INSERT INTO policy_collections(revision,content_hash,manifest) VALUES($1,$2,$3)',
          [collection.revision, hash, collection],
        );
        for (const d of collection.documents)
          for (const chunk of d.chunks) {
            await c.query(
              `INSERT INTO policy_chunks(
                 collection_revision,chunk_id,policy_id,policy_revision,title,heading,body,
                 content_hash,language,audience,topic,scope_kind,scope_id,effective_from,
                 effective_to,provenance,related_ids,search_vector,embedding,embedding_model
               )
               VALUES(
                 $1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,
                 setweight(to_tsvector('english',$5),'A') || setweight(to_tsvector('english',$6),'A') || setweight(to_tsvector('english',$7),'B'),
                 $18::vector,$19
               )`,
              [
                collection.revision,
                chunk.id,
                d.policy_id,
                d.revision,
                d.title,
                chunk.heading,
                chunk.text,
                chunk.sha256,
                d.language,
                d.audience,
                d.topic,
                d.scope.kind,
                d.scope.id,
                d.effective_from,
                d.effective_to,
                JSON.stringify(d.provenance),
                chunk.related_ids,
                embeddings.get(chunk.id) ?? null,
                this.embedder.modelId,
              ],
            );
          }
      }
      await c.query(
        `INSERT INTO policy_active(singleton,collection_revision) VALUES(true,$1)
        ON CONFLICT(singleton) DO UPDATE SET collection_revision=$1,generation=policy_active.generation+1,activated_at=clock_timestamp()
        WHERE policy_active.collection_revision<>EXCLUDED.collection_revision`,
        [collection.revision],
      );
      return {
        revision: collection.revision,
        hash,
        embedding_model: this.embedder.modelId,
        chunks: collection.documents.reduce((n, d) => n + d.chunks.length, 0),
      };
    });
  }

  private async validateActivation(c: Client, collection: PolicyCollection) {
    const time = (await c.query('SELECT clock_timestamp() AS at')).rows[0].at as Date;
    const current = (
      await c.query(
        'SELECT manifest FROM policy_collections JOIN policy_active ON revision=collection_revision',
      )
    ).rows[0]?.manifest as PolicyCollection | undefined;
    for (const d of collection.documents) {
      if (
        Date.parse(d.effective_from) > time.getTime() ||
        (d.effective_to && Date.parse(d.effective_to) <= time.getTime())
      )
        throw new Error('POLICY_NOT_CURRENT');
      const before = current?.documents.find((x) => x.policy_id === d.policy_id);
      if (before && canonical(before) !== canonical(d)) {
        if (
          d.revision <= before.revision ||
          !d.supersedes.includes(`${before.policy_id}.r${before.revision}`)
        )
          throw new Error('POLICY_SUPERSESSION_REQUIRED');
      }
      if (d.scope.kind !== 'GLOBAL') {
        const table = { EVENT: 'events', PERFORMANCE: 'performances', VENUE: 'venues' }[
          d.scope.kind
        ];
        const exists = await c.query(`SELECT id FROM ${table} WHERE id=$1`, [d.scope.id]);
        if (!exists.rowCount) throw new Error('POLICY_UNKNOWN_SCOPE');
      }
    }
    // Do not reactivate a known superseded revision, even when its file still exists.
    const retired = new Set(current?.documents.flatMap((d) => d.supersedes) ?? []);
    if (collection.documents.some((d) => retired.has(`${d.policy_id}.r${d.revision}`)))
      throw new Error('POLICY_SUPERSEDED');
  }

  async activate(revision: string) {
    const row = (
      await this.db.query('SELECT manifest FROM policy_collections WHERE revision=$1', [revision])
    ).rows[0];
    if (!row) throw new Error('POLICY_UNKNOWN_COLLECTION');
    return this.publish(collectionSchema.parse(row.manifest));
  }

  async search(
    question: string,
    scope?: PolicyQuestion['scope'],
    options: PolicySearchOptions = {},
  ): Promise<PolicySnapshot | null> {
    const requestedMode: RetrievalMode = options.mode ?? 'hybrid';
    const limit = Math.min(Math.max(options.limit ?? 8, 1), 20);
    const defaultMinCosine = this.embedder.modelId.startsWith('gemini-') ? 0.58 : 0.14;
    const minCosine = options.minCosineSimilarity ?? defaultMinCosine;

    let queryVector: string | null = null;
    let effectiveMode: RetrievalMode = requestedMode;
    if (requestedMode !== 'lexical') {
      try {
        queryVector = toPgVector(await this.embedder.embedQuery(question));
      } catch {
        // Degrade gracefully to lexical search if the external embedding provider fails.
        queryVector = null;
        if (requestedMode === 'hybrid') effectiveMode = 'lexical';
      }
    }

    return this.db.transaction(async (c) => {
      const active = (
        await c.query(
          'SELECT collection_revision,generation,clock_timestamp() AS at FROM policy_active',
        )
      ).rows[0];
      if (!active) return null;

      if (scope) {
        const has = (
          await c.query(
            `SELECT 1 FROM policy_chunks WHERE collection_revision=$1 AND scope_kind=$2 AND scope_id=$3
             AND effective_from<=$4 AND (effective_to IS NULL OR effective_to>$4) LIMIT 1`,
            [active.collection_revision, scope.kind, scope.id, active.at],
          )
        ).rowCount;
        if (!has)
          return {
            revision: active.collection_revision,
            generation: active.generation,
            at: active.at,
            strategy: effectiveMode === 'hybrid' ? 'hybrid-rrf' : effectiveMode,
            embeddingModel: queryVector ? this.embedder.modelId : null,
            chunks: [],
          };
      }

      const result = await c.query(
        `WITH params AS (
           SELECT
             replace(plainto_tsquery('english', $2)::text, ' & ', ' | ')::tsquery AS q_or,
             websearch_to_tsquery('english', $2) AS q_and
         ),
         scoped AS (
           SELECT p.*
           FROM policy_chunks p
           WHERE p.collection_revision = $1
             AND p.language = 'en'
             AND p.audience = 'PUBLIC_POLICY'
             AND (p.scope_kind = 'GLOBAL' OR (p.scope_kind = $3 AND p.scope_id = $4))
             AND p.effective_from <= $5
             AND (p.effective_to IS NULL OR p.effective_to > $5)
         ),
         lexical AS (
           SELECT
             s.chunk_id,
             ROW_NUMBER() OVER (
               ORDER BY
                 (CASE WHEN params.q_and <> ''::tsquery AND s.search_vector @@ params.q_and THEN 1 ELSE 0 END) DESC,
                 ts_rank_cd(s.search_vector, params.q_or, 32) DESC,
                 s.chunk_id
             ) AS lex_rank,
             ts_rank_cd(s.search_vector, params.q_or, 32)::double precision AS lex_score
           FROM scoped s
           CROSS JOIN params
           WHERE $9 IN ('hybrid', 'lexical')
             AND params.q_or <> ''::tsquery
             AND s.search_vector @@ params.q_or
           LIMIT 20
         ),
         semantic AS (
           SELECT
             s.chunk_id,
             ROW_NUMBER() OVER (ORDER BY s.embedding <=> $6::vector ASC, s.chunk_id) AS sem_rank,
             (1.0 - (s.embedding <=> $6::vector))::double precision AS cosine_sim
           FROM scoped s
           WHERE $9 IN ('hybrid', 'vector')
             AND $6::vector IS NOT NULL
             AND s.embedding IS NOT NULL
             AND (s.embedding_model = $7 OR s.embedding_model IS NULL)
             AND (1.0 - (s.embedding <=> $6::vector)) >= $8
           ORDER BY s.embedding <=> $6::vector ASC, s.chunk_id
           LIMIT 20
         ),
         fused AS (
           SELECT
             COALESCE(l.chunk_id, sem.chunk_id) AS chunk_id,
             l.lex_rank,
             l.lex_score,
             sem.sem_rank,
             sem.cosine_sim,
             (
               CASE WHEN l.lex_rank IS NOT NULL THEN $10::double precision / (60.0 + l.lex_rank) ELSE 0.0 END
               +
               CASE WHEN sem.sem_rank IS NOT NULL THEN $11::double precision / (60.0 + sem.sem_rank) ELSE 0.0 END
             ) AS rrf_score
           FROM lexical l
           FULL OUTER JOIN semantic sem ON l.chunk_id = sem.chunk_id
         )
         SELECT
           s.*,
           f.lex_rank,
           f.lex_score,
           f.sem_rank,
           COALESCE(
             f.cosine_sim,
             CASE
               WHEN $6::vector IS NOT NULL AND s.embedding IS NOT NULL AND (s.embedding_model = $7 OR s.embedding_model IS NULL)
               THEN (1.0 - (s.embedding <=> $6::vector))::double precision
               ELSE NULL
             END
           ) AS cosine_sim,
           (f.rrf_score * (CASE WHEN $3 IS NOT NULL AND s.scope_kind = $3 AND s.scope_id = $4 THEN 1.15 ELSE 1.0 END)) AS rank
         FROM fused f
         JOIN scoped s ON s.chunk_id = f.chunk_id
         WHERE f.rrf_score > 0
         ORDER BY rank DESC, COALESCE(f.cosine_sim, 0) DESC, s.chunk_id
         LIMIT $12`,
        [
          active.collection_revision,
          question,
          scope?.kind ?? null,
          scope?.id ?? null,
          active.at,
          queryVector,
          this.embedder.modelId,
          minCosine,
          effectiveMode,
          1.0, // lexical RRF weight
          1.6, // semantic RRF weight
          limit,
        ],
      );

      const strategy: PolicySnapshot['strategy'] =
        effectiveMode === 'vector'
          ? 'vector'
          : effectiveMode === 'hybrid' && queryVector
            ? 'hybrid-rrf'
            : 'lexical';

      return {
        revision: active.collection_revision,
        generation: active.generation,
        at: active.at,
        strategy,
        embeddingModel: queryVector ? this.embedder.modelId : null,
        chunks: result.rows,
      };
    }, true);
  }

  async listScopes(): Promise<{ revision: string | null; scopes: PolicyScopeOption[] }> {
    const active = (await this.db.query('SELECT collection_revision FROM policy_active')).rows[0];
    if (!active) return { revision: null, scopes: [] };
    const rows = (
      await this.db.query(
        `SELECT
           c.scope_kind,
           c.scope_id,
           COALESCE(v.name, e.title, c.scope_id::text) AS label,
           COUNT(*)::int AS chunk_count
         FROM policy_chunks c
         LEFT JOIN venues v ON c.scope_kind = 'VENUE' AND v.id = c.scope_id
         LEFT JOIN events e ON c.scope_kind = 'EVENT' AND e.id = c.scope_id
         WHERE c.collection_revision = $1
           AND c.scope_kind IN ('VENUE', 'EVENT')
           AND c.scope_id IS NOT NULL
           AND c.effective_from <= clock_timestamp()
           AND (c.effective_to IS NULL OR c.effective_to > clock_timestamp())
         GROUP BY c.scope_kind, c.scope_id, v.name, e.title
         ORDER BY c.scope_kind DESC, label ASC`,
        [active.collection_revision],
      )
    ).rows;
    return {
      revision: active.collection_revision,
      scopes: rows.map((r) => ({
        kind: r.scope_kind,
        id: r.scope_id,
        label: r.label,
        chunk_count: Number(r.chunk_count),
      })),
    };
  }

  async reserveSynthesisCall(dailyLimit = 500): Promise<void> {
    const row = (
      await this.db.query(
        `INSERT INTO policy_synthesis_budgets(budget_day, call_count, updated_at)
         VALUES ((clock_timestamp() AT TIME ZONE 'UTC')::date, 1, clock_timestamp())
         ON CONFLICT (budget_day) DO UPDATE
           SET call_count = policy_synthesis_budgets.call_count + 1,
               updated_at = clock_timestamp()
           WHERE policy_synthesis_budgets.call_count < $1
         RETURNING call_count`,
        [dailyLimit],
      )
    ).rows[0];
    if (!row) throw new Error('SYNTHESIS_DAILY_BUDGET_EXCEEDED');
  }

  async stillCurrent(snapshot: PolicySnapshot) {
    const r = await this.db.query(
      `SELECT 1 FROM policy_active a WHERE a.collection_revision=$1 AND a.generation=$2
      AND NOT EXISTS(SELECT 1 FROM policy_chunks c WHERE c.collection_revision=$1 AND c.chunk_id=ANY($3::text[])
      AND (c.effective_from>clock_timestamp() OR c.effective_to<=clock_timestamp()))`,
      [snapshot.revision, snapshot.generation, snapshot.chunks.map((c) => c.chunk_id)],
    );
    return !!r.rowCount;
  }

  citation(row: Row): PolicyCitation {
    return {
      chunk_id: row.chunk_id,
      policy_id: row.policy_id,
      policy_revision: row.policy_revision,
      collection_revision: row.collection_revision,
      title: row.title,
      heading: row.heading,
      passage: row.body,
      content_hash: row.content_hash,
      effective_from: new Date(row.effective_from).toISOString(),
      effective_to: row.effective_to ? new Date(row.effective_to).toISOString() : null,
      scope: { kind: row.scope_kind, id: row.scope_id },
      sources: row.provenance,
      url: `/policies/${encodeURIComponent(row.collection_revision)}/${encodeURIComponent(row.chunk_id)}`,
    };
  }

  async readCitation(revision: string, id: string) {
    if (!POLICY_SLUG_PATTERN.test(revision) || !POLICY_SLUG_PATTERN.test(id))
      fail(404, 'NOT_FOUND', 'Policy passage not found.');
    const row = (
      await this.db.query(
        `SELECT p.*,a.collection_revision AS active_revision,
      clock_timestamp() AS at FROM policy_chunks p LEFT JOIN policy_active a ON true
      WHERE p.collection_revision=$1 AND p.chunk_id=$2 AND p.audience='PUBLIC_POLICY'`,
        [revision, id],
      )
    ).rows[0];
    if (!row) fail(404, 'NOT_FOUND', 'Policy passage not found.');
    return {
      citation: this.citation(row),
      historical:
        row.active_revision !== revision ||
        new Date(row.effective_from) > row.at ||
        !!(row.effective_to && new Date(row.effective_to) <= row.at),
    };
  }
}

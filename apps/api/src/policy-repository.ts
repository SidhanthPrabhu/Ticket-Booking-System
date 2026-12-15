import { Inject, Injectable } from '@nestjs/common';
import { Database, Client, fail, Row } from './db';
import {
  canonical,
  sha256,
  validateCollection,
  PolicyCollection,
  collectionSchema,
} from './policy-artifacts';
import {
  POLICY_SLUG_PATTERN,
  type PolicyCitation,
  type PolicyQuestion,
} from '../../../packages/contracts/src/policy';

export interface PolicySnapshot {
  revision: string;
  generation: number;
  at: Date;
  chunks: Row[];
}
@Injectable()
export class PolicyRepository {
  constructor(@Inject(Database) private readonly db: Database) {}
  async publish(collection: PolicyCollection) {
    validateCollection(collection);
    return this.db.transaction(async (c) => {
      await c.query('SELECT pg_advisory_xact_lock(606,1)');
      await this.validateActivation(c, collection);
      const hash = sha256(canonical(collection));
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
              `INSERT INTO policy_chunks(collection_revision,chunk_id,policy_id,policy_revision,title,heading,body,content_hash,language,audience,topic,scope_kind,scope_id,effective_from,effective_to,provenance,related_ids,search_vector)
            VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,
            setweight(to_tsvector('english',$5),'A') || setweight(to_tsvector('english',$6),'A') || setweight(to_tsvector('english',$7),'B'))`,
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
  async search(question: string, scope?: PolicyQuestion['scope']): Promise<PolicySnapshot | null> {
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
            chunks: [],
          };
      }
      // A natural question is disjunctive over normalized lexical terms. Each term is
      // produced by PostgreSQL, quoted, then passed as a parameterized tsquery value.
      // plainto_tsquery defines the English normalization baseline; OR avoids requiring
      // every incidental question word to occur in one policy chunk.
      const result = await c.query(
        `WITH query AS (SELECT replace(plainto_tsquery('english',$2)::text,' & ',' | ')::tsquery AS q)
      SELECT p.*,ts_rank_cd(p.search_vector,query.q) AS rank
      FROM policy_chunks p CROSS JOIN query
      WHERE p.collection_revision=$1 AND p.language='en' AND p.audience='PUBLIC_POLICY'
        AND (p.scope_kind='GLOBAL' OR (p.scope_kind=$3 AND p.scope_id=$4))
        AND p.effective_from<=$5 AND (p.effective_to IS NULL OR p.effective_to>$5)
        AND p.search_vector @@ query.q
      ORDER BY rank DESC,p.chunk_id LIMIT 5`,
        [active.collection_revision, question, scope?.kind ?? null, scope?.id ?? null, active.at],
      );
      return {
        revision: active.collection_revision,
        generation: active.generation,
        at: active.at,
        chunks: result.rows,
      };
    }, true);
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

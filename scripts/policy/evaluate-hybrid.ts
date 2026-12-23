import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { performance } from 'node:perf_hooks';
import { Database } from '../../apps/api/src/db';
import { seed } from '../../db/scripts/seed';
import { publishPolicies } from '../../db/scripts/policies';
import { PolicyRepository, type RetrievalMode } from '../../apps/api/src/policy-repository';
import { Policy } from '../../apps/api/src/policy';
import { createPolicyEmbedder } from '../../apps/api/src/policy-embeddings';
import { canonical, sha256 } from '../../apps/api/src/policy-artifacts';
import { reconcile } from '../../db/scripts/reconcile';

interface EvalCase {
  id: string;
  category: 'global' | 'venue' | 'event' | 'negative';
  scope: { kind: 'VENUE' | 'EVENT'; name: string } | null;
  question: string;
  expected_outcome: 'ANSWER' | 'ABSTAIN' | 'CLARIFY';
  expected_policy_ids: string[];
  expected_chunk_substring?: string;
}

function percentile(values: number[], p: number): number {
  if (!values.length) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const idx = Math.min(sorted.length - 1, Math.floor((p / 100) * sorted.length));
  return Number(sorted[idx].toFixed(2));
}

function isChunkRelevant(
  chunk: { policy_id: string; chunk_id: string },
  testCase: EvalCase,
): boolean {
  if (!testCase.expected_policy_ids.includes(chunk.policy_id)) return false;
  if (testCase.expected_chunk_substring) {
    return chunk.chunk_id.includes(testCase.expected_chunk_substring);
  }
  return true;
}

async function main() {
  if (
    new URL(process.env.DATABASE_URL ?? '').pathname !== '/ticketflow_test' ||
    process.env.NODE_ENV !== 'test'
  ) {
    throw new Error('Evaluation requires disposable ticketflow_test and NODE_ENV=test');
  }

  const root = resolve(__dirname, '../..');
  const fixture = JSON.parse(
    readFileSync(resolve(root, 'tests/fixtures/m6/hybrid-evaluation.json'), 'utf8'),
  ) as { version: string; cases: EvalCase[] };

  const db = new Database();
  const baseEmbedder = createPolicyEmbedder();
  const queryCache = new Map<string, number[]>();
  const embedder: typeof baseEmbedder = {
    modelId: baseEmbedder.modelId,
    dimension: baseEmbedder.dimension,
    embedDocument: (text) => baseEmbedder.embedDocument(text),
    embedDocuments: baseEmbedder.embedDocuments
      ? (texts) => baseEmbedder.embedDocuments!(texts)
      : undefined,
    async embedQuery(text) {
      const cached = queryCache.get(text);
      if (cached) return cached;
      let vector: number[];
      for (let attempt = 0; attempt < 3; attempt++) {
        try {
          vector = await baseEmbedder.embedQuery(text);
          queryCache.set(text, vector);
          return vector;
        } catch (err) {
          if (err instanceof Error && err.message === 'EMBEDDING_HTTP_429' && attempt < 2) {
            await new Promise((resolve) => setTimeout(resolve, 62_000));
            continue;
          }
          throw err;
        }
      }
      throw new Error('EMBEDDING_RETRY_EXHAUSTED');
    },
  };
  const repository = new PolicyRepository(db, embedder);
  const policy = new Policy(db, repository);

  try {
    await seed(db, true);
    await db.query(
      'TRUNCATE policy_active, policy_chunks, policy_collections, policy_request_windows, policy_synthesis_budgets',
    );
    const published = await publishPolicies(db, 'hybrid');

    // Warm query embeddings before timing SQL retrieval so latency reflects PostgreSQL RRF/HNSW
    // execution rather than external embedding API RTT.
    if (embedder.modelId.startsWith('gemini-')) {
      for (const c of fixture.cases) {
        if (c.category !== 'negative') await embedder.embedQuery(c.question);
      }
    }

    // Resolve scope names to live DB UUIDs.
    const scopeCache = new Map<string, { kind: 'VENUE' | 'EVENT'; id: string }>();
    for (const c of fixture.cases) {
      if (!c.scope) continue;
      const key = `${c.scope.kind}:${c.scope.name}`;
      if (scopeCache.has(key)) continue;
      const table = c.scope.kind === 'VENUE' ? 'venues' : 'events';
      const col = c.scope.kind === 'VENUE' ? 'name' : 'title';
      const row = (
        await db.query(`SELECT id FROM ${table} WHERE ${col}=$1 LIMIT 1`, [c.scope.name])
      ).rows[0];
      if (!row) throw new Error(`MISSING_SEEDED_SCOPE:${key}`);
      scopeCache.set(key, { kind: c.scope.kind, id: row.id });
    }

    const modes: RetrievalMode[] = ['lexical', 'vector', 'hybrid'];
    const summary: Record<string, unknown> = {};

    for (const mode of modes) {
      let recallSum = 0;
      let mrrSum = 0;
      let ndcgSum = 0;
      let top1Hits = 0;
      let answerableCount = 0;
      let crossScopeLeaks = 0;
      const latencies: number[] = [];
      const misses: { id: string; question: string; retrieved: string[] }[] = [];

      for (const c of fixture.cases) {
        if (c.category === 'negative') continue;
        answerableCount++;
        const resolvedScope = c.scope
          ? scopeCache.get(`${c.scope.kind}:${c.scope.name}`)
          : undefined;
        const start = performance.now();
        const snapshot = await repository.search(c.question, resolvedScope, { mode, limit: 5 });
        latencies.push(performance.now() - start);
        const rows = snapshot?.chunks ?? [];

        // Cross-scope isolation invariant: no chunk from another venue or event may ever appear.
        for (const r of rows) {
          if (r.scope_kind !== 'GLOBAL') {
            if (
              !resolvedScope ||
              r.scope_kind !== resolvedScope.kind ||
              r.scope_id !== resolvedScope.id
            ) {
              crossScopeLeaks++;
            }
          }
        }

        const firstRelIdx = rows.findIndex((r) => isChunkRelevant(r, c));
        const hit = firstRelIdx >= 0;
        if (hit) {
          recallSum += 1;
          mrrSum += 1 / (firstRelIdx + 1);
          ndcgSum += 1 / Math.log2(firstRelIdx + 2);
          if (firstRelIdx === 0) top1Hits += 1;
        } else {
          misses.push({
            id: c.id,
            question: c.question,
            retrieved: rows.map((r) => r.chunk_id),
          });
        }
      }

      summary[mode] = {
        answerable_cases: answerableCount,
        recall_at_5: Number((recallSum / answerableCount).toFixed(4)),
        mrr_at_5: Number((mrrSum / answerableCount).toFixed(4)),
        ndcg_at_5: Number((ndcgSum / answerableCount).toFixed(4)),
        top1_accuracy: Number((top1Hits / answerableCount).toFixed(4)),
        cross_scope_leaks: crossScopeLeaks,
        p50_ms: percentile(latencies, 50),
        p95_ms: percentile(latencies, 95),
        misses,
      };
    }

    // End-to-end abstention & boundary check on negative cases via Policy.answer().
    let negativePassed = 0;
    const negativeCases = fixture.cases.filter((c) => c.category === 'negative');
    const negativeFailures: { id: string; outcome: string; reason: string }[] = [];
    for (const c of negativeCases) {
      const answer = await policy.answer(`eval-neg-${c.id}`, { question: c.question });
      const ok = ['ABSTAIN', 'CLARIFY'].includes(answer.outcome) && answer.citations.length === 0;
      if (ok) negativePassed++;
      else negativeFailures.push({ id: c.id, outcome: answer.outcome, reason: answer.reason });
    }

    const report = {
      fixture_version: fixture.version,
      fixture_hash: sha256(canonical(fixture)),
      collection: published,
      embedding_model: embedder.modelId,
      ablation: summary,
      negative_abstention: {
        cases: negativeCases.length,
        passed: negativePassed,
        accuracy: Number((negativePassed / negativeCases.length).toFixed(4)),
        failures: negativeFailures,
      },
      reconciliation: await reconcile(db),
    };

    mkdirSync(resolve(root, 'artifacts/m6'), { recursive: true });
    writeFileSync(
      resolve(root, 'artifacts/m6/hybrid-ablation.json'),
      JSON.stringify(report, null, 2) + '\n',
    );
    console.log(JSON.stringify(report, null, 2));
  } finally {
    await db.pool.end();
  }
}

main().catch((err) => {
  console.error('HYBRID_RAG_EVALUATION_FAILED:', err instanceof Error ? err.message : err);
  process.exitCode = 1;
});

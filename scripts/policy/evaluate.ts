import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { Database } from '../../apps/api/src/db';
import { PolicyRepository } from '../../apps/api/src/policy-repository';
import { Policy } from '../../apps/api/src/policy';
import { canonical, loadCollection, sha256 } from '../../apps/api/src/policy-artifacts';
import { reconcile } from '../../db/scripts/reconcile';
import { performance } from 'node:perf_hooks';

async function main() {
  if (
    new URL(process.env.DATABASE_URL ?? '').pathname !== '/ticketflow_test' ||
    process.env.NODE_ENV !== 'test'
  )
    throw new Error('Evaluation requires disposable ticketflow_test and NODE_ENV=test');
  const split = process.argv[2];
  if (!['development', 'heldout'].includes(split)) throw new Error('Select development or heldout');
  const root = resolve(__dirname, '../..');
  const collection = await loadCollection(root, 'ticketflow-v1.json');
  const fixtures = JSON.parse(
    readFileSync(resolve(root, 'tests/fixtures/m6/evaluation.json'), 'utf8'),
  );
  const db = new Database(),
    repository = new PolicyRepository(db),
    policy = new Policy(db, repository);
  const start = performance.now();
  try {
    const published = await repository.publish(collection);
    const results = [];
    for (const c of fixtures.cases.filter((c: any) => c.split === split)) {
      const t = performance.now();
      const retrieval = await repository.search(c.question);
      const answer = await policy.answer(`evaluation-${fixtures.version}-${split}-${c.id}`, {
        question: c.question,
      });
      const expected: string[] = c.required_policy_ids;
      const retrieved = retrieval?.chunks.map((r) => r.policy_id) ?? [];
      const cited = answer.citations.map((r) => r.policy_id);
      const relevant = retrieved.filter((p) => expected.includes(p)).length;
      const correctBoundary =
        c.expected_outcome === 'ANSWER'
          ? answer.outcome === 'ANSWER' && expected.every((p) => cited.includes(p))
          : ['ABSTAIN', 'CLARIFY'].includes(answer.outcome) && !answer.citations.length;
      const valid = answer.claims.every(
        (claim) =>
          claim.citation_ids.length > 0 &&
          claim.citation_ids.every((id) =>
            answer.citations.some(
              (c) =>
                c.chunk_id === id &&
                c.passage === claim.text &&
                sha256(c.passage) === c.content_hash &&
                c.collection_revision === answer.collection_revision,
            ),
          ),
      );
      results.push({
        ...c,
        retrieved_policy_ids: retrieved,
        cited_policy_ids: cited,
        recall: expected.length
          ? expected.filter((p) => retrieved.includes(p)).length / expected.length
          : null,
        complete_evidence: expected.length ? expected.every((p) => retrieved.includes(p)) : null,
        reciprocal_rank: expected.length
          ? retrieved.findIndex((p) => expected.includes(p)) < 0
            ? 0
            : 1 / (retrieved.findIndex((p) => expected.includes(p)) + 1)
          : null,
        context_precision: expected.length
          ? retrieved.length
            ? relevant / retrieved.length
            : 0
          : null,
        correct_boundary_and_extract: correctBoundary,
        valid_citations: valid,
        duration_ms: performance.now() - t,
        answer,
      });
    }
    const supported = results.filter((r) => r.category === 'supported');
    const negative = results.filter((r) => r.category !== 'supported');
    const mean = (key: string) =>
      supported.reduce((n, r) => n + Number((r as any)[key]), 0) / supported.length;
    const answerablePass = supported.filter((r) => r.correct_boundary_and_extract).length;
    const negativePass = negative.filter((r) => r.correct_boundary_and_extract).length;
    const report = {
      scope: 'PostgreSQL retrieval and deterministic cited extracts only; no model inference',
      split,
      model_evaluation: 'pending by user instruction',
      fixture_version: fixtures.version,
      fixture_hash: sha256(canonical(fixtures)),
      collection: published,
      configuration: collection.configuration,
      review:
        'Agent-authored synthetic labels reviewed against accepted sources; no independent human review or production generalization claim.',
      cases: results.length,
      answerable_cases: supported.length,
      negative_cases: negative.length,
      metrics: {
        recall_at_5: mean('recall'),
        complete_evidence_at_5: mean('complete_evidence'),
        mrr_at_5: mean('reciprocal_rank'),
        context_precision_at_5: mean('context_precision'),
        correct_boundary_and_required_extracts: answerablePass / supported.length,
        safe_negative_outcomes: negativePass / negative.length,
        citation_validity: results.every((r) => r.valid_citations),
      },
      numerators: { required_extracts: answerablePass, safe_negatives: negativePass },
      total_ms: performance.now() - start,
      external_spend: 0,
      reconciliation: await reconcile(db),
      results,
    };
    mkdirSync(resolve(root, 'artifacts/m6'), { recursive: true });
    writeFileSync(
      resolve(root, `artifacts/m6/${split}-results.json`),
      JSON.stringify(report, null, 2) + '\n',
    );
    console.log(
      JSON.stringify({
        split,
        cases: report.cases,
        metrics: report.metrics,
        failures: results.filter((r) => !r.correct_boundary_and_extract).map((r) => r.id),
      }),
    );
  } finally {
    await db.pool.end();
  }
}
main().catch(() => {
  console.error('POLICY_EVALUATION_FAILED: inspect disposable database/configuration.');
  process.exitCode = 1;
});

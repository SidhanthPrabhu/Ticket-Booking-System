import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { Database } from '../../apps/api/src/db';
import { PolicyRepository } from '../../apps/api/src/policy-repository';
import { Policy } from '../../apps/api/src/policy';
import { canonical, loadCollection, sha256 } from '../../apps/api/src/policy-artifacts';

async function main() {
  if (
    process.env.NODE_ENV !== 'test' ||
    new URL(process.env.DATABASE_URL ?? '').pathname !== '/ticketflow_test'
  )
    throw new Error('DISPOSABLE_DB_REQUIRED');
  const root = resolve(__dirname, '../..'),
    fixture = JSON.parse(
      readFileSync(resolve(root, 'tests/fixtures/m6/gemini-v8-evaluation.json'), 'utf8'),
    );
  const collection = await loadCollection(root, 'ticketflow-v1.json'),
    db = new Database();
  try {
    const repo = new PolicyRepository(db),
      policy = new Policy(db, repo);
    await repo.publish(collection);
    const cases = [];
    for (const c of fixture.cases) {
      const extract = await policy.answer(`gemini-${fixture.version}-${c.id}`, {
        question: c.question,
      });
      cases.push({ ...c, extract });
    }
    mkdirSync(resolve(root, 'artifacts/m6-gemini'), { recursive: true });
    const bundle = {
      version: fixture.version,
      fixture_hash: sha256(canonical(fixture)),
      collection_hash: sha256(canonical(collection)),
      review: 'Frozen synthetic evaluation dataset; human grading recorded separately.',
      cases,
    };
    writeFileSync(
      resolve(root, 'artifacts/m6-gemini/bundle-v8.json'),
      JSON.stringify(bundle, null, 2) + '\n',
    );
    console.log(
      JSON.stringify({
        prepared: cases.length,
        fixture_hash: bundle.fixture_hash,
        external_calls: 0,
      }),
    );
  } finally {
    await db.pool.end();
  }
}
main().catch(() => {
  console.error('GEMINI_PREPARATION_FAILED');
  process.exitCode = 1;
});

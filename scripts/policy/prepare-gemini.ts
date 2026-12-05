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
  const v8 = process.argv.includes('--v8');
  const v7 = process.argv.includes('--v7') || v8;
  const v6 = process.argv.includes('--v6') || v7;
  const v5 = process.argv.includes('--v5') || v6;
  const v4 = process.argv.includes('--v4');
  const v3 = process.argv.includes('--v3') || v4 || v5;
  const version = v8
    ? 'v8'
    : v7
      ? 'v7'
      : v6
        ? 'v6'
        : v5
          ? 'v5'
          : v4
            ? process.argv.includes('--qualified')
              ? 'v4q'
              : 'v4'
            : 'v3';
  const variant = process.argv.includes('--v2');
  const root = resolve(__dirname, '../..'),
    fixture = JSON.parse(
      readFileSync(
        resolve(
          root,
          v3
            ? `tests/fixtures/m6/gemini-${version}-evaluation.json`
            : variant
              ? 'tests/fixtures/m6/gemini-v2-evaluation.json'
              : 'tests/fixtures/m6/gemini-evaluation.json',
        ),
        'utf8',
      ),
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
      review: 'Agent-authored frozen synthetic questions; no independent human grading yet.',
      cases,
    };
    writeFileSync(
      resolve(
        root,
        v3
          ? `artifacts/m6-gemini/bundle-${version}.json`
          : variant
            ? 'artifacts/m6-gemini/bundle-v2.json'
            : 'artifacts/m6-gemini/bundle.json',
      ),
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

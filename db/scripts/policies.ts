import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { Database } from '../../apps/api/src/db';
import { loadCollection } from '../../apps/api/src/policy-artifacts';
import { PolicyRepository } from '../../apps/api/src/policy-repository';

function resolveRepoRoot() {
  const candidates = [
    process.cwd(),
    resolve(__dirname, '../..'),
    resolve(__dirname, '../../../../..'),
  ];
  return candidates.find((dir) => existsSync(resolve(dir, 'knowledge/policies'))) ?? process.cwd();
}

export async function publishPolicies(db: Database, filename = 'ticketflow-v1.json') {
  return new PolicyRepository(db).publish(await loadCollection(resolveRepoRoot(), filename));
}
if (require.main === module) {
  const db = new Database();
  const operation =
    process.argv[2] === 'activate'
      ? new PolicyRepository(db).activate(process.argv[3] ?? '')
      : publishPolicies(db, process.argv[2] ?? 'ticketflow-v1.json');
  operation
    .then((result) => console.log(JSON.stringify(result)))
    .catch(() => {
      console.error(
        'POLICY_PUBLISH_FAILED: inspect approved source/provenance and migration state.',
      );
      process.exitCode = 1;
    })
    .finally(() => db.pool.end());
}

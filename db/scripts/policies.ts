import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { Database } from '../../apps/api/src/db';
import { loadCollection, loadHybridCollection } from '../../apps/api/src/policy-artifacts';
import { createPolicyEmbedder } from '../../apps/api/src/policy-embeddings';
import { PolicyRepository } from '../../apps/api/src/policy-repository';
import type { LiveEventRecord, LiveVenueRecord } from '../../apps/api/src/policy-live-templates';

function resolveRepoRoot() {
  const candidates = [
    process.cwd(),
    resolve(__dirname, '../..'),
    resolve(__dirname, '../../../../..'),
  ];
  return candidates.find((dir) => existsSync(resolve(dir, 'knowledge/policies'))) ?? process.cwd();
}

export async function publishPolicies(db: Database, target = 'hybrid') {
  const root = resolveRepoRoot();
  const embedder = createPolicyEmbedder();
  const repository = new PolicyRepository(db, embedder);
  if (target === 'hybrid' || target === 'ticketflow-v2') {
    const activeManifest = (
      await db.query(
        'SELECT manifest FROM policy_collections JOIN policy_active ON revision=collection_revision',
      )
    ).rows[0]?.manifest as { documents?: unknown[] } | undefined;
    const collection = await loadHybridCollection(
      root,
      {
        async listLiveVenues() {
          const rows = (
            await db.query(
              `SELECT id, name, address_line1, city, venue_type
               FROM venues
               ORDER BY created_at ASC, id ASC`,
            )
          ).rows;
          return rows as LiveVenueRecord[];
        },
        async listLiveEvents() {
          const rows = (
            await db.query(
              `SELECT DISTINCT ON (e.id) e.id, e.title, e.category, e.language, e.description
               FROM events e
               JOIN performances p ON p.event_id = e.id AND p.status = 'PUBLISHED'
               ORDER BY e.id, e.created_at ASC`,
            )
          ).rows;
          return rows as LiveEventRecord[];
        },
        currentDocuments: activeManifest?.documents as
          Parameters<typeof loadHybridCollection>[1]['currentDocuments'] | undefined,
        embeddingModel: embedder.modelId,
      },
      target === 'ticketflow-v2' ? 'ticketflow-v2' : 'auto',
    );
    return repository.publish(collection);
  }
  return repository.publish(await loadCollection(root, target));
}

if (require.main === module) {
  const db = new Database();
  const operation =
    process.argv[2] === 'activate'
      ? new PolicyRepository(db, createPolicyEmbedder()).activate(process.argv[3] ?? '')
      : publishPolicies(db, process.argv[2] ?? 'hybrid');
  operation
    .then((result) => console.log(JSON.stringify(result)))
    .catch((err) => {
      console.error(
        'POLICY_PUBLISH_FAILED: inspect approved source/provenance and migration state.',
        err instanceof Error ? err.message : '',
      );
      process.exitCode = 1;
    })
    .finally(() => db.pool.end());
}

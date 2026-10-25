// Public-only reconnect probe; does not create/reset fixtures or retain response bodies.
import assert from 'node:assert/strict';
import { writeFile } from 'node:fs/promises';
const phase = process.argv[2];
assert(['warm', 'outage', 'recovered'].includes(phase));
const samples = [];
for (let i = 0; i < 8; i++) {
  const api = i % 2 === 0 ? 'api' : 'api-b';
  const start = performance.now();
  const response = await fetch(`http://${api}:3001/api/v1/events?limit=20`, {
    signal: AbortSignal.timeout(10000),
  });
  await response.arrayBuffer();
  samples.push({
    api,
    ms: performance.now() - start,
    status: response.status,
    cache: response.headers.get('x-catalog-cache'),
    instance: response.headers.get('x-api-instance'),
  });
  assert.equal(response.status, 200);
  if (phase === 'outage') assert.equal(samples.at(-1).cache, 'bypass');
}
if (phase !== 'outage') assert(samples.some((s) => s.cache === 'hit'));
await writeFile(
  `docs/testing/m5/raw/cache-reconnect-${phase}.json`,
  JSON.stringify({ phase, samples }, null, 2) + '\n',
);

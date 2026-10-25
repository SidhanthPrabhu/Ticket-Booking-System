// Post-load production-container correctness probe; credentials never leave process memory.
import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import { writeFile } from 'node:fs/promises';
import * as argon2 from 'argon2';
import { Database } from '../../apps/api/src/db';
import { reconcile } from '../../db/scripts/reconcile';
const db = new Database();
const apis = ['http://api:3001/api/v1', 'http://api-b:3001/api/v1'];
const jar = new Map<string, string>();
const samples: Record<string, unknown>[] = [];
async function call(instance: number, path: string, body?: unknown, csrf?: string) {
  const start = performance.now();
  const response = await fetch(apis[instance] + path, {
    method: body === undefined ? 'GET' : 'POST',
    headers: {
      cookie: [...jar].map(([k, v]) => `${k}=${v}`).join('; '),
      origin: 'http://localhost:3000',
      ...(csrf ? { 'x-csrf-token': csrf } : {}),
      'content-type': 'application/json',
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    signal: AbortSignal.timeout(10000),
  });
  for (const value of response.headers.getSetCookie()) {
    const [key, ...rest] = value.split(';')[0].split('=');
    if (rest.join('=')) jar.set(key, rest.join('='));
    else jar.delete(key);
  }
  const value = response.status === 204 ? {} : await response.json();
  samples.push({
    operation: path,
    status: response.status,
    ms: performance.now() - start,
    instance: response.headers.get('x-api-instance'),
  });
  return { status: response.status, value };
}
async function main() {
  const configured = new URL(process.env.DATABASE_URL || '');
  assert.equal(configured.hostname, 'perf-db');
  assert.equal(configured.pathname, '/ticketflow_m5');
  assert.equal((await db.query('SELECT current_database() AS name')).rows[0].name, 'ticketflow_m5');
  const id = randomUUID(),
    email = `m5-auth-${id}@example.test`,
    password = randomBytes(32).toString('base64url');
  const hash = await argon2.hash(password, {
    type: argon2.argon2id,
    memoryCost: 65536,
    timeCost: 3,
    parallelism: 1,
  });
  await db.query(
    "INSERT INTO users(id,email,full_name,phone_e164,password_hash,role) VALUES($1,$2,'Fictional auth probe','+14155552671',$3,'BUYER')",
    [id, email, hash],
  );
  const bootstrap = await call(0, '/auth/csrf');
  assert.equal(bootstrap.status, 200);
  const login = await call(1, '/auth/login', { email, password }, bootstrap.value.csrf_token);
  assert.equal(login.status, 200);
  assert.equal((await call(0, '/auth/me')).value.user.id, id);
  assert.equal((await call(1, '/me/profile')).value.profile.id, id);
  assert.equal((await call(0, '/auth/logout', {}, login.value.csrf_token)).status, 204);
  assert.equal((await call(1, '/auth/me')).status, 401);
  const result = await reconcile(db);
  assert(result.consistent);
  await writeFile(
    'docs/testing/m5/raw/cross-instance-login.json',
    JSON.stringify(
      {
        checks: [
          'bootstrap CSRF on A, login on B',
          'new opaque session usable on A and B',
          'logout on A revokes session on B',
        ],
        samples,
        reconciliation: result,
      },
      null,
      2,
    ) + '\n',
  );
}
main()
  .catch((error) => {
    console.error(error.message);
    process.exitCode = 1;
  })
  .finally(() => db.pool.end());

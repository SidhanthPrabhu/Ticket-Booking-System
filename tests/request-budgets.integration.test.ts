import { randomUUID } from 'node:crypto';
import { performance } from 'node:perf_hooks';
import { Database } from '../apps/api/src/db';
import { Booking } from '../apps/api/src/booking';
import { Recovery } from '../apps/api/src/recovery';
import { RequestBudgets } from '../apps/api/src/request-budgets';
import { HumanVerification } from '../apps/api/src/human-verification';
import { reconcile } from '../db/scripts/reconcile';
import { seed } from '../db/scripts/seed';
import { Actor } from './support/m3-harness';

let db: Database;
let budgets: RequestBudgets;
const originalSetting = process.env.REQUEST_BUDGETS;
const actors: Actor[] = [];
const buyerEmail = 'buyer@example.test';
const mockPath = '/auth/verification/mock';

async function actor(email?: string) {
  const instance = new Actor();
  actors.push(instance);
  return instance.ready(email);
}

function shareSession(from: Actor, to: Actor) {
  to.cookie = from.cookie;
  to.csrf = from.csrf;
}

async function login(instance: Actor, email: string, password: string, forwarded = '192.0.2.1') {
  const csrf = (await instance.http('GET', '/auth/csrf')).body.csrf_token;
  return instance.http('POST', '/auth/login', { email, password }, undefined, csrf, {
    'X-Forwarded-For': forwarded,
    'X-Real-IP': forwarded,
    Forwarded: `for=${forwarded}`,
  });
}

async function selection() {
  const pool = (
    await db.query(
      `SELECT p.id, p.performance_id, p.unit_price_minor, p.currency
       FROM inventory_pools p JOIN performances f ON f.id = p.performance_id
       WHERE p.allocation_mode = 'STANDING' AND f.status = 'PUBLISHED' AND p.available >= 1
       ORDER BY f.starts_at LIMIT 1`,
    )
  ).rows[0];
  return {
    performance_id: pool.performance_id,
    pool_id: pool.id,
    selection: { mode: 'STANDING', quantity: 1 },
    expected_unit_price_minor: pool.unit_price_minor,
    currency: pool.currency,
  };
}

beforeAll(async () => {
  if (
    process.env.NODE_ENV !== 'test' ||
    new URL(process.env.DATABASE_URL!).pathname !== '/ticketflow_test'
  )
    throw new Error('Disposable database required.');
  process.env.REQUEST_BUDGETS = 'postgres';
  db = new Database();
  budgets = new RequestBudgets(db);
  await seed(db);
  await db.query("UPDATE users SET phone_e164 = '+14155552671' WHERE email = $1", [buyerEmail]);
});

beforeEach(async () => {
  await db.query('TRUNCATE request_budget_windows');
});

afterEach(async () => {
  await Promise.all(actors.splice(0).map((instance) => instance.kill()));
  expect(await reconcile(db)).toEqual({ consistent: true, violations: [] });
});

afterAll(async () => {
  if (originalSetting === undefined) delete process.env.REQUEST_BUDGETS;
  else process.env.REQUEST_BUDGETS = originalSetting;
  await db?.pool.end();
});

test('login shares a normalized source/account budget across processes and restarts', async () => {
  const [a, b] = await Promise.all([actor(), actor()]);
  expect(a.child.pid).not.toBe(b.child.pid);
  const wrong = 'fictional-wrong-password';
  const oversized = await login(a, buyerEmail, 'x'.repeat(4200));
  expect(oversized.status).toBe(413);
  const known = await login(a, buyerEmail, wrong);
  const unknown = await login(b, 'unknown@example.test', wrong);
  expect(known.status).toBe(401);
  expect(unknown.body.error).toEqual(known.body.error);
  for (let index = 1; index < 12; index++) {
    const result = await login(index % 2 ? a : b, ` ${buyerEmail.toUpperCase()} `, wrong);
    expect(result.status).toBe(401);
  }
  await a.kill();
  const restarted = await actor();
  const denied = await login(restarted, buyerEmail, process.env.SEED_BUYER_PASSWORD!, '192.0.2.77');
  expect(denied.status).toBe(429);
  expect(denied.body.error.code).toBe('RATE_LIMITED');
  expect(Number(denied.headers['retry-after'])).toBeGreaterThan(0);
  expect(denied.headers['set-cookie']).toBeUndefined();
  expect((await login(b, 'buyer2@example.test', process.env.SEED_BUYER_PASSWORD!)).status).toBe(
    200,
  );
  await db.query(
    "UPDATE request_budget_windows SET expires_at = clock_timestamp() WHERE scope = 'login_source_account'",
  );
  expect((await login(restarted, buyerEmail, process.env.SEED_BUYER_PASSWORD!)).status).toBe(200);
});

test('login bounds verification and rolls back admission when the shared global budget is full', async () => {
  let release!: () => void;
  const held = new Promise<void>((resolve) => {
    release = resolve;
  });
  const verify = jest.fn(() => held);
  const firstFour = Promise.all(
    Array.from({ length: 4 }, (_, i) => budgets.login(`192.0.2.${i + 1}`, buyerEmail, verify)),
  );
  try {
    await expect(budgets.login('192.0.2.5', buyerEmail, verify)).rejects.toMatchObject({
      status: 429,
    });
  } finally {
    release();
    await firstFour;
  }
  expect(verify).toHaveBeenCalledTimes(4);
  await db.query("UPDATE request_budget_windows SET admitted = 120 WHERE scope = 'login_global'");
  await expect(budgets.login('192.0.2.5', buyerEmail, verify)).rejects.toMatchObject({
    status: 429,
  });
  expect(verify).toHaveBeenCalledTimes(4);
  expect(
    (
      await db.query(
        "SELECT count(*) AS n FROM request_budget_windows WHERE scope = 'login_source' ",
      )
    ).rows[0].n,
  ).toBe(4);
});

test('concurrent hold requests share a budget and a committed key replays through exhaustion', async () => {
  const [a, b] = await Promise.all([actor(buyerEmail), actor()]);
  shareSession(a, b);
  const key = randomUUID();
  const body = await selection();
  const original = await a.http('POST', '/holds', body, key);
  expect(original.status).toBe(201);
  const responses = await Promise.all(
    Array.from({ length: 21 }, (_, i) => (i % 2 ? a : b).http('POST', '/holds', body)),
  );
  expect(responses.filter((result) => result.status === 409)).toHaveLength(19);
  expect(responses.filter((result) => result.body.error.code === 'RATE_LIMITED')).toHaveLength(2);
  const replay = await b.http('POST', '/holds', body, key);
  expect(replay.status).toBe(201);
  expect(replay.headers['idempotency-replayed']).toBe('true');
  expect(replay.body).toEqual(original.body);
  expect((await b.http('GET', `/holds/${original.body.hold_id}`)).status).toBe(200);
  expect((await b.http('POST', `/holds/${original.body.hold_id}/release`, {})).status).toBe(200);
});

test('authentication, CSRF and checkout ownership still gate the pilot endpoints', async () => {
  const [a, b, anonymous] = await Promise.all([
    actor(buyerEmail),
    actor('buyer2@example.test'),
    actor(),
  ]);
  const body = await selection();
  expect((await anonymous.http('POST', '/holds', body)).status).toBe(401);
  expect((await a.http('POST', '/holds', body, undefined, 'bad-csrf')).status).toBe(403);
  const original = await a.http('POST', '/holds', body);
  expect(original.status).toBe(201);
  expect((await b.http('POST', `/holds/${original.body.hold_id}/checkout`, {})).status).toBe(404);
  const admission = await db.query(
    "SELECT scope, admitted FROM request_budget_windows WHERE scope IN ('hold', 'checkout')",
  );
  expect(admission.rows).toEqual([{ scope: 'hold', admitted: 1 }]);
  expect((await a.http('POST', `/holds/${original.body.hold_id}/release`, {})).status).toBe(200);
});

test('checkout denial leaves the request key and hold intact while replay and recovery work', async () => {
  const a = await actor(buyerEmail);
  const hold = await a.http('POST', '/holds', await selection());
  expect(hold.status).toBe(201);
  const path = `/holds/${hold.body.hold_id}/checkout`;
  const terms = {
    expected_total_minor: hold.body.total_minor,
    expected_profile_version: a.user.profile_version,
    currency: hold.body.currency,
  };
  const key = randomUUID();
  const accepted = await a.http('POST', path, terms, key);
  expect(accepted.status).toBe(202);
  expect(accepted.body.expires_at).toBe(hold.body.expires_at);
  const rejectedKey = randomUUID();
  await db.query("UPDATE request_budget_windows SET admitted = 20 WHERE scope = 'checkout'");
  const denied = await a.http('POST', path, terms, rejectedKey);
  expect(denied.status).toBe(429);
  expect(
    (await db.query('SELECT 1 FROM idempotency_records WHERE key = $1', [rejectedKey])).rowCount,
  ).toBe(0);

  // Hold a lock on the counter table to model a failure isolated to admission.
  const blocker = await db.pool.connect();
  try {
    await blocker.query('BEGIN');
    await blocker.query('LOCK TABLE request_budget_windows IN ACCESS EXCLUSIVE MODE');
    expect((await a.http('POST', path, terms, rejectedKey)).status).toBe(503);
    const replay = await a.http('POST', path, terms, key);
    expect(replay.status).toBe(202);
    expect(replay.headers['idempotency-replayed']).toBe('true');
    expect(replay.body).toEqual(accepted.body);
    await db.query(
      'UPDATE simulator_outcomes SET due_at = clock_timestamp() WHERE attempt_id = $1',
      [accepted.body.attempt_id],
    );
    await new Recovery(db, new Booking(db)).tick();
    expect((await a.http('GET', `/bookings/${accepted.body.booking_id}`)).status).toBe(200);
    const attempts = await db.query('SELECT id FROM payment_attempts WHERE booking_id = $1', [
      accepted.body.booking_id,
    ]);
    expect(attempts.rows).toEqual([{ id: accepted.body.attempt_id }]);
    const persisted = await db.query('SELECT status FROM bookings WHERE id = $1', [
      accepted.body.booking_id,
    ]);
    expect(persisted.rows[0].status).toBe('CONFIRMED');
  } finally {
    await blocker.query('ROLLBACK');
    blocker.release();
  }
  await db.query(
    "UPDATE request_budget_windows SET expires_at = clock_timestamp() WHERE scope = 'checkout'",
  );
  const retried = await a.http('POST', path, terms, rejectedKey);
  expect(retried.status).toBe(202);
  expect(retried.body.attempt_id).toBe(accepted.body.attempt_id);
  expect(retried.body.expires_at).toBe(hold.body.expires_at);
});

test('catalog has separate route windows and cleanup removes at most one stale batch', async () => {
  const a = await actor();
  expect((await a.http('GET', '/events')).status).toBe(200);
  await db.query("UPDATE request_budget_windows SET admitted = 4000 WHERE scope = 'catalog'");
  expect((await a.http('GET', '/events')).status).toBe(429);
  expect((await a.http('GET', '/promotions')).status).toBe(200);
  await db.query(
    `INSERT INTO request_budget_windows (scope, subject, expires_at, admitted)
     SELECT 'hold', lpad(n::text, 64, '0'), clock_timestamp() - interval '2 minutes', 1
     FROM generate_series(1, 1001) AS n`,
  );
  expect(await budgets.cleanup()).toBe(1000);
  expect(await budgets.cleanup()).toBe(1);
  expect(
    (await db.query("SELECT count(*) AS n FROM request_budget_windows WHERE scope = 'catalog'"))
      .rows[0].n,
  ).toBe(2);
});

const benchmarkTest = process.env.RUN_CATALOG_BENCHMARK === 'true' ? test : test.skip;
benchmarkTest(
  'compares enabled and disabled catalog requests across two API processes',
  async () => {
    const [a, b] = await Promise.all([actor(), actor()]);
    delete process.env.REQUEST_BUDGETS;
    let c: Actor, d: Actor;
    try {
      [c, d] = await Promise.all([actor(), actor()]);
    } finally {
      process.env.REQUEST_BUDGETS = 'postgres';
    }
    async function sample(pair: [Actor, Actor]) {
      const latencies: number[] = [];
      for (let round = 0; round < 20; round++) {
        await Promise.all(
          Array.from({ length: 8 }, async (_, i) => {
            const start = performance.now();
            const response = await pair[i % 2].http('GET', i % 4 < 2 ? '/events' : '/promotions');
            latencies.push(performance.now() - start);
            expect(response.status).toBe(200);
          }),
        );
      }
      return latencies;
    }
    await sample([a, b]);
    await sample([c, d]);
    const disabled = await sample([c, d]);
    const enabled = await sample([a, b]);
    const p95 = (times: number[]) =>
      times.sort((x, y) => x - y)[Math.ceil(times.length * 0.95) - 1].toFixed(2);
    console.info(
      `Catalog HTTP p95 in ms, ${enabled.length} samples per variant: off=${p95(disabled)} on=${p95(enabled)}`,
    );
  },
);

describe('mock human verification', () => {
  const initialMode = process.env.HUMAN_VERIFICATION;
  beforeEach(async () => {
    process.env.HUMAN_VERIFICATION = 'mock';
    await db.query('TRUNCATE consumed_verification_proofs');
  });
  afterEach(() => {
    if (initialMode === undefined) delete process.env.HUMAN_VERIFICATION;
    else process.env.HUMAN_VERIFICATION = initialMode;
  });

  async function holdRisk(who: Actor) {
    const body = await selection();
    for (let index = 0; index < 4; index++) {
      const response = await who.http('POST', '/holds', { ...body, pool_id: randomUUID() });
      expect(response.status).toBe(422);
    }
    return body;
  }

  test('login binds a single-use proof to bootstrap and normalized email', async () => {
    const [a, b] = await Promise.all([actor(), actor()]);
    const credentials = { email: buyerEmail, password: process.env.SEED_BUYER_PASSWORD };
    for (let index = 0; index < 3; index++)
      expect((await login(a, buyerEmail, 'fictional-wrong-password')).status).toBe(401);
    a.csrf = (await a.http('GET', '/auth/csrf')).body.csrf_token;
    b.csrf = (await b.http('GET', '/auth/csrf')).body.csrf_token;
    const required = await a.http('POST', '/auth/login', credentials);
    expect(required.status).toBe(403);
    expect(required.body.error.code).toBe('VERIFICATION_REQUIRED');
    expect(required.headers['set-cookie']).toBeUndefined();
    const { challenge } = required.body.error.details;
    expect((await b.http('POST', mockPath, { challenge })).body.error.code).toBe(
      'VERIFICATION_INVALID',
    );
    expect(
      (await a.http('POST', mockPath, { challenge }, undefined, 'bad-csrf')).body.error.code,
    ).toBe('CSRF_REJECTED');
    const exchange = await a.http('POST', mockPath, { challenge });
    expect(exchange.status).toBe(200);
    const headers = { 'X-Human-Verification': exchange.body.proof };
    const wrongEmail = await a.http(
      'POST',
      '/auth/login',
      { ...credentials, email: 'buyer2@example.test' },
      undefined,
      a.csrf,
      headers,
    );
    expect(wrongEmail.body.error.code).toBe('VERIFICATION_REQUIRED');
    shareSession(a, b);
    const responses = await Promise.all(
      [a, b].map((instance) =>
        instance.http(
          'POST',
          '/auth/login',
          { ...credentials, email: ` ${buyerEmail.toUpperCase()} ` },
          undefined,
          instance.csrf,
          headers,
        ),
      ),
    );
    expect(responses.map((result) => result.status).sort()).toEqual([200, 403]);
    expect(
      (await db.query('SELECT count(*) AS n FROM consumed_verification_proofs')).rows[0].n,
    ).toBe(1);
  });

  test('holds bind proof to session, action and exact selection and replay the committed result', async () => {
    const [a, b] = await Promise.all([actor(buyerEmail), actor(buyerEmail)]);
    expect(a.child.pid).not.toBe(b.child.pid);
    const body = await holdRisk(a);
    const key = randomUUID();
    const denied = await a.http('POST', '/holds', body, key);
    expect(denied.status).toBe(403);
    const { challenge } = denied.body.error.details;
    expect(
      (await db.query('SELECT 1 FROM idempotency_records WHERE key = $1', [key])).rowCount,
    ).toBe(0);
    expect((await b.http('POST', mockPath, { challenge })).body.error.code).toBe(
      'VERIFICATION_INVALID',
    );
    expect(
      (
        await a.http('POST', mockPath, { challenge }, undefined, a.csrf, {
          Origin: 'https://other.example.test',
        })
      ).body.error.code,
    ).toBe('CSRF_REJECTED');
    const proof = (await a.http('POST', mockPath, { challenge })).body.proof as string;
    expect((await a.http('POST', mockPath, { challenge })).body.proof).toBe(proof);
    const headers = { 'X-Human-Verification': proof };
    const rejected = await Promise.all([
      a.http('POST', '/holds', body, key, a.csrf, { 'X-Human-Verification': `${proof}0` }),
      b.http('POST', '/holds', body, key, b.csrf, headers),
      a.http(
        'POST',
        '/holds',
        { ...body, selection: { mode: 'STANDING', quantity: 2 } },
        key,
        a.csrf,
        headers,
      ),
      a.http('POST', '/holds', body, randomUUID(), a.csrf, headers),
    ]);
    expect(rejected.map((result) => result.body.error.code)).toEqual(
      Array(4).fill('VERIFICATION_REQUIRED'),
    );
    const loginActor = await actor();
    loginActor.csrf = (await loginActor.http('GET', '/auth/csrf')).body.csrf_token;
    const wrongAction = await loginActor.http(
      'POST',
      '/auth/login',
      { email: buyerEmail, password: process.env.SEED_BUYER_PASSWORD },
      undefined,
      loginActor.csrf,
      headers,
    );
    expect(wrongAction.body.error.code).toBe('VERIFICATION_REQUIRED');
    shareSession(a, b);
    const created = await Promise.all(
      [a, b].map((instance) => instance.http('POST', '/holds', body, key, instance.csrf, headers)),
    );
    expect(created.map((result) => result.status)).toEqual([201, 201]);
    expect(
      created.filter((result) => result.headers['idempotency-replayed'] === 'true'),
    ).toHaveLength(1);
    expect(created[0].body).toEqual(created[1].body);
    const replay = await b.http('POST', '/holds', body, key);
    expect(replay.body).toEqual(created[0].body);
    expect(replay.headers['idempotency-replayed']).toBe('true');
    expect(
      (await db.query('SELECT 1 FROM payment_attempts WHERE hold_id = $1', [replay.body.hold_id]))
        .rowCount,
    ).toBe(0);
    expect((await a.http('POST', `/holds/${replay.body.hold_id}/release`, {})).status).toBe(200);
  });

  test('expired proof and mock exchange timeout leave existing checkout and recovery available', async () => {
    const a = await actor(buyerEmail);
    const body = await selection();
    const original = await a.http('POST', '/holds', body);
    expect(original.status).toBe(201);
    for (let index = 0; index < 3; index++)
      expect((await a.http('POST', '/holds', { ...body, pool_id: randomUUID() })).status).toBe(422);
    const key = randomUUID();
    const required = await a.http('POST', '/holds', body, key);
    const { challenge } = required.body.error.details;
    const valid = await a.http('POST', mockPath, { challenge });
    expect(valid.status).toBe(200);
    await a.arm([], new Date(Date.now() + 130_000).toISOString());
    expect((await a.http('POST', mockPath, { challenge })).body.error.code).toBe(
      'VERIFICATION_EXPIRED',
    );
    const expired = await a.http('POST', '/holds', body, key, a.csrf, {
      'X-Human-Verification': valid.body.proof,
    });
    expect(expired.body.error.code).toBe('VERIFICATION_REQUIRED');
    expect(
      (await db.query('SELECT count(*) AS n FROM consumed_verification_proofs')).rows[0].n,
    ).toBe(0);
    await a.arm([{ name: 'verification.mockExchange', sql: 'SELECT pg_sleep(4)' }]);
    const outage = await a.http('POST', mockPath, { challenge });
    expect(outage.status).toBe(503);
    expect(outage.body.error.retryable).toBe(true);
    expect((await a.http('GET', '/events')).status).toBe(200);
    const checkout = await a.http('POST', `/holds/${original.body.hold_id}/checkout`, {
      expected_total_minor: original.body.total_minor,
      currency: original.body.currency,
      expected_profile_version: a.user.profile_version,
    });
    expect(checkout.status).toBe(202);
    expect(checkout.body.expires_at).toBe(original.body.expires_at);
    await db.query(
      'UPDATE simulator_outcomes SET due_at = clock_timestamp() WHERE attempt_id = $1',
      [checkout.body.attempt_id],
    );
    await new Recovery(db, new Booking(db)).tick();
    expect((await a.http('GET', `/bookings/${checkout.body.booking_id}`)).status).toBe(200);
    expect(
      (await db.query('SELECT status FROM bookings WHERE id = $1', [checkout.body.booking_id]))
        .rows[0].status,
    ).toBe('CONFIRMED');
    expect((await a.http('POST', '/auth/logout', {})).status).toBe(204);
  });

  test('mock startup rejects invalid configuration and the disabled exchange is absent', async () => {
    const original = process.env;
    const config = jest.replaceProperty(process, 'env', { ...original, NODE_ENV: 'production' });
    try {
      expect(() => new HumanVerification(db)).toThrow('Mock verification requires');
      config.replaceValue({ ...original, DATABASE_URL: 'invalid-local-fixture' });
      expect(() => new HumanVerification(db)).toThrow('Mock verification requires');
    } finally {
      config.restore();
    }
    delete process.env.HUMAN_VERIFICATION;
    const a = await actor();
    expect((await a.http('POST', mockPath, {})).status).toBe(404);
  });
});

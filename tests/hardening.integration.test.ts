import { randomUUID } from 'node:crypto';
import { Database } from '../apps/api/src/db';
import { HumanVerification } from '../apps/api/src/human-verification';
import { Policy } from '../apps/api/src/policy';
import { PolicyRepository } from '../apps/api/src/policy-repository';
import { RequestBudgets } from '../apps/api/src/request-budgets';
import { Telemetry } from '../apps/api/src/telemetry';
import { reconcile } from '../db/scripts/reconcile';
import { seed } from '../db/scripts/seed';
import { publishPolicies } from '../db/scripts/policies';
import { Actor } from './support/m3-harness';

let db: Database;
const actors: Actor[] = [];

async function actor(email?: string) {
  const instance = new Actor();
  actors.push(instance);
  return instance.ready(email);
}

beforeAll(async () => {
  if (
    process.env.NODE_ENV !== 'test' ||
    new URL(process.env.DATABASE_URL!).pathname !== '/ticketflow_test'
  )
    throw new Error('Disposable database required.');
  db = new Database();
  await seed(db);
  await publishPolicies(db);
});

afterEach(async () => {
  await Promise.all(actors.splice(0).map((a) => a.kill()));
  jest.restoreAllMocks();
  expect(await reconcile(db)).toEqual({ consistent: true, violations: [] });
});

afterAll(async () => {
  await db?.pool.end();
});

test('trusted proxy attribution honors valid IP only from configured proxy peer', () => {
  jest.replaceProperty(process, 'env', {
    ...process.env,
    TRUSTED_PROXY_IPS: '127.0.0.1, 10.0.0.5',
    TRUSTED_PROXY_HEADER: 'x-ticketflow-client-ip',
  });
  const budgets = new RequestBudgets(db);
  expect(
    budgets.clientSource({
      socket: { remoteAddress: '::ffff:127.0.0.1' } as any,
      headers: { 'x-ticketflow-client-ip': '203.0.113.42' },
    }),
  ).toBe('203.0.113.42');
  expect(
    budgets.clientSource({
      socket: { remoteAddress: '198.51.100.9' } as any,
      headers: { 'x-ticketflow-client-ip': '203.0.113.42' },
    }),
  ).toBe('198.51.100.9');
  expect(
    budgets.clientSource({
      socket: { remoteAddress: '10.0.0.5' } as any,
      headers: { 'x-ticketflow-client-ip': 'not-an-ip' },
    }),
  ).toBe('10.0.0.5');
});

test('CATALOG_BUDGET_MODE=edge skips PostgreSQL counter writes on catalog GETs while guarding login', async () => {
  await db.query('TRUNCATE request_budget_windows');
  jest.replaceProperty(process, 'env', {
    ...process.env,
    REQUEST_BUDGETS: 'postgres',
    CATALOG_BUDGET_MODE: 'edge',
  });
  const a = await actor();
  expect((await a.http('GET', '/events')).status).toBe(200);
  expect((await a.http('GET', '/promotions')).status).toBe(200);
  const catalogRows = await db.query(
    "SELECT count(*)::int AS n FROM request_budget_windows WHERE scope = 'catalog'",
  );
  expect(catalogRows.rows[0].n).toBe(0);

  const csrf = (await a.http('GET', '/auth/csrf')).body.csrf_token;
  const login = await a.http(
    'POST',
    '/auth/login',
    { email: 'buyer@example.test', password: process.env.SEED_BUYER_PASSWORD },
    undefined,
    csrf,
  );
  expect(login.status).toBe(200);
  const loginRows = await db.query(
    "SELECT count(*)::int AS n FROM request_budget_windows WHERE scope LIKE 'login_%'",
  );
  expect(loginRows.rows[0].n).toBe(3);
});

test('production Turnstile startup guard enforces HTTPS, secure cookies, distinct widget origin, and real keys', () => {
  const validProd: NodeJS.ProcessEnv = {
    ...process.env,
    NODE_ENV: 'production',
    REQUEST_BUDGETS: 'postgres',
    HOLD_LIMITER: 'off',
    HUMAN_VERIFICATION: 'turnstile',
    COOKIE_SECURE: 'true',
    APP_ORIGIN: 'https://ticketflow.example.com',
    TURNSTILE_WIDGET_ORIGIN: 'https://verify.ticketflow.example.com',
    TURNSTILE_SITE_KEY: '0x4AAAAAAA_live_site_key_12345',
    TURNSTILE_SECRET_KEY: '0x4AAAAAAA_live_secret_key_67890',
  };
  const env = jest.replaceProperty(process, 'env', validProd);
  try {
    expect(() => new HumanVerification(db)).not.toThrow();

    env.replaceValue({ ...validProd, COOKIE_SECURE: 'false' });
    expect(() => new HumanVerification(db)).toThrow('Production Turnstile requires');

    env.replaceValue({ ...validProd, APP_ORIGIN: 'http://ticketflow.example.com' });
    expect(() => new HumanVerification(db)).toThrow('Production Turnstile requires');

    env.replaceValue({ ...validProd, TURNSTILE_WIDGET_ORIGIN: 'https://ticketflow.example.com' });
    expect(() => new HumanVerification(db)).toThrow('Invalid Turnstile verification');

    env.replaceValue({ ...validProd, TURNSTILE_SITE_KEY: '1x00000000000000000000AA' });
    expect(() => new HumanVerification(db)).toThrow('Production Turnstile requires');

    env.replaceValue({ ...validProd, HUMAN_VERIFICATION: 'mock' });
    expect(() => new HumanVerification(db)).toThrow('Mock verification requires');
  } finally {
    env.restore();
  }
});

test('performance_seats covering and partial indexes exist and support availability queries', async () => {
  const indexes = (
    await db.query(
      `SELECT indexname FROM pg_indexes
       WHERE tablename = 'performance_seats'
         AND indexname IN (
           'performance_seats_pool_availability_idx',
           'performance_seats_pool_available_order_idx'
         )
       ORDER BY indexname`,
    )
  ).rows.map((row) => row.indexname);
  expect(indexes).toEqual([
    'performance_seats_pool_availability_idx',
    'performance_seats_pool_available_order_idx',
  ]);
  const a = await actor();
  const events = await a.http('GET', '/events?q=An%20Evening%20in%20Motion');
  const target = events.body.items.find((e: any) => e.title === 'An Evening in Motion');
  const detail = await a.http('GET', `/events/${target.id}`);
  const pid = detail.body.performances[0].id;
  const avail = await a.http('GET', `/performances/${pid}/availability`);
  expect(avail.status).toBe(200);
  expect(avail.body.pools.length).toBeGreaterThan(0);
  expect(avail.body.seats.length).toBeGreaterThan(0);
});

test('guarded policy synthesis returns cited summary and falls back deterministically to source extracts on failure', async () => {
  const buyerId = (await db.query("SELECT id FROM users WHERE email='buyer@example.test'")).rows[0]
    .id;
  await db.query('TRUNCATE policy_request_windows');
  const repo = new PolicyRepository(db);
  const telemetry = new Telemetry();

  const okPolicy = new Policy(db, repo, telemetry, {
    generate: async (_q, extract) => ({
      status: 'GENERATED',
      duration_ms: 12,
      output: {
        outcome: 'ANSWER',
        claims: [
          {
            text: 'Ticket holds last 10 minutes, capped at the performance start time.',
            citation_ids: [extract.citations[0].chunk_id],
          },
        ],
        reason: 'Supported by approved policy evidence.',
      },
    }),
  });
  const synthesized = await okPolicy.answer(buyerId, { question: 'How long does a hold last?' });
  expect(synthesized.outcome).toBe('ANSWER');
  expect(synthesized.mode).toBe('SYNTHESIZED');
  expect(synthesized.reason).toBe('SYNTHESIZED_CITED');
  expect(synthesized.citations.length).toBeGreaterThan(0);

  const failedPolicy = new Policy(db, repo, telemetry, {
    generate: async () => ({
      status: 'FAILED',
      failure: 'PROVIDER_HTTP_ERROR',
      http_status: 503,
      duration_ms: 40,
    }),
  });
  const fallback = await failedPolicy.answer(buyerId, { question: 'How long does a hold last?' });
  expect(fallback.outcome).toBe('ANSWER');
  expect(fallback.mode).toBe('EXTRACTIVE');
  expect(fallback.reason).toBe('CITED_EXTRACTS_FALLBACK');
  expect(fallback.citations.length).toBeGreaterThan(0);

  const snap = telemetry.snapshot('edge', 'off');
  expect(snap.policy.synthesized_answers).toBe(1);
  expect(snap.policy.synthesis_fallbacks).toBe(1);
});

test('admin forecast API, interactive simulator, operations telemetry, and opt-in demo buyer auth enforce boundaries', async () => {
  const [admin, buyer] = await Promise.all([actor(), actor('buyer@example.test')]);
  const adminCsrf = (await admin.http('GET', '/auth/csrf')).body.csrf_token;
  const adminLogin = await admin.http(
    'POST',
    '/auth/login',
    { email: 'admin@example.test', password: process.env.SEED_ADMIN_PASSWORD },
    undefined,
    adminCsrf,
  );
  expect(adminLogin.status).toBe(200);
  admin.csrf = adminLogin.body.csrf_token;
  admin.user = adminLogin.body.user;
  expect((await buyer.http('GET', '/admin/forecasts')).status).toBe(403);
  const report = await admin.http('GET', '/admin/forecasts');
  expect(report.status).toBe(200);
  expect(report.body.version).toBe('forecast-v1');
  expect(report.body.holdout.example.intervalMin).toBeLessThanOrEqual(
    report.body.holdout.example.intervalMax,
  );

  const sim = await admin.http('POST', '/admin/forecasts/simulate', {
    category: 'CONCERT',
    age: 21,
    capacity: 240,
    earlier: 30,
    recent: 22,
  });
  expect(sim.status).toBe(200);
  expect(sim.body.remaining).toBe(188);
  expect(sim.body.interval_min).toBeLessThanOrEqual(sim.body.candidate);
  expect(sim.body.candidate).toBeLessThanOrEqual(sim.body.interval_max);
  expect(sim.body.analogues).toBe(5);

  const badSim = await admin.http('POST', '/admin/forecasts/simulate', {
    category: 'CONCERT',
    age: 21,
    capacity: 50,
    earlier: 30,
    recent: 25,
  });
  expect(badSim.status).toBe(422);

  const ops = await admin.http('GET', '/admin/operations');
  expect(ops.status).toBe(200);
  expect(ops.body.telemetry.http.requests_total).toBeGreaterThan(0);
  expect(ops.body.telemetry.db_pool.total).toBeGreaterThanOrEqual(1);

  const guest = await actor();
  const csrf = (await guest.http('GET', '/auth/csrf')).body;
  expect(csrf.demo_mode).toBe(false);
  expect(
    (await guest.http('POST', '/auth/demo-buyer', {}, undefined, csrf.csrf_token)).status,
  ).toBe(404);

  jest.replaceProperty(process, 'env', { ...process.env, PUBLIC_DEMO_MODE: 'true' });
  const demoActor = await actor();
  const demoCsrf = (await demoActor.http('GET', '/auth/csrf')).body;
  expect(demoCsrf.demo_mode).toBe(true);
  const demoLogin = await demoActor.http(
    'POST',
    '/auth/demo-buyer',
    {},
    undefined,
    demoCsrf.csrf_token,
  );
  expect(demoLogin.status).toBe(200);
  expect(demoLogin.body.user.email).toBe('buyer@example.test');
  expect(demoLogin.body.user.role).toBe('BUYER');

  // Verify concierge option returns event_id for direct seat-map navigation.
  const search = await buyer.http('POST', '/concierge/options', {
    quantity: 1,
    seating: 'ANY',
    event: 'An Evening in Motion',
  });
  expect(search.status).toBe(200);
  expect(typeof search.body.options[0].event_id).toBe('string');
  expect(search.body.options[0].event_id).not.toBe(randomUUID());
});

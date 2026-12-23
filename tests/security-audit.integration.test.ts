import { execFileSync } from 'node:child_process';
import { resolve } from 'node:path';
import { Database } from '../apps/api/src/db';
import { cookies } from '../apps/api/src/identity';
import { policyBoundary } from '../apps/api/src/policy';
import { LocalFeatureEmbedder } from '../apps/api/src/policy-embeddings';
import { RedisExperiments } from '../apps/api/src/redis-experiments';
import { RequestBudgets, signProxyClientIp } from '../apps/api/src/request-budgets';
import { verifyTurnstile } from '../apps/api/src/turnstile';
import { EmbeddedWorkerHost } from '../apps/api/src/worker-loop';
import { eventInput, loginInput } from '../packages/contracts/src';
import {
  extractEdgeClientIp,
  maxRequestBodyBytes,
  readBoundedBody,
} from '../apps/web/app/api-proxy-guards';
import {
  buildMainAppCsp,
  isHttpsAppOrigin,
  isWidgetOriginHost,
  normalizeHostHeader,
} from '../apps/web/app/host-isolation';
import {
  DELETE as proxyDelete,
  GET as proxyGet,
  PATCH as proxyPatch,
  POST as proxyPost,
} from '../apps/web/app/api/[...path]/route';
import { GET as widgetGet } from '../apps/web/app/verification-widget/route';
import { proxy as webProxy } from '../apps/web/proxy';
import { reconcile } from '../db/scripts/reconcile';
import { seed } from '../db/scripts/seed';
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
});

afterEach(async () => {
  await Promise.all(actors.splice(0).map((a) => a.kill()));
  jest.restoreAllMocks();
  expect(await reconcile(db)).toEqual({ consistent: true, violations: [] });
});

afterAll(async () => {
  await db?.pool.end();
});

test('proxy IP extraction ignores spoofed forwarded headers outside Vercel and trusts only platform edge headers', () => {
  const spoofed = new Headers({
    'x-forwarded-for': '203.0.113.10, 198.51.100.1',
    'x-real-ip': '203.0.113.11',
    'x-vercel-forwarded-for': '203.0.113.12',
  });
  // Outside Vercel with no explicit edge header configured: never sign spoofable headers.
  expect(extractEdgeClientIp(spoofed, {})).toBeUndefined();

  // On Vercel: trust only x-vercel-forwarded-for; ignore x-forwarded-for / x-real-ip.
  expect(extractEdgeClientIp(spoofed, { VERCEL: '1' })).toBe('203.0.113.12');
  expect(
    extractEdgeClientIp(
      new Headers({ 'x-forwarded-for': '203.0.113.10', 'x-real-ip': '203.0.113.11' }),
      { VERCEL: '1' },
    ),
  ).toBeUndefined();

  // Self-hosted reverse proxy: honor explicitly declared edge header only.
  expect(
    extractEdgeClientIp(new Headers({ 'cf-connecting-ip': '198.51.100.25' }), {
      EDGE_CLIENT_IP_HEADER: 'cf-connecting-ip',
    }),
  ).toBe('198.51.100.25');
});

test('widget host isolation normalizes case, default ports, and x-forwarded-host and builds dynamic CSP', async () => {
  const hostedEnv = {
    NODE_ENV: 'production' as const,
    APP_ORIGIN: 'https://ticketflow.example.com',
    TURNSTILE_WIDGET_ORIGIN: 'https://verify.example.com',
  };
  expect(normalizeHostHeader('VERIFY.EXAMPLE.COM:443', 'https:')).toBe('verify.example.com');
  expect(normalizeHostHeader('verify.example.com/evil', 'https:')).toBeNull();
  expect(normalizeHostHeader('verify.example.com\\evil', 'https:')).toBeNull();
  expect(isHttpsAppOrigin(hostedEnv)).toBe(true);
  expect(isHttpsAppOrigin({ APP_ORIGIN: 'http://localhost:3000' })).toBe(false);

  for (const headers of [
    new Headers({ host: 'verify.example.com' }),
    new Headers({ host: 'VERIFY.EXAMPLE.COM' }),
    new Headers({ host: 'verify.example.com:443' }),
    new Headers({ host: 'ticketflow.example.com', 'x-forwarded-host': 'VERIFY.EXAMPLE.COM:443' }),
  ]) {
    expect(isWidgetOriginHost(headers, hostedEnv, true)).toBe(true);
    expect(isWidgetOriginHost(headers, hostedEnv, false)).toBe(true);
  }
  expect(isWidgetOriginHost(new Headers({ host: 'ticketflow.example.com' }), hostedEnv, true)).toBe(
    false,
  );

  const cspWithWidget = buildMainAppCsp(hostedEnv);
  expect(cspWithWidget).toContain("frame-ancestors 'none'");
  expect(cspWithWidget).toContain("object-src 'none'");
  expect(cspWithWidget).toContain('frame-src https://verify.example.com');
  expect(cspWithWidget).not.toContain('unsafe-eval');

  const cspWithoutWidget = buildMainAppCsp({ NODE_ENV: 'production' });
  expect(cspWithoutWidget).toContain("frame-src 'none'");

  jest.replaceProperty(process, 'env', { ...process.env, ...hostedEnv });
  const blockedRoot = webProxy({
    headers: new Headers({ host: 'verify.example.com' }),
    nextUrl: new URL('https://verify.example.com/'),
  } as any);
  expect(blockedRoot.status).toBe(404);

  const appRoot = webProxy({
    headers: new Headers({ host: 'ticketflow.example.com' }),
    nextUrl: new URL('https://ticketflow.example.com/'),
  } as any);
  expect(appRoot.headers.get('content-security-policy')).toContain(
    'frame-src https://verify.example.com',
  );
  expect(appRoot.headers.get('strict-transport-security')).toContain('max-age=31536000');

  const blockedApi = await proxyGet(
    new Request('https://verify.example.com/api/v1/events', {
      headers: { host: 'VERIFY.EXAMPLE.COM:443' },
    }),
    { params: Promise.resolve({ path: ['v1', 'events'] }) },
  );
  expect(blockedApi.status).toBe(404);

  const widgetHeaderCases: Record<string, string>[] = [
    { host: 'VERIFY.EXAMPLE.COM:443' },
    { host: 'internal.vercel.app', 'x-forwarded-host': 'verify.example.com' },
  ];
  for (const headers of widgetHeaderCases) {
    const okWidget = widgetGet(
      new Request('https://verify.example.com/verification-widget', { headers }),
    );
    expect(okWidget.status).toBe(200);
    expect(okWidget.headers.get('content-security-policy')).toContain(
      'frame-ancestors https://ticketflow.example.com',
    );
    expect(okWidget.headers.get('strict-transport-security')).toContain('max-age=31536000');
  }

  const wrongHostWidget = widgetGet(
    new Request('https://ticketflow.example.com/verification-widget', {
      headers: { host: 'ticketflow.example.com' },
    }),
  );
  expect(wrongHostWidget.status).toBe(404);
});

test('Next.js API proxy enforces body size limits, v1 path scope, and allowed HTTP methods', async () => {
  expect(maxRequestBodyBytes(['v1', 'auth', 'login'])).toBe(4096);
  expect(maxRequestBodyBytes(['v1', 'holds'])).toBe(65536);
  expect(maxRequestBodyBytes(['v1', 'admin', 'events'])).toBe(1048576);

  // Stream exceeding limit without Content-Length is cancelled and rejected with tooLarge.
  const bigStream = new ReadableStream({
    start(controller) {
      controller.enqueue(new Uint8Array(3000));
      controller.enqueue(new Uint8Array(3000));
      controller.close();
    },
  });
  const streamed = await readBoundedBody(
    new Request('http://localhost:3000/api/v1/auth/login', {
      method: 'POST',
      body: bigStream,
      duplex: 'half',
    } as RequestInit),
    4096,
  );
  expect(streamed.tooLarge).toBe(true);

  const oversized = await proxyPost(
    new Request('http://localhost:3000/api/v1/auth/login', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ email: 'buyer@example.test', password: 'x'.repeat(4500) }),
    }),
    { params: Promise.resolve({ path: ['v1', 'auth', 'login'] }) },
  );
  expect(oversized.status).toBe(413);

  const badVersion = await proxyGet(new Request('http://localhost:3000/api/v2/events'), {
    params: Promise.resolve({ path: ['v2', 'events'] }),
  });
  expect(badVersion.status).toBe(400);

  const traversal = await proxyGet(new Request('http://localhost:3000/api/v1/..'), {
    params: Promise.resolve({ path: ['v1', '..'] }),
  });
  expect(traversal.status).toBe(400);

  expect((await proxyDelete()).status).toBe(405);
  const patchRes = await proxyPatch();
  expect(patchRes.status).toBe(405);
  expect(patchRes.headers.get('x-request-id')).toBeTruthy();
  expect((await patchRes.json()).request_id).toBe(patchRes.headers.get('x-request-id'));
});

test('Next.js API proxy signs verified Vercel IPs, forwards multi-Set-Cookie/204, and handles mid-stream upstream failures', async () => {
  const secret = 'proxy-hmac-secret-at-least-32-chars-0001';
  jest.replaceProperty(process, 'env', {
    ...process.env,
    VERCEL: '1',
    TRUSTED_PROXY_SECRET: secret,
    API_INTERNAL_URL: 'http://api.internal:3001',
  });
  let seenHeaders: Headers | undefined;
  const fetchSpy = jest.spyOn(globalThis, 'fetch').mockImplementation(async (_url, init) => {
    seenHeaders = new Headers(init?.headers);
    const headers = new Headers({ 'content-type': 'application/json', 'x-request-id': 'req-1' });
    headers.append('set-cookie', 'tf_session=abc; Path=/; HttpOnly');
    headers.append('set-cookie', 'tf_csrf=def; Path=/');
    return new Response(JSON.stringify({ ok: true }), { status: 200, headers });
  });

  const okRes = await proxyGet(
    new Request('https://ticketflow.example.com/api/v1/auth/csrf', {
      headers: { 'x-vercel-forwarded-for': '203.0.113.55' },
    }),
    { params: Promise.resolve({ path: ['v1', 'auth', 'csrf'] }) },
  );
  expect(okRes.status).toBe(200);
  expect(okRes.headers.getSetCookie()).toHaveLength(2);
  const sentIp = seenHeaders?.get('x-ticketflow-client-ip');
  const sentTs = Number(seenHeaders?.get('x-ticketflow-proxy-ts'));
  expect(sentIp).toBe('203.0.113.55');
  expect(seenHeaders?.get('x-ticketflow-proxy-sig')).toBe(
    signProxyClientIp(secret, '203.0.113.55', sentTs),
  );

  // 204 returns null body without throwing.
  fetchSpy.mockResolvedValueOnce(new Response(null, { status: 204 }));
  const emptyRes = await proxyPost(
    new Request('https://ticketflow.example.com/api/v1/auth/logout', {
      method: 'POST',
      body: '{}',
    }),
    { params: Promise.resolve({ path: ['v1', 'auth', 'logout'] }) },
  );
  expect(emptyRes.status).toBe(204);

  // Mid-body upstream read failure returns structured 503 with request_id.
  fetchSpy.mockResolvedValueOnce({
    status: 200,
    headers: new Headers(),
    arrayBuffer: () => Promise.reject(new Error('stream aborted')),
  } as unknown as Response);
  const abortRes = await proxyGet(new Request('https://ticketflow.example.com/api/v1/events'), {
    params: Promise.resolve({ path: ['v1', 'events'] }),
  });
  expect(abortRes.status).toBe(503);
  const abortBody = await abortRes.json();
  expect(abortBody.error.code).toBe('DEPENDENCY_UNAVAILABLE');
  expect(abortBody.request_id).toBe(abortRes.headers.get('x-request-id'));
});

test('verifyTurnstile rejects non-2xx, malformed JSON, provider errors, clock skew, and mismatched action/cdata', async () => {
  const expected = {
    hostname: 'verify.example.com',
    action: 'hold',
    id: '11111111-1111-4111-8111-111111111111',
    now: Date.parse('2026-12-15T10:00:00.000Z'),
  };
  const fetchSpy = jest.spyOn(globalThis, 'fetch');

  fetchSpy.mockResolvedValueOnce(new Response('bad gateway', { status: 502 }));
  await expect(verifyTurnstile('secret', 'tok', expected)).rejects.toMatchObject({
    status: 503,
    code: 'VERIFICATION_UNAVAILABLE',
  });

  fetchSpy.mockResolvedValueOnce(new Response(JSON.stringify({ ok: true }), { status: 200 }));
  await expect(verifyTurnstile('secret', 'tok', expected)).rejects.toMatchObject({
    status: 503,
    code: 'VERIFICATION_UNAVAILABLE',
  });

  fetchSpy.mockResolvedValueOnce(
    new Response(JSON.stringify({ success: false, 'error-codes': ['internal-error'] }), {
      status: 200,
    }),
  );
  await expect(verifyTurnstile('secret', 'tok', expected)).rejects.toMatchObject({
    status: 503,
    code: 'VERIFICATION_UNAVAILABLE',
  });

  for (const payload of [
    {
      success: true,
      hostname: expected.hostname,
      action: 'login',
      cdata: expected.id,
      challenge_ts: '2026-12-15T09:59:30.000Z',
    },
    {
      success: true,
      hostname: expected.hostname,
      action: expected.action,
      cdata: 'wrong-id',
      challenge_ts: '2026-12-15T09:59:30.000Z',
    },
    {
      success: true,
      hostname: expected.hostname,
      action: expected.action,
      cdata: expected.id,
      challenge_ts: '2026-12-15T09:50:00.000Z', // >5m old
    },
    {
      success: true,
      hostname: expected.hostname,
      action: expected.action,
      cdata: expected.id,
      challenge_ts: '2026-12-15T10:01:00.000Z', // >30s future
    },
  ]) {
    fetchSpy.mockResolvedValueOnce(new Response(JSON.stringify(payload), { status: 200 }));
    await expect(verifyTurnstile('secret', 'tok', expected)).rejects.toMatchObject({
      status: 403,
      code: 'VERIFICATION_INVALID',
    });
  }
});

test('verification challenge/exchange budgets throttle abuse, EmbeddedWorkerHost stops cleanly, RedisExperiments degrades safely, and reset-demo resets transient state', async () => {
  await db.query('TRUNCATE request_budget_windows');
  jest.replaceProperty(process, 'env', { ...process.env, REQUEST_BUDGETS: 'postgres' });
  const budgets = new RequestBudgets(db);
  for (let i = 0; i < 20; i++) {
    await budgets.challenge('login', '203.0.113.9');
    await budgets.verificationExchange('login', '203.0.113.9');
  }
  await expect(budgets.challenge('login', '203.0.113.9')).rejects.toMatchObject({
    status: 429,
    code: 'RATE_LIMITED',
  });
  await expect(budgets.verificationExchange('login', '203.0.113.9')).rejects.toMatchObject({
    status: 429,
    code: 'RATE_LIMITED',
  });

  // EmbeddedWorkerHost invokes stop once on shutdown.
  const host = new EmbeddedWorkerHost();
  const stop = jest.fn().mockResolvedValue(undefined);
  host.attach({ stop });
  await host.beforeApplicationShutdown();
  await host.beforeApplicationShutdown();
  expect(stop).toHaveBeenCalledTimes(1);

  // RedisExperiments defaults off without touching Redis and fails open safely.
  const experiments = new RedisExperiments();
  const reports: string[] = [];
  expect(
    await experiments.catalog(
      '/api/v1/events',
      async () => ({ items: [] }),
      (s) => reports.push(s),
    ),
  ).toEqual({ items: [] });
  expect(reports).toEqual(['disabled']);
  expect(await experiments.limit('buyer-1')).toBe('disabled');

  // reset-demo guards reject local/perf DBs and resetTransientDemoState clears holds cleanly.
  const resetScript = resolve(__dirname, '../scripts/release/reset-demo.mjs');
  const scriptOut = execFileSync(
    process.execPath,
    [
      '--input-type=module',
      '-e',
      `
      import { pathToFileURL } from 'node:url';
      import { Pool } from 'pg';
      const mod = await import(pathToFileURL(process.env.RESET_SCRIPT).href);
      for (const bad of [
        'postgres://u:p@localhost:5432/prod',
        'postgres://u:p@perf-db:5432/ticketflow_m4',
        'postgres://u:p@db.supabase.co:5432/ticketflow_test',
      ]) {
        let threw = false;
        try { mod.assertHostedTarget(bad); } catch { threw = true; }
        if (!threw) throw new Error('Expected assertHostedTarget to reject ' + bad);
      }
      mod.assertHostedTarget('postgres://u:p@aws-0-ap-south-1.pooler.supabase.com:5432/postgres');
      const pool = new Pool({ connectionString: process.env.DATABASE_URL });
      const client = await pool.connect();
      try { await mod.resetTransientDemoState(client); } finally { client.release(); await pool.end(); }
      console.log('RESET_OK');
      `,
    ],
    { encoding: 'utf8', env: { ...process.env, RESET_SCRIPT: resetScript } },
  );
  expect(scriptOut.trim()).toBe('RESET_OK');
  expect(await reconcile(db)).toEqual({ consistent: true, violations: [] });
});

test('contract validation rejects dangerous URI schemes in cover_image_url', () => {
  const base = { title: 'Concert', description: 'Live music' };
  expect(
    eventInput.safeParse({ ...base, cover_image_url: 'https://example.com/a.jpg' }).success,
  ).toBe(true);
  for (const unsafe of [
    'javascript:alert(1)',
    'data:text/html,<script>alert(1)</script>',
    'file:///etc/passwd',
    'vbscript:msgbox(1)',
  ]) {
    expect(eventInput.safeParse({ ...base, cover_image_url: unsafe }).success).toBe(false);
  }
});

test('API strips X-Powered-By, enforces security headers, unconditional auth body limits, cookie safety, and strict input boundaries', async () => {
  const jar = cookies({
    headers: { cookie: '__proto__=polluted; tf_session=abc=123; constructor=bad' },
  } as any);
  expect(Object.getPrototypeOf(jar)).toBeNull();
  expect(jar.tf_session).toBe('abc=123');
  expect(({} as any).polluted).toBeUndefined();

  jest.replaceProperty(process, 'env', { ...process.env, REQUEST_BUDGETS: 'off' });
  const [guest, buyer, buyer2, admin] = await Promise.all([
    actor(),
    actor('buyer@example.test'),
    actor('buyer2@example.test'),
    actor(),
  ]);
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

  const events = await guest.http('GET', '/events');
  expect(events.status).toBe(200);
  expect(events.headers['x-powered-by']).toBeUndefined();
  expect(events.headers['x-content-type-options']).toBe('nosniff');
  expect(events.headers['x-frame-options']).toBe('DENY');
  expect(events.headers['referrer-policy']).toBe('no-referrer');
  expect(events.headers['cache-control']).toBe('no-store');

  // Unconditional 4 KiB limit on login even when REQUEST_BUDGETS=off.
  const csrf = (await guest.http('GET', '/auth/csrf')).body.csrf_token;
  const bigLogin = await guest.http(
    'POST',
    '/auth/login',
    { email: 'buyer@example.test', password: 'x'.repeat(4500) },
    undefined,
    csrf,
  );
  expect(bigLogin.status).toBe(413);

  // Oversized cursor, HPP duplicate limit, and SQLi-shaped search string are safely handled.
  expect((await guest.http('GET', `/events?cursor=${'a'.repeat(600)}`)).status).toBe(400);
  expect((await guest.http('GET', '/events?limit=5&limit=10')).status).toBe(400);
  const sqli = await guest.http('GET', `/events?q=${encodeURIComponent("' OR 1=1 --")}`);
  expect(sqli.status).toBe(200);
  expect(sqli.body.items).toEqual([]);

  // Mass assignment on profile update (attempting to elevate role or account_status) is rejected.
  const massAssign = await buyer.http('PUT', '/me/profile', {
    expected_profile_version: buyer.user.profile_version,
    full_name: 'Buyer One',
    phone_e164: '+14155552671',
    role: 'ADMIN',
  });
  expect(massAssign.status).toBe(422);

  // Admin cannot persist javascript: URL via event API.
  const badCover = await admin.http('POST', '/admin/events', {
    title: 'Test Event',
    description: 'Description',
    cover_image_url: 'javascript:alert(1)',
  });
  expect(badCover.status).toBe(422);

  // Cross-buyer IDOR on holds returns 404 (not 200 or 403).
  const pool = (
    await db.query(
      `SELECT p.id, p.performance_id, p.unit_price_minor, p.currency
       FROM inventory_pools p JOIN performances f ON f.id = p.performance_id
       WHERE p.allocation_mode='STANDING' AND p.available>=1
         AND f.status='PUBLISHED' AND f.sales_open_at<=clock_timestamp()
         AND f.sales_close_at>clock_timestamp() AND f.starts_at>clock_timestamp()
       ORDER BY f.starts_at LIMIT 1`,
    )
  ).rows[0];
  const hold = await buyer.http('POST', '/holds', {
    performance_id: pool.performance_id,
    pool_id: pool.id,
    selection: { mode: 'STANDING', quantity: 1 },
    expected_unit_price_minor: pool.unit_price_minor,
    currency: pool.currency,
  });
  expect(hold.status).toBe(201);
  expect((await buyer2.http('GET', `/holds/${hold.body.hold_id}`)).status).toBe(404);
  expect((await admin.http('GET', `/holds/${hold.body.hold_id}`)).status).toBe(403);
  expect((await buyer.http('POST', `/holds/${hold.body.hold_id}/release`, {})).status).toBe(200);
});

test('concierge options enforces per-buyer PostgreSQL request budget when REQUEST_BUDGETS=postgres', async () => {
  await db.query('TRUNCATE request_budget_windows');
  jest.replaceProperty(process, 'env', { ...process.env, REQUEST_BUDGETS: 'postgres' });
  const buyer = await actor('buyer@example.test');
  const payload = { event: 'An Evening in Motion', quantity: 1, seating: 'STANDING' };
  expect((await buyer.http('POST', '/concierge/options', payload)).status).toBe(200);
  await db.query(
    "UPDATE request_budget_windows SET admitted = 30 WHERE scope = 'concierge_options'",
  );
  const throttled = await buyer.http('POST', '/concierge/options', payload);
  expect(throttled.status).toBe(429);
  expect(throttled.body.error.code).toBe('RATE_LIMITED');
});

test('PostgreSQL RLS is enabled with default-deny on all application tables, Unicode email case-folding is rejected, and policy regexes resist ReDoS', async () => {
  const unprotected = (
    await db.query(
      `SELECT c.relname FROM pg_class c
       JOIN pg_namespace n ON n.oid = c.relnamespace
       WHERE n.nspname = 'public' AND c.relkind = 'r' AND c.relname <> 'pgmigrations'
         AND NOT c.relrowsecurity
       ORDER BY c.relname`,
    )
  ).rows;
  expect(unprotected).toEqual([]);
  const policies = (
    await db.query("SELECT policyname FROM pg_policies WHERE schemaname = 'public'")
  ).rows;
  expect(policies).toEqual([]);

  // Reject non-ASCII Unicode case-folding characters (e.g. Kelvin sign U+212A, dotted I U+0130).
  expect(loginInput.safeParse({ email: 'buyer@example.test', password: 'secret' }).success).toBe(
    true,
  );
  expect(
    loginInput.safeParse({ email: 'tic\u212Aet@example.test', password: 'secret' }).success,
  ).toBe(false);
  expect(
    loginInput.safeParse({ email: 'ADM\u0130N@example.test', password: 'secret' }).success,
  ).toBe(false);

  // Pathological 1,000-character strings must not trigger catastrophic backtracking.
  const pathological = 'create hold '.repeat(83).slice(0, 1000);
  const started = performance.now();
  const embedder = new LocalFeatureEmbedder();
  policyBoundary(pathological);
  await embedder.embedQuery(pathological);
  expect(performance.now() - started).toBeLessThan(50);
});

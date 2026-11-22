import { randomUUID } from 'node:crypto';
import { Catalog } from '../apps/api/src/catalog';
import { Database, DomainError } from '../apps/api/src/db';
import { HumanVerification } from '../apps/api/src/human-verification';
import { reconcile } from '../db/scripts/reconcile';
import { seed } from '../db/scripts/seed';
import { arcLayout } from '../packages/contracts/src/layout';
import { Actor } from './support/m3-harness';

const optionsPath = '/concierge/options';
const holdPath = '/concierge/holds';
const filters = { event: 'An Evening in Motion', quantity: 2, seating: 'STANDING' };
const buyer = 'buyer@example.test';
let db: Database;
const actors: Actor[] = [];

async function actor(email?: string) {
  const instance = new Actor();
  actors.push(instance);
  return instance.ready(email);
}

async function proposal(a: Actor, input = filters) {
  const result = await a.http('POST', optionsPath, input);
  expect(result.status).toBe(200);
  expect(result.body.options).toHaveLength(1);
  return result.body.options[0];
}

async function holdProof(a: Actor, approval: unknown, key: string) {
  const required = await a.http('POST', holdPath, approval, key);
  expect(required.body.error.code).toBe('VERIFICATION_REQUIRED');
  const result = await a.http('POST', '/auth/verification/mock', {
    challenge: required.body.error.details.challenge,
  });
  expect(result.status).toBe(200);
  return { 'X-Human-Verification': result.body.proof as string };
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

test('buyer filter choices group current show cities by title and support exact search', async () => {
  const catalog = new Catalog(db);
  const adminId = (await db.query("SELECT id FROM users WHERE role='ADMIN' LIMIT 1")).rows[0].id;
  const bengaluru = (await db.query("SELECT id FROM venues WHERE city='Bengaluru' LIMIT 1")).rows[0]
    .id;
  const pune = await catalog.saveVenue(adminId, null, {
    name: 'Filter Test Hall',
    address_line1: '1 Fictional Lane',
    address_line2: null,
    city: 'Pune',
    region: null,
    postal_code: null,
    country_code: 'IN',
    timezone: 'Asia/Kolkata',
    venue_type: 'AUDITORIUM',
  });
  const hour = 3_600_000;
  const now = Date.now();
  const at = (hours: number) => new Date(now + hours * hour).toISOString();
  for (const [title, venue, opens, closes, publish] of [
    ['Dropdown Concert', bengaluru, -3, 20, true],
    ['Dropdown Concert', pune.id, -3, 20, true],
    ['Dropdown Concert Encore', pune.id, -3, 20, true],
    ['Dropdown Future Show', pune.id, 5, 20, true],
    ['Dropdown Closed Show', pune.id, -3, -1, true],
    ['Dropdown Draft', pune.id, -3, 20, false],
  ] as const) {
    const event = await catalog.createEvent(adminId, { title, description: 'Fictional show' });
    const performance = await catalog.configure(adminId, event.id, null, {
      venue_id: venue,
      starts_at: at(24),
      sales_open_at: at(opens),
      sales_close_at: at(closes),
      ...arcLayout(
        {
          seated: 0,
          vip: 0,
          standing: 10,
          seatsPerRow: 8,
          vipPrice: 100000,
          standardPrice: 100000,
          standingPrice: 100000,
          stageLabel: 'STAGE',
        },
        randomUUID,
      ),
    });
    if (publish) await catalog.publish(performance.id, { expected_configuration_version: 1 });
  }
  const [a, guest] = await Promise.all([actor(buyer), actor()]);
  const filterPath = '/concierge/filters';
  expect((await guest.http('GET', filterPath)).status).toBe(401);
  const choices = await a.http('GET', filterPath);
  expect(choices.status).toBe(200);
  expect(
    choices.body.events.filter(({ title }: { title: string }) => title.startsWith('Dropdown')),
  ).toEqual([
    { title: 'Dropdown Concert', cities: ['Bengaluru', 'Pune'] },
    { title: 'Dropdown Concert Encore', cities: ['Pune'] },
  ]);
  const input = { city: 'pune', quantity: 2, seating: 'STANDING' };
  const exact = await a.http('POST', optionsPath, { ...input, event_title: 'Dropdown Concert' });
  expect(exact.status).toBe(200);
  expect(exact.body.options).toMatchObject([{ event_title: 'Dropdown Concert', city: 'Pune' }]);
  const partial = await a.http('POST', optionsPath, { ...input, event: 'dropdown concert' });
  expect(partial.status).toBe(200);
  expect(partial.body.options).toHaveLength(2);
});

test('buyer-only advisory search uses a fresh published snapshot and venue-local date', async () => {
  jest.replaceProperty(process, 'env', {
    ...process.env,
    CONCIERGE_HOLDS: 'off',
    HUMAN_VERIFICATION: 'off',
  });
  const [a, guest] = await Promise.all([actor(buyer), actor()]);
  expect((await guest.http('POST', optionsPath, filters)).status).toBe(401);
  expect((await a.http('POST', optionsPath, filters, undefined, 'bad-csrf')).status).toBe(403);
  expect((await a.http('POST', optionsPath, { ...filters, buyer_id: a.user.id })).status).toBe(422);
  const standing = await proposal(a);
  expect(standing.seats).toEqual([]);
  expect(standing.proposal).toBeNull();
  expect(standing.total_minor).toBe(150000);
  const localDate = new Intl.DateTimeFormat('fr-CA', {
    timeZone: standing.timezone,
    dateStyle: 'short',
  }).format(new Date(standing.starts_at));
  expect((await proposal(a, filters)).city).toBe('Bengaluru');
  const found = await a.http('POST', optionsPath, {
    ...filters,
    date: localDate,
    city: 'bengaluru',
    category: 'CONCERT',
    max_total_minor: 150000,
  });
  expect(found.body.options).toHaveLength(1);
  expect(
    (await a.http('POST', optionsPath, { ...filters, max_total_minor: 149999 })).body.options,
  ).toEqual([]);
  expect(
    (await a.http('POST', optionsPath, { ...filters, category: 'MOVIE' })).body.options,
  ).toEqual([]);
  const seated = await a.http('POST', optionsPath, { ...filters, seating: 'CONSECUTIVE' });
  expect(seated.body.options.length).toBeGreaterThan(0);
  for (const option of seated.body.options) {
    expect(option.seats[0].row_label).toBe(option.seats[1].row_label);
    expect(Number(option.seats[1].seat_label) - Number(option.seats[0].seat_label)).toBe(1);
  }
  expect((await a.http('POST', holdPath, { approved: true, proposal: 'unavailable' })).status).toBe(
    404,
  );
});

describe('explicit concierge holds in the isolated mock stack', () => {
  beforeEach(async () => {
    jest.replaceProperty(process, 'env', {
      ...process.env,
      CONCIERGE_HOLDS: 'on',
      REQUEST_BUDGETS: 'postgres',
      HUMAN_VERIFICATION: 'mock',
    });
    await db.query(
      'TRUNCATE request_budget_windows, consumed_concierge_approvals, consumed_verification_proofs',
    );
  });

  test('confirmation, session and verification are required, and concurrent retries create one hold', async () => {
    const [a, b] = await Promise.all([actor(buyer), actor(buyer)]);
    const option = await proposal(a);
    const approval = { approved: true, proposal: option.proposal };
    expect((await a.http('POST', holdPath, { ...approval, approved: false })).status).toBe(422);
    expect((await b.http('POST', holdPath, approval)).body.error.code).toBe(
      'CONCIERGE_APPROVAL_INVALID',
    );
    expect(
      (await a.http('POST', holdPath, { ...approval, proposal: `${approval.proposal}0` })).body
        .error.code,
    ).toBe('CONCIERGE_APPROVAL_INVALID');
    const key = randomUUID();
    const proof = await holdProof(a, approval, key);
    expect((await db.query('SELECT 1 FROM idempotency_records WHERE key=$1', [key])).rowCount).toBe(
      0,
    );
    b.cookie = a.cookie;
    b.csrf = a.csrf;
    const responses = await Promise.all(
      [a, b].map((instance) =>
        instance.http('POST', holdPath, approval, key, instance.csrf, proof),
      ),
    );
    expect(responses.map((response) => response.status)).toEqual([201, 201]);
    expect(responses[0].body).toEqual(responses[1].body);
    expect(
      responses.filter((result) => result.headers['idempotency-replayed'] === 'true'),
    ).toHaveLength(1);
    const result = responses[0].body;
    expect(result.selection).toEqual(option.request.selection);
    expect(result.total_minor).toBe(option.total_minor);
    expect(
      (await db.query('SELECT 1 FROM payment_attempts WHERE hold_id=$1', [result.hold_id]))
        .rowCount,
    ).toBe(0);
    expect((await a.http('POST', '/concierge/checkout', {})).status).toBe(404);
    expect((await a.http('POST', holdPath, approval)).body.error.code).toBe(
      'CONCIERGE_APPROVAL_USED',
    );
    await b.arm([], new Date(Date.now() + 130_000).toISOString());
    expect((await b.http('POST', holdPath, approval, key)).body).toEqual(result);
    await b.arm();
    expect((await b.http('POST', `/holds/${result.hold_id}/release`, {})).status).toBe(200);
  });

  test('inventory changes and expired proposals cannot substitute tickets', async () => {
    const [a, other] = await Promise.all([actor(buyer), actor('buyer2@example.test')]);
    const response = await a.http('POST', optionsPath, { ...filters, seating: 'SEATED' });
    expect(response.status).toBe(200);
    const option = response.body.options[0];
    const approval = { approved: true, proposal: option.proposal };
    const key = randomUUID();
    const proof = await holdProof(a, approval, key);
    const competing = await other.http('POST', '/holds', option.request);
    expect(competing.status).toBe(201);
    const changed = await a.http('POST', holdPath, approval, key, a.csrf, proof);
    expect(changed.body.error.code).toBe('SEATS_UNAVAILABLE');
    await a.arm([], new Date(Date.now() + 130_000).toISOString());
    expect((await a.http('POST', holdPath, approval)).body.error.code).toBe(
      'CONCIERGE_APPROVAL_EXPIRED',
    );
    await a.arm();
    expect((await other.http('POST', `/holds/${competing.body.hold_id}/release`, {})).status).toBe(
      200,
    );
    const current = await proposal(a);
    const exact = { approved: true, proposal: current.proposal };
    const priceKey = randomUUID();
    const priceProof = await holdProof(a, exact, priceKey);
    await db.query(
      'UPDATE inventory_pools SET unit_price_minor = unit_price_minor + 1 WHERE id = $1',
      [current.request.pool_id],
    );
    try {
      const repriced = await a.http('POST', holdPath, exact, priceKey, a.csrf, priceProof);
      expect(repriced.body.error.code).toBe('TERMS_CHANGED');
    } finally {
      await db.query('UPDATE inventory_pools SET unit_price_minor = $1 WHERE id = $2', [
        current.request.expected_unit_price_minor,
        current.request.pool_id,
      ]);
    }
  });
});

test('Turnstile transport checks context and reserves each token at most once before the mocked provider call', async () => {
  jest.replaceProperty(process, 'env', {
    ...process.env,
    HUMAN_VERIFICATION: 'turnstile',
    REQUEST_BUDGETS: 'postgres',
    TURNSTILE_SITE_KEY: 'fictional-isolated-site-123',
    TURNSTILE_SECRET_KEY: 'fictional-isolated-secret-123',
    TURNSTILE_WIDGET_ORIGIN: 'http://127.0.0.1:3000',
  });
  const verification = new HumanVerification(db);
  const fetchSpy = jest.spyOn(globalThis, 'fetch');
  const context = { actor: 'isolated-test-actor' };
  async function issue() {
    try {
      await db.transaction((c) => verification.require(c, 'hold', context, 'synthetic-hold', true));
      throw new Error('Challenge required');
    } catch (error) {
      expect(error).toMatchObject({ code: 'VERIFICATION_REQUIRED' });
      const details = (error as DomainError).details!;
      return details as { challenge: string; widget: { nonce: string } };
    }
  }
  const first = await issue();
  const good = {
    success: true,
    hostname: '127.0.0.1',
    action: 'hold',
    cdata: first.widget.nonce,
    challenge_ts: new Date().toISOString(),
  };
  fetchSpy.mockResolvedValueOnce(new Response(JSON.stringify(good)));
  const token = `fixture-${randomUUID()}`;
  const exchange = { challenge: first.challenge, token };
  const outcomes = await Promise.allSettled(
    [1, 2].map(() => verification.exchange('turnstile', exchange, async () => context.actor)),
  );
  expect(outcomes.filter((result) => result.status === 'fulfilled')).toHaveLength(1);
  expect(fetchSpy).toHaveBeenCalledTimes(1);
  const [url, request] = fetchSpy.mock.calls[0];
  expect(url).toBe('https://challenges.cloudflare.com/turnstile/v0/siteverify');
  expect(Object.keys(JSON.parse(request!.body as string)).sort()).toEqual([
    'idempotency_key',
    'response',
    'secret',
  ]);
  const second = await issue();
  await expect(
    verification.exchange(
      'turnstile',
      { challenge: second.challenge, token },
      async () => context.actor,
    ),
  ).rejects.toMatchObject({ code: 'VERIFICATION_INVALID' });
  fetchSpy.mockResolvedValueOnce(
    new Response(
      JSON.stringify({ ...good, cdata: second.widget.nonce, hostname: 'wrong.example' }),
    ),
  );
  await expect(
    verification.exchange(
      'turnstile',
      { challenge: second.challenge, token: `second-${token}` },
      async () => context.actor,
    ),
  ).rejects.toMatchObject({ status: 403 });
  const third = await issue();
  fetchSpy.mockRejectedValueOnce(new Error('Synthetic upstream outage'));
  await expect(
    verification.exchange(
      'turnstile',
      { challenge: third.challenge, token: `third-${token}` },
      async () => context.actor,
    ),
  ).rejects.toMatchObject({ status: 503 });
});

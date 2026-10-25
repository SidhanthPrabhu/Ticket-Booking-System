import supertest from 'supertest';
import { randomUUID } from 'node:crypto';
import type { INestApplication } from '@nestjs/common';
import { createApp } from '../apps/api/src/app';
import { Database } from '../apps/api/src/db';
import { Recovery } from '../apps/api/src/recovery';
import { Booking } from '../apps/api/src/booking';
import { seed } from '../db/scripts/seed';
import { reconcile } from '../db/scripts/reconcile';
import { arcLayout } from '../packages/contracts/src/layout';
import { until } from './support/m3-harness';
const base = '/api/v1',
  origin = 'http://localhost:3000';
let app: INestApplication,
  db: Database,
  recovery: Recovery,
  performanceId: string,
  seated: any,
  standing: any,
  seats: any[],
  buyer: any,
  buyer2: any,
  admin: any;
async function login(email: string, password: string) {
  const agent = supertest.agent(app.getHttpServer());
  const csrf = await agent.get(`${base}/auth/csrf`).expect(200);
  const result = await agent
    .post(`${base}/auth/login`)
    .set('Origin', origin)
    .set('X-CSRF-Token', csrf.body.csrf_token)
    .send({ email, password })
    .expect(200);
  return {
    agent,
    csrf: result.body.csrf_token,
    user: result.body.user,
    cookie: (result.headers['set-cookie'] as unknown as string[])
      .map((c) => c.split(';')[0])
      .join('; '),
  };
}
function post(who: any, path: string, body: any = {}, key = randomUUID()) {
  return who.agent
    .post(`${base}${path}`)
    .set('Origin', origin)
    .set('X-CSRF-Token', who.csrf)
    .set('Idempotency-Key', key)
    .send(body);
}
function put(who: any, path: string, body: any) {
  return who.agent
    .put(`${base}${path}`)
    .set('Origin', origin)
    .set('X-CSRF-Token', who.csrf)
    .send(body);
}
function holdBody(pool = seated, selected = seats.slice(0, 2)) {
  return {
    performance_id: performanceId,
    pool_id: pool.id,
    selection:
      pool.allocation_mode === 'SEATED'
        ? { mode: 'SEATED', quantity: selected.length, seat_ids: selected.map((s: any) => s.id) }
        : { mode: 'STANDING', quantity: 2 },
    expected_unit_price_minor: pool.unit_price_minor,
    currency: 'INR',
  };
}
async function hold(who = buyer, body = holdBody()) {
  return (await post(who, '/holds', body).expect(201)).body;
}
async function checkout(who: any, h: any, extra = {}) {
  return (
    await post(who, `/holds/${h.hold_id}/checkout`, {
      expected_total_minor: h.total_minor,
      currency: 'INR',
      expected_profile_version: who.user.profile_version,
      ...extra,
    }).expect(202)
  ).body;
}
async function trustedEvent(attemptId: string) {
  const o = (
    await db.query(
      'SELECT o.*,a.provider_reference FROM simulator_outcomes o JOIN payment_attempts a ON a.id=o.attempt_id WHERE a.id=$1',
      [attemptId],
    )
  ).rows[0];
  return {
    event_id: o.provider_event_id,
    attempt_reference: o.provider_reference,
    outcome: o.outcome,
    amount_minor: o.amount_minor,
    currency: o.currency,
  };
}
async function settle(attemptId: string) {
  const event = await recovery.receive(await trustedEvent(attemptId));
  await recovery.process(event.id);
  return event;
}
async function overdue(holdId: string) {
  await db.query(
    "UPDATE holds SET created_at=clock_timestamp()-interval '11 minutes',expires_at=clock_timestamp()-interval '1 second' WHERE id=$1",
    [holdId],
  );
}
beforeAll(async () => {
  if (new URL(process.env.DATABASE_URL!).pathname !== '/ticketflow_test')
    throw new Error('Tests require the disposable ticketflow_test database.');
  app = await createApp();
  db = app.get(Database);
  recovery = app.get(Recovery);
  await seed(db);
});
afterAll(async () => {
  await app?.close();
});
beforeEach(async () => {
  process.env.SIMULATOR_SCENARIO = 'success';
  await db.query(
    'TRUNCATE sessions,venues,events,performances,sections,tiers,inventory_pools,performance_seats,holds,hold_items,bookings,booking_items,payment_attempts,simulator_outcomes,payment_events,payment_event_conflicts,compensations,idempotency_records,transition_history',
  );
  await db.query(
    "UPDATE users SET full_name=CASE role WHEN 'ADMIN' THEN 'Demo Admin' ELSE 'Demo Buyer' END,phone_e164='+14155552671',profile_version=1,account_status='ACTIVE'",
  );
  await seed(db);
  performanceId = (await db.query("SELECT id FROM performances WHERE status='PUBLISHED'")).rows[0]
    .id;
  const pools = (await db.query('SELECT * FROM inventory_pools ORDER BY allocation_mode')).rows;
  seated = pools.find((p) => p.allocation_mode === 'SEATED');
  standing = pools.find((p) => p.allocation_mode === 'STANDING');
  seats = (await db.query('SELECT * FROM performance_seats ORDER BY display_order')).rows;
  buyer = await login('buyer@example.test', process.env.SEED_BUYER_PASSWORD!);
  buyer2 = await login('buyer2@example.test', process.env.SEED_BUYER_PASSWORD!);
  admin = await login('admin@example.test', process.env.SEED_ADMIN_PASSWORD!);
});
afterEach(async () => {
  expect(await reconcile(db)).toEqual({ consistent: true, violations: [] });
});
test('seated catalog → atomic hold → explicit checkout → persisted confirmation and snapshots', async () => {
  const events = await supertest(app.getHttpServer()).get(`${base}/events`).expect(200);
  expect(events.body.items).toHaveLength(1);
  const map = await supertest(app.getHttpServer())
    .get(`${base}/performances/${performanceId}/map`)
    .expect(200);
  expect(map.body.seats).toHaveLength(24);
  expect(map.body.pools).toHaveLength(2);
  const h = await hold();
  expect(Date.parse(h.expires_at) - Date.parse(h.created_at)).toBe(600000);
  const result = await checkout(buyer, h);
  expect(result.booking_status).toBe('PENDING');
  expect((await db.query('SELECT count(*)::int AS n FROM simulator_outcomes')).rows[0].n).toBe(1);
  await settle(result.attempt_id);
  const b = await buyer.agent.get(`${base}/bookings/${result.booking_id}`).expect(200);
  expect(b.body.booking_status).toBe('CONFIRMED');
  expect(b.body.payment_status).toBe('SUCCEEDED');
  expect(b.body.items).toHaveLength(2);
  expect(b.body.performance_snapshot.venue.name).toBe('TicketFlow Demo Hall');
  expect(
    (await db.query('SELECT held,confirmed FROM inventory_pools WHERE id=$1', [seated.id])).rows[0],
  ).toEqual({ held: 0, confirmed: 2 });
  await app.close();
  app = await createApp();
  db = app.get(Database);
  recovery = app.get(Recovery);
  // Preserve only the opaque session cookie across an application restart.
  const cookie = buyer.cookie;
  const persisted = await supertest(app.getHttpServer())
    .get(`${base}/bookings/${result.booking_id}`)
    .set('Cookie', cookie)
    .expect(200);
  expect(persisted.body.booking_reference).toBe(result.booking_reference);
  expect(persisted.body.booking_status).toBe('CONFIRMED');
});
test('standing quantity confirms without seat rows and seed reruns preserve booking data', async () => {
  const h = await hold(buyer, holdBody(standing));
  const b = await checkout(buyer, h);
  await settle(b.attempt_id);
  await seed(db);
  const result = await buyer.agent.get(`${base}/bookings/${b.booking_id}`).expect(200);
  expect(result.body.items).toHaveLength(1);
  expect(result.body.items[0].quantity).toBe(2);
  expect(result.body.items[0].seat_label).toBeNull();
  expect(
    (
      await db.query('SELECT available,held,confirmed FROM inventory_pools WHERE id=$1', [
        standing.id,
      ])
    ).rows[0],
  ).toEqual({ available: 38, held: 0, confirmed: 2 });
});
test('C-06 same key replays exact body, sorted seats canonicalize, changed quantity conflicts', async () => {
  const key = randomUUID(),
    body = holdBody();
  const first = await post(buyer, '/holds', body, key).expect(201);
  body.selection.seat_ids?.reverse();
  const replay = await post(buyer, '/holds', body, key).expect(201);
  expect(replay.body).toEqual(first.body);
  expect(replay.headers['idempotency-replayed']).toBe('true');
  const conflict = await post(buyer, '/holds', holdBody(seated, [seats[3]]), key).expect(409);
  expect(conflict.body.error.code).toBe('IDEMPOTENCY_CONFLICT');
});
test('C-07 identical key strings are scoped to buyer and operation', async () => {
  const key = randomUUID();
  const a = await post(buyer, '/holds', holdBody(seated, [seats[0]]), key).expect(201),
    b = await post(buyer2, '/holds', holdBody(seated, [seats[1]]), key).expect(201);
  expect(a.body.hold_id).not.toBe(b.body.hold_id);
  await post(buyer, `/holds/${a.body.hold_id}/release`, {}, key).expect(200);
});
test('C-08 duplicates, count mismatch, standing seats, unknown mode and cross-pool seats reject atomically', async () => {
  const body = holdBody();
  for (const selection of [
    { mode: 'SEATED', quantity: 2, seat_ids: [seats[0].id, seats[0].id] },
    { mode: 'SEATED', quantity: 1, seat_ids: seats.slice(0, 2).map((s) => s.id) },
    { mode: 'STANDING', quantity: 2, seat_ids: [] },
    { mode: 'SEATED', quantity: 7, seat_ids: seats.slice(0, 7).map((s) => s.id) },
    // Stay below the HTTP body limit while exercising an oversized constrained collection.
    { mode: 'SEATED', quantity: 1, seat_ids: Array(1000).fill(seats[0].id) },
  ])
    await post(buyer, '/holds', { ...body, selection }).expect(422);
  await post(buyer, '/holds', { ...body, pool_id: standing.id }).expect(422);
  await post(buyer, '/holds', {
    ...body,
    selection: { mode: 'SEATED', quantity: 1, seat_ids: [randomUUID()] },
  }).expect(422);
  expect((await db.query('SELECT count(*)::int AS n FROM holds')).rows[0].n).toBe(0);
});
test('C-31 owner checks precede read, mutation and idempotent replay; admin does not inherit ownership', async () => {
  const h = await hold(),
    key = randomUUID(),
    b = await post(
      buyer,
      `/holds/${h.hold_id}/checkout`,
      { expected_total_minor: h.total_minor, currency: 'INR', expected_profile_version: 1 },
      key,
    ).expect(202);
  for (const who of [buyer2, admin]) {
    await who.agent.get(`${base}/holds/${h.hold_id}`).expect(who === admin ? 403 : 404);
    await who.agent.get(`${base}/bookings/${b.body.booking_id}`).expect(who === admin ? 403 : 404);
  }
  await post(
    buyer2,
    `/holds/${h.hold_id}/checkout`,
    { expected_total_minor: h.total_minor, currency: 'INR', expected_profile_version: 1 },
    key,
  ).expect(404);
  await post(buyer2, `/holds/${h.hold_id}/release`).expect(404);
  const list = await buyer2.agent.get(`${base}/bookings`).expect(200);
  expect(list.body.items).toEqual([]);
});
test('C-32 forged identity/role/success, missing CSRF, wrong Origin, untrusted login and missing keys reject', async () => {
  await supertest(app.getHttpServer()).get(`${base}/bookings`).expect(401);
  await buyer.agent.post(`${base}/holds`).set('Origin', origin).send(holdBody()).expect(403);
  await buyer.agent
    .post(`${base}/holds`)
    .set('Origin', 'https://evil.example')
    .set('X-CSRF-Token', buyer.csrf)
    .send(holdBody())
    .expect(403);
  await buyer.agent
    .post(`${base}/holds`)
    .set('Origin', origin)
    .set('X-CSRF-Token', buyer.csrf)
    .send(holdBody())
    .expect(400);
  for (const field of [
    { buyer_id: buyer2.user.id },
    { role: 'ADMIN' },
    { payment_success: true },
    { expires_at: new Date().toISOString() },
  ])
    await post(buyer, '/holds', { ...holdBody(), ...field }).expect(422);
  await buyer.agent.get(`${base}/admin/operations`).set('X-Role', 'ADMIN').expect(403);
  await post(buyer, '/payments/success', { success: true }).expect(404);
  await supertest(app.getHttpServer())
    .post(`${base}/auth/login`)
    .set('Origin', origin)
    .send({ email: 'buyer@example.test', password: process.env.SEED_BUYER_PASSWORD })
    .expect(403);
});
test('C-40 optional international phone, owner versioning, idempotent desired state, stale/forbidden edits', async () => {
  const changed = await put(buyer, '/me/profile', {
    expected_profile_version: 1,
    full_name: 'Updated Buyer',
    phone_e164: '+1 (415) 555-2671',
  }).expect(200);
  expect(changed.body.profile.phone_e164).toBe('+14155552671');
  expect(changed.body.profile.profile_version).toBe(2);
  expect(changed.body.profile.phone_verified).toBeUndefined();
  const same = await put(buyer, '/me/profile', {
    expected_profile_version: 2,
    full_name: 'Updated Buyer',
    phone_e164: '+14155552671',
  }).expect(200);
  expect(same.body.profile.profile_version).toBe(2);
  await put(buyer, '/me/profile', {
    expected_profile_version: 1,
    full_name: 'Old',
    phone_e164: null,
  }).expect(409);
  for (const phone of ['4155552671', '+123', 'not-a-number'])
    await put(buyer, '/me/profile', {
      expected_profile_version: 2,
      full_name: 'Updated Buyer',
      phone_e164: phone,
    }).expect(422);
  for (const field of [
    { email: 'other@example.test' },
    { role: 'ADMIN' },
    { account_status: 'DISABLED' },
    { user_id: buyer2.user.id },
  ])
    await put(buyer, '/me/profile', {
      expected_profile_version: 2,
      full_name: 'Updated Buyer',
      phone_e164: null,
      ...field,
    }).expect(422);
  const other = await buyer2.agent.get(`${base}/me/profile`).expect(200);
  expect(other.body.profile.id).toBe(buyer2.user.id);
  expect(other.body.profile.phone_e164).toBe('+14155552671');
  await put(buyer, '/me/profile', {
    expected_profile_version: 2,
    full_name: 'Updated Buyer',
    phone_e164: null,
  }).expect(200);
});
test('C-41 checkout rejects stale profile; later edits leave booking and venue snapshots unchanged', async () => {
  const h = await hold();
  await put(buyer, '/me/profile', {
    expected_profile_version: 1,
    full_name: 'Checkout Contact',
    phone_e164: '+14155552671',
  }).expect(200);
  const stale = await post(buyer, `/holds/${h.hold_id}/checkout`, {
    expected_total_minor: h.total_minor,
    currency: 'INR',
    expected_profile_version: 1,
  }).expect(409);
  expect(stale.body.error.code).toBe('PROFILE_CHANGED');
  const b = await checkout(buyer, h, { expected_profile_version: 2 });
  await put(buyer, '/me/profile', {
    expected_profile_version: 2,
    full_name: 'Later Contact',
    phone_e164: null,
  }).expect(200);
  await db.query("UPDATE venues SET name='Directory changed',updated_at=clock_timestamp()");
  await settle(b.attempt_id);
  const result = await buyer.agent.get(`${base}/bookings/${b.booking_id}`).expect(200);
  expect(result.body.contact_name).toBe('Checkout Contact');
  expect(result.body.contact_phone_e164).toBe('+14155552671');
  expect(result.body.performance_snapshot.venue.name).toBe('TicketFlow Demo Hall');
});
test('C-35 stale seat set conflicts all-or-nothing and deterministic failure is replayed', async () => {
  await hold(buyer, holdBody(seated, [seats[1]]));
  const key = randomUUID(),
    body = holdBody(seated, [seats[0], seats[1]]);
  const rejected = await post(buyer2, '/holds', body, key).expect(409);
  expect(rejected.body.error.code).toBe('SEATS_UNAVAILABLE');
  expect(rejected.body.error.details.unavailable_seat_ids).toEqual([seats[1].id]);
  const replay = await post(buyer2, '/holds', body, key).expect(409);
  expect(replay.body).toEqual(rejected.body);
  expect(
    (await db.query('SELECT state FROM performance_seats WHERE id=$1', [seats[0].id])).rows[0]
      .state,
  ).toBe('AVAILABLE');
});
test('price, total and one-live-hold rules cannot be bypassed', async () => {
  const changed = await post(buyer, '/holds', {
    ...holdBody(),
    expected_unit_price_minor: 1,
  }).expect(409);
  expect(changed.body.error.code).toBe('TERMS_CHANGED');
  const h = await hold();
  const extra = await post(buyer, '/holds', holdBody(standing)).expect(409);
  expect(extra.body.error.code).toBe('ACTIVE_HOLD_EXISTS');
  const wrong = await post(buyer, `/holds/${h.hold_id}/checkout`, {
    expected_total_minor: 1,
    currency: 'INR',
    expected_profile_version: 1,
  }).expect(409);
  expect(wrong.body.error.code).toBe('TERMS_CHANGED');
  expect((await db.query('SELECT count(*)::int AS n FROM payment_attempts')).rows[0].n).toBe(0);
});
test('six-ticket cumulative confirmed limit applies across pools, release permits a fresh selection', async () => {
  const body = holdBody(seated, seats.slice(0, 5)),
    h = await hold(buyer, body),
    b = await checkout(buyer, h);
  await settle(b.attempt_id);
  const result = await post(buyer, '/holds', holdBody(standing)).expect(409);
  expect(result.body.error.code).toBe('PURCHASE_LIMIT_EXCEEDED');
  const one = { ...holdBody(standing), selection: { mode: 'STANDING', quantity: 1 } },
    last = await hold(buyer, one);
  await post(buyer, `/holds/${last.hold_id}/release`).expect(200);
  await hold(buyer, one);
});
test('C-21 definitive failure releases full allocation; pending uncertainty does not invent failure', async () => {
  process.env.SIMULATOR_SCENARIO = 'failure';
  const h = await hold(),
    b = await checkout(buyer, h);
  const pending = await buyer.agent.get(`${base}/bookings/${b.booking_id}`).expect(200);
  expect(pending.body.booking_status).toBe('PENDING');
  expect(pending.body.payment_status).toBe('PENDING');
  await settle(b.attempt_id);
  const failed = await buyer.agent.get(`${base}/bookings/${b.booking_id}`).expect(200);
  expect(failed.body.booking_status).toBe('FAILED');
  expect(failed.body.payment_status).toBe('FAILED');
  expect(failed.body.compensation_status).toBeNull();
  await hold(buyer2);
});
test('overdue GET is read-only; checkout commits expiry with its replayable error', async () => {
  const h = await hold();
  await overdue(h.hold_id);
  const status = await buyer.agent.get(`${base}/holds/${h.hold_id}`).expect(200);
  expect(status.body.stored_state).toBe('ACTIVE');
  expect(status.body.effective_state).toBe('EXPIRED');
  expect(status.body.allocation_cleanup_pending).toBe(true);
  const a = await supertest(app.getHttpServer())
    .get(`${base}/performances/${performanceId}/availability`)
    .expect(200);
  expect(a.body.pools.find((p: any) => p.id === seated.id).held).toBe(2);
  const key = randomUUID(),
    body = { expected_total_minor: h.total_minor, currency: 'INR', expected_profile_version: 1 };
  const expired = await post(buyer, `/holds/${h.hold_id}/checkout`, body, key).expect(410);
  expect(expired.body.error.code).toBe('HOLD_EXPIRED');
  const replay = await post(buyer, `/holds/${h.hold_id}/checkout`, body, key).expect(410);
  expect(replay.body).toEqual(expired.body);
  expect((await db.query('SELECT state FROM holds WHERE id=$1', [h.hold_id])).rows[0].state).toBe(
    'EXPIRED',
  );
});
test('late success after expiry and resale creates compensation without reclaiming seats', async () => {
  const h = await hold(),
    b = await checkout(buyer, h);
  await overdue(h.hold_id);
  await app.get(Booking).expireHold(h.hold_id);
  const replacement = await hold(buyer2),
    newBooking = await checkout(buyer2, replacement);
  await settle(newBooking.attempt_id);
  await settle(b.attempt_id);
  const old = await buyer.agent.get(`${base}/bookings/${b.booking_id}`).expect(200);
  expect(old.body.booking_status).toBe('EXPIRED');
  expect(old.body.payment_status).toBe('SUCCEEDED');
  expect(old.body.compensation_status).toBe('REQUIRED');
  const comp = (await db.query('SELECT id FROM compensations')).rows[0];
  await recovery.compensate(comp.id);
  await recovery.compensate(comp.id);
  const final = await buyer.agent.get(`${base}/bookings/${b.booking_id}`).expect(200);
  expect(final.body.compensation_status).toBe('COMPLETED');
  expect(final.body.resolution_pending).toBe(false);
  expect(
    (await db.query("SELECT DISTINCT current_hold_id FROM performance_seats WHERE state='BOOKED'"))
      .rows[0].current_hold_id,
  ).toBe(replacement.hold_id);
});
test('inbox duplicate/conflicting/unknown deliveries preserve original event and normalized quarantine', async () => {
  const h = await hold(),
    b = await checkout(buyer, h),
    value = await trustedEvent(b.attempt_id),
    first = await recovery.receive(value),
    duplicate = await recovery.receive(value);
  expect(duplicate.id).toBe(first.id);
  const changed = { ...value, amount_minor: value.amount_minor + 1 };
  expect((await recovery.receive(changed)).conflict).toBe(true);
  await recovery.receive(changed);
  await recovery.process(first.id);
  const semantic = await recovery.receive({ ...value, event_id: randomUUID() });
  await recovery.process(semantic.id);
  const unknown = await recovery.receive({
    ...value,
    event_id: randomUUID(),
    attempt_reference: 'unknown-demo-reference',
  });
  const unknownRow = (
    await db.query('SELECT processing_state,resolved_attempt_id FROM payment_events WHERE id=$1', [
      unknown.id,
    ])
  ).rows[0];
  expect(unknownRow).toEqual({ processing_state: 'QUARANTINED', resolved_attempt_id: null });
  expect((await db.query('SELECT count(*)::int AS n FROM payment_event_conflicts')).rows[0].n).toBe(
    1,
  );
  expect((await db.query('SELECT count(*)::int AS n FROM compensations')).rows[0].n).toBe(0);
  const booking = await buyer.agent.get(`${base}/bookings/${b.booking_id}`).expect(200);
  expect(booking.body.booking_status).toBe('CONFIRMED');
});
test('pre-checkout release repeats safely; checkout pending release is rejected; old create key never reallocates', async () => {
  const key = randomUUID(),
    body = holdBody(),
    h = (await post(buyer, '/holds', body, key).expect(201)).body;
  await post(buyer, `/holds/${h.hold_id}/release`).expect(200);
  await post(buyer, `/holds/${h.hold_id}/release`).expect(200);
  const replay = await post(buyer, '/holds', body, key).expect(201);
  expect(replay.body.hold_id).toBe(h.hold_id);
  expect(replay.body.stored_state).toBe('ACTIVE');
  const current = await buyer.agent.get(`${base}/holds/${h.hold_id}`).expect(200);
  expect(current.body.stored_state).toBe('RELEASED');
  const next = await hold();
  await checkout(buyer, next);
  await post(buyer, `/holds/${next.hold_id}/release`).expect(409);
});
test('C-33 admin atomic draft replacement, stale version, publish replay and frozen configuration', async () => {
  const event = (
    await post(admin, '/admin/events', { title: 'Draft event', description: 'Test draft' }).expect(
      201,
    )
  ).body;
  const cfg = (
    await admin.agent
      .get(
        `${base}/admin/events/${(await db.query('SELECT event_id FROM performances WHERE id=$1', [performanceId])).rows[0].event_id}/performances`,
      )
      .expect(200)
  ).body.items[0];
  const { id, status, configuration_version, ...configuration } = cfg;
  configuration.tiers = configuration.tiers.map((t: any) => ({ ...t, id: randomUUID() }));
  const oldTiers = cfg.tiers.map((t: any) => t.id);
  configuration.sections = configuration.sections.map((s: any) => ({
    ...s,
    id: randomUUID(),
    pool_id: randomUUID(),
    tier_id: configuration.tiers[oldTiers.indexOf(s.tier_id)].id,
    seats: s.seats.map((s: any) => ({ ...s, id: randomUUID() })),
  }));
  const draft = (
    await post(admin, `/admin/events/${event.id}/performances`, configuration).expect(201)
  ).body;
  await supertest(app.getHttpServer()).get(`${base}/performances/${draft.id}/map`).expect(404);
  await put(admin, `/admin/performances/${draft.id}/configuration`, {
    ...configuration,
    expected_configuration_version: 1,
    label: 'Changed draft',
  }).expect(200);
  await put(admin, `/admin/performances/${draft.id}/configuration`, {
    ...configuration,
    expected_configuration_version: 1,
  }).expect(409);
  await post(admin, `/admin/performances/${draft.id}/publish`, {
    expected_configuration_version: 1,
  }).expect(409);
  await post(admin, `/admin/performances/${draft.id}/publish`, {
    expected_configuration_version: 2,
  }).expect(200);
  await post(admin, `/admin/performances/${draft.id}/publish`, {
    expected_configuration_version: 2,
  }).expect(200);
  await put(admin, `/admin/performances/${draft.id}/configuration`, {
    ...configuration,
    expected_configuration_version: 2,
  }).expect(409);
  const publicMap = await supertest(app.getHttpServer())
    .get(`${base}/performances/${draft.id}/map`)
    .expect(200);
  expect(publicMap.body.layout_version).toBe(2);
});
test('C-42 actual composite foreign keys and mode checks reject inconsistent relationships', async () => {
  const h = await hold(),
    h2 = await hold(buyer2, holdBody(standing));
  await expect(
    db.query('UPDATE holds SET performance_id=$1 WHERE id=$2', [randomUUID(), h.hold_id]),
  ).rejects.toMatchObject({ code: '23503' });
  await expect(
    db.query('UPDATE performance_seats SET pool_id=$1 WHERE id=$2', [standing.id, seats[0].id]),
  ).rejects.toMatchObject({ code: '23503' });
  await expect(
    db.query('UPDATE performance_seats SET current_hold_id=$1 WHERE id=$2', [
      h2.hold_id,
      seats[0].id,
    ]),
  ).rejects.toMatchObject({ code: '23503' });
  const b = await checkout(buyer, h);
  await expect(
    db.query('UPDATE bookings SET buyer_id=$1 WHERE id=$2', [buyer2.user.id, b.booking_id]),
  ).rejects.toMatchObject({ code: '23503' });
});
test('C-44 typed audit targets, matching kinds and actor constraints are enforced by PostgreSQL', async () => {
  const h = await hold();
  for (const [sql, args] of [
    [
      "INSERT INTO transition_history(id,target_kind,actor_kind,to_state,reason_code) VALUES(gen_random_uuid(),'HOLD','WORKER','ACTIVE','TEST')",
      [],
    ],
    [
      "INSERT INTO transition_history(id,target_kind,hold_id,actor_kind,to_state,reason_code) VALUES(gen_random_uuid(),'BOOKING',$1,'WORKER','PENDING','TEST')",
      [h.hold_id],
    ],
    [
      "INSERT INTO transition_history(id,target_kind,hold_id,actor_kind,to_state,reason_code) VALUES(gen_random_uuid(),'HOLD',$1,'USER','ACTIVE','TEST')",
      [h.hold_id],
    ],
  ] as [string, any[]][])
    await expect(db.query(sql, args)).rejects.toMatchObject({ code: '23514' });
  await expect(
    db.query(
      "INSERT INTO transition_history(id,target_kind,hold_id,actor_kind,to_state,reason_code) VALUES(gen_random_uuid(),'HOLD',$1,'WORKER','ACTIVE','TEST')",
      [randomUUID()],
    ),
  ).rejects.toMatchObject({ code: '23503' });
});
test('C-45 public DTOs and operation summaries contain no contact, password, session or holder identity', async () => {
  await put(buyer, '/me/profile', {
    expected_profile_version: 1,
    full_name: 'Private Buyer',
    phone_e164: '+14155552671',
  }).expect(200);
  const h = await hold();
  await checkout(buyer, h, { expected_profile_version: 2 });
  for (const path of [
    '/events',
    `/performances/${performanceId}/map`,
    `/performances/${performanceId}/availability`,
  ]) {
    const response = await supertest(app.getHttpServer()).get(`${base}${path}`).expect(200);
    const value = JSON.stringify(response.body);
    for (const forbidden of [
      'password_hash',
      'token_hash',
      'current_hold_id',
      'buyer_id',
      'phone_e164',
      'Private Buyer',
      '4155552671',
    ])
      expect(value).not.toContain(forbidden);
    expect(response.headers['cache-control']).toBe('no-store');
    expect(response.body.request_id).toBeDefined();
  }
  const operations = await admin.agent.get(`${base}/admin/operations`).expect(200);
  expect(JSON.stringify(operations.body)).not.toMatch(/password|phone|contact|token/);
  const profile = await buyer.agent.get(`${base}/auth/me`).expect(200);
  expect(JSON.stringify(profile.body)).not.toContain('password_hash');
  expect(JSON.stringify(profile.body)).not.toContain('token_hash');
});
test('logout revokes server session, repeated logout stays safe, disabled accounts cannot act', async () => {
  await post(buyer, '/auth/logout').expect(204);
  await buyer.agent.get(`${base}/auth/me`).expect(401);
  await post(buyer, '/auth/logout').expect(204);
  await db.query("UPDATE users SET account_status='DISABLED' WHERE id=$1", [buyer2.user.id]);
  await post(buyer2, '/holds', holdBody()).expect(401);
});

test('worker tick discovers durable due work after application restart and stays idempotent', async () => {
  const h = await hold(buyer, holdBody(standing)),
    b = await checkout(buyer, h),
    cookie = buyer.cookie;
  await app.close();
  await new Promise((r) => setTimeout(r, 1100));
  app = await createApp();
  db = app.get(Database);
  recovery = app.get(Recovery);
  expect(await recovery.tick()).toEqual({ errors: 0 });
  expect(await recovery.tick()).toEqual({ errors: 0 });
  const result = await supertest(app.getHttpServer())
    .get(`${base}/bookings/${b.booking_id}`)
    .set('Cookie', cookie)
    .expect(200);
  expect(result.body.booking_status).toBe('CONFIRMED');
  expect(result.body.payment_status).toBe('SUCCEEDED');
  expect(
    (
      await db.query(
        "SELECT count(*)::int AS n FROM transition_history WHERE target_kind='BOOKING' AND to_state='CONFIRMED'",
      )
    ).rows[0].n,
  ).toBe(1);
  expect(
    (await db.query('SELECT delivery_attempts FROM simulator_outcomes')).rows[0].delivery_attempts,
  ).toBe(1);
});
test('bounded input parsing, readiness and cursor errors return sanitized envelopes', async () => {
  await supertest(app.getHttpServer()).get(`${base}/health/ready`).expect(200);
  await supertest(app.getHttpServer()).get(`${base}/events?cursor=not-a-cursor`).expect(400);
  await supertest(app.getHttpServer()).get(`${base}/events?limit=101`).expect(400);
  await post(buyer, '/holds', { ...holdBody(), performance_id: 'malformed' }).expect(400);
  const malformed = await buyer.agent
    .post(`${base}/holds`)
    .set('Origin', origin)
    .set('X-CSRF-Token', buyer.csrf)
    .set('Idempotency-Key', randomUUID())
    .set('Content-Type', 'application/json')
    .send('{broken')
    .expect(400);
  expect(malformed.body.error.code).toBe('INVALID_REQUEST');
  expect(malformed.body.request_id).toBeDefined();
  await post(buyer, '/holds', { ...holdBody(), extra: 'x'.repeat(66000) }).expect(413);
});
test('near-start hold caps the deadline and closing new sales does not invalidate an existing hold', async () => {
  // Test-only catalog fixture: create a fresh draft from the seeded map, then publish it.
  const event = (
    await post(admin, '/admin/events', {
      title: 'Near start',
      description: 'Timing fixture',
    }).expect(201)
  ).body;
  const cfg = (
    await admin.agent
      .get(
        `${base}/admin/events/${(await db.query('SELECT event_id FROM performances WHERE id=$1', [performanceId])).rows[0].event_id}/performances`,
      )
      .expect(200)
  ).body.items[0];
  const { id, status, configuration_version, ...configuration } = cfg;
  const oldTiers = configuration.tiers.map((t: any) => t.id);
  configuration.tiers = configuration.tiers.map((t: any) => ({ ...t, id: randomUUID() }));
  configuration.sections = configuration.sections.map((s: any) => ({
    ...s,
    id: randomUUID(),
    pool_id: randomUUID(),
    tier_id: configuration.tiers[oldTiers.indexOf(s.tier_id)].id,
    seats: s.seats.map((s: any) => ({ ...s, id: randomUUID() })),
  }));
  configuration.starts_at = new Date(Date.now() + 60000).toISOString();
  configuration.ends_at = new Date(Date.now() + 3600000).toISOString();
  configuration.sales_close_at = new Date(Date.now() + 1500).toISOString();
  const draft = (
    await post(admin, `/admin/events/${event.id}/performances`, configuration).expect(201)
  ).body;
  await post(admin, `/admin/performances/${draft.id}/publish`, {
    expected_configuration_version: 1,
  }).expect(200);
  const pool = configuration.sections.find((s: any) => s.allocation_mode === 'STANDING');
  const body = {
    performance_id: draft.id,
    pool_id: pool.pool_id,
    selection: { mode: 'STANDING', quantity: 1 },
    expected_unit_price_minor: pool.unit_price_minor,
    currency: 'INR',
  };
  const h = (await post(buyer, '/holds', body).expect(201)).body;
  expect(h.expires_at).toBe(configuration.starts_at);
  await until(db, 'SELECT clock_timestamp()>=sales_close_at AS ok FROM performances WHERE id=$1', [
    draft.id,
  ]);
  const closed = await post(buyer2, '/holds', body).expect(410);
  expect(closed.body.error.code).toBe('SALES_CLOSED');
  await checkout(buyer, h);
});

test('C-34 identical seat labels at two performances have independent ownership; cross-performance IDs reject', async () => {
  const seedEvent = (
    await db.query('SELECT event_id FROM performances WHERE id=$1', [performanceId])
  ).rows[0].event_id;
  const original = (
    await admin.agent.get(`${base}/admin/events/${seedEvent}/performances`).expect(200)
  ).body.items[0];
  const { id, status, configuration_version, ...cfg } = original;
  const tierIds = cfg.tiers.map((t: any) => t.id);
  cfg.tiers = cfg.tiers.map((t: any) => ({ ...t, id: randomUUID() }));
  cfg.sections = cfg.sections.map((s: any) => ({
    ...s,
    id: randomUUID(),
    pool_id: randomUUID(),
    tier_id: cfg.tiers[tierIds.indexOf(s.tier_id)].id,
    seats: s.seats.map((v: any) => ({ ...v, id: randomUUID() })),
  }));
  const draft = (await post(admin, `/admin/events/${seedEvent}/performances`, cfg).expect(201))
    .body;
  await post(admin, `/admin/performances/${draft.id}/publish`, {
    expected_configuration_version: 1,
  }).expect(200);
  const otherPool = cfg.sections.find((s: any) => s.allocation_mode === 'SEATED');
  const first = await hold(buyer, holdBody(seated, [seats[0]]));
  const wrong = {
    performance_id: draft.id,
    pool_id: otherPool.pool_id,
    selection: { mode: 'SEATED', quantity: 1, seat_ids: [seats[0].id] },
    expected_unit_price_minor: otherPool.unit_price_minor,
    currency: 'INR',
  };
  await post(buyer2, '/holds', wrong).expect(422);
  const second = (
    await post(buyer2, '/holds', {
      ...wrong,
      selection: { ...wrong.selection, seat_ids: [otherPool.seats[0].id] },
    }).expect(201)
  ).body;
  expect(second.hold_id).not.toBe(first.hold_id);
  expect(
    (
      await db.query(
        'SELECT row_label,seat_label FROM performance_seats WHERE id=ANY($1::uuid[]) ORDER BY id',
        [[seats[0].id, otherPool.seats[0].id]],
      )
    ).rows,
  ).toEqual([
    { row_label: 'A', seat_label: '1' },
    { row_label: 'A', seat_label: '1' },
  ]);
});
test('required textual fields, typed multi-target audits, and payment/hold membership reject invalid rows', async () => {
  const h = await hold(),
    b = await checkout(buyer, h);
  await expect(db.query("UPDATE venues SET city=' '")).rejects.toMatchObject({ code: '23514' });
  await expect(
    db.query(
      "INSERT INTO transition_history(id,target_kind,hold_id,booking_id,actor_kind,to_state,reason_code) VALUES(gen_random_uuid(),'HOLD',$1,$2,'WORKER','ACTIVE','TEST')",
      [h.hold_id, b.booking_id],
    ),
  ).rejects.toMatchObject({ code: '23514' });
  await expect(
    db.query(
      "INSERT INTO transition_history(id,target_kind,hold_id,actor_kind,actor_user_id,to_state,reason_code) VALUES(gen_random_uuid(),'HOLD',$1,'USER',$2,'ACTIVE','TEST')",
      [h.hold_id, randomUUID()],
    ),
  ).rejects.toMatchObject({ code: '23503' });
  const other = await hold(buyer2, holdBody(standing));
  await expect(
    db.query('UPDATE payment_attempts SET hold_id=$1 WHERE id=$2', [other.hold_id, b.attempt_id]),
  ).rejects.toMatchObject({ code: '23503' });
  await expect(
    db.query('UPDATE hold_items SET pool_id=$1 WHERE hold_id=$2', [standing.id, h.hold_id]),
  ).rejects.toMatchObject({ code: '23503' });
});

test('new bookings require a phone; profile correction works and saved contact survives later removal', async () => {
  await db.query('UPDATE users SET phone_e164=NULL WHERE id=$1', [buyer.user.id]);
  const h = await hold();
  const body = {
    expected_total_minor: h.total_minor,
    currency: 'INR',
    expected_profile_version: 1,
  };
  const denied = await post(buyer, `/holds/${h.hold_id}/checkout`, body).expect(422);
  expect(denied.body.error.code).toBe('PHONE_REQUIRED');
  expect((await db.query('SELECT count(*)::int n FROM bookings')).rows[0].n).toBe(0);
  expect((await db.query('SELECT count(*)::int n FROM payment_attempts')).rows[0].n).toBe(0);
  await put(buyer, '/me/profile', {
    expected_profile_version: 1,
    full_name: 'Booking Contact',
    phone_e164: '+1 (415) 555-2671',
  }).expect(200);
  const b = await checkout(buyer, h, { expected_profile_version: 2 });
  await put(buyer, '/me/profile', {
    expected_profile_version: 2,
    full_name: 'Later Contact',
    phone_e164: null,
  }).expect(200);
  await settle(b.attempt_id);
  const saved = await buyer.agent.get(`${base}/bookings/${b.booking_id}`).expect(200);
  expect(saved.body.contact_phone_e164).toBe('+14155552671');
  await expect(
    db.query(
      `INSERT INTO bookings SELECT (jsonb_populate_record(NULL::bookings,to_jsonb(b)||jsonb_build_object('id',gen_random_uuid(),'contact_phone_e164',NULL))).* FROM bookings b WHERE id=$1`,
      [b.booking_id],
    ),
  ).rejects.toMatchObject({ code: '23514', constraint: 'booking_phone_required' });
});
test('promotions are admin-only, versioned, labeled, filtered to published upcoming shows and removable', async () => {
  const eventId = (await db.query('SELECT event_id FROM performances WHERE id=$1', [performanceId]))
    .rows[0].event_id;
  await post(buyer, '/admin/events', {
    title: 'Forged',
    description: 'Not allowed',
    category: 'MOVIE',
  }).expect(403);
  const promotion = {
    expected_version: 1,
    promoted: true,
    sponsor_name: 'Fictional sponsor',
    promotion_priority: 90,
  };
  await put(buyer, `/admin/events/${eventId}/promotion`, promotion).expect(403);
  await admin.agent.put(`${base}/admin/events/${eventId}/promotion`).send(promotion).expect(403);
  await put(admin, `/admin/events/${eventId}/promotion`, promotion).expect(200);
  await put(admin, `/admin/events/${eventId}/promotion`, promotion).expect(409);
  await buyer.agent.get(`${base}/admin/events/${eventId}`).expect(403);
  expect((await admin.agent.get(`${base}/admin/events/${eventId}`).expect(200)).body.version).toBe(
    2,
  );
  const featured = await supertest(app.getHttpServer()).get(`${base}/promotions`).expect(200);
  expect(featured.body.items).toHaveLength(1);
  expect(featured.body.items[0].sponsor_name).toBe('Fictional sponsor');
  const draftEvent = (
    await post(admin, '/admin/events', {
      title: 'Draft movie',
      description: 'Not published',
      category: 'MOVIE',
    }).expect(201)
  ).body;
  await put(admin, `/admin/events/${draftEvent.id}/promotion`, {
    ...promotion,
    sponsor_name: null,
    promotion_priority: 100,
  }).expect(200);
  expect((await supertest(app.getHttpServer()).get(`${base}/promotions`)).body.items).toHaveLength(
    1,
  );
  await put(admin, `/admin/events/${eventId}/promotion`, {
    ...promotion,
    expected_version: 2,
    promoted: false,
    sponsor_name: null,
  }).expect(200);
  expect((await supertest(app.getHttpServer()).get(`${base}/promotions`)).body.items).toHaveLength(
    0,
  );
  const concerts = await supertest(app.getHttpServer())
    .get(`${base}/events?category=CONCERT&q=Motion`)
    .expect(200);
  expect(concerts.body.items).toHaveLength(1);
  expect(
    (await supertest(app.getHttpServer()).get(`${base}/events?category=MOVIE`)).body.items,
  ).toHaveLength(0);
  await post(admin, '/admin/events', {
    title: 'Other',
    description: 'Unknown category',
    category: 'SPORT',
  }).expect(422);
});
test('venue directory validates fields and timezone; draft arc layout supports chosen capacity and freezes on publication', async () => {
  const body = {
    name: 'New Cinema',
    address_line1: '10 Example Street',
    address_line2: null,
    city: 'Pune',
    region: 'Maharashtra',
    postal_code: '411001',
    country_code: 'IN',
    timezone: 'Asia/Kolkata',
    venue_type: 'CINEMA',
  };
  await post(buyer, '/admin/venues', body).expect(403);
  await post(admin, '/admin/venues', { ...body, timezone: 'Not/AZone' }).expect(422);
  await post(admin, '/admin/venues', { ...body, city: ' ' }).expect(422);
  const venue = (await post(admin, '/admin/venues', body).expect(201)).body;
  expect((await admin.agent.get(`${base}/admin/venues/${venue.id}`).expect(200)).body.city).toBe(
    'Pune',
  );
  const event = (
    await post(admin, '/admin/events', {
      title: 'Arc film',
      description: 'A fictional movie',
      category: 'MOVIE',
    }).expect(201)
  ).body;
  const start = Date.now() + 86400000;
  const cfg = {
    venue_id: venue.id,
    label: 'Screen one',
    starts_at: new Date(start).toISOString(),
    ends_at: new Date(start + 7200000).toISOString(),
    sales_open_at: new Date().toISOString(),
    sales_close_at: new Date(start - 60000).toISOString(),
    ...arcLayout(
      {
        seated: 37,
        vip: 9,
        standing: 0,
        seatsPerRow: 8,
        vipPrice: 70000,
        standardPrice: 40000,
        standingPrice: 0,
        stageLabel: 'SCREEN',
      },
      randomUUID,
    ),
  };
  const draft = (await post(admin, `/admin/events/${event.id}/performances`, cfg).expect(201)).body;
  await post(admin, `/admin/performances/${draft.id}/publish`, {
    expected_configuration_version: 1,
  }).expect(200);
  const map = (
    await supertest(app.getHttpServer()).get(`${base}/performances/${draft.id}/map`).expect(200)
  ).body;
  expect(map.seats).toHaveLength(37);
  expect(map.pools.find((p: any) => p.tier_label === 'VIP').capacity).toBe(9);
  expect(
    new Set(map.seats.filter((s: any) => s.row_label === 'A').map((s: any) => s.y)).size,
  ).toBeGreaterThan(1);
  await put(admin, `/admin/performances/${draft.id}/configuration`, {
    ...cfg,
    expected_configuration_version: 1,
  }).expect(409);
  await put(admin, `/admin/venues/${venue.id}`, {
    ...body,
    name: 'Renamed cinema',
    expected_version: 1,
  }).expect(200);
  await put(admin, `/admin/venues/${venue.id}`, { ...body, expected_version: 1 }).expect(409);
  const saved = (await supertest(app.getHttpServer()).get(`${base}/events/${event.id}`).expect(200))
    .body;
  expect(saved.performances[0].venue_snapshot.name).toBe('New Cinema');
  expect(
    (await supertest(app.getHttpServer()).get(`${base}/events?category=MOVIE`)).body.items[0].id,
  ).toBe(event.id);
});
test('admin booking desk restricts buyer contacts and supports event/performance filters and stable pagination', async () => {
  const eventId = (await db.query('SELECT event_id FROM performances WHERE id=$1', [performanceId]))
    .rows[0].event_id;
  const a = await checkout(buyer, await hold()),
    b = await checkout(buyer2, await hold(buyer2, holdBody(standing)));
  await settle(a.attempt_id);
  await supertest(app.getHttpServer()).get(`${base}/admin/events/${eventId}/bookings`).expect(401);
  await buyer.agent.get(`${base}/admin/events/${eventId}/bookings`).expect(403);
  // Distinct PostgreSQL timestamps inside one JavaScript millisecond must not skip a row.
  await db.query(
    "UPDATE bookings SET created_at=CASE WHEN id=$1 THEN '2026-10-24T00:00:00.000123Z'::timestamptz ELSE '2026-10-24T00:00:00.000456Z'::timestamptz END",
    [a.booking_id],
  );
  const one = (
    await admin.agent.get(`${base}/admin/events/${eventId}/bookings?limit=1`).expect(200)
  ).body;
  expect(one.summary.bookings).toBe(2);
  expect(one.summary.confirmed_tickets).toBe(2);
  expect(one.items).toHaveLength(1);
  const two = (
    await admin.agent
      .get(`${base}/admin/events/${eventId}/bookings?limit=1&cursor=${one.next_cursor}`)
      .expect(200)
  ).body;
  expect(two.items[0].id).not.toBe(one.items[0].id);
  expect(two.next_cursor).toBeNull();
  const filtered = (
    await admin.agent
      .get(
        `${base}/admin/events/${eventId}/bookings?status=CONFIRMED&performance_id=${performanceId}&q=${a.booking_reference}`,
      )
      .expect(200)
  ).body;
  expect(filtered.items).toHaveLength(1);
  expect(filtered.items[0].contact_phone_e164).toBe('+14155552671');
  expect(filtered.items[0].items).toHaveLength(2);
  expect(JSON.stringify(filtered)).not.toContain('password_hash');
  expect(JSON.stringify(filtered)).not.toContain('token_hash');
  await admin.agent
    .get(`${base}/admin/events/${eventId}/bookings?performance_id=${randomUUID()}`)
    .expect(422);
  expect(
    (await admin.agent.get(`${base}/admin/events/${eventId}/bookings?status=PENDING`)).body.items[0]
      .id,
  ).toBe(b.booking_id);
});

test('historical null-phone booking snapshots can still settle and be read after the contact-policy migration', async () => {
  const b = await checkout(buyer, await hold());
  // Model a pre-migration pending booking, without weakening the new INSERT rule.
  await db.query('UPDATE bookings SET contact_phone_e164=NULL WHERE id=$1', [b.booking_id]);
  await settle(b.attempt_id);
  const saved = await buyer.agent.get(`${base}/bookings/${b.booking_id}`).expect(200);
  expect(saved.body.booking_status).toBe('CONFIRMED');
  expect(saved.body.contact_phone_e164).toBeNull();
});

test('M5 exhausted database pool returns a retryable dependency failure', async () => {
  const clients = await Promise.all(Array.from({ length: 12 }, () => db.pool.connect()));
  try {
    const response = await buyer.agent.get(`${base}/auth/me`);
    expect(response.status).toBe(503);
    expect(response.body.error.code).toBe('DEPENDENCY_UNAVAILABLE');
    expect(response.headers['retry-after']).toBe('1');
  } finally {
    for (const client of clients) client.release();
  }
});

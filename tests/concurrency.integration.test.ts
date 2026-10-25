import { randomUUID } from 'node:crypto';
import { mkdirSync, writeFileSync } from 'node:fs';
import { Database, Row } from '../apps/api/src/db';
import { Booking } from '../apps/api/src/booking';
import { Recovery } from '../apps/api/src/recovery';
import { Catalog } from '../apps/api/src/catalog';
import { seed } from '../db/scripts/seed';
import { reconcile } from '../db/scripts/reconcile';
import { Actor, blocked, until } from './support/m3-harness';

let db: Database, booking: Booking, recovery: Recovery, a: Actor, b: Actor;
let performanceId: string, seated: Row, standing: Row, seats: Row[];
const actors: Actor[] = [];
async function actor(email?: string) {
  const instance = new Actor();
  actors.push(instance);
  return instance.ready(email);
}
function body(pool = seated, chosen = seats.slice(0, 1), quantity = 1) {
  return {
    performance_id: performanceId,
    pool_id: pool.id,
    selection:
      pool.allocation_mode === 'SEATED'
        ? { mode: 'SEATED', quantity: chosen.length, seat_ids: chosen.map((s) => s.id) }
        : { mode: 'STANDING', quantity },
    expected_unit_price_minor: pool.unit_price_minor,
    currency: 'INR',
  };
}
async function hold(who = a, input = body()) {
  const result = await who.http('POST', '/holds', input);
  expect(result.status).toBe(201);
  return result.body;
}
function terms(h: Row, version = 1) {
  return {
    expected_total_minor: h.total_minor,
    currency: 'INR',
    expected_profile_version: version,
  };
}
async function checkout(who: Actor, h: Row) {
  const result = await who.http('POST', `/holds/${h.hold_id}/checkout`, terms(h));
  expect(result.status).toBe(202);
  return result.body;
}
async function event(attemptId: string) {
  const out = (
    await db.query(
      'SELECT o.*,a.provider_reference FROM simulator_outcomes o JOIN payment_attempts a ON a.id=o.attempt_id WHERE a.id=$1',
      [attemptId],
    )
  ).rows[0];
  return {
    event_id: out.provider_event_id,
    attempt_reference: out.provider_reference,
    outcome: out.outcome,
    amount_minor: out.amount_minor,
    currency: out.currency,
  };
}
async function inbox(attemptId: string) {
  return recovery.receive(await event(attemptId));
}
async function overdue(holdId: string) {
  await db.query(
    "UPDATE holds SET created_at=clock_timestamp()-interval '11 minutes',expires_at=date_trunc('milliseconds',clock_timestamp())-interval '1 second' WHERE id=$1",
    [holdId],
  );
}
async function state(holdId: string) {
  return (await db.query('SELECT state FROM holds WHERE id=$1', [holdId])).rows[0].state;
}
async function count(table: string) {
  return (await db.query(`SELECT count(*)::int AS n FROM ${table}`)).rows[0].n;
}
async function consistent() {
  expect(await reconcile(db)).toEqual({ consistent: true, violations: [] });
}

// Force A to hold all business locks with uncommitted writes, and prove B is blocked
// in another PostgreSQL backend before allowing A to commit. No sleep chooses a winner.
async function ordered(first: () => Promise<any>, second: () => Promise<any>) {
  await a.arm([{ name: 'transaction.beforeCommit', wait: true }]);
  await b.arm();
  const firstResult = first();
  const locked = await a.point('transaction.beforeCommit');
  const secondResult = second();
  const start = await b.point('transaction.begin');
  expect(start.pid).not.toBe(locked.pid);
  expect(a.child.pid).not.toBe(b.child.pid);
  await blocked(db, start.pid);
  a.resume('transaction.beforeCommit');
  return Promise.all([firstResult, secondResult]);
}

beforeAll(async () => {
  if (
    process.env.NODE_ENV !== 'test' ||
    new URL(process.env.DATABASE_URL!).pathname !== '/ticketflow_test'
  )
    throw new Error('Disposable database required.');
  db = new Database();
  booking = new Booking(db);
  recovery = new Recovery(db, booking);
  await seed(db);
});
beforeEach(async () => {
  await db.query(
    'TRUNCATE sessions,venues,events,performances,sections,tiers,inventory_pools,performance_seats,holds,hold_items,bookings,booking_items,payment_attempts,simulator_outcomes,payment_events,payment_event_conflicts,compensations,idempotency_records,transition_history',
  );
  await db.query(
    "UPDATE users SET phone_e164='+14155552671',profile_version=1,account_status='ACTIVE'",
  );
  await seed(db);
  performanceId = (await db.query("SELECT id FROM performances WHERE status='PUBLISHED'")).rows[0]
    .id;
  const pools = (await db.query('SELECT * FROM inventory_pools')).rows;
  seated = pools.find((p) => p.allocation_mode === 'SEATED')!;
  standing = pools.find((p) => p.allocation_mode === 'STANDING')!;
  await db.query('UPDATE inventory_pools SET capacity=5,available=5 WHERE id=$1', [standing.id]);
  standing.capacity = standing.available = 5;
  seats = (await db.query('SELECT * FROM performance_seats ORDER BY display_order')).rows;
  [a, b] = await Promise.all([actor('buyer@example.test'), actor('buyer2@example.test')]);
});
afterEach(async () => {
  const completed = actors.splice(0);
  await Promise.all(completed.map((p) => p.kill()));
  // SIGKILL closes sockets asynchronously; wait for PostgreSQL to finish aborting before snapshot.
  await until(
    db,
    'SELECT NOT EXISTS(SELECT 1 FROM pg_stat_activity WHERE datname=current_database() AND pid<>pg_backend_pid() AND xact_start IS NOT NULL) AS ok',
  );
  const reconciliation = await reconcile(db);
  const name = expect.getState().currentTestName!;
  mkdirSync('artifacts/m3/traces', { recursive: true });
  writeFileSync(
    `artifacts/m3/traces/${name.replace(/[^a-zA-Z0-9_-]/g, '_')}.json`,
    JSON.stringify(
      {
        test: name,
        reconciliation,
        actors: completed.map((p) => ({
          processId: p.child.pid,
          events: p.events.filter((e) => ['checkpoint', 'clock'].includes(e.type)),
        })),
      },
      null,
      2,
    ),
  );
  expect(reconciliation).toEqual({ consistent: true, violations: [] });
});
afterAll(async () => {
  await db?.pool.end();
});

test.each([1, 2, 3])(
  'C-01/C-04 last-seat race, independent API processes (repetition %i)',
  async () => {
    await db.query('DELETE FROM performance_seats WHERE pool_id=$1 AND id<>$2', [
      seated.id,
      seats[0].id,
    ]);
    await db.query('UPDATE inventory_pools SET capacity=1,available=1 WHERE id=$1', [seated.id]);
    const [win, lose] = await ordered(
      () => a.http('POST', '/holds', body()),
      () => b.http('POST', '/holds', body()),
    );
    expect(win.status).toBe(201);
    expect(lose.body.error.code).toBe('SEATS_UNAVAILABLE');
    expect(await count('holds')).toBe(1);
    expect(
      (await db.query('SELECT held,available FROM inventory_pools WHERE id=$1', [seated.id]))
        .rows[0],
    ).toEqual({ held: 1, available: 0 });
  },
);
test.each([1, 2, 3])(
  'C-02 overlapping [A,B]/[B,C] selection rolls back entire loser (repetition %i)',
  async () => {
    const [win, lose] = await ordered(
      () => a.http('POST', '/holds', body(seated, seats.slice(0, 2))),
      () => b.http('POST', '/holds', body(seated, seats.slice(1, 3))),
    );
    expect(win.status).toBe(201);
    expect(lose.status).toBe(409);
    expect(await count('hold_items')).toBe(2);
    expect(
      (
        await db.query('SELECT state,current_hold_id FROM performance_seats WHERE id=$1', [
          seats[2].id,
        ])
      ).rows[0],
    ).toEqual({ state: 'AVAILABLE', current_hold_id: null });
  },
);
test.each([1, 2, 3])('C-03 standing 3+3 exceeds capacity five (repetition %i)', async () => {
  const [win, lose] = await ordered(
    () => a.http('POST', '/holds', body(standing, [], 3)),
    () => b.http('POST', '/holds', body(standing, [], 3)),
  );
  expect(win.status).toBe(201);
  expect(lose.body.error.code).toBe('INSUFFICIENT_CAPACITY');
  expect(
    (await db.query('SELECT available,held FROM inventory_pools WHERE id=$1', [standing.id]))
      .rows[0],
  ).toEqual({ available: 2, held: 3 });
});
test.each(['same', 'changed'])(
  'C-05/C-06 simultaneous create idempotency: %s payload',
  async (variant) => {
    await b.ready('buyer@example.test');
    const key = randomUUID();
    const [first, second] = await ordered(
      () => a.http('POST', '/holds', body(), key),
      () => b.http('POST', '/holds', variant === 'same' ? body() : body(seated, [seats[1]]), key),
    );
    expect(first.status).toBe(201);
    if (variant === 'same') {
      expect(second.body).toEqual(first.body);
      expect(second.headers['idempotency-replayed']).toBe('true');
    } else expect(second.body.error.code).toBe('IDEMPOTENCY_CONFLICT');
    expect(await count('holds')).toBe(1);
    expect(await count('idempotency_records')).toBe(1);
  },
);
test.each(['same-key', 'different-key'])(
  'C-05/C-06 concurrent checkout uses one booking/attempt/outcome: %s',
  async (variant) => {
    const h = await hold();
    await b.ready('buyer@example.test');
    const key = randomUUID();
    const [first, second] = await ordered(
      () => a.http('POST', `/holds/${h.hold_id}/checkout`, terms(h), key),
      () =>
        b.http(
          'POST',
          `/holds/${h.hold_id}/checkout`,
          terms(h),
          variant === 'same-key' ? key : randomUUID(),
        ),
    );
    expect(first.status).toBe(202);
    expect(second.status).toBe(202);
    expect(second.body.booking_id).toBe(first.body.booking_id);
    expect(second.body.attempt_id).toBe(first.body.attempt_id);
    if (variant === 'same-key') expect(second.body).toEqual(first.body);
    for (const table of ['bookings', 'booking_items', 'payment_attempts', 'simulator_outcomes'])
      expect(await count(table)).toBe(1);
  },
);
test('C-06 checkout fingerprint covers changed price, profile, and target hold', async () => {
  const h = await hold();
  const key = randomUUID();
  expect((await a.http('POST', `/holds/${h.hold_id}/checkout`, terms(h), key)).status).toBe(202);
  for (const change of [
    { expected_total_minor: h.total_minor + 1 },
    { expected_profile_version: 2 },
  ]) {
    expect(
      (await a.http('POST', `/holds/${h.hold_id}/checkout`, { ...terms(h), ...change }, key)).body
        .error.code,
    ).toBe('IDEMPOTENCY_CONFLICT');
  }
  await overdue(h.hold_id);
  await booking.expireHold(h.hold_id);
  const next = await hold(a, body(seated, [seats[1]]));
  expect(
    (await a.http('POST', `/holds/${next.hold_id}/checkout`, terms(next), key)).body.error.code,
  ).toBe('IDEMPOTENCY_CONFLICT');
  expect(await count('bookings')).toBe(1);
});
test('C-09 one buyer racing across pools retains only one live hold', async () => {
  await b.ready('buyer@example.test');
  const [win, lose] = await ordered(
    () => a.http('POST', '/holds', body()),
    () => b.http('POST', '/holds', body(standing)),
  );
  expect(win.status).toBe(201);
  expect(lose.body.error.code).toBe('ACTIVE_HOLD_EXISTS');
  expect(await count('holds')).toBe(1);
});
test('C-10 five confirmed tickets plus concurrent final-ticket requests cannot exceed six', async () => {
  const h = await hold(a, body(seated, seats.slice(0, 5)));
  const checked = await checkout(a, h);
  await recovery.process((await inbox(checked.attempt_id)).id);
  await b.ready('buyer@example.test');
  expect((await a.http('POST', '/holds', body(seated, seats.slice(5, 7)))).body.error.code).toBe(
    'PURCHASE_LIMIT_EXCEEDED',
  );
  const [win, lose] = await ordered(
    () => a.http('POST', '/holds', body(seated, [seats[5]])),
    () => b.http('POST', '/holds', body(standing)),
  );
  expect(win.status).toBe(201);
  expect(lose.body.error.code).toBe('ACTIVE_HOLD_EXISTS');
  expect(
    (
      await db.query(
        "SELECT sum(quantity)::int AS n FROM holds WHERE state IN ('CONFIRMED','ACTIVE')",
      )
    ).rows[0].n,
  ).toBe(6);
});

test.each(['payment-first', 'expiry-first'])('C-11 confirmation/expiry race: %s', async (order) => {
  const h = await hold(),
    checked = await checkout(a, h),
    receipt = await inbox(checked.attempt_id);
  if (order === 'expiry-first') await overdue(h.hold_id);
  const [first, second] = await ordered(
    () =>
      order === 'payment-first'
        ? a.rpc('process', { id: receipt.id })
        : a.rpc('expire', { id: h.hold_id }),
    () =>
      order === 'payment-first'
        ? b.rpc('expire', { id: h.hold_id })
        : b.rpc('process', { id: receipt.id }),
  );
  expect(first).toBeNull();
  expect(second).toBeNull();
  expect(await state(h.hold_id)).toBe(order === 'payment-first' ? 'CONFIRMED' : 'EXPIRED');
  expect(await count('compensations')).toBe(order === 'payment-first' ? 0 : 1);
});
test.each(['checkout', 'payment', 'release'])(
  'C-12 database deadline passes during pool lock wait: %s',
  async (operation) => {
    const h = await hold();
    let receipt: Row | undefined;
    if (operation === 'payment') receipt = await inbox((await checkout(a, h)).attempt_id);
    const lock = await db.pool.connect();
    try {
      await lock.query('BEGIN');
      await lock.query('SELECT id FROM inventory_pools WHERE id=$1 FOR UPDATE', [seated.id]);
      const expiry = (
        await lock.query(
          "UPDATE holds SET expires_at=date_trunc('milliseconds',clock_timestamp())+interval '600 milliseconds' WHERE id=$1 RETURNING expires_at",
          [h.hold_id],
        )
      ).rows[0].expires_at;
      // Commit the fixture deadline separately; the pool remains held by this transaction.
      await lock.query('COMMIT');
      await lock.query('BEGIN');
      await lock.query('SELECT id FROM inventory_pools WHERE id=$1 FOR UPDATE', [seated.id]);
      await a.arm();
      const request =
        operation === 'payment'
          ? a.rpc('process', { id: receipt!.id })
          : a.http(
              'POST',
              `/holds/${h.hold_id}/${operation}`,
              operation === 'checkout' ? terms(h) : {},
            );
      const start = await a.point('transaction.begin');
      expect(Date.parse(start.started)).toBeLessThan(expiry.getTime());
      await blocked(db, start.pid);
      await until(db, 'SELECT clock_timestamp()>=$1::timestamptz AS ok', [expiry]);
      await lock.query('COMMIT');
      const result = await request;
      if (operation === 'checkout') expect(result.body.error.code).toBe('HOLD_EXPIRED');
      if (operation === 'release') expect(result.body.stored_state).toBe('EXPIRED');
      expect(await state(h.hold_id)).toBe('EXPIRED');
      if (operation === 'payment') expect(await count('compensations')).toBe(1);
    } finally {
      await lock.query('ROLLBACK');
      lock.release();
    }
  },
);
test.each(['checkout', 'payment', 'release', 'expiry'])(
  'C-13 exact persisted deadline equality (isolated decision clock): %s',
  async (operation) => {
    const h = await hold();
    let receipt: Row | undefined;
    if (operation === 'payment') receipt = await inbox((await checkout(a, h)).attempt_id);
    await a.arm([], h.expires_at);
    const result =
      operation === 'payment'
        ? await a.rpc('process', { id: receipt!.id })
        : operation === 'expiry'
          ? await a.rpc('expire', { id: h.hold_id })
          : await a.http(
              'POST',
              `/holds/${h.hold_id}/${operation}`,
              operation === 'checkout' ? terms(h) : {},
            );
    if (operation === 'checkout') expect(result.body.error.code).toBe('HOLD_EXPIRED');
    expect(await state(h.hold_id)).toBe('EXPIRED');
    expect(a.events.filter((e) => e.type === 'clock').every((e) => e.value === h.expires_at)).toBe(
      true,
    );
    await a.rpc('expire', { id: h.hold_id });
    expect(
      (
        await db.query(
          "SELECT count(*)::int AS n FROM transition_history WHERE hold_id=$1 AND to_state='EXPIRED'",
          [h.hold_id],
        )
      ).rows[0].n,
    ).toBe(1);
  },
);
test('C-14/C-30 stopped worker retains stale allocation; restart releases once; old key replays original', async () => {
  const key = randomUUID(),
    original = await a.http('POST', '/holds', body(), key),
    h = original.body;
  await overdue(h.hold_id);
  const view = await a.http('GET', `/holds/${h.hold_id}`);
  expect(view.body.stored_state).toBe('ACTIVE');
  expect(view.body.effective_state).toBe('EXPIRED');
  expect(view.body.allocation_cleanup_pending).toBe(true);
  expect((await b.http('POST', '/holds', body())).body.error.code).toBe('SEATS_UNAVAILABLE');
  expect(await state(h.hold_id)).toBe('ACTIVE');
  const restartedWorker = await actor();
  await restartedWorker.rpc('tick');
  await restartedWorker.rpc('tick');
  expect(await state(h.hold_id)).toBe('EXPIRED');
  expect((await a.http('POST', `/holds/${h.hold_id}/checkout`, terms(h))).body.error.code).toBe(
    'HOLD_EXPIRED',
  );
  expect((await a.http('POST', '/holds', body(), key)).body).toEqual(original.body);
  const next = await hold(b);
  expect(next.hold_id).not.toBe(h.hold_id);
});
test('C-15/C-16 checkout near deadline keeps it; late success after resale only compensates', async () => {
  const h = await hold();
  await a.arm([], new Date(Date.parse(h.expires_at) - 1).toISOString());
  const checked = await checkout(a, h);
  expect(checked.expires_at).toBe(h.expires_at);
  await a.arm();
  await overdue(h.hold_id);
  await booking.expireHold(h.hold_id);
  const newOwner = await hold(b);
  const receipt = await inbox(checked.attempt_id);
  await recovery.process(receipt.id);
  expect(await state(h.hold_id)).toBe('EXPIRED');
  expect(await state(newOwner.hold_id)).toBe('ACTIVE');
  expect(
    (await db.query('SELECT current_hold_id FROM performance_seats WHERE id=$1', [seats[0].id]))
      .rows[0].current_hold_id,
  ).toBe(newOwner.hold_id);
  expect((await db.query('SELECT state FROM compensations')).rows[0].state).toBe('REQUIRED');
  await consistent();
  await recovery.compensate((await db.query('SELECT id FROM compensations')).rows[0].id);
});

test.each(['expiry', 'inbox', 'compensation'])(
  'C-26 two worker processes compete for %s',
  async (kind) => {
    const h = await hold();
    let resource = h.hold_id,
      method = 'expire';
    if (kind !== 'expiry') {
      const checked = await checkout(a, h);
      if (kind === 'compensation') await overdue(h.hold_id);
      resource = (await inbox(checked.attempt_id)).id;
      method = 'process';
      if (kind === 'compensation') {
        await recovery.process(resource);
        resource = (await db.query('SELECT id FROM compensations')).rows[0].id;
        method = 'compensate';
      }
    } else await overdue(h.hold_id);
    await ordered(
      () => a.rpc(method, { id: resource }),
      () => b.rpc(method, { id: resource }),
    );
    const target =
      kind === 'expiry' ? 'hold_id' : kind === 'inbox' ? 'payment_event_id' : 'compensation_id';
    const terminal = kind === 'expiry' ? 'EXPIRED' : kind === 'inbox' ? 'PROCESSED' : 'COMPLETED';
    expect(
      (
        await db.query(
          `SELECT count(*)::int AS n FROM transition_history WHERE ${target}=$1 AND to_state=$2`,
          [resource, terminal],
        )
      ).rows[0].n,
    ).toBe(1);
  },
);
test.each(['checkout', 'release', 'expiry'])(
  'C-29 buyer release competes with %s',
  async (winner) => {
    const h = await hold();
    await b.ready('buyer@example.test');
    if (winner === 'expiry') await overdue(h.hold_id);
    const [first, second] = await ordered(
      () =>
        winner === 'expiry'
          ? a.rpc('expire', { id: h.hold_id })
          : a.http('POST', `/holds/${h.hold_id}/${winner}`, winner === 'checkout' ? terms(h) : {}),
      () =>
        b.http(
          'POST',
          `/holds/${h.hold_id}/${winner === 'release' ? 'checkout' : 'release'}`,
          winner === 'release' ? terms(h) : {},
        ),
    );
    if (winner === 'checkout') {
      expect(first.status).toBe(202);
      expect(second.body.error.code).toBe('INVALID_STATE');
    }
    if (winner === 'release') {
      expect(first.status).toBe(200);
      expect(second.body.error.code).toBe('INVALID_STATE');
    }
    expect(await state(h.hold_id)).toBe(
      winner === 'checkout' ? 'CHECKOUT_PENDING' : winner === 'release' ? 'RELEASED' : 'EXPIRED',
    );
  },
);

test.each(['create.seatsWritten', 'transaction.beforeCommit'])(
  'C-24 SIGKILL mid-allocation at %s rolls back writes/history/key',
  async (point) => {
    const key = randomUUID();
    await a.arm([{ name: point, wait: true }]);
    const pending = a.http('POST', '/holds', body(), key).catch(() => null);
    await a.point(point);
    await consistent();
    await a.kill();
    await pending;
    await until(db, 'SELECT NOT EXISTS(SELECT 1 FROM holds) AS ok');
    for (const table of ['holds', 'hold_items', 'idempotency_records', 'transition_history'])
      expect(await count(table)).toBe(0);
    await b.ready('buyer@example.test');
    expect((await b.http('POST', '/holds', body(), key)).status).toBe(201);
  },
);
test.each(['transaction.beforeCommit', 'transaction.committed'])(
  'C-22/C-24 SIGKILL checkout at %s recovers one durable workflow',
  async (point) => {
    const h = await hold(),
      key = randomUUID();
    await a.arm([{ name: point, wait: true }]);
    const pending = a.http('POST', `/holds/${h.hold_id}/checkout`, terms(h), key).catch(() => null);
    await a.point(point);
    await a.kill();
    await pending;
    await b.ready('buyer@example.test');
    const retry = await b.http('POST', `/holds/${h.hold_id}/checkout`, terms(h), key);
    expect(retry.status).toBe(202);
    if (point === 'transaction.committed')
      expect(retry.headers['idempotency-replayed']).toBe('true');
    await db.query("UPDATE simulator_outcomes SET due_at=clock_timestamp()-interval '1 second'");
    await b.rpc('tick');
    await b.rpc('tick');
    expect(await state(h.hold_id)).toBe('CONFIRMED');
    for (const table of ['bookings', 'payment_attempts', 'simulator_outcomes', 'payment_events'])
      expect(await count(table)).toBe(1);
  },
);
test('C-23 SIGKILL after inbox receipt before delivery acknowledgment causes safe redelivery', async () => {
  const h = await hold(),
    checked = await checkout(a, h);
  const out = (
    await db.query(
      "UPDATE simulator_outcomes SET due_at=clock_timestamp()-interval '1 second' RETURNING id",
    )
  ).rows[0];
  await a.arm([{ name: 'delivery.received', wait: true }]);
  const pending = a.rpc('deliver', { id: out.id }).catch(() => null);
  await a.point('delivery.received');
  await a.kill();
  await pending;
  expect(
    (await db.query('SELECT processing_state FROM payment_events')).rows[0].processing_state,
  ).toBe('PENDING');
  expect(
    (await db.query('SELECT first_delivered_at FROM simulator_outcomes')).rows[0]
      .first_delivered_at,
  ).toBeNull();
  await consistent();
  await b.rpc('tick');
  await b.rpc('tick');
  expect(await state(h.hold_id)).toBe('CONFIRMED');
  expect(await count('payment_events')).toBe(1);
  expect(
    (await db.query('SELECT delivery_attempts FROM simulator_outcomes')).rows[0].delivery_attempts,
  ).toBe(1);
  expect(checked.attempt_id).toBeTruthy();
});
test.each(['payment.attemptWritten', 'transaction.beforeCommit', 'transaction.committed'])(
  'C-24 SIGKILL finalization at %s preserves atomic state/history',
  async (point) => {
    const h = await hold(),
      receipt = await inbox((await checkout(a, h)).attempt_id);
    await a.arm([{ name: point, wait: true }]);
    const pending = a.rpc('process', { id: receipt.id }).catch(() => null);
    await a.point(point);
    await consistent();
    await a.kill();
    await pending;
    await b.rpc('process', { id: receipt.id });
    await b.rpc('process', { id: receipt.id });
    expect(await state(h.hold_id)).toBe('CONFIRMED');
    expect(
      (await db.query('SELECT processing_attempts FROM payment_events WHERE id=$1', [receipt.id]))
        .rows[0].processing_attempts,
    ).toBe(1);
  },
);
test.each(['transaction.beforeCommit', 'transaction.committed'])(
  'C-27 SIGKILL compensation at %s recovers exactly once',
  async (point) => {
    const h = await hold(),
      receipt = await inbox((await checkout(a, h)).attempt_id);
    await overdue(h.hold_id);
    await recovery.process(receipt.id);
    const comp = (await db.query('SELECT id FROM compensations')).rows[0];
    await a.arm([{ name: point, wait: true }]);
    const pending = a.rpc('compensate', { id: comp.id }).catch(() => null);
    await a.point(point);
    await consistent();
    await a.kill();
    await pending;
    await b.rpc('compensate', { id: comp.id });
    await b.rpc('compensate', { id: comp.id });
    expect((await db.query('SELECT state,processing_attempts FROM compensations')).rows[0]).toEqual(
      { state: 'COMPLETED', processing_attempts: 1 },
    );
  },
);

test.each(['create', 'checkout'])(
  'C-25 committed %s HTTP response lost by process kill; same-key retry/owner GET recover',
  async (operation) => {
    const h = operation === 'checkout' ? await hold() : null,
      key = randomUUID();
    const path = h ? `/holds/${h.hold_id}/checkout` : '/holds',
      input = h ? terms(h) : body();
    await a.arm([{ name: 'transaction.committed', wait: true }]);
    const lost = a.http('POST', path, input, key).then(
      () => 'unexpected response',
      () => 'socket lost',
    );
    await a.point('transaction.committed');
    await a.kill();
    expect(await lost).toBe('socket lost');
    await b.ready('buyer@example.test');
    const retry = await b.http('POST', path, input, key);
    expect(retry.status).toBe(h ? 202 : 201);
    expect(retry.headers['idempotency-replayed']).toBe('true');
    const stored = (
      await db.query('SELECT response_body FROM idempotency_records WHERE key=$1', [key])
    ).rows[0].response_body;
    expect(retry.body).toEqual(stored);
    const current = await b.http('GET', `/holds/${retry.body.hold_id}`);
    expect(current.status).toBe(200);
    expect(await count('holds')).toBe(1);
    expect(await count('payment_attempts')).toBe(h ? 1 : 0);
  },
);

test('C-28 actual lock timeout returns bounded 503/Retry-After and leaves key reusable', async () => {
  const lock = await db.pool.connect(),
    key = randomUUID();
  await lock.query('BEGIN');
  await lock.query('SELECT id FROM inventory_pools WHERE id=$1 FOR UPDATE', [seated.id]);
  try {
    const start = Date.now(),
      response = await a.http('POST', '/holds', body(), key);
    expect(response.status).toBe(503);
    expect(response.headers['retry-after']).toBe('1');
    expect(response.body.error.code).toBe('CONTENTION_RETRY');
    expect(Date.now() - start).toBeLessThan(4000);
    expect(await count('idempotency_records')).toBe(0);
    expect(await count('holds')).toBe(0);
  } finally {
    await lock.query('ROLLBACK');
    lock.release();
  }
  expect((await a.http('POST', '/holds', body(), key)).status).toBe(201);
});
test('C-28 real PostgreSQL serialization failure retries the entire allocation with a fresh snapshot', async () => {
  const serial = {
    name: 'transaction.begin',
    times: 3,
    sql: 'SET TRANSACTION ISOLATION LEVEL REPEATABLE READ',
  };
  await a.arm([serial, { name: 'transaction.beforeCommit', wait: true }]);
  await b.arm([serial]);
  const first = a.http('POST', '/holds', body());
  await a.point('transaction.beforeCommit');
  const second = b.http('POST', '/holds', body());
  const start = await b.point('transaction.begin');
  await blocked(db, start.pid);
  a.resume('transaction.beforeCommit');
  expect((await first).status).toBe(201);
  expect((await second).body.error.code).toBe('SEATS_UNAVAILABLE');
  expect(b.events.filter((e) => e.name === 'transaction.retry').map((e) => e.details.code)).toEqual(
    ['40001'],
  );
});
test('C-28 real two-backend deadlock is detected and retried within three attempts', async () => {
  await a.arm([{ name: 'deadlock.first', wait: true }]);
  await b.arm([{ name: 'deadlock.first', wait: true }]);
  const first = a.rpc('deadlock', { first: a.user.id, second: b.user.id }),
    second = b.rpc('deadlock', { first: b.user.id, second: a.user.id });
  await Promise.all([a.point('deadlock.first'), b.point('deadlock.first')]);
  a.resume('deadlock.first');
  b.resume('deadlock.first');
  await Promise.all([first, second]);
  expect(
    [...a.events, ...b.events]
      .filter((e) => e.name === 'transaction.retry')
      .map((e) => e.details.code),
  ).toEqual(['40P01']);
  expect(await count('holds')).toBe(0);
});
test.each(['40001', '40P01'])(
  'C-28 retry budget exhaustion using isolated SQL fault %s rolls back all three allocations',
  async (code) => {
    const key = randomUUID();
    await a.arm([
      {
        name: 'create.allocated',
        times: 3,
        sql: `DO $$ BEGIN RAISE EXCEPTION USING ERRCODE='${code}', MESSAGE='M3 injected transaction abort'; END $$`,
      },
    ]);
    const result = await a.http('POST', '/holds', body(), key);
    expect(result.status).toBe(503);
    expect(result.headers['retry-after']).toBe('1');
    expect(a.events.filter((e) => e.name === 'create.allocated')).toHaveLength(3);
    expect(a.events.filter((e) => e.name === 'transaction.retry')).toHaveLength(2);
    for (const table of ['holds', 'hold_items', 'idempotency_records', 'transition_history'])
      expect(await count(table)).toBe(0);
    await a.arm();
    expect((await a.http('POST', '/holds', body(), key)).status).toBe(201);
  },
);
test('C-28 retried checkout rechecks deadline after an aborted transaction', async () => {
  const h = await hold();
  await a.arm([
    {
      name: 'transaction.beforeCommit',
      sql: "DO $$ BEGIN RAISE EXCEPTION USING ERRCODE='40001'; END $$",
    },
    { name: 'transaction.retry', wait: true },
  ]);
  const pending = a.http('POST', `/holds/${h.hold_id}/checkout`, terms(h));
  await a.point('transaction.retry');
  await overdue(h.hold_id);
  a.resume('transaction.retry');
  const result = await pending;
  expect(result.body.error.code).toBe('HOLD_EXPIRED');
  expect(await count('bookings')).toBe(0);
  expect(await count('payment_attempts')).toBe(0);
  expect(await state(h.hold_id)).toBe('EXPIRED');
});

test.each(['profile', 'checkout'])(
  'C-41 concurrent contact edit/checkout serializes: %s first',
  async (winner) => {
    const h = await hold();
    await b.ready('buyer@example.test');
    const edit = () => ({
      expected_profile_version: 1,
      full_name: 'Changed contact',
      phone_e164: null,
    });
    const [first, second] = await ordered(
      () =>
        winner === 'profile'
          ? a.http('PUT', '/me/profile', edit())
          : a.http('POST', `/holds/${h.hold_id}/checkout`, terms(h)),
      () =>
        winner === 'profile'
          ? b.http('POST', `/holds/${h.hold_id}/checkout`, terms(h))
          : b.http('PUT', '/me/profile', edit()),
    );
    if (winner === 'profile') {
      expect(first.status).toBe(200);
      expect(second.body.error.code).toBe('PROFILE_CHANGED');
      expect(await count('bookings')).toBe(0);
    } else {
      expect(first.status).toBe(202);
      expect(second.status).toBe(200);
      expect(
        (await db.query('SELECT contact_phone_e164 FROM bookings')).rows[0].contact_phone_e164,
      ).toBe('+14155552671');
    }
  },
);
test.each(['amount', 'currency', 'reference', 'outcome'])(
  'C-19/C-20 contradictory %s event quarantines without altering success',
  async (field) => {
    const h = await hold(),
      checked = await checkout(a, h),
      valid = await event(checked.attempt_id);
    await recovery.process((await recovery.receive(valid)).id);
    const changed: Row = { ...valid, event_id: `invalid-${randomUUID()}` };
    if (field === 'amount') changed.amount_minor++;
    if (field === 'currency') changed.currency = 'USD';
    if (field === 'reference') changed.attempt_reference = `unknown-${randomUUID()}`;
    if (field === 'outcome') changed.outcome = 'FAILED';
    const received = await b.rpc('receive', { event: changed });
    await b.rpc('process', { id: received.id });
    expect(
      (await db.query('SELECT processing_state FROM payment_events WHERE id=$1', [received.id]))
        .rows[0].processing_state,
    ).toBe('QUARANTINED');
    expect(await state(h.hold_id)).toBe('CONFIRMED');
    expect(await count('compensations')).toBe(0);
  },
);
test('C-17/C-18/C-19 concurrent duplicate delivery and changed same-ID payload retain one original/conflict', async () => {
  const h = await hold(),
    valid = await event((await checkout(a, h)).attempt_id);
  const [one, two] = await ordered(
    () => a.rpc('receive', { event: valid }),
    () => b.rpc('receive', { event: valid }),
  );
  expect(one.id).toBe(two.id);
  await recovery.process(one.id);
  await a.arm();
  await b.arm();
  const changed = { ...valid, amount_minor: valid.amount_minor + 1 };
  const conflicts = await ordered(
    () => a.rpc('receive', { event: changed }),
    () => b.rpc('receive', { event: changed }),
  );
  expect(conflicts.every((r) => r.conflict)).toBe(true);
  expect(await count('payment_event_conflicts')).toBe(1);
  const semantic = { ...valid, event_id: `semantic-${randomUUID()}` };
  const dupe = await recovery.receive(semantic);
  await recovery.process(dupe.id);
  await recovery.process(dupe.id);
  expect(await state(h.hold_id)).toBe('CONFIRMED');
  expect(
    (
      await db.query(
        "SELECT count(*)::int AS n FROM transition_history WHERE hold_id=$1 AND to_state='CONFIRMED'",
        [h.hold_id],
      )
    ).rows[0].n,
  ).toBe(1);
});

test('C-26 two polling workers discover the same expiry candidate before either acts', async () => {
  const h = await hold();
  await overdue(h.hold_id);
  await a.arm([{ name: 'worker.scanned', wait: true }]);
  await b.arm([{ name: 'worker.scanned', wait: true }]);
  const one = a.rpc('tick'),
    two = b.rpc('tick');
  const discovered = await Promise.all([a.point('worker.scanned'), b.point('worker.scanned')]);
  expect(discovered.every((e) => e.details.ids.includes(h.hold_id))).toBe(true);
  a.resume('worker.scanned');
  b.resume('worker.scanned');
  expect(await one).toEqual({ errors: 0 });
  expect(await two).toEqual({ errors: 0 });
  expect(await state(h.hold_id)).toBe('EXPIRED');
});
test('C-26 concurrent simulator delivery acknowledges one durable inbox receipt', async () => {
  const h = await hold();
  await checkout(a, h);
  const out = (
    await db.query(
      "UPDATE simulator_outcomes SET due_at=clock_timestamp()-interval '1 second' RETURNING id",
    )
  ).rows[0];
  await ordered(
    () => a.rpc('deliver', { id: out.id }),
    () => b.rpc('deliver', { id: out.id }),
  );
  expect(await count('payment_events')).toBe(1);
  await b.rpc('tick');
  expect(await state(h.hold_id)).toBe('CONFIRMED');
});
test('C-12 create waiting for pool lock rechecks sales closure', async () => {
  const lock = await db.pool.connect();
  try {
    const close = (
      await db.query(
        "UPDATE performances SET sales_close_at=date_trunc('milliseconds',clock_timestamp())+interval '600 milliseconds' WHERE id=$1 RETURNING sales_close_at",
        [performanceId],
      )
    ).rows[0].sales_close_at;
    await lock.query('BEGIN');
    await lock.query('SELECT id FROM inventory_pools WHERE id=$1 FOR UPDATE', [seated.id]);
    await a.arm();
    const pending = a.http('POST', '/holds', body());
    const start = await a.point('transaction.begin');
    expect(Date.parse(start.started)).toBeLessThan(close.getTime());
    await blocked(db, start.pid);
    await until(db, 'SELECT clock_timestamp()>=$1::timestamptz AS ok', [close]);
    await lock.query('COMMIT');
    expect((await pending).body.error.code).toBe('SALES_CLOSED');
    expect(await count('holds')).toBe(0);
  } finally {
    await lock.query('ROLLBACK');
    lock.release();
  }
});
test('C-28 real statement timeout rolls back provisional idempotency and allocation', async () => {
  const key = randomUUID();
  await a.arm([{ name: 'create.allocated', sql: 'SELECT pg_sleep(10)' }]);
  const response = await a.http('POST', '/holds', body(), key);
  expect(response.status).toBe(503);
  expect(response.headers['retry-after']).toBe('1');
  for (const table of ['holds', 'hold_items', 'transition_history', 'idempotency_records'])
    expect(await count(table)).toBe(0);
  await a.arm();
  expect((await a.http('POST', '/holds', body(), key)).status).toBe(201);
});
test('C-10 six confirmed tickets at one performance do not consume another performance limit', async () => {
  const h = await hold(a, body(seated, seats.slice(0, 6)));
  const checked = await checkout(a, h);
  await recovery.process((await inbox(checked.attempt_id)).id);
  const catalog = new Catalog(db),
    adminId = (await db.query("SELECT id FROM users WHERE role='ADMIN'")).rows[0].id;
  const eventId = (await db.query('SELECT event_id FROM performances WHERE id=$1', [performanceId]))
    .rows[0].event_id;
  // Match the JSON wire representation consumed by the configuration contract.
  const config = JSON.parse(JSON.stringify((await catalog.configurations(eventId)).items[0]));
  const { id, status, configuration_version, ...input } = config;
  input.tiers = input.tiers.map((t: Row) => ({ ...t, id: randomUUID(), oldId: t.id }));
  input.sections = input.sections.map((s: Row) => ({
    ...s,
    id: randomUUID(),
    pool_id: randomUUID(),
    tier_id: input.tiers.find((t: Row) => t.oldId === s.tier_id).id,
    seats: s.seats.map((v: Row) => ({ ...v, id: randomUUID() })),
  }));
  input.tiers = input.tiers.map(({ oldId, ...t }: Row) => t);
  const next = await catalog.configure(adminId, eventId, null, input);
  await catalog.publish(next.id, { expected_configuration_version: 1 });
  const pool = (
    await db.query(
      "SELECT * FROM inventory_pools WHERE performance_id=$1 AND allocation_mode='STANDING'",
      [next.id],
    )
  ).rows[0];
  const second = await a.http('POST', '/holds', { ...body(pool, [], 5), performance_id: next.id });
  expect(second.status).toBe(201);
});
test('C-38 committed booking survives loss of originating API and absent worker process', async () => {
  const h = await hold(),
    checked = await checkout(a, h);
  await recovery.process((await inbox(checked.attempt_id)).id);
  const cookie = a.cookie;
  await a.kill();
  // Another process reloads only the opaque session cookie and reads the committed booking.
  b.cookie = cookie;
  const result = await b.http('GET', `/bookings/${checked.booking_id}`);
  expect(result.status).toBe(200);
  expect(result.body.booking_status).toBe('CONFIRMED');
  expect(result.body.booking_reference).toBe(checked.booking_reference);
});
test('C-42 remaining composite membership chain rejects invalid tier, section and item provenance', async () => {
  const h = await hold(),
    other = await hold(b, body(standing)),
    checked = await checkout(a, h);
  const p2 = randomUUID(),
    tier2 = randomUUID(),
    section2 = randomUUID();
  await db.query(
    "INSERT INTO performances SELECT (jsonb_populate_record(NULL::performances,to_jsonb(p)||jsonb_build_object('id',$1::uuid))).* FROM performances p WHERE id=$2",
    [p2, performanceId],
  );
  await db.query(
    "INSERT INTO tiers SELECT (jsonb_populate_record(NULL::tiers,to_jsonb(t)||jsonb_build_object('id',$1::uuid,'performance_id',$2::uuid))).* FROM tiers t WHERE id=$3",
    [tier2, p2, seated.tier_id],
  );
  await db.query(
    "INSERT INTO sections SELECT (jsonb_populate_record(NULL::sections,to_jsonb(s)||jsonb_build_object('id',$1::uuid,'performance_id',$2::uuid))).* FROM sections s WHERE id=$3",
    [section2, p2, seated.section_id],
  );
  const otherItem = (await db.query('SELECT id FROM hold_items WHERE hold_id=$1', [other.hold_id]))
    .rows[0].id;
  for (const [sql, values] of [
    ['UPDATE inventory_pools SET tier_id=$1 WHERE id=$2', [tier2, seated.id]],
    ['UPDATE inventory_pools SET section_id=$1 WHERE id=$2', [section2, seated.id]],
    [
      'UPDATE booking_items SET hold_id=$1 WHERE booking_id=$2',
      [other.hold_id, checked.booking_id],
    ],
    [
      'UPDATE booking_items SET hold_item_id=$1 WHERE booking_id=$2',
      [otherItem, checked.booking_id],
    ],
    ['UPDATE hold_items SET performance_seat_id=$1 WHERE hold_id=$2', [randomUUID(), h.hold_id]],
  ] as [string, unknown[]][]) {
    await expect(db.query(sql, values)).rejects.toMatchObject({ code: '23503' });
    await consistent();
  }
});
test('C-39 reconciliation detects corrupted durable history as well as inventory', async () => {
  const h = await hold();
  const row = (await db.query('SELECT id FROM transition_history WHERE hold_id=$1', [h.hold_id]))
    .rows[0];
  await db.query("UPDATE transition_history SET to_state='RELEASED' WHERE id=$1", [row.id]);
  expect((await reconcile(db)).violations).toContainEqual({
    invariant: 'history_current',
    id: h.hold_id,
  });
  await db.query("UPDATE transition_history SET to_state='ACTIVE' WHERE id=$1", [row.id]);
  await consistent();
  const checked = await checkout(a, h);
  await recovery.process((await inbox(checked.attempt_id)).id);
  // Wall time is diagnostic, not a total sequence. Force tied times and reverse UUID order.
  await db.query("UPDATE transition_history SET created_at='2026-10-24T00:00:00Z'");
  await db.query(
    "UPDATE transition_history SET id=CASE to_state WHEN 'ACTIVE' THEN 'ffffffff-ffff-ffff-ffff-ffffffffffff'::uuid WHEN 'CHECKOUT_PENDING' THEN '77777777-7777-7777-7777-777777777777'::uuid ELSE '11111111-1111-1111-1111-111111111111'::uuid END WHERE hold_id=$1",
    [h.hold_id],
  );
  await consistent();
  // Reverse timestamps as well; the stored transition path still defines the chain.
  await db.query(
    "UPDATE transition_history SET created_at=CASE WHEN from_state IS NULL THEN '2026-10-24T00:00:02Z'::timestamptz ELSE '2026-10-24T00:00:01Z'::timestamptz END",
  );
  await consistent();
});
test('fault controls reject production mode and a pool constructed for another database', async () => {
  const environment = process.env.NODE_ENV,
    connection = process.env.DATABASE_URL;
  const control = { checkpoint: async () => undefined };
  try {
    Object.assign(process.env, { NODE_ENV: 'production' });
    expect(() => db.installTestControl(control)).toThrow('Fault controls require');
    Object.assign(process.env, { NODE_ENV: 'test' });
    const url = new URL(connection!);
    url.pathname = '/ticketflow_demo';
    process.env.DATABASE_URL = url.toString();
    const wrong = new Database();
    process.env.DATABASE_URL = connection;
    try {
      expect(() => wrong.installTestControl(control)).toThrow('Fault controls require');
    } finally {
      await wrong.pool.end();
    }
  } finally {
    Object.assign(process.env, { NODE_ENV: environment });
    process.env.DATABASE_URL = connection;
  }
});

test.each(['failure-first', 'expiry-first'])(
  'C-11/C-21 definitive failure competes with expiry: %s',
  async (order) => {
    await a.rpc('scenario', { value: 'failure' });
    const h = await hold(),
      checked = await checkout(a, h),
      receipt = await inbox(checked.attempt_id);
    if (order === 'expiry-first') await overdue(h.hold_id);
    await ordered(
      () =>
        order === 'failure-first'
          ? a.rpc('process', { id: receipt.id })
          : a.rpc('expire', { id: h.hold_id }),
      () =>
        order === 'failure-first'
          ? b.rpc('expire', { id: h.hold_id })
          : b.rpc('process', { id: receipt.id }),
    );
    expect(await state(h.hold_id)).toBe(order === 'failure-first' ? 'RELEASED' : 'EXPIRED');
    expect((await db.query('SELECT status FROM payment_attempts')).rows[0].status).toBe('FAILED');
    expect(await count('compensations')).toBe(0);
  },
);
test('C-24 SIGKILL expiry after inventory writes rolls back the release before restart', async () => {
  const h = await hold();
  await overdue(h.hold_id);
  await a.arm([{ name: 'hold.inventoryWritten', wait: true }]);
  const pending = a.rpc('expire', { id: h.hold_id }).catch(() => null);
  await a.point('hold.inventoryWritten');
  await consistent();
  await a.kill();
  await pending;
  expect(await state(h.hold_id)).toBe('ACTIVE');
  await b.rpc('expire', { id: h.hold_id });
  await b.rpc('expire', { id: h.hold_id });
  expect(await state(h.hold_id)).toBe('EXPIRED');
});
test('C-25 lost committed release response replays without freeing inventory twice', async () => {
  const h = await hold(),
    key = randomUUID();
  await a.arm([{ name: 'transaction.committed', wait: true }]);
  const lost = a.http('POST', `/holds/${h.hold_id}/release`, {}, key).then(
    () => 'unexpected response',
    () => 'socket lost',
  );
  await a.point('transaction.committed');
  await a.kill();
  expect(await lost).toBe('socket lost');
  await b.ready('buyer@example.test');
  const retry = await b.http('POST', `/holds/${h.hold_id}/release`, {}, key);
  expect(retry.status).toBe(200);
  expect(retry.headers['idempotency-replayed']).toBe('true');
  expect(retry.body.stored_state).toBe('RELEASED');
  expect(
    (await db.query('SELECT available,held FROM inventory_pools WHERE id=$1', [seated.id])).rows[0],
  ).toEqual({ available: 24, held: 0 });
});

test('M5 simultaneous idempotency FK locks do not deadlock buyer-lock acquisition', async () => {
  await b.ready('buyer@example.test');
  await Promise.all([
    a.arm([{ name: 'idempotency.beforeBuyer', wait: true }]),
    b.arm([{ name: 'idempotency.beforeBuyer', wait: true }]),
  ]);
  const first = a.http('POST', '/holds', body(standing, [], 2));
  const second = b.http('POST', '/holds', body(standing, [], 2));
  const gates = await Promise.all([
    a.point('idempotency.beforeBuyer'),
    b.point('idempotency.beforeBuyer'),
  ]);
  expect(gates[0].pid).not.toBe(gates[1].pid);
  // Both INSERTs have completed and hold FK KEY SHARE locks before either buyer lock.
  a.resume('idempotency.beforeBuyer');
  b.resume('idempotency.beforeBuyer');
  const outcomes = await Promise.all([first, second]);
  expect(outcomes.map((r) => r.status).sort()).toEqual([201, 409]);
  expect(outcomes.find((r) => r.status === 409)?.body.error.code).toBe('ACTIVE_HOLD_EXISTS');
  expect(await count('holds')).toBe(1);
  expect(await count('idempotency_records')).toBe(2);
});

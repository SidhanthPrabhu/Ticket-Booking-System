import 'reflect-metadata';
import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import { mkdir, writeFile, readFile } from 'node:fs/promises';
import { monitorEventLoopDelay, performance } from 'node:perf_hooks';
import { gzipSync } from 'node:zlib';
import { Database, Row } from '../../apps/api/src/db';
import { Catalog } from '../../apps/api/src/catalog';
import { digest } from '../../apps/api/src/identity';
import { arcLayout } from '../../packages/contracts/src/layout';
import { reconcile } from '../../db/scripts/reconcile';

const directory = 'docs/testing/m4/raw';
const api = process.env.M4_API_URL || '';
const db = new Database();
const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
type Buyer = { id: string; token: string; csrf: string };
type Show = { id: string; event: string; pools: Row[]; seats: Row[] };
type RequestSample = {
  at_ms: number;
  operation: string;
  ms: number;
  status: number;
  code: string | null;
  classification: string;
  bytes: number;
};
let buyers: Buyer[] = [],
  shows: Show[] = [];
let samples: RequestSample[] = [],
  origin = 0,
  sequence = 0;
const bookings = new Map<string, number>();
const expected = new Set(['SEATS_UNAVAILABLE', 'INSUFFICIENT_CAPACITY']);
function percentiles(values: number[]) {
  const sorted = [...values].sort((a, b) => a - b);
  const pick = (p: number) =>
    sorted.length ? sorted[Math.max(0, Math.ceil(sorted.length * p) - 1)] : null;
  return { n: sorted.length, p50: pick(0.5), p95: pick(0.95), p99: pick(0.99), max: pick(1) };
}
async function save(name: string, value: unknown, compressed = false) {
  const data = JSON.stringify(value, null, compressed ? undefined : 2) + '\n';
  await writeFile(
    `${directory}/${name}.json${compressed ? '.gz' : ''}`,
    compressed ? gzipSync(data) : data,
  );
}
async function guard() {
  assert.equal(new URL(process.env.DATABASE_URL || '').pathname, '/ticketflow_m4');
  assert.equal(new URL(process.env.DATABASE_URL || '').hostname, 'perf-db');
  assert.equal((await db.query('SELECT current_database() AS name')).rows[0].name, 'ticketflow_m4');
  assert.equal(new URL(api).hostname, 'api');
  await mkdir(directory, { recursive: true });
  await db.query('CREATE EXTENSION IF NOT EXISTS pg_stat_statements');
}
async function request(operation: string, path: string, buyer?: Buyer, body?: unknown) {
  const start = performance.now();
  let status = 0,
    code: string | null = null,
    bytes = 0,
    data: Row = {};
  try {
    const response = await fetch(`${api}${path}`, {
      method: body === undefined ? 'GET' : 'POST',
      headers: {
        ...(buyer ? { cookie: `tf_session=${buyer.token}`, 'x-csrf-token': buyer.csrf } : {}),
        ...(body === undefined
          ? {}
          : {
              origin: 'http://localhost:3000',
              'content-type': 'application/json',
              'idempotency-key': randomUUID(),
            }),
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      signal: AbortSignal.timeout(10000),
    });
    status = response.status;
    const text = await response.text();
    bytes = Buffer.byteLength(text);
    data = JSON.parse(text);
    code = data.error?.code ?? null;
  } catch (error: any) {
    code = error.name === 'TimeoutError' ? 'CLIENT_TIMEOUT' : `CLIENT_${error.name}`;
  }
  const classification =
    status >= 200 && status < 300 && !code
      ? 'success'
      : status === 409 && code && expected.has(code)
        ? 'business_conflict'
        : 'system_error';
  samples.push({
    at_ms: start - origin,
    operation,
    ms: performance.now() - start,
    status,
    code,
    classification,
    bytes,
  });
  return { status, data, classification };
}
async function counts() {
  const result: Row = {};
  for (const table of [
    'users',
    'sessions',
    'events',
    'performances',
    'inventory_pools',
    'performance_seats',
    'holds',
    'bookings',
    'payment_attempts',
    'simulator_outcomes',
    'payment_events',
    'compensations',
    'transition_history',
    'idempotency_records',
  ])
    result[table] = (await db.query(`SELECT count(*)::int AS n FROM ${table}`)).rows[0].n;
  result.holds_by_state = (
    await db.query('SELECT state,count(*)::int AS n FROM holds GROUP BY state ORDER BY state')
  ).rows;
  result.bookings_by_status = (
    await db.query(
      'SELECT status,count(*)::int AS n,sum(quantity)::int AS tickets FROM bookings GROUP BY status ORDER BY status',
    )
  ).rows;
  return result;
}
async function setup(hot = false, recovery = false) {
  // Guarded disposable database only. All preceding work must already be drained/reconciled.
  await guard();
  await db.query('TRUNCATE users CASCADE');
  buyers = [];
  shows = [];
  sequence = 0;
  bookings.clear();
  // Password login is excluded; pre-created opaque sessions still exercise server auth/CSRF on every request.
  for (let i = 0; i < 512; i++) {
    const buyer = {
      id: randomUUID(),
      token: randomBytes(32).toString('base64url'),
      csrf: randomBytes(32).toString('base64url'),
    };
    await db.query(
      "INSERT INTO users(id,email,full_name,phone_e164,password_hash,role) VALUES($1,$2,'Fictional M4 Buyer','+14155552671','not-a-login-hash','BUYER')",
      [buyer.id, `m4-${i}@example.test`],
    );
    await db.query(
      "INSERT INTO sessions(id,user_id,token_hash,csrf_token_hash,expires_at) VALUES($1,$2,$3,$4,clock_timestamp()+interval '24 hours')",
      [randomUUID(), buyer.id, digest(buyer.token), digest(buyer.csrf)],
    );
    buyers.push(buyer);
  }
  const admin = randomUUID();
  await db.query(
    "INSERT INTO users(id,email,full_name,password_hash,role) VALUES($1,'m4-admin@example.test','M4 Admin','not-a-login-hash','ADMIN')",
    [admin],
  );
  const venue = randomUUID();
  await db.query(
    "INSERT INTO venues(id,name,address_line1,city,country_code,timezone,created_by) VALUES($1,'M4 Fictional Hall','1 Example Avenue','Bengaluru','IN','Asia/Kolkata',$2)",
    [venue, admin],
  );
  const catalog = new Catalog(db);
  const start = Date.now() + (recovery ? 20000 : 30 * 86400000);
  for (let i = 0; i < (hot || recovery ? 1 : 48); i++) {
    const event = await catalog.createEvent(admin, {
      title: `M4 Event ${i}`,
      description: 'Reproducible fictional performance fixture.',
      category: (['MOVIE', 'STAND_UP', 'CONCERT'] as const)[i % 3],
    });
    const show = await catalog.configure(admin, event.id, null, {
      venue_id: venue,
      label: `M4 Performance ${i}`,
      starts_at: new Date(start).toISOString(),
      ends_at: new Date(start + 7200000).toISOString(),
      sales_open_at: new Date(Date.now() - 86400000).toISOString(),
      sales_close_at: new Date(start - 1).toISOString(),
      ...arcLayout(
        {
          seated: hot ? 2 : 240,
          vip: hot ? 2 : 240,
          standing: hot ? 6 : 1000,
          seatsPerRow: 12,
          vipPrice: 150000,
          standardPrice: 100000,
          standingPrice: 75000,
          stageLabel: 'STAGE',
        },
        randomUUID,
      ),
    });
    await catalog.publish(show.id, { expected_configuration_version: 1 });
    shows.push({
      id: show.id,
      event: event.id,
      pools: (
        await db.query(
          'SELECT * FROM inventory_pools WHERE performance_id=$1 ORDER BY allocation_mode',
          [show.id],
        )
      ).rows,
      seats: (
        await db.query(
          'SELECT s.id FROM performance_seats s JOIN inventory_pools p ON p.id=s.pool_id WHERE p.performance_id=$1 ORDER BY s.display_order',
          [show.id],
        )
      ).rows,
    });
  }
  await db.query('ANALYZE');
  return counts();
}
async function create(buyer: Buyer, show: Show, seated: boolean, slot: number, hot: boolean) {
  const pool = show.pools.find((p) => p.allocation_mode === (seated ? 'SEATED' : 'STANDING'))!;
  const offset = hot ? 0 : (slot * 2) % show.seats.length;
  return request(seated ? 'hold_seated' : 'hold_standing', '/holds', buyer, {
    performance_id: show.id,
    pool_id: pool.id,
    selection: seated
      ? {
          mode: 'SEATED',
          quantity: 2,
          seat_ids: [show.seats[offset].id, show.seats[offset + 1].id],
        }
      : { mode: 'STANDING', quantity: hot ? 4 : 2 },
    expected_unit_price_minor: pool.unit_price_minor,
    currency: 'INR',
  });
}
async function iteration(profile: string, n: number, slots: number[]) {
  const showIndex = profile === 'contention' ? 0 : n % shows.length;
  const show = shows[showIndex];
  const choice = n % 10;
  if (profile === 'reads' || (profile === 'mixed' && choice < 6)) {
    const path =
      choice === 0
        ? '/events?limit=20'
        : choice === 1
          ? '/promotions'
          : choice === 2
            ? `/events/${show.event}`
            : choice === 3
              ? `/performances/${show.id}/map`
              : `/performances/${show.id}/availability`;
    const operation =
      choice === 0
        ? 'catalog'
        : choice === 1
          ? 'promotions'
          : choice === 2
            ? 'event'
            : choice === 3
              ? 'map'
              : 'availability';
    await request(operation, path);
    return;
  }
  // One pair per mutation in mixed, avoiding accidental live-hold/purchase-limit pressure.
  const m = sequence++;
  assert(
    profile === 'contention' || m < 512 * shows.length,
    'Fixture pair budget exhausted; enlarge dataset, never bypass buyer rules',
  );
  const buyer = buyers[m % buyers.length];
  const selectedShow =
    profile === 'contention'
      ? show
      : shows[((m % buyers.length) + Math.floor(m / buyers.length)) % shows.length];
  const selectedIndex = shows.indexOf(selectedShow);
  const seated = profile === 'contention' ? m % 2 === 0 : choice % 2 === 0;
  const hold = await create(
    buyer,
    selectedShow,
    seated,
    slots[selectedIndex]++,
    profile === 'contention',
  );
  if (hold.status !== 201) return;
  assert.equal(hold.data.selection.quantity, seated || profile !== 'contention' ? 2 : 4);
  if (profile === 'contention' || choice < 8) {
    await request('release', `/holds/${hold.data.hold_id}/release`, buyer, {});
  } else {
    const accepted = await request('checkout', `/holds/${hold.data.hold_id}/checkout`, buyer, {
      expected_total_minor: hold.data.total_minor,
      currency: 'INR',
      expected_profile_version: 1,
    });
    if (accepted.status === 202) {
      assert.equal(accepted.data.booking_status, 'PENDING');
      bookings.set(accepted.data.booking_id, performance.now());
      await request('booking_status', `/bookings/${accepted.data.booking_id}`, buyer);
    }
  }
}
async function drain() {
  const start = performance.now();
  while (true) {
    const result = (
      await db.query(
        "SELECT (SELECT count(*) FROM payment_attempts WHERE status='PENDING')::int AS attempts,(SELECT count(*) FROM payment_events WHERE processing_state='PENDING')::int AS inbox,(SELECT count(*) FROM compensations WHERE state='REQUIRED')::int AS compensation,(SELECT count(*) FROM holds WHERE state IN ('ACTIVE','CHECKOUT_PENDING'))::int AS live",
      )
    ).rows[0];
    if (Object.values(result).every((n) => n === 0))
      return { ms: performance.now() - start, backlog: result };
    assert(
      performance.now() - start < 120000,
      `Drain exceeded 120 seconds: ${JSON.stringify(result)}`,
    );
    await pause(200);
  }
}
async function databaseStats() {
  await db.query('SELECT pg_stat_clear_snapshot()');
  return (
    await db.query(
      'SELECT xact_commit,xact_rollback,blks_read,blks_hit,tup_returned,tup_fetched,tup_inserted,tup_updated,tup_deleted,temp_files,temp_bytes,deadlocks,blk_read_time,blk_write_time FROM pg_stat_database WHERE datname=current_database()',
    )
  ).rows[0];
}
async function reconciliation(name: string) {
  const result = await reconcile(db);
  await save(`${name}-reconciliation`, result);
  assert(result.consistent, JSON.stringify(result));
}
async function window(profile: string, concurrency: number, durationMs: number, observe: boolean) {
  const slots = Array(shows.length).fill(0);
  const waits: Row[] = [];
  let stop = false;
  const monitor = async () => {
    while (!stop) {
      const at = performance.now() - origin;
      const result = (
        await db.query(
          "SELECT count(*) FILTER(WHERE state='active')::int AS active,count(*) FILTER(WHERE wait_event_type='Lock')::int AS lock_waiters,count(*) FILTER(WHERE wait_event_type='IO')::int AS io_waiters,count(*) FILTER(WHERE cardinality(pg_blocking_pids(pid))>0)::int AS blocked FROM pg_stat_activity WHERE datname=current_database() AND pid<>pg_backend_pid()",
        )
      ).rows[0];
      waits.push({ at_ms: at, ...result });
      await pause(100);
    }
  };
  origin = performance.now();
  samples = [];
  const observer = observe ? monitor() : Promise.resolve();
  let iterations = 0;
  await Promise.all(
    Array.from({ length: concurrency }, async () => {
      while (performance.now() - origin < durationMs) await iteration(profile, iterations++, slots);
    }),
  );
  const elapsed = performance.now() - origin;
  stop = true;
  await observer;
  return { elapsed_ms: elapsed, admitted_iterations: iterations, waits };
}
async function measured(profile: string, concurrency: number, repetition: number) {
  const name = `${profile}-c${concurrency}-r${repetition}`;
  console.log(`START ${name}`);
  const initial = await setup(profile === 'contention');
  // Warmup has its own evidence; it is excluded from measured timings, not silently counted.
  await window(profile, concurrency, 5000, false);
  const warmup = { requests: samples.length, drain: await drain() };
  await reconciliation(`${name}-warmup`);
  const before = await counts();
  bookings.clear();
  await db.query('SELECT pg_stat_statements_reset()');
  const statsBefore = await databaseStats();
  const cpuBefore = process.cpuUsage();
  const utilizationBefore = performance.eventLoopUtilization();
  const delay = monitorEventLoopDelay({ resolution: 10 });
  delay.enable();
  const result = await window(profile, concurrency, 30000, true);
  delay.disable();
  const cpu = process.cpuUsage(cpuBefore);
  const utilization = performance.eventLoopUtilization(utilizationBefore);
  // SQL snapshot precedes drain/reconciliation. No setup SQL enters these statement totals.
  const statements = (
    await db.query(
      'SELECT queryid::text,query,calls,total_exec_time,mean_exec_time,rows,shared_blks_hit,shared_blks_read,temp_blks_written,shared_blk_read_time,shared_blk_write_time FROM pg_stat_statements ORDER BY total_exec_time DESC',
    )
  ).rows;
  const statsAfter = await databaseStats();
  const atWindowEnd = await counts();
  const draining = await drain();
  const final = await counts();
  const settlement = bookings.size
    ? (
        await db.query(
          'SELECT id,created_at,confirmed_at,EXTRACT(EPOCH FROM(confirmed_at-created_at))*1000 AS pending_to_confirmed_ms FROM bookings WHERE id=ANY($1::uuid[]) ORDER BY id',
          [[...bookings.keys()]],
        )
      ).rows
    : [];
  await reconciliation(name);
  const groups: Row = {};
  for (const sample of samples) {
    const key = `${sample.operation}/${sample.classification}`;
    (groups[key] ??= []).push(sample.ms);
  }
  const classifications: Row = {},
    statuses: Row = {},
    codes: Row = {};
  for (const sample of samples) {
    classifications[sample.classification] = (classifications[sample.classification] ?? 0) + 1;
    statuses[sample.status] = (statuses[sample.status] ?? 0) + 1;
    if (sample.code) codes[sample.code] = (codes[sample.code] ?? 0) + 1;
  }
  const summary = {
    name,
    recorded_at: new Date().toISOString(),
    profile,
    concurrency,
    repetition,
    admission_ms: 30000,
    warmup_ms: 5000,
    model: 'closed, zero think time; sequential requests within each journey; no automatic retries',
    initial,
    warmup,
    before,
    at_window_end: atWindowEnd,
    final,
    drain: draining,
    elapsed_ms: result.elapsed_ms,
    admitted_iterations: result.admitted_iterations,
    requests: samples.length,
    http_responses_per_second: samples.length / (result.elapsed_ms / 1000),
    successful_http_per_second: (classifications.success || 0) / (result.elapsed_ms / 1000),
    accepted_pending_checkouts: bookings.size,
    confirmed_bookings_during_window:
      (atWindowEnd.bookings_by_status.find((r: Row) => r.status === 'CONFIRMED')?.n || 0) -
      (before.bookings_by_status.find((r: Row) => r.status === 'CONFIRMED')?.n || 0),
    confirmed_bookings_after_drain:
      (final.bookings_by_status.find((r: Row) => r.status === 'CONFIRMED')?.n || 0) -
      (before.bookings_by_status.find((r: Row) => r.status === 'CONFIRMED')?.n || 0),
    latency_ms: percentiles(samples.map((s) => s.ms)),
    by_operation: Object.fromEntries(
      Object.entries(groups).map(([key, values]) => [key, percentiles(values as number[])]),
    ),
    classifications,
    statuses,
    codes,
    database_delta: Object.fromEntries(
      Object.keys(statsBefore).map((key) => [
        key,
        Number(statsAfter[key]) - Number(statsBefore[key]),
      ]),
    ),
    lock_samples: result.waits.length,
    samples_with_lock_waiters: result.waits.filter((r) => r.lock_waiters > 0).length,
    max_lock_waiters: Math.max(0, ...result.waits.map((r) => r.lock_waiters)),
    max_active_backends: Math.max(0, ...result.waits.map((r) => r.active)),
    generator: {
      cpu_us: cpu,
      event_loop_utilization: utilization.utilization,
      event_loop_delay_ms: {
        p50: delay.percentile(50) / 1e6,
        p99: delay.percentile(99) / 1e6,
        max: delay.max / 1e6,
      },
      rss_bytes: process.memoryUsage().rss,
    },
    pending_to_confirmed_ms: percentiles(settlement.map((r) => Number(r.pending_to_confirmed_ms))),
    reconciliation: { consistent: true, violations: [] },
  };
  await save(`${name}-settlement`, settlement, true);
  await save(`${name}-requests`, samples, true);
  await save(
    `${name}-database`,
    { statsBefore, statsAfter, statements, samples: result.waits },
    true,
  );
  await save(name, summary);
  console.log(
    JSON.stringify({
      name,
      requests: summary.requests,
      rps: summary.http_responses_per_second,
      errors: classifications.system_error || 0,
      accepted: bookings.size,
      drain_ms: draining.ms,
    }),
  );
  assert.equal(
    classifications.system_error || 0,
    0,
    'Unexpected response; retain evidence and investigate',
  );
  assert.equal(summary.confirmed_bookings_after_drain, bookings.size);
  await plans(name);
}
async function recoveryEnqueue(repetition: number) {
  const name = `recovery-r${repetition}`;
  const initial = await setup(false, true);
  samples = [];
  origin = performance.now();
  const records = await Promise.all(
    Array.from({ length: 64 }, async (_, i) => {
      const buyer = buyers[i];
      const hold = await create(buyer, shows[0], i % 2 === 0, i, false);
      assert.equal(hold.status, 201);
      let booking: string | null = null;
      if (i < 32) {
        const checkout = await request('checkout', `/holds/${hold.data.hold_id}/checkout`, buyer, {
          expected_total_minor: hold.data.total_minor,
          currency: 'INR',
          expected_profile_version: 1,
        });
        assert.equal(checkout.status, 202);
        booking = checkout.data.booking_id;
      }
      return { hold: hold.data.hold_id, booking, expires_at: hold.data.expires_at };
    }),
  );
  // Wait for the actual database clock; no deadline updates or test decision-clock adapter.
  while (
    (await db.query('SELECT count(*)::int AS n FROM holds WHERE expires_at>clock_timestamp()'))
      .rows[0].n
  )
    await pause(100);
  const overdue = await counts();
  assert.equal(overdue.holds, 64);
  await reconciliation(`${name}-worker-stopped`);
  await save(`${name}-enqueue-requests`, samples, true);
  await save(`${name}-fixture`, {
    initial,
    overdue,
    records,
    ready_at: new Date().toISOString(),
    enqueue_ms: performance.now() - origin,
    accepted_pending_checkouts: 32,
    worker_stopped: true,
  });
  console.log(`${name} deadlines passed; start worker then run recovery-finish ${repetition}`);
}
async function recoveryFinish(repetition: number) {
  const name = `recovery-r${repetition}`;
  const fixture = JSON.parse(await readFile(`${directory}/${name}-fixture.json`, 'utf8'));
  const start = performance.now();
  const draining = await drain();
  await reconciliation(name);
  const final = await counts();
  assert.deepEqual(final.bookings_by_status, [{ status: 'EXPIRED', n: 32, tickets: 64 }]);
  assert.deepEqual(final.holds_by_state, [{ state: 'EXPIRED', n: 64 }]);
  assert.equal(final.compensations, 32);
  assert.equal(
    (await db.query("SELECT count(*)::int AS n FROM compensations WHERE state='COMPLETED'")).rows[0]
      .n,
    32,
  );
  const rows = (
    await db.query(
      'SELECT h.id,h.expires_at,h.expired_at,b.status AS booking_status,a.status AS payment_status,o.due_at,e.received_at,e.processed_at,c.state AS compensation_state,c.completed_at,EXTRACT(EPOCH FROM(h.expired_at-h.expires_at))*1000 AS expiry_lag_ms,EXTRACT(EPOCH FROM(c.completed_at-h.expires_at))*1000 AS compensation_lag_ms FROM holds h LEFT JOIN bookings b ON b.hold_id=h.id LEFT JOIN payment_attempts a ON a.hold_id=h.id LEFT JOIN simulator_outcomes o ON o.attempt_id=a.id LEFT JOIN payment_events e ON e.resolved_attempt_id=a.id LEFT JOIN compensations c ON c.attempt_id=a.id ORDER BY h.id',
    )
  ).rows;
  await save(`${name}-transitions`, rows, true);
  await save(name, {
    name,
    repetition,
    fixture,
    final,
    drain: draining,
    observed_finish_ms: performance.now() - start,
    expiry_lag_ms: percentiles(rows.map((r) => Number(r.expiry_lag_ms))),
    compensation_lag_ms: percentiles(
      rows.filter((r) => r.compensation_lag_ms !== null).map((r) => Number(r.compensation_lag_ms)),
    ),
    accepted_pending_checkouts: 32,
    confirmed_bookings: 0,
    expired_bookings: 32,
    completed_compensations: 32,
    reconciliation: { consistent: true, violations: [] },
  });
  console.log(
    `${name} reconciled: 64 expired holds, 32 expired bookings, 32 completed compensations`,
  );
}
async function plans(name = 'final') {
  const show = (await db.query('SELECT id FROM performances LIMIT 1')).rows[0];
  const queries = [
    [
      "SELECT id FROM holds WHERE state IN ('ACTIVE','CHECKOUT_PENDING') AND expires_at<=clock_timestamp() ORDER BY expires_at LIMIT 100",
      [],
    ],
    [
      'SELECT id FROM simulator_outcomes WHERE due_at<=clock_timestamp() AND first_delivered_at IS NULL ORDER BY due_at LIMIT 100',
      [],
    ],
    [
      'SELECT s.id,s.state FROM performance_seats s JOIN inventory_pools p ON p.id=s.pool_id WHERE p.performance_id=$1 ORDER BY s.id',
      [show.id],
    ],
  ] as const;
  const result = [];
  for (const [sql, params] of queries)
    result.push({
      sql,
      plan: (await db.query(`EXPLAIN (ANALYZE,BUFFERS,FORMAT JSON) ${sql}`, [...params])).rows,
    });
  await save(`${name}-query-plans`, result, true);
}
async function diagnose(stage: string) {
  const source = await readFile(
    stage === 'before' ? 'docs/testing/m4/reconcile-before.txt' : 'db/scripts/reconcile.ts',
    'utf8',
  );
  const sql = source.split('await c.query(`')[1].split('`)')[0];
  const client = await db.pool.connect();
  const started = performance.now();
  try {
    await client.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
    await client.query("SET LOCAL statement_timeout='60s'");
    const plan = (await client.query(`EXPLAIN (ANALYZE,BUFFERS,FORMAT JSON) ${sql}`)).rows;
    await save(
      `reconciliation-${stage}-plan`,
      {
        recorded_at: new Date().toISOString(),
        elapsed_ms: performance.now() - started,
        counts: await counts(),
        plan,
      },
      true,
    );
  } finally {
    await client.query('ROLLBACK');
    client.release();
  }
}
async function verifyReconciliation() {
  const before = (await readFile('docs/testing/m4/reconcile-before.txt', 'utf8'))
    .split('await c.query(`')[1]
    .split('`)')[0];
  const after = (await readFile('db/scripts/reconcile.ts', 'utf8'))
    .split('await c.query(`')[1]
    .split('`)')[0];
  const client = await db.pool.connect();
  const evidence = [];
  try {
    await client.query('BEGIN ISOLATION LEVEL REPEATABLE READ');
    await client.query("SET LOCAL statement_timeout='60s'");
    const hold = (await client.query("SELECT id FROM holds WHERE state='CONFIRMED' LIMIT 1"))
      .rows[0].id;
    const cases = [
      ['valid', null],
      ['missing-root', 'DELETE FROM transition_history WHERE hold_id=$1 AND from_state IS NULL'],
      [
        'unreachable-edge',
        "UPDATE transition_history SET from_state='BROKEN' WHERE hold_id=$1 AND from_state='ACTIVE'",
      ],
      [
        'duplicate-edge',
        'INSERT INTO transition_history(id,target_kind,hold_id,actor_kind,actor_user_id,from_state,to_state,reason_code) SELECT gen_random_uuid(),target_kind,hold_id,actor_kind,actor_user_id,from_state,to_state,reason_code FROM transition_history WHERE hold_id=$1 LIMIT 1',
      ],
    ];
    for (const [name, mutation] of cases) {
      await client.query('SAVEPOINT fixture');
      if (mutation) await client.query(mutation, [hold]);
      const started = performance.now();
      const oldRows = (await client.query(before)).rows.sort((a, b) =>
        JSON.stringify(a).localeCompare(JSON.stringify(b)),
      );
      const beforeMs = performance.now() - started;
      const newStart = performance.now();
      const newRows = (await client.query(after)).rows.sort((a, b) =>
        JSON.stringify(a).localeCompare(JSON.stringify(b)),
      );
      assert.deepEqual(newRows, oldRows);
      if (mutation) assert(newRows.length > 0);
      else assert.equal(newRows.length, 0);
      evidence.push({
        name,
        before_ms: beforeMs,
        after_ms: performance.now() - newStart,
        identical_violations: newRows,
      });
      await client.query('ROLLBACK TO SAVEPOINT fixture');
    }
  } finally {
    await client.query('ROLLBACK');
    client.release();
  }
  await save('reconciliation-equivalence', {
    counts: await counts(),
    cases: evidence,
    mutations_rolled_back: true,
  });
  await reconciliation('scaled-after');
  console.log(
    'Scaled before/after equivalence and corruption detection passed; fixtures rolled back.',
  );
}
async function main() {
  await guard();
  const mode = process.argv[2];
  if (mode === 'baseline') {
    const environment = (
      await db.query(
        "SELECT version(),current_setting('max_connections') AS max_connections,current_setting('shared_buffers') AS shared_buffers,current_setting('fsync') AS fsync,current_setting('synchronous_commit') AS synchronous_commit,current_setting('track_io_timing') AS track_io_timing",
      )
    ).rows[0];
    await save('runtime', { node: process.version, environment });
    for (let repetition = 1; repetition <= 3; repetition++)
      for (const profile of ['reads', 'mixed', 'contention'])
        for (const concurrency of [8, 32]) await measured(profile, concurrency, repetition);
    await plans();
  } else if (mode === 'verify-reconciliation') {
    await verifyReconciliation();
  } else if (mode === 'diagnose') {
    await diagnose(process.argv[3]);
  } else if (mode === 'smoke') {
    await measured('mixed', 8, 0);
  } else if (mode === 'recovery-enqueue') await recoveryEnqueue(Number(process.argv[3]));
  else if (mode === 'recovery-finish') await recoveryFinish(Number(process.argv[3]));
  else throw new Error('Unknown M4 command');
}
main()
  .catch(async (error) => {
    await save(
      'failed-attempt',
      { at: new Date().toISOString(), message: error.message, samples },
      true,
    );
    console.error(error);
    process.exitCode = 1;
  })
  .finally(() => db.pool.end());

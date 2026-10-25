import 'reflect-metadata';
import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import { mkdir, writeFile, readFile } from 'node:fs/promises';
import { monitorEventLoopDelay, performance } from 'node:perf_hooks';
import { gzipSync } from 'node:zlib';
import { createClient } from 'redis';
import { Database, Row } from '../../apps/api/src/db';
import { Catalog } from '../../apps/api/src/catalog';
import { digest } from '../../apps/api/src/identity';
import { arcLayout } from '../../packages/contracts/src/layout';
import { reconcile } from '../../db/scripts/reconcile';

const cohort = process.env.M5_COHORT || 'dual-equal';
const directory = `docs/testing/m5/raw/${cohort}`;
const apis = (process.env.M5_API_URLS || '').split(',');
let route = 0;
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
  instance: string | null;
  cache: string | null;
  limiter: string | null;
};
let buyers: Buyer[] = [],
  shows: Show[] = [];
let samples: RequestSample[] = [],
  origin = 0,
  sequence = 0;
const bookings = new Map<string, number>();
const expected = new Set([
  'SEATS_UNAVAILABLE',
  'INSUFFICIENT_CAPACITY',
  ...(process.argv[2] === 'limiter' ? ['ACTIVE_HOLD_EXISTS'] : []),
]);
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
  assert.equal(new URL(process.env.DATABASE_URL || '').pathname, '/ticketflow_m5');
  assert.equal(new URL(process.env.DATABASE_URL || '').hostname, 'perf-db');
  assert.equal((await db.query('SELECT current_database() AS name')).rows[0].name, 'ticketflow_m5');
  for (const api of apis) assert(['api', 'api-b'].includes(new URL(api).hostname));
  await mkdir(directory, { recursive: true });
  await db.query('CREATE EXTENSION IF NOT EXISTS pg_stat_statements');
}
async function request(
  operation: string,
  path: string,
  buyer?: Buyer,
  body?: unknown,
  options: { key?: string; api?: number; method?: string; csrf?: string } = {},
) {
  const start = performance.now();
  let status = 0,
    code: string | null = null,
    bytes = 0,
    instance: string | null = null,
    cache: string | null = null,
    limiter: string | null = null,
    data: Row = {};
  try {
    const response = await fetch(`${apis[options.api ?? route++ % apis.length]}${path}`, {
      method: options.method ?? (body === undefined ? 'GET' : 'POST'),
      headers: {
        ...(buyer
          ? { cookie: `tf_session=${buyer.token}`, 'x-csrf-token': options.csrf ?? buyer.csrf }
          : {}),
        ...(body === undefined
          ? {}
          : {
              origin: 'http://localhost:3000',
              'content-type': 'application/json',
              'idempotency-key': options.key ?? randomUUID(),
            }),
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      signal: AbortSignal.timeout(10000),
    });
    status = response.status;
    instance = response.headers.get('x-api-instance');
    cache = response.headers.get('x-catalog-cache');
    limiter = response.headers.get('x-rate-limit');
    const text = await response.text();
    bytes = Buffer.byteLength(text);
    data = text ? JSON.parse(text) : {};
    code = data.error?.code ?? null;
  } catch (error: any) {
    code = error.name === 'TimeoutError' ? 'CLIENT_TIMEOUT' : `CLIENT_${error.name}`;
  }
  const classification =
    status >= 200 && status < 300 && !code
      ? 'success'
      : status === 429 && code === 'RATE_LIMITED'
        ? 'rate_limited'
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
    instance,
    cache,
    limiter,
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
  if (process.env.CATALOG_CACHE === 'redis' || process.env.HOLD_LIMITER === 'redis') {
    const client = createClient({
      url: process.env.REDIS_URL,
      socket: { connectTimeout: 200, reconnectStrategy: false },
    });
    client.on('error', () => undefined);
    try {
      await client.connect();
      await client.flushDb();
    } catch {
      /* Outage trials deliberately run without Redis. */
    } finally {
      if (client.isOpen) client.destroy();
    }
  }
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
async function redisStats() {
  if (process.env.CATALOG_CACHE !== 'redis' && process.env.HOLD_LIMITER !== 'redis')
    return { enabled: false };
  const client = createClient({
    url: process.env.REDIS_URL,
    socket: { connectTimeout: 200, reconnectStrategy: false },
  });
  client.on('error', () => undefined);
  try {
    await client.connect();
    return { info: await client.info(), keys: await client.dbSize() };
  } catch {
    return { unavailable: true };
  } finally {
    if (client.isOpen) client.destroy();
  }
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
  const redisBefore = await redisStats();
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
    cohort,
    routing: apis,
    instance_counts: Object.fromEntries(
      apis.map((_, i) => [
        i === 0 ? 'api-a' : 'api-b',
        samples.filter((s) => s.instance === (i === 0 ? 'api-a' : 'api-b')).length,
      ]),
    ),
    cache_counts: Object.fromEntries(
      ['hit', 'miss', 'bypass', 'disabled'].map((k) => [
        k,
        samples.filter((s) => s.cache === k).length,
      ]),
    ),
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
    redis_before: redisBefore,
    redis_after: await redisStats(),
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
async function verifyMulti() {
  await setup(true);
  const checks: string[] = [];
  const a = buyers[0],
    b = buyers[1],
    show = shows[0];
  const me = await request('auth', '/auth/me', a, undefined, { api: 0 });
  const other = await request('auth', '/auth/me', a, undefined, { api: 1 });
  assert.equal(me.data.user.id, other.data.user.id);
  checks.push('shared session authentication');
  const pool = show.pools.find((p) => p.allocation_mode === 'STANDING')!;
  const body = {
    performance_id: show.id,
    pool_id: pool.id,
    selection: { mode: 'STANDING', quantity: 4 },
    expected_unit_price_minor: pool.unit_price_minor,
    currency: 'INR',
  };
  assert.equal((await request('csrf', '/holds', a, body, { api: 1, csrf: 'invalid' })).status, 403);
  const sameKey = randomUUID();
  const pair = await Promise.all(
    [0, 1].map((api) => request('idempotency', '/holds', a, body, { api, key: sameKey })),
  );
  assert(pair.every((r) => r.status === 201));
  assert.equal(pair[0].data.hold_id, pair[1].data.hold_id);
  checks.push('cross-instance same-key create replay');
  const hold = pair[0].data;
  assert.equal(
    (await request('ownership', `/holds/${hold.hold_id}`, b, undefined, { api: 1 })).status,
    404,
  );
  assert.equal(
    (await request('one_hold', '/holds', a, body, { api: 1 })).data.error.code,
    'ACTIVE_HOLD_EXISTS',
  );
  const loser = await request('standing_contention', '/holds', b, body, { api: 1 });
  assert.equal(loser.data.error.code, 'INSUFFICIENT_CAPACITY');
  checks.push('owner-only reads, CSRF, one live hold, standing contention');
  await request('release', `/holds/${hold.hold_id}/release`, a, {}, { api: 1 });
  // A full six-ticket purchase consumes the cumulative allowance on both instances.
  const six = await request(
    'six',
    '/holds',
    a,
    { ...body, selection: { mode: 'STANDING', quantity: 6 } },
    { api: 0 },
  );
  assert.equal(six.status, 201);
  await db.query('UPDATE users SET phone_e164=NULL WHERE id=$1', [a.id]);
  const pay = {
    expected_total_minor: six.data.total_minor,
    currency: 'INR',
    expected_profile_version: 1,
  };
  assert.equal(
    (await request('required_phone', `/holds/${six.data.hold_id}/checkout`, a, pay, { api: 1 }))
      .data.error.code,
    'PHONE_REQUIRED',
  );
  await db.query("UPDATE users SET phone_e164='+14155552671' WHERE id=$1", [a.id]);
  const checkoutKey = randomUUID();
  const payments = await Promise.all(
    [0, 1].map((api) =>
      request('checkout_replay', `/holds/${six.data.hold_id}/checkout`, a, pay, {
        api,
        key: checkoutKey,
      }),
    ),
  );
  assert(payments.every((r) => r.status === 202 && r.data.booking_status === 'PENDING'));
  assert.equal(payments[0].data.booking_id, payments[1].data.booking_id);
  // Worker must confirm; a live six-ticket hold already enforces the same total.
  await drain();
  assert.equal(
    (
      await request(
        'six_limit',
        '/holds',
        a,
        { ...body, selection: { mode: 'STANDING', quantity: 1 } },
        { api: 1 },
      )
    ).data.error.code,
    'PURCHASE_LIMIT_EXCEEDED',
  );
  checks.push('required phone, pending checkout replay, six confirmed ticket limit');
  const seated = show.pools.find((p) => p.allocation_mode === 'SEATED')!;
  const seatBody = {
    ...body,
    pool_id: seated.id,
    expected_unit_price_minor: seated.unit_price_minor,
    selection: { mode: 'SEATED', quantity: 2, seat_ids: show.seats.map((s) => s.id) },
  };
  const contenders = await Promise.all(
    [1, 2].map((n, i) => request('seat_contention', '/holds', buyers[n], seatBody, { api: i })),
  );
  assert.deepEqual(contenders.map((r) => r.status).sort(), [201, 409]);
  const winner = contenders.findIndex((r) => r.status === 201);
  await request(
    'release',
    `/holds/${contenders[winner].data.hold_id}/release`,
    buyers[winner + 1],
    {},
    { api: 1 - winner },
  );
  checks.push('cross-instance atomic seated contention and release');
  // Logout/revocation is shared; no process-local session cache.
  assert.equal((await request('logout', '/auth/logout', b, {}, { api: 0 })).status, 204);
  assert.equal((await request('revoked', '/auth/me', b, undefined, { api: 1 })).status, 401);
  checks.push('cross-instance logout revocation');
  await reconciliation('multi-correctness');
  await save('multi-correctness', {
    checks,
    counts: await counts(),
    reconciliation: { consistent: true, violations: [] },
  });
  await save('multi-correctness-requests', samples, true);
}
async function limiterTrial() {
  const repetition = Number(process.argv[3]);
  const initial = await setup(true);
  await db.query('SELECT pg_stat_statements_reset()');
  samples = [];
  origin = performance.now();
  const show = shows[0],
    pool = show.pools.find((p) => p.allocation_mode === 'STANDING')!;
  const body = {
    performance_id: show.id,
    pool_id: pool.id,
    selection: { mode: 'STANDING', quantity: 4 },
    expected_unit_price_minor: pool.unit_price_minor,
    currency: 'INR',
  };
  const result = await Promise.all(
    Array.from({ length: 100 }, () => request('burst', '/holds', buyers[0], body)),
  );
  const elapsed = performance.now() - origin;
  if (process.env.HOLD_LIMITER === 'redis' && !cohort.includes('outage')) {
    assert(elapsed < 10000);
    const fallbacks = samples.filter((s) => s.limiter === 'fail-open').length;
    const limited = result.filter((r) => r.status === 429).length;
    assert(limited >= 90 - fallbacks && limited <= 90);
    assert(samples.filter((s) => s.limiter === 'allowed').length <= 10);
    // Budget expiry is a measured fail-open outcome, even with an available Redis server.
    // Never relabel an unexpected HTTP/DB failure as a normal limiter outcome.
  }
  const successful = result.filter((r) => r.status === 201);
  assert.equal(successful.length, 1);
  const snapshot = await counts();
  const statements = (
    await db.query(
      'SELECT query,calls,total_exec_time,rows FROM pg_stat_statements ORDER BY total_exec_time DESC',
    )
  ).rows;
  await request('release', `/holds/${successful[0].data.hold_id}/release`, buyers[0], {});
  let sharedBudgetProbe: Row | null = null;
  if (process.env.HOLD_LIMITER === 'redis' && !cohort.includes('outage')) {
    const client = createClient({ url: process.env.REDIS_URL });
    client.on('error', () => undefined);
    await client.connect();
    try {
      await client.del(`tf:limit:v1:hold:buyer:${buyers[0].id}`);
      const probe = [];
      for (let i = 0; i < 12; i++) {
        const r = await request('shared_budget_probe', '/holds', buyers[0], body, { api: i % 2 });
        probe.push({ status: r.status, limiter: samples.at(-1)!.limiter, api: i % 2 });
        assert.equal(r.status, i === 0 ? 201 : i < 10 ? 409 : 429);
        await pause(20);
      }
      const created = samples.filter(
        (s) => s.operation === 'shared_budget_probe' && s.status === 201,
      );
      assert.equal(created.length, 1);
      const id = (await db.query("SELECT id FROM holds WHERE state='ACTIVE'")).rows[0].id;
      await request('release', `/holds/${id}/release`, buyers[0], {});
      sharedBudgetProbe = {
        requests: probe,
        counter: await client.get(`tf:limit:v1:hold:buyer:${buyers[0].id}`),
        ttl_ms: await client.pTTL(`tf:limit:v1:hold:buyer:${buyers[0].id}`),
      };
      assert.equal(sharedBudgetProbe.counter, '12');
    } finally {
      client.destroy();
    }
  }
  await reconciliation(`limiter-r${repetition}`);
  const errors = samples.filter((s) => s.classification === 'system_error');
  assert.equal(errors.length, 0);
  await save(`limiter-r${repetition}-requests`, samples, true);
  await save(`limiter-r${repetition}`, {
    cohort,
    repetition,
    initial,
    snapshot,
    elapsed_ms: elapsed,
    requests: 100,
    shared_budget_probe: sharedBudgetProbe,
    limiter_counts: Object.fromEntries(
      ['allowed', 'disabled', 'fail-open'].map((k) => [
        k,
        samples.filter((s) => s.operation === 'burst' && s.limiter === k).length,
      ]),
    ),
    latency_ms: percentiles(samples.filter((s) => s.operation === 'burst').map((s) => s.ms)),
    outcomes: Object.fromEntries(
      ['success', 'business_conflict', 'rate_limited', 'system_error'].map((c) => [
        c,
        result.filter((r) => r.classification === c).length,
      ]),
    ),
    routing: apis,
    instance_counts: Object.fromEntries(
      ['api-a', 'api-b'].map((id) => [
        id,
        samples.filter((s) => s.operation === 'burst' && s.instance === id).length,
      ]),
    ),
    statements,
    redis: await redisStats(),
    reconciliation: { consistent: true, violations: [] },
  });
}
async function cacheChecks() {
  await setup();
  samples = [];
  origin = performance.now();
  const client = createClient({ url: process.env.REDIS_URL });
  client.on('error', () => undefined);
  await client.connect();
  const checks: string[] = [];
  try {
    const show = shows[0],
      path = `/events/${show.event}`;
    const first = await request('cache_fill', path, undefined, undefined, { api: 0 });
    assert.equal(first.status, 200);
    const second = await request('cache_shared', path, undefined, undefined, { api: 1 });
    assert.equal(samples.at(-1)!.cache, 'hit');
    assert.equal(first.data.title, second.data.title);
    assert.notEqual(first.data.request_id, second.data.request_id);
    checks.push('shared cache hit; fresh request envelope');
    await db.query("UPDATE events SET title='M5 stale-bound title' WHERE id=$1", [show.event]);
    assert.notEqual((await request('stale', path)).data.title, 'M5 stale-bound title');
    const expiryStart = performance.now(),
      wallStart = Date.now();
    const cachedKeys = await client.keys('tf:catalog:v1:0:*');
    const deadlines = await Promise.all(
      cachedKeys.map(async (key) => ({
        key,
        ttl: await client.pTTL(key),
        until: JSON.parse((await client.get(key))!).until,
      })),
    );
    while ((await Promise.all(cachedKeys.map((key) => client.exists(key)))).some(Boolean)) {
      assert(performance.now() - expiryStart < 8000, 'Cache expiry exceeded diagnostic bound');
      await pause(20);
    }
    await save('cache-expiry-observation', {
      deadlines,
      observed_elapsed_ms: performance.now() - expiryStart,
      wall_start: wallStart,
      wall_end: Date.now(),
      redis_time: await client.sendCommand(['TIME']),
    });
    assert.equal((await request('ttl_refresh', path)).data.title, 'M5 stale-bound title');
    checks.push('out-of-band fixture update remains stale only until TTL');
    const adminId = (await db.query("SELECT id FROM users WHERE role='ADMIN'")).rows[0].id;
    const admin = {
      id: adminId,
      token: randomBytes(32).toString('base64url'),
      csrf: randomBytes(32).toString('base64url'),
    };
    await db.query(
      "INSERT INTO sessions(id,user_id,token_hash,csrf_token_hash,expires_at) VALUES(gen_random_uuid(),$1,$2,$3,clock_timestamp()+interval '1 hour')",
      [admin.id, digest(admin.token), digest(admin.csrf)],
    );
    const updated = await request(
      'admin_invalidate',
      path.replace('/events/', '/admin/events/'),
      admin,
      {
        expected_version: 1,
        title: 'M5 invalidated title',
        description: 'Reproducible fictional performance fixture.',
        category: 'MOVIE',
        language: null,
        cover_image_url: null,
      },
      { method: 'PUT', api: 0 },
    );
    assert.equal(updated.status, 200, JSON.stringify(updated.data));
    assert.equal(
      (await request('cross_instance_invalidation', path, undefined, undefined, { api: 1 })).data
        .title,
      'M5 invalidated title',
    );
    checks.push('successful admin mutation invalidates both API caches');
    const keys = await client.keys('tf:catalog:v1:*');
    for (const key of keys) {
      if (key.endsWith('generation')) continue;
      const value = (await client.get(key))!;
      assert(
        !/phone_e164|password_hash|csrf_token|token_hash|full_name|contact_snapshot/.test(value),
      );
      const entry = JSON.parse(value);
      entry.until = Date.now() - 1;
      await client.set(key, JSON.stringify(entry), { PX: 60000 });
    }
    assert.equal((await request('reject_stale_entry', path)).data.title, 'M5 invalidated title');
    assert.notEqual(samples.at(-1)!.cache, 'hit');
    checks.push(
      'expired envelope rejected even with artificially long Redis TTL; public payload privacy',
    );
    await request('availability_uncached', `/performances/${show.id}/availability`, buyers[0]);
    assert.equal(samples.at(-1)!.cache, null);
    await request('profile_uncached', '/me/profile', buyers[0]);
    assert.equal(samples.at(-1)!.cache, null);
    await request('admin_uncached', '/admin/events', admin);
    assert.equal(samples.at(-1)!.cache, null);
    checks.push('availability, profile and admin bypass cache');
    // Pause commands without killing TCP; bounded read fallback remains successful.
    await client.sendCommand(['CLIENT', 'PAUSE', '500', 'ALL']);
    const delayed = await request('redis_stalled', path);
    assert.equal(delayed.status, 200);
    assert.equal(samples.at(-1)!.cache, 'bypass');
    await pause(550);
    checks.push('stalled Redis read falls back to PostgreSQL');
    await reconciliation('cache-checks');
    await save('cache-checks', {
      checks,
      redis: await redisStats(),
      reconciliation: { consistent: true, violations: [] },
    });
    await save('cache-checks-requests', samples, true);
  } finally {
    client.destroy();
  }
}
async function outageChecks() {
  await setup(true);
  samples = [];
  origin = performance.now();
  const path = `/events/${shows[0].event}`;
  assert.equal((await request('outage_catalog', path)).status, 200);
  assert.equal(samples.at(-1)!.cache, 'bypass');
  const hold = await create(buyers[0], shows[0], true, 0, true);
  assert.equal(hold.status, 201);
  assert.equal(samples.at(-1)!.limiter, 'fail-open');
  const checkout = await request(
    'outage_checkout',
    `/holds/${hold.data.hold_id}/checkout`,
    buyers[0],
    { expected_total_minor: hold.data.total_minor, currency: 'INR', expected_profile_version: 1 },
  );
  assert.equal(checkout.status, 202);
  assert.equal(checkout.data.booking_status, 'PENDING');
  await drain();
  assert.equal(
    (await request('outage_booking', `/bookings/${checkout.data.booking_id}`, buyers[0])).data
      .booking_status,
    'CONFIRMED',
  );
  const adminId = (await db.query("SELECT id FROM users WHERE role='ADMIN'")).rows[0].id;
  const admin = {
    id: adminId,
    token: randomBytes(32).toString('base64url'),
    csrf: randomBytes(32).toString('base64url'),
  };
  await db.query(
    "INSERT INTO sessions(id,user_id,token_hash,csrf_token_hash,expires_at) VALUES(gen_random_uuid(),$1,$2,$3,clock_timestamp()+interval '1 hour')",
    [admin.id, digest(admin.token), digest(admin.csrf)],
  );
  const updated = await request(
    'outage_admin_invalidation',
    `/admin/events/${shows[0].event}`,
    admin,
    {
      expected_version: 1,
      title: 'M5 outage edit',
      description: 'Fictional outage edit',
      category: 'MOVIE',
    },
    { method: 'PUT' },
  );
  assert.equal(updated.status, 200);
  assert.equal((await request('outage_edit_visible', path)).data.title, 'M5 outage edit');
  await reconciliation('outage-checks');
  await save('outage-checks-requests', samples, true);
  await save('outage-checks', {
    checks: [
      'catalog DB bypass',
      'authenticated hold fail-open',
      'pending checkout confirmed without Redis',
      'admin update succeeds despite unavailable invalidation',
    ],
    counts: await counts(),
    reconciliation: { consistent: true, violations: [] },
  });
}
async function main() {
  await guard();
  const mode = process.argv[2];
  if (mode === 'outage-checks') await outageChecks();
  else if (mode === 'cache-checks') await cacheChecks();
  else if (mode === 'verify-multi') await verifyMulti();
  else if (mode === 'limiter') await limiterTrial();
  else if (mode === 'baseline') {
    const environment = (
      await db.query(
        "SELECT version(),current_setting('max_connections') AS max_connections,current_setting('shared_buffers') AS shared_buffers,current_setting('fsync') AS fsync,current_setting('synchronous_commit') AS synchronous_commit,current_setting('track_io_timing') AS track_io_timing",
      )
    ).rows[0];
    await save('runtime', { node: process.version, environment });
    for (let repetition = 1; repetition <= Number(process.env.M5_REPETITIONS || 3); repetition++)
      for (const profile of (process.env.M5_PROFILES || 'reads,mixed,contention').split(','))
        for (const concurrency of (process.env.M5_CONCURRENCIES || '32').split(',').map(Number))
          await measured(profile, concurrency, repetition);
    await plans();
  } else if (mode === 'smoke') {
    await measured('mixed', 8, 0);
  } else if (mode === 'recovery-enqueue') await recoveryEnqueue(Number(process.argv[3]));
  else if (mode === 'recovery-finish') await recoveryFinish(Number(process.argv[3]));
  else throw new Error('Unknown M5 command');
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

#!/usr/bin/env node
// Safely resets transient booking/session/abuse rows on a HOSTED demo database only,
// re-runs idempotent seed & policy publishing, and verifies db:reconcile.
// Refuses to run without --confirm-hosted-reset or against local Docker/test databases.

import { spawnSync } from 'node:child_process';
import { Pool } from 'pg';

function parseBoolFlag(flag) {
  return process.argv.includes(flag);
}

function assertHostedTarget(databaseUrl) {
  if (!databaseUrl) throw new Error('DATABASE_URL is required.');
  const parsed = URL.parse(databaseUrl);
  if (!parsed) throw new Error('DATABASE_URL is not a valid URL.');
  const host = parsed.hostname.toLowerCase();
  const dbName = parsed.pathname.replace(/^\/+/, '');
  if (
    ['localhost', '127.0.0.1', '::1', 'db', 'test-db'].includes(host) ||
    ['ticketflow', 'ticketflow_test', 'ticketflow_m3_browser'].includes(dbName)
  ) {
    throw new Error(
      `Refusing to reset local or test database (${host}/${dbName}). Hosted demo DB only.`,
    );
  }
}

function buildSsl(env) {
  const mode = (env.DATABASE_SSL ?? '').trim().toLowerCase();
  if (mode === 'no-verify') return { rejectUnauthorized: false };
  if (mode === 'require' || mode === 'verify-full') {
    const ca = env.DATABASE_SSL_CA?.trim().replace(/\\n/g, '\n');
    return ca ? { rejectUnauthorized: true, ca } : { rejectUnauthorized: true };
  }
  return undefined;
}

function runNpm(script) {
  const res = spawnSync('npm', ['run', script], { stdio: 'inherit', env: process.env });
  if (res.status !== 0) throw new Error(`npm run ${script} exited with status ${res.status}`);
}

async function main() {
  if (!parseBoolFlag('--confirm-hosted-reset')) {
    throw new Error('Pass --confirm-hosted-reset to acknowledge resetting the hosted demo state.');
  }
  assertHostedTarget(process.env.DATABASE_URL);

  const ssl = buildSsl(process.env);
  const pool = new Pool({
    connectionString: process.env.DATABASE_URL,
    max: 4,
    connectionTimeoutMillis: 5000,
    ...(ssl ? { ssl } : {}),
  });

  try {
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      await client.query(`
        TRUNCATE TABLE
          transition_history,
          payment_event_conflicts,
          compensations,
          payment_events,
          simulator_outcomes,
          payment_attempts,
          booking_seats,
          bookings,
          hold_seats,
          holds,
          idempotency_records,
          sessions,
          request_budget_windows,
          consumed_verification_proofs,
          consumed_concierge_approvals,
          turnstile_token_reservations,
          policy_request_windows
      `);
      await client.query(`
        UPDATE performance_seats
        SET state = 'AVAILABLE', held_by_hold_id = NULL, confirmed_by_booking_id = NULL, updated_at = clock_timestamp()
      `);
      await client.query(`
        UPDATE inventory_pools
        SET available = capacity, held = 0, confirmed = 0, updated_at = clock_timestamp()
      `);
      await client.query('COMMIT');
    } catch (error) {
      await client.query('ROLLBACK').catch(() => undefined);
      throw error;
    } finally {
      client.release();
    }
  } finally {
    await pool.end();
  }

  runNpm('db:seed');
  runNpm('policies:publish');
  runNpm('db:reconcile');
  console.log(JSON.stringify({ reset: 'ok', reconciled: true }));
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
});

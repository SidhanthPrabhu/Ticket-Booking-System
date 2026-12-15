#!/usr/bin/env node
// Safely resets transient booking/session/abuse rows on a HOSTED demo database only,
// re-runs idempotent seed & policy publishing, and verifies db:reconcile.
// Refuses to run without --confirm-hosted-reset or against local Docker/test databases.

import { spawnSync } from 'node:child_process';
import { Pool } from 'pg';

import { pathToFileURL } from 'node:url';

function parseBoolFlag(flag) {
  return process.argv.includes(flag);
}

export function assertHostedTarget(databaseUrl) {
  if (!databaseUrl) throw new Error('DATABASE_URL is required.');
  const parsed = URL.parse(databaseUrl);
  if (!parsed) throw new Error('DATABASE_URL is not a valid URL.');
  const host = parsed.hostname.toLowerCase();
  const dbName = parsed.pathname.replace(/^\/+/, '');
  if (
    ['localhost', '127.0.0.1', '::1', 'db', 'test-db', 'perf-db'].includes(host) ||
    [
      'ticketflow',
      'ticketflow_test',
      'ticketflow_m3_browser',
      'ticketflow_m4',
      'ticketflow_m5',
    ].includes(dbName)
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

export async function resetTransientDemoState(client) {
  await client.query('BEGIN');
  try {
    await client.query(`
      UPDATE performance_seats
      SET state = 'AVAILABLE', current_hold_id = NULL, updated_at = clock_timestamp()
    `);
    await client.query(`
      UPDATE inventory_pools
      SET available = capacity, held = 0, confirmed = 0, updated_at = clock_timestamp()
    `);
    await client.query('DELETE FROM transition_history');
    await client.query('DELETE FROM payment_event_conflicts');
    await client.query('DELETE FROM compensations');
    await client.query('DELETE FROM payment_events');
    await client.query('DELETE FROM simulator_outcomes');
    await client.query('DELETE FROM payment_attempts');
    await client.query('DELETE FROM booking_items');
    await client.query('DELETE FROM bookings');
    await client.query('DELETE FROM hold_items');
    await client.query('DELETE FROM holds');
    await client.query('DELETE FROM idempotency_records');
    await client.query('DELETE FROM sessions');
    await client.query('DELETE FROM request_budget_windows');
    await client.query('DELETE FROM consumed_verification_proofs');
    await client.query('DELETE FROM consumed_concierge_approvals');
    await client.query('DELETE FROM turnstile_token_reservations');
    await client.query('DELETE FROM policy_request_windows');
    await client.query('COMMIT');
  } catch (error) {
    await client.query('ROLLBACK').catch(() => undefined);
    throw error;
  }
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
      await resetTransientDemoState(client);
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

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((error) => {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
  });
}

import { Injectable, OnModuleDestroy } from '@nestjs/common';
import { Pool, PoolClient, types } from 'pg';
// Currency bounds are enforced in SQL; never silently round a bigint.
types.setTypeParser(20, (value) => {
  const n = Number(value);
  if (!Number.isSafeInteger(n)) throw new Error('UNSAFE_DATABASE_INTEGER');
  return n;
});
types.setTypeParser(1700, Number);
export type Row = Record<string, any>;
export type Client = PoolClient;
// Installed explicitly by the disposable-database harness, never by configuration or HTTP.
export interface TestControl {
  checkpoint(name: string, client?: Client, details?: Row): Promise<void>;
  decisionTime?(client: Client): Promise<Date>;
}
export class DomainError extends Error {
  constructor(
    public status: number,
    public code: string,
    message: string,
    public details?: Record<string, unknown>,
  ) {
    super(message);
  }
}
export function fail(
  status: number,
  code: string,
  message: string,
  details?: Record<string, unknown>,
): never {
  throw new DomainError(status, code, message, details);
}
@Injectable()
export class Database implements OnModuleDestroy {
  private control?: TestControl;
  installTestControl(control: TestControl) {
    if (
      process.env.NODE_ENV !== 'test' ||
      new URL(this.pool.options.connectionString || '').pathname !== '/ticketflow_test'
    )
      throw new Error('Fault controls require NODE_ENV=test and disposable ticketflow_test.');
    this.control = control;
  }
  async checkpoint(name: string, client?: Client, details?: Row) {
    await this.control?.checkpoint(name, client, details);
  }
  async decisionTime(client: Client): Promise<Date> {
    return this.control?.decisionTime ? this.control.decisionTime(client) : now(client);
  }
  readonly pool = new Pool({
    connectionString: process.env.DATABASE_URL,
    max: 12,
    connectionTimeoutMillis: 3000,
  });
  async onModuleDestroy() {
    await this.pool.end();
  }
  async query(sql: string, values: unknown[] = []) {
    return this.pool.query(sql, values);
  }
  async transaction<T>(work: (c: Client) => Promise<T>, readOnly = false): Promise<T> {
    for (let attempt = 0; attempt < 3; attempt++) {
      const c = await this.pool.connect();
      try {
        await c.query(readOnly ? 'BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY' : 'BEGIN');
        await c.query("SET LOCAL lock_timeout='1s'");
        await c.query("SET LOCAL statement_timeout='3s'");
        await c.query("SET LOCAL idle_in_transaction_session_timeout='5s'");
        await this.checkpoint('transaction.begin', c, { attempt });
        const result = await work(c);
        await this.checkpoint('transaction.beforeCommit', c, { attempt });
        await c.query('COMMIT');
        await this.checkpoint('transaction.committed', c, { attempt });
        return result;
      } catch (e: any) {
        await c.query('ROLLBACK').catch(() => undefined);
        if (['40P01', '40001'].includes(e.code) && attempt < 2) {
          await this.checkpoint('transaction.retry', c, { attempt, code: e.code });
          await new Promise((r) => setTimeout(r, 20 + Math.random() * 60));
          continue;
        }
        if (['40P01', '40001', '55P03', '57014'].includes(e.code))
          fail(503, 'CONTENTION_RETRY', 'Database contention; retry the same request key.');
        throw e;
      } finally {
        c.release();
      }
    }
    throw new Error('RETRY_EXHAUSTED');
  }
}
export async function now(c: Client): Promise<Date> {
  return (await c.query('SELECT clock_timestamp() AS now')).rows[0].now;
}
export const nonterminal = (state: string) => ['ACTIVE', 'CHECKOUT_PENDING'].includes(state);
export async function history(
  c: Client,
  kind: 'HOLD' | 'BOOKING' | 'PAYMENT_ATTEMPT' | 'COMPENSATION' | 'PAYMENT_EVENT',
  id: string,
  from: string | null,
  to: string,
  reason: string,
  actor?: { userId?: string; requestId?: string; eventId?: string },
) {
  const column = {
    HOLD: 'hold_id',
    BOOKING: 'booking_id',
    PAYMENT_ATTEMPT: 'payment_attempt_id',
    COMPENSATION: 'compensation_id',
    PAYMENT_EVENT: 'payment_event_id',
  }[kind];
  await c.query(
    `INSERT INTO transition_history(id,target_kind,${column},actor_kind,actor_user_id,from_state,to_state,reason_code,request_id,source_payment_event_id) VALUES(gen_random_uuid(),$1,$2,$3,$4,$5,$6,$7,$8,$9)`,
    [
      kind,
      id,
      actor?.userId ? 'USER' : 'WORKER',
      actor?.userId ?? null,
      from,
      to,
      reason,
      actor?.requestId ?? null,
      actor?.eventId ?? null,
    ],
  );
}

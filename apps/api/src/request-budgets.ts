import { Inject, Injectable } from '@nestjs/common';
import { createHmac } from 'node:crypto';
import { Client, Database, fail } from './db';

const limits = {
  login_source: { count: 40, seconds: 60 },
  login_source_account: { count: 12, seconds: 60 },
  login_global: { count: 120, seconds: 60 },
  hold: { count: 20, seconds: 60 },
  checkout: { count: 20, seconds: 60 },
  catalog: { count: 4000, seconds: 10 },
} as const;
type Scope = keyof typeof limits;
type BookingScope = 'hold' | 'checkout';

@Injectable()
export class RequestBudgets {
  readonly enabled = process.env.REQUEST_BUDGETS === 'postgres';
  private readonly secret = process.env.CSRF_SECRET ?? '';
  private activeLogins = 0;

  constructor(@Inject(Database) private readonly db: Database) {}

  private subject(scope: Scope, value: string) {
    return createHmac('sha256', this.secret)
      .update(`request-budget:v1:${scope}:${value}`)
      .digest('hex');
  }

  private rejected(seconds: number): never {
    fail(429, 'RATE_LIMITED', 'Too many requests. Wait before trying again.', {
      retry_after_seconds: seconds,
    });
  }

  private async admit(c: Client, scope: Scope, value: string) {
    const subject = this.subject(scope, value);
    const { count, seconds } = limits[scope];
    const result = await c.query(
      `INSERT INTO request_budget_windows AS w (scope, subject, expires_at, admitted)
       VALUES ($1, $2, statement_timestamp() + make_interval(secs => $4), 1)
       ON CONFLICT (scope, subject) DO UPDATE SET
         admitted = CASE WHEN w.expires_at <= statement_timestamp() THEN 1 ELSE w.admitted + 1 END,
         expires_at = CASE WHEN w.expires_at <= statement_timestamp() THEN EXCLUDED.expires_at ELSE w.expires_at END
       WHERE w.expires_at <= statement_timestamp() OR w.admitted < $3
       RETURNING admitted`,
      [scope, subject, count, seconds],
    );
    if (result.rowCount) return result.rows[0].admitted as number;
    const retry = await c.query(
      `SELECT greatest(1, ceil(extract(epoch FROM expires_at - clock_timestamp())))::int AS seconds
       FROM request_budget_windows WHERE scope = $1 AND subject = $2`,
      [scope, subject],
    );
    return this.rejected(retry.rows[0].seconds);
  }

  async login<T>(
    peer: string | undefined,
    email: string,
    verify: () => Promise<T>,
    guard?: (c: Client, admitted: number) => Promise<void>,
  ) {
    if (!this.enabled) return verify();
    // Bound queued database admissions and Argon2 work within each API process.
    if (this.activeLogins >= 4) this.rejected(1);
    this.activeLogins++;
    try {
      const source = (peer ?? 'unknown').replace(/^::ffff:(?=\d+\.)/, '');
      // Use only the transport peer. Email is already normalized by the login input schema.
      // Admission is all-or-nothing so a throttled source doesn't consume the global budget.
      await this.db.transaction(async (c) => {
        await this.admit(c, 'login_source', source);
        const admitted = await this.admit(
          c,
          'login_source_account',
          JSON.stringify([source, email]),
        );
        await this.admit(c, 'login_global', 'all');
        await guard?.(c, admitted);
      });
      return await verify();
    } finally {
      this.activeLogins--;
    }
  }

  async booking(c: Client, scope: BookingScope, buyerId: string) {
    return this.enabled ? this.admit(c, scope, buyerId) : 0;
  }

  async catalog(route: string) {
    if (this.enabled) await this.db.transaction((c) => this.admit(c, 'catalog', route));
  }

  async cleanup() {
    if (!this.enabled) return 0;
    return this.db.transaction(async (c) => {
      const result = await c.query(
        `WITH expired AS (
           SELECT scope, subject FROM request_budget_windows
           WHERE expires_at < statement_timestamp() - interval '1 minute'
           ORDER BY expires_at LIMIT 1000 FOR UPDATE SKIP LOCKED
         )
         DELETE FROM request_budget_windows AS w USING expired AS e
         WHERE w.scope = e.scope AND w.subject = e.subject`,
      );
      return result.rowCount ?? 0;
    });
  }
}

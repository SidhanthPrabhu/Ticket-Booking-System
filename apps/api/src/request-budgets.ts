import { Inject, Injectable, Optional } from '@nestjs/common';
import { createHmac, timingSafeEqual } from 'node:crypto';
import { isIP } from 'node:net';
import type { Request } from 'express';
import { Client, Database, DomainError, fail } from './db';
import { Telemetry } from './telemetry';
import {
  DEFAULT_TRUSTED_PROXY_HEADER,
  PROXY_CLIENT_IP_SIGNATURE_PREFIX,
  normalizeClientIp,
} from '../../../packages/contracts/src';

const limits = {
  login_source: { count: 40, seconds: 60 },
  login_source_account: { count: 12, seconds: 60 },
  login_global: { count: 120, seconds: 60 },
  hold: { count: 20, seconds: 60 },
  checkout: { count: 20, seconds: 60 },
  concierge_options: { count: 30, seconds: 60 },
  verification_challenge: { count: 20, seconds: 60 },
  verification_exchange: { count: 20, seconds: 60 },
  catalog: { count: 4000, seconds: 10 },
} as const;
type Scope = keyof typeof limits;
type BookingScope = 'hold' | 'checkout';

const PROXY_SIGNATURE_WINDOW_MS = 60_000;

export function normalizeIp(raw: string | undefined): string {
  return normalizeClientIp(raw) || 'unknown';
}

export function signProxyClientIp(secret: string, ip: string, timestampMs: number): string {
  return createHmac('sha256', secret)
    .update(`${PROXY_CLIENT_IP_SIGNATURE_PREFIX}${ip}:${timestampMs}`)
    .digest('hex');
}

function firstHeader(value: string | string[] | undefined): string | undefined {
  const raw = Array.isArray(value) ? value[0] : value;
  return typeof raw === 'string' ? raw : undefined;
}

@Injectable()
export class RequestBudgets {
  readonly enabled = process.env.REQUEST_BUDGETS === 'postgres';
  // In production, delegate read-flood limiting to the edge reverse proxy by default
  // to avoid hot-row PostgreSQL write amplification on GET catalog/availability traffic.
  readonly catalogMode: 'edge' | 'postgres' =
    process.env.CATALOG_BUDGET_MODE === 'edge'
      ? 'edge'
      : process.env.CATALOG_BUDGET_MODE === 'postgres'
        ? 'postgres'
        : process.env.NODE_ENV === 'production'
          ? 'edge'
          : 'postgres';
  private readonly secret = process.env.CSRF_SECRET ?? '';
  private readonly trustedProxies = new Set(
    (process.env.TRUSTED_PROXY_IPS ?? '')
      .split(',')
      .map((entry) => normalizeIp(entry))
      .filter((entry) => entry !== 'unknown' && isIP(entry) !== 0),
  );
  private readonly trustedProxySecret = (process.env.TRUSTED_PROXY_SECRET ?? '').trim();
  private readonly proxyHeader = (
    process.env.TRUSTED_PROXY_HEADER || DEFAULT_TRUSTED_PROXY_HEADER
  ).toLowerCase();
  private activeLogins = 0;

  constructor(
    @Inject(Database) private readonly db: Database,
    @Optional() @Inject(Telemetry) private readonly telemetry?: Telemetry,
  ) {}

  // Accept a forwarded client IP only when either:
  // 1) the direct TCP peer matches an explicitly configured static TRUSTED_PROXY_IPS entry, or
  // 2) TRUSTED_PROXY_SECRET (>=32 chars) is configured and the proxy's HMAC signature + timestamp verify.
  clientSource(req: Pick<Request, 'socket' | 'headers'>, nowMs = Date.now()): string {
    const peer = normalizeIp(req.socket?.remoteAddress);
    const headerValue = firstHeader(req.headers[this.proxyHeader]);
    if (!headerValue) return peer;
    const candidate = normalizeIp(headerValue.split(',')[0]);
    if (isIP(candidate) === 0) return peer;

    if (this.trustedProxies.size && this.trustedProxies.has(peer)) return candidate;

    if (this.trustedProxySecret.length >= 32) {
      const tsRaw = firstHeader(req.headers['x-ticketflow-proxy-ts']);
      const sigRaw = firstHeader(req.headers['x-ticketflow-proxy-sig']);
      if (!tsRaw || !sigRaw || !/^[0-9a-f]{64}$/.test(sigRaw)) return peer;
      const ts = Number(tsRaw);
      if (!Number.isInteger(ts) || Math.abs(nowMs - ts) > PROXY_SIGNATURE_WINDOW_MS) return peer;
      const expected = signProxyClientIp(this.trustedProxySecret, candidate, ts);
      if (timingSafeEqual(Buffer.from(sigRaw), Buffer.from(expected))) return candidate;
    }

    return peer;
  }

  private subject(scope: Scope, value: string) {
    return createHmac('sha256', this.secret)
      .update(`request-budget:v1:${scope}:${value}`)
      .digest('hex');
  }

  private rejected(seconds: number): never {
    this.telemetry?.recordBudget('throttled');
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
    if (result.rowCount) {
      this.telemetry?.recordBudget('admitted');
      return result.rows[0].admitted as number;
    }
    const retry = await c.query(
      `SELECT greatest(1, ceil(extract(epoch FROM expires_at - clock_timestamp())))::int AS seconds
       FROM request_budget_windows WHERE scope = $1 AND subject = $2`,
      [scope, subject],
    );
    return this.rejected(retry.rows[0]?.seconds ?? 1);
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
      const source = normalizeIp(peer);
      // Admission is all-or-nothing so a throttled source doesn't consume the global budget.
      try {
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
      } catch (error) {
        // Charge a committed challenge budget outside the rolled-back admission transaction
        // so repeated unverified requests cannot mint unlimited challenges or evade 429 limits.
        if (error instanceof DomainError && error.code === 'VERIFICATION_REQUIRED') {
          await this.challenge('login', source);
        }
        throw error;
      }
      return await verify();
    } finally {
      this.activeLogins--;
    }
  }

  async booking(c: Client, scope: BookingScope, buyerId: string) {
    return this.enabled ? this.admit(c, scope, buyerId) : 0;
  }

  async catalog(route: string) {
    if (this.enabled && this.catalogMode === 'postgres')
      await this.db.transaction((c) => this.admit(c, 'catalog', route));
  }

  async conciergeOptions(buyerId: string) {
    if (this.enabled) await this.db.transaction((c) => this.admit(c, 'concierge_options', buyerId));
  }

  async challenge(action: 'login' | 'hold', subject: string) {
    if (this.enabled)
      await this.db.transaction((c) =>
        this.admit(c, 'verification_challenge', JSON.stringify([action, subject])),
      );
  }

  async verificationExchange(action: 'login' | 'hold', subject: string) {
    if (this.enabled)
      await this.db.transaction((c) =>
        this.admit(c, 'verification_exchange', JSON.stringify([action, subject])),
      );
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

import { Inject, Injectable, Optional } from '@nestjs/common';
import { createHmac, randomUUID, timingSafeEqual } from 'node:crypto';
import { Client, Database, DomainError, fail } from './db';
import { verifyTurnstile } from './turnstile';
import { Telemetry } from './telemetry';

type Action = 'login' | 'hold';
type TokenKind = 'challenge' | 'proof';
export interface VerificationContext {
  actor: string;
  proof?: string | string[];
}

const tokenFormat =
  /^(login|hold)\.([0-9a-f-]{36})\.([0-9]{13})\.([0-9a-f]{64})\.([0-9a-f]{64})\.([0-9a-f]{64})$/;
const dummyTurnstileKey = /^[123]x0{10,}/;

@Injectable()
export class HumanVerification {
  readonly mode = process.env.HUMAN_VERIFICATION || 'off';
  readonly enabled = this.mode !== 'off';
  private readonly origin = process.env.APP_ORIGIN || 'http://localhost:3000';
  private readonly secret = process.env.CSRF_SECRET ?? '';
  private readonly siteKey = process.env.TURNSTILE_SITE_KEY ?? '';
  private readonly providerSecret = process.env.TURNSTILE_SECRET_KEY ?? '';
  private readonly widgetOrigin = process.env.TURNSTILE_WIDGET_ORIGIN ?? '';
  private readonly widget = URL.parse(this.widgetOrigin);
  private activeExchanges = 0;

  constructor(
    @Inject(Database) private readonly db: Database,
    @Optional() @Inject(Telemetry) private readonly telemetry?: Telemetry,
  ) {
    if (!this.enabled) return;
    const isTest = process.env.NODE_ENV === 'test';
    const isProd = process.env.NODE_ENV === 'production';
    const database = URL.parse(process.env.DATABASE_URL ?? '')?.pathname ?? '';
    const loopback = /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(this.origin);

    if (this.mode === 'mock') {
      if (
        !isTest ||
        !['/ticketflow_test', '/ticketflow_m3_browser'].includes(database) ||
        process.env.REQUEST_BUDGETS !== 'postgres' ||
        process.env.HOLD_LIMITER === 'redis' ||
        this.secret.length < 32 ||
        !loopback
      )
        throw new Error(
          'Mock verification requires a loopback test stack with PostgreSQL request budgets.',
        );
      return;
    }

    if (this.mode !== 'turnstile')
      throw new Error('Invalid human verification mode; use off, mock, or turnstile.');

    if (
      process.env.REQUEST_BUDGETS !== 'postgres' ||
      process.env.HOLD_LIMITER === 'redis' ||
      this.secret.length < 32
    )
      throw new Error(
        'Turnstile verification requires PostgreSQL request budgets and CSRF_SECRET.',
      );

    const parsedOrigin = URL.parse(this.origin);
    const validKeyShape =
      /^[A-Za-z0-9_-]{20,100}$/.test(this.siteKey) &&
      /^[A-Za-z0-9_-]{20,100}$/.test(this.providerSecret);

    if (
      !parsedOrigin ||
      parsedOrigin.origin !== this.origin ||
      !this.widget ||
      this.widget.origin !== this.widgetOrigin ||
      this.widget.hostname === parsedOrigin.hostname ||
      !validKeyShape
    )
      throw new Error('Invalid Turnstile verification origin or key configuration.');

    if (isProd) {
      if (
        process.env.COOKIE_SECURE !== 'true' ||
        parsedOrigin.protocol !== 'https:' ||
        this.widget.protocol !== 'https:' ||
        dummyTurnstileKey.test(this.siteKey) ||
        dummyTurnstileKey.test(this.providerSecret)
      )
        throw new Error(
          'Production Turnstile requires HTTPS app/widget origins, secure cookies, and non-test keys.',
        );
      return;
    }

    if (
      !isTest ||
      !['/ticketflow_test', '/ticketflow_m3_browser'].includes(database) ||
      (!loopback && !this.origin.startsWith('https://')) ||
      (this.widget.protocol !== 'https:' &&
        !(
          this.widget.protocol === 'http:' &&
          ['localhost', '127.0.0.1'].includes(this.widget.hostname)
        ))
    )
      throw new Error('Invalid isolated human verification configuration.');
  }

  private mac(purpose: string, payload: string) {
    return createHmac('sha256', this.secret)
      .update(JSON.stringify(['human-verification:v1', this.origin, purpose, payload]))
      .digest('hex');
  }

  private sign(kind: TokenKind, payload: string) {
    return `${payload}.${this.mac(kind, payload)}`;
  }

  private read(kind: TokenKind, input: unknown) {
    const match = typeof input === 'string' && input.length < 320 && tokenFormat.exec(input);
    if (!match) return null;
    const [, action, id, deadline, actor, operation, signature] = match;
    const payload = `${action}.${id}.${deadline}.${actor}.${operation}`;
    if (!timingSafeEqual(Buffer.from(signature), Buffer.from(this.mac(kind, payload)))) return null;
    return { action: action as Action, id, deadline: Number(deadline), actor, operation, payload };
  }

  async exchange(
    mode: 'mock' | 'turnstile',
    body: unknown,
    authorize: (action: Action) => Promise<string>,
  ) {
    if (mode !== this.mode) fail(404, 'NOT_FOUND', 'Resource not found.');
    const input = body as { challenge?: unknown; token?: unknown } | null;
    const challenge = this.read('challenge', input?.challenge);
    if (!challenge) {
      this.telemetry?.recordVerification('exchange_rejected');
      fail(403, 'VERIFICATION_INVALID', 'Request a new verification.');
    }
    const actor = await authorize(challenge.action);
    const expectedActor = this.mac('actor', actor);
    if (!timingSafeEqual(Buffer.from(challenge.actor), Buffer.from(expectedActor))) {
      this.telemetry?.recordVerification('exchange_rejected');
      fail(403, 'VERIFICATION_INVALID', 'Request a new verification.');
    }
    const expired = () => {
      this.telemetry?.recordVerification('exchange_rejected');
      fail(403, 'VERIFICATION_EXPIRED', 'Verification expired. Try the original request again.');
    };
    if (mode === 'mock') {
      await this.db.transaction(async (c) => {
        await this.db.checkpoint('verification.mockExchange', c);
        if (challenge.deadline <= (await this.time(c))) expired();
      });
      this.telemetry?.recordVerification('exchange_ok');
      return { proof: this.sign('proof', challenge.payload) };
    }
    const token = input?.token;
    if (typeof token !== 'string' || token.length < 1 || token.length > 2048) {
      this.telemetry?.recordVerification('exchange_rejected');
      fail(403, 'VERIFICATION_INVALID', 'Start verification again.');
    }
    if (this.activeExchanges >= 4) {
      this.telemetry?.recordVerification('provider_error');
      fail(503, 'VERIFICATION_UNAVAILABLE', 'Verification is busy. Try again.');
    }
    this.activeExchanges++;
    try {
      const time = await this.db.transaction(async (c) => {
        const time = await this.time(c);
        if (challenge.deadline <= time) expired();
        const reservation = await c.query(
          `INSERT INTO turnstile_token_reservations (token_hash, challenge_id, expires_at)
           VALUES ($1, $2, clock_timestamp() + interval '10 minutes') ON CONFLICT DO NOTHING`,
          [this.mac('provider-token', token), challenge.id],
        );
        if (!reservation.rowCount) {
          this.telemetry?.recordVerification('exchange_rejected');
          fail(403, 'VERIFICATION_INVALID', 'Start verification again.');
        }
        return time;
      });
      try {
        await verifyTurnstile(this.providerSecret, token, {
          id: challenge.id,
          hostname: this.widget!.hostname,
          action: challenge.action,
          now: time,
        });
      } catch (e) {
        if (e instanceof DomainError && e.status === 503)
          this.telemetry?.recordVerification('provider_error');
        else this.telemetry?.recordVerification('exchange_rejected');
        throw e;
      }
      if ((await this.db.transaction((c) => this.time(c), true)) >= challenge.deadline) expired();
      this.telemetry?.recordVerification('exchange_ok');
      return { proof: this.sign('proof', challenge.payload) };
    } finally {
      this.activeExchanges--;
    }
  }

  private async time(c: Client): Promise<number> {
    return (await this.db.decisionTime(c)).getTime();
  }

  async require(
    c: Client,
    action: Action,
    context: VerificationContext | undefined,
    operation: string,
    challenged: boolean,
  ) {
    if (!this.enabled) return;
    if (!context?.actor) fail(503, 'DEPENDENCY_UNAVAILABLE', 'Verification is unavailable.');
    if (!challenged && context.proof === undefined) return;
    const actor = this.mac('actor', context.actor);
    const binding = this.mac('operation', operation);
    const proof = this.read('proof', context.proof);
    if (
      proof?.action === action &&
      timingSafeEqual(Buffer.from(proof.actor), Buffer.from(actor)) &&
      timingSafeEqual(Buffer.from(proof.operation), Buffer.from(binding))
    ) {
      const used = await c.query(
        `INSERT INTO consumed_verification_proofs (id, expires_at)
         SELECT $1::uuid, $2::timestamptz WHERE $2::timestamptz > clock_timestamp()
         ON CONFLICT DO NOTHING`,
        [proof.id, new Date(proof.deadline)],
      );
      if (used.rowCount && proof.deadline > (await this.time(c))) {
        this.telemetry?.recordVerification('proof_consumed');
        return;
      }
    }
    const deadline = (await this.time(c)) + 120_000;
    const id = randomUUID();
    this.telemetry?.recordVerification('challenge');
    fail(403, 'VERIFICATION_REQUIRED', 'Complete verification to continue.', {
      action,
      ...(this.mode === 'turnstile'
        ? { widget: { site_key: this.siteKey, nonce: id, origin: this.widgetOrigin } }
        : {}),
      challenge: this.sign('challenge', `${action}.${id}.${deadline}.${actor}.${binding}`),
    });
  }

  async cleanup() {
    if (!this.enabled) return;
    await this.db.transaction(async (c) => {
      await c.query(`WITH expired AS (
        SELECT id FROM consumed_verification_proofs WHERE expires_at <= statement_timestamp()
        ORDER BY expires_at LIMIT 1000 FOR UPDATE SKIP LOCKED
      ) DELETE FROM consumed_verification_proofs AS p USING expired AS e WHERE e.id = p.id`);
      if (this.mode === 'turnstile')
        await c.query(`WITH expired AS (
        SELECT token_hash FROM turnstile_token_reservations WHERE expires_at <= statement_timestamp()
        ORDER BY expires_at LIMIT 1000 FOR UPDATE SKIP LOCKED
      ) DELETE FROM turnstile_token_reservations AS t USING expired AS e WHERE e.token_hash = t.token_hash`);
    });
  }
}

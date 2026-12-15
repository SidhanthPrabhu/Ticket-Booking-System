import { Inject, Injectable } from '@nestjs/common';
import { Request, Response } from 'express';
import { createHash, createHmac, randomBytes, randomUUID, timingSafeEqual } from 'node:crypto';
import * as argon2 from 'argon2';
import { parsePhoneNumberFromString } from 'libphonenumber-js/max';
import { Database, fail, Row } from './db';
import { RequestBudgets } from './request-budgets';
import { HumanVerification } from './human-verification';
import { loginInput, profileInput, Profile } from '../../../packages/contracts/src';
import { z } from 'zod';
export const digest = (v: string) => createHash('sha256').update(v).digest('hex');
const random = () => randomBytes(32).toString('base64url');
const equal = (a: string, b: string) => {
  const left = Buffer.from(a),
    right = Buffer.from(b);
  return left.length === right.length && timingSafeEqual(left, right);
};
export function parse<T>(schema: z.ZodType<T>, value: unknown, code = 'INVALID_REQUEST'): T {
  const r = schema.safeParse(value);
  if (!r.success) {
    if (r.error.issues.some((i) => i.code === 'invalid_format' && i.format === 'uuid'))
      fail(400, 'INVALID_REQUEST', 'A resource identifier is invalid.');
    fail(422, code, 'The request fields are invalid.');
  }
  return r.data;
}
export function cookies(req: Request): Record<string, string> {
  const jar: Record<string, string> = Object.create(null);
  for (const part of (req.headers.cookie ?? '').split(';')) {
    const trimmed = part.trim();
    const eq = trimmed.indexOf('=');
    if (eq <= 0) continue;
    const name = trimmed.slice(0, eq).trim();
    const value = trimmed.slice(eq + 1).trim();
    if (name && value) jar[name] = value;
  }
  return jar;
}
export const publicProfile = (u: Row): Profile => ({
  id: u.id,
  role: u.role,
  full_name: u.full_name,
  email: u.email,
  phone_e164: u.phone_e164,
  profile_version: u.profile_version,
});
@Injectable()
export class Identity {
  private readonly origin = process.env.APP_ORIGIN || 'http://localhost:3000';
  private readonly secret = process.env.CSRF_SECRET || '';
  readonly publicDemoMode = process.env.PUBLIC_DEMO_MODE === 'true';
  readonly environmentLabel =
    process.env.DEMO_ENVIRONMENT_LABEL ||
    (process.env.NODE_ENV === 'production' &&
    !/^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(this.origin)
      ? 'LIVE DEMO'
      : 'LOCAL DEMO');
  private readonly dummy = argon2.hash(random(), {
    type: argon2.argon2id,
    memoryCost: 65536,
    timeCost: 3,
    parallelism: 1,
  });
  constructor(
    @Inject(Database) private readonly db: Database,
    @Inject(RequestBudgets) private readonly budgets: RequestBudgets,
    @Inject(HumanVerification) private readonly verification: HumanVerification,
  ) {
    if (this.secret.length < 32)
      throw new Error('CSRF_SECRET must contain at least 32 characters.');
    if (
      process.env.NODE_ENV === 'production' &&
      process.env.COOKIE_SECURE !== 'true' &&
      !/^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(this.origin)
    )
      throw new Error('Hosted production requires secure cookies.');
  }
  private cookie(res: Response, name: string, value: string, httpOnly: boolean, maxAge = 86400000) {
    res.cookie(name, value, {
      httpOnly,
      sameSite: 'lax',
      secure: process.env.COOKIE_SECURE === 'true',
      path: '/',
      maxAge,
    });
  }
  private signature(value: string) {
    return createHmac('sha256', this.secret).update(value).digest('hex');
  }
  async session(req: Request): Promise<Row | null> {
    const token = cookies(req).tf_session;
    if (!token || token.length > 128) return null;
    return (
      (
        await this.db.query(
          `SELECT u.*,s.id AS session_id,s.csrf_token_hash FROM sessions s JOIN users u ON u.id=s.user_id
   WHERE s.token_hash=$1 AND s.revoked_at IS NULL AND s.expires_at>clock_timestamp() AND u.account_status='ACTIVE'`,
          [digest(token)],
        )
      ).rows[0] ?? null
    );
  }
  async require(req: Request, role?: 'BUYER' | 'ADMIN') {
    const u = await this.session(req);
    if (!u) fail(401, 'UNAUTHENTICATED', 'Sign in to continue.');
    if (role && u.role !== role) fail(403, 'FORBIDDEN', 'This action is not permitted.');
    return u;
  }
  async csrf(req: Request, res: Response) {
    const u = await this.session(req);
    let token = cookies(req).tf_csrf;
    if (u) {
      if (!token || !equal(digest(token), u.csrf_token_hash)) {
        token = random();
        await this.db.query(
          'UPDATE sessions SET csrf_token_hash=$1,updated_at=clock_timestamp() WHERE id=$2',
          [digest(token), u.session_id],
        );
      }
    } else {
      token = random();
      const data = `${token}.${Date.now() + 600000}`;
      this.cookie(res, 'tf_bootstrap', `${data}.${this.signature(data)}`, true, 600000);
    }
    this.cookie(res, 'tf_csrf', token, false);
    return {
      csrf_token: token,
      demo_mode: this.publicDemoMode,
      environment_label: this.environmentLabel,
    };
  }
  async requireMutation(req: Request, role?: 'BUYER' | 'ADMIN') {
    const u = await this.require(req, role);
    await this.validateMutation(req, false, u);
    return u;
  }
  async validateMutation(req: Request, bootstrap = false, existingUser?: Row) {
    if (req.headers.origin !== this.origin)
      fail(403, 'CSRF_REJECTED', 'Request origin was rejected.');
    const token = req.headers['x-csrf-token'];
    if (typeof token !== 'string' || token.length > 128)
      fail(403, 'CSRF_REJECTED', 'CSRF token is required.');
    if (bootstrap) {
      const raw = cookies(req).tf_bootstrap ?? '';
      const parts = raw.split('.');
      const [saved, expiry, sig] = parts;
      const expiryMs = Number(expiry);
      if (
        parts.length !== 3 ||
        !saved ||
        !expiry ||
        !sig ||
        !Number.isFinite(expiryMs) ||
        !equal(this.signature(`${saved}.${expiry}`), sig) ||
        expiryMs <= Date.now() ||
        !equal(saved, token)
      )
        fail(403, 'CSRF_REJECTED', 'Refresh the sign-in form.');
    } else {
      const u = existingUser ?? (await this.require(req));
      if (!equal(digest(token), u.csrf_token_hash))
        fail(403, 'CSRF_REJECTED', 'Refresh the page before trying again.');
    }
  }
  async login(req: Request, res: Response, body: unknown) {
    await this.validateMutation(req, true);
    const input = parse(loginInput, body);
    const user = await this.budgets.login(
      this.budgets.clientSource(req),
      input.email,
      async () => {
        const candidate = (await this.db.query('SELECT * FROM users WHERE email=$1', [input.email]))
          .rows[0];
        const ok = await argon2.verify(
          candidate?.password_hash ?? (await this.dummy),
          input.password,
        );
        if (!ok || !candidate || candidate.account_status !== 'ACTIVE')
          fail(401, 'UNAUTHENTICATED', 'Email or password was not accepted.');
        return candidate;
      },
      (c, admitted) =>
        this.verification.require(
          c,
          'login',
          {
            actor: cookies(req).tf_bootstrap,
            proof: req.headers['x-human-verification'],
          },
          input.email,
          admitted >= 4,
        ),
    );
    return this.createSession(req, res, user);
  }
  // Opt-in one-click demo buyer sign-in for public portfolio demos.
  // Never exposes admin access or puts passwords in browser bundles.
  async loginDemoBuyer(req: Request, res: Response) {
    if (!this.publicDemoMode) fail(404, 'NOT_FOUND', 'Resource not found.');
    await this.validateMutation(req, true);
    const demoEmail = 'buyer@example.test';
    const user = await this.budgets.login(
      this.budgets.clientSource(req),
      demoEmail,
      async () => {
        const candidate = (
          await this.db.query(
            "SELECT * FROM users WHERE email=$1 AND role='BUYER' AND account_status='ACTIVE'",
            [demoEmail],
          )
        ).rows[0];
        if (!candidate) fail(401, 'UNAUTHENTICATED', 'Demo buyer account is unavailable.');
        return candidate;
      },
      (c, admitted) =>
        this.verification.require(
          c,
          'login',
          {
            actor: cookies(req).tf_bootstrap,
            proof: req.headers['x-human-verification'],
          },
          demoEmail,
          admitted >= 4,
        ),
    );
    return this.createSession(req, res, user);
  }
  private async createSession(req: Request, res: Response, user: Row) {
    const token = random(),
      csrf = random();
    await this.db.transaction(async (c) => {
      const locked = (
        await c.query(
          'SELECT account_status,password_hash FROM users WHERE id=$1 FOR NO KEY UPDATE',
          [user.id],
        )
      ).rows[0];
      if (locked.account_status !== 'ACTIVE' || locked.password_hash !== user.password_hash)
        fail(401, 'UNAUTHENTICATED', 'Sign in again.');
      const old = cookies(req).tf_session;
      if (old)
        await c.query(
          'UPDATE sessions SET revoked_at=clock_timestamp(),updated_at=clock_timestamp() WHERE token_hash=$1',
          [digest(old)],
        );
      await c.query(
        `INSERT INTO sessions(id,user_id,token_hash,csrf_token_hash,expires_at) VALUES($1,$2,$3,$4,clock_timestamp()+interval '24 hours')`,
        [randomUUID(), user.id, digest(token), digest(csrf)],
      );
      await c.query(
        'UPDATE users SET last_login_at=clock_timestamp(),updated_at=clock_timestamp() WHERE id=$1',
        [user.id],
      );
    });
    this.cookie(res, 'tf_session', token, true);
    this.cookie(res, 'tf_csrf', csrf, false);
    res.clearCookie('tf_bootstrap', { path: '/' });
    return { user: publicProfile(user), csrf_token: csrf };
  }
  async exchangeVerification(req: Request, body: unknown, mode: 'mock' | 'turnstile') {
    return this.verification.exchange(mode, body, async (action) => {
      if (action === 'login') {
        await this.validateMutation(req, true);
        await this.budgets.verificationExchange('login', this.budgets.clientSource(req));
        return cookies(req).tf_bootstrap;
      }
      const buyer = await this.requireMutation(req, 'BUYER');
      await this.budgets.verificationExchange('hold', buyer.id);
      return buyer.session_id;
    });
  }
  async logout(req: Request, res: Response) {
    // Already revoked sessions are safe to log out again, but Origin is still checked.
    const active = await this.session(req);
    if (active) await this.validateMutation(req, false, active);
    else if (req.headers.origin !== this.origin)
      fail(403, 'CSRF_REJECTED', 'Request origin was rejected.');
    const token = cookies(req).tf_session;
    if (token)
      await this.db.query(
        'UPDATE sessions SET revoked_at=coalesce(revoked_at,clock_timestamp()),updated_at=clock_timestamp() WHERE token_hash=$1',
        [digest(token)],
      );
    res.clearCookie('tf_session', { path: '/' });
    res.clearCookie('tf_csrf', { path: '/' });
  }
  async updateProfile(userId: string, body: unknown) {
    const input = parse(profileInput, body);
    let phone: string | null = null;
    if (input.phone_e164 !== null) {
      const parsed = parsePhoneNumberFromString(input.phone_e164);
      if (!input.phone_e164.trim().startsWith('+') || !parsed?.isValid() || parsed.ext)
        fail(422, 'INVALID_REQUEST', 'Use a valid international phone number or leave it empty.');
      phone = parsed.number;
    }
    return this.db.transaction(async (c) => {
      const u = (await c.query('SELECT * FROM users WHERE id=$1 FOR NO KEY UPDATE', [userId]))
        .rows[0];
      if (u.account_status !== 'ACTIVE') fail(401, 'UNAUTHENTICATED', 'Sign in to continue.');
      if (u.profile_version !== input.expected_profile_version)
        fail(409, 'PROFILE_CHANGED', 'Contact information changed; reload it before saving.');
      if (u.full_name !== input.full_name || u.phone_e164 !== phone)
        await c.query(
          'UPDATE users SET full_name=$1,phone_e164=$2,profile_version=profile_version+1,updated_at=clock_timestamp() WHERE id=$3',
          [input.full_name, phone, userId],
        );
      return publicProfile((await c.query('SELECT * FROM users WHERE id=$1', [userId])).rows[0]);
    });
  }
  async cleanup() {
    return this.db.transaction(async (c) => {
      const result = await c.query(
        `WITH expired AS (
           SELECT id FROM sessions
           WHERE expires_at <= statement_timestamp() - interval '1 day'
              OR revoked_at <= statement_timestamp() - interval '1 day'
           ORDER BY expires_at LIMIT 1000 FOR UPDATE SKIP LOCKED
         )
         DELETE FROM sessions AS s USING expired AS e WHERE s.id = e.id`,
      );
      return result.rowCount ?? 0;
    });
  }
}

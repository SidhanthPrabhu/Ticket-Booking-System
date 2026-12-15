# Security Audit & Hardening Log — Common "Vibe-Coded" Web Application Failure Modes

Date: 2026-12-15  
Scope: Full-stack defensive security audit of TicketFlow (`apps/web`, `apps/api`, `packages/contracts`, Docker/Compose/Render configs, and production dependencies) against documented failure modes common in AI-generated / "vibe-coded" web applications and Next.js + NestJS + PostgreSQL stacks.

All accepted ADRs (ADR-004 through ADR-010), PostgreSQL lock ordering, strict database-time expiry, 6-ticket cumulative limits, immutable booking snapshots, and Redis-off defaults were preserved. All runtime checks targeted the isolated disposable `ticketflow_test` tmpfs database; the demo database and named volumes were untouched.

---

## 1. Online Checklist Researched & Evaluated

Based on current web application security research on AI-generated ("vibe-coded") apps and OWASP Top 10 / OWASP API Security Top 10 / Next.js + NestJS security advisories, the following 18 categories were systematically tested against TicketFlow:

| # | Vulnerability / Failure Mode | Checked Area | Result Before Patch | Status |
| --- | --- | --- | --- | --- |
| 1 | **Client-side authorization / missing server guards** | Every NestJS controller route (`Auth`, `Profile`, `Booking`, `Concierge`, `Policy`, `Admin`) | Protected: every buyer/admin route enforces `Identity.require` + role check on the server; no `localStorage`/UI-only gates | Verified Secure |
| 2 | **Broken Object Level Authorization (IDOR)** | `GET/POST /holds/:id*`, `GET /bookings/:id`, `PUT /me/profile`, admin booking desk | Protected: buyer routes scope by server-derived `buyerId` and return uniform `404`; admin cannot use buyer owner-only routes (`403`) | Verified Secure |
| 3 | **Mass assignment / unvalidated DTO fields** | Zod `.strict()` schemas in `packages/contracts/src/` and `apps/api/src/` | Protected: `.strict()` rejects extra fields such as `role: 'ADMIN'` or `buyer_id` with `422` | Verified Secure |
| 4 | **SQL injection & `LIKE` wildcard abuse** | All `db.query` / `c.query` calls across `apps/api/src/` and `db/scripts/` | Protected: 100% parameterized `$1..$N` queries; searches use `strpos(lower(...), lower($n)) > 0` instead of unescaped `LIKE` | Verified Secure |
| 5 | **Exposed secrets, `NEXT_PUBLIC_` leaks, committed `.env`** | `git grep`, `git ls-files`, `.gitignore`, `.env.example`, `apps/web/` | Protected: zero `NEXT_PUBLIC_` secrets, zero committed `.env`/keys; secrets loaded server-side only | Verified Secure |
| 6 | **Hallucinated / vulnerable dependencies ("slopsquatting")** | `package.json`, `package-lock.json`, `npm audit --omit=dev` | Protected: exact locked versions, explicit `allowScripts`, **0 production vulnerabilities** | Verified Secure |
| 7 | **Business logic & race conditions (price tampering, double spend, hold extension)** | `apps/api/src/booking.ts`, `recovery.ts`, `tests/concurrency.integration.test.ts` | Protected: server-authoritative prices (`TERMS_CHANGED`), strict lock hierarchy, DB `clock_timestamp()`, idempotent replay | Verified Secure |
| 8 | **CSRF, session fixation, & permissive CORS** | `apps/api/src/identity.ts`, `app.ts` | Protected: HttpOnly `SameSite=Lax` hashed sessions, `Origin` + session/bootstrap CSRF checks, no wildcard CORS, old session revoked on login | Hardened (cookie parser + bootstrap expiry check) |
| 9 | **Forwarded IP spoofing bypassing rate limits & Turnstile** | `apps/web/app/api/[...path]/route.ts`, `apps/api/src/request-budgets.ts` | **BROKEN**: Next.js proxy read `x-vercel-forwarded-for`, `x-real-ip`, and leftmost `x-forwarded-for` unconditionally and HMAC-signed the spoofed IP with `TRUSTED_PROXY_SECRET` | **Patched** |
| 10 | **Unbounded request body buffering (OOM / DoS) & permissive proxy verbs/paths** | `apps/web/app/api/[...path]/route.ts`, `apps/api/src/app.ts` | **BROKEN**: Next.js proxy called unbounded `request.arrayBuffer()` (bypassing NestJS `4kb`/`64kb`/`1mb` limits), forwarded non-`v1` paths & unsupported verbs (`PATCH`/`DELETE`/`OPTIONS`); API only applied `4kb` login limit when `REQUEST_BUDGETS=postgres` | **Patched** |
| 11 | **Turnstile widget cross-host isolation bypass via `Host` case / default port** | `apps/web/proxy.ts`, `apps/web/app/api/[...path]/route.ts`, `apps/web/app/verification-widget/route.ts` | **BROKEN**: raw case-sensitive `host === widget.host` comparison allowed `Host: WIDGET.HOST` or `Host: widget.host:443` (or `X-Forwarded-Host`) to bypass HTTPS widget-host isolation | **Patched** |
| 12 | **Client-side API path traversal via URL params** | `apps/web/app/page.tsx`, `apps/web/app/bookings/[id]/page.tsx` | **BROKEN**: `?hold=../bookings` and `/bookings/..%2Fme%2Fprofile` were interpolated unvalidated/unencoded into `fetch('/api/v1/...')` | **Patched** |
| 13 | **Stored unsafe URI scheme injection (`javascript:` / `data:` / `file:`)** | `packages/contracts/src/index.ts` (`eventInput.cover_image_url`) | **BROKEN**: `z.string().url()` accepted `javascript:alert(1)`, `data:text/html,...`, and `file:///...` on event create/update | **Patched** |
| 14 | **Missing main-app CSP, HSTS, `X-Powered-By` leaks, and header matcher bypass** | `apps/web/next.config.mjs`, `apps/web/proxy.ts`, `apps/api/src/app.ts` | **BROKEN**: no main-app `Content-Security-Policy` or `Strict-Transport-Security`, `X-Powered-By` exposed by both Express & Next.js, negative lookahead `(?!verification-widget)` skipped headers on any prefix match like `/verification-widget/foo` | **Patched** |
| 15 | **Missing rate limit on expensive concierge search** | `apps/api/src/controllers/booking.controller.ts`, `apps/api/src/request-budgets.ts` | **BROKEN**: `POST /api/v1/concierge/options` (which can scan up to 24 × 5,000 seats) had no per-buyer rate limit even when `REQUEST_BUDGETS=postgres` | **Patched** |
| 16 | **XSS & `postMessage` origin validation** | `apps/web/app/*`, `verification-widget/route.ts`, `verification-widget-frame.tsx` | Protected: no `dangerouslySetInnerHTML`/`innerHTML`/`eval`; strict `event.source` + `event.origin` checks on both sides of `postMessage` | Verified Secure |
| 17 | **Prototype pollution, malformed errors, cursor DoS, & non-constant-time digest checks** | `apps/api/src/identity.ts`, `http.ts`, `catalog.ts`, `concierge.ts`, `human-verification.ts`, `apps/web/app/api.ts` | **WEAKNESSES**: plain-object cookie map, unguarded `error.*` accesses in `Errors.catch`, unbounded cursor string before base64 decode, `!==` digest checks in concierge/verification, raw `JSON.parse` 500 on malformed concierge payload, raw `SyntaxError` on non-JSON proxy errors | **Patched** |
| 18 | **Prompt injection & policy Q&A data boundary** | `apps/api/src/policy.ts`, `policy-repository.ts`, `policy-generation.ts` | Protected: extractive-only by default, 5/min DB rate limit, boundary filters, immutable hash-verified public corpus, no model tools | Verified Secure |

---

## 2. Detailed Summary of Patches Applied

1. **Spoof-Proof Edge IP Attribution** ([`apps/web/app/api-proxy-guards.ts`](../../apps/web/app/api-proxy-guards.ts), [`apps/web/app/api/[...path]/route.ts`](../../apps/web/app/api/%5B...path%5D/route.ts))
   - Stopped signing client-controllable `x-forwarded-for`, `x-real-ip`, and `x-vercel-forwarded-for` outside Vercel.
   - When `VERCEL=1`, reads only `x-vercel-forwarded-for`. Outside Vercel, reads only an explicitly declared `EDGE_CLIENT_IP_HEADER` (validated as `[a-z0-9-]+`); otherwise omits proxy IP signing so NestJS falls back to the socket peer.

2. **Streaming Request Body Limits & Strict Proxy Boundaries** ([`apps/web/app/api-proxy-guards.ts`](../../apps/web/app/api-proxy-guards.ts), [`apps/web/app/api/[...path]/route.ts`](../../apps/web/app/api/%5B...path%5D/route.ts), [`apps/api/src/app.ts`](../../apps/api/src/app.ts))
   - Added `readBoundedBody` checking `Content-Length` upfront and streaming chunks with a hard cap matching NestJS (`4 KiB` for auth/verification, `1 MiB` for admin, `64 KiB` for buyer routes), returning `413` before buffering oversized bodies into RAM.
   - Restricted the Next.js proxy to `/api/v1/*`, returned `405 Method Not Allowed` for unsupported verbs (`PATCH`, `DELETE`, `OPTIONS`), and forwarded `Idempotency-Replayed`.
   - Enforced NestJS's `4 KiB` auth JSON body limit unconditionally (even when `REQUEST_BUDGETS=off`) with case-insensitive `/api/v1/admin/` matching.

3. **Case-Insensitive & Port-Normalized Widget Host Isolation + Dynamic Main-App CSP & HSTS** ([`apps/web/app/host-isolation.ts`](../../apps/web/app/host-isolation.ts), [`apps/web/proxy.ts`](../../apps/web/proxy.ts), [`apps/web/next.config.mjs`](../../apps/web/next.config.mjs), [`apps/web/app/verification-widget/route.ts`](../../apps/web/app/verification-widget/route.ts), [`apps/api/src/app.ts`](../../apps/api/src/app.ts))
   - Added `normalizeHostHeader` and `isWidgetOriginHost` normalizing uppercase hostnames, stripping default `:443`/`:80` ports, rejecting malformed host characters, and checking `x-forwarded-host` on HTTPS widget isolation.
   - Added a dynamic runtime `Content-Security-Policy` in `apps/web/proxy.ts` (`frame-ancestors 'none'`, `object-src 'none'`, `base-uri 'self'`, `form-action 'self'`, `frame-src` scoped dynamically to `TURNSTILE_WIDGET_ORIGIN` or `'none'`) plus `Strict-Transport-Security` when `APP_ORIGIN` is HTTPS.
   - Disabled `X-Powered-By` in both Next.js (`poweredByHeader: false`) and Express (`disable('x-powered-by')`), added `X-Frame-Options: DENY` and `Referrer-Policy: no-referrer` on API responses, and fixed `next.config.mjs` header matcher to `/((?!verification-widget$).*)`.

4. **Client-Side API Path Traversal & SSR Timeout Protection** ([`apps/web/app/page.tsx`](../../apps/web/app/page.tsx), [`apps/web/app/bookings/[id]/page.tsx`](../../apps/web/app/bookings/%5Bid%5D/page.tsx), [`apps/web/app/policies/[revision]/[chunk]/page.tsx`](../../apps/web/app/policies/%5Brevision%5D/%5Bchunk%5D/page.tsx), [`apps/web/app/api.ts`](../../apps/web/app/api.ts))
   - Validated `?hold=` and `/bookings/[id]` parameters as strict UUIDs and applied `encodeURIComponent` before constructing API paths.
   - Added a 10-second `AbortSignal.timeout` to server-side policy passage fetches and guarded non-JSON error responses in `apps/web/app/api.ts`.

5. **Safe URI Scheme Enforcement on Event Cover URLs** ([`packages/contracts/src/index.ts`](../../packages/contracts/src/index.ts))
   - Restricted `cover_image_url` to `http:` and `https:` URLs only, blocking `javascript:`, `data:`, `vbscript:`, and `file:` schemes.

6. **Per-Buyer Rate Limit for Concierge Search** ([`apps/api/src/request-budgets.ts`](../../apps/api/src/request-budgets.ts), [`apps/api/src/controllers/booking.controller.ts`](../../apps/api/src/controllers/booking.controller.ts))
   - Added `concierge_options` budget (30 requests/minute per authenticated buyer when `REQUEST_BUDGETS=postgres`).

7. **Backend Defense-in-Depth Hardening** ([`apps/api/src/identity.ts`](../../apps/api/src/identity.ts), [`apps/api/src/http.ts`](../../apps/api/src/http.ts), [`apps/api/src/catalog.ts`](../../apps/api/src/catalog.ts), [`apps/api/src/concierge.ts`](../../apps/api/src/concierge.ts), [`apps/api/src/human-verification.ts`](../../apps/api/src/human-verification.ts))
   - Switched `cookies(req)` to a null-prototype object (`Object.create(null)`) splitting on the first `=`.
   - Hardened bootstrap CSRF parsing (`parts.length === 3` + `Number.isFinite(expiryMs)`).
   - Guarded `Errors.catch` against null/non-object exceptions.
   - Capped pagination cursor strings at 512 chars before base64url decode.
   - Used `timingSafeEqual` for actor/operation digest comparisons in `Concierge` and `HumanVerification`, and wrapped concierge proposal parsing so malformed payloads return `403 CONCIERGE_APPROVAL_INVALID`.

---

## 3. Verification Executed

All checks were executed locally via Docker against the disposable `ticketflow_test` database:

- `npm audit --omit=dev`: **0 vulnerabilities**
- `npm run lint`: **Passed**
- `npm run typecheck`: **Passed**
- `npm run format:check`: **Passed**
- `npm run build` (`@ticketflow/contracts`, `@ticketflow/api`, `@ticketflow/web` Next.js 16 production build): **Passed**
- Existing Jest suites (11 suites: concurrency, booking, hardening, request-budgets, concierge, policy, policy-generation, policy-evidence, client-retry, forecast, layout): **208/208 passed**
- New security regression suite ([`tests/security-audit.integration.test.ts`](../../tests/security-audit.integration.test.ts)): **6/6 passed**
- Disposable database reconciliation (`npm run db:reconcile`) and teardown (`docker compose -f compose.test.yaml down`): **Consistent (`violations: []`) and cleaned up**

### Additional Non-Security Note Observed
- [`scripts/release/reset-demo.mjs`](../../scripts/release/reset-demo.mjs) references `booking_seats`, `hold_seats`, `held_by_hold_id`, and `confirmed_by_booking_id` instead of the current schema names (`booking_items`, `hold_items`, `current_hold_id`). Left unmodified as out-of-scope for this security audit, noted for future maintenance.
- `render.yaml` uses `DATABASE_SSL=no-verify` for Supabase free-tier pooler TLS (accepted trade-off documented in ADR-010); upgrading to `DATABASE_SSL=verify-full` with Supabase's CA bundle in `DATABASE_SSL_CA` is recommended if strict certificate verification is desired later.

---

## 4. Direct Mapping Against the 14-Vulnerability Audit Prompt

| # | Vulnerability | Where Checked in TicketFlow | Exists? | Fix / Existing Control |
| --- | --- | --- | --- | --- |
| 1 | **Exposed admin routes** | `apps/api/src/controllers/admin.controller.ts` (all 15 routes) | **No** | Every route calls `this.admin(req)` (reads) or `this.admin(req, true)` (writes), enforcing `Identity.require(req, 'ADMIN')` + `Origin` + session CSRF. |
| 2 | **IDOR** | `apps/api/src/booking.ts` (`getHold`, `getBooking`, `ownedHold`, `listBookings`), `apps/api/src/controllers/auth.controller.ts` (`/me/profile`) | **No** (client URL traversal patched) | Server derives `buyerId` strictly from session; cross-buyer IDs return uniform `404`. Patched client-side `?hold=` and `/bookings/[id]` UUID validation + `encodeURIComponent`. |
| 3 | **API keys in frontend code** | `apps/web/`, `packages/contracts/`, `.env.example` | **No** | Zero `NEXT_PUBLIC_` secrets; `GEMINI_API_KEY`, `TURNSTILE_SECRET_KEY`, `CSRF_SECRET`, `TRUSTED_PROXY_SECRET`, `DATABASE_URL` stay server-side only. Only the intentionally public `TURNSTILE_SITE_KEY` reaches the browser. |
| 4 | **Client-side price trust** | `apps/api/src/booking.ts` (`create`, `checkout`) | **No** | Client sends `expected_unit_price_minor` / `expected_total_minor` solely for optimistic mismatch checks (`409 TERMS_CHANGED`); stored/charged totals always derive from PostgreSQL `inventory_pools.unit_price_minor` and `holds.total_minor`. |
| 5 | **Negative quantities** | `packages/contracts/src/index.ts`, `db/migrations/1761210000000_booking.sql`, `apps/api/src/forecast.ts` | **No** | `quantity` is `z.number().int().min(1).max(6)` (`money` / `price` `min(0)`, `capacity` `min(1)`), backed by PostgreSQL `CHECK` constraints (`quantity BETWEEN 1 AND 6`, `available >= 0`). |
| 6 | **Unverified payment webhooks** | `apps/api/src/recovery.ts`, `apps/api/src/controllers/*` | **No (N/A — no HTTP webhook)** | There is intentionally no HTTP webhook route; `Recovery.receive()` is an internal worker service that cross-checks `simulator_outcomes` ledger rows and quarantines mismatches. |
| 7 | **Coupon reuse** | `apps/api/src/catalog.ts`, `apps/api/src/booking.ts`, `apps/api/src/human-verification.ts` | **No (N/A — no discount coupons)** | Promotions are display-only spotlights (no coupon codes/discounts). Analogous single-use tokens (`consumed_concierge_approvals`, `consumed_verification_proofs`, `turnstile_token_reservations`) use atomic `INSERT ... ON CONFLICT DO NOTHING` in PostgreSQL. |
| 8 | **Role escalation at signup** | `apps/api/src/controllers/auth.controller.ts`, `apps/api/src/identity.ts`, `packages/contracts/src/index.ts` | **No (no signup; profile protected)** | Public signup is deferred (seeded users only). `PUT /api/v1/me/profile` uses `profileInput.strict()` rejecting `role`, `account_status`, and `email` with `422`. |
| 9 | **Missing rate limits on login & OTP** | `apps/api/src/request-budgets.ts`, `apps/api/src/identity.ts`, `apps/web/app/api/[...path]/route.ts`, `render.yaml`, `.env.example` | **Bypass patched** (local default off) | Hosted config (`render.yaml`) enables `REQUEST_BUDGETS=postgres` + `HUMAN_VERIFICATION=turnstile` (12/min IP+email, 40/min IP, 120/min global, 4 concurrent Argon2, Turnstile on 4th attempt; no OTP route exists). **Patched** proxy IP-spoofing bypass and added `concierge_options` 30/min budget. Note: local `.env.example` leaves `REQUEST_BUDGETS=off` by default unless enabled. |
| 10 | **Prompt injection** | `apps/api/src/policy.ts`, `policy-generation.ts`, `concierge.ts` | **No** | Buyer policy Q&A is extractive-only by default (`POLICY_SYNTHESIS=off`), has zero LLM tools/booking capabilities, runs `policyBoundary()` filters, and falls back deterministically to verified source extracts if synthesis is enabled. Concierge is deterministic SQL, not an LLM. |
| 11 | **XSS in user fields** | `apps/web/app/*`, `packages/contracts/src/index.ts`, `apps/web/proxy.ts` | **URI scheme + CSP patched** | React escapes all rendered text (zero `dangerouslySetInnerHTML`/`innerHTML`/`eval`); `mailto:`/`tel:` fields are DB/Zod/E.164 validated. **Patched** `cover_image_url` to reject `javascript:`/`data:`/`file:` URIs and added main-app `Content-Security-Policy`. |
| 12 | **Unsafe file uploads** | `apps/api/src/controllers/*`, `package.json` | **No (N/A — no upload endpoints)** | No file upload routes or `FileInterceptor`/`multipart` handlers exist; transitive `multer` is pinned to `2.5.0` via root `overrides`. |
| 13 | **Exposed `.env` or `.git`** | `.gitignore`, `.dockerignore`, `Dockerfile`, `apps/web/next.config.mjs` | **No** | `.gitignore` and `.dockerignore` exclude `.git` and `.env*` (except `.env.example`); runtime Docker stage copies only compiled `dist`/`.next`/migrations/policies; Next.js/NestJS do not serve repo root files. |
| 14 | **SQL injection** | `apps/api/src/*.ts`, `db/scripts/*.ts` | **No** | 100% parameterized `pg` queries (`$1..$N`). The only interpolated identifiers (`catalog.ts:474`, `policy-repository.ts:104`, `db.ts:138`, `recovery.ts:294`) come from hardcoded TypeScript allowlists, never user input. |

---

## 5. Audit Against the 20-Item Reel Checklist ("20 pen-test level ways")

| # | Attack Class | Applicable to TicketFlow? | Findings & Patch Status |
| --- | --- | --- | --- |
| 1 | **HTTP/2 Rapid Reset (CVE-2023-44487)** | Edge/Runtime | Mitigated by Node.js 24 runtime and Vercel/Render managed TLS edge proxies; API also caps JSON body sizes and DB pool timeouts. |
| 2 | **52-char username (bcrypt 72-byte truncation)** | Auth hashing | **Not vulnerable**: uses **Argon2id** (`argon2@0.45.1`, no 72-byte truncation) with password capped at 256 chars (`loginInput`) and cache/budget keys hashed with SHA-256 HMAC. |
| 3 | **SAML bypass** | Auth | **N/A**: no SAML / XML SSO in codebase. |
| 4 | **nOAuth email spoof** | Auth | **N/A**: no OAuth / social login in codebase. |
| 5 | **GraphQL aliases** | API | **N/A**: REST/JSON API only; no GraphQL endpoint. |
| 6 | **2FA code replay** | Verification proofs | **Protected**: single-use atomic consumption via `consumed_verification_proofs` (`PRIMARY KEY (id)`), `turnstile_token_reservations` (`PRIMARY KEY (token_hash)`, `UNIQUE (challenge_id)`), and `consumed_concierge_approvals`. |
| 7 | **ReDoS regex** | Input / policy regexes | **Verified safe**: all regexes audited (`policy.ts`, `policy-evidence.ts`, contracts); no nested-quantifier catastrophic backtracking; verified `< 50 ms` on pathological 1,000-char inputs in `security-audit.integration.test.ts`. |
| 8 | **JWT alg confusion** | Sessions / tokens | **Not vulnerable**: no JWTs used; sessions are 256-bit random opaque tokens stored SHA-256 hashed in PostgreSQL, and signed tokens use fixed HMAC-SHA256 (`createHmac('sha256', ...)`). |
| 9 | **Request smuggling** | Next.js → NestJS proxy | **Protected**: `apps/web/app/api/[...path]/route.ts` uses an explicit request header allowlist (never forwards `Transfer-Encoding`, `Content-Length`, `Connection`, or `Host`) and sends exact buffered `Uint8Array` bytes. |
| 10 | **Cache poisoning** | HTTP & Redis cache | **Protected**: all API responses send `Cache-Control: no-store`; opt-in Redis cache is OFF by default and keys strictly on `sha256(req.originalUrl)` (never unkeyed headers) for public catalog routes only. |
| 11 | **Spoofed IP header** | Next.js proxy → NestJS | **FOUND & PATCHED**: stopped signing client-controllable `x-forwarded-for` / `x-real-ip` / `x-vercel-forwarded-for` outside Vercel in `apps/web/app/api-proxy-guards.ts`. |
| 12 | **Views bypass RLS / missing Supabase RLS** | Hosted Supabase PostgreSQL | **FOUND & PATCHED**: zero views exist, but all 28 `public` tables lacked `ENABLE ROW LEVEL SECURITY` for hosted Supabase. Added migration `db/migrations/1795478400000_enable_rls_lockdown.sql` enabling default-deny RLS on all 28 tables and revoking `public` schema privileges from `anon`/`authenticated` roles when present. |
| 13 | **`Math.random` tokens** | Crypto / IDs | **Not vulnerable**: `Math.random()` is used solely for DB retry backoff jitter (`apps/api/src/db.ts:104`). All sessions, CSRF tokens, nonces, IDs, and booking references use `node:crypto` (`randomBytes` / `randomUUID`). |
| 14 | **Timing attack** | Auth & digest checks | **HARDENED**: Argon2id dummy hash already equalizes unknown-user login timing; patched remaining `!==` digest checks in `concierge.ts` and `human-verification.ts` to use `timingSafeEqual`. |
| 15 | **Padding oracle** | Symmetric crypto | **N/A**: no symmetric CBC encryption (`createCipher*`/`createDecipher*`) used anywhere. |
| 16 | **Prototype pollution** | Cookies / JSON / DTOs | **HARDENED**: Zod `.strict()` rejects unexpected keys; patched `cookies(req)` in `apps/api/src/identity.ts` to use `Object.create(null)`. |
| 17 | **Template injection** | HTML / SQL rendering | **Not vulnerable**: no server template engine (EJS/Pug/Handlebars); only raw HTML template (`apps/web/app/verification-widget/route.ts`) embeds server-only `JSON.stringify(parent.origin)` and crypto `nonce` with strict CSP. |
| 18 | **XXE file read** | XML parsing | **N/A**: no XML parser in dependencies or source. |
| 19 | **WebSocket hijack** | Realtime transport | **N/A**: no WebSocket server (polling over same-origin HTTPS API). |
| 20 | **Unicode case-folding ("Spotify")** | Email normalization | **FOUND & PATCHED**: `loginInput.email` previously ran `.toLowerCase()` before `.email()`, allowing non-ASCII characters like Kelvin sign `K` (`U+212A`) to fold into ASCII `k`. Added ASCII printable regex `/^[\x21-\x7e]+$/` before `.toLowerCase()` in `packages/contracts/src/index.ts`. |

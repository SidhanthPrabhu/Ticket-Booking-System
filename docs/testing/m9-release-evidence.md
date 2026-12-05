# M9 Hosted Release Evidence & Limitations

Date: 2026-12-05. Status: **Done — M9 zero-spend hosted release (Option A) verified live.**

Architecture decision: [ADR-010: Zero-Spend Hosted Release Topology](../adr/010-hosted-release-topology.md) · Runbook: [M9 Hosted Release Plan](../m9-hosted-rollout.md).

## Deployed Topology & Public Endpoints

- **Deployed commit (live):** `8522b31` (plus defensive trailing-slash normalization in `apps/web/app/policies/[revision]/[chunk]/page.tsx`)
- **Primary App Origin (`APP_ORIGIN`):** `https://ticketflow-demo-flame.vercel.app` (Vercel Hobby, Next.js 16)
- **Dedicated Widget Origin (`TURNSTILE_WIDGET_ORIGIN`):** `https://ticketflow-widget-flame.vercel.app` (Vercel Hobby, strict CSP sandbox serving only `/verification-widget`)
- **Backend API & Co-Located Worker:** `https://ticket-booking-system-772o.onrender.com` (Render Free Docker Web Service, `EMBEDDED_WORKER=true`, `PG_POOL_MAX=8`)
- **Authoritative Database:** Supabase Free PostgreSQL via Supavisor Session Pooler (`:5432`, IPv4, TLS)
- **Bot Protection:** Cloudflare Turnstile Free (Managed Mode) authorized exclusively for `ticketflow-widget-flame.vercel.app`

## Executed Verification Evidence

### 1. Automated Live HTTPS Smoke & Security Boundary Check (`smoke-check.mjs`)
Executed against the three live production URLs (`exit code 0`, `7/7` passed):

| Check | Result | Observed Live Evidence |
| --- | --- | --- |
| `app_shell_security_headers` | **Pass** | HTTP `200`, `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy: strict-origin-when-cross-origin` |
| `api_ready_via_app_proxy` | **Pass** | HTTP `200` on `APP_ORIGIN/api/v1/health/ready` (Vercel signed proxy → Render → Supabase) |
| `csrf_secure_cookies` | **Pass** | HTTP `200`, `2` cookies (`HttpOnly; Secure; SameSite=Lax`), `demo_mode: true`, `environment_label: "LIVE DEMO"` |
| `published_catalog_available` | **Pass** | HTTP `200`, `3` seeded published events |
| `widget_origin_csp_sandbox` | **Pass** | HTTP `200` on `TURNSTILE_WIDGET_ORIGIN/verification-widget` with `sandbox allow-scripts allow-same-origin` and `frame-ancestors https://ticketflow-demo-flame.vercel.app` |
| `cross_host_isolation_404` | **Pass** | `APP_ORIGIN/verification-widget → 404`, `TURNSTILE_WIDGET_ORIGIN/ → 404`, `TURNSTILE_WIDGET_ORIGIN/api/v1/events → 404` |
| `direct_api_rejects_foreign_origin` | **Pass** | Direct Render `/api/v1/health/ready → 200`; `POST /api/v1/auth/login` with foreign `Origin` and spoofed `x-ticketflow-client-ip` rejected with HTTP `403` |

### 2. Live Human Browser & Hosted Database Checks
- **1-Click Demo Buyer & Manual Checkout Settlement:** Signed in via `PUBLIC_DEMO_MODE=true` Demo Buyer button, reserved seats on the arc seat map, submitted international contact phone, and confirmed simulated payment; embedded Render worker settled booking to **`CONFIRMED`**.
- **Live Cloudflare Turnstile + Concierge Hold:** Exercised **Find tickets → Find available tickets → Review hold → Confirm hold** on `https://ticketflow-demo-flame.vercel.app`. Cloudflare Turnstile Managed Mode loaded from `https://ticketflow-widget-flame.vercel.app/verification-widget`, verified cleanly, exchanged server-side via Siteverify, consumed the single-use proof in PostgreSQL, and created the concierge hold.
- **Policy Help & Immutable Source Provenance:** Asked *"How long does a hold last?"* in Policy help (`1 extractive` response with cited `hold-deadline`, revision `1`), and verified `https://ticketflow-demo-flame.vercel.app/policies/ticketflow-v1/hold-deadline.r1.rule` returns **`200 OK — Hold duration and expiry`**.
- **Admin Operations Telemetry:** Verified live sanitized Admin Operations view (`286` HTTP responses, `278` 2xx, `0` 429, `0` 5xx, `8` budget admissions, `catalog: edge`, `1` extractive policy answer, `4` DB pool connections / `4` idle / `0` waiting, `0` overdue holds / pending events / compensations / quarantined events — zero PII, IPs, emails, or tokens exposed).
- **Hosted Database Reconciliation:** Executed `npm run db:reconcile` against live Supabase PostgreSQL (`consistent: true, violations: []`).

### 3. Local Pre-Release Verification Baseline
- `npm ci`, `npm run lint`, `npm run typecheck`, `npm run format:check`, `npm run forecast:evaluate -- --check`, `npm run build`, and multi-stage `docker build -t ticketflow:local .` all passed.
- Full PostgreSQL integration & concurrency suite passed (`208/208` tests across `11/11` suites, including 3 Option A adapter tests for HMAC proxy-IP signing, managed PostgreSQL TLS/pool bounds, and shared recovery loop) with clean disposable-DB reconciliation.

## Explicit Limitations & Operational Boundaries

1. **Render Free Cold Starts:** After 15 minutes of inactivity, Render spins down the free web container; the first request after idle takes ~45–60 seconds to wake (`apps/web/app/api/[...path]/route.ts` uses a 55-second upstream timeout and returns a retryable `503` banner if still booting). Holds still expire strictly by PostgreSQL `clock_timestamp()` regardless of worker sleep.
2. **Render Card Verification Hold:** Render Free compute bills \$0.00/month, but Render's anti-abuse checks may place a temporary \$1.00 USD (~₹93 INR) card-verification authorization hold that reverses automatically via the bank (documented in [H-033](../hurdles.md#h-033-render-free-card-verification-hold-and-fail-closed-turnstile-origin-validation)).
3. **Supabase Free Inactivity Pause:** Supabase pauses free projects after 7 consecutive days of zero database traffic (manually resumable without data loss).
4. **Vercel Hobby Terms & Edge Rate Limiting:** Vercel Hobby is strictly for personal/portfolio demonstration. `CATALOG_BUDGET_MODE=edge` delegates volumetric GET protection to Vercel's platform edge rather than a custom per-route WAF rule.
5. **Product Boundaries Preserved:** Simulated payments only (no real charges); seeded demo accounts only (no public signup/OTP); Redis remains off by default (per M5); buyer Policy Help remains extractive-only (`POLICY_SYNTHESIS=off`, M6 synthesis deferred); M8 forecasts use declared fictional cohorts.

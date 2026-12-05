# ADR-010: M9 Zero-Spend Hosted Release Topology (Vercel + Render + Supabase)

Date: 2026-12-05. Status: **Accepted — Option A selected for M9 hosted demo; local Docker Compose remains the default local architecture**. Supersedes earlier unverified Oracle Cloud staging notes.

## Context

TicketFlow's M9 milestone requires a reproducible release, live hosted demo, CI/CD verification, operational runbook, and completion of the [M7/M9 production rollout gate](../bot-protection-plan.md#m9-production-rollout-gate) under the project's **zero-spending constraint** (no billing enablement, no credit-card-mandatory paid tiers).

Codebase runtime requirements:
1. **Next.js 16 frontend (`apps/web`)** serving the buyer/admin UI, same-origin `/api/v1/*` proxy, and the cross-origin CSP-sandboxed `/verification-widget` route.
2. **NestJS 11 API (`apps/api`)** using native `argon2`, `pg.Pool` transactions with strict row-lock ordering, `clock_timestamp()` deadlines, opaque HttpOnly `SameSite=Lax; Secure` sessions, and PostgreSQL request budgets.
3. **Continuous Recovery Worker (`apps/api/src/worker.ts`)** ticking every second to settle simulated payments (`CHECKOUT_PENDING` → `CONFIRMED`/`FAILED`), expire timed-out holds, process `payment_events`, complete late-success compensations, and prune expired abuse-control rows.
4. **Authoritative PostgreSQL** storing all 20+ booking, identity, policy, and abuse-control tables.
5. **Two distinct HTTPS origins** for production Cloudflare Turnstile (`APP_ORIGIN` ≠ `TURNSTILE_WIDGET_ORIGIN`).

### Rejected Alternatives
- **Firebase (App Hosting + Cloud SQL):** Rejected because Firebase App Hosting strictly requires the Blaze (pay-as-you-go) billing plan and Cloud SQL for PostgreSQL has no always-free tier.
- **All-on-Vercel (Next.js + NestJS serverless + Vercel Cron):** Rejected because Vercel Hobby Cron Jobs run at most once per day (breaking 1-second checkout settlement and hold recovery), serverless cold starts disrupt `pg.Pool` and in-memory telemetry/concurrency guards, and NestJS + native `argon2` is poorly suited to short-lived functions.
- **Neon Free PostgreSQL with 24/7 1-second worker polling:** Rejected because continuous 1-second polling prevents Neon's 5-minute scale-to-zero and exhausts its 100 CU-hour/month free allowance mid-month.

## Decision

Adopt **Option A (Zero-Spend, No-Card Hybrid Topology)** using free platform hostnames:

1. **Frontend & Widget Origin — Vercel Hobby (\$0, no card):**
   - Hosts `apps/web` from the monorepo with automatic HTTPS and GitHub deploys.
   - Serves two distinct free `*.vercel.app` HTTPS hostnames (attached to the same project or paired projects):
     - `APP_ORIGIN`: primary buyer/admin UI + same-origin `/api/*` proxy.
     - `TURNSTILE_WIDGET_ORIGIN`: dedicated widget hostname serving **only** `/verification-widget` (all other paths return `404` via `apps/web/proxy.ts`).
2. **API & Co-Located Recovery Worker — Render Free Web Service (\$0, no card):**
   - Deploys the existing slim multi-stage [Dockerfile](../../Dockerfile) (`750` free instance hours/month).
   - Enables an **opt-in** `EMBEDDED_WORKER=true` startup flag (default `false`, leaving local Docker Compose's separate `worker` container unchanged) so the same `Recovery.tick()` and 60-second cleanup loop runs inside the single free web container without requiring a paid background-worker service.
3. **Database — Supabase Free PostgreSQL (\$0, no card):**
   - Connects via Supabase's **Supavisor Session Pooler** (IPv4-compatible, port `5432`, `sslmode=require`) so Render's IPv4 outbound network reaches Postgres reliably while preserving `SET LOCAL`, transactions, `clock_timestamp()`, and `node-pg-migrate`.
   - Sets `PG_POOL_MAX=8` on Render (default remains `12` locally) to stay safely under Supabase Free's session-pooler connection cap.
4. **Bot Protection — Cloudflare Turnstile Free (\$0, no card):**
   - `REQUEST_BUDGETS=postgres`, `CATALOG_BUDGET_MODE=edge`, `HUMAN_VERIFICATION=turnstile`, `CONCIERGE_HOLDS=on`.
   - Authorizes the exact hosted `TURNSTILE_WIDGET_ORIGIN` hostname in Cloudflare Turnstile.
5. **Spoof-Proof Proxy IP Attribution:**
   - Because Vercel outbound proxy requests originate from dynamic cloud IPs rather than one static IP, `/api/[...path]` is handled by a Next.js Route Handler (`apps/web/app/api/[...path]/route.ts`) that:
     - Strips caller-supplied internal proxy headers.
     - Reads the verified edge client IP (`x-vercel-forwarded-for` → `x-real-ip` → `x-forwarded-for`).
     - Signs `proxy-client-ip:v1:<ip>:<timestamp_ms>` with `HMAC-SHA256` using a shared server-only `TRUSTED_PROXY_SECRET` (≥ 32 chars) and sends `x-ticketflow-client-ip`, `x-ticketflow-proxy-ts`, and `x-ticketflow-proxy-sig` to NestJS.
     - Preserves multiple `Set-Cookie` headers faithfully via `headers.getSetCookie()`.
   - `RequestBudgets.clientSource()` accepts the forwarded client IP only if either (a) the direct TCP peer matches static `TRUSTED_PROXY_IPS` (existing behavior), or (b) `TRUSTED_PROXY_SECRET` is configured and the HMAC signature + ±60-second timestamp window verify cleanly in constant time. Direct spoofed calls to `*.onrender.com` without the secret cannot forge client IPs.

## Public Demo Policy & Invariants Preserved

- **Booking & Security Invariants:** All accepted ADRs (ADR-001 through ADR-009) remain intact. PostgreSQL remains authoritative; Redis stays off by default; `POLICY_SYNTHESIS` stays `off` by default (extractive cited M6 policy help); simulated payments remain clearly badged (`LIVE DEMO`).
- **Demo Access:** `PUBLIC_DEMO_MODE=true` enables the server-side 1-click Demo Buyer (`buyer@example.test`) button without exposing any password in client bundles. `admin@example.test` remains strictly password-protected with strong hosted-only credentials stored in Render secrets.
- **Demo Data Hygiene:** Provided an explicit, guarded hosted-demo reset script (`scripts/release/reset-demo.mjs`) that requires `--confirm-hosted-reset` and refuses to run against local `ticketflow` / `ticketflow_test` defaults unless explicitly targeted.

## Known Trade-Offs & Limitations (Documented Explicitly)

1. **Render Free Cold Starts:** After 15 minutes of inactivity, Render spins down the free web service; the first request after idle takes ~45–60 seconds to wake. Holds still expire strictly by PostgreSQL `clock_timestamp()` regardless of worker sleep, and recovery settles pending work immediately upon wake.
2. **Supabase Free Inactivity Pause:** Supabase pauses free projects after 7 consecutive days of zero database activity (manually resumable in the Supabase dashboard without data loss).
3. **Vercel Hobby Non-Commercial Terms:** Suitable strictly for personal/portfolio demonstration, not commercial ticket sales.
4. **Edge GET Rate Limiting:** `CATALOG_BUDGET_MODE=edge` avoids per-GET PostgreSQL write amplification; on free Vercel Hobby without a custom WAF/Cloudflare proxy, broad volumetric DDoS protection relies on Vercel's built-in platform edge mitigation rather than a custom per-route WAF rule.

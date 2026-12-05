# M9 Hosted Release Plan & Runbook (Option A — Zero-Spend)

Updated: 2026-12-05. Status: **Done — Option A live hosted demo deployed and verified ([release evidence](testing/m9-release-evidence.md)).**

Architecture decision: [ADR-010: Zero-Spend Hosted Release Topology](adr/010-hosted-release-topology.md).

## Target Architecture (Option A — \$0, No Credit Card, Free Hostnames)

```mermaid
flowchart LR
    User["Browser"]
    VercelApp["Vercel Hobby\nAPP_ORIGIN\nhttps://ticketflow-*.vercel.app\n(UI + Signed /api/* Proxy)"]
    VercelWidget["Vercel Hobby\nTURNSTILE_WIDGET_ORIGIN\nhttps://ticketflow-widget-*.vercel.app\n(ONLY /verification-widget · Strict CSP)"]
    RenderAPI["Render Free Web Service\nDocker: NestJS API +\nEMBEDDED_WORKER=true\n(Recovery + Cleanup Loop)"]
    SupabasePG[("Supabase Free PostgreSQL\nSupavisor Session Pooler\nIPv4 :5432 · TLS")]
    Turnstile["Cloudflare Turnstile Free\nSiteverify HTTPS"]

    User -- "HTTPS + Cookies + CSRF" --> VercelApp
    User -. "Sandboxed iframe + postMessage" .- VercelWidget
    VercelApp -- "/api/v1/* + HMAC-Signed Client IP" --> RenderAPI
    RenderAPI -- "pg.Pool (max=8) + TLS" --> SupabasePG
    RenderAPI -- "Token Verification" --> Turnstile
```

## Phased Execution Plan

| Phase | Scope | Exit Gate |
| --- | --- | --- |
| **Phase 1: Scope & Architecture Lock** | Record [ADR-010](adr/010-hosted-release-topology.md), update decision register, implementation plan, and M9 learning guide. Lock public demo policy (`PUBLIC_DEMO_MODE=true`, Redis off, M6 extractive-only, simulated payments). | Docs committed locally and consistent with ADR-001–009. |
| **Phase 2: Option A Adapters** | (1) Next.js signed `/api/[...path]` proxy route + widget-host isolation (`apps/web/proxy.ts`); (2) `RequestBudgets.clientSource()` HMAC signature verification; (3) opt-in `EMBEDDED_WORKER=true` loop sharing `apps/api/src/worker-loop.ts`; (4) `DATABASE_SSL` + `PG_POOL_MAX` + `PG_CONNECT_TIMEOUT_MS` support in `Database`; (5) `render.yaml` Blueprint & `vercel.json` config; (6) unit/integration tests. | All existing tests + new proxy/worker/DB tests pass; local `compose.yaml` behavior unchanged. |
| **Phase 3: CI & Release Tooling** | Add Docker production image build check to `.github/workflows/ci.yml`; add `scripts/release/smoke-check.mjs` (live HTTPS smoke & security verifier) and `scripts/release/reset-demo.mjs` (explicitly guarded demo-reset utility). | Clean lint, typecheck, format, audit, Jest suite, `db:reconcile`, and Docker build. |
| **Phase 4: Provision & Deploy** | Provision Supabase Free (Session Pooler), Render Free Docker Web Service, Vercel Hobby (`APP_ORIGIN` + distinct `TURNSTILE_WIDGET_ORIGIN`), and Cloudflare Turnstile Free widget. Run `db:migrate`, `db:seed`, `policies:publish`, `db:reconcile`. | `/api/v1/health/ready` returns `200`, UI loads over HTTPS, demo buyer booking settles via embedded worker. |
| **Phase 5: M7/M9 Production Rollout Gate** | Execute all checks in [bot-protection-plan.md](bot-protection-plan.md#m9-production-rollout-gate): spoofed IP rejection, shared-network sign-in/hold test, edge catalog boundary, live Turnstile on hosted origins (including keyboard + screen-reader + failure recovery), provider-outage degradation check, and sanitized telemetry review. | `smoke-check.mjs` passes on live URLs; live Turnstile + accessibility + outage evidence recorded. |
| **Phase 6: Closeout & Release Tag** | Publish `docs/testing/m9-release-evidence.md` with exact commit SHA, live measurements, and honest limitations; update `README.md` with live demo link; finalize plan/decisions/hurdles/journal/learning guide; tag release once authorized. | All M9 criteria verified and documented; zero secrets leaked. |

---

## Phase 4 Provisioning Checklist (Copy-Paste Setup Guide)

### Step 1 — Supabase Free (PostgreSQL)
1. Create a free Supabase project (no credit card required). Pick a region close to your Render region (e.g., `us-east-1` / Oregon / Frankfurt / Singapore).
2. Open **Project Settings → Database → Connection string → Session pooler** (IPv4 compatible, port `5432`, user format `postgres.<PROJECT_REF>`).
3. Append `?sslmode=require` to construct `DATABASE_URL`:
   ```text
   postgresql://postgres.<PROJECT_REF>:<DB_PASSWORD>@aws-0-<region>.pooler.supabase.com:5432/postgres?sslmode=require
   ```
4. Initialize schema, seed demo catalog, publish policy collection, and reconcile from a local Docker shell (passing `DATABASE_URL` and strong hosted passwords via environment—never commit them):
   ```bash
   docker run --rm --env-file .env.hosted ticketflow:local sh -ec \
     'npm run db:migrate && npm run db:seed && npm run policies:publish && npm run db:reconcile'
   ```

### Step 2 — Cloudflare Turnstile Free
1. Create a dedicated **Turnstile Free** widget in Cloudflare Dashboard (Widget Mode: *Managed*).
2. Under **Hostname Management**, authorize **only** your dedicated widget hostname (e.g., `ticketflow-widget-<name>.vercel.app`), **not** `APP_ORIGIN`.
3. Copy the live `TURNSTILE_SITE_KEY` and `TURNSTILE_SECRET_KEY` (never use Cloudflare `1x0000...` dummy keys in production—startup fails closed on dummy keys).

### Step 3 — Render Free Web Service (API + Co-Located Worker)
Deploy from GitHub using [render.yaml](../render.yaml) (Docker runtime, Free plan, auto-healthcheck `/api/v1/health/ready`). Set these secret/environment values in the Render Dashboard:

| Variable | Value |
| --- | --- |
| `NODE_ENV` | `production` |
| `PORT` | `3001` *(or Render's injected `$PORT`)* |
| `DATABASE_URL` | Supabase **Session Pooler** URI (`:5432/postgres?sslmode=require`) |
| `DATABASE_SSL` | `no-verify` *(or `verify-full` with `DATABASE_SSL_CA` if supplying Supabase's CA cert)* |
| `PG_POOL_MAX` | `8` |
| `PG_CONNECT_TIMEOUT_MS` | `5000` |
| `EMBEDDED_WORKER` | `true` |
| `APP_ORIGIN` | `https://<app-name>.vercel.app` |
| `TURNSTILE_WIDGET_ORIGIN` | `https://<widget-name>.vercel.app` |
| `COOKIE_SECURE` | `true` |
| `CSRF_SECRET` | Fresh random ≥ 32-char secret |
| `TRUSTED_PROXY_SECRET` | Fresh random ≥ 32-char secret (identical on Vercel & Render) |
| `SEED_BUYER_PASSWORD` | Fresh strong demo-buyer password (≥ 12 chars) |
| `SEED_ADMIN_PASSWORD` | Fresh strong private admin password (≥ 16 chars) |
| `SIMULATOR_SCENARIO` | `success` |
| `REQUEST_BUDGETS` | `postgres` |
| `CATALOG_BUDGET_MODE` | `edge` |
| `HUMAN_VERIFICATION` | `turnstile` |
| `TURNSTILE_SITE_KEY` | Live Cloudflare site key |
| `TURNSTILE_SECRET_KEY` | Live Cloudflare secret key |
| `CONCIERGE_HOLDS` | `on` |
| `PUBLIC_DEMO_MODE` | `true` |
| `DEMO_ENVIRONMENT_LABEL` | `LIVE DEMO` |
| `STRUCTURED_LOGS` | `true` |
| `POLICY_SYNTHESIS` | `off` |

### Step 4 — Vercel Hobby (Frontend + Distinct Widget Hostname)
1. Import the GitHub repository into Vercel with **Root Directory** = `apps/web` (uses [apps/web/vercel.json](../apps/web/vercel.json)).
2. Under **Project Settings → Domains**, attach **two distinct free `.vercel.app` hostnames** (e.g., `<app-name>.vercel.app` and `<widget-name>.vercel.app`), or deploy a second Vercel project pointing to the same repo for the widget hostname.
3. Configure **Server Environment Variables** on Vercel (never prefix secrets with `NEXT_PUBLIC_`):

| Variable | Value |
| --- | --- |
| `API_INTERNAL_URL` | `https://<your-service>.onrender.com` |
| `APP_ORIGIN` | `https://<app-name>.vercel.app` |
| `TURNSTILE_WIDGET_ORIGIN` | `https://<widget-name>.vercel.app` |
| `TRUSTED_PROXY_SECRET` | Same ≥ 32-char secret set on Render |

---

## Production Operational Guardrails & Alert Thresholds

Review aggregate sanitized metrics via `GET /api/v1/admin/operations` (contains **zero** IPs, emails, tokens, or request bodies) and Render/Vercel logs:

| Signal | Source | Alert / Investigation Threshold | Operator Action |
| --- | --- | --- | --- |
| HTTP `5xx` rate | `telemetry.http.status_5xx` & Render logs | `> 1%` of requests or `≥ 5` in 5 min | Inspect Render logs & Supabase connection count; verify `db:reconcile`. |
| Rate-limit `429` spikes | `telemetry.http.status_429` & `budgets.throttled` | Sustained `> 20%` of login/hold admissions | Distinguish abuse burst vs. shared-NAT false positive; review proxy signature headers. |
| Turnstile provider errors | `telemetry.verification.provider_errors` | `≥ 3` consecutive or `> 10%` of exchanges | Confirm Cloudflare status; verify browsing & existing booking recovery remain healthy. |
| Recovery backlog | `GET /api/v1/admin/operations` (`pending_events`, `overdue_holds`, `required_compensations`) | Any item older than `2 min` while Render is awake | Check embedded worker logs on Render; restart service if stuck; run `db:reconcile`. |
| Database pool saturation | `telemetry.db_pool.waiting` | `waiting > 0` persistently | Check Supabase Session Pooler usage and long-running queries; keep `PG_POOL_MAX=8`. |
| Cold-start latency | Render service logs | Wake-up exceeding `60s` | Expected ~45–60s after 15 min idle on Free tier; retry smoke check once warm. |

- **Owner:** Repository maintainer (single-operator portfolio deployment).
- **Retention:** Aggregate counters reset on container restart; Render Free retains recent structured stdout logs (no PII/tokens logged); PostgreSQL operational rows (`request_budget_windows`, `consumed_verification_proofs`, `turnstile_token_reservations`, `consumed_concierge_approvals`) are pruned automatically every 60 seconds by the worker loop.
- **Rollback Procedure:** Roll back to the previous Git deployment in Vercel and Render dashboards (both support 1-click redeploy of prior immutable builds). Forward-only PostgreSQL migrations preserve existing data; never drop the hosted database during rollback.

---

## Post-Deploy Verification & Demo Reset Commands

```bash
# Run live HTTPS smoke & security boundary verification
node scripts/release/smoke-check.mjs \
  --app-origin https://<app-name>.vercel.app \
  --widget-origin https://<widget-name>.vercel.app \
  --api-origin https://<your-service>.onrender.com

# Verify database consistency (read-only REPEATABLE READ snapshot)
DATABASE_URL="<hosted-session-pooler-url>" DATABASE_SSL=no-verify npm run db:reconcile

# Safely replenish demo catalog / clear stale demo bookings on hosted demo DB only
DATABASE_URL="<hosted-session-pooler-url>" DATABASE_SSL=no-verify \
  node scripts/release/reset-demo.mjs --confirm-hosted-reset
```

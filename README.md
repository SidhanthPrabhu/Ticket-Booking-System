# TicketFlow

[![CI](https://github.com/SidhanthPrabhu/Ticket-Booking-System/actions/workflows/ci.yml/badge.svg)](https://github.com/SidhanthPrabhu/Ticket-Booking-System/actions/workflows/ci.yml)
[![Live Demo](https://img.shields.io/badge/Live%20Demo-Vercel%20%2B%20Render%20%2B%20Supabase-0f766e)](https://ticketflow-demo-flame.vercel.app)

**A PostgreSQL-authoritative event ticketing platform engineered for transactional correctness, deterministic concurrency/crash recovery, measured scaling, abuse defense, and grounded policy retrieval.**

> **Live Portfolio Demo:** **[https://ticketflow-demo-flame.vercel.app](https://ticketflow-demo-flame.vercel.app)** — Click **Sign in → Demo Buyer** for 1-click access (simulated payments only, no real charges). Hosted on a zero-spend free tier (Vercel Hobby + Render Free + Supabase Free + Cloudflare Turnstile Free); the first request after 15 minutes of inactivity may take ~45–60s to wake the Render API container. [Hosted Release Verification](docs/testing/m9-release-evidence.md)

TicketFlow models real-world ticket booking invariants end-to-end: atomic numbered-seat & standing holds, database-authoritative 10-minute deadlines, one-attempt idempotent checkout, asynchronous settlement with late-success compensation, multi-instance load & Redis benchmarking, cross-origin sandboxed Cloudflare Turnstile verification, versioned cited policy Q&A, and a 7-day sales forecasting workbench.

---

## Engineering Highlights (Verified Evidence)

| Area | What Was Built & Proven | Evidence |
| --- | --- | --- |
| **Concurrency & Crash Recovery** | Strict PostgreSQL row-lock hierarchy, DB-clock deadlines (`clock_timestamp()`), idempotent replay, durable payment inbox & late-success compensation verified across **71 multi-process concurrency/SIGKILL crash tests** (`pg_blocking_pids()` lock barriers) + a single-snapshot `REPEATABLE READ` recursive SQL reconciler. | [Concurrency & Recovery](docs/testing/m3-concurrency-and-recovery.md) · [Failure Matrix](docs/testing/concurrency-and-failure-matrix.md) |
| **Load Profiling & SQL Tuning** | Automated HTTP load/recovery harness executing **413,498 measured responses** (**116,532** single-instance + **296,966** multi-instance trials, **0 system errors**). Fixed a correlated-CTE reconciliation bottleneck (**5,460 ms → 110 ms**), resolved FK `KEY SHARE` vs. `FOR UPDATE` buyer-lock contention via `FOR NO KEY UPDATE`, and cut 11,544-seat availability queries from **1.968 ms → 0.151 ms (13× faster, 180 → 6 buffer hits)** via a covering `Index Only Scan`. | [Load Baseline](docs/testing/m4-performance-baseline.md) · [Multi-Instance & Redis](docs/testing/m5-multi-instance-and-redis.md) · [Index Benchmark](docs/testing/seat-availability-index-benchmark.md) |
| **Empirical Redis Decision** | Benchmarked opt-in Redis catalog caching and shared Lua rate limiting across dual API instances; **empirically kept Redis off by default** after measuring no repeatable read gain (260.0 vs. 282.1 req/s) and documenting 38/600 fail-open bursts. | [Multi-Instance & Redis Report](docs/testing/m5-multi-instance-and-redis.md) |
| **Security & Bot Defense** | Argon2id auth with timing equalization, opaque DB sessions, single-query session/CSRF + `Origin` validation, default-deny PostgreSQL RLS across all 28 tables, spoof-proof HMAC proxy IP attribution, streaming BFF body bounds, dynamic CSP/HSTS, PostgreSQL request budgets, and a cross-origin CSP-sandboxed Turnstile iframe with atomic single-use proof consumption. | [Security Hardening](docs/testing/security-hardening.md) · [Bot-Protection Plan](docs/bot-protection-plan.md) · [Local Verification Report](docs/testing/m7-local-completion.md) |
| **Grounded Policy Q&A** | Immutable, SHA-256 hash-verified PostgreSQL policy collections with scoped `tsvector` search, conservative topic filtering, exact citations/abstention (120-case replay), and an opt-in guarded Gemini synthesis path with deterministic fallback to verified source extracts. | [Policy Retrieval Evidence](docs/testing/m6-completion-evidence.md) · [Gemini V8 Evaluation](docs/testing/m6-gemini-v8-evaluation.md) |
| **Sales Forecasting** | Chronological, event-disjoint 7-day confirmed-sales benchmark (204 events, 5,712 daily observations) reducing held-out MAE from **3.85 → 3.02 tickets (-21.6%)** while exposing regime-shift limitations under stress; served via an Admin API with 5-NN uncertainty intervals and an interactive what-if simulator. | [Forecasting Benchmark](docs/testing/m8-forecasting.md) |

---

## Product Showcase

### Buyer Arc Seat Map & Atomic Selection
Interactive curved-arc seating layout with live tier availability, keyboard navigation, and 6-ticket cumulative enforcement:

![Buyer Arc Seat Map](docs/assets/seat-map.png)

### Admin Event Studio & Operations Desk
Organizer workspace for creating movies, stand-up shows, and concerts, configuring sponsored spotlights, managing venues, inspecting immutable booking contact snapshots, and monitoring recovery & runtime telemetry:

![Admin Event Studio](docs/assets/admin-studio.png)

### Admin Sales Forecasting Workbench
Chronological 7-day sales forecasting evaluation (204 synthetic events, 5,712 daily observations) with SVG MAE comparison, 5-nearest-neighbor uncertainty ranges, and an interactive what-if simulator:

![Admin Forecasts Workbench](docs/assets/admin-forecasts.png)

---

## System Architecture

```mermaid
flowchart LR
    Browser["Next.js 16 App Router UI\n(Seat Map · Event Studio · Concierge · Forecasts)"]
    Widget["Sandboxed Verification Frame\n(Distinct Hostname · Strict CSP)"]
    API["NestJS 11 Modular Monolith\n(Identity · Catalog · Booking · Policy · Forecast)"]
    Worker["Shared-Code Recovery Worker\n(Expiry · Delivery · Inbox · Compensation)"]
    PG[("PostgreSQL 18\nAuthoritative Inventory,\nDeadlines, Sessions & Audit")]
    Redis[("Redis 7\n(Opt-in M5 Benchmark Only,\nOff by Default)")]

    Browser -- "Same-origin /api/v1/*\n(Cookies + CSRF + Idempotency-Key)" --> API
    Browser -. "Origin-checked postMessage" .- Widget
    API -- "Parameterized pg SQL\nStrict Lock Order" --> PG
    Worker -- "Shared Booking/Recovery Services" --> PG
    API -. "Opt-in Cache/Limiter" .-> Redis
```

### PostgreSQL Lock Ordering & State Invariants

Every reservation, checkout, release, expiry, and payment-event transaction acquires locks in one fixed order to prevent deadlocks while allowing concurrent foreign-key checks (`FOR NO KEY UPDATE` on `users` avoids blocking concurrent idempotency/session `INSERT`s):

```mermaid
flowchart LR
    I["1. idempotency_records\n(FOR UPDATE)"] --> U["2. users\n(FOR NO KEY UPDATE)"]
    U --> P["3. inventory_pools\n(FOR UPDATE)"]
    P --> H["4. holds\n(FOR UPDATE)"]
    H --> S["5. performance_seats\n(ORDER BY id FOR UPDATE)"]
    S --> Pay["6. payment_attempts\n& bookings (FOR UPDATE)"]
```

- **Strict DB-Time Expiry:** Validity is checked against PostgreSQL `clock_timestamp()` *after* lock acquisition. Page refreshes, verification, and worker delays never extend a hold.
- **Immutable Snapshots:** Published layouts, prices, venue snapshots, and checkout contact snapshots (`BEFORE INSERT` phone enforcement preserving historical null recovery) remain immutable.
- **Independent Outcomes:** Booking, payment attempt, and late-success compensation states stay distinct; late payments after expiry trigger durable compensation without reclaiming resold seats.

---

## Tech Stack

- **Frontend:** Next.js 16 (App Router), React 19, TypeScript, accessible native `<dialog>` flows, responsive SVG/HTML arc seat maps
- **Backend & Worker:** NestJS 11 modular monolith, direct parameterized SQL via `node-postgres` (`pg`), Zod v4 validation, Argon2id
- **Database:** PostgreSQL 18, forward SQL migrations (`node-pg-migrate`), recursive `REPEATABLE READ` reconciliation checker
- **Testing & Quality:** Jest 30 (multi-process integration & concurrency harness), Playwright (Chromium E2E), ESLint 10, Prettier, GitHub Actions CI, slim multi-stage Docker builds

---

## Quick Start (Local Docker)

Requires Docker Compose v2. A local Node.js installation is optional.

```bash
# 1. Generate a private, ignored .env with random local passwords & secrets
docker run --rm --user "$(id -u):$(id -g)" -v "$PWD:/app" -w /app \
  node:24-bookworm-slim node scripts/init-env.mjs

# 2. Build the slim multi-stage image and start PostgreSQL, migrations, seed, policies, API, worker & web
docker compose up --build -d
```

Open **http://localhost:3000**.

- **Seeded accounts:** `buyer@example.test`, `buyer2@example.test`, and `admin@example.test`. Local passwords live in your generated `.env` (`SEED_BUYER_PASSWORD` / `SEED_ADMIN_PASSWORD`).
- **One-click demo buyer (optional):** Set `PUBLIC_DEMO_MODE=true` in `.env` to enable a server-side 1-click Demo Buyer button on the sign-in dialog (no passwords in browser bundles; admin stays password-protected).
- **Try the full flow:**
  1. **Buyer:** Open an event → pick numbered seats on the arc map or standing quantity → **Reserve tickets** → enter an international phone number → **Confirm contact & simulate payment** → reload the booking page to observe independent booking/payment settlement.
  2. **Guided Search & Policy Help:** Open **Find tickets** to filter by city/event/seating/budget (with direct seat-map handoff or verified concierge holds), and **Policy help** for versioned, cited policy answers & safe abstentions.
  3. **Admin:** Sign in as `admin@example.test` → **Manage events** to use **Event studio** (arc-layout builder + publishing), **Venues**, **Booking desk** (contact snapshots), **Forecasts** (cohort evaluation + interactive 7-day what-if simulator), and **Operations** (recovery backlog + runtime telemetry).

---

## Verification & Testing

All tests target isolated disposable tmpfs PostgreSQL databases (`ticketflow_test` / `ticketflow_m3_browser`) and never touch the demo volume.

```bash
# Install locked dependencies into workspace node_modules
docker compose -f compose.tools.yaml run --rm tools npm ci

# Production dependency security audit (0 prod vulnerabilities)
docker compose -f compose.tools.yaml run --rm tools npm audit --omit=dev

# Lint, TypeScript checks, formatting, and byte-for-byte M8 forecast reproduction
docker compose -f compose.tools.yaml run --rm tools sh -ec \
  'npm run lint && npm run typecheck && npm run format:check && npm run forecast:evaluate -- --check'

# Full PostgreSQL integration, M3 multi-process concurrency/crash, policy, concierge & hardening suite
docker compose -f compose.test.yaml run --rm checks
docker compose -f compose.test.yaml run --rm --no-deps checks npm run db:reconcile
docker compose -f compose.test.yaml down

# Reconcile the running demo database (read-only REPEATABLE READ snapshot)
docker compose run --rm --no-deps api npm run db:reconcile
```

Performance & multi-instance Redis benchmark overlays live under [`infra/compose/`](infra/compose/):

```bash
bash scripts/perf/run-m4.sh && python3 scripts/perf/summarize-m4.py
```

---

## Project Structure

```text
apps/
  api/          NestJS modular API (controllers/, booking, recovery, identity, policy, forecast, telemetry) + worker
  web/          Next.js App Router frontend (seat map, dialogs, concierge, policy assistant, admin studio, forecasts)
packages/
  contracts/    Shared Zod schemas, API DTOs, and arc-layout generator
db/
  migrations/   Forward-only PostgreSQL 18 SQL migrations
  scripts/      Idempotent seed, hash-verified policy publisher, and recursive SQL reconciler
infra/compose/  Local Playwright E2E overlay (`compose.e2e.yaml`) and M4/M5 load-benchmark overlays
scripts/        Environment bootstrap, load harnesses, policy evaluation, forecasting model, and release checks
tests/          Jest integration/concurrency/security suites and Playwright Chromium E2E flows
docs/           Architecture, ADRs (001–010), database schema (28 tables), API contract, hurdles, and benchmark reports
```

---

## Architecture & Engineering Docs

- [Architecture](docs/architecture.md) · [Database Schema](docs/database-schema.md) · [Domain & State Machines](docs/domain-and-state-machines.md)
- [REST API Contract](docs/api-contract.md) · [Security & Identity Boundary](docs/security-and-identity.md) · [Security Hardening Summary](docs/testing/security-hardening.md)
- [Decision Register](docs/decisions.md) · [ADRs (001–010)](docs/adr) · [Hurdles & Root-Cause Log](docs/hurdles.md)
- [Bot-Protection & Rollout Plan](docs/bot-protection-plan.md) · [Hosted Rollout Runbook](docs/m9-hosted-rollout.md) · [Implementation Plan](docs/implementation-plan.md)

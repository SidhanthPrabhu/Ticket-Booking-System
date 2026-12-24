# TicketFlow

[![CI](https://github.com/SidhanthPrabhu/Ticket-Booking-System/actions/workflows/ci.yml/badge.svg)](https://github.com/SidhanthPrabhu/Ticket-Booking-System/actions/workflows/ci.yml)
[![Live Demo](https://img.shields.io/badge/Live%20Demo-Vercel%20%2B%20Render%20%2B%20Supabase-0f766e)](https://ticketflow-demo-flame.vercel.app)
[![PostgreSQL 18 + pgvector](https://img.shields.io/badge/PostgreSQL%2018-pgvector%20HNSW-336791)](docs/adr/011-hybrid-rag-pgvector-and-live-policy-indexing.md)
[![Stack](https://img.shields.io/badge/Stack-Next.js%2016%20%C2%B7%20NestJS%2011%20%C2%B7%20TypeScript-111827)](docs/adr/003-technology-stack.md)

**A PostgreSQL-authoritative event ticketing platform engineered for transactional correctness, deterministic concurrency and crash recovery, measured SQL scaling, defense-in-depth security, and `pgvector` Hybrid RAG policy retrieval.**

> **Try the Live Demo → [https://ticketflow-demo-flame.vercel.app](https://ticketflow-demo-flame.vercel.app)**
> Click **Sign in → Demo Buyer** for 1-click access (simulated payments only; no real charges). Hosted on a zero-spend stack (Vercel Hobby + Render Free + Supabase Free + Cloudflare Turnstile Free), kept warm via automated `/api/v1/health/live` checks with built-in frontend retry if the container restarts.

---

## Product Showcase

### Editorial Box-Office Discovery (Live TMDB & MusicBrainz Sync)
Clean editorial catalog with featured spotlight carousel, category filters (Movies, Stand-up, Concerts), live search, and automated artwork & schedule syncing from TMDB and MusicBrainz:

![TicketFlow Editorial Discovery](docs/assets/discovery.png)

### Interactive Curved-Arc Seat Map & Atomic Selection
Responsive curved-arc seating layout with live tier availability, keyboard navigation, strict 10-minute database-clock holds, and 6-ticket cumulative buyer enforcement:

![Buyer Arc Seat Map](docs/assets/seat-map.png)

### Hybrid RAG Policy Assistant (`pgvector` HNSW + `tsvector` RRF)
Live-catalog-indexed policy search across global platform rules, venues, and events—featuring a dynamic venue/event scope selector, single-query Reciprocal Rank Fusion, SHA-256 immutable citation links, score-gated abstention, and guarded Gemini Flash synthesis:

![Hybrid RAG Policy Assistant](docs/assets/policy-assistant.png)

<details>
<summary><strong>Admin Event Studio &amp; 7-Day Sales Forecasting Workbench</strong> (click to expand)</summary>

#### Admin Event Studio & Operations Desk
Organizer workspace for creating events, configuring sponsored spotlights, managing venues, inspecting immutable booking contact snapshots, and monitoring recovery & runtime telemetry:

![Admin Event Studio](docs/assets/admin-studio.png)

#### Admin Sales Forecasting Workbench
Chronological 7-day sales forecasting evaluation (204 events, 5,712 daily observations) with SVG MAE comparison, 5-nearest-neighbor uncertainty intervals, and an interactive what-if simulator:

![Admin Forecasts Workbench](docs/assets/admin-forecasts.png)

</details>

---

## Engineering Highlights (Verified Evidence)

| Area | What Was Built & Proven | Evidence |
| --- | --- | --- |
| **Concurrency & Crash Recovery** | Strict 6-level PostgreSQL row-lock hierarchy, DB-clock deadlines (`clock_timestamp()`), idempotent checkout replay, durable payment inbox & late-success compensation verified across **71 multi-process concurrency & `SIGKILL` crash tests** (`pg_blocking_pids()` lock barriers) + a single-snapshot `REPEATABLE READ` recursive SQL reconciler. | [Architecture](docs/architecture.md) · [Benchmarks](docs/benchmarks.md#1-concurrency-idempotency--crash-recovery) |
| **Load Profiling & SQL Tuning** | Automated HTTP load/recovery harness executing **413,498 measured responses** (**116,532** single-instance + **296,966** dual-instance, **0 system errors**). Rewrote correlated-CTE reconciliation (**5,460 ms → 110 ms**, ~50× faster), eliminated FK `KEY SHARE` vs. `FOR UPDATE` contention via `FOR NO KEY UPDATE`, and sped up 11,544-seat availability queries **13×** (**1.968 ms → 0.151 ms**, 180 → 6 buffer hits) with a covering `Index Only Scan`. | [Load & SQL Tuning](docs/benchmarks.md#2-load-profiling--sql-tuning) |
| **Empirical Redis Evaluation** | Benchmarked opt-in Redis 7 catalog caching & Lua sliding-window rate limiting across dual API instances; **empirically kept Redis off by default** after measuring no repeatable read gain (260.0 vs. 282.1 req/s) and documenting 38/600 fail-open bursts during induced outages. | [Redis Evaluation](docs/benchmarks.md#3-empirical-redis-evaluation-kept-off-by-default) |
| **Hybrid RAG Policy Q&A** | Immutable, SHA-256 hash-verified PostgreSQL + `pgvector` HNSW (768-dim) policy store with section-aware Markdown chunking, dynamic live-catalog venue/event indexing, and single-query `tsvector` + `pgvector` RRF (**100% Recall@5, 0.972 MRR@5, 0.980 nDCG@5, 94.4% Top-1 vs. 72.2% lexical-only on live `gemini-embedding-001`, 0 cross-scope leaks, 9/9 abstention, 8.0 ms p50 SQL**), plus guarded Gemini 2.5 Flash synthesis with durable PostgreSQL daily call budgets. | [ADR-011](docs/adr/011-hybrid-rag-pgvector-and-live-policy-indexing.md) · [RAG Benchmark](docs/benchmarks.md#4-hybrid-rag-policy-retrieval--grounded-synthesis) |
| **Security & Bot Defense** | Argon2id auth with timing equalization, opaque DB sessions, single-query session/CSRF + `Origin` checks, default-deny PostgreSQL RLS across all 29 tables, spoof-proof HMAC proxy IP attribution, streaming BFF body bounds, dynamic CSP/HSTS, PostgreSQL request budgets, and a cross-origin CSP-sandboxed Turnstile iframe with atomic single-use proof consumption. | [Security Architecture](docs/security.md) |
| **7-Day Sales Forecasting** | Chronological, event-disjoint 7-day confirmed-sales benchmark (204 events, 5,712 daily observations) reducing held-out MAE from **3.85 → 3.02 tickets (-21.6%)** while surfacing regime-shift degradation under stress; served via an Admin API with 5-NN uncertainty intervals and an interactive what-if simulator. | [Forecasting Benchmark](docs/benchmarks.md#5-seven-day-ticket-sales-forecasting) |

---

## System Architecture

```mermaid
flowchart LR
    Browser["Next.js 16 App Router UI\n(Discovery · Arc Seat Map · Concierge · Hybrid RAG · Admin)"]
    Widget["Sandboxed Verification Frame\n(Distinct Hostname · Strict CSP)"]
    API["NestJS 11 Modular Monolith\n(Identity · Catalog · Booking · Hybrid Policy RAG · Forecast)"]
    Worker["Shared-Code Recovery Worker\n(Expiry · Delivery · Inbox · Compensation)"]
    PG[("PostgreSQL 18 + pgvector\nAuthoritative Inventory, Deadlines,\nHNSW Embeddings & Audit")]
    Gemini["Gemini REST API (Opt-in)\n(gemini-embedding-001 + Flash)\nDurable PG Daily Budget"]

    Browser -- "Same-origin /api/v1/*\n(Cookies + CSRF + Idempotency-Key)" --> API
    Browser -. "Origin-checked postMessage" .- Widget
    API -- "Parameterized pg SQL\nStrict Lock Order + Hybrid RRF" --> PG
    Worker -- "Shared Booking/Recovery Services" --> PG
    API -. "Guarded Synthesis + Fallback" .-> Gemini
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
- **Immutable Snapshots:** Published layouts, prices, venue snapshots, policy collections, and checkout contact snapshots (`BEFORE INSERT` phone enforcement preserving historical null recovery) remain immutable.
- **Independent Outcomes:** Booking, payment attempt, and late-success compensation states stay distinct; late payments after expiry trigger durable compensation without reclaiming resold seats.

### Hybrid RAG 3-Way Ablation (`POLICY_EMBEDDINGS=gemini npm run policy:evaluate`)

Evaluated across 45 paraphrased multi-scope & negative cases over 53 SHA-256 verified chunks in PostgreSQL 18 + `pgvector` HNSW using live **`gemini-embedding-001`** (768-dim Matryoshka vectors, pre-ranking `GLOBAL` / `VENUE` / `EVENT` scope isolation, and empirically calibrated `0.62` cosine abstention floor):

| Retrieval Mode | Recall@5 | MRR@5 | nDCG@5 | Top-1 Accuracy | Cross-Scope Leaks | p50 / p95 SQL |
| --- | --- | --- | --- | --- | --- | --- |
| **Lexical (`tsvector` GIN)** | 100.0% | 0.8366 | 0.8779 | 72.2% | 0 | 9.67 ms / 13.25 ms |
| **Vector (`pgvector` HNSW, `gemini-embedding-001`)** | 100.0% | 1.0000 | 1.0000 | 100.0% | 0 | 9.08 ms / 12.88 ms |
| **Hybrid RRF (`tsvector` + `gemini-embedding-001`)** | **100.0%** | **0.9722** | **0.9795** | **94.4%** | **0** | **7.99 ms / 10.61 ms** |

*(Offline CI uses a deterministic local 768-dim feature-hash fallback achieving **100% Recall@5 / 0.8981 MRR@5 / 0.9239 nDCG@5 / 83.3% Top-1 / 9/9 abstention** with zero external API calls; Hybrid RRF preserves exact-term lexical recall when the external embedding provider degrades.)*

---

## Tech Stack

- **Frontend:** Next.js 16 (App Router), React 19, TypeScript, editorial box-office design system, accessible native `<dialog>` flows, responsive curved-arc SVG/HTML seat maps
- **Backend & Worker:** NestJS 11 modular monolith, direct parameterized SQL via `node-postgres` (`pg`), Zod v4 validation, Argon2id
- **Database & Retrieval:** PostgreSQL 18 + `pgvector` (768-dim HNSW cosine index + English `tsvector` GIN + Reciprocal Rank Fusion), forward-only migrations (`node-pg-migrate`), recursive `REPEATABLE READ` reconciliation checker
- **AI / Live Data:** Direct REST integration with Gemini (`gemini-embedding-001` + `gemini-2.5-flash` with durable PostgreSQL daily call caps & deterministic offline fallback), live TMDB & MusicBrainz catalog sync
- **Testing & Quality:** Jest 30 (multi-process concurrency & crash harness), Playwright (Chromium E2E), ESLint 10, Prettier, GitHub Actions CI, slim multi-stage Docker builds

---

## Quick Start (Local Docker)

Requires Docker Compose v2. A local Node.js installation is optional.

```bash
# 1. Generate a private, ignored .env with random local passwords & secrets
docker run --rm --user "$(id -u):$(id -g)" -v "$PWD:/app" -w /app \
  node:24-bookworm-slim node scripts/init-env.mjs

# 2. Build and start PostgreSQL 18 (pgvector), migrations, seed, policies, API, worker & web
docker compose up --build -d
```

Open **http://localhost:3000**.

- **Seeded accounts:** `buyer@example.test`, `buyer2@example.test`, and `admin@example.test`. Local passwords live in your generated `.env` (`SEED_BUYER_PASSWORD` / `SEED_ADMIN_PASSWORD`).
- **One-click demo buyer (optional):** Set `PUBLIC_DEMO_MODE=true` in `.env` to enable the server-side 1-click Demo Buyer button (no passwords in browser bundles; admin stays password-protected).
- **Live catalog & Gemini RAG (optional):** Set `TMDB_API_KEY` and run `npm run catalog:sync` to populate live movies, stand-up specials, and MusicBrainz concerts (automatically re-indexing Hybrid RAG venue/event policies). Set `GEMINI_API_KEY` to enable live `gemini-embedding-001` + `gemini-2.5-flash` synthesis.

---

## Verification & Testing

All tests run against isolated disposable tmpfs PostgreSQL 18 (`pgvector/pgvector:pg18`) containers and never touch the demo volume.

```bash
# Install locked dependencies & audit production packages (0 vulnerabilities)
docker compose -f compose.tools.yaml run --rm tools sh -ec 'npm ci && npm audit --omit=dev'

# Lint, TypeScript checks, formatting, and byte-for-byte forecast reproduction
docker compose -f compose.tools.yaml run --rm tools sh -ec \
  'npm run lint && npm run typecheck && npm run format:check && npm run forecast:evaluate -- --check'

# Full PostgreSQL integration, multi-process concurrency/crash, Hybrid RAG & hardening suite
docker compose -f compose.test.yaml run --rm checks
docker compose -f compose.test.yaml run --rm --no-deps checks sh -ec \
  'npm run policy:evaluate && npm run db:reconcile'
docker compose -f compose.test.yaml down
```

Performance & multi-instance Redis benchmark overlays live under [`infra/compose/`](infra/compose/):

```bash
bash scripts/perf/run-m4.sh && python3 scripts/perf/summarize-m4.py
```

---

## Project Structure

```text
apps/
  api/          NestJS modular API (controllers/, booking, recovery, identity, hybrid policy RAG, forecast, telemetry) + worker
  web/          Next.js App Router frontend (editorial discovery, arc seat map, concierge, scoped policy assistant, admin studio, forecasts)
packages/
  contracts/    Shared Zod schemas, API DTOs, and arc-layout generator
db/
  migrations/   Forward-only PostgreSQL 18 + pgvector SQL migrations
  scripts/      Idempotent seed, live TMDB/MusicBrainz sync, Hybrid RAG policy publisher, and recursive SQL reconciler
knowledge/
  policies/     ADR-provenanced global rules + scoped Markdown venue/event policy sources
infra/compose/  Local Playwright E2E overlay (`compose.e2e.yaml`) and load-benchmark overlays
scripts/        Environment bootstrap, load harnesses, 3-way RAG ablation benchmark, forecasting model, and release checks
tests/          Jest integration/concurrency/security/RAG suites and Playwright Chromium E2E flows
docs/           System architecture, 29-table schema, API contract, security, benchmarks, screenshots, and ADRs (003–011)
```

---

## Documentation & Architecture Decision Records

- **Core References:** [System Architecture & State Machines](docs/architecture.md) · [Database Schema](docs/database-schema.md) · [REST API Contract](docs/api-contract.md) · [Security Architecture](docs/security.md) · [Benchmarks & Verification](docs/benchmarks.md)
- **ADRs:** [003 Tech Stack](docs/adr/003-technology-stack.md) · [004 Seat Map & Hybrid Inventory](docs/adr/004-seat-map-and-hybrid-inventory.md) · [005 Hold & Payment Lifecycle](docs/adr/005-hold-payment-lifecycle.md) · [006 Profile & Schema](docs/adr/006-profile-and-complete-schema.md) · [007 Event Studio & Contact Snapshots](docs/adr/007-event-studio-and-booking-contact.md) · [008 Policy Q&A](docs/adr/008-policy-question-answering.md) · [010 Hosted Topology](docs/adr/010-hosted-release-topology.md) · [011 Hybrid RAG & Live Policy Indexing](docs/adr/011-hybrid-rag-pgvector-and-live-policy-indexing.md)

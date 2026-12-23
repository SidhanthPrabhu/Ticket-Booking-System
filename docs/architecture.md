# System Architecture

TicketFlow is a PostgreSQL-authoritative event ticketing platform built as a TypeScript monorepo (`apps/web`, `apps/api`, `packages/contracts`, `db`). All inventory allocation, deadline enforcement, idempotency, payment settlement, and recovery state live in PostgreSQL.

## Component Topology

```mermaid
flowchart LR
    Browser["Next.js 16 App Router\n(Buyer UI · Admin Studio · BFF /api Proxy)"]
    Widget["Sandboxed Verification Frame\n(Distinct Hostname · Strict CSP)"]
    API["NestJS 11 Modular Monolith\n(Identity · Catalog · Booking · Policy · Forecast)"]
    Worker["Recovery & Cleanup Worker\n(Expiry · Delivery · Inbox · Compensation)"]
    PG[("PostgreSQL 18 + pgvector\nAuthoritative State, HNSW & RLS")]

    Browser -- "Same-origin /api/v1/*\n(Cookies + CSRF + Idempotency-Key)" --> API
    Browser -. "Origin-checked postMessage" .- Widget
    API -- "Parameterized pg SQL\nStrict Lock Order" --> PG
    Worker -- "Shared Booking/Recovery Services" --> PG
```

- **Frontend & BFF (`apps/web`):** Next.js 16 App Router serving the buyer catalog, interactive SVG/HTML arc seat map, checkout dialogs, guided ticket search, policy help, and admin studio. All browser API calls go through the same-origin `/api/[...path]` proxy, which enforces streaming body caps, header allowlists, and HMAC-signed client-IP forwarding.
- **API (`apps/api`):** NestJS 11 modular monolith using direct parameterized SQL via `node-postgres` (`pg`) and Zod v4 validation. No ORM hides transaction boundaries or row-lock ordering.
- **Recovery Worker (`apps/api/src/worker.ts` / `worker-loop.ts`):** Runs either as a standalone process (local Docker Compose) or co-located inside the API process (`EMBEDDED_WORKER=true`, used on single-container free-tier hosting) with clean `BeforeApplicationShutdown` draining.
- **Shared Contracts (`packages/contracts`):** Shared Zod schemas, DTOs, arc-layout generator, and proxy/validation constants.

## PostgreSQL Lock Ordering

Every hold creation, release, checkout, expiry, payment processing, and compensation transaction acquires row locks in one strict order to prevent deadlocks:

```text
1. idempotency_records (FOR UPDATE)
2. users               (FOR NO KEY UPDATE — avoids blocking concurrent FK KEY SHARE checks)
3. inventory_pools     (FOR UPDATE)
4. holds               (FOR UPDATE)
5. performance_seats   (ORDER BY id FOR UPDATE)
6. payment_attempts & bookings (FOR UPDATE)
```

Before creating a new hold, `Booking.create()` expires any overdue hold belonging to the same buyer in its own separate transaction so two pools are never locked out of order.

## State Machines & Invariants

### Holds
- `ACTIVE` → `CHECKOUT_PENDING` → `CONFIRMED`
- `ACTIVE` → `RELEASED` | `EXPIRED`
- `CHECKOUT_PENDING` → `RELEASED` (definitive payment failure) | `EXPIRED` (deadline reached before confirmation)

- **Strict DB-clock deadlines:** Hold expiry (`10 minutes`, capped at `performances.starts_at`) is evaluated against PostgreSQL `clock_timestamp()` *after* row locks are acquired. Page refreshes, verification prompts, and worker delays never extend a hold.
- **All-or-nothing allocation:** Every hold targets one pool (either 1–6 numbered seats or 1–6 standing capacity). Any seat conflict rolls back the entire selection.
- **Buyer caps:** At most one nonterminal hold (`ACTIVE` or `CHECKOUT_PENDING`) per buyer per performance (enforced by partial unique index `one_live_hold`), and at most 6 cumulative active/confirmed tickets per buyer per performance.

### Bookings, Payments & Late-Success Compensation
- **Bookings:** `PENDING` → `CONFIRMED` | `FAILED` | `EXPIRED`
- **Payment attempts:** `PENDING` → `SUCCEEDED` | `FAILED` (strictly one attempt per hold via `UNIQUE(hold_id)` and `UNIQUE(booking_id)`)
- **Payment inbox events:** `PENDING` → `PROCESSED` | `QUARANTINED` (deduplicated by `(provider, event_id)`; payload conflicts logged to `payment_event_conflicts`)
- **Compensations:** `REQUIRED` → `COMPLETED`

Booking state and payment state remain independent. If a simulated payment succeeds after a hold has already expired, the worker records `payment_attempts.status = 'SUCCEEDED'` and inserts a `compensations` row (`REQUIRED` → `COMPLETED`) without reclaiming seats that may already have been resold.

### Reconciliation
[`db/scripts/reconcile.ts`](../db/scripts/reconcile.ts) runs a read-only `REPEATABLE READ` recursive SQL check verifying 19 invariants across `transition_history` chains, pool counters, seat ownership, hold/booking/payment/compensation terms, idempotency completion, and the 6-ticket cumulative limit.

## Policy Q&A & Sales Forecasting

- **Policy Q&A (`Policy` / `PolicyRepository`):** Immutable, SHA-256 hash-verified collections combining ADR-provenanced global platform rules ([`knowledge/policies/ticketflow-v1.json`](../knowledge/policies/ticketflow-v1.json)), hand-authored Markdown venue/event overrides ([`knowledge/policies/sources/`](../knowledge/policies/sources)), and dynamically indexed live PostgreSQL venues and published events ([ADR-011](adr/011-hybrid-rag-pgvector-and-live-policy-indexing.md)). Queries run a single-query PostgreSQL Hybrid RRF CTE (`tsvector` GIN + 768-dim `pgvector` HNSW cosine similarity) with pre-ranking `GLOBAL`/`VENUE`/`EVENT`/`PERFORMANCE` scope isolation and domain-agnostic score-gated abstention. Synthesis runs via `POLICY_SYNTHESIS=auto` (Gemini Flash when `GEMINI_API_KEY` is configured) with durable PostgreSQL daily call budgets (`policy_synthesis_budgets`) and deterministic fallback to verified source extracts.
- **Sales Forecasting (`ForecastService`):** Serves the chronological 7-day confirmed-sales benchmark (`docs/testing/m8/forecast-v1.json`) and a 5-nearest-neighbor what-if simulator with uncertainty intervals via admin endpoints.

## Hosted Deployment Topology

Production runs on a zero-spend topology:
- **Vercel Hobby:** `apps/web` served on two distinct HTTPS hostnames (`APP_ORIGIN` for the app + `/api/*` proxy; `TURNSTILE_WIDGET_ORIGIN` serving *only* `/verification-widget`).
- **Render Free:** Docker web service running `apps/api` with `EMBEDDED_WORKER=true`, `REQUEST_BUDGETS=postgres`, `CATALOG_BUDGET_MODE=edge`, and `HUMAN_VERIFICATION=turnstile`.
- **Supabase Free:** Managed PostgreSQL 18 + `pgvector` via Supavisor Session Pooler (IPv4 + TLS) with default-deny RLS enabled on all 29 application tables.
- **Cloudflare Turnstile Free:** Managed bot verification isolated inside the dedicated widget hostname.

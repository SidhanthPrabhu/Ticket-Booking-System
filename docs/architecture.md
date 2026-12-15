# Architecture — D-03

Date: 2026-10-23. Status: D-03 accepted by the user’s “Approve all”; see [approval evidence](decisions.md#approval-history). The stack and component topology are approved; the subsequent revised M1 checklist also accepts the complete schema and detailed allocation/lifecycle design.

## Stack and supporting tooling

| Layer | Recommendation | Reason and tradeoff |
| --- | --- | --- |
| UI | Next.js App Router + TypeScript | Catalog, checkout, admin, and later concierge in one UI; more framework concepts than React/Vite |
| API | NestJS + TypeScript, modular monolith | Explicit domain modules and one language across the application; framework structure adds initial setup |
| Database | PostgreSQL | Durable inventory, constraints, short transactions, and database-coordinated allocation |
| Database access | node-postgres (`pg`) with parameterized SQL | Makes concurrency and transaction boundaries visible; requires explicit row mapping and SQL maintenance |
| Migrations | node-pg-migrate, using versioned SQL migrations | Keeps schema changes reviewable beside the transaction SQL |
| Recovery | Separate worker entry point in the API codebase | Reuses booking services while allowing worker restarts and delayed-cleanup tests |
| Tests | Jest, API integration tests against real PostgreSQL | Exercises database behavior; mocks alone cannot establish allocation correctness |
| Load tests | Retained Node/TypeScript HTTP driver in M4–M5 | Reproducible closed workloads, raw SQL/lock/settlement evidence; k6 was an earlier candidate |
| Local packaging | Docker Compose and an npm-workspaces repository | Reproducible web/API/worker/database topology |

M2 pins exact compatible dependency versions in package-lock.json. Node 24 container builds and PostgreSQL integration tests now provide initial runtime evidence; see [M2 verification](testing/m3-concurrency-and-recovery.md).

The handoff's Prisma candidate was considered. Direct SQL was accepted initially because transaction mechanics are a central learning outcome; this trades generated CRUD convenience for explicit queries and fewer persistence abstractions. Prisma remains an alternative if typed CRUD becomes the stronger priority. Spring Boot/Java is also viable if Java practice is a primary goal; React/Vite is a simpler frontend alternative. These are project tradeoffs, not performance claims about the frameworks.

## Components and ownership

```mermaid
flowchart TD
    UI[Next.js buyer and admin UI] --> API[NestJS REST API]
    API --> Identity[Identity and access]
    API --> Catalog[Catalog and admin]
    API --> Booking[Inventory, holds, checkout, bookings]
    Identity --> DB[(PostgreSQL)]
    Catalog --> DB
    Booking --> DB
    Worker[Expiry and recovery worker] --> Booking
    Booking --> Simulator[Deterministic payment simulator]
    Concierge[Later: buyer concierge] -. authorized tools .-> API
```

The backend owns all booking mutations. Next.js calls the API; it does not implement a second inventory-write path. The worker and API reuse the same transaction services. A payment simulator event must pass through the same durable event-processing boundary used by checkout recovery.

Implemented M2 layout follows: `apps/web`, `apps/api`, `apps/api/src/worker`, `packages/contracts`, `db/migrations`, and `tests/load`. Shared contracts contain API shapes, not a second copy of business rules.

NestJS modules: identity, catalog, inventory/reservations, checkout/payment events, bookings, and operations. Checkout coordinates transitions through booking domain services. The complete accepted 20-table field/reference model is in [database-schema.md](database-schema.md), including users/sessions, venues, events/performances, sections/tiers/pools/seats, holds/items, bookings/items, payment/recovery records and audit/idempotency. Tier/category and allocation mode are distinct. Seat ownership is scoped to a performance, not globally to a venue seat. Final schema, auth mechanism, API contracts, and lifecycle rules belong to M1.

Start with one API instance and one database for a baseline; test multiple API instances later. The shared database coordinates allocations across processes. Redis, external brokers, Kubernetes, vector infrastructure, and an agent framework are deferred until their phase has an identified need. PostgreSQL polling supports initial expiry/recovery; add a durable outbox if a later external delivery obligation requires it.

## First design note: allocation and recovery

Propose short PostgreSQL transactions with a consistent lock order, initially considering a pool/tier row followed by selected performance-seat rows in stable ID order for seated allocation; standing allocation uses a capacity row. All allocation, confirmation, and release paths must follow one defined order. M1 must finalize this hybrid lock protocol. Validate the hold state and database deadline after obtaining the relevant locks. Keep payment communication outside these transactions.

A hold transaction checks standing quantity or every requested seat, allocates all requested inventory, inserts hold items/price snapshots, and records its idempotent outcome atomically. If any requested seat is unavailable, roll back the whole set. Seat ownership and aggregate counters must remain consistent. Confirmation transfers held quantity to confirmed quantity; release transfers held quantity back to available. A state change and its counter changes must commit together. Database constraints and uniqueness rules provide additional enforcement.

This is a design hypothesis requiring M1 review and M3 concurrency evidence. A hot tier may become a bottleneck. Measure contention before comparing conditional updates, alternative inventory layouts, or admission control. Neither a UI counter nor a process-local mutex provides cross-instance allocation authority.

Expired holds are invalid even if the worker is delayed. Until an authoritative release commits, their allocations remain occupied. Confirmation and expiry use the same locking rules so only one eligible transition can win. Exact time semantics, lock ordering, bounded retry policy, late payment handling, and crash recovery must be specified under D-04 before engine implementation.

Requests use authenticated, operation-scoped idempotency keys and canonical payload fingerprints; conflicting reuse is rejected. Payment events have durable deduplication identifiers. Buyers query committed status following uncertain responses. Do not hold a database transaction open while waiting for a buyer or payment service.

## Learning checkpoints

Before implementing allocation, explain and document:

1. Why a read-then-write availability check can oversell, and how a transaction plus shared row locking changes the race.
2. What constraints enforce versus what requires a multi-record transaction.
3. How lock waits, deadlocks, transaction rollback, and bounded retries affect callers.
4. Why a persisted deadline controls validity while a worker controls eventual reclamation.
5. Why request idempotency, payment-event deduplication, and durable status lookup solve different retry problems.

M1 will turn these checkpoints into a state model and race/crash matrix. Reading notes are planning material, not passing test evidence.

## Technical references reviewed

- [NestJS modules](https://docs.nestjs.com/modules): module organization and encapsulation.
- [Next.js App Router](https://nextjs.org/docs/app): UI routing model.
- [PostgreSQL row locking and deadlocks](https://www.postgresql.org/docs/18/explicit-locking.html): locking behavior and ordering considerations.
- [node-postgres transactions](https://node-postgres.com/features/transactions): transaction statements must share one client connection.
- [node-pg-migrate](https://salsita.github.io/node-pg-migrate/): migration tooling and SQL migration support.
- [Prisma transactions](https://www.prisma.io/docs/orm/fundamentals/transactions): persistence alternative; API behavior is version dependent.

These references support mechanism selection; they do not validate this application's unimplemented correctness or performance.


## Seat-map UI revision

The user’s 2026-10-23 request adds a map with tier distinctions and quantity selection. See [ADR-004](adr/004-seat-map-and-hybrid-inventory.md). Recommend a simple SVG/HTML map in the existing Next.js frontend, with numbered seats and standing sections, stage/screen orientation, row labels, a tier/price legend, and a selection summary. Provide keyboard navigation and accessible labels; distinguish booking states with more than color. Poll availability initially; SSE/WebSockets can follow if measured UX requirements warrant them. Server-confirmed holds remain authoritative.

## Redis and cloud roadmap — recommended, not provisioned

- **M1–M4:** PostgreSQL-backed correctness and local Compose baseline, independent of Redis.
- **M5:** Evaluate Redis for event/catalog caching and rate limits shared across API instances. Add admission/waiting-room behavior only with explicit fairness/failure semantics and an overload experiment. Compare with M4 and test stale/unavailable Redis. Seat-map cache state is advisory; PostgreSQL remains the authority for allocation, durable expiry, payment events, and booking status.
- **Release preparation:** Recommend a cloud-hosted demo after the local flow is validated. AWS is a candidate, with application/worker compute and PostgreSQL hosting; managed RDS for PostgreSQL is an option. Select exact services and Redis hosting based on cost and deployment goals. Provider, budget, topology, and paid provisioning remain open. Keep the local demo reproducible.

Redis TTL notifications cannot be the sole expiry/recovery mechanism: delivery is not durable and expiration events can be delayed. See [Redis keyspace notifications](https://redis.io/docs/latest/develop/pubsub/keyspace-notifications/). Supporting references: [Redis rate-limiting patterns](https://redis.io/tutorials/howtos/ratelimiting/) and [AWS RDS for PostgreSQL](https://docs.aws.amazon.com/AmazonRDS/latest/UserGuide/CHAP_PostgreSQL.html). No resources have been created or hosting costs estimated.


## M1 detailed design package

The allocation note above is refined by [domain/state design](domain-and-state-machines.md), including buyer→pool→hold→sorted seats→payment/booking/inbox lock ordering and post-lock database time. [ADR-005](adr/005-hold-payment-lifecycle.md) records accepted fixed 10-minute holds, six-ticket cumulative limits, one-pool requests, failure/expiry rules, and simulated compensation. The [API](api-contract.md), [identity boundary](security-and-identity.md), and [failure matrix](testing/concurrency-and-failure-matrix.md) make these mechanisms reviewable before implementation. The M1 approval checklist is accepted; no runtime validation has occurred.

## M5 local evaluation

The [M5 experiment](testing/m5-multi-instance-and-redis.md) adds an isolated Compose topology with explicitly routed API processes, then optional public catalog caching and shared authenticated hold-request counters. PostgreSQL remains authoritative for all inventory/deadline/payment/booking state. No Redis notifications, waiting-room semantics, broker or cloud deployment are introduced. Each API has its own pg pool, so equal aggregate CPU/memory does not imply equal connection counts. Cache and limiter trials were measured separately: equal-total API splitting did not help here; added API resources improved reads; cache adoption was not justified; shared limiting remains an optional prototype because of measured cost/fail-open tradeoffs. The final report retains source, raw results and limits. The original demo's optional flags remain off.

M4/M5 actually use the retained Node/TypeScript HTTP harness, not the earlier candidate k6 tooling. Its closed model and generator limitations are documented with the raw samples.

## M6 policy knowledge and retrieval

[D-05](adr/008-policy-question-answering.md)/[ADR-008](adr/008-policy-question-answering.md) are accepted. A separate Nest PolicyModule serves BUYER-authenticated questions and public exact citations through Policy/PolicyRepository. Operator-reviewed JSON artifacts under `knowledge/policies/` import through a CLI into immutable PostgreSQL collection/chunk rows and an atomic active pointer. Knowledge imports use their own advisory lock and never take inventory/buyer business locks. Admission metadata uses pseudonymous per-account PostgreSQL counters; Redis remains off by default.

Search applies collection/effectivity/audience/language/scope before English lexical ranking. The service returns bounded, complete, labeled source extracts with exact citation views; it has no second inventory-write path, private-data repository, network retrieval or agent tools. An independent Compose import job allows API/worker startup to remain usable if knowledge publication fails. PostgreSQL remains authoritative for both durable booking state and the selected published policy snapshot, with separate responsibilities.

The approved generation candidate is local Qwen3 4B/Ollama, but after the 3.5-GiB hardware finding the user selected retrieval now/model evaluation pending. Therefore no model runtime/adapter/download/inference, vector extension or paid fallback is included. [Executed retrieval evidence and remaining acceptance](testing/m6-completion-evidence.md) qualify this partial M6 delivery; M7 remains unstarted.

Subsequent [ADR-009](adr/009-gemini-free-tier-evaluation.md) authorizes a controlled Gemini Free Tier experiment. `GeminiPolicyGenerator` is evaluation-only and is **not** registered in AppModule or called by the buyer service. A disposable PostgreSQL preparation job produces a frozen public/synthetic evidence bundle; a separate operator runner invokes fixed-model HTTPS generation, validates schema/citation IDs and records synthetic outputs, model metadata, usage and failures. The main app/API/UI and booking paths remain unchanged. Quota errors stop evaluation rather than selecting a paid service. No local model download or cloud deployment.


## M6 policy synthesis and closing architecture

The default policy-question mode is extractive (`POLICY_SYNTHESIS=off`), applying conservative topic-focused evidence selection after scoped/effective PostgreSQL retrieval and returning exact cited passages with immutable provenance URLs. Unknown or out-of-scope topics abstain without external model calls. Opt-in guarded synthesis (`POLICY_SYNTHESIS=gemini`) routes only verified public passages through `GeminiPolicyGenerator` with strict schema/citation validation and deterministic fallback to verified source extracts on any provider, quota, validation, or abstention outcome. See [M6 closing evidence](testing/m6-completion-evidence.md) and [Gemini V8 evaluation](testing/m6-gemini-v8-evaluation.md).

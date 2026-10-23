# Implementation plan and progress

Updated: 2026-10-23. Current milestone: **M2 — Minimal booking slice (Done)**. Next: **M3 — Ready, not started**.

The user authorized moving to M1 on 2026-10-23 after accepting the scope/stack and adding the seat-map requirement. The M0 planning baseline is carried forward; unsupplied scheduling/budget constraints and numerical performance SLOs are deferred, not silently filled in. The user approved all eight revised M1 checklist items on 2026-10-23. M1 is complete. M2 source, migrations and UI are implemented; runtime and packaged-demo verification passed as recorded below.

## M0 checklist

| Task | Status | Evidence / remaining action |
| --- | --- | --- |
| Read the project handoff and identify decision gates | Done | Sections 10–11 of the original handoff |
| Prepare D-01 MVP boundary and acceptance criteria | Done | [Accepted scope](scope.md); [approval evidence](decisions.md#approval-history) |
| Prepare D-02 inventory choice | Done | Detailed hybrid rules and schema accepted with M1 checklist; ADR-005/ADR-006 |
| Prepare D-03 architecture and compare alternatives | Done | [Accepted architecture](architecture.md); approved 2026-10-23 |
| Create documentation skeleton and hurdles log | Done | README and linked project documents; [hurdles](hurdles.md) |
| Write first design note and learning checkpoints | Done | Architecture allocation/recovery section |
| Review transaction/locking/retry learning checkpoints | Engineering review documented | Domain design and failure matrix explain lock ordering, expiry clock, idempotency, and recovery; this does not assess the user’s personal understanding |
| Establish deadline, weekly effort, team size, hardware, budget | Deferred | User moved work to M1 without supplying constraints; revisit before estimates, load targets, or hosting |
| Review proposed service objectives | Documented | Correctness invariants and test evidence defined; numeric performance targets deferred pending baseline/hardware |

M0 handoff: accepted choices and rationale remain in the decision records. Seat-map implementation details are M1 work. Constraints and numerical targets remain visibly deferred; proceeding does not imply a confirmed deadline, budget, or throughput target.

## Subsequent milestones

| Milestone | Outcome and exit evidence | Status |
| --- | --- | --- |
| M1 | Resolve D-04; domain/state model, inventory invariants, error/API contracts, auth boundary, hybrid seat/standing schema and lock protocol, and race/crash matrix | Done — revised schema and all lifecycle rules approved 2026-10-23 |
| M2 | Minimal catalog → hold → simulated checkout → persisted booking UI/API with tiered seat map and standing quantities; ownership tests | Done — 27 PostgreSQL + 3 client tests, 5 Chromium flows, clean build and reconciliation |
| M3 | Real-database concurrency, idempotency, expiry/payment races, restart, overlapping seat-set conflicts, standing capacity, and reconciliation tests | Ready — controlled race/crash matrix not started; M2 subsets recorded |
| M4 | One-instance baseline with raw results, workload/hardware disclosure, and inventory reconciliation | Not started |
| M5 | Multi-instance tests; evaluate Redis caching/shared rate limiting with measured benefit and outage tests | Not started |
| M6 | D-05 accepted, versioned policy corpus, evaluated retrieval and cited answers | Not started |
| M7 | Evaluated, permission-controlled buyer concierge and explicitly approved booking actions | Not started |
| M8 | Optional forecasting with suitable data and baseline evaluation | Deferred |
| M9 | Reproducible release, demo, evidence, and limitations; review proposed cloud demo, budget/provider, and CI decisions | Not started |

D-04 is resolved during M1 before implementing the booking engine. D-05 does not block the core booking milestones. No delivery dates or numeric performance claims are established.

## M1 deliverables and exit

- [Review and approval checklist](m1-review.md).
- [ADR-005: lifecycle and selection rules](adr/005-hold-payment-lifecycle.md) — Accepted.
- [Complete database schema](database-schema.md) — all 20 tables with field types/nullability, references, constraints and index intent; reviewed after the user flagged missing contact fields.
- [Domain/state model](domain-and-state-machines.md) — schema blueprint, invariants, locking/time semantics, simulator/recovery.
- [REST API contract](api-contract.md) and [identity boundary](security-and-identity.md).
- [Concurrency/failure matrix](testing/concurrency-and-failure-matrix.md) — 45 scenarios; M2 subset evidence now recorded separately from unexecuted M3 work.

The design walkthrough covers overlapping seats, lock-wait expiry, late success after resale, checkout crashes, and concurrent buyer limits. Documentation consistency/link checks are the only executed verification in this milestone. M1 is Done after the explicit revised-checklist approval. M2 implements the accepted vertical slice; its runtime subset is recorded in the updated matrix and M2 evidence. Unexecuted concurrency/crash work remains explicit.

## Next action

M2 is complete. Begin M3 by adding deterministic barriers and fault hooks for independent-client/process seat/standing races, same-key concurrency, post-lock time/expiry, worker competition, crash boundaries and transaction retry exhaustion. Source, schema, identity/profile, catalog/map, atomic holds, simulated checkout/recovery and the basic UI are implemented. D-04 and detailed D-02 acceptance are recorded; no further approval for these choices is required. Do not request approval again for the already accepted stack or seat-map requirement. Record actual implementation hurdles as they occur.

## Scope revision — 2026-10-23

User added a seat map, differentiated tiers, and quantity selection. Replace the general-admission-only assumption with the requirement in ADR-004. M1 must resolve numbered-seat ownership, standing capacity, atomic selected-seat sets, and mixed-tier/section request boundaries. This expands UI and race-test work; no schedule impact is quantified without effort constraints. Redis and cloud recommendations are recorded in the architecture roadmap; neither has been deployed.


## GitHub repository preparation — 2026-10-23

Added .gitignore and [repository content policy](repository-policy.md). Keep the handoff, README, complete docs/ADRs/journal/hurdles, and future source/tests/migrations/config templates/lockfile. Exclude dependencies, generated output, local credentials/environment values, runtime state and disposable reports. Ignore checks passed for 51 excluded and 45 retained sample/current paths; previously tracked files are unchanged. Updated the hurdles log with three resolved M1 design findings and verified repository-setup hurdle H-004. No commit/push or M2 application implementation was performed.

## M2 implementation — 2026-10-23

User explicitly authorized M2 using all accepted M1 choices. Read the README, plan, ADRs, complete 20-table schema, domain/state design, API, identity, hurdles, architecture, scope, journal and failure matrix. Implemented npm workspaces, both SQL migrations, Next/Nest apps and shared worker logic. See the live task checklist and evidence below. Node is available through Docker; the shell has no Linux Node on PATH. Local Docker access was authorized. No accepted decision requires reapproval.

## M2 deliverables and exit evidence

| Task | Status / evidence |
| --- | --- |
| Workspace, exact dependencies, local Compose and environment template | Implemented; clean Docker npm ci/production build passed |
| All 20 tables, composite constraints, seeds and reconciliation | Implemented; both PostgreSQL migrations executed; all 27 PostgreSQL integration cases reconcile cleanly |
| Seeded identity, sessions/CSRF, owner profile and contact snapshots | Implemented and integration-tested |
| Published catalog, map, availability and versioned admin drafts | Implemented and integration-tested; admin browser flow passed |
| Atomic seated/standing holds, cumulative limit and idempotency | Implemented and initial integration-tested; synchronized races remain M3 |
| Explicit checkout, durable simulator/inbox, expiry and compensation | Implemented; success/failure/late-success and restart recovery cases passed |
| Buyer/admin UI, refresh persistence and keyboard controls | Done — five Chromium flows, including refresh persistence, keyboard seats, standing and admin checkout/publication plus sign-out/sign-in |
| Final regression, formatting, documentation and packaged demo | Done — 30 Jest cases (27 PostgreSQL / 3 client), 5 Chromium cases, production image/type checks, formatting, documented reproduction and source hashes |

[M2 evidence and reproduction](testing/m2-booking-slice.md) distinguishes initial failures, corrected SQL and executed checks from unrun M3 scenarios. No accepted policy was reopened. No cloud/Redis/AI resources or commit/push were created.

M2 closed on 2026-10-23. The loopback-only Compose demo remains running for review; disposable test services are cleaned up after verification. Source/docs are intentionally uncommitted because no commit/push was requested. See the evidence report for the initial failed runs and precise remaining M3 boundaries.

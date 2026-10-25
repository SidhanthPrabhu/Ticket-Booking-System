# TicketFlow learning guides

Updated: 2026-10-25. Maintained alongside the [milestone tracker](implementation-plan.md).

Articles, online documentation guides and YouTube lectures only; no books. Resources explain the concepts behind TicketFlow rather than just the framework commands. M0–M2 are backfilled below. M3–M4 coverage is complete, M5 evaluation coverage is complete, and M6–M9 remain future/deferred topics. These labels describe project coverage, not whether you have personally studied a resource.

## How to use this list

For each milestone, start with its suggested route, then use the reference rows when you encounter that concept in the code. Each entry gives a topic, a source, and a concrete connection to this project. The checkpoints are small exercises you can use to check your understanding; completing a project milestone does not automatically complete your personal learning.

The project uses PostgreSQL 18, so database links target that version. Other documentation can evolve: use the repository's lockfile for installed package versions rather than upgrading to match an example. Articles about AWS mechanisms are conceptual reading and do not require an AWS account or cloud deployment.

## M0 — Scope, architecture and decisions

Coverage: project baseline accepted. Resources added 2026-10-24.

Suggested route: read the ADR article, then the monolith article, then compare them with our accepted architecture.

| Concept | Resource and format | What to focus on | TicketFlow connection |
| --- | --- | --- | --- |
| Recording architecture choices | [Documenting Architecture Decisions — Michael Nygard](https://cognitect.com/blog/2011/11/15/documenting-architecture-decisions) · article | Context, decision, status and consequences; why small decision records stay useful | Read [ADR-003](adr/003-technology-stack.md) and identify the SQL-maintenance tradeoff behind choosing pg |
| Starting with a manageable architecture | [Monolith First — Martin Fowler](https://martinfowler.com/bliki/MonolithFirst.html) · article | Service boundaries, operational cost and learning the domain before splitting it | Compare our modular API/shared worker in [architecture.md](architecture.md) with independently deployed microservices |

Checkpoint: explain why Next.js, NestJS and a separate worker process do not by themselves make this project a microservice architecture. Identify which accepted decision changes if we introduce a real payment provider.

## M1 — Data integrity, transactions and booking rules

Coverage: complete 20-table schema and lifecycle accepted. Resources added 2026-10-24.

Suggested route: constraints → concurrency lecture or locking guide → idempotency → database clock. Read partial indexes when looking at the one-live-hold rule.

| Concept | Resource and format | What to focus on | TicketFlow connection |
| --- | --- | --- | --- |
| Relational integrity and composite foreign keys | [Constraints — PostgreSQL 18](https://www.postgresql.org/docs/18/ddl-constraints.html) · documentation guide | CHECK, NOT NULL, UNIQUE and foreign keys; limits of cross-row CHECKs | Trace pool/performance/mode membership in [the schema](database-schema.md) and [the initial migration](../db/migrations/1761210000000_booking.sql) |
| A uniqueness rule for only some rows | [Partial Indexes — PostgreSQL 18](https://www.postgresql.org/docs/18/indexes-partial.html) · documentation guide | Index predicates and partial uniqueness | Find `one_live_hold`; explain why its predicate uses state and does not depend on the current time |
| ACID and serializability foundations | [Lecture 16: Concurrency Control Theory — Andy Pavlo, CMU Database Group](https://www.youtube.com/watch?v=4y656idl8ZU) · YouTube lecture | Transactions, interleavings and equivalent serial execution | Explain how two individually valid availability checks can jointly oversell a standing pool; compare with [our invariants](domain-and-state-machines.md) |
| Row locks and deadlocks | [Explicit Locking — PostgreSQL 18](https://www.postgresql.org/docs/18/explicit-locking.html) · documentation guide | Row-level locks, blocking and consistent acquisition order | Follow buyer → pool → hold → sorted seats in [booking.ts](../apps/api/src/booking.ts); contrast database locks with a process-local mutex |
| Safe retries and uncertain responses | [Making retries safe with idempotent APIs — AWS Builders' Library](https://aws.amazon.com/builders-library/making-retries-safe-with-idempotent-APIs/) · article | Caller request IDs, atomic recording of outcomes and changed request intent | Trace the buyer/operation/key scope, fingerprint and stored response in `Booking.idempotent`; compare HTTP replay with payment-event deduplication |
| Time inside a transaction | [Date/Time Functions — PostgreSQL 18](https://www.postgresql.org/docs/18/functions-datetime.html) · documentation guide | The “Current Date/Time” section: transaction time versus `clock_timestamp()` | Explain the post-lock expiry check in [the domain protocol](domain-and-state-machines.md), including the strict before-deadline rule |

Checkpoint: draw ACTIVE → CHECKOUT_PENDING → EXPIRED, followed by a successful payment event. Explain why the booking remains expired, inventory stays with any new owner, and compensation is a separate state. Compare your drawing with [ADR-005](adr/005-hold-payment-lifecycle.md).

## M2 — Implementing and testing the vertical slice

Coverage: implemented and initially verified; full concurrency/crash testing remains M3. Resources added 2026-10-24.

Suggested route: SQL transactions → sessions/CSRF/ownership → UI state → tests. The security guides and framework pages are references to revisit as you inspect each component, rather than prerequisites to read in one sitting.

### Database and local runtime

| Concept | Resource and format | What to focus on | TicketFlow connection |
| --- | --- | --- | --- |
| SQL transaction ownership | [Transactions — node-postgres](https://node-postgres.com/features/transactions) · documentation guide | One checked-out client for BEGIN, all statements, COMMIT/ROLLBACK and release | Read [Database.transaction](../apps/api/src/db.ts); explain why separate `pool.query` calls cannot make up one transaction |
| Parameterized SQL | [Queries — node-postgres](https://node-postgres.com/features/queries) · documentation guide | Bound values instead of concatenating request data into SQL | Inspect hold/checkout queries in [booking.ts](../apps/api/src/booking.ts); relate explicit bigint casts to [H-006](hurdles.md#h-006-checkout-item-copy-query-failed-at-runtime) |
| Running multiple application components locally | [Docker Compose Quickstart — Docker](https://docs.docker.com/compose/gettingstarted/) · tutorial | Services, configuration, building and starting a local stack | Match [compose.yaml](../compose.yaml) services to database, migration/seed jobs, API, worker and web; inspect the named database volume |

### Identity and security

| Concept | Resource and format | What to focus on | TicketFlow connection |
| --- | --- | --- | --- |
| Opaque sessions and cookie protection | [Session Management — OWASP](https://cheatsheetseries.owasp.org/cheatsheets/Session_Management_Cheat_Sheet.html) · guide | Session identifiers, cookie attributes, expiry and revocation | Trace a login through [identity.ts](../apps/api/src/identity.ts), the cookie, and hashed session records; distinguish HttpOnly, Secure and SameSite |
| CSRF and browser request origins | [CSRF Prevention — OWASP](https://cheatsheetseries.owasp.org/cheatsheets/Cross-Site_Request_Forgery_Prevention_Cheat_Sheet.html) · guide | Session-bound tokens, signed double-submit concepts and Origin validation | Compare pre-login bootstrap protection with authenticated requests; inspect [H-008](hurdles.md#h-008-client-retry-state-crossed-the-authentication-boundary-incorrectly) and [client retries](../apps/web/app/api.ts) |
| Password hashing | [Password Storage — OWASP](https://cheatsheetseries.owasp.org/cheatsheets/Password_Storage_Cheat_Sheet.html) · guide | Argon2id, salts and work factors; hashing versus encryption | Find Argon2id in [seed.ts](../db/scripts/seed.ts) and password verification in [identity.ts](../apps/api/src/identity.ts) |
| Authentication versus authorization | [Authorization — OWASP](https://cheatsheetseries.owasp.org/cheatsheets/Authorization_Cheat_Sheet.html) · guide | Deny by default, permission checks and access to another user's resources | Follow the server-derived buyer ID and owner checks; find the cross-buyer rejection cases in [integration tests](../tests/booking.integration.test.ts) |

### API and browser behavior

| Concept | Resource and format | What to focus on | TicketFlow connection |
| --- | --- | --- | --- |
| Modules and dependency injection | [Modules — NestJS](https://docs.nestjs.com/modules) · documentation guide | Module providers, imports and exports | Locate IdentityModule, CatalogModule and BookingModule in [app.ts](../apps/api/src/app.ts); follow the booking service shared with [worker.ts](../apps/api/src/worker.ts) |
| Browser/server boundaries | [Server and Client Components — Next.js](https://nextjs.org/docs/app/getting-started/server-and-client-components) · documentation guide | Where interactivity runs and what belongs behind a server boundary | Inspect `'use client'` in [page.tsx](../apps/web/app/page.tsx); distinguish client UI from authoritative booking writes in Nest |
| UI state and derived values | [Managing State — React](https://react.dev/learn/managing-state) · tutorial | Structuring state and avoiding unnecessary duplication | Trace selected seats, standing quantity, availability and the server-confirmed hold; explain why clicking a seat does not allocate it |
| Accessible seat controls | [Button Pattern — W3C WAI](https://www.w3.org/WAI/ARIA/apg/patterns/button/) · guide | Accessible names, Space/Enter activation and pressed state | Inspect native seat buttons and `aria-pressed`; reproduce keyboard selection without relying on tier colors |

### Verification

| Concept | Resource and format | What to focus on | TicketFlow connection |
| --- | --- | --- | --- |
| Tests that wait for asynchronous work | [Testing Asynchronous Code — Jest](https://jestjs.io/docs/asynchronous) · documentation guide | Returning/awaiting promises and testing rejections | Read a checkout/settlement case in [integration tests](../tests/booking.integration.test.ts); explain how an unawaited promise can produce a misleading pass |
| Reliable browser tests | [Best Practices — Playwright](https://playwright.dev/docs/best-practices) · guide | User-visible behavior, isolation, stable locators and web-first assertions | Read [booking.spec.ts](../tests/browser/booking.spec.ts); explain why a locator based on “available” can move to another seat after the original is selected |

Checkpoint: book a seat, refresh the booking page, and follow the persisted booking back through its hold, items, attempt and simulator outcome. Then compare [the client tests](../tests/client-retry.test.ts), [real database tests](../tests/booking.integration.test.ts), [browser tests](../tests/browser/booking.spec.ts) and [M2 evidence](testing/m2-booking-slice.md): what can each establish, and which races remain untested?

### Dependency maintenance

Coverage: post-M2 dependency maintenance on 2026-10-24; this does not start M3. Suggested route: audit report → dependency path/override → migration guide → install-script policy.

| Concept | Resource and format | What to focus on | TicketFlow connection |
| --- | --- | --- | --- |
| Reading vulnerability reports | [npm audit — npm](https://docs.npmjs.com/cli/v11/commands/npm-audit/) · documentation guide | Direct versus transitive dependencies, current advisory results and the scope of forced fixes | Compare three affected package entries with the two underlying advisories in [H-009](hurdles.md#h-009-dependency-install-reported-three-high-severity-findings); distinguish deprecation warnings from the audit result |
| Targeted transitive fixes | [Overrides — npm package.json](https://docs.npmjs.com/cli/v11/configuring-npm/package-json/#overrides) · documentation guide | Root overrides scoped to a parent package and exact version constraints | Inspect the NestJS-scoped Multer override in [package.json](../package.json); explain why the lockfile must be regenerated and the production image rebuilt |
| Preserving behavior across a major upgrade | [Zod 4 migration guide — Zod](https://zod.dev/v4/changelog) · documentation guide | Changed issue codes, UUID validation and inferred schema types | Compare the UUID error mapping in [identity.ts](../apps/api/src/identity.ts) with the HTTP 400/422 assertions and oversized-seat-list case in [integration tests](../tests/booking.integration.test.ts) |
| Explicit install-script permissions | [npm install-scripts — npm](https://docs.npmjs.com/cli/v11/commands/npm-install-scripts/) · documentation guide | Inspecting scripts, version-pinned allowScripts entries and reassessing changed package versions | Inspect the four exact approvals in [package.json](../package.json); relate Argon2/native tooling installation to a clean `npm ci` and production build |

Checkpoint: explain why a successful install can still report vulnerabilities, why three affected packages need only two underlying fixes here, and why a zero-result audit does not guarantee the absence of undisclosed vulnerabilities. Trace one direct and one transitive dependency through the lockfile.

## Post-M2 — Discovery and event studio

Coverage: user-requested product extension on 2026-10-24; M3 remains separate. Read the dialog guide, then compare the new contact rule with the migration, then inspect the admin boundary.

| Concept | Resource and format | What to focus on | TicketFlow connection |
| --- | --- | --- | --- |
| Accessible modal navigation | [The dialog element — MDN](https://developer.mozilla.org/en-US/docs/Web/HTML/Reference/Elements/dialog) · documentation guide | `showModal()`, inert background content, keyboard dismissal and initial/return focus | Follow [dialog.tsx](../apps/web/app/dialog.tsx) from Explore to selection to checkout; test Escape and refresh recovery |
| Evolving a populated database | [Modifying Tables — PostgreSQL 18](https://www.postgresql.org/docs/18/ddl-alter.html) · documentation guide | Adding fields and constraints while retaining existing data | Read [the event-studio migration](../db/migrations/1761300000000_event_studio.sql); explain why a new INSERT rule preserves recovery for historical bookings with null phone |
| Explicit operator permissions | [Authorization — OWASP](https://cheatsheetseries.owasp.org/cheatsheets/Authorization_Cheat_Sheet.html) · guide | Least privilege and checks on every request, including guessed resource IDs | Compare the admin booking desk in [app.ts](../apps/api/src/app.ts) with owner-only buyer routes and public DTOs; inspect the 401/403 tests |
| Contact input versus possession verification | [Multifactor Authentication — OWASP](https://cheatsheetseries.owasp.org/cheatsheets/Multifactor_Authentication_Cheat_Sheet.html) · guide | Possession factors and the limits/risks of SMS; why collecting a phone does not verify ownership | Compare required checkout contact with [ADR-007](adr/007-event-studio-and-booking-contact.md). No SMS/OTP or bot-verification mechanism is implemented |
| Coordinate systems and responsive seat maps | [Positions — SVG tutorial, MDN](https://developer.mozilla.org/en-US/docs/Web/SVG/Tutorials/SVG_from_scratch/Positions) · documentation guide | User coordinates, viewBox and screen scaling | Compare generated seat coordinates in [layout.ts](../packages/contracts/src/layout.ts) with SVG stage geometry and overlaid HTML seat buttons in [seat-map.tsx](../apps/web/app/seat-map.tsx) |
| Precision in pagination boundaries | [Date/Time Types — PostgreSQL 18](https://www.postgresql.org/docs/18/datatype-datetime.html) · documentation guide | Microsecond timestamp precision versus UI date formatting | Trace the booking desk's full-precision cursor in [catalog.ts](../apps/api/src/catalog.ts); inspect the two-record, same-millisecond pagination regression |

Checkpoint: generate 37 seats with 9 VIP seats and explain how rows, coordinates, IDs and capacity relate in [layout.ts](../packages/contracts/src/layout.ts). Change venue details after publication and identify which fields are directory data versus immutable booking/performance snapshots. Then explain why an administrator can inspect contact snapshots through one explicit route but cannot use a buyer's owner-only booking URL.

## M3 — Concurrency, recovery and fault testing

Coverage: implemented and verified in M3; 71 real-PostgreSQL scenarios passed twice, with the full 108-case regression and nine Chromium flows. Suggested route: isolation → lock observation → process/IPC recovery → bounded retries, then the history-clock hurdle. Resources reviewed 2026-10-24. This describes project coverage, not your personal study progress.

| Concept | Resource and format | What to focus on | TicketFlow connection |
| --- | --- | --- | --- |
| Isolation and consistent snapshots | [Transaction Isolation — PostgreSQL 18](https://www.postgresql.org/docs/18/transaction-iso.html) · documentation guide | READ COMMITTED, REPEATABLE READ, serialization failures and retries | Contrast mutation locking with the read-only snapshot in [reconcile.ts](../db/scripts/reconcile.ts) |
| Locking theory | [Lecture 17: Two-Phase Locking — Andy Pavlo, CMU Database Group](https://www.youtube.com/watch?v=bXpkEt5P_Js) · YouTube lecture | Lock-based scheduling, conflicts and deadlocks | Use as theory for analyzing our lock order; use PostgreSQL documentation for PostgreSQL's actual MVCC/locking behavior |
| Database recovery foundations | [Lecture 21: Database Recovery — Andy Pavlo, CMU Database Group](https://www.youtube.com/watch?v=yVpzHdAP0TY) · YouTube lecture | Recovering committed work and undoing incomplete work | Distinguish database crash recovery from our application's durable simulator/inbox/compensation recovery; application recovery still needs its own tests |
| Bounded retries and jitter | [Timeouts, retries, and backoff with jitter — AWS Builders' Library](https://aws.amazon.com/builders-library/timeouts-retries-and-backoff-with-jitter/) · article | Timeouts, retry amplification, capped retry policies and jitter | Relate bounded transaction retries and same-key HTTP retries to cases C-25/C-28 in [the failure matrix](testing/concurrency-and-failure-matrix.md) |
| Observing a blocked transaction | [Statistics functions — PostgreSQL 18](https://www.postgresql.org/docs/18/monitoring-stats.html#MONITORING-STATS-FUNCS) and [System information functions](https://www.postgresql.org/docs/18/functions-info.html) · documentation guides | `pg_stat_activity`, transaction age and `pg_blocking_pids`; prove a contender is waiting before releasing its competitor | Follow `blocked`/`until` in [the M3 harness](../tests/support/m3-harness.ts); explain why a fixed sleep cannot prove the same boundary |
| Independent processes, IPC and termination | [Child process — Node.js 24](https://nodejs.org/docs/latest-v24.x/api/child_process.html) · documentation guide | `fork`, IPC messages, `SIGKILL` and exit; distinguish process failure from database failure | Trace the child checkpoint and kill/replay cases in [the concurrency suite](../tests/concurrency.integration.test.ts); identify which state survives before versus after COMMIT |
| Diagnostic timestamps versus causal history | [Date/Time Functions — PostgreSQL 18](https://www.postgresql.org/docs/18/functions-datetime.html) · documentation guide | Actual wall time, timestamp precision and the difference between observation time and a logical state path | Compare the tied/reversed-time regression with transition-path validation in [reconcile.ts](../db/scripts/reconcile.ts) and [H-015](hurdles.md#h-015-history-reconciliation-assumed-wall-time-defines-transition-order) |

Checkpoint for M3: trace a last-seat race from IPC gates through pg_blocking_pids to the final inventory/history snapshot. Explain the distinct recovery sources before versus after COMMIT and why a socket failure must retain the same key. Then force equal audit timestamps and explain why from/to states establish the history path while random UUIDs do not. Compare the answer with [executed M3 evidence](testing/m3-concurrency-and-recovery.md); a mocked transaction or sequential call cannot establish the same race.

Source checks: the PostgreSQL isolation, statistics/system-information and date/time guides, AWS retry article and Node child-process documentation were checked for topic fit during M3. The versioned Node 24 link returned HTTP 200 using the Node tooling container after the web fetch was unavailable. The optional CMU lecture links retain the earlier course-link/playback qualification below. No book or personal learning-completion claim was added.

## M4 — Reproducible performance baseline

Coverage: implemented and executed on 2026-10-24: 18 load runs, three repeated natural-deadline recovery trials, per-run reconciliation and measured query/runner corrections. [M4 evidence](testing/m4-performance-baseline.md) retains raw results and limitations. Suggested route: workload model → SQL statistics → plans → generator limits. These are project resources, not evidence of personal study.

| Concept | Resource and format | Focus | TicketFlow checkpoint |
| --- | --- | --- | --- |
| Closed versus open arrival models | [Open and closed models — Grafana k6](https://grafana.com/docs/k6/latest/using-k6/scenarios/concepts/open-vs-closed/) · documentation guide | Completion-dependent arrival rate and coordinated omission | Explain why the M4 fixed-concurrency driver cannot establish a fixed-arrival-rate capacity or production SLO |
| Query activity | [pg_stat_statements — PostgreSQL 18](https://www.postgresql.org/docs/18/pgstatstatements.html) · documentation guide | Normalized statement counts, execution time, blocks and resets | Separate measurement-window SQL from setup, drain and reconciliation; execution time is not client latency |
| Query plans | [Using EXPLAIN — PostgreSQL 18](https://www.postgresql.org/docs/18/using-explain.html) · documentation guide | Actual versus estimated rows, loops, buffers and instrumentation overhead | Compare availability/worker scans with SQL totals; inspect the repeated audit scans in [H-016](hurdles.md#h-016-reconciliation-exceeded-its-bounded-timeout-at-baseline-scale) |
| Generator overhead | [Performance measurement APIs — Node.js 24](https://nodejs.org/docs/latest-v24.x/api/perf_hooks.html) · documentation guide | Monotonic timing, event-loop delay and utilization | Relate generator CPU/event-loop samples to the same-host baseline limitations |
| Repeated CTE scans and JIT overhead | [WITH queries — PostgreSQL 18](https://www.postgresql.org/docs/18/queries-with.html), then optional [When to JIT](https://www.postgresql.org/docs/18/jit-decision.html) · documentation guides | Materialization, recursive paths, repeated scans and cost-based compilation | Compare the preserved before/after reconciliation plans; explain why grouping counts once preserved missing/duplicate/unreachable-history detection without raising the timeout |

Optional after the core route: [Control startup order — Docker](https://docs.docker.com/compose/how-tos/startup-order/) and [Compose up CLI reference](https://docs.docker.com/reference/cli/docker/compose/up/) · documentation guides. Focus on one-time job dependencies and `--no-deps`; explain [H-017](hurdles.md#h-017-recovery-orchestration-waited-on-a-completed-migration-dependency), the retained delayed trial, and why a bounded dependency-free worker restart improves experimental control without changing booking behavior.

Links opened and checked for topic fit on 2026-10-24. Reuse M3's PostgreSQL lock/statistics guides for sampled waits. No performance target is inferred.

## M5 — Multi-instance, public caches and shared rate limits

Coverage: implemented and executed on 2026-10-25: 45 load trials, 12 limiter bursts, three durable recovery trials, stale/invalidation/outage/reconnect checks, and actual FK-lock/client retry corrections. Final package, documentation/hash and cleanup review passed; M5 is Done. Suggested route below; project progress does not imply personal study.

| Concept | Resource and format | Focus | TicketFlow checkpoint |
| --- | --- | --- | --- |
| Shared cache and bounded age | [SET — Redis](https://redis.io/docs/latest/commands/set/) · documentation guide | Absolute PXAT expiry and cache-aside copies | Explain the five-second absolute age bound, generation key invalidation and why availability/allocation bypass the cache |
| Atomic shared request counters | [INCR rate-limiter examples — Redis](https://redis.io/docs/latest/commands/incr/), [EVAL](https://redis.io/docs/latest/commands/eval/) · documentation guides | Counter-plus-expiry atomicity, window boundaries | Trace two API processes incrementing one authenticated buyer key; distinguish the experimental request budget from the accepted six-ticket rule |
| Outages and reconnects | [node-redis production usage](https://redis.io/docs/latest/develop/clients/nodejs/produsage/) · documentation guide | Offline queue, reconnects and command deadlines | Explain bounded bypass/fail-open behavior, possible in-flight increments and why PostgreSQL recovery remains independent |
| Foreign-key lock upgrades | [Row-level locks — PostgreSQL 18](https://www.postgresql.org/docs/18/explicit-locking.html#LOCKING-ROWS) · documentation guide | KEY SHARE versus NO KEY UPDATE compatibility | Trace H-019: both idempotency INSERTs complete before either buyer lock; explain why non-key locking preserves buyer serialization without the upgrade cycle |
| Memory pressure | [Key eviction — Redis](https://redis.io/docs/latest/develop/reference/eviction/) · documentation guide | Memory bounds and eviction tradeoffs | Explain why limiter keys must not be silently evicted and why this isolated experiment uses noeviction |

Optional after the core route: [Interceptors — NestJS](https://docs.nestjs.com/interceptors) · documentation guide. Focus on the Observable response contract, asynchronous interception and response mapping. Use H-018 to explain why returning a resolved plain body broke bootstrap responses, while returning an Observable preserved the outer request envelope. Opened and checked for topic fit on 2026-10-25.

Official resource pages opened and checked on 2026-10-25. Reuse M4's closed-model, SQL statistics, generator overhead and lock guides for comparisons. No book readings. Cache/limiter parameters are experiments, with no new waiting-room or product fairness policy.

## Future milestones — add resources as the work is covered

| Milestone | Topics to curate when that milestone starts or introduces them | Resource status |
| --- | --- | --- |
| M6 | Retrieval, embeddings, chunking, versioned policy corpora, citations and retrieval evaluation | Not yet curated |
| M7 | Tool permissions, explicit booking-action approval, prompt injection boundaries and agent evaluation | Not yet curated |
| M8 | Optional forecasting, data leakage, time-aware validation and baseline comparison | Deferred; curate only if pursued |
| M9 | Reproducible delivery, CI, deployment configuration, observability and operating the chosen demo | Not yet curated |

## Maintenance at every milestone

1. At milestone start, add a short preparation route for its new concepts; keep future work labeled as preparation.
2. As concepts or hurdles arise, add or refine the relevant entries, including the concept, article/guide/YouTube link, format, reading focus and a TicketFlow code/design connection. Prefer primary sources and accessible resources; exclude books and book chapters.
3. Before marking the milestone Done, review this guide against its actual implementation, decisions, tests and hurdles. Fill gaps, remove redundant links, and provide a short checkpoint. Reuse earlier entries when the topic repeats.
4. Check resource pages before adding/changing links, record the review date and flag access limitations. For videos, use official creator/course links and distinguish locating a lecture from watching or verifying playback.
5. Update the milestone tracker and journal with the guide changes. Leave personal study completion to the user; never infer it from implementation or test results.

## Source check and update history

- 2026-10-24: Backfilled M0–M2 and added M3 preparation. Article/documentation pages were opened and reviewed for topic fit. The three YouTube URLs come from the [official CMU Fall 2024 course schedule](https://15445.courses.cs.cmu.edu/fall2024/schedule.html), which identifies the lectures and creator. Direct YouTube fetches were unavailable in the browsing tool; playback and full lecture contents were not independently verified. No books or textbook readings from the course schedule are assigned here.
- Next update: when M6 is explicitly authorized, or when a new encountered concept/hurdle needs resources.
- 2026-10-24: Added dependency-maintenance resources for H-009 after opening the official npm audit/overrides/install-scripts documentation, Zod migration guide and the two linked advisories. Resources explain the actual maintenance work without changing milestone or personal-study status.

- 2026-10-24: Added event-studio resources after opening MDN dialog, PostgreSQL table-change and OWASP authorization/MFA pages. These explain the implemented extension, not a claim of SMS verification or completion of personal study.

- 2026-10-24: Reviewed the official PostgreSQL date/time-type and MDN SVG-position guides for booking-cursor precision and scalable seat geometry. Added both to the extension reading route.

- 2026-10-24 M3 close: reviewed the executed process/lock/clock/retry/history concepts and added primary documentation links/checkpoints. M3 project coverage is complete; M4–M9 remain future/deferred and personal study status remains unassessed.

- 2026-10-24 M4 close: reviewed executed closed-loop workloads, nearest-rank percentiles, SQL/wait sampling, worker settlement/backlogs, generator limits, CTE/JIT reconciliation cost and Compose dependency orchestration. Opened official Grafana, PostgreSQL, Node and Docker resources for topic fit. M4 project coverage is complete; M5–M9 remain future/deferred. No books or personal mastery claim.

M4 checkpoint: explain why 3,883 accepted pending checkouts and 2,665 confirmations at end snapshots describe different work; account for all 3,883 after drain. Compare per-operation/conflict latency with aggregate HTTP throughput. Use H-016's scaled before/after plans to explain the timeout without changing causal-history semantics, and H-017's retained delayed trial to explain why recovery lag includes orchestration. Identify what the same-host closed generator, warm buffers and 100 ms wait samples cannot establish.

M5 evaluation checkpoint: explain why two 0.5-CPU APIs have the same aggregate API CPU as one 1-CPU API but can expose more PostgreSQL waiters. Compare those results with two 1-CPU APIs without crediting extra resources as an equal-resource improvement. Trace the cache key through an admin generation change and explain why neither a cached map nor a successful limiter check allocates a ticket. Resources remain learning suggestions; measurement completion does not establish personal mastery.

M5 H-019 learning checkpoint: draw the lock compatibility cycle when A and B each insert an idempotency row (FK KEY SHARE on the buyer), then both request buyer FOR UPDATE. Explain why neither the accepted lock order nor ordinary ordered races alone caught it. Show why NO KEY UPDATE still serializes six-ticket/profile decisions, and identify which future user-key edit/delete would require revisiting the assumption. Compare the controlled before/after test with unnormalized benchmark-rate changes across sessions.


2026-10-25 M5 review: checked Redis SET/PXAT, INCR/EVAL, node-redis production usage and eviction guides, and PostgreSQL 18 row-lock compatibility. Resources cover executed caching/rate-limiter separation, bounded staleness/privacy, fail-open behavior, resource/generator limits, H-019 FK lock upgrades and H-020 uncertain-request keys. Cache did not show an adoption benefit; shared limiting shed domain writes but adds normal-load cost and fails open under some Redis-up requests. Explain why the optional prototype stays off by default and why these observations establish neither personal mastery nor a product rate policy. M6 remains future work.

M5 final close: reviewed the guide against the executed 45 load trials, 12 limiter bursts, three Redis-absent recovery trials, authentication/reconnect/privacy checks and actual H-018/H-019/H-020 corrections. Primary links were checked on 2026-10-25. The project milestone is complete; no personal reading, viewing or mastery is inferred. M6–M9 remain future/deferred.

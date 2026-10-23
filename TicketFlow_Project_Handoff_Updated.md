# TicketFlow: Project Handoff and Engineering Context

**Prepared:** 22 October 2026  
**Stage:** Planning; this handoff does not establish that implementation has begun.  
**Purpose:** Editable initial context for a dedicated ChatGPT Project and a future project repository.

## 1. How to interpret this document

This document covers TicketFlow: its scope, requirements, architecture, technical options, delivery plan, and engineering documentation.

This revision uses the uploaded handoff, the available earlier conversation, and the user's explicit corrections to the prior comparison. The conversation retrieval returned the earlier user messages and assistant content-reference markers. That retrieval limitation does not mean the earlier architecture was unrecoverable: the current request restores the buyer concierge and original stack candidates. Their historical proposal status is preserved; this document does not claim to have independently read the hidden assistant response bodies. No implementation or benchmark result is established by this handoff.

Use these labels throughout:

- **Confirmed:** Explicitly supported by the user's accessible messages or current request.
- **Proposed:** A reviewable suggestion restored from the earlier discussion through the current request, or developed in this handoff; not an accepted implementation decision.
- **Open:** Requires a choice, clarification, research, or experimental evidence.

Unless explicitly marked confirmed, all feature specifications, requirements, architecture, stack choices, milestones, and documentation templates below are **proposed**. Acceptance of the overall project idea does not establish acceptance of every technical choice.

## 2. Project idea, motivation, and target users

### Confirmed direction

**TicketFlow** is a high concurrency ticket booking platform focused on concurrency and scalability, with an intended exploration of meaningful ML, RAG, and agentic AI features. The primary proposed AI feature is a buyer-facing RAG + agentic booking concierge. Its release boundary, permissions, and implementation remain open.

### Confirmed portfolio background and motivation

The user is pursuing a B.Tech in AI and Data Science and is targeting software engineering internships at product-based companies. Their separate course project, **Mini Distributed Cloud Object Store**, covers chunking, replication, failures, and data integrity. TicketFlow should complement that infrastructure-focused work by demonstrating application-layer concurrency, SQL transactions, scalable backend design, and production engineering.

Their portfolio also includes two ML projects: **GNN-based drug-drug interaction prediction** and **YOLOv8-based helmet and license plate detection**. TicketFlow should broaden the software engineering evidence in that portfolio while using RAG and agentic AI meaningfully: grounded policy assistance and evaluated, permission-controlled booking workflows should solve a real user need rather than serve as decorative AI additions. This motivation does not finalize the stack, AI release boundary, or feature implementation.

### Proposed problem statement

When tickets for a popular event go on sale, many buyers compete for a limited inventory at once. The platform must preserve inventory correctness while handling contention, retries, abandoned reservations, payment delays, and sudden traffic spikes. A convincing project should show both normal booking behavior and what happens under load and failure.

### Proposed users

- **Buyers:** Browse events, see availability, temporarily reserve tickets, complete checkout, and retrieve booking status.
- **Organizers/admins:** Create events and inventory, inspect sales and booking health, and manage event information.
- **Operators:** Observe saturation, failed workflows, stale reservations, and recovery behavior; optionally use grounded operational assistance in a future extension.

### Proposed differentiators

1. Explicit booking invariants with concurrency tests demonstrating their preservation.
2. Reproducible load experiments with hardware, workload, latency, errors, and inventory reconciliation disclosed.
3. Failure-aware booking and payment workflows with durable state and retry semantics.
4. A useful ML task evaluated against a simple baseline rather than added for appearance.
5. A buyer-facing concierge combining cited event/venue/refund-policy retrieval with live event search, availability checks, seat or ticket options, and explicitly approved booking actions through authorized backend tools.

These are desired qualities, not completed capabilities or a promise of production-scale traffic.

## 3. Scope: core MVP and later capabilities

### Proposed core MVP

| Capability | Minimum behavior | Acceptance evidence |
| --- | --- | --- |
| Identity and access | Buyer and admin roles; access restricted to the appropriate records/actions | Ownership and authorization checks |
| Event catalog | List events, event details, ticket types or seats, price, availability | Seeded demo events and API/UI walkthrough |
| Inventory | Exactly one chosen inventory model for the first release | Documented model and correctness invariants |
| Reservation | Time-limited hold with a server-enforced expiry | Competing buyers and expiry tests |
| Checkout | Simulated or sandbox payment; deterministic success/failure paths | Duplicate, delayed, failed, and retried payment scenarios |
| Booking record | Stable booking identifier and durable status history or audit trail | Restart and retry demonstrations |
| Recovery | Reclaim expired holds and reconcile unfinished checkout states | Worker interruption/restart scenario |
| Basic operations | Structured logs, health checks, key booking/latency metrics | Dashboard or reproducible metric report |
| Reproducibility | Local setup, seed data, documented test and benchmark procedure | Another person can reproduce the demo |

**Open inventory choice:** General admission with quantity-limited ticket tiers is a smaller first scope. Assigned seating makes seat-level contention visible but increases UI and transaction complexity. Neither has been selected by the user.

**Proposed MVP exclusions:** Real money, refund automation, resale, multi-region writes, complex venue maps, dynamic pricing, many independent microservices, and autonomous infrastructure changes. These exclusions are proposals for scope control, not confirmed user restrictions.

### Proposed delivery stages, ordered by dependency

1. **Transactional booking engine:** Catalog, inventory, holds, checkout, idempotency, expiry, and recovery; validate correctness first.
2. **Scalability and reliability:** Establish load-test baselines, then evaluate caching, queues, rate limiting/waiting-room admission, multiple instances, and asynchronous work. Preserve authoritative inventory checks and compare before/after evidence.
3. **Buyer-facing RAG + agent workflow:** Retrieve event, venue, and refund policies; search events; check live availability; find suitable seat/ticket options; obtain explicit approval before scoped booking actions through authorized backend tools.
4. **Optional ML demand forecasting:** Add a measured forecasting experiment after the systems and buyer AI workflows are established and data is suitable.

Cancellation/refund execution, richer organizer tools, advanced deployment, and an operator incident-investigation agent are optional future ideas. Retrieving refund policies does not imply refund automation is in scope. Service separation requires a demonstrated reason.

This ordering is the requested planning correction, not evidence that all stages have been committed for the first release. Whether the initial MVP includes AI remains **OPEN**.

## 4. Proposed requirements and correctness contract

### Functional requirements

| ID | Requirement |
| --- | --- |
| FR-01 | Admins can create an event and define inventory and prices before sales open. |
| FR-02 | Buyers can browse events and obtain an availability view, whose freshness is documented. |
| FR-03 | An authenticated buyer can request an atomic hold for the chosen ticket quantity or seat set. |
| FR-04 | The server records a hold owner, deadline, quantity/items, and state. |
| FR-05 | Checkout validates ownership, hold state, price, and expiry on the server. |
| FR-06 | Repeated requests with the same scoped idempotency key and payload return the same logical outcome; conflicting reuse is rejected. |
| FR-07 | Payment callbacks or simulator events tolerate duplication and reordered arrival. |
| FR-08 | Buyers can retrieve their own durable booking outcome after a timeout or refresh. |
| FR-09 | Expired or failed holds release inventory through a recoverable process. |
| FR-10 | Operators can inspect failures and recover eligible pending workflows without double allocation. |
| FR-11 | ML/RAG/agent service failures do not prevent manual core booking. |
| FR-12 | The proposed buyer concierge retrieves versioned event, venue, and refund policies, cites sources, and abstains when evidence is missing or conflicting. |
| FR-13 | The concierge searches events and queries live availability and seat/ticket options through authorized backend tools; retrieved documents never establish current stock. |
| FR-14 | Before a mutating booking action, show the exact event, seats/tier, quantity, current price/fees, hold conditions and intended action, then obtain explicit user approval. Reconfirm material changes. |
| FR-15 | Backend tools enforce caller identity, ownership, permissions, input validation, idempotency, and current inventory rules independently of the agent. Record sanitized approval/action evidence. |
| FR-16 | On timeout or uncertain action outcome, query durable status before retrying; do not infer success from generated text. |

### Proposed invariants

- Confirmed sales plus active allocated holds never exceed sellable capacity for a ticket tier; quantities never become negative.
- If assigned seating is chosen, a seat cannot belong to two effective allocations at the same time. Define whether hold and confirmed allocation share a single ownership record or another enforced model.
- A hold is consumed, expired, or released only through valid transitions. Expiry and confirmation cannot both successfully claim its inventory.
- One logical payment event cannot create multiple confirmed bookings.
- A booking is not reported as confirmed before its required durable state has committed.
- A process restart must not erase a confirmed booking or make its inventory available again.
- Client-side counters, stale cache entries, model outputs, and agent suggestions never authorize inventory allocation.

For quantity inventory, define a reconciliation equation such as `capacity = available + active_hold_quantity + confirmed_quantity`, with cancellations and event changes specified before extending it. Derive counts from a consistent database view; do not compare unrelated snapshots and call them an invariant violation.

### Nonfunctional requirements

| Area | Proposed expectation | Measurement/decision still needed |
| --- | --- | --- |
| Correctness | Zero overselling in the defined tested scenarios | Test coverage and enforcement mechanism |
| Performance | Report p50/p95/p99 latency and throughput by endpoint | Numeric targets and target hardware |
| Overload | Bounded queues, timeouts, clear rejection, retry guidance | Admission and fairness policy |
| Availability | Core checkout remains independent of AI; recovery is demonstrable | Failure model, RTO/RPO, single-node limitations |
| Consistency | Strong allocation correctness; catalog/read freshness can be weaker | Exact isolation and cache semantics |
| Scalability | Test hot-event contention and multiple application instances | Workload size and practical deployment budget |
| Security | Server-side authorization, input validation, secret hygiene, limited admin access | Authentication mechanism and deployment exposure |
| Observability | Correlate requests, holds, bookings, and payment attempts without sensitive data | Metric/trace retention and tooling |
| Maintainability | Explicit modules, migrations, API contracts, reproducible setup | Tool versions and CI environment |
| AI quality | Grounded outputs, bounded cost/latency, measured benefit | Corpus, datasets, evaluation thresholds |

No requests-per-second, concurrent-user, uptime, accuracy, or cost target has been confirmed. Select targets after an initial baseline; never present aspirations as achieved metrics.

## 5. Proposed stack and alternatives

**Stack choice: UNDECIDED.** The restored primary proposal is Next.js + TypeScript for the frontend, NestJS for the backend, and PostgreSQL for durable storage, with Prisma as a persistence candidate. Spring Boot/Java and React/Vite remain alternatives. None is finalized. Versions, licensing, cloud pricing, and provider availability must be checked when implementation begins.

| Layer | Proposed starting candidate | Rationale | Alternative / selection trigger |
| --- | --- | --- | --- |
| Frontend | Next.js + TypeScript | Typed UI and routing for catalog, checkout, and concierge; rendering strategy remains a design choice | React + Vite for a simpler client application |
| Backend | NestJS + TypeScript; modular monolith candidate | Shared language and explicit modules for the API, booking domain, and authorized AI tools | Spring Boot + Java where ecosystem familiarity or learning goals favor it |
| Durable storage | PostgreSQL | Candidate for transactional inventory, constraints, booking records, and idempotency | MySQL with equivalent semantics validated; choose a nonrelational store only with a clear correctness design |
| Persistence access | Prisma candidate; transaction/SQL behavior must be evaluated | Typed data access and migrations; suitability for contested inventory must be demonstrated | Direct SQL/query builder in NestJS; Spring Data JPA or JDBC/jOOQ if Java is selected |
| Cache/admission | Redis, only when a measured use case exists | Shared rate limits, ephemeral admission state, cached catalog | Database-backed or in-process baseline with explicitly limited scope |
| Async work | Durable database jobs/outbox first if required | Fewer moving parts for expiry/recovery and notifications | RabbitMQ or Kafka if delivery/streaming requirements justify a broker |
| ML | Python, pandas, scikit-learn baseline | Supports simple, inspectable forecasting/anomaly experiments | PyTorch/TensorFlow only after a justified modeling need |
| RAG retrieval | PostgreSQL plus a vector extension, or keyword baseline | Candidate to minimize additional infrastructure | Dedicated vector store when retrieval scale/operations justify it |
| LLM/tool orchestration | Small explicit workflow and provider-neutral interface | Makes steps, costs, and failures easier to inspect | An agent framework after required capabilities are understood |
| Testing | Stack-appropriate unit/integration runner; real PostgreSQL; Testcontainers candidate | Exercises actual transaction behavior | Jest/Vitest candidates for TypeScript; JUnit for Java; Compose-managed test dependencies |
| Load testing | k6 or Locust | Repeatable contention and arrival-rate experiments | Choose one based on scripting familiarity and workload needs |
| Operations | Structured logs plus metrics; Prometheus/Grafana candidates | Evidence for bottlenecks and recovery | Start with a lighter local metrics/reporting setup |
| Packaging | Docker Compose for a local demo | Reproducible dependencies without an early cluster commitment | Managed cloud services for a later hosted demo |

PostgreSQL documents row-level locking and the possibility of deadlocks. That supports evaluating database-coordinated allocation, but does not prove any proposed application design correct. See [PostgreSQL explicit locking](https://www.postgresql.org/docs/18/explicit-locking.html).

Redis documents that expired-key notifications are not guaranteed at the exact TTL deadline. Therefore, if Redis is added, expiry notifications should not be the sole authority for reservation validity or durable recovery. See [Redis keyspace notifications](https://redis.io/docs/latest/develop/pubsub/keyspace-notifications/).

For an implementation reference on database-backed integration testing, see [Docker's Spring Boot and Testcontainers guide](https://docs.docker.com/guides/testcontainers-java-spring-boot-rest-api/). These references support technical evaluation; they do not establish accepted stack choices.

## 6. Proposed high-level architecture and data flow

### Components

Start with one application containing identity, catalog, inventory, reservation, checkout, booking, and administration modules. A background worker may share the codebase while running separately when needed. The relational database is the proposed authority for durable booking and inventory state.

```text
Buyer/Admin UI
      |
      v
API application (one or more instances)
  |-- Identity / Catalog
  |-- Inventory / Reservations / Checkout / Bookings
  |-- Admin / Operations
      |
      v
PostgreSQL: durable inventory, holds, bookings, payment events,
            idempotency records, optional jobs/outbox
      ^                         |
      |                         v
Recovery/expiry worker     Optional notification worker

Optional side paths:
  Redis cache/admission <-> API
  ML pipeline <- aggregate historical booking/traffic data
  Buyer concierge -> policy retrieval + authorized backend tools
  RAG index <- versioned event / venue / refund policies
  Buyer approval -> scoped booking tool -> same booking domain / database
  Optional future operator agent -> runbooks + read tools -> cited report
```

No component split, database schema, broker, or deployment topology has been confirmed.

### Booking flow

1. Buyer reads the catalog. A cached availability display is advisory.
2. Buyer submits the desired inventory with a request identifier/idempotency key.
3. The application starts a short database transaction, validates availability, applies the chosen concurrency control, and commits the hold and its deadline atomically with allocation.
4. The buyer initiates checkout. Payment communication happens outside long-held inventory database locks.
5. A simulator or sandbox reports an outcome. The application durably records/deduplicates it and attempts a valid state transition in a short transaction.
6. Confirmation and expiry compete through the same authoritative state/locking rules. A late success follows an explicitly chosen reconciliation/compensation policy; it must not resurrect inventory already sold elsewhere.
7. The buyer reads the persisted booking outcome. Notification delivery can happen later and cannot determine whether the booking exists.
8. A recovery worker reconciles stale pending work after crashes and retries safely.

### Candidate concurrency approach

Evaluate a database transaction using conditional updates or row locks, plus constraints where applicable. An in-process mutex alone cannot coordinate multiple API instances. Compare an optimistic version check when contention patterns warrant it. For multi-seat or multi-row holds, use consistent lock order and bounded deadlock retries.

Make expiry authoritative through the persisted deadline and defined server/database time semantics. A delayed cleanup job must not make an expired hold valid. Conversely, reallocation must reconcile allocation state atomically rather than merely noticing a stale timestamp in an unrelated read.

### Candidate domain records

User/role, event, ticket tier or seat, inventory allocation, reservation/hold, booking, payment attempt/event, idempotency record, and optional durable job/outbox entry. Define lifecycle ownership and uniqueness constraints before fixing a schema.

## 7. ML, RAG, and agentic AI roadmap

### Confirmed intent, open implementation

The goal is to add useful, evaluated AI capabilities to TicketFlow. None of the options below has been confirmed as the chosen feature.

### Proposed ML task: demand forecasting

- Predict ticket demand over a stated future interval for an event or ticket tier.
- Use historical aggregates and features available at prediction time; avoid future sales and post-outcome signals.
- Begin with a last-value or moving-average baseline, then compare a simple supervised model.
- Use time-based splits and consider holding out events to test transfer. Report MAE or another justified metric, dataset size, and known limitations.
- Use predictions for an organizer dashboard or capacity-planning suggestion initially; do not let them bypass inventory controls.
- Synthetic traffic can demonstrate the pipeline, but does not establish real-world forecasting quality. Label its generation process and distribution limits.

**Alternative:** Traffic or booking anomaly detection, initially compared with simple thresholds. It requires a definition of anomalies and useful labels or a controlled evaluation plan. Do not simultaneously build forecasting, fraud detection, recommendations, and dynamic pricing merely to increase feature count.

### Primary proposed AI feature: buyer-facing RAG + agentic booking concierge

**Status: PROPOSED; restored as the primary AI direction, not finalized for the MVP.** Develop this after transactional correctness and scalability validation, before optional demand forecasting. The ML subsection above describes a later optional experiment, not an earlier delivery stage.

Example: a buyer asks for two adjacent seats within a budget and asks whether the venue permits a bag or offers refunds. The concierge grounds policy answers in approved documents, searches matching events, checks live stock, and explains suitable options. If general admission is chosen, suggest ticket tiers/quantities instead of implying assigned seating exists.

Proposed workflow:

1. Clarify date, location, event preferences, budget, quantity, accessibility needs, and seating constraints as necessary.
2. Retrieve relevant event, venue, and refund-policy passages with source, version, and effective-date metadata. Cite evidence; surface conflicts or missing answers rather than inventing policy.
3. Call authenticated search and live availability/seat-option tools. Availability and price are time-sensitive; a suggested option is not a reservation.
4. Present event, seats/tier, quantity, total/fees, policy constraints, hold deadline if applicable, and the precise proposed action. Obtain explicit approval before creating a hold or initiating another state-changing booking step. Approval to search is not approval to book or pay.
5. Execute only the approved, scoped action through backend tools. Revalidate inventory, price, identity, and permissions. Obtain fresh approval if the material terms or action change; the UI/provider controls any required payment authorization.
6. Return the durable hold/booking identifier and actual status. On a timeout, look up status before retrying. Handle sold-out, expired holds, changed prices, rejected payments, and revoked approval explicitly. Never silently substitute tickets.

Conceptual tool candidates: `search_events`, `get_event_details`, `get_live_availability`, `find_seat_options`, `create_hold`, `initiate_checkout`, and `get_my_booking_status`. Names are planning contracts, not implemented APIs. Mutation scope, approval validity, payment authorization, cancellation support, and retry policy remain **OPEN**. Prefer a bounded workflow with explicit steps; an agent framework is undecided.

Policy retrieval must be separate from transactional truth. A document, retrieved instruction, or model output cannot authorize an action. Enforce permissions in every backend tool; limit tool calls, runtime, spending, and data access; protect personal data and redact traces. Approval must be bound to the authenticated buyer and exact action parameters, with a validity/reconfirmation policy to be designed.

Evaluate retrieval and agent behavior separately: keyword versus embedding/hybrid retrieval; citation support and abstention; event/option relevance; live-state use; tool selection; task completion versus a manual or fixed workflow; authorization and approval compliance; latency and cost. Include missing/conflicting/stale policies, prompt injection, cross-user data access, sold-out races, changed prices, expired holds, duplicate retries, tool failure, and uncertain outcomes. Set thresholds before implementation; no quality result is claimed.

### Optional future idea: operator incident-investigation agent

An operator could retrieve runbooks, query bounded sanitized metrics/failure summaries, and receive a cited investigation report. This is secondary to the buyer concierge and not a replacement for it. Keep any initial operator tools read-only; assess need and scope later. No autonomous remediation is committed.

## 8. Decision register

### Confirmed decisions and intent

| ID | Item | Evidence/rationale |
| --- | --- | --- |
| C-01 | Proceed with a high concurrency ticket booking platform | User preferred it for concurrency/scalability and then said they wanted to go ahead |
| C-02 | Use TicketFlow as the handoff's project name | Current user request |
| C-03 | Explore meaningful ML, RAG, and agentic AI | Explicitly requested project extensions; specific implementations remain open |

### Tentative proposals requiring review

| ID | Proposal | Reason to consider | Validation before acceptance |
| --- | --- | --- | --- |
| P-01 | Modular monolith first | Keep transaction ownership and local operations manageable | Scope and module boundary review |
| P-02 | Next.js + TypeScript, NestJS, PostgreSQL; Prisma candidate | Restore the earlier proposed full-stack direction | UNDECIDED: compare with Spring Boot/Java and React/Vite; review transaction support and developer constraints |
| P-03 | Database-authoritative holds and bookings | One durable authority for allocation/recovery | Concurrency design and failure tests |
| P-04 | Simulated/sandbox payments first | Exercise payment races without real-money operations | Define payment/expiry policy |
| P-05 | Add Redis or a broker only for a demonstrated use case | Keep complexity connected to evidence | Baseline measurements and delivery requirements |
| P-06 | Buyer-facing RAG + agentic booking concierge | Ground policy answers and assist booking through approved backend actions | Define MVP boundary, approval model, tool permissions, corpus, and evaluation |
| P-07 | Optional demand forecasting; optional future operator investigation | Extend only when data, time, and utility justify it | Separate scope decisions and evidence; neither replaces buyer AI |

A proposal becomes accepted only after explicit agreement or a recorded project decision. Preserve superseded choices rather than rewriting history.

## 9. Open questions, assumptions, and risks

### Open questions by planning phase

1. What deadline, weekly effort, team size, hardware, and budget are available?
2. Is the first inventory model general admission, assigned seating, or a constrained version of either?
3. Does “MVP” mean the first usable booking demo or a release that also includes AI?
4. Which language/framework choices best fit the requirements and delivery constraints?
5. What hold duration, purchase limits, cancellation rules, and late-payment policy apply?
6. Are multi-ticket holds all-or-nothing? Can event inventory or price change after sales open?
7. What load scenario and numeric latency/throughput goals will be meaningful on available hardware?
8. Will data be synthetic, public, or collected from the app? What rights and quality limits apply?
9. For the primary proposed buyer concierge, which event/venue/refund documents are authoritative, versioned, and accessible?
10. Which buyer-agent tools and mutations are allowed, how is explicit approval bound to each action, and is checkout/payment initiation included?
11. Is a hosted demo required, or is a reproducible local demo sufficient?

Resolve the MVP boundary, inventory model, and stack before implementation (D-01–D-03). Resolve payment/hold lifecycle questions before implementing the booking engine (D-04). Detailed corpus, buyer-agent tools, permissions, approvals, and evaluation questions may wait until the RAG/agent phase (D-05); D-01 must still state whether AI is included in the MVP. Performance and hosting questions remain open and should be resolved when their experiments or optional delivery work require them.

### Planning assumptions, not user commitments

- A local demonstration is a reasonable initial validation environment.
- Payments can initially be simulated, and generated traffic can support systems testing.
- A small number of seeded events can expose hot-inventory contention.
- AI can be developed after the core transaction path has a reliable baseline.

### Principal risks and mitigations

| Risk | Consequence | Proposed mitigation |
| --- | --- | --- |
| Broad scope across systems and three AI areas | Many unfinished features | Gate extensions on a completed booking baseline |
| Incorrect transaction/expiry model | Overselling or lost inventory | Write invariants and race cases before optimizing |
| Payment success after hold expiry | Charged buyer without a valid allocation | Explicit pending/reconciliation/compensation states |
| Retry storms and lock contention | Latency collapse | Bounded retries, backoff, admission control, hot-event tests |
| Database commit and message publication split | Lost or duplicate follow-up work | Durable jobs/outbox when asynchronous delivery is introduced |
| Synthetic ML data | Misleading model claims | Label synthetic results and compare with simple baselines |
| RAG staleness or prompt injection | Unsupported or unauthorized outputs | Source metadata, permissions, abstention, bounded tools |
| Unapproved action or changed booking terms | Unwanted hold/purchase or misleading confirmation | Parameter-bound approval, backend enforcement, revalidation, reconfirmation, and audit evidence |
| Unsupported scale claims | Misleading assessment of system capacity | Preserve reproducible benchmark evidence and limits |
| Premature infrastructure complexity | Time spent operating tools | Require a concrete requirement or experiment for each addition |

## 10. Suggested milestones and implementation order

No calendar or duration is confirmed. Use exit criteria instead of invented delivery dates.

| Milestone | Work | Exit criterion |
| --- | --- | --- |
| M0: Scope and learning | Choose D-01 MVP boundary (including whether AI is in the MVP), D-02 inventory, and D-03 stack; clarify goals and time/budget; study transaction/locking/retry concepts; create documentation skeleton | D-01–D-03 accepted with rationale; reviewed scope, proposed SLOs, and first design note |
| M1: Domain and state design | Resolve D-04; define inventory equations, hold/payment/booking transitions, errors, API contracts, and crash/race matrix | D-04 accepted before booking-engine implementation; each critical transition and conflict has an expected outcome |
| M2: Minimal booking slice | Build catalog, identity boundary, reservation, simulated checkout, persisted outcome, and basic UI | One complete flow and core ownership tests |
| M3: Correctness and recovery | Add meaningful concurrency, idempotency, expiry, payment-event, restart, and reconciliation tests | No invariant failures in the defined repeatable scenarios |
| M4: Baseline performance | Measure one app instance, real database, hot and distributed event traffic | Reproducible report with latency/errors and reconciled inventory |
| M5: Targeted scaling | Test multiple app instances; add cache/admission/async mechanisms only when justified | Before/after results show benefit and state tradeoffs |
| M6: Buyer RAG | Resolve D-05 detailed buyer-agent scope, tool permissions, approvals, payment boundary, and evaluation before RAG/agent implementation; curate event/venue/refund-policy corpus, retrieval baseline, cited responses, negative cases | Versioned retrieval/answer evaluation, source freshness, abstention, and access checks |
| M7: Buyer agent workflow | Add search, live availability and seat/ticket options, explicit approval, and authorized booking tools | Scenario evaluation against simpler workflow; no unapproved mutation in defined tests; correct handling of changed stock/price, expiry, and uncertain outcomes |
| M8: Optional ML | If separately scoped, choose demand data, baseline, candidate model, and evaluation | Versioned forecasting report with leakage controls, limitations, and justified integration |
| M9: Project release | Clean setup, architecture docs, demo, benchmark results, limitations, release notes; consider the optional late-stage deliverables below | Reproducible release whose documented capabilities map to evidence; optional work included only if separately chosen |

For each milestone, update the design journal and open-question register. Revisit scope if the budget cannot support M6–M8; preserve the confirmed AI interest without pretending all extensions are already committed.

### Optional late-stage production engineering deliverables — proposed

Consider these during M9 after the core booking and validation work, subject to time, budget, and a recorded scope decision:

- **CI/CD:** GitHub Actions workflows for automated tests and builds; add deployment automation only if a deployment target and release policy are selected.
- **Cloud-hosted demo:** An optional hosted demonstration, potentially on AWS. Provider, services, costs, and deployment topology remain undecided; a reproducible local demo remains a valid delivery option.
- **Basic monitoring:** For any chosen hosted demo, expose health, errors, latency, and resource/booking metrics with a simple monitoring view and documented checks, building on core observability.
- **Deployment architecture diagram:** Document the chosen local or hosted topology, application/worker and database placement, external dependencies, and monitoring path; label unselected alternatives as proposed.

These are optional future deliverables, not accepted infrastructure decisions, a requirement to host the project, or evidence of completed pipelines, deployment, monitoring, or diagrams. Record selected work and its evidence in the release documentation, plan, and tracker.

## 11. Suggested project documentation system

Use this proposed system to track the architecture, implementation changes, design rationale, and validation evidence.

### Repository structure

```text
README.md
CHANGELOG.md
docs/
  project-context.md          # This handoff, updated with dated decisions
  scope.md                    # Goals, non-goals, MVP, acceptance criteria
  implementation-plan.md      # Milestones, dependencies, task acceptance and evidence
  progress-tracker.md         # Current status, blockers, next actions and links
  architecture.md             # Components, data flow, deployment, ownership
  domain-and-state-machines.md
  api-contract.md
  decisions.md                # Index of proposed/accepted/superseded decisions
  open-questions.md
  risk-register.md
  adr/
    template.md
  journal/
    YYYY-MM-DD.md
  experiments/
    template.md
  testing/
    strategy.md
    concurrency-and-failure-matrix.md
  benchmarks/
    methodology.md
    runs/
  ai/
    data-and-model-card.md
    rag-corpus-and-evaluation.md
    agent-tools-and-evaluation.md
  runbooks/
    local-setup.md
    recovery.md
  releases/
    demo-and-evidence.md
```

These are suggested future files. Create these files as their corresponding design and implementation work begins.

### Architecture decision records (ADRs)

Create an ADR for a consequential decision: inventory model, database authority, locking approach, payment/expiry semantics, service separation, messaging, ML task, retrieval strategy, or agent permissions.

**Template:** ID and title; date; status (proposed/accepted/rejected/superseded); context; constraints; options; decision; rationale; consequences; evidence; revisit trigger; linked designs/tests/experiments; supersedes/superseded-by.

Never fill “accepted” merely because an assistant recommended an option. Keep old ADRs and link a replacement when a decision changes.

### Engineering design journal

Use a short dated entry per meaningful work session:

- Goal and starting uncertainty.
- Work completed and why.
- Observations, surprising behavior, and evidence links.
- Alternatives tried and reasons for keeping/rejecting them.
- Decisions made, or proposals awaiting review.
- Remaining problems and the next useful step.

The journal preserves reasoning and learning; an ADR captures an enduring choice. Link them rather than copying all content.

### Changelog and decision index

Maintain `CHANGELOG.md` with an Unreleased section and dated releases using Added, Changed, Fixed, and Removed where useful. Record user-visible behavior, meaningful operational changes, and validation links. Do not turn it into a transcript of every edit.

Maintain `decisions.md` as a compact table: ID, question, status, date, decision owner/approval evidence, ADR link, and revisit trigger. Keep open questions and rejected options visible. The register summarizes status; ADRs own the detailed rationale.

### Experiments

**Template:** Experiment ID; question; falsifiable hypothesis; baseline and candidate; controlled variables; workload/data; environment; exact revision and configuration; procedure; raw results; interpretation; threats to validity; decision; rerun instructions.

Good candidate experiments include row locks versus optimistic updates under contention, cache behavior under hot catalog reads, admission control under overload, forecasting versus moving average, and keyword versus hybrid retrieval. These are experiments to consider, not conclusions.

### Tests and failure matrix

Map each test scenario to requirements and invariants. Include at least:

| Scenario | Expected property |
| --- | --- |
| Many buyers race for the last inventory | Successful allocations never exceed capacity |
| Two instances contend on the same item | Correctness does not depend on process-local locking |
| Same idempotency key retried concurrently | One logical outcome; no duplicate allocation |
| Same key reused with a different payload | Explicit conflict rather than a second operation |
| Confirmation and expiry race | One valid terminal allocation outcome |
| Duplicate/out-of-order payment events | No repeated confirmation or invalid regression |
| Crash after payment event but before finalization | Reconciliation reaches an explainable durable outcome |
| Expiry worker is delayed or restarted | Deadlines remain enforced and inventory is eventually reconciled |
| Cache is stale or unavailable | Authoritative booking correctness remains intact |
| AI or notification service fails | Core booking outcome remains retrievable |

Store test intent, setup, assertions, and evidence. A passing test is evidence for its tested conditions, not a universal proof of correctness.

### Benchmark records

For each run record:

- Run ID/date, code revision, dependency versions, and configuration.
- Machine CPU/RAM, OS, database settings, container limits, app instance count, and load-generator location.
- Event count, inventory, buyer mix, hot-event distribution, retries, hold duration, and payment behavior.
- Arrival-rate versus virtual-user model, warm-up, steady-state interval, duration, and repetitions.
- Offered load, achieved throughput, p50/p95/p99 latency, errors/timeouts, expected sold-out responses, and resource saturation.
- Inventory reconciliation, duplicate outcomes, pending workflow counts, and recovery time after injected failure.
- Raw result locations, interpretation, variance, limitations, and comparison with the unchanged baseline.

Distinguish virtual users, concurrent in-flight requests, and requests per second. Separate successful bookings from expected business rejections and unexpected failures. Never quote a throughput result without its workload and hardware context.

### Documentation update rules

1. Before a significant change, update the relevant proposal/design or experiment plan.
2. When a decision is accepted, create/update its ADR and decision-index entry.
3. With a behavioral change, update requirements/API/state docs and the changelog as appropriate.
4. After a test or benchmark, preserve environment, results, and interpretation.
5. At release, link the demo, test evidence, benchmark report, known limitations, and reproducible setup.
6. Keep secrets, real payment data, unnecessary personal data, and sensitive tool outputs out of documentation.

### Preimplementation decision gate

Use phase-specific gates: choose D-01–D-03 before implementation begins; decide D-04 during domain/state design and before implementing the booking engine. D-05 may be deferred until the RAG/agent phase and does not block initial core implementation. D-01 must still clarify whether AI belongs to the MVP. The table records required planning work, not accepted choices. Create proposed ADRs, compare options, and record acceptance evidence before treating any as final.

| ID | Decision | Required output | Status | Required before |
| --- | --- | --- | --- | --- |
| D-01 | MVP boundary | Included/excluded flows, whether buyer AI belongs to the first release, acceptance criteria, constraints | OPEN | Any implementation |
| D-02 | Inventory model | General admission vs assigned seating; atomic multi-ticket behavior, capacity equation, constraints | OPEN | Any implementation |
| D-03 | Technology stack | Next.js/TypeScript + NestJS + PostgreSQL proposal vs Java/Spring Boot and React/Vite alternatives; Prisma evaluation | UNDECIDED | Any implementation |
| D-04 | Payment/hold lifecycle | Hold duration, authoritative clock, transition diagram, expiry/confirmation race, late success, compensation and recovery rules | OPEN | Booking-engine implementation (after M1 design) |
| D-05 | AI agent scope | Policy corpus, allowed read/write tools, action-specific approval and reconfirmation, payment boundary, evaluation and cost limits | OPEN | RAG/agent phase (M6–M7); may be deferred until then |

The user's instruction confirms that these proposals must be represented accurately; it does not select their unresolved options. Any scope change after acceptance must update the ADR, plan, tracker, and affected acceptance criteria.

### Implementation-plan template

Suggested destination: `docs/implementation-plan.md`. Use this with the phase-specific decision gates; no task below implies work has started.

```markdown
# TicketFlow Implementation Plan
Last reviewed: <date>
Plan owner: <owner>
Release/MVP boundary: <link to scope.md and acceptance criteria>
Current milestone: <M0–M9>
Planning constraints: <time, budget, environment>
Decision gates: <D-01–D-03 before implementation; D-04 before booking engine; D-05 before RAG/agent phase; statuses and ADR links>

## Stage order and dependencies
Transactional engine (M1–M3) -> scalability/cache/queues/load tests (M4–M5)
-> buyer RAG + agent workflow (M6–M7) -> optional forecasting (M8).
M0 resolves D-01–D-03 before implementation. M1 resolves D-04 before booking-engine implementation.
D-05 may wait until M6–M7 and does not block M1–M5; D-01 fixes whether AI is in the MVP.
M9 packages evidence for the chosen release boundary; optional CI/CD, hosting, monitoring,
and a deployment diagram require separate scope choices and evidence.

## Work packages
| Task ID | Milestone | Outcome / requirement IDs | Dependencies / ADRs | Acceptance criteria | Verification / evidence | Owner | Status |
| --- | --- | --- | --- | --- | --- | --- | --- |
| T-001 | M0 | Choose MVP boundary, inventory, and stack | D-01–D-03 | Each choice has recorded rationale and acceptance evidence; MVP states whether AI is included | scope.md; decisions.md; ADRs | <owner> | Not started |
| T-002 | M1 | Resolve D-04 and define hold/payment/booking transitions and inventory invariants | T-001; D-04 resolved within this design task | D-04 accepted before booking-engine implementation; all critical races and crash boundaries have expected outcomes | ADR; state design; test matrix | <owner> | Not started |
| T-003 | M6 | Resolve detailed buyer-agent scope and controls | D-01 MVP boundary; M5 per stage order; D-05 resolved within this planning task | D-05 scope, tools, permissions, approvals, payment boundary, and evaluation accepted before RAG/agent implementation; no dependency from T-001 or T-002 on this task | AI scope; decisions.md; ADRs; evaluation plan | <owner> | Not started |
| <ID> | <M#> | <concrete outcome; FR/invariant links> | <task IDs; ADRs> | <observable pass conditions> | <test/experiment/benchmark links> | <owner> | Not started |

## Completion rule
A task is Done only when its acceptance criteria are met and evidence is linked.
Update relevant design/API/state documents, journal, decision index/ADRs,
and changelog when applicable. Mark non-applicable artifacts with a reason.
Unexecuted tests and planned benchmarks are not passing evidence.

## Scope changes
| Date | Change | Reason / impact | Approval / ADR | Affected tasks and criteria |
| --- | --- | --- | --- | --- |
| <date> | <change> | <impact> | <link> | <IDs> |
```

### Progress-tracker template

Suggested destination: `docs/progress-tracker.md`. Keep a current snapshot here and preserve session history in the journal. Initial implementation status is **Not started / not established by the discussion**; only the handoff revision is delivered now.

```markdown
# TicketFlow Progress Tracker
Updated: <date>
Current milestone: <ID and plan link>
Current focus: <one next outcome>
Overall status: Planning

## Task status
| Task | Status | Completed evidence | Blocker / unresolved decision | Next action | Owner | Next review |
| --- | --- | --- | --- | --- | --- | --- |
| T-001 | Not started | None | D-01/D-02 OPEN; D-03 UNDECIDED | Choose MVP (including AI boundary), inventory, and stack | <owner> | <date> |
| T-002 | Not started | None | T-001; D-04 OPEN | After T-001, resolve lifecycle during M1 before booking-engine implementation | <owner> | <date> |
| T-003 | Not started | None | M6–M7 not reached; D-05 OPEN, deferrable until then | Resolve detailed AI scope and controls before the RAG/agent phase; does not block initial core work | <owner> | <date> |

Allowed statuses: Not started, Ready, In progress, Blocked, In review,
Done, Deferred. Ready requires resolved dependencies. Done requires the
implementation-plan completion rule. Record reasons for Blocked/Deferred.

## Evidence index
| Task / requirement | Decision index / ADR | Journal | Experiment | Tests and results | Benchmark run | Changelog / revision |
| --- | --- | --- | --- | --- | --- | --- |
| <IDs> | <links or pending> | <link> | <link or N/A + reason> | <executed results or not run> | <run or not run> | <link> |

## Open decisions and risks
| ID | Question / risk | Impact | Owner | Next evidence or action | Revisit trigger |
| --- | --- | --- | --- | --- | --- |
| <D/R-ID> | <question> | <impact> | <owner> | <action> | <trigger> |

## Session close / next session
- Completed: <outcomes and evidence, or none>
- Learned: <journal/experiment links>
- Decisions: <accepted/proposed/superseded ADRs and index updates>
- Remaining: <blockers and next task IDs>
- Documentation updated: <plan, tracker, design, tests, changelog; N/A reasons>
```

Update the tracker at each meaningful session and milestone review. Link each experiment's conclusion to the relevant ADR and task; link benchmark and test results to the acceptance criterion they support. A failed experiment may complete an investigation task but cannot satisfy a performance or correctness criterion that failed.

## 12. Technical research backlog

Research these topics in the order needed to resolve the architecture and implementation questions:

1. Database transactions, isolation, constraints, row locks, optimistic concurrency, deadlocks, and atomic conditional updates.
2. Inventory modeling and reservation state machines; time semantics and expiry races.
3. Idempotency, payment event processing, retries, compensation, durable jobs, and outbox patterns.
4. Rate limiting, waiting rooms, backpressure, caching, and bottleneck measurement.
5. Integration testing with real dependencies; load generation and reproducible benchmark interpretation.
6. Retrieval evaluation, policy versioning, chunking/source metadata, grounding, abstention, and access-aware retrieval.
7. Tool contracts, approval-bound booking actions, bounded workflows, tracing, authorization, and task-level evaluation.
8. Optional later time-series evaluation, leakage prevention, synthetic-data limitations, and baseline model selection.

Use design notes and experiments to resolve uncertainties before committing to mechanisms or frameworks.

## 13. Current status and next planning step

The confirmed direction is a high concurrency ticket booking platform with interest in meaningful ML, RAG, and agentic extensions. The inventory model, stack, AI release boundary and tool scope, deployment, and numeric performance goals remain open. The buyer concierge is the primary proposed AI use case; forecasting and operator investigation remain optional. No completed implementation or benchmark results have been established in the available discussion.

Choose D-01 MVP boundary (explicitly including or excluding AI), D-02 inventory, and D-03 stack before implementation. Clarify delivery constraints and resolve D-04 through the booking state model and ADR before implementing the booking engine. D-05 detailed buyer-agent scope, permissions, approvals, and evaluation may wait until the RAG/agent phase. Optional late-stage CI/CD, cloud hosting (potentially AWS), monitoring, and a deployment architecture diagram remain proposed and unimplemented. Preserve the distinction between accepted decisions, proposals, and measured results as the project evolves.

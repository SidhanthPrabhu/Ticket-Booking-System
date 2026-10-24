# MVP scope — D-01 and D-02

Date: 2026-10-23. Status: Initial scope accepted; revised by the user’s 2026-10-23 request for a seat map, visible tiers, and quantity selection. See [decision history](decisions.md#approval-history). The user subsequently approved all revised M1 checklist items; hybrid allocation/lifecycle and the complete schema are accepted in ADR-005/ADR-006.

## First usable release

The accepted direction is a manual booking MVP covering M1–M5, followed by the buyer concierge in M6–M7. AI remains part of the project roadmap, with separate acceptance criteria before its implementation. Optional forecasting stays in M8.

Include:

- Authenticated buyers and admins, with backend ownership and role checks. Accepted contact profile: required name/email, phone required for new bookings (profile may be incomplete), owner-only name/phone editing and immutable contact snapshots at checkout; see the updated M1 checklist.
- Admin event/performance and ticket-tier creation before sales open; editable venues and seeded demo events. Performances reference a venue/address/timezone and snapshot published location/layout.
- Event browsing, details, prices, and advisory availability.
- A venue map showing stage/screen, sections, tier names/prices, and available, selected, held, and booked states. Use text/labels and a legend alongside color.
- Selectable numbered seats for seated sections; quantity selection for standing/general-admission sections.
- Atomic, time-limited holds for the entire requested selection; exact request composition is resolved in M1.
- Simulated checkout with deterministic success, failure, delay, and duplicate events.
- Durable booking status, scoped idempotency, expiry, and restart recovery.
- A basic buyer/admin UI, health checks, structured logs, and booking metrics.
- A reproducible local demo, correctness tests, and baseline/scaling reports.

The 2026-10-24 extension adds a configurable arc-layout builder, venue directory editor, event categories, promotion banners and an admin booking desk. Defer complex arbitrary venue geometry, mixed-tier carts initially (proposed), real payments, cancellation/refund execution, resale, dynamic pricing, multi-region writes, and complex venue maps. Document retrieval about refunds later does not imply refund execution.

## Inventory model — D-02

The user requested a seat map similar in interaction to ticket-booking apps, with distinguishable tiers such as VIP and standing, plus ticket quantities. This replaces the original general-admission-only boundary.

Proposed hybrid model:

- **Tier** describes price/category (VIP, Premium, Standard); **allocation mode** describes numbered seats versus an unnumbered standing area. VIP can use either mode.
- Seated sections have stable seat IDs, row/seat labels, map coordinates, and a tier association. Buyers specify a desired count and select that many seats; the selected-seat count must agree before checkout. Auto-selection/adjacency is deferred initially.
- Standing sections have bounded capacity and a quantity picker, with no artificial seat numbers.
- Use seeded layouts or the configurable arc-layout builder; venue address/type/timezone can be managed in the admin directory. Support both modes across the event; initially recommend one tier/section per hold, with mixed selections explicitly reviewed in M1.
- Submit explicit seat IDs or a standing quantity, validate server-side, and reserve all requested inventory or none. A click is local selection until the backend confirms a hold. Conflict returns an actionable message and refreshed availability.

Proposed reconciliation equation per inventory pool:

`capacity = available + allocated_hold_quantity + confirmed_quantity`

For numbered seats, also enforce at most one effective allocation per seat per event/performance. The same physical seat can be reused at a different performance. Pool counts alone cannot establish seat ownership correctness.

All terms must be read from a consistent database snapshot. An expired hold that has not yet been reclaimed still occupies an allocation; its deadline makes it ineligible for checkout, but only an atomic release transaction returns its quantity to available inventory. This distinction prevents treating stale allocations as free stock.

Use integer minor currency units and one configured currency initially. Snapshot price on the hold; freeze capacity and tier price once sales open for this release. The accepted M1 design specifies a 10-minute deadline, a cumulative six-ticket limit per performance, and one pool per hold; see ADR-005 and the [review checklist](m1-review.md). These were approved with the revised M1 checklist on 2026-10-23.

## Acceptance evidence

1. A buyer can browse, hold tickets, simulate checkout, and retrieve a persisted booking after refresh or process restart.
2. Unauthorized users cannot read another buyer's records or perform admin actions.
3. Competing requests never allocate beyond standing capacity or allocate the same performance seat twice; partial seat-set allocation is rolled back. Counters remain nonnegative and reconcile in defined real-PostgreSQL tests.
4. Duplicate requests/events produce one logical outcome; conflicting idempotency payloads fail explicitly.
5. Confirmation/expiry races, worker delay, and restarts have tested, documented outcomes.
6. The map distinguishes tiers/prices and selection states, supports labeled/keyboard-accessible seat selection, and provides quantity selection for standing sections. Stale display state cannot authorize a booking.
7. Reports disclose workload, hardware, latency, throughput, errors, and reconciliation; expected sold-out responses are separate from system failures.

## Planning constraints and service objectives

Local Docker Compose development and simulated payments are approved. Deadline, weekly effort, team size, available CPU/RAM, and spending limit are unknown; no delivery estimate or hosting commitment is established.

Proposed correctness objective: zero overselling and duplicate confirmations in the specified test scenarios. Proposed performance work: measure endpoint p50/p95/p99, offered/achieved throughput, failures, lock waits, and recovery time. Numeric latency/throughput SLOs remain open until hardware and an initial baseline are available; no measured performance is claimed.

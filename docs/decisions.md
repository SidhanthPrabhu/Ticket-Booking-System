# Decision register

Updated: 2026-10-24. Approval owner: project user.

| ID | Decision | Recommendation | Status | Acceptance evidence | Required before |
| --- | --- | --- | --- | --- | --- |
| D-01 | MVP boundary | Manual booking MVP through M5; concierge follows in M6–M7; forecasting optional | Accepted | User: “Approve all”, 2026-10-23; approval history below | Implementation |
| D-02 | Inventory and seat-map UI | Seat map, visible tiers and quantities accepted; hybrid numbered seats/standing; one-pool/6-ticket rules and complete schema in ADR-005/ADR-006 | Accepted | User approved revised M1 checklist, 2026-10-23; approval record below | Inventory implementation |
| D-03 | Stack and architecture | Next.js, NestJS modular monolith, PostgreSQL, pg, SQL migrations, shared-code worker | Accepted | User: “Approve all”, 2026-10-23; approval history below | Implementation |
| D-04 | Hold/payment lifecycle | Fixed 10-minute hold, DB time, one attempt, expiry/failure release, late-success compensation; ADR-005 | Accepted | User: “approve all” to revised eight-item M1 checklist, 2026-10-23 | Booking-engine implementation |
| D-05 | Detailed buyer-agent scope | Defer tool/approval/payment/corpus/evaluation design to M6–M7 | Deferred | Stage order approved 2026-10-23; detailed tool scope remains open | RAG/agent implementation |

Rationale and alternatives for D-01/D-02 are in [scope](scope.md); D-03 is in [architecture](architecture.md). The original handoff preserves the initial alternatives. Accepted ADRs: [D-01 scope](adr/001-mvp-boundary.md), [D-02 revision](adr/004-seat-map-and-hybrid-inventory.md) (supersedes ADR-002), and [D-03 architecture](adr/003-technology-stack.md). The later revised M1 checklist accepts the detailed selection/lifecycle design and schema refinements; see [ADR-005](adr/005-hold-payment-lifecycle.md) and [ADR-006](adr/006-profile-and-complete-schema.md).

## Approval history

On 2026-10-23 the user replied **“Approve all”** to the eight-item approval checklist. This accepts:

1. MVP: event browsing, buyer/admin access, ticket holds, simulated checkout, booking status, expiry, recovery, and basic UI.
2. General-admission ticket tiers; one tier per hold; all-or-nothing quantity; assigned seating later.
3. Next.js + TypeScript frontend.
4. NestJS + TypeScript modular monolith with a worker sharing booking logic.
5. PostgreSQL with pg, parameterized SQL, and versioned migrations instead of Prisma initially.
6. Simulated payments for the MVP.
7. Booking correctness → performance/scaling → buyer RAG and booking concierge → optional forecasting.
8. Local Docker Compose demo; cloud hosting decided later.

Hold duration, payment/expiry rules, and detailed API design were explicitly reserved for M1. Deadline, weekly effort, team size, hardware, and budget were not supplied by this approval. No numerical SLO or detailed AI tool permission was approved.


## Seat-map revision — 2026-10-23

The user requested a seat map with differentiated tiers (e.g. VIP and standing) and quantity selection. This supersedes the earlier general-admission-only scope and changes D-02 and the UI scope of D-01. The approved stack remains unchanged. ADR-002 preserves the original decision; [ADR-004](adr/004-seat-map-and-hybrid-inventory.md) records the new requirement and proposed hybrid implementation.

The user also asked whether cloud and Redis will be used. Recommendation: evaluate Redis for cache/shared rate limits in M5, after the M4 baseline, and plan a cloud demo during release preparation. Cloud provider/services, budget, and provisioning remain unapproved; this question alone does not authorize paid resources. No Redis dependency has been added.


## M1 design handoff — 2026-10-23

The user said “ok move on to M1”. Prepared the [M1 review package](m1-review.md), [ADR-005](adr/005-hold-payment-lifecycle.md), domain/state design, API contract, identity boundary, and planned race/crash matrix. D-04 and the one-pool/quantity policy are concrete proposals awaiting approval; no application implementation has begun. This instruction advances planning and defers remaining logistics without inventing user constraints or accepting the new lifecycle on the user's behalf.


## Full relation/field review — 2026-10-23

The user flagged missing fields such as phone number and requested review of every relation, a revised approval checklist, and a brief implementation explanation. Added database-schema.md as the complete proposed 20-table field/reference specification. Revised profile APIs/contact snapshots, venue/performance linkage, mode-aware FK chains, unknown-event handling, and typed audit references. Eight revised approval groups replace the earlier seven; all unapproved policy groups remain Proposed. The request does not authorize starting M2 or select whether phone must be mandatory; optional/unverified phone is the recommendation awaiting review.


## M1 approval — 2026-10-23

After the complete relation/field re-review, the user replied **“approve all”** to the revised eight-item checklist. This accepts:

1. Required user name/email, optional unverified phone, owner-only profile editing, and seeded email/password login.
2. The complete 20-table schema with its fields, snapshots, constraints, relationship membership and audit/recovery metadata.
3. Numbered seats and standing quantities, one section/tier per hold/booking, all-or-nothing allocation.
4. Fixed ten-minute holds capped at performance start, six-ticket cumulative performance limit, one nonterminal hold per buyer/performance, and database-authoritative expiry.
5. INR/no additional demo fees and frozen published layout/prices.
6. One simulated payment attempt per hold, release on definitive failure, and recovery of uncertain outcomes.
7. Late-success compensation without reclaiming expired inventory.
8. Pre-checkout release only; later cancellation and real refunds deferred.

D-04 and detailed D-02 rules are Accepted. M1 is Done. [ADR-006](adr/006-profile-and-complete-schema.md) preserves the profile/schema acceptance alongside ADR-005. M2 is Ready; no application implementation or runtime test result is implied. Cloud/provider spend and numeric performance targets remain unselected.

## M2 authorization and implementation — 2026-10-23

The user explicitly requested starting M2 in this workspace and reaffirmed all eight revised checklist approvals, including the 20-table schema and booking rules. Implemented the accepted vertical slice without reopening D-01–D-04 or the profile/schema acceptance. Runtime evidence, implementation findings and remaining M3 boundaries are recorded in [M2 verification](testing/m2-booking-slice.md), the progress tracker, journal and hurdles. Paid/cloud/provider, Redis, performance SLOs and D-05 remain unchanged.

## User-directed product revision — 2026-10-24

The user requested immediate seating/checkout navigation, promoted/sponsored banners, mandatory booking phone, admin booking/buyer details, working Explore actions, arc seating and flexible VIP counts, movies/stand-up/concerts and more venue management. This explicit request supersedes the optional-at-checkout phone choice and the deferred basic venue editor in the earlier M1 baseline. [ADR-007](adr/007-event-studio-and-booking-contact.md) records the bounded implementation. Other accepted hold, payment, ownership, quantity, snapshot and publication rules remain in force. No additional approval was requested for these authorized changes.

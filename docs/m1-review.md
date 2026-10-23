# M1 review: domain and booking rules

Date: 2026-10-23. Status: Accepted — M1 complete. User approved all eight revised checklist items on 2026-10-23. M1 remains a completed design milestone; M2 implementation and runtime results are recorded in [the M2 report](testing/m2-booking-slice.md).

The user authorized moving to M1. Existing scope/stack approvals remain valid. The user subsequently replied “approve all” to the revised eight-item checklist, accepting the complete schema, profile fields, allocation boundary and lifecycle rules. See the [approval record](decisions.md#m1-approval--2026-10-23).

## What is being built

M1 specifies the database and booking rules; it does not implement application code. M2 will build a local buyer/admin booking app: seeded login and contact profile, event/venue catalog, tiered seat map or standing quantities, atomic timed holds, simulated checkout, booking reference/status, and expiry/payment recovery.

## Revised schema review

All 20 relations are specified in [database-schema.md](database-schema.md), including common IDs/timestamps, field types/nullability, primary/foreign/composite keys, state checks, and index intent. This replaces the old abbreviated field list. Important corrections:

- Add required full_name, optional phone_e164, account_status, profile_version, last-login and update metadata to users; specify session revocation and CSRF storage.
- Add reusable venues with structured addresses/timezones; put venue/schedule on performances, freeze location/layout versions on publication, and snapshot historical booking context.
- Specify sections/tiers/pools/seats and mode-aware composite FKs so a selected seat, hold, and performance cannot silently point to unrelated valid records.
- Add booking_reference, immutable contact snapshots and item provenance, line/total prices, and transition timestamps/reasons.
- Preserve unknown payment references with a nullable resolved FK; add payment_event_conflicts without replacing a valid original event; add recovery diagnostics.
- Replace generic audit aggregate_id with typed target FKs and exactly-one-target checks; distinguish database constraints from cross-row transaction invariants.

Phone is accepted as **optional and unverified** for the demo. It is not a unique account identifier or OTP login. Profile/booking contact fields are private; future notification delivery is not implied by storing a number.

## Approval checklist

- [x] **User/contact fields:** Required full_name and normalized email, optional phone_e164, account status and versioned profile edits; seeded email/password login initially. No phone OTP or public signup yet.
- [x] **Complete schema:** The revised 20-table model, venue/schedule/layout metadata, contact/price snapshots, booking references, lifecycle/recovery fields, and FK/uniqueness/audit constraints in database-schema.md.
- [x] **Inventory/selection:** Numbered-seat selection plus standing quantities; one section/tier per hold and booking; all requested items succeed or none do. Mixed-section/tier checkout is deferred.
- [x] **Hold/limit:** 10 minutes capped at performance start, no refresh/checkout extension; maximum 6 tickets per buyer per performance including held and confirmed quantities, one nonterminal hold at a time. Database time after locks determines expiry.
- [x] **Pricing:** INR in paise, no additional demo fees; freeze published layout/capacity/prices and snapshot booking terms.
- [x] **Payment failure/retries:** One simulated payment attempt per hold; definitive failure releases inventory and another purchase needs a new hold. Unknown outcomes are recovered without duplicate attempts.
- [x] **Late success:** Never reclaim expired/released seats; persist late simulated success and idempotent simulated compensation, separately from booking status.
- [x] **Release/cancellation:** Buyers can release a hold before checkout; checkout/confirmed cancellation and real refunds remain outside this release.

All eight revised checklist groups were approved by the user’s “approve all” on 2026-10-23. This closes D-04 and the detailed D-02 selection rules, and accepts the complete schema/profile refinements. Existing scope/stack approvals remain valid. Cloud spending and real payments are outside this approval.

## Design evidence

| Deliverable | File | What it resolves |
| --- | --- | --- |
| Accepted enduring decision | [ADR-005](adr/005-hold-payment-lifecycle.md) | Concrete rules, alternatives, and consequences |
| Full relation/field review | [Database schema](database-schema.md) | 20 complete table definitions, explicit membership/cardinality, privacy and snapshot boundaries |
| Data/state design | [Domain and state machines](domain-and-state-machines.md) | Hybrid schema, invariants, transitions, lock order, time, retries, and recovery |
| API contract | [REST contract](api-contract.md) | Requests/responses, ownership, errors, idempotency, seat-map freshness |
| Identity boundary | [Security and identity](security-and-identity.md) | Seeded demo access, server sessions, CSRF, and role/ownership checks |
| Failure coverage | [Concurrency/failure matrix](testing/concurrency-and-failure-matrix.md) | 45 planned scenarios plus five paper walkthroughs |

## Completion and next milestone

M1 is complete: the revised design was reviewed for consistency and the user approved all eight rule groups. At M1 completion, runtime/database/concurrency tests were Not run. M2 now records executed subsets in the failure matrix and its verification report; the remaining M3 boundaries are still unrun. Numeric performance targets and delivery/budget constraints remain deferred; cloud and Redis are unchanged from the existing roadmap.

M2 implements the minimal vertical slice: local scaffold and migrations, identity/contact profile and seeded venue/event/map, exact-seat or standing hold, simulated checkout, persisted status, and basic buyer/admin UI with initial ownership tests. M3 supplies the full failure matrix. No application dependencies, migrations, or services were created in M1.

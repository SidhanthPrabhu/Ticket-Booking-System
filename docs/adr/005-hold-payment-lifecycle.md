# ADR-005: Hold, payment, and recovery rules

Date: 2026-10-23. Decision: D-04 and remaining D-02 allocation details.
Status: Accepted — user replied “approve all” to the revised eight-item checklist on 2026-10-23; see [approval evidence](../decisions.md#m1-approval--2026-10-23).

## Context and options

The approved UI needs numbered seats and standing quantities. Expiry, payment, and overlapping selections must share one durable authority. Options include extending holds during payment or keeping one fixed deadline; releasing on payment failure or allowing another attempt; and supporting one pool or a mixed-tier cart.

## Accepted decisions

| Rule | Recommendation | Rationale / consequence |
| --- | --- | --- |
| Hold duration | 10 minutes from database decision time; cap at performance start; no extension on checkout or refresh | Bounded allocation lifetime; payment must finish before the same deadline |
| Purchase limit | At most 6 tickets per buyer per performance, counting confirmed tickets plus allocated live holds; one nonterminal hold per buyer/performance | Limits repeated holds and duplicate purchases; expired allocations must be released before replacement |
| Selection boundary | One section/tier inventory pool per hold and booking; all selected seats or the entire standing quantity succeed together | Both modes appear on the map; mixed-tier/section checkout is deferred |
| Pricing | INR, integer paise; no added fees in the demo; freeze inventory/layout/prices after publication; snapshot totals on hold and booking | Deterministic, explainable checkout; no dynamic price changes in this release |
| Clock and equality | Database wall clock sampled after all business locks; eligible only when decision time is strictly before expiry | At equality, expiry wins; avoids using transaction-start time after a lock wait |
| Checkout | One payment attempt and one booking per hold; payment starts only on an explicit buyer action; no deadline extension | Retries query/replay the same workflow |
| Failure | Definitive simulated payment failure releases the entire hold and marks booking failed | To retry the purchase, select/create a new hold; an unknown outcome remains pending |
| Late success | Record simulated success but never resurrect expired/released inventory; require durable simulated compensation | Booking remains expired/failed; show payment/compensation separately |
| Buyer release | Buyer may release an ACTIVE hold; no buyer cancellation after checkout starts or confirmation | Avoids introducing refund/cancel workflows into the first slice |
| Recovery | Database inbox plus polling worker; compensate and recover idempotently | Rebuild progress from persisted records after a process crash |

The six-ticket limit is per authenticated account, not proof of real-person fairness. A checkout started near expiry can expire; the UI must warn using the original deadline.

## Consequences and validation

The fixed deadline can cause late simulated successes to require compensation. This is an intentional failure case, not a real-money refund system. Additional payment attempts, mixed carts, per-event configurable limits, cancellations, or new currencies require a replacement decision and updated tests.

The revised [complete schema](../database-schema.md) adds user contact/profile fields, venues, immutable booking snapshots, explicit typed audit links and a payment-conflict relation. The user subsequently accepted these and all eight updated rule groups in [m1-review.md](../m1-review.md). The schema re-review request alone was not acceptance; the later explicit “approve all” provides the approval evidence.

Detailed [domain design](../domain-and-state-machines.md), [API](../api-contract.md), [auth boundary](../security-and-identity.md), and [race/crash matrix](../testing/concurrency-and-failure-matrix.md) specify the accepted design on paper. No migration, application, payment integration, or correctness test has run. M1 is complete; M2 implementation is ready to begin.

Supersedes: none; refines [ADR-004](004-seat-map-and-hybrid-inventory.md). Revisit after failure-test evidence or a changed checkout requirement.

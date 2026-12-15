# M1 domain and state design

Date: 2026-10-23. Status: Accepted design — revised M1 checklist approved on 2026-10-23. M2 implements this protocol; [verification and limits](testing/m3-concurrency-and-recovery.md) distinguish tested flows from unrun M3 races.

## Domain and schema blueprint

The [complete schema specification](database-schema.md) is the source for all 20 tables, fields, types, nullability, constraints, and relationship cardinalities. This overview names the main responsibilities; it is not a complete column list. IDs are UUIDs; timestamps are timezone aware; money is in integer minor units.

| Record | Main fields / responsibility | Relationship and enforcement intent |
| --- | --- | --- |
| users | full_name, email, optional phone_e164, password_hash, role, account_status, profile_version, timestamps | Unique normalized email; phone is contact data, not a unique login credential |
| sessions | user_id, token_hash, csrf_token_hash, expires_at, revoked_at | Many sessions per user; active-user/expiry checks |
| venues | name, structured address, country, timezone, created_by | Reusable locations; each performance freezes a location snapshot |
| events | title, description, category/language, cover image, created_by | One event has many performances |
| performances | event_id, venue_id, schedule, status, configuration_version, map/stage, venue_snapshot | Publication freezes configuration; configuration_version is layout_version |
| sections | performance_id, label, allocation_mode, map geometry, display_order | One initial pool per section; mode distinct from tier |
| tiers | performance_id, label, description, color, display_order | One tier can label multiple pools; name/color do not establish allocation mode |
| inventory_pools | performance/section/tier/mode, unit_price_minor, currency, capacity/available/held/confirmed | Composite FKs enforce performance/mode membership; capacity equation |
| performance_seats | pool_id, fixed SEATED mode, row/seat labels, coordinates, state, current_hold_id | One owner per seat row; same-pool owner FK; no seats in standing pools |
| holds | buyer/performance/pool/mode, quantity, prices, state, deadline, transition timestamps/reason | One nonterminal hold per buyer/performance; price equations and membership |
| hold_items | hold/pool/mode, seat or standing quantity, label snapshots | Mode-specific checks, distinct seats and one standing item; parent membership FKs |
| bookings | reference, hold/buyer/performance/pool, status, totals, contact and performance snapshots | One per hold; same buyer/performance/pool; later profile edits cannot rewrite old contacts |
| booking_items | booking/hold/hold_item links, labels, quantity and line price | Exact source-item provenance and immutable confirmation terms |
| payment_attempts | booking/hold, provider/reference, status, amount/currency, failure/timing fields | One per booking/hold; composite FK binds the pair |
| simulator_outcomes | attempt, stable event ID/outcome/amount, due_at, delivery diagnostics | One immutable outcome per attempt; durable restart source |
| payment_events | claimed reference, nullable resolved_attempt_id, event ID/hash, amount/outcome, processing diagnostics | Unique provider/event ID; unknown claims can be quarantined without an invalid FK |
| payment_event_conflicts | original_event_id, observed hash/normalized claims/reason | Preserve original event and deduplicate contradictory-delivery evidence |
| compensations | attempt_id, amount/currency, state, reason/reference, completion/retry metadata | One full simulated compensation per attempt |
| idempotency_records | buyer/operation/key, request fingerprint, response status/body, completion time | Scoped unique key; no unfinished placeholder committed by service |
| transition_history | typed target FKs, actor, from/to state, reason, request/source-event references | Exactly one actual FK target; same-transaction append; no freeform PII |

The schema specification is implemented in versioned SQL migrations. Check constraints enforce same-row relationships; composite foreign keys enforce record membership. Seat-item counts, cross-table state/counter agreement, buyer totals, and price snapshot agreement require transaction services and reconciliation tests; do not claim that a CHECK constraint scans other tables.

Use a partial unique index for one hold with state ACTIVE or CHECKOUT_PENDING per buyer/performance. Do not use a clock-dependent index predicate: expired-but-unreleased holds still occupy this slot. The worker or a targeted expiry transaction releases them before another create attempt. Keep idempotency records for the initial demo lifetime; do not silently expire a key and later execute it again.

## Inventory invariants

1. Per pool, `capacity = available + held + confirmed`, with nonnegative integer counters.
2. For seated pools, configured capacity equals the fixed number of sellable performance_seat rows; counters reconcile with seat states.
3. AVAILABLE seats have no current_hold_id; HELD and BOOKED seats reference the allocating hold. BOOKED owners are CONFIRMED holds. A performance-seat row has only one current owner.
4. The sum of held allocations includes expired-but-unreleased holds. Their allocation persists until an atomic release, but their deadline makes checkout invalid.
5. A hold's selected seats all belong to its pool and performance; quantity equals distinct selected seat count. Standing holds have no seat IDs.
6. Failed/expired/released holds own no current allocations; confirmed holds retain their seats or confirmed standing quantity. Historical hold_items survive release and are not a uniqueness rule for current ownership.
7. One hold produces at most one booking and payment attempt. A confirmed booking has a succeeded payment attempt and CONFIRMED hold in the same committed outcome.
8. Payment success can exist without a confirmed booking only as a recorded late/invalid success requiring compensation; display this explicitly.
9. Buyer confirmed quantity plus allocated nonterminal holds for a performance never exceeds 6 under the proposed policy.

Derive reconciliation counts in one read-only REPEATABLE READ transaction; separate queries in unrelated snapshots can report false discrepancies. Never repair mismatches by guessing which seat owner to delete. Emit an operational error and preserve evidence.

## States and valid transitions

```mermaid
stateDiagram-v2
    [*] --> ACTIVE: atomic hold commit
    ACTIVE --> CHECKOUT_PENDING: explicit checkout before deadline
    ACTIVE --> RELEASED: buyer releases before checkout
    ACTIVE --> EXPIRED: deadline reached
    CHECKOUT_PENDING --> CONFIRMED: success decided before deadline
    CHECKOUT_PENDING --> RELEASED: definitive payment failure before deadline
    CHECKOUT_PENDING --> EXPIRED: deadline reached
    CONFIRMED --> [*]
    RELEASED --> [*]
    EXPIRED --> [*]
```

| Aggregate | Transition | Conditions and atomic effects |
| --- | --- | --- |
| Hold | new → ACTIVE | Sale open, performance in future, buyer within limit, entire selection free; available→held; persist items and idempotent response |
| Hold / booking / attempt | ACTIVE → CHECKOUT_PENDING / new PENDING / new PENDING | Owner request before deadline; create exactly one booking, items, attempt, and durable simulator outcome; inventory unchanged |
| All three | CHECKOUT_PENDING → CONFIRMED / PENDING → CONFIRMED / PENDING → SUCCEEDED | Matching trusted event; decision before deadline; held→confirmed; seats HELD→BOOKED |
| All three | CHECKOUT_PENDING → RELEASED / PENDING → FAILED / PENDING → FAILED | Definitive matching failure before deadline; held→available; seats freed |
| Hold / booking | ACTIVE or CHECKOUT_PENDING → EXPIRED / PENDING → EXPIRED if booking exists | Decision at or after deadline; release once; a PENDING attempt may remain unresolved |
| Hold | ACTIVE → RELEASED | Owner releases before deadline; release once; if deadline already reached, persist EXPIRED instead |
| Attempt / compensation | PENDING → SUCCEEDED / new REQUIRED | Success after hold expiry/release; first perform overdue release if needed; no seat reacquisition, booking stays EXPIRED/FAILED |
| Attempt | PENDING → FAILED | Late failure after expiry/release; no inventory effect or booking regression |
| Compensation | REQUIRED → COMPLETED | Idempotent simulated compensation; one durable record per attempt |

Booking is created at checkout, not during a bare hold. A terminal hold never returns to ACTIVE or CONFIRMED. Booking terminal states never regress; compensation is a separate payment dimension. Only one terminal simulator outcome exists per attempt. A conflicting event for an already terminal attempt is quarantined for investigation rather than replacing the accepted outcome. Duplicate semantic outcomes with new delivery IDs have no second side effect. Verify event amount, currency, reference, and outcome against the immutable simulator_outcomes record before processing. A duplicate event ID with different payload must not overwrite or disable a valid original event; preserve the original and append a sanitized conflict audit entry. Unknown attempts or inconsistent fresh events are quarantined.

## Time and transaction protocol

Use READ COMMITTED for mutations with explicit row locks. Every mutation path (API, worker, payment handler) follows this order:

1. For buyer API mutations, reserve/lock the scoped idempotency record. Identical retries wait for and replay the committed response; conflicting payloads return conflict. Workers do not acquire these rows later.
2. Lock the buyer row with `FOR NO KEY UPDATE`. It serializes the one-hold rule and cumulative six-ticket check across API instances.
3. Lock the inventory_pool row. For future multi-pool work, sort IDs; current design permits only one pool.
4. Lock the hold if it exists, then selected/current-owned performance_seat rows sorted by ID.
5. Lock existing payment_attempt, booking, inbox/compensation records in that order, where relevant. Checkout also validates expected_profile_version while holding the buyer lock and copies contact fields into the new booking. No inbox/attempt claim lock is taken before the buyer/pool locks.
6. Sample `clock_timestamp()` once after business locks and revalidate the complete precondition set. For confirmation, `decision_time < expires_at`; equality or later requires expiry. Create deadline = minimum(decision_time + 10 minutes, performance start). Sales close stops new holds; existing holds retain their persisted deadline.
7. Apply valid transitions, counter/seat changes, history, and response/event processing state; commit on the same pg client. Expose success only after commit.

Candidate identifiers may be read without locks to find immutable buyer/pool/hold roots, then must be revalidated inside the locked transaction. Publication freezes layout/price/capacity and sale configuration; no catalog-edit locks race with active booking paths. Two requests for different pools by the same buyer still serialize through the buyer row. This deliberately favors simplicity over maximum throughput.

The decision-time check is the transition's logical ordering point; a transaction that decides before expiry may commit shortly after it. A worker waits for the same locks and then observes the committed state. Do not promise that the browser timer's zero exactly matches commit time. Keep transactions short: proposed lock_timeout 1 second and statement_timeout 3 seconds; set idle-in-transaction protection; never perform network/payment waits while holding locks.

Retry only aborted deadlock/serialization transactions (40P01/40001), at most 3 total attempts with jitter, re-evaluating time/eligibility on each attempt. Exhaustion or lock timeout returns retryable 503 with Retry-After. Do not retry business conflicts automatically. Unknown commit outcome requires lookup/replay using the same key, not a new operation. These timeout values are initial configuration, not measured SLOs.

## Idempotency and sold-out paths

Canonical fingerprints include operation/API version, performance/pool, sorted distinct seat IDs or standing quantity, expected unit price/currency, checkout expected_profile_version, and relevant resource IDs. Reject duplicate seat IDs rather than silently deduplicating them. Authenticate and authorize before replay; scope keys to the authenticated buyer and operation.

Commit successful mutations and deterministic domain errors (e.g. sold out) with their stored responses. If an expired hold is discovered, persist its expiry/release and an error response in the same transaction; returning a domain error must not throw away that cleanup. System/DB failures roll back, including any provisional key reservation, and are not cached as final outcomes. Historical replay returns the original response/deadline even after expiry; subsequent GET supplies current status. A different choice needs a new key.

## Simulator, inbox, and recovery

No real payment provider is integrated. Checkout writes a stable simulator outcome (success/failure plus due_at) inside its transaction. A configured demo/test profile chooses on-time success, definitive failure, or late success; the public buyer cannot submit a success event or arbitrary paid amount.

The simulator worker delivers immutable events through an internal service, keyed by stable event_id/attempt_id. Persist inbox receipt in a short transaction; asynchronous processing acquires business locks in the global order. Workers select candidate IDs without holding inbox locks, then re-check status after business locks. Multiple workers may discover the same candidate; serialized validation and unique constraints make the second a no-op. No external side effect exists between simulator outcome creation and receipt; restart can redeliver it.

Worker default poll interval: 1 second, bounded batches (100 candidates), with oldest due work first and separate expiry/inbox/compensation scans to avoid starvation. Interval is scheduling intent, not a recovery guarantee. Index nonterminal holds by expiry, PENDING inbox rows by receipt, and REQUIRED compensations by age. A late success can itself expire/release its hold in the same transaction without waiting for the expiry scan.

| Crash boundary | Durable recovery source |
| --- | --- |
| Before hold/checkout transaction commit | Rollback leaves no partial allocation, payment attempt, or outcome; same-key retry is safe |
| Commit succeeds, HTTP response lost | Idempotency response plus owner GET supplies the logical result |
| Checkout committed, worker not invoked | simulator_outcomes holds due work; restart delivers it |
| Event persisted, not processed | PENDING inbox scan retries |
| Finalization transaction interrupted | Outcome/state changes roll back together; inbox remains pending |
| Finalization committed, delivery repeated | Event uniqueness and terminal state guards return existing outcome |
| Compensation required, worker stopped | REQUIRED record is retried; completion is a unique durable simulated action |

Unknown payments remain pending until a durable simulator outcome is recovered; no elapsed timer invents failure. Expiry may release inventory independently. Unexpected missing/conflicting simulator records are surfaced for operator investigation. Real provider integration would require signed callbacks, independent provider lookup, external idempotency, and a revised compensation design.

## Technical basis and limits

The locking proposal follows [PostgreSQL row locks and deadlocks](https://www.postgresql.org/docs/18/explicit-locking.html). `clock_timestamp()` differs from transaction-start timestamps; see [PostgreSQL current date/time](https://www.postgresql.org/docs/18/functions-datetime.html). Cross-table assertions need more than row CHECKs; see [PostgreSQL constraints](https://www.postgresql.org/docs/18/ddl-constraints.html). All statements in a transaction must use [one node-postgres client](https://node-postgres.com/features/transactions).

M2 provides initial runtime evidence for this design; it does not complete concurrency/crash proof. The [matrix](testing/concurrency-and-failure-matrix.md) specifies required evidence.


M5 lock-mode clarification: buyer-row non-key locks are compatible with FK KEY SHARE taken by idempotency/session/history INSERTs. Competing buyer mutations still serialize. Using FOR UPDATE here created a reproducible FK-lock upgrade cycle under simultaneous same-buyer requests (H-019). Buyer primary keys/email remain immutable through these runtime paths; a future key-edit/delete operation requires reviewing these lock assumptions. Inventory pool/hold/seat locks retain their existing modes.

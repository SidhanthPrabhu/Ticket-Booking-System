# M1 concurrency and failure matrix

Date: 2026-10-23. Status: M2 runtime subsets executed; M3 synchronized races/crash boundaries remain planned. See [M2 evidence](m2-booking-slice.md).

References: [domain invariants and protocol](../domain-and-state-machines.md), [API](../api-contract.md), [ADR-005](../adr/005-hold-payment-lifecycle.md). M2 supplies an initial vertical slice; M3 completes this failure coverage before scale claims.

## Test method

Use a real PostgreSQL instance, migrated/seeded from a clean state, independent application connections, and barriers at meaningful transaction boundaries. Run multi-instance cases in separate API processes sharing one database. Do not use an in-memory mutex or mocked transaction to validate database races. Assert all allocation details and durable history in one consistent reconciliation snapshot.

Fixtures: a seated VIP pool with known row/seat IDs; a standing pool with capacity 5; a second performance reusing seat labels; at least two buyers plus a separate admin. Override the six-ticket cap only in explicitly separate load-test fixtures, never to conceal purchase-limit failures. Inject process termination, lock waits, event delay/duplication, and lost responses at documented hooks. Time-boundary tests must coordinate against database time or an explicitly isolated test clock adapter; changing the browser clock is not evidence.

For each future run record exact revision, environment/dependency versions, fixture, synchronization hooks, commands, repetitions, result, logs, and reconciliation output. A planned scenario is not a passed test. Preserve failures in [hurdles](../hurdles.md) only when observed.

## Scenarios and expected outcomes

| ID | Trigger / controlled boundary | Expected evidence | Stage | Result |
| --- | --- | --- | --- | --- |
| C-01 | Two buyers race for the same last seat | Exactly one hold owns it; other gets conflict; one counter transfer | M3 | Not run |
| C-02 | Overlapping seat sets [A,B] and [B,C] | One full selection succeeds; loser retains neither seat; no partial allocation | M3 | Not run |
| C-03 | Simultaneous standing requests exceed capacity | Sum of granted quantities ≤ 5; no negative available count | M3 | Not run |
| C-04 | Separate API processes contend on one pool | Same allocation invariants hold without shared memory | M3 | Not run |
| C-05 | Same create key/payload sent concurrently | Same resource IDs and response; one hold and counter change | M3 | Not run |
| C-06 | Same key with changed seats, quantity, target hold, or price | IDEMPOTENCY_CONFLICT, no second mutation | M2/M3 | Partial — M2 create-key replay/conflicting selection; wider checkout/resource variants M3 |
| C-07 | Different buyers reuse identical key strings | Isolated key scopes, no response/data leakage | M2 | Passed — M2 buyer/operation key isolation |
| C-08 | Duplicate seat IDs, wrong pool/performance/mode, quantity mismatch | Validation rejection; no allocation or payment | M2 | Passed — M2 invalid selections and cross-performance/pool rejection |
| C-09 | Concurrent creates by one buyer for different pools of same performance | One nonterminal hold; cumulative limit cannot be bypassed | M3 | Not run |
| C-10 | Buyer already owns 5 confirmed tickets, requests 2 | Limit rejection; request for 1 may succeed; another performance independent | M3 | Partial — M2 cumulative 5+2 rejection / final 1 allowed; wider concurrency M3 |
| C-11 | Confirmation and expiry worker race | Before-deadline success may confirm; otherwise expire and compensate success; never both confirm and release | M3 | Not run |
| C-12 | Begin transaction before expiry, deliberately wait on lock until after | Post-lock database time rejects confirmation; transaction-start time is not used | M3 | Not run |
| C-13 | Decision time equals persisted deadline | Ineligible; expiry release is exactly once | M3 | Not run |
| C-14 | Expiry worker stopped beyond deadline | No valid checkout; stale allocation remains unavailable until recovery; restart releases once | M3 | Partial — M2 overdue GET/checkout cleanup; delayed-worker race M3 |
| C-15 | Checkout begins just before deadline | Original expiry unchanged; payment finishing later cannot resurrect selection | M3 | Not run |
| C-16 | Success delivered after expiry and seat sold to another buyer | New owner untouched; old booking EXPIRED, old payment SUCCEEDED, compensation REQUIRED then COMPLETED | M3 | Passed — M2 sequential expiry/resale/late-success/full compensation |
| C-17 | Duplicate event ID and same payload | One receipt/outcome; no duplicate booking, transfer, or compensation | M3 | Passed — M2 sequential duplicate inbox receipt/process |
| C-18 | Duplicate semantic success with another delivery ID | Event retained/deduped by terminal attempt; no second side effect | M3 | Passed — M2 terminal semantic duplicate with new event ID |
| C-19 | Conflicting outcome or duplicate event ID with changed amount/payload | Quarantine/audit; existing success never regresses; allocation unchanged | M3 | Partial — M2 same-ID changed amount retains original/conflict; broader contradictions M3 |
| C-20 | Event amount/currency/attempt is wrong or unknown | Quarantine; no confirmation; operator diagnostic without secrets | M3 | Partial — M2 wrong amount/unknown reference; full currency/outcome combinations M3 |
| C-21 | Definitive payment failure vs unknown/delayed response | Failure releases and marks FAILED; unknown stays pending until recovered/expired | M2/M3 | Passed — M2 pending then definitive failure with release |
| C-22 | Crash after checkout commit, before simulator invocation | Stable due outcome survives; restart yields one booking/payment result | M3 | Partial — M2 graceful app restart and due-outcome recovery; injected kill M3 |
| C-23 | Crash after inbox receipt, before finalization | Pending inbox retries and reaches a valid durable outcome | M3 | Not run |
| C-24 | Crash mid-allocation or mid-finalization transaction | All related writes roll back; no half-filled hold/items/counters/history | M3 | Partial — observed SQL-failure rollback/reconciliation; injected process crash M3 |
| C-25 | Commit succeeds but HTTP response lost | Same-key retry returns stored result; owner GET retrieves current state; no second payment | M3 | Partial — M2 same-key replay and owner GET; dropped transport response M3 |
| C-26 | Two workers discover the same expiry/inbox/compensation item | Global business lock order; one state change, others no-op; no decrement twice | M3 | Not run |
| C-27 | Crash during/after simulated compensation commit | REQUIRED survives rollback or COMPLETED replays; one compensation record | M3 | Partial — M2 repeated completion is safe; injected crash M3 |
| C-28 | Deliberate lock timeout/deadlock and exhausted retry budget | Bounded 503/Retry-After; no partial state or cached transient failure; deadline rechecked | M3 | Not run |
| C-29 | Buyer release races with checkout/expiry | One eligible transition; no release of checkout/confirmed inventory; repeat terminal release safe | M3 | Partial — M2 sequential release/checkout state guards; synchronized race M3 |
| C-30 | Retry original hold key after expiry | Original hold/deadline replayed; no fresh allocation; new request needs new key | M3 | Not run |
| C-31 | Another buyer reads/changes/replays someone else's hold/booking | 404/no mutation; keys/session IDs cannot bypass ownership | M2 | Passed — M2 foreign-owner read/mutation/replay rejection |
| C-32 | Browser forges admin role, payment success, buyer ID, or missing CSRF | Rejected; only authenticated role/internal simulator can authorize | M2 | Passed — M2 identity/role/success/CSRF/Origin forgery rejection |
| C-33 | Admin edits/publishes stale draft or mutates published inventory | Version conflict or rejection; no layout/price drift | M2 | Passed — M2 full draft replacement, version conflict, publish replay/freeze |
| C-34 | Same physical seat label at different performances | Independent allocations; seat from wrong performance rejected | M2/M3 | Passed — M2 independent performance seat labels and cross-performance rejection |
| C-35 | Seat map becomes stale between read and Reserve | Backend conflict explains unavailable selection; no misleading success; user refresh/reselect path | M2/M3 | Partial — M2 stale set rejection/atomicity/replay; browser conflict/race M3 |
| C-36 | Keyboard selection, tier legend, selected count, standing selector | Clear labeled states/prices and quantity agreement; no reliance on color alone | M2 | Passed — M2 Chromium keyboard selection, tier/state legend, quantity and refresh |
| C-37 | Sales close while an existing hold remains before its expiry | New holds rejected; eligible existing checkout follows original deadline | M3 | Passed — M2 real-time sales close preserves existing hold eligibility |
| C-38 | Application/notification/AI side component unavailable | Committed booking remains retrievable; AI/notification never determines confirmation | M3/later | Not run |
| C-39 | Reconciliation after each race and after restarts | Pool equation, seat ownership, item totals, attempt/booking uniqueness all match one DB snapshot | M3 | Partial — M2 reconciliation after every case/restart; race suite M3 |
| C-40 | Own-profile phone/name update, invalid number, stale version or attempted role/email change | Normalize valid optional phone; reject invalid/forbidden fields and stale writes; only owner can read/update | M2 | Passed — M2 phone/profile ownership/version/forbidden fields |
| C-41 | Profile edit races with checkout, or profile/venue directory changes after booking | Stale checkout contact version conflicts; accepted booking contact/performance snapshots remain unchanged | M2/M3 | Partial — M2 stale checkout version and immutable snapshots; concurrent edit race M3 |
| C-42 | Insert mismatched performance/pool/mode, seat owner, hold item, booking buyer or payment booking/hold references | Actual composite FKs/CHECKs reject invalid relationships; valid seated/standing transactions still commit | M2/M3 | Partial — M2 actual mode/performance/owner/buyer/item/attempt FKs; exhaustive chain matrix M3 |
| C-43 | Unknown attempt reference or conflicting same-ID payment delivery | Unknown claim can be quarantined with null resolved FK; original event remains unchanged; conflict evidence retained once per hash | M3 | Passed — M2 null-FK unknown quarantine and one conflict per hash |
| C-44 | Audit row with zero/multiple/missing targets, invalid actor relation or wrong target kind | FK/exactly-one-target checks reject it; valid transition/audit append remains atomic | M2/M3 | Passed — M2 zero/multiple/missing targets, wrong kind and invalid/missing actor |
| C-45 | Inspect profile/booking/public catalog/availability/admin response fields and logs | Own contact only where permitted; no passwords/session hashes/other buyer phones; profile has no unearned verified status | M2 | Passed — M2 DTO privacy assertions and sanitized logging inspection |

## M1 paper review (not executed tests)

- Overlap: the pool row serializes [A,B] and [B,C]; the second transaction rechecks both seats after acquiring locks and cannot keep a free subset.
- Deadline lock wait: decision time is sampled after locks, so a transaction started earlier cannot confirm using an outdated start timestamp.
- Late success after resale: terminal hold guards prohibit seat reacquisition; only payment/compensation fields change.
- Crash after checkout: simulator_outcomes was committed with the attempt, so recovery need not guess whether an external invocation occurred.
- Buyer limit race: both requests lock the same buyer before their pools, so they cannot independently pass a stale cumulative limit check.

The full [schema review](../database-schema.md) adds field-level and composite-FK scenarios C-40–C-45.

These historical walkthroughs are design evidence only. Current runtime evidence is recorded in the scenario results and M2 report; no synchronized M3 race/crash result is implied.

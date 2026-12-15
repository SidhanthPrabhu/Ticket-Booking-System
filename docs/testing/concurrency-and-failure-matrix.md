# Concurrency and failure matrix

Created: 2026-10-23. Updated: 2026-10-24. Status: M3 controlled concurrency/recovery complete. Future notification/AI checks remain deferred in C-38. See [M2 evidence](m3-concurrency-and-recovery.md) and [M3 synchronization, commands and results](m3-concurrency-and-recovery.md).

References: [domain invariants and protocol](../domain-and-state-machines.md), [API](../api-contract.md), [ADR-005](../adr/005-hold-payment-lifecycle.md). M2 supplies an initial vertical slice; M3 completes this failure coverage before scale claims.

## Test method

Use a real PostgreSQL instance, migrated/seeded from a clean state, independent application connections, and barriers at meaningful transaction boundaries. Run multi-instance cases in separate API processes sharing one database. Do not use an in-memory mutex or mocked transaction to validate database races. Assert all allocation details and durable history in one consistent reconciliation snapshot.

Fixtures: a seated VIP pool with known row/seat IDs; a standing pool with capacity 5; a second performance reusing seat labels; at least two buyers plus a separate admin. Override the six-ticket cap only in explicitly separate load-test fixtures, never to conceal purchase-limit failures. Inject process termination, lock waits, event delay/duplication, and lost responses at documented hooks. Time-boundary tests must coordinate against database time or an explicitly isolated test clock adapter; changing the browser clock is not evidence.

For each run record exact revision, environment/dependency versions, fixture, synchronization hooks, commands, repetitions, result, logs, and reconciliation output. A planned scenario is not a passed test. Preserve failures in [hurdles](../hurdles.md) only when observed.

## Scenarios and expected outcomes

| ID | Trigger / controlled boundary | Expected evidence | Stage | Result |
| --- | --- | --- | --- | --- |
| C-01 | Two buyers race for the same last seat | Exactly one hold owns it; other gets conflict; one counter transfer | M3 | Passed — M3 one-seat fixture; three ordered independent-process races per full suite |
| C-02 | Overlapping seat sets [A,B] and [B,C] | One full selection succeeds; loser retains neither seat; no partial allocation | M3 | Passed — M3 three [A,B]/[B,C] races; loser retains no item/seat |
| C-03 | Simultaneous standing requests exceed capacity | Sum of granted quantities ≤ 5; no negative available count | M3 | Passed — M3 three standing 3+3/capacity-5 races; held=3, available=2 |
| C-04 | Separate API processes contend on one pool | Same allocation invariants hold without shared memory | M3 | Passed — M3 actual HTTP against distinct Nest processes/backends; PostgreSQL blocking asserted |
| C-05 | Same create key/payload sent concurrently | Same resource IDs and response; one hold and counter change | M3 | Passed — M3 concurrent create and checkout same-key replay; one hold/booking/attempt/outcome |
| C-06 | Same key with changed seats, quantity, target hold, or price | IDEMPOTENCY_CONFLICT, no second mutation | M2/M3 | Passed — M2 selection/quantity canonicalization plus M3 concurrent changed selection, checkout price/profile/target conflicts |
| C-07 | Different buyers reuse identical key strings | Isolated key scopes, no response/data leakage | M2 | Passed — M2 buyer/operation key isolation |
| C-08 | Duplicate seat IDs, wrong pool/performance/mode, quantity mismatch | Validation rejection; no allocation or payment | M2 | Passed — M2 invalid selections and cross-performance/pool rejection |
| C-09 | Concurrent creates by one buyer for different pools of same performance | One nonterminal hold; cumulative limit cannot be bypassed | M3 | Passed — M3 same buyer, distinct API processes/pools; one live hold after buyer-lock contention |
| C-10 | Buyer already owns 5 confirmed tickets, requests 2 | Limit rejection; request for 1 may succeed; another performance independent | M3 | Passed — M3 five confirmed + racing final ticket; 5+2 rejected, cap six; other performance allows five independently |
| C-11 | Confirmation and expiry worker race | Before-deadline success may confirm; otherwise expire and compensate success; never both confirm and release | M3 | Passed — M3 forced success-first/expiry-first and failure-first/expiry-first interleavings; one terminal hold transition |
| C-12 | Begin transaction before expiry, deliberately wait on lock until after | Post-lock database time rejects confirmation; transaction-start time is not used | M3 | Passed — M3 real pre-deadline transaction blocked past DB deadline for checkout/payment/release; create rechecks sales closure |
| C-13 | Decision time equals persisted deadline | Ineligible; expiry release is exactly once | M3 | Passed — M3 isolated exact-deadline adapter for checkout/payment/release/expiry; one expiry transfer |
| C-14 | Expiry worker stopped beyond deadline | No valid checkout; stale allocation remains unavailable until recovery; restart releases once | M3 | Passed — M3 stopped polling, effective overdue state with allocation retained, new worker process releases once |
| C-15 | Checkout begins just before deadline | Original expiry unchanged; payment finishing later cannot resurrect selection | M3 | Passed — M3 isolated checkout decision 1 ms before original deadline; late outcome cannot reacquire inventory |
| C-16 | Success delivered after expiry and seat sold to another buyer | New owner untouched; old booking EXPIRED, old payment SUCCEEDED, compensation REQUIRED then COMPLETED | M3 | Passed — M2 and M3 expiry/resale/late success; new owner retained, REQUIRED then COMPLETED compensation |
| C-17 | Duplicate event ID and same payload | One receipt/outcome; no duplicate booking, transfer, or compensation | M3 | Passed — M3 concurrent receipt/delivery and worker processing retain one logical outcome |
| C-18 | Duplicate semantic success with another delivery ID | Event retained/deduped by terminal attempt; no second side effect | M3 | Passed — M2/M3 new-ID semantic duplicate after success causes no second transition |
| C-19 | Conflicting outcome or duplicate event ID with changed amount/payload | Quarantine/audit; existing success never regresses; allocation unchanged | M3 | Passed — M3 concurrent same-ID changed payload retains one conflict; contradictory outcome quarantines without regression |
| C-20 | Event amount/currency/attempt is wrong or unknown | Quarantine; no confirmation; operator diagnostic without secrets | M3 | Passed — M3 amount/currency/reference/outcome mismatches quarantine; no allocation change |
| C-21 | Definitive payment failure vs unknown/delayed response | Failure releases and marks FAILED; unknown stays pending until recovered/expired | M2/M3 | Passed — M2 unknown stays pending; M3 definitive failure competes with expiry, releases once, no compensation |
| C-22 | Crash after checkout commit, before simulator invocation | Stable due outcome survives; restart yields one booking/payment result | M3 | Passed — M3 checkout SIGKILL immediately after COMMIT, before response/delivery; new process tick settles one durable workflow |
| C-23 | Crash after inbox receipt, before finalization | Pending inbox retries and reaches a valid durable outcome | M3 | Passed — M3 SIGKILL after durable inbox receipt before delivery acknowledgment; restart redelivers and processes once |
| C-24 | Crash mid-allocation or mid-finalization transaction | All related writes roll back; no half-filled hold/items/counters/history | M3 | Passed — M3 SIGKILL during allocation, checkout, payment finalization and expiry inventory writes; rollback/history atomicity checked |
| C-25 | Commit succeeds but HTTP response lost | Same-key retry returns stored result; owner GET retrieves current state; no second payment | M3 | Passed — M3 real socket loss after create/checkout/release COMMIT; exact stored response/replay header and owner GET |
| C-26 | Two workers discover the same expiry/inbox/compensation item | Global business lock order; one state change, others no-op; no decrement twice | M3 | Passed — M3 two worker processes discover/contend on expiry, inbox, compensation and delivery; single logical transition |
| C-27 | Crash during/after simulated compensation commit | REQUIRED survives rollback or COMPLETED replays; one compensation record | M3 | Passed — M3 compensation SIGKILL before/after COMMIT; REQUIRED rollback or COMPLETED replay, processing_attempts=1 |
| C-28 | Deliberate lock timeout/deadlock and exhausted retry budget | Bounded 503/Retry-After; no partial state or cached transient failure; deadline rechecked | M3 | Passed — M3 actual lock/statement timeout, deadlock and serialization abort; injected three-attempt exhaustion; 503/Retry-After, reusable key and deadline recheck |
| C-29 | Buyer release races with checkout/expiry | One eligible transition; no release of checkout/confirmed inventory; repeat terminal release safe | M3 | Passed — M3 checkout-first/release-first/expiry-first lock contention and terminal guards |
| C-30 | Retry original hold key after expiry | Original hold/deadline replayed; no fresh allocation; new request needs new key | M3 | Passed — M3 original create key replays old resource/deadline after expiry; replacement needs a fresh key |
| C-31 | Another buyer reads/changes/replays someone else's hold/booking | 404/no mutation; keys/session IDs cannot bypass ownership | M2 | Passed — M2 foreign-owner read/mutation/replay rejection |
| C-32 | Browser forges admin role, payment success, buyer ID, or missing CSRF | Rejected; only authenticated role/internal simulator can authorize | M2 | Passed — M2 identity/role/success/CSRF/Origin forgery rejection |
| C-33 | Admin edits/publishes stale draft or mutates published inventory | Version conflict or rejection; no layout/price drift | M2 | Passed — M2 full draft replacement, version conflict, publish replay/freeze |
| C-34 | Same physical seat label at different performances | Independent allocations; seat from wrong performance rejected | M2/M3 | Passed — M2 independent performance seat labels and cross-performance rejection |
| C-35 | Seat map becomes stale between read and Reserve | Backend conflict explains unavailable selection; no misleading success; user refresh/reselect path | M2/M3 | Passed — M3 Chromium network barrier lets another buyer commit selected seat first; conflict, refresh, clear/reselect and reserve succeed |
| C-36 | Keyboard selection, tier legend, selected count, standing selector | Clear labeled states/prices and quantity agreement; no reliance on color alone | M2 | Passed — M2 Chromium keyboard selection, tier/state legend, quantity and refresh |
| C-37 | Sales close while an existing hold remains before its expiry | New holds rejected; eligible existing checkout follows original deadline | M3 | Passed — M2 real-time sales close preserves existing hold eligibility |
| C-38 | Application/notification/AI side component unavailable | Committed booking remains retrievable; AI/notification never determines confirmation | M3/later | Passed for current components — M3 originating API SIGKILL/worker absence leave confirmed booking readable elsewhere; future notification/AI outage checks deferred until those components exist |
| C-39 | Reconciliation after each race and after restarts | Pool equation, seat ownership, item totals, attempt/booking uniqueness all match one DB snapshot | M3 | Passed — M3 every scenario/restart and isolated browser flow reconciles inventory/history; corruption detection and tied/reversed audit-time regression |
| C-40 | Own-profile phone/name update, invalid number, stale version or attempted role/email change | Normalize valid optional phone; reject invalid/forbidden fields and stale writes; only owner can read/update | M2 | Passed — M2 phone/profile ownership/version/forbidden fields |
| C-41 | Profile edit races with checkout, or profile/venue directory changes after booking | Stale checkout contact version conflicts; accepted booking contact/performance snapshots remain unchanged | M2/M3 | Passed — M3 both profile-edit/checkout lock orders; stale version conflicts or original phone snapshot persists after edit; M2 venue snapshot regression retained |
| C-42 | Insert mismatched performance/pool/mode, seat owner, hold item, booking buyer or payment booking/hold references | Actual composite FKs/CHECKs reject invalid relationships; valid seated/standing transactions still commit | M2/M3 | Passed — M2 actual membership/mode/owner/buyer/attempt checks plus M3 tier/performance, section/performance and booking/hold/item provenance chain rejections |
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

These historical walkthroughs remain design evidence. Current executed results are in the scenario rows and the linked M3 report, including exact barriers, repetitions, failed attempts and limits. Future notification/AI parts of C-38 are deferred; no throughput or host/database power-loss guarantee is implied.

## M4 verifier follow-up

[M4](m4-performance-baseline.md) exposed a three-second reconciliation timeout at 882 holds/4,746 history rows. Aggregate/join history checks replace repeated correlated scans without changing C-39's causal-path rules or the snapshot/timeout. The full 108-case regression (including C-39 corruption/tied-time checks), scaled old/new corruption-equivalence checks, nine Chromium flows and every M4 load/recovery reconciliation passed afterward. This supplements the historical M3 evidence; it does not rewrite its executed snapshot or add a throughput promise to this failure matrix.

## M5 extension — buyer FK lock compatibility

M5 adds a deterministic simultaneous-idempotency-reservation case: two independent processes complete distinct idempotency INSERTs for the same buyer before either requests the buyer lock. This is a different interleaving from M3's ordered buyer races. Both FOR UPDATE upgrades returned 503 before the fix; FOR NO KEY UPDATE preserves buyer serialization while allowing FK KEY SHARE, yielding one 201 plus one ACTIVE_HOLD_EXISTS 409. H-019 retains the before/after process trace and source. A separate real exhausted-pool HTTP case verifies retryable dependency classification. Final M5 evidence also tests production-container routing/authentication and Redis failure boundaries; see [M5 protocol/results](m5-multi-instance-and-redis.md). Historical M3 source/results remain unchanged.

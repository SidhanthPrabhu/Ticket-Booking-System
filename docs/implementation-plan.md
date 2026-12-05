# Implementation plan and progress

Updated: 2026-12-05. **M9 is Done** under [ADR-010](adr/010-hosted-release-topology.md) (Option A zero-spend hosted release: Vercel Hobby + Render Free + Supabase Free + Cloudflare Turnstile Free). Live HTTPS smoke checks (`7/7`), 1-click demo checkout settlement via embedded worker, live Cloudflare Turnstile concierge hold, immutable policy provenance link, sanitized Admin Operations telemetry, and hosted Supabase `db:reconcile` all passed. M0–M9 are Done ([M9 release evidence](testing/m9-release-evidence.md) · [M8 evidence](testing/m8-forecasting.md) · [M7 local demo evidence](testing/m7-local-completion.md)).

The user authorized moving to M1 on 2026-10-23 after accepting the scope/stack and adding the seat-map requirement. The M0 planning baseline is carried forward; unsupplied scheduling/budget constraints and numerical performance SLOs are deferred, not silently filled in. The user approved all eight revised M1 checklist items on 2026-10-23. M1 is complete. M2 source, migrations and UI are implemented; runtime and packaged-demo verification passed as recorded below.

## Learning resources — required for every milestone

Maintain [the milestone learning guide](learning-guides.md) as part of milestone work. Add preparation at milestone start, update it when new concepts or hurdles are covered, and review it before marking that milestone Done. Use articles, online guides and YouTube lectures only; no books or book chapters. Include a reading order, what to focus on, relevant project code/design and a small understanding checkpoint. Record the update in the journal. Project completion does not imply the user has studied the resources.

As of 2026-10-25, M0–M2 resources are backfilled, M3 resources cover its executed concurrency/recovery work, M4 resources cover the executed baseline and actual SQL/orchestration hurdles, M5 resources cover its executed experiments, and M6 resources now cover implemented retrieval and observed evaluation failures. Model setup/evaluation and M7–M9 remain pending/deferred work. Project completion does not imply personal reading or mastery.

## Post-M2 dependency maintenance — 2026-10-24

Investigated and resolved the user's installation warnings as [H-009](hurdles.md#h-009-dependency-install-reported-three-high-severity-findings). Updated Zod to 4.6.7 with compatible API error mapping, scoped a Multer 2.5.0 override to the Nest platform package, regenerated the lockfile and recorded four reviewed exact-version install-script approvals. Clean install/current audit, API/web typecheck, formatting, all 30 Jest cases, production image build and all five Chromium cases passed; see [the maintenance evidence](testing/2026-10-24-dependency-security.md). Updated the learning guide with audit interpretation, overrides, migration and script-policy resources. M2 stays Done; M3 remains Ready, not started. No accepted booking rule or stack choice requires approval again.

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
| M3 | Real-database concurrency, idempotency, expiry/payment races, restart, overlapping seat-set conflicts, standing capacity, and reconciliation tests | Done — 71 M3 PostgreSQL cases passed twice; 108 full regressions, 9 Chromium flows, build/type/format, inventory/history reconciliation; [evidence](testing/m3-concurrency-and-recovery.md) |
| M4 | One-instance baseline with raw results, workload/hardware disclosure, and inventory reconciliation | Done — 18 load runs + 3 repeated recovery trials; 116,532 responses, zero system errors/timeouts; per-run inventory/history reconciliation; [evidence](testing/m4-performance-baseline.md) |
| M5 | Multi-instance tests; evaluate Redis caching/shared rate limiting with measured benefit and outage tests | Done — 45 load trials, 12 limiter bursts, 3 recovery trials; [evidence](testing/m5-multi-instance-and-redis.md) |
| M6 | Versioned policy corpus, evaluated source-backed Q&A, exact citations and abstention; free-form synthesis explicitly deferred | Done — user-approved revised scope; [177 regressions, 13 Chromium flows, 120-case replay](testing/m6-completion-evidence.md) |
| M7 | Evaluated local buyer concierge with explicit hold-only approval and [bot-protection acceptance](bot-protection-plan.md) | Done in the approved local scope — guided search, exact hold confirmation, isolated live Turnstile and local shared-proxy tests passed. Production rollout deferred to M9 |
| M8 | Reproducible seven-day ticket-sales experiment, baseline comparison and admin review | Done — versioned synthetic data and results, chronological validation, holdout and stress cohorts, 199 Jest tests and 15 Chromium flows. [Evidence](testing/m8-forecasting.md) |
| M9 | Reproducible release, demo, evidence, and limitations; Option A zero-spend hosted topology ([ADR-010](adr/010-hosted-release-topology.md)), CI hardening, and [M7/M9 production rollout gate](bot-protection-plan.md#m9-production-rollout-gate) | Done — live hosted demo deployed & verified (`7/7` smoke checks, live Turnstile concierge hold, checkout settlement, telemetry, Supabase `db:reconcile`). [Evidence](testing/m9-release-evidence.md) |

D-04 is resolved during M1 before implementing the booking engine. D-05 does not block the core booking milestones. No delivery dates or numeric performance claims are established.

## M1 deliverables and exit

- [Review and approval checklist](m1-review.md).
- [ADR-005: lifecycle and selection rules](adr/005-hold-payment-lifecycle.md) — Accepted.
- [Complete database schema](database-schema.md) — all 20 tables with field types/nullability, references, constraints and index intent; reviewed after the user flagged missing contact fields.
- [Domain/state model](domain-and-state-machines.md) — schema blueprint, invariants, locking/time semantics, simulator/recovery.
- [REST API contract](api-contract.md) and [identity boundary](security-and-identity.md).
- [Concurrency/failure matrix](testing/concurrency-and-failure-matrix.md) — 45 scenarios; M2 subset evidence now recorded separately from unexecuted M3 work.

The design walkthrough covers overlapping seats, lock-wait expiry, late success after resale, checkout crashes, and concurrent buyer limits. Documentation consistency/link checks are the only executed verification in this milestone. M1 is Done after the explicit revised-checklist approval. M2 implements the accepted vertical slice; its runtime subset is recorded in the updated matrix and M2 evidence. Unexecuted concurrency/crash work remains explicit.

## M7 completion and deferred rollout

The user chose to finish M7 as a local demo. Closing checks cover the local proxy, dialog accessibility semantics and keyboard flow, and the previously accepted live widget hold. Hosted traffic, production thresholds, monitoring, real-widget accessibility on the release deployment, and public activation belong to M9. Preserve the 75-attempt Gemini ledger and its recorded disposition.

See the [request-budget report](testing/m7-request-budgets.md), [mock verification report](testing/m7-human-verification.md) and [concierge verification report](testing/m7-concierge.md) for measured and exercised behavior.

## M8 completion

The model comparison used 204 fictional events with an event-disjoint chronological split. The admin view shows where the nearest-neighbor forecast improved and where the baseline performed better. Live forecasting requires approved aggregate sales history and a fresh evaluation. The dataset generator, evidence, learning checkpoints and verification results are recorded in the [M8 report](testing/m8-forecasting.md).

## M6 planning checklist — 2026-10-25

| Task | Status / evidence |
| --- | --- |
| Inspect local history/status and live remote before edits | Done — clean entry; M5 `191c559f9884a0f0e4ed3a4eb3e1e6079427e900` matches live remote main; no later local commit or tracked/untracked work at entry |
| Review accepted design, ADR-007 and M5 final evidence | Done — 45 load trials, 12 limiter bursts, three recovery trials, 111 regressions and nine Chromium flows retained as M5 evidence |
| Prepare D-05 scope, authority/versioning, privacy/tools, provider/cost, baseline and evaluation | Accepted — user “yes approved” to [all six revised groups](m6-d05-review.md#d-05-review-checklist) |
| Maintain checked learning preparation, hurdles and journal | Updated — M6 preparation, H-021 source-authority finding and dated planning journal |
| Accept D-05 and implement collection/retrieval/Q&A | D-05 accepted; fifteen policy documents, additive storage, retrieval/citations and buyer UI implemented |
| Execute M6 retrieval/model evaluations and completion checks | Initial 120-case retrieval evaluation, corrected regression replay, full regression and new targeted checks recorded in the linked evidence; packaged browser 12/12, final full regression 141/141 and static/reconciliation checks passed. Model evaluation pending by explicit user instruction |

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

## Post-M2 product extension — 2026-10-24

User-authorized scope is recorded in [ADR-007](adr/007-event-studio-and-booking-contact.md): immediate seating/checkout dialogs, refreshed discovery, categories and promotion banners, mandatory new-booking phone, admin booking/contact views, arc seating with flexible capacities and venue management. Implementation and acceptance verification are complete. Closing verification: 37 Jest cases (32 PostgreSQL, 3 client, 2 layout), all eight Chromium flows, type compilation, formatting and production image build passed. The loading-state focus issue found during browser verification is fixed and covered by a deterministic regression. See [extension evidence](testing/event-studio.md). Learning guide, schema/API/identity docs, hurdles and journal are updated with this work. This is a post-M2 product extension; M3's controlled race/crash matrix remains Ready, not started.

## M3 deliverables and exit — 2026-10-24

| Task | Status / executed evidence |
| --- | --- |
| Independent API processes, real PostgreSQL and deterministic barriers | Done — actual HTTP, distinct backends/processes, PostgreSQL blocking predicate; last-seat/overlap/standing races repeat three times per suite |
| Concurrent idempotency, buyer caps and contact snapshots | Done — same/different payload keys, one workflow, cross-pool buyer locking, cumulative/performance limits, both profile/checkout orders |
| Time, payment, expiry, release and worker competition | Done — real post-lock deadline/sales checks, isolated exact equality, both success/failure orderings, simultaneous polling/delivery/processing/compensation |
| Process crash, lost responses, recovery and retries | Done — SIGKILL around transaction/receipt/compensation boundaries; socket loss for create/checkout/release; actual timeout/deadlock/serialization plus injected retry exhaustion |
| Reconciliation and discovered defects | Done — consistent inventory and durable state paths after every database/browser case; fixed timestamp-ordering defect in new checker (H-015); deterministic tied/reversed-time regression |
| Closing checks | Done — 108/108 full regressions (103 PostgreSQL, 3 client, 2 layout), unchanged 71/71 M3 repeat, 9/9 Chromium in 43.2 s, production build, typecheck, formatting and 51 source hashes |
| Matrix, hurdles, journal, learning guide and cleanup | Done — reviewed actual evidence and failed attempts; disposable tmpfs databases/networks removed; existing demo volume untouched |

[Full M3 evidence](testing/m3-concurrency-and-recovery.md), [reviewed machine-readable results](testing/m3-results.json), [source manifest](testing/m3-source.sha256) and [matrix](testing/concurrency-and-failure-matrix.md) record boundaries/repetitions/limits. These are application-process correctness tests, not PostgreSQL host-power-loss or scaling claims. Future notification/AI checks in C-38 remain deferred until those components exist. Accepted decisions including ADR-007 are preserved; no M4, cloud, commit or push work was performed.

## M4 deliverables and exit checks

| Check | Current status / evidence |
| --- | --- |
| Inspect existing work, accepted design and M3 evidence | Done — clean starting tree at `444cb6f`; accepted decisions retained |
| Reproducible isolated single-instance stack and dataset | Implemented — `compose.m4.yaml`, `scripts/perf/run-m4.sh`, guarded `scripts/perf/m4.ts`; demo volume and pre-existing test DB preserved |
| Repeated reads, seated/standing holds, checkout and hot contention | Done — 3 repetitions × 3 profiles × 2 concurrency levels; 116,532 raw responses retained |
| Natural-deadline expiry and stopped-worker recovery | Done — 3 repeated trials, each 64 expired holds/32 expired bookings/32 completed compensations; initial delayed trial also retained |
| Separate conflicts/errors, pending acceptance/confirmation | Implemented — exact-code classification, raw statuses and settled database counters |
| Database activity, lock waits, generator limits, dataset/software/hardware disclosure | Implemented — SQL snapshots, sampled waits, resource observations and environment record |
| Inventory and durable-history reconciliation after every measured run | Done — 18 load + 18 warmup + 3 final recovery + 3 worker-stopped snapshots all clean |
| Investigate observed bottlenecks/fix defects | Done — H-016 query fix verified at baseline scale; H-017 dependency-free bounded runner verified by repeated recovery; before/after evidence retained |
| Correctness and packaged feature checks after implementation change | Passed — 108 regressions, 9 Chromium flows with per-flow reconciliation, build/type/format and scaled default-timeout reconciliation |
| Reviewed results, raw retention, exact commands/hashes, learning/hurdles/journal/ignore update | Done — [M4 report](testing/m4-performance-baseline.md), reviewed JSON, raw evidence, manifests and maintained learning/hurdles/journal/ignore records |

M4 marked Done only after all repetitions, reconciliation, evidence review and cleanup checks passed. The disposable M4 stacks/volume are removed; original demo volume and pre-existing M2 test database remain. M5/Redis/multiple API instances/cloud/commit/push remain outside this request.

## M5 deliverables and exit — 2026-10-25

| Check | Executed evidence |
| --- | --- |
| Git/design/M3/M4 review, isolation and demo preservation | Passed — M4 committed/pushed at `9353c63`; clean initial tree; guarded disposable M5 database |
| Comparable no-Redis one/two-API behavior and resources | Passed — single, dual equal-total and dual added-resource controls; request routing reaches both instances |
| Cross-instance authentication, ownership, replay, buyer/contact rules and contention | Passed — production-container checks, bootstrap on A/login on B/revocation, 72 process concurrency cases |
| Repeated load/cache/limiter/outage attribution | Passed — 45 load trials, 296,966 responses, zero system errors/timeouts; 10,967 accepted pending checkouts all confirmed after drain |
| Cache stale/invalidation/privacy/unavailable/recovery | Passed — public-only prototype, observed expiry/stale envelope rejection, generation invalidation, outage trials, same-API-process reconnect; no adoption benefit established |
| Shared limiter and explicit failure policy | Passed — 12 bursts/1,200 requests, 502 expected 429s, shared budget probes; fail-open incidence and normal-load cost retained; product default off |
| PostgreSQL durable expiry/recovery with Redis absent | Passed — three trials, 192 expired holds, 96 expired bookings/late successes/completed compensations, zero confirmations |
| Inventory/history reconciliation and raw review | Passed — 108 primary snapshots plus correctness/CLI checks; independent complete-matrix validation |
| Defect investigation and before/after evidence | Passed — H-018 interceptor, H-019 FK buyer-lock/pool classification, H-020 uncertain-key/429; failed attempts/source/traces retained; complete matrix repeated after server fix |
| Final package/regressions/UI/static checks | Passed — 111/111 regressions, 9/9 Chromium, build/app+harness types/formatting; final server JS byte-identical to measured server |
| Resources, commands, source/evidence, learning/hurdles/journal/ignore | Passed — 71 delivered/57 measured source hashes, 766 evidence hashes, complete raw validation, 252 local links, ignore/whitespace checks and milestone resources reviewed |
| Cleanup | Passed — disposable stacks/volume removed, demo volume intact; no running containers, no staging/commit/push/cloud/M6 work |

[Report](testing/m5-multi-instance-and-redis.md), [reviewed results](testing/m5-results.json), [checks](testing/m5/checks.json) and [raw evidence](testing/m5/raw) distinguish final-source trials, pre-fix results and deliberately failed probes. Catalog caching is not adopted; shared limiting remains an optional evaluation prototype. Default demo stays PostgreSQL-only. Numerical settings remain experiments, not accepted product policy. M5 is Done after all execution, evidence, documentation and cleanup checks passed. M6 was not started at M5 close; its subsequently authorized planning is tracked above.

## M6 retrieval delivery — current execution scope

[ADR-008](adr/008-policy-question-answering.md) records the explicit D-05 acceptance and subsequent user instruction to build retrieval while leaving model evaluation pending. Fifteen immutable versioned policy chunks, operator-only hash/provenance import, atomic activation/supersession, scoped PostgreSQL search, buyer-authenticated questions, public exact citations and buyer Policy help UI are implemented. No booking rules, demo data or default Redis settings changed. [Evidence](testing/m6-policy-retrieval.md) retains initial failures, 120 synthetic cases, strict relevance/false-refusal limits and corrected replay. M6 remains **In progress**, with model and fresh independent review/quality acceptance pending.

M6 retrieval closing checks: final full regression **141/141 (241.174 s)**, packaged Chromium **12/12 (40.0 s)**, production build, typecheck, formatting, per-case/per-flow and closing inventory/history reconciliation passed. Published-source hashes match the recorded M5 commit and twelve packaged application/corpus paths match the host. Isolated test/browser stacks are removed; original demo volume and M5 evidence remain intact. No model setup/evaluation, spending, M7, staging, commit or push. Full M6 remains **In progress**; initial held-out failures and corrected replay are explicitly distinguished, with fresh independent review and generated-answer acceptance pending.

## M6 controlled Gemini execution — later user authorization

[ADR-009](adr/009-gemini-free-tier-evaluation.md) records the user's Free Tier setup confirmation. Key/model discovery succeeded without exposing credentials. Ten pilot plus 23 fresh responses passed structural validation; the next attempt failed and stopped the run, with no retry or fallback. The planned fresh repetitions remain incomplete. Agent review found one critical ticket/hold unit-fidelity error despite a valid citation. [Full denominators/outputs](testing/m6-gemini-evaluation.md) preserve this **failed/incomplete acceptance**, not a completed M6.

Local verification: **162/162 regressions (361.135 s)** with mocked provider HTTP and clean reconciliation. Diagnostics-only changes after the stopped live run pass **25 adapter tests**, app typecheck, strict standalone runner compilation and formatting; no further API calls. Buyer API/UI source remains extractive, with earlier packaged-browser evidence unchanged. Isolated Gemini PostgreSQL services are cleaned up, original demo data preserved, no billing changes/paid fallback/M7/staging/commit/push. Model correctness/completeness, repeated/fresh negative cases and independent human review remain open.

Concrete next refinement is prepared as `ticketflow-grounded-v2-units` plus the observed-error regression fixture. It is locally checked but **not model-evaluated**. No new live request followed the v1 failure, and M6 is not Done.

## M6 bounded v2 continuation — explicitly authorized

Executed four regression and twenty balanced cases once, with eight supported/twelve local negatives. The revised prompt fixes the observed ticket/hold unit error. Agent manual review retains two completeness failures (compensation and mandatory checkout phone); HTTP 503 stopped the final case without retry. Twelve additional attempts, lifetime ledger 46. Historical evidence preserved; [v2 evidence](testing/m6-gemini-v2-evaluation.md) distinguishes structural, entailment, completeness and provider availability. Adapter tests 25/25, types and strict runner compilation passed. Independent human review, broader repeats and buyer generation remain pending.

## M6 v3 continuation — 2026-11-07

Prepared human review sheet, received partial human grading, checked official booking-practice references and reaffirmed strict expiry with the user. V3 completeness prompt ran 3/6 regressions: two corrected omissions pass, third lacks required uncertain-workflow qualifier and citation. All three calls succeeded; acceptance stop, no retry. Ledger 49. Frozen broader evaluation and round-review gates prepared but not executed. Types, strict script checks and 26 adapter tests pass. Evidence, learning guides, hurdles and journal updated; M6 remains in progress.

## M6 V4 continuation — 2026-11-07

User authorized focused uncertainty refinement; six regressions pass. Original broader run stopped manually after frozen-rubric review, with raw report and all reservations retained. User explicitly accepted question-relevant qualifications prospectively. Reused six unchanged regressions with provenance, froze a budget-fitting sixty-case fixture and shared the original v4 call allowance. New broader run stopped on genuine false abstention at case five; zero complete rounds, ledger 66. [Evidence](testing/m6-gemini-v4-evaluation.md). Demo data, accepted booking rules, partial human review and older evidence preserved. M6 remains in progress.

## Gemini selection — latest user direction, 2026-11-07

User confirms local inference is infeasible and selects Gemini. Continue within the existing Free Tier/no-spending boundary; no local-model downloads/comparison, weight training or paid tuning. Model preference does not remove the observed false-abstention failure. The next engineering task is to inspect selected evidence/relevance and prepare a bounded Gemini evaluation of a substantive change, preserving the fixed rubric and stop-on-failure behavior. Human review and completed broader/repeated quality evidence remain required. No new model calls were made when recording this decision.

## Bot-protection readiness track — user request, 2026-11-07

Added [automated-traffic/booking-abuse protection plan](bot-protection-plan.md) as a gate before M7 booking actions. Existing M6 remains in progress; M7 actions are not started. Propose shared server-side budgets and risk-triggered Turnstile Free verification, with replay/outage/multi-instance/accessibility tests and separate privacy/configuration review. Current Redis experiment stays off; booking invariants and demo data unchanged. User requested scope, while provider/threshold details and activation remain proposed. Checked learning resources added; no runtime/provider calls or deployment.

## M6 final close — 2026-11-07

User explicitly approved **“Complete source-backed M6; defer synthesis (Recommended)”** after reviewing the concrete tested-deliverable/synthesis-scope distinction. This supersedes only the M6 generation exit requirement, not any booking rule. Delivered immutable source/provenance collection, scoped PostgreSQL retrieval, conservative topic evidence selection, cited-extract buyer UI, source views and abstention; no buyer text leaves the app. Final verification passes **177/177 regressions**, **13/13 Chromium flows**, both inspected 60-case replays, build/types/format and clean reconciliation. Initial/intermediate failures retained.

Gemini operator adapter/evaluations remain available under free-tier controls, with request/returned model identities recorded, per-answer review gates and lifetime ledger **75**. V5/V6 failed and V7 is paused for semantic discussion; free-form synthesis has not passed. Completed M6 is explicitly the revised source-backed scope. Learning guide, hurdles, decisions, journal, source/evidence hashes and cleanup reviewed. Original demo data and older evidence preserved; no staging/commit/push/spending/M7 or bot implementation.

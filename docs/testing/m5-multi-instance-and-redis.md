# M5 — Multi-instance behavior and Redis evaluation

Date: 2026-10-25. Status: **M5 complete**. Final execution, package, documentation/hash and cleanup checks passed. M6, cloud provisioning and commit/push are outside this work.

## Starting point and isolation

Initial tree clean, HEAD and verified remote main `9353c6313ffd482f3cd4c9ca26f36ac48630a20b` (M4 committed/pushed). Reviewed accepted ADRs including ADR-007, complete schema/state/API/identity/architecture, M3 process/lock/crash/recovery evidence and M4 reviewed results, raw requests/SQL/locks/plans, before/after source and manifests. M4's reconciliation and dependency-free recovery fixes remain. No mutation of existing demo data.

`infra/compose/compose.m5.yaml` uses project `ticketflow-m5`, database **ticketflow_m5** on host **perf-db**, its own network/volume and no published ports. The driver checks configured hostname/database and actual database name before truncation. The old demo volume is never mounted. Regression/Chromium databases are separate disposable tmpfs stacks. Initial running-container list was empty. The Redis port is internal only; no paid resources exist.

## Comparison design

The application, worker, durable PostgreSQL rules and dataset are identical across cohorts. Request routing is explicit generator-side round-robin over `api` and `api-b`, per HTTP request with no session affinity or retries. `X-API-Instance` is set by configured production instances and retained on every request; per-run instance counts prove both receive traffic. This measures explicit routing across processes, not a separately deployed reverse proxy's throughput, health failover or network load balancer.

| Cohort | API resources | DB / worker / generator | Redis | Interpretation |
| --- | --- | --- | --- | --- |
| single | 1 × 1 CPU, 512 MiB | 2 CPU/768 MiB + 0.5 CPU/256 MiB + 1 CPU/512 MiB | Stopped | Contemporary M4-like c32 control |
| dual-equal | 2 × 0.5 CPU, 256 MiB each | Same | Stopped | Same aggregate API resources; two pg pools rather than one |
| dual-added | 2 × 1 CPU, 512 MiB each | Same | Stopped | Adds 1 CPU/512 MiB; not an equal-resource optimization |
| cache | 2 × 0.5 CPU, 256 MiB each | Same | 0.25 CPU/128 MiB | Cache-only; adds Redis resources to dual-equal |

Aggregate allocated limits including generator: single/dual-equal **4.5 CPU, 2,048 MiB**; dual-added **5.5 CPU, 2,560 MiB**; cache **4.75 CPU, 2,176 MiB**. Shared memory is PostgreSQL's 128 MiB setting, within its memory cap. Limits are quotas, not reserved cores. Redis maxmemory is 64 MiB with **noeviction**, no disk persistence. Optional flags default off and the existing demo Compose topology is unchanged.

Hardware, exact dependencies/images and packaged hashes are under `m5/environment.json`, `m5/images.txt`, `m5/image-source.sha256`. Source manifests identify an uncommitted snapshot. Each API/worker keeps pg max 12 connections, 3 s connect/statement bounds, 1 s lock timeout, 5 s idle transaction bound, three deadlock/serialization attempts; dual API maximum becomes 24 plus worker/generator pools. PostgreSQL max connections/shared buffers/fsync/synchronous commit are recorded in raw runtime metadata.

## Workloads and evidence rules

Reuse M4's fixture/workload implementation: 512 buyers/sessions, one admin/venue, 48 published performances, each 240 seated + 1,000 standing places (96 pools, 11,520 seats, 59,520 total capacity), same prices/categories/relative dates; hot profile is one performance, two seats and six standing places. Catalog/map/privacy DTOs and all accepted booking rules stay intact.

At **32 concurrent journeys**, each cohort runs three repetitions of reads, mixed and contention, **5 s warmup + 30 s measured admission**, then admitted-journey tail and separate drain. This selects M4's c32 workloads; c8 is not remeasured and no scaling curve is claimed. Closed model, zero think time, sequential requests within journeys, no automatic retries. Same ten-journey mix: reads 10% each catalog/promotions/event/map + 60% availability; mixed 10% each catalog/promotions/event/map, 20% availability, 10% each seated release/standing release/seated checkout/standing checkout; hot 50% seated and 50% standing hold attempts with release after success. Journey mix differs from HTTP response mix. Login/password hashing is excluded through fixture sessions; every authenticated request still checks PostgreSQL session/role/CSRF/Origin.

Every warmup and measured run drains/reconciles in a read-only REPEATABLE READ snapshot. Accepted 202 PENDING checkouts, confirmed bookings at end snapshots and confirmed after drain remain separate. Only SEATS_UNAVAILABLE/INSUFFICIENT_CAPACITY are normal load business conflicts. Rate trials additionally identify deliberate ACTIVE_HOLD_EXISTS responses; RATE_LIMITED 429s have their own class. Any unexpected status/code, 5xx, client failure or timeout fails after raw retention. Deliberate negative correctness probes are assertions, not load-error statistics.

Raw requests retain relative monotonic start/duration, endpoint, status/code/classification, bytes, serving instance/cache/limiter flags. SQL totals/reset boundaries, ~100 ms lock/blocker samples, cumulative DB statistics, post-run plans, durable settlement timestamps, generator CPU/RSS/event-loop overhead and timestamped Docker counters are retained. Nearest-rank percentiles are per operation/outcome. Monitoring can miss short waits; SQL times sum parallel work, not wall time. Cumulative DB counters have flush lag. Throughput includes conflicts and the admitted tail; drain is excluded and reported separately.

## Cache boundaries

Opt-in `CATALOG_CACHE=redis`. Only public GET `/events` (all query parameters in key), `/promotions`, `/events/{id}` and `/performances/{id}/map`. Key: `tf:catalog:v1:{generation}:{sha256(originalUrl)}`; generation is `tf:catalog:v1:generation`. No private session/profile/booking/admin/operations/availability body is cached. Public queries cannot supply buyer identity. Invalid/missing responses are never cached. HTTP responses remain no-store and get fresh request IDs.

Cache-aside entries contain public body plus absolute `until`, set before the DB read, **5,000 ms** age budget and Redis PXAT. Reject expired/corrupt envelopes even if an artificial Redis TTL is longer. All successful admin mutations increment the shared generation after DB commit; old-generation fills remain unreachable. Out-of-band changes or failed invalidation may remain stale until the absolute age bound; TTL does not silently extend on hit. This bound assumes synchronized, non-regressing host wall clocks; this experiment shares one VM. Availability always reads PostgreSQL and cached catalog never authorizes inventory or terms. No Redis expiry notifications are used.

Redis calls have a 75 ms caller budget, 100 ms connection timeout, 250 ms reconnect delay and offline queue disabled. Cache failure bypasses to PostgreSQL, admin invalidation failure does not undo an already committed change. An in-flight command may complete after caller timeout; absolute PXAT prevents a delayed fill extending entry lifetime. Misses may duplicate DB reads; no distributed fill lock or stampede protection is claimed.

## Shared limiter boundaries

Opt-in `HOLD_LIMITER=redis`; only POST `/holds`, **after authenticated BUYER, CSRF/Origin and idempotency-header validation**. Key `tf:limit:v1:hold:buyer:{authenticated UUID}`. The API never trusts forwarded IP headers or a supplied buyer ID for the key. UUID is pseudonymous server identity; no email/phone/token/body is stored. Separate sessions/instances for one account share the key; separate accounts have independent budgets. This is not real-person fairness or account-creation/bot prevention. No pre-login/IP limiter, waiting room, queue, admission token or new ticket entitlement exists.

Atomic Lua INCR plus PEXPIRE establishes a window from first attempt. Experimental normal/burst settings: **10 hold requests per 10,000 ms per account**; not accepted product policy. The code fallback is 10/1,000 ms, while the recorded Redis runner explicitly sets the 10,000 ms window. Retries and deterministic business errors consume request budget; 429 happens before allocation/idempotency persistence and includes Retry-After. Release, checkout, owner status, logout/admin and worker recovery bypass it. A retry blocked by 429 still uses the original key after waiting; no new logical booking is implied. Adjacent windows can admit two budgets near a boundary.

Redis failure **fails open** after bounded waiting; PostgreSQL still enforces ownership, six-ticket total, one live hold, selection atomicity and durable deadlines. Restart loses volatile budgets, a deliberate availability tradeoff; no exact enforcement guarantee during outage, command ambiguity, memory exhaustion or Redis data loss. In-flight timed-out increments can consume budget even though a request proceeds. noeviction avoids silently evicting counters; memory errors also fail open. A finite burst compares disabled/enabled/outage/recovered results separately from normal traffic overhead.

## Executed checks and findings

- Two production API containers passed shared authentication/revocation, ownership, CSRF, create/checkout replay, seated/standing contention, required phone and six-ticket checks, followed by clean reconciliation.
- Packaged Chromium: **9/9** in 53.2 s, per-flow/final reconciliation clean.
- Corrected-image closing checks: **110/110** regressions in 250.247 s (72 M3/M5 process cases, 33 existing/M5 database cases, five client/layout cases), **9/9** Chromium in 40.2 s, build/app+harness typecheck/formatting and CLI/per-flow reconciliation passed. Final-source measurements are being repeated below.
- H-018: initial async interceptor returned a body instead of an Observable; bootstrap 500 introduced by M5. Fixed and direct bootstrap/login passed. Initial type/build timer conflict and full regression failures retained.
- A subsequent regression was interrupted by premature database cleanup (102 passed/six failed); this is invalid full-suite evidence and is retained separately. The closing full repeat gates reconciliation/cleanup on successful completion.
- First TTL probe saw an old hit after a 5.1 s fixed monotonic sleep. The initial trace and clock diagnostics are retained. Subsequent diagnostics show ordinary ~5 s Redis expiry and matching Node/Redis/PostgreSQL clocks; exact cause of the initial observation is unestablished. Follow-up checks observe actual Redis expiration and retain wall/monotonic/deadline values; no claim that elapsed sleep alone proves expiry.

## Buyer-lock defect and source boundaries

The first complete comparison matrix and three limiter-normal runs used the pre-fix booking lock mode. All 39 load trials had zero HTTP system errors, but a new concentrated same-account 100-concurrent-request burst exposed H-019: one 201, 48 unexpected CONTENTION_RETRY 503s, 51 unexpected INTERNAL_ERROR 500s. The failed driver released the lone hold and reconciled cleanly, then rejected the run. These errors are never reclassified as business conflicts or expected 429s.

The deterministic regression pauses two independent transactions after distinct idempotency INSERTs (both now holding FK KEY SHARE on the buyer) before either attempts FOR UPDATE. Both returned 503 under the unchanged one-second lock timeout. The corrected buyer locks use FOR NO KEY UPDATE consistently in booking/recovery, profile and login paths: buyer mutations still serialize, while FK key-share locks remain compatible. No account key/email mutation exists in these paths. Inventory/hold/seat lock modes, lock order, deadlines, timeout/retry budgets and accepted product rules stay unchanged.

The separate exhausted-pool regression reproduced a 500; exact pinned-driver connection-acquisition timeout messages now map to retryable 503 DEPENDENCY_UNAVAILABLE. Such errors still fail measured runs. Both new regressions pass after the fixes, followed by 110 full regressions and nine final-image Chromium flows. Before source, image identity, failed reports, barrier trace, raw samples and all pre-fix load results are retained in before-fix. The final matrix is repeated with the corrected executable hashes and must be read separately from that archive.

## Results and completion

Final measured results and closing checks passed as recorded below.

## Exact execution entry points

All commands run from repository root with existing private `.env`; no token/password/DSN values are retained. The shell runners contain the exact cohort flags, request routes, repetitions and lifecycle commands. Container-generated tooling uses the lockfile-installed workspace dependencies; compiled API/worker use the recorded production image.

```bash
git status --short --branch
git log -8 --oneline --decorate
git ls-remote origin refs/heads/main
docker compose -f compose.tools.yaml run --rm tools npm install --save-exact redis@5
docker compose -f infra/compose/compose.m5.yaml pull redis
docker compose -f infra/compose/compose.m5.yaml build api
docker compose -f infra/compose/compose.m5.yaml up -d --no-build perf-db migrate
docker compose -f infra/compose/compose.m5.yaml up -d --no-deps --no-build api api-b worker
docker compose -f infra/compose/compose.m5.yaml run --rm --no-deps load npx --no-install tsx scripts/perf/m5.ts verify-multi
docker compose -p ticketflow-m5-checks -f compose.test.yaml run --rm checks sh -c 'npm run db:migrate && npm test -- --json --outputFile=artifacts/m5/regression-closing.json && npm run db:reconcile'
docker compose -p ticketflow-m5-browser -f infra/compose/compose.e2e.yaml -f compose.m5-browser.yaml up -d --no-build db migrate seed api worker web
docker compose -p ticketflow-m5-browser -f infra/compose/compose.e2e.yaml -f compose.m5-browser.yaml run --rm browser
docker compose -p ticketflow-m5-browser -f infra/compose/compose.e2e.yaml -f compose.m5-browser.yaml run --rm --no-deps api npm run db:reconcile
M5_CACHE=redis M5_COHORT=cache-checks docker compose -f infra/compose/compose.m5.yaml up -d --no-deps --no-build redis api api-b worker
M5_CACHE=redis M5_COHORT=cache-checks docker compose -f infra/compose/compose.m5.yaml run --rm --no-deps load npx --no-install tsx scripts/perf/m5.ts cache-checks
# Remove completed checks/browser stacks before qualified load admission.
docker compose -p ticketflow-m5-checks -f compose.test.yaml down
docker compose -p ticketflow-m5-browser -f infra/compose/compose.e2e.yaml -f compose.m5-browser.yaml down
python3 scripts/perf/observe-m5.py
bash scripts/perf/run-m5.sh
# Redis failure runner and final summarizer (executed):
bash scripts/perf/run-m5-redis.sh
python3 scripts/perf/summarize-m5.py
```

The final lock-fix regression uses `regression-after-lock-fix.json`; its production build uses `build-lock-fix.log`. The initial failed/interrupted regressions used `regression.json` / `regression-fixed.json` output names, retained separately; `regression-closing.json` is the qualified full suite. Initial `build.log` failed timer typing; `build-final.log` is the successful packaged build. Clock diagnostic command text is retained in the journal/tool history and its sanitized raw outputs. Formatting/typechecks use the existing Docker tooling service and the same strict TypeScript command as M4 with `scripts/perf/m5.ts` substituted.

### Limiter measurement interpretation

A Redis server can be available while the API takes its fail-open path (readiness, command error or the 75 ms caller budget). Header counts do not distinguish those causes; CPU quotas and event-loop scheduling are possible contributors, not a proven per-call diagnosis. Such requests are explicitly recorded with `X-Rate-Limit: fail-open`; they are not evidence of exact enforcement. Burst results retain counts of allowed, limited and fail-open outcomes. The controlled low-concurrency probe clears only its disposable buyer counter, alternates 12 calls between APIs inside one ten-second window, verifies the first ten reach PostgreSQL and the next two return 429, and records the shared value/TTL. It releases its probe hold and reconciles afterward. This extra probe is outside the 100-request burst throughput/latency/SQL window.

Exactly 90 of 100 responses are required to be 429 when no fail-open occurs. If a caller budget expires, the measured number of additional unthrottled requests must be explained by the recorded fail-open count; at most ten requests can carry `allowed`. This checks the documented availability tradeoff without treating unexpected DB errors/5xx/timeouts as business results. Normal-load fail-open incidence, finite-burst shielding and rate-limit overhead must all inform the retention decision.

### Client retry compatibility

The optional limiter runs before domain idempotency replay. A 429 on a retry cannot settle an earlier response-lost hold request. Closing client review found its generic nonretryable path would drop that pending key. The implemented client correction preserves the exact key through 429; the lost-response → rate-rejection → committed-replay regression passed. This change is in the browser helper only; load HTTP bypasses Next.js/browser code. Separate packaged-image verification and the source boundary are recorded below; no new automatic retry or booking action is introduced.

## Executed final-source results

**45 load trials: 296,966 HTTP responses — 246,246 successful, 50,720 expected seat/capacity conflicts, zero system errors and zero client timeouts.** These exclude warmup, burst/probe and recovery HTTP calls. Accepted checkouts: **10,967 PENDING** workflows; **7,786 confirmed at end snapshots**, all **10,967 confirmed after drain**. The 36 main comparison trials account for 243,562 responses/7,726 accepted checkouts; three separate limiter-normal trials and six cache-outage trials account for the rest. All traffic reaches both API instances in dual cohorts with per-window counts differing by at most one. Reviewed full results, all grouped rows, raw evidence.

| Median HTTP responses/s, c32 × 3 | Single, 1 total API CPU | Dual, 1 total API CPU | Dual, 2 total API CPU | Dual + cache, 1 API CPU + 0.25 Redis CPU |
| --- | ---: | ---: | ---: | ---: |
| reads | 346.5 | 282.1 | 450.5 | 260.0 |
| mixed | 201.5 | 164.7 | 205.9 | 138.7 |
| contention | 165.6 | 141.0 | 200.5 | 123.3 |

Splitting the same aggregate API resources did not improve these finite workloads. Each instance retains its own 12-connection pg pool, increasing possible simultaneous waiters; CPU quotas and scheduling also differ from a single process. These measurements do not isolate a universal cause or prove that all multi-instance deployments behave similarly. Adding a full CPU/512 MiB to the API tier improved read throughput, while mixed rates overlap the single-instance control. Added-resource mixed trials had only **910/2,207** bookings confirmed at end snapshots versus **1,664/2,234** for single; all settled after drain. Added-resource drains reached **18.041 s**, compared with **7.313 s** for single. HTTP acceptance does not establish sustainable confirmation throughput.

The availability seat query remained the top SQL execution-time contributor in every read profile. Hot pool row locks remain prominent in contention; parallel statement/wait sums exceed wall time and sampled waits do not measure exact wait durations. Query plans, backend/wait samples and cumulative DB deltas remain in each run's raw database/plan files. No allocation index/schema/worker tuning is claimed. Cgroup samples from the added-resource cohort show actual throttled periods; they are cumulative, not isolated per-request attribution.

The same-host generator's per-run CPU/RSS/event-loop evidence is retained. Global Docker observations include **both** source series, setup/warmup/drain, verification and idle periods: 1,796 timestamped samples. Target CPU peaks in one-core-percent units were API A 107.87%, API B 100.63%, DB 209.28%, worker 52.79%, Redis 3.13%, generator 105.51%; short samples can exceed quota percentages. These are not per-window bottleneck proof. The generator can constrain/perturb results; no capacity, endurance, production SLO, independent-generator or open-arrival claim is made. Resource scope/counters.

### Cache result and retention decision

Cache read trials recorded **8,611 hits, 736 misses and 615 bypasses** on eligible public responses; mixed recorded **2,515 hits, 734 misses and 122 bypasses**. Availability was never cached. The read median was 260.0 versus 282.1 responses/s without cache; mixed 138.7 versus 164.7, despite adding Redis resources. Ranges overlap and even the no-catalog hot profile varies, so do not infer a normalized causal slowdown. Offloading some public SQL did not show a repeatable overall benefit sufficient to adopt the cache.

**Leave catalog caching off.** The disabled prototype and exact commands remain solely to reproduce this evaluation; Redis is not added to the demo topology. No equal-total-resource Redis speedup is claimed. Stale data, observed expiry, artificially extended stale TTL, cross-instance admin invalidation, private-route exclusion and stalled-command fallback passed. Three cache-outage read/mixed repetitions passed (median 279.8/164.5 responses/s), with PostgreSQL behavior intact. Recovered cache checks passed. A separate warm → stopped Redis → restarted Redis probe served 24 public responses successfully while the API container IDs stayed identical; outage responses bypassed cache and recovered responses hit shared entries.

### Shared limiter result and retention decision

All **12 finite 100-concurrent-request bursts** passed after H-019: **1,200 responses = 12 holds + 686 expected one-live-hold conflicts + 502 expected 429s**, zero system errors/timeouts; each hold was released. Extra serial shared-budget probes and releases are excluded from those burst totals/latency/SQL windows. Disabled/outage trials each persisted 100 replayable domain outcomes; enabled/recovered persisted only 10–26, with session/CSRF authentication still required for every request.

| Phase | 429s by repetition | Fail-open decisions by repetition | Domain idempotency records after burst |
| --- | --- | --- | --- |
| disabled | 0, 0, 0 | 0, 0, 0 | 100, 100, 100 |
| enabled | 75, 90, 88 | 15, 0, 2 | 25, 10, 12 |
| outage | 0, 0, 0 | 100, 100, 100 | 100, 100, 100 |
| recovered | 87, 74, 88 | 3, 16, 2 | 13, 26, 12 |

Six controlled alternating-instance probes independently verified one shared 10-request window: ten calls reached the domain, then two 429s; the shared counter was 12 with a remaining positive TTL below 10 seconds. Same-process limiter reconnection occurred after Redis restart. Parallel enabled/recovered bursts also exposed **38 fail-open decisions out of 600 requests while Redis was up**, so no exact enforcement guarantee is justified. The flags do not establish whether readiness, command error or caller-budget expiry caused each decision. Redis stopped trials failed open for all 300 requests and PostgreSQL retained one live hold. Faster rejection/burst completion is not successful-ticket capacity.

Normal mixed traffic with limiting had median **131.5** versus **164.7** responses/s without Redis, with no 429s; raw allowed/fail-open counts and Redis INFO/SQL evidence retain the cost. **Retain shared limiting as an opt-in experiment only** because the concentrated-account trials demonstrate shared counters and reduced domain writes. Its normal-load cost and fail-open weakness do not justify enabling a product policy by default. Any adoption needs a separate parameter/outage/trust decision; no new approval is requested to finish this evaluation. The accepted six-ticket/one-hold/phone rules remain unchanged.

### Durable recovery without Redis

All three natural-deadline trials passed with Redis unavailable: **192 expired holds, 96 expired bookings, 96 succeeded late payments and 96 completed simulated compensations; zero confirmations**. All 288 enqueue HTTP calls succeeded. No deadline/due-time mutation, test decision clock, Redis TTL notification or real payment was used.

| Trial | Expired holds / expired bookings / completed compensations | p95 expiry / compensation lag ms |
| --- | --- | --- |
| 1 | 64 / 32 / 32 | 5357 / 6837 |
| 2 | 64 / 32 / 32 | 6126 / 7345 |
| 3 | 64 / 32 / 32 | 5805 / 7054 |

Lags include intentional worker absence, Docker/Node startup and polling; they are bounded restart/backlog observations, not outage guarantees. Both APIs accepted the requests; the same production worker recovered PostgreSQL's durable rows. Primary raw validation checks **108 reconciliation snapshots**: 45 load, 45 warmup, 12 burst and six recovery/worker-stopped. Extra cache/auth/ownership and CLI snapshots also reconcile cleanly.

### Final package/source boundary

After measured collection, H-020 adds only RATE_LIMITED to the browser's pending-key preservation list and a lost-response → 429 → exact-key replay client regression. It introduces no automatic retry/action. The measured pre-client-update files and original postprocessor are preserved alongside `measured-source.sha256`; final source has its own manifest. The final image's **11 API/worker/shared-contract JavaScript files are byte-for-byte identical** to the measured image (compiled manifests compare exactly). Thus the browser fix does not change the measured HTTP server code. Browser/client verification is separate from HTTP load evidence; the new retry case mocks client transport while real HTTP 429 behavior is covered by the burst/probe tests.

Closing execution passed: **111/111 regressions in 319.176 s**, final-image **9/9 Chromium** (reported 1.1m), production build, app and strict driver/auth-probe typechecks, formatting, raw completeness validation and packaged-source/compiled-JS equality. Final regression, browser and M5 CLI reconciliations are clean. All disposable M5/checks/browser containers, networks and the M5 volume were removed. No containers remain running, matching entry; the original demo volume remains. The local measured image is retained for reproduction. No staging, commit, push, paid/cloud provisioning or M6 work occurred. Final document/link/ignore/whitespace, 71 delivered-source, 57 measured-source and 766 evidence hash checks passed before M5 was marked Done. Final source hashes, evidence hashes.


## Closing commands and source mapping

The following executed after the initial failure reproductions; logs are retained compressed in `m5/raw` and local originals under ignored `artifacts/m5`.

```bash
# Reproduce the two failures before changing source (retained before-fix reports):
docker compose -p ticketflow-m5-fix-checks -f compose.test.yaml run --rm checks sh -c 'npm run db:migrate && npm test -- --runTestsByPath tests/concurrency.integration.test.ts --testNamePattern="M5 simultaneous" --json --outputFile=artifacts/m5/fk-before.json'
docker compose -p ticketflow-m5-fix-checks -f compose.test.yaml run --rm --no-deps checks npm test -- --runTestsByPath tests/booking.integration.test.ts --testNamePattern='M5 exhausted' --json --outputFile=artifacts/m5/pool-before.json
# After the lock/timeout fixes and targeted + full + browser checks:
docker compose -f infra/compose/compose.m5.yaml build api > artifacts/m5/build-lock-fix.log 2>&1
bash scripts/perf/run-m5.sh > artifacts/m5/run-after-lock-fix.log 2>&1 && bash scripts/perf/run-m5-redis.sh > artifacts/m5/redis-run-after-lock-fix.log 2>&1
bash scripts/perf/close-m5-probes.sh > artifacts/m5/close-probes.log 2>&1
docker tag ticketflow:m5 ticketflow:m5-measured
# Browser-only H-020 correction; API/worker compiled bytes remain unchanged:
docker compose -f compose.tools.yaml run --rm tools sh -c 'npx --no-install prettier --write apps/web/app/api.ts tests/client-retry.test.ts scripts/perf/auth-m5.ts && npm test -- --runTestsByPath tests/client-retry.test.ts && npm run typecheck && npx --no-install tsc --noEmit --strict --esModuleInterop --experimentalDecorators --emitDecoratorMetadata --target ES2022 --module commonjs --skipLibCheck scripts/perf/m5.ts scripts/perf/auth-m5.ts && npm run format:check'
docker compose -f infra/compose/compose.m5.yaml build api > artifacts/m5/build-release.log 2>&1
docker compose -p ticketflow-m5-final-checks -f compose.test.yaml run --rm checks sh -c 'npm run db:migrate && npm test -- --json --outputFile=artifacts/m5/regression-final.json && npm run db:reconcile'
docker compose -p ticketflow-m5-release-browser -f infra/compose/compose.e2e.yaml -f compose.m5-browser.yaml up -d --no-build db migrate seed api worker web
docker compose -p ticketflow-m5-release-browser -f infra/compose/compose.e2e.yaml -f compose.m5-browser.yaml run --rm browser
python3 scripts/perf/summarize-m5.py --complete
# Reconcile before removing only disposable stacks:
docker compose -p ticketflow-m5-release-browser -f infra/compose/compose.e2e.yaml -f compose.m5-browser.yaml run --rm --no-deps api npm run db:reconcile
docker compose -p ticketflow-m5-release-browser -f infra/compose/compose.e2e.yaml -f compose.m5-browser.yaml down
docker compose -p ticketflow-m5-final-checks -f compose.test.yaml down
docker compose -f infra/compose/compose.m5.yaml run --rm --no-deps api npm run db:reconcile
docker compose -f infra/compose/compose.m5.yaml down -v
```

`measured-source.sha256` identifies the final load/worker source. Later changes are only browser helper/client regression, the postprocessing-only complete-matrix validator, post-load probe scripts and documentation. The three modified measured paths map exactly to `measured-web-api.ts.txt`, `measured-client-retry.test.ts.txt`, and `measured-summarize-m5.py.txt` as recorded in `environment.json`. All other measured source hashes still match current paths. `measured-compiled.sha256` and `release-compiled.sha256` compare exactly; `release-image-source.sha256` matches current source. The final source and evidence manifests separately identify the reviewable delivered snapshot.

The 75 ms Redis budget is per call, not a hard real-time request SLO; event-loop scheduling can delay timers and multiple cache operations may occur. Warmup request counts/drain and reconciliation are retained; per-request latency distributions apply to measured windows, not warmup. No new quantitative product policy or performance target is accepted by these experiments.

The ignored generated Next declaration used during measurement is also retained as `measured-next-env.d.ts.txt`; the source-mapping verifier handles it explicitly. Final read-only checks: `python3 scripts/perf/summarize-m5.py --complete`, `python3 scripts/perf/verify-m5-evidence.py`, shell syntax, 252 local Markdown links, nine ignore samples, empty staged diff and Git whitespace. M5 is Done. M6 remains unstarted.

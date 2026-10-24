# M4 — Single-instance performance baseline

Date: 2026-10-24. Status: **M4 complete**. All 18 load runs and three repeated recovery runs passed, with clean per-run inventory/durable-history reconciliation; build, static checks, 108 regressions and nine Chromium flows passed. No numerical target, production capacity or M5 result is claimed.

## Reproduction and isolation

Start from `/home/sidhanth/project`, private existing `.env`, lockfile-installed workspace dependencies and Docker Compose. Initial HEAD: `444cb6f6f40ef67739c9d90e357240e752299983`; working tree was clean. [Final source hashes](m4-source.sha256) identify the reproducible final source rather than implying a new commit. The 18 HTTP runs used [the preserved execution manifest](m4/measured-source.sha256); only the shell orchestration changed afterward for the recovery repeat, and the postprocessing script was added. API/worker/driver/reconciler hashes are unchanged between those manifests. The preserved historical shell is [run-m4-before.txt](m4/run-m4-before.txt); its original path in the historical manifest is not a claim that it matches the current shell. The only application implementation change is the read-only reconciliation query described below; accepted ADRs, API mutation/worker behavior, phone enforcement and UI/admin features are preserved.

[compose.m4.yaml](../../compose.m4.yaml) creates project `ticketflow-m4`, an isolated network and disposable disk-backed volume `ticketflow-m4_m4_data`. It mounts no demo volume and publishes no ports. The generator checks both configured database hostname/name and `current_database()` before fixture resets. Its only destructive fixture statement is `TRUNCATE users CASCADE` in this disposable database. It never disables constraints, the six-ticket rule, one-live-hold rule, phone requirement or production decision clock. The demo stack was stopped at entry; the original `ticketflow_postgres_data` volume and existing separate M2 test database are preserved.

```bash
# Install tooling only if needed (does not reset a database):
docker compose -f compose.tools.yaml run --rm tools npm ci
# Build and execute all baseline/recovery repetitions:
bash scripts/perf/run-m4.sh
# This execution built the final image separately, then used:
M4_SKIP_BUILD=1 bash scripts/perf/run-m4.sh
# In a separate terminal, retain container CPU/memory/network/block counters:
python3 scripts/perf/observe-m4.py
# After reviewing results, remove only M4's disposable database:
docker compose -f compose.m4.yaml down -v
```

For the recorded base-image versions when reproducing later, the public digest references are in [environment.json](m4/environment.json). The recorded application image is local; rebuild from source and verify executable hashes. Mutable `node:24-bookworm-slim` / `postgres:18-bookworm` tags may resolve differently later. To reproduce those base versions, first pull the recorded digest references and tag them with the Compose/Dockerfile names; these are reproduction instructions, not additional executed measurements:

```bash
docker pull node@sha256:55fb5f5a527ea2c5c4a95f963e48ef90aa38c7b346054fdc8ee9957a2b55d205
docker tag node@sha256:55fb5f5a527ea2c5c4a95f963e48ef90aa38c7b346054fdc8ee9957a2b55d205 node:24-bookworm-slim
docker pull postgres@sha256:bbf83594798e144bff365a9c191c5d779f181fb3135902064ab8ff11918020fc
docker tag postgres@sha256:bbf83594798e144bff365a9c191c5d779f181fb3135902064ab8ff11918020fc postgres:18-bookworm
```

The runner retains local logs under ignored `artifacts/m4/`; sanitized compressed raw requests, SQL statistics, lock observations, settlement records, query plans and per-run reconciliations are retained under [m4/raw](m4/raw). The observer samples Docker counters about every four seconds (the command itself takes about two seconds plus two-second delay); actual sample times and collection durations are retained. It runs on the host and contributes overhead. Stop it with Ctrl-C. Executed diagnostic/check commands and reviewed results are recorded below. The postprocessing-only `scripts/perf/summarize-m4.py` validates raw counts/percentiles/outcomes; it was added after the executed-source snapshot and does not affect the running driver. Its hash is in the final source/evidence manifests.

## Hardware, software and limits

[Environment](m4/environment.json) records the AMD Ryzen 5 5500U (6 cores/12 threads), WSL2 Linux kernel, about 3.49 GiB VM memory, 1 GiB swap, filesystem, dependencies and resource caps. API: 1 CPU/512 MiB; PostgreSQL: 2 CPUs/768 MiB with 128 MiB shared memory; worker: 0.5 CPU/256 MiB; generator: 1 CPU/512 MiB. CPU quotas are limits, not reserved/dedicated cores; all containers share the same VM and physical machine. Existing M2 PostgreSQL and uncontrolled host activity remain possible interference. Correctness/browser/build jobs were stopped before official load runs.

One compiled production Nest API process, one PostgreSQL 18.6 and one compiled production polling worker run on a Docker bridge. API and worker each retain the accepted pg pool maximum 12, 3-second connection wait, 1-second lock timeout, 3-second statement timeout, 5-second idle-in-transaction timeout and three-attempt deadlock/serialization retry budget. The worker retains one-second polling and bounded sequential batches of 100. PostgreSQL retains fsync and synchronous commit; `pg_stat_statements` and I/O timing are enabled for observation. This is local virtual-disk durability, not a storage benchmark or host-power-loss test. Node 24.22.1, npm 11.19.1, Docker 29.3.1 and Compose 5.1.1; exact framework/driver/tool versions are in the environment file and unchanged lockfile. Image digests and enforced limits are retained in reviewed metadata.

No Next.js proxy, browser rendering, TLS, WAN, login/password hashing, admin writes, Redis or second API is in the measured HTTP path. Chromium acceptance is a separate correctness check.

## Dataset and workload model

Each run resets to **512 independent buyers**, 512 opaque sessions, one fictional admin, one venue, and 48 published events/performances distributed across MOVIE/STAND_UP/CONCERT. Each normal performance has 240 numbered VIP seats and 1,000 standing places: **96 pools, 11,520 seats, 59,520 places** total. Prices are INR 150,000 paise seated and 75,000 paise standing. Dates are relative to setup (30 days ahead), with sales already open. Published configuration/prices remain frozen. UUIDs/tokens are fresh, while workload ordering, sizes and request bodies are deterministic. Phone is fictional and nonnull. Accounts have deliberately unusable login hashes; setup provisions sessions directly, excluding login cost while measured mutations still exercise session, buyer-role, CSRF and Origin validation.

The hot-contention run instead has one performance, a two-seat pool and a six-place standing pool. Standing contenders request four places, seated contenders both seats; winners release, so the hot inventory remains reusable. No checkout is included in this profile. Independent buyers rotate through 512 accounts, with at most 32 journeys in flight.

| Profile | Offered journey mix (deterministic ten-iteration cycle) |
| --- | --- |
| reads | 10% event catalog page, 10% promotions, 10% event details, 10% full map, 60% availability |
| mixed | 10% catalog, 10% promotions, 10% event details, 10% map, 20% availability; 10% seated hold/release, 10% standing hold/release, 10% seated hold/checkout/status, 10% standing hold/checkout/status |
| contention | 50% seated hold attempts and 50% standing hold attempts; successful holds release immediately |

These percentages describe offered journeys, not HTTP request fractions: a successful hold journey makes two or three sequential requests, whereas a rejected hold makes one. Actual counts by operation/classification are retained for every run. Mixed reservations request two tickets. A deterministic mapping assigns each mixed mutation a fresh buyer/performance pair (24,576-pair budget, enforced with an assertion), including warmup. This avoids accidentally benchmarking repeated six-ticket/live-hold rejections. Seated choices rotate through deterministic pairs without consulting database availability; stale/already-booked choices may legitimately conflict. Releases do not consume a permanent buyer purchase allowance.

Each of three repetitions executes reads, mixed, contention, each at **8 then 32 concurrent virtual journeys**, with **5 seconds warmup**, warmup drain/reconciliation, then **30 seconds measured admission**. This is a closed model, zero think time, with sequential requests inside each journey; no fixed arrival rate is promised and no automatic HTTP retries occur. Admission stops at 30 seconds, admitted journeys finish, and throughput uses actual elapsed time through that tail. Warmup history stays in the database; exact initial/pre-measurement/end/final row counts are recorded. SQL statistics reset after warmup; process/page caches are warm, not reset. Run order is fixed and not randomized. This finite baseline is not an endurance or capacity-knee study.

All request durations use monotonic `performance.now()` and include fetch, full body receipt and JSON parsing. A 10-second client deadline bounds each request. Raw records include operation, relative start, duration, status, code, classification and byte count, never cookies, session hashes or contact bodies. Percentiles use nearest rank, `ceil(p*N)`, separately by operation and business/system outcome; per-run distributions and raw values are authoritative. Combined endpoint percentiles are descriptive because payloads/operations differ.

Only HTTP 409 SEATS_UNAVAILABLE/INSUFFICIENT_CAPACITY are classified as expected business conflicts. Every other unexpected result, 5xx, client failure or timeout is a system error and fails the run after evidence retention. In particular CONTENTION_RETRY is reported as a retryable system failure, not hidden as normal sold-out traffic. The harness asserts every 202 checkout says PENDING. Accepted pending requests, stored confirmed bookings at the end snapshot, and confirmed bookings after drain are separate counters. Raw settlement rows and pending-to-confirmed latency use persisted database timestamps. Drain waits at most 120 seconds; it is excluded from HTTP throughput, but its elapsed time/backlog/final outcomes are explicit.

PostgreSQL monitoring queries run approximately every 100 ms; actual observation timestamps are retained. They count active backends, lock/IO waiters and blocking PIDs. They can miss short waits and cannot establish exact wait durations or prove absence of waits. Normalized SQL totals include monitoring, worker scans and the end snapshot query, exclude setup/warmup and precede drain/reconciliation. `pg_stat_database` deltas are cumulative-statistics observations with PostgreSQL flush delay, not perfectly synchronized per-request accounting. Query plans run after drain/reconciliation and are not part of HTTP latency. Generator CPU, RSS, event-loop utilization and delay are retained per run. It shares hardware with the target and can limit or perturb the result; closed-loop admission suppresses offered arrivals when responses slow (coordinated omission). No independent-generator or open-arrival validation is claimed.

## Expiry and recovery experiment

Three separate repetitions stop the worker and offer a finite burst of 64 independent parallel journeys at one published performance: each creates a two-ticket hold (half seated/standing), and the first 32 explicitly checkout after their hold response. There are no HTTP retries. The performance starts 20 seconds after its fixture schedule is constructed, naturally capping the accepted ten-minute deadline. The driver waits until PostgreSQL reports all persisted deadlines passed, reconciles while the worker is absent, then the runner starts the **same single worker**. Normal success outcomes were already durably due but undelivered. No decision-clock adapter, deadline mutation, changed due time or buyer-supplied payment result is used.

Expected recovery is 64 expired holds, 32 expired bookings, succeeded payments and 32 completed simulated compensations; never confirmed tickets. Record enqueue HTTP timings, persisted expiry/due/receipt/process/compensation times, lag from deadline to release/compensation, and final reconciliation. Lags include intentional downtime, Docker/Node startup and polling; the finish-command drain time begins after worker startup has already been requested and is not a worker-start latency. These are bounded backlog/restart observations, not a guarantee for arbitrary outages.

## Observed defect and before/after evidence

The first smoke attempted mixed c8 alongside build/check activity; its throughput is not qualified. All 3,113 measured HTTP requests were either successful (3,083) or expected seat conflicts (30), with no HTTP system error. After drain, reconciliation exceeded the production three-second statement timeout. The unchanged fixture contained 882 holds, 426 confirmed bookings, 4,746 history rows and 11,520 seats. See [failed raw attempt](m4/raw/failed-attempt.json.gz), [failure log](m4/smoke-failure.txt), [before source](m4/reconcile-before.txt) and [before manifest](m4/before-source.sha256).

Read-only EXPLAIN ANALYZE under an explicitly bounded 60-second diagnostic timeout measured **5,460.037 ms** execution before and **110.444 ms** after on the preserved dataset. The old query repeatedly scanned the audit CTE per entity and incurred substantial JIT work. The change groups audit/root/reachable counts once and joins complete paths/current entities, preserving causal path validation, missing/duplicate/unreachable/invalid edges, inventory checks and one REPEATABLE READ snapshot. The production three-second timeout stays unchanged. Both diagnostic plans returned zero violations. [Before](m4/raw/reconciliation-before-plan.json.gz) / [after](m4/raw/reconciliation-after-plan.json.gz) retain full plans, buffers and dataset counts. This is one diagnostic pair with uncontrolled scheduling, not a normalized speedup or HTTP before/after claim.

Additional [scaled equivalence checks](m4/raw/reconciliation-equivalence.json) compare both queries on the same valid fixture and on missing-root, unreachable-edge and duplicate-edge fixtures. Returned violations match exactly; each diagnostic mutation is rolled back. The revised checker also passes the scaled fixture under the unchanged production timeout. The final regression/build/Chromium checks and every official workload reconciliation passed. The largest final load fixture contained 1,714 holds and 9,630 transition-history rows under the unchanged timeout.

## Results and closing checks

[Reviewed machine-readable results](m4-results.json) retain all 18 runs, grouped operation/outcome distributions, final recovery trials and resource observations. [Raw files](m4/raw) retain the request/SQL/wait/settlement/plan records; [evidence hashes](m4-evidence.sha256) identify the retained snapshot. Postprocessing independently verified request counts, classifications, nearest-rank percentiles, confirmation totals, all 42 qualified run/warmup/worker-stopped reconciliation files, and all 288 recovery enqueue responses.

**116,532 measured load HTTP responses: 97,519 successful responses, 19,013 expected business conflicts, zero system errors, zero client timeouts.** Accepted checkouts total **3,883 PENDING requests**, distinct from **2,665 new confirmed bookings at end snapshots** and **3,883 confirmed after drain**. Counts exclude warmup and the three recovery experiments. End snapshots are collected just after all admitted journeys finish; they are observations, not a nanosecond-aligned confirmation boundary.

The table pools request latency samples across three repetitions within each row; rates show each individual run's range and median, not a pooled percentile or confidence interval. Latency includes successful and expected-conflict responses; per-operation/outcome distributions remain separate in JSON. All rates include expected conflicts, so successful allocation counts below are needed to interpret contention.

| Workload | Concurrency | HTTP responses/s min–max (median) | Pooled p50 / p95 / p99 ms | Expected conflicts | Accepted pending / confirmed after drain |
| --- | ---: | ---: | ---: | ---: | ---: |
| reads | 8 | 296.4–359.9 (320.7) | 20.6 / 70.2 / 92.7 | 0 | 0 / 0 |
| reads | 32 | 279.8–359.2 (353.0) | 87.3 / 178.9 / 240.3 | 0 | 0 / 0 |
| mixed | 8 | 138.2–198.1 (191.7) | 41.0 / 110.0 / 172.8 | 118 | 1,948 / 1,948 |
| mixed | 32 | 167.0–189.0 (186.1) | 175.2 / 374.9 / 479.5 | 165 | 1,935 / 1,935 |
| contention | 8 | 122.8–148.4 (128.8) | 53.6 / 109.0 / 168.7 | 7,361 | 0 / 0 |
| contention | 32 | 130.2–151.0 (146.6) | 213.0 / 379.3 / 524.8 | 11,369 | 0 / 0 |

Successful hold allocations across the three trials were **3,894/4,035** for mixed c8/c32 and **2,337/783** for contention c8/c32. The hot c32 profile served many fast business rejections; its HTTP rate is not a successful-ticket throughput. There was no confirmation in the hot hold/release profile by design.

### Database and bottleneck observations

- **Read path:** availability seat reads led aggregate SQL execution time in every read run. A retained plan uses a hash join and scans all 11,520 seat rows to return a performance's 240 rows (for example 2.211 ms total plan time in the reads-c8-r1 post-run EXPLAIN). Map reads follow a similar path. This establishes a query-cost concentration at this dataset size; no alternative index/query/cache experiment or improvement claim is made.
- **Contention:** samples with lock waiters were 871/881 at c8 and 877/882 at c32, versus zero in the 1,717 read samples. Mixed runs had 26/875 and 55/879 samples with a waiter. Hot runs reached ten sampled waiters. In contention-c32-r2, `SELECT * FROM inventory_pools WHERE id=$1 FOR UPDATE` accumulated 250,920.6 ms across 4,439 calls; parallel execution/wait time sums beyond the 30-second window. The accepted single-pool lock serializes contenders; none exceeded the request/database timeout budgets in these trials. Samples do not measure exact lock-wait duration.
- **Async worker:** mixed runs' post-window drains took **4.881–10.968 seconds**; per-run pending-to-confirmed p95 was **6.629–12.420 seconds**, including the simulator's fixed one-second due delay, polling and processing. Pending work accumulated during the short bursts. Accepted-request throughput therefore does not establish sustainable confirmation throughput. Worker scans/batch limits and single-threaded sequential work are retained, not tuned from an unproven target.
- **Resources:** over the entire collection (including setup, warmup, drains, restart delay and CLI work), sampled API/DB/worker CPU peaks were 103.69%/190.14%/52.39% in Docker's one-core-percent units, near their 1/2/0.5-CPU quotas; short sampling readings can exceed quota percentages. The baseline generator container peaked at 72.02%, and its measured event-loop utilization ranged 0.201–0.484, RSS 140.8–150.4 MiB, p99 event-loop delay 11.9–50.9 ms. These observations suggest target CPU quotas and hot locks matter, but do not isolate a universal bottleneck or rule out generator/host effects. Full counter samples remain available.
- **Database activity:** measured cumulative-stat deltas sum to 275,878 commits, zero rollbacks/deadlocks/temp files, 86 block reads and 21,376,849 buffer hits. Business conflicts commit replayable outcomes, so they are not necessarily rollbacks. Statistics flush delay and end-probe overhead limit exact attribution; this mostly warm-cache observation says little about cold storage.

Only the reproduced reconciliation defect was changed. The evidence supports a finite local baseline, not production capacity, a service SLO, a scaling law, an endurance claim or an M5 design decision.

### Recovery results and retained orchestration delay

The first two initial trials settled correctly. The initial third trial was held by `docker compose start worker` restarting/waiting on its completed migration dependency; logs said complete, Docker still reported it running and `docker top` showed no process rows. The underlying runtime cause is unestablished. A dependency-free worker start settled all durable work. The original p95 expiry/compensation lags of **216.626/218.108 seconds** remain in [initial trial evidence](m4/recovery-initial) and [H-017](../hurdles.md#h-017-recovery-orchestration-waited-on-a-completed-migration-dependency).

Fixed only shell orchestration: load commands now use `--no-deps` after initialization, worker restart uses `up -d --no-deps --no-build`, and startup/worker lifecycle calls have 90/30-second bounds. Stopped the stuck runner/Compose client after retaining evidence. All three recovery trials were repeated with the same driver/API/worker/reconciler and preserved as the qualified recovery series:

| Repetition | Expired holds / bookings | Succeeded payments / completed compensations | p95 expiry lag ms | p95 compensation lag ms |
| --- | ---: | ---: | ---: | ---: |
| 1 | 64 / 32 | 32 / 32 | 4,806 | 6,216 |
| 2 | 64 / 32 | 32 / 32 | 5,123 | 6,734 |
| 3 | 64 / 32 | 32 / 32 | 5,112 | 6,695 |

All 192 holds expired, all 96 bookings remained expired, all 96 payments succeeded late and all 96 compensations completed; **zero confirmations**. All 288 enqueue HTTP requests succeeded (192 × 201 holds, 96 × 202 pending checkouts), with zero client/system errors. During the finite enqueue bursts, HTTP responses/s were 60.4/68.6/75.1, with pooled-endpoint per-trial p95 request latency 906.1/923.5/860.8 ms. These rates exclude the subsequent intentional deadline wait; per-operation distributions are retained in JSON. The `enqueue_ms` fixture field includes the intentional wait until PostgreSQL deadlines pass; raw per-request timings are the request latency evidence. Recovery uses persisted transition lags and global resource samples; the 100 ms lock/SQL-window series applies to the 18 HTTP load windows, not recovery.

Exact repeat after preserving the initial attempts:

```bash
M4_SKIP_BUILD=1 M4_RECOVERY_ONLY=1 bash scripts/perf/run-m4.sh > artifacts/m4/recovery-repeat.log 2>&1
```

### Closing verification and cleanup

After the query change: **108/108** regressions in 248.246 s, **9/9** Chromium flows in 56.7 s with per-flow reconciliation, production image build, API/web typecheck, strict harness typecheck, formatting, scaled default-timeout reconciliation and old/new corrupted-history equivalence all passed. The initial pre-fix full suite also passed 108/108 in 197.819 s; that small-fixture pass did not catch the scaled reconciliation timeout. [checks.json](m4/checks.json) preserves names/results.

The runner's final packaged CLI reconciliation is consistent=true with no violations. API/worker logs contain no error codes. The observer stopped cleanly. Removed only the M4 load/checks/browser services/networks and disposable M4 volume; the original demo volume and pre-existing M2 test database remain. Package-source hashes match the measured application/reconciler files. Shell syntax, raw evidence validation, final source hashes, documentation links, ignore behavior and Git whitespace were checked before marking M4 Done. No staging, commit, push, Redis, second measured API instance, paid/cloud provisioning or M5 work occurred.


## Executed diagnostic and correctness commands

These ran before official load admission. Logs stay local; [reviewed check results](m4/checks.json) retain test names/statuses/durations. The first full regression initialized the independent `ticketflow-m4-checks` database; the second used the same disposable checks database after the query fix.

```bash
docker compose -f compose.tools.yaml run --rm tools npx --no-install prettier --write scripts/perf/m4.ts compose.m4.yaml package.json
docker compose -f compose.m4.yaml up -d perf-db
docker compose -f compose.m4.yaml build api > artifacts/m4/build.log 2>&1
docker compose -p ticketflow-m4-checks -f compose.test.yaml run --rm checks sh -c 'npm run db:migrate && npm test -- --json --outputFile=artifacts/m4/regression.json' > artifacts/m4/regression.log 2>&1
docker compose -f compose.m4.yaml up -d --no-build migrate api worker > artifacts/m4/start.log 2>&1
docker compose -f compose.m4.yaml run --rm load npx --no-install tsx scripts/perf/m4.ts smoke > artifacts/m4/smoke.log 2>&1
# Preserve that database until all diagnostics finish:
docker compose -f compose.m4.yaml run --rm --no-deps load npx --no-install tsx scripts/perf/m4.ts diagnose before > artifacts/m4/diagnose-before.log 2>&1
docker compose -f compose.m4.yaml run --rm --no-deps load npx --no-install tsx scripts/perf/m4.ts diagnose after > artifacts/m4/diagnose-after.log 2>&1
docker compose -f compose.m4.yaml run --rm --no-deps load npx --no-install tsx scripts/perf/m4.ts verify-reconciliation > artifacts/m4/reconciliation-equivalence.log 2>&1
docker compose -f compose.m4.yaml run --rm --no-deps load npx --no-install tsx db/scripts/reconcile.ts > artifacts/m4/scaled-reconciliation-after.log 2>&1
docker compose -p ticketflow-m4-checks -f compose.test.yaml run --rm checks npm test -- --json --outputFile=artifacts/m4/regression-after.json > artifacts/m4/regression-after.log 2>&1
docker compose -f compose.tools.yaml run --rm tools npx --no-install prettier --write scripts/perf/m4.ts db/scripts/reconcile.ts > artifacts/m4/format-after.log 2>&1
docker compose -f compose.m4.yaml build api > artifacts/m4/build-after.log 2>&1
docker compose -p ticketflow-m4-browser -f compose.m3-browser.yaml -f compose.m4-browser.yaml up -d --no-build db migrate seed api worker web > artifacts/m4/browser-stack.log 2>&1
docker compose -p ticketflow-m4-browser -f compose.m3-browser.yaml -f compose.m4-browser.yaml run --rm browser > artifacts/m4/browser.log 2>&1
docker compose -p ticketflow-m4-browser -f compose.m3-browser.yaml -f compose.m4-browser.yaml run --rm --no-deps api npm run db:reconcile > artifacts/m4/browser-reconciliation.log 2>&1
docker compose -f compose.tools.yaml run --rm tools sh -c 'npx --no-install prettier --write scripts/perf/m4.ts compose.m4-browser.yaml && npm run typecheck && npx --no-install tsc --noEmit --strict --esModuleInterop --experimentalDecorators --emitDecoratorMetadata --target ES2022 --module commonjs --skipLibCheck scripts/perf/m4.ts && npm run format:check' > artifacts/m4/static-after.log 2>&1
docker compose -p ticketflow-m4-checks -f compose.test.yaml run --rm checks npm run db:reconcile > artifacts/m4/test-reconciliation.log 2>&1
docker compose -p ticketflow-m4-checks -f compose.test.yaml down > artifacts/m4/checks-cleanup.log 2>&1
docker compose -p ticketflow-m4-browser -f compose.m3-browser.yaml -f compose.m4-browser.yaml down > artifacts/m4/browser-cleanup.log 2>&1
sha256sum -c docs/testing/m4-source.sha256
# After the runner completes and observer stops:
python3 scripts/perf/summarize-m4.py
```

Both before/after scaled diagnostics are reproductions only if run before resetting the smoke fixture; the retained raw plans/counts are the historical evidence. `verify-reconciliation` requires a confirmed booking in the preserved fixture. Its temporary mutations run inside one rolled-back transaction. The 60-second diagnostic limit is explicit and never changes the production reconciler or request limits.

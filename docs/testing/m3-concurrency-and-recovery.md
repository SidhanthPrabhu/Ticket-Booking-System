# M3 controlled concurrency and recovery

Date: 2026-10-24. Status: **M3 complete**. Closing evidence: **108/108 regression cases**, unchanged **71/71 M3 repeat**, **9/9 Chromium flows**, production build/type/format and per-scenario inventory/history reconciliation passed. No M4 throughput/latency claim is made.

## Scope and isolation

The starting revision is `11e9c1e0c523321e951d9eb12aa101022c22619c` (clean working tree). M2 and ADR-007 were already complete. Changes here preserve fixed deadlines, one-pool atomic selection, the six-ticket cumulative limit, one live hold, one payment attempt, required phone for new bookings, historical null-phone recovery, and the current discovery/admin UI. No accepted decision was reopened.

Database tests use only `ticketflow_test` in the existing `compose.test.yaml` PostgreSQL service, on tmpfs. Each case truncates business fixtures in that disposable database, preserves seeded users/password hashes, reseeds catalog data, sets fictional contact numbers and uses fresh performance/pool/seat IDs. Standing capacity is five. Last-seat fixtures reduce the seated pool to one row before allocation. Direct SQL fixture changes to deadlines, due times and catalog capacity never target the demo database.

Browser/build verification uses [infra/compose/compose.e2e.yaml](../../infra/compose/compose.e2e.yaml): separate image `ticketflow:m3-verification`, separate Compose project/network, tmpfs database `ticketflow_m3_browser`, web port **3100**, matching APP_ORIGIN and a real worker. Database port **5543** is loopback-only for the browser runner's after-each reconciliation. It never mounts the demo's `ticketflow_postgres_data` volume. No containers were running at session start; this task does not claim the historical demo was running. Its existing named volume remains untouched.

## Harness and synchronization

[Concurrency tests](../../tests/concurrency.integration.test.ts) use [Actor](../../tests/support/m3-harness.ts) to fork [independent Nest API/worker-capable processes](../../tests/support/m3-child.ts). Buyer operations use actual HTTP, opaque sessions, CSRF and Origin validation. Internal worker operations use IPC to invoke the same production Booking/Recovery services, with independent pg pools. No process-local mutex decides an allocation.

- Ordered races hold process A at `transaction.beforeCommit` after its business writes. Process B starts its own transaction; the controller proves `cardinality(pg_blocking_pids(B))>0`, and checks distinct backend/process IDs before releasing A. This deliberately tests a known conflicting interleaving, rather than relying on scheduler timing. The first three inventory race families repeat three times per suite execution.
- Polling-worker competition pauses both workers at `worker.scanned`, asserts that both discovered the same candidate ID, then releases them. Separate expiry/inbox/compensation races prove that a waiting worker rechecks the committed terminal state. Concurrent simulator delivery verifies a single durable receipt; delivery diagnostics may count multiple deliveries.
- Real deadline tests begin a transaction before a fixture deadline, prove it is waiting on an independently held pool lock, poll PostgreSQL `clock_timestamp() >= deadline`, then release the lock. The fixture gap is 600 ms, below the accepted 1 s lock timeout. Polling has a 5 s failure bound and a 5 ms interval; elapsed time alone never authorizes releasing a race barrier.
- Exact equality and near-expiry checkout use an explicitly installed decision-clock adapter. Equality passes the persisted ISO deadline verbatim; this is isolated-clock evidence, separate from the real database-clock lock-wait cases. The adapter changes mutation decision time only; browser clocks are not evidence.
- SIGKILL boundaries: allocation seat writes before counters/history; checkout before COMMIT and immediately after acknowledged COMMIT; durable inbox receipt before delivery acknowledgment; payment-attempt writes before hold/booking finalization; finalization before/after COMMIT; expiry inventory writes before hold/history; compensation before/after COMMIT. The controller awaits process exit and PostgreSQL transaction cleanup. New/remaining processes retry durable work.
- Lost-response cases hold the process after database COMMIT and kill it before the HTTP response. The client must observe a socket error. Same-key retry compares the exact stored body and replay header, and owner GET reloads the committed resource. Create, checkout and release are covered.
- Retry cases include a real pool lock timeout (55P03), a real statement timeout (57014), a real two-backend deadlock (40P01, test-local 50 ms deadlock detection), and a real REPEATABLE READ serialization failure (40001). Production mutations remain READ COMMITTED. Repeated `RAISE EXCEPTION` SQL faults exercise three-attempt exhaustion for both retry codes; these are explicitly fault-injected SQLSTATEs, not three naturally occurring deadlocks. An aborted checkout crosses its deadline before retry and must recheck eligibility.

The deadlock RPC deliberately locks two user rows in opposite orders inside `Database.transaction`. It proves actual PostgreSQL detection and wrapper retry behavior; it does not claim that the production booking lock order naturally deadlocked. The serialization case forces a stale REPEATABLE READ snapshot in the test adapter, then verifies fresh-snapshot retry rejects the now-owned seat.

Test controls are per Database instance and explicitly installed from code. Installation checks `NODE_ENV=test` and the **constructed pool's** database name `ticketflow_test`; changing environment variables after construction cannot authorize another pool. No request header, query parameter, route or environment flag installs them. The production default still uses PostgreSQL `clock_timestamp()` and the same timeout/retry policy. Barrier events record backend PID, transaction start, observation time and retry code without credentials/contact data. Each gate has a bounded wait; failure is not counted as coverage.

## Reconciliation

Every database scenario, restart and isolated Chromium flow ends with [reconciliation](../../db/scripts/reconcile.ts) in one read-only REPEATABLE READ snapshot. It checks counters, seat ownership, hold/booking item totals/provenance, booking/attempt/outcome/compensation consistency, unfinished idempotency and buyer totals. M3 adds durable-history current-state agreement, a complete path from the single creation row, duplicate/unreachable row checks and lifecycle-edge validation. Paths follow stored from/to states; timestamps and random UUIDs do not establish ordering. Scenarios also assert exact relevant history counts. Deliberate history corruption demonstrates detection; tied/reversed timestamps and reversed UUIDs demonstrate that valid history is not falsely rejected. Constraint-chain cases reconcile after each rejected write. Crash tests additionally reconcile the committed view while another transaction is paused, where applicable. Ignored per-case JSON traces retain process/backend IDs, barrier times, retry codes and final reconciliation.

## Execution log

1. Initial M3 suite: **40 passed / 17 failed / 57 total**, 127.378 s. All failures came from the new harness attempting a user switch while still signed in: GET CSRF returned a session token, whereas login requires bootstrap CSRF. Corrected the harness to log out before switching and retain an already-correct identity. No product auth change was made.
2. Targeted rerun: **15 passed / 43 skipped**, 38.543 s. Skipped cases are not rerun evidence. Source then had 58 M3 cases, including the additional mid-finalization kill.
3. First full regression attempt: existing suite **36 passed / 1 failed**; M3 failed TypeScript compilation and executed zero cases. A generated Next declaration marks NODE_ENV readonly, so the explicit test environment mutation now uses Object.assign. The older sales-close regression observed 201 after its fixed sleep; replaced that assumption with a PostgreSQL clock predicate. No booking correctness defect was established by that result. The next run's existing 32 database cases passed.
4. Expanded run: **107 passed / 1 failed / 108 total**, 219.844 s. All 32 existing database cases passed; 70/71 M3 cases passed. The remaining new cross-performance fixture passed Date objects to the JSON contract; normalizing its wire representation fixed parsing. A targeted attempt then correctly rejected six places in a five-place standing pool; requesting five fixed that fixture. The next targeted run passed (1 passed / 70 skipped, 13.297 s).
5. Browser attempt: **8 passed / 1 failed**, 40.3 s. The new stale-seat flow reached the expected conflict, but its generic alert locator also found Next's route announcer. Scoped it to the seating dialog. Targeted C-35 passed in 6.7 s; the subsequent complete run passed **9/9 in 44.6 s**, with per-flow reconciliation. A later final-image run is recorded separately.
6. Closing attempt `regression-final`: **107 passed / 1 failed / 108 total**, 202.158 s. The only failure was an unstable timestamp/UUID ordering assumption in the newly added history checker (H-015). The unchanged M3 repeat then passed **71/71**; this intermittent pass did not close the checker defect. Replaced chronological sorting with stored transition-path validation and added a deterministic tied/reversed-time regression. Targeted corrected history regression passed (1 passed / 70 skipped, 12.824 s).
7. The final full regression `regression-closing` passed **108/108 in 207.039 s**: **71 M3 PostgreSQL cases + 32 existing PostgreSQL cases + 3 client retry + 2 layout**. All 71 M3 traces reconcile cleanly. The final production image build, API/web typecheck and formatting passed. Final-image Chromium passed **9/9 in 43.2 s**, with clean after-each reconciliation; final CLI reconciliation also reports consistent=true, violations=[]. The unchanged closing M3 repeat passed **71/71 in 213.484 s**. All 71 saved final traces reconcile cleanly. Both disposable tmpfs databases and their networks were removed; no containers remain running and the original demo volume remains present. M3 is Done; M4 is not started.

Raw output, per-scenario process/barrier traces and machine-readable Jest reports are ignored under `artifacts/m3/`. The reviewed machine-readable results retain final test names, statuses, durations, environment and repetition counts; the 51-file SHA-256 manifest identifies the final executable/test/configuration snapshot without implying a commit. Historical M2/extension reports and hashes are not rewritten.

## Exact commands

Run from `/home/sidhanth/project` with the existing private `.env` and lockfile-installed dependencies. No passwords/cookies/DSN values are printed in reviewed evidence.

```bash
docker compose -f compose.test.yaml up -d test-db
docker compose -f compose.test.yaml run --rm checks sh -c 'npm run db:migrate && npm test -- --runTestsByPath tests/concurrency.integration.test.ts'
mkdir -p artifacts/m3
docker compose -f compose.test.yaml run --rm checks npm test -- --runTestsByPath tests/concurrency.integration.test.ts --testNamePattern='C-05|C-09|C-10|C-22|C-25|C-29|C-41' --json --outputFile=artifacts/m3/targeted.json > artifacts/m3/targeted.log 2>&1
docker compose -f compose.test.yaml run --rm checks npm test -- --json --outputFile=artifacts/m3/regression-1.json > artifacts/m3/regression-1.log 2>&1
docker compose -f compose.test.yaml run --rm checks npm test -- --json --outputFile=artifacts/m3/regression-2.json > artifacts/m3/regression-2.log 2>&1
docker compose -f compose.tools.yaml run --rm tools npm run typecheck
docker compose -f compose.tools.yaml run --rm tools npm run format > artifacts/m3/format.log 2>&1
docker compose -f infra/compose/compose.e2e.yaml build api > artifacts/m3/build.log 2>&1
docker compose -f infra/compose/compose.e2e.yaml up -d --no-build db migrate seed api worker web > artifacts/m3/browser-stack.log 2>&1
docker compose -f infra/compose/compose.e2e.yaml run --rm browser > artifacts/m3/browser-1.log 2>&1
docker compose -f infra/compose/compose.e2e.yaml run --rm browser npm run test:browser -- --grep C-35 > artifacts/m3/browser-targeted.log 2>&1
docker compose -f compose.test.yaml run --rm checks npm test -- --runTestsByPath tests/concurrency.integration.test.ts --testNamePattern='six confirmed tickets at one performance' --json --outputFile=artifacts/m3/fixture-targeted.json > artifacts/m3/fixture-targeted.log 2>&1
docker compose -f compose.test.yaml run --rm checks npm test -- --runTestsByPath tests/concurrency.integration.test.ts --testNamePattern='six confirmed tickets at one performance' --json --outputFile=artifacts/m3/fixture-targeted-2.json > artifacts/m3/fixture-targeted-2.log 2>&1
docker compose -f compose.test.yaml run --rm checks npm test -- --json --outputFile=artifacts/m3/regression-final.json > artifacts/m3/regression-final.log 2>&1
docker compose -f compose.test.yaml run --rm checks npm test -- --runTestsByPath tests/concurrency.integration.test.ts --json --outputFile=artifacts/m3/concurrency-repeat.json > artifacts/m3/concurrency-repeat.log 2>&1
docker compose -f compose.test.yaml run --rm checks npm test -- --runTestsByPath tests/concurrency.integration.test.ts --testNamePattern='reconciliation detects' --json --outputFile=artifacts/m3/history-targeted.json > artifacts/m3/history-targeted.log 2>&1
docker compose -f compose.test.yaml run --rm checks npm test -- --json --outputFile=artifacts/m3/regression-closing.json > artifacts/m3/regression-closing.log 2>&1
docker compose -f compose.test.yaml run --rm checks npm test -- --runTestsByPath tests/concurrency.integration.test.ts --json --outputFile=artifacts/m3/concurrency-closing-repeat.json > artifacts/m3/concurrency-closing-repeat.log 2>&1
docker compose -f compose.tools.yaml run --rm tools sh -c 'npm run typecheck && npm run format:check' > artifacts/m3/static-verified.log 2>&1
docker compose -f infra/compose/compose.e2e.yaml build api > artifacts/m3/build-verified.log 2>&1
docker compose -f infra/compose/compose.e2e.yaml up -d --no-build api worker web > artifacts/m3/browser-stack-verified.log 2>&1
docker compose -f infra/compose/compose.e2e.yaml run --rm browser > artifacts/m3/browser-verified.log 2>&1
docker compose -f infra/compose/compose.e2e.yaml run --rm --no-deps api npm run db:reconcile > artifacts/m3/browser-reconciliation.log 2>&1
docker compose -f compose.test.yaml run --rm checks npm run db:reconcile > artifacts/m3/test-reconciliation.log 2>&1
docker compose -f infra/compose/compose.e2e.yaml logs --no-color api worker > artifacts/m3/service-logs.log 2>&1
docker compose -f compose.test.yaml down > artifacts/m3/test-cleanup.log 2>&1
docker compose -f infra/compose/compose.e2e.yaml down > artifacts/m3/browser-cleanup.log 2>&1
sha256sum -c docs/testing/m3-source.sha256
```

Environment: Linux/WSL x86-64; Docker Engine 29.3.1, Compose 5.1.1; Node 24.22.1, npm 11.19.1; PostgreSQL 18.6 (Debian 18.6-1.pgdg12+2), max_connections 100; pg 8.23.1, Nest 11.2.8, Next 16.4.2, React 19.3.1, Jest 30.5.2, Playwright 1.64.1, TypeScript 5.9.3. Exact dependencies remain in package-lock.json. Tests use the accepted 1 s lock, 3 s statement, 5 s idle-in-transaction timeout and three-attempt deadlock/serialization budget with existing 20–80 ms jitter. No hardware-normalized scaling inference is made.

## Remaining limits

These are finite controlled application-process experiments. PostgreSQL server/host power loss, real payment providers/external refunds and future notification/AI outages have not been tested. Application/API loss and worker absence/restart are in scope; AI/notification systems do not yet exist. Their future part of C-38 remains explicitly deferred. No M4/M5 load/scaling work, commit or push is authorized by this milestone.

Final packaged image: `sha256:055dbd9a312b4c016a55d36bd79608d1b62067c4ef1c2f307ba7362fdad2faef`. PostgreSQL image: `sha256:bbf83594798e144bff365a9c191c5d779f181fb3135902064ab8ff11918020fc`. These are local execution identifiers; the source manifest and lockfile support reproduction if tags later change.

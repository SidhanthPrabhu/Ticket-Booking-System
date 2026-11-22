# M7 PostgreSQL request-budget pilot verification

2026-11-22. Local Docker verification against Node 24 and PostgreSQL 18, with separate disposable test and browser databases. The [pilot scope and thresholds](../bot-protection-plan.md#local-request-budget-pilot--2026-11-22) are local settings. Git entry was clean at `eb0c81f` and matched live `origin/main`.

## Targeted checks

- Seven integration cases passed. They cover normalized login budgets across API processes and a process restart, ignored spoofed forwarding headers, pre-verification admission and in-process concurrency, source/account isolation on a shared peer, and the login body limit.
- Two API processes produced one original hold, 19 domain conflicts and two budget denials in a 22-request burst. The original key returned the same recorded response during exhaustion. Direct HTTP calls retained authentication, CSRF and ownership restrictions.
- A saturated checkout window rejected new admission without storing the key. A counter-table lock forced a retryable `503` for a new key while an existing checkout key replayed, its booking remained readable and recovery settled its original payment attempt. The accepted and later retried responses retained the same deadline and attempt ID.
- Catalog routes used independent shared windows. The cleanup method removed 1,001 stale fixture rows in batches of 1,000 and one, preserving the active windows. Inventory/history reconciliation was clean after each case.
- On the populated targeted database, the last migration rolled back and reapplied. Reconciliation passed before rollback, after rollback and after reapplication.

The first targeted run passed four of six cases. One API child timed out waiting for its startup signal, and the checkout fixture read the wrong response field. The failure output showed `Actor barrier timed out: []` and an assertion diff with expected `id: undefined` against the persisted attempt ID. A repeat with the fixture corrected to use `attempt_id`, plus an authorization case, passed all seven.

## Catalog cost

A smoke comparison alternated events and promotions at eight concurrent requests through two API processes. Each flag setting received 160 warmup and 160 measured requests, with the off measurement preceding the on measurement. HTTP p95 was **27.05 ms off and 39.60 ms on** in the targeted run and **12.12 ms off and 23.01 ms on** in the full run. These are local harness measurements with transaction checkpoints and other verification activity. Representative load, production thresholds and fairness require separate evaluation.

## Regression and build

- 184/184 Jest cases across eight suites passed in 351.124 seconds. The general suite used the default flag setting, with the pilot enabled by its own seven integration cases. Closing database reconciliation returned zero violations.
- All 13 packaged Chromium flows passed in 44.8 seconds with the pilot enabled on the API and worker. Per-flow and closing reconciliation returned zero violations.
- The production Docker build and Prettier check passed. API and web typechecks passed with the incremental cache directed to a writable temporary file. The first standalone typecheck hit `TS5033` because the runtime user could not write the default web cache path.

## Reproduce in isolation

```bash
m7_artifacts=$(mktemp -d /tmp/ticketflow-m7.XXXXXX)
docker compose -p ticketflow-m7-checks -f compose.test.yaml up -d --wait test-db
docker compose -p ticketflow-m7-checks -f compose.test.yaml run --rm --no-deps \
  -e REQUEST_BUDGETS=off -v "$m7_artifacts:/app/artifacts" checks \
  sh -c 'npm run db:migrate && npm test && npm run db:reconcile'
docker compose -p ticketflow-m7-checks -f compose.test.yaml down

docker build -t ticketflow:m7-request-budgets .
m7_browser=(docker compose -p ticketflow-m7-browser -f compose.m3-browser.yaml -f compose.m6-browser.yaml -f compose.m7-browser.yaml)
"${m7_browser[@]}" up -d --no-build --wait db migrate seed policies api worker web
"${m7_browser[@]}" run --rm --no-deps -v "$m7_artifacts:/app/artifacts" browser \
  npm run test:browser -- --output /tmp/ticketflow-m7-browser-output
"${m7_browser[@]}" down
```

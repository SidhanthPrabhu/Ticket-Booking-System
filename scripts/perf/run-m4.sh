#!/usr/bin/env bash
# Run from repository root; .env supplies private local credentials, never printed.
set -euo pipefail
mkdir -p artifacts/m4 docs/testing/m4/raw
m4_compose=(docker compose --env-file .env -f infra/compose/compose.m4.yaml)
if [[ "${M4_SKIP_BUILD:-0}" != 1 ]]; then
  "${m4_compose[@]}" build api > artifacts/m4/build.log 2>&1
fi
if [[ "${M4_RECOVERY_ONLY:-0}" != 1 ]]; then
  timeout 90s "${m4_compose[@]}" up -d --no-build perf-db migrate api worker
fi
if [[ "${M4_RECOVERY_ONLY:-0}" != 1 ]]; then
  "${m4_compose[@]}" run --rm --no-deps --name ticketflow-m4-load load npx --no-install tsx scripts/perf/m4.ts baseline > artifacts/m4/baseline.log 2>&1
fi
for m4_repetition in 1 2 3; do
  timeout 30s "${m4_compose[@]}" stop worker
  "${m4_compose[@]}" run --rm --no-deps load npx --no-install tsx scripts/perf/m4.ts recovery-enqueue "$m4_repetition" > "artifacts/m4/recovery-${m4_repetition}-enqueue.log" 2>&1
  timeout 30s "${m4_compose[@]}" up -d --no-deps --no-build worker
  "${m4_compose[@]}" run --rm --no-deps load npx --no-install tsx scripts/perf/m4.ts recovery-finish "$m4_repetition" > "artifacts/m4/recovery-${m4_repetition}-finish.log" 2>&1
done
"${m4_compose[@]}" run --rm --no-deps api npm run db:reconcile > artifacts/m4/final-reconciliation.log 2>&1
"${m4_compose[@]}" logs --no-color api worker > artifacts/m4/service-logs.log 2>&1
# Review retained evidence before removing only this disposable volume:
# docker compose -f infra/compose/compose.m4.yaml down -v

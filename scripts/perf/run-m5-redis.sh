#!/usr/bin/env bash
# Run after run-m5.sh succeeds; all targets are the disposable M5 stack.
set -euo pipefail
m5_compose=(docker compose --env-file .env -f infra/compose/compose.m5.yaml)
export M5_API_CPUS=0.5 M5_API_MEMORY=256m M5_LIMIT_WINDOW_MS=10000
export M5_API_URLS=http://api:3001/api/v1,http://api-b:3001/api/v1
export M5_CACHE=off M5_LIMITER=redis M5_COHORT=limiter-normal M5_PROFILES=mixed
"${m5_compose[@]}" up -d --no-deps --no-build api api-b worker
"${m5_compose[@]}" run --rm --no-deps load npx --no-install tsx scripts/perf/m5.ts baseline > artifacts/m5/limiter-normal.log 2>&1
for m5_phase in disabled enabled outage recovered; do
  export M5_COHORT="limiter-${m5_phase}" M5_LIMITER=redis M5_CACHE=off
  if [[ "$m5_phase" == disabled ]]; then export M5_LIMITER=off; fi
  if [[ "$m5_phase" == outage ]]; then
    timeout 30s "${m5_compose[@]}" stop redis
  elif [[ "$m5_phase" == recovered ]]; then
    timeout 30s "${m5_compose[@]}" up -d --no-deps redis
  fi
  timeout 90s "${m5_compose[@]}" up -d --no-deps --no-build api api-b worker
  for m5_repetition in 1 2 3; do
    "${m5_compose[@]}" run --rm --no-deps load npx --no-install tsx scripts/perf/m5.ts limiter "$m5_repetition" > "artifacts/m5/${M5_COHORT}-r${m5_repetition}.log" 2>&1
  done
done
# Independent cache outage trials: limiter is OFF for attribution.
export M5_COHORT=cache-outage M5_CACHE=redis M5_LIMITER=off M5_PROFILES=reads,mixed
"${m5_compose[@]}" stop redis
"${m5_compose[@]}" up -d --no-deps --no-build api api-b worker
"${m5_compose[@]}" run --rm --no-deps load npx --no-install tsx scripts/perf/m5.ts baseline > artifacts/m5/cache-outage.log 2>&1
# Simultaneous outage is a correctness/recovery test, not a combined-benefit benchmark.
export M5_COHORT=both-outage M5_CACHE=redis M5_LIMITER=redis
"${m5_compose[@]}" up -d --no-deps --no-build api api-b worker
"${m5_compose[@]}" run --rm --no-deps load npx --no-install tsx scripts/perf/m5.ts outage-checks > artifacts/m5/outage-checks.log 2>&1
for m5_repetition in 1 2 3; do
  timeout 30s "${m5_compose[@]}" stop worker
  "${m5_compose[@]}" run --rm --no-deps load npx --no-install tsx scripts/perf/m5.ts recovery-enqueue "$m5_repetition" > "artifacts/m5/recovery-r${m5_repetition}-enqueue.log" 2>&1
  timeout 30s "${m5_compose[@]}" up -d --no-deps --no-build worker
  "${m5_compose[@]}" run --rm --no-deps load npx --no-install tsx scripts/perf/m5.ts recovery-finish "$m5_repetition" > "artifacts/m5/recovery-r${m5_repetition}-finish.log" 2>&1
done
export M5_COHORT=cache-recovered M5_CACHE=redis M5_LIMITER=off
"${m5_compose[@]}" up -d --no-deps --no-build redis api api-b worker
"${m5_compose[@]}" run --rm --no-deps load npx --no-install tsx scripts/perf/m5.ts cache-checks > artifacts/m5/cache-recovered.log 2>&1
"${m5_compose[@]}" run --rm --no-deps api npm run db:reconcile > artifacts/m5/final-reconciliation.log 2>&1

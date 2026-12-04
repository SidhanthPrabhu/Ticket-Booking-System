#!/usr/bin/env bash
set -euo pipefail
mkdir -p artifacts/m5 docs/testing/m5/raw
m5_compose=(docker compose --env-file .env -f infra/compose/compose.m5.yaml)
timeout 30s "${m5_compose[@]}" stop redis || true
# Driver routes every HTTP request round-robin, without session affinity or retries.
for m5_cohort in single dual-equal dual-added cache; do
  export M5_COHORT="$m5_cohort" M5_CACHE=off M5_LIMITER=off M5_API_CPUS=0.5 M5_API_MEMORY=256m
  export M5_API_URLS=http://api:3001/api/v1,http://api-b:3001/api/v1
  if [[ "$m5_cohort" == single ]]; then
    export M5_API_CPUS=1 M5_API_MEMORY=512m M5_API_URLS=http://api:3001/api/v1
    timeout 30s "${m5_compose[@]}" stop api-b || true
  elif [[ "$m5_cohort" == dual-added ]]; then
    export M5_API_CPUS=1 M5_API_MEMORY=512m
  elif [[ "$m5_cohort" == cache ]]; then
    export M5_CACHE=redis
  fi
  # Redis is absent for single/dual baselines; cache-off is an independent baseline.
  if [[ "$m5_cohort" == cache ]]; then timeout 30s "${m5_compose[@]}" up -d --no-deps redis; fi
  timeout 90s "${m5_compose[@]}" up -d --no-deps --no-build api worker
  if [[ "$m5_cohort" != single ]]; then timeout 90s "${m5_compose[@]}" up -d --no-deps --no-build api-b; fi
  "${m5_compose[@]}" run --rm --no-deps load npx --no-install tsx scripts/perf/m5.ts baseline > "artifacts/m5/${m5_cohort}.log" 2>&1
done

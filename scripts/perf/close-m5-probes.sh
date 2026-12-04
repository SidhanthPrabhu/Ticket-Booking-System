#!/usr/bin/env bash
set -euo pipefail
m5_compose=(docker compose --env-file .env -f infra/compose/compose.m5.yaml)
export M5_CACHE=redis M5_LIMITER=off M5_COHORT=cache-reconnect
# Record and verify that only Redis restarts; both API processes remain the same.
docker inspect ticketflow-m5-api-1 ticketflow-m5-api-b-1 --format '{{.Id}}' > artifacts/m5/api-before-reconnect.ids
"${m5_compose[@]}" run --rm --no-deps load node scripts/perf/probe-m5-cache.mjs warm > artifacts/m5/cache-reconnect-warm.log 2>&1
"${m5_compose[@]}" stop redis
"${m5_compose[@]}" run --rm --no-deps load node scripts/perf/probe-m5-cache.mjs outage > artifacts/m5/cache-reconnect-outage.log 2>&1
"${m5_compose[@]}" up -d --no-deps redis
"${m5_compose[@]}" run --rm --no-deps load node scripts/perf/probe-m5-cache.mjs recovered > artifacts/m5/cache-reconnect-recovered.log 2>&1
docker inspect ticketflow-m5-api-1 ticketflow-m5-api-b-1 --format '{{.Id}}' > docs/testing/m5/reconnect-api-ids.txt
cmp artifacts/m5/api-before-reconnect.ids docs/testing/m5/reconnect-api-ids.txt
export M5_COHORT=multi-final
"${m5_compose[@]}" run --rm --no-deps load npx --no-install tsx scripts/perf/m5.ts verify-multi > artifacts/m5/multi-final.log 2>&1
"${m5_compose[@]}" run --rm --no-deps load npx --no-install tsx scripts/perf/auth-m5.ts > artifacts/m5/cross-instance-login.log 2>&1
"${m5_compose[@]}" run --rm --no-deps api npm run db:reconcile > artifacts/m5/closing-reconciliation.log 2>&1
"${m5_compose[@]}" logs --no-color api api-b worker > artifacts/m5/closing-service-logs.log 2>&1

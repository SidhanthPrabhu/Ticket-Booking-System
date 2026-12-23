# Engineering Benchmarks & Verification

All measurements below were collected against real PostgreSQL 18 containers using reproducible harnesses in [`tests/`](../tests) and [`scripts/`](../scripts), with read-only `REPEATABLE READ` reconciliation (`npm run db:reconcile`) passing after every run (`violations: []`).

## 1. Concurrency, Idempotency & Crash Recovery

Verified across **71 multi-process PostgreSQL integration and crash tests** ([`tests/concurrency.integration.test.ts`](../tests/concurrency.integration.test.ts)) spawning independent NestJS API child processes synchronized with `pg_blocking_pids()` lock barriers:

- **Allocation races:** Last-seat race, overlapping seated sets (`{A,B}` vs `{B,C}` rolling back the entire losing set), standing capacity races (`3 + 3` against capacity `5`), cross-pool single-buyer live-hold enforcement, and cumulative 6-ticket cap races.
- **Idempotency & checkout:** Simultaneous same-key replay, payload-fingerprint conflict (`409 IDEMPOTENCY_CONFLICT`), concurrent checkout under different keys producing strictly one `payment_attempts` row, and concurrent profile edits vs checkout (`409 PROFILE_CHANGED`).
- **Time & payment races:** Exact post-lock `clock_timestamp()` deadline checks, expiry vs confirmation races, late-success compensation without reclaiming resold seats, and simultaneous worker polling/delivery/processing/compensation.
- **Fault injection:** `SIGKILL` crashes around transaction commit, receipt delivery, and compensation boundaries; socket drops during create/checkout/release; lock/statement timeouts (`55P03`/`57014`) and deadlock/serialization retries (`40P01`/`40001`).

## 2. Load Profiling & SQL Tuning

Executed **413,498 measured HTTP responses** with **0 system errors or timeouts** across single-instance (`infra/compose/compose.m4.yaml`, `scripts/perf/m4.ts`, 116,532 responses) and dual-instance (`infra/compose/compose.m5.yaml`, `scripts/perf/m5.ts`, 296,966 responses) Docker benchmarks:

| Bottleneck Discovered | Root Cause | Fix Applied | Measured Improvement |
| --- | --- | --- | --- |
| **Reconciliation query latency** | Correlated CTE subqueries re-scanning `transition_history` | Rewrote `db/scripts/reconcile.ts` using grouped single-pass joins | **5,460 ms → 110 ms** (~50× faster) |
| **Buyer-lock contention** | `SELECT ... FOR UPDATE` on `users` blocked concurrent FK `FOR KEY SHARE` checks during `INSERT`s | Switched buyer row lock to `FOR NO KEY UPDATE` | Eliminated cross-transaction FK lock stalls |
| **Seat availability scan** | Full index/heap scan over 11,544 seats on `GET /performances/:id/availability` | Added covering index `performance_seats_pool_availability_idx (pool_id, id) INCLUDE (state)` | **1.968 ms → 0.151 ms** (**13× faster**, 180 → 6 shared buffer hits, `Index Only Scan`) |

## 3. Empirical Redis Evaluation (Kept Off by Default)

Benchmarked opt-in Redis 7 catalog caching and Lua sliding-window rate limiting across dual API instances (`45` load trials, `12` limiter bursts, `3` outage/recovery trials):

- **Catalog cache:** Produced no repeatable throughput win on local/co-located PostgreSQL (**260.0 req/s** with Redis vs **282.1 req/s** direct PostgreSQL) while adding cache-invalidation and staleness complexity.
- **Shared Redis limiter:** Documented **38/600** fail-open admissions during induced Redis outage bursts.
- **Decision:** Keep Redis **off by default**; PostgreSQL remains the sole authoritative store for inventory, deadlines, sessions, and request budgets.

## 4. Hybrid RAG Policy Retrieval & Grounded Synthesis

Evaluated across a 45-case multi-scope benchmark ([`tests/fixtures/m6/hybrid-evaluation.json`](../tests/fixtures/m6/hybrid-evaluation.json), `POLICY_EMBEDDINGS=gemini npm run policy:evaluate`, local report written to `artifacts/m6/hybrid-ablation.json`) over **53 SHA-256 hash-verified chunks** spanning global platform rules, 3 venues, and 3 events in PostgreSQL 18 + `pgvector` HNSW using live **`gemini-embedding-001`** (768-dim Matryoshka vectors):

| Retrieval Mode (`gemini-embedding-001`) | Recall@5 | MRR@5 | nDCG@5 | Top-1 Accuracy | Cross-Scope Leaks | p50 / p95 SQL |
| --- | --- | --- | --- | --- | --- | --- |
| **Lexical (`tsvector` GIN)** | 100.0% | 0.8366 | 0.8779 | 72.2% | 0 | 9.67 ms / 13.25 ms |
| **Vector (`pgvector` HNSW)** | 100.0% | 1.0000 | 1.0000 | 100.0% | 0 | 9.08 ms / 12.88 ms |
| **Hybrid RRF (`tsvector` + `pgvector`)** | **100.0%** | **0.9722** | **0.9795** | **94.4%** | **0** | **7.99 ms / 10.61 ms** |

- **Empirical cosine calibration & abstention:** Live `gemini-embedding-001` score profiling showed clean linear separation between out-of-scope negatives (max cosine `0.6081`) and answerable positives (min cosine `0.6352`). Calibrating the `gemini-` cosine abstention floor from `0.45` → `0.62` improved negative abstention from 5/9 to **9/9 (100.0%)** across out-of-scope, prompt-injection, private-data, live-availability, and action-request queries with zero hardcoded topic regexes.
- **Offline CI fallback (`local-feature-hash-768-v1`):** With zero external API calls (`npm run policy:evaluate`), Hybrid RRF outperforms both single-mode baselines (**100.0% Recall@5, 0.8981 MRR@5, 0.9239 nDCG@5, 83.3% Top-1** vs. `72.2%` lexical / `80.6%` vector, **0 cross-scope leaks**, **9/9 abstention**, `6.21 ms` p50 SQL). Hybrid RRF retains exact-term lexical recall if the external embedding API degrades.
- **Guarded synthesis:** `POLICY_SYNTHESIS=auto` (`gemini-2.5-flash` with `thinkingBudget: 512` + `gemini-embedding-001` via REST when `GEMINI_API_KEY` is configured) enforces durable PostgreSQL daily call budgets (`policy_synthesis_budgets`), strict JSON schema validation, dynamic chunk-ID enum allowlisting across `GLOBAL`/`VENUE`/`EVENT` scopes, and deterministic fallback to verified source extracts on any provider/quota/validation failure.

## 5. Seven-Day Ticket-Sales Forecasting

Chronological, event-disjoint benchmark across **204 synthetic events (5,712 daily observations)** reproduced byte-for-byte in CI (`npm run forecast:evaluate -- --check`, artifacts in [`docs/testing/m8/`](testing/m8)):

- **Held-out cohort MAE:** Reduced from **3.85 → 3.02 tickets (-21.6%)** using a 5-nearest-neighbor analogue model over recent velocity, earlier velocity, remaining capacity, and event category.
- **Stress cohort:** Explicitly surfaced regime-shift degradation when demand shocks diverge from historical analogues, reported alongside 5-NN uncertainty intervals in the Admin Forecasts workbench.

## 6. Hosted Release Verification

Live deployment on Vercel Hobby + Render Free + Supabase Free + Cloudflare Turnstile Free verified via [`scripts/release/smoke-check.mjs`](../scripts/release/smoke-check.mjs) (`7/7` checks passing: app security headers, proxied `/api/v1/health/ready`, `HttpOnly; Secure; SameSite=Lax` CSRF cookies, published catalog, strict CSP-sandboxed Turnstile widget, cross-host `404` isolation, and foreign-`Origin` `403` rejection), plus live Turnstile concierge hold creation, checkout settlement via the embedded worker, and hosted Supabase `npm run db:reconcile` (`violations: []`).

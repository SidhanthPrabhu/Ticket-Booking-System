# Seat Availability Covering-Index Benchmark — 2026-12-04

Follow-up optimization addressing the read-path SQL bottleneck identified in [M4 performance baseline](m4-performance-baseline.md#database-and-bottleneck-observations) (`GET /performances/:id/availability` scanning all `performance_seats` rows via hash join). Historical M4 evidence manifests remain unchanged.

## Change

- **Forward migration:** [`db/migrations/1795392000000_seat_availability_indexes.sql`](../../db/migrations/1795392000000_seat_availability_indexes.sql) adds:
  - `performance_seats_pool_availability_idx ON performance_seats (pool_id, id) INCLUDE (state)`
  - `performance_seats_pool_available_order_idx ON performance_seats (pool_id, display_order, id) WHERE state = 'AVAILABLE'`
- **Query simplification:** `Catalog.availability()` in [`apps/api/src/catalog.ts`](../../apps/api/src/catalog.ts) reuses the pool IDs already fetched for the performance (`WHERE pool_id = ANY($1::uuid[]) ORDER BY id`) instead of re-joining `inventory_pools`.

## Measured Before/After (`EXPLAIN (ANALYZE, BUFFERS)`)

- **Environment:** Disposable PostgreSQL 18 (`ticketflow_test`, tmpfs), M4-scale fixture (**48 published performances × 240 seats** plus 1 seeded show = **11,544 `performance_seats` rows**, 98 `inventory_pools` rows).
- **Protocol:** `VACUUM ANALYZE performance_seats, inventory_pools` before each variant; 5 warmup runs + **20 measured `EXPLAIN (ANALYZE, BUFFERS, FORMAT JSON)` runs** on the same target performance (240 seats returned).

| Metric | Before (M4 Join, No Covering Index) | After (Covering Index + `pool_id = ANY`) | Improvement |
| --- | ---: | ---: | ---: |
| **Plan scan type** | `Hash Join` (`Seq Scan` on `performance_seats` + `inventory_pools`) | `Index Only Scan` (`performance_seats_pool_availability_idx`) | Eliminated full table scan |
| **Median execution time** | `1.968 ms` (range `1.539–2.859 ms`) | **`0.151 ms`** (range `0.103–0.227 ms`) | **13.0× faster (-92.3%)** |
| **Shared buffer hits** | `180` blocks | **`6` blocks** | **-96.7% buffer reads** |
| **Heap fetches** | Full table scan | **`0`** | Pure index-only visibility |

## Limits

This is a controlled warm-cache single-query `EXPLAIN (ANALYZE, BUFFERS)` diagnostic on a disposable 11,544-seat fixture, not a full HTTP load rerun. All booking invariants, lock ordering, and full Jest (205/205) + Chromium (20/20) + `db:reconcile` suites pass with the migration applied.

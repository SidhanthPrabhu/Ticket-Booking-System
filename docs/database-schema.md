# Database Schema

TicketFlow uses **PostgreSQL 18 + `pgvector`** with forward-only SQL migrations in [`db/migrations/`](../db/migrations) (`node-pg-migrate`). All 29 application tables have Row Level Security (RLS) enabled with default-deny policies for non-owner roles (`1795478400000_enable_rls_lockdown.sql`, `1795478400001_policy_pgvector_hybrid_rag.sql`).

## Core Conventions

- **Identifiers & Timestamps:** UUID primary keys; `timestamptz` columns using `clock_timestamp()`.
- **Monetary Values:** `bigint` minor units (`paise`, `INR`), bounded (`unit_price_minor <= 1_000_000_000`, `total_minor <= 6_000_000_000`) and checked against `Number.isSafeInteger` in [`apps/api/src/db.ts`](../apps/api/src/db.ts).
- **Nonblank Strings:** Migration `1761210000001_required_strings.sql` enforces `CHECK (length(btrim(col)) > 0)` on all required text columns across the 20 core transactional tables.
- **Immutability:** Published performance layouts/prices, booking contact snapshots, and published policy collections/chunks (`BEFORE UPDATE OR DELETE` triggers) are immutable.

## Table Summary (29 Tables)

### Identity & Access (2)
| Table | Purpose & Key Constraints |
| --- | --- |
| `users` | Buyer/admin accounts; lowercase unique `email`, Argon2id `password_hash`, optional E.164 `phone_e164`, optimistic `profile_version`. |
| `sessions` | Opaque 256-bit sessions stored as SHA-256 `token_hash` and `csrf_token_hash`, with `expires_at` and `revoked_at`. Pruned by worker. |

### Catalog & Inventory (7)
| Table | Purpose & Key Constraints |
| --- | --- |
| `venues` | Reusable venue directory with structured address, IANA `timezone`, `venue_type`, and optimistic `version`. |
| `events` | Event metadata (`MOVIE`, `STAND_UP`, `CONCERT`), optional `cover_image_url`, promotion/sponsor flags, optimistic `version`. |
| `performances` | `DRAFT` or `PUBLISHED` showtimes with schedule checks (`sales_open_at < sales_close_at <= starts_at`), `configuration_version`, map geometry, and frozen `venue_snapshot` on publish. |
| `sections` | Named seated/standing sections per performance with display geometry; composite `UNIQUE(id, performance_id, allocation_mode)`. |
| `tiers` | Pricing tiers (`label`, `color_hex`) scoped to a performance. |
| `inventory_pools` | One pool per section; `capacity = available + held + confirmed`, non-negative counters, composite FKs to `sections` and `tiers`. |
| `performance_seats` | Individual numbered seats (`AVAILABLE`, `HELD`, `BOOKED`, `current_hold_id`); composite FK `(pool_id, allocation_mode)` blocks seats in standing pools; `(state = 'AVAILABLE') = (current_hold_id IS NULL)`. |

### Booking, Payments & Audit (11)
| Table | Purpose & Key Constraints |
| --- | --- |
| `holds` | 10-minute reservations (`ACTIVE`, `CHECKOUT_PENDING`, `CONFIRMED`, `EXPIRED`, `RELEASED`); `quantity BETWEEN 1 AND 6`; partial unique index `one_live_hold(buyer_id, performance_id)` for nonterminal states. |
| `hold_items` | Immutable line items per hold (1 row per seat or 1 row for standing quantity); snapshots section/tier/row/seat labels. |
| `bookings` | Checkout records (`PENDING`, `CONFIRMED`, `FAILED`, `EXPIRED`) with immutable contact and `performance_snapshot`; `BEFORE INSERT` trigger `booking_phone_required` enforces non-null `contact_phone_e164` for new bookings while preserving historical null recovery. |
| `booking_items` | Immutable per-seat or standing snapshot rows linked to `bookings` and `hold_items`. |
| `payment_attempts` | Strictly one simulated attempt per hold/booking (`UNIQUE(hold_id)`, `UNIQUE(booking_id)`). |
| `simulator_outcomes` | Deterministic scheduled payment outcomes (`success`, `failure`, `late_success`) delivered by the worker. |
| `payment_events` | Durable payment inbox (`PENDING`, `PROCESSED`, `QUARANTINED`), deduplicated by `UNIQUE(provider, event_id)`. |
| `payment_event_conflicts` | Audit log for conflicting payloads reusing an existing `event_id`. |
| `compensations` | Durable late-success compensation records (`REQUIRED`, `COMPLETED`) with `UNIQUE(attempt_id)`. |
| `idempotency_records` | Operation-scoped (`CREATE_HOLD`, `CHECKOUT`, `RELEASE_HOLD`) request fingerprints and cached responses (`UNIQUE(buyer_id, operation, key)`). |
| `transition_history` | Append-only state-transition audit trail for holds, bookings, payment attempts, payment events, and compensations. |

### Policy Knowledge (5)
| Table | Purpose & Key Constraints |
| --- | --- |
| `policy_collections` | Immutable versioned policy manifests with SHA-256 `content_hash` (`BEFORE UPDATE OR DELETE` trigger). |
| `policy_chunks` | Immutable policy passages with weighted English `tsvector` GIN index (`policy_search`), 768-dim `pgvector` `embedding` + `embedding_model` with partial HNSW cosine index (`policy_chunks_embedding_hnsw_idx`), scope metadata, and provenance JSON. |
| `policy_active` | Singleton active collection pointer with monotonic `generation` counter. |
| `policy_request_windows` | Per-buyer 5 req/min rate-limit windows for policy Q&A (pruned by worker). |
| `policy_synthesis_budgets` | Durable UTC-day external LLM call counters (`budget_day`, `call_count`) enforcing daily synthesis caps (`POLICY_SYNTHESIS_DAILY_LIMIT`). |

### Abuse Controls & Verification (4)
| Table | Purpose & Key Constraints |
| --- | --- |
| `request_budget_windows` | Shared PostgreSQL sliding/fixed rate-limit windows (`login_*`, `hold`, `checkout`, `concierge_options`, `verification_challenge`, `verification_exchange`, `catalog`). |
| `consumed_verification_proofs` | Atomic single-use proof ledger (`PRIMARY KEY (id)`). |
| `turnstile_token_reservations` | Atomic Turnstile token/challenge reservation (`PRIMARY KEY (token_hash)`, `UNIQUE (challenge_id)`). |
| `consumed_concierge_approvals` | Atomic single-use concierge hold approval ledger (`PRIMARY KEY (id)`). |

## Performance Indexes

Key indexes beyond primary/unique keys:
- `performance_seats_pool_availability_idx` on `(pool_id, id) INCLUDE (state)` — enables `Index Only Scan` for `/performances/:id/availability` (13× faster on 11,544 seats).
- `performance_seats_pool_available_order_idx` partial index on `(pool_id, display_order, id) WHERE state = 'AVAILABLE'` — accelerates concierge seat search.
- `policy_chunks_embedding_hnsw_idx` partial HNSW cosine index (`m=16, ef_construction=64`) on `policy_chunks(embedding vector_cosine_ops) WHERE embedding IS NOT NULL` — enables ~6 ms p50 Hybrid RRF retrieval.
- Partial operational scan indexes: `hold_expiry`, `due_outcomes`, `pending_events`, `required_compensations`, `promoted_events`, and `event_booking_desk`.

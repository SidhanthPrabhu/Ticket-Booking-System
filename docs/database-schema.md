# M1 database schema: complete field and relationship review

Date: 2026-10-23. Status: Accepted — user approved all eight revised M1 checklist items on 2026-10-23. Implemented by the two versioned SQL migrations under db/migrations; M2 runtime evidence is in [M2 verification](testing/m3-concurrency-and-recovery.md).

The earlier domain table listed only important fields. This document replaces that shorthand as the source for fields, nullability, references, and constraint intent. It adds contact information, reusable venues, publication/version metadata, booking snapshots, recovery diagnostics, and explicit audit references.

## Conventions

- Every table below has `id uuid PRIMARY KEY` and `created_at timestamptz NOT NULL DEFAULT clock_timestamp()`, in addition to its listed fields. IDs are internal identifiers, not proof of ownership. Fields are NOT NULL unless marked `?` (nullable).
- Mutable records explicitly list `updated_at`; services update it with every persisted change. Append-only item/audit/conflict rows have no invented update timestamp. Timestamps use timezone-aware database values; APIs use UTC ISO 8601.
- Enum names below describe allowed values, enforced by database enum/CHECK constraints. Required strings have bounded lengths and nonblank validation. Foreign-key columns are indexed for actual lookup paths; UNIQUE keys supply their own indexes.
- Money uses `bigint` minor units; initial `currency char(3)` is constrained to INR for catalog/holds/bookings/attempts/outcomes/compensations. Incoming payment_events and payment_event_conflicts may preserve another syntactically valid claimed currency for quarantine; they cannot use it to confirm a booking. Unit prices are 0–1,000,000,000 paise, quantities 1–6, and fees zero, keeping API totals safely representable as JavaScript integers. Parse pg bigint results with checked conversion; never round a floating-point rupee amount.
- Parent references use RESTRICT/NO ACTION for deletion; do not cascade-delete a buyer's booking/payment history. Explicit session cleanup can delete session rows. No blanket `deleted_at` field: disable accounts and preserve transactional records. Retention/anonymization for a public deployment is later work, not an implemented promise.

## 1. users

| Field | Type / nullability | Purpose |
| --- | --- | --- |
| full_name | varchar(120) | Buyer/admin display and booking contact name |
| email | varchar(254) | Trimmed, lowercased login/contact email; unique and CHECK stored value is normalized |
| phone_e164 | varchar(16)? | Optional international phone string, including `+`; never numeric |
| password_hash | text | Argon2id encoded hash; never plaintext or public API output |
| role | BUYER / ADMIN | Server-authorized role |
| account_status | ACTIVE / DISABLED; default ACTIVE | Stops new login and authenticated buyer actions; does not erase committed workflow recovery |
| profile_version | integer; default 1 | Positive version for contact edits and checkout confirmation |
| last_login_at | timestamptz? | Last successful login; does not change profile_version |
| updated_at | timestamptz | Last account/profile modification |

`phone_e164` may be absent on a profile, but is mandatory before creating a new booking (ADR-007). It is nonunique because it is contact data, not a login or ownership credential. Parse/normalize valid international numbers and reject malformed input. Use a same-row shape check for a plus sign followed by 2–15 digits with a nonzero first digit; application parsing still validates the actual numbering plan. Format validation does not prove ownership; no OTP, verified-phone badge, SMS delivery, or phone login is included. Do not collect date of birth, identity documents, or a buyer address without a feature needing them.

Relationships: one user has many sessions, holds, bookings, and idempotency records; admins can create many catalog records. Users can edit full_name/phone through their own profile only; email/role/status are not editable in that route. Seeded accounts remain the M2 identity starting point; public signup/password reset stay deferred.

## 2. sessions

Fields: `user_id uuid → users`, `token_hash text UNIQUE`, `csrf_token_hash text`, `expires_at timestamptz`, `revoked_at timestamptz?`, `updated_at timestamptz`.

Check expires_at > created_at. Index (user_id) and expires_at for revocation/cleanup. Session tokens are random opaque cookie values; store only hashes. No IP address/device fingerprint is needed for this demo. After login, rotate session and CSRF secrets. A separate readable CSRF cookie supplies the raw token; the session-bound CSRF endpoint validates its hash or issues/rotates a token, rather than attempting to recover a raw token from its stored hash. Pre-login CSRF uses a separate signed, short-lived bootstrap cookie/token; it does not create a fake authenticated session or nullable user.

## 3. venues

Fields: `name varchar(160)`, `address_line1 varchar(200)`, `address_line2 varchar(200)?`, `city varchar(100)`, `region varchar(100)?`, `postal_code varchar(20)?`, `country_code char(2)`, `timezone varchar(80)`, `created_by uuid → users`, `updated_at timestamptz`.

Use validated timezone identifiers and country codes. Venue names are not globally unique. The venue directory supports admin creation/editing. Its `venue_type text DEFAULT 'AUDITORIUM'` is constrained to AUDITORIUM, CINEMA, CLUB or OPEN_AIR, with a positive `version integer DEFAULT 1` for optimistic updates. The event studio generates arc seating per draft performance; arbitrary venue geometry editing remains deferred. A venue has many performances. The reusable directory is separate from each performance's immutable published location snapshot and layout.

## 4. events

Fields: `title varchar(200)`, `description text`, `category varchar(60) DEFAULT 'CONCERT' CHECK (MOVIE/STAND_UP/CONCERT)`, `language varchar(60)?`, `cover_image_url text?`, `created_by uuid → users`, `updated_at timestamptz`.

Additional event fields (2026-10-24): `promoted boolean DEFAULT false`, `sponsor_name varchar(120)?`, `promotion_priority integer DEFAULT 0` (0–100), `version integer DEFAULT 1` (>0). A nonnull sponsor must be nonblank and requires promoted=true. Promotion order has a partial index; public banners require a published upcoming performance.

One event has many performances. Venue and schedule belong to the performance, so an event can run at different locations/times. Published public listings are derived from published performances. Image URLs are optional preconfigured public asset references, not an upload/storage subsystem. No event-wide cancellation state is implied.

## 5. performances

Fields: `event_id uuid → events`, `venue_id uuid → venues`, `label varchar(120)?`, `starts_at timestamptz`, `ends_at timestamptz?`, `sales_open_at timestamptz`, `sales_close_at timestamptz`, `status DRAFT/PUBLISHED`, `configuration_version integer DEFAULT 1`, `map_width numeric`, `map_height numeric`, `stage_label varchar(80)`, `stage_geometry jsonb`, `venue_snapshot jsonb?`, `published_at timestamptz?`, `created_by uuid → users`, `updated_at timestamptz`.

Checks: sales_open_at < sales_close_at ≤ starts_at; ends_at, if supplied, > starts_at; positive dimensions/version. A PUBLISHED record requires published_at and a schema-validated venue_snapshot containing name, address, city, country, and timezone. Snapshot is generated server-side at publication. Stage geometry and section geometry use bounded coordinates in this map's coordinate system.

configuration_version is also the public layout_version; one version governs schedule/layout/pricing so two counters cannot drift. Update version on draft replacement, not on publication. Publication locks the performance and validates that its expected version still matches. Published configuration is immutable; existing publication replay returns the same version. Venue-directory edits never silently move a published performance. Initial APIs do not edit event metadata after publication; booking snapshots protect future history if that policy changes.

## 6. sections

Fields: `performance_id uuid → performances`, `label varchar(80)`, `allocation_mode SEATED/STANDING`, `geometry jsonb`, `display_order integer DEFAULT 0`, `updated_at timestamptz`.

Unique (performance_id, label). A section belongs to one performance; each initial section has exactly one inventory pool. It can share a tier with another section. UNIQUE(id, performance_id, allocation_mode) is a composite-FK target. Geometry is display data; it never determines available inventory. Draft/publication validation enforces geometry shape/bounds.

## 7. tiers

Fields: `performance_id uuid → performances`, `label varchar(80)`, `description varchar(400)?`, `color_hex char(7)`, `display_order integer DEFAULT 0`, `updated_at timestamptz`.

Unique (performance_id, label), plus UNIQUE(id, performance_id) for membership references. Color uses a validated hex value; labels/prices/states must remain understandable without color. One tier can price multiple sections; VIP does not automatically imply SEATED. Price is stored on the pool so section prices can be represented explicitly.

## 8. inventory_pools

Fields: `performance_id uuid → performances`, `section_id uuid UNIQUE`, `tier_id uuid`, `allocation_mode SEATED/STANDING`, `unit_price_minor bigint`, `currency char(3)`, `capacity integer`, `available integer`, `held integer DEFAULT 0`, `confirmed integer DEFAULT 0`, `updated_at timestamptz`.

Composite FKs: (section_id, performance_id, allocation_mode) → sections; (tier_id, performance_id) → tiers. The duplicated mode is constrained membership data, not an independently editable second truth. Export UNIQUE(id, performance_id, allocation_mode) and UNIQUE(id, allocation_mode) for dependent references.

Checks: 1 ≤ capacity ≤ 1,000,000; counters nonnegative and capacity = available + held + confirmed; unit price bounds and INR. For seated pools capacity equals configured seat-row count, verified transactionally at publication and reconciliation. Draft pools begin available=capacity, held=confirmed=0; publication validates/freezes them rather than adding capacity again. One section/pool per hold is the proposed first-release boundary.

## 9. performance_seats

Fields: `pool_id uuid`, `allocation_mode SEATED DEFAULT SEATED` (CHECK fixed to SEATED), `row_label varchar(20)`, `seat_label varchar(20)`, `x numeric`, `y numeric`, `display_order integer DEFAULT 0`, `state AVAILABLE/HELD/BOOKED DEFAULT AVAILABLE`, `current_hold_id uuid?`, `updated_at timestamptz`.

Composite FK (pool_id, allocation_mode) → inventory_pools makes a seat in a standing pool invalid. Unique (pool_id, row_label, seat_label), plus UNIQUE(id, pool_id) for membership. Performance/section/tier derive from pool, avoiding an independently editable redundant performance ID. Coordinates must be within the published map (service/publication check).

Check AVAILABLE iff current_hold_id IS NULL; HELD/BOOKED require it. Composite FK (current_hold_id, pool_id) → holds ensures the current owner belongs to this pool. Seat rows are created with null owners, then holds are inserted before claiming seats, avoiding a mandatory insertion cycle. The owner hold's state agreeing with HELD/BOOKED is a transaction/reconciliation invariant. A BOOKED seat keeps the confirmed hold as owner; historical hold items do not independently claim inventory.

## 10. holds

Fields: `buyer_id uuid → users`, `performance_id uuid`, `pool_id uuid`, `allocation_mode SEATED/STANDING`, `quantity smallint`, `state ACTIVE/CHECKOUT_PENDING/CONFIRMED/EXPIRED/RELEASED`, `unit_price_minor bigint`, `subtotal_minor bigint`, `fee_minor bigint DEFAULT 0`, `total_minor bigint`, `currency char(3)`, `expires_at timestamptz`, `checkout_started_at timestamptz?`, `confirmed_at timestamptz?`, `expired_at timestamptz?`, `released_at timestamptz?`, `release_reason varchar(60)?`, `updated_at timestamptz`.

Composite FK (pool_id, performance_id, allocation_mode) → inventory_pools. Checks: quantity 1–6; subtotal = unit price × quantity; fee = 0; total = subtotal + fee; expiry > creation; valid state/timestamp pairs. A confirmed hold must have checkout_started_at/confirmed_at; EXPIRED requires expired_at; RELEASED requires released_at/release_reason. Other terminal timestamps remain null. created_at is explicitly set to the sampled creation decision time so the ten-minute calculation uses the same instant.

Partial UNIQUE(buyer_id, performance_id) WHERE state IN (ACTIVE, CHECKOUT_PENDING); index that state set by expires_at for cleanup. This predicate deliberately uses no time function. Export UNIQUE(id, pool_id), UNIQUE(id, pool_id, allocation_mode), and UNIQUE(id, buyer_id, performance_id, pool_id) for children. Expired-but-unreleased holds still own allocation and occupy the nonterminal slot. Cumulative six-ticket enforcement is a locked service check, not a row CHECK.

## 11. hold_items

Fields: `hold_id uuid`, `pool_id uuid`, `allocation_mode SEATED/STANDING`, `performance_seat_id uuid?`, `quantity smallint`, `section_label_snapshot varchar(80)`, `tier_label_snapshot varchar(80)`, `row_label_snapshot varchar(20)?`, `seat_label_snapshot varchar(20)?`.

Composite FKs: (hold_id, pool_id, allocation_mode) → holds; (performance_seat_id, pool_id) → performance_seats when seat ID is nonnull. Check SEATED requires seat ID/row/seat labels and quantity=1; STANDING requires no seat ID/row/seat labels and quantity 1–6. Unique (hold_id, performance_seat_id) for seated items; partial UNIQUE(hold_id) WHERE performance_seat_id IS NULL for one standing item. Since the mode is tied to the hold/pool, a hold cannot mix item modes. Export UNIQUE(id, hold_id) for booking linkage.

All selected seat rows must be represented exactly once and sum to hold.quantity; that cross-row equality is enforced by the transaction and checked by reconciliation. Snapshots preserve labels. Never delete historical items on expiry/release or put a global UNIQUE on historical performance_seat_id.

## 12. bookings

Fields: `booking_reference varchar(32) UNIQUE`, `hold_id uuid UNIQUE`, `buyer_id uuid`, `performance_id uuid`, `pool_id uuid`, `status PENDING/CONFIRMED/FAILED/EXPIRED`, `quantity smallint`, `unit_price_minor bigint`, `subtotal_minor bigint`, `fee_minor bigint DEFAULT 0`, `total_minor bigint`, `currency char(3)`, `contact_name varchar(120)`, `contact_email varchar(254)`, `contact_phone_e164 varchar(16)?`, `contact_profile_version integer`, `performance_snapshot jsonb`, `confirmed_at timestamptz?`, `failed_at timestamptz?`, `expired_at timestamptz?`, `failure_reason varchar(60)?`, `updated_at timestamptz`.

Composite FK (hold_id, buyer_id, performance_id, pool_id) → holds prevents a booking from claiming another buyer/performance/pool. Export UNIQUE(id, hold_id) for child attempts/items. Monetary/quantity checks mirror holds; exact equality to hold is copied/validated transactionally. Booking status requires matching terminal timestamp/reason; a booking cannot be both confirmed and failed/expired.

booking_reference is a user-friendly random lookup/display reference allocated at checkout, including PENDING bookings; it is not proof of payment or a ticket/secret. Owner authorization still applies. Index (buyer_id, created_at, id) for stable cursor pagination.

Since the user revision on 2026-10-24, new bookings require a nonnull phone. Checkout rejects PHONE_REQUIRED under the buyer lock; a BEFORE INSERT trigger also rejects null contact_phone_e164. Historical null contacts remain nullable/readable, so recovery updates of older bookings continue. The `(performance_id,created_at DESC,id DESC)` index supports the admin booking desk. Copy profile contact fields at checkout under the buyer lock after validating expected_profile_version; later profile edits do not rewrite old booking contacts. performance_snapshot fixes event title, start/end time, venue name/address/timezone, stage/section context, and published configuration_version. No raw profile or contact data goes in public availability, logs, or payment-event payloads. There is no separate attendee-per-ticket/contact table in this release.

## 13. booking_items

Fields: `booking_id uuid`, `hold_id uuid`, `hold_item_id uuid UNIQUE`, `quantity smallint`, `unit_price_minor bigint`, `line_total_minor bigint`, `section_label varchar(80)`, `tier_label varchar(80)`, `row_label varchar(20)?`, `seat_label varchar(20)?`.

Composite FKs: (booking_id, hold_id) → bookings; (hold_item_id, hold_id) → hold_items. One booking item corresponds to one held item, preserving standing quantity or exact-seat labels. Check line total = unit price × quantity. Item totals/counts must sum to booking totals/quantity, validated transactionally. Snapshot rows are immutable and do not own inventory. No QR scanning/admission subsystem is implied by this booking record.

## 14. payment_attempts

Fields: `hold_id uuid UNIQUE`, `booking_id uuid UNIQUE`, `provider SIMULATOR`, `provider_reference varchar(100) UNIQUE`, `status PENDING/SUCCEEDED/FAILED`, `amount_minor bigint`, `currency char(3)`, `started_at timestamptz`, `succeeded_at timestamptz?`, `failed_at timestamptz?`, `failure_code varchar(60)?`, `updated_at timestamptz`.

Composite FK (booking_id, hold_id) → bookings prevents mismatching two valid unrelated records. Amount/currency are derived from the immutable booking total, never client-provided payment fields. Status-specific timestamps are constrained. Every checkout has at most one attempt; an uncertain result never creates another attempt or overwrites a terminal outcome. Index pending attempts by started_at for diagnostic age queries.

## 15. simulator_outcomes

Fields: `attempt_id uuid UNIQUE → payment_attempts`, `provider_event_id varchar(120) UNIQUE`, `scenario_code varchar(60)`, `outcome SUCCEEDED/FAILED`, `amount_minor bigint`, `currency char(3)`, `due_at timestamptz`, `first_delivered_at timestamptz?`, `delivery_attempts integer DEFAULT 0`, `last_delivery_error_code varchar(60)?`, `updated_at timestamptz`.

Attempt/outcome/event identity, amounts and due_at are immutable once checkout commits. Delivery diagnostics may change; delivery attempts never alter what happened financially. Index due_at where first_delivered_at is null. Mark delivery only after durable inbox receipt; a crash before acknowledgment allows harmless redelivery. Scenario selection is server/test configuration, not a public buyer field.

## 16. payment_events

Fields: `provider SIMULATOR`, `event_id varchar(120)`, `claimed_attempt_reference varchar(120)`, `resolved_attempt_id uuid? → payment_attempts`, `payload_hash char(64)`, `outcome SUCCEEDED/FAILED`, `amount_minor bigint`, `currency char(3)`, `processing_state PENDING/PROCESSED/QUARANTINED`, `received_at timestamptz`, `processed_at timestamptz?`, `quarantined_at timestamptz?`, `reason_code varchar(60)?`, `processing_attempts integer DEFAULT 0`, `last_error_code varchar(60)?`, `updated_at timestamptz`.

Unique (provider, event_id). This resolves a gap in the earlier blueprint: an unknown external attempt reference must be retainable without inventing a valid FK. Store the claimed reference as text; only an actually resolved record gets the nullable FK. Pending/processed events require a resolved attempt; unknown references are quarantined at receipt. Match immutable simulator identity/outcome/amount/currency before processing; contradictory events never replace accepted outcomes.

Index PENDING rows by received_at. PROCESSED requires processed_at; QUARANTINED requires timestamp/reason. processing_attempts counts worker evaluations, not new charges; increment in a separate short bookkeeping transaction before business locking (and release it), or on committed evaluations, never while holding an inbox lock then acquiring buyer/pool locks. Diagnostic count need not capture attempts rolled back by crashes.

Only store normalized bounded fields and their canonical hash, not arbitrary raw payloads. Redelivery with identical event ID/hash returns the original event. A changed hash creates a conflict record, not an overwrite of the original event.

## 17. payment_event_conflicts

Fields: `original_event_id uuid → payment_events`, `observed_payload_hash char(64)`, `observed_attempt_reference varchar(120)`, `observed_outcome SUCCEEDED/FAILED`, `observed_amount_minor bigint`, `observed_currency char(3)`, `reason_code varchar(60)`.

Unique (original_event_id, observed_payload_hash) prevents repeated conflicting deliveries from replacing the original or generating unbounded duplicate diagnostics for the same conflict. This is sanitized append-only evidence. No inventory/payment transition is authorized by a conflict record. The original valid event remains processable.

## 18. compensations

Fields: `attempt_id uuid UNIQUE → payment_attempts`, `state REQUIRED/COMPLETED`, `reason_code varchar(60)`, `amount_minor bigint`, `currency char(3)`, `simulator_reference varchar(120) UNIQUE`, `completed_at timestamptz?`, `processing_attempts integer DEFAULT 0`, `last_error_code varchar(60)?`, `updated_at timestamptz`.

Initial compensation is always the full succeeded attempt amount. Match amounts/currency transactionally, one record per attempt. REQUIRED has no completion timestamp; COMPLETED requires it. Index REQUIRED by created_at. Reference and unique attempt guarantee repeated simulator recovery cannot create two logical compensations. No real provider refund is performed.

## 19. idempotency_records

Fields: `buyer_id uuid → users`, `operation CREATE_HOLD/CHECKOUT/RELEASE_HOLD`, `key varchar(128)`, `request_fingerprint char(64)`, `response_status smallint?`, `response_body jsonb?`, `completed_at timestamptz?`.

Unique (buyer_id, operation, key). Fingerprint is over the API's canonical validated request, including checkout profile version. Status/body/completion are all null only for an uncommitted provisional key reservation, or all populated. The service never commits an unfinished key record. Transient failures roll back the provisional row; final business rejections commit a stored response. Row CHECKs validate response shape combinations but do not themselves prove service code cannot commit a placeholder; test and monitor that invariant.

Keep keys for the initial demo lifetime. Replays recheck authorization and return the original outcome. Do not store raw credentials/contact input or create idempotency links that cascade-delete the booking when keys are eventually cleaned up. Profile PUT uses desired-state/version semantics, not this booking-operation table.

## 20. transition_history

Fields: `target_kind HOLD/BOOKING/PAYMENT_ATTEMPT/COMPENSATION/PAYMENT_EVENT`, nullable typed FKs `hold_id → holds`, `booking_id → bookings`, `payment_attempt_id → payment_attempts`, `compensation_id → compensations`, `payment_event_id → payment_events`; `actor_kind USER/WORKER/SIMULATOR`, `actor_user_id uuid? → users`, `from_state varchar(40)?`, `to_state varchar(40)`, `reason_code varchar(60)`, `request_id uuid?`, `source_payment_event_id uuid? → payment_events`.

Exactly one target FK must be set and must match target_kind. USER requires actor_user_id; internal actors leave it null. Creation has null from_state. This replaces an unenforced polymorphic aggregate_id; every logged target now has a real FK. Allowed state transitions and ownership are validated by the domain service; append history with the same business transaction. Index each populated target by (target ID, created_at, id). Store no arbitrary freeform PII/error payload. No update/delete path is exposed.

## Relationship overview

```mermaid
erDiagram
    USERS ||--o{ SESSIONS : authenticates
    USERS ||--o{ HOLDS : owns
    USERS ||--o{ BOOKINGS : owns
    VENUES ||--o{ PERFORMANCES : hosts
    EVENTS ||--o{ PERFORMANCES : schedules
    PERFORMANCES ||--o{ SECTIONS : contains
    PERFORMANCES ||--o{ TIERS : prices
    SECTIONS ||--o| INVENTORY_POOLS : has
    TIERS ||--o{ INVENTORY_POOLS : labels
    INVENTORY_POOLS ||--o{ PERFORMANCE_SEATS : contains
    INVENTORY_POOLS ||--o{ HOLDS : allocates
    HOLDS ||--|{ HOLD_ITEMS : records
    HOLDS ||--o| BOOKINGS : checks_out
    BOOKINGS ||--|{ BOOKING_ITEMS : snapshots
    HOLD_ITEMS ||--o| BOOKING_ITEMS : copied_to
    BOOKINGS ||--|| PAYMENT_ATTEMPTS : initiates
    PAYMENT_ATTEMPTS ||--|| SIMULATOR_OUTCOMES : schedules
    PAYMENT_ATTEMPTS o|--o{ PAYMENT_EVENTS : resolves
    PAYMENT_EVENTS ||--o{ PAYMENT_EVENT_CONFLICTS : preserves
    PAYMENT_ATTEMPTS ||--o| COMPENSATIONS : may_require
    USERS ||--o{ IDEMPOTENCY_RECORDS : scopes
```

Cardinality describes committed valid workflows. Draft sections can temporarily have no pool; publication requires exactly one. New bookings/attempts/outcomes/items commit together; a bare hold has no booking until checkout. Quarantined inbox entries may have no resolved attempt. transition_history's typed optional links are described above rather than drawing five misleading mandatory relationships.

## Enforcement and revision review

| Property | Database enforcement | Transaction / application evidence still needed |
| --- | --- | --- |
| User contact | Required bounded name/email; normalized unique email; optional phone shape | Phone parsing, profile ownership/version, no unearned verification |
| Correct performance/pool/seat/hold membership | Composite unique/FK chains with explicit mode; current-seat owner same pool | Publication geometry/count validation and all selected items committed together |
| Exactly one current seat owner | One performance-seat row and one current_hold_id; state/null check | Owner hold state, counters, item consistency, and release/confirm lock protocol |
| No standing oversell | Nonnegative pool counters and capacity equation | Atomic locked allocation, retries, and counter/hold reconciliation |
| Frozen booking identity/terms | FK membership and immutable snapshot columns | Copy profile/configuration/price atomically and reject stale displayed terms |
| Payment deduplication | Unique attempt/booking/hold and provider/event ID; typed nullable reference for unknown events | Ledger validation, terminal-state guards, quarantine and compensation |
| Audit integrity | Concrete target FKs and one-target checks | Valid transitions and same-transaction inserts; no PII in metadata |

Use composite keys and checks for actual relational constraints; cross-table counts still require transactions and tests. See [PostgreSQL constraints](https://www.postgresql.org/docs/18/ddl-constraints.html). Phone parsing/formatting can use a maintained implementation based on [Google libphonenumber](https://github.com/google/libphonenumber); M2 pins libphonenumber-js 1.13.15 and uses its max numbering-plan metadata.

The schema now contains 20 tables. Venues and payment_event_conflicts are the two additions to the earlier 18-table summary; other changes fill fields and fix relationships. Profile, contact snapshots, event-reference fixes and DDL are implemented in M2. Selected actual constraints and transaction flows have runtime evidence; the remaining controlled matrix is M3 work.

## M6 additive knowledge and request metadata

The original twenty business tables above remain unchanged by M6. [Migration 1792890000000](../db/migrations/1792890000000_policy_knowledge.sql) adds four relations (24 application tables total), separate from booking/payment history:

| Relation | Fields and constraints | Purpose |
| --- | --- | --- |
| policy_collections | `revision text PK`, bounded safe identifier; `content_hash char(64)` validated SHA-256; `manifest jsonb`; `published_at timestamptz DEFAULT clock_timestamp()`; all NOT NULL | Exact approved manifest; immutable UPDATE/DELETE trigger; one revision cannot acquire different content |
| policy_chunks | Composite PK `(collection_revision text FK, chunk_id text)`; NOT NULL policy_id, positive policy_revision, title/heading/body, content_hash, language=en, audience=PUBLIC_POLICY, topic, scope_kind, effective_from, provenance jsonb, related_ids text[], search_vector tsvector. Nullable `scope_id uuid` iff GLOBAL; nullable exclusive `effective_to timestamptz` > effective_from | Complete immutable passages, source provenance and weighted search index. Body 1–2,000 UTF-8 bytes; GIN search and collection/language/scope indexes |
| policy_active | Singleton boolean PK constrained true; NOT NULL collection_revision FK, positive generation bigint default 1, activated_at timestamptz default clock_timestamp() | Atomic active snapshot pointer; generation detects activation/rollback while answering |
| policy_request_windows | `buyer_key char(64) PK`; NOT NULL window_start timestamptz and positive request_count integer | SHA-256-derived pseudonymous account admission counter; no question/contact/session data; independent of booking-domain idempotency |

Imports validate source allowlist/path/hash, chunk IDs/hashes/size, required related IDs, document scope membership, effective intervals, duplicate topic/scope overlap and supersession before activation. Collection/chunk rows and pointer change in one transaction under a knowledge-only advisory lock. A bad import leaves the old pointer/artifacts intact. Re-activating superseded/expired/future content is rejected; safe collection-only rollback preserves exact published citation history. There are no cascades into booking tables and no automatic history deletion. No model/vector table, embeddings, external store or model setup is implemented.

## M7 request-budget pilot

[Migration 1795305600000](../db/migrations/1795305600000_request_budgets.sql) adds `request_budget_windows`. The composite primary key is `(scope text, subject char(64))`. `subject` is a server-keyed digest. `expires_at timestamptz` is indexed for cleanup, and `admitted integer` is positive. Every field is required. The table has no foreign keys to booking or identity records. The booking admission update participates in the same transaction as the new idempotency outcome. The separate expiry index allows small cleanup batches that skip rows locked by active requests.

[Migration 1795305600001](../db/migrations/1795305600001_human_verification.sql) adds `consumed_verification_proofs` with a unique `id uuid` and indexed `expires_at timestamptz`. The table stores consumed proof IDs only. The transaction that admits the login or hold also records proof consumption. The worker deletes expired entries in batches of up to 1,000.

M7 adds `consumed_concierge_approvals` with `id uuid` as primary key and indexed `expires_at timestamptz`. Approval consumption commits with the exact hold outcome. `turnstile_token_reservations` stores a `token_hash char(64)` primary key, distinct `challenge_id uuid` and indexed `expires_at timestamptz`. Reserving before Siteverify prevents concurrent upstream redemptions, including after an ambiguous failure. Both relations are temporary operational state without booking/contact foreign keys.

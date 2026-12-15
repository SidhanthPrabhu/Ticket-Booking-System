# M1 REST API contract

Date: 2026-10-23. Version: `/api/v1`. Status: Accepted M1 design, approved 2026-10-23; routes implemented in M2; see [runtime evidence](testing/m3-concurrency-and-recovery.md).

Business rules come from [ADR-005](adr/005-hold-payment-lifecycle.md). [Identity](security-and-identity.md) defines cookies, CSRF, roles, and ownership. All buyer IDs come from the authenticated session.

## Conventions

- JSON requests/responses; UUID identifiers; UTC ISO 8601 timestamps; money in integer paise with `currency: "INR"`.
- Every response includes request_id; authenticated workflow responses are `Cache-Control: no-store`. Prices and inventory are always rechecked by the server.
- All buyer domain POST operations require `Idempotency-Key` (16–128 printable ASCII characters), session cookie, CSRF token, and matching Origin. Auth mutations require CSRF/Origin rules but no domain idempotency record. Reject missing/malformed keys before mutation.
- Scope a key to buyer plus operation (`create_hold`, `checkout`, `release_hold`). Include target resource IDs in the fingerprint, not key scope; reusing a checkout key for a different hold conflicts.
- Seat lists must contain 1–6 distinct IDs. Quantity must be an integer 1–6. Exactly one selection mode is allowed; seat count must equal requested quantity. Enforce buyer cumulative performance limit separately.
- Reject unknown mutation fields and client-supplied buyer_id, status, deadlines, payment-success flags, or arbitrary payment amount. Body size cap initially 64 KiB for buyer calls and 1 MiB for admin draft configuration. Catalog pages default 20, maximum 100; use opaque cursors.
- Successful same-key replay returns the original status/body/resource IDs/deadline and `Idempotency-Replayed: true`. GET retrieves current status. A business rejection is also a replayable outcome; new terms/selections require a new key. Transient system failures are not stored as final responses.

## Routes

| Method and path | Caller | Request / response | Outcome |
| --- | --- | --- | --- |
| GET `/auth/csrf` | Browser | Return session/pre-login-bound CSRF token; no-store | 200 |
| POST `/auth/login` | Browser | email/password; validates Origin/pre-login CSRF; creates opaque session and returns sanitized identity | 200 / 401 |
| POST `/auth/logout` | Session | Revokes session and clears cookie; repeated logout does not recreate it | 204 |
| GET `/auth/me` | Session | Current user ID/role, full_name/email/phone_e164, profile_version and CSRF metadata; no credentials | 200 / 401 |
| GET `/me/profile` | Session | Own full_name, email, phone_e164, profile_version; no-store | 200 / 401 |
| PUT `/me/profile` | Session | expected_profile_version, full_name and phone_e164 (or null); email/role/status are read-only here | 200 / 409 / 422 |
| GET `/events?cursor=&limit=` | Public | Published event summaries and next_cursor | 200 |
| GET `/events/{eventId}` | Public | Details, venue timezone, published performances | 200 / 404 |
| GET `/performances/{id}/map` | Public | Immutable layout_version, stage/screen, sections, pools, tier/price, seat IDs/labels/coordinates; no buyer data | 200 / 404 |
| GET `/performances/{id}/availability` | Public | snapshot_at, server_now, pool available/held/confirmed counts, seat states; no holder identities | 200 / 404 |
| POST `/holds` | BUYER | Performance, pool, selection and expected price; creates whole selection | 201 / domain error |
| GET `/holds/{id}` | Owner | Stored/effective state, deadline, server_now, selection/price snapshot, booking/attempt reference if created | 200 / 404 |
| POST `/holds/{id}/release` | Owner | Empty JSON body; ACTIVE→RELEASED or overdue→EXPIRED; terminal RELEASED/EXPIRED returns current outcome; CHECKOUT_PENDING/CONFIRMED conflicts | 200 / 409 |
| POST `/holds/{id}/checkout` | Owner | Expected total/currency from displayed hold; creates one PENDING booking/attempt/simulator outcome | 202 / domain error |
| GET `/bookings?cursor=&limit=` | BUYER | Caller’s bookings only, newest first | 200 |
| GET `/bookings/{id}` | Owner | Booking, selection snapshot, payment/compensation dimensions, effective hold validity, status URL | 200 / 404 |
| GET `/admin/venues?cursor=&limit=` | ADMIN | Editable venue directory with structured address/timezone/type/version for draft selection | 200 |
| GET `/admin/events?cursor=&limit=` | ADMIN | Draft and published event summaries; separate from public catalog | 200 |
| GET `/admin/events/{id}/performances` | ADMIN | Draft and published configurations, IDs and versions for recovery after uncertain create responses | 200 / 404 |
| POST `/admin/events` | ADMIN | Draft event metadata | 201 |
| POST `/admin/events/{id}/performances` | ADMIN | Draft venue_id, schedule, map/stage, sections, tiers, pools, seated labels/coordinates or standing capacity; validates entire configuration atomically | 201 / 422 |
| PUT `/admin/performances/{id}/configuration` | ADMIN | Replace complete DRAFT configuration with expected configuration_version; never mutate a published layout | 200 / 409 |
| POST `/admin/performances/{id}/publish` | ADMIN | expected configuration_version; validate and initialize/freeze inventory and publish atomically | 200 / 409 / 422 |
| GET `/admin/operations` | ADMIN | Sanitized pending/overdue inbox/compensation/hold counts and oldest ages | 200 |
| GET `/health/live` | Public/operator | Process liveness only | 200 |
| GET `/health/ready` | Public/operator | Database/migration readiness; no DSN/secrets | 200 / 503 |

All nonpublic routes return 401 without valid authentication and 403 for an incorrect role/CSRF/Origin violation. An owner route returns 404 for another buyer's ID. Draft content is never exposed through public routes. Payment delivery, finalization, and compensation are internal service methods, not public HTTP endpoints.

Admin publication takes a draft performance lock and verifies the submitted configuration version. A repeated publish of the same version returns the existing published record; a different payload/version conflicts. Event/draft creation is not automatically retried after an uncertain response; admin reads the draft list before resubmission (use the admin event/performance lists above). No user traffic can book a DRAFT performance.

## Profile and field contracts

The [schema specification](database-schema.md) defines exact fields and nullability. The contact profile requires full_name and normalized email; phone_e164 may be absent on a profile, but is required to create a new booking since the 2026-10-24 user revision. It remains parsed/normalized, nonunique and unverified. Seeded users supply initial contact data. No public signup, OTP, phone login, email/phone delivery, or attendee-registration flow is added.

PUT `/me/profile` accepts only expected_profile_version, full_name, and phone_e164 (null clears it). It validates CSRF/Origin and locks the authenticated user's row. A stale version returns PROFILE_CHANGED; the client GETs the current profile before choosing whether to resubmit. Increment profile_version only on an actual contact change; never on login/session activity. This desired-state/versioned PUT does not use booking idempotency records or alter existing bookings. Repeating a lost-response PUT may return a version conflict; it cannot overwrite an intervening edit without review. No public profile-by-user-ID endpoint exists.

Public event/performance/map DTOs explicitly select allowed catalog/location/layout fields. Owner booking DTOs may include that booking's contact snapshot and reference. Never serialize database rows wholesale: password_hash, session hashes, other buyers' phones, and worker/audit diagnostics are not public response fields. Admin venue selection uses the editable directory; draft configuration carries venue_id and reads its server-generated snapshot at publication.

## Hold request examples

Seated selection:

```json
{
  "performance_id": "<uuid>",
  "pool_id": "<uuid>",
  "selection": {
    "mode": "SEATED",
    "quantity": 2,
    "seat_ids": ["<seat-uuid-1>", "<seat-uuid-2>"]
  },
  "expected_unit_price_minor": 150000,
  "currency": "INR"
}
```

Standing selection:

```json
{
  "performance_id": "<uuid>",
  "pool_id": "<uuid>",
  "selection": {"mode": "STANDING", "quantity": 3},
  "expected_unit_price_minor": 75000,
  "currency": "INR"
}
```

The backend verifies pool/performance/mode membership and that every seat belongs to the pool. Seated quantity is not a request for automatic seat selection. Reject a standing request containing seat_ids. The price check prevents silently allocating tickets on changed terms, even though published prices are frozen initially.

201 response fields: request_id, hold_id, performance_id, pool_id, stored_state ACTIVE, effective_state ACTIVE, selection, tier/section labels, unit_price_minor, total_minor, currency, created_at, expires_at, server_now, status_url. Seat and price snapshots are server-generated. The UI shows an explicit reserve action before this mutation; clicking the map alone does not allocate.

## Checkout and status

Checkout body contains `expected_total_minor`, `currency`, and `expected_profile_version`. The UI displays the current profile contact information before the explicit checkout action. Under the buyer lock, reject PROFILE_CHANGED if that contact version has changed; require a phone (422 PHONE_REQUIRED if absent) and copy full_name/email/phone into the booking atomically so later profile edits cannot change old booking contacts. Derive the actual amount from the persisted hold; a mismatch returns TERMS_CHANGED with no new payment. The 202 response returns hold_id, booking_id, booking_reference, attempt_id, booking_status PENDING, payment_status PENDING, expires_at, server_now, and status_url. It does not claim a confirmed booking.

The buyer polls the status URL (initially every 2 seconds, stop on terminal booking plus terminal payment/compensation; back off on errors). A booking may be EXPIRED while payment is still PENDING or compensation REQUIRED. Show “booking expired; payment resolution pending” rather than implying no payment occurred. Browser refresh does not restart payment. On uncertain POST outcome, retry with the same key or GET the known hold/booking; never generate a new key automatically.

Status reads do not mutate. If a nonterminal persisted hold's deadline has passed, return effective_state EXPIRED with stored_state unchanged and allocation_cleanup_pending true until worker release commits. Public availability still counts such seats/quantities as unavailable. For a PENDING booking with an overdue hold, report booking_status PENDING and effective_booking_status EXPIRED with resolution_pending; the worker persists the terminal state. Return server_now for countdown alignment.

## Errors

```json
{
  "request_id": "<uuid>",
  "error": {
    "code": "SEATS_UNAVAILABLE",
    "message": "Some selected seats are no longer available.",
    "retryable": false,
    "details": {"unavailable_seat_ids": ["<requested-seat-uuid>"]}
  }
}
```

| HTTP | Codes | Meaning / client action |
| --- | --- | --- |
| 400 | INVALID_REQUEST, IDEMPOTENCY_KEY_REQUIRED | Malformed JSON/UUID/header; fix request |
| 401 / 403 | UNAUTHENTICATED / FORBIDDEN, CSRF_REJECTED | Authenticate or stop prohibited action |
| 404 | NOT_FOUND | Missing, unpublished, or not caller-owned resource |
| 409 | SEATS_UNAVAILABLE, INSUFFICIENT_CAPACITY | Nothing from this request was allocated; refresh and select again with a new key |
| 409 | ACTIVE_HOLD_EXISTS, PURCHASE_LIMIT_EXCEEDED | Resume/release own live hold or reduce requested quantity; do not silently replace it |
| 409 | IDEMPOTENCY_CONFLICT, TERMS_CHANGED, PROFILE_CHANGED, INVALID_STATE, CONFIGURATION_CONFLICT | Changed key payload, displayed terms/contact, lifecycle, or draft version; inspect current state |
| 410 | HOLD_EXPIRED, SALES_CLOSED | Expiry cleanup commits if discovered; obtain fresh availability; expired key replay does not create a new hold |
| 422 | INVALID_SELECTION, INVALID_CONFIGURATION | Seat/quantity/mode/cross-pool or draft-layout validation failed |
| 503 | CONTENTION_RETRY, DEPENDENCY_UNAVAILABLE | Retry-After on bounded contention; retry same key and reconcile status |
| 500 | INTERNAL_ERROR | Sanitized unexpected failure; unknown result requires same-key lookup/retry |

Do not return a conflict seat list for arbitrary seat IDs outside the requested authorized/public performance. Business errors and resource ownership checks must not leak other buyers' hold/payment identifiers.

## Event studio extension — 2026-10-24 (ADR-007)

- GET `/events` and `/admin/events` also accept `category=MOVIE|STAND_UP|CONCERT` and bounded `q` title/description search. Categories default to CONCERT on creation; unknown categories reject. Public summary fields include version/promotion metadata and the next performance date, starting price and city when available.
- GET `/promotions`: public, at most six promoted events with a PUBLISHED future performance, sorted priority DESC then creation time/ID DESC. Sponsor name distinguishes sponsored banners from editorial features. Draft-only/ended shows never appear in banners.
- GET `/admin/events/{id}` and `/admin/venues/{id}`: ADMIN single-record reads for editor/version refresh, 404 if absent.
- PUT `/admin/events/{id}`: eventInput plus `expected_version`; update metadata and increment version, 409 EVENT_CONFLICT if stale/missing. Historical booking snapshots remain unchanged.
- PUT `/admin/events/{id}/promotion`: `expected_version`, `promoted` boolean, `sponsor_name` string/null, `promotion_priority` integer 0–100. Sponsor requires promotion. Increment shared event version; 409 EVENT_CONFLICT on stale/missing record.
- POST `/admin/venues`: name, address_line1, nullable address_line2/region/postal_code, city, uppercase two-letter country_code, valid IANA timezone, venue_type AUDITORIUM/CINEMA/CLUB/OPEN_AIR. Returns created record/version (201).
- PUT `/admin/venues/{id}`: same fields plus expected_version; 409 VENUE_CONFLICT if stale/missing. Updates directory only; published venue snapshots remain frozen.
- GET `/admin/events/{id}/bookings`: ADMIN, cursor/limit, optional performance_id/status/q (bounded 100-character reference/name/email/phone search). Reject performance IDs belonging to another event. Returns booking references, buyer IDs and booking contact snapshots, tickets/seat labels, performance, stored booking/payment/compensation status. The response summary covers the selected event/performance; status/search narrow only the paginated list. Counts/revenue reflect committed stored states and simulated amounts. All reads are no-store; buyers receive 403, anonymous callers 401.

All new mutations retain CSRF/Origin/role checks and strict input validation. Event/venue version conflicts require reloading the record. Create endpoints are not automatically retried after an uncertain response. The shared arc-layout builder supports up to 1,000 numbered seats, 4–24 seats per row, any VIP count within the total and optional standing capacity; generation rejects layouts exceeding map bounds. Existing configuration validation/publication rules still apply. Profiles can remain phone-less for browsing/holds, but new checkout requires a phone; historical contact snapshots and payment replay/recovery continue unchanged.

## M5 opt-in infrastructure experiments

The default demo API retains the accepted contract. When `HOLD_LIMITER=redis` is explicitly enabled, POST `/holds` can return **429 RATE_LIMITED** with `Retry-After` and `error.details.retry_after_seconds`, after BUYER authentication, CSRF/Origin and valid idempotency-header checks. The shared key derives only from the authenticated account, never request buyer IDs or forwarded IP. The experimental request budget is separate from the accepted six-ticket and one-live-hold rules. A 429 has no allocation/idempotency side effect; preserve the original key when retrying an uncertain earlier operation. Checkout/release/status and worker recovery bypass the limiter. Redis outage fails open with PostgreSQL rules intact; exact limits are experimental, not product policy. See [M5 protocol and evidence](testing/m5-multi-instance-and-redis.md).

When `CATALOG_CACHE=redis`, only public catalog/event/promotions/map DTOs use the shared cache. Availability, ownership, identity, private booking/contact and admin responses bypass it. All HTTP responses remain no-store with a fresh request envelope. Cached catalog is advisory and never authorizes inventory or payment. Shared admin invalidation and five-second absolute cache age bound are described in the M5 report, including clock/outage assumptions.

## M6 policy retrieval — accepted D-05, model evaluation pending

| Method and path | Caller | Request / response |
| --- | --- | --- |
| POST `/policies/questions` | Authenticated ACTIVE BUYER; Origin and session CSRF required | Strict `{question, scope?}`; trimmed question 1–1,000 characters; optional scope `{kind: EVENT/PERFORMANCE/VENUE, id: UUID}`. Reject client authority/version/buyer fields and uploads. |
| GET `/policies/{collectionRevision}/{chunkId}` | Public | Exact immutable public policy passage, title/heading, policy revision, effective interval, scope, source path/anchor/Git revision/hash/decision, content hash and `historical` boolean; 404 for unknown or invalid IDs. |

Questions return HTTP 200 with `outcome: ANSWER/ABSTAIN/CLARIFY/UNAVAILABLE`, `mode: EXTRACTIVE`, reason/message, collection revision, claims tied to exact citation IDs, server-resolved citation metadata and static navigation. `ANSWER` means cited source extracts, not generated synthesis or a transactional answer. Each claim equals its quoted passage; no model/provider/tool call occurs. Absent, conflicting, ambiguous, private or live/action requests cannot acquire authority through a citation. Responses stay no-store and include the existing request envelope.

Five policy questions/minute per authenticated account are coordinated atomically in PostgreSQL; 429 POLICY_RATE_LIMITED includes Retry-After. No booking-domain idempotency key is required or consumed: this operation cannot allocate tickets, edit a profile or begin payment. The body never supplies buyer identity. An unconfigured collection returns UNAVAILABLE/NO_COLLECTION without blocking manual booking; a database failure uses the existing sanitized error boundary. Explicit scope with no approved policy returns NO_SCOPED_POLICY, rather than pretending a global policy establishes venue admission terms.

The buyer source page is `/policies/{collectionRevision}/{chunkId}`. Historical/retired evidence remains readable as historical, excluded from current retrieval. Policy publication/rollback is an operator CLI action, never a buyer/admin HTTP upload endpoint. No Redis caching or paid services. [D-05](adr/008-policy-question-answering.md), [ADR-008](adr/008-policy-question-answering.md) and [retrieval evidence](testing/m6-completion-evidence.md) record scope, evaluated limits and pending model work.

Later [controlled Gemini evaluation](adr/009-gemini-free-tier-evaluation.md) adds no HTTP route or buyer response change. The public contract remains `mode: EXTRACTIVE`. Generated answers, raw model output and provider errors cannot be enabled through question fields or client headers. Only the operator evaluation runner can request inference on its frozen public/synthetic bundle; public buyer generation requires a later explicit quality/privacy decision.

## M7 request-budget pilot

With `REQUEST_BUDGETS=postgres`, login and public catalog endpoints can return `429 RATE_LIMITED` with `Retry-After` and `error.details.retry_after_seconds`. Login also has a 4 KiB JSON body limit. Hold creation and checkout can return the same `429` for new request keys. A budget rejection rolls back the key reservation, so clients can retry that key after the wait. With the Redis experiment off, previously completed outcomes can still be replayed once current authentication, CSRF and applicable ownership checks pass. Read status, release and worker recovery operations do not use these booking budgets. Policy Q&A keeps its existing contract. See the [pilot settings and threat matrix](bot-protection-plan.md#local-request-budget-pilot--2026-11-22).

## M7 human-verification mock

In the isolated mock stack, login and hold creation can return `403 VERIFICATION_REQUIRED` with `error.details.action` and an opaque `error.details.challenge`. `POST /auth/verification/mock` accepts `{ challenge }` with the original bootstrap or buyer session, matching Origin and CSRF. It returns `{ proof }`, or `403` for invalid, expired or mismatched verification. Retry the original operation with `X-Human-Verification`. For a hold, preserve the original idempotency key and selection. A completed hold replays without another proof. The exchange returns `404` with mock mode off.

## M7 concierge and Turnstile

- `GET /concierge/filters` requires an active BUYER session. It returns `{ events: [{ title, cities }] }` for published upcoming performances currently on sale, with cities taken from the published venue snapshots. Multiple performances with the same title share an entry. This endpoint supplies the City and Event title dropdowns.
- `POST /concierge/options` requires an active BUYER session and Origin/CSRF. It accepts optional `event_title` (exact), `event` (case-insensitive substring), `city` (case-insensitive exact), category, venue-local date and total budget in paise, plus required quantity and seating preference. It returns up to six advisory options from a consistent published inventory snapshot. Its `limited` flag indicates a bounded candidate or response result. Default responses have a null `proposal`.
- `POST /concierge/holds` requires isolated hold execution, active BUYER session, Origin/CSRF and an idempotency key. The body is `{ proposal, approved: true }`. The proposal binds the session, exact hold request and expiry. A new hold requires verification. Current stock, price, limits and deadline are checked during allocation. Replays of the same committed proposal and key return the existing outcome. Checkout uses the ordinary buyer route.
- In Turnstile mode, a challenge includes its widget origin, public site key and random nonce. `POST /auth/verification/turnstile` accepts `{ challenge, token }` with the original mutation context. It checks the provider response before issuing the application proof. Invalid context or reuse returns `403`; upstream failure returns a retryable `503` and the buyer starts a new challenge. Both exchange routes are gated by their respective modes.


## M6 policy synthesis and extractive default

The default policy-question response is `mode: EXTRACTIVE` (`POLICY_SYNTHESIS=off`); no buyer text leaves the application unless `POLICY_SYNTHESIS=gemini` and `GEMINI_API_KEY` are explicitly configured server-side. Topic-focused selection returns `ABSTAIN / NO_APPROVED_TOPIC` for unrecognized policy topics and `ABSTAIN / INCOMPLETE_TOPIC_EVIDENCE` when a recognized compound question lacks retrieved prerequisites. Answered requests contain exact complete source passages with immutable citation URLs; when opt-in synthesis is enabled, any provider, quota, or validation failure falls back deterministically to verified source extracts (`CITED_EXTRACTS_FALLBACK`). Existing auth, CSRF/Origin, bounds, five-per-minute account budget, and `no-store` behavior remain unchanged.

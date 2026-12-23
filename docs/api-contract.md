# REST API Contract (`/api/v1`)

All endpoints return JSON with a `request_id` UUID and `Cache-Control: no-store`. Monetary amounts are integer paise (`currency: "INR"`). Timestamps are UTC ISO 8601.

## Request Conventions

- **Authentication:** `HttpOnly`, `SameSite=Lax` (`Secure` in production) opaque session cookie (`tf_session`). Buyer identity is always derived from the server session, never from request bodies.
- **CSRF & Origin:** Every `POST`/`PUT` validates exact `Origin === APP_ORIGIN` and `X-CSRF-Token` against either the session's `csrf_token_hash` or the signed short-lived `tf_bootstrap` cookie (for pre-login routes).
- **Idempotency:** Buyer domain mutations (`POST /holds`, `POST /concierge/holds`, `POST /holds/:id/release`, `POST /holds/:id/checkout`) require an `Idempotency-Key` header (16–128 printable ASCII chars). Replays of completed keys return the original status/body with `Idempotency-Replayed: true`; reusing a key with different fields returns `409 IDEMPOTENCY_CONFLICT`.
- **Body Size Caps:** Enforced symmetrically in both the Next.js BFF proxy and Express: `4 KiB` on auth/verification `POST`s, `64 KiB` on buyer routes, `1 MiB` on admin routes.
- **Strict Schemas:** All mutation payloads use Zod `.strict()` schemas rejecting unknown fields (`422`).

## Endpoints

### Auth & Profile
| Method & Path | Access | Summary | Status |
| --- | --- | --- | --- |
| `GET /auth/csrf` | Public | Issues/refreshes CSRF token and returns `{ csrf_token, demo_mode, environment_label }` | `200` |
| `POST /auth/login` | Bootstrap CSRF | Authenticates email/password (Argon2id), rotates session & CSRF | `200`, `401`, `403`, `429` |
| `POST /auth/demo-buyer` | Bootstrap CSRF | Opt-in 1-click demo buyer login (`PUBLIC_DEMO_MODE=true` only) | `200`, `404`, `429` |
| `POST /auth/verification/mock` | Bootstrap / Buyer | Exchanges mock verification challenge for proof (test stacks only) | `200`, `403`, `404` |
| `POST /auth/verification/turnstile` | Bootstrap / Buyer | Verifies Cloudflare Turnstile token via `siteverify` and issues single-use proof | `200`, `403`, `404`, `429`, `503` |
| `POST /auth/logout` | Session / Origin | Revokes current session and clears cookies | `204` |
| `GET /auth/me` | Authenticated | Returns sanitized current user profile | `200`, `401` |
| `GET /me/profile` | Authenticated | Returns editable contact profile & `profile_version` | `200`, `401` |
| `PUT /me/profile` | Authenticated | Optimistic-versioned update of `full_name` and optional E.164 `phone_e164` | `200`, `409`, `422` |

### Public Catalog
| Method & Path | Access | Summary | Status |
| --- | --- | --- | --- |
| `GET /events` | Public | Cursor-paginated published events (`category`, `q`, `limit`, `cursor`) | `200`, `400` |
| `GET /promotions` | Public | Up to 6 promoted events with upcoming published performances | `200` |
| `GET /events/:id` | Public | Event details and published performances | `200`, `404` |
| `GET /performances/:id/map` | Public | Frozen layout, stage/sections geometry, pools, pricing, and seat coordinates | `200`, `404` |
| `GET /performances/:id/availability` | Public | `REPEATABLE READ` snapshot of pool counts and seat states (`server_now`) | `200`, `404` |

### Buyer Booking, Concierge & Policy Help
| Method & Path | Access | Summary | Status |
| --- | --- | --- | --- |
| `POST /holds` | Buyer + Key | Atomically reserves 1–6 numbered seats or standing quantity in one pool | `201`, `403`, `409`, `410`, `422`, `429` |
| `GET /holds/:id` | Owner Buyer | Returns stored/effective hold state, deadline, and `server_now` (read-only) | `200`, `404` |
| `POST /holds/:id/release` | Owner + Key | Releases an `ACTIVE` hold (empty `{}` body) | `200`, `404`, `409` |
| `POST /holds/:id/checkout` | Owner + Key | Validates price/profile version + mandatory phone; schedules 1 payment attempt | `202`, `404`, `409`, `410`, `422`, `429` |
| `GET /bookings` | Buyer | Cursor-paginated list of caller's bookings | `200` |
| `GET /bookings/:id` | Owner Buyer | Independent booking, payment, and compensation statuses + contact snapshot | `200`, `404` |
| `GET /concierge/filters` | Buyer | Active published event titles and cities for guided search | `200` |
| `POST /concierge/options` | Buyer | Deterministic SQL search returning up to 6 live options + signed proposals | `200`, `422`, `429` |
| `POST /concierge/holds` | Buyer + Key | Creates a verified hold from an explicitly approved signed proposal | `201`, `403`, `404`, `409`, `429` |
| `GET /policies/scopes` | Public | Lists active indexed `VENUE` and `EVENT` policy scopes and chunk counts | `200` |
| `POST /policies/questions` | Buyer | Scoped PostgreSQL Hybrid RRF (`pgvector` + `tsvector`) policy Q&A with optional guarded synthesis | `200`, `422`, `429` |
| `GET /policies/:revision/:chunk` | Public | Immutable cited policy passage with SHA-256 and source provenance | `200`, `404` |

### Admin Studio, Operations & Health
| Method & Path | Access | Summary | Status |
| --- | --- | --- | --- |
| `GET/POST/PUT /admin/events*` | Admin | Create/update events, manage promotions, list draft/published configurations | `200`, `201`, `404`, `409`, `422` |
| `GET/POST/PUT /admin/venues*` | Admin | Manage reusable venue directory with IANA timezone validation | `200`, `201`, `404`, `409`, `422` |
| `POST /admin/events/:id/performances` | Admin | Create draft performance layout (batched seat inserts) | `201`, `404`, `422` |
| `PUT /admin/performances/:id/configuration` | Admin | Replace draft configuration with optimistic `expected_configuration_version` | `200`, `404`, `409`, `422` |
| `POST /admin/performances/:id/publish` | Admin | Validate and freeze layout, pricing, and venue snapshot atomically | `200`, `404`, `409`, `422` |
| `GET /admin/events/:id/bookings` | Admin | Booking desk with contact snapshots, filters, and aggregate summary | `200`, `404`, `422` |
| `GET /admin/forecasts` | Admin | Chronological 7-day forecasting benchmark report with 5-NN intervals | `200` |
| `POST /admin/forecasts/simulate` | Admin | Interactive 7-day sales what-if simulator | `200`, `422` |
| `GET /admin/operations` | Admin | Sanitized recovery backlog counts/ages, HTTP/budget/verification telemetry, and PG pool stats | `200` |
| `GET /health/live` | Public | Process liveness probe | `200` |
| `GET /health/ready` | Public | Verifies DB connectivity, required migrations, and enabled feature tables | `200`, `503` |

## Error Envelope & Status Codes

```json
{
  "request_id": "550e8400-e29b-41d4-a716-446655440000",
  "error": {
    "code": "SEATS_UNAVAILABLE",
    "message": "Some selected seats are no longer available.",
    "retryable": false,
    "details": { "unavailable_seat_ids": ["..."] }
  }
}
```

| HTTP | Error Codes | Meaning |
| --- | --- | --- |
| `400` | `INVALID_REQUEST`, `IDEMPOTENCY_KEY_REQUIRED` | Malformed JSON, UUID, cursor, path, or Idempotency-Key |
| `401` | `UNAUTHENTICATED` | Missing, expired, or revoked session |
| `403` | `FORBIDDEN`, `CSRF_REJECTED`, `VERIFICATION_REQUIRED`, `VERIFICATION_INVALID`, `VERIFICATION_EXPIRED`, `CONCIERGE_APPROVAL_INVALID` | Role, Origin/CSRF, or human verification rejection |
| `404` | `NOT_FOUND` | Missing, unpublished, disabled, or non-owned resource |
| `409` | `SEATS_UNAVAILABLE`, `INSUFFICIENT_CAPACITY`, `ACTIVE_HOLD_EXISTS`, `PURCHASE_LIMIT_EXCEEDED`, `IDEMPOTENCY_CONFLICT`, `TERMS_CHANGED`, `PROFILE_CHANGED`, `INVALID_STATE`, `CONFIGURATION_CONFLICT`, `EVENT_CONFLICT`, `VENUE_CONFLICT`, `CONCIERGE_APPROVAL_EXPIRED`, `CONCIERGE_APPROVAL_USED` | Business or optimistic-concurrency conflict |
| `410` | `HOLD_EXPIRED`, `SALES_CLOSED` | Hold deadline or performance sales window elapsed |
| `413` | `INVALID_REQUEST` | Request payload exceeds route byte limit |
| `422` | `INVALID_REQUEST`, `INVALID_SELECTION`, `INVALID_CONFIGURATION`, `INVALID_VENUE`, `PHONE_REQUIRED` | Schema or domain validation failure |
| `429` | `RATE_LIMITED`, `POLICY_RATE_LIMITED` | Request budget exceeded (`Retry-After` header set) |
| `503` | `CONTENTION_RETRY`, `DEPENDENCY_UNAVAILABLE`, `VERIFICATION_UNAVAILABLE` | Retryable transient DB contention, upstream, or provider failure |

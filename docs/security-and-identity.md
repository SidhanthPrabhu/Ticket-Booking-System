# M1 identity and authorization boundary

Date: 2026-10-23. Status: Accepted M1 design, approved 2026-10-23; implemented in M2 with ownership, profile, CSRF and role tests; see [verification](testing/m2-booking-slice.md).

## Initial identity flow

Use local email/password login with seeded demo buyers and an admin. Public signup, password reset, social login, and email verification are deferred. Hash passwords with Argon2id using a maintained library; select parameters against the chosen runtime when implementing. Seed credentials are demo-only and supplied through documented local configuration, not reusable cloud credentials.

Use a cryptographically random opaque server session token in an HttpOnly, SameSite=Lax cookie. Store only its hash, the CSRF-token hash, and server expiry in PostgreSQL sessions. Revocation has an explicit revoked_at timestamp. Proposed duration: 24 hours, no sliding extension initially. Logout revokes the session. Use Secure cookies with HTTPS; local HTTP may explicitly disable Secure in development only. Same-origin routing proxies `/api` to NestJS; application CSRF protection validates a session-bound CSRF token and Origin on mutations. Login also validates Origin; expose no permissive credentialed CORS. Authenticated responses and availability reads use Cache-Control: no-store initially.

No JWT role supplied by the browser, user_id parameter, localStorage flag, or agent response establishes ownership. NestJS authenticates sessions, requires ACTIVE account_status, reloads current role, and derives buyer_id from identity. Seeded users with the same password still have independent records; never auto-select identity from a request header.

## Profile and booking contact

Store required full_name/normalized email plus optional phone_e164 on users (required at new-booking checkout since ADR-007), with account status, profile version and lifecycle timestamps. Phone is nonunique contact information; format validation is not ownership verification. No OTP/SMS/phone login is included. The [complete schema](database-schema.md) specifies every relation and field.

Users can read their own profile and edit only their own name/phone through versioned PUT. Email, role and account_status are not editable there. Phone is returned in the caller's profile, owner booking snapshot and the explicitly ADMIN-only event booking desk; never public availability/catalog, general admin operations, logs, or session metadata. No birth date, identity document or buyer address is needed for the chosen release.

Checkout locks the buyer row, validates expected_profile_version, requires a normalized phone and copies name/email/phone into the new booking. Missing contact phone returns PHONE_REQUIRED (422) before booking/payment creation. Existing historical bookings with no phone remain readable/recoverable. Requiring an unverified contact number does not prove phone ownership or prevent bots; SMS/OTP and broader bot controls are not implemented. Later edits leave old booking contact unchanged. Account disabling blocks new buyer actions and revokes/prevents usable sessions, while internal recovery still settles existing durable workflows. Do not interpret a disabled account as authorization to abandon pending payment compensation.

## Permissions

| Operation | Permission and boundary |
| --- | --- |
| Catalog / published map | Public; only published content and aggregate availability; no buyer/hold identifiers for others |
| Read/edit profile | Authenticated user, own profile only; read-only email/role/status; contact-version check on writes |
| Create hold / checkout / release | Authenticated BUYER; caller owns hold and agrees to exact terms; server validates selection/price/time |
| Read own hold/booking/payment status | Owner only; another user's existing ID returns the same 404 shape as a missing ID |
| Create/publish catalog configuration | ADMIN only; all nested section/tier/seat IDs must belong to the draft performance |
| Alter published layout/prices/capacity | Rejected in first release, including admins |
| Submit/process payment outcome / compensation | Internal worker/service only; no public simulator callback or buyer-controlled success flag |
| Read event bookings and buyer contact snapshots | ADMIN only through the explicit event booking desk; bounded pages/search; no password/session data |
| Edit event metadata/promotions and venue directory | ADMIN plus CSRF/Origin; optimistic version checks; published performance snapshots remain frozen |
| Read recovery backlog | ADMIN; sanitized counts and IDs, no session hashes/passwords/raw event secrets |

Admin status does not automatically grant read access through a buyer ownership endpoint. Explicit operator views must be separately bounded. Parameterized SQL, bounded payload sizes, UUID validation, positive integral quantities, and nested resource checks precede allocation. Idempotency replay rechecks current auth and resource ownership.

## Observability and later deployment

Log request IDs, public resource IDs, transition reasons, retry counts, and error codes. Do not log passwords, session/CSRF tokens, full cookies, or unnecessary personal data. No real payment data is collected. Redis is not required to validate identity or inventory in the first slice.

Before hosting, replace/demo-isolate seeded access, supply secrets through the selected environment, use HTTPS, and review cookie/proxy trust settings against the actual topology. This is later deployment work; no hosted identity assurance is claimed.

## M5 experiment trust boundaries

Redis contains only public catalog copies and pseudonymous authenticated-account request counters. Session/CSRF tokens, profiles, booking contacts and admin responses stay in PostgreSQL and are never cached. The optional hold limiter runs after authenticated BUYER and CSRF/Origin checks; neither forwarded IP nor a client buyer identifier establishes its key. Per-account limits do not establish per-person fairness. Experimental 429s and fail-open outage behavior do not change PostgreSQL authorization, six-ticket enforcement or durable recovery. The existing loopback demo leaves both Redis switches off. Exact scope, staleness and measurements are in [M5 evidence](testing/m5-multi-instance-and-redis.md).

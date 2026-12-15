# M1 identity and authorization boundary

Date: 2026-10-23. Status: Accepted M1 design, approved 2026-10-23; implemented in M2 with ownership, profile, CSRF and role tests; see [verification](testing/m3-concurrency-and-recovery.md).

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

## M6 policy assistance

D-05/ADR-008 are accepted, with current execution limited to PostgreSQL retrieval and cited extracts. POST questions require an ACTIVE BUYER session plus existing CSRF/Origin checks; anonymous users receive 401 and admins 403. Buyer identity is server-derived, and a PostgreSQL pseudonymous admission counter coordinates five requests/minute across instances. Public citation reads contain only explicitly published public policy metadata/passages. No profile/contact/booking/session/payment/audit/idempotency/admin content enters the index.

The service has no model, network fetch, arbitrary SQL/URL generation, uploads, private-status tool or booking mutation capability. Instruction/privacy filters are conservative request handling, not a security proof or a substitute for absent capabilities. Raw questions/answers are not application logs; reviewed synthetic evaluation artifacts are separate from buyer data. There is no paid fallback, provider key, hosted inference or model download. Exact citation IDs/hashes are server-resolved from one pinned collection and the active generation is rechecked before response release.

Operator CLI imports use allowlisted source paths/hashes and immutable versions. Retrieved or user-supplied text cannot publish a policy or grant permissions. Policy import is independent of API/worker startup, and policy request failures leave existing manual booking routes intact. [M6 evidence](testing/m6-completion-evidence.md) distinguishes controlled privacy/access tests from unclaimed general injection resistance and pending model evaluation.

### Controlled Gemini evaluation exception

[ADR-009](adr/009-gemini-free-tier-evaluation.md) permits an operator-only Free Tier evaluation on frozen synthetic questions and approved public GLOBAL passages. This is separate from the buyer route, which remains extractive and has no provider registration. The adapter has one fixed HTTPS endpoint, no redirect following, tools, uploads, hosted state/cache or automatic retries. Input/output/body/time bounds and citation-ID/schema validation fail closed; raw provider error bodies and credentials never become logs/reports.

The replacement key is loaded from ignored `.env`, not a frontend variable or URL. It is never echoed or stored in evidence. User confirmation supplies Free Tier/no-billing attestation because an API key cannot establish Cloud Billing linkage. Standard unpaid Gemini processing can include product-improvement/human review, so arbitrary buyer questions, profiles, contacts, sessions and booking data are not eligible. Local input guards are additional defenses, not an assurance of perfect PII detection. The runner verifies frozen fixture/corpus hashes and uses an exclusive lock plus durable reservations before every dispatch, stopping on first provider failure or quota exhaustion. No billing activation, paid fallback or private/general buyer inference is authorized.


## Bot protection — requested, design proposed 2026-11-07

[Pre-M7 protection plan](bot-protection-plan.md) adds a requested readiness track for automated abuse of manual and future assistant booking endpoints. Proposed shared server-side budgets plus risk-triggered human verification supplement existing sessions/CSRF/booking invariants. Turnstile Free is a candidate; no provider keys or widget are configured and no protection is claimed active. Test server-side verification, replay/concurrency, trusted proxy boundaries, normal-user friction and outage-safe recovery separately from the optional Redis experiment. No signup, OTP or general per-person assurance is introduced.


## M6 closing boundary — 2026-11-07

User explicitly approved completion of source-backed Q&A with buyer-facing Gemini synthesis deferred. Buyer policy requests remain local and source-extractive; no raw/general buyer prompt transfer or model tools are enabled. Unknown topics and missing compound evidence abstain. Gemini API keys remain server-only/ignored, and the operator synthetic/public evaluation ledger remains separate from authenticated buyer request counters. Existing ownership/CSRF/Origin/booking rules and Redis-off default are unchanged. This completion does not activate the proposed bot verification provider or M7 actions.

## M7 request-budget pilot — 2026-11-22

When enabled, login admission occurs after bootstrap CSRF and input validation and before credential lookup and Argon2 verification. Source keys derive from the socket peer; the API ignores forwarded IP headers. The shared database stores only server-keyed pseudonyms and temporary counters. Hosted proxy attribution and shared-network fairness require deployment-specific review. Booking admission runs after caller and request validation and after completed-key replay checks. See the [endpoint and failure matrix](bot-protection-plan.md#local-request-budget-pilot--2026-11-22).

## Test-only human verification

For the mock, login proof is scoped to the signed bootstrap and normalized account. Hold proof is scoped to the authorized buyer session and the exact canonical operation. The exchange and retry use the existing Origin, role and CSRF boundary. Proofs are kept out of browser storage and authorize only admission to the original workflow. Checkout and internal recovery use their usual authorization. See the [mock configuration and limits](bot-protection-plan.md#mock-human-verification--2026-11-22).

The concierge applies the same BUYER and Origin/CSRF checks to search and hold confirmation. Signed proposals bind a keyed session digest, exact action terms, unique approval and expiry. The provider iframe has a different hostname from the application, and the parent checks origin and frame identity before accepting its browser message. Application sessions and credentials stay within the application boundary.

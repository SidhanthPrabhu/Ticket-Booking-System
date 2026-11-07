# Bot protection — readiness gate before M7 booking actions

Date: 2026-11-07. **Requested scope; implementation design proposed. Nothing deployed or enabled.**

User asks for bot-checking measures alongside the next milestone. Treat this as automated-traffic/booking-abuse protection, distinct from whether Gemini follows policy correctly. M6 is now complete in the explicitly approved source-backed Q&A scope; Gemini buyer synthesis is deferred. M7 is the existing permission-controlled buyer assistant with explicitly approved actions, not yet started. Add this readiness track before exposing M7 booking actions; it also protects the existing manual booking endpoints.

## Current baseline

Existing controls include authenticated owner-only sessions, CSRF/Origin checks, atomic selection, strict expiry, account-level six-ticket cumulative limits and one nonterminal hold per buyer/performance. These preserve correctness but do not prove a user is human or stop someone creating multiple accounts. Phone format validation is not ownership verification. Identity currently uses seeded users; public signup/reset/SMS verification remain deferred.

M5 Redis shared hold limiting is optional/default-off and deliberately fail-open in some outage scenarios; it is an experiment, not adopted bot protection. Redis remains off by default. Policy Q&A has a PostgreSQL per-account request counter, but that does not protect login/catalog or become an edge flood defense. No challenge provider is configured.

## Proposed layered implementation

| Layer | Proposed behavior | Boundary |
| --- | --- | --- |
| Shared request budgets | PostgreSQL-backed atomic counters for login, authenticated hold creation, checkout initiation and policy requests; bounded cleanup and endpoint-specific budgets | Separate abuse controls from six-ticket rules. Evaluate multi-instance cost instead of enabling Redis by assumption. Catalog gets a separate broad, measured budget so browsing is usable. |
| Login throttling | Limit before expensive password hashing, using normalized account-identifier and trusted-source signals plus broader source/global budgets; consistent generic responses | Do not make a wrong-password counter a permanent victim-account lockout. No raw credentials in logs; shared networks must remain usable. |
| Human challenge | Proposed Cloudflare Turnstile Free plan, primarily for suspicious login or hold-creation activity; clean initial visits should have low friction | A challenge is an abuse signal, not account ownership, per-person fairness or guaranteed bot exclusion. No paid Bot Management, SMS or hardware purchase. |
| Server validation | Verify token on the server; check success, expected hostname and action, and bind any short-lived proof/grant to the authenticated session and intended operation | Widget presence alone never authorizes a hold. Reject missing/invalid/expired/reused proofs and direct API attempts. No secret in browser code or model prompts. |
| Booking integration | Challenge before allocating inventory when required. Check verification before domain writes, then use existing atomic booking services | Verification time never extends a hold. Model-generated text cannot satisfy verification or grant permissions. Idempotent retries reuse existing successful results rather than demand a consumed token and trigger another payment. |
| Failure handling | If a challenge is required and verification is unavailable, reject/defer that new protected operation with a clear retryable response | Keep browsing, existing-booking status, logout where safe, expiry, payment recovery and compensation functional. Internal workers never wait for human verification. Do not silently bypass required checks. |
| Telemetry | Aggregate allowed/throttled/challenged/failed counts, response times and verification errors; avoid raw tokens, contacts and durable device fingerprints | Define retention/cleanup and trusted proxy handling before enabling IP-based controls. Forwarded headers from arbitrary callers are not trusted identities. |

PostgreSQL counters are the proposed zero-infrastructure baseline, not an edge DDoS solution. Add bounded concurrency/body/time limits so attackers cannot exhaust password hashing or the database before a counter decision. Numerical budgets, escalation thresholds and any client grants remain proposed until tested against normal browsing, family/shared-network use and multi-instance concurrency.

## Free challenge candidate and privacy

Checked official pages on 2026-11-07:

- [Turnstile plans](https://developers.cloudflare.com/turnstile/plans/): a Free plan is available and can be used independently of other Cloudflare services. No paid plan or resource was created.
- [Server validation](https://developers.cloudflare.com/turnstile/get-started/server-side-validation/): validate server-side; proofs expire and are single-use. Use the documented hostname/action checks. Token validity is separate from TicketFlow’s fixed hold deadline.
- [OWASP bot management](https://cheatsheetseries.owasp.org/cheatsheets/Bot_Management_and_Anti-Automation_Cheat_Sheet.html) and [DoS guidance](https://cheatsheetseries.owasp.org/cheatsheets/Denial_of_Service_Cheat_Sheet.html): layered, threat-specific defenses rather than treating CAPTCHA as complete protection.

Turnstile would add external browser/server verification traffic, separately from Gemini. Review the provider’s processing/privacy terms and exact request fields before activation; send no booking contacts, questions, credentials or booking IDs. IP forwarding is optional in its verification API and must not be enabled merely because an example includes it. Account/site-key/secret configuration is still needed for live integration; do not paste secrets into chat. No provider account changes or verification calls made here.

## Acceptance evidence required

1. Shared budgets hold across two API instances, concurrent requests and restarts; counters/cleanup have bounded storage and measured cost. Forged forwarded-IP headers cannot bypass source budgets.
2. Login limits execute before repeated expensive hashes; test account enumeration, shared-IP users and distributed-account attempts. Validate both successful login and recovery from throttling.
3. A missing, forged, expired, replayed, wrong-host or wrong-action challenge cannot create a hold, booking or payment. Two concurrent uses of one grant must not both authorize new actions.
4. Direct HTTP calls receive the same protections as the UI. Challenge completion never bypasses authentication, CSRF, ownership, ticket limits, expiry or idempotency. Legitimate retries produce the existing workflow/result, not another payment.
5. Provider timeout/outage cannot silently allow a required protected operation; existing booking reads and internal release/payment/compensation recovery still work. Demonstrate this separately from Redis experiment behavior.
6. Keyboard/screen-reader flow, shared-network browsing, mobile layout, challenge refresh and clear error recovery remain usable. Evaluate friction/false positives; do not claim zero bots from challenge-pass statistics.
7. Mock provider calls and official development/test modes for automated tests; clearly separate such tests from a genuine live browser/provider check. Preserve demo data; never make public live keys an automated test dependency.
8. M6 model privacy/quality gates and later M7 explicit action approval are separate requirements. The assistant cannot solve or bypass the challenge for the buyer.

## Delivery order and decisions remaining

Prepare a threat/endpoint matrix and measure current normal traffic; implement and test the local server-side budgets first. Then integrate a disabled-by-default verification adapter/UI using mock verification, with explicit production configuration. Validate live Free plan keys/privacy and hosting/proxy details before enabling it. Run the adversarial and normal-user acceptance checks before any M7 booking action release. Local demo mode must never be described as production bot protection.

Scope addition is requested. Turnstile selection, thresholds, protected endpoint/escalation policy, retention/proxy configuration and final activation remain proposed. No M7, signup/OTP, payment gateway, paid service, Redis adoption, deployment, commit or push is started by this planning update. No existing booking rule changes.

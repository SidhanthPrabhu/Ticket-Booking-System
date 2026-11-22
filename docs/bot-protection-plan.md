# Bot protection — readiness gate before M7 booking actions

Originally proposed 2026-11-07. Updated 2026-11-22. **The local PostgreSQL pilot, mock verification and Turnstile Free adapter are implemented.** The user approved the provider and an isolated live test with fictional users, then chose local M7 completion and deferred production rollout to M9.

The user requested automated-traffic and booking-abuse protection before concierge booking actions are enabled. It also protects manual booking endpoints. M6 policy help uses the approved source-backed scope. The user approved explicit hold creation as the concierge's sole mutation.

## Baseline before the pilot

Existing controls include authenticated owner-only sessions, CSRF/Origin checks, atomic selection, strict expiry, account-level six-ticket cumulative limits and one nonterminal hold per buyer/performance. These preserve correctness but do not prove a user is human or stop someone creating multiple accounts. Phone format validation is not ownership verification. Identity currently uses seeded users; public signup/reset/SMS verification remain deferred.

M5 Redis shared hold limiting is optional/default-off and deliberately fail-open in some outage scenarios; it is an experiment, not adopted bot protection. Redis remains off by default. Policy Q&A has a PostgreSQL per-account request counter, but that does not protect login/catalog or become an edge flood defense. No challenge provider is configured.

## Local request-budget pilot — 2026-11-22

Enable with `REQUEST_BUDGETS=postgres` on the API instances and worker in an isolated stack after running migrations. Settings below are pilot values. The standard demo leaves the pilot off. The existing policy Q&A limiter stays active independently.

| Endpoint or workload | Threat and budget | Behavior during exhaustion |
| --- | --- | --- |
| `POST /auth/login` | Password guessing, account spraying and expensive verification. 12/minute per normalized email and socket peer, 40/minute per peer, 120/minute shared globally, four concurrent verification admissions per API process and a 4 KiB JSON body limit. | Generic `429` before credential lookup/Argon2. Budget exhaustion is temporary. Each denied multi-counter admission rolls back. Known and unknown accounts follow the same budget path. |
| Create hold and initiate checkout | Repeated inventory allocation or checkout attempts. Separate windows of 20 new request keys/minute per authenticated buyer, after validation and replay lookup. | `429` rolls back the unfinished idempotency key. The existing fingerprint check and completed response replay still apply. Existing hold reads, release, booking reads, expiry and recovery bypass these counters. |
| Catalog, concierge filter choices, promotions, map and availability | Broad read flood. 4,000 requests per 10 seconds per route, across API instances. | `429` on the saturated route. Other routes have independent windows. The shared PostgreSQL row adds read-path cost and the route budget does not distinguish callers. |
| Policy questions | Existing PostgreSQL buyer budget of five/minute. | Existing `POLICY_RATE_LIMITED` behavior. |

The pilot uses the network peer from the API socket and ignores forwarded IP headers. Buyers behind a common proxy or NAT share that peer's allowance. Store only keyed digests, scope, expiry and admitted count. API instances must share the existing server-side `CSRF_SECRET` for stable keys. The worker asynchronously deletes up to 1,000 rows per minute that expired more than a minute earlier. This bounds each cleanup operation. Rows accumulate during prolonged worker outages or if expired-row creation outpaces cleanup. Run this pilot with the optional Redis limiter off. That earlier experiment can reject traffic before the booking replay check.

Hold creation still performs its existing targeted cleanup of already-expired holds before the allocation transaction. A budget denial cannot allocate inventory or create a payment attempt. The pilot uses the existing transaction timeouts. Edge connection controls, trustworthy hosted client IPs, expanded telemetry, representative load and shared-network fairness need review before rollout.

## Mock human verification — 2026-11-22

`HUMAN_VERIFICATION=mock` requires `NODE_ENV=test`, an isolated test database, a loopback `APP_ORIGIN`, PostgreSQL request budgets, and the Redis hold experiment off. With the default setting, the exchange returns `404`.

- The fourth login admission per source/email window and fifth new hold admission per buyer window require verification. Both are trial thresholds. Hard budgets still apply.
- Challenges and proofs use distinct server signatures and a two-minute PostgreSQL deadline. Login binds to the validated bootstrap and normalized email. Hold binds to the buyer session, idempotency key and canonical selection. The mock exchange validates Origin, CSRF and the current actor. All processing is local.
- The API consumes each proof ID atomically. A denied request rolls back the counter and unfinished idempotency key. A committed hold replays before budget and proof checks. The browser resubmits the exact request with the proof in memory.
- Existing hold deadlines and checkout, recovery and compensation paths are independent of the exchange. A browser confirmation can resume the original hold request. Checkout still requires the buyer's separate confirmation.

The [mock verification report](testing/m7-human-verification.md) records executed checks. Production thresholds, hosted proxy attribution, false-positive rates, monitoring and usability with a real challenge remain open.

## Layered design and remaining work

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

## M9 production rollout gate

The integrated widget and Siteverify passed in regular Chrome with a dedicated Free widget and a fictional buyer. The browser overlay defaults to application host `localhost` and widget host `127.0.0.1`. For another isolated run, configure `TURNSTILE_WIDGET_ORIGIN` with a hostname distinct from `APP_ORIGIN` and authorize the widget hostname in Cloudflare. [Live acceptance](testing/m7-live-acceptance.md)

- Verify which peer the API sees in the selected ingress topology, document the trusted boundary, and measure successful sign-in and reservation activity from representative shared networks. Review how unauthenticated traffic is bounded at the edge.
- Choose production thresholds from measured normal usage and operational capacity. The existing local values are pilot settings.
- Collect aggregate admissions, throttles, required challenges, validation successes and rejects, provider errors and latency, and worker recovery health. Set alert thresholds, retention and an owner before enablement. Keep tokens, IPs, emails and request bodies out of telemetry.
- Verify the widget on the hosted origins, including keyboard and screen-reader operation and failure recovery. Preserve the ability to browse and recover existing bookings during provider outages.

In isolated Turnstile mode, the provider runs in a sandboxed frame on the separate widget hostname. The parent verifies the message origin and frame identity. The application passes the public site key, action and a random challenge ID. Siteverify receives the server secret, provider token and a random request ID. Responses must match the widget hostname, action and challenge ID. TicketFlow reserves each token digest and challenge before calling the provider and consumes the application proof once. An upstream failure requires a new challenge. Concierge holds always require verification. Ordinary login and hold thresholds remain trial values. See the [concierge evidence](testing/m7-concierge.md).

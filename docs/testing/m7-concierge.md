# M7 concierge verification and open acceptance

2026-11-22. The user approved a zero-spend Turnstile Free integration and an isolated live test with fictional users. The authorized concierge action is exact, buyer-confirmed hold creation. Manual checkout remains separate. No Gemini tool or buyer model invocation is part of this scope.

## Implemented scope

- Guided event, city, category, venue-local date, quantity, seating and total-budget filters use an advisory PostgreSQL snapshot. The endpoint caps candidates and responses. Consecutive seat labels mean the same row and consecutive numbers. Physical adjacency and accessibility amenities require authoritative venue data.
- A hold request needs the same buyer session, a signed exact proposal, explicit approval, a request key and a single-use verification proof. Approval expires after two minutes. A committed response can replay without proof or a new approval. Inventory and price are verified inside the existing booking transaction. There is no concierge checkout endpoint.
- Turnstile mode requires an isolated database and explicit configuration. The widget runs in a sandboxed frame on a hostname distinct from the application. The server checks the widget hostname, action, challenge ID and timestamp and stores only the keyed provider-token digest and reservation metadata. Upstream requests have a bounded deadline and omit the visitor IP parameter. An upstream error requires fresh verification.

## Local verification

Four focused PostgreSQL cases passed. They cover advisory role/CSRF, filter matching, exact total, venue-local date, seated/standing options, explicit confirmation, tampering, wrong sessions, concurrent committed replay, expired proposals and changed stock. The fourth case used intercepted provider HTTP to check request fields, context matching, duplicate reservation and outage handling. Reconciliation ran after every focused test.

The full suite passed 193/193 cases across nine suites in 352.445 seconds with clean closing reconciliation. The final focused suite also exercised a changed-price fixture and the distinct widget hostname. Rolling back and reapplying both added migrations preserved reconciliation. The production image, standalone typechecks and formatting passed.

Three focused Chromium flows passed on the revised image in 13.3 seconds. They covered the cross-host sandbox boundary, keyboard completion of an exact concierge hold without starting payment, and the existing login and manual hold challenge flow. The first browser attempts retained failures for the implicit select name and the fixture's extra currency decimals. Corrected the accessible select names and matched the existing price formatting.

All 13 ordinary booking and policy Chromium flows passed in 43.0 seconds with concierge hold execution and verification off. Browser reconciliation was enabled. All disposable stacks were removed. The existing demo data and volume were preserved.

## City and event title dropdown verification

The focused API regression passed against a fresh disposable database. It verified buyer access, city grouping for titles with performances in multiple cities, exclusion of drafts and performances outside their sales windows, and exact title matching alongside the existing substring search.

The focused Chromium flow passed on the matching packaged image. Changing the city cleared an incompatible title and narrowed the event dropdown. Searching with an eligible city and title returned the expected ticket option. Mock verification produced one hold and zero payments, and closing reconciliation found zero violations.

## Public dummy provider evidence

The live Siteverify endpoint returned HTTP 200 and `success: true` for the exact documented public dummy values. Its hostname was `example.com`; action and challenge ID were absent. Two earlier attempts sent an incorrectly transcribed public dummy value and returned HTTP 400, with `invalid-input-secret` confirmed in the JSON response. The original opaque browser frame loaded Cloudflare resources but received no callback. The revised frame on `127.0.0.1` received a dummy token from the real widget. An intercepted-script browser test checked that the revised frame could not access the parent DOM or application storage.

An integrated Chromium run used the actual widget and normal TicketFlow Siteverify adapter with public dummy values. TicketFlow returned `403 VERIFICATION_INVALID`, with exactly one provider-token reservation, zero holds and zero payments. This confirms fail-closed behavior on the dummy response.

## Remaining acceptance

The dedicated-widget run passed in regular Chrome, with one exact hold, safe replay and zero payments. Hosted traffic, production configuration and real-widget accessibility remain open. [Live acceptance](m7-local-completion.md)

Use a dedicated Free widget, its authorized hostname, and repo-local ignored configuration for `TURNSTILE_SITE_KEY` and `TURNSTILE_SECRET_KEY`. `HUMAN_VERIFICATION=turnstile` is guarded by `NODE_ENV=test` and a disposable database. The packaged browser overlay accepts `M7_COMPLETION_VERIFICATION=turnstile` and `M7_COMPLETION_HOLDS=on`. Its app is `http://localhost:3100`, with `http://127.0.0.1:3100` as the default widget origin. `M7_COMPLETION_WIDGET_ORIGIN` can point to a routed test origin with a separate hostname. Actual production topology, normal-user friction and a screen-reader session remain separate evidence. The dummy response lacks the real hostname, action and challenge binding. [Cloudflare testing documentation](https://developers.cloudflare.com/turnstile/troubleshooting/testing/)

Provider terms and data boundary were reviewed against the [Free plan](https://developers.cloudflare.com/turnstile/plans/), [privacy addendum](https://www.cloudflare.com/turnstile-privacy-policy/) and [Siteverify protocol](https://developers.cloudflare.com/turnstile/get-started/server-side-validation/). No user booking terms, contact details, credentials or session identifiers are sent as Turnstile parameters.

## Isolated browser reproduction

```bash
docker build -t ticketflow:m7-concierge .
m7_browser=(docker compose -p ticketflow-m7-concierge-browser -f infra/compose/compose.e2e.yaml -f compose.m6-browser.yaml -f compose.m7-browser.yaml -f compose.m7-concierge-browser.yaml)
M7_COMPLETION_VERIFICATION=mock M7_COMPLETION_HOLDS=on "${m7_browser[@]}" up -d --no-build --wait db migrate seed policies api worker web
M7_COMPLETION_VERIFICATION=mock M7_COMPLETION_HOLDS=on "${m7_browser[@]}" run --rm --no-deps -e BROWSER_HUMAN_VERIFICATION=mock browser \
  npm run test:browser -- tests/browser/concierge.spec.ts tests/browser/verification.spec.ts --output /tmp/ticketflow-m7-browser
"${m7_browser[@]}" down
```

Use a fresh stack for each mode. The approved real-widget test uses Turnstile mode and fictional accounts, validates one exact successful hold and its committed replay, and checks that provider validation failure leaves inventory and payment unchanged. Inspect keyboard and screen-reader navigation, and keep any test logs free of credentials, tokens and booking contact data.

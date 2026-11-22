# M7 local demo acceptance

2026-11-22. The user chose to finish M7 against the local demo and defer production rollout to M9. The demo uses fictional buyers and a disposable PostgreSQL database. It lets a buyer search current ticket options, approve one exact hold, and then choose whether to proceed through manual simulated checkout. The ordinary demo starts with concierge hold execution off. [Decision register](../decisions.md) · [M9 rollout gate](../bot-protection-plan.md#m9-production-rollout-gate)

## Local browser checks

- Two separate Chromium browser contexts signed in as distinct fictional buyers and searched for standing tickets concurrently through the Next.js same-origin proxy. Both reached the expected event without a verification prompt. PostgreSQL recorded two admissions against one transport peer and two account-plus-peer buckets. This is a two-buyer check of the local path. The topology and representative traffic of a hosted service are M9 checks.
- A narrow-screen Chromium check used a synthetic widget script to test the TicketFlow dialog. Tab reached the embedded widget, simulated expiry produced an alert, retry fetched a fresh challenge, success produced a live status message, and Escape returned focus to Review hold. The test used a fictional token and made no Siteverify exchange. This is browser keyboard and accessibility-semantic evidence.
- The earlier dedicated-widget test used regular Chrome and the real Cloudflare Siteverify endpoint. It produced one exact hold and zero bookings or payments, replayed the original deadline, and ended with clean inventory and history reconciliation. [Dedicated-widget acceptance](m7-live-acceptance.md)

## Closing results

- All 194 Jest tests passed across nine suites in 365.29 seconds. The test database reconciled with zero inventory or history violations.
- All 18 Chromium flows passed on the packaged image in separate disposable stacks. This includes 13 ordinary booking and policy flows, two concierge flows, one mock sign-in and manual hold flow, and the two new local checks. Inventory and history reconciliation was clean. The Docker build, API and web typechecks, and formatting check passed.
- The real widget's screen-reader review remains part of the M9 rollout gate. The verified local keyboard flow uses a synthetic widget. The separately recorded live run confirms the provider exchange and booking outcome in regular Chrome.

## Run the isolated demo

Use the existing ignored `.env` with the fictional buyer credentials. For the real widget, use the dedicated Free widget configured for the separate widget hostname. The default demo URL is [http://localhost:3100](http://localhost:3100), with the widget at `http://127.0.0.1:3100`. Keep its site key and server secret in local configuration.

```bash
docker build -t ticketflow:m7-concierge .
m7_demo=(docker compose -p ticketflow-m7-demo -f compose.m3-browser.yaml -f compose.m6-browser.yaml -f compose.m7-browser.yaml -f compose.m7-concierge-browser.yaml)
M7_COMPLETION_VERIFICATION=turnstile M7_COMPLETION_HOLDS=on "${m7_demo[@]}" up -d --no-build --wait db migrate seed policies api worker web
```

Sign in as a fictional buyer. In **Find tickets**, select the city and event, search, choose **Review hold**, and confirm the exact terms. Complete the live challenge in regular Chrome. **Continue** creates the hold. The checkout dialog offers simulated payment as a separate action.

To verify the mock browser cases, stop the live demo stack and start it fresh using `M7_COMPLETION_VERIFICATION=mock`. Run the local acceptance cases before other browser tests so they start with clean login-budget windows.

```bash
M7_COMPLETION_VERIFICATION=mock M7_COMPLETION_HOLDS=on "${m7_demo[@]}" run --rm --no-deps browser \
  npm run test:browser -- tests/browser/m7-local.spec.ts --output /tmp/ticketflow-m7-local
"${m7_demo[@]}" exec -T api npm run db:reconcile
"${m7_demo[@]}" down
```

`down` removes this stack and its temporary database. The standard local demo uses a separate named volume.

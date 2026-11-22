# M7 mock human-verification evidence

2026-11-22. This slice simulates the application-side challenge exchange in disposable stacks. The [readiness plan](../bot-protection-plan.md#mock-human-verification--2026-11-22) records the trial settings and production questions.

## Focused execution

- 16/16 cases passed across the budget/mock API suite and client retry suite. The mock cases checked two independent API processes, concurrent proof use, signed bootstrap and buyer-session binding, Origin/CSRF, normalized login and exact hold selection, changed keys and actions, expiry, and committed hold replay. The client case preserved the key without saving the proof to session storage.
- A fault-injected mock exchange timeout returned a retryable `503`. The same scenario completed a previously started hold through normal checkout and payment recovery and preserved the original deadline. Inventory reconciliation passed after each database scenario. Disabled mock exchange and refusal to start in production mode were exercised separately.
- The standalone formatting check passed. Rolling back and reapplying migration `1795305600001` on the populated targeted database left reconciliation clean before, between and after the operations.
- The first build and full-suite attempt stopped on TypeScript diagnostics (`TS18048`, `TS2345`, `TS2540`). The budget rejection path needed an explicit `never` return and the test needed to replace the environment object. The packaged build, standalone typechecks and focused tests passed after these corrections.

## Chromium mock flow

The packaged flow passed at 390 × 844. Chromium opened the named dialog, moved focus with Tab, accepted Enter, and dismissed a hold prompt with Escape. A second hold request kept the same key and expected selection through the exchange. It reached checkout with zero payment attempts and clean inventory reconciliation. This exercised browser keyboard interaction and rendered semantics. A screen-reader session and live provider checks are outstanding.

## Full regression

All 189 Jest tests across eight suites passed in 368.846 seconds. Mock mode was off for the ordinary suites. The mock integration cases enabled it in their own scope. Closing database reconciliation reported zero violations.

All 13 regular booking and policy Chromium flows passed in 39.4 seconds with mock mode off and PostgreSQL request budgets on. Per-flow reconciliation was enabled.

A final startup guard adjustment made malformed database configuration return the same sanitized error as unsupported mock configuration. All five verification-specific tests and the packaged mock flow passed again after that change. The final image build, standalone typechecks and formatting also passed. Disposable stacks were removed.

## Protocol

Run the [disposable Jest stack](m7-request-budgets.md#reproduce-in-isolation) with the default feature flags. The new integration cases turn mock mode on inside their own scope. They use independent API processes, PostgreSQL and simulated payment settlement. For packaged browser verification, build and start the Compose overlays below. Use a fresh stack for the mock case.

```bash
m7_artifacts=$(mktemp -d /tmp/ticketflow-m7-verification.XXXXXX)
docker build -t ticketflow:m7-human-verification .
m7_browser=(docker compose -p ticketflow-m7-mock-browser -f compose.m3-browser.yaml -f compose.m6-browser.yaml -f compose.m7-browser.yaml -f compose.m7-verification-browser.yaml)
M7_BROWSER_VERIFICATION=mock "${m7_browser[@]}" up -d --no-build --wait db migrate seed policies api worker web
M7_BROWSER_VERIFICATION=mock "${m7_browser[@]}" run --rm --no-deps -v "$m7_artifacts:/app/artifacts" browser \
  npm run test:browser -- tests/browser/verification.spec.ts --output /tmp/ticketflow-verification
"${m7_browser[@]}" down
```

Set `M7_BROWSER_VERIFICATION=off` to run the regular booking and policy browser suites in a separate clean stack. The browser reconciliation uses only the disposable database.

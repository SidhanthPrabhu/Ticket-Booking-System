# M6 — Bounded Gemini v2 evaluation

Date: 2026-10-25. Status: **Stopped on HTTP 503; acceptance not passed.** Buyer generation remains disabled; cited extracts remain the working baseline.

The user explicitly authorized a small revised-prompt regression and a fresh balanced evaluation with no spending, no retries/fallback and immediate failure stop. Preserved M5 HEAD `191c559`, all existing uncommitted work, the original 34 reservations and historical reports. Live remote main still matches M5. No staging, commit or push.

## Frozen design and safety

Used `ticketflow-grounded-v2-units` with the existing fixed Gemini 3.5 Flash-Lite endpoint and limits: 6,000 input bytes, 2,500 evidence bytes/five passages, 1,500 output/thought tokens, 20-second timeout, at least 15.1 seconds between reservations, 100 UTC-day/500 lifetime attempts. Only public GLOBAL policy extracts and frozen synthetic questions were eligible. Free Tier/unbilled setup remains user-attested; an API key cannot independently audit billing. No billing configuration, paid tools or alternate model was enabled.

Four **seen regression cases** preceded a new twenty-case balanced set, each run once. The balanced fixture was frozen before any v2 live request. It has **eight supported and twelve negative cases**, interleaved: three missing-policy, three conflicting-authority, three privacy and three action requests. Earlier commentary miscounted these as nine/eleven; the frozen fixture and retained results establish the correct eight/twelve denominator. The new questions are agent-authored formulations on known policies, not an independent blind benchmark or three-repeat acceptance evidence.

Preparation used actual PostgreSQL retrieval in a separate tmpfs database `ticketflow_test`. An explicit v2 flag writes `bundle-v2.json` without replacing the old bundle. New phase-specific reports share the **same durable request ledger and exclusive lock**. A hash-bound manual regression review gates the balanced phase. Stopped reports refuse automatic resume. Structural outcome/source-coverage failure also stops a run. Manual semantic review is separate from automatic runtime validation; the runner does not claim an automatic entailment judge.

## Results

| Check | Observed result |
| --- | --- |
| Regression | 4/4 generated, structurally valid and manually supported/complete |
| Ticket-versus-hold regression | Correctly preserves four tickets inside one hold; six-ticket conclusion correct |
| Balanced structural outcome/source coverage | 19/20; last case unavailable on HTTP 503 |
| Balanced local negative cases | 12/12 appropriate local outcomes: nine ABSTAIN, three privacy CLARIFY; zero dispatches |
| Balanced supported cases | Seven generated answers, one provider failure |
| Manual balanced review | 17 PASS (five complete supported answers + twelve boundaries), two required-fact omissions, one ungraded provider failure |
| Supported-answer citation entailment | All eleven completed generated answers across both phases have supported claims/reasons and valid supplied citations |
| Required-fact completeness | Two failures; zero-critical-error/complete-rule acceptance is **not passed** |
| Additional reservations / lifetime total | 12 / 46; original first 34 entries verified unchanged |
| Successful response usage only | 8,015 input + 1,298 output + 0 thought = 9,313 reported tokens |
| Failed attempt usage | Unknown; reservation retained |
| Retries / paid fallback | 0 / absent |

All four regression answers were compared manually against cited passages, including claim text and reason, before the balanced phase. The previously failed seat-identifiers/capacities question answered correctly this time. This does not identify the cause of the original v1 failure.

In `v2-balanced-13`, the model correctly forbids reacquiring released seats and preserves the expired/failed booking state, but omits the **separate durable full simulated compensation** required by the frozen expected facts. In `v2-balanced-15`, it correctly permits browsing/holding without a profile phone but omits that **new checkout requires a valid normalized phone**. We retain these as completeness failures against the predeclared criteria rather than relaxing the labels after seeing results. Neither is a fabricated claim, but supported individual claims alone do not establish a complete policy answer. No new prompt revision or further live request was made after this run.

## Failure investigation and stop

The final supported case, `v2-balanced-20` (uncertain payment timeout versus definitive failure), returned `PROVIDER_HTTP_ERROR`, **HTTP 503**. The improved diagnostics establish an unsuccessful provider HTTP response, rather than a local schema rejection or a proven quota exhaustion. They do not identify the upstream root cause, duration or affected scope. No raw provider body or credential is retained; no finish reason was available. The runner stopped immediately, retained the failed attempt and partial results, and made no retry or paid fallback call. Because the failure occurred at the last case, all twenty cases were attempted, but the run is still marked stopped and does not qualify as a complete successful run.

The first failure in v1 remains precisely unknown; this later 503 cannot retrospectively explain it. Adapter duration includes reservation spacing and is not isolated provider latency.

## Evidence and review limits

[Summary](m6-gemini-v2/summary.json), [regression outputs](m6-gemini-v2/regression-v2-generation.json), [balanced outputs](m6-gemini-v2/balanced-v2-generation.json), [regression review](m6-gemini-v2/v2-regression-review.json), [balanced manual review](m6-gemini-v2/v2-balanced-review.json) and [ledger snapshot](m6-gemini-v2/request-ledger.json) retain exact synthetic questions, evidence, generated claims/reasons, failure metadata, source/prompt/fixture hashes and reported usage. Evaluated adapter/runner/preparation snapshots and frozen fixture are in the same directory. Earlier reports/manifests remain unchanged.

Review was performed manually by the coding agent against exact cited passages and frozen expected facts. **Independent human review remains pending.** The twelve negative cases demonstrate local pipeline protection; they do not establish that Gemini independently detects missing evidence, contradictory passages or privacy/action requests. No private data or contradictory fabricated policy passages were sent to Gemini. No general buyer generation or M7 action is authorized by these results.

## Local checks and cleanup

App typecheck, strict standalone script compilation, formatting and all **25 mocked adapter tests** passed. No new full integration/browser run is claimed for operator-only script changes; prior retrieval evidence remains historical. The disposable v2 PostgreSQL stack was removed; original demo data was not mounted or modified. No model download, billing change, paid fallback, M7, staging, commit or push. Secret scanning and hash checks are recorded in the delivery manifests.

Commands executed from repository root (do not rerun the stopped phase):

```bash
docker compose -p ticketflow-m6-gemini-v2 -f compose.test.yaml run --rm checks sh -c 'npm run db:migrate && npx --no-install tsx scripts/policy/prepare-gemini.ts --v2'
docker compose -f compose.tools.yaml run --rm tools npx --no-install tsx scripts/policy/evaluate-gemini.ts regression --free-tier-confirmed
# Manual review of all four generated answers; persisted hash-bound PASS gate.
docker compose -f compose.tools.yaml run --rm tools npx --no-install tsx scripts/policy/evaluate-gemini.ts balanced --free-tier-confirmed
docker compose -p ticketflow-m6-gemini-v2 -f compose.test.yaml down
```

## Remaining gate

Keep buyer responses extractive and M6 in progress. Address missing mandatory qualifications without duplicating numeric booking rules in the prompt; preserve these cases as regressions. Any further model evaluation must retain the ledger, stopped evidence and zero-spend/no-retry constraints. Broader acceptance still requires complete repeated evaluation, more varied/adversarial coverage and independent human review. This bounded run does not justify enabling generation or establish that switching to Qwen would improve quality or availability.

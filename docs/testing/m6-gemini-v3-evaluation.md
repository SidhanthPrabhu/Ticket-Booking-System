# M6 — V3 completeness regression and human review

Date: 2026-11-07. Status: **Stopped on acceptance failure; buyer generation disabled; M6 in progress.**

## Authorization and preserved state

User authorized completing the review sheet, completeness fix and bounded evaluation, then resumed interrupted work and supplied human PASS/FAIL/NEEDS DISCUSSION entries. M5 HEAD and live remote main still match `191c559f9884a0f0e4ed3a4eb3e1e6079427e900`. Existing uncommitted work, previous reports, original 46 reservations and demo data are preserved; no commit or push.

The interruption left only the disposable v3 PostgreSQL container running. No model request was in flight, no evaluation lock existed and the ledger remained 46. Verified the prepared 36 eligible inputs against request/evidence bounds without making API calls, then resumed the authorized regression phase.

## Human feedback and booking behavior

[Human review sheet](m6-human-review.md), [submitted snapshot](m6-gemini-v3/human-review-submitted.md) and [review record](m6-gemini-v3/human-review-record.json) retain exact user feedback. Several v2 examples have independent human PASS; late payment has FAIL, exact expiry and contact snapshot have NEEDS DISCUSSION, and others remain pending. User explicitly clarified **keep strict deadline: confirm only before expiry**. Do not relabel the entire evaluation as human-approved.

[Booking-practice comparison](m6-booking-practice-review.md) checks official BookMyShow support/terms. Payment can be charged without a confirmed booking; failed bookings require recovery/refund handling in those public guides. This is consistent with distinct booking/payment states, not evidence that TicketFlow must copy another site’s timeouts, commercial fees or cancellation policy. TicketFlow remains a simulation. A late payment result must not confirm an expired booking or reclaim seats; compensation remains necessary. Contact details used at booking do not establish a universal rule for retroactive profile edits, so accepted immutable snapshots remain.

The user passed the narrow phone-free browsing answer, while the frozen agent rubric failed its missing checkout qualifier. Preserve both judgments. The v3 prompt now explicitly explains both stages without changing the booking rule.

## Completeness revision and frozen evaluation

Prompt `ticketflow-grounded-v3-completeness` directs answers to include mandatory eligibility conditions and consequences from the relevant cited rule, including later steps named in the question. It retains exact entity units, privacy/no-tools boundaries and abstention on insufficient evidence. It introduces no new business-policy values or hardcoded numeric rules. Schema limits, fixed Gemini endpoint and byte/token/time budgets are unchanged.

The frozen fixture has six seen regressions and sixty broader cases planned for three rounds. The broader set contains 26 supported and 34 negative cases, including four absent-policy questions that retrieve unrelated public passages and can test model-level abstention. Pre-generation preparation verified 30 eligible calls per broader round. Six regressions plus three rounds therefore need at most 96 new calls, under unchanged 100 UTC-day/500 lifetime limits. Cases are agent-authored known-policy paraphrases, not independent blind evidence.

Each phase/round requires a hash-bound prior semantic review, complete structural results and no critical/completeness error. V3 requires the existing ledger; it cannot silently create a replacement ledger. All phases use the same exclusive lock and reserve before dispatch, retain failures, space calls by at least 15.1 seconds and have no retries/paid fallback. A failed regression blocks the broader evaluation; a failed round blocks later rounds. The operator’s agent review is explicitly distinct from human grading.

## Actual results

| Measure | Result |
| --- | --- |
| Regression cases processed | 3/6 |
| Structurally valid responses | 3/3; all HTTP calls succeeded |
| Required outcome/source coverage | 2/3 |
| Agent manual completeness | 2 PASS, 1 FAIL |
| Compensation omission regression | Corrected: full durable idempotent simulated compensation now stated |
| Mandatory checkout-phone regression | Corrected: browsing/hold permission and valid international phone requirement at new checkout both stated |
| Timeout/workflow regression | FAIL: omitted explicit reuse/no-second-attempt qualifier and required `payment-attempt` citation |
| Remaining regression cases | 3 not run |
| Broader rounds/cases | 0/3 rounds, 0/180 case-repetitions executed |
| New reservations / lifetime ledger | 3 / 49 |
| Retries, fallback, buyer model activation | 0 / absent / disabled |

All three generated responses had individually supported stated claims/reasons. The failed case asks whether a payment timeout proves definitive failure and permits fresh checkout. It correctly says timeout is not proof and describes retry after definitive failure, but does not explicitly say an uncertain request must reuse its existing workflow or that an additional attempt on that hold is unsupported. Retrieval supplied both `failed-payment` and `payment-attempt`; output cited only `failed-payment`. The predeclared source-coverage gate stopped the run immediately. Do not relax the labels or make another call to work around it.

Reported successful-response usage: **2,501 input + 522 output + 0 thought = 3,023 tokens**. No HTTP/network/provider failure occurred in v3; this is a model-answer coverage/completeness failure. Earlier HTTP 503 evidence remains historical and unresolved as to exact upstream cause. Timing includes reservation spacing and is not isolated inference latency.

## Diagnostic naming correction

The evaluated runner called every stop `stopped_on_provider_failure`, including expected-outcome/source-coverage failures. The retained report has that original status and precise `EXPECTED_OUTCOME_OR_SOURCE_COVERAGE_FAILED` reason. After the run, corrected the current runner to label acceptance stops separately and reject automatic resume of any stopped report. The evaluated runner snapshot preserves the actual code used. No live request followed this diagnostic-only correction. Do not describe the v3 stop as a provider outage.

## Evidence and checks

[Summary](m6-gemini-v3/summary.json), [raw regression outputs and exact evidence](m6-gemini-v3/regression-generation.json), [manual agent review](m6-gemini-v3/agent-semantic-review.json), [ledger snapshot](m6-gemini-v3/request-ledger.json), frozen fixture, evaluated code and adapter-test results are retained in `m6-gemini-v3/`. [Source manifest](m6-gemini-v3-source.sha256) and [evidence manifest](m6-gemini-v3-evidence.sha256) identify this delivery. Old evidence manifests/reports remain unchanged.

Before generation, app typecheck, strict standalone-script compilation and **26 mocked adapter tests** passed, including newly covered HTTP 503. After the diagnostic-only change, formatting/type/strict script checks and the same mocked tests pass again. No new full integration/browser suite is claimed for this operator-only change. The disposable v3 database was removed; original demo volume remains. Credentials stay server-only in ignored `.env`; no secret or raw provider body is retained in evidence. No M7 actions, local model downloads, paid resources, billing changes, commit or push.

## Provider documentation check

The web reader rejected Google’s Markdown response content type, so read the official Markdown pages via a read-only HTTPS fetch on 2026-11-07. [Pricing](https://ai.google.dev/gemini-api/docs/pricing.md) still lists free input/output in the selected model’s Standard Free Tier. [Billing](https://ai.google.dev/gemini-api/docs/billing.md) explains project/billing linkage; unbilled status remains user-attested, not independently auditable through the key. [Structured output](https://ai.google.dev/gemini-api/docs/structured-output.md) distinguishes schema validity from semantic correctness. [API errors](https://ai.google.dev/gemini-api/docs/api-errors) describes 503 as temporary service unavailability; no automatic retry was adopted. Read-only document checks are not generation calls. Pricing does not guarantee project eligibility or zero charges on a billed project.

## Remaining gate

Gemini remains an evaluation candidate. Broader/repeated evaluation is prepared but blocked by the failed regression. Keep buyer answers extractive. Any later refinement must preserve this omission as regression evidence, retain all 49 reservations, and pass the prior semantic gate before dispatching broader rounds. User review of the new answers and unresolved earlier feedback remains pending. Booking state is enforced by server transactions, independently of answer labels or model choice.

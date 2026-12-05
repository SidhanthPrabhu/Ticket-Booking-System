# M6 — V8 live Gemini 3.6 Flash evaluation

Date: 2026-12-05. **Incomplete acceptance; stopped fail-closed on Free Tier HTTP 429 quota at case 35/60 of balanced round 1; buyer synthesis remains `off` by default.**

## Outcome

V8 updated the operator evaluation adapter to request `gemini-3.6-flash` explicitly with prompt `ticketflow-grounded-v8-flash`, adding one focused grounding rule forbidding claiming that a single policy branch is the sole/exclusive path unless explicitly stated in the cited passage (addressing the V7 `v3-reg-03` semantic note).

All **6/6** seen regressions passed both structural checks and agent claim-by-claim semantic review (`model_version: "gemini-3.6-flash"`). Balanced Round 1 then processed **35/60** cases before halting cleanly on the **21st live call of UTC date 2026-12-05** (`v3-fresh-35`, lifetime attempt #96), which returned **HTTP 429 `QUOTA_EXHAUSTED`** (matching a 20 requests-per-day Free Tier cap on `gemini-3.6-flash`).

Across all **20 completed live calls** (`6` regression + `14` balanced) and **20 local boundary cases**, there were **0 schema failures, 0 false abstentions, and 0 critical semantic errors** in agent review. However, because Round 1 did not complete (`0/3` complete broader rounds) and independent human review remains pending, live buyer-facing synthesis stays **disabled by default** (`POLICY_SYNTHESIS=off`) and no automatic retry/resume was attempted.

| Phase | Executed | Result |
| --- | --- | --- |
| Read-only model discovery | `GET /v1beta/models` | HTTP 200; confirmed `gemini-3.6-flash` (`generateContent`) available on key |
| V8 regression | `6/6` seen cases (`6` live calls) | `6/6` structural and agent semantic PASS; independent human review pending |
| V8 balanced Round 1 | `35/60` cases (`14` generated + `20` local boundaries + `1` HTTP 429) | `34/34` completed cases PASS structural & agent review; automatic stop on `v3-fresh-35` (`QUOTA_EXHAUSTED`, HTTP 429) |
| Complete broader rounds | `0/3` | Stopped at case 35 of Round 1; later rounds not executed |
| New reservations in V8 | `21` (`20` succeeded, `1` HTTP 429) | `6` regression + `15` balanced Round 1 attempts on UTC date `2026-12-05` |
| Lifetime ledger | `96 / 500` | Historical `75` entries preserved untouched |
| HTTP failures / retries / paid fallback | `1 (HTTP 429)` / `0` / `false` | Fail-closed stop; zero spending preserved |

## Semantic quality findings (agent review; human review pending)

- **V7 regression resolved (`v3-reg-03`):** Correctly distinguished payment timeout uncertainty (remains pending, reuse existing workflow, no second payment attempt on the same hold) from definitive failure without overstating definitive failure as the exclusive path to a fresh hold.
- **V4q false abstention resolved (`v3-fresh-05`):** Correctly answered the 6-ticket cumulative limit case (1 confirmed + 5 tickets in one live hold = 6 max; seventh disallowed) while preserving exact ticket-vs-hold units.
- **Minor review notes flagged for independent human review (non-critical):**
  - `v3-reg-02` claim 2 opens with slightly redundant phrasing ("Before supplying checkout contact, a valid normalized international phone number is required at checkout for a new booking...") while accurately stating the policy rule.
  - `v3-fresh-31` accurately states full hold release, failed booking status, and fresh selection / new hold retry without restating the operational adverb "atomically" (acceptable under the user-approved question-relevant rubric).

## Quota stop analysis (`v3-fresh-35`)

- Attempt #96 (`v3-fresh-35`, UTC `2026-12-05T01:44:58.497Z`) was the **21st live `generateContent` request** on UTC date `2026-12-05` (`6` regression + `14` balanced succeeded, `21st` rejected).
- Recorded metadata: `status: "FAILED"`, `failure: "QUOTA_EXHAUSTED"`, `http_status: 429`, `pipeline_outcome: "UNAVAILABLE"`.
- A provider quota error is **not** evidence of answer-quality failure and does not trigger retries, model switching, or billing enablement.
- Operational implication for TicketFlow: even if future rounds pass quality and privacy gates, a 20 RPD Free Tier quota cannot serve open public traffic reliably without strict per-route budgets and automatic extractive fallback (which `PolicyService` already enforces when `POLICY_SYNTHESIS=gemini` is explicitly opted in).

## Token usage, timing and safety controls

- **Reported usage across 20 successful live calls:**
  - Regression (`6` calls): `3,778` input + `895` output + `274` thought = `4,947` total tokens.
  - Balanced Round 1 (`14` calls): `8,675` input + `1,772` output + `272` thought = `10,719` total tokens.
  - Combined (`20` calls): **`12,453` input + `2,667` output + `546` thought = `15,666` reported tokens**.
- **Duration note:** Logged `duration_ms` values (`1,111 ms – 18,343 ms`) include the `15.1 s` inter-dispatch pacing wait inside `reserve()`. Unpaced first calls in each run completed in `2,232 ms` (`v3-reg-01`) and `1,111 ms` (`v3-fresh-01`). No isolated inference-latency or production-capacity claim is made.
- **Safety boundary:** User-attested Free Tier / no-billing key in ignored `.env` (never printed, committed, or included in URLs/reports). Fixed `generativelanguage.googleapis.com` endpoint, no tools/uploads/grounding/caching/retries/paid fallback. Only frozen public policies (`ticketflow-v1`) and synthetic questions were dispatched. Durable ledger preserved at `96` lifetime entries; no evaluation lock remains; disposable test PostgreSQL project was removed after bundle preparation; demo database volume untouched.

## Evidence files

- [V8 summary](m6-gemini-v8/summary.json)
- [Regression outputs (`6/6`)](m6-gemini-v8/regression-generation.json) (SHA-256 `890fdb6b2beb5468c6df7ef0d81337a64e647b7413894efd7d089991fc7f14ea`) and [hash-bound regression agent review](m6-gemini-v8/regression-review.json)
- [Balanced Round 1 outputs (`35/60`, stopped on HTTP 429)](m6-gemini-v8/balanced-round-1-generation.json) (SHA-256 `6b7fa6b41234e745b2d9c636db227495a3fda06a50114b89e771c1b629ab1c96`) and [balanced Round 1 agent review](m6-gemini-v8/balanced-round-1-agent-review.json)
- [Frozen V8 fixture](m6-gemini-v8/frozen-fixture.json) (SHA-256 `38ff55b5c755cdd5d42e06553c5a7fdc9406834b637071e8525e9cde16dc7475`; bundle canonical `fixture_hash` `a6931355996f6c1863050ae2f56e576278ce9297c81faca9010f1c0b7735869c`)
- [Preserved durable request ledger (`96` attempts)](m6-gemini-v8/request-ledger.json) (SHA-256 `5738b30826ee52fbe271143c25d38f2bbd57d1ba8c92f4e55f749ecde2d967a8`)
- Historical `v1`–`v7` evidence, reports, and manifests remain untouched.

## Next decision

Keep buyer policy Q&A extractive by default (`POLICY_SYNTHESIS=off`) as the verified, deterministic baseline. To advance Gemini synthesis beyond operator evaluation without spending money, either:

1. Continue operator-only evaluation across multiple UTC days (staying within the 20 RPD Free Tier ceiling per day) with a fresh non-stopped versioned run, followed by independent human review and explicit buyer-data privacy sign-off; or
2. Retain the V8 `20/20` completed-answer evidence alongside the documented Free Tier 20 RPD operational boundary, keep `POLICY_SYNTHESIS=off` as the default (with opt-in fail-closed extractive fallback already tested), and proceed to M9 hosted rollout planning.

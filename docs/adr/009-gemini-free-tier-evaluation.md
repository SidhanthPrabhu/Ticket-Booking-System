# ADR-009: Controlled Gemini Free Tier evaluation

Date: 2026-10-25. Status: **Accepted — Gemini selected for M6; runtime use remains bounded evaluation only until quality/privacy acceptance**. Refines D-05/ADR-008; no M7 permissions.

## Authorization and constraints

Following the local 3.5-GiB memory finding, the user asked about a free Gemini API versus a smaller local model. Recommended a controlled Free Tier API evaluation using public policy passages/synthetic questions, with no billing linkage, paid tools, automatic retry or paid fallback. The user created a Google AI Studio Free Tier key. After a key was pasted in chat, requested revocation/rotation and local storage of its replacement in ignored `.env`, plus Free Tier/no-billing confirmation. The user replied **“done”**. Treat this as authorization for that bounded evaluation and user attestation of account configuration, not an independently verified billing audit or permission for general buyer text to leave the application.

The replacement is present in the ignored local `.env` with mode 0600; it is never printed, copied into source, sent in a URL, or returned in reports. Do not record the original exposed key, even as a sample. A read-only model-list request returned 200 and lists `gemini-3.5-flash-lite` with generateContent support. API-key-only access does not expose Cloud Billing linkage; availability is not proof of free quota or billing status.

## Decision

Use **Gemini 3.5 Flash-Lite** through the fixed Google generateContent HTTPS endpoint for operator-only evaluation. Native fetch avoids an added SDK dependency and automatic SDK retries. There are no model tools, uploads, web grounding, caching, tuning, conversations, paid models or configurable remote endpoints. One request has a 6,000-byte conservative total prompt/schema bound, 1,500 output/thought token ceiling, 20-second timeout, one candidate and structured JSON with server-side citation-ID validation. Schema compliance is not semantic correctness.

Keep the existing buyer route/UI extractive. The new adapter is deliberately not registered in AppModule. Only frozen, operator-reviewed synthetic questions and approved GLOBAL public policy passages from the versioned collection are eligible; private/unsafe/out-of-scope requests stay local. General free-text buyer inference needs separate privacy/quality review and is not enabled here. Qwen/Ollama remains uninstalled; no smaller-model substitution or machine-setting change.

A single evaluation process holds an exclusive local lock and durably reserves calls before dispatch in ignored artifacts. Reservations survive restart, including failures; max 500 lifetime/100 UTC-day attempts, at least 15.1 seconds between dispatches, no retry or alternate model. Stop on first provider/quota/invalid-output failure and preserve partial results. A quota failure is not evidence of answer quality. These are additional request limits; monetary zero spending still depends on using the user-confirmed unbilled Free Tier project. Never enable billing to get past quota.

## Privacy and official references

Google's [Free Tier pricing](https://ai.google.dev/gemini-api/docs/pricing) lists free input/output for the selected model; [billing documentation](https://ai.google.dev/gemini-api/docs/billing) explains that keys inherit project billing settings. [Rate limits](https://ai.google.dev/gemini-api/docs/rate-limits) vary by project/account and are not guaranteed. Standard [unpaid-service terms](https://ai.google.dev/gemini-api/terms) allow product-improvement use and human review of inputs/outputs, with regional exceptions; this is why only public/synthetic content is authorized. Account/region eligibility is not independently established by the key.

Checked the [model page](https://ai.google.dev/gemini-api/docs/models/gemini-3.5-flash-lite), [generateContent reference](https://ai.google.dev/api/generate-content), [structured output guide](https://ai.google.dev/gemini-api/docs/structured-output), and [thinking controls](https://ai.google.dev/gemini-api/docs/thinking) on 2026-10-25. Stable model name is not an immutable version guarantee; record returned modelVersion, prompt hash, input fixture/corpus hashes, token usage, latency and every failed attempt.

## Evaluation and remaining gate

Use a ten-question development pilot, then a frozen fresh 60-case set repeated three times if free quota permits. The earlier inspected retrieval holdout is retained as regression evidence. Preserve actual model text/claim citations for synthetic inputs, not real buyer logs. Automated checks cover schema, supplied citation IDs, source coverage, abstention gates and failures; human/independent entailment and completeness review remains separate. No paid judge is used. Do not mark M6 complete or enable public generation from structural checks alone. Booking rules, default-off Redis, demo data, M7 and commit/push boundaries remain unchanged.


## Later bounded continuation authorization

The user explicitly authorized a small revised-prompt regression, fresh balanced evaluation and manual semantic/citation review with failure stop, preserved ledger and unchanged Free Tier limits. This continuation used four seen regressions and twenty new balanced formulations once; it does not replace the broader repeated acceptance criteria. [V2 evidence](../testing/m6-gemini-v8-evaluation.md) retains two completeness failures and a final HTTP 503. Buyer generation remains disabled; no spending, retries, paid fallback, M7 or commit/push permission was added.


## Provider selection confirmed — 2026-11-07

The user explicitly stated that downloading/running a local model is not feasible and chose to proceed with Gemini as a free viable option. **Gemini is the selected M6 provider**, replacing local Qwen/Ollama evaluation in the active plan. Retain the existing `gemini-3.5-flash-lite` model/endpoint for now; this selection does not establish that the model passed answer-quality acceptance. Do not make local-model installation or a provider comparison a prerequisite for progress.

The work performed to date is retrieval, prompt refinement and evaluation, not training or fine-tuning model weights. No weight-training job, paid tuning service, billing linkage or additional cloud resource is authorized. Work on Gemini within the same zero-spend public/synthetic-input boundary. Retain source-extract fallback, existing budgets, durable request ledger and stop-on-failure controls. Model/provider preference does not waive the false-abstention, repeated-evaluation, human-review or buyer-data privacy gates.

The latest run remains stopped at 66 lifetime reservations; no stopped batch is automatically resumed by this provider decision. Focus the next engineering iteration on evidence relevance and abstention calibration under the accepted question-relevant rubric, rather than requiring a local-model comparison. Proposed changes must remain grounded in approved versioned policies; no six-ticket, expiry, snapshot or booking-state rule changes. General buyer generation remains disabled until its existing gates pass; M7, spending, commit and push remain unauthorized.


## M6 completion attempt — 2026-11-07

User instructs “finish m6” with Gemini selected and no spending. After repeated Flash-Lite omissions/false refusals and a separate HTTP 503, evaluate Gemini 3.5 Flash within the selected provider. Official pricing lists free Standard input/output; read-only key metadata confirms generateContent access. No paid fallback or automatic model switching: this is a separately versioned operator evaluation with recorded model, inputs and results. Same public/synthetic-only, byte/token/time, single-process and lifetime controls remain. Buyer generation remains disabled until acceptance.

After an explicit question about fitting the required repetitions into the remaining budget, user replied **“Allow 101 calls today; zero spending”**. This permits **101 generation reservations on UTC date 2026-11-07 only**; all other days retain 100, lifetime stays 500, and v5/v6/v7 share the same bounded campaign. No provider quota/billing settings changed. New evaluation checkpoints after each generated answer require a hash-bound semantic review before any next dispatch; all stopped reports remain stopped.


## Source-backed M6 completion accepted — 2026-11-07

User explicitly selected “Complete source-backed M6; defer synthesis (Recommended)” after [review](../testing/m6-completion-evidence.md). M6 is Done in that revised scope, while buyer Gemini synthesis remains disabled and unaccepted. Current operator configuration requests Gemini 3.5 Flash and records returned 3.6 Flash, with LOW thinking and no tools/history/paid fallback. Lifetime ledger 75; V5/V6 are stopped and V7 awaits semantic review at its third response. Provider choice is retained without claiming immutable weights or successful free-form acceptance. This does not authorize general buyer-data transfer, automatic resume, paid service, M7, commit or push.


## V8 live Gemini 3.6 Flash evaluation — 2026-12-05

Following explicit user request (“Let's attempt live M6 Gemini synthesis evaluation”), ran a zero-spend operator-only V8 campaign explicitly requesting `gemini-3.6-flash` with prompt `ticketflow-grounded-v8-flash` (adding a single non-exclusivity grounding rule for `v3-reg-03`). All **6/6** regressions passed structural and agent semantic review, and Balanced Round 1 passed **34/34** completed cases (**14/14** generated answers + **20/20** local boundaries, 0 false abstentions, 0 critical errors in agent review) before halting fail-closed on the 21st live call of UTC date `2026-12-05` (`v3-fresh-35`, lifetime attempt #96) with **HTTP 429 `QUOTA_EXHAUSTED`** (20 RPD Free Tier ceiling). No retry, model switch, billing change, or automatic resume occurred. Lifetime ledger is now `96/500`; `0/3` broader rounds completed; independent human review remains pending; buyer `POLICY_SYNTHESIS` remains `off` by default. See [V8 evaluation report](../testing/m6-gemini-v8-evaluation.md).

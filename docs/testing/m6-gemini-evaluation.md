# M6 — Controlled Gemini Free Tier setup and evaluation

Date: 2026-10-25. Status: **Setup works; evaluation stopped/incomplete; generation acceptance NOT passed.** Buyer Q&A remains extractive. [ADR-009](../adr/009-gemini-free-tier-evaluation.md) records the bounded authorization and no-spending/private-data restrictions.

## Setup and data boundary

Preserved the existing uncommitted M6 retrieval implementation and M5 commit `191c559`; no staging, commit or push. The user confirmed replacement-key storage and Free Tier/no-billing setup. `.env` is ignored and mode 0600; the key is never printed, copied into code, supplied in a URL or retained in evidence. No key value appears in this report. API-key-only access cannot independently inspect Cloud Billing linkage; free/unbilled status remains **user-attested**. No billing, paid features, alternate provider or hosting configuration was created or changed.

A read-only model-list request returned HTTP 200 and lists `gemini-3.5-flash-lite` with generateContent support. The initial sandboxed metadata attempt failed network access; the approved read-only retry succeeded. Model availability does not establish generation quota or billing tier. [Sanitized selected-model metadata](m6-gemini/preflight.json) contains no key/account identifier.

The adapter is operator-evaluation-only and **not registered in AppModule**. No buyer endpoint, UI response or booking code changed. A separate guarded tmpfs PostgreSQL project `ticketflow-m6-gemini-checks`, database `ticketflow_test`, prepared exact extracts from the existing approved public collection. A separate runner sent only frozen synthetic questions and selected GLOBAL public passages. Private profiles/contacts/sessions/bookings, arbitrary buyer text, tools, web grounding, uploads, conversations, tuning and caching are excluded. The original demo volume was never mounted or migrated. No Qwen/Ollama download or local model inference occurred.

## Reproducible configuration

- Fixed model/HTTPS generateContent endpoint; native fetch, redirect rejection, one candidate, temperature 0, MINIMAL thinking and no thought-content output. No SDK or automatic retries.
- JSON output with `outcome`, `claims[{text,citation_ids}]` and short `reason`. Application validation rejects missing/unknown citations, invalid claim shapes, claimed abstention with claims, URLs/HTML, mismatched evidence hashes/snapshots and credential echoes. This does not prove semantic entailment.
- Conservative input cap: 6,000 UTF-8 bytes for instructions/data/schema; up to five complete public passages within 2,500 evidence bytes. 1,500 generated/thought tokens, 20-second HTTP timeout and 64-KiB response-body bound.
- Exclusive evaluation lock and durable ignored request ledger. Reserve before dispatch; failures retain their count. At least 15.1 seconds between dispatches, max 100 UTC-day/500 lifetime reservations, no paid fallback. Stop on first provider/validation/quota failure.
- Prompt `ticketflow-grounded-v1`. Fixture `gemini-grounding-v1`, frozen before the first pilot call: ten development questions plus a fresh 60-case set (30 supported including two multi-rule cases, 30 missing/conflict/version/privacy/action/live cases). The three planned fresh-set repetitions require at most 90 additional model calls because local boundary cases should not dispatch.

Returned modelVersion was `gemini-3.5-flash-lite`, an alias/version string rather than proof of immutable model weights. Fixture/corpus/prompt hashes, exact synthetic outputs, citation IDs, usage and failed attempts are retained. No independent human grading is claimed; labels and the separate semantic review are agent-authored.

## Executed result and stop

| Measure | Result |
| --- | --- |
| Generation attempts durably reserved | **34** |
| Development pilot | 10/10 validated generated responses with required citation coverage |
| Fresh-set execution | First repetition processed 24/60 cases; 23 validated generated answers, one failed attempt; remaining cases/repetitions **not run** |
| Completed full fresh repetitions | **0/3** |
| Valid supplied citation IDs/source coverage | 33/33 completed responses, including pilot; structural evidence only |
| Agent semantic review | 32/33 completed answers pass; **one critical rule/unit fidelity error**; independent human review pending |
| Fresh negative cases in live pipeline run | **0 executed** before stop; do not infer a negative-case pass rate from absence of execution |
| Successful-response usage | 21,385 input + 3,449 output + 0 reported thought = 24,834 reported tokens |
| Failed attempt usage | Unknown; reservation retained |
| Buyer generation / paid fallback | Disabled / absent |

The 34th attempt (`fresh-24`, round 1) returned `TIMEOUT_NETWORK_OR_INVALID_OUTPUT` in the evaluated adapter. The v1 error boundary deliberately discarded raw provider bodies but collapsed multiple causes and did not retain the response status/finish reason on this path. **Its precise cause is unknown.** This is not a proven quota exhaustion or network timeout; do not infer either. The runner stopped immediately, retained all partial results and made no retry or alternate-model call. No claim is made that the planned 180 case-repetitions passed.

Adapter elapsed p50/p95 for completed responses was 15,637/17,237 ms. The evaluated timer starts **before waiting for the rate-limit reservation**, so these figures include dispatch spacing; they are not isolated Google inference latency, HTTP SLO or production-capacity measurements.

[Pilot outputs](m6-gemini/pilot-generation.json), [partial fresh results](m6-gemini/heldout-generation.json), [reserved attempts](m6-gemini/request-ledger.json), [summary](m6-gemini/summary.json) and [agent semantic review](m6-gemini/agent-semantic-review.json) preserve the execution and its limitations. No actual monetary charge audit is possible via the key; the run used the user's confirmed unbilled Free Tier configuration and never enabled a paid feature or changed billing.

## Semantic failure despite valid citations

`fresh-03` asks whether two confirmed tickets plus **four tickets in one live hold** permit another ticket. The model correctly concludes the six-ticket limit is reached, but its explanatory claim/reason changes this to **four live holds**. That wording is unsupported and conflicts with the accepted one-nonterminal-hold rule. The citation ID exists and points at the correct limit policy; that does not make the explanation supported.

The zero-critical-error acceptance gate therefore fails even though the numeric conclusion and automatic source coverage pass. The other 32 completed outputs were compared with their cited passages by the agent; this remains distinct from independent human entailment/completeness review. No booking rule was changed to accommodate the model. No generated answer was displayed to buyers or executed as an action.

## Diagnostics correction after the stopped run

Preserved [the evaluated adapter](m6-gemini/evaluated-v1-policy-generation.ts.txt) and [runner](m6-gemini/evaluated-v1-evaluate-gemini.ts.txt). After execution ended, improved failure diagnostics to retain only a safe stage enum, HTTP status and allowlisted finish reason, without raw bodies/credentials. Missing token-usage metadata now fails closed instead of being treated as zero. A stopped report cannot automatically resume. **No live model request was made with these diagnostic changes**, and they do not retrospectively identify the failed attempt's cause.

Also prepared prompt `ticketflow-grounded-v2-units`, explicitly preserving entity/count units without duplicating numeric booking rules in the prompt. [The observed unit error](../../tests/fixtures/m6/gemini-semantic-regressions.json) is retained as a future regression case. **V2 has not been run against a model; its efficacy is unverified.** The fixed model/endpoint/request limits are unchanged. Configuration checks prevent treating the old v1 report as a v2 evaluation; future work needs appropriate fresh cases and review.

## Local verification and cleanup

The full local suite passed **162/162 in 361.135 s** with mocked model HTTP and clean inventory/history reconciliation; [Jest report](m6-gemini/regression.json.gz) and [summary](m6-gemini/regression-summary.json) are retained. After the diagnostics-only correction, all **25 adapter tests** pass, plus app typecheck, strict standalone runner compilation and repository formatting. The buyer app/route/UI source is unchanged, so its earlier 12/12 packaged Chromium evidence remains the retrieval-stage evidence; no new production deployment or UI inference is claimed.

Removed only the completed Gemini disposable PostgreSQL project after jobs exited. No containers remain running; original `ticketflow_postgres_data` remains. `.env` remains ignored. No private/general buyer prompt transfer, local model download, paid fallback/resource, M7, staging, commit or push. A pre-Gemini archive of the uncommitted retrieval handoff documents preserves historical manifest mappings; do not overwrite the earlier M6/M5 evidence manifests to pretend current documentation is their old snapshot.

## Next gate

Refine prompt/semantic safeguards around ticket versus hold units and retain the observed failure as regression evidence. Re-evaluate on appropriately fresh cases with complete repeated runs, explicit local abstention coverage and independent human review. Do not enable general buyer generation or mark M6 complete on the basis of this partial run. Free quota/status must be checked again before a separately resumed batch; never enable billing to continue.

## Executed commands and artifact boundaries

From repository root with the replacement key only in ignored `.env`:

```bash
docker compose -p ticketflow-m6-gemini-checks -f compose.test.yaml run --rm checks sh -c 'npm run db:migrate && npx --no-install tsx scripts/policy/prepare-gemini.ts'
docker compose -f compose.tools.yaml run --rm tools npx --no-install tsx scripts/policy/evaluate-gemini.ts pilot --free-tier-confirmed
docker compose -f compose.tools.yaml run --rm tools npx --no-install tsx scripts/policy/evaluate-gemini.ts heldout --free-tier-confirmed
docker compose -p ticketflow-m6-gemini-checks -f compose.test.yaml run --rm --no-deps checks sh -c 'npm test && npm run db:reconcile && npm run typecheck && npm run format:check'
docker compose -p ticketflow-m6-gemini-checks -f compose.test.yaml down
```

These are executed-entry references, **not instructions to repeat a stopped live batch**. The current runner refuses automatic resume of its stopped report. Keep the existing reservation ledger under ignored `artifacts/m6-gemini/`; do not reset it to recover quota. Any separately reviewed continuation must preserve failed cases, account status and fresh evaluation boundaries.

[Current source hashes](m6-gemini-source.sha256) and [retained evidence hashes](m6-gemini-evidence.sha256) identify the delivery. [Archived retrieval handoff documents](m6-gemini/retrieval-handoff-documents.json.gz) map earlier uncommitted document hashes to the prior M6 snapshot; the old manifests are retained unchanged. Evaluated-v1 source files identify the actual live execution. The current diagnostics-only adapter/runner is tested locally but has made no live call. The main buyer app code remains byte-identical to the retrieval-stage packaged source manifest.


## Subsequent separately authorized v2 run

The historical v1 result above remains unchanged. [Bounded v2 evidence](m6-gemini-v2-evaluation.md) records the later explicit continuation: four passing regressions, twelve local negatives, two required-fact omissions and an HTTP 503 stop. The shared ledger now has 46 attempts. V2 is now evaluated on this small set; acceptance remains unmet.

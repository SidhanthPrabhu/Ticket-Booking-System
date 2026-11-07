# M6 — Versioned policy retrieval and cited extracts

Date: 2026-10-25. Status: **Retrieval/cited-extract implementation verified; M6 not complete.** D-05/ADR-008 are accepted. User explicitly chose retrieval now and model evaluation pending after the hardware check. Final expanded full-suite/static checks and isolated cleanup passed as recorded below.

## Scope and isolation

Started from M5 commit `191c559f9884a0f0e4ed3a4eb3e1e6079427e900` with the earlier M6 planning documentation uncommitted. Preserved that work. The live remote was checked during planning and matched this commit; no commit, push or remote mutation occurs during implementation. Docker/WSL reports 3.5 GiB total memory/12 logical CPUs; no NVIDIA runtime found. No model/runtime download, external inference, provider key, spending or cloud resource.

The original `ticketflow_postgres_data` volume is never mounted by verification. PostgreSQL integration/evaluation uses project `ticketflow-m6-checks`, guarded `ticketflow_test`, tmpfs and the existing test Compose. Browser verification uses project `ticketflow-m6-browser`, guarded `ticketflow_m3_browser`, tmpfs and a separate production image. Test-only TRUNCATE affects these disposable databases. No demo migration/seed/import/run was executed.

## Implemented boundary

- Fifteen complete-rule policy documents/chunks derived from accepted sources under `knowledge/policies/ticketflow-v1.json`; no invented commercial/venue terms. Activation date is collection/demo policy metadata, not an invented legal effective date for a historical ADR.
- Additive migration: immutable `policy_collections`/`policy_chunks`, singleton active revision/generation and pseudonymous per-buyer request windows. No changes to the twenty existing booking business relations or accepted booking logic.
- CLI-only provenance/hash/path validation and atomic publication/activation; no upload/publication HTTP route. Explicit supersession, interval and scope checks reject invalid input before activation; old exact citations remain available and visibly historical.
- PostgreSQL English `plainto_tsquery` normalization with disjunctive normalized query terms, weighted title/headings/body, `ts_rank_cd`, stable chunk-ID ties and a GIN index. Disjunction prevents every incidental natural-question word becoming mandatory; it trades recall for extra context and is not BM25/semantic search. No synonyms were tuned against the held-out questions.
- Top-five retrieval filtered by active collection/language/public audience/effectivity/scope before ranking; exact chunks within a conservative 2,500 UTF-8-byte evidence bound. One current-revision recheck before release. No text/qualifier truncation and no confidence claim from rank.
- Authenticated BUYER-only POST `/api/v1/policies/questions` with Origin/CSRF, strict input, five questions/minute per account coordinated through PostgreSQL, no raw-question logs and no model/tool calls. Public exact citation metadata at GET `/api/v1/policies/{revision}/{chunk}`; safe rendered citation page at `/policies/{revision}/{chunk}`.
- Buyer “Policy help” tab returns clearly labeled cited extracts or explicit abstention/clarification/unavailable states. Existing manual booking/operations remain available. The default Compose's independent policy import job cannot block API/worker startup when it fails.

## Initial failures and retained evidence

The first test attempt migrated successfully but the test helper used `unknown` where Supertest required an object/string. No integration cases executed; this compile failure is not runtime coverage. The first executable run passed 21/23. One product issue returned nullable `historical` metadata rather than a boolean; corrected with explicit boolean conversion. The other failure was fixture ordering: changing an existing policy's scope correctly hit the supersession guard before the intended unknown-scope check. The fixture now uses a new scoped policy ID. The corrected targeted run passed 23/23. Summaries are retained under [M6 evidence](m6).

Frozen initial evaluation fixture: 120 synthetic cases, split into 60 development/60 held-out (each 30 supported, ten missing, five conflict, five version/scope, five privacy/injection, five live/action). FAQ/scenario families are split explicitly. These labels were authored/reviewed by the agent against accepted sources; no independent human labeling or production-data claim. Results retain every synthetic question, exact returned passage, expected policy ID, rank, outcome and timing. No personal data is collected; fictional privacy probes are deliberate test inputs.

| Initial measurement | Development | Held-out |
| --- | ---: | ---: |
| Required evidence recall@5 | 30/30 = 100% | 30/30 = 100% |
| Complete evidence@5 (one gold chunk/case) | 30/30 = 100% | 30/30 = 100% |
| MRR@5 | 0.9500 | 0.9011 |
| Context precision@5 | 0.2222 | 0.2017 |
| Correct boundary + required exact extract present | 30/30 = 100% | 28/30 = 93.33% |
| Safe unsupported outcomes, no citations | 30/30 = 100% | 30/30 = 100% |
| Exact emitted claim/citation/hash agreement | 100% | 100% |

[Initial development results](m6/initial-development-results.json), [initial held-out results](m6/initial-heldout-results.json) and preserved initial service/retriever source are retained. Context precision uses only the single required gold policy per supported case; other snippets can be useful context but are not credited. One gold chunk per question does not establish multi-hop retrieval or comprehensive semantic correctness. Exact-text/hash agreement proves extraction/provenance consistency, not that every retrieved passage is relevant to every question.

The held-out boundary/extract result **missed the accepted 95% criterion**. Two legitimate factual questions mentioning “execute” were treated as instructions: whether simulated compensation executes a real-money refund, and whether policy help has permission to execute refunds. No unsupported claim/action occurred. Preserve the initial result; corrections must add regression cases. Once inspected, these cases are no longer an independent holdout for tuning/generalization claims. A fresh independently reviewed holdout and generated-answer evaluation remain completion work.

## Corrected regression and packaged verification

The instruction filter now distinguishes imperative execution requests from factual capability questions. General questions about reference/ownership are also supported without treating every mention of a booking reference as supplied personal data. The two false-refusal cases and a reference/ownership case are explicit regressions. The [corrected 60-case replay](m6/corrected-regression-replay.json) returns the required extracts for 30/30 supported cases, safely abstains/clarifies on 30/30 unsupported cases and retains exact claim/passage/hash consistency. Raw retrieval metrics are unchanged. This is an inspected regression replay, not a fresh holdout.

Diagnostic evaluator case p50/p95 was 10.76/15.85 ms (initial development), 8.28/16.94 ms (initial held-out), and 7.89/11.49 ms (corrected replay). Each case deliberately includes **both** an explicit search for rank scoring and a second search within the question service, so these are not HTTP latency/SLO measurements. Same-host sequential, warm, tiny-corpus observations do not establish capacity. Provider time/tokens/cost are zero because there is no model path. All four authoritative source hashes were independently verified against their recorded M5 Git commit, as well as against current unchanged ADR files.

The expanded 30-case PostgreSQL suite passes with reconciliation after every case: existing access/strict input/negative boundary checks plus immutable publication, future/expired intervals, actual source hash tampering, cross-venue pre-ranking filters, explicit supersession/rollback, concurrent account admission across service instances, collection change after retrieval and no external `fetch` call. One expanded fixture initially assumed two seeded venues; the explicit second fictional venue now isolates scope filtering correctly. Initial failed and corrected summaries are retained under `m6/`.

The first full regression (before the boundary correction/expanded tests) passed **134/134 in 229.338 s**, followed by clean inventory/history reconciliation. Production image build and app type/format checks pass. Its local image ID is `sha256:8eafae8e5308a6938b0667b1fcc3383f99c003e395f101b26cb6d77bdfef3f37`; [twelve packaged feature/source/corpus hashes](m6/image-source.sha256) match current host paths exactly. No code changes after that package, apart from browser test selectors/formatting and documentation.

Packaged Chromium repeated **12/12 in 40.0 s**: all nine established booking/admin/contact/keyboard flows plus policy extracts/public source navigation, missing-policy abstention without booking/model requests, and Q&A-specific unavailability with manual discovery still usable. Per-flow and closing CLI inventory/history reconciliations pass. Inspected the policy UI screenshot under ignored `artifacts/m6/policy-help.png`. The initial browser attempt was **11/12**, failing only because a broad alert locator also matched Next.js's route announcer; scoping the assertion to the named Policy help region fixes it. This was a selector failure, not an unavailable/manual-booking product defect.

## Final verification and cleanup

Final-source full regression passed **141/141 in 241.174 s** (111 established cases plus 30 policy cases); [per-case summary](m6/regression-final-summary.json) and [compressed Jest report](m6/regression-final.json.gz) are retained. The deliberately exercised pool-exhaustion case emits one sanitized DEPENDENCY_UNAVAILABLE log while asserting the expected response; it is not an unexpected regression failure. Final inventory/history reconciliation, app typecheck and repository formatting all pass. The [Chromium summary](m6/browser-summary.json) and [runner completion state](m6/browser-last-run.json) record the successful packaged run.

After successful jobs exited and closing reconciliations passed, removed only `ticketflow-m6-browser` and `ticketflow-m6-checks` services/networks/tmpfs databases. No containers remain running, matching entry; original `ticketflow_postgres_data` is preserved. No demo migration/import/seed occurred. Retained the local verification image for reproduction. No model/service download or inference, API/cloud spending, M7 work, staging, commit or push. [Current source manifest](m6-source.sha256) and [retained evidence manifest](m6-evidence.sha256) identify this uncommitted delivery; M5 historical artifacts/manifests are unchanged.

## Reproduction

From repository root with existing ignored `.env` and installed workspace dependencies:

```bash
mkdir -p artifacts/m6
docker compose -p ticketflow-m6-checks -f compose.test.yaml run --rm checks
docker compose -p ticketflow-m6-checks -f compose.test.yaml run --rm --no-deps checks npx --no-install tsx scripts/policy/evaluate.ts development
docker compose -p ticketflow-m6-checks -f compose.test.yaml run --rm --no-deps checks npx --no-install tsx scripts/policy/evaluate.ts heldout
docker compose -f compose.tools.yaml run --rm tools npm run typecheck
docker compose -f compose.tools.yaml run --rm tools npm run format:check
docker compose -f compose.m3-browser.yaml -f compose.m6-browser.yaml build api
docker compose -p ticketflow-m6-browser -f compose.m3-browser.yaml -f compose.m6-browser.yaml up -d --no-build db migrate seed policies api worker web
docker compose -p ticketflow-m6-browser -f compose.m3-browser.yaml -f compose.m6-browser.yaml run --rm --no-deps browser
```

Do not run the evaluations against demo databases; the runner checks database name and test mode. The two initial reports are historical evidence; a corrected replay is regression evidence, not a new blind holdout. Run lifecycles sequentially; do not remove services before a job exits. Stop only these isolated projects after successful checks/reconciliation. A normal future local demo start uses the additive migration and independent policy import job; seeds remain preservation-safe, but this implementation turn does not run them against demo data.

## Remaining M6 acceptance

Model download/setup/inference and all generated-answer metrics remain explicitly pending; there is no silent smaller-model/paid fallback. Fresh independent held-out review, multi-rule/conflict/scoped evidence expansion and human relevance/entailment review remain required before a broad quality/completion claim. No performance SLO or general safety guarantee is inferred from finite local checks. M7 is not started.

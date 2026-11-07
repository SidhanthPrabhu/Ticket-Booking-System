# M6 completion evidence and scope boundary

Date: 2026-11-07. **M6 complete in the explicitly approved cited-extract Q&A scope; free-form Gemini synthesis deferred.** This report does not claim free-form Gemini synthesis acceptance.

## Delivered behavior

Immutable, versioned public policy collection with accepted-ADR provenance, source/chunk hashes, effectivity/scopes, atomic publication/activation and historical citations. The buyer Policy help UI returns complete approved source passages and exact citation links. Unknown topics and incomplete compound-topic evidence abstain; private/action/live requests stay local. Buyer text never leaves the application. Booking rules, PostgreSQL authority, Redis-off default, manual flow and demo data are preserved.

Added auditable topic-focused evidence selection to both the operator model adapter and the actual cited-extract buyer path. Topic routing is conservative vocabulary matching, not semantic understanding or a guarantee for arbitrary English. Extending policy topics requires routing review. It adds no numeric/booking rules and never invents evidence. Required compound evidence must remain available; unknown venue-service questions cannot gain authority from incidental lexical overlap.

## Final local evidence

| Check | Observed result |
| --- | --- |
| Full regression, final source | **177/177**, seven suites, zero failures |
| PostgreSQL reconciliation | consistent, zero violations |
| Replayed development / held-out collection | **60/60 + 60/60** correct required-source outcomes and safe negative outcomes; all citations valid |
| Raw retrieval recall / complete evidence | 100% / 100% in each replayed split |
| Raw ranking | Development MRR 0.95 / precision 0.2222; held-out MRR 0.9011 / precision 0.2017; topic filtering is applied after retrieval |
| Static checks | app types, strict standalone evaluator/preparer types and formatting pass |
| Production image / packaged browser | **Build passed; 13/13 Chromium**, zero failed/flaky/skipped flows; 38.926 s |

Replays are inspected regression evidence, not newly blind holdouts. The initial focused replay exposed vocabulary gaps (contact versus identity, publication and cumulative purchases); corrected them and retained failed reports. A full run begun before the routing correction loaded the old module and failed its new test. After the correction, a clean full run passed; subsequent source-backed changes were covered by the final 177/177 run. Previous M5/M6 evidence remains unchanged rather than overwritten.

## Gemini work and remaining gate

Gemini remains the selected provider. V5 focused evidence produced two valid answers, then HTTP 200/STOP with an output/schema/citation validation failure; its exact rejected content/cause was deliberately not retained. V6 aligned supported schema constraints, bounded status labels and citation-ID enums. The app still validates string lengths because Google does not enforce those length keywords. V6 again omitted compensation in its first answer and stopped at the third request on HTTP 503. No retry or paid fallback.

For the separately versioned Flash evaluation, the requested model was `gemini-3.5-flash`; read-only metadata confirmed access and official pricing listed free Standard input/output. Responses reported `gemini-3.6-flash`; pricing for that returned version was also checked as Free Tier eligible. Preserve requested and returned identities rather than claim immutable weights. LOW thinking, 1,500 output/thought tokens, twenty-second timeout, fixed endpoint, no tools/cache/uploads/history, original byte limits and dispatch spacing remain bounded.

V7 now requires a hash-bound agent semantic review after each generated response before another request can dispatch, even if the optional CLI flag is omitted. Two reviewed examples pass; the third correctly explains unknown payment recovery and no second attempt, but adds a potentially overbroad pre-deadline-failure prerequisite for fresh selection. It remains **NEEDS DISCUSSION**; no subsequent dispatch or broader round occurred. The full free-form generation quality gate is not passed. Independent human review is partial, not a completed signoff for all drafts.

Source snapshots, raw outputs and preserved ledger states are in `m6-gemini-v5/`, `m6-gemini-v6/` and `m6-gemini-v7/`. No free-form model draft is shown in the buyer UI. Model failures are not relabeled as extractive correctness or successful generated synthesis.

## Budget and isolation

Entry ledger 66; final ledger **75**. Nine new generation reservations, including failed attempts, are retained. Read-only metadata/document requests are separate from generation reservations. User explicitly approved a local cap of **101 on UTC date 2026-11-07 only**; all other days remain 100 and lifetime remains 500. V5/V6/V7 share one campaign cap. No paid feature/billing configuration was enabled; project Free Tier status remains user-attested rather than independently audited through the key. No actual monetary-charge claim is made.

All tests used guarded disposable databases. No demo migration, seed or model input transfer occurred. No M7 actions, bot-provider setup, local model downloads, training, staging, commit or push. The previously requested bot-protection plan remains a proposed pre-M7 readiness gate.

## Completion decision

[Review the explicit completion options](../m6-completion-review.md). The user explicitly approved Option A: **“Complete source-backed M6; defer synthesis (Recommended)”**. M6 is Done under this revised scope. The original free-form generation exit was not achieved and is explicitly deferred; no model-quality pass, fresh independent holdout or full draft signoff is claimed. This is a recorded acceptance decision for the tested deliverable, not a waiver inferred from “finish m6”.

## Reproduction

From the repository root, using only the ignored local environment and existing dependencies:

```bash
docker compose -p ticketflow-m6-final -f compose.test.yaml run --rm checks
# Controlled source/extract replay; outputs are regression evidence.
docker compose -p ticketflow-m6-final -f compose.test.yaml run --rm --no-deps checks npx --no-install tsx scripts/policy/evaluate.ts development
docker compose -p ticketflow-m6-final -f compose.test.yaml run --rm --no-deps checks npx --no-install tsx scripts/policy/evaluate.ts heldout
docker build -t ticketflow:m6-close .
docker compose -p ticketflow-m6-final-browser -f compose.m3-browser.yaml -f compose.m6-browser.yaml -f compose.m6-final-browser.yaml up -d --no-build db migrate seed policies api worker web
docker compose -p ticketflow-m6-final-browser -f compose.m3-browser.yaml -f compose.m6-browser.yaml -f compose.m6-final-browser.yaml run --rm --no-deps browser npm run test:browser
```

No live-model command is a reproduction instruction here: paused/stopped reports and per-answer gates must not be bypassed. Preserve the request ledger and existing failures. Cleanup only the named disposable projects after jobs exit; preserve `ticketflow_postgres_data`.


Final packaged image identity: `sha256:1fdc572f3854109e02d7ed2bb0712de76591d664f8f3bfd138c9fe13c89cd4b4`. [Check summary](m6-close/checks.json), [full suite](m6-close/regression.json.gz), [Chromium report](m6-close/browser.json.gz), [browser summary](m6-close/browser-summary.json) and both replay reports in `m6-close/` retain final-source evidence. The previously failed/intermediate results remain separately archived.


Closing test/browser databases were reconciled successfully and then removed after jobs exited. No evaluation lock or container remains. The original `ticketflow_postgres_data` volume is preserved, with no demo migration/seed/import. [Final source hashes](m6-close-source.sha256) and [retained evidence hashes](m6-close-evidence.sha256) identify the completed source-backed delivery. Older manifests remain historical, unchanged evidence.

# M6 completion review

Date: 2026-11-07. **Option A approved — M6 complete in the source-backed Q&A scope; buyer-facing free-form synthesis deferred.**

## Concrete deliverable

The buyer Policy help tab retrieves the approved, versioned policy collection in PostgreSQL and shows exact complete passages with source/version links. Unsupported topics abstain; private, action and live-data requests stay local. No buyer text is sent to Gemini. Manual booking, strict expiry, six-ticket accounting, contact snapshots and worker recovery retain their accepted behavior. Redis remains off by default. Demo data is untouched.

Gemini remains the selected provider. The operator adapter uses only public policy passages and frozen synthetic questions with a durable request ledger, free-tier controls, schema/citation validation and per-answer semantic checkpoints. It is not enabled for general buyer generation. No local-model comparison, paid fallback or model-weight training is introduced.

## What improved in this completion attempt

- Focused evidence removes unrelated policy passages while retaining needed compound-rule prerequisites; unknown topics are rejected conservatively.
- The same filtering now protects the actual buyer extractive path, rather than existing only in a model harness. Broader vocabulary gaps discovered by replay were corrected; failed replays are retained.
- Output schema constrains citation IDs and reason labels. Application checks still enforce text bounds that Google does not enforce in its schema subset.
- Completed clean local full-suite/build/browser verification is recorded in the closing evidence; no mock or source extract is represented as a passed free-form model answer.

## Evidence and remaining limitation

The corrected source-backed pipeline passes the replayed 120-case collection with required evidence and safe negatives. These are inspected regression cases, not a fresh independent holdout. Final verification: **177/177 regressions**, **13/13 packaged Chromium flows**, clean inventory/history reconciliation, production build, app/standalone types and formatting. [Closing evidence](testing/m6-completion-evidence.md) and [machine-readable checks](testing/m6-close/checks.json) retain the actual results.

Flash-Lite still omitted qualifications and encountered output validation/HTTP 503 failures. A separately versioned Gemini Flash evaluation passed its first two reviewed examples. Its third response correctly explains uncertainty and workflow reuse, but adds:

> To retry a purchase via a fresh selection and new hold, there must first be a definitive simulated payment failure before the deadline, which atomically releases the entire hold and marks the booking failed.

This can be read as making definitive pre-deadline failure the only route to a fresh purchase; expiry is another state path in the booking design. Review is pending. No further model request was dispatched after that checkpoint. Free-form synthesis has not passed the required full, repeated, independently reviewed evaluation.

## Choice for the user

**Option A — complete M6 with verified cited policy answers.** Explicitly revise the M6 exit scope to the delivered source-backed Q&A, immutable collection, citations, conservative abstention and evaluated Gemini operator integration. Accept the recorded finite regression evidence and remaining generalization limits. Defer free-form buyer synthesis and its failed/pending acceptance work; do not claim it passed. Gemini remains selected for later guarded work. M7 stays unstarted and requires its own action/privacy approval plus the planned bot-protection readiness gate.

**Option B — retain the original free-form synthesis exit requirement.** M6 stays In progress until full model correctness/completeness, repeated evaluation, independent human review and buyer-data privacy/integration gates pass. No deadlines, extra API spending or paid fallback are implied. This requires additional work and may span free-tier quota windows.

Recommendation: Option A ships the concrete source-backed policy interface without exposing buyers to unaccepted model drafts. This is a proposed scope revision requiring explicit approval, not a claim that the original generation criteria were achieved.

User decision on 2026-11-07: **“Complete source-backed M6; defer synthesis (Recommended)”** in response to the explicit scope-review question. This accepts Option A and its finite evidence/limitations; it does not approve model drafts or declare generation quality passed.

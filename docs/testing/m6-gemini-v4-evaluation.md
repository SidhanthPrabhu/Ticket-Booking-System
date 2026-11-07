# M6 — V4 uncertain-payment refinement and prospective rubric review

Date: 2026-11-07. **Acceptance not passed; stopped on a false abstention; buyer generation disabled.**

## Outcome

All six seen regressions passed agent semantic and citation review with `ticketflow-grounded-v4-uncertain-workflow`. The prompt now distinguishes uncertain payment from definitive failure and includes the supplied existing-workflow/no-additional-attempt restrictions. Compensation, checkout-phone, ticket/hold units, strict expiry and historical null-phone behavior were retained.

The first broader run was stopped manually for frozen-rubric omissions. User subsequently explicitly approved **question-relevant qualifications** for future evaluations. A new fixture/report namespace preserved prior grades and restarted under that approved prospective rubric. It stopped automatically at case five: Gemini refused an answerable six-ticket-limit question despite retrieving the relevant rule. No model/prompt change or retry followed the failure.

| Phase | Executed | Result |
| --- | --- | --- |
| V4 regression | 6/6 seen cases | 6 structural and agent semantic PASS; new independent human review pending |
| Original V4 broader | 11/60 cases, 7 provider responses + 4 local boundaries | 11 direct question outcomes correct; two frozen-full-fact omissions marked NEEDS DISCUSSION; manual stop; historical criteria preserved |
| Approved question-relevant broader round 1 | 5/60 cases, 4 provider responses + 1 local boundary | 4 PASS; one false abstention on supported ticket limit; automatic stop |
| Complete broader rounds | 0/3 | Later rounds not executed |
| New reservations in this continuation | 17 | Six regressions, seven original broader and four approved-rubric calls |
| Lifetime ledger | 66 | Original first 49 entries preserved |
| HTTP failures / retries / paid fallback | 0 / 0 / absent | The final failure is answer consistency/false refusal, not a provider outage |

## Concrete false abstention

Question: “An account owns one confirmed ticket and one live hold containing five tickets for the same show. Can it acquire a seventh?”

The supplied `ticket-limit.r1.rule` establishes at most six tickets per buyer/performance, counting confirmed tickets plus allocated live holds. The appropriate answer is no: one confirmed plus five held reaches six. The approved-rubric run returned ABSTAIN and claimed that evidence was insufficient. This is a false refusal; no additional user data or missing policy was needed.

The original V4 broader run answered that exact question correctly. Both responses have the **same logged prompt hash and exact selected evidence**, and both returned modelVersion `gemini-3.5-flash-lite`. [Side-by-side evidence](m6-gemini-v4q/same-request-comparison.json) records the difference. This demonstrates observed answer variation; it does not independently establish immutable model weights, provider internals or the cause. Temperature zero and a stable model alias did not establish repeatability in these calls. No automatic retry was made to obtain a preferred answer.

## Rubric change and preserved history

The original broader fixture required a capped-duration answer also to restate no-extension, and a no-extension answer also to restate strict-before expiry. Responses directly answered the questions, but did not restate every adjacent fact. Manual review flagged both under the frozen full-fact rubric; do not label that original run fully passed. During review, the background structural runner reached eleven persisted cases before operator SIGTERM. All thirteen new reservations at that point had persisted responses; an audit established no unresolved in-flight request. Retained the raw in-progress report, annotated an explicit manual acceptance stop, and removed only its owned stale lock after audit.

The user reviewed [the concrete rubric proposal](m6-completeness-rubric-review.md) and explicitly selected “Require question-relevant qualifications (Recommended)”. This changes future grading only. No strict expiry, payment compensation, contact snapshot, six-ticket or booking-action rule changed. There is no retrospective conversion of old failed grades into a passed blind benchmark.

The approved-rubric fixture retains sixty broader questions: 23 supported and 37 negatives. Three duplicate supported cases were replaced with local missing-policy cases to fit the remaining budget. Four absent-policy questions can still reach the model with unrelated public evidence; 27 possible dispatches per round, at most 81 new calls over three rounds. Six already-passing regressions were carried with their source-report hash after verifying unchanged questions, exact extracts and regression criteria; **no second six-call regression run is claimed**. Reports explicitly identify this provenance.

The broader set consists of known-policy/partly inspected agent-authored cases. It is not an independent fresh holdout. Human approval of the grading principle is not human approval of every generated answer.

## Safety, configuration and evidence

Authorization is the user’s “yes continue”, plus the explicit prospective rubric selection. Existing user-attested unbilled Free Tier configuration remains the boundary; the API key cannot independently audit billing linkage. Same fixed endpoint/model, no private/general buyer input, no tools, paid fallback, uploads or external judge. Maximum 6,000 input bytes, 2,500 evidence bytes/five passages, 1,500 output/thought tokens, twenty-second timeout and 15.1-second dispatch spacing remain unchanged. Every eligible input passed local size checks before dispatch.

Original and approved-rubric runs share the **same** durable ledger and v4 96-call allowance, in addition to 100 UTC-day/500 lifetime limits. A separate report namespace does not reset a budget. No new call followed the false-abstention failure. The buyer AppModule/UI remains extractive and independent of the evaluation runner.

- [Original V4 summary](m6-gemini-v4/summary.json), [six regression outputs](m6-gemini-v4/regression-generation.json), [regression review](m6-gemini-v4/regression-review.json), [original broader outputs](m6-gemini-v4/balanced-round-1-generation.json), [original raw report at manual stop](m6-gemini-v4/balanced-at-operator-stop.json) and [manual review](m6-gemini-v4/balanced-review.json).
- [Approved-rubric summary](m6-gemini-v4q/summary.json), [partial round outputs](m6-gemini-v4q/balanced-round-1-generation.json), [agent review](m6-gemini-v4q/agent-review.json), [carried regression provenance](m6-gemini-v4q/carried-regression-report.json) and [final ledger](m6-gemini-v4q/request-ledger.json).
- Both directories retain frozen inputs/evaluated code. [Source manifest](m6-gemini-v4-source.sha256) and [evidence manifest](m6-gemini-v4-evidence.sha256) identify delivery. Previous evidence/manifests and human review remain unchanged.

All seventeen new responses have usage metadata: **15,405 input + 1,890 output + 0 thought = 17,295 reported tokens**. No monetary charge audit is possible through the key. Run durations include reservation spacing; no isolated inference-latency or production-capacity claim.

## Local validation and cleanup

App typecheck, strict standalone runner/preparation compilation, 26 mocked adapter tests and formatting passed. After the report-namespace/shared-budget addition, strict script compilation and formatting passed. The prompt/adapter did not change during that addition. No new full booking integration or Chromium run is claimed. Original buyer code remains byte-identical to its retained image-source manifest.

Both disposable PostgreSQL projects were removed; original demo volume remains. All request reservations are accounted for and no evaluation lock remains. Credentials were not printed or retained in source/evidence. No billing changes, spending feature, local model download, M7 action, staging, commit or push.

## Next decision

Keep buyer Q&A extractive and M6 in progress. The regressions demonstrate improvement, but the false abstention prevents acceptance even under the approved narrower rubric. Preserve this exact same-request inconsistency as evidence. Further work should compare candidates or investigate evidence relevance/abstention calibration under a fixed rubric, rather than repeatedly changing labels/prompts until seen examples pass. Any new candidate/provider needs a zero-spend/resource fit decision; no alternative model was installed or called here. Wider independent review and complete repeated evaluation remain outstanding.

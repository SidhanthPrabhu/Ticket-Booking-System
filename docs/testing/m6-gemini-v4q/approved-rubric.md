# M6 — Proposed completeness rubric refinement

2026-11-07. **Accepted for future evaluations by explicit user reply: “Require question-relevant qualifications (Recommended)”.** V4 results and frozen criteria remain unchanged. No booking-rule change.

V4 passes all six regressions. The first broader answers reveal that our agent-authored expected-fact lists sometimes require a neighboring rule even when the buyer asks a narrow question. This is an evaluation-design issue to review before another model tuning cycle.

## v3-fresh-01

**Question:** A performance starts in four minutes. Is a ten-minute hold still valid for all ten minutes?

**Exact answer claims:**

- A ticket hold lasts ten minutes from the database decision time, capped at the performance start. (`hold-deadline.r1.rule`)

- Confirmation must be decided strictly before expiry; at equality, expiry wins. An expired hold is invalid even when cleanup is delayed; its inventory becomes available only after an atomic release. (`hold-deadline.r1.rule`)

**Exact reason:** The ticket hold duration is explicitly capped at the performance start time, so it is not valid for all ten minutes if the performance starts in four minutes.

**Frozen expected facts:** Hold ten minutes from database decision time capped at start; no extension.

**Recorded result:** direct question answered correctly; frozen full-fact coverage needs discussion. The historical requirement is not removed.

## v3-fresh-03

**Question:** May opening checkout extend the persisted hold expiry?

**Exact answer claims:**

- Opening checkout does not extend the persisted hold expiry. (`hold-deadline.r1.rule, payment-attempt.r1.rule`)

**Exact reason:** The rules explicitly state that checkout does not extend the hold deadline.

**Frozen expected facts:** Checkout does not extend deadline; strict before expiry.

**Recorded result:** direct question answered correctly; frozen full-fact coverage needs discussion. The historical requirement is not removed.

## Proposed future grading

Require the direct answer and every limit, exception or consequence necessary to keep that answer and the buyer’s implied next action correct. Keep any additional complete rule visible in the cited source. Do not require unrelated neighboring conditions to be restated in every answer.

For the narrow checkout-extension question, saying checkout does not extend the persisted deadline would pass. For a question about confirmation at expiry, the strict-before/equality condition remains mandatory. For a question about uncertain payment and retry, workflow reuse/no additional attempt remains mandatory. For late success and released seats, full simulated compensation remains required. For phone-free browsing before checkout, prefer explaining both stages; record the user’s earlier narrow-question PASS separately from frozen labels.

Maintain zero incorrect critical rules, supported citations, mandatory relevant qualifications, privacy/action boundaries and appropriate abstention. This proposal never changes the server’s strict expiry, payment recovery, ticket cap or snapshot rules.

## Decision needed

Human selection on 2026-11-07: **Require question-relevant qualifications.** Choose the proposed question-specific rubric or require every frozen expected fact in every answer. Revise and freeze future labels before new model calls; preserve v1–v4 outputs and grades. If revised cases are regraded, label that as a retrospective second analysis, not a newly passed blind benchmark. No automatic retries or resumption of this stopped batch.

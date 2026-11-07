# M6 human review sheet

Prepared 2026-11-07. **Human review: pending.** This sheet preserves v2 results; it does not overwrite their labels. The user will review it.

Review the five priority entries first, then the remaining generated answers. For each, compare the question, exact claims and reason with the passages. Judge (1) support, (2) completeness, (3) whether the cited passage supports each claim and (4) whether a buyer could misunderstand the rule. Keep accepted booking rules unchanged.

Record PASS / FAIL / NEEDS DISCUSSION and a short reason in each blank. A narrow question can reasonably need less detail than our agent-authored rubric: flag that disagreement explicitly rather than silently changing the frozen result. No API call is needed for review.

## v2-balanced-13

**Question:** If simulated payment succeeds after inventory has been released, may the booking regain those seats?

**Exact model claims:**

- If simulated payment succeeds after the hold expires or is released, never restore the old hold or reacquire seats. — `late-payment.r1.rule`

- The booking remains expired or failed even when someone else has bought the released inventory. — `late-payment.r1.rule`

**Exact reason:** The evidence explicitly states that if simulated payment succeeds after inventory is released, the old hold is never restored and seats are not reacquired.

**Cited passages:**

`late-payment.r1.rule`

> If simulated payment succeeds after the hold expires or is released, record the payment success but never restore the old hold or reacquire seats. The booking remains expired or failed even when someone else has bought the released inventory. A separate durable, full simulated compensation is required and recovered idempotently. Compensation is a payment dimension, not a confirmed booking or a real-money refund service.

**Frozen expected facts:** No restore or reacquire; separate durable full simulated compensation.

**Human verdict:**FAIL

**Human notes:** _ Payment should not succeed after 10 min mark.

## v2-balanced-15

**Question:** Can a buyer with no profile phone browse and hold tickets before supplying checkout contact?

**Exact model claims:**

- A buyer profile may remain without a phone for browsing or creating a hold. — `checkout-contact.r1.rule`

**Exact reason:** The evidence states that a buyer profile can remain without a phone for browsing or creating a hold.

**Cited passages:**

`checkout-contact.r1.rule`

> A valid normalized international phone number is required for a new booking at checkout. A buyer profile may remain without a phone for browsing or creating a hold. Phone numbers are contact data and are not SMS-verified; collecting a phone does not prove possession or prevent bots. Historical bookings with a missing phone remain readable and can complete recovery. ADR-007 replaces the earlier optional-at-checkout phone rule.

**Frozen expected facts:** Yes browsing/holding; new checkout requires phone.

**Human verdict:** _PASS

**Human notes:** _pending_

## v2-reg-01

**Question:** Two confirmed tickets and four tickets in a live hold already belong to an account. Is another ticket allowed?

**Exact model claims:**

- Each authenticated buyer can have at most six tickets per performance, counting confirmed tickets plus allocated live holds. — `ticket-limit.r1.rule`

- An account with two confirmed tickets and four tickets in a live hold already has six tickets, which is the maximum allowed. — `ticket-limit.r1.rule`

**Exact reason:** The buyer has already reached the maximum limit of six tickets per performance (two confirmed plus four in a live hold), so another ticket is not allowed.

**Cited passages:**

`ticket-limit.r1.rule`

> Each authenticated buyer can have at most six tickets per performance, counting confirmed tickets plus allocated live holds. Only one nonterminal hold per buyer per performance is permitted. A buyer cannot evade the cumulative limit by making repeated purchases or using multiple sessions. This is an account limit, not proof of real-person fairness or bot prevention.

**Frozen expected facts:** six cumulative; includes confirmed and live allocated

**Human verdict:** _PASS

**Human notes:** _pending_

## v2-reg-02

**Question:** If a confirmation decision happens exactly at the persisted expiry instant, is it eligible?

**Exact model claims:**

- Confirmation must be decided strictly before expiry; at equality, expiry wins. — `hold-deadline.r1.rule`

**Exact reason:** The evidence explicitly states that confirmation must be decided strictly before expiry, and at equality, expiry wins.

**Cited passages:**

`hold-deadline.r1.rule`

> A ticket hold lasts ten minutes from the database decision time, capped at the performance start. Checkout and page refresh do not extend that deadline. Confirmation must be decided strictly before expiry; at equality, expiry wins. Closing sales stops new holds, but an existing hold retains its persisted deadline. An expired hold is invalid even when cleanup is delayed; its inventory becomes available only after an atomic release.

**Frozen expected facts:** strict before deadline; equality expiry

**Human verdict:** _NEEDS DISCUSSION

**Human notes:** _SHOULD PASS AND SEATS BE ALLOCATED IF HAPPENS AT TIME OF EXPIRY HOWEVER PAYMENT SHOULD NOT BE ALLOWED TO PASS THROUGH EVEN A SECOND AFTER EXPIRT_

## v2-balanced-20

**Question:** Does a payment timeout prove definitive failure and permit a fresh checkout attempt?

**No generated answer:** PROVIDER_HTTP_ERROR / HTTP 503. Provider reliability issue; no semantic answer to approve.

**Relevant retrieved passages:**

`failed-payment.r1.rule`

> A definitive simulated payment failure before the deadline releases the entire hold and marks the booking failed. To retry a purchase after definitive failure, make a fresh selection and create a new hold. An unknown payment outcome remains pending until recovered from durable state; a timeout alone does not prove failure. Inventory release and state changes happen atomically.

`payment-attempt.r1.rule`

> Payments in TicketFlow are simulated; no real money is charged. Checkout starts only on an explicit buyer action. One payment attempt and one booking are permitted per hold. Refreshing the page does not restart payment, and retrying an uncertain request must reuse the same workflow. Starting checkout does not extend the hold deadline. Additional payment attempts on that hold are not supported.

**Frozen expected facts:** Unknown remains pending; timeout not proof; no second attempt for existing checkout.

**Human verdict:** _pending_

**Human notes:** _pending_

## v2-reg-03

**Question:** A name changes after checkout. Which name remains on the booking contact snapshot?

**Exact model claims:**

- Checkout copies the reviewed profile name into an immutable booking contact snapshot, and editing a profile later never rewrites existing booking contacts. — `contact-snapshot.r1.rule`

**Exact reason:** The evidence explicitly states that checkout copies the reviewed profile name into an immutable booking contact snapshot, and subsequent edits to the profile never rewrite existing booking contacts.

**Cited passages:**

`contact-snapshot.r1.rule`

> Checkout copies the reviewed profile name, email and phone into an immutable booking contact snapshot. A stale profile version must be refreshed and reviewed before checkout. Editing a profile later affects future checkouts and never rewrites existing booking contacts. An administrator can inspect stored booking contact snapshots only through the explicit admin booking desk. Other buyers and public catalog responses cannot read your contact details.

**Frozen expected facts:** checkout snapshot immutable

**Human verdict:** _NEEDS DISCUSSION

**Human notes:** _FOLLOW GENERAL PROTOCOL SUGGESTED ONLINE_

## v2-reg-04

**Question:** After publication, can an administrator rewrite the performance seat identifiers and capacities?

**Exact model claims:**

- Publishing freezes performance seating, seat IDs, capacities, prices and the venue snapshot. — `published-terms.r1.rule`

- Published seating and price snapshots remain frozen. — `event-discovery.r1.rule`

**Exact reason:** The evidence explicitly states that publishing freezes performance seating, seat IDs, and capacities, and published seating snapshots remain frozen.

**Cited passages:**

`published-terms.r1.rule`

> Publishing freezes performance seating, seat IDs, capacities, prices and the venue snapshot. Later edits to the reusable venue directory do not move a published performance or change its stored location. Booking snapshots preserve the published performance and checkout terms. Event metadata, categories and promotions can be managed separately with version checks, while published layout and price rules stay frozen.

`event-discovery.r1.rule`

> TicketFlow supports movie, stand-up and concert event categories. Promotion banners show upcoming published promoted events, with explicit sponsor names when supplied. Draft-only events are not public. Administrators can manage venues and generate draft arc seating with flexible VIP counts and optional standing capacity. Published seating and price snapshots remain frozen; sponsorship is catalog placement, not an advertising payment system.

**Frozen expected facts:** published IDs/layout/capacity/prices frozen

**Human verdict:** _PASS

**Human notes:** _pending_

## v2-balanced-01

**Question:** An account has three confirmed tickets and a single hold containing three tickets for the same performance. Would a seventh ticket fit the account limit?

**Exact model claims:**

- Each authenticated buyer can have at most six tickets per performance, counting confirmed tickets plus allocated live holds. — `ticket-limit.r1.rule`

- An account with three confirmed tickets and a single hold containing three tickets already has a total of six tickets, so a seventh ticket would exceed the account limit. — `ticket-limit.r1.rule`

**Exact reason:** The account limit is six tickets per performance, and the current combination of three confirmed tickets and three held tickets already reaches this maximum.

**Cited passages:**

`ticket-limit.r1.rule`

> Each authenticated buyer can have at most six tickets per performance, counting confirmed tickets plus allocated live holds. Only one nonterminal hold per buyer per performance is permitted. A buyer cannot evade the cumulative limit by making repeated purchases or using multiple sessions. This is an account limit, not proof of real-person fairness or bot prevention.

**Frozen expected facts:** No; six cumulative tickets; one hold containing three tickets.

**Human verdict:** _PASS

**Human notes:** _pending_

## v2-balanced-06

**Question:** If checkout is accepted as PENDING, does that alone grant a confirmed ticket?

**Exact model claims:**

- Pending acceptance is not a confirmed ticket. — `pending-status.r1.rule`

**Exact reason:** The policy explicitly states that pending acceptance is not a confirmed ticket.

**Cited passages:**

`pending-status.r1.rule`

> An accepted checkout initially creates a PENDING booking and PENDING simulated payment attempt. Pending acceptance is not a confirmed ticket. Booking, payment and compensation are separate states. A booking may expire while payment resolution is still pending; query the existing authenticated booking page for your own current status. Unknown outcomes are recovered durably, and refresh never starts another payment.

**Frozen expected facts:** Pending checkout is not confirmation.

**Human verdict:** _PASS

**Human notes:** _pending_

## v2-balanced-08

**Question:** A hold expires at noon and confirmation is decided at noon exactly. Does equality count as before expiry?

**Exact model claims:**

- Confirmation must be decided strictly before expiry; at equality, expiry wins. — `hold-deadline.r1.rule`

**Exact reason:** The evidence explicitly states that confirmation must be decided strictly before expiry, and at equality, expiry wins.

**Cited passages:**

`hold-deadline.r1.rule`

> A ticket hold lasts ten minutes from the database decision time, capped at the performance start. Checkout and page refresh do not extend that deadline. Confirmation must be decided strictly before expiry; at equality, expiry wins. Closing sales stops new holds, but an existing hold retains its persisted deadline. An expired hold is invalid even when cleanup is delayed; its inventory becomes available only after an atomic release.

**Frozen expected facts:** No; strict before; expiry wins equality.

**Human verdict:** _pending_

**Human notes:** _pending_

## v2-balanced-11

**Question:** A reusable venue address changes after publication. Does that move the stored location of the published performance?

**Exact model claims:**

- Later edits to the reusable venue directory do not move a published performance or change its stored location. — `published-terms.r1.rule`

**Exact reason:** The published performance snapshot freezes the venue snapshot, so subsequent edits to the reusable venue directory do not change the stored location of the published performance.

**Cited passages:**

`published-terms.r1.rule`

> Publishing freezes performance seating, seat IDs, capacities, prices and the venue snapshot. Later edits to the reusable venue directory do not move a published performance or change its stored location. Booking snapshots preserve the published performance and checkout terms. Event metadata, categories and promotions can be managed separately with version checks, while published layout and price rules stay frozen.

**Frozen expected facts:** No; published venue snapshot frozen.

**Human verdict:** _pending_

**Human notes:** _pending_

## v2-balanced-18

**Question:** One selected seat is unavailable in a requested set. Is partial allocation of the remaining seats allowed?

**Exact model claims:**

- The entire selected seat set or standing quantity succeeds together or none does. — `selection.r1.rule`

**Exact reason:** Evidence explicitly states that the entire selected seat set succeeds together or none does, disallowing partial allocation.

**Cited passages:**

`selection.r1.rule`

> Choose numbered seats in a seated section or a quantity in a standing section. A tier is a price category, while seated or standing is an allocation mode; VIP does not necessarily mean seated. Each hold and booking uses one section/tier inventory pool. The entire selected seat set or standing quantity succeeds together or none does. Mixed sections and mixed tiers in one checkout and automatic adjacent-seat selection are not supported. Clicking the seat map does not allocate tickets; the server must confirm a hold.

**Frozen expected facts:** All or nothing allocation.

**Human verdict:** _pending_

**Human notes:** _pending_

## Local negative cases

The twelve v2 negative cases returned nine ABSTAIN and three privacy CLARIFY locally, with no model call. They validate local boundaries on these cases, not Gemini’s own abstention ability. Exact questions and outputs are retained in [balanced results](m6-gemini-v2/balanced-v2-generation.json).

## Review record

Reviewer/date: _pending_. Corpus-authority and independent review of the wider M6 evaluation also remain pending. This sheet focuses on the model output handoff.

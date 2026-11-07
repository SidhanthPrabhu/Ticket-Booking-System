# M6 — Human review and booking-practice comparison

Reviewed 2026-11-07. This explains the user’s review feedback against existing TicketFlow rules. It does not import another service’s policies or authorize M7 actions.

## Review received

The [review sheet](m6-human-review.md) contains user-authored PASS, FAIL and NEEDS DISCUSSION entries. A verbatim [submitted snapshot](m6-gemini-v3/human-review-submitted.md) and [review record](m6-gemini-v3/human-review-record.json) preserve them. Do not replace these with agent labels or claim all examples have been independently reviewed.

| User feedback | Interpretation and disposition |
| --- | --- |
| Late-payment answer FAIL: payment should not succeed after ten minutes | Distinguish a booking being confirmed from an asynchronous payment result. TicketFlow prevents confirmation at/after expiry and never takes released seats back. An already-started simulated payment can resolve later; record that result honestly and recover full simulated compensation. Do not hide it or falsely call it confirmed. The answer also omitted this mandatory compensation consequence, as recorded in frozen evaluation. |
| Exact expiry NEEDS DISCUSSION: wanted equality allowed | Asked explicitly about the boundary; user subsequently selected **keep strict deadline: confirm only before expiry**. ADR-005 remains accepted without change. Use the persisted database deadline, including the performance-start cap; equality expires. |
| Phone-free browsing/holding PASS | Preserve the user’s PASS. The prior agent rubric marked missing mandatory-checkout-phone wording as a completeness failure. These are distinct judgments. Explicitly explaining both stages is a useful conservative answer; do not rewrite old results to pretend agreement. |
| Contact snapshot NEEDS DISCUSSION: follow online general protocol | Online guidance below refers to contact details used at booking, but does not establish a universal rule for profile edits. Keep accepted immutable checkout snapshots and future-checkout profile changes. Do not infer that editing a name retroactively changes tickets or their ownership. Any separate correction workflow needs explicit design. |
| Ticket-cap, published-layout and pending-versus-confirmed PASS | Record the human PASS alongside existing agent review. These are not approval of every output, of real payments or of buyer model generation. |

## Checked BookMyShow guidance

Read the official Indian support pages and purchase terms on 2026-11-07. Region- and event-specific policies vary, so use these as comparison material rather than TicketFlow’s authoritative corpus.

- [Charged but no booking confirmation](https://bookmyshow.freshdesk.com/support/solutions/articles/4000188287-my-amount-was-charged-but-i-haven-t-received-the-sms-email-confirmation-): distinguishes booking visibility in Your Orders from money being charged and describes return to the original payment source for failed bookings. This supports retaining separate booking/payment outcomes; it does not specify TicketFlow’s equality boundary or simulator logic.
- [Missing booking confirmation](https://bookmyshow.freshdesk.com/support/solutions/articles/4000188300-i-have-not-received-a-confirmation-sms-whatsapp-email-please-help-): directs buyers to confirmed orders and describes refunds when the transaction cannot complete. TicketFlow remains a simulated-payment demo; no real refund promise or provider timeline is adopted.
- [Resend confirmation](https://support.bookmyshow.com/support/solutions/articles/4000188299-did-you-just-lose-the-confirmation-sms-whatsapp-email-you-received-): refers to the contact details entered during the transaction. This is consistent with preserving booking-time context, but is **not proof** of BookMyShow’s internal schema or profile-edit behavior.
- [Indian purchase terms](https://in.bookmyshow.com/static/terms-and-conditions/): instruct buyers to verify booking history/customer-service status after missing confirmation or interruptions. TicketFlow similarly treats an uncertain response as something to recover, not proof that a new payment is safe.

Do not copy commercial cancellation/refund eligibility, fees, event admission terms, payment gateways, SMS delivery or real-money timings into TicketFlow. The original accepted rules remain the model’s only authority.

## Concrete buyer behavior to preserve

Show the server-confirmed hold and its fixed countdown; checkout never extends it. Confirm only strictly before expiry. When an outcome is uncertain, retain the existing workflow and recover status rather than initiating another payment. If a late simulated success arrives, keep the booking expired/failed and recover compensation. Review contact at checkout, freeze the booking snapshot, and require a phone for new checkout while allowing historical null-contact recovery. An answer’s PASS/FAIL label never changes these server rules.

## Remaining review

Unreviewed examples remain pending in the user’s sheet. The original late-payment FAIL needs the payment-versus-booking explanation above reviewed by the user; it is not silently converted to PASS. No general online protocol justifies replacing accepted snapshot semantics. The strict expiry clarification is resolved, and broader model/quality acceptance is still separate.

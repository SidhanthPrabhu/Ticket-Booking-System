# M7 dedicated Turnstile widget acceptance

2026-11-22. The user made a dedicated site and secret key available in ignored local configuration and requested the isolated live run. The browser stack used `localhost:3100` for TicketFlow and `127.0.0.1:3100` for the widget, a disposable PostgreSQL database, and seeded fictional buyers. The cached image matched the workspace's application, contract and migration sources. Only sanitized outcome counts are retained here.

## Unattended Chromium attempt

Chromium signed in, searched for two standing tickets at a ₹1,500 total, and confirmed the exact offer. Reviewing it created no hold. The server returned `403 VERIFICATION_REQUIRED` on confirmation, with inventory and payment state untouched. Cloudflare resources loaded, but the browser did not receive a token in the 25-second unattended wait. The attempt ended with zero holds, bookings, payment attempts, consumed approvals, proofs, or token reservations. No Siteverify exchange was dispatched in this attempt.

## Headed Chromium attempt

The same gated flow opened in a visible window. It reported Turnstile error `600010` and returned no token in the 105-second wait. No Siteverify exchange was dispatched and all six counters stayed at zero. Cloudflare documents that Playwright browsers are unsupported for real challenges and categorizes the `600*` family as generic challenge failure. [Supported browsers](https://developers.cloudflare.com/cloudflare-challenges/reference/supported-browsers/) · [Client-side error codes](https://developers.cloudflare.com/turnstile/troubleshooting/client-side-errors/error-codes/)

## Regular Chrome attempt

A fictional buyer signed in using regular Chrome in a private window and completed the real widget. Siteverify returned HTTP 200 and TicketFlow accepted the proof. The reservation screen showed an active hold for two standing tickets at ₹1,500 total. PostgreSQL contained one hold, one consumed approval, one consumed proof and one provider-token reservation, with zero bookings and payments.

The temporary loopback observer replayed the same request without a proof. It returned the original hold with its original deadline and no additional writes. A new offer required verification. An invalid exchange returned `403 VERIFICATION_INVALID` without granting a proof, and a repeated exchange returned `403`. Final counts were one hold, zero bookings, zero payments, one consumed approval, one consumed proof and two provider-token reservations. Closing inventory and history reconciliation found zero violations. The observer and disposable stack were removed.

The isolated live acceptance passed. Hosted proxy and shared-network traffic checks, production thresholds and monitoring, and keyboard and screen-reader testing of the real widget remain open.

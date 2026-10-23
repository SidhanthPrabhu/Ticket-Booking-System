# ADR-001: Booking MVP before the buyer concierge

Date: 2026-10-23. Status: Accepted. Decision: D-01.

## Context and options

TicketFlow should demonstrate application concurrency and useful buyer AI. Options were a booking-first release or an initial release also requiring the concierge. Building both together broadens the initial correctness and evaluation work.

## Decision and evidence

Deliver event browsing, buyer/admin access, atomic holds, simulated checkout, persisted booking status, expiry/recovery, and basic UI first. Validate correctness, then performance/scaling, then buyer RAG and agent workflows. Forecasting remains optional. Use a local Docker Compose demo; revisit cloud hosting later.

The user replied **“Approve all”** to the eight-item checklist on 2026-10-23. See the [approval record](../decisions.md#approval-history) and [scope](../scope.md).

## Consequences and revisit trigger

The manual flow must be independently usable. AI remains planned later work with separate permissions and evaluation design. Real payments and refund execution are outside the initial scope. Revisit release scope when delivery constraints or validated user needs change. D-04 lifecycle details and D-05 agent permissions remain open. No implementation or validation result is claimed.

Supersedes: none. Superseded by: none.

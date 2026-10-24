# ADR-007 — Event discovery, event studio and required booking phone

Date: 2026-10-24. Status: Accepted by explicit user request; implementation verification tracked separately.

## Context

The user found it unintuitive that choosing an event/reserving tickets placed the next step below the fold. They requested a design improvement, working Explore actions, promoted/sponsored banners, mandatory booking phone, operator access to event bookings and buyer details, arc seating with flexible VIP counts, movie/stand-up/concert categories and additional venue management.

## Decision

- Open native modal dialogs for event/performance/seat selection and then contact/checkout. Preserve the existing hold URL/refresh recovery and uncertain-request retry semantics. Native dialog modality, focus restoration, Escape dismissal, visible close controls and internal map scrolling serve keyboard/mobile use.
- Categorize events as MOVIE, STAND_UP or CONCERT. Existing music/unknown categories migrate to CONCERT; movie/comedy aliases map to their corresponding categories. Event metadata is editable with a version precondition.
- Store promotion flag, optional sponsor name, priority and version on events. Show up to six upcoming published promoted events above discovery, ordered by priority; sponsor labels remain explicit. This is catalog placement, not an advertising payment system.
- Require a valid normalized phone at new checkout under the buyer lock. The profile may remain incomplete for browsing/holds; the checkout form saves reviewed contact data before submitting its current profile version. A database INSERT trigger also rejects null booking phone. Historical null contacts remain readable and can complete recovery/status transitions. Numbers are not SMS-verified; mandatory input alone is not bot prevention. No SMS provider or spending is introduced.
- Provide an ADMIN-only booking desk scoped by event and optionally performance/status/search, with pagination, stored contact snapshots, ticket allocation details and simulated totals. Buyer endpoints retain owner-only permissions. Do not expose contact data in public discovery/availability or general operations summaries.
- Add venue creation/editing with address, city, country, timezone and venue type; use versioned updates. Existing published venue snapshots remain frozen.
- Generate draft seating in arcs from total numbered seats, VIP count and seats per row, plus optional standing capacity. The studio supports up to 1,000 numbered seats within the existing map/payload bounds and adjustable prices. Published layouts/IDs/capacities remain frozen; legacy straight rows receive a presentation-only curve without rewriting inventory. Arbitrary geometry editing remains deferred.

## Consequences

The project still has 20 business tables. A new forward migration extends events/venues, adds promotion/booking-desk indexes and the booking-phone insert trigger. ADR-006's optional-at-checkout phone choice and the initial deferred basic venue editor are superseded in this scope. Fixed hold deadlines, one-pool selection, six-ticket cumulative limits, simulated payment/compensation and snapshot ownership rules remain accepted. M3's controlled race/crash matrix remains a separate next milestone.

## Evidence

See [event studio verification](../testing/event-studio.md), the [progress tracker](../implementation-plan.md), [hurdles](../hurdles.md) and [learning guides](../learning-guides.md).

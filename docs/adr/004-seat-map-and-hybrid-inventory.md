# ADR-004: Seat map, tier distinctions, and quantities

Date: 2026-10-23. Decision: D-02, revising UI scope under D-01.

Status: Accepted. Seat-map requirement was accepted first; hybrid selection boundaries and the revised schema were approved with the M1 checklist on 2026-10-23 (ADR-005/ADR-006).

## Context and evidence

After approving the initial checklist, the user requested a seat map like ticket-booking apps, with distinguishable tiers such as VIP and standing and selectable quantities. This replaces the general-admission-only boundary in ADR-002. The technology stack remains accepted.

## Requirement and proposed implementation

Show a map, tier names/prices, and selection/availability states. Support quantities appropriate to each section. Recommend numbered-seat selection for seated sections and a quantity picker for standing sections. Tier is a pricing category, while seated/standing is an allocation mode; VIP need not always be seated.

Use a simple seeded layout initially. Recommend one tier/section per atomic hold and defer cross-section/mixed-tier carts until separately reviewed. M1 now specifies the request boundary, seat-count UX, schema, performance-seat uniqueness and lock protocol. The user accepted the revised design through the eight-item M1 checklist; see ADR-005 and ADR-006.

## Consequences and evidence required

Add seat identities/coordinates, section metadata, per-performance allocation ownership, and hold items. Test overlapping seat sets, full rollback on a conflict, confirmation/expiry races on seats, and standing capacity. Polling or pushed availability is advisory; server confirmation establishes a hold. A venue-map editor is outside the initial recommendation.

Revisit layout complexity, cross-tier carts, adjacency/auto-selection, and update transport when requirements or evidence justify them. No implementation or concurrency evidence is claimed.

Supersedes: [ADR-002](002-inventory-model.md). Superseded by: none.

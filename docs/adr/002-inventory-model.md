# ADR-002: General-admission ticket tiers

Date: 2026-10-23. Status: Superseded by ADR-004. Decision: D-02.

## Context and options

General admission exposes quantity contention with a smaller UI/domain surface. Assigned seating adds individual seat ownership, selection, and potentially multi-row allocation. Both are viable models, but only one is needed initially.

## Decision and evidence

Use general-admission ticket tiers. Each hold requests a quantity from one tier and either allocates all requested tickets or none. Assigned seating is deferred.

The user replied **“Approve all”** to the eight-item checklist on 2026-10-23. See the [approval record](../decisions.md#approval-history) and [scope](../scope.md).

## Consequences and revisit trigger

The first UI offers tiers and quantities rather than seat maps. A hot tier may create contention; quantify it before changing the model. Detailed schema, counter transitions, locking/time semantics, and reconciliation cases require M1 design and later real-database tests. Revisit when assigned seating becomes a chosen requirement or measurements justify an allocation redesign.

Supersedes: none. Superseded by: [ADR-004](004-seat-map-and-hybrid-inventory.md), following the user’s 2026-10-23 seat-map request. No concurrency result is claimed.

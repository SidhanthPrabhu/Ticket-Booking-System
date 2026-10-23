# ADR-006: User contact and complete relational schema

Date: 2026-10-23. Status: Accepted.

## Context

The initial M1 table listed key fields rather than a full schema. The user identified missing contact information and requested every field/relation be reviewed. The resulting [complete schema](../database-schema.md) specifies all 20 tables, field types/nullability, membership references, constraint intent, snapshots and diagnostic metadata.

## Decision and acceptance evidence

Use required user full_name/normalized email, optional unverified nonunique phone_e164, account status, versioned profile edits and seeded email/password access initially. Preserve checkout contact and performance/price snapshots in bookings. Use reusable venues, mode-aware composite FKs, nullable resolved payment-event references for unknown claims, separate event-conflict evidence and typed audit targets.

The user replied **“approve all”** to the revised eight-item M1 checklist on 2026-10-23, explicitly accepting the complete schema and contact/profile fields along with the inventory and lifecycle rules. See [approval record](../decisions.md#m1-approval--2026-10-23), [checked checklist](../m1-review.md), and [ADR-005](005-hold-payment-lifecycle.md).

## Consequences and validation

Phone contact does not establish verified identity or add OTP/SMS/login/delivery features. Profile edits leave existing booking snapshots unchanged. Composite constraints enforce record membership; cross-row totals and allocation/lifecycle consistency still require locked transactions and reconciliation evidence.

M1 is complete as a design milestone. DDL, application behavior and the planned runtime tests remain unimplemented/unexecuted. Revisit through a new recorded decision if public signup/notifications, mixed-tier checkout, real payments or materially different data/retention requirements are chosen.

Supersedes: the abbreviated field summary as the schema source; the earlier journal entries remain history. Superseded by: none.

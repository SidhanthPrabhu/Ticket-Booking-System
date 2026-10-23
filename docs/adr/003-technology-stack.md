# ADR-003: TypeScript modular monolith and PostgreSQL

Date: 2026-10-23. Status: Accepted. Decision: D-03.

## Context and options

The handoff proposed Next.js/NestJS/PostgreSQL with Prisma as a persistence candidate, and Spring Boot/Java and React/Vite as alternatives. The project benefits from clear SQL transaction ownership and a manageable initial deployment.

## Decision and evidence

Use Next.js + TypeScript for the UI and NestJS + TypeScript as a modular monolith for the backend. Run expiry/recovery through a worker sharing booking domain logic. PostgreSQL is the durable authority; access it through pg with parameterized SQL and versioned migrations rather than Prisma initially. Start with a local Docker Compose demo.

The user replied **“Approve all”** to the eight-item checklist on 2026-10-23. See the [approval record](../decisions.md#approval-history) and [architecture](../architecture.md).

## Consequences and revisit trigger

Shared TypeScript reduces language switching. Direct SQL exposes transaction boundaries but requires explicit mappings, query maintenance, and migration discipline. Centralized domain logic avoids a second booking implementation in the UI or worker. Proposed supporting tools and exact dependency versions require compatibility checks when used; this approval does not establish runtime/test evidence.

Revisit persistence tooling if maintenance outweighs its learning value; revisit service boundaries only for demonstrated isolation or scaling needs. Redis, brokers, cloud topology, and detailed locking/lifecycle design are not selected by this ADR.

Supersedes: none. Superseded by: none.

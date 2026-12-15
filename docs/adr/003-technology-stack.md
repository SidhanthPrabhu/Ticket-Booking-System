# ADR-003: TypeScript Modular Monolith and PostgreSQL

- **Status:** Accepted
- **Decision:** Build the frontend with Next.js App Router, the backend and recovery worker as a NestJS modular monolith in one npm-workspaces repository, and persist all authoritative state in PostgreSQL 18 using `node-postgres` (`pg`) with parameterized SQL and forward-only `node-pg-migrate` migrations.
- **Rationale:** Direct SQL makes transaction boundaries, row-lock ordering (`FOR UPDATE` / `FOR NO KEY UPDATE`), and `clock_timestamp()` checks explicit and reviewable without ORM abstraction overhead. Sharing booking and recovery services between the API and worker eliminates duplicate state-transition logic.
- **Consequences:** Schema changes and query mapping are maintained explicitly in SQL and TypeScript, verified by integration tests against real PostgreSQL and [`db/scripts/reconcile.ts`](../../db/scripts/reconcile.ts).

# TicketFlow

A ticket booking project focused on transactional correctness, concurrency, recovery, and measured scaling, with a later buyer-facing RAG and booking concierge.

**Status:** M1 accepted and complete. **M2 complete:** 27 PostgreSQL integration tests, three client regression tests and five Chromium flows passed; production image, formatting and reconciliation verified. The complete 20-table schema, seeded identity/profile, buyer/admin API and UI, hybrid inventory, idempotency, simulated checkout, expiry/inbox/compensation worker and reconciliation are present. See [M2 evidence](docs/testing/m2-booking-slice.md) and the [progress tracker](docs/implementation-plan.md).

## Run locally

Use Docker Compose v2. A host Node installation is optional. From this directory in a Linux/WSL shell:

```bash
docker run --rm --user "$(id -u):$(id -g)" -v "$PWD:/app" -w /app node:24-bookworm-slim node scripts/init-env.mjs
docker compose up --build -d
```

Open [TicketFlow](http://localhost:3000). The first command creates a private, ignored `.env` with random local passwords and preserves an existing file. Alternatively, fill the placeholders in `.env.example` and save it as `.env`.

Seeded accounts: `buyer@example.test`, `buyer2@example.test`, and `admin@example.test`. Read `SEED_BUYER_PASSWORD` / `SEED_ADMIN_PASSWORD` in your **local** `.env` to sign in. No working passwords belong in Git. Seeds preserve existing accounts, passwords, bookings and published terms; changing seed variables does not reset existing accounts.

Compose runs PostgreSQL, ordered migration/seed jobs, the Nest API, the shared-code worker and Next.js. Only the web port is bound to loopback. All browser API calls use the same origin. Use the documented `localhost` origin; if you change it, update `APP_ORIGIN` as well.

Choose an event → select a tier and numbered seats or standing quantity → **Reserve tickets** → review contact details → **Confirm contact & simulate payment**. The booking page shows persisted booking, payment and compensation states independently. Refresh never restarts payment. Profile edits affect future checkouts; existing contact snapshots stay unchanged. Admins can create events, add seeded-layout performances, edit draft labels, publish versioned drafts and inspect recovery counts. The API supports complete draft configuration replacement; a layout editor is deferred.

## Verify

Install local tooling into the ignored workspace dependency directory, then run tests against a separate disposable database:

```bash
docker compose -f compose.tools.yaml run --rm tools npm ci
docker compose -f compose.test.yaml run --rm checks
docker compose -f compose.tools.yaml run --rm tools npm run typecheck
docker compose -f compose.tools.yaml run --rm tools npm run format:check
```

The test database is named `ticketflow_test`, uses tmpfs, and is guarded against accidentally targeting the demo database. Stop it with `docker compose -f compose.test.yaml down`. Tests never truncate the demo database.

With the local demo running, execute Chromium tests (Linux/WSL Docker host networking):

```bash
docker run --rm --network host --user "$(id -u):$(id -g)" --env-file .env -v "$PWD:/app" -w /app mcr.microsoft.com/playwright:v1.64.1-noble npm run test:browser
```

Browser tests create a fresh fictional event/performance per run, so the accepted cumulative buyer limit still applies and reruns remain independent. They retain fictional demo bookings; screenshots and reports stay ignored. For isolated browser runs, use a disposable project/volume with a distinct web port and matching origin. `BROWSER_BASE_URL` controls the browser target.

Reconcile the running demo with `docker compose run --rm --no-deps api npm run db:reconcile`. It uses a single read-only REPEATABLE READ snapshot and reports discrepancies without repairing inventory. Inspect process state with `docker compose ps` and sanitized logs with `docker compose logs api worker web`. `docker compose down` stops the demo and preserves its named database volume.

## Development and limits

Node 24, npm workspaces and exact dependencies are pinned in the lockfile. `npm run dev:api`, `npm run dev:web`, and `npm run worker` support development. For host processes set `DATABASE_URL` to a reachable PostgreSQL instance and `API_INTERNAL_URL=http://localhost:3001`; Compose uses the internal `db`/`api` service names. Migration command: `npm run db:migrate`. The initial history migration is intentionally irreversible; add forward migrations rather than dropping booking history.

The local simulator accepts trusted **server configuration** `SIMULATOR_SCENARIO=success`, `failure`, or `late_success`. Restart API/worker after changing environment configuration; already committed outcomes retain their original outcome/due time. Late success is scheduled after the hold's unchanged deadline. No real money, cancellation/refunds, public signup, OTP/SMS, Redis, cloud resources or AI subsystem is included. M3 still owns the full controlled concurrency/crash/lock-boundary matrix; M4/M5 own measured scaling. No throughput or latency target is claimed.

## Design and history

- [Original project handoff](TicketFlow_Project_Handoff_Updated.md)
- [Approved MVP scope](docs/scope.md)
- [Approved architecture](docs/architecture.md)
- [M1 accepted review](docs/m1-review.md)
- [Complete database schema: all 20 relations](docs/database-schema.md)
- [Domain/state protocol](docs/domain-and-state-machines.md)
- [API contract](docs/api-contract.md)
- [Identity design](docs/security-and-identity.md)
- [Decision register](docs/decisions.md)
- [Implementation plan and progress](docs/implementation-plan.md)
- [Hurdles log](docs/hurdles.md)
- [Repository contents and local-only files](docs/repository-policy.md)
- [Journal](docs/journal/2026-10-23.md)

The handoff is historical context; the accepted decision register and schema govern implementation. All eight revised M1 choices remain accepted.

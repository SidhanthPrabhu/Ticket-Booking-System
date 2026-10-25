# TicketFlow

A ticket booking project focused on transactional correctness, concurrency, recovery, and measured scaling, with a later buyer-facing RAG and booking concierge.

**Status:** **M5 complete:** 45 load trials/296,966 responses with zero system errors, 12 shared-limiter bursts and three Redis-absent recovery trials; 111 regressions and nine Chromium flows passed; [protocol and executed evidence](docs/testing/m5-multi-instance-and-redis.md). **M4 complete:** reproducible single-instance baseline with 18 load runs, three repeated recovery trials, raw results and clean per-run inventory/history reconciliation. 116,532 measured load responses had zero system errors/timeouts; pending checkout acceptance is reported separately from confirmation. [M4 evidence](docs/testing/m4-performance-baseline.md). **M3 complete:** 71 controlled PostgreSQL concurrency/recovery cases passed twice, 108 full regressions and nine Chromium flows passed; production build, typecheck, formatting and inventory/history reconciliation verified. [M3 evidence](docs/testing/m3-concurrency-and-recovery.md). M1 accepted and complete. **M2 complete:** 27 PostgreSQL integration tests, three client regression tests and five Chromium flows passed; production image, formatting and reconciliation verified. The complete 20-table schema, seeded identity/profile, buyer/admin API and UI, hybrid inventory, idempotency, simulated checkout, expiry/inbox/compensation worker and reconciliation are present. See [M2 evidence](docs/testing/m2-booking-slice.md) and the [progress tracker](docs/implementation-plan.md).

**Product update:** Focused booking popups, category discovery, promotional banners, required booking contact phone, configurable arc layouts, venue management and an admin booking desk are implemented and verified with 37 regression cases and eight Chromium flows. Rebuild with the commands below to apply the additive migration; existing data is preserved.

## Run locally

Use Docker Compose v2. A host Node installation is optional. From this directory in a Linux/WSL shell:

```bash
docker run --rm --user "$(id -u):$(id -g)" -v "$PWD:/app" -w /app node:24-bookworm-slim node scripts/init-env.mjs
docker compose up --build -d
```

Open [TicketFlow](http://localhost:3000). The first command creates a private, ignored `.env` with random local passwords and preserves an existing file. Alternatively, fill the placeholders in `.env.example` and save it as `.env`.

Seeded accounts: `buyer@example.test`, `buyer2@example.test`, and `admin@example.test`. Read `SEED_BUYER_PASSWORD` / `SEED_ADMIN_PASSWORD` in your **local** `.env` to sign in. No working passwords belong in Git. Seeds preserve existing accounts, passwords, bookings and published terms; changing seed variables does not reset existing accounts.

Compose runs PostgreSQL, ordered migration/seed jobs, the Nest API, the shared-code worker and Next.js. Only the web port is bound to loopback. All browser API calls use the same origin. Use the documented `localhost` origin; if you change it, update `APP_ORIGIN` as well.

Choose an event or **Explore the show** → seating opens in a popup → select a tier and numbered seats or standing quantity → **Reserve tickets** opens contact/checkout → enter a valid international phone number → **Confirm contact & simulate payment**. The booking page shows persisted booking, payment and compensation states independently. Refresh never restarts payment. Profile edits affect future checkouts; existing contact snapshots stay unchanged. Admins can use **Manage events → Event studio / Booking desk / Venues / Operations**. Create movies, stand-up shows and concerts; promote upcoming published events (with an optional visible sponsor name); create/edit venues; preview arc layouts with flexible VIP, standard and standing capacity; publish drafts; and inspect event bookings, buyer contact snapshots and ticket details. Published seating/prices and venue snapshots remain frozen. Phone is required for new checkout but is not SMS-verified and does not by itself prevent bots. See [the product revision](docs/adr/007-event-studio-and-booking-contact.md) and [extension verification](docs/testing/event-studio.md).

## Verify

Install local tooling into the ignored workspace dependency directory, then run tests against a separate disposable database:

```bash
docker compose -f compose.tools.yaml run --rm tools npm ci
docker compose -f compose.test.yaml run --rm checks
docker compose -f compose.tools.yaml run --rm tools npm run typecheck
docker compose -f compose.tools.yaml run --rm tools npm run format:check
```

M3 is included in `npm test`; its actors run independent API/worker-capable processes, deterministic PostgreSQL lock barriers and isolated fault hooks. See [the failure matrix](docs/testing/concurrency-and-failure-matrix.md) for executed scope and limits. To run only M3, append `npm test -- --runTestsByPath tests/concurrency.integration.test.ts` after `run --rm checks` (run migrations first on a fresh database).

The test database is named `ticketflow_test`, uses tmpfs, and is guarded against accidentally targeting the demo database. Stop it with `docker compose -f compose.test.yaml down`. Tests never truncate the demo database.

Dependency checks: `docker compose -f compose.tools.yaml run --rm tools npm audit`. The 2026-10-24 maintenance update fixes the reported Zod/Multer advisories and records version-specific approvals for four reviewed dependency install scripts. Rerun `npm ci` after updating the source/lockfile, and use `docker compose up --build -d` to rebuild the website. Transitive `glob` deprecation notices from test/migration tooling can still appear; funding and npm-update notices are informational. Avoid `npm audit fix --force`, which can change the accepted framework versions. See [the dependency maintenance evidence](docs/testing/2026-10-24-dependency-security.md) and [learning resources](docs/learning-guides.md#dependency-maintenance).

With the local demo running, execute Chromium tests (Linux/WSL Docker host networking):

```bash
docker run --rm --network host --user "$(id -u):$(id -g)" --env-file .env -v "$PWD:/app" -w /app mcr.microsoft.com/playwright:v1.64.1-noble npm run test:browser
```

The nine browser tests create a fresh fictional event/performance per run, so the accepted cumulative buyer limit still applies and reruns remain independent. They retain fictional demo bookings; screenshots and reports stay ignored. For fully isolated production-image/browser runs with reconciliation after every flow, use `docker compose -f compose.m3-browser.yaml up --build -d db migrate seed api worker web`, then `docker compose -f compose.m3-browser.yaml run --rm browser`. It uses tmpfs, web port 3100, a loopback-only database port 5543 and a separate image; remove it with `docker compose -f compose.m3-browser.yaml down`. `BROWSER_BASE_URL` controls the browser target.

Reconcile the running demo with `docker compose run --rm --no-deps api npm run db:reconcile`. It uses a single read-only REPEATABLE READ snapshot and reports discrepancies without repairing inventory. Inspect process state with `docker compose ps` and sanitized logs with `docker compose logs api worker web`. `docker compose down` stops the demo and preserves its named database volume.

## Reproduce the single-instance baseline

```bash
bash scripts/perf/run-m4.sh
python3 scripts/perf/summarize-m4.py
docker compose -f compose.m4.yaml down -v
```

The runner uses a separate guarded disposable database and volume, one API and one worker. See [M4 evidence](docs/testing/m4-performance-baseline.md) for exact warmup/mix/repetitions, resource observation, source/image hashes, raw results, observed defects and generator limits. Run the optional resource observer in another terminal before starting. Its raw collection can be retained under `docs/testing/m4/raw`; the summarizer validates per-run data without requiring that optional observer file. M5 runs separately with `compose.m5.yaml`; see its linked protocol and evidence.

## Development and limits

Node 24, npm workspaces and exact dependencies are pinned in the lockfile. `npm run dev:api`, `npm run dev:web`, and `npm run worker` support development. For host processes set `DATABASE_URL` to a reachable PostgreSQL instance and `API_INTERNAL_URL=http://localhost:3001`; Compose uses the internal `db`/`api` service names. Migration command: `npm run db:migrate`. The initial history migration is intentionally irreversible; add forward migrations rather than dropping booking history.

The local simulator accepts trusted **server configuration** `SIMULATOR_SCENARIO=success`, `failure`, or `late_success`. Restart API/worker after changing environment configuration; already committed outcomes retain their original outcome/due time. Late success is scheduled after the hold's unchanged deadline. No real money, cancellation/refunds, public signup, OTP/SMS, cloud resources or AI subsystem is included. Redis experiments are opt-in and isolated from the demo. M3 supplies the [controlled concurrency/crash/lock-boundary evidence](docs/testing/m3-concurrency-and-recovery.md); [M4 records the single-instance measurements](docs/testing/m4-performance-baseline.md); M5 evaluation is complete. Redis stays out of the default demo; catalog caching showed no adoption benefit and shared limiting remains a disabled experiment, not product policy. No throughput or latency target is claimed.

## Design and history

- [Milestone learning guides — articles, online guides and YouTube lectures](docs/learning-guides.md)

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

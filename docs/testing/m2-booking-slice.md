# M2 booking slice evidence

Date: 2026-10-23. Status: M2 complete — implemented and verified.

## Implemented boundary

The accepted Next.js/NestJS/pg stack is implemented as npm workspaces. Two SQL migrations define the 20 business tables plus the migration runner's metadata table. The follow-up migration applies the accepted nonblank convention to required text fields without rewriting the already executed schema migration.

Identity uses seeded Argon2id accounts (64 MiB, time cost 3, parallelism 1), random opaque sessions whose hashes are stored in PostgreSQL, pre-login signed bootstrap CSRF and session-bound CSRF/Origin validation. Profile updates normalize optional international phone numbers with libphonenumber-js/max, check expected versions and reject email/role/status fields.

Catalog/admin APIs expose explicit catalog DTOs, atomic full draft configurations, optimistic version checks, publication snapshots and immutable published terms. Buyer UI includes labeled native seat buttons with keyboard activation/pressed state, tier/price legend, standing quantity selector, explicit reserve/checkout actions, contact review and database-aligned countdown. Booking pages survive refresh and show payment/compensation separately. Unknown POST results retain the same request/key in sessionStorage for an explicit retry; status polling backs off on errors.

Booking mutations use one pg client per transaction, scoped idempotency rows, buyer → pool → hold → sorted seats → attempt/booking locks, and a database wall-clock decision after business locks. A targeted overdue-hold cleanup is a separate complete transaction before a replacement allocation, avoiding acquiring two pool locks out of order. Holds cap at performance start; checkout never extends them. Existing checkout attempts are reused. Deterministic domain errors commit replayable responses and required expiry cleanup; unexpected database errors roll back provisional idempotency rows and all allocation/payment writes.

The separate worker uses the same booking service for expiry and finalization. Durable simulator outcomes feed an inbox with duplicate/conflict/unknown-reference handling. Late success never reacquires inventory and creates a durable full simulated compensation. Independent bounded scans process expiry, due delivery, inbox and compensation work. An operator route exposes sanitized backlog counts/ages. Reconciliation reports pool, seat, item, snapshot-term, attempt/outcome/booking, compensation and idempotency inconsistencies in a consistent read-only snapshot.

## Executed results

- PostgreSQL 18 migrations: full 20-table migration and required-string follow-up applied successfully.
- Production build: shared contracts, API/worker and Next.js production build passed, including a clean Docker `npm ci` build.
- TypeScript: passed for API/worker/contracts and web.
- Initial integration run: 11 passed / 11 failed because checkout's item-copy query had inconsistent PostgreSQL parameter inference (`42P08`). Failed transactions reconciled cleanly. Explicit bigint casts fixed the root cause; isolated seated flow passed, then 22/22 and 25/25 integration cases passed.
- Browser initial runs: mobile layout, standing checkout and admin create/edit/publish passed. Three selector issues were corrected (decorative arrow, state-dependent seat names, multiple ticket headings). The seated flow reached confirmation before its final heading assertion needed correction. Screenshot review found long-title clipping; catalog card layout was corrected. The corrected rebuilt image passed all four original flows; the closing run also passed the added same-page logout/login regression (5/5).

- Closing Jest run: **30/30 passed** in two suites — **27 real-PostgreSQL integration cases** plus **3 client regression cases**. Every PostgreSQL case reconciled cleanly. Client cases cover key retention through unknown/auth outcomes, CSRF renewal after logout, and exact paise display/entry; mocked client behavior is not database/transport fault evidence.
- Closing Chromium run on the final Compose image: **5/5 passed** — keyboard selected seat → explicit checkout → worker confirmation → booking refresh; standing quantity checkout; admin create/edit/publish; narrow viewport; and logout/login on the same page. Browser contexts use fictional accounts and per-run catalog fixtures.
- Closing production image build and type checks: **passed**. Closing source/configuration formatter check: **passed**. Final demo SQL query: **20 business tables**, both migrations applied. Read-only reconciliation: **consistent=true, violations=[]**.
- Final review resolved H-008: keep unknown-operation keys through auth/CSRF errors and renew the cached CSRF token after rejection/logout. Stale selections have an explicit reset, and displayed INR prices preserve paise.

The [SHA-256 source/configuration manifest](m2-source.sha256) records the exact executable/test/config snapshot used in the closing runs, excluding generated files and secrets. These files remain uncommitted workspace changes; the manifest supplements the Git HEAD rather than implying a new commit.

## Commands executed

```bash
docker compose -f compose.test.yaml run --rm checks
docker compose -f compose.tools.yaml run --rm tools npm run typecheck
docker compose -f compose.tools.yaml run --rm tools npm run format:check
docker compose build api
docker compose up -d --no-build
docker run --rm --network host --user 1000:1000 --env-file .env -v /home/sidhanth/project:/app -w /app mcr.microsoft.com/playwright:v1.64.1-noble npm run test:browser
docker compose run --rm --no-deps api npm run db:reconcile
```

The first command runs migrations before Jest. The Docker build runs contracts/API compilation and the Next production build/type check. npm ci was executed from the lockfile during the clean image build. Browser screenshots were inspected locally and remain in ignored artifacts/. Private .env values and session cookies were not promoted into evidence.

## Environment and reproduction

Host: Linux/WSL, Docker Engine 29.3.1. Database: PostgreSQL 18.6 (Debian 18.6-1.pgdg12+2). Node container: 24.22.1 (bookworm-slim). Framework/database/library versions are fixed in package-lock.json; initially resolved Next 16.4.2, React 19.3.1, Nest 11.2.8, pg 8.23.1, TypeScript 5.9.3, libphonenumber-js 1.13.15, Argon2 0.45.1, Jest 30.5.2 and Playwright 1.64.1. This is functional evidence, not a hardware-disclosed performance baseline. The underlying Git HEAD was `713246a`; implementation/docs are uncommitted workspace changes. No commit or push was requested.

Commands and setup are in [README](../../README.md). `compose.test.yaml` gives tests a separate `ticketflow_test` database on tmpfs. Integration setup refuses another database name, preserves seeded user hashes between cases, and resets only the disposable test database. Every case ends with the consistent-snapshot reconciliation assertion. Expiry fixtures deliberately change deadlines using direct SQL only in that isolated test database; they are not evidence of equality-after-lock-wait or crash races. On-time simulator tests call the internal normalized inbox service; one restart test also exercises actual due-outcome discovery via worker tick. Browser tests use separate Chromium contexts and the running Compose stack including the actual worker process.

## Scope of the evidence

Initial runtime evidence covers ownership, request validation, idempotency and replay, both inventory modes, profile contacts/snapshots, failure/expiry/late success, unknown/conflicting payment events, draft versions/publication, selected actual relational constraints and restart recovery. It does not complete the 45-scenario matrix. In particular, no synchronized independent-process seat/standing race, exact lock-wait/equality boundary, injected process kill, commit-response-loss transport test or exhaustive deadlock/timeout experiment has been run. Those remain M3. The matrix records completed subsets separately from still-planned cases. No overselling, availability SLO or scaling guarantee is inferred beyond the exercised cases.

Closing cleanup: stopped/removed the disposable test database and its network. The demo API/database are healthy; worker/web remain running with only localhost:3000 exposed. Final post-browser reconciliation returned consistent=true with zero violations. Documentation links/fences/whitespace, 44 source/configuration hashes and all 45 matrix row IDs were verified.

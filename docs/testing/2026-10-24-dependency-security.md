# Dependency maintenance — 2026-10-24

Post-M2 maintenance prompted by the user's successful `npm ci` output reporting three high-severity findings. M2 stays complete; M3's controlled concurrency/crash matrix remains unstarted.

## Findings and changes

The reproduced audit listed Zod directly and Multer through `@nestjs/platform-express`; the Nest package inherited the Multer finding. Three affected package entries corresponded to two advisories:

- [Zod oversized constrained collections, GHSA-mrhx-c7xc-m3w5](https://github.com/advisories/GHSA-mrhx-c7xc-m3w5): affected versions below 4.6.6. Updated the direct dependency from 3.25.76 to exactly 4.6.7. Adapted UUID issue handling from `invalid_string`/`validation` to `invalid_format`/`format`, preserving HTTP 400 for malformed resource identifiers and 422 for invalid request fields. Added a 1,000-element seat-selection case below the HTTP body limit to the atomic-rejection integration scenario.
- [Multer asynchronous fileFilter teardown, GHSA-q7qp-rjg7-q26m](https://github.com/advisories/GHSA-q7qp-rjg7-q26m): patched in 2.5.0. NestJS 11.2.8 pins Multer 2.4.0, so a root override scoped to `@nestjs/platform-express` selects exactly 2.5.0. No upload endpoints were found in TicketFlow; the dependency is patched regardless. The automatic audit suggestion offered a NestJS downgrade, so no forced audit fix was applied.

Regenerated the lockfile, preserving the accepted NestJS/Next.js/PostgreSQL stack and all booking decisions. Inspected the install entrypoints/manifests for `@parcel/watcher@2.6.0`, `argon2@0.45.1`, `esbuild@0.28.2` and `unrs-resolver@1.12.2`; recorded exact-version `allowScripts` entries with npm's targeted approval command. This inspection is not an exhaustive supply-chain audit. Future version changes require fresh review rather than a blanket script approval.

The remaining deprecated `glob@11.1.0` and `glob@10.5.0` paths are `node-pg-migrate → glob` and `ts-jest → @jest/transform → babel-plugin-istanbul → test-exclude → glob`. They are development/migration tooling notices and are absent from this run's audit findings. No cross-major glob override was introduced. Funding and npm major-update notices are informational; npm was not upgraded globally.

## Executed verification

- Docker Node 24.22.1 / npm 11.19.1: clean `npm ci` installed 473 packages and audited 477, with **zero vulnerabilities** and no pending install-script warning. The two documented glob deprecation notices remain.
- Separate `npm audit --json`: empty vulnerability map, every severity count zero, exit 0. `npm ls zod multer`: Zod 4.6.7 and overridden Multer 2.5.0 under Nest platform 11.2.8. `npm install-scripts ls`: no packages with unreviewed install scripts.
- API/web typecheck and formatting: passed. PostgreSQL 18 integration/client suite: **30/30 passed** (27 database, 3 client), including reconciliation after database cases and the added oversized-list rejection. The disposable test services were removed afterward.
- `docker compose build api`: clean dependency installation, shared contracts/API compilation and Next.js production build passed; `ticketflow:local` packaged successfully.
- Started the rebuilt local Compose demo. Chromium: **5/5 passed** in 46.3 seconds, covering seated checkout/refresh, standing checkout, admin draft publication, narrow-screen map and same-page logout/login. Browser fixtures retain fictional demo records as documented in README. API/database healthy; API, worker and web running with only web port 3000 bound to loopback.
- Post-browser demo reconciliation: `consistent: true`, `violations: []`. Final Markdown check: 25 files, no missing local targets or unbalanced fences; `git diff --check` passed. No commit/push was performed.

## Reproduction

```bash
docker compose -f compose.tools.yaml run --rm tools npm ci
docker compose -f compose.tools.yaml run --rm tools npm audit --json
docker compose -f compose.tools.yaml run --rm tools npm ls zod multer
docker compose -f compose.tools.yaml run --rm tools npm install-scripts ls
docker compose -f compose.tools.yaml run --rm tools npm run typecheck
docker compose -f compose.test.yaml run --rm checks
docker compose -f compose.tools.yaml run --rm tools npm run format:check
docker compose build api
```

Use the README's demo/browser/reconciliation commands for the packaged application. Audits report known advisories at execution time; new advisories can change the result without a source change. The historical [M2 source hash manifest](m2-source.sha256) remains an immutable record of the 2026-10-23 run and is not a hash claim for these changed sources. [H-009](../hurdles.md#h-009-dependency-install-reported-three-high-severity-findings) and the [learning guide](../learning-guides.md#dependency-maintenance) explain the maintenance lesson.

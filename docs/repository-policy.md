# Repository contents and local-only files

Updated: 2026-11-07. Applies to the current TicketFlow repository. Earlier dated inventory notes below are historical.

## Keep the current project files

| Path | Decision and reason |
| --- | --- |
| `.gitignore` | Commit exclusion rules so each checkout follows the same defaults |
| `README.md` | Commit the current status, setup entry point and documentation links |
| `TicketFlow_Project_Handoff_Updated.md` | Keep the original handoff at its current path as historical context; current decisions live in docs. Do not duplicate or rewrite it to pretend old proposals were already accepted |
| `docs/` | Commit scope, architecture, schema, API, identity, decisions/ADRs, M1 checklist, plan, hurdles, test matrix and journal |
| Superseded ADRs and dated journal entries | Keep them; their status/history explains why decisions changed. Use the decision register and current schema for present behavior |
| Root `AGENTS.md`, if added | Commit intentionally shared repository instructions; root mounted `.agents/` is local runtime configuration and excluded separately |

No current project Markdown needs deletion or relocation. Earlier journal statements are dated history; their later approval entries explain the current state. M1 and M2 are complete; source/tests/migrations and the runtime evidence report are retained below.

## Commit the M2 implementation and later additions

- Application source, tests, deterministic/sanitized fixtures, seeded venue layouts and necessary UI assets.
- `package.json`, the npm workspace lockfile `package-lock.json`, TypeScript/lint/test configuration and shared API contracts. Do not mix package managers without an explicit tooling change.
- SQL migrations and seed scripts in `db/`; preserve migration order and history. Use fictional demo contact data; source seed credentials from local configuration rather than real user credentials.
- Dockerfiles, Compose configuration, health checks, run scripts, and deployment/CI configuration when that work is chosen.
- Sanitized `.env.example` or `.env.<name>.example` templates with placeholders and documented variables. Never place working credentials in templates.
- Small reviewed benchmark/test evidence under `docs/benchmarks/` or `docs/testing/`: commands, environment metadata, sanitized JSON/CSV results and interpretations. Keep the exact workload/revision needed to reproduce a claim.

## Keep these local

| Content | Ignore-rule examples | Why |
| --- | --- | --- |
| Installed dependencies/caches | `node_modules/`, `.npm/`, `.pnpm-store/` | Recreate using the committed manifest and lockfile |
| Compiled/generated files | `.next/`, `dist/`, `build/`, `out/`, `next-env.d.ts`, `*.tsbuildinfo` | Recreate from source; Next generates its environment type file during setup/build |
| Environment values and credentials | `.env`, `.env.*` except templates, root `.aws/`, `.secrets/`, private-key file extensions | Machine/account-specific values do not belong in repository history |
| Mounted assistant configuration | Root `.codex/`, `.agents/` | This workspace's local runtime metadata, not the application; share intentional instructions through `AGENTS.md` |
| Database state/backups | `.local-data/`, `.docker-data/`, `postgres-data/`, `redis-data/`, dumps and Redis persistence files | Recreate from migrations/seeds; these files may contain user/contact/session data |
| Disposable runs and reports | `artifacts/`, root `tmp/`/`temp/`, logs, coverage, browser-test reports | Keep raw output local; promote only reviewed, useful, sanitized evidence to docs |
| OS/personal editor files | `.DS_Store`, `.idea/`, swap files, `.vscode/*.local.json` | Unrelated machine-specific settings |

Prefer named Docker volumes; if bind-mounting local state, use one of the documented ignored paths. Ignore rules deliberately do **not** blanket-exclude Markdown, SQL, JSON, CSV, lockfiles, Docker/Compose, `.github/`, or all editor configuration. Migrations, fixtures, approved configuration and evidence must remain reviewable.

## Before a commit

Inspect `git status --short` and the staged diff. Verify generated files/secrets are absent while intended source/docs/lockfiles/migrations are included. `.gitignore` does not remove already tracked files from history or prove that allowed files are free of secrets; review what is actually staged. GitHub repository maintenance here does not itself change remote settings or publish a commit.

At this update, the original handoff is the only previously tracked project file; README/docs and the new policy/ignore file are local changes ready to commit. At that pre-M2 housekeeping point, application code, manifest and lockfile did not exist; M2 has since added them. No files were deleted, no tracked files were removed from the index, and no commit/push was performed in this housekeeping step.

## M2 inventory update — 2026-10-23

Retain apps/, packages/, db/, tests/, scripts/, package manifests/lockfile, TypeScript/Jest/Playwright/formatter configuration, Dockerfile/Compose files and sanitized .env.example alongside the original docs. M2 verification belongs in docs/testing/m2-booking-slice.md. The private generated .env, node_modules, compiled output, browser screenshots/reports and database volume remain local/ignored. git status confirms no generated files or environment values are included. The original handoff is still the only tracked file because no staging/commit/push was requested; all intended new source/docs remain visible as untracked changes.

## M4 reviewed evidence — 2026-10-24

Retain the sanitized compressed raw baseline/recovery requests, SQL/wait/plan/transition/resource observations and useful execution logs under `docs/testing/m4/`, together with reviewed JSON, source/evidence manifests and the report. The initial smoke failure and delayed recovery attempt remain alongside qualified runs. These modest compressed files are the raw basis of measured claims, not database dumps or user/session data. Local working logs remain ignored under `artifacts/m4/`. No staging/commit/push is implied by retention.


## M6 GitHub handoff — 2026-11-07

Root `AGENTS.md` now carries the durable project instructions. README links to it, the current implementation plan and decision register; task-specific bot requirements stay in `docs/bot-protection-plan.md`. Retain the completed M6 source, additive migration, policy collection, tests, synthetic fixtures and reviewed evidence. Free-form Gemini buyer synthesis remains deferred; do not describe it as shipped or accepted.

The four closing logs `build.log`, `regression.log`, `browser-cleanup.log` and `test-cleanup.log` under `docs/testing/m6-close/` are explicitly allowlisted because the closing evidence manifest references their reviewed bytes. Other logs/artifacts remain ignored. Five exact-path `.gitattributes` whitespace exceptions preserve raw log/reconciliation bytes; source whitespace checks remain enabled and no historical evidence is normalized. Historical manifests remain unchanged; subsequent documentation/packaging changes receive separate handoff checks rather than rewriting milestone history.

Private `.env` and the runtime evaluation ledger under `artifacts/m6-gemini/` stay local. The sanitized retained ledger snapshots under `docs/testing/` document prior reservations; a fresh clone must not create an empty ledger to evade earlier counts. Read the evaluation setup and preserve/recover the authorized operator ledger before any future calls. Normal source-backed Q&A does not need a Gemini key.

Before publication, inspect the actual staged tree, verify no working credential appears (including compressed evidence), confirm every retained evidence-manifest path is in Git, check relative documentation links/file sizes and run `git diff --cached --check`. Full application verification at M6 close remains 177 tests and 13 browser flows; instructions/ignore/handoff changes do not claim a new runtime test run.

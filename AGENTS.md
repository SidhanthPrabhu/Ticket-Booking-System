# TicketFlow repository instructions

These instructions apply throughout the repository. Follow the user's current instructions and record explicit changes to accepted scope/decisions. Keep milestone status in `docs/implementation-plan.md`, not in this file.

## Start substantive work

- Inspect Git status/history and local/remote branch state before edits. Preserve existing tracked, untracked and ignored work; do not assume commits have been pushed.
- Read `README.md`, `docs/implementation-plan.md`, `docs/decisions.md`, `docs/learning-guides.md` and the task-specific plan. Consult relevant accepted ADRs, API/schema/domain/identity/architecture documents, hurdles and journal before changing behavior.
- Distinguish accepted decisions, proposals, executed evidence and deferred work. Do not start a subsequent milestone just because its planning document exists.
- Make routine reversible implementation choices within the authorized scope. Ask only for missing information or a real change of scope/permission; do not repeatedly request approvals already given.

## Booking and architecture invariants

- Preserve accepted ADRs, especially ADR-004–007 and their recorded later clarifications. Do not change business rules to make a test or model answer pass.
- PostgreSQL is authoritative for inventory, deadlines, bookings, payment/compensation and published policy state. Redis experiments stay off by default unless explicitly authorized otherwise.
- Retain atomic selection, account/performance limits, strict database-time expiry, ownership/CSRF checks, one payment attempt per hold, immutable booking snapshots and idempotent recovery. Model output never grants authorization.
- Keep booking, payment and compensation outcomes distinct. Verification, page refresh and model calls must not extend hold deadlines or restart payments.
- Protect existing workflows and internal recovery when optional features fail. Implement new bot/security controls against the reviewed task plan; a successful challenge never replaces authorization or booking invariants.

## Data, credentials and spending

- Preserve demo data and named Docker volumes. Use guarded disposable databases for tests, race/failure scenarios and migration verification. Never truncate/reset demo data or remove its volume.
- Zero spending: no billing enablement, paid service/fallback, hardware purchase or model-weight training without explicit authorization. Use the selected provider and approved data boundary; local-model downloads are not an assumed fallback.
- Keep real keys/passwords/session tokens in ignored local configuration, never source, templates, browser bundles, commands/URLs, reports or chat. Use fictional/sanitized fixtures and keep secrets server-side.
- Operator model evaluations use only the approved public/synthetic inputs. Preserve durable request reservations, including failures. Honor recorded call/token/time limits; never reset a ledger or automatically retry/resume a failed batch to obtain a passing answer.
- Buyer-facing model activation, new external data sharing and model tools require their own applicable quality/privacy/permission gates. Provider selection alone is not evidence that those gates passed.

## Implementation and verification

- Follow the existing TypeScript/npm-workspace, Next.js/NestJS/PostgreSQL architecture. Read `package.json` and the relevant Compose files for commands; Docker tooling is available when host Node is absent.
- Keep changes scoped. Add meaningful tests for behavior/security changes; run affected checks and the milestone-required integration/browser/reconciliation checks. Do not substitute mocked provider tests for live model evidence.
- Validate direct API behavior as well as the UI. Exercise concurrency, idempotent retries, expiry, authorization, outages and normal-user usability where applicable.
- Retain raw failures and distinguish fresh holdouts from inspected regression replays, individual model results from pipeline/fallback results, and agent review from independent human review.
- Historical evidence manifests identify historical bytes. Do not overwrite them to pretend changed code/docs were the original measured snapshot. Add a new manifest/report or a clearly labeled archival mapping.
- Before closing a milestone, update its progress, decisions/ADRs as needed, evidence/limitations, hurdles, journal and learning guide. Mark Done only when the applicable approved exit scope is met; record explicit scope revisions rather than silently weakening criteria.

## Learning resources

- Maintain a milestone-based learning list in `docs/learning-guides.md`; read it and the implementation plan at milestone start and review/update it before milestone completion.
- Use checked primary documentation, articles, online guides or YouTube lectures; no books or book chapters.
- Include concept, resource title/link, format, focus, and relevant TicketFlow code/design or a small checkpoint. Keep the reading order manageable.
- Distinguish completed project coverage from future preparation. Do not infer that the user read/watched a resource or mastered a concept. Learning resources do not reopen accepted project decisions.

## Git and handoff

- Follow `docs/repository-policy.md`. Include intended source, lockfile, migrations, templates and reviewed evidence; exclude secrets, installed dependencies, generated builds, database state and disposable artifacts.
- Check the actual staged diff, ignore rules, evidence references and credentials before a commit. Never force-add a secret to bypass an ignore rule.
- Commit, push, deploy or modify remote settings only when authorized for that action. A request to prepare changes does not override an earlier explicit restriction on committing; clarify only that outstanding boundary when needed.
- Report what changed, actual checks/results, remaining limitations and whether anything was committed/pushed. Do not publish a misleading milestone or model-quality claim.

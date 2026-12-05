# TicketFlow hurdles log

Created: 2026-10-23. Updated: 2026-10-25.

Track actual design and implementation problems, including evidence, attempted approaches, resolution, and lessons. Label design findings clearly; a documented correction is not a runtime test result. Use the decision register for pending choices and the handoff's risk register for hypothetical risks.

## Index

The findings below were encountered during M1 design/review and repository setup. M2 implementation and its initial runtime verification are complete. Runtime findings and their verification are recorded below; the original M1 findings remain design-level history.

| ID | First observed | Milestone | Hurdle | Status | Resolution / evidence |
| --- | --- | --- | --- | --- | --- |
| H-001 | 2026-10-23 | M1 | Abbreviated schema omitted profile/contact and operational fields | Resolved — design | [Complete schema](database-schema.md), [ADR-006](adr/006-profile-and-complete-schema.md) |
| H-002 | 2026-10-23 | M1 | Unknown payment references could not fit a mandatory attempt FK | Resolved — design | Nullable resolved reference plus retained claimed reference; schema §16 |
| H-003 | 2026-10-23 | M1 | Polymorphic audit target lacked a real FK | Resolved — design | Typed target FKs and exactly-one-target checks; schema §20 |
| H-004 | 2026-10-23 | Repository setup | No shared ignore rules or repository content policy | Resolved | Ignore behavior checked against 51 excluded and 45 retained sample/current paths |
| H-005 | 2026-10-23 | M2 | Linux Node absent from PATH; Docker socket access restricted | Resolved — runtime | Authorized Docker access; Node 24.22.1 and PostgreSQL 18 run in local containers |
| H-006 | 2026-10-23 | M2 | Checkout SQL parameter type conflict while copying booking items | Resolved — runtime | Explicit bigint casts; closing 27 PostgreSQL tests pass after the fix |
| H-007 | 2026-10-23 | M2 | Long event titles clipped in desktop catalog cards | Resolved — browser verified | Rebuilt four-flow Chromium run passed; screenshot confirms wrapping |
| H-008 | 2026-10-23 | M2 review | Client auth/CSRF handling could lose an uncertain request key or retain a revoked-session token | Resolved — client and browser verified | Preserve keys on auth/CSRF errors; refresh CSRF after rejection/logout; targeted client and browser regression cases |
| H-009 | 2026-10-24 | Post-M2 maintenance | Dependency install reported three high-severity findings and unreviewed install scripts | Resolved — audit, build and regression verified | Patched Zod/Multer, version-pinned script approvals; clean install/audit, typecheck, 30 Jest and 5 Chromium cases passed; [evidence](testing/2026-10-24-dependency-security.md) |
| H-010 | 2026-10-24 | Post-M2 UX | Event/reservation next steps were below the fold | Resolved — browser verified | Native dialogs, hold restoration, focused navigation; all eight Chromium flows passed |
| H-011 | 2026-10-24 | Contact policy revision | Mandatory phone must retain historical booking recovery | Regression verified | Buyer-lock check plus INSERT-only enforcement; historical null snapshots retained |
| H-012 | 2026-10-24 | Admin booking desk | Millisecond cursor conversion could skip microsecond-distinct rows | Regression verified | Preserve database timestamp precision in booking cursor; two rows within one millisecond both returned |
| H-013 | 2026-10-24 | M3 harness | Switching signed-in users reused session CSRF for bootstrap login | Resolved — targeted verification | Explicit logout before switching; 15 affected targeted cases pass; [M3 log](testing/m3-concurrency-and-recovery.md) |
| H-014 | 2026-10-24 | M3 regression | Fixed sleep did not establish database sales closure; generated Next types rejected test env assignment | Verified in subsequent runs | Database-clock predicate replaces elapsed-time assumption; explicit test environment update avoids readonly typing |
| H-015 | 2026-10-24 | M3 reconciliation | Timestamp/UUID order is not a durable transition sequence | Resolved — full/repeat/browser verified | Validate the complete stored state path; regression forces tied/reversed timestamps and reverse UUID order |
| H-016 | 2026-10-24 | M4 reconciliation | Correlated history checks exceeded three-second timeout | Resolved — regression, browser and 18 load runs verified | Aggregate/join counts; same-dataset before/after plans retained |
| H-017 | 2026-10-24 | M4 orchestration | Worker start unnecessarily reran and waited on completed migration dependency | Resolved — three repeat trials verified | Dependency-free load/restart commands and bounded lifecycle operations; earlier trials retained |
| H-018 | 2026-10-25 | M5 | Async interceptor returned a body where Nest required an Observable | Resolved — initial failure retained; final 111 regressions/9 Chromium pass | [M5 report](testing/m5-multi-instance-and-redis.md) |
| H-019 | 2026-10-25 | M5 | Concurrent FK key-share → buyer row-lock upgrades; exhausted pool misclassified as 500 | Resolved — controlled before/after, complete matrix and bursts repeated | Compatible non-key buyer locks; retryable dependency classification |
| H-020 | 2026-10-25 | M5 | 429 could discard a key after a prior lost response | Resolved — client regression/final package verified | Preserve original pending key on RATE_LIMITED |
| H-021 | 2026-10-25 | M6 planning | Historical/superseded design text is unsafe as an undifferentiated policy corpus | Implemented — version/import/retrieval guards verified; broader review pending | [D-05 authority/versioning design](m6-d05-review.md#proposal-2--authority-collection-and-versions) |
| H-022 | 2026-10-25 | M6 | Docker/WSL memory is too tight for the approved 4B model plus app/context | Model execution deferred by user | 3.5 GiB total/12 CPUs, no NVIDIA runtime; user chose retrieval now/model evaluation pending |
| H-023 | 2026-10-25 | M6 retrieval | Nullable historical flag and overbroad instruction filter produced incorrect metadata/false refusals | Corrected — PostgreSQL regressions/replay verified | [Initial failures, preserved sources and corrected checks](testing/m6-policy-retrieval.md) |
| H-024 | 2026-10-25 | M6 Gemini setup | API-key/model access cannot establish billing linkage or quota | Boundary documented — user attestation, bounded calls | [ADR-009](adr/009-gemini-free-tier-evaluation.md) |
| H-025 | 2026-10-25 | M6 Gemini evaluation | Valid citations did not prevent ticket/hold unit drift; later runs hit quota/503 or semantic issues | Open — V8 passed 20/20 live calls before HTTP 429 (20 RPD); buyer synthesis stays `off` by default | [V1](testing/m6-gemini-evaluation.md), [V4](testing/m6-gemini-v4-evaluation.md), [V8](testing/m6-gemini-v8-evaluation.md) |
| H-032 | 2026-12-04 | M1–M8 hardening | Dependency audit drift (`cross-spawn` critical, `next` 7 moderate) and slim multi-stage runtime path mismatches (`worker` forecast path, `policies:publish` ADR provenance) | Resolved — audit, 205 Jest tests, and 20 Chromium flows verified | Patched `next@16.5.0`, `node-pg-migrate@9.0.1`, `cross-spawn@7.1.2` (`npm audit --omit=dev`: 0 vulnerabilities); compiled `db/scripts` + `next.config.mjs` + `docs/adr` in slim runtime image (`1.45 GB → 1.02 GB`); [journal](journal/2026-12-04.md) |

## H-016: Reconciliation exceeded its bounded timeout at baseline scale

- Milestone: M4; observed during the unqualified mixed-workload smoke run on 2026-10-24. The smoke ran alongside checks, so it is not a throughput result.
- Evidence: 882 holds, 426 bookings, 4,746 history rows, 11,520 seats; the drained database was preserved. The production 3-second statement timeout caused reconciliation to return CONTENTION_RETRY. No inventory discrepancy was reported.
- Diagnosis: An isolated read-only EXPLAIN ANALYZE with an explicitly documented 60-second diagnostic limit completed in 5,460.037 ms. Its per-entity correlated audit scans repeatedly filtered the full CTE; JIT also contributed substantial work. [Before plan](testing/m4/raw/reconciliation-before-plan.json.gz), [original query](testing/m4/reconcile-before.txt).
- Change: Aggregate audit/root and reachable counts once, then join complete paths to current entities. Preserve recursive from/to path validation, duplicate/invalid-edge checks and the same read-only REPEATABLE READ snapshot and 3-second production timeout. No booking rule, schema, phone requirement or UI/admin feature changes.
- Same preserved dataset, revised diagnostic plan: 110.444 ms execution, zero output violations; original query also returned zero violations. This is a single before/after diagnostic pair, not an HTTP throughput claim. [After plan](testing/m4/raw/reconciliation-after-plan.json.gz).
- Verification: 108 regressions, nine Chromium flows, production build/static checks, scaled default-timeout/equivalence checks and all 18 load-run reconciliations passed. Largest final load fixture had 1,714 holds/9,630 history rows. Revisit if larger histories again approach the bounded statement timeout.

## H-013: Independent-process harness switched identity without bootstrap renewal

- First M3 run: 40/57 cases passed, 17 failed at the harness's second login. An already authenticated GET `/auth/csrf` returns session-bound CSRF, while POST login intentionally requires bootstrap CSRF. This is a test setup error, not a reproduced product auth defect.
- Resolution: Keep the current identity if it already matches; otherwise explicitly logout, clear the harness cookie jar and obtain fresh bootstrap CSRF before logging in. Preserve the application's accepted authentication rules.
- Verification: 15 affected cases passed in a targeted 38.543 s run; 43 unrelated cases were skipped. Full closing results are tracked in the M3 evidence. The failed initial run remains recorded.

## H-014: Closing regression exposed nondeterministic timing and a test typing conflict

- Observed first full run: 36 existing cases passed, one near-sales-close case expected 410 but received 201 after a fixed 1,600 ms sleep. That sleep did not prove PostgreSQL had passed its persisted deadline. Replaced it with a bounded query polling `clock_timestamp() >= sales_close_at`; the following run passed all 32 existing database cases. No allocation defect or exact cause of cross-clock timing discrepancy is inferred from the first failure.
- Separately, building Next generated a global readonly NODE_ENV declaration. Jest then rejected direct assignment in the fault-control guard test before executing any M3 cases. Use Object.assign for the intentional, restored test environment change. Production environment/transaction semantics are unchanged.
- Lesson: Test synchronization should establish an observable database condition. Include production-generated type declarations in full regression verification. Final expanded suite evidence is recorded separately; a compile failure is not executed concurrency coverage.

## H-015: History reconciliation assumed wall time defines transition order

- Observed: A 108-case closing attempt passed 107 cases; the remaining buyer-limit case reported only history current/chain discrepancies. A subsequent unchanged 71-case M3 repeat passed. This exposed instability in the new checker, which sorted audit rows by created_at and random UUID, rather than following their stored transitions. The first failure did not retain the audit timestamps, so it cannot establish whether that particular instance was a tie or a clock adjustment.
- Reproduction: A focused case confirms a booking, forces audit timestamps equal and hold-audit UUIDs into reverse transition order, then reverses creation/transition timestamps. The old algorithm cannot reliably reconstruct that valid chain. This also avoids claiming a clock adjustment was observed when its precise cause was not captured.
- Correction: Reconstruct paths from the single creation row using from_state/to_state, require a path containing every transition and ending at the current entity state, reject unreachable/duplicate rows and invalid lifecycle edges. Keep the read-only REPEATABLE READ snapshot and bounded database statement timeout. Audit timestamps remain diagnostic; no schema migration or booking policy change is needed.
- Verification: Targeted regression passed; closing full regression passed 108/108, unchanged M3 repeat 71/71, and final Chromium 9/9. All per-scenario and closing reconciliations passed. [M3 evidence](testing/m3-concurrency-and-recovery.md) preserves the failed attempts. No inventory mismatch was reported by this failure.

## H-009: Dependency install reported three high-severity findings

- Evidence: The user pasted a successful `npm ci` with three high findings, two deprecated glob versions, and four install-script approval warnings. Reproduced the audit: direct Zod plus Multer and its NestJS parent corresponded to two underlying advisories, [Zod GHSA-mrhx-c7xc-m3w5](https://github.com/advisories/GHSA-mrhx-c7xc-m3w5) and [Multer GHSA-q7qp-rjg7-q26m](https://github.com/advisories/GHSA-q7qp-rjg7-q26m).
- Cause: The locked Zod 3.25.76 and transitive Multer 2.4.0 were affected by current advisories. A prior audit result describes its execution time, not all future advisory databases. The install-script warning was a separate missing permission policy, not an installation failure.
- Resolution: Upgrade Zod to exactly 4.6.7 and preserve UUID HTTP error behavior using its v4 issue format. Scope an exact Multer 2.5.0 override to the Nest platform package instead of accepting npm's suggested Nest downgrade. Regenerate the lockfile. Inspect the four install entrypoints/manifests and explicitly approve their installed versions; do not approve all scripts globally.
- Verification: Clean install reports zero known vulnerabilities and no pending script warnings; separate JSON audit agrees. API/web typecheck, formatting, all 30 Jest cases, the production image build and all five Chromium cases pass. The 1,000-element seat selection is rejected without creating a hold. [The evidence report](testing/2026-10-24-dependency-security.md) records results and reproduction.
- Remaining notices: glob 10/11 deprecations remain in migration/test tooling; no current audit finding names them. Funding/npm-update notices require no action for this fix. Revisit the tooling paths when their upstream packages update, and reassess any override or script approval when dependency versions change.
- Prevention: Review dependency paths and migration behavior before applying major/forced fixes; reinstall and rebuild images after lockfile changes. Added the actual concepts to [the learning guide](learning-guides.md#dependency-maintenance). This maintenance does not reopen accepted decisions or start M3.

## H-005: Development runtime was unavailable in the shell

- Evidence: `command -v node` found no Linux Node; `docker version` initially returned permission denied for the daemon socket.
- Resolution: User-authorized Docker access provides Node 24.22.1 and PostgreSQL 18, with npm workspaces mounted into the Node tooling container. No stack substitution or host-wide runtime installation.
- Verification: Dependency installation, the complete SQL migration, and the full Next/Nest production build executed successfully.
- Prevention: Document container-based development commands so a host Node installation is optional.

## H-006: Checkout item-copy query failed at runtime

- Evidence: Initial 22-case integration run passed 11 cases and failed 11 checkout-dependent cases with sanitized HTTP 500 responses. All after-test inventory reconciliation checks passed, demonstrating transaction rollback in this failure.
- Root cause: PostgreSQL returned SQLSTATE `42P08`: the price parameter in the booking-item INSERT/SELECT was inferred inconsistently through the smallint quantity multiplication and bigint destination.
- Resolution: Cast the price parameter to bigint explicitly for the copied unit price and line-total calculation. Sanitized logs retain SQLSTATE/constraint names, excluding query values, passwords, cookies and contact data.
- Verification: Isolated seated flow passed, followed by 22/22 and then 25/25 integration cases against PostgreSQL 18, with reconciliation after each case. Initial failed results are retained as history.
- Prevention: Treat parameter inference in arithmetic as a database integration concern; production builds cannot validate SQL execution.

## H-007: Desktop catalog cards clipped long titles

- Evidence: Chromium screenshot showed three catalog cards using a two-column poster/text layout inside each narrow grid item. Long fictional fixture titles clipped inside the text column. The mobile layout already stacked these columns.
- Resolution: Stack poster and text consistently, constrain card width and allow title wrapping.
- Verification: The rebuilt image passed all four Chromium flows, and screenshot inspection confirmed catalog title wrapping. Browser selector failures were separate test issues: decorative button arrows, state-dependent accessible names, and two ticket headings required more precise selectors. No API or inventory failure was inferred from those timeouts.



## H-008: Client retry state crossed the authentication boundary incorrectly

- Discovery: Final source review, not a reproduced payment or inventory incident. The client removed its saved key on every nonretryable error, including a 401/403 received after an earlier request whose response was unknown. It also kept its in-memory CSRF token after logout even though the bootstrap cookie had been cleared at login.
- Impact: A later retry could lose its original key; sign-out/sign-in in the same page could need a second attempt to renew CSRF.
- Resolution: Preserve saved booking-operation keys on auth/CSRF rejection, clear the stale CSRF cache after auth/CSRF errors and successful logout, and obtain the new session/bootstrap token on the next action. Added a clear-selection action for stale disabled seats and exact paise formatting for fractional INR catalog prices found during the same review.
- Verification: Added three client regression cases (mocked fetch/storage, not database race evidence) plus a real Chromium sign-out/sign-in case. Closing results: 30/30 Jest tests (27 PostgreSQL + three client) and 5/5 real Chromium flows passed, including same-page sign-out/sign-in. Initial four-flow browser success and review history are retained above.
- Prevention: An authentication error on a retry does not settle the unknown outcome of an earlier request. UI price formatting must preserve the same minor-unit terms as checkout.

## H-001: Schema summary was insufficient for approval

- Milestone: M1; first observed/updated 2026-10-23.
- Impact: The important-fields table could be mistaken for the complete implementation schema. The user identified the missing user phone field and requested a full relation/field review.
- Evidence/root cause: The initial summary listed only email/password/role for users and abbreviated snapshots, lifecycle timestamps and operational fields elsewhere. It did not define all types, nullability or reference targets.
- Attempts/results: Expanded the overview into [database-schema.md](database-schema.md), reviewing all relations rather than only adding a phone column. Specified 20 tables, required name/email, optional unverified phone, account/profile/session fields, venue context, booking snapshots, recovery metadata and membership constraints.
- Resolution: The complete schema is the field/reference source; the original table is explicitly an overview. The user approved the revised checklist; [ADR-006](adr/006-profile-and-complete-schema.md) records acceptance.
- Verification: Documentation review confirmed 20 numbered relations match the 20-row domain overview, and all eight revised approval groups are checked. These checks validate documentation consistency; no migration or database constraint has run.
- Lesson/remaining action: Distinguish field summaries from a full schema. Implement migrations/profile/snapshots in M2 and run the corresponding planned cases C-40–C-45; M2 migrations and selected runtime checks now pass; full M3 coverage remains pending (see the matrix).

## H-002: Quarantining unknown payments conflicted with a strict reference

- Milestone: M1; first observed/updated 2026-10-23.
- Impact: The workflow promised to preserve unknown payment events, but the initial table's attempt link did not explain how to store a reference with no matching payment_attempt row.
- Evidence/root cause: A mandatory FK to a nonexistent attempt would reject the diagnostic event before it could be quarantined. This was a paper-design mismatch, not a reproduced database error.
- Attempts/results: Separate claimed_attempt_reference from nullable resolved_attempt_id. Unknown claims are quarantined; pending/processed valid events require resolution. A conflicting redelivery gets a separate payment_event_conflicts row without overwriting a valid original.
- Resolution/evidence: [Schema §16–17](database-schema.md#16-payment_events), [domain rules](domain-and-state-machines.md), and planned scenarios C-20/C-43 specify the correction.
- Verification: Reviewed field nullability and the quarantine/processing contract together; schema approval recorded. No inbox/worker code has been executed.
- Lesson/remaining action: Preserve untrusted external identifiers separately from validated internal references. Implement and exercise unknown/conflicting event paths in M2/M3.

## H-003: Audit references were not enforceable relationships

- Milestone: M1; first observed/updated 2026-10-23.
- Impact: Generic aggregate_type/aggregate_id could identify a nonexistent record while appearing to be relationally valid.
- Evidence/root cause: One generic identifier cannot be a normal FK to several alternative target tables. The initial summary omitted explicit typed targets.
- Attempts/results: Replace the generic target with target_kind and nullable typed hold/booking/payment/compensation/event FKs. Require exactly one populated target matching its kind; retain separate actor and source-event references.
- Resolution/evidence: [Schema §20](database-schema.md#20-transition_history), accepted ADR-006, and planned C-44.
- Verification: Reviewed each declared target against the 20-table model and the same-transaction audit requirement. Runtime FK/CHECK enforcement is untested.
- Lesson/remaining action: Audit data also needs reference integrity. Implement constraints and prove atomic transition/history writes during M2/M3.

## H-004: Repository had no shared exclusion/content policy

- Milestone: Repository setup before M2; first observed/updated 2026-10-23.
- Impact: Future dependencies, build reports, environment values and local database files had no project-defined exclusion rules; intended docs/source needed an explicit retention policy.
- Evidence/root cause: Initial file listing had no .gitignore. git ls-files contained only the original handoff; README/docs were untracked. This is a missing preventive configuration, not evidence of a leaked credential or bad commit.
- Attempts/results: Added root .gitignore for the approved stack and local runtime paths; [repository-policy.md](repository-policy.md) specifies what to commit and what stays local. Preserved the handoff, approved design, superseded ADRs and journal.
- Resolution: Added and verified .gitignore plus repository-policy.md; all current project Markdown remains eligible for tracking.
- Verification: Ran git check-ignore --no-index --stdin against 51 expected ignored paths and 45 expected retained paths, including all current project Markdown, nested environment examples, npm lockfile, SQL migrations, CI/Compose and source examples. All matched expectations. git ls-files confirmed the previously tracked list remains the original handoff only. No actual credentials were created/read for the check. No commit, push, file deletion or index removal was performed.
- Lesson/remaining action: Establish exclusions before installing dependencies or creating local data. Review future staged diffs; .gitignore is not a secret scan or a way to remove already tracked content. M2 will add manifests/lockfile/migrations when implementation begins.

## Entry template

Copy this template below the index when a real hurdle occurs. Assign sequential IDs such as H-001. Keep failed attempts after resolution so the learning history remains useful.

```markdown
### H-<number>: <specific problem>

- First observed: <date>
- Last updated: <date>
- Milestone / task: <reference>
- Status: Open | Investigating | Resolved | Deferred
- Impact: <what fails or is blocked; affected scope>
- Environment / revision: <runtime, database, OS, relevant config; no secrets>
- Expected behavior: <expected outcome>
- Observed behavior: <actual outcome and sanitized error>
- Reproduction / evidence: <steps, commands, logs, test or experiment links>
- Hypotheses: <suspected causes; distinguish from verified causes>
- Attempts and results:
  1. <approach, why attempted, outcome, evidence>
- Verified root cause: <evidence, or unknown>
- Resolution / workaround: <change and tradeoffs, or pending>
- Verification: <executed check and result; do not label planned tests as passing>
- Lesson / prevention: <actionable takeaway>
- Related decisions / changes: <ADR, journal, code, or commit links>
- Remaining action / revisit trigger: <owner and next step if unresolved>
```

Update an entry when an investigation produces useful evidence or its status changes. Mark Resolved only after verification; a workaround may leave follow-up work. Do not include credentials, payment data, or unnecessary personal information.

## H-010: Event and reservation actions placed the next step below the fold

- First observed: 2026-10-24, user review of the M2 UI.
- Evidence: Event clicks updated a seating workspace below the catalog; reserving appended a contact section farther down. The same positioning made Explore appear unresponsive.
- Resolution: Focused native dialogs for event selection and contact/checkout, explicit close/Escape behavior, focus restoration, hold restoration on refresh and a visible Continue reservation entry point. Search/category navigation and responsive artwork improve discovery. A scrolling map keeps numbered seats usable on small screens.
- Related requested features: Versioned event promotions/sponsor labels, editable venues, configurable arc-layout generation and an admin booking desk. ADR-007 records the scope revision.
- Verification: 37 Jest cases and all eight Chromium flows pass, along with type/build/format checks. Discovery and seating screenshots reviewed. Initial browser runs required better sign-in/combobox selectors; a real loading-state Tab escape was then fixed with explicit cyclic focus handling. A network barrier now verifies forward/backward Tab while the close button is the only enabled control, followed by loaded-map focus and Escape/return-focus checks. See the extension evidence report.

## H-011: Mandatory new-booking phone must preserve historical recovery

- First observed: 2026-10-24, implementing the user's changed contact requirement.
- Finding: Existing bookings can legitimately have null phone snapshots under the accepted M1 policy. A blanket NOT NULL change would invalidate that history; a NOT VALID check would still reject future status updates to old null rows.
- Resolution: Require normalized profile phone under the buyer lock before new checkout, and enforce nonnull phone with a BEFORE INSERT trigger. Retain nullable historical snapshots for reads and recovery transitions. Profile contact can remain incomplete while browsing; checkout provides editable required contact fields. Admin contact snapshots are exposed only through the explicit role-protected booking desk.
- Verification: Missing-phone checkout creates no booking/payment; valid correction proceeds; later profile clearing does not alter the booking snapshot; direct null-phone insert rejects. Existing ownership and recovery regressions pass. Phone input is unverified and is not a bot-prevention control by itself.

## H-012: Booking-desk cursor needed full database timestamp precision

- Discovery: Source review while implementing the new admin booking desk. The existing pagination helper encoded Date milliseconds, while PostgreSQL stores finer timestamp precision. This was a reviewed boundary mismatch, not an observed buyer inventory incident.
- Resolution: The booking-desk query emits its cursor timestamp directly from PostgreSQL at microsecond precision. The helper uses that value when supplied and removes the helper field from response items. Visible display dates remain normal UI timestamps. Existing endpoints without this field retain their previous cursor behavior; no claim of a repository-wide pagination migration is made.
- Verification: The booking-desk integration case gives two bookings distinct timestamps inside one millisecond, pages with limit=1 and verifies that each appears once. Full closing regression suite passes.
- Lesson: A pagination boundary must retain the precision of its database ordering key; display formatting is a separate concern. Added the PostgreSQL date/time resource to the learning guide.

## H-017: Recovery orchestration waited on a completed migration dependency

- Observed during the initial third recovery trial: `docker compose start worker` restarted its migration dependency and did not return. Migration logs said “Migrations complete”; Docker reported the container running while `docker top` showed no process rows. The exact Docker/runtime cause is unestablished; this is not evidence of a PostgreSQL or booking defect.
- The worker remained stopped. Restarted only the worker with `up -d --no-deps --no-build worker`, then reconciled the preserved fixture. All 64 holds expired and all 32 late successes compensated. The delayed trial's p95 expiry/compensation lags were 216,626/218,108 ms; it is retained as an orchestration-delay observation, not silently discarded.
- Preserved all initial recovery raw files under [recovery-initial](testing/m4/recovery-initial), [runner source](testing/m4/run-m4-before.txt), [execution-source hashes](testing/m4/measured-source.sha256) and the [delay log](testing/m4/orchestration-delay.txt). Stopped only the stuck runner/Compose client.
- Changed the runner to use `run --no-deps` after initial initialization and `up --no-deps` for worker restart; startup/worker lifecycle commands have explicit 90/30-second bounds. Added an explicit recovery-only mode so all three trials can be repeated without rerunning or overwriting the 18 qualified HTTP load runs. The TypeScript driver, API, worker and reconciler sources remain unchanged from those load measurements.
- Verification: shell syntax and all three recovery repetitions passed with the revised runner, each 64 expired holds/32 expired bookings/32 completed compensations. Final packaged CLI reconciliation passed; M4 stack/volume cleanup completed. New Docker startup-order/CLI resources explain why one-time dependencies should not be restarted inside a measured recovery workflow.

## H-018: M5 async interceptor broke authentication responses

The initial M5 interceptor returned a resolved plain body, while Nest's interceptor chain required an Observable. CSRF bootstrap returned 500 and the M3 harness could not log in; initial reviewed results are retained under `testing/m5/regression-initial.json`. Changed the async interceptor to return `of(body)`, preserving the existing outer request envelope and exceptions. Direct CSRF/login checks then returned 200. The same initial implementation also hit a DOM/Node timer handle declaration conflict, resolved with an explicit union. Full regression/build/browser closing evidence is tracked in the M5 report; these initial failures are not load measurements or Redis findings.

## H-019: Concurrent buyer requests upgraded mutually blocking FK locks

M5's first disabled-limiter same-buyer 100-request burst produced one successful hold, 48 unexpected 503 CONTENTION_RETRY and 51 unexpected INTERNAL_ERROR responses; the fixture reconciled cleanly after release. The driver rejected the run and retained all samples. This is a product correctness/availability defect, not an expected business-conflict or 429 result.

A deterministic two-process regression pauses both transactions after inserting distinct idempotency records and before acquiring the same buyer row. Both INSERTs hold foreign-key KEY SHARE locks; upgrading both to FOR UPDATE blocks them against each other. With unchanged one-second lock timeout, both requests returned 503, reproducing the issue before any fix. Raw barrier and failed request evidence is retained under `testing/m5/before-fix` and `testing/m5/raw/limiter-disabled`. Normal M4/M5 mixed profiles use fresh buyer/performance pairs and did not expose this concentrated same-account interleaving.

Resolved with compatible non-key buyer locking, preserving serialization and lock order without bypassing limits or increasing timeout budgets. PostgreSQL's [row-lock compatibility table](https://www.postgresql.org/docs/18/explicit-locking.html#LOCKING-ROWS) is the mechanism reference.

H-019 resolution: use `FOR NO KEY UPDATE` consistently for buyer rows in booking/recovery, profile changes and login. Buyer primary keys/email are not changed by these runtime paths. The mode still conflicts with another non-key writer/locker, preserving one-live-hold, cumulative six-ticket and profile snapshot serialization, while allowing FK KEY SHARE locks from concurrent idempotency/session/history inserts. Lock order, timeouts, retry budget and PostgreSQL authority remain unchanged. A separate pool-exhaustion regression reproduced HTTP 500; exact pinned-driver connection-acquisition timeout messages now map to 503 DEPENDENCY_UNAVAILABLE with Retry-After. All such responses remain system errors in load evidence. Verification: deterministic pair changes from [503,503] to [201,409]; three disabled-limiter 100-request repeats each yield one 201/99 expected business conflicts/zero system errors. The final 111 regressions, nine Chromium flows and all 45 load trials pass, with clean reconciliation and before/after evidence in the M5 report.

## H-020: A limiter rejection cannot settle an earlier uncertain hold request

M5 closing source review found that the browser's generic nonretryable-error path would discard its pending idempotency key on HTTP 429. The optional limiter executes before domain replay, so a rejected retry cannot establish whether an earlier response-lost request committed. Preserve the original key across rate limiting; no automatic new action/key may be generated. This is an introduced optional-feature integration risk discovered in review, separate from the measured H-019 lock failure. Resolved after load collection: RATE_LIMITED preserves the exact pending key, without starting another action or automatic retry. The lost-response → 429 → exact-key replay regression passes, as do all four client cases, the full 111-case suite and nine final-image Chromium flows. Final API/worker/shared-contract compiled bytes equal the measured image; only client behavior changed.

## H-021: Repository history is not a current buyer-policy collection

- First observed: 2026-10-25 during authorized M6 planning; design/source review finding, not an observed model failure.
- Evidence: ADR-006 accepts optional contact phone while ADR-007 requires it for new checkout and preserves historical null contacts. The schema/API reflect that revision, but accepted design documents also retain early proposal/not-run wording; the handoff/journals include deferred alternatives. No authoritative event/venue admission or commercial refund-policy documents were supplied.
- Impact: Indexing all Markdown could retrieve superseded phone rules, treat future capabilities as implemented, or encourage unsupported venue/refund answers. A high retrieval score cannot establish authority or applicability.
- Proposed remedy: [D-05](m6-d05-review.md) specifies a curated public collection, explicit source/approval/supersession metadata, immutable scoped/effective revisions, publication conflict checks and abstention for absent authority. Keep history and test fixtures outside buyer retrieval; accepted booking rules remain unchanged.
- Verification: Compared the cited ADRs, current schema/API/identity and migration during document review. No corpus, retrieval or generated answer has been implemented or evaluated. Remedy remains Proposed pending D-05 review; version/conflict/abstention tests remain future work.
- Learning: Added checked PostgreSQL search, evaluation and prompt-injection preparation resources. Authority/version filtering must precede ranking; citations require semantic support as well as valid IDs.

## H-022: Approved local model does not fit the exposed runtime comfortably

- Observation: Docker/WSL reports 3.5 GiB total memory, 12 logical CPUs and no NVIDIA runtime; available memory at inspection was about 2.5 GiB. The Qwen3 4B quantized weight artifact alone is approximately 2.5 GB, excluding context/KV buffers, runtime and the existing app/database.
- Action: No model/runtime download or inference was attempted and no WSL/host settings changed. Asked while continuing independent collection/retrieval work; the user explicitly selected **“Build retrieval now; leave model evaluation pending”**.
- Status: Model setup/evaluation is pending by user instruction, not silently replaced with a smaller model or cloud/free-tier service. Spending remains prohibited; D-05 acceptance and booking rules remain intact. Revisit only when the user resumes generation work and suitable existing compute is available.
- Learning: Weight file size is not runtime memory. Checked Ollama's CPU/GPU/context guide and recorded the resource checkpoint in learning-guides.md.

## H-023: Metadata nullability and intent filtering needed real evaluation

- First executable new suite: 21/23 passed. The citation historical expression returned null when the optional expiry was null; explicit boolean conversion fixes the API type. The second failure was a fixture expecting unknown-scope validation before the existing supersession guard; a new policy ID isolates the intended condition. The corrected run passed 23/23.
- Initial frozen evaluation: retrieval recall 100% for all 60 supported questions across development/held-out splits, with strict context precision around 20%. Unsupported cases all abstained/clarified. Two legitimate held-out capability questions mentioning “execute” were falsely refused; initial required-extract coverage was 28/30 (93.33%), below the accepted 95% criterion. No mutation or unsupported answer occurred.
- Correction: Distinguish imperative execution requests from factual capability questions, and permit general reference/ownership questions without treating every mention of a booking reference as supplied private data. Add the two failed questions and a reference/ownership case as regressions. Expanded version/source/scope/activation tests also pass, including actual source-hash tampering and a collection change after retrieval.
- Additional fixture correction: The scoped test initially assumed two seeded venues; the seed supplies one. Create a second fictional test venue explicitly in the disposable database. The corrected 30-case targeted suite passes, with consistent reconciliation after every case.
- Evidence: Preserve initial service/retriever sources, initial 120-case outputs, failed summaries, and corrected replay. The inspected 60-case replay passes, but is regression evidence; a fresh independent holdout/human relevance review is still needed for a new generalization claim. Model evaluation remains pending. No initial failure was relabeled as a pass.

H-021 implementation update: D-05 is now Accepted. The initial collection excludes historical/deferred repository text, preserves ADR-007 phone/history distinctions, and passes actual PostgreSQL immutable import/supersession/source-hash/scope tests. Current implementation/evidence is in H-023 and the M6 report. Independent source/relevance review and generated-answer acceptance remain pending; no personal mastery is inferred.

## H-024: A working API key is not an independently verified free billing boundary

- The user confirmed replacement-key local storage and Free Tier/no-billing setup. Read-only model discovery returned 200 with the selected model; API-key-only access does not expose Cloud Billing linkage. Availability also does not prove usable free quota.
- Recorded user attestation explicitly rather than claiming independent account verification. The adapter is not bound to the buyer route. Only frozen public policy passages/synthetic questions enter the operator experiment; no billing changes, paid features/tools, retries or paid fallback.
- Durable ignored reservations and an exclusive lock bound attempts across restarts. Failed attempts consume reservations. The evaluated batch stopped at its first failure after 34 reservations; no automatic continuation. Updated learning guides with checked official billing/rate/data controls. Monetary zero remains a user requirement, not permission to enable billing when free access fails.

## H-025: Structural model checks did not establish policy fidelity or failure cause

- Live pilot: ten validated responses. Fresh-set run: 23 validated responses, then the 34th overall attempt failed. It stopped before a full first repetition or fresh negative cases; no retry/fallback. Retained all outputs, reservations and expected denominators.
- Agent semantic review found `fresh-03` converts four **tickets in one hold** into four **live holds** while reaching the correct six-ticket conclusion. The citation ID exists but its passage does not support that wording, which conflicts with the one-nonterminal-hold rule. Buyer generation remains disabled; the zero-critical-error gate fails.
- The evaluated failure code merged timeout/network/invalid-output causes and did not retain enough safe metadata to identify the 34th attempt's actual cause. Raw provider bodies were intentionally discarded to avoid secret leakage. Do not label this quota exhaustion or a confirmed timeout.
- After the run stopped, added safe failure-stage/status/allowlisted finish-reason diagnostics, rejected missing usage metadata rather than recording zero, and blocked automatic resumption of a stopped report. All 25 adapter tests and static checks pass with mocks. No new live requests followed this change; its diagnostics cannot retroactively explain the earlier failure.
- Remaining: prompt/semantic refinement, fresh complete repeated evaluation, negative-case execution and independent human review. Earlier inspected questions become regression evidence; no accepted booking rule is reopened or weakened.

H-025 preparation update: prompt `ticketflow-grounded-v2-units` and an explicit observed-error regression fixture are prepared and pass local mocked/configuration checks. No model has evaluated V2, so its effect remains unknown; buyer generation stays disabled. The actual live result remains the stopped v1 run above.


H-025 bounded v2 update: four regressions pass, including corrected ticket/hold units; the new balanced set has eight supported/twelve negative cases. Twelve boundaries passed locally. Two generated answers omit required facts (durable simulated compensation, required checkout phone); these fail frozen completeness criteria. Last request stopped on known HTTP 503 with no retry; upstream cause unknown. Lifetime ledger 46, original 34 preserved. See [v2 report](testing/m6-gemini-v2-evaluation.md). H-025 remains open; buyer generation disabled.


H-025 update — 2026-11-07: v3 corrects compensation and checkout-phone omissions, but stops at regression 3 on missing uncertain-checkout workflow qualifier/source coverage. All three HTTP responses succeeded; earlier status naming incorrectly called this a provider failure. Current runner distinguishes acceptance stops, historical report/code retained. Ledger 49; no retry or broader rounds. Partial human review received; user reaffirms strict expiry. [Evidence](testing/m6-gemini-v3-evaluation.md).


H-025 V4 update — 2026-11-07: six regressions pass. Original broader answers expose overbroad frozen full-fact criteria; user explicitly accepts question-relevant qualifications prospectively. Under the approved rubric, the next run falsely abstains on sufficient six-ticket evidence. Same question/evidence/request hash previously answered correctly; model alias does not independently pin weights. Preserve both outcomes; no retry. Ledger 66, buyer generation disabled. [V4 evidence](testing/m6-gemini-v4-evaluation.md).


H-025 closing attempt — 2026-11-07: focused evidence, supported output-schema constraints, fixed status reasons, citation enums and per-answer semantic checkpoints implemented. V5 stopped after two responses on schema/output validation; exact cause unknown. V6 stopped on HTTP 503 and an earlier answer again omitted compensation. Flash V7 first two answers pass; third has a potentially overbroad fresh-purchase prerequisite and stays at semantic review. Requested 3.5 Flash returned version 3.6; preserve both identities. Ledger 75; no next dispatch. Generated-answer acceptance remains open; source-backed scope is a separate explicit completion proposal.

H-026 — 2026-11-07: incidental lexical matches could return unrelated source passages for unknown buyer topics. Added conservative topic-focused selection to actual extractive Q&A and the operator adapter. Initial replay exposed vocabulary/contact-versus-identity routing gaps; corrected these with regressions, preserving failures. All 120 replayed cases pass; raw recall remains 100%, raw precision is still separately reported. Finite known-case coverage is not general semantic understanding. Scope/extensions require routing review.


M6 close — 2026-11-07: H-026 source-backed irrelevant-evidence issue is corrected and covered by final 177 regressions, 13 browser flows and inspected 120-case replay. H-025 free-form model reliability/semantic review remains deferred and unaccepted under the explicit user-approved source-backed M6 completion scope; it is not marked technically solved. M6 is complete in the revised scope. No M7 or bot implementation.

H-025 V8 live update — 2026-12-05: explicit `gemini-3.6-flash` (`ticketflow-grounded-v8-flash`) passed 6/6 regressions (resolving the V7 `v3-reg-03` exclusivity wording) and 34/34 completed balanced Round 1 cases (14/14 generated answers including prior V4q false-abstention `v3-fresh-05`, plus 20/20 local boundaries; 0 critical errors in agent review, independent human review pending). Stopped fail-closed on the 21st UTC-day call (`v3-fresh-35`, lifetime ledger 96/500) with HTTP 429 `QUOTA_EXHAUSTED` (20 RPD Free Tier cap). Zero retries, zero spending; `0/3` complete broader rounds; buyer `POLICY_SYNTHESIS` stays `off` by default. [V8 evidence](testing/m6-gemini-v8-evaluation.md).

## H-027: M7 checkout fixture read the wrong attempt field

The initial request-budget integration run reached checkout and replay, then asserted against `payment_attempt_id` even though the checkout response uses `attempt_id`. Updated the fixture to assert on the real API field and check the unchanged expiry and single durable payment attempt after recovery. An initial API-child startup timeout also cleared on repeat. Both results are recorded in the [M7 verification report](testing/m7-request-budgets.md).

## H-028: Early mock verification build exposed an ambiguous admission return type

When the gate started using the count returned from budget admission, TypeScript inferred a possible `undefined` from the denial branch. Made the rejection return type explicit and returned it from that branch. The startup-refusal test now replaces the test process environment temporarily to avoid assigning Next's read-only `NODE_ENV` property. The packaged build and focused test reruns passed. See the [mock verification evidence](testing/m7-human-verification.md).

## H-029: The Turnstile widget needed a separate browser hostname

The initial opaque sandbox loaded provider resources without a callback. The revised sandbox uses a distinct hostname and exact parent and frame origin checks. Chromium received a public dummy token while intercepted script checks confirmed the application DOM and storage boundaries. The first concierge browser attempts also exposed an implicit select label and a fixture expectation for trailing currency decimals. Explicit accessible labels and the existing whole-rupee formatting are exercised in the corrected tests. See the [concierge evidence](testing/m7-concierge.md).

The dedicated widget produced no token in two Playwright attempts. A human completed the challenge in regular Chrome, and TicketFlow created the exact hold and replayed it with the original deadline. [Live acceptance](testing/m7-live-acceptance.md)

## H-030: Concierge verification needed accessible status and stable return focus

The verification dialog did not expose its instructions as its accessible description or announce when the widget enabled Continue. For concierge actions, its previous focus could point to the confirmation dialog that had already closed. The verification dialog now describes its instructions, announces completion, and restores the original Review hold trigger on cancellation. Its keyboard focus management includes the framed widget. The narrow-screen browser check exercised Tab and Shift+Tab, expiry, retry, completion and Escape with a synthetic widget. [Local demo evidence](testing/m7-local-completion.md)

## H-031: Synthetic sales and stock limits constrain forecasting evidence

TicketFlow's existing seeds and load tests model booking behavior and provide no representative market history. M8 uses a declared fictional generator. Forecasting confirmed sales treats a sold-out window as zero even when unmet demand could be high. The report includes results with stock at the cutoff and a separate sales shift test. The candidate improved holdout average error but lost to the trailing-week baseline under the shift. This supports an organizer comparison view and a fresh evaluation gate for live forecasting. [M8 results](testing/m8-forecasting.md#results)

## H-032: Vercel Root Directory build required explicit Next.js workspace dependencies

When importing the monorepo on Vercel with `Root Directory = apps/web`, Vercel inspects `apps/web/package.json` for `next` before installing workspace dependencies hoisted to the root `package.json`. Added explicit `next`, `react`, and `react-dom` entries to `apps/web/package.json`, synced `package-lock.json`, and added `"installCommand": "cd ../.. && npm ci"` and root-scoped `buildCommand` to `apps/web/vercel.json`. Verified with `npm ci`, `npm run build`, `docker build`, and a clean `46s` Vercel production deploy.

## H-033: Render Free card-verification hold and fail-closed Turnstile origin validation

Render's anti-abuse check placed a temporary \$1.00 USD (~₹93 INR) debit-card authorization hold during Blueprint setup even though the workspace and service remain on Free (\$0.00 invoiced); the uncaptured hold reverses via the bank. On initial container boot, `HumanVerification` failed closed with `Invalid Turnstile verification origin or key configuration.` until `APP_ORIGIN`, `TURNSTILE_WIDGET_ORIGIN`, and Turnstile keys were entered as exact bare `https://` origins without trailing slashes or whitespace.

## H-034: Trailing slash on `API_INTERNAL_URL` broke SSR policy provenance links

While `apps/web/app/api/[...path]/route.ts` stripped trailing slashes from `API_INTERNAL_URL`, `apps/web/app/policies/[revision]/[chunk]/page.tsx` concatenated `${API_INTERNAL_URL}/api/v1/policies/...` directly, turning a trailing slash into `//api/v1/policies/...` (HTTP `404` → `Policy passage unavailable`). Normalized `API_INTERNAL_URL` with `.replace(/\/+$/, '')` in `page.tsx` and removed the trailing slash in Vercel settings; live `/policies/ticketflow-v1/hold-deadline.r1.rule` now returns `200 OK`. [M9 release evidence](testing/m9-release-evidence.md)

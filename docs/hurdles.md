# TicketFlow hurdles log

Created: 2026-10-23. Updated: 2026-10-23.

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

# Decision register

Updated: 2026-12-05. Approval owner: project user.

| ID | Decision | Recommendation | Status | Acceptance evidence | Required before |
| --- | --- | --- | --- | --- | --- |
| D-01 | MVP boundary | Manual booking MVP through M5; concierge follows in M6–M7; forecasting optional | Accepted | User: “Approve all”, 2026-10-23; approval history below | Implementation |
| D-02 | Inventory and seat-map UI | Seat map, visible tiers and quantities accepted; hybrid numbered seats/standing; one-pool/6-ticket rules and complete schema in ADR-005/ADR-006 | Accepted | User approved revised M1 checklist, 2026-10-23; approval record below | Inventory implementation |
| D-03 | Stack and architecture | Next.js, NestJS modular monolith, PostgreSQL, pg, SQL migrations, shared-code worker | Accepted | User: “Approve all”, 2026-10-23; approval history below | Implementation |
| D-04 | Hold/payment lifecycle | Fixed 10-minute hold, DB time, one attempt, expiry/failure release, late-success compensation; ADR-005 | Accepted | User: “approve all” to revised eight-item M1 checklist, 2026-10-23 | Booking-engine implementation |
| D-05 | Policy Q&A and later buyer-agent scope | [M6 accepted design](m6-d05-review.md): versioned public policy collection, PostgreSQL lexical baseline, cited answers/abstention, no model tools; Gemini selected as the free API provider on 2026-11-07; local-model evaluation removed from the active plan; source-backed M6 completed under explicit revised scope; buyer synthesis deferred/unaccepted; spending prohibited. M7 action permissions remain deferred | Accepted — M6; M7 deferred | User authorized M6 planning on 2026-10-25; User: “yes approved”, 2026-10-25; subsequent instruction: retrieval now, model evaluation pending | M6 RAG implementation; separate M7 tool/action review |
| D-06 | Automated-traffic and booking-abuse protection | [Readiness plan](bot-protection-plan.md) with PostgreSQL request budgets, mock verification and Turnstile Free | Isolated live test passed. Production rollout deferred to M9 | User approved Turnstile Free and an isolated live test and chose local M7 completion on 2026-11-22 | Public activation in M9 |
| D-07 | Concierge action scope | Local guided ticket search and hold creation after exact buyer confirmation, with manual checkout | Local hold-only scope complete. Public activation deferred to M9 | User selected “Approve hold creation only” and chose local completion on 2026-11-22 | M7 local demo |
| D-08 | Ticket-sales forecasting experiment | Seven-day confirmed sales from fictional aggregate histories, chronological baseline comparison, and admin review of recorded results | M8 experiment complete. Live forecasting requires real aggregate history and a fresh evaluation | User requested full M8 implementation on 2026-11-22. [Method and scope](m8-forecasting-plan.md) · [Verified results](testing/m8-forecasting.md) | Use of forecasts in live operations |
| D-09 | M9 zero-spend hosted release topology | [ADR-010](adr/010-hosted-release-topology.md): Option A — Vercel Hobby (`apps/web` + 2nd distinct `.vercel.app` widget hostname) + Render Free Docker Web Service (NestJS API + opt-in co-located worker) + Supabase Free PostgreSQL (Session Pooler IPv4 + TLS) + Cloudflare Turnstile Free | Accepted & Verified — live deployed on 2026-12-05 ([M9 evidence](testing/m9-release-evidence.md)) | User: “Option A, free hostnames and start from phase 1”, 2026-12-05; live smoke, Turnstile, checkout, telemetry, and Supabase reconciliation passed | M9 hosted deployment and M7/M9 production rollout gate |

Rationale and alternatives for D-01/D-02 are in [scope](scope.md); D-03 is in [architecture](architecture.md). The original handoff preserves the initial alternatives. Accepted ADRs: [D-01 scope](adr/001-mvp-boundary.md), [D-02 revision](adr/004-seat-map-and-hybrid-inventory.md) (supersedes ADR-002), and [D-03 architecture](adr/003-technology-stack.md). The later revised M1 checklist accepts the detailed selection/lifecycle design and schema refinements; see [ADR-005](adr/005-hold-payment-lifecycle.md) and [ADR-006](adr/006-profile-and-complete-schema.md).

2026-11-22 M7 scope revision. The user selected **“Finish the local demo and defer production rollout to M9.”** Shared-network behavior in the local Next.js proxy is part of M7 evidence. The actual hosted proxy topology, production limits and monitoring belong to the M9 release gate. The approved concierge mutation remains exact, buyer-confirmed hold creation in an isolated stack.

## Approval history

On 2026-10-23 the user replied **“Approve all”** to the eight-item approval checklist. This accepts:

1. MVP: event browsing, buyer/admin access, ticket holds, simulated checkout, booking status, expiry, recovery, and basic UI.
2. General-admission ticket tiers; one tier per hold; all-or-nothing quantity; assigned seating later.
3. Next.js + TypeScript frontend.
4. NestJS + TypeScript modular monolith with a worker sharing booking logic.
5. PostgreSQL with pg, parameterized SQL, and versioned migrations instead of Prisma initially.
6. Simulated payments for the MVP.
7. Booking correctness → performance/scaling → buyer RAG and booking concierge → optional forecasting.
8. Local Docker Compose demo; cloud hosting decided later.

Hold duration, payment/expiry rules, and detailed API design were explicitly reserved for M1. Deadline, weekly effort, team size, hardware, and budget were not supplied by this approval. No numerical SLO or detailed AI tool permission was approved.


## Seat-map revision — 2026-10-23

The user requested a seat map with differentiated tiers (e.g. VIP and standing) and quantity selection. This supersedes the earlier general-admission-only scope and changes D-02 and the UI scope of D-01. The approved stack remains unchanged. ADR-002 preserves the original decision; [ADR-004](adr/004-seat-map-and-hybrid-inventory.md) records the new requirement and proposed hybrid implementation.

The user also asked whether cloud and Redis will be used. Recommendation: evaluate Redis for cache/shared rate limits in M5, after the M4 baseline, and plan a cloud demo during release preparation. Cloud provider/services, budget, and provisioning remain unapproved; this question alone does not authorize paid resources. No Redis dependency has been added.


## M1 design handoff — 2026-10-23

The user said “ok move on to M1”. Prepared the [M1 review package](m1-review.md), [ADR-005](adr/005-hold-payment-lifecycle.md), domain/state design, API contract, identity boundary, and planned race/crash matrix. D-04 and the one-pool/quantity policy are concrete proposals awaiting approval; no application implementation has begun. This instruction advances planning and defers remaining logistics without inventing user constraints or accepting the new lifecycle on the user's behalf.


## Full relation/field review — 2026-10-23

The user flagged missing fields such as phone number and requested review of every relation, a revised approval checklist, and a brief implementation explanation. Added database-schema.md as the complete proposed 20-table field/reference specification. Revised profile APIs/contact snapshots, venue/performance linkage, mode-aware FK chains, unknown-event handling, and typed audit references. Eight revised approval groups replace the earlier seven; all unapproved policy groups remain Proposed. The request does not authorize starting M2 or select whether phone must be mandatory; optional/unverified phone is the recommendation awaiting review.


## M1 approval — 2026-10-23

After the complete relation/field re-review, the user replied **“approve all”** to the revised eight-item checklist. This accepts:

1. Required user name/email, optional unverified phone, owner-only profile editing, and seeded email/password login.
2. The complete 20-table schema with its fields, snapshots, constraints, relationship membership and audit/recovery metadata.
3. Numbered seats and standing quantities, one section/tier per hold/booking, all-or-nothing allocation.
4. Fixed ten-minute holds capped at performance start, six-ticket cumulative performance limit, one nonterminal hold per buyer/performance, and database-authoritative expiry.
5. INR/no additional demo fees and frozen published layout/prices.
6. One simulated payment attempt per hold, release on definitive failure, and recovery of uncertain outcomes.
7. Late-success compensation without reclaiming expired inventory.
8. Pre-checkout release only; later cancellation and real refunds deferred.

D-04 and detailed D-02 rules are Accepted. M1 is Done. [ADR-006](adr/006-profile-and-complete-schema.md) preserves the profile/schema acceptance alongside ADR-005. M2 is Ready; no application implementation or runtime test result is implied. Cloud/provider spend and numeric performance targets remain unselected.

## M2 authorization and implementation — 2026-10-23

The user explicitly requested starting M2 in this workspace and reaffirmed all eight revised checklist approvals, including the 20-table schema and booking rules. Implemented the accepted vertical slice without reopening D-01–D-04 or the profile/schema acceptance. Runtime evidence, implementation findings and remaining M3 boundaries are recorded in [M2 verification](testing/m2-booking-slice.md), the progress tracker, journal and hurdles. Paid/cloud/provider, Redis, performance SLOs and D-05 remain unchanged.

## User-directed product revision — 2026-10-24

The user requested immediate seating/checkout navigation, promoted/sponsored banners, mandatory booking phone, admin booking/buyer details, working Explore actions, arc seating and flexible VIP counts, movies/stand-up/concerts and more venue management. This explicit request supersedes the optional-at-checkout phone choice and the deferred basic venue editor in the earlier M1 baseline. [ADR-007](adr/007-event-studio-and-booking-contact.md) records the bounded implementation. Other accepted hold, payment, ownership, quantity, snapshot and publication rules remain in force. No additional approval was requested for these authorized changes.

## M6 planning authorization — 2026-10-25

The user requested M6 planning and a concrete D-05 review package before implementation. [D-05 review](m6-d05-review.md) proposes scope, source authority/versioning, privacy/tool boundaries, provider/model and spending controls, lexical retrieval and evaluation/acceptance criteria. All six review groups remain unchecked. This is planning authorization, not D-05 acceptance. Existing booking decisions including ADR-007 remain Accepted; M5 is complete, Redis stays off by default and PostgreSQL remains authoritative. M7 booking actions, API/cloud spending and commit/push require separate explicit authorization.

## M6 zero-spending constraint — 2026-10-25

The user requires a free RAG model and explicitly prohibits spending. This constraint is accepted as a user instruction, superseding the initial proposed paid provider/budgets. D-05 now proposes local Qwen3 4B through Ollama, with no hosted inference or paid fallback. Model/runtime choice and the other five design groups remain Proposed; no implementation/download is authorized by the request to list approvals. Existing accepted booking decisions remain unchanged.

## D-05 approval and execution scope — 2026-10-25

User replied **“yes approved”** to all six revised zero-spending D-05 groups. This accepts the M6 scope, source/version design, privacy/no-tools boundary, free local model choice, PostgreSQL baseline and evaluation requirements. Hardware review found 3.5 GiB available to Docker/WSL and no NVIDIA runtime. User then selected **“Build retrieval now; leave model evaluation pending”**. Proceed with retrieval, cited extracts, lifecycle/access evaluation and buyer UI; leave local model setup and generated-answer acceptance pending. No spending, smaller-model substitution, M7, commit or push.

[ADR-008](adr/008-policy-question-answering.md) preserves D-05 acceptance separately from [executed retrieval evidence](testing/m6-policy-retrieval.md). Current work implements cited extracts only; neither acceptance of a model candidate nor synthetic retrieval success constitutes executed generated-answer evidence.

## Controlled free Gemini evaluation — 2026-10-25

User asked about a free Gemini API given local hardware constraints, created an AI Studio Free Tier key, then replied **“done”** after instructions to rotate/store its replacement locally and ensure Free Tier/no billing. This authorizes the previously described bounded public-policy/synthetic evaluation. [ADR-009](adr/009-gemini-free-tier-evaluation.md) narrows the provider/data/call boundary. Billing linkage is user-attested, not independently readable through an API key. A read-only model-list check succeeded; generation pilot/fresh evaluation evidence is separate from public buyer activation. No paid fallback, billing setup, general buyer prompt sharing, M7 or commit/push is authorized.


2026-11-07 M6 review clarification: user requested a booking-app-like experience and supplied partial human evaluation judgments. After explicit follow-up, user reaffirmed strict confirmation before expiry. Existing late-payment compensation and booking-time snapshots remain accepted; no commercial BookMyShow terms, real payment integration or M7 permissions were adopted. [Review disposition](testing/m6-booking-practice-review.md) preserves received judgments separately from frozen model-evaluation labels. V3 regression stopped on source/completeness failure at 49 reservations; buyer generation remains disabled.


2026-11-07 evaluation-rubric clarification: user explicitly selected “Require question-relevant qualifications (Recommended)” after reviewing the concrete V4 proposal. Apply prospectively; frozen prior labels/reports remain unchanged. Require all qualifications needed for the question and implied next action; no change to strict expiry, compensation, checkout phone or snapshot rules. [Accepted rubric](testing/m6-completeness-rubric-review.md). Model generation acceptance still pending; no new booking/M7/spending permissions.


## Gemini provider selection confirmed — 2026-11-07

User explicitly chooses Gemini because local model download/runtime is infeasible. [ADR-009](adr/009-gemini-free-tier-evaluation.md#provider-selection-confirmed--2026-11-07) records Gemini as the M6 provider; local Qwen/Ollama comparison is no longer an active task or prerequisite. Current model/endpoint remains Gemini 3.5 Flash-Lite. This is a provider choice, not a passing quality result: buyer generation, broader privacy acceptance and M6 completion remain pending. Continue RAG/evidence/prompt/abstention work with existing zero-spend limits; no model-weight fine-tuning or paid cloud training is authorized. Ledger stays 66, failed reports stay stopped. Booking rules unchanged.


## M6 completion scope approved — 2026-11-07

After the concrete review package showed 177 passing regressions, 13 Chromium flows, a 120-case inspected source-backed replay and unaccepted Gemini drafts, user explicitly selected **“Complete source-backed M6; defer synthesis (Recommended)”**. [Recorded review](m6-completion-review.md) accepts the delivered source-backed Q&A exit and finite evidence limits; original free-form generation criteria are deferred, not relabeled passed. M6 is Done in this revised scope. Gemini remains selected for later guarded work. No booking rule, bot provider, M7 action, spending, commit or push is approved by this scope decision.

## M9 zero-spend hosted release topology accepted — 2026-12-05

After evaluating Firebase (rejected due to mandatory Blaze billing and paid Cloud SQL), all-on-Vercel (rejected due to daily-only Hobby Cron and NestJS/worker mismatch), and free/low-cost hybrid architectures from scratch, the user selected **Option A with free platform hostnames** and authorized starting from Phase 1. [ADR-010](adr/010-hosted-release-topology.md) and the [M9 release plan](m9-hosted-rollout.md) record the accepted topology: Vercel Hobby (`apps/web` + distinct `.vercel.app` widget hostname) + Render Free Docker Web Service (NestJS API + opt-in co-located recovery worker) + Supabase Free PostgreSQL (Supavisor Session Pooler IPv4 + TLS) + Cloudflare Turnstile Free. All prior booking, security, zero-spending, default-off Redis, and extractive-only M6 policy invariants remain unchanged. No paid billing, cloud provisioning, commit, or push is authorized by local preparation alone.

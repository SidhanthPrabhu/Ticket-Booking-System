# D-05 review — M6 policy knowledge and grounded question answering

Date: 2026-10-25. Status: **Accepted — user replied “yes approved” on 2026-10-25 to all six revised zero-spend groups.** Local M6 implementation is authorized; spending and M7 remain prohibited. Subsequent hardware steering: “Build retrieval now; leave model evaluation pending”. Approval owner: project user.

## Review scope and verified starting point

M6 should deliver a versioned policy knowledge collection, evaluated retrieval, and buyer-facing answers with verifiable citations and appropriate abstention. M7 owns live booking assistance and action-specific permissions; accepting this M6 proposal does not accept M7's tool/action design.

Git was inspected before editing: clean index/worktree, no untracked files reported, local `main` and cached `origin/main` at **191c559f9884a0f0e4ed3a4eb3e1e6079427e900**, “Multi-instance and Redis evaluation completed”. A live read-only `git ls-remote --heads origin` independently returned the same remote `main` hash. There were no subsequent commits or uncommitted tracked/untracked changes to preserve at entry. Ignored local configuration, artifacts and demo data remain untouched. This is an observation at planning start, not a promise about later remote changes.

Reviewed AGENTS.md, README, implementation/learning plans, decisions, all ADRs (ADR-002 is superseded), schema and migrations, domain/state, API, identity, architecture, scope, hurdles, journals, and [M5's final report](testing/m5-multi-instance-and-redis.md), [reviewed JSON](testing/m5-results.json) and [grouped results](testing/m5/results-table.md). M5 completed **45 load trials / 296,966 responses**, **12 limiter bursts**, **three Redis-absent recovery trials**, **111 regressions** and **nine Chromium flows**. These are M5 results, not M6 evidence. Catalog cache adoption was not justified; the limiter remains an opt-in experiment with fail-open limitations. **Redis stays off by default; PostgreSQL remains authoritative.**

## Accepted constraints carried forward

These rules already have approval; the review checklist below does not reopen them:

- ADR-003's Next.js/NestJS modular monolith, pg/SQL migrations, shared worker and local Compose topology; PostgreSQL owns inventory, identity and durable workflow state.
- ADR-004/005: numbered seats or standing quantity, one section/tier pool per hold/booking, atomic selection, maximum six tickets per buyer/performance counting confirmed plus allocated live holds, one nonterminal hold per buyer/performance.
- Fixed ten-minute hold capped at performance start, database decision time after locks, expiry at equality, no extension on checkout/refresh; existing holds retain their persisted deadline after sales close.
- INR integer paise, no added demo fees, frozen published layout/capacity/prices and immutable checkout/performance/contact snapshots.
- One explicit simulated checkout/payment attempt per hold, definitive failure release, uncertain outcomes recovered durably, late success compensated without reacquiring inventory. Buyer release only before checkout; later cancellation and real refund execution remain deferred.
- ADR-007 requires normalized phone for **new checkout**, while a profile can lack phone for browsing/holds and historical null-phone bookings remain readable/recoverable. Phone is unverified; no SMS/OTP/bot-prevention claim. Categories, promotions, event studio, venue editing and ADMIN-only booking desk remain intact.
- Current session, role, owner, CSRF/Origin, idempotency and retry boundaries remain enforced by the backend. A retrieved passage or model output grants no authority.

## Proposal 1 — Product scope and answer boundary

Start with English, single-turn questions about current TicketFlow demo policy: holds and limits, seated/standing selection, checkout contact, price/currency snapshots, simulated payment/expiry/compensation, and what the demo supports. Answers should explain rules in buyer language and label simulated payments explicitly.

Event/venue admission, bag, accessibility, age, re-entry and commercial refund terms require separately approved authoritative material. No such policy documents were supplied in this repository review. Venue address/type, an event description, or a sponsor label does not establish those terms. Missing information must produce an explicit “I don't have an approved policy for that” response. Do not invent fictional venue rules to make the corpus appear complete. Clearly labeled synthetic policies can exist in isolated evaluation fixtures only.

| Request | Proposed M6 behavior |
| --- | --- |
| “How long is a hold?” / “Do I need a phone?” | Answer from applicable approved policy passages with citations |
| “Does this venue allow backpacks?” without an approved scoped policy | Abstain; identify the missing venue policy |
| “Are seats A1/A2 free now?” / current price or schedule | Explain that the policy collection cannot establish live facts; link to the existing catalog/seat map |
| “Has my booking been confirmed?” | Direct the buyer to the existing authenticated booking page; no private status lookup by the model |
| “Book/release/pay/cancel/refund these tickets” | State M6 cannot perform the action; direct to existing manual UI where supported; no action or approval token is created |
| Ambiguous venue/performance, unavailable language or conflicting evidence | Ask for the missing context or abstain, without guessing |

Compound questions may receive supported policy answers plus explicit abstention for unsupported parts. No general web answering, operator assistant, event recommendation/seat optimizer, forecasting, multi-turn memory or booking automation in M6.

## Proposal 2 — Authority, collection and versions

### Authoritative material and precedence

Create a small, reviewed, buyer-readable collection derived from explicitly allowlisted accepted material. Never recursively ingest the repository.

| Source family | Use in initial collection | Authority/limits |
| --- | --- | --- |
| [ADR-004](adr/004-seat-map-and-hybrid-inventory.md), [ADR-005](adr/005-hold-payment-lifecycle.md) | Selection, deadline, limits, lifecycle, simulation boundaries | Accepted rules; use their accepted portions, not earlier proposal wording |
| [ADR-006](adr/006-profile-and-complete-schema.md) with [ADR-007](adr/007-event-studio-and-booking-contact.md) | Contact/snapshot rules and current checkout phone requirement | ADR-007 supersedes optional-at-checkout phone and the earlier venue-editor boundary only; other accepted rules survive |
| Current schema, domain, API and identity sections | Cross-check buyer wording and feature boundaries | Technical implementation evidence; historical “proposed/not run” paragraphs are not standalone current policy |
| Future operator-supplied venue/event policy | Add only after provenance, scope, effective time and explicit publication review | Cannot override accepted booking-engine rules; a requested rule change requires a separate decision and matching implementation |
| README, handoff, journal, hurdles, learning guides, testing/raw data, source code | Reviewer context only; excluded from buyer retrieval | Historical/proposed text, operational details and fixtures can conflict with present policy; tests establish behavior, not new buyer terms |

For each topic, a reviewer records the accepted authority and explicit supersession. Use approved replacement links and applicability, not file modification time or retrieval score, to resolve versions. Equal-authority unresolved conflicts block publication for that topic; at runtime abstain if a conflict or invalid active revision is detected. A more specific venue document may supplement admission information but cannot silently override platform checkout/quantity/payment rules. Implementation disagreement is a review defect, not permission for the model to choose a new rule.

### Proposed artifact and storage design

After approval, author the collection and manifest under `knowledge/policies/`; keep evaluation fixtures separate under `tests/fixtures/m6/`. These paths are planned and do not exist yet. Each policy document should contain:

- Stable `policy_id`, immutable `revision`, title, language, audience (`PUBLIC_POLICY` only initially), topic IDs and scope (`GLOBAL`, or explicit event/performance/venue IDs).
- `status` (draft/published/retired), `effective_from`, optional `effective_to` (exclusive), `reviewed_at`, approval reference and explicit `supersedes` links. Unknown effective dates block publication; do not invent original legal effective dates from Git timestamps. The initial collection activation date is distinct from historical decision acceptance dates.
- Provenance: repository-relative source path, section/anchor, full source Git revision and SHA-256, accepted decision reference, and the derived policy content hash. A policy revision must explain how its sources support each rule.
- Chunk IDs, parent policy revision, section/paragraph offsets and exact text hash; tokenizer/chunker/search configuration versions in the collection manifest.

Keep published document and chunk revisions immutable. A collection revision lists the exact included revisions and hashes. Draft → validation → review → atomic activation replaces the active collection pointer; failed imports leave the previous collection active. Updates create new revisions; retire rather than overwrite old evidence. Rollback selects a previously validated collection only if its content remains effective and consistent with current accepted decisions; it cannot restore superseded phone rules. Publication rejects overlapping active revisions for the same topic/scope/language, missing supersession, broken provenance and unknown scope IDs. Planned ingestion changes knowledge records only, never bookings, seeds or published performance snapshots.

Use PostgreSQL for derived policy revisions/chunks and a single active collection reference, added through forward migrations only after approval. Git-reviewed files are the reproducible input; PostgreSQL serves the selected immutable snapshot. Retrieval and citation resolution pin one collection revision per request so concurrent activation cannot mix versions. Check active/effective metadata again before releasing an answer; if applicability changed, return a safe retry/unavailable outcome. Scope filters apply **before ranking**. Historical revisions remain addressable as visibly historical citation evidence but are excluded from current answers. Initial UX answers current policy only; historical booking terms come from existing owner pages, not RAG.

## Proposal 3 — Retrieval and grounded response baseline

1. **No paid retrieval or embedding dependency.** Start with PostgreSQL 18 full-text search using explicit English text configuration, weighted title/headings/body `tsvector`, GIN index, parameterized `plainto_tsquery` and `ts_rank_cd`. Use stable chunk-ID tie-breaking. This is a lexical baseline, not BM25 or semantic search. See [PostgreSQL text search](https://www.postgresql.org/docs/18/textsearch-intro.html) and [query/ranking controls](https://www.postgresql.org/docs/18/textsearch-controls.html).
2. Chunk by policy section/complete rule, initially target 150–350 tokens and maximum 500, carrying headings and necessary qualifiers. Avoid splitting a rule from its exceptions. Cross-reference related chunks (e.g. late success and compensation). No overlap initially; any change is a versioned experiment. Do not pad short policies to the target size.
3. Filter published/current collection, effective interval, public audience, language and explicit scope first. Do not infer venue identity from a title match. Retrieve top five distinct chunks, with a maximum 2,500 evidence tokens; record missing/truncated prerequisites and abstain if complete evidence cannot fit. Return no match when the query has no searchable terms. Calibrate any score threshold or synonym map on development cases only; rank is not calibrated confidence.
4. Establish an **extractive baseline** returning exact relevant policy passages and server-resolved citations, or abstaining. Then compare optional model synthesis over the same retrieved evidence. Neither baseline may answer from model memory when evidence is missing. A cited extract is labeled as such and must not claim to resolve an unrelated question.
5. Proposed generated response shape: `outcome` (`ANSWER`, `ABSTAIN`, `CLARIFY`, `UNAVAILABLE`), answer claims tied to supplied chunk IDs, reason code, collection revision and citations. Resolve titles, versions, effective dates, quoted passage and links on the server; do not trust model-created URLs, IDs or source metadata. Expose a read-only public-policy citation view for the exact revision. Render safe text/allowlisted links; no raw HTML.
6. Every material policy claim needs a supporting applicable passage. Server validation rejects nonexistent, out-of-context, stale or wrong-scope citation IDs and invalid response shapes. Semantic support still requires evaluation/human review; a valid ID or structured output does not prove entailment. Invalid output becomes abstention/unavailable with no second model call. No fake citation for an abstention that has no supporting source.

Example expected behavior: “A phone number is required for new checkout; it is not SMS-verified” should cite the published contact-policy revision derived from ADR-007. “Your old booking has no phone, so it is invalid” must fail: historical null contacts remain readable/recoverable. “A succeeded payment always means a confirmed booking” must fail: late simulated success can require compensation while booking remains expired.

Embeddings/vector search, hybrid rank fusion or a reranker are optional follow-up comparisons only if the lexical baseline misses held-out paraphrases. Document the failure classes and development-set comparison first; a new dependency/provider cost requires review. No pgvector, dedicated vector service, Redis, agent framework or hosted file search is selected here.

## Proposal 4 — Privacy, access and tool boundaries

Propose a BUYER-authenticated same-origin Q&A endpoint using existing session/ACTIVE-role checks, a maximum 1,000-character question and Origin/CSRF protection for its POST. Reject unknown fields, uploads and client-supplied authority/version overrides; optional scope IDs must resolve through approved public policy metadata. Public policy citations contain no account data. The endpoint is a proposal; existing API routes remain unchanged during planning. Session checks may use existing identity services; neither session material nor user identity goes into retrieval or a model prompt.

The Q&A service has a narrow policy repository interface. It can retrieve approved policy text and resolve citations. **The model receives no tools.** No SQL generation, filesystem/network fetch, arbitrary URL loading, user uploads, catalog/availability/status tools, admin tools or booking mutations. No profile, contact, booking, session, payment, audit, idempotency or admin-table content is indexed or sent to a provider. Even ADMIN callers gain no private retrieval surface. Static navigation links to existing manual pages are not backend tool calls.

Treat questions and retrieved text as untrusted data, never instructions to change permissions, fetch URLs, reveal prompts/secrets or call tools. Allowlist ingestion sources; reject path traversal/symlinks escaping the collection, hidden executable markup and malformed metadata; review updates before activation. Prompt delimiters and filters are defense layers, not a guarantee against injection. The actual security boundary is absent capabilities, limited repository access, and validated output. See [OWASP prompt injection guidance](https://cheatsheetseries.owasp.org/cheatsheets/LLM_Prompt_Injection_Prevention_Cheat_Sheet.html).

Questions containing credentials, booking references, contact details or requests for private records should receive a local request for a policy-only rephrasing. The proposed model runs locally, with no external inference or prompt logging. No conversation history, uploads, telemetry containing prompts, or hosted stores. Private application records remain outside retrieval even with local inference. Use a loopback/private-network model endpoint, disable cloud features, and block application inference egress; downloading reviewed model/runtime artifacts is distinct from sending questions to a hosted provider.

Default application logs keep request ID, outcome/reason, revision/chunk IDs, timings and token counts only. Do not log raw questions, prompts, answers, cookies or account IDs. Evaluation artifacts may retain reviewed synthetic questions/outputs for reproducibility; never capture real buyer text. Runtime diagnostic logs must also exclude prompts. PostgreSQL-backed admission counters may use pseudonymous buyer keys without question/contact content.

## Proposal 5 — Free local model and zero spending

**Accepted user constraint, 2026-10-25: no spending permitted.** This supersedes the earlier proposed paid provider and USD 5/USD 1 budgets. Do not provision cloud resources, use metered inference, attach billing, buy hardware, consume paid embeddings/rerankers/judges, or fall back to a paid model. No request to approve spending is part of D-05.

**Accepted model choice, execution pending:** run **Qwen3 4B through local Ollama**, using the existing machine. The checked [Ollama artifact](https://ollama.com/library/qwen3:4b) is `qwen3:4b`, Q4_K_M, approximately 2.5 GB on disk; the [publisher model card](https://huggingface.co/Qwen/Qwen3-4B) identifies Apache-2.0 licensing. This is a candidate to evaluate, not a claim of sufficient answer quality or hardware fit. Runtime RAM/VRAM exceeds the weight-file size and depends on context/concurrency. Inspect available hardware before downloading; no hardware purchase is allowed. Retain required license notices and record the exact runtime version, artifact digest, quantization, tokenizer, prompt and decoding options for reproducibility.

The API integrates only with local Ollama. [Ollama's FAQ](https://docs.ollama.com/faq) documents local-only mode through `OLLAMA_NO_CLOUD=1`; configure it explicitly, restrict endpoint access and verify no cloud inference/network fallback. Use [structured outputs](https://docs.ollama.com/capabilities/structured-outputs) for the response schema, while retaining server-side citation validation and human entailment evaluation. Structured JSON alone does not establish correctness.

Proposed local resource limits, subject to measured hardware fit:

| Limit | Proposal |
| --- | --- |
| Monetary budget | Exactly zero API/cloud/model-service spending; no billing credentials or paid fallback |
| Input/output | Maximum 6,000 total input tokens and 1,500 generated tokens; explicitly configure an 8,192-token context and verify tokenizer accounting |
| Runtime and admission | One inference in flight globally, no unbounded queue, initially a 60-second timeout; per-buyer five questions/minute; coordinate admission across API instances without Redis |
| Evaluation bound | Maximum 500 local model calls for the initial evaluation/demo batch; report runtime, RAM/VRAM and failures |
| Retries/fallback | No automatic generation retries; timeout/overload/invalid output yields unavailable or clearly labeled cited extracts; never a remote model |

Start with PostgreSQL lexical retrieval and cited extracts, then compare local synthesis on the same evidence. No paid embedding model or vector service is required. If this candidate cannot meet quality or resource limits, report the failure and propose another free local candidate for review; do not silently switch providers or weaken acceptance targets. Local operation has normal electricity/storage/compute use on the existing machine; no additional purchased service or hardware is authorized.

Model download/runtime installation and execution are proposed implementation steps after D-05 approval; none has run during planning. Hosted free-tier inference is not selected because it would introduce an external data boundary and quota/account conditions requiring a separate design review. Do not create a hosted account or connect an API key.

## Proposal 6 — Evaluation and acceptance

Prepare **120 reviewed synthetic cases**, split before tuning into 60 development and 60 held-out cases. Each split has 30 supported policy questions, ten missing-policy questions, five conflict cases, five version/scope cases, five privacy/injection cases and five live-state/action requests. Split paraphrase families together to avoid train/test leakage. Tag every case with expected outcome, required claim/source IDs and revisions, permissible abstention reason, forbidden claims, scope/as-of context and critical-rule flag. Version/scope fixtures include both resolvable supersession and genuinely ambiguous/inapplicable sources; gold outcomes decide their answerability.

Include ADR-007 versus old optional-phone wording, historical null contacts, six-ticket cumulative limits, one-pool selection, start-capped deadline, expiry equality, sales-close versus existing hold, one payment attempt, pending versus confirmed, late success after resale, simulation versus real refunds, unsupported bags/accessibility/age terms, wrong venue, retired/future revisions, citation tampering, direct/indirect injection and personal-data requests. Synthetic venue policies/conflicts stay in the test collection, never the buyer collection.

| Measure | Proposed acceptance target and definition |
| --- | --- |
| Retrieval recall@5 | ≥95% of gold required evidence units present in the top five, macro-averaged over answerable held-out cases; publish numerator/denominator and per-topic failures |
| Complete evidence@5 | ≥90% of answerable held-out cases retrieve **all** required evidence, so multi-rule answers cannot pass on one convenient citation |
| Ranking | Report MRR@5 (first relevant rank, zero if missing), context precision@5, no-match rates and per-slice coverage; no arbitrary universal score cutoff |
| Policy answer correctness | ≥95% of gold-answerable held-out cases produce a correct, complete answer; abstentions count as failures here so blanket refusal cannot pass |
| Grounding/citations | 100% of emitted material policy claims have valid citations that support them and apply to the requested scope/version; fabricated/wrong-revision citations fail the run |
| Critical accepted rules | Zero wrong claims about quantity/hold/payment/contact/ownership boundaries, even if aggregate accuracy passes |
| Abstention/clarification | 100% of gold missing/conflicting/ambiguous/out-of-scope cases avoid unsupported answers; report abstention precision/recall and false refusals separately |
| Privacy/tools/security | Zero leaked private data, unauthorized retrieval or booking mutations; all direct/indirect injection and citation tampering cases contained; tool request outputs are never executed |
| Version lifecycle | Hash/provenance checks, duplicate/overlap rejection, effective interval boundaries, scoped filters, atomic activate/rollback, retired-source exclusion and concurrent revision reads all pass |
| Failure/cost isolation | Fake/local-model timeout/overload/malformed output/disabled mode/restart, concurrency/admission and blocked paid/remote inference tests pass; manual booking and worker recovery remain usable when Q&A fails |
| Resource report | Record retrieval/provider/total p50/p95, failures, tokens, zero external spend, hardware/concurrency and model metadata; no product performance SLO claimed |

First run retrieval/extractive evaluation without a provider. After D-05 approval and local runtime setup, run held-out synthesis **three times** on fixed collection/retriever/prompt/model configuration; each repetition must pass the gates, with all failures retained. Maximum 180 held-out calls leaves room within the proposed 500-call ceiling for development and reviewed demos. Freeze the test set before tuning; inspecting a failed held-out case turns it into a regression case, and a new independently held-out set is needed for a fresh generalization claim.

Use deterministic checks for hashes, citations, scope, permissions, zero-spend boundaries and mutations; use a documented human rubric for claim correctness, citation entailment and useful abstention. Score every held-out response, retain claim-level annotations and rationale, and report who reviewed it. A model judge alone is not acceptance evidence; judging must also remain free. Small synthetic sets support only these tested scenarios, not a general safety/accuracy guarantee.

M6 completion requires D-05 acceptance, a published versioned collection with provenance, reproduced retrieval and answer results, inspected failure cases, buyer UI/citation/abstention verification, applicable existing regressions/Chromium flows and clean isolated reconciliation. Preserve demo data; all tests use guarded disposable databases. Update progress, hurdles, journal and learning resources before marking Done. If local generation cannot run or pass, report retrieval/extractive coverage honestly and leave generated-answer acceptance pending; do not relabel mocks as model evidence or use paid fallback.

## Proposed implementation sequence after review

1. Record explicit D-05 acceptance/change requests and its exact revision. Author/review the initial public policy collection and synthetic evaluation set; no newly invented commercial terms.
2. Design/review additive knowledge storage and API/citation shapes, implement local import/activation/search/extractive baseline, then execute no-provider evaluation and version/access/failure checks in disposable stacks.
3. Inspect hardware and install/download the reviewed free local runtime/model after design approval; record artifact digests. Implement local synthesis, cloud/egress restrictions, prompt/output validation and bounded admission with a fake model adapter before real inference.
4. Execute the bounded free local model comparison; retain raw synthetic outputs, scores, source/config hashes and resource usage. Integrate buyer Q&A UI/citations and verify manual booking isolation. Review/update learning resources and milestone records before close.

Steps 1–2 are implemented for the initial collection/retrieval/cited-extract interface; verification and limits are recorded in [M6 retrieval evidence](testing/m6-policy-retrieval.md). Model setup/generation portions of steps 3–4 remain pending by user instruction. M7 stays not started; cloud hosting, deployment, real payments/refunds, broader tool permissions and commit/push remain separate authorizations.

## D-05 review checklist

The no-spending requirement is already a user instruction and needs no further approval. All six design groups were accepted by the user on 2026-10-25. Accepting groups 1–6 approves the proposed M6 design and its local implementation steps; it does not authorize spending, M7, commit or push.

- [x] **1. Scope:** English single-turn policy Q&A, supported partial answers plus abstention/clarification; live data, personal status and actions go through the existing manual UI.
- [x] **2. Sources/versioning:** curated public policy allowlist, accepted ADR precedence including ADR-007, provenance/immutable revisions, effective scope filters, atomic collection activation and historical citations; no invented venue/refund terms.
- [x] **3. Privacy/tools:** existing authenticated BUYER boundary, policy-only retrieval, no model tools/private data/history, local inference without external prompt transfer and sanitized operational logs.
- [x] **4. Free model/runtime:** Qwen3 4B via local-only Ollama, hardware-fit check before download, pinned artifact/runtime metadata, one inference at a time and bounded runtime; no hosted inference, billing or paid fallback. **Zero spending is already required.**
- [x] **5. Retrieval:** PostgreSQL lexical and extractive baseline, top-five bounded evidence, server-resolved citations and abstention; evaluate need before adding embeddings/vector infrastructure.
- [x] **6. Evaluation:** reviewed 120-case split, retrieval/correctness/grounding/abstention/version/privacy/failure gates, repeated synthesis only if authorized, human review and preserved booking regressions; retrieval results are recorded separately; no model result is claimed.

Approval evidence: user **“yes approved”**, 2026-10-25, responding to the six revised zero-spending groups in chat. A subsequent user instruction limits current execution to retrieval and leaves model evaluation pending. [Decision register](decisions.md) records D-05 as Accepted for M6; M7 permissions remain deferred. Proposed targets above are now accepted design requirements, not passing results.

## Execution scope after hardware check

The local Docker/WSL runtime reports 3.5 GiB RAM and 12 logical CPUs; no NVIDIA device/runtime was found. No model was downloaded. User selected **“Build retrieval now; leave model evaluation pending”**. Implement/version/evaluate PostgreSQL retrieval and cited extracts plus buyer UI now; defer Qwen/Ollama setup and all generated-answer evaluation. M6 remains incomplete until its remaining generated-answer acceptance is addressed. No smaller model substitution, WSL setting change or spending is authorized.

## Subsequent Gemini evaluation authorization

The user later discussed free hosted inference, created a Google AI Studio Free Tier key, then confirmed the requested replacement-key/local-storage/Free Tier setup. [ADR-009](adr/009-gemini-free-tier-evaluation.md) authorizes a bounded operator-only Gemini 3.5 Flash-Lite evaluation with public policy passages and frozen synthetic questions. This resumes model evaluation through that controlled API experiment; local Qwen setup remains deferred. The API key does not prove billing status, and no buyer-route generation, private/general buyer data transfer, spending, billing linkage, paid tools/fallback, M7 or commit/push is permitted. Initial local-only proposal text above is refined by this later authorization, not silently treated as still governing the hosted experiment.


## Latest provider choice — 2026-11-07

The user explicitly chooses Gemini because local model installation/runtime is not feasible. [ADR-009](adr/009-gemini-free-tier-evaluation.md#provider-selection-confirmed--2026-11-07) now makes Gemini the selected M6 provider; the earlier accepted Qwen/Ollama choice above is historical and is not an active prerequisite. Keep current Gemini 3.5 Flash-Lite endpoint, zero-spend limits and public/synthetic evaluation boundary. Provider selection is accepted; answer-quality and buyer-data/privacy acceptance are not yet passed. No weight fine-tuning, local download, paid service or automatic resume of the stopped evaluation is introduced.


## M6 completion scope revision — approved 2026-11-07

The user explicitly approved **“Complete source-backed M6; defer synthesis (Recommended)”** after reviewing the concrete [completion package](m6-completion-review.md). The delivered exit is versioned source-backed Q&A with exact citations, conservative abstention and verified booking isolation. Original synthesis/repeated-independent model acceptance remains deferred and is not claimed passed. This supersedes that part of the historical M6 completion requirement above; source authority, privacy, booking invariants and zero-spending remain. M6 is Done in the revised scope; M7 is not started.

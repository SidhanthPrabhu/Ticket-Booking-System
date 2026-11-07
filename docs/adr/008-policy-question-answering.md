# ADR-008: Versioned policy question answering with zero spending

Date: 2026-10-25. Decision: D-05 (M6 only). Status: **Accepted**.

## Approval and scope

The user replied **“yes approved”** to the six revised groups in [D-05](../m6-d05-review.md): policy Q&A scope, authoritative/versioned sources, privacy/no-tools boundary, free local model/runtime, PostgreSQL retrieval baseline, and evaluation requirements. The explicit instruction **no spending permitted** supersedes the earlier paid-model/budget proposal. Booking decisions in ADR-004–007 are preserved, including required new-checkout phone and historical null-contact recovery.

After hardware inspection found 3.5 GiB RAM available to Docker/WSL and no NVIDIA runtime, the user selected **“Build retrieval now; leave model evaluation pending”**. This limits current execution; it does not approve a smaller model, machine setting change or hosted fallback.

## Decision

Use a curated public policy collection with immutable revisions, source hashes/accepted-decision provenance, explicit supersession/effectivity/scope, atomic PostgreSQL activation and exact citation views. Begin with English PostgreSQL lexical retrieval and clearly labeled source extracts. Unsupported or conflicting policies require abstention or clarification. Historical repository text is reviewer context rather than an automatically ingested corpus.

Policy questions require existing authenticated BUYER/ACTIVE/session and CSRF/Origin controls. The service receives only policy text and has no booking tools, private-record access, uploads, arbitrary URL fetching, model instructions that grant permissions, or external inference. Manual booking and worker recovery remain independent of knowledge import/Q&A failures. Redis remains disabled by default.

Qwen3 4B via local-only Ollama is the accepted generation candidate, with hardware/resource checks and no paid fallback. Setup, downloads, inference and generated-answer evaluation are **pending by user instruction**. Current implementation therefore contains no model adapter or model service. All model/embedding/reranker/judge/cloud spending is prohibited.

## Consequences and evidence boundaries

Source extracts can be reproduced and checked without a model, but do not establish generated synthesis quality. Retrieval recall, relevant context, abstention and authorization need separate evidence. Small synthetic splits do not prove general production accuracy; inspecting failed held-out cases consumes that holdout for future tuning claims. Full M6 completion still requires addressing the pending generated-answer acceptance and remaining evaluation/review gaps. M7 permissions, commit and push remain unapproved.

The [M6 retrieval evidence](../testing/m6-policy-retrieval.md) records executed results and known limits; acceptance of this ADR is not a passing test result.

## Later controlled API evaluation

After discussing free hosted inference, the user configured a replacement Google AI Studio Free Tier key locally and confirmed completion of the requested setup. [ADR-009](009-gemini-free-tier-evaluation.md) records the narrowly authorized public/synthetic Gemini evaluation. This revises local-only generation selection for that experiment; the buyer route remains extractive, spending stays prohibited, and no private/general buyer inference or M7 permission is implied. The earlier local-model deferral remains historical context.


## Revised M6 exit accepted — 2026-11-07

User explicitly approved [source-backed M6 completion](../m6-completion-review.md), with buyer-facing free-form Gemini synthesis deferred. Versioned exact-source Q&A is the shipped scope; model-generation quality has not passed. Preserve prior experiment results, accepted booking rules and chosen Gemini provider. M7 remains unstarted. [Final verification](../testing/m6-completion-evidence.md) records the executed evidence and finite known-case limitations.

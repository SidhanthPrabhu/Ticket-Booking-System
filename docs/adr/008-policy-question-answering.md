# ADR-008: Versioned Policy Question Answering

- **Status:** Accepted
- **Decision:** Store approved buyer policy passages as immutable, SHA-256 hash-verified PostgreSQL collections (`policy_collections`, `policy_chunks`, `policy_active`) imported via an operator CLI (`npm run policies:publish`), with provenance verified against `docs/adr/004`–`007`. Serve buyer questions via scoped English `tsvector` retrieval and conservative topic routing, defaulting to extractive cited passages (`POLICY_SYNTHESIS=off`) with opt-in guarded Gemini synthesis (`POLICY_SYNTHESIS=gemini`) and deterministic fallback to verified source extracts.
- **Rationale:** Keeps policy answers grounded in versioned, auditable sources with zero booking-write capabilities, zero mandatory external LLM cost, and safe abstention on out-of-scope or private queries.
- **Consequences:** Policy updates require publishing a new immutable collection revision; existing revisions remain readable as historical citations.

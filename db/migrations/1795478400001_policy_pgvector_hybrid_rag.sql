-- Up Migration
-- Enable pgvector for hybrid lexical + dense semantic policy retrieval, and add durable
-- daily synthesis call budgets for bounded external LLM usage.
CREATE EXTENSION IF NOT EXISTS vector;

ALTER TABLE policy_chunks
  ADD COLUMN embedding vector(768),
  ADD COLUMN embedding_model text;

CREATE INDEX policy_chunks_embedding_hnsw_idx
  ON policy_chunks
  USING hnsw (embedding vector_cosine_ops)
  WITH (m = 16, ef_construction = 64)
  WHERE embedding IS NOT NULL;

CREATE TABLE policy_synthesis_budgets (
  budget_day date PRIMARY KEY,
  call_count integer NOT NULL CHECK (call_count > 0),
  updated_at timestamptz NOT NULL DEFAULT clock_timestamp()
);

ALTER TABLE policy_synthesis_budgets ENABLE ROW LEVEL SECURITY;

DO $$
DECLARE
  role_name text;
BEGIN
  FOREACH role_name IN ARRAY ARRAY['anon', 'authenticated'] LOOP
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = role_name) THEN
      EXECUTE format('REVOKE ALL ON TABLE policy_synthesis_budgets FROM %I', role_name);
    END IF;
  END LOOP;
END $$;

-- Down Migration
DROP TABLE IF EXISTS policy_synthesis_budgets;
DROP INDEX IF EXISTS policy_chunks_embedding_hnsw_idx;
ALTER TABLE policy_chunks
  DROP COLUMN IF EXISTS embedding_model,
  DROP COLUMN IF EXISTS embedding;

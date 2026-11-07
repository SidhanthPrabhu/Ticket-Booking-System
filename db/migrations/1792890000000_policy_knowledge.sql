-- Up Migration
-- Additive knowledge/operational data; booking records and demo seeds are untouched.
CREATE TABLE policy_collections (
 revision text PRIMARY KEY CHECK(revision ~ '^[a-z0-9][a-z0-9.-]{0,79}$'),
 content_hash char(64) NOT NULL CHECK(content_hash ~ '^[0-9a-f]{64}$'),
 manifest jsonb NOT NULL,
 published_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE TABLE policy_chunks (
 collection_revision text NOT NULL REFERENCES policy_collections,
 chunk_id text NOT NULL,
 policy_id text NOT NULL,
 policy_revision integer NOT NULL CHECK(policy_revision>0),
 title text NOT NULL,
 heading text NOT NULL,
 body text NOT NULL CHECK(octet_length(body) BETWEEN 1 AND 2000),
 content_hash char(64) NOT NULL,
 language text NOT NULL CHECK(language='en'),
 audience text NOT NULL CHECK(audience='PUBLIC_POLICY'),
 topic text NOT NULL,
 scope_kind text NOT NULL CHECK(scope_kind IN ('GLOBAL','EVENT','PERFORMANCE','VENUE')),
 scope_id uuid,
 effective_from timestamptz NOT NULL,
 effective_to timestamptz,
 provenance jsonb NOT NULL,
 related_ids text[] NOT NULL,
 search_vector tsvector NOT NULL,
 PRIMARY KEY(collection_revision,chunk_id),
 CHECK((scope_kind='GLOBAL')=(scope_id IS NULL)),
 CHECK(effective_to IS NULL OR effective_to>effective_from)
);
CREATE INDEX policy_search ON policy_chunks USING gin(search_vector);
CREATE INDEX policy_filter ON policy_chunks(collection_revision,language,scope_kind,scope_id);
CREATE TABLE policy_active (
 singleton boolean PRIMARY KEY DEFAULT true CHECK(singleton),
 collection_revision text NOT NULL REFERENCES policy_collections,
 generation bigint NOT NULL DEFAULT 1 CHECK(generation>0),
 activated_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE TABLE policy_request_windows (
 buyer_key char(64) PRIMARY KEY,
 window_start timestamptz NOT NULL,
 request_count integer NOT NULL CHECK(request_count>0)
);
CREATE FUNCTION immutable_policy_artifact() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 RAISE EXCEPTION 'Published policy artifacts are immutable' USING ERRCODE='23514';
END $$;
CREATE TRIGGER immutable_policy_collection BEFORE UPDATE OR DELETE ON policy_collections
 FOR EACH ROW EXECUTE FUNCTION immutable_policy_artifact();
CREATE TRIGGER immutable_policy_chunk BEFORE UPDATE OR DELETE ON policy_chunks
 FOR EACH ROW EXECUTE FUNCTION immutable_policy_artifact();

-- Down Migration
-- Preserve published citation history; use forward migrations.
SELECT 1/0;

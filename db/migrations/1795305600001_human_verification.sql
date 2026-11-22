-- Up Migration
CREATE TABLE consumed_verification_proofs (
 id uuid PRIMARY KEY,
 expires_at timestamptz NOT NULL
);
CREATE INDEX consumed_verification_proofs_expiry_idx ON consumed_verification_proofs (expires_at);

-- Down Migration
DROP TABLE consumed_verification_proofs;

-- Up Migration
CREATE TABLE consumed_concierge_approvals (
 id uuid PRIMARY KEY,
 expires_at timestamptz NOT NULL
);
CREATE INDEX consumed_concierge_approvals_expiry_idx ON consumed_concierge_approvals (expires_at);

-- Down Migration
DROP TABLE consumed_concierge_approvals;

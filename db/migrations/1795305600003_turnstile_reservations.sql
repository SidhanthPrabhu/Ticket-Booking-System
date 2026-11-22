-- Up Migration
CREATE TABLE turnstile_token_reservations (
 token_hash char(64) PRIMARY KEY,
 challenge_id uuid NOT NULL UNIQUE,
 expires_at timestamptz NOT NULL
);
CREATE INDEX turnstile_token_reservations_expiry_idx ON turnstile_token_reservations (expires_at);

-- Down Migration
DROP TABLE turnstile_token_reservations;

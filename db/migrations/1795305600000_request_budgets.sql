-- Up Migration
CREATE TABLE request_budget_windows (
 scope text NOT NULL,
 subject char(64) NOT NULL,
 expires_at timestamptz NOT NULL,
 admitted integer NOT NULL CHECK(admitted > 0),
 PRIMARY KEY (scope, subject)
);
CREATE INDEX request_budget_windows_expiry_idx ON request_budget_windows (expires_at);

-- Down Migration
DROP TABLE request_budget_windows;

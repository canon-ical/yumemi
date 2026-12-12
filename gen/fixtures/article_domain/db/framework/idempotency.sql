-- GENERATED from yumemi framework.idempotency [sha256:b778eb1c3a91] — do not edit
-- Apply this to the app's database before you deploy this version; yumemi does not run it.
-- One row with the resulting response per `Idempotency-Key` of a write request.
-- party is the party of the session or API key; otherwise the browser mark (`browser:<id>`) or `anonymous`.
-- request_hash is the SHA-256 of the Service name and fields (a different body with the same key is 409). result is the response status, type and body.
CREATE SCHEMA IF NOT EXISTS framework;

CREATE TABLE IF NOT EXISTS framework.idempotency (
  party text NOT NULL,
  key text NOT NULL,
  request_hash text NOT NULL,
  result jsonb NOT NULL,
  created_at timestamptz NOT NULL,
  CONSTRAINT idempotency_pkey PRIMARY KEY (party, key)
);
-- cron deletes rows past the retention period (`framework/idempotency_sweep`)
CREATE INDEX IF NOT EXISTS idempotency_created_at ON framework.idempotency (created_at);

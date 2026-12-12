-- GENERATED from yumemi framework.system_nonce [sha256:5fc08682d8d3] — do not edit
-- Apply this to the app's database before you deploy this version; yumemi does not run it.
-- One row per signed HTTP request between apps (nonce, signing time).
-- The primary key refuses a second insert of the same nonce, and that request is rejected as a replay (`framework/system_nonce_take`).
-- Apply before you deploy a shell that declares `systems` or `Lambda` (signed requests fail with 503 until then).
CREATE SCHEMA IF NOT EXISTS framework;

CREATE TABLE IF NOT EXISTS framework.system_nonce (
  nonce text NOT NULL,
  at timestamptz NOT NULL,
  CONSTRAINT system_nonce_pkey PRIMARY KEY (nonce)
);
-- The same statement of the next request deletes rows signed more than 10 minutes ago (`framework/system_nonce_take`)
CREATE INDEX IF NOT EXISTS system_nonce_at ON framework.system_nonce (at);

-- GENERATED from yumemi framework.live_socket [sha256:42363567ee95] — do not edit
-- Apply this to the app's database before you deploy this version; yumemi does not run it.
-- One row per signal connection on Lambda (API Gateway connection id, target, party, token expiry in seconds).
-- `$connect` inserts a connection whose token it checked (`framework/live_socket_put`); a signal looks rows up by target (`framework/live_socket_to`).
-- Apply before you deploy a shell that declares `Lambda` (until then `$connect` does not open, and signals are dropped with one log line).
CREATE SCHEMA IF NOT EXISTS framework;

CREATE TABLE IF NOT EXISTS framework.live_socket (
  connection_id text NOT NULL,
  "to" text NOT NULL,
  party text,
  exp bigint NOT NULL,
  CONSTRAINT live_socket_pkey PRIMARY KEY (connection_id)
);
-- A signal looks up the rows of its target (`framework/live_socket_to`)
CREATE INDEX IF NOT EXISTS live_socket_to ON framework.live_socket ("to");
-- The cron wake looks up expired rows (`framework/live_socket_expired`)
CREATE INDEX IF NOT EXISTS live_socket_exp ON framework.live_socket (exp);

-- GENERATED from yumemi framework.counter [sha256:e021a893f807] — do not edit
-- Apply this to the app's database before you deploy this version; yumemi does not run it.
-- One row per counting window (name, key, window start).
-- Quotas (`server.quotas`, named quota:<name>, calendar-day windows) and Lambda rate limits (named limit:<name>, 1-minute windows)
-- add with the one statement `framework/counter_take`. Apply before you deploy an app that declares `quotas` or a shell that declares `Lambda`.
CREATE SCHEMA IF NOT EXISTS framework;

CREATE TABLE IF NOT EXISTS framework.counter (
  name text NOT NULL,
  key text NOT NULL,
  window_start timestamptz NOT NULL,
  n integer NOT NULL,
  CONSTRAINT counter_pkey PRIMARY KEY (name, key, window_start)
);
-- cron deletes rows whose window started more than 2 days ago (`framework/counter_sweep`)
CREATE INDEX IF NOT EXISTS counter_window_start ON framework.counter (window_start);

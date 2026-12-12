-- GENERATED from yumemi framework.cron_lease [sha256:57b9c79c6985] — do not edit
-- Apply this to the app's database before you deploy this version; yumemi does not run it.
-- One row per cron wake (the 5-field Workers expression, scheduled time).
-- Both targets (Workers and Lambda) insert on the same wake, and only the one that inserts first runs the jobs (`framework/cron_lease_take`).
-- Apply before you deploy a shell that declares `Lambda` (wakes fail to take the lease until then).
CREATE SCHEMA IF NOT EXISTS framework;

CREATE TABLE IF NOT EXISTS framework.cron_lease (
  cron text NOT NULL,
  at timestamptz NOT NULL,
  CONSTRAINT cron_lease_pkey PRIMARY KEY (cron, at)
);
-- cron deletes rows scheduled more than 7 days ago (`framework/cron_lease_sweep`)
CREATE INDEX IF NOT EXISTS cron_lease_at ON framework.cron_lease (at);

-- GENERATED from yumemi framework.blob [sha256:eb4a0b0fab98] — do not edit
-- Apply this to the app's database before you deploy this version; yumemi does not run it.
-- One row per uploaded media (key, uploading party, upload time, attach time).
-- `x.blobs.put` of ★ writes it before media storage, a write Service with `Blob` Args sets the attached mark, and cron deletes
-- rows and media still unattached after `orphan_hours`. Apply before you deploy an app that declares `blobs`.
CREATE SCHEMA IF NOT EXISTS framework;

CREATE TABLE IF NOT EXISTS framework.blob (
  key text NOT NULL,
  party text,
  created_at timestamptz NOT NULL,
  attached_at timestamptz,
  CONSTRAINT blob_pkey PRIMARY KEY (key)
);
-- Looks up unattached rows, oldest first (`framework/blob_sweep`)
CREATE INDEX IF NOT EXISTS blob_unattached ON framework.blob (created_at) WHERE attached_at IS NULL;

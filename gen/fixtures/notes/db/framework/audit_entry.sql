-- GENERATED from yumemi framework.audit_entry [sha256:6f2678ea1a3f] — do not edit
-- Apply this to the app's database before you deploy this version; yumemi does not run it.
-- Entry, medium and client columns on audit rows (0.15.0).
-- medium is session, api_key or mcp; client is the MCP client id (NULL otherwise). Rows of queue consumers have NULL in all 3 columns.
-- Apply before you deploy the 0.15.0 Worker (the generated `framework/audit_entry` writes these columns).
ALTER TABLE framework.audit ADD COLUMN IF NOT EXISTS entry text;
ALTER TABLE framework.audit ADD COLUMN IF NOT EXISTS medium text;
ALTER TABLE framework.audit ADD COLUMN IF NOT EXISTS client text;

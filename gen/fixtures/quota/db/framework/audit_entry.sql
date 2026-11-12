-- GENERATED from yumemi framework.audit_entry [sha256:65609a1718db] — 手で編集しない
-- ▲ app の DB に当てるのは DDL の便。audit の段の行に入口・媒体・client の列(0.15.0)。
-- medium は session・api_key・mcp、client は MCP の client の id(ほかは NULL)。queue の consumer の行は 3 列とも NULL。
-- 0.15.0 の Worker を deploy する前に当てる(生成の `framework/audit_entry` がこの列に書く)。
ALTER TABLE framework.audit ADD COLUMN IF NOT EXISTS entry text;
ALTER TABLE framework.audit ADD COLUMN IF NOT EXISTS medium text;
ALTER TABLE framework.audit ADD COLUMN IF NOT EXISTS client text;

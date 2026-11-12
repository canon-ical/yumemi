-- ★ 札を 1 行。$1 note の id・$2 札の並び(jsonb)・$3 関わる覚え書きの id の並び(jsonb、NULL 可)・$4 at
INSERT INTO app.note_tag(note_id,tags,ids,at) VALUES($1::uuid,$2::jsonb,$3::jsonb,$4::timestamptz);

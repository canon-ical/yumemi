-- ★ 渡した id の題(B1b、List(NoteTitle))。$1 は id の jsonb の並び
SELECT n.title FROM app.note n WHERE n.id IN (SELECT jsonb_array_elements_text($1::jsonb)::uuid) ORDER BY n.title;

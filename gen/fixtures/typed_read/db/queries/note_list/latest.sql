-- ★ 渡した id の覚え書きのうち $2 より後の新しい 1 件(B1a、Option(note.Note))。$1 は id の jsonb の並び
SELECT DISTINCT n.id AS id, n.title::text, n.body_text AS "body_text", n.created_at
FROM app.note n
WHERE n.id IN (SELECT jsonb_array_elements_text($1::jsonb)::uuid)
  AND n.created_at > $2::timestamptz
ORDER BY n.created_at DESC
LIMIT 1;

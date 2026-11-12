-- ★ 題で絞った覚え書きを新しい順に(B1a、List(note.Note))。$1 は題(None は NULL)
SELECT n.id, n.title, n.body_text, n.created_at
FROM app.note n
WHERE ($1::text IS NULL OR n.title = $1)
ORDER BY n.created_at DESC;

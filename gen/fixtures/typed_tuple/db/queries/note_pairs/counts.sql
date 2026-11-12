-- ★ 題ごとの数(B1c、List(#(NoteId, NoteTitle, Int)))。$1 は題(None は NULL)。組は列の位置で写すので、列の名は重ならなければよい
SELECT n.id, n.title, count(*)
FROM app.note n
WHERE $1::text IS NULL OR n.title = $1
GROUP BY n.id, n.title
ORDER BY n.title;

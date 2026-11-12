-- ★ 鍵の覚え書き 1 件(B1a、note.Note)。列は表のまま(`n.*`)で、列の揃いは runtime が見る
SELECT n.* FROM app.note n WHERE n.id = $1::uuid;

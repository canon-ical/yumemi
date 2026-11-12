-- ★ 覚え書きの行を掴む(transaction の先頭)。$1 note の id
SELECT n.id FROM app.note n WHERE n.id=$1::uuid FOR NO KEY UPDATE;

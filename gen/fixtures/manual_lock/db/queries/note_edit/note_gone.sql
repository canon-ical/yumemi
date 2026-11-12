-- ★ 掴んだ行が在るかの確かめ。0 行なら業務の失敗 note_gone。$1 note の id
SELECT true FROM app.note n WHERE n.id=$1::uuid;

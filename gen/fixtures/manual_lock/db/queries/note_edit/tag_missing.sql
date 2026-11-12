-- ★ 入れた札が読めるかの確かめ(偽なら業務の失敗 tag_missing)。$1 note の id・$2 札の並び
SELECT count(*)>0 FROM app.note_tag t WHERE t.note_id=$1::uuid AND t.tags=$2::jsonb;

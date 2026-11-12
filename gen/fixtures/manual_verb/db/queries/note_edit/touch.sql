-- ★ 題を直した印を 1 行。$1 id・$2 at・$3 題・$4 新しい印の id・$5 覚え書き(NULL 可)・$6 回数
INSERT INTO app.note_touch(note_id,at,title,id,memo,count) VALUES($1::uuid,$2::timestamptz,$3,$4::uuid,$5,$6);

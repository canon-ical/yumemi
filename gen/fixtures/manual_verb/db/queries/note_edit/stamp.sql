-- ★ 直した時刻の記録。$1 新しい id・$2 note の id・$3 at
INSERT INTO app.note_stamp(id,note_id,at) VALUES($1::uuid,$2::uuid,$3::timestamptz);

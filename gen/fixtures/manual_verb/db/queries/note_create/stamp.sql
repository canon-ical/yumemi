-- ★ 作った時刻の記録。$1 at・$2 新しい id
INSERT INTO app.create_stamp(at,id) VALUES($1::timestamptz,$2::uuid);

-- ★ 最新の時刻(B1b、Datetime)。行が無ければ 404
SELECT n.created_at FROM app.note n ORDER BY n.created_at DESC LIMIT 1;

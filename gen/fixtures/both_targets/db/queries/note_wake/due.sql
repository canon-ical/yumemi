-- ★ 起床の列挙(B5)。$1 = 起床の予定の時刻(使わない穴は Postgres が 08P01 で断るので、必ず使う)。題が pending の覚え書き
SELECT n.id FROM app.note n WHERE n.title='pending' AND $1::timestamptz IS NOT NULL;

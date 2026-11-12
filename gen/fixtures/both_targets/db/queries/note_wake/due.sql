-- ★ 起床の列挙(B5)。$1 = 起床の予定の時刻。題が pending の覚え書き
SELECT n.id FROM app.note n WHERE n.title='pending';

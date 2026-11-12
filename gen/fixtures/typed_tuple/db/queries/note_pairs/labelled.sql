-- ★ ラベルの組(B1c、Option(pair.Labelled) ── 別名を辿った組)。行が無ければ None。列は字・NULL を持ちうる数・並び
SELECT E'it\'s', max(length(n.body_text)) AS longest, array_agg(n.title ORDER BY n.title) AS titles
FROM app.note n;

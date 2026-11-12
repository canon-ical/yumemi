-- ★ 題で絞った覚え書きの要約(B1b、List(digest.Row))。$1 は題(None は NULL)。列の名は record の欄の名
-- (計算した列は AS か AS の無い別名、`::double precision` は空白を含む型)
SELECT n.id, n.title, n.created_at,
       length(n.body_text) AS words,
       CAST(n.score AS double precision),
       n.pinned IS DISTINCT FROM false AS pinned,
       n.tag,
       n.rank::integer,
       coalesce(n.related, '[]'::jsonb) related,
       n.id AS note,
       n.seen_at::timestamp with time zone AS seen_on,
       n.labels,
       n.owner AS "owner"
FROM app.note n
WHERE ($1::text IS NULL OR n.title = $1)
ORDER BY n.created_at DESC;

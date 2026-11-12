-- ★ 要約の組(B1c、#(Int, Option(Datetime), Bool, Float))。素の組は 1 行を要り、0 行は 404
SELECT count(*) AS total, max(n.created_at) AS newest, count(*) > 0 AS any, avg(length(n.body_text))::double precision AS mean
FROM app.note n;

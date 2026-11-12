-- GENERATED from yumemi framework.counter [sha256:5b4466c1fef6] — 手で編集しない
-- ▲ app の DB に当てるのは DDL の便。数えの窓ごとに 1 行(名, 鍵, 窓の始まり)。
-- 回数の天井(`server.quotas`、名は quota:<名>、暦日の窓)と Lambda の流量の制限(名は limit:<名>、1 分の窓)が
-- `framework/counter_take` の 1 文で足す。`quotas` を宣言した app・`Lambda` を宣言した殻を deploy する前に当てる。
CREATE SCHEMA IF NOT EXISTS framework;

CREATE TABLE IF NOT EXISTS framework.counter (
  name text NOT NULL,
  key text NOT NULL,
  window_start timestamptz NOT NULL,
  n integer NOT NULL,
  CONSTRAINT counter_pkey PRIMARY KEY (name, key, window_start)
);
-- 窓の始まりの 2 日より前の行を cron が消す(`framework/counter_sweep`)
CREATE INDEX IF NOT EXISTS counter_window_start ON framework.counter (window_start);

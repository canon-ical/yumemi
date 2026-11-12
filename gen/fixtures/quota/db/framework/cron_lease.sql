-- GENERATED from yumemi framework.cron_lease [sha256:5cea6193b52c] — 手で編集しない
-- ▲ app の DB に当てるのは DDL の便。cron の起床ごとに 1 行(Workers の 5 欄の式, 予定の時刻)。
-- 両方の指し先(Workers・Lambda)が同じ起床で入れ、先に入れた側だけが仕事を走らせる(`framework/cron_lease_take`)。
-- `Lambda` を宣言した殻を deploy する前に当てる(当てる前の起床は鍵を取れずに落ちる)。
CREATE SCHEMA IF NOT EXISTS framework;

CREATE TABLE IF NOT EXISTS framework.cron_lease (
  cron text NOT NULL,
  at timestamptz NOT NULL,
  CONSTRAINT cron_lease_pkey PRIMARY KEY (cron, at)
);
-- 予定の時刻の 7 日より前の行を cron が消す(`framework/cron_lease_sweep`)
CREATE INDEX IF NOT EXISTS cron_lease_at ON framework.cron_lease (at);

-- GENERATED from yumemi framework.live_socket [sha256:dc59fb1e5de4] — 手で編集しない
-- ▲ app の DB に当てるのは DDL の便。Lambda の合図の接続ごとに 1 行(API Gateway の接続の id, 宛先, party, 札の期限の秒)。
-- `$connect` で札を確かめた接続を入れ(`framework/live_socket_put`)、合図は宛先で引く(`framework/live_socket_to`)。
-- `Lambda` を宣言した殻を deploy する前に当てる(当てる前の `$connect` は開かず、合図は落ちて log に 1 行)。
CREATE SCHEMA IF NOT EXISTS framework;

CREATE TABLE IF NOT EXISTS framework.live_socket (
  connection_id text NOT NULL,
  "to" text NOT NULL,
  party text,
  exp bigint NOT NULL,
  CONSTRAINT live_socket_pkey PRIMARY KEY (connection_id)
);
-- 合図は宛先の行を引く(`framework/live_socket_to`)
CREATE INDEX IF NOT EXISTS live_socket_to ON framework.live_socket ("to");
-- 期限の過ぎた行を cron の起床が引く(`framework/live_socket_expired`)
CREATE INDEX IF NOT EXISTS live_socket_exp ON framework.live_socket (exp);

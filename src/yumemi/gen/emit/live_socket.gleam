//// 合図の接続の表(0.16.0、yumemi-016-c7)── framework が持つ表 `framework.live_socket` の DDL と SQL。`server.targets` に
//// `Lambda` を宣言した app にだけ出す(宣言しない app の生成物は 1 字も変わらない)。設計の正典は tech
//// `_drafts/yumemi-lambda/design.v0.md` の「契約の働き 6」。
////
//// - `db/framework/live_socket.sql` ── 表と索引の DDL。生成器が ▲ として吐き、app の DB に当てるのは DDL の便(鷹野専管)
//// - SQL の既定 `framework/live_socket_{put,to,drop,expired}` ── `sql.mjs` に足す(app に ★ があれば勝つ)
////
//// Lambda の合図は API Gateway の WebSocket で、`$connect` で札を確かめた接続を 1 行入れ(`yumemi/server/live_socket.mjs`)、
//// 合図は宛先の行を引いて `@connections` へ送る。`$disconnect`・Gone・期限の過ぎた行は消す。期限の過ぎた行は cron の起床が
//// 接続を閉じてから消す。

import yumemi/gen/digest
import yumemi/gen/emit/types.{type File, File}
import yumemi/schema

pub fn files() -> List(File) {
  [File(path: "db/framework/live_socket.sql", text: ddl())]
}

pub fn queries() -> List(#(String, String)) {
  let f = schema.framework
  [
    #(
      "framework/live_socket_drop",
      "-- GENERATED from framework.live_socket_drop — do not edit\n"
        <> "DELETE FROM "
        <> f
        <> ".live_socket WHERE connection_id=ANY($1::text[]);\n",
    ),
    #(
      "framework/live_socket_expired",
      "-- GENERATED from framework.live_socket_expired — do not edit\n"
        <> "SELECT connection_id FROM "
        <> f
        <> ".live_socket WHERE exp<=$1::bigint ORDER BY exp LIMIT $2::integer;\n",
    ),
    #(
      "framework/live_socket_put",
      "-- GENERATED from framework.live_socket_put — do not edit\n"
        <> "INSERT INTO "
        <> f
        <> ".live_socket(connection_id,\"to\",party,exp) VALUES($1,$2,$3,$4::bigint)\n"
        <> "ON CONFLICT (connection_id) DO UPDATE SET \"to\"=EXCLUDED.\"to\",party=EXCLUDED.party,exp=EXCLUDED.exp;\n",
    ),
    #(
      "framework/live_socket_to",
      "-- GENERATED from framework.live_socket_to — do not edit\n"
        <> "SELECT connection_id,exp FROM "
        <> f
        <> ".live_socket WHERE \"to\"=$1;\n",
    ),
  ]
}

/// header の hash は DDL の本文から(app の入力に依らない、framework の版で変わる)。
pub fn ddl() -> String {
  let body = ddl_body()
  "-- GENERATED from yumemi framework.live_socket [sha256:"
  <> digest.short(body)
  <> "] — do not edit\n"
  <> body
}

fn ddl_body() -> String {
  let f = schema.framework
  "-- Apply this to the app's database before you deploy this version; yumemi does not run it.
-- One row per signal connection on Lambda (API Gateway connection id, target, party, token expiry in seconds).
-- `$connect` inserts a connection whose token it checked (`framework/live_socket_put`); a signal looks rows up by target (`framework/live_socket_to`).
-- Apply before you deploy a shell that declares `Lambda` (until then `$connect` does not open, and signals are dropped with one log line).
CREATE SCHEMA IF NOT EXISTS "
  <> f
  <> ";

CREATE TABLE IF NOT EXISTS "
  <> f
  <> ".live_socket (
  connection_id text NOT NULL,
  \"to\" text NOT NULL,
  party text,
  exp bigint NOT NULL,
  CONSTRAINT live_socket_pkey PRIMARY KEY (connection_id)
);
-- A signal looks up the rows of its target (`framework/live_socket_to`)
CREATE INDEX IF NOT EXISTS live_socket_to ON "
  <> f
  <> ".live_socket (\"to\");
-- The cron wake looks up expired rows (`framework/live_socket_expired`)
CREATE INDEX IF NOT EXISTS live_socket_exp ON "
  <> f
  <> ".live_socket (exp);
"
}

//// 冪等キー(0.13)── framework が持つ表 `framework.idempotency` の DDL と SQL。
////
//// - `db/framework/idempotency.sql` ── 表と索引の DDL。生成器が ▲ として吐き、app の DB に当てるのは DDL の便
////   (鷹野専管)。`src/server.gleam` を宣言した app には全部吐く(書きの Service への要求がキーを持てば runtime が使う)
//// - SQL の既定 `framework/idempotency_{find,record,repair,sweep}` ── `sql.mjs` に足す(app に ★ があれば勝つ)
////
//// 記録は書きの transaction の先頭に入る(`yumemi/server/runtime.mjs` の finish)。(party, key) の一意の制約が、
//// 並んで来た 2 本目を transaction ごと落とす。古い行は cron が保持期間(既定 24 時間、env
//// `IDEMPOTENCY_RETENTION_HOURS`)の後に消す(`yumemi/server/cron.mjs` の `purgeIdempotency`)。

import yumemi/gen/digest
import yumemi/gen/emit/types.{type File, File}
import yumemi/schema

pub fn files() -> List(File) {
  [File(path: "db/framework/idempotency.sql", text: ddl())]
}

pub fn queries() -> List(#(String, String)) {
  let f = schema.framework
  [
    #(
      "framework/idempotency_find",
      "-- GENERATED from framework.idempotency_find — do not edit\n"
        <> "SELECT request_hash,result FROM "
        <> f
        <> ".idempotency WHERE party=$1 AND key=$2;\n",
    ),
    #(
      "framework/idempotency_record",
      "-- GENERATED from framework.idempotency_record — do not edit\n"
        <> "INSERT INTO "
        <> f
        <> ".idempotency(party,key,request_hash,result,created_at) VALUES($1,$2,$3,$4::jsonb,$5::timestamptz);\n",
    ),
    #(
      "framework/idempotency_repair",
      "-- GENERATED from framework.idempotency_repair — do not edit\n"
        <> "UPDATE "
        <> f
        <> ".idempotency SET result=$3::jsonb WHERE party=$1 AND key=$2;\n",
    ),
    #(
      "framework/idempotency_sweep",
      "-- GENERATED from framework.idempotency_sweep — do not edit\n"
        <> "DELETE FROM "
        <> f
        <> ".idempotency WHERE created_at<$1::timestamptz;\n",
    ),
  ]
}

/// header の hash は DDL の本文から(app の入力に依らない、framework の版で変わる)。
pub fn ddl() -> String {
  let body = ddl_body()
  "-- GENERATED from yumemi framework.idempotency [sha256:"
  <> digest.short(body)
  <> "] — do not edit\n"
  <> body
}

fn ddl_body() -> String {
  let f = schema.framework
  "-- Apply this to the app's database before you deploy this version; yumemi does not run it.
-- One row with the resulting response per `Idempotency-Key` of a write request.
-- party is the party of the session or API key; otherwise the browser mark (`browser:<id>`) or `anonymous`.
-- request_hash is the SHA-256 of the Service name and fields (a different body with the same key is 409). result is the response status, type and body.
CREATE SCHEMA IF NOT EXISTS "
  <> f
  <> ";

CREATE TABLE IF NOT EXISTS "
  <> f
  <> ".idempotency (
  party text NOT NULL,
  key text NOT NULL,
  request_hash text NOT NULL,
  result jsonb NOT NULL,
  created_at timestamptz NOT NULL,
  CONSTRAINT idempotency_pkey PRIMARY KEY (party, key)
);
-- cron deletes rows past the retention period (`framework/idempotency_sweep`)
CREATE INDEX IF NOT EXISTS idempotency_created_at ON "
  <> f
  <> ".idempotency (created_at);
"
}

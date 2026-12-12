//// アプリの間の呼びの nonce(0.16.0、yumemi-016-c10)── framework が持つ表 `framework.system_nonce` の DDL と SQL。
//// 署名付きの HTTP の口(`systemHttp`)を出す app ── `server.systems` か `server.targets` に `Lambda` を宣言した app ──
//// にだけ出す(宣言しない app の生成物は 1 字も変わらない)。設計の正典は tech `_drafts/yumemi-lambda/design.v0.md` の
//// 「契約の働き 7」。
////
//// - `db/framework/system_nonce.sql` ── 表と索引の DDL。生成器が ▲ として吐き、app の DB に当てるのは DDL の便(鷹野専管)
//// - SQL の既定 `framework/system_nonce_take` ── `sql.mjs` に足す(app に ★ があれば勝つ)
////
//// 署名の合った要求の nonce を 1 行入れ(`yumemi/server/system.mjs` の `takeNonce`)、主キーで入れられない 2 回目を同じ要求の
//// やり直しとして断る(401、reason `replay`)。古い行は同じ文で消す(署名の時刻が 10 分より前、窓の 5 分の 2 倍)。

import yumemi/gen/digest
import yumemi/gen/emit/types.{type File, File}
import yumemi/schema

pub fn files() -> List(File) {
  [File(path: "db/framework/system_nonce.sql", text: ddl())]
}

pub fn queries() -> List(#(String, String)) {
  let f = schema.framework
  [
    #(
      "framework/system_nonce_take",
      "-- GENERATED from framework.system_nonce_take — do not edit\n"
        <> "WITH swept AS (DELETE FROM "
        <> f
        <> ".system_nonce WHERE at<$3::timestamptz)\n"
        <> "INSERT INTO "
        <> f
        <> ".system_nonce(nonce,at) VALUES($1,$2::timestamptz) ON CONFLICT DO NOTHING RETURNING 1;\n",
    ),
  ]
}

/// header の hash は DDL の本文から(app の入力に依らない、framework の版で変わる)。
pub fn ddl() -> String {
  let body = ddl_body()
  "-- GENERATED from yumemi framework.system_nonce [sha256:"
  <> digest.short(body)
  <> "] — do not edit\n"
  <> body
}

fn ddl_body() -> String {
  let f = schema.framework
  "-- Apply this to the app's database before you deploy this version; yumemi does not run it.
-- One row per signed HTTP request between apps (nonce, signing time).
-- The primary key refuses a second insert of the same nonce, and that request is rejected as a replay (`framework/system_nonce_take`).
-- Apply before you deploy a shell that declares `systems` or `Lambda` (signed requests fail with 503 until then).
CREATE SCHEMA IF NOT EXISTS "
  <> f
  <> ";

CREATE TABLE IF NOT EXISTS "
  <> f
  <> ".system_nonce (
  nonce text NOT NULL,
  at timestamptz NOT NULL,
  CONSTRAINT system_nonce_pkey PRIMARY KEY (nonce)
);
-- The same statement of the next request deletes rows signed more than 10 minutes ago (`framework/system_nonce_take`)
CREATE INDEX IF NOT EXISTS system_nonce_at ON "
  <> f
  <> ".system_nonce (at);
"
}

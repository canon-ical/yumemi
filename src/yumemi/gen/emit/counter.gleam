//// 窓ごとの数え(0.16.0、yumemi-016-b6)── framework が持つ表 `framework.counter` の DDL と SQL。`server.quotas` か、
//// `server.targets` に `Lambda` を宣言した app にだけ出す(宣言しない app の生成物は 1 字も変わらない)。設計の正典は tech
//// `_drafts/yumemi-lambda/design.v0.md` の「B6 回数の天井」「契約の働き 8」。
////
//// - `db/framework/counter.sql` ── 表と索引の DDL。生成器が ▲ として吐き、app の DB に当てるのは DDL の便(鷹野専管)
//// - SQL の既定 `framework/counter_{give,sweep,take}` ── `sql.mjs` に足す(app に ★ があれば勝つ)
////
//// 回数の天井(`http.mjs` の `quota`)は暦日の窓、Lambda の流量の制限(`target/lambda.mjs` の `limit`)は 1 分の窓で、どちらも
//// `framework/counter_take` の 1 文で数える(`yumemi/server/counter.mjs`)。回数の天井は Service が 5xx で終わった要求の数えを
//// `framework/counter_give` の 1 文で 1 戻す。古い窓の行は冪等キーの掃除と同じ起床で消す(`sweepCounters`、窓の始まりの 2 日より前)。

import yumemi/gen/digest
import yumemi/gen/emit/types.{type File, File}
import yumemi/schema

pub fn files() -> List(File) {
  [File(path: "db/framework/counter.sql", text: ddl())]
}

pub fn queries() -> List(#(String, String)) {
  let f = schema.framework
  [
    #(
      "framework/counter_give",
      "-- GENERATED from framework.counter_give — do not edit\n"
        <> "UPDATE "
        <> f
        <> ".counter SET n=n-1 WHERE name=$1 AND key=$2 AND window_start=$3::timestamptz AND n>0;\n",
    ),
    #(
      "framework/counter_sweep",
      "-- GENERATED from framework.counter_sweep — do not edit\n"
        <> "DELETE FROM "
        <> f
        <> ".counter WHERE window_start<$1::timestamptz;\n",
    ),
    #(
      "framework/counter_take",
      "-- GENERATED from framework.counter_take — do not edit\n"
        <> "INSERT INTO "
        <> f
        <> ".counter(name,key,window_start,n) VALUES($1,$2,$3::timestamptz,1)\n"
        <> "ON CONFLICT (name,key,window_start) DO UPDATE SET n="
        <> f
        <> ".counter.n+1 RETURNING n;\n",
    ),
  ]
}

/// header の hash は DDL の本文から(app の入力に依らない、framework の版で変わる)。
pub fn ddl() -> String {
  let body = ddl_body()
  "-- GENERATED from yumemi framework.counter [sha256:"
  <> digest.short(body)
  <> "] — do not edit\n"
  <> body
}

fn ddl_body() -> String {
  let f = schema.framework
  "-- Apply this to the app's database before you deploy this version; yumemi does not run it.
-- One row per counting window (name, key, window start).
-- Quotas (`server.quotas`, named quota:<name>, calendar-day windows) and Lambda rate limits (named limit:<name>, 1-minute windows)
-- add with the one statement `framework/counter_take`. Apply before you deploy an app that declares `quotas` or a shell that declares `Lambda`.
CREATE SCHEMA IF NOT EXISTS "
  <> f
  <> ";

CREATE TABLE IF NOT EXISTS "
  <> f
  <> ".counter (
  name text NOT NULL,
  key text NOT NULL,
  window_start timestamptz NOT NULL,
  n integer NOT NULL,
  CONSTRAINT counter_pkey PRIMARY KEY (name, key, window_start)
);
-- cron deletes rows whose window started more than 2 days ago (`framework/counter_sweep`)
CREATE INDEX IF NOT EXISTS counter_window_start ON "
  <> f
  <> ".counter (window_start);
"
}

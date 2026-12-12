//// 起床の鍵(0.16.0、yumemi-016-c5)── framework が持つ表 `framework.cron_lease` の DDL と SQL。`server.targets` に `Lambda` を
//// 宣言した app にだけ出す(宣言しない app の生成物は 1 字も変わらない)。設計の正典は tech `_drafts/yumemi-lambda/design.v0.md`
//// の「契約の働き 4」。
////
//// - `db/framework/cron_lease.sql` ── 表と索引の DDL。生成器が ▲ として吐き、app の DB に当てるのは DDL の便(鷹野専管)
//// - SQL の既定 `framework/cron_lease_{take,sweep}` ── `sql.mjs` に足す(app に ★ があれば勝つ)
////
//// Workers と Lambda の cron は同じ式で両方とも起きる。生成の scheduled は起床の頭で (式, 予定の時刻) の 1 行を入れ
//// (`yumemi/server/cron.mjs` の `takeLease`)、入れられた指し先だけが仕事を走らせる。古い行は冪等キーの掃除と同じ起床で
//// 消す(`sweepLeases`、予定の時刻の 7 日より前)。

import yumemi/gen/digest
import yumemi/gen/emit/types.{type File, File}
import yumemi/schema

pub fn files() -> List(File) {
  [File(path: "db/framework/cron_lease.sql", text: ddl())]
}

pub fn queries() -> List(#(String, String)) {
  let f = schema.framework
  [
    #(
      "framework/cron_lease_take",
      "-- GENERATED from framework.cron_lease_take — do not edit\n"
        <> "INSERT INTO "
        <> f
        <> ".cron_lease(cron,at) VALUES($1,$2::timestamptz) ON CONFLICT DO NOTHING RETURNING 1;\n",
    ),
    #(
      "framework/cron_lease_sweep",
      "-- GENERATED from framework.cron_lease_sweep — do not edit\n"
        <> "DELETE FROM "
        <> f
        <> ".cron_lease WHERE at<$1::timestamptz;\n",
    ),
  ]
}

/// header の hash は DDL の本文から(app の入力に依らない、framework の版で変わる)。
pub fn ddl() -> String {
  let body = ddl_body()
  "-- GENERATED from yumemi framework.cron_lease [sha256:"
  <> digest.short(body)
  <> "] — do not edit\n"
  <> body
}

fn ddl_body() -> String {
  let f = schema.framework
  "-- Apply this to the app's database before you deploy this version; yumemi does not run it.
-- cron の起床ごとに 1 行(Workers の 5 欄の式, 予定の時刻)。
-- 両方の指し先(Workers・Lambda)が同じ起床で入れ、先に入れた側だけが仕事を走らせる(`framework/cron_lease_take`)。
-- `Lambda` を宣言した殻を deploy する前に当てる(当てる前の起床は鍵を取れずに落ちる)。
CREATE SCHEMA IF NOT EXISTS "
  <> f
  <> ";

CREATE TABLE IF NOT EXISTS "
  <> f
  <> ".cron_lease (
  cron text NOT NULL,
  at timestamptz NOT NULL,
  CONSTRAINT cron_lease_pkey PRIMARY KEY (cron, at)
);
-- 予定の時刻の 7 日より前の行を cron が消す(`framework/cron_lease_sweep`)
CREATE INDEX IF NOT EXISTS cron_lease_at ON "
  <> f
  <> ".cron_lease (at);
"
}

//// yumemi-016-b5(0.16.0 の便 B5)── 行ごとの時刻の起床(`wakes`)を FW の決め打ちの毎分の式 `* * * * *` の `EachDue` に写す。
//// 生成の形(殻の分岐・仕事・targets.json の式、同じ式を重ねない)と第 79・80 条をここで、両方の殻で同じ・同じ予定の時刻の 2 回目の
//// 起床が走らないことは `yumemi_016_b5_check.mjs`(子の node)で見る。宣言しない fixture の生成物が基点と 1 字も変わらないことは
//// 便の results(`build/b5-golden-diff.txt`)。

import gleam/list
import gleam/string
import gleeunit/should
import simplifile
import yumemi/gen as yumemi_gen
import yumemi/gen/stop

const fixture = "gen/fixtures/lambda_target"

@external(javascript, "./yumemi_s1_test_ffi.mjs", "copy_app")
fn copy_app(from: String) -> String

@external(javascript, "./yumemi_s1_test_ffi.mjs", "remove_app")
fn remove_app(dir: String) -> Nil

@external(javascript, "./yumemi_s1_test_ffi.mjs", "edit")
fn edit(dir: String, path: String, from: String, to: String) -> Bool

@external(javascript, "./yumemi_016_b5_test_ffi.mjs", "b5_check")
fn b5_check() -> String

const due_sql = #(
  "db/queries/article_publish/due.sql",
  "SELECT id FROM app.article WHERE publish_at<=$1::timestamptz;\n",
)

/// lambda_target の写しに file(`stars` の (道, 中身))・`server.gleam` の差し替え(`edits`)と足し(`extra`)を入れて生成した
/// (file, notes)
fn generated(
  stars: List(#(String, String)),
  edits: List(#(String, String)),
  extra: String,
) -> #(List(#(String, String)), List(String)) {
  let dir = copy_app(fixture)
  list.each(stars, fn(star) {
    let assert Ok(_) = simplifile.write(dir <> "/" <> star.0, star.1)
  })
  list.each(edits, fn(item) {
    edit(dir, "src/server.gleam", item.0, item.1) |> should.be_true
  })
  let assert Ok(_) = simplifile.append(dir <> "/src/server.gleam", extra)
  let assert Ok(#(files, notes)) = yumemi_gen.generate(dir)
  remove_app(dir)
  #(
    list.map(files, fn(file) { #(file.path, file.text) }),
    list.map(notes, stop.line),
  )
}

fn text_of(files: List(#(String, String)), path: String) -> String {
  let assert Ok(#(_, text)) = list.find(files, fn(file) { file.0 == path })
  text
}

fn has(files: List(#(String, String)), path: String) -> Bool {
  list.any(files, fn(file) { file.0 == path })
}

fn wakes(rows: List(#(String, String))) -> String {
  "\npub const wakes: List(server.Wake) = [\n"
  <> string.concat(
    list.map(rows, fn(row) {
      "  server.Wake(service: \""
      <> row.0
      <> "\", query: \""
      <> row.1
      <> "\"),\n"
    }),
  )
  <> "]\n"
}

/// 第 79・80 条の行だけ
fn clause(notes: List(String)) -> List(String) {
  list.filter(notes, fn(line) {
    string.contains(line, "(article 79)")
    || string.contains(line, "(article 80)")
  })
}

/// 何回出るか
fn count(text: String, part: String) -> Int {
  list.length(string.split(text, part)) - 1
}

const minute_job =
  "export async function publishDue(db,env,at=new Date().toISOString(),invokeImpl=invoke,sweepImpl=sweep,schedule=null) {\n return cron.eachDue({record:byName.article_publish,query:'article_publish/due',idKey:'slug',db,env,at,run,invoke:invokeImpl,sweep:sweepImpl,codec:c,schedule,job:'publishDue'});\n}\n"

const workers_branch =
  "  if(controller.cron==='* * * * *') execution.waitUntil(Promise.all([publishDue(db,t,at,undefined,undefined,controller.cron)]));\n"

const lambda_branch =
  "  if(cron==='* * * * *') work.push(publishDue(db,t,at,undefined,undefined,cron));\n"

/// 両方の殻で同じ起床・同じ予定の時刻の 2 回目・次の分・式の分けの計 15 件が全部 ok。
pub fn minute_wake_on_both_shells_test() {
  let out = b5_check()
  string.split(out, "\n")
  |> list.filter(fn(line) { !string.starts_with(line, "ok ") })
  |> should.equal([])
  string.split(out, "\n") |> list.length |> should.equal(15)
}

/// `Wake` の宣言から:仕事は `EachDue` の `publishDue`、両方の殻に毎分の式の分岐を 1 つ、targets.json に毎分の行を 1 つ
/// (Workers の Cron Triggers の式と Scheduler の `cron(* * * * ? *)`)。
pub fn wake_emits_the_minute_each_due_test() {
  let #(files, notes) =
    generated([due_sql], [], wakes([#("article_publish", "due")]))
  clause(notes) |> should.equal([])
  list.filter(notes, string.contains(_, "B5")) |> should.equal([])
  string.contains(text_of(files, "src/gen/cron_runtime.mjs"), minute_job)
  |> should.be_true
  let shell = text_of(files, "src/gen/shell.mjs")
  string.contains(shell, workers_branch) |> should.be_true
  count(shell, "'* * * * *'") |> should.equal(1)
  string.contains(
    shell,
    "import { listArticle, publishDue } from './cron_runtime.mjs';",
  )
  |> should.be_true
  let lambda = text_of(files, "src/gen/shell.lambda.mjs")
  string.contains(lambda, lambda_branch) |> should.be_true
  string.contains(
    lambda,
    ",{workers:'* * * * *',scheduler:'cron(* * * * ? *)'}]",
  )
  |> should.be_true
  let targets = text_of(files, "src/gen/targets.json")
  count(targets, "\"workers\": \"* * * * *\"") |> should.equal(1)
  string.contains(
    targets,
    "      \"workers\": \"* * * * *\",\n      \"scheduler\": \"cron(* * * * ? *)\",\n      \"timezone\": \"UTC\",\n      \"source\": \"server.wakes\",",
  )
  |> should.be_true
}

/// `server.cron` に毎分の式が既に在れば、その行の仕事に足して式を重ねない(殻の分岐も targets.json の行も 1 つ)。同じ
/// `EachDue` が既に在れば仕事も重ねない。
pub fn existing_minute_cron_is_not_doubled_test() {
  let minute = #(
    "  server.Cron(schedule: \"*/15 * * * MON-FRI\", jobs: [\n",
    "  server.Cron(schedule: \"* * * * *\", jobs: [\n    server.Hooked(service: \"article_list\", hook: \"list_args\"),\n  ]),\n  server.Cron(schedule: \"*/15 * * * MON-FRI\", jobs: [\n",
  )
  let #(files, notes) =
    generated([due_sql], [minute], wakes([#("article_publish", "due")]))
  clause(notes) |> should.equal([])
  let shell = text_of(files, "src/gen/shell.mjs")
  count(shell, "'* * * * *'") |> should.equal(1)
  string.contains(
    shell,
    "  else  if(controller.cron==='* * * * *') execution.waitUntil(Promise.all([listArticle(db,t,at,undefined,controller.cron),publishDue(db,t,at,undefined,undefined,controller.cron)]));\n",
  )
  |> should.be_true
  let lambda = text_of(files, "src/gen/shell.lambda.mjs")
  count(lambda, "cron==='* * * * *'") |> should.equal(1)
  string.contains(
    lambda,
    "work.push(listArticle(db,t,at,undefined,cron),publishDue(db,t,at,undefined,undefined,cron));",
  )
  |> should.be_true
  let targets = text_of(files, "src/gen/targets.json")
  count(targets, "\"workers\": \"* * * * *\"") |> should.equal(1)
  string.contains(targets, "\"source\": \"server.wakes\"") |> should.be_false
  // 毎分の式の行に同じ EachDue が既に在る
  let same = #(
    "  server.Cron(schedule: \"*/15 * * * MON-FRI\", jobs: [\n",
    "  server.Cron(schedule: \"* * * * *\", jobs: [\n    server.EachDue(service: \"article_publish\", query: \"due\"),\n  ]),\n  server.Cron(schedule: \"*/15 * * * MON-FRI\", jobs: [\n",
  )
  let #(files, notes) =
    generated([due_sql], [same], wakes([#("article_publish", "due")]))
  clause(notes) |> should.equal([])
  count(text_of(files, "src/gen/shell.mjs"), "publishDue(db,t,at")
  |> should.equal(1)
  count(text_of(files, "src/gen/shell.lambda.mjs"), "publishDue(db,t,at")
  |> should.equal(1)
  count(
    text_of(files, "src/gen/cron_runtime.mjs"),
    "export async function publishDue",
  )
  |> should.equal(1)
}

/// 指し先を宣言しない app でも毎分の式は出る(殻は 0.15.0 の形、鍵・targets.json は無い)。Workers だけなら鍵は取らない。
pub fn wake_without_lambda_test() {
  let undeclared = #(
    "pub const targets: List(server.Target) = [\n  server.Workers,\n  server.Lambda(faces: []),\n]\n",
    "",
  )
  let #(files, notes) =
    generated([due_sql], [undeclared], wakes([#("article_publish", "due")]))
  clause(notes) |> should.equal([])
  has(files, "src/gen/targets.json") |> should.be_false
  let shell = text_of(files, "src/gen/shell.mjs")
  string.contains(
    shell,
    "  if(controller.cron==='* * * * *') execution.waitUntil(Promise.all([publishDue(db,t)]));\n",
  )
  |> should.be_true
  string.contains(shell, "takeLease") |> should.be_false
  let workers_only = #(
    "  server.Workers,\n  server.Lambda(faces: []),\n",
    "  server.Workers,\n",
  )
  let #(files, _) =
    generated([due_sql], [workers_only], wakes([#("article_publish", "due")]))
  let shell = text_of(files, "src/gen/shell.mjs")
  string.contains(shell, workers_branch) |> should.be_true
  string.contains(shell, "takeLease") |> should.be_false
}

/// 第 79 条:Service が無い・同じ Wake を 2 度(exit 4)、`server.cron` の同じ読みの EachDue は警告(exit 0)。
/// 第 80 条:読みが無い(exit 3)── ★ の SQL か Service の module の読みのどちらかが在れば止めない。
pub fn wake_clauses_test() {
  let #(_, notes) =
    generated(
      [due_sql],
      [],
      wakes([
        #("article_gone", "due"),
        #("article_publish", "due"),
        #("article_publish", "due"),
      ]),
    )
  clause(notes)
  |> should.equal([
    "[exit 4 contradiction] server.gleam: wakes lists Wake(service: \"article_publish\", query: \"due\") twice (article 79) — a read is run once",
    "[exit 4 contradiction] server.gleam: wakes Wake(service: \"article_gone\", query: \"due\") names no Service: article_gone (article 79)",
  ])
  let #(_, notes) = generated([], [], wakes([#("article_publish", "due")]))
  clause(notes)
  |> should.equal([
    "[exit 3 missing declaration] server.gleam: wakes Wake(service: \"article_publish\", query: \"due\") has no SQL: db/queries/article_publish/due.sql (or pub const due: q.Select in the Service's module) (article 80) — hole $1 is the wake's scheduled time; return the id column for each row",
  ])
  // Service の module が宣言した読み(生成の SQL、`article_list.items`)は ★ の SQL が無くても止めない
  let #(_, notes) = generated([], [], wakes([#("article_list", "items")]))
  clause(notes) |> should.equal([])
  let daily = #(
    "    server.Hooked(service: \"article_list\", hook: \"list_args\"),\n  ]),\n  server.Cron(schedule: \"*/15",
    "    server.Hooked(service: \"article_list\", hook: \"list_args\"),\n    server.EachDue(service: \"article_publish\", query: \"due\"),\n  ]),\n  server.Cron(schedule: \"*/15",
  )
  let #(_, notes) =
    generated([due_sql], [daily], wakes([#("article_publish", "due")]))
  clause(notes)
  |> should.equal([
    "[exit 0 warning] server.gleam: cron \"0 16 * * *\" EachDue(service: \"article_publish\", query: \"due\") is the same read as wakes (article 79) — the per-minute wake picks up the same rows; remove that row",
  ])
}

/// `wakes` を宣言しない app(lambda_target そのまま)の殻・仕事・deploy の表は committed の fixture と 1 字も変わらない。
pub fn undeclared_app_keeps_the_fixture_test() {
  let #(files, notes) = generated([], [], "")
  clause(notes) |> should.equal([])
  [
    "src/gen/shell.mjs", "src/gen/shell.lambda.mjs", "src/gen/cron_runtime.mjs",
    "src/gen/targets.json",
  ]
  |> list.each(fn(path) {
    let assert Ok(committed) = simplifile.read(fixture <> "/" <> path)
    #(path, text_of(files, path) == committed) |> should.equal(#(path, True))
  })
}

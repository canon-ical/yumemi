//// yumemi-016-c5(0.16.0 の便 C5)── cron を 1 回だけ走らせる鍵(`framework/cron_lease`)と予定の時刻の `at`、outbox と cron の
//// 決まった seed。`Lambda` を宣言した app にだけ鍵の DDL・SQL の既定・殻の鍵の取りが出て、`server.targets` を宣言した app の殻は
//// 予定の時刻と式を仕事まで渡す。宣言しない app の生成物は変わらない。両方の殻を偽の DB で起こすのは `yumemi_016_c5_check.mjs`。

import gleam/list
import gleam/string
import gleeunit/should
import yumemi/gen as yumemi_gen
import yumemi/gen/emit/cron_lease

const fixture = "gen/fixtures/lambda_target"

@external(javascript, "./yumemi_s1_test_ffi.mjs", "copy_app")
fn copy_app(from: String) -> String

@external(javascript, "./yumemi_s1_test_ffi.mjs", "remove_app")
fn remove_app(dir: String) -> Nil

@external(javascript, "./yumemi_s1_test_ffi.mjs", "edit")
fn edit(dir: String, path: String, from: String, to: String) -> Bool

@external(javascript, "./yumemi_016_c5_test_ffi.mjs", "c5_check")
fn c5_check() -> String

/// `from` の写しに `edits` を当てて生成した file(道, 中身)。
fn generated(
  from: String,
  edits: List(#(String, String, String)),
) -> List(#(String, String)) {
  let dir = copy_app(from)
  list.each(edits, fn(item) {
    let #(path, old, new) = item
    edit(dir, path, old, new) |> should.be_true
  })
  let assert Ok(#(files, _)) = yumemi_gen.generate(dir)
  remove_app(dir)
  list.map(files, fn(file) { #(file.path, file.text) })
}

fn text_of(files: List(#(String, String)), path: String) -> String {
  let assert Ok(#(_, text)) = list.find(files, fn(file) { file.0 == path })
  text
}

fn has(files: List(#(String, String)), path: String) -> Bool {
  list.any(files, fn(file) { file.0 == path })
}

const workers_only = #(
  "src/server.gleam",
  "  server.Workers,\n  server.Lambda(faces: []),\n",
  "  server.Workers,\n",
)

const undeclared = #(
  "src/server.gleam",
  "pub const targets: List(server.Target) = [\n  server.Workers,\n  server.Lambda(faces: []),\n]\n",
  "",
)

/// 両方の殻で同じ (cron, at) を 2 回起こしても仕事は 1 回、予定の時刻が仕事・掃除まで届く、鍵の取りの失敗は走らせない、
/// seed の安定(cron・eachDue・outbox)、生成の仕事の位置引数と分に揃えた予定の時刻(r2)の計 31 件が全部 ok。
pub fn lease_and_seed_on_both_shells_test() {
  let out = c5_check()
  string.split(out, "\n")
  |> list.filter(fn(line) { !string.starts_with(line, "ok ") })
  |> should.equal([])
  string.split(out, "\n") |> list.length |> should.equal(31)
}

/// `Lambda` を宣言した app:鍵の DDL と SQL の既定、両方の殻が起床の頭で鍵を取り、予定の時刻と式を仕事へ渡す。
pub fn lambda_app_takes_the_lease_test() {
  let files = generated(fixture, [])
  text_of(files, "db/framework/cron_lease.sql")
  |> should.equal(cron_lease.ddl())
  let ddl = cron_lease.ddl()
  string.contains(ddl, "CONSTRAINT cron_lease_pkey PRIMARY KEY (cron, at)")
  |> should.be_true
  string.contains(
    ddl,
    "CREATE INDEX IF NOT EXISTS cron_lease_at ON framework.cron_lease (at);",
  )
  |> should.be_true
  let sql = text_of(files, "src/gen/sql.mjs")
  string.contains(
    sql,
    "INSERT INTO framework.cron_lease(cron,at) VALUES($1,$2::timestamptz) ON CONFLICT DO NOTHING RETURNING 1;",
  )
  |> should.be_true
  string.contains(
    sql,
    "DELETE FROM framework.cron_lease WHERE at<$1::timestamptz;",
  )
  |> should.be_true
  let shell = text_of(files, "src/gen/shell.mjs")
  string.contains(shell, "  const at=scheduledAt(controller.scheduledTime);\n")
  |> should.be_true
  string.contains(
    shell,
    "  if(!await takeLease({db,run,cron:controller.cron,at})) return;\n  execution.waitUntil(purgeIdempotency({db,env,run,at}));\n  execution.waitUntil(sweepLeases({db,run,at}));\n",
  )
  |> should.be_true
  string.contains(shell, "listArticle(db,t,at,undefined,controller.cron)")
  |> should.be_true
  let lambda = text_of(files, "src/gen/shell.lambda.mjs")
  string.contains(
    lambda,
    " async scheduled(cron,db,t,at) {\n  if(!await takeLease({db,run,cron,at})) return [];\n",
  )
  |> should.be_true
  string.contains(lambda, "work.push(listArticle(db,t,at,undefined,cron))")
  |> should.be_true
  let jobs = text_of(files, "src/gen/cron_runtime.mjs")
  string.contains(
    jobs,
    "export async function listArticle(db,env,at=new Date().toISOString(),invokeImpl=invoke,schedule=null) {",
  )
  |> should.be_true
  string.contains(jobs, "invoke:invokeImpl,schedule,job:'listArticle'});")
  |> should.be_true
}

/// Workers だけを宣言した app:予定の時刻と式は渡すが、鍵は取らず、鍵の DDL・SQL も出ない。
pub fn workers_only_app_passes_at_without_the_lease_test() {
  let files = generated(fixture, [workers_only])
  has(files, "db/framework/cron_lease.sql") |> should.be_false
  string.contains(text_of(files, "src/gen/sql.mjs"), "cron_lease")
  |> should.be_false
  let shell = text_of(files, "src/gen/shell.mjs")
  string.contains(shell, "  const at=scheduledAt(controller.scheduledTime);\n")
  |> should.be_true
  string.contains(shell, "takeLease") |> should.be_false
  string.contains(shell, "sweepLeases") |> should.be_false
  string.contains(
    shell,
    "execution.waitUntil(purgeIdempotency({db,env,run,at}));",
  )
  |> should.be_true
  string.contains(shell, "listArticle(db,t,at,undefined,controller.cron)")
  |> should.be_true
}

/// 宣言しない app(cron の式は在る):殻と仕事は 0.15.0 の形のまま(予定の時刻・式・鍵のどれも渡さない)。
pub fn undeclared_app_keeps_the_shell_test() {
  let files = generated(fixture, [undeclared])
  has(files, "db/framework/cron_lease.sql") |> should.be_false
  string.contains(text_of(files, "src/gen/sql.mjs"), "cron_lease")
  |> should.be_false
  let shell = text_of(files, "src/gen/shell.mjs")
  string.contains(shell, "scheduledAt") |> should.be_false
  string.contains(shell, "takeLease") |> should.be_false
  string.contains(shell, "execution.waitUntil(purgeIdempotency({db,env,run}));")
  |> should.be_true
  string.contains(shell, "listArticle(db,t)") |> should.be_true
  let jobs = text_of(files, "src/gen/cron_runtime.mjs")
  string.contains(
    jobs,
    "export async function listArticle(db,env,at=new Date().toISOString(),invokeImpl=invoke) {",
  )
  |> should.be_true
  string.contains(jobs, "schedule") |> should.be_false
}

const each_due = #(
  "src/server.gleam",
  "    server.Hooked(service: \"article_list\", hook: \"list_args\"),\n  ]),\n  server.Cron(schedule: \"*/15",
  "    server.Hooked(service: \"article_list\", hook: \"list_args\"),\n    server.EachDue(service: \"article_publish\", query: \"due\"),\n  ]),\n  server.Cron(schedule: \"*/15",
)

/// 宣言した app の仕事は式を最後の引数で受ける(r2)。基点と同じ位置引数 `(db,env,at,invoke,sweep)` が同じ意味で通り、
/// 殻は間の `invokeImpl` / `sweepImpl` を `undefined` で既定に落として式を渡す。
pub fn declared_app_keeps_the_job_arguments_test() {
  let files = generated(fixture, [each_due])
  let jobs = text_of(files, "src/gen/cron_runtime.mjs")
  string.contains(
    jobs,
    "export async function publishDue(db,env,at=new Date().toISOString(),invokeImpl=invoke,sweepImpl=sweep,schedule=null) {",
  )
  |> should.be_true
  string.contains(
    jobs,
    "export async function listArticle(db,env,at=new Date().toISOString(),invokeImpl=invoke,schedule=null) {",
  )
  |> should.be_true
  string.contains(
    text_of(files, "src/gen/shell.mjs"),
    "Promise.all([listArticle(db,t,at,undefined,controller.cron),publishDue(db,t,at,undefined,undefined,controller.cron)])",
  )
  |> should.be_true
  string.contains(
    text_of(files, "src/gen/shell.lambda.mjs"),
    "work.push(listArticle(db,t,at,undefined,cron),publishDue(db,t,at,undefined,undefined,cron));",
  )
  |> should.be_true
}

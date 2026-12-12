//// yumemi-016-c4b(0.16.0 の便 C4b)── `Lambda` を宣言した app に生成器が書く Lambda の殻 `shell.lambda.mjs` と deploy の表
//// `targets.json`、cron の式の写しと第 59 条、版の印の `input`(生成物と ★ の中身まで含めた hash)、★ の警告。fixture は
//// `gen/fixtures/lambda_target`(article の back に指し先 [Workers, Lambda] と cron の式 2 つ)。Lambda の殻の runtime の直し
//// (投げ・本文の無い応答・drain・drain の待ちの間の閉じ・本文を殻で切らない)は `yumemi_016_c4b_lambda_check.mjs`、生成の殻に偽の event を流すのは
//// `yumemi_016_c4b_shell_check.mjs`。

import gleam/list
import gleam/string
import gleeunit/should
import simplifile
import yumemi/gen as yumemi_gen
import yumemi/gen/emit/lambda as lambda_emit
import yumemi/gen/stop
import yumemi/gen/targets

const fixture = "gen/fixtures/lambda_target"

@external(javascript, "./yumemi_s1_test_ffi.mjs", "copy_app")
fn copy_app(from: String) -> String

@external(javascript, "./yumemi_s1_test_ffi.mjs", "remove_app")
fn remove_app(dir: String) -> Nil

@external(javascript, "./yumemi_s1_test_ffi.mjs", "edit")
fn edit(dir: String, path: String, from: String, to: String) -> Bool

@external(javascript, "./yumemi_016_c4b_test_ffi.mjs", "lambda_check")
fn lambda_check() -> String

@external(javascript, "./yumemi_016_c4b_test_ffi.mjs", "shell_check")
fn shell_check() -> String

/// `from` の写しに `edits` を当てて生成する。(診断の文の並び, 書いた file)。
fn generated(
  from: String,
  edits: List(#(String, String, String)),
) -> #(List(String), List(#(String, String))) {
  let dir = copy_app(from)
  list.each(edits, fn(item) {
    let #(path, old, new) = item
    edit(dir, path, old, new) |> should.be_true
  })
  let assert Ok(#(files, notes)) = yumemi_gen.generate(dir)
  remove_app(dir)
  #(
    list.map(notes, stop.line),
    list.map(files, fn(file) { #(file.path, file.text) }),
  )
}

fn text_of(files: List(#(String, String)), path: String) -> String {
  let assert Ok(#(_, text)) = list.find(files, fn(file) { file.0 == path })
  text
}

fn has(files: List(#(String, String)), path: String) -> Bool {
  list.any(files, fn(file) { file.0 == path })
}

/// 生成物の頭の hash(`[sha256:<hash>]`)
fn header_hash(text: String) -> String {
  let assert [_, rest, ..] = string.split(text, "[sha256:")
  let assert [hash, ..] = string.split(rest, "]")
  hash
}

/// `build.mjs` の版の印の `input`
fn build_input(files: List(#(String, String))) -> String {
  let assert [_, rest] =
    string.split(text_of(files, "src/gen/build.mjs"), ",input:'")
  let assert [input, ..] = string.split(rest, "'")
  input
}

/// `targets.json` の `"input"`
fn json_input(files: List(#(String, String))) -> String {
  let assert [_, rest] =
    string.split(text_of(files, "src/gen/targets.json"), "\"input\": \"")
  let assert [input, ..] = string.split(rest, "\"")
  input
}

fn lines_with(lines: List(String), part: String) -> List(String) {
  list.filter(lines, fn(line) { string.contains(line, part) })
}

fn all_ok(out: String, count: Int) -> Nil {
  string.split(out, "\n")
  |> list.filter(fn(line) { !string.starts_with(line, "ok ") })
  |> should.equal([])
  string.split(out, "\n") |> list.length |> should.equal(count)
}

// ── 2:Lambda の殻の runtime(偽の awslambda は実機の 2 つの振る舞いを真似る)────────────────────

/// SQS の投げ → 全件 batchItemFailures、Scheduler・知らない event の投げ → log の 1 行、本文の無い 403・302・204・304、
/// app.fetch の投げ → 500(TargetError は 503)、drain、drain の待ちの間の destroy・error、応答の本文を殻で切らない、
/// log の name と reason、crons の表、log の版の印の計 20 件が全部 ok。
pub fn lambda_shell_runtime_test() {
  all_ok(lambda_check(), 20)
}

/// 生成の shell.lambda.mjs を import し、export が handler の 1 本、偽の Function URL・health・SQS・Scheduler・知らない event
/// が通り、殻の crons・secrets が targets.json と揃う(計 15 件)。
pub fn generated_lambda_shell_test() {
  all_ok(shell_check(), 15)
}

// ── 1・4・5・6・8:lambda_target の生成物 ───────────────────────────────────────────

pub fn lambda_target_writes_the_shell_and_the_table_test() {
  let #(lines, files) = generated(fixture, [])
  // 止まらない。★ の警告の 1 行だけ(hooks.mjs の env.MEDIA.get と caches.default)
  lines
  |> should.equal([
    "[exit 0 warning] lambda_target: ★ touches Workers parts: env.MEDIA.get (hooks.mjs:10) and 1 more places — this does not run on Lambda",
  ])
  let shell = text_of(files, "src/gen/shell.lambda.mjs")
  string.ends_with(
    shell,
    // `limit` の数え(count)を渡す(yumemi-016-b6)、合図の表の口(sockets)も(yumemi-016-c7)
    "export const handler=lambda(app,{build,crons,secrets,count,sockets});\n",
  )
  |> should.be_true
  string.contains(
    shell,
    "const crons=[{workers:'0 16 * * *',scheduler:'cron(0 16 * * ? *)'},{workers:'*/15 * * * MON-FRI',scheduler:'cron(*/15 * ? * MON-FRI *)'}];\n",
  )
  |> should.be_true
  // framework が t.secret で読む鍵も Secrets Manager から(ゲート 2 の P1-2)。AppSystem・入口の署名の鍵(yumemi-016-c9)も
  string.contains(
    shell,
    "const secrets=['SECRET_HMAC', 'IDEMPOTENCY_HASH_KEY', 'IDEMPOTENCY_HASH_KEY_PREVIOUS', 'YUMEMI_LIVE_KEY', 'YUMEMI_LIVE_KEY_PREVIOUS', 'YUMEMI_ORIGIN_SECRET', 'YUMEMI_APP_SYSTEM_KEY', 'YUMEMI_APP_SYSTEM_KEY_PREVIOUS'];\n",
  )
  |> should.be_true
  // 仕事には予定の時刻と式も渡す(yumemi-016-c5)
  string.contains(
    shell,
    "  if(cron==='0 16 * * *') work.push(listArticle(db,t,at,undefined,cron));\n",
  )
  |> should.be_true
  // Workers の殻は今のまま(build と health を持ち、Lambda の部品を import しない)
  let workers = text_of(files, "src/gen/shell.mjs")
  string.contains(workers, "health({build,target:'workers'") |> should.be_true
  string.contains(workers, "lambda") |> should.be_false
  // 4:版の印。頭の印は back の他の生成物と同じ(back_hash)、input は別の hash で、build.mjs と targets.json で同じ
  let header = header_hash(text_of(files, "src/gen/registry.mjs"))
  header_hash(text_of(files, "src/gen/build.mjs")) |> should.equal(header)
  header_hash(shell) |> should.equal(header)
  let input = build_input(files)
  json_input(files) |> should.equal(input)
  { input != header } |> should.be_true
  string.length(input) |> should.equal(12)
}

pub fn targets_json_carries_the_tables_test() {
  let #(_, files) = generated(fixture, [])
  let json = text_of(files, "src/gen/targets.json")
  // 3:cron の式の組
  string.contains(
    json,
    "\"workers\": \"0 16 * * *\",\n      \"scheduler\": \"cron(0 16 * * ? *)\",\n      \"timezone\": \"UTC\",\n      \"source\": \"server.cron\",\n      \"input\": {\n        \"yumemi\": \"cron\",\n        \"cron\": \"0 16 * * *\",\n        \"at\": \"<aws.scheduler.scheduled-time>\"\n      }",
  )
  |> should.be_true
  string.contains(json, "\"scheduler\": \"cron(*/15 * ? * MON-FRI *)\"")
  |> should.be_true
  // 6:env の表(app の宣言の名と、framework が決め打ちで読む名。各行に by)
  string.contains(
    json,
    "\"name\": \"PUBLIC_HOST\",\n      \"kind\": \"vars\",\n      \"by\": \"app\"",
  )
  |> should.be_true
  [
    #("DATABASE_URL", "vars"),
    #("DATABASE_READ_TIMEOUT_MS", "vars"),
    #("DLEAM_SQL_ENDPOINT", "vars"),
    #("SECRET_HMAC", "secret"),
    #("COOKIE_DOMAIN", "vars"),
    #("IDEMPOTENCY_HASH_KEY", "secret"),
    #("IDEMPOTENCY_HASH_KEY_PREVIOUS", "secret"),
    #("IDEMPOTENCY_RETENTION_HOURS", "vars"),
    #("YUMEMI_LIVE_KEY", "secret"),
    #("YUMEMI_LIVE_KEY_PREVIOUS", "secret"),
    #("MCP_AUTHORIZATION_SERVER", "vars"),
    #("ISOLATE_MARKER", "vars"),
    #("YUMEMI_OUTBOX_QUEUE_URL", "vars"),
    #("YUMEMI_ORIGIN_SECRET", "secret"),
    #("YUMEMI_APP_SYSTEM_KEY", "secret"),
    #("YUMEMI_APP_SYSTEM_KEY_PREVIOUS", "secret"),
  ]
  |> list.each(fn(row) {
    #(
      row.0,
      string.contains(
        json,
        "\"name\": \""
          <> row.0
          <> "\",\n      \"kind\": \""
          <> row.1
          <> "\",\n      \"by\": \"framework\"",
      ),
    )
    |> should.equal(#(row.0, True))
  })
  string.contains(
    json,
    "\"note\": \"the connection string holds the password and sits in the Lambda env in the clear (moving it to Secrets Manager is later work)\"",
  )
  |> should.be_true
  // P2-4:CloudFront の path は狭い順(live → media → 長い prefix)
  let patterns =
    string.split(json, "\"pattern\": \"")
    |> list.drop(1)
    |> list.map(fn(part) {
      let assert [pattern, ..] = string.split(part, "\"")
      pattern
    })
  patterns
  |> should.equal([
    "/api/admin/_yumemi/live", "/api/_yumemi/live", "/media/*", "/api/admin/*",
    "/api/*",
  ])
  // 5:viewer-request の Function の JS の字と、表の注
  string.contains(
    json,
    "\"code\": \"function handler(event) {\\n  var request = event.request;\\n  var host = request.headers.host;\\n  if (host) request.headers['x-forwarded-host'] = { value: host.value };\\n  else delete request.headers['x-forwarded-host'];\\n  return request;\\n}\\n\"",
  )
  |> should.be_true
  string.contains(
    json,
    "If the viewer's x-forwarded-host reached the origin as is, a user could claim any <NAME>_HOST of the app",
  )
  |> should.be_true
  string.contains(json, "\"invokeMode\": \"RESPONSE_STREAM\"") |> should.be_true
  string.contains(
    json,
    "\"originHeader\": {\n      \"name\": \"x-yumemi-origin-secret\",\n      \"secret\": \"YUMEMI_ORIGIN_SECRET\"\n    }",
  )
  |> should.be_true
}

/// 4:★ を 1 字替えると input が変わる(★ の JS・Service の Gleam・★ の SQL・★ の .json・manifest.toml)。生成物の頭の印は ★ の JS と SQL では変わらない。
pub fn input_follows_the_stars_test() {
  let #(_, base) = generated(fixture, [])
  let input = build_input(base)
  let header = header_hash(text_of(base, "src/gen/registry.mjs"))
  let #(_, js) =
    generated(fixture, [
      #(
        "src/hooks.mjs",
        "return new Response(\"sync\")",
        "return new Response(\"Sync\")",
      ),
    ])
  { build_input(js) != input } |> should.be_true
  json_input(js) |> should.equal(build_input(js))
  header_hash(text_of(js, "src/gen/registry.mjs")) |> should.equal(header)
  let #(_, sql) =
    generated(fixture, [
      #("db/queries/article_read/root.sql", "SELECT a.*", "select a.*"),
    ])
  { build_input(sql) != input } |> should.be_true
  header_hash(text_of(sql, "src/gen/registry.mjs")) |> should.equal(header)
  let #(_, gleam) =
    generated(fixture, [
      #("src/service/article_list.gleam", "新しい順に返す", "新しい順で返す"),
    ])
  { build_input(gleam) != input } |> should.be_true
  // ゲート 2 の P1-3:★ の .json(script でない file)と manifest.toml(依存の版)も input に入る
  let #(_, json) = generated(fixture, [#("src/labels.json", "下書き", "下書キ")])
  { build_input(json) != input } |> should.be_true
  json_input(json) |> should.equal(build_input(json))
  header_hash(text_of(json, "src/gen/registry.mjs")) |> should.equal(header)
  let #(_, manifest) =
    generated(fixture, [#("manifest.toml", "0.65.0", "0.65.1")])
  { build_input(manifest) != input } |> should.be_true
  // 同じ入力なら同じ hash
  let #(_, again) = generated(fixture, [])
  build_input(again) |> should.equal(input)
}

/// 宣言しない app・Workers だけの app は殻も表も書かず、build.mjs の input は今までどおり生成物の頭と同じ hash。
pub fn without_lambda_nothing_is_added_test() {
  let workers_only = #(
    "src/server.gleam",
    "  server.Workers,\n  server.Lambda(faces: []),\n",
    "  server.Workers,\n",
  )
  let #(lines, files) = generated(fixture, [workers_only])
  has(files, "src/gen/shell.lambda.mjs") |> should.be_false
  has(files, "src/gen/targets.json") |> should.be_false
  build_input(files)
  |> should.equal(header_hash(text_of(files, "src/gen/registry.mjs")))
  // ★ の警告は Lambda を宣言した app だけ
  lines_with(lines, "Workers parts") |> should.equal([])
  let #(_, none) = generated("gen/fixtures/article", [])
  has(none, "src/gen/shell.lambda.mjs") |> should.be_false
  has(none, "src/gen/targets.json") |> should.be_false
  has(none, "src/gen/build.mjs") |> should.be_false
}

/// commit した fixture の殻・表・版の印は、生成し直した字と 1 字も違わない。
pub fn regenerated_fixture_matches_test() {
  let #(_, files) = generated(fixture, [])
  list.each(
    [
      "src/gen/shell.lambda.mjs", "src/gen/targets.json", "src/gen/build.mjs",
      "src/gen/shell.mjs", "src/gen/cron_runtime.mjs",
    ],
    fn(path) {
      let assert Ok(committed) = simplifile.read(fixture <> "/" <> path)
      #(path, text_of(files, path)) |> should.equal(#(path, committed))
    },
  )
}

// ── 3:cron の式の写しと第 59 条 ────────────────────────────────────────────────

const weekday_hint =
  "the names SUN–SAT (a range MON-FRI, a list MON,WED, the nth week FRI#2; not the numbers 0–7, L or /)"

/// 曜日は名だけ(ゲート 2 の P1-1):数(0〜7)・欄の L・/ は止める。
pub fn scheduler_expressions_test() {
  [
    #("0 16 * * *", "cron(0 16 * * ? *)"),
    #("*/5 * * * *", "cron(*/5 * * * ? *)"),
    #("0 9 * * MON-FRI", "cron(0 9 ? * MON-FRI *)"),
    #("0 9 * * TUE,THU", "cron(0 9 ? * TUE,THU *)"),
    #("30 0 1,15 * *", "cron(30 0 1,15 * ? *)"),
    #("0 0 L * *", "cron(0 0 L * ? *)"),
    #("0 0 15W * *", "cron(0 0 15W * ? *)"),
    #("0 12 * JAN-MAR FRI#2", "cron(0 12 ? JAN-MAR FRI#2 *)"),
    #("0-30/10 1-3 * * *", "cron(0-30/10 1-3 * * ? *)"),
  ]
  |> list.each(fn(row) {
    #(row.0, targets.scheduler(row.0)) |> should.equal(#(row.0, Ok(row.1)))
  })
  [
    #("0 16 * *", targets.NotFive(fields: 4)),
    #("0 0 16 * * *", targets.NotFive(fields: 6)),
    #(
      "0 0 1 * MON",
      targets.BothDays(
        day_only: "cron(0 0 1 * ? *)",
        weekday_only: "cron(0 0 ? * MON *)",
      ),
    ),
    #(
      "0 0 * * 0",
      targets.Spelling(field: "weekday", element: "0", hint: weekday_hint),
    ),
    #(
      "0 0 * * */2",
      targets.Spelling(field: "weekday", element: "*/2", hint: weekday_hint),
    ),
    #(
      "0 0 * * 7",
      targets.Spelling(field: "weekday", element: "7", hint: weekday_hint),
    ),
    #(
      "0 9 * * 2,4",
      targets.Spelling(field: "weekday", element: "2", hint: weekday_hint),
    ),
    #(
      "0 9 * * MON-5",
      targets.Spelling(field: "weekday", element: "MON-5", hint: weekday_hint),
    ),
    #(
      "0 12 * * 6#2",
      targets.Spelling(field: "weekday", element: "6#2", hint: weekday_hint),
    ),
    #(
      "0 0 * * L",
      targets.Spelling(field: "weekday", element: "L", hint: weekday_hint),
    ),
    #(
      "60 0 * * *",
      targets.Spelling(field: "minute", element: "60", hint: "0–59"),
    ),
    #(
      "0 0 ? * MON",
      targets.Spelling(field: "day", element: "?", hint: "1–31, L or <n>W"),
    ),
    #(
      "0 0 * FOO *",
      targets.Spelling(field: "month", element: "FOO", hint: "1–12 or JAN–DEC"),
    ),
  ]
  |> list.each(fn(row) {
    #(row.0, targets.scheduler(row.0)) |> should.equal(#(row.0, Error(row.1)))
  })
}

fn with_cron(schedule: String) -> #(String, String, String) {
  #("src/server.gleam", "\"*/15 * * * MON-FRI\"", "\"" <> schedule <> "\"")
}

/// 第 59 条は Lambda を宣言した app だけ(exit 4)。写せない式は殻と表から外す。
pub fn clause_59_through_the_generator_test() {
  let #(lines, files) = generated(fixture, [with_cron("0 0 1 * MON")])
  lines_with(lines, "(article 59)")
  |> should.equal([
    "[exit 4 contradiction] server.gleam: the server.cron expression \"0 0 1 * MON\" sets both day and weekday to something other than *; Scheduler sets one of them to ?, so it cannot be converted (article 59) — with day only it converts to cron(0 0 1 * ? *), with weekday only to cron(0 0 ? * MON *) (rewrite the Workers expression to one of them too)",
  ])
  string.contains(text_of(files, "src/gen/targets.json"), "0 0 1 * MON")
  |> should.be_false
  let #(spelled, _) = generated(fixture, [with_cron("0 0 * * 0")])
  lines_with(spelled, "(article 59)")
  |> should.equal([
    "[exit 4 contradiction] server.gleam: the weekday field of the server.cron expression \"0 0 * * 0\" has 0, a spelling that cannot keep its meaning across targets (article 59) — write the weekday field as the names SUN–SAT (a range MON-FRI, a list MON,WED, the nth week FRI#2; not the numbers 0–7, L or /); converted expression: none",
  ])
  let #(short, _) = generated(fixture, [with_cron("0 0 * *")])
  lines_with(short, "(article 59)")
  |> should.equal([
    "[exit 4 contradiction] server.gleam: the server.cron expression \"0 0 * *\" has 4 fields, not 5 (article 59) — write the 5 Workers fields (minute hour day month weekday, UTC); converted expression: none (Scheduler uses the 6 fields of cron(minute hour day month weekday year))",
  ])
  // Workers だけの app は止めない
  let #(workers, _) =
    generated(fixture, [
      #(
        "src/server.gleam",
        "  server.Workers,\n  server.Lambda(faces: []),\n",
        "  server.Workers,\n",
      ),
      with_cron("0 0 1 * MON"),
    ])
  lines_with(workers, "(article 59)") |> should.equal([])
}

// ── 8:★ の警告 ───────────────────────────────────────────────────────────────

/// ★ の JS(`src/` の下の .mjs・.js・.cjs)だけを走査し、名指しは `src/` からの道。
pub fn star_warning_counts_the_places_test() {
  lambda_emit.star_notes(
    [
      #("src/a.mjs", "export const x = 1;\n"),
      #("src/labels.json", "env.MEDIA.get("),
      #("manifest.toml", "env.MEDIA.get("),
      #(
        "src/media_runtime.mjs",
        "export async function f(env) {\n  return env.MEDIA.get('k');\n}\n",
      ),
    ],
    "api",
  )
  |> list.map(stop.line)
  |> should.equal([
    "[exit 0 warning] api: ★ touches Workers parts: env.MEDIA.get (media_runtime.mjs:2) — this does not run on Lambda",
  ])
  lambda_emit.star_notes([#("src/a.mjs", "export const x = 1;\n")], "api")
  |> should.equal([])
}

/// ゲート 2 の P2-5:警告の頭の名は、道を解いてから最後の名(`.` は今の dir の名)。
pub fn star_warning_label_resolves_the_path_test() {
  lambda_emit.app_label("gen/fixtures/lambda_target/.")
  |> should.equal("lambda_target")
  lambda_emit.app_label("gen/fixtures/lambda_target/src/..")
  |> should.equal("lambda_target")
  { lambda_emit.app_label(".") != "app" } |> should.be_true
}

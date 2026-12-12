//// yumemi-016-b6(0.16.0 の便 B6)── 回数の天井(`quotas`)と数えの表 `framework.counter`、Lambda の `limit`。生成器は fixture
//// `gen/fixtures/quota`(notes に `quotas` と指し先 [Workers, Lambda] を足した app)の写しで回し、入口の数え(`http.mjs`)・
//// 暦日の窓・Lambda の 1 分の窓・掃除は子の node の `yumemi_016_b6_check.mjs` が偽の spec と偽の DB で回す。

import gleam/list
import gleam/string
import gleeunit/should
import simplifile
import yumemi/gen as yumemi_gen
import yumemi/gen/stop

const fixture = "gen/fixtures/quota"

@external(javascript, "./yumemi_s1_test_ffi.mjs", "copy_app")
fn copy_app(from: String) -> String

@external(javascript, "./yumemi_s1_test_ffi.mjs", "remove_app")
fn remove_app(dir: String) -> Nil

@external(javascript, "./yumemi_s1_test_ffi.mjs", "edit")
fn edit(dir: String, path: String, from: String, to: String) -> Bool

@external(javascript, "./yumemi_016_b6_test_ffi.mjs", "check")
fn check(which: String) -> String

/// `from` の写しに `edits` を当てて生成する。(停止コード, 診断の文, 書いた file の (道, 字))。
fn generated(
  from: String,
  edits: List(#(String, String, String)),
) -> #(Int, List(String), List(#(String, String))) {
  let dir = copy_app(from)
  list.each(edits, fn(item) {
    let #(path, old, new) = item
    edit(dir, path, old, new) |> should.be_true
  })
  let assert Ok(#(files, found)) = yumemi_gen.generate(dir)
  remove_app(dir)
  #(
    stop.worst(found),
    list.map(found, stop.line),
    list.map(files, fn(file) { #(file.path, file.text) }),
  )
}

fn text_of(files: List(#(String, String)), path: String) -> String {
  case list.find(files, fn(file) { file.0 == path }) {
    Ok(file) -> file.1
    Error(_) -> ""
  }
}

fn has(files: List(#(String, String)), path: String) -> Bool {
  list.any(files, fn(file) { file.0 == path })
}

fn clause_71(lines: List(String)) -> List(String) {
  list.filter(lines, fn(line) { string.contains(line, "(article 71)") })
}

/// 子の node の出力が 1 件以上の ok を持ち、NG を持たない。
fn all_ok(which: String) {
  let text = check(which)
  #(which, string.contains(text, "ok ")) |> should.equal(#(which, True))
  string.split(text, "\n")
  |> list.filter(fn(line) { !string.starts_with(line, "ok ") })
  |> should.equal([])
}

// ── 生成 ──────────────────────────────────────────────────────────────────────

/// `quotas` を宣言した app:止まらず、`http_runtime.mjs` に天井の表、数えの表の DDL と SQL の既定、両方の殻に掃除、
/// Lambda の殻に `limit` の数え(`count`)。
pub fn quota_is_generated_test() {
  let #(code, lines, files) = generated(fixture, [])
  #(code, lines) |> should.equal(#(0, []))
  let http = text_of(files, "src/gen/http_runtime.mjs")
  string.contains(
    http,
    "const quotas=[{name:'search',services:['note_list','note_read'],party:3,browser:2,zone:'Asia/Tokyo'},{name:'post',services:['note_create'],party:1,browser:0,zone:'Asia/Tokyo'}];\n",
  )
  |> should.be_true
  string.contains(http, ",quotas});\n") |> should.be_true
  let ddl = text_of(files, "db/framework/counter.sql")
  string.contains(
    ddl,
    "CONSTRAINT counter_pkey PRIMARY KEY (name, key, window_start)",
  )
  |> should.be_true
  string.contains(
    ddl,
    "CREATE INDEX IF NOT EXISTS counter_window_start ON framework.counter (window_start);",
  )
  |> should.be_true
  let sql = text_of(files, "src/gen/sql.mjs")
  string.contains(
    sql,
    "INSERT INTO framework.counter(name,key,window_start,n) VALUES($1,$2,$3::timestamptz,1)\\nON CONFLICT (name,key,window_start) DO UPDATE SET n=framework.counter.n+1 RETURNING n;\\n",
  )
  |> should.be_true
  string.contains(
    sql,
    "DELETE FROM framework.counter WHERE window_start<$1::timestamptz;\\n",
  )
  |> should.be_true
  string.contains(
    text_of(files, "src/gen/shell.mjs"),
    "  execution.waitUntil(sweepCounters({db,run,at}));\n",
  )
  |> should.be_true
  let lambda = text_of(files, "src/gen/shell.lambda.mjs")
  string.contains(lambda, ",sweepCounters({db,run,at})];\n") |> should.be_true
  string.contains(
    lambda,
    "const count=(env,name,key,window)=>takeCount({db:database(env,observe),run,name,key,window});\n",
  )
  |> should.be_true
}

/// commit した fixture の生成物は、生成し直した字と 1 字も違わない(quota と、`Lambda` を宣言した lambda_target・challenge)。
pub fn regenerated_fixtures_match_test() {
  list.each(
    [
      #(fixture, "src/gen/http_runtime.mjs"),
      #(fixture, "src/gen/sql.mjs"),
      #(fixture, "src/gen/shell.mjs"),
      #(fixture, "src/gen/shell.lambda.mjs"),
      #(fixture, "src/gen/targets.json"),
      #(fixture, "db/framework/counter.sql"),
      #("gen/fixtures/lambda_target", "src/gen/shell.mjs"),
      #("gen/fixtures/lambda_target", "src/gen/shell.lambda.mjs"),
      #("gen/fixtures/lambda_target", "src/gen/sql.mjs"),
      #("gen/fixtures/lambda_target", "db/framework/counter.sql"),
      #("gen/fixtures/challenge", "src/gen/shell.lambda.mjs"),
      #("gen/fixtures/challenge", "db/framework/counter.sql"),
    ],
    fn(row) {
      let #(dir, path) = row
      let #(_, _, files) = generated(dir, [])
      let assert Ok(committed) = simplifile.read(dir <> "/" <> path)
      #(dir, path, text_of(files, path))
      |> should.equal(#(dir, path, committed))
    },
  )
}

/// 宣言しない app(notes):数えの表・SQL・掃除・天井の表のどれも無い。`http_runtime.mjs` は commit した生成物と同じ
/// (notes の commit した `sql.mjs`・`shell.mjs` は基点の生成器の字とも違う古い字なので比べない ── 基点との 1 字の比べは
/// 全 fixture の golden で見た、results の「生成物の差」)。
pub fn undeclared_app_has_no_counter_test() {
  let #(_, _, files) = generated("gen/fixtures/notes", [])
  has(files, "db/framework/counter.sql") |> should.be_false
  string.contains(text_of(files, "src/gen/sql.mjs"), "counter")
  |> should.be_false
  string.contains(text_of(files, "src/gen/shell.mjs"), "sweepCounters")
  |> should.be_false
  let http = text_of(files, "src/gen/http_runtime.mjs")
  string.contains(http, "quotas") |> should.be_false
  let assert Ok(committed) =
    simplifile.read("gen/fixtures/notes/src/gen/http_runtime.mjs")
  http |> should.equal(committed)
}

/// `targets` を宣言しない(Workers だけの)app の `quotas` も数えの表を使う ── 表・SQL・Workers の殻の掃除は出て、Lambda の殻は無い。
pub fn workers_only_quota_counts_test() {
  let #(code, lines, files) =
    generated(fixture, [
      #(
        "src/server.gleam",
        "pub const targets: List(server.Target) = [\n  server.Workers,\n  server.Lambda(faces: []),\n]\n",
        "",
      ),
    ])
  #(code, lines) |> should.equal(#(0, []))
  has(files, "db/framework/counter.sql") |> should.be_true
  has(files, "db/framework/cron_lease.sql") |> should.be_false
  has(files, "src/gen/shell.lambda.mjs") |> should.be_false
  let shell = text_of(files, "src/gen/shell.mjs")
  string.contains(shell, "import { purgeIdempotency, sweepCounters } from ")
  |> should.be_true
  // 宣言しない app の殻は予定の時刻を持たない(C5)── 掃除は呼びの時刻で窓を切る
  string.contains(shell, "  execution.waitUntil(sweepCounters({db,run}));\n")
  |> should.be_true
}

// ── 第 71 条 ────────────────────────────────────────────────────────────────

const server = "src/server.gleam"

const search =
  "    name: \"search\",\n    services: [\"note_list\", \"note_read\"],\n    party: 3,\n    browser: 2,\n    zone: \"Asia/Tokyo\","

fn search_with(name: String, services: String, party: String, zone: String) {
  "    name: \""
  <> name
  <> "\",\n    services: "
  <> services
  <> ",\n    party: "
  <> party
  <> ",\n    browser: 2,\n    zone: \""
  <> zone
  <> "\","
}

fn stops(text: String) -> #(Int, List(String)) {
  let #(code, lines, _) = generated(fixture, [#(server, search, text)])
  #(code, clause_71(lines))
}

const head = "[exit 4 contradiction] server.gleam: quotas \""

/// 名・services・上限の形。
pub fn quota_shape_test() {
  stops(search_with("Search", "[\"note_list\"]", "3", "Asia/Tokyo"))
  |> should.equal(
    #(4, [
      head <> "Search\": name is not a [a-z_][a-z0-9_]* name (article 71)",
    ]),
  )
  stops(search_with("post", "[\"note_list\"]", "3", "Asia/Tokyo"))
  |> should.equal(
    #(4, [
      head <> "post\": name appears more than once in quotas (article 71)",
      head <> "post\": name appears more than once in quotas (article 71)",
    ]),
  )
  stops(search_with("search", "[]", "3", "Asia/Tokyo"))
  |> should.equal(#(4, [head <> "search\": services is empty (article 71)"]))
  stops(search_with("search", "[\"note_find\"]", "3", "Asia/Tokyo"))
  |> should.equal(
    #(4, [
      head
      <> "search\": \"note_find\" in services is not a Service (article 71)",
    ]),
  )
  stops(search_with("search", "[\"note_list\"]", "-1", "Asia/Tokyo"))
  |> should.equal(
    #(4, [
      head <> "search\": a limit (party or browser) is negative (article 71)",
    ]),
  )
}

/// `zone` は IANA の時刻帯の名だけ(ずれの字・略称・知らない名・大文字小文字の違う綴りは exit 4)。`UTC` と
/// `Area/Location` の形は通る(ICU が別の名へ寄せる別名も)。
pub fn quota_zone_test() {
  list.each(
    [
      "+09:00",
      "JST",
      "Asia/Nowhere",
      "asia/tokyo",
      "Asia/tokyo",
      "ASIA/TOKYO",
      "",
    ],
    fn(zone) {
      stops(search_with("search", "[\"note_list\"]", "3", zone))
      |> should.equal(
        #(4, [
          head
          <> "search\": the zone \""
          <> zone
          <> "\" is not an IANA time zone name (the form Asia/Tokyo or UTC, spelled with the right case) (article 71)",
        ]),
      )
    },
  )
  list.each(
    [
      "UTC", "America/New_York", "America/Argentina/Buenos_Aires", "Etc/GMT-9",
      "US/Eastern",
    ],
    fn(zone) {
      stops(search_with("search", "[\"note_list\"]", "3", zone))
      |> should.equal(#(0, []))
    },
  )
}

const browser_cookie =
  "pub const browser: server.BrowserCookie =\n  server.BrowserCookie(\n    cookie: \"_qb\",\n    key_binding: \"QUOTA_BROWSER_KEY\",\n    max_age_days: 400,\n    declarations: [],\n  )\n"

/// `browser` が 0 より大きい天井は browser の印の宣言を要する(ゲート 2 P1-2)。宣言が無い app で `browser: 2` は exit 4、
/// 全部の天井が `browser: 0` なら宣言が無くても通る。
pub fn quota_browser_needs_cookie_test() {
  let #(code, lines, _) = generated(fixture, [#(server, browser_cookie, "")])
  #(code, clause_71(lines))
  |> should.equal(
    #(4, [
      head
      <> "search\": browser is above 0 but no browser mark (BrowserCookie) is declared, so anonymous requests always get 429 (article 71) — set browser to 0, or declare browser",
    ]),
  )
  let #(code, lines, _) =
    generated(fixture, [
      #(server, browser_cookie, ""),
      #(server, "    browser: 2,", "    browser: 0,"),
    ])
  #(code, clause_71(lines)) |> should.equal(#(0, []))
}

// ── 入口の数え(子の node)──────────────────────────────────────────────────

pub fn party_count_test() {
  all_ok("party")
}

pub fn browser_count_test() {
  all_ok("browser")
}

pub fn calendar_day_test() {
  all_ok("day")
}

pub fn count_order_test() {
  all_ok("order")
}

pub fn lambda_limit_test() {
  all_ok("lambda")
}

pub fn sweep_test() {
  all_ok("sweep")
}

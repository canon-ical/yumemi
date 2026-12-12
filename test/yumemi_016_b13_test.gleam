//// yumemi-016-b13(0.16.0 の便 B13)── 失敗の符号と status `failures`(`Status`・`ServiceStatus`・`Constraint`)、数える口の
//// Service を route の表から外すこと(第 66 条)、B15b のゲート 2 の P1(browser の鍵の log・`Origins` の比べと log・
//// `unnamed_type` の欄の名)。生成器(`failures` の表、第 63・64 条)は fixture の写しに宣言を書いて生成し、入口の検査
//// (`http.mjs`、子の node の `yumemi_016_b13_check.mjs`)は偽の spec で回す。

import gleam/list
import gleam/string
import gleeunit/should
import yumemi/gen as yumemi_gen
import yumemi/gen/stop

const notes = "gen/fixtures/notes"

const cms = "gen/fixtures/cms"

@external(javascript, "./yumemi_s1_test_ffi.mjs", "copy_app")
fn copy_app(from: String) -> String

@external(javascript, "./yumemi_s1_test_ffi.mjs", "remove_app")
fn remove_app(dir: String) -> Nil

@external(javascript, "./yumemi_s1_test_ffi.mjs", "edit")
fn edit(dir: String, path: String, from: String, to: String) -> Bool

@external(javascript, "./yumemi_016_b13_test_ffi.mjs", "check")
fn check(which: String) -> String

/// fixture `from` の写しに `edits` を当てて生成し、(停止コード, 診断の文, `http_runtime.mjs` の字)。
fn generated(
  from: String,
  edits: List(#(String, String, String)),
) -> #(Int, List(String), String) {
  let dir = copy_app(from)
  list.each(edits, fn(item) {
    let #(path, old, new) = item
    edit(dir, path, old, new) |> should.be_true
  })
  let assert Ok(#(files, found)) = yumemi_gen.generate(dir)
  remove_app(dir)
  let http = case
    list.find(files, fn(file) { file.path == "src/gen/http_runtime.mjs" })
  {
    Ok(file) -> file.text
    Error(_) -> ""
  }
  #(stop.worst(found), list.map(found, stop.line), http)
}

/// notes の写しの `src/server.gleam` に `failures` を書く(fixture に `failures` を書いた app)。
fn failures(text: String) -> List(#(String, String, String)) {
  [
    #(
      "src/server.gleam",
      "// ★ src/server.gleam",
      "import yumemi/server\n\npub const failures: List(server.Failure) = ["
        <> text
        <> "]\n\n// ★ src/server.gleam",
    ),
  ]
}

fn quiet(lines: List(String)) -> List(String) {
  list.filter(lines, fn(line) { !string.contains(line, "[exit 0 warning]") })
}

fn says(lines: List(String), text: String) -> Bool {
  list.any(lines, fn(line) { string.contains(line, text) })
}

// ── 生成:failures の表 ───────────────────────────────────────────────────────

/// 3 つの語が生成を通り(B13 の止めが外れた)、`failures` の表が宣言の順で入口へ渡る。
pub fn failures_are_generated_test() {
  let #(code, lines, http) =
    generated(
      notes,
      failures(
        "server.Status(code: \"title_taken\", status: 409), server.ServiceStatus(service: \"note_edit\", code: \"not_found\", status: 404), server.ServiceStatus(service: \"note_edit\", code: \"title_taken\", status: 422), server.ServiceStatus(service: \"note_delete\", code: \"not_found\", status: 410), server.Constraint(name: \"note_title_key\", code: \"title_taken\")",
      ),
    )
  quiet(lines) |> should.equal([])
  code |> should.equal(0)
  string.contains(
    http,
    "const failures={status:{'title_taken':409},services:{'note_edit':{'not_found':404,'title_taken':422},'note_delete':{'not_found':410}},constraints:{'note_title_key':'title_taken'}};\n",
  )
  |> should.be_true
  string.contains(http, ",subjectFree,apiKeyPattern:keyPattern,failures});\n")
  |> should.be_true
}

/// 同じ符号の `Status` と `ServiceStatus`、Service の違う同じ符号の `ServiceStatus` は重なりでない。
pub fn same_code_in_different_rows_is_fine_test() {
  let #(code, lines, _) =
    generated(
      notes,
      failures(
        "server.Status(code: \"not_found\", status: 404), server.ServiceStatus(service: \"note_edit\", code: \"not_found\", status: 410), server.ServiceStatus(service: \"note_delete\", code: \"not_found\", status: 422), server.Constraint(name: \"a\", code: \"not_found\"), server.Constraint(name: \"b\", code: \"not_found\")",
      ),
    )
  quiet(lines) |> should.equal([])
  code |> should.equal(0)
}

/// 第 65 条:status の幅の外・無い Service・同じ宣言が 2 つ・符号と制約名の綴りは、宣言の矛盾(exit 4)。
pub fn failure_conflicts_stop_test() {
  let #(code, lines, _) =
    generated(
      notes,
      failures(
        "server.Status(code: \"moved\", status: 302), server.ServiceStatus(service: \"note_edit\", code: \"big\", status: 600), server.ServiceStatus(service: \"no_such\", code: \"x\", status: 404), server.Status(code: \"dup\", status: 409), server.Status(code: \"dup\", status: 409), server.ServiceStatus(service: \"note_edit\", code: \"twice\", status: 400), server.ServiceStatus(service: \"note_edit\", code: \"twice\", status: 404), server.Constraint(name: \"note_key\", code: \"a\"), server.Constraint(name: \"note_key\", code: \"b\"), server.Status(code: \"Bad-Code\", status: 400), server.Constraint(name: \"Note-Key\", code: \"c\"), server.Constraint(name: \"cccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccc\", code: \"c\"), server.Constraint(name: \"ddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddd\", code: \"c\")",
      ),
    )
  code |> should.equal(4)
  says(
    lines,
    "Status(code: \"moved\"): status 302 is outside 400–599 (article 65)",
  )
  |> should.be_true
  says(
    lines,
    "ServiceStatus(service: \"note_edit\", code: \"big\"): status 600 is outside 400–599 (article 65)",
  )
  |> should.be_true
  says(
    lines,
    "ServiceStatus(service: \"no_such\", code: \"x\"): no such Service (article 65)",
  )
  |> should.be_true
  says(lines, "Status(code: \"dup\") appears more than once (article 65)")
  |> should.be_true
  says(
    lines,
    "ServiceStatus(service: \"note_edit\", code: \"twice\") appears more than once (article 65)",
  )
  |> should.be_true
  says(
    lines,
    "Constraint(name: \"note_key\") appears more than once (article 65)",
  )
  |> should.be_true
  says(
    lines,
    "Status(code: \"Bad-Code\"): code \"Bad-Code\" is not [a-z][a-z0-9_]*",
  )
  |> should.be_true
  says(
    lines,
    "Constraint(name: \"Note-Key\"): the constraint name is not a plain SQL identifier",
  )
  |> should.be_true
  // PostgreSQL は識別子を 63 byte で切る ── 64 byte は止まり、63 byte は通る
  says(lines, "the constraint name is longer than 63 bytes (article 65)")
  |> should.be_true
  says(
    lines,
    "Constraint(name: \"cccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccc\"): the constraint name is longer than 63 bytes",
  )
  |> should.be_true
  says(
    lines,
    "Constraint(name: \"ddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddd\")",
  )
  |> should.be_false
  // 幅の端(400・599)は通る
  let #(code, _, _) =
    generated(
      notes,
      failures(
        "server.Status(code: \"low\", status: 400), server.Status(code: \"high\", status: 599)",
      ),
    )
  code |> should.equal(0)
}

/// 宣言の無い app の `http_runtime.mjs` に `failures` の語は出ない。
pub fn undeclared_app_has_no_failures_test() {
  let #(code, _, http) = generated(notes, [])
  code |> should.equal(0)
  string.contains(http, "failures") |> should.be_false
}

// ── 生成:API key の入口の Origins(B15b のゲート 2 P1-3)─────────────────────

/// API key の入口に `Origins` を書くと exit 4(検査 3 が API key の入口の Origin を見ず、書いても効かない)。
pub fn origins_on_an_api_key_entry_stops_test() {
  let #(code, lines, _) =
    generated(notes, [
      #(
        "src/entry.gleam",
        "import yumemi/entry.{type Entry, All, Anonymous, AnySubject, Http, NoPages}",
        "import yumemi/entry.{type Entry, All, Anonymous, AnySubject, ApiKey, HttpApi, NoPages}",
      ),
      #(
        "src/entry.gleam",
        "  Http(\n    name: \"api\",",
        "  HttpApi(\n    name: \"api\",",
      ),
      #(
        "src/entry.gleam",
        "    pages: NoPages,",
        "    credential: ApiKey(per_minute: 60),\n    pages: NoPages,",
      ),
      #(
        "src/server.gleam",
        "// ★ src/server.gleam",
        "import yumemi/server\n\npub const intake: List(server.Intake) = [server.Origins(entry: \"api\", env: \"API_ORIGINS\")]\n\n// ★ src/server.gleam",
      ),
    ])
  code |> should.equal(4)
  says(
    lines,
    "Origins(entry: \"api\"): the entry uses an API key and does not look at Origin",
  )
  |> should.be_true
}

// ── 生成:数える口の Service の route(第 66 条)─────────────────────────────

const gate = "public/src/gate.gleam"

const resolve = "src/service/page_resolve.gleam"

/// cms の写しの数える口を `ToService("page_resolve")` に替える(musearch の pageview_record の形の Args)。
fn to_service() -> List(#(String, String, String)) {
  [
    #(
      gate,
      "sink: Store(
      resolve: Some(\"page_resolve\"),
      rollup_by: [\"section\"],
      exclude_when: [\"own\"],
    ),",
      "sink: ToService(\"page_resolve\"),",
    ),
    #(gate, "Slug, Store,", "Slug, ToService,"),
    #(
      resolve,
      "Args(path: String)",
      "Args(id: title.Title, client_at: time.Datetime, kind: NavKind, path: title.Title, prev: option.Option(title.Title), referrer_path: option.Option(String), referrer_host: option.Option(title.Title), source_key: option.Option(title.Title))",
    ),
    #(
      resolve,
      "import gleam/string",
      "import gleam/option\nimport gleam/string\nimport gen/types/title\nimport yumemi/time\n\npub type NavKind {\n  Initial\n  Reload\n  Spa\n}",
    ),
  ]
}

fn with_server(text: String) -> List(#(String, String, String)) {
  list.append(to_service(), [
    #(
      "src/server.gleam",
      "pub const attached: List(server.Attached) = [",
      text <> "\n\npub const attached: List(server.Attached) = [",
    ),
  ])
}

/// route の宣言(`Route`・`RouteVia`・別名)が数える口の Service を名指すと exit 4。`Internal` と、名指さない app は通る。
pub fn counted_service_has_no_route_test() {
  let #(code, lines, _) = generated(cms, to_service())
  code |> should.equal(0)
  says(lines, "(article 66)") |> should.be_false
  let #(code, lines, _) =
    generated(
      cms,
      with_server(
        "pub const routes: List(server.Route) = [server.Route(service: \"page_resolve\", method: Post, path: \"/api/pv\")]",
      ),
    )
  code |> should.equal(4)
  says(
    lines,
    "routes POST /api/pv names page_resolve, the counting sink Service of the gate's pageview (public) (article 66) — only the pageview endpoint calls a counting sink Service; give it no route",
  )
  |> should.be_true
  let #(code, lines, _) =
    generated(
      cms,
      with_server(
        "pub const aliases: List(server.Alias) = [server.Alias(name: \"pv_alt\", service: \"page_resolve\", method: Post, path: \"/api/pv2\", credential: server.Session, external_id: False)]",
      ),
    )
  code |> should.equal(4)
  says(
    lines,
    "aliases pv_alt names page_resolve, the counting sink Service of the gate's pageview (public) (article 66) — only the pageview endpoint calls a counting sink Service; give it no route",
  )
  |> should.be_true
  let #(code, lines, _) =
    generated(
      cms,
      with_server(
        "pub const routes: List(server.Route) = [server.Internal(service: \"page_resolve\")]",
      ),
    )
  says(lines, "(article 66)") |> should.be_false
  code |> should.equal(0)
}

// ── 入口の検査(子の node)────────────────────────────────────────────────────

fn all_ok(output: String) -> Nil {
  let lines = string.split(output, "\n")
  list.filter(lines, fn(line) { !string.starts_with(line, "ok ") })
  |> should.equal([])
  { output != "" } |> should.be_true
}

/// 業務の失敗の status は `services`・`status`・★ の `failure_status`・422 の順。表が無ければ前と同じ。
pub fn failure_status_reads_the_table_first_test() {
  check("status") |> all_ok
}

/// DB の制約の違反は `constraints` の符号の業務の失敗に写り、status は同じ表。表に無い制約は前と同じ 503。
pub fn constraint_maps_to_a_business_failure_test() {
  check("constraint") |> all_ok
}

/// 数える口の Service は HTTP の照合に出ず(別名の行も)、受け口からは呼ばれる。
pub fn counted_service_is_not_routed_test() {
  check("counted") |> all_ok
}

/// browser の鍵が無い・短くて署名できないとき、理由と binding の名の 1 行(値は出さない)。
pub fn browser_key_refusal_is_logged_test() {
  check("keys") |> all_ok
}

/// `Origins` の比べは小文字と既定の port の除去で揃え、外れたら 1 行。宣言の無い入口は前と同じ。
pub fn origins_are_normalized_and_logged_test() {
  check("origins") |> all_ok
}

/// `unnamed_type` の log の message に、★ の素の object の key は出ない(Gleam の値の欄の名は出る)。
pub fn unnamed_type_hides_plain_object_keys_test() {
  check("log") |> all_ok
}

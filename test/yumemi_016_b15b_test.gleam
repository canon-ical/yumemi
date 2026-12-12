//// yumemi-016-b15b(0.16.0 の便 B15b)── 冪等の外し `Idempotent(enabled: False)`・入口ごとの origin `Origins`・数える受け口の
//// path の検査と、runtime が env を直に読まず `t.vars` / `t.secret` を読むこと。生成器(`idempotencyOff`・`origins` の表、
//// record の判定 `reader.record_of`)と、入口の検査(`http.mjs`、子の node の `yumemi_016_b15b_check.mjs`)の両方を見る。

import glance
import gleam/list
import gleam/option
import gleam/string
import gleeunit/should
import yumemi/gen as yumemi_gen
import yumemi/gen/reader
import yumemi/gen/source
import yumemi/gen/stop

const notes = "gen/fixtures/notes"

@external(javascript, "./yumemi_s1_test_ffi.mjs", "copy_app")
fn copy_app(from: String) -> String

@external(javascript, "./yumemi_s1_test_ffi.mjs", "remove_app")
fn remove_app(dir: String) -> Nil

@external(javascript, "./yumemi_s1_test_ffi.mjs", "edit")
fn edit(dir: String, path: String, from: String, to: String) -> Bool

@external(javascript, "./yumemi_016_b15b_test_ffi.mjs", "check")
fn check(which: String) -> String

fn generated(
  edits: List(#(String, String, String)),
) -> #(Int, List(String), String) {
  let dir = copy_app(notes)
  list.each(edits, fn(item) {
    let #(path, from, to) = item
    edit(dir, path, from, to) |> should.be_true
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

fn intake(text: String) -> List(#(String, String, String)) {
  [
    #(
      "src/server.gleam",
      "// ★ src/server.gleam",
      "import yumemi/server\n\npub const intake: List(server.Intake) = ["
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

// ── 生成:Idempotent ──────────────────────────────────────────────────────────

/// `Idempotent(enabled: False)` は生成が通り(止めが外れた)、`idempotencyOff` の表が入口へ渡る。
pub fn idempotent_off_is_generated_test() {
  let #(code, lines, http) =
    generated(intake(
      "server.Idempotent(service: \"note_create\", enabled: False)",
    ))
  quiet(lines) |> should.equal([])
  code |> should.equal(0)
  string.contains(http, "const idempotencyOff=['note_create'];\n")
  |> should.be_true
  string.contains(
    http,
    ",subjectFree,apiKeyPattern:keyPattern,idempotencyOff});\n",
  )
  |> should.be_true
}

/// `enabled: True` は既定と同じで、表に出ない。
pub fn idempotent_on_is_the_default_test() {
  let #(code, lines, http) =
    generated(intake(
      "server.Idempotent(service: \"note_create\", enabled: True)",
    ))
  quiet(lines) |> should.equal([])
  code |> should.equal(0)
  string.contains(http, "idempotencyOff") |> should.be_false
}

/// 無い Service・読みの Service・True と False の両方は、宣言の矛盾(exit 4)。
pub fn idempotent_conflicts_stop_test() {
  let #(code, lines, _) =
    generated(intake(
      "server.Idempotent(service: \"no_such\", enabled: False), server.Idempotent(service: \"note_list\", enabled: False), server.Idempotent(service: \"note_edit\", enabled: False), server.Idempotent(service: \"note_edit\", enabled: True)",
    ))
  code |> should.equal(4)
  says(lines, "Idempotent(service: \"no_such\"): no such Service")
  |> should.be_true
  says(lines, "Idempotent(service: \"note_list\"): the Service is a read")
  |> should.be_true
  says(
    lines,
    "Idempotent(service: \"note_edit\") appears with both enabled: True and enabled: False",
  )
  |> should.be_true
}

// ── 生成:Origins ─────────────────────────────────────────────────────────────

/// `Origins` は生成が通り、`origins` の表(入口の名 -> env の名)が入口へ渡る。
pub fn origins_is_generated_test() {
  let #(code, lines, http) =
    generated(intake("server.Origins(entry: \"api\", env: \"API_ORIGINS\")"))
  quiet(lines) |> should.equal([])
  code |> should.equal(0)
  string.contains(http, "const origins={api:'API_ORIGINS'};\n")
  |> should.be_true
  string.contains(http, ",subjectFree,apiKeyPattern:keyPattern,origins});\n")
  |> should.be_true
}

/// 無い入口・同じ入口に 2 つは、宣言の矛盾(exit 4)。
pub fn origins_conflicts_stop_test() {
  let #(code, lines, _) =
    generated(intake(
      "server.Origins(entry: \"no_such\", env: \"A\"), server.Origins(entry: \"api\", env: \"A\"), server.Origins(entry: \"api\", env: \"B\")",
    ))
  code |> should.equal(4)
  says(lines, "Origins(entry: \"no_such\"): no such entry") |> should.be_true
  says(lines, "Origins(entry: \"api\") appears more than once")
  |> should.be_true
}

/// 3 つの宣言を並べてよく、表は宣言の順。
pub fn all_intake_words_together_test() {
  let #(code, lines, http) =
    generated(intake(
      "server.EmptyIsNone(service: \"note_create\"), server.Idempotent(service: \"note_create\", enabled: False), server.Origins(entry: \"api\", env: \"API_ORIGINS\")",
    ))
  quiet(lines) |> should.equal([])
  code |> should.equal(0)
  string.contains(
    http,
    ",subjectFree,apiKeyPattern:keyPattern,emptyIsNone,idempotencyOff,origins});\n",
  )
  |> should.be_true
}

/// 宣言の無い app の `http_runtime.mjs` に、`idempotencyOff`・`origins` の語は出ない。
pub fn undeclared_app_has_no_b15b_words_test() {
  let #(code, _, http) = generated([])
  code |> should.equal(0)
  string.contains(http, "idempotencyOff") |> should.be_false
  string.contains(http, "origins") |> should.be_false
}

// ── record の判定(back と live の 1 本)─────────────────────────────────────

fn unit(path: String, text: String) -> source.Unit {
  let assert Ok(module) = glance.module(text)
  source.Unit(path: path, text: text, module: module)
}

/// `reader.record_of`:app の unit の、構成子 1 つ・欄が全部名付き・opaque でない型だけ。`gen/types/*` と `yumemi/*` は値型。
/// `src/gen/` に手で置いた record も record(back と live が同じに読む ── B15a のゲート 2 の P1-1)。
pub fn record_of_is_one_line_test() {
  let text =
    "pub type Meta {\n  Meta(a: String, b: Int)\n}\npub type Sum {\n  One(a: String)\n  Two(b: String)\n}\npub opaque type Hidden {\n  Hidden(a: String)\n}\npub type Bare {\n  Bare(String)\n}\npub type Box(a) {\n  Box(item: a)\n}\n"
  let units = [
    unit("service/note_create", text),
    unit("gen/hand", text),
    unit("gen/types/link_id", text),
  ]
  let is = fn(path, name) {
    option.is_some(reader.record_of(units, path, name))
  }
  is("service/note_create", "Meta") |> should.be_true
  is("gen/hand", "Meta") |> should.be_true
  is("gen/types/link_id", "Meta") |> should.be_false
  is("yumemi/party", "Meta") |> should.be_false
  is("service/note_create", "Sum") |> should.be_false
  is("service/note_create", "Hidden") |> should.be_false
  is("service/note_create", "Bare") |> should.be_false
  is("service/no_such", "Meta") |> should.be_false
  // 型引数のある record も record(back は語彙を導けず hook を促す、live は JSON で送る)
  is("service/note_create", "Box") |> should.be_true
}

/// 型引数のある record の Args は、back が「型引数のある record」と言って exit 4(hook を促す)。
pub fn record_with_type_parameters_stops_test() {
  let #(code, lines, _) =
    generated([
      #(
        "src/service/note_create.gleam",
        "  Args(title: NoteTitle, body: NoteBody)\n}",
        "  Args(title: NoteTitle, body: NoteBody, box: Box(String))\n}\n\npub type Box(a) {\n  Box(item: a)\n}",
      ),
    ])
  code |> should.equal(4)
  says(lines, "service/note_create.Box is a record with type parameters")
  |> should.be_true
}

// ── 入口の検査(子の node)────────────────────────────────────────────────────

fn all_ok(output: String) -> Nil {
  let lines = string.split(output, "\n")
  list.filter(lines, fn(line) { !string.starts_with(line, "ok ") })
  |> should.equal([])
  { output != "" } |> should.be_true
}

/// `idempotencyOff` の Service は冪等の記録を引かず書かない。宣言の無い Service は今までどおり。
pub fn idempotent_off_skips_the_record_test() {
  check("idempotent") |> all_ok
}

/// env を渡さず Target だけを渡しても、入口の host・cookie の domain・isolate の印・MCP の metadata と Bearer が引ける。
pub fn target_only_reaches_the_entry_test() {
  check("target") |> all_ok
}

/// browser の鍵は 32 字より短ければ無いのと同じ。
pub fn short_browser_key_is_refused_test() {
  check("keys") |> all_ok
}

/// `Origins` の入口の書きと socket の口は、env の origin の並びだけを通す。
pub fn origins_limit_the_entry_test() {
  check("origins") |> all_ok
}

/// 数える受け口は path に `?`・`#` を持つ event を数えない。
pub fn pageview_path_is_a_pathname_test() {
  check("pageview") |> all_ok
}

/// `unnamed_type` の失敗は log に message を出す(SQLSTATE 22 は今までどおり出さない)。
pub fn unnamed_type_message_is_logged_test() {
  check("log") |> all_ok
}

/// 画面の GET の送りが JSON の欄を JSON の 1 欄に載せ、空の List は `[]` を送る。
pub fn live_get_sends_json_fields_test() {
  check("live") |> all_ok
}

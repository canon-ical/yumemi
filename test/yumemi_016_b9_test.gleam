//// yumemi-016-b9(0.16.0 の便 B9)── 申告をアカウントの同意で満たす(`ConsentDeclaration`)と、面が数える口の Service を
//// 呼ぶ形の止め(第 67 条、B13 のゲート 2 の P1-2)。生成器は cms の fixture の写しに宣言を書いて生成し、入口の検査
//// (`http.mjs`、子の node の `yumemi_016_b9_check.mjs`)は偽の spec で回す。

import gleam/list
import gleam/string
import gleeunit/should
import yumemi/gen as yumemi_gen
import yumemi/gen/stop

const cms = "gen/fixtures/cms"

@external(javascript, "./yumemi_s1_test_ffi.mjs", "copy_app")
fn copy_app(from: String) -> String

@external(javascript, "./yumemi_s1_test_ffi.mjs", "remove_app")
fn remove_app(dir: String) -> Nil

@external(javascript, "./yumemi_s1_test_ffi.mjs", "edit")
fn edit(dir: String, path: String, from: String, to: String) -> Bool

@external(javascript, "./yumemi_016_b9_test_ffi.mjs", "check")
fn check(which: String) -> String

@external(javascript, "./yumemi_016_b9_test_ffi.mjs", "write_file")
fn write_file(dir: String, path: String, text: String) -> Nil

/// fixture `from` の写しに `edits` を当てて生成し、(停止コード, 診断の文, `http_runtime.mjs` の字)。
fn generated(
  from: String,
  edits: List(#(String, String, String)),
) -> #(Int, List(String), String) {
  generated_writing(from, edits, [])
}

/// `generated` の、写しに新しい file(`files` の (path, 字))も書く形。
fn generated_writing(
  from: String,
  edits: List(#(String, String, String)),
  files: List(#(String, String)),
) -> #(Int, List(String), String) {
  let dir = copy_app(from)
  list.each(edits, fn(item) {
    let #(path, old, new) = item
    edit(dir, path, old, new) |> should.be_true
  })
  list.each(files, fn(item) { write_file(dir, item.0, item.1) })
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

fn quiet(lines: List(String)) -> List(String) {
  list.filter(lines, fn(line) { !string.contains(line, "[exit 0 warning]") })
}

fn says(lines: List(String), text: String) -> Bool {
  list.any(lines, fn(line) { string.contains(line, text) })
}

// ── 生成:ConsentDeclaration ────────────────────────────────────────────────

const server = "src/server.gleam"

/// cms の写しの申告 `adult` を同意 `consent` で満たす形に替える。
fn consent_declaration(consent: String) -> List(#(String, String, String)) {
  [
    #(
      server,
      "Declaration(kind: \"adult\", claim: \"adult_declared_at\", max_age_days: 395),",
      "server.ConsentDeclaration(kind: \"adult\", claim: \"adult_declared_at\", max_age_days: 395, consent: \""
        <> consent
        <> "\"),",
    ),
    #(
      server,
      "[\"use\", \"handling\", \"identity\"]",
      "[\"use\", \"handling\", \"identity\", \"adult\"]",
    ),
  ]
}

/// 生成を通り(D0 の B9 の止めが外れた)、`browserCookie` の申告に同意の名が入る。`consent` の無い申告には書かない。
pub fn consent_declaration_is_generated_test() {
  let #(code, lines, http) = generated(cms, consent_declaration("adult"))
  quiet(lines) |> should.equal([])
  code |> should.equal(0)
  string.contains(
    http,
    "declarations:[{kind:'adult',claim:'adult_declared_at',maxAgeDays:395,consent:'adult'},{kind:'region',claim:'region_declared_at',maxAgeDays:30}]}",
  )
  |> should.be_true
}

/// 同意の名が `consents` に無ければ exit 4(第 32 条の同意の綴りと同じ止め)。
pub fn consent_declaration_names_a_declared_consent_test() {
  let #(code, lines, _) = generated(cms, consent_declaration("adulthood"))
  code |> should.equal(4)
  says(
    lines,
    "server.gleam: ConsentDeclaration(kind: \"adult\") in browser.declarations: the consent \"adulthood\" is not in `consents` of src/server.gleam",
  )
  |> should.be_true
}

/// 宣言しない cms は前のまま(`consent` の欄を書かない)。
pub fn plain_declaration_is_unchanged_test() {
  let #(code, _, http) = generated(cms, [])
  code |> should.equal(0)
  string.contains(http, "consent:") |> should.be_false
  string.contains(
    http,
    "declarations:[{kind:'adult',claim:'adult_declared_at',maxAgeDays:395},{kind:'region',claim:'region_declared_at',maxAgeDays:30}]}",
  )
  |> should.be_true
}

// ── 生成:面が数える口の Service を呼ぶ(第 67 条)────────────────────────────

const gate = "public/src/gate.gleam"

const resolve = "src/service/page_resolve.gleam"

/// cms の写しの数える口を `ToService("page_resolve")` に替える(B13 の test と同じ形)。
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

/// 面の Block が数える口の Service の Out を読む(面の api に route が出るが、runtime は引かない)。
fn face_calls_counted() -> List(#(String, String, String)) {
  list.append(to_service(), [
    #(
      "public/src/blocks/notice.gleam",
      "import yumemi/front/el",
      "import yumemi/front/el\nimport gen/out/page_resolve",
    ),
    #(
      "public/src/blocks/notice.gleam",
      "pub type In =\n  Nil",
      "pub type In =\n  page_resolve.Out",
    ),
  ])
}

/// 面が数える口の Service を呼ぶと exit 4 で面と Service を名指す。呼ばない app は通る。
pub fn face_calling_a_counted_service_stops_test() {
  let #(code, lines, _) = generated(cms, to_service())
  code |> should.equal(0)
  says(lines, "(article 67)") |> should.be_false
  let #(code, lines, _) = generated(cms, face_calls_counted())
  code |> should.equal(4)
  says(
    lines,
    "public: the face calls page_resolve, the counting sink Service of the gate's pageview (public), which has no api route (404 at run time) (article 67) — do not call it from a face; only the pageview endpoint calls a counting sink Service",
  )
  |> should.be_true
}

const counted_stop =
  "public: the face calls page_resolve, the counting sink Service of the gate's pageview (public), which has no api route (404 at run time) (article 67) — do not call it from a face; only the pageview endpoint calls a counting sink Service"

/// 面の Layout の Widget が数える口の Service を `of` に置く(ゲート 2 の P2-2)。
pub fn widget_calling_a_counted_service_stops_test() {
  let #(code, lines, _) =
    generated(
      cms,
      list.append(to_service(), [
        #(
          "public/src/layout.gleam",
          "Widget(area: \"page\", of: service.WidgetList, render: One(blocks.Feed)),",
          "Widget(area: \"page\", of: service.PageResolve, render: One(blocks.Feed)),",
        ),
      ]),
    )
  code |> should.equal(4)
  says(lines, counted_stop) |> should.be_true
}

/// 面の Component の `calls` が数える口の Service を名指す(ゲート 2 の P2-2)。
pub fn component_calls_a_counted_service_stops_test() {
  let #(code, lines, _) =
    generated_writing(cms, to_service(), [
      #(
        "public/src/components/count_send.gleam",
        component("[service.PageResolve]", ""),
      ),
    ])
  code |> should.equal(4)
  says(lines, counted_stop) |> should.be_true
}

/// 面の Component の `reloads` の `read` が数える口の Service(`calls` は別の Service)(ゲート 2 の P2-2)。
pub fn component_reloads_a_counted_service_stops_test() {
  let #(code, lines, _) =
    generated_writing(cms, to_service(), [
      #(
        "public/src/components/count_send.gleam",
        component(
          "[service.WidgetList]",
          "\npub const reloads: live.Reloads(service.Service, resolve.Field) = live.Reloads(\n  read: service.PageResolve,\n  on: [resolve.Path],\n)\n",
        ),
      ),
    ])
  code |> should.equal(4)
  says(lines, counted_stop) |> should.be_true
}

/// 数える口の Service を呼ぶ Component の字(`calls` と、足す `reloads` の行)。
fn component(calls: String, reloads: String) -> String {
  "//// 数える口の Service を呼ぶ Component(第 67 条の test)。

import gen/live/page_resolve as resolve
import gen/route
import gen/service
import yumemi/front/el.{type Element}
import yumemi/front/html
import yumemi/front/live

pub const calls: List(service.Service) = " <> calls <> "

pub const after_send: List(#(service.Service, live.After(route.Route))) = []
" <> reloads <> "
pub fn view(_it: resolve.Args) -> Element {
  html.div_([], [el.text(\"数える\")])
}
"
}

// ── 入口の検査(子の node)────────────────────────────────────────────────────

fn all_ok(output: String) -> Nil {
  let lines = string.split(output, "\n")
  list.filter(lines, fn(line) { !string.starts_with(line, "ok ") })
  |> should.equal([])
  { output != "" } |> should.be_true
}

/// 匿名は cookie の申告だけ、session の主体がいるブラウザの要求は同意だけ、API key・MCP は cookie だけ。
pub fn declaration_reads_the_account_consent_test() {
  check("read") |> all_ok
}

/// ★ の `judge` は写しの後に走り、入口ごとの例外で上書きできる。
pub fn judge_hook_runs_after_the_mapping_test() {
  check("hook") |> all_ok
}

/// session の読みが、同意を持つアカウントの cookie に申告を焼き直す(`Set-Cookie` と `framework/browser` の行)。
pub fn session_read_bakes_the_declaration_test() {
  check("bake") |> all_ok
}

/// 焼けない(DB・鍵)とき応答はそのまま、log は 1 行で値を出さない。
pub fn failed_bake_keeps_the_response_test() {
  check("fail") |> all_ok
}

/// `consent` の無い browser の宣言では読みも session の読みも前と同じ。
pub fn plain_browser_is_unchanged_test() {
  check("plain") |> all_ok
}

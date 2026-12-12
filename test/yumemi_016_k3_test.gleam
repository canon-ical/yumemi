//// 0.16.0 K3(kit の便 3)── 逃げ道の上げ口 `yumemi.upload`(印 7)、`attr.sandbox`(印 8)、Style の `Hide`(印 4 の表示の語)。
//// browser と生成器で見る所は `yumemi_016_k3_check.mjs`(1 回の走りを語ごとの test が読む)。
//// r2:Service を名指す `css.SentOk`(生成の `gen/live/<service>` の `succeeded`)、上げの失敗の `status`。

import glance
import gleam/list
import gleam/string
import gleeunit/should
import simplifile
import yumemi/front/attr
import yumemi/front/css
import yumemi/front/el
import yumemi/front/html
import yumemi/front/sketch_css
import yumemi/gen/emit/front as front_emit
import yumemi/gen/emit/hash
import yumemi/gen/face
import yumemi/gen/reader
import yumemi/gen/reader/front
import yumemi/gen/source
import yumemi/gen/stop

@external(javascript, "./yumemi_016_k3_test_ffi.mjs", "k3_check")
fn k3_check() -> String

/// check の出力のうち `prefix` で始まる名の行が 1 つ以上あり、どれも ok か。
fn checked(prefix: String) -> Nil {
  let lines =
    k3_check()
    |> string.split("\n")
    |> list.filter(fn(line) {
      string.starts_with(line, "ok " <> prefix)
      || string.starts_with(line, "NG " <> prefix)
      || string.starts_with(line, "NG exit")
    })
  case lines != [] && list.all(lines, string.starts_with(_, "ok ")) {
    True -> Nil
    False -> {
      let _ =
        should.equal(string.join(lines, "\n"), "(all ok: " <> prefix <> ")")
      Nil
    }
  }
}

fn frame(allows: List(attr.Sandbox)) -> String {
  el.to_string(html.iframe_([attr.sandbox(allows)], []))
}

// ── 印 8 attr.sandbox ──────────────────────────────────────────────────────

/// heaven_frame の 4 語は書いた順に空白で繋がる。
pub fn sandbox_heaven_frame_allows_test() {
  frame([
    attr.AllowScripts,
    attr.AllowSameOrigin,
    attr.AllowPopups,
    attr.AllowPopupsToEscapeSandbox,
  ])
  |> should.equal(
    "<iframe sandbox=\"allow-scripts allow-same-origin allow-popups allow-popups-to-escape-sandbox\"></iframe>",
  )
}

/// 空の list は値の空の `sandbox`(全部を禁じる)。属性を落とさない。
pub fn sandbox_empty_forbids_all_test() {
  frame([]) |> should.equal("<iframe sandbox></iframe>")
}

/// 重なった語は 1 つ、字は値の escape を通る(語は型なので素の字は入らない)。
pub fn sandbox_repeated_allow_once_test() {
  frame([attr.AllowForms, attr.AllowForms, attr.AllowModals])
  |> should.equal("<iframe sandbox=\"allow-forms allow-modals\"></iframe>")
}

/// SSR の字と、断片を `morph` で当てた client の字が同じ。12 語はどれも browser が知る語。
pub fn sandbox_ssr_and_client_in_browser_test() {
  checked("sandbox:")
}

// ── 印 4 Hide ────────────────────────────────────────────────────────────

/// `Hide` は `display: none`。`State(Succeeded, [Hide])` は `:state(ok)` と写しの `data-yumemi-state` の 2 通り。
pub fn hide_in_succeeded_state_css_test() {
  let #(text, name) =
    sketch_css.collect(fn() {
      sketch_css.class_name(
        css.class([
          css.Flow(css.Stack(css.Px(8.0))),
          css.State(css.Succeeded, [css.Hide]),
        ]),
      )
    })
  string.contains(
    text,
    "." <> name <> ":is(:state(ok) *) {\n      display: none;",
  )
  |> should.be_true
  string.contains(
    text,
    "." <> name <> ":is([data-yumemi-state~=\"ok\"] *) {\n      display: none;",
  )
  |> should.be_true
  string.contains(text, "display: flex;") |> should.be_true
}

/// `Responsive` の中の `State(Succeeded, [Hide])` も 2 通りの選択子で出る。
pub fn hide_in_responsive_state_css_test() {
  let #(text, _) =
    sketch_css.collect(fn() {
      sketch_css.class_name(
        css.class([
          css.Responsive(css.SP, [css.State(css.Succeeded, [css.Hide])]),
        ]),
      )
    })
  string.contains(text, ":is(:state(ok) *)") |> should.be_true
  string.contains(text, ":is([data-yumemi-state~=\"ok\"] *)") |> should.be_true
  string.contains(text, "display: none;") |> should.be_true
}

/// 実の browser で、状態の規則が同じ class の Flow(flex・grid)に勝ち、状態が替われば戻る。
pub fn hide_beats_generated_display_in_browser_test() {
  checked("Hide:")
}

// ── 印 7 yumemi.upload ─────────────────────────────────────────────────────

/// 面の逃げ道と kit の逃げ道(`<kit>.<name>`)の両方に `upload` と `block` が渡り、`upload(file)` が key を返す。
pub fn upload_reaches_face_and_kit_escapes_test() {
  checked("upload:")
  checked("page:")
}

/// 逃げ道のある面(article の public)の束ねた client.mjs は `upload` を渡し、逃げ道の無い面(cms の public)の
/// client.mjs は `yumemi:` の行を持たない(commit した fixture。基点の生成物との差は results に)。
pub fn upload_only_on_faces_with_escapes_test() {
  let assert Ok(article) =
    simplifile.read(
      "gen/fixtures/article/public/priv/static/_yumemi/client.mjs",
    )
  string.contains(article, "yumemi:{block,upload}") |> should.be_true
  let assert Ok(cms) =
    simplifile.read("gen/fixtures/cms/public/priv/static/_yumemi/client.mjs")
  string.contains(cms, "yumemi:{") |> should.be_false
  // 上げ先の path は runtime の 1 か所(逃げ道の口には出ない)
  let assert Ok(runtime) = simplifile.read("src/yumemi/front/interactive.mjs")
  string.split(runtime, "\"/api/blobs\"") |> list.length |> should.equal(2)
}

// ── 4 新しい語は条文の判定を変えない ─────────────────────────────────────────────

/// article の写しの Block に新しい語を書いても、生成器の exit・逃げ道と生の CSS の行・束ねた client.mjs が同じ。
pub fn new_words_keep_generator_verdicts_test() {
  checked("gen:")
}

// ── 印 4 SentOk(r2、案 A)───────────────────────────────────────────────────

/// `State(SentOk(service), [Hide])` は `ok` と `sent-<service>` の両方が立つ間だけ(`:state()` と写しの 2 通り)。
pub fn sent_ok_names_the_service_css_test() {
  let #(text, name) =
    sketch_css.collect(fn() {
      sketch_css.class_name(
        css.class([
          css.Flow(css.Stack(css.Px(8.0))),
          css.State(css.SentOk("article_publish"), [css.Hide]),
        ]),
      )
    })
  string.contains(
    text,
    "."
      <> name
      <> ":is(:state(ok):state(sent-article_publish) *) {\n      display: none;",
  )
  |> should.be_true
  string.contains(
    text,
    "."
      <> name
      <> ":is([data-yumemi-state~=\"ok\"][data-yumemi-state~=\"sent-article_publish\"] *) {\n      display: none;",
  )
  |> should.be_true
  // 名指しの無い `ok` だけの規則は出ない
  string.contains(text, ":is(:state(ok) *)") |> should.be_false
}

/// `Responsive` の中でも 2 通りの選択子で出る。Service の名でない字は規則を出さない。
pub fn sent_ok_in_responsive_and_bad_name_test() {
  let #(text, _) =
    sketch_css.collect(fn() {
      sketch_css.class_name(
        css.class([
          css.Responsive(css.SP, [
            css.State(css.SentOk("article_create"), [css.Hide]),
          ]),
        ]),
      )
    })
  string.contains(text, ":is(:state(ok):state(sent-article_create) *)")
  |> should.be_true
  string.contains(
    text,
    ":is([data-yumemi-state~=\"ok\"][data-yumemi-state~=\"sent-article_create\"] *)",
  )
  |> should.be_true
  let #(bad, _) =
    sketch_css.collect(fn() {
      sketch_css.class_name(
        css.class([css.State(css.SentOk("x) *, body :is(y"), [css.Hide])]),
      )
    })
  string.contains(bad, "body") |> should.be_false
  string.contains(bad, "display: none") |> should.be_false
}

/// `Responsive` の中でも、Service の名でない字は規則を 1 つも出さない(`component_state_in_media` の柵)。
pub fn sent_ok_bad_name_in_responsive_no_rule_test() {
  let #(bad, _) =
    sketch_css.collect(fn() {
      sketch_css.class_name(
        css.class([
          css.Responsive(css.SP, [
            css.State(css.SentOk("x) *, body :is(y"), [css.Hide]),
          ]),
        ]),
      )
    })
  string.contains(bad, "body") |> should.be_false
  string.contains(bad, "display: none") |> should.be_false
  string.contains(bad, "sent-") |> should.be_false
}

/// 生成の live module は `succeeded` を `css.SentOk("<service>")` で出す(commit した fixture の生成物)。
pub fn live_module_carries_succeeded_test() {
  let assert Ok(text) =
    simplifile.read(
      "gen/fixtures/article/public/src/gen/live/article_publish.gleam",
    )
  string.contains(
    text,
    "pub const succeeded: css.Interaction = css.SentOk(\"article_publish\")\n",
  )
  |> should.be_true
}

/// 送り 2 つの Component で、名指した Service の成功の間だけ隠れ、もう一方の成功・失敗では隠れない(実の Chromium と
/// 実の runtime の送り)。生成した face が `publish.succeeded` で型検査を通る。
pub fn sent_ok_two_sends_in_browser_test() {
  checked("SentOk:")
  checked("gen: the worded copy")
  checked("gen: the live module")
  checked("gen: the worded face")
}

// ── 第 3 条:SentOk は ★ と kit から字で書けない ─────────────────────────────────

const fixture = "gen/fixtures/article"

const public = "gen/fixtures/article/public"

fn unit(path: String, text: String) -> source.Unit {
  let assert Ok(module) = glance.module(text)
  source.Unit(path: path, text: text, module: module)
}

/// fixture の public に `extra` を足して(同じ path は替えて)読んだ、面の条文の停止。
fn notes_with(extra: List(source.Unit)) -> List(stop.Note) {
  let assert Ok(back_units) = source.load(fixture)
  let assert Ok(app) = reader.read(back_units)
  let assert Ok(units) = source.load(public)
  let paths = list.map(extra, fn(item) { item.path })
  let units =
    units
    |> list.filter(fn(item) { !list.contains(paths, item.path) })
    |> list.append(extra)
  let assert Ok(model) = front.read("public", units, app.services)
  let package =
    face.Package(
      name: "public",
      path: public,
      pages: face.UndeclaredPages,
      units: units,
    )
  list.flatten([
    front.notes(model, app.services),
    front_emit.interactive_notes(
      app,
      back_units,
      package,
      model,
      hash.of(back_units),
    ),
    front_emit.surface_notes(app, back_units, package, model),
  ])
}

fn with(notes: List(stop.Note), text: String) -> List(stop.Note) {
  list.filter(notes, fn(note) { string.contains(note.text, text) })
}

const two_sends =
  "import gen/live/article_publish as publish
import gen/live/article_create as create
import gen/route
import gen/service
import gleam/option.{None}
import yumemi/front/css
import yumemi/front/el
import yumemi/front/html
import yumemi/front/live

pub const calls: List(service.Service) = [service.ArticlePublish, service.ArticleCreate]

pub const after_send: List(#(service.Service, live.After(route.Route))) = [
  #(service.ArticlePublish, live.After(ok: live.Stay, error: live.Stay)),
  #(service.ArticleCreate, live.After(ok: live.ReloadPage(notice: None), error: live.Stay)),
]

"

/// 通る形:生成の live module の `succeeded` で名指す(const の class)。
pub fn sent_ok_through_live_module_does_not_stop_test() {
  let notes =
    notes_with([
      unit(
        "components/probe_fold",
        two_sends
          <> "const folded = css.class([css.Flow(css.Stack(css.Px(4.0))), css.State(publish.succeeded, [css.Hide])])\n"
          <> "pub fn view(p: publish.Args, c: create.Args) -> el.Element {\n"
          <> "  html.div_([], [html.p(folded, [], [el.text(\"x\")]), publish.send(css.class([]), [el.text(\"a\")]), create.send(css.class([]), [el.text(\"b\")])])\n}\n",
      ),
    ])
  with(notes, "probe_fold") |> should.equal([])
  with(notes, "(article 3)") |> should.equal([])
}

/// ★ の probe の第 3 条の停止(1 件で、`css.SentOk` を名指し、probe の path が付く)を見る。
fn star_stops_once(imports_css: String, body: String) -> Nil {
  let notes =
    notes_with([
      unit(
        "components/probe_fold",
        string.replace(two_sends, "import yumemi/front/css\n", imports_css)
          <> body
          <> "pub fn view(p: publish.Args, c: create.Args) -> el.Element {\n"
          <> "  html.div_([], [html.p(folded, [], [el.text(\"x\")]), publish.send(css.class([]), [el.text(\"a\")]), create.send(css.class([]), [el.text(\"b\")])])\n}\n",
      ),
    ])
  let found = with(notes, "(article 3)")
  found |> list.length |> should.equal(1)
  with(found, "css.SentOk") |> list.length |> should.equal(1)
  with(found, "probe_fold") |> list.length |> should.equal(1)
  stop.worst(found) |> should.equal(4)
}

/// 止まる形:★ が `css.SentOk("…")` を直に書く(const の中)。
pub fn sent_ok_written_by_hand_stops_test() {
  star_stops_once(
    "import yumemi/front/css\n",
    "const folded = css.class([css.State(css.SentOk(\"article_publish\"), [css.Hide])])\n",
  )
}

/// 止まる形:unqualified の別名(`{SentOk as Ok2}`)で書く。別名は元の名へ戻して照らす。
pub fn sent_ok_aliased_stops_test() {
  star_stops_once(
    "import yumemi/front/css.{SentOk as Ok2}\n",
    "const folded = css.class([css.State(Ok2(\"article_create\"), [css.Hide])])\n",
  )
}

/// 止まる形:record update(`css.SentOk(..i, service: "…")`)で生成の `succeeded` の名を書き替える。
pub fn sent_ok_record_update_stops_test() {
  star_stops_once(
    "import yumemi/front/css\n",
    "fn rename(i: css.Interaction) -> css.Interaction {\n"
      <> "  case i { css.SentOk(..) -> css.SentOk(..i, service: \"article_create\")  _ -> i }\n}\n"
      <> "const folded = css.class([css.State(publish.succeeded, [css.Hide])])\n"
      <> "pub fn other() -> css.Class { css.class([css.State(rename(publish.succeeded), [css.Hide])]) }\n",
  )
}

/// kit の module が `css.SentOk("…")` を書いても第 3 条で止まる。
pub fn sent_ok_in_kit_stops_test() {
  let notes =
    front.kit_unit_notes(
      "kit_k3",
      unit(
        "fold",
        "import yumemi/front/css\n"
          <> "pub const folded: css.Style = css.State(css.SentOk(\"article_publish\"), [css.Hide])\n",
      ),
    )
  let found = with(notes, "(article 3)")
  found |> list.length |> should.equal(1)
  with(found, "css.SentOk") |> list.length |> should.equal(1)
  stop.worst(found) |> should.equal(4)
}

/// kit の module が record update で `SentOk` を作っても第 3 条で止まる(qualified と unqualified)。
pub fn sent_ok_record_update_in_kit_stops_test() {
  [
    "import yumemi/front/css\n"
      <> "pub fn rename(i: css.Interaction) -> css.Interaction {\n"
      <> "  case i { css.SentOk(..) -> css.SentOk(..i, service: \"article_create\")  _ -> i }\n}\n",
    "import yumemi/front/css.{type Interaction, SentOk}\n"
      <> "pub fn rename(i: Interaction) -> Interaction {\n"
      <> "  case i { SentOk(..) -> SentOk(..i, service: \"article_create\")  _ -> i }\n}\n",
  ]
  |> list.each(fn(text) {
    let found =
      with(front.kit_unit_notes("kit_k3", unit("fold", text)), "(article 3)")
    found |> list.length |> should.equal(1)
    with(found, "css.SentOk") |> list.length |> should.equal(1)
    stop.worst(found) |> should.equal(4)
  })
}

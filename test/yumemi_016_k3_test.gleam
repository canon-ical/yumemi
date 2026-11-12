//// 0.16.0 K3(kit の便 3)── 逃げ道の上げ口 `yumemi.upload`(印 7)、`attr.sandbox`(印 8)、Style の `Hide`(印 4 の表示の語)。
//// browser と生成器で見る所は `yumemi_016_k3_check.mjs`(1 回の走りを語ごとの test が読む)。

import gleam/list
import gleam/string
import gleeunit/should
import simplifile
import yumemi/front/attr
import yumemi/front/css
import yumemi/front/el
import yumemi/front/html
import yumemi/front/sketch_css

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
  string.contains(article, "  yumemi: { block, upload },\n") |> should.be_true
  let assert Ok(cms) =
    simplifile.read("gen/fixtures/cms/public/priv/static/_yumemi/client.mjs")
  string.contains(cms, "yumemi: {") |> should.be_false
  // 上げ先の path は runtime の 1 か所(逃げ道の口には出ない)
  let assert Ok(runtime) = simplifile.read("src/yumemi/front/interactive.mjs")
  string.split(runtime, "\"/api/blobs\"") |> list.length |> should.equal(2)
}

// ── 4 新しい語は条文の判定を変えない ─────────────────────────────────────────────

/// article の写しの Block に新しい語を書いても、生成器の exit・逃げ道と生の CSS の行・束ねた client.mjs が同じ。
pub fn new_words_keep_generator_verdicts_test() {
  checked("gen:")
}

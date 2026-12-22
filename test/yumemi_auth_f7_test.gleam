//// F7 ── yumemi 認証: 標準 HTML 全 13 画面・ブランド色 WCAG 導出・SVG ロゴ・SHA-256 CSP。
//// 検証観点: 仕様整合性 / Critical 検出性 / 機能充足性。

import gleam/option.{None, Some}
import gleam/string
import gleeunit/should
import yumemi/gen as yumemi_gen
import yumemi/gen/emit/auth_ui
import yumemi/gen/emit/types

@external(javascript, "./yumemi_auth_f7_check.mjs", "check_all")
fn check_all(
  page_css: String,
  style_src: String,
  brand_header_html: String,
) -> String

@external(javascript, "./yumemi_auth_f7_check.mjs", "check_fixtures_count")
fn check_fixtures_count() -> Int

@external(javascript, "./yumemi_s1_test_ffi.mjs", "copy_app")
fn copy_app(from: String) -> String

@external(javascript, "./yumemi_s1_test_ffi.mjs", "remove_app")
fn remove_app(dir: String) -> Nil

/// 仕様整合性: 全 13 画面の form/input/hidden・実 SHA-256 CSP 一致・
/// Critical 検出性: unsafe-inline 不在・未登録 ?reason=/?done= 遮断・GET 禁止 404・
///   HumanCheck recaptcha + Firebase SMS 単一ロード・XSS エスケープ。
pub fn ui_screens_csp_and_security_test() {
  let ui =
    auth_ui.build_from_colors(
      "TestBrand",
      "#faf7f0",
      "#3d2419",
      "#a93632",
      None,
    )
  check_all(ui.page_css, ui.style_src, ui.brand_header_html)
  |> should.equal("")
}

/// 仕様整合性: auth 未宣言アプリ(notes)は IdP UI / auth ファイルを 1 本も出さない。
pub fn auth_none_emits_no_auth_files_test() {
  check_fixtures_count() |> should.equal(42)
  let dir = copy_app("gen/fixtures/notes")
  let assert Ok(#(files, _)) = yumemi_gen.generate(dir)
  remove_app(dir)
  let has_auth_file =
    files
    |> string_paths_contain("src/gen/auth/")
  has_auth_file |> should.be_false
}

fn string_paths_contain(files: List(types.File), prefix: String) -> Bool {
  case files {
    [] -> False
    [first, ..rest] ->
      case string.starts_with(first.path, prefix) {
        True -> True
        False -> string_paths_contain(rest, prefix)
      }
  }
}

/// 機能充足性: SampleApp 色・Dleam 色・ダーク背景色の 3 パターンでの全 11 CSS 変数導出。
pub fn palette_derivation_three_themes_test() {
  // SampleApp (bg:#faf7f0, text:#3d2419, accent:#a93632)
  let muse = auth_ui.derive_palette_from_colors("#FAF7F0", "#3D2419", "#A93632")
  muse.bg |> should.equal("#faf7f0")
  muse.text |> should.equal("#3d2419")
  muse.accent |> should.equal("#a93632")
  muse.on_accent |> should.equal("#faf7f0")
  muse.color_scheme |> should.equal("light")
  muse.surface |> should.equal("color-mix(in oklab,#ffffff 70%,var(--auth-bg))")
  muse.danger |> should.equal("var(--auth-accent)")
  muse.muted
  |> should.equal("color-mix(in oklab,var(--auth-text) 66%,var(--auth-bg))")
  muse.rule
  |> should.equal("color-mix(in oklab,var(--auth-text) 18%,var(--auth-bg))")
  muse.control
  |> should.equal("color-mix(in oklab,var(--auth-text) 38%,var(--auth-bg))")
  muse.backdrop
  |> should.equal("color-mix(in oklab,var(--auth-text) 55%,transparent)")

  let muse_css = auth_ui.page_css(muse)
  string.contains(muse_css, "--auth-color-scheme:light;") |> should.be_true
  string.contains(muse_css, "--auth-bg:#faf7f0;") |> should.be_true
  string.contains(muse_css, "--auth-danger:var(--auth-accent);")
  |> should.be_true

  // Dleam (bg:#ffffff, text:#1f1d20, accent:#814893)
  let dleam =
    auth_ui.derive_palette_from_colors("#ffffff", "#1f1d20", "#814893")
  dleam.bg |> should.equal("#ffffff")
  dleam.text |> should.equal("#1f1d20")
  dleam.accent |> should.equal("#814893")
  dleam.on_accent |> should.equal("#ffffff")
  dleam.color_scheme |> should.equal("light")
  dleam.surface
  |> should.equal("color-mix(in oklab,#ffffff 70%,var(--auth-bg))")
  dleam.danger |> should.equal("#b42318")

  // Dark background (bg:#121212, text:#f5f5f5, accent:#60a5fa)
  let dark = auth_ui.derive_palette_from_colors("#121212", "#f5f5f5", "#60a5fa")
  dark.bg |> should.equal("#121212")
  dark.text |> should.equal("#f5f5f5")
  dark.accent |> should.equal("#60a5fa")
  dark.on_accent |> should.equal("#121212")
  dark.color_scheme |> should.equal("dark")
  dark.surface
  |> should.equal("color-mix(in oklab,var(--auth-text) 7%,var(--auth-bg))")
  dark.danger |> should.equal("#f97066")
}

/// 機能充足性: SVG ロゴ有り(XML 宣言/DOCTYPE/コメント除去・class="wordmark" 補完)と無し。
pub fn svg_logo_and_brand_header_test() {
  let raw =
    "<?xml version=\"1.0\" encoding=\"UTF-8\"?>\n"
    <> "<!DOCTYPE svg PUBLIC \"-//W3C//DTD SVG 1.1//EN\" \"http://www.w3.org/Graphics/SVG/1.1/DTD/svg11.dtd\">\n"
    <> "<!-- leading comment -->\n"
    <> "<svg viewBox=\"0 0 100 20\"><!-- inner --><path d=\"M0 0h10\"/></svg>\n"
  let header = auth_ui.brand_header_html("Demo", Some(raw))
  string.contains(header, "<?xml") |> should.be_false
  string.contains(header, "<!DOCTYPE") |> should.be_false
  string.contains(header, "<!--") |> should.be_false
  header
  |> should.equal(
    "<header class=\"band\"><svg class=\"wordmark\" viewBox=\"0 0 100 20\"><path d=\"M0 0h10\"/></svg></header>",
  )

  // Existing class="logo" gets wordmark prepended without duplicating class attribute.
  let with_class =
    auth_ui.clean_svg_logo("<svg class=\"logo\" viewBox=\"0 0 10 10\"></svg>")
  with_class
  |> should.equal("<svg class=\"wordmark logo\" viewBox=\"0 0 10 10\"></svg>")

  // `data-class` is not the root's own class attribute: wordmark is still added.
  auth_ui.clean_svg_logo("<svg data-class=\"x\" viewBox=\"0 0 10 10\"></svg>")
  |> should.equal(
    "<svg class=\"wordmark\" data-class=\"x\" viewBox=\"0 0 10 10\"></svg>",
  )

  // Existing class="wordmark" is left unchanged.
  let already =
    auth_ui.clean_svg_logo(
      "<svg class=\"wordmark\" viewBox=\"0 0 10 10\"></svg>",
    )
  already
  |> should.equal("<svg class=\"wordmark\" viewBox=\"0 0 10 10\"></svg>")

  // Without logo, brand name is escaped inside <span class="brand-title">.
  let fallback = auth_ui.brand_header_html("A & <B>", None)
  fallback
  |> should.equal(
    "<header class=\"band\"><span class=\"brand-title\">A &amp; &lt;B&gt;</span></header>",
  )
}

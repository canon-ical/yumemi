//// Y1 ── yumemi 認証: 門レイアウト(`GateBrand`)・viewer 経由サインインの宛先の行・上流ボタンのアイコン。
//// 検証観点: 既存 `Brand` の出力が変わらないこと / 外部 CSS と CSP hash の一致 / 未検証の `host` を出さないこと。

import gleam/list
import gleam/option.{None, Some}
import gleam/string
import gleeunit/should
import simplifile
import yumemi/gen as yumemi_gen
import yumemi/gen/emit/auth_ui
import yumemi/gen/model
import yumemi/gen/reader/front as front_reader

@external(javascript, "./yumemi_s1_test_ffi.mjs", "copy_app")
fn copy_app(from: String) -> String

@external(javascript, "./yumemi_s1_test_ffi.mjs", "remove_app")
fn remove_app(dir: String) -> Nil

@external(javascript, "./yumemi_s1_test_ffi.mjs", "edit")
fn edit(dir: String, path: String, from: String, to: String) -> Bool

@external(javascript, "./yumemi_auth_y1_check.mjs", "check_screens")
fn check_screens() -> String

@external(javascript, "./yumemi_auth_y1_check.mjs", "check_flow")
fn check_flow() -> String

@external(javascript, "./yumemi_auth_y1_check.mjs", "config_ui_summary")
fn config_ui_summary(mjs_text: String) -> String

const fx_dir = "build/y1-gate-fx"

const gate_css =
  ".content{max-width:400px;}\n.auth-host{font-weight:600;}\n.auth-host-domain{color:gray;}\n"

const logo_svg =
  "<?xml version=\"1.0\"?>\n<!-- mark -->\n<svg xmlns=\"http://www.w3.org/2000/svg\" viewBox=\"0 0 10 10\"><path d=\"M0 0h10v10H0z\"/></svg>\n"

fn shell() -> front_reader.Shell {
  front_reader.Shell(
    lang: "ja",
    title: "Acme",
    background: "#faf7f0",
    background_image: "",
    text: "#3d2419",
    accent: "#a93632",
    present: True,
    missing: [],
    head: front_reader.empty_shell_head,
  )
}

fn write_fixture() -> Nil {
  let assert Ok(_) =
    simplifile.create_directory_all(fx_dir <> "/priv/static/css")
  let assert Ok(_) =
    simplifile.write(fx_dir <> "/priv/static/css/gate.css", gate_css)
  let assert Ok(_) =
    simplifile.write(fx_dir <> "/priv/static/logo.svg", logo_svg)
  Nil
}

/// GateBrand の `css: Some(path)` は `<face>/priv/static/<path>` の中身をそのまま pageCss にし、
/// styleSrc はその SHA-256。帯(`<header class="band">`)は出さず、ロゴは brandLogoHtml へ。
pub fn gate_brand_reads_css_file_and_hashes_it_test() {
  write_fixture()
  let assert Ok(ui) =
    auth_ui.build_for_brand(
      model.GateBrand(
        name: "Acme",
        face: "public",
        logo: Some("logo.svg"),
        css: Some("/css/gate.css"),
      ),
      shell(),
      fx_dir,
    )
  ui.page_css |> should.equal(gate_css)
  ui.style_src
  |> should.equal("'sha256-" <> auth_ui.sha256_base64(gate_css) <> "'")
  ui.layout |> should.equal("gate")
  ui.brand_header_html |> should.equal("")
  string.starts_with(ui.brand_logo_html, "<svg class=\"wordmark\"")
  |> should.be_true
  string.contains(ui.brand_logo_html, "<?xml") |> should.be_false
  string.contains(ui.brand_logo_html, "<!--") |> should.be_false
}

/// GateBrand の `css: None` は既定の page_css、ロゴ無しは escape した `<p class="brand-title">`。
pub fn gate_brand_default_css_and_title_test() {
  let assert Ok(ui) =
    auth_ui.build_for_brand(
      model.GateBrand(name: "A & <B>", face: "public", logo: None, css: None),
      shell(),
      fx_dir,
    )
  let band = auth_ui.build(shell().title, shell(), None)
  ui.page_css |> should.equal(band.page_css)
  ui.style_src |> should.equal(band.style_src)
  ui.layout |> should.equal("gate")
  ui.brand_header_html |> should.equal("")
  ui.brand_logo_html
  |> should.equal("<p class=\"brand-title\">A &amp; &lt;B&gt;</p>")
}

/// css ファイルが無ければ生成エラー。
pub fn gate_brand_missing_css_is_error_test() {
  write_fixture()
  let result =
    auth_ui.build_for_brand(
      model.GateBrand(
        name: "Acme",
        face: "public",
        logo: None,
        css: Some("css/missing.css"),
      ),
      shell(),
      fx_dir,
    )
  case result {
    Error(reason) ->
      string.contains(reason, "failed to read brand page CSS") |> should.be_true
    Ok(_) -> should.fail()
  }
}

/// CRLF の css は LF に揃えてから hash を取る。ブラウザは `<style>` の中身を LF に揃えてから
/// CSP の hash を取るので、揃えないと style-src が合わず画面の CSS が丸ごと止まる。
pub fn gate_brand_crlf_css_is_normalized_test() {
  write_fixture()
  let crlf = ".a{color:red;}\r\n.b{color:blue;}\r.c{}\n"
  let lf = ".a{color:red;}\n.b{color:blue;}\n.c{}\n"
  let assert Ok(_) =
    simplifile.write(fx_dir <> "/priv/static/css/crlf.css", crlf)
  let assert Ok(ui) =
    auth_ui.build_for_brand(
      model.GateBrand(
        name: "Acme",
        face: "public",
        logo: None,
        css: Some("css/crlf.css"),
      ),
      shell(),
      fx_dir,
    )
  ui.page_css |> should.equal(lf)
  ui.style_src |> should.equal("'sha256-" <> auth_ui.sha256_base64(lf) <> "'")
}

/// 既存 `Brand` は layout を持たず、帯の header はロゴ入り/名前入りとも従来どおり。
pub fn classic_brand_keeps_band_layout_test() {
  write_fixture()
  let assert Ok(ui) =
    auth_ui.build_for_brand(
      model.Brand(name: "Acme", face: "public", logo: Some("logo.svg")),
      shell(),
      fx_dir,
    )
  ui.layout |> should.equal("")
  ui.brand_logo_html |> should.equal("")
  ui.brand_header_html
  |> should.equal(auth_ui.brand_header_html("Acme", Some(logo_svg)))
  ui.page_css |> should.equal(auth_ui.page_css(auth_ui.derive_palette(shell())))
  string.starts_with(ui.brand_header_html, "<header class=\"band\"><svg")
  |> should.be_true
  // アイコンとラベルの間隔
  string.contains(
    ui.page_css,
    ".submit button{display:flex;align-items:center;justify-content:center;gap:10px;",
  )
  |> should.be_true
}

const minimal_auth =
  "
import yumemi/auth_text

pub const auth: server.Auth = server.Auth(
  host: server.SharedHost(entry: \"public\"),
  cookie: server.HostOnly,
  methods: [server.Password(policy: server.default_password), server.Google, server.GitHub],
  same_email: server.Separate,
  phone: None,
  mail: None,
  human: None,
  session_days: 30,
  clients: [],
  no_subject: server.Refuse,
  names: [server.ShowLogin],
  brand: BRAND,
  texts: auth_text.Texts(..auth_text.ja, viewer_sign_in_lead: Some(\"viewer lead\")),
  security_txt: None,
  short_tokens: None,
)
"

fn generate_auth(brand: String) -> Result(List(#(String, String)), String) {
  let header = "pub const targets: List(server.Target) = ["
  let dir = copy_app("gen/fixtures/lambda_target")
  edit(
    dir,
    "src/server.gleam",
    "import yumemi/server",
    "import gleam/option.{None, Some}\nimport yumemi/server",
  )
  |> should.be_true
  edit(
    dir,
    "src/server.gleam",
    header,
    string.replace(minimal_auth, "BRAND", brand) <> "\n" <> header,
  )
  |> should.be_true
  let made = yumemi_gen.generate(dir)
  remove_app(dir)
  case made {
    Ok(#(files, _)) -> Ok(list.map(files, fn(file) { #(file.path, file.text) }))
    Error(note) -> Error(note.text)
  }
}

fn config_text(files: List(#(String, String))) -> String {
  case list.find(files, fn(file) { file.0 == "src/gen/auth/config.mjs" }) {
    Ok(file) -> file.1
    Error(_) -> ""
  }
}

/// reader → emit: GateBrand は config.ui.layout = "gate"、brandHeaderHtml = ""、brandLogoHtml を出し、
/// viewer_sign_in_lead は config.texts へ。既存 Brand は layout / brandLogoHtml を出さない。
pub fn gate_brand_reaches_config_test() {
  let assert Ok(files) =
    generate_auth(
      "server.GateBrand(name: \"Acme\", face: \"public\", logo: None, css: None)",
    )
  config_ui_summary(config_text(files))
  |> should.equal(
    "layout=gate;header=;logo=<p class=\"brand-title\">Acme</p>;styleOk=true;viewerLead=viewer lead",
  )
  let assert Ok(classic) =
    generate_auth("server.Brand(name: \"Acme\", face: \"public\", logo: None)")
  let summary = config_ui_summary(config_text(classic))
  string.starts_with(summary, "layout=(none);header=<header class=\"band\">")
  |> should.be_true
}

/// GateBrand の css が読めなければ gen は止まる。
pub fn gate_brand_unreadable_css_stops_gen_test() {
  case
    generate_auth(
      "server.GateBrand(name: \"Acme\", face: \"public\", logo: None, css: Some(\"nope.css\"))",
    )
  {
    Error(text) -> string.contains(text, "src/server.gleam") |> should.be_true
    Ok(_) -> should.fail()
  }
}

/// 画面: 門レイアウト・宛先の行・title/リードの切替・XSS・上流アイコン・CSP。
pub fn screens_test() {
  check_screens() |> should.equal("")
}

/// password_flow: GET /auth/sign-in と POST エラー再描画の両方で、検証済みの host だけを宛先の行にする。
pub fn flow_test() {
  check_flow() |> should.equal("")
}

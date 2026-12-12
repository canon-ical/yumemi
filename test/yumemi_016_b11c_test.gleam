//// yumemi-016-b11c(0.16.0 の便 B11c)── 媒体の variant の変換と縁のキャッシュ(`pub const edge: server.Edge`、契約の
//// `transform`・`cache`)。生成器は fixture `gen/fixtures/blobs`(`media` の variant と `blobs`、指し先 [Workers, Lambda])の写しに
//// `edge` を足して回す。commit した fixture は `edge` を宣言しない(B11a・B11b の生成物のまま)。変換・縁・purge・health・掃除の
//// 振る舞いは子の node の `yumemi_016_b11c_check.mjs` が回す(偽の Images・Cache API・Cloudflare・CloudFront)。

import gleam/list
import gleam/string
import gleeunit/should
import simplifile
import yumemi/gen as yumemi_gen
import yumemi/gen/stop

const fixture = "gen/fixtures/blobs"

const imports = "import gleam/option.{None}"

const edge =
  "import gleam/option.{None, Some}

pub const edge: server.Edge = server.Edge(
  images: Some(\"IMAGES\"),
  cache: Some(server.EdgeCache(env: \"MEDIA_CACHE\", seconds: 86400)),
)"

@external(javascript, "./yumemi_s1_test_ffi.mjs", "copy_app")
fn copy_app(from: String) -> String

@external(javascript, "./yumemi_s1_test_ffi.mjs", "remove_app")
fn remove_app(dir: String) -> Nil

@external(javascript, "./yumemi_s1_test_ffi.mjs", "edit")
fn edit(dir: String, path: String, from: String, to: String) -> Bool

@external(javascript, "./yumemi_016_b11c_test_ffi.mjs", "check")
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

/// 入力の hash の載る行(生成の印の頭・版の印)を外した字
fn unhashed(text: String) -> String {
  string.split(text, "\n")
  |> list.filter(fn(line) {
    !string.contains(line, "sha256:") && !string.contains(line, "input")
  })
  |> string.join("\n")
}

fn with_edge(declaration: String) -> List(#(String, String, String)) {
  [#("src/server.gleam", imports, declaration)]
}

fn lines_with(lines: List(String), part: String) -> List(String) {
  list.filter(lines, fn(line) { string.contains(line, part) })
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

/// `edge` を宣言した app:`blobs` の宣言の表に `edge`(binding の名・縁の env と秒・`media` の variant の表)、Lambda の env の表に
/// CloudFront の distribution。Lambda で落とすものの警告の行を 1 行(exit 0)。
pub fn edge_is_generated_test() {
  let #(code, lines, files) = generated(fixture, with_edge(edge))
  code |> should.equal(0)
  let http = text_of(files, "src/gen/http_runtime.mjs")
  string.contains(
    http,
    "detach:true,edge:{images:'IMAGES',cache:{env:'MEDIA_CACHE',seconds:86400},variants:{w1600:{width:1600,height:null,fit:'scale-down'}}},access:[",
  )
  |> should.be_true
  let targets = text_of(files, "src/gen/targets.json")
  string.contains(targets, "\"name\": \"MEDIA_CACHE_DISTRIBUTION\"")
  |> should.be_true
  // Workers だけの名(zone・token・Images の binding)は Lambda の env の表に出さない
  ["MEDIA_CACHE_ZONE", "MEDIA_CACHE_TOKEN", "\"IMAGES\""]
  |> list.filter(fn(name) { string.contains(targets, name) })
  |> should.equal([])
  lines_with(lines, "server.gleam: edge: Lambda drops")
  |> should.equal([
    "[exit 0 warning] server.gleam: edge: Lambda drops media transforms (Images): only transformed variants (<key>/<name> in media storage) are served, otherwise the original; the edge cache in the function (Cache API): public media is kept in CloudFront by the response's s-maxage, and purge is CreateInvalidation (env MEDIA_CACHE_DISTRIBUTION; nothing is kept at the edge if absent) (also listed in dropped of health)",
  ])
  // 殻と SQL は入力の hash の行の外は変わらない(health の dropped は runtime が宣言の表から出す)
  let #(_, _, plain) = generated(fixture, [])
  ["src/gen/shell.mjs", "src/gen/shell.lambda.mjs", "src/gen/sql.mjs"]
  |> list.filter(fn(path) {
    unhashed(text_of(files, path)) != unhashed(text_of(plain, path))
  })
  |> should.equal([])
}

/// `edge` を宣言した app の `access` は `<id>`(読みの Service の Args の 1 つ目の欄)の列の型を `id` に持つ(B11c r2 ── ゲート 2 の
/// P0-1、runtime が縁の key・tag・purge の id を正規の綴りに揃える)。Pattern の slug は `text`、Uuid の値型にすると `uuid`。
pub fn access_carries_id_kind_test() {
  let #(code, _, files) = generated(fixture, with_edge(edge))
  code |> should.equal(0)
  string.contains(
    text_of(files, "src/gen/http_runtime.mjs"),
    "access:[{kind:'article',service:'article_media',fields:['images'],id:'text'}]",
  )
  |> should.be_true
  let #(code, _, files) =
    generated(
      fixture,
      list.append(with_edge(edge), [
        #(
          "src/types.gleam",
          "import yumemi/spec.{type Spec, Markdown, Pattern, Text}",
          "import yumemi/spec.{type Spec, Markdown, Text, Uuid}",
        ),
        #(
          "src/types.gleam",
          "pub const slug: Spec = Pattern(min: 1, max: 64, regex: \"^[a-z0-9]+(-[a-z0-9]+)*$\")",
          "pub const slug: Spec = Uuid",
        ),
      ]),
    )
  code |> should.equal(0)
  string.contains(
    text_of(files, "src/gen/http_runtime.mjs"),
    "access:[{kind:'article',service:'article_media',fields:['images'],id:'uuid'}]",
  )
  |> should.be_true
}

/// Workers だけの app は警告の行を出さない。`cache` の無い `edge` は env の表に何も足さない。
pub fn workers_only_edge_has_no_warning_test() {
  let #(code, lines, files) =
    generated(fixture, [
      #(
        "src/server.gleam",
        imports,
        "import gleam/option.{None, Some}

pub const edge: server.Edge = server.Edge(images: Some(\"IMAGES\"), cache: None)",
      ),
      #("src/server.gleam", "  server.Lambda(faces: []),\n", ""),
    ])
  code |> should.equal(0)
  lines_with(lines, "edge") |> should.equal([])
  string.contains(
    text_of(files, "src/gen/http_runtime.mjs"),
    "edge:{images:'IMAGES',cache:null,variants:{",
  )
  |> should.be_true
}

/// 第 83 条:`blobs` の無い `edge`、`media` の無い `images`、env の名の形、`seconds` の範囲。
pub fn clause_86_test() {
  let note = fn(declaration, extra) {
    let #(code, lines, _) =
      generated(fixture, list.append(with_edge(declaration), extra))
    #(code, lines_with(lines, "(article 83)"))
  }
  let decl = fn(images, cache) { "import gleam/option.{None, Some}

pub const edge: server.Edge = server.Edge(images: " <> images <> ", cache: " <> cache <> ")" }
  let prefix = "server.gleam: edge: "
  note(
    decl(
      "Some(\"images\")",
      "Some(server.EdgeCache(env: \"MEDIA_CACHE\", seconds: 59))",
    ),
    [],
  )
  |> should.equal(
    #(4, [
      "[exit 4 contradiction] "
        <> prefix
        <> "images \"images\" is not [A-Z][A-Z0-9_]* (article 83)",
      "[exit 4 contradiction] "
        <> prefix
        <> "cache seconds is outside 60–2592000 (30 days) (article 83)",
    ]),
  )
  note(
    decl("None", "Some(server.EdgeCache(env: \"9X\", seconds: 2592001))"),
    [],
  )
  |> should.equal(
    #(4, [
      "[exit 4 contradiction] "
        <> prefix
        <> "cache env \"9X\" is not [A-Z][A-Z0-9_]* (article 83)",
      "[exit 4 contradiction] "
        <> prefix
        <> "cache seconds is outside 60–2592000 (30 days) (article 83)",
    ]),
  )
  // `media` の無い app の `images`、`blobs` の無い app の `edge`(`blobs` の宣言を名を替えて外す)
  note(decl("Some(\"IMAGES\")", "None"), [
    #(
      "src/server.gleam",
      "pub const media: server.Media",
      "const unused_media: server.Media",
    ),
  ]).1
  |> list.any(fn(line) {
    string.contains(line, "images is written but media has no variants")
  })
  |> should.be_true
  note(decl("None", "None"), [
    #(
      "src/server.gleam",
      "pub const blobs: server.Blobs",
      "const unused_blobs: server.Blobs",
    ),
  ]).1
  |> list.any(fn(line) { string.contains(line, "blobs is not declared") })
  |> should.be_true
  // 境の値は通る
  note(decl("None", "Some(server.EdgeCache(env: \"EDGE_1\", seconds: 60))"), [])
  |> should.equal(#(0, []))
}

/// 宣言しない app(commit した blobs の fixture):`edge` の字が生成物に無く、commit した字と同じ。
pub fn undeclared_app_has_no_edge_test() {
  let #(_, lines, files) = generated(fixture, [])
  string.contains(text_of(files, "src/gen/http_runtime.mjs"), "edge")
  |> should.be_false
  string.contains(text_of(files, "src/gen/targets.json"), "DISTRIBUTION")
  |> should.be_false
  lines_with(lines, "edge") |> should.equal([])
  list.each(
    [
      "src/gen/http_runtime.mjs",
      "src/gen/targets.json",
      "src/gen/shell.lambda.mjs",
    ],
    fn(path) {
      let assert Ok(committed) = simplifile.read(fixture <> "/" <> path)
      #(path, text_of(files, path)) |> should.equal(#(path, committed))
    },
  )
}

// ── 子の node ────────────────────────────────────────────────────────────────

pub fn variant_test() {
  all_ok("variant")
}

pub fn cache_test() {
  all_ok("cache")
}

pub fn purge_test() {
  all_ok("purge")
}

pub fn canonical_test() {
  all_ok("canonical")
}

pub fn targets_test() {
  all_ok("targets")
}

pub fn health_test() {
  all_ok("health")
}

pub fn sweep_test() {
  all_ok("sweep")
}

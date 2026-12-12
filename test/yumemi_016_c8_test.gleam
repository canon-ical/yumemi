//// yumemi-016-c8(0.16.0 の便 C8)── 面を Lambda の関数に入れる。`Lambda` を宣言した app の殻 `shell.lambda.mjs` が面の入口を
//// import し、host と path の振り分けの表(`faces`)と静的な file の表(`statics`)を `lambda` に渡す。`targets.json` に面の入口と
//// 静的な file の dir。`FaceEntry` を宣言した面は ★ の module を入口にする。fixture は `gen/fixtures/article`(面 public・admin)の
//// 写しに指し先を足したもの。殻の振り分け(app・面・静的な file・知らない host)・面 → app の同じ process の呼び・★ の入口の包みは
//// `yumemi_016_c8_check.mjs`(子の node)で、生成の殻に偽の event を流して見る。宣言しない fixture の生成物が基点と 1 字も
//// 変わらないことは便の results(`build/c8-golden-diff.txt`)。

import gleam/list
import gleam/string
import gleeunit/should
import yumemi/gen as yumemi_gen
import yumemi/gen/emit/lambda as lambda_emit
import yumemi/gen/stop

const fixture = "gen/fixtures/article"

@external(javascript, "./yumemi_s1_test_ffi.mjs", "copy_app")
fn copy_app(from: String) -> String

@external(javascript, "./yumemi_s1_test_ffi.mjs", "remove_app")
fn remove_app(dir: String) -> Nil

@external(javascript, "./yumemi_s1_test_ffi.mjs", "edit")
fn edit(dir: String, path: String, from: String, to: String) -> Bool

@external(javascript, "./yumemi_016_c2_test_ffi.mjs", "put")
fn put(dir: String, file: String, text: String) -> Nil

@external(javascript, "./yumemi_016_c8_test_ffi.mjs", "c8_check")
fn c8_check() -> String

/// article の写しに指し先 `decl`(空なら宣言しない)と file を足して生成する。(診断の文の並び, 書いた file)。
fn generated(
  decl: String,
  files: List(#(String, String)),
) -> #(List(String), List(#(String, String))) {
  let dir = copy_app(fixture)
  case decl {
    "" -> Nil
    _ ->
      edit(
        dir,
        "src/server.gleam",
        "pub const attached",
        "pub const targets: List(server.Target) = "
          <> decl
          <> "\n\npub const attached",
      )
      |> should.be_true
  }
  list.each(files, fn(item) { put(dir, item.0, item.1) })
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

/// 止まりの行(exit 1 以上)
fn stops(lines: List(String)) -> List(String) {
  list.filter(lines, fn(line) { !string.starts_with(line, "[exit 0") })
}

const lambda = "[server.Workers, server.Lambda(faces: [])]"

const shell = "src/gen/shell.lambda.mjs"

// ── 1:殻が面を入れる ─────────────────────────────────────────────────────────────

/// 面を持つ app の殻は、面ごとに面の build の生成の shell を import し、入口の宣言の順の host の表・media の path・面の
/// module と、静的な file の表を `lambda` に渡す。止まりは出ない。
pub fn the_shell_carries_the_faces_test() {
  let #(lines, files) = generated(lambda, [])
  stops(lines) |> should.equal([])
  let text = text_of(files, shell)
  string.contains(
    text,
    "import * as face_admin from '../../../../../admin/build/dev/javascript/admin/gen/shell.mjs';\n",
  )
  |> should.be_true
  string.contains(
    text,
    "import * as face_public from '../../../../../public/build/dev/javascript/public/gen/shell.mjs';\n",
  )
  |> should.be_true
  string.contains(
    text,
    "const faces={routes:[{host:'PUBLIC_HOST',prefix:'/api',face:'public'},{host:'ADMIN_HOST',prefix:'/api/admin',face:'admin'}],media:'/media',modules:{'admin':face_admin,'public':face_public}};\n",
  )
  |> should.be_true
  // 静的な file:★ の file は byte の hash、生成の style.css は字の hash、束ねた後に替わる client.mjs は null
  string.contains(
    text,
    "['/fixture.css','text/css; charset=utf-8','6cc780eb0d64']",
  )
  |> should.be_true
  string.contains(
    text,
    "['/_yumemi/client.mjs','text/javascript; charset=utf-8',null]",
  )
  |> should.be_true
  string.ends_with(
    text,
    "export const handler=lambda(app,{build,crons,secrets,count,sockets,faces,statics});\n",
  )
  |> should.be_true
  // import は module の頭(observe より前)
  let assert Ok(#(head, _)) = string.split_once(text, "const observe=")
  string.contains(head, "import * as face_public") |> should.be_true
}

/// `targets.json`:面の入口の module(app の dir からの道)、静的な file の dir と関数の束の置き場、CloudFront の既定の行。
pub fn targets_json_lists_the_faces_and_the_statics_test() {
  let #(_, files) = generated(lambda, [])
  let json = text_of(files, "src/gen/targets.json")
  string.contains(
    json,
    "\"faces\": [\n    {\n      \"face\": \"admin\",\n      \"dir\": \"admin\",\n      \"module\": \"admin/build/dev/javascript/admin/gen/shell.mjs\"\n    },",
  )
  |> should.be_true
  string.contains(
    json,
    "{\n      \"face\": \"public\",\n      \"from\": \"public/priv/static\",\n      \"to\": \"static/public\",\n      \"files\": 4\n    }",
  )
  |> should.be_true
  // 既定の behavior(残り全部)は最後
  string.contains(
    json,
    "{\n        \"pattern\": \"/api/*\",\n        \"origin\": \"lambda\"\n      },\n      {\n        \"pattern\": \"*\",\n        \"origin\": \"lambda\"\n      }\n    ]",
  )
  |> should.be_true
}

// ── 4:FaceEntry ────────────────────────────────────────────────────────────────

/// `FaceEntry` の面は ★ の `<面の dir>/<module>.mjs` を import する(面の build でなく面の dir の file)。宣言しても exit 1 の
/// 待ちの行は出ず、file が在れば第 58 条も出ない。他の面は生成の shell のまま。
pub fn face_entry_names_the_star_module_test() {
  let #(lines, files) =
    generated(
      "[server.Workers, server.Lambda(faces: [server.FaceEntry(face: \"admin\", module: \"worker/entry\")])]",
      [
        #(
          "admin/worker/entry.mjs",
          "import shell from \"../build/dev/javascript/admin/gen/shell.mjs\";\nexport default {fetch: (request, env, ctx) => shell.fetch(request, env, ctx)};\n",
        ),
      ],
    )
  stops(lines) |> should.equal([])
  let text = text_of(files, shell)
  string.contains(
    text,
    "import * as face_admin from '../../../../../admin/worker/entry.mjs';\n",
  )
  |> should.be_true
  string.contains(
    text,
    "import * as face_public from '../../../../../public/build/dev/javascript/public/gen/shell.mjs';\n",
  )
  |> should.be_true
  string.contains(
    text_of(files, "src/gen/targets.json"),
    "\"module\": \"admin/worker/entry.mjs\"",
  )
  |> should.be_true
}

/// 第 58 条:面が入口に無い(exit 4)、module の file が無い(exit 3)。
pub fn clause_58_test() {
  let only_58 = fn(lines) {
    list.filter(lines, fn(line) { string.contains(line, "(article 58)") })
  }
  let #(lines, _) =
    generated(
      "[server.Workers, server.Lambda(faces: [server.FaceEntry(face: \"www\", module: \"worker/entry\")])]",
      [],
    )
  only_58(lines)
  |> should.equal([
    "[exit 4 contradiction] server.gleam: the face www of FaceEntry(face: \"www\", module: \"worker/entry\") in targets is not an entry (article 58) — write face as an entry name of src/entry.gleam (public, admin)",
  ])
  let #(lines, _) =
    generated(
      "[server.Workers, server.Lambda(faces: [server.FaceEntry(face: \"admin\", module: \"worker/entry\")])]",
      [],
    )
  only_58(lines)
  |> should.equal([
    "[exit 3 missing declaration] server.gleam: FaceEntry(face: \"admin\", module: \"worker/entry\") has no file admin/worker/entry.mjs (article 58) — write module as a path from the face's dir (without an extension, outside src/) and put the file there",
  ])
}

// ── 2・5:面の生成物と、面を持たない app の殻は変わらない ───────────────────────────

/// `Lambda` を宣言しても面の生成物(`public/`・`admin/` の下)は宣言しない app と 1 字も変わらない(`env.APP.fetch` のまま)。
pub fn face_outputs_do_not_change_test() {
  let face_files = fn(files: List(#(String, String))) {
    list.filter(files, fn(file) {
      string.starts_with(file.0, "public/")
      || string.starts_with(file.0, "admin/")
    })
  }
  let #(_, plain) = generated("", [])
  let #(_, declared) = generated(lambda, [])
  let before = face_files(plain)
  { list.length(before) > 0 } |> should.be_true
  face_files(declared) |> should.equal(before)
  string.contains(
    text_of(declared, "public/src/gen/shell.mjs"),
    "env.APP.fetch(",
  )
  |> should.be_true
}

/// 面を持たない app(lambda_target)の殻は C4b のまま。`targets.json` の面と静的な file は空、既定の行は無い。
pub fn no_face_app_keeps_the_shell_test() {
  let dir = copy_app("gen/fixtures/lambda_target")
  let assert Ok(#(made, _)) = yumemi_gen.generate(dir)
  remove_app(dir)
  let files = list.map(made, fn(file) { #(file.path, file.text) })
  let text = text_of(files, shell)
  string.ends_with(
    text,
    "export const handler=lambda(app,{build,crons,secrets,count,sockets});\n",
  )
  |> should.be_true
  string.contains(text, "faces") |> should.be_false
  let json = text_of(files, "src/gen/targets.json")
  string.contains(json, "\"faces\": [],\n  \"statics\": [],") |> should.be_true
  string.contains(json, "\"pattern\": \"*\"") |> should.be_false
}

// ── 3:content-type ────────────────────────────────────────────────────────────

pub fn content_type_test() {
  lambda_emit.content_type("/fixture.css")
  |> should.equal("text/css; charset=utf-8")
  lambda_emit.content_type("/_yumemi/client.mjs")
  |> should.equal("text/javascript; charset=utf-8")
  lambda_emit.content_type("/fonts/Noto.WOFF2") |> should.equal("font/woff2")
  lambda_emit.content_type("/icon.svg") |> should.equal("image/svg+xml")
  lambda_emit.content_type("/a.b/no_extension")
  |> should.equal("application/octet-stream")
  lambda_emit.content_type("/.well-known/x")
  |> should.equal("application/octet-stream")
}

// ── 6:生成の殻に偽の event ────────────────────────────────────────────────────────

/// 生成の shell.lambda.mjs(面の入口は偽の module)に偽の Function URL の event を流す:host と path の振り分け(app・面・
/// 静的な file・知らない host)、面 → app の同じ process の呼び、静的な file の content-type・ETag・304・HEAD、★ の入口の包み
/// (計 17 件)が全部 ok。
pub fn generated_shell_routes_test() {
  let out = c8_check()
  string.split(out, "\n")
  |> list.filter(fn(line) { !string.starts_with(line, "ok ") })
  |> should.equal([])
  string.split(out, "\n") |> list.length |> should.equal(17)
}

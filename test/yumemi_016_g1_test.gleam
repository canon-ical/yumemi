//// 0.16.0 G1 ── gear の印と第 53〜57 条、gear の JS の走査。`build/g1/<case>/` に app(gleam.toml・手書きの
//// manifest.toml)と gear(`gears/<name>/`)を置き、`gear.check` を当てる(Hex を叩かない)。条ごとに止まる形と通る形を
//// 1 本ずつ以上。走査の限り(別名に入れて呼ぶ形は抜ける)を 1 本で固定する。gear を使わない app と宣言しない app の
//// fixture に gear の行が出ないことは `fixtures_have_no_gear_notes_test`、生成物の 1 字比べは便の results。

import gleam/list
import gleam/string
import gleeunit/should
import simplifile
import yumemi/gen as yumemi_gen
import yumemi/gen/gear
import yumemi/gen/stop.{type Note}

const base = "build/g1"

fn put(path: String, text: String) -> Nil {
  let parts = string.split(path, "/")
  let dir = list.take(parts, list.length(parts) - 1) |> string.join("/")
  let assert Ok(_) = simplifile.create_directory_all(dir)
  let assert Ok(_) = simplifile.write(path, text)
  Nil
}

fn local_row(name: String) -> String {
  "  { name = \""
  <> name
  <> "\", version = \"0.1.0\", build_tools = [\"gleam\"], requirements = [], source = \"local\", path = \"../gears/"
  <> name
  <> "\" },"
}

fn hex_row(name: String) -> String {
  "  { name = \""
  <> name
  <> "\", version = \"1.0.0\", build_tools = [\"gleam\"], requirements = [], otp_app = \""
  <> name
  <> "\", source = \"hex\", outer_checksum = \"AA\" },"
}

fn gear_toml(name: String, yumemi: String) -> String {
  "name = \""
  <> name
  <> "\"\nversion = \"0.1.0\"\ntarget = \"javascript\"\n\n[dependencies]\ngleam_stdlib = \">= 0.44.0 and < 2.0.0\"\n\n[yumemi]\ngear = true\n"
  <> yumemi
}

/// `build/g1/<case>/app` の app。`rows` は lock の行、`files` は case の dir からの file。返りは app の dir。
fn app_at(
  case_: String,
  rows: List(String),
  files: List(#(String, String)),
) -> String {
  let dir = base <> "/" <> case_
  let _ = simplifile.delete(dir)
  put(
    dir <> "/app/gleam.toml",
    "name = \"app_x\"\nversion = \"0.1.0\"\ntarget = \"javascript\"\n\n[dependencies]\ngleam_stdlib = \">= 0.44.0 and < 2.0.0\"\n",
  )
  put(
    dir <> "/app/manifest.toml",
    "packages = [\n"
      <> hex_row("gleam_stdlib")
      <> "\n"
      <> string.join(rows, "\n")
      <> "\n]\n",
  )
  put(
    dir <> "/app/build/packages/gleam_stdlib/gleam.toml",
    "name = \"gleam_stdlib\"\nversion = \"1.0.0\"\n",
  )
  list.each(files, fn(file) { put(dir <> "/" <> file.0, file.1) })
  dir <> "/app"
}

/// gear 1 つ(`g`)の app。`yumemi` は gear の `[yumemi]` に足す行、`files` は gear の dir からの file。
fn one_gear(
  case_: String,
  yumemi: String,
  files: List(#(String, String)),
) -> String {
  app_at(case_, [local_row("g")], [
    #("gears/g/gleam.toml", gear_toml("g", yumemi)),
    #("gears/g/src/g.gleam", "pub fn hello() -> Int {\n  1\n}\n"),
    ..list.map(files, fn(file) { #("gears/g/" <> file.0, file.1) })
  ])
}

fn texts(notes: List(Note)) -> List(String) {
  list.map(notes, fn(note) { note.text })
}

fn has(notes: List(Note), parts: List(String)) -> Bool {
  list.any(notes, fn(note) {
    list.all(parts, fn(part) { string.contains(note.text, part) })
  })
}

fn expect(notes: List(Note), parts: List(String)) -> Nil {
  case has(notes, parts) {
    True -> Nil
    False -> {
      should.equal(texts(notes), parts)
      Nil
    }
  }
}

fn clean(notes: List(Note)) -> Nil {
  should.equal(texts(notes), [])
}

// ── gear の印 ───────────────────────────────────────────────────────────────

pub fn gear_mark_reads_gear_true_from_the_lock_test() {
  let dir =
    app_at("mark", [local_row("g"), local_row("plain")], [
      #("gears/g/gleam.toml", gear_toml("g", "")),
      #("gears/g/src/g.gleam", "pub fn hello() -> Int {\n  1\n}\n"),
      #(
        "gears/plain/gleam.toml",
        "name = \"plain\"\nversion = \"0.1.0\"\ntarget = \"javascript\"\n",
      ),
    ])
  gear.gears(dir)
  |> list.map(fn(found) { found.name })
  |> should.equal(["g"])
}

// ── 第 53 条 ───────────────────────────────────────────────────────────────

pub fn article_53_stops_a_gear_from_hex_test() {
  let dir =
    app_at("a53_hex", [hex_row("hexgear")], [
      #("app/build/packages/hexgear/gleam.toml", gear_toml("hexgear", "")),
    ])
  expect(gear.check(dir, ["workers"]), [
    "manifest.toml: gear hexgear comes from hex", "(article 53)",
    "add it by path or by your own git",
  ])
}

pub fn article_53_stops_an_unreadable_lock_row_test() {
  let dir =
    app_at(
      "a53_unreadable",
      [
        "  { name = \"weird\", version = \"0.1.0\", build_tools = [\"gleam\"], requirements = [], source = \"ftp\" },",
      ],
      [],
    )
  expect(gear.check(dir, ["workers"]), [
    "manifest.toml: weird: cannot read it", "unknown source", "(article 53)",
  ])
}

pub fn article_53_stops_a_local_package_without_gleam_toml_test() {
  // local の package の gleam.toml が無いと gear か見分けられない(Hex の package とは違い、名で分けない)
  let dir = app_at("a53_missing", [local_row("ghost")], [])
  expect(gear.check(dir, ["workers"]), [
    "manifest.toml: ghost: cannot read it", "(article 53)",
    "gleam deps download",
  ])
}

/// G2 で第 55 条へ移した(G1 のゲート 2 の P2-5 ── gear だと分かった後の書き方の誤り)。
pub fn article_55_stops_an_unreadable_target_table_test() {
  let dir =
    one_gear(
      "a53_table",
      "\n[yumemi.targets.workers]\nmodule = \"a\"\nfoo = 1\n",
      [
        #("src/a.mjs", "export const a = 1;\n"),
      ],
    )
  expect(gear.check(dir, ["workers"]), [
    "g/gleam.toml: cannot read a line of [yumemi.targets.workers]",
    "(article 55)",
  ])
}

pub fn article_53_passes_a_gear_by_path_and_hex_without_toml_test() {
  // Hex の package は gleam deps download の前で gleam.toml が無くても止めない(k1a の 1 回目の 22 failures の形)
  let dir = one_gear("a53_pass", "", [])
  let assert Ok(_) =
    simplifile.delete(base <> "/a53_pass/app/build/packages/gleam_stdlib")
  clean(gear.check(dir, ["workers", "lambda"]))
}

// ── 第 54 条 ───────────────────────────────────────────────────────────────

pub fn article_54_stops_service_collection_allow_in_a_gear_test() {
  let dir =
    one_gear("a54_stop", "", [
      #(
        "src/g/decl.gleam",
        "import gleam/list\n\npub const service = 1\n\npub const collection = 2\n\n// pub const allow = 0\npub const allow = 3\n",
      ),
    ])
  let notes = gear.check(dir, ["workers"])
  expect(notes, [
    "g/src/g/decl.gleam:3: the gear has pub const service", "(article 54)",
    "to the app's src/",
  ])
  expect(notes, ["g/src/g/decl.gleam:5: the gear has pub const collection"])
  expect(notes, ["g/src/g/decl.gleam:8: the gear has pub const allow"])
}

pub fn article_54_passes_private_consts_and_functions_test() {
  let dir =
    one_gear("a54_pass", "", [
      #(
        "src/g/decl.gleam",
        "const service = 1\n\npub const services = 2\n\npub fn allow() -> Int {\n  service\n}\n",
      ),
    ])
  clean(gear.check(dir, ["workers"]))
}

// ── 第 55 条 ───────────────────────────────────────────────────────────────

pub fn article_55_stops_a_workers_gear_in_a_lambda_app_test() {
  let dir = one_gear("a55_cover", "targets = [\"workers\"]\n", [])
  expect(gear.check(dir, ["workers", "lambda"]), [
    "g/gleam.toml: gear g runs only on Workers, and the app declares Workers and Lambda",
    "(article 55)", "add \"lambda\" to the gear's [yumemi] targets",
    "drop Lambda from targets in the app's server.gleam",
  ])
}

pub fn article_55_passes_a_workers_gear_in_a_workers_app_test() {
  // Workers だけの gear は全 file で Workers の部品を使える
  let dir =
    one_gear("a55_cover_pass", "targets = [\"workers\"]\n", [
      #(
        "src/g_ffi.mjs",
        "import { DurableObject } from \"cloudflare:workers\";\nexport const get = (x) => x.env.MEDIA.get(\"k\");\n",
      ),
    ])
  clean(gear.check(dir, ["workers"]))
}

pub fn article_55_stops_workers_parts_in_an_untargeted_gear_test() {
  let dir =
    one_gear("a55_untargeted", "", [
      #(
        "src/g_ffi.mjs",
        "// env.NOT.get( は注釈\nexport async function read(x, key) {\n  return await x.env.MEDIA.get(key);\n}\n",
      ),
    ])
  let notes = gear.check(dir, ["workers"])
  expect(notes, [
    "g/src/g_ffi.mjs:3: env.MEDIA.get( is a Workers part", "(article 55)",
    "write targets = [\"workers\"]",
  ])
  should.equal(list.length(notes), 1)
}

pub fn article_55_passes_per_target_modules_test() {
  let dir =
    one_gear(
      "a55_modules",
      "\n[yumemi.targets.workers]\nmodule = \"egress_do\"\n\n[yumemi.targets.lambda]\nmodule = \"egress_direct\"\n",
      [
        #(
          "src/egress_do.mjs",
          "import { DurableObject } from \"cloudflare:workers\";\nexport class Egress extends DurableObject {\n  f(env) { return env.EGRESS.idFromName(\"apac\"); }\n}\n",
        ),
        #(
          "src/egress_direct.mjs",
          "import { createHash } from \"node:crypto\";\nexport const h = (s) => createHash(\"sha256\").update(s).digest(\"hex\");\n",
        ),
      ],
    )
  clean(gear.check(dir, ["workers", "lambda"]))
}

pub fn article_55_stops_a_missing_target_module_and_bad_names_test() {
  let dir =
    one_gear(
      "a55_module_missing",
      "\n[yumemi.targets.workers]\nmodule = \"nope\"\n",
      [],
    )
  let notes = gear.check(dir, ["workers"])
  should.equal(
    list.any(notes, fn(note) {
      note.class == stop.Missing
      && string.contains(
        note.text,
        "[yumemi.targets.workers] module = \"nope\": no file",
      )
    }),
    True,
  )
  let dir = one_gear("a55_names", "targets = [\"workers\", \"azure\"]\n", [])
  expect(gear.check(dir, ["workers"]), [
    "[yumemi] targets has an unknown target: \"azure\"", "(article 55)",
  ])
  let dir = one_gear("a55_empty", "targets = []\n", [])
  expect(gear.check(dir, ["workers"]), [
    "[yumemi] targets is empty", "(article 55)",
  ])
}

// ── 第 56 条 ───────────────────────────────────────────────────────────────

pub fn article_56_stops_imports_outside_the_contract_test() {
  let dir =
    one_gear("a56_stop", "", [
      #(
        "src/g/io.mjs",
        "import fs from \"node:fs\";\nimport x from \"left-pad\";\nimport y from \"../../other/x.mjs\";\nconst m = await import(name);\nimport * as h from \"../../yumemi/yumemi/server/http.mjs\";\n",
      ),
      #(
        "src/g/door.gleam",
        "@external(javascript, \"cloudflare:workers\", \"DurableObject\")\npub fn door() -> Int\n",
      ),
    ])
  let notes = gear.check(dir, ["workers"])
  expect(notes, [
    "g/src/g/io.mjs:1: import \"node:fs\": a Lambda part, and this file is not the Lambda module",
    "(article 56)",
  ])
  expect(notes, [
    "g/src/g/io.mjs:2: import \"left-pad\": a bare name",
    "(article 56)",
  ])
  expect(notes, [
    "g/src/g/io.mjs:3: import \"../../other/x.mjs\": points at the build of other",
    "(article 56)",
  ])
  expect(notes, [
    "g/src/g/io.mjs:4: import \"(not a string literal)\"",
    "(article 56)",
  ])
  expect(notes, [
    "g/src/g/io.mjs:5:", "points at the build of yumemi", "(article 56)",
  ])
  // Gleam の @external も import として見る(targets を書かない gear の cloudflare:* は第 55 条)
  expect(notes, [
    "g/src/g/door.gleam:1: import \"cloudflare:workers\" is a Workers part",
    "(article 55)",
  ])
}

pub fn article_56_stops_workers_parts_outside_the_workers_module_test() {
  let dir =
    one_gear("a56_both", "targets = [\"workers\", \"lambda\"]\n", [
      #(
        "src/g/kv.mjs",
        "export const put = (env) => env.KV.put(\"a\", \"b\");\n",
      ),
    ])
  expect(gear.check(dir, ["workers", "lambda"]), [
    "g/src/g/kv.mjs:1: env.KV.put( is a Workers part, and this file is not the Workers module",
    "(article 56)",
  ])
}

pub fn article_56_passes_the_contract_imports_test() {
  let dir =
    one_gear("a56_pass", "", [
      #(
        "src/g/ok.mjs",
        "import { a } from \"./lib/a.mjs\";\nimport { Ok } from \"../gleam.mjs\";\nimport * as list from \"../../gleam_stdlib/gleam/list.mjs\";\nimport { target } from \"../../yumemi/yumemi/server/target.mjs\";\n// import \"node:fs\" は注釈\nconst s = \"import 'node:fs'\";\nexport const go = (x, name) => x.secret(name);\n",
      ),
      #("src/g/lib/a.mjs", "export const a = 1;\n"),
      #(
        "src/g/door.gleam",
        "@external(javascript, \"./ok.mjs\", \"go\")\npub fn go() -> Int\n",
      ),
    ])
  clean(gear.check(dir, ["workers", "lambda"]))
}

// ── 第 57 条 ───────────────────────────────────────────────────────────────

pub fn article_57_stops_literal_names_test() {
  let dir =
    one_gear("a57_stop", "", [
      #(
        "src/g/keys.mjs",
        "export async function key(x) {\n  const a = await x.secret(\"HEAVEN_KEY\");\n  return a + x.vars?.('HOST') + x?.vars(`REGION`);\n}\n",
      ),
    ])
  let notes = gear.check(dir, ["workers"])
  expect(notes, [
    "g/src/g/keys.mjs:2: the name in secret(\"HEAVEN_KEY\") is a string literal",
    "(article 57)", "write x.secret(name)",
  ])
  expect(notes, [
    "g/src/g/keys.mjs:3: the name in vars(`REGION`)", "write x.vars(name)",
  ])
  expect(notes, ["g/src/g/keys.mjs:3: the name in vars('HOST')", "(article 57)"])
  should.equal(list.length(notes), 3)
}

pub fn article_57_passes_names_from_the_app_test() {
  let dir =
    one_gear("a57_pass", "", [
      #(
        "src/g/keys.mjs",
        "export const key = (x, names) => x.secret(names.key).then((k) => k + x.vars(names.host));\n",
      ),
    ])
  clean(gear.check(dir, ["workers"]))
}

// ── 走査の限り ─────────────────────────────────────────────────────────────

/// 字を読む検査なので、別名に入れて呼ぶ形・分割代入・字で引く欄は抜ける(design.v0「字を読む検査で、迂回を止めるもの
/// ではない」)。抜けた分は Lambda の殻の test で落ちる。この test は「抜ける」ことを固定する ── 拾うようになったら直す。
pub fn scan_misses_aliases_by_design_test() {
  let text =
    "export async function f(env, x) {\n  const b = env.X;\n  await b.get(\"k\");\n  const { Y } = env;\n  await Y.put(\"k\", 1);\n  const s = x[\"secret\"];\n  return s(\"API_KEY\");\n}\n"
  // G3(G2 のゲート 2 の P1-1 の裁定 (a)):素の `env.X` と env の分割代入は env の読みとして拾う。別名に入れた後の
  // `b.get(`・`Y.put(` と `x["secret"]` は抜けたまま
  gear.scan(text)
  |> should.equal([
    gear.Finding(line: 2, kind: "env", text: "env.X"),
    gear.Finding(line: 4, kind: "env_whole", text: "env"),
  ])
  gear.workers_parts(text)
  |> should.equal([])
}

pub fn scan_reads_code_not_comments_or_strings_test() {
  let text =
    "/* env.A.get( */\nconst s = \"env.B.put(\";\nconst r = /env.C.get(/g;\nconst t = `${env.D.get(\"k\")}`;\nimport \"cloudflare:workers\";\nconst c = caches.default;\nconst o = this.caches;\nrequest.cf.country;\n"
  gear.workers_parts(text)
  |> should.equal([
    #(4, "env.D.get("),
    #(5, "import \"cloudflare:workers\""),
    #(6, "caches.default"),
    #(8, "request.cf"),
  ])
}

// ── gear を使わない app・宣言しない app ────────────────────────────────────

pub fn fixtures_have_no_gear_notes_test() {
  let assert Ok(entries) = simplifile.read_directory("gen/fixtures")
  entries
  |> list.filter(fn(name) { name != "docs" && name != "front_overlay_negative" })
  |> list.each(fn(name) {
    let dir = "gen/fixtures/" <> name
    gear.check(dir, ["workers"]) |> texts |> should.equal([])
    case yumemi_gen.generate(dir) {
      Ok(#(_, notes)) ->
        notes
        |> list.filter(fn(note) {
          list.any(
            [
              "(article 53)",
              "(article 54)",
              "(article 55)",
              "(article 56)",
              "(article 57)",
            ],
            fn(part) { string.contains(note.text, part) },
          )
        })
        |> texts
        |> should.equal([])
      Error(_) -> Nil
    }
  })
}

/// 生成器の通し:gear を持つ app で、gear の止めが生成器の notes に出る(`gen.gleam` の繋ぎ)。
pub fn generate_reports_gear_notes_test() {
  let dir = base <> "/generate"
  let _ = simplifile.delete(dir)
  let assert Ok(_) = simplifile.create_directory_all(dir)
  let assert Ok(_) =
    simplifile.copy_directory("gen/fixtures/article", dir <> "/app")
  put(
    dir <> "/app/manifest.toml",
    "packages = [\n" <> local_row("g") <> "\n]\n",
  )
  put(dir <> "/gears/g/gleam.toml", gear_toml("g", ""))
  put(
    dir <> "/gears/g/src/g_ffi.mjs",
    "export const k = (x) => x.secret(\"API_KEY\");\n",
  )
  let assert Ok(#(_, notes)) = yumemi_gen.generate(dir <> "/app")
  expect(notes, [
    "g/src/g_ffi.mjs:1: the name in secret(\"API_KEY\")",
    "(article 57)",
  ])
  should.equal(
    list.any(notes, fn(note) {
      note.class == stop.Conflict && string.contains(note.text, "(article 57)")
    }),
    True,
  )
}

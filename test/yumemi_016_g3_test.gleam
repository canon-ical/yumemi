//// 0.16.0 G3 ── gear の module を殻へ配る(`"<gear>:<道>"`、指し先ごとの module)、第 85・86 条、G2 のゲート 2 の P1-1 の裁定
//// (a) と P2-1〜4。走査と `gear check` は `build/g3/<case>/` に gear を置いて当て、殻への配りは lambda_target の写しに gear
//// `heaven`(Workers の module と Lambda の module を並べた gear)を lock で足して生成する。宣言しない fixture の生成物が基点と
//// 1 字も変わらないことは便の results(`build/g3-golden-diff.txt`)。

import gleam/list
import gleam/string
import gleeunit/should
import simplifile
import yumemi/gen as yumemi_gen
import yumemi/gen/gear
import yumemi/gen/stop.{type Note}

@external(javascript, "./yumemi_016_g3_test_ffi.mjs", "with_unwritable_tmpdir")
fn with_unwritable_tmpdir(thunk: fn() -> a) -> a

@external(javascript, "./yumemi_s1_test_ffi.mjs", "copy_app")
fn copy_app(from: String) -> String

@external(javascript, "./yumemi_s1_test_ffi.mjs", "remove_app")
fn remove_app(dir: String) -> Nil

@external(javascript, "./yumemi_s1_test_ffi.mjs", "edit")
fn edit(dir: String, path: String, from: String, to: String) -> Bool

// ── 置き場 ───────────────────────────────────────────────────────────────────

const base = "build/g3"

fn put(path: String, text: String) -> Nil {
  let parts = string.split(path, "/")
  let dir = list.take(parts, list.length(parts) - 1) |> string.join("/")
  let assert Ok(_) = simplifile.create_directory_all(dir)
  let assert Ok(_) = simplifile.write(path, text)
  Nil
}

/// gear `g` 1 つ(`build/g3/<case>/g`、lock 無し)。`yumemi` は `[yumemi] gear = true` の後に足す字。返りは gear の dir。
fn lone_gear(case_: String, yumemi: String, files: List(#(String, String))) {
  let dir = base <> "/" <> case_
  let _ = simplifile.delete(dir)
  put(
    dir <> "/g/gleam.toml",
    "name = \"g\"\nversion = \"0.1.0\"\ntarget = \"javascript\"\n\n[dependencies]\ngleam_stdlib = \">= 0.44.0 and < 2.0.0\"\n\n[yumemi]\ngear = true\n"
      <> yumemi,
  )
  put(dir <> "/g/src/g.gleam", "pub fn hello() -> Int {\n  1\n}\n")
  list.each(files, fn(file) { put(dir <> "/g/" <> file.0, file.1) })
  dir <> "/g"
}

const two_modules =
  "\n[yumemi.targets.workers]\nmodule = \"w\"\n\n[yumemi.targets.lambda]\nmodule = \"l\"\n"

fn texts(notes: List(Note)) -> List(String) {
  list.map(notes, fn(note) { note.text })
}

/// `parts` を全部含む行が 1 つある
fn expect(notes: List(Note), parts: List(String)) -> Nil {
  case
    list.any(notes, fn(note) {
      list.all(parts, fn(part) { string.contains(note.text, part) })
    })
  {
    True -> Nil
    False -> {
      should.equal(texts(notes), parts)
      Nil
    }
  }
}

fn found(text: String) -> List(#(Int, String, String)) {
  gear.scan(text)
  |> list.map(fn(row) { #(row.line, row.kind, row.text) })
}

// ── 走査:env の形(裁定 (a))・P2-1・P2-3 ─────────────────────────────────────────────

pub fn env_destructuring_alias_and_bare_reads_are_found_test() {
  found(
    "const { A } = x.env;\nconst e = this.env;\nexport const f = (env) => env.API_KEY;\nconst g = env;\nfunction h({ B } = ctx.x.env) {}\nconst k = x?.env;\n",
  )
  |> should.equal([
    #(1, "env_whole", "x.env"),
    #(2, "env_whole", "this.env"),
    #(3, "env", "env.API_KEY"),
    #(4, "env_whole", "env"),
    #(5, "env_whole", "ctx.x.env"),
    #(6, "env_whole", "x?.env"),
  ])
}

pub fn env_words_that_are_not_reads_pass_test() {
  found(
    "const t = { env: 1 };\nif (a === env) {}\nconst m = (x) => x.env;\nexport function fetch(request, env, ctx) {}\nconst p = process.env;\n",
  )
  |> should.equal([#(5, "env", "process.env")])
}

/// G2 のゲート 2 の P2-3:式の頭が語でないときも頭から切り出す
pub fn env_read_heads_are_whole_expressions_test() {
  found(
    "const a = foo().env.A;\nconst b = import.meta.env.X;\nconst c = list[0].env.C;\nconst d = this.state?.env.D;\n",
  )
  |> should.equal([
    #(1, "env", "foo().env.A"),
    #(2, "env", "import.meta.env.X"),
    #(3, "env", "list[0].env.C"),
    #(4, "env", "this.state?.env.D"),
  ])
}

/// G2 のゲート 2 の P2-1:`globalThis?.caches`・`self?.caches`
pub fn optional_global_caches_are_found_test() {
  gear.workers_parts(
    "await globalThis?.caches.open(\"a\");\nconst d = self?.caches.default;\nconst m = obj?.caches.default;\n",
  )
  |> should.equal([#(1, "caches.open("), #(2, "caches.default")])
}

// ── gear check:env の裁定 (a) ─────────────────────────────────────────────────────

/// Workers だけの gear:`<式>.env.<名>` と素の `env.<名>` は通り、丸ごと入れる形は「口まで 1 続きで呼ぶ」で止まる
pub fn workers_only_gear_passes_member_reads_and_stops_whole_env_test() {
  let dir =
    lone_gear("a_workers_only", "targets = [\"workers\"]\n", [
      #(
        "src/g/seal.mjs",
        "export const key = (x) => keyFromBinding(x.env.KEK_A);\nexport const ns = (x) => { const ns = x.env.EGRESS; return ns; };\nexport const bare = (env) => env.KEK_B;\nexport const whole = (x) => { const { KEK_C } = x.env; return KEK_C; };\nexport const node = () => process.env.TOKEN;\n",
      ),
    ])
  let notes = gear.gear_check(dir)
  expect(notes, [
    "g/src/g/seal.mjs:4: x.env is put whole into a variable (destructuring or an alias)",
    "(article 56)", "write the binding in one expression from x.env.<name>",
  ])
  expect(notes, [
    "g/src/g/seal.mjs:5: process.env reads env", "(article 56)",
    "read with x.secret(name) and x.vars(name)",
  ])
  list.length(notes) |> should.equal(2)
}

/// 契約だけの file:分割代入・別名・素の `env.<名>`・`<式>.env.<名>` が全部「x.secret・x.vars で読む」で止まる
pub fn contract_only_file_stops_every_env_form_test() {
  let dir =
    lone_gear("a_contract_only", "", [
      #(
        "src/g/read.mjs",
        "export const a = (x) => { const { A } = x.env; return A; };\nexport const b = (x) => { const e = x.env; return e.B; };\nexport const c = (env) => env.API_KEY;\nexport const d = (x) => x.env.HEAVEN_KEY;\n",
      ),
    ])
  let notes = gear.gear_check(dir)
  list.each([1, 2], fn(line) {
    expect(notes, [
      "g/src/g/read.mjs:"
        <> string.inspect(line)
        <> ": x.env is put whole into a variable",
      "read with x.secret(name) and x.vars(name)",
    ])
  })
  expect(notes, [
    "g/src/g/read.mjs:3: env.API_KEY reads env",
    "read with x.secret(name) and x.vars(name)",
  ])
  expect(notes, [
    "g/src/g/read.mjs:4: x.env.HEAVEN_KEY reads env",
    "read with x.secret(name) and x.vars(name)",
  ])
  list.length(notes) |> should.equal(4)
}

/// 指し先ごとの module:Workers の module では binding の読みが通り、共有の file では止まる
pub fn workers_module_passes_binding_reads_and_shared_file_stops_test() {
  let dir =
    lone_gear("a_two_modules", two_modules, [
      #(
        "src/w.mjs",
        "export const egress = (x, r) => x.env.EGRESS.idFromName(\"apac\");\nexport const ns = (x) => { const ns = x.env.EGRESS; return ns; };\n",
      ),
      #(
        "src/l.mjs",
        "import https from \"node:https\";\nexport const egress = (x, r) => fetch(r);\n",
      ),
      #("src/shared.mjs", "export const ns = (x) => x.env.EGRESS;\n"),
    ])
  let notes = gear.gear_check(dir)
  expect(notes, [
    "g/src/shared.mjs:1: x.env.EGRESS reads env", "(article 56)",
    "read with x.secret(name) and x.vars(name)",
  ])
  list.length(notes) |> should.equal(1)
}

// ── gear check:第 86 条(G1 のゲート 2 の P1-2)と module の範囲(P1-7)────────────────────────

pub fn lambda_module_importing_workers_module_stops_test() {
  let dir =
    lone_gear("b_lambda_imports_workers", two_modules, [
      #(
        "src/w.mjs",
        "import { DurableObject } from \"cloudflare:workers\";\nexport const get = (x) => x.env.KV.get(\"k\");\n",
      ),
      #(
        "src/l.mjs",
        "import * as w from \"./w.mjs\";\nexport const get = w.get;\n",
      ),
    ])
  let notes = gear.gear_check(dir)
  expect(notes, [
    "g/src/l.mjs:1: the Lambda module imports w.mjs of the Workers module",
    "(article 86)",
    "puts Workers parts into the Lambda shell",
  ])
  list.length(notes) |> should.equal(1)
}

/// 共有の file を経て届く形は、共有の file の import で止まる(module でない file から import した形も同じ)
pub fn shared_file_importing_a_target_module_stops_test() {
  let dir =
    lone_gear("b_shared_imports_workers", two_modules, [
      #("src/w.mjs", "export const get = (x) => x.env.KV.get(\"k\");\n"),
      #("src/l.mjs", "import { get } from \"./helper.mjs\";\nexport { get };\n"),
      #("src/helper.mjs", "export { get } from \"./w.mjs\";\n"),
    ])
  let notes = gear.gear_check(dir)
  expect(notes, [
    "g/src/helper.mjs:1: imports w.mjs, the Workers module",
    "(article 86)",
    "importing the shared file from the per-target module and handing it the implementation",
  ])
  list.length(notes) |> should.equal(1)
}

/// 指し先ごとの module が 1 つ(Workers だけ)の gear は、どの file も Workers の殻にしか入らないので辿らない
pub fn one_target_module_gear_is_not_traced_test() {
  let dir =
    lone_gear("b_one_module", "\n[yumemi.targets.workers]\nmodule = \"w\"\n", [
      #("src/w.mjs", "export const get = (x) => x.env.KV.get(\"k\");\n"),
      #("src/read.mjs", "import { get } from \"./w.mjs\";\nexport { get };\n"),
    ])
  gear.gear_check(dir) |> should.equal([])
}

/// 指し先ごとの module が共有の file を import して実装を渡す形は通る
pub fn target_modules_handing_implementations_to_a_shared_slot_pass_test() {
  let dir =
    lone_gear("b_slot", two_modules, [
      #(
        "src/slot.mjs",
        "let impl = null;\nexport const provide = (f) => { impl = f; };\nexport const egress = (x, r) => impl(x, r);\n",
      ),
      #(
        "src/w.mjs",
        "import { DurableObject } from \"cloudflare:workers\";\nimport { provide } from \"./slot.mjs\";\nprovide((x, r) => x.env.EGRESS.get(x.env.EGRESS.idFromName(\"apac\")).fetch(r));\n",
      ),
      #(
        "src/l.mjs",
        "import { provide } from \"./slot.mjs\";\nimport https from \"node:https\";\nprovide((x, r) => fetch(r));\n",
      ),
      #(
        "src/read.mjs",
        "import { egress } from \"./slot.mjs\";\nexport const read = (x, r) => egress(x, r);\n",
      ),
    ])
  gear.gear_check(dir) |> should.equal([])
}

/// G1 のゲート 2 の P1-7 の決め:`.gleam` の module はその `@external` の FFI まで範囲に入る。Gleam の import でほかの指し先の
/// module に届けば第 86 条
pub fn gleam_module_ffi_is_inside_the_module_test() {
  let yumemi =
    "\n[yumemi.targets.workers]\nmodule = \"egress_do\"\n\n[yumemi.targets.lambda]\nmodule = \"egress_direct\"\n"
  let dir =
    lone_gear("c_gleam_ffi", yumemi, [
      #(
        "src/egress_do.gleam",
        "@external(javascript, \"./egress_do_ffi.mjs\", \"get\")\npub fn get(key: String) -> String\n",
      ),
      #(
        "src/egress_do_ffi.mjs",
        "import { DurableObject } from \"cloudflare:workers\";\nexport const get = (x) => x.env.EGRESS.get(\"k\");\nexport const ns = (x) => x.env.EGRESS;\n",
      ),
      #(
        "src/egress_direct.gleam",
        "import egress_do\n\npub fn get(key: String) -> String {\n  egress_do.get(key)\n}\n",
      ),
    ])
  let notes = gear.gear_check(dir)
  expect(notes, [
    "g/src/egress_direct.gleam:1: the Lambda module imports egress_do.gleam of the Workers module",
    "(article 86)",
  ])
  list.length(notes) |> should.equal(1)
}

/// FFI を共有の file も import すれば、共有の file の import で止まる
pub fn ffi_shared_with_a_plain_file_stops_test() {
  let yumemi =
    "\n[yumemi.targets.workers]\nmodule = \"egress_do\"\n\n[yumemi.targets.lambda]\nmodule = \"egress_direct\"\n"
  let dir =
    lone_gear("c_gleam_ffi_shared", yumemi, [
      #("src/egress_direct.mjs", "export const get = (x) => null;\n"),
      #(
        "src/egress_do.gleam",
        "@external(javascript, \"./egress_do_ffi.mjs\", \"get\")\npub fn get(key: String) -> String\n",
      ),
      #(
        "src/egress_do_ffi.mjs",
        "export const get = (x) => x.env.EGRESS.get(\"k\");\n",
      ),
      #(
        "src/read.mjs",
        "import { get } from \"./egress_do_ffi.mjs\";\nexport { get };\n",
      ),
    ])
  let notes = gear.gear_check(dir)
  expect(notes, [
    "g/src/read.mjs:1: imports egress_do_ffi.mjs, the Workers module",
    "(article 86)",
  ])
  list.length(notes) |> should.equal(1)
}

// ── gear check:P2-2・P2-4 ──────────────────────────────────────────────────────────

/// G2 のゲート 2 の P2-2:gear が import する package の node:*・npm の import には、その package 用の文言
pub fn helper_package_imports_have_their_own_wording_test() {
  let dir = base <> "/d_helper"
  let _ = simplifile.delete(dir)
  put(
    dir <> "/g/gleam.toml",
    "name = \"g\"\nversion = \"0.1.0\"\ntarget = \"javascript\"\n\n[dependencies]\ngleam_stdlib = \">= 0.44.0 and < 2.0.0\"\nhelper = { path = \"../helper\" }\n\n[yumemi]\ngear = true\n",
  )
  put(dir <> "/g/src/g.gleam", "pub fn hello() -> Int {\n  1\n}\n")
  put(
    dir <> "/helper/gleam.toml",
    "name = \"helper\"\nversion = \"0.1.0\"\ntarget = \"javascript\"\n\n[dependencies]\ngleam_stdlib = \">= 0.44.0 and < 2.0.0\"\n",
  )
  put(
    dir <> "/helper/src/helper/io.mjs",
    "import fs from \"node:fs\";\nimport lodash from \"lodash\";\n",
  )
  let notes = gear.gear_check(dir <> "/g")
  expect(notes, [
    "helper/src/helper/io.mjs:1: in a package gear g imports, import \"node:fs\"",
    "a package the gear imports is not a per-target module",
    "move the node:* parts to the [yumemi.targets.lambda] module of gear g",
  ])
  expect(notes, [
    "helper/src/helper/io.mjs:2: in a package gear g imports, import \"lodash\"",
    "a package gear g imports may also import only relative paths in that package",
  ])
  list.length(notes) |> should.equal(2)
}

/// G2 のゲート 2 の P2-4:一時 dir に書けなければ stack を出さず exit 4 の行
pub fn unwritable_tmpdir_is_an_exit_4_line_test() {
  let dir = lone_gear("e_tmpdir", "", [])
  let notes = with_unwritable_tmpdir(fn() { gear.gear_check(dir) })
  expect(notes, [
    "cannot write a temporary dir (",
    "point TMPDIR at a writable dir and run it again",
  ])
  stop.worst(notes) |> should.equal(4)
}

// ── 生成:殻への配りと第 53・85 条 ──────────────────────────────────────────────────

const fixture = "gen/fixtures/lambda_target"

const hooks_anchor = "  Hook(name: \"list_args\", module: \"hooks\"),\n"

/// gear `heaven`:Workers の module(DO の adapter を持つ)・Lambda の module・共有の口と読み。`objects` は
/// `[yumemi.targets.workers]` の `module` の行の後に足す字(gear の DO の宣言、0.18.0)
fn heaven_files(objects: String) -> List(#(String, String)) {
  [
    #(
      "gleam.toml",
      "name = \"heaven\"\nversion = \"0.1.0\"\ntarget = \"javascript\"\n\n[dependencies]\ngleam_stdlib = \">= 0.44.0 and < 2.0.0\"\n\n[yumemi]\ngear = true\n\n[yumemi.targets.workers]\nmodule = \"egress_do\"\n"
        <> objects
        <> "\n[yumemi.targets.lambda]\nmodule = \"egress_direct\"\n",
    ),
    #(
      "src/egress.mjs",
      "let impl = null;\nexport const provide = (f) => { impl = f; };\nexport const egress = (x, request) => impl(x, request);\n",
    ),
    #(
      "src/egress_do.mjs",
      "import { DurableObject } from \"cloudflare:workers\";\nimport { provide } from \"./egress.mjs\";\nexport class HeavenEgressDoAdapter extends DurableObject {\n  async get(request) { return fetch(request); }\n}\nprovide((x, request) => x.env.HEAVEN_EGRESS.get(x.env.HEAVEN_EGRESS.idFromName(\"apac\")).fetch(request));\n",
    ),
    #(
      "src/egress_direct.mjs",
      "import { provide } from \"./egress.mjs\";\nprovide((x, request) => fetch(request));\n",
    ),
    #(
      "src/read.mjs",
      "import { egress } from \"./egress.mjs\";\nexport const heavenRead = (x, url) => egress(x, new Request(url));\nexport const heavenReadHook = () => null;\n",
    ),
  ]
}

const heaven_row =
  "  { name = \"heaven\", version = \"0.1.0\", build_tools = [\"gleam\"], requirements = [\"gleam_stdlib\"], source = \"local\", path = \"../pkgs/heaven\" },\n"

const connectors =
  "\npub const connectors: List(server.Connector) = [\n  server.Connector(name: \"heaven\", ports: [\n    server.Fetch(name: \"read\", module: \"heaven:read\", js: \"heavenRead\", arity: 1),\n  ]),\n]\n"

/// gear heaven の DO の宣言(0.18.0、gear の toml。musearch の heaven と同じ字)
const heaven_objects =
  "durable_objects = [\n  { class = \"MusearchHeavenEgressDo\", adapter = \"HeavenEgressDoAdapter\", methods = [\"get\"] },\n]\n"

/// lambda_target の写しに gear `heaven` を lock で足し、`hooks` の行と `server.gleam` の足しを入れて生成した (file, notes)。
/// `workers_only` は `targets` を消す(Workers と読む)
fn generated(
  hooks: String,
  extra: String,
  workers_only: Bool,
) -> #(List(#(String, String)), List(String)) {
  generated_with(hooks, extra, "", workers_only)
}

/// `generated` に、gear heaven の `[yumemi.targets.workers]` の足し(`objects`)を足した形
fn generated_with(
  hooks: String,
  extra: String,
  objects: String,
  workers_only: Bool,
) -> #(List(#(String, String)), List(String)) {
  let dir = copy_app(fixture)
  list.each(heaven_files(objects), fn(file) {
    put(dir <> "/../pkgs/heaven/" <> file.0, file.1)
  })
  edit(dir, "manifest.toml", "packages = [\n", "packages = [\n" <> heaven_row)
  |> should.be_true
  // `list_args` の行を書いた足しは、その行を置き換える(cron の仕事が引く Hook)
  let hooks = case string.contains(hooks, "\"list_args\"") {
    True -> hooks
    False -> hooks_anchor <> hooks
  }
  edit(dir, "src/server.gleam", hooks_anchor, hooks)
  |> should.be_true
  case workers_only {
    True ->
      edit(
        dir,
        "src/server.gleam",
        "pub const targets: List(server.Target) = [\n  server.Workers,\n  server.Lambda(faces: []),\n]\n",
        "",
      )
      |> should.be_true
    False -> Nil
  }
  let assert Ok(_) = simplifile.append(dir <> "/src/server.gleam", extra)
  let assert Ok(#(files, notes)) = yumemi_gen.generate(dir)
  remove_app(dir)
  #(
    list.map(files, fn(file) { #(file.path, file.text) }),
    list.map(notes, stop.line),
  )
}

fn text_of(files: List(#(String, String)), path: String) -> String {
  let assert Ok(#(_, text)) = list.find(files, fn(file) { file.0 == path })
  text
}

/// gear の条(第 53〜57・85・86 条)の行だけ
fn clause(notes: List(String)) -> List(String) {
  list.filter(notes, fn(line) {
    list.any(
      [
        "(article 53)",
        "(article 54)",
        "(article 55)",
        "(article 56)",
        "(article 57)",
        "(article 85)",
        "(article 86)",
      ],
      fn(number) { string.contains(line, number) },
    )
  })
}

/// Workers の殻に Workers の module と DO が出て、Lambda の殻には Lambda の module だけが出る。両方の殻が引く file(connector)は
/// 指し先に依らない module を gear の build の道で引く
pub fn target_modules_go_to_their_own_shell_test() {
  let #(files, notes) = generated_with("", connectors, heaven_objects, False)
  clause(notes) |> should.equal([])
  let workers = text_of(files, "src/gen/shell.mjs")
  let lambda = text_of(files, "src/gen/shell.lambda.mjs")
  string.contains(
    workers,
    "import { HeavenEgressDoAdapter } from '../../heaven/egress_do.mjs';\n",
  )
  |> should.be_true
  string.contains(
    workers,
    "export const MusearchHeavenEgressDo=durableObject(HeavenEgressDoAdapter,['get']);\n",
  )
  |> should.be_true
  // DO の行が同じ file を import しているので、配りの import は足さない
  string.contains(workers, "import '../../heaven/egress_do.mjs';")
  |> should.be_false
  string.contains(workers, "egress_direct") |> should.be_false
  string.contains(lambda, "import '../../heaven/egress_direct.mjs';\n")
  |> should.be_true
  string.contains(lambda, "egress_do") |> should.be_false
  string.contains(lambda, "HeavenEgressDoAdapter") |> should.be_false
  // 両方の殻が引く file は指し先ごとの module を引かない
  list.each(files, fn(file) {
    case
      string.starts_with(file.0, "src/gen/")
      && file.0 != "src/gen/shell.mjs"
      && file.0 != "src/gen/shell.lambda.mjs"
    {
      True -> {
        string.contains(file.1, "heaven/egress_do") |> should.be_false
        string.contains(file.1, "heaven/egress_direct") |> should.be_false
      }
      False -> Nil
    }
  })
  text_of(files, "src/gen/connector/heaven.gleam")
  |> string.contains(
    "@external(javascript, \"../../../heaven/read.mjs\", \"heavenRead\")",
  )
  |> should.be_true
}

/// DO を宣言しなくても、Workers の module は Workers の殻が import だけで配る
pub fn workers_module_is_imported_without_a_durable_object_test() {
  let #(files, notes) = generated("", "", False)
  clause(notes) |> should.equal([])
  text_of(files, "src/gen/shell.mjs")
  |> string.contains("import '../../heaven/egress_do.mjs';\n")
  |> should.be_true
  text_of(files, "src/gen/shell.lambda.mjs")
  |> string.contains("import '../../heaven/egress_direct.mjs';\n")
  |> should.be_true
}

/// Hook の module は両方の殻が引く file から import する。gear の道で書ける
pub fn hook_module_is_imported_from_the_gear_build_test() {
  let #(files, notes) =
    generated(
      "  Hook(name: \"list_args\", module: \"heaven:read\"),\n",
      "",
      False,
    )
  clause(notes) |> should.equal([])
  text_of(files, "src/gen/cron_runtime.mjs")
  |> string.contains("import { listArgs } from '../../heaven/read.mjs';\n")
  |> should.be_true
}

/// 第 85 条:両方の殻が引く Hook に Workers の module。第 53 条:lock の gear でない(DO を Lambda の module に置く形は
/// 0.18.0 で gear の toml の第 55 条 ── `yumemi_018_gear_objects_test`)
pub fn references_to_target_modules_and_unknown_gears_stop_test() {
  let #(_, notes) =
    generated(
      "  Hook(name: \"h_workers\", module: \"heaven:egress_do\"),\n  Hook(name: \"h_unknown\", module: \"nothere:x\"),\n  Hook(name: \"h_missing\", module: \"heaven:missing\"),\n  Hook(name: \"h_bad\", module: \"heaven:../x\"),\n",
      "",
      False,
    )
  let lines = clause(notes)
  let has = fn(parts) {
    list.any(lines, fn(line) {
      list.all(parts, fn(part) { string.contains(line, part) })
    })
    |> should.be_true
  }
  has([
    "[exit 4",
    "the module \"heaven:egress_do\" of Hook(name: \"h_workers\") in hooks: it is the Workers module of gear heaven",
    "(article 85)", "puts Workers parts into the Lambda shell",
  ])
  has([
    "[exit 4",
    "the module \"nothere:x\" of Hook(name: \"h_unknown\") in hooks: nothere is not a gear in the app's lock",
    "(article 53)",
  ])
  has([
    "[exit 3",
    "the module \"heaven:missing\" of Hook(name: \"h_missing\") in hooks: no file heaven/src/missing.mjs",
    "(article 85)",
  ])
  has([
    "[exit 4",
    "the module \"heaven:../x\" of Hook(name: \"h_bad\") in hooks: cannot read the path",
    "(article 85)",
  ])
  list.length(lines) |> should.equal(4)
}

/// app の指し先が Workers だけなら、両方の殻が引く Hook から Workers の module を指せる(Lambda の殻は出ない)
pub fn workers_only_app_may_point_at_the_workers_module_test() {
  let #(files, notes) =
    generated(
      "  Hook(name: \"h_workers\", module: \"heaven:egress_do\"),\n",
      "",
      True,
    )
  clause(notes) |> should.equal([])
  list.any(files, fn(file) { file.0 == "src/gen/shell.lambda.mjs" })
  |> should.be_false
  text_of(files, "src/gen/shell.mjs")
  |> string.contains("import '../../heaven/egress_do.mjs';\n")
  |> should.be_true
}

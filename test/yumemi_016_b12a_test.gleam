//// yumemi-016-b12a(0.16.0 の便 B12a)── `Sealed` の持ち主ごとの鍵(`seals`・`Seal(dek: PerOwner(entity:))`)・AAD・開く口。
//// 生成器は fixture `gen/fixtures/seals`(lambda_target に `seals` と Entity Chat・Message を足した app)の写しで回し、DEK の表と
//// 封じ・開き・allow の門・previous・Lambda の Target・今の形の固定の暗号文は子の node の `yumemi_016_b12a_check.mjs` が回す。

import gleam/list
import gleam/string
import gleeunit/should
import simplifile
import yumemi/gen as yumemi_gen
import yumemi/gen/stop

const fixture = "gen/fixtures/seals"

@external(javascript, "./yumemi_s1_test_ffi.mjs", "copy_app")
fn copy_app(from: String) -> String

@external(javascript, "./yumemi_s1_test_ffi.mjs", "remove_app")
fn remove_app(dir: String) -> Nil

@external(javascript, "./yumemi_s1_test_ffi.mjs", "edit")
fn edit(dir: String, path: String, from: String, to: String) -> Bool

@external(javascript, "./yumemi_016_b12a_test_ffi.mjs", "check")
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

fn has(files: List(#(String, String)), path: String) -> Bool {
  list.any(files, fn(file) { file.0 == path })
}

fn clauses(lines: List(String)) -> List(String) {
  list.filter(lines, fn(line) {
    string.contains(line, "(article 76)") || string.contains(line, "(article 77)")
  })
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

/// `seals` を宣言した app:待ちの行(B12a)で止まらず、DEK の表の DDL、SQL の既定 2 つ、runtime の表の `seals`、verb の穴
/// `owner_sealed`、decoder の `sealedOwner`(AAD の材料は Entity の名・持ち主の列・行の鍵の列)、env の表に KEK と previous。
pub fn seals_are_generated_test() {
  let #(code, lines, files) = generated(fixture, [])
  code |> should.equal(0)
  list.filter(lines, fn(line) {
    string.contains(line, "B12a") || string.contains(line, "(article 7")
  })
  |> should.equal([])
  let ddl = text_of(files, "db/framework/seal_chat.sql")
  string.contains(ddl, "CREATE TABLE IF NOT EXISTS framework.chat_key (")
  |> should.be_true
  string.contains(ddl, "chat_id text NOT NULL") |> should.be_true
  let sql = text_of(files, "src/gen/sql.mjs")
  string.contains(
    sql,
    "SELECT encode(dek,'hex') AS dek, key_id FROM framework.chat_key WHERE chat_id=$1;",
  )
  |> should.be_true
  string.contains(
    sql,
    "INSERT INTO framework.chat_key(chat_id,dek,key_id) VALUES($1,decode($2,'hex'),$3) ON CONFLICT (chat_id) DO NOTHING RETURNING chat_id;",
  )
  |> should.be_true
  string.contains(sql, "VALUES($1::uuid,$2::uuid,decode($3,'hex'))")
  |> should.be_true
  let runtime = text_of(files, "src/gen/runtime.mjs")
  string.contains(
    runtime,
    "const seals={chat:{name:'chat',kek:'KEK_A',previous:'KEK_A_PREV'}};",
  )
  |> should.be_true
  string.contains(runtime, "...labels,seals});") |> should.be_true
  string.contains(
    runtime,
    "params:[['id'],['f','chat',null],['owner_sealed','body',['chat','message','chat','uuid','uuid']]]",
  )
  |> should.be_true
  let codec = text_of(files, "src/gen/codec.mjs")
  string.contains(
    codec,
    "import { sealedOwner } from '../../yumemi/yumemi/server/seal.mjs';",
  )
  |> should.be_true
  string.contains(codec, "sealedOwner(r.body,'chat','message',r.chat_id,r.id)")
  |> should.be_true
  // 持ち主ごとの欄は `<prop>_key_id` の列を足さない(key_id は DEK の行が持つ)
  string.contains(sql, "body_key_id") |> should.be_false
  let targets = text_of(files, "src/gen/targets.json")
  string.contains(targets, "\"KEK_A\"") |> should.be_true
  string.contains(targets, "\"KEK_A_PREV\"") |> should.be_true
  // `for_staff` の KEK の名(鍵の型から作る名)に持ち主ごとの欄を混ぜない
  string.contains(targets, "\"KEK\"") |> should.be_false
}

/// 穴の token の持ち主・行の鍵の列の型は Entity の key の型から(r2:runtime が DB の返す字に揃える)。uuid の外は字のまま。
pub fn owner_kind_follows_key_type_test() {
  let #(code, _, files) =
    generated(fixture, [
      #(
        "src/types.gleam",
        "Pattern, Text, Uuid}",
        "Pattern, Range, Text, Uuid}",
      ),
      #(
        "src/types.gleam",
        "pub const chat_id: Spec = Uuid",
        "pub const chat_id: Spec = Range(1, 1000000)",
      ),
      #(
        "src/types.gleam",
        "pub const message_id: Spec = Uuid",
        "pub const message_id: Spec = Pattern(1, 40, \"^[A-Za-z0-9-]+$\")",
      ),
    ])
  code |> should.equal(0)
  text_of(files, "src/gen/runtime.mjs")
  |> string.contains(
    "['owner_sealed','body',['chat','message','chat','integer','text']]",
  )
  |> should.be_true
}

/// commit した fixture の生成物は、生成し直した字と 1 字も違わない。
pub fn regenerated_fixture_matches_test() {
  let #(_, _, files) = generated(fixture, [])
  list.each(
    [
      "src/gen/runtime.mjs", "src/gen/sql.mjs", "src/gen/codec.mjs",
      "src/gen/targets.json", "db/framework/seal_chat.sql",
    ],
    fn(path) {
      let assert Ok(committed) = simplifile.read(fixture <> "/" <> path)
      #(path, text_of(files, path)) |> should.equal(#(path, committed))
    },
  )
}

/// 宣言しない app(lambda_target):生成し直した file(`.gleam` の外)は commit した字と同じで、DEK の表も SQL も `seals` も無い。
/// (blobs の commit した `sql.mjs` は基点の生成器でも字が違う ── 基点と今の生成器の全 fixture の突き合わせは results に書く)
pub fn undeclared_app_is_unchanged_test() {
  list.each(["gen/fixtures/lambda_target"], fn(dir) {
    let #(_, _, files) = generated(dir, [])
    list.any(files, fn(file) { string.starts_with(file.0, "db/framework/seal_") })
    |> should.be_false
    string.contains(text_of(files, "src/gen/runtime.mjs"), "seals")
    |> should.be_false
    string.contains(text_of(files, "src/gen/codec.mjs"), "seal.mjs")
    |> should.be_false
    // `.gleam` は CLI が書いた後に `gleam format` を通す(`generate` の字は通す前)ので、JS・SQL・JSON・診断の字を比べる。
    // fixture が commit していない file(読みの SQL の一部)は比べない
    let compared =
      list.filter(files, fn(file) { !string.ends_with(file.0, ".gleam") })
      |> list.filter_map(fn(file) {
        case simplifile.read(dir <> "/" <> file.0) {
          Ok(committed) -> Ok(#(file.0, file.1, committed))
          Error(_) -> Error(Nil)
        }
      })
    { list.length(compared) > 10 } |> should.be_true
    list.each(compared, fn(item) {
      let #(path, made, committed) = item
      #(dir, path, made) |> should.equal(#(dir, path, committed))
    })
  })
}

// ── 第 76・77 条 ──────────────────────────────────────────────────────────────

const declaration = "    name: \"chat\",\n    kek: \"KEK_A\",\n    previous: Some(\"KEK_A_PREV\"),\n    dek: server.PerOwner(entity: \"chat\"),"

fn with_declaration(text: String) -> List(String) {
  let #(code, lines, _) =
    generated(fixture, [#("src/server.gleam", declaration, text)])
  code |> should.equal(4)
  clauses(lines)
}

/// 宣言の名・KEK・持ち主の Entity。どれも exit 4 の第 76 条。
pub fn clause_76_test() {
  with_declaration(
    "    name: \"Chat\",\n    kek: \"KEK_A\",\n    previous: Some(\"KEK_A_PREV\"),\n    dek: server.PerOwner(entity: \"chat\"),",
  )
  |> list.any(fn(line) {
    string.contains(line, "server.gleam: seals: name \"Chat\" is not")
  })
  |> should.be_true
  with_declaration(
    "    name: \"chat\",\n    kek: \"KEK_A\",\n    previous: Some(\"KEK_A\"),\n    dek: server.PerOwner(entity: \"chat\"),",
  )
  |> list.any(fn(line) {
    string.contains(line, "chat has previous equal to kek \"KEK_A\" (article 76)")
  })
  |> should.be_true
  let missing =
    with_declaration(
      "    name: \"chat\",\n    kek: \"KEK_A\",\n    previous: Some(\"KEK_A_PREV\"),\n    dek: server.PerOwner(entity: \"room\"),",
    )
  missing
  |> list.any(fn(line) {
    string.contains(
      line,
      "chat: PerOwner(entity: \"room\") is not an Entity (article 76)",
    )
  })
  |> should.be_true
  // 持ち主が無くなれば Message の欄も当たる封じを持たない(第 77 条)
  missing
  |> list.any(fn(line) {
    string.contains(
      line,
      "entity/message.gleam: does not match exactly one seal (a seal matches",
    )
    && string.contains(line, "(article 77)")
  })
  |> should.be_true
  let twice =
    with_declaration(
      declaration
      <> "\n  ),\n  server.Seal(\n"
      <> declaration,
    )
  twice
  |> list.any(fn(line) { string.contains(line, "name \"chat\" appears more than once") })
  |> should.be_true
}

/// 欄の形と当たる封じ。どれも exit 4 の第 77 条。
pub fn clause_77_test() {
  let field = "Message(id: MessageId, chat: Held(Chat), body: Sealed(String, OwnerKey))"
  let edit = fn(to: String) {
    let #(code, lines, _) =
      generated(fixture, [#("src/entity/message.gleam", field, to)])
    code |> should.equal(4)
    clauses(lines)
  }
  edit(
    "Message(id: MessageId, chat: Held(Chat), body: Sealed(String, OwnerKey), note: Sealed(String, OwnerKey))",
  )
  |> list.any(fn(line) {
    string.contains(line, "more than one Sealed(String, OwnerKey) field")
  })
  |> should.be_true
  edit(
    "Message(id: MessageId, chat: Held(Chat), body: Option(Sealed(String, OwnerKey)))",
  )
  |> list.any(fn(line) { string.contains(line, "body is an Option or a List") })
  |> should.be_true
  // 持ち主への関係が無い Entity
  let #(code, lines, _) =
    generated(fixture, [
      #(
        "src/entity/message.gleam",
        field,
        "Message(id: MessageId, body: Sealed(String, OwnerKey))",
      ),
    ])
  code |> should.equal(4)
  clauses(lines)
  |> list.any(fn(line) {
    string.contains(
      line,
      "entity/message.gleam: does not match exactly one seal (a seal matches",
    )
    && string.contains(line, "(article 77)")
  })
  |> should.be_true
  // `seals` を宣言しない app の持ち主ごとの欄
  let #(code, lines, _) =
    generated(fixture, [
      #("src/server.gleam", "pub const seals: List(server.Seal)", "const unused_seals: List(server.Seal)"),
    ])
  code |> should.equal(4)
  clauses(lines)
  |> list.any(fn(line) { string.contains(line, "seals is not declared") })
  |> should.be_true
}

// ── runtime(子の node)────────────────────────────────────────────────────────

pub fn owner_test() {
  all_ok("owner")
}

pub fn aad_test() {
  all_ok("aad")
}

pub fn allow_test() {
  all_ok("allow")
}

pub fn stage_test() {
  all_ok("stage")
}

pub fn previous_test() {
  all_ok("previous")
}

pub fn lambda_test() {
  all_ok("lambda")
}

pub fn fixed_test() {
  all_ok("fixed")
}

pub fn kek_test() {
  all_ok("kek")
}

pub fn canonical_test() {
  all_ok("canonical")
}

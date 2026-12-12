//// yumemi-016-c9(0.16.0 の便 C9)── アプリの間の読みの入口(`systems`・`SystemCall`、B10)と `AppSystem` を Lambda の署名付きの
//// HTTP に、consumer の業務の失敗を done に。生成の形と第 69 条をここで、署名・両方の殻・呼ぶ側・Queue・sweep・cron の道は
//// `yumemi_016_c9_check.mjs`(子の node)で見る。宣言しない fixture の生成物が基点と 1 字も変わらないことは便の results
//// (`build/c9-golden-diff.txt`)。

import gleam/list
import gleam/string
import gleeunit/should
import simplifile
import yumemi/gen as yumemi_gen
import yumemi/gen/stop

const fixture = "gen/fixtures/lambda_target"

@external(javascript, "./yumemi_s1_test_ffi.mjs", "copy_app")
fn copy_app(from: String) -> String

@external(javascript, "./yumemi_s1_test_ffi.mjs", "remove_app")
fn remove_app(dir: String) -> Nil

@external(javascript, "./yumemi_s1_test_ffi.mjs", "edit")
fn edit(dir: String, path: String, from: String, to: String) -> Bool

@external(javascript, "./yumemi_016_c9_test_ffi.mjs", "c9_check")
fn c9_check() -> String

/// 主体が入口そのもの(allow は System の句だけ)の読みの Service
const digest_service =
  "import yumemi/effect.{type Effect, Read}
import yumemi/step.{type Start, type Step}
import gen/allow/article as allow
import gen/root/article_digest.{type Actor, type Root, type Service, Service}
import gen/types/slug.{type Slug}
import gen/types/title.{type Title}

pub const effect: Effect = Read

pub type Args {
  Args(slug: Slug)
}

pub type Out {
  Out(title: Title, version: Int)
}

pub type Error

pub const service: Service(Args, Out, Error) = Service(
  allow: [allow.Clause(who: allow.System, at: allow.AnyPhase, owner: allow.NoOwner)],
  logic: logic,
)

pub fn logic(_by: Actor, it: Root, _args: Args) -> Step(Out, Error, Start) {
  step.done(Out(title: it.article.title, version: it.article.version))
}
"

/// lambda_target の写しに `article_digest` と `server.gleam` の足しを入れて生成した (file, notes)。`edits` は写しへの置き換え
fn generated(
  extra: String,
  edits: List(#(String, String, String)),
) -> #(List(#(String, String)), List(String)) {
  let dir = copy_app(fixture)
  let assert Ok(_) =
    simplifile.write(dir <> "/src/service/article_digest.gleam", digest_service)
  let assert Ok(_) =
    simplifile.create_directory_all(dir <> "/db/queries/article_digest")
  let assert Ok(sql) =
    simplifile.read(dir <> "/db/queries/article_title/root.sql")
  let assert Ok(_) =
    simplifile.write(dir <> "/db/queries/article_digest/root.sql", sql)
  let assert Ok(_) = simplifile.append(dir <> "/src/server.gleam", extra)
  list.each(edits, fn(item) {
    let #(path, old, new) = item
    edit(dir, path, old, new) |> should.be_true
  })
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

fn systems(rows: String) -> String {
  "\npub const systems: List(server.System) = [\n" <> rows <> "]\n"
}

fn system(name: String, methods: String) -> String {
  "  server.System(name: \"" <> name <> "\", methods: [" <> methods <> "]),\n"
}

fn method(name: String, service: String, fields: String) -> String {
  "server.SystemMethod(name: \""
  <> name
  <> "\", service: \""
  <> service
  <> "\", fields: ["
  <> fields
  <> "]),"
}

fn calls(system: String, method: String) -> String {
  "\npub const connectors: List(server.Connector) = [\n  server.Connector(name: \"crm\", ports: [server.SystemCall(name: \"remote\", system: \""
  <> system
  <> "\", method: \""
  <> method
  <> "\")]),\n]\n"
}

const good =
  "  server.System(name: \"crm_read\", methods: [server.SystemMethod(name: \"digest\", service: \"article_digest\", fields: [\"title\"])]),\n"

const c69 = "[exit 4 contradiction] server.gleam: (article 69) "

fn clause(notes: List(String)) -> List(String) {
  list.filter(notes, fn(line) { string.contains(line, "(article 69)") })
}

/// 署名・両方の殻・呼ぶ側・Queue・sweep・cron の道の計 80 件が全部 ok(r2 で 18 件、r3 で 4 件、C10 r2 で署名の host の 1 件を足した)。
pub fn system_and_consumer_paths_test() {
  let out = c9_check()
  string.split(out, "\n")
  |> list.filter(fn(line) { !string.starts_with(line, "ok ") })
  |> should.equal([])
  string.split(out, "\n") |> list.length |> should.equal(80)
}

/// 宣言した app:Workers の殻は入口ごとの `WorkerEntrypoint` と HTTP の口、Lambda の殻は B10 と `AppSystem` の HTTP の口、
/// connector は `system:<入口>/<口>`、`targets.json` に入口ごとの鍵と `<SYSTEM>_URL`・呼ぶ先の鍵(r2)。第 69 条は出ない。
pub fn declared_app_writes_both_mouths_test() {
  let #(files, notes) =
    generated(systems(good) <> calls("news_read", "digest"), [])
  clause(notes) |> should.equal([])
  list.any(notes, fn(line) { string.contains(line, "C9") }) |> should.be_false
  let shell = text_of(files, "src/gen/shell.mjs")
  string.contains(
    shell,
    "import { handlers, appSystem, durableObject, workersTarget, systemEntrypoint } from '../../yumemi/yumemi/server/worker.mjs';\n",
  )
  |> should.be_true
  string.contains(
    shell,
    "const systemTable={crm_read:{digest:{service:'article_digest',fields:['title']}}};\n",
  )
  |> should.be_true
  string.contains(
    shell,
    "export const CrmRead=systemEntrypoint(systems,'crm_read',['digest']);\n",
  )
  |> should.be_true
  string.contains(
    shell,
    "export const AppSystem=appSystem({database,observe,issueSession,revokeParty,resolveSession,run});\n",
  )
  |> should.be_true
  // Workers の殻も B10 と `AppSystem` の HTTP の口を答える(r2、ゲート 2 の P1-6)。`systems` は `handlers` より前に組む
  let http =
    "const system=systemHttp({prefixes:['/api','/api/admin'],systems:httpSystems({app:appMethods({database,observe,issueSession,revokeParty,resolveSession,run}),methods:systems,names:['crm_read']}),database,observe,run});\n"
  string.contains(
    shell,
    "const systems=systemMethods({table:systemTable,registry:systemRegistry,invoke:systemInvoke,step:systemStep,c:systemCodec,decode:systemDecode,apiEncode:systemEncode,failureStatus:systemFailureStatus,database,observe});\n"
      <> http
      <> "const worker=handlers({dispatch,database,observe,sweep,consume,health:health({build,target:'workers',prefixes:['/api','/api/admin']}),system});\n",
  )
  |> should.be_true
  let lambda = text_of(files, "src/gen/shell.lambda.mjs")
  string.contains(lambda, http) |> should.be_true
  list.all(
    [
      "'YUMEMI_APP_SYSTEM_KEY'", "'YUMEMI_APP_SYSTEM_KEY_PREVIOUS'",
      "'CRM_READ_SYSTEM_KEY'", "'CRM_READ_SYSTEM_KEY_PREVIOUS'",
      "'NEWS_READ_SYSTEM_KEY'",
    ],
    fn(name) { string.contains(lambda, name) },
  )
  |> should.be_true
  string.contains(lambda, "'YUMEMI_SYSTEM_KEY'") |> should.be_false
  string.contains(
    lambda,
    "const app=lambdaApp({dispatch,database,observe,sweep,consume,system,",
  )
  |> should.be_true
  text_of(files, "src/gen/connector/crm.gleam")
  |> string.contains("call(ctx, \"system:news_read/digest\", input)")
  |> should.be_true
  string.contains(
    text_of(files, "src/gen/runtime.mjs"),
    "import { systemCall } from '../../yumemi/yumemi/server/system.mjs';\n",
  )
  |> should.be_true
  let json = text_of(files, "src/gen/targets.json")
  string.contains(
    json,
    "\"name\": \"NEWS_READ_URL\",\n      \"kind\": \"vars\",\n      \"by\": \"app\"",
  )
  |> should.be_true
  // 鍵は入口ごとの名で、注を 1 行添える。1 つの名 `YUMEMI_SYSTEM_KEY` は無い
  list.all(
    [
      #("CRM_READ_SYSTEM_KEY", "app"),
      #("CRM_READ_SYSTEM_KEY_PREVIOUS", "app"),
      #("NEWS_READ_SYSTEM_KEY", "app"),
      #("YUMEMI_APP_SYSTEM_KEY", "framework"),
      #("YUMEMI_APP_SYSTEM_KEY_PREVIOUS", "framework"),
    ],
    fn(row) {
      string.contains(
        json,
        "\"name\": \""
          <> row.0
          <> "\",\n      \"kind\": \"secret\",\n      \"by\": \""
          <> row.1
          <> "\",",
      )
    },
  )
  |> should.be_true
  string.contains(json, "\"note\": \"入口ごとに別の値、呼ぶ側と呼ばれる側でその入口の値だけを揃える\"")
  |> should.be_true
  // r3(P2-4):AppSystem の鍵は app ごとに別の値
  string.contains(json, "\"note\": \"app ごとに別の値(IdP は呼ぶ app ごとに鍵を持つ)\"")
  |> should.be_true
  string.contains(json, "\"YUMEMI_SYSTEM_KEY") |> should.be_false
}

/// `Lambda` を宣言し入口の無い app(commit した lambda_target):両方の殻が `AppSystem` の HTTP の口だけを持つ(Workers の殻は
/// r2 から。`WorkerEntrypoint` の入口は無い)。
pub fn lambda_app_without_systems_answers_app_system_test() {
  let dir = copy_app(fixture)
  let assert Ok(#(made, _)) = yumemi_gen.generate(dir)
  remove_app(dir)
  let files = list.map(made, fn(file) { #(file.path, file.text) })
  let lambda = text_of(files, "src/gen/shell.lambda.mjs")
  string.contains(lambda, "methods:null,names:[]}),database,observe,run});\n")
  |> should.be_true
  string.contains(lambda, "systemMethods(") |> should.be_false
  let shell = text_of(files, "src/gen/shell.mjs")
  string.contains(
    shell,
    "systems:httpSystems({app:appMethods({database,observe,issueSession,revokeParty,resolveSession,run}),methods:null,names:[]}),database,observe,run});\n",
  )
  |> should.be_true
  string.contains(shell, "systemEntrypoint") |> should.be_false
  string.contains(shell, "systemMethods") |> should.be_false
  string.contains(text_of(files, "src/gen/runtime.mjs"), "systemCall")
  |> should.be_false
}

/// 第 69 条:名・口・Service・返す欄・SystemCall の形。
pub fn clause_69_stops_test() {
  let #(_, notes) =
    generated(
      systems(
        system("app", method("digest", "article_digest", "\"title\""))
        <> system("Crm", method("digest", "article_digest", "\"title\""))
        <> system("crm_read", method("digest", "article_digest", "\"title\""))
        <> system("crm_read", method("digest", "article_digest", "\"title\""))
        <> system("app_system", method("digest", "article_digest", "\"title\""))
        <> system("empty", "")
        <> system(
          "bad",
          method("twice", "article_digest", "\"title\"")
            <> method("twice", "article_digest", "\"title\"")
            <> method("ghost", "article_nothing", "\"title\"")
            <> method("writes", "article_create", "\"title\"")
            <> method("shared", "article_title", "\"title\"")
            <> method("field", "article_digest", "\"body\"")
            <> method("nofield", "article_digest", "")
            <> method("Upper", "article_digest", "\"title\", \"title\""),
        ),
      )
        <> calls("news_read", "Digest"),
      [],
    )
  let lines = clause(notes)
  let has = fn(text) {
    list.any(lines, fn(line) { line == c69 <> text }) |> should.be_true
  }
  has(
    "systems の app の名 app は AppSystem の HTTP の名(<prefix>/_yumemi/system/app/…)── 別の名に書き直す",
  )
  has("systems の Crm の名が [a-z][a-z0-9_]* でない")
  has("systems の入口 crm_read が 2 つ以上ある")
  has(
    "systems の app_system の class の名 AppSystem が shell の他の export と重なる ── 別の名に書き直す",
  )
  has("systems の empty に口が無い")
  has("systems の bad の口 twice が 2 つ以上ある")
  has("systems の bad の口 ghost の Service article_nothing が無い")
  has("systems の bad の口 writes の Service article_create が読みの Service でない")
  has(
    "systems の bad の口 shared の Service article_title の allow が System の句だけでない(主体は入口そのもの ── 入口に出す読みは System だけの Service に分ける)",
  )
  has("systems の bad の口 field の返す欄 body が Service article_digest の Out に無い")
  has("systems の bad の口 nofield に返す欄が無い")
  has("systems の bad の口 Upper の名が [a-z][a-z0-9_]* でない")
  has("systems の bad の口 Upper の返す欄 title が 2 つ以上ある")
  has(
    "connectors の crm の SystemCall(news_read, Digest) の system・method が [a-z][a-z0-9_]* でない",
  )
  // writes(article_create)は書きの Service で、allow も System だけでなく Out に title も無いので 3 行。計 16
  list.length(lines) |> should.equal(16)
}

fn ports(rows: List(#(String, String))) -> String {
  "\npub const connectors: List(server.Connector) = [\n  server.Connector(name: \"crm\", ports: ["
  <> string.join(
    list.index_map(rows, fn(row, i) {
      "server.SystemCall(name: \"remote_"
      <> string.inspect(i)
      <> "\", system: \""
      <> row.0
      <> "\", method: \""
      <> row.1
      <> "\")"
    }),
    ", ",
  )
  <> "]),\n]\n"
}

/// 第 69 条(r2):`SystemCall` の `app`、入口どうしの class の名の重なり、`WorkerEntrypoint` の予約の口の名、名から作る env・
/// binding の名が framework の名と重なる・入口と `SystemCall` の間で重なる(鍵を共有してしまう)。
pub fn clause_69_keys_and_names_test() {
  let #(_, notes) =
    generated(
      systems(
        good
        <> system("crm__read", method("digest", "article_digest", "\"title\""))
        <> system(
          "reserved",
          method("fetch", "article_digest", "\"title\"")
            <> method("then", "article_digest", "\"title\""),
        ),
      )
        <> ports([
        #("app", "session"),
        #("database", "digest"),
        #("outbox", "send"),
        #("yumemi_app", "session"),
        #("crm_read", "digest"),
        #("news", "digest"),
        #("news_url", "digest"),
      ]),
      [],
    )
  let lines = clause(notes)
  let has = fn(text) {
    list.any(lines, fn(line) { line == c69 <> text }) |> should.be_true
  }
  has(
    "systems の crm_read の class の名 CrmRead が shell の他の export と重なる ── 別の名に書き直す",
  )
  has(
    "systems の crm__read の class の名 CrmRead が shell の他の export と重なる ── 別の名に書き直す",
  )
  has("systems の reserved の口の名 fetch は WorkerEntrypoint の予約の名 ── 別の名に書き直す")
  has("systems の reserved の口の名 then は WorkerEntrypoint の予約の名 ── 別の名に書き直す")
  has(
    "connectors の crm の SystemCall(app, session) の system の app は AppSystem(別の app の session の発行の口)── 読みの入口だけを呼べる",
  )
  has(
    "SystemCall の database の名から作る DATABASE_URL が framework の env・binding の名と重なる ── 別の名に書き直す",
  )
  has(
    "SystemCall の outbox の名から作る OUTBOX が framework の env・binding の名と重なる ── 別の名に書き直す",
  )
  has(
    "SystemCall の yumemi_app の名から作る YUMEMI_APP が framework の env・binding の名と重なる ── 別の名に書き直す",
  )
  has(
    "SystemCall の yumemi_app の名から作る YUMEMI_APP_SYSTEM_KEY が framework の env・binding の名と重なる ── 別の名に書き直す",
  )
  has(
    "env・binding の名 CRM_READ_SYSTEM_KEY を systems の crm_read と SystemCall の crm_read の両方が作る ── どちらかの名を書き直す",
  )
  has(
    "env・binding の名 NEWS_URL を SystemCall の news と SystemCall の news_url の両方が作る ── どちらかの名を書き直す",
  )
  // yumemi_app は YUMEMI_APP・YUMEMI_APP_URL・YUMEMI_APP_SYSTEM_KEY の 3 行。計 12
  list.length(lines) |> should.equal(12)
}

/// 第 69 条(r3):`SystemCall` の口の名も `WorkerEntrypoint` の予約の名で止め、名から作る env・binding の名を app の他の宣言が
/// 読む名(blobs の store の R2 の binding ほか)とも突き合わせる。
pub fn clause_69_declared_names_test() {
  let #(_, notes) =
    generated(
      ports([#("files", "get"), #("news", "fetch")])
        <> "\npub const blobs: server.Blobs = server.Blobs(store: \"FILES\", record_party: False, orphan_hours: 1, reclaim: False, access: [])\n",
      [],
    )
  let lines = clause(notes)
  let has = fn(text) {
    list.any(lines, fn(line) { line == c69 <> text }) |> should.be_true
  }
  has(
    "SystemCall の files の名から作る FILES が blobs の store の env・binding の名と重なる ── どちらかの名を書き直す",
  )
  has(
    "connectors の crm の SystemCall(news, fetch) の method fetch は WorkerEntrypoint の予約の名(呼ばれる側が宣言できない)── 別の名に書き直す",
  )
  list.length(lines) |> should.equal(2)
}

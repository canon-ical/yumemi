//// yumemi-016-d0(0.16.0 の便 D0)── back の語(指し先と B1〜B15)の宣言の型を `yumemi/server` に先に置き、
//// reader が `gen/model` の写しへ読む。生成がまだ入っていない語を宣言したアプリは exit 1 で、語と便の名を名指しする。
//// 宣言の無い App の生成物が 0.15.0 と 1 字も違わないことは、便の results が fixture の全生成物で比べた。

import glance
import gleam/list
import gleam/option.{None, Some}
import gleam/string
import gleeunit/should
import simplifile
import yumemi/gen/model
import yumemi/gen/reader
import yumemi/gen/reader/cms
import yumemi/gen/reader/server as server_reader
import yumemi/gen/source
import yumemi/gen/stop

const fixture = "gen/fixtures/notes"

const decl = "test/yumemi_016_d0_decl.gleam"

fn unit(path: String, text: String) -> source.Unit {
  let assert Ok(module) = glance.module(text)
  source.Unit(path: path, text: text, module: module)
}

/// notes の fixture の server を `text` に替える。
fn with_server(text: String) -> List(source.Unit) {
  let assert Ok(units) = source.load(fixture)
  list.append(list.filter(units, fn(item) { item.path != "server" }), [
    unit("server", text),
  ])
}

fn server_of(units: List(source.Unit)) -> model.Server {
  let assert Ok(app) = reader.read(units)
  app.server
}

fn pending(units: List(source.Unit)) -> List(String) {
  let assert Ok(app) = reader.read(units)
  server_reader.pending_notes(app) |> list.map(stop.line)
}

fn line(word: String, flight: String) -> String {
  "[exit 1 cannot write yet] server.gleam: "
  <> word
  <> ": the generator cannot write it yet; it comes in 0.16.0 flight "
  <> flight
}

// ── 全部の語を 1 つの宣言で ──────────────────────────────────────────────────

/// 型検査を通った宣言(`yumemi_016_d0_decl`)の字を reader が読み、model の写しに全部入る。
pub fn declaration_reads_into_model_test() {
  let assert Ok(text) = simplifile.read(decl)
  let server = server_of(with_server(text))
  server.targets
  |> should.equal(
    Some([
      model.WorkersTarget,
      model.LambdaTarget(faces: [
        model.FaceEntry(face: "www", module: "worker/entry"),
      ]),
    ]),
  )
  list.map(server.reads, fn(read) { read.query }) |> should.equal(["by_tag"])
  server.generated_reads
  |> should.equal([
    model.Read(
      service: "note_list",
      query: "recent",
      args: [],
      returns: "List(note.Note)",
      imports: ["entity/note"],
    ),
  ])
  server.verbs
  |> should.equal([
    model.ManualVerb(
      service: "note_edit",
      name: "touch",
      query: "touch",
      args: [#("id", "String"), #("at", "yumemi.At")],
      lock: True,
      checks: ["note_exists"],
    ),
  ])
  server.wakes |> should.equal([model.Wake(service: "note_edit", query: "due")])
  server.quotas
  |> should.equal([
    model.Quota(
      name: "search",
      services: ["note_list"],
      party: 500,
      browser: 100,
      zone: "Asia/Tokyo",
    ),
  ])
  server.before |> should.equal(["early"])
  server.challenge
  |> should.equal(
    Some(model.Challenge(
      field: "cf_token",
      secret: "TURNSTILE_SECRET",
      provider: "CHALLENGE_PROVIDER",
    )),
  )
  server.systems
  |> should.equal([
    model.System(name: "crm", methods: [
      model.SystemMethod(name: "note", service: "note_read", fields: [
        "id",
        "title",
      ]),
    ]),
  ])
  server.connectors
  |> should.equal([
    model.Connector(name: "crm", ports: [
      model.FetchPort(name: "lookup", module: "crm", js: "lookup", arity: 1),
      model.SystemPort(name: "note", system: "crm", method: "note"),
    ]),
  ])
  server.blobs
  |> should.equal(
    Some(
      model.Blobs(
        store: "MEDIA",
        record_party: True,
        orphan_hours: 24,
        reclaim: False,
        access: [
          model.BlobAccess(kind: "note", service: "note_read", fields: [
            "images",
          ]),
        ],
      ),
    ),
  )
  server.seals
  |> should.equal([
    model.Seal(
      name: "chat",
      kek: "KEK_A",
      previous: Some("KEK_A_PREV"),
      dek: model.PerOwner(entity: "note"),
    ),
    model.Seal(
      name: "memo",
      kek: "KEK_B",
      previous: None,
      dek: model.PerOwner(entity: "note"),
    ),
  ])
  server.failures
  |> should.equal([
    model.StatusFailure(code: "quota_exceeded", status: 429),
    model.ConstraintFailure(name: "note_title_key", code: "title_taken"),
  ])
  server.cron
  |> should.equal([
    model.Cron(schedule: "0 16 * * *", jobs: [
      model.HookedJob(service: "note_edit", hook: "early"),
      model.WindowedJob(service: "note_edit", windows: [
        model.PreviousDay(arg: "day", zone: "Asia/Tokyo"),
        model.PreviousMonth(arg: "month", zone: "Asia/Tokyo"),
        model.MonthsBefore(arg: "purge", months: 13, zone: "Asia/Tokyo"),
        model.HoursBefore(arg: "before", hours: 24),
        model.ScheduledAt(arg: "now"),
      ]),
      model.RekeyJob(seal: "chat"),
    ]),
  ])
  server.intake
  |> should.equal([
    model.EmptyIsNone(service: "note_create"),
    model.Idempotent(service: "note_create", enabled: False),
    model.Origins(entry: "api", env: "API_ORIGINS"),
  ])
  let assert Some(browser) = server.browser
  browser.declarations
  |> should.equal([
    model.Declaration(
      kind: "adult",
      claim: "a",
      max_age_days: 30,
      consent: None,
    ),
    model.Declaration(
      kind: "terms",
      claim: "t",
      max_age_days: 30,
      consent: Some("terms_v1"),
    ),
  ])
}

/// 全部の語を宣言した App は、語ごとに 1 行の exit 1。語の順は design.v0 の便の順。
pub fn declaration_stops_every_word_test() {
  let assert Ok(text) = simplifile.read(decl)
  let units = with_server(text)
  pending(units)
  |> should.equal([])
  // reader.notes が返す行に入り、停止コードは 1(他に止まりが無い)
  let assert Ok(app) = reader.read(units)
  let notes = server_reader.notes(app)
  // 便 B2b で verbs の lock・checks の行が、便 B9 で ConsentDeclaration の行が、便 B1a で reads の Read の行が、便 B8 で challenge の行が、便 C9 で systems・SystemCall の 2 行が、便 B6 で quotas の行が、便 B11a で blobs の行が、便 B7 で before の行が、便 B12a で seals の行が、便 B5 で wakes の行が、便 B14 で Windowed の行が、便 C8 で FaceEntry の行が、便 B12b で Rekey の行が消え、14 → 0
  list.length(notes) |> should.equal(0)
  stop.worst(notes) |> should.equal(0)
}

// ── 語を 1 つずつ ────────────────────────────────────────────────────────────

/// 新しい const を 1 つだけ持つ server。どれも model に写り、その語の 1 行だけで止まる。
pub fn each_word_alone_test() {
  [
    // 便 C2 で `targets` の読みが生き、`[Workers]` は止まらない。`Lambda` も便 C4b で殻が入り、止まらない
    #("pub const targets: List(server.Target) = [server.Workers]", []),
    #("pub const targets: List(server.Target) = [server.Lambda(faces: [])]", []),
    #(
      "pub const reads: List(server.ManualRead) = [server.Read(service: \"note_list\", query: \"recent\", args: [], returns: \"List(note.Note)\", imports: [])]",
      // 便 B1a で Entity の returns の生成が入り、止まらない(Entity でない returns の B1b の待ちの行と第 68 条は生成器の notes)
      [],
    ),
    #(
      "pub const verbs: List(server.ManualVerb) = [server.ManualVerb(service: \"note_edit\", name: \"touch\", query: \"touch\", args: [], lock: False, checks: [])]",
      // 便 B2a で生成が入り、lock・checks の無い ManualVerb は止まらない(口の宣言の止めは第 63 条、生成器の notes)
      [],
    ),
    #(
      "pub const wakes: List(server.Wake) = [server.Wake(service: \"note_edit\", query: \"due\")]",
      // 便 B5 で毎分の式の EachDue が入り、止まらない(Service・SQL の照合は第 79・80 条、生成器の notes)
      [],
    ),
    #(
      "pub const quotas: List(server.Quota) = [server.Quota(name: \"q\", services: [], party: 1, browser: 0, zone: \"UTC\")]",
      // 便 B6 で回数の天井が入り、止まらない(services の空は第 71 条、生成器の notes)
      [],
    ),
    #(
      "pub const before: List(server.Before) = [server.Before(hook: \"early\")]",
      // 便 B7 で前段が入り、止まらない(hooks・★ の file の照合は第 74・75 条、生成器の notes)
      [],
    ),
    #(
      "pub const challenge: server.Challenge = server.Challenge(field: \"t\", secret: \"S\", provider: \"P\")",
      // 便 B8 で人の確かめが入り、止まらない
      [],
    ),
    #(
      "pub const browser: server.BrowserCookie = server.BrowserCookie(cookie: \"b\", key_binding: \"K\", max_age_days: 30, declarations: [server.ConsentDeclaration(kind: \"adult\", claim: \"a\", max_age_days: 30, consent: \"adult\")])",
      // 便 B9 で読みと焼き直しが入り、止まらない
      [],
    ),
    // 便 C9 で生成が入り、systems・SystemCall は止まらない(宣言の止めは第 69 条、生成器の notes)
    #(
      "pub const systems: List(server.System) = [server.System(name: \"crm\", methods: [])]",
      [],
    ),
    #(
      "pub const connectors: List(server.Connector) = [server.Connector(name: \"crm\", ports: [server.SystemCall(name: \"n\", system: \"crm\", method: \"n\")])]",
      [],
    ),
    #(
      "pub const blobs: server.Blobs = server.Blobs(store: \"MEDIA\", record_party: False, orphan_hours: 1, reclaim: False, access: [])",
      // 便 B11a で置き場と認可が入り、止まらない(宣言の止めは第 73 条、生成器の notes)
      [],
    ),
    #(
      "pub const seals: List(server.Seal) = [server.Seal(name: \"chat\", kek: \"K\", previous: None, dek: server.PerOwner(entity: \"note\"))]",
      // 便 B12a で持ち主ごとの鍵が入り、止まらない(宣言の止めは第 76・77 条、生成器の notes)
      [],
    ),
    #(
      "pub const cron: List(server.Cron) = [server.Cron(schedule: \"* * * * *\", jobs: [server.Rekey(seal: \"chat\")])]",
      // 便 B12b で鍵の替えが入り、止まらない(seals との照合は第 84 条、生成器の notes)
      [],
    ),
    #(
      "pub const failures: List(server.Failure) = [server.Status(code: \"x\", status: 409)]",
      [],
    ),
    #(
      "pub const cron: List(server.Cron) = [server.Cron(schedule: \"0 16 * * *\", jobs: [server.Windowed(service: \"note_edit\", windows: [server.ScheduledAt(arg: \"now\")])])]",
      // 便 B14 で窓の生成が入り、止まらない
      [],
    ),
    #(
      "pub const intake: List(server.Intake) = [server.EmptyIsNone(service: \"note_create\")]",
      [],
    ),
    #(
      "pub const intake: List(server.Intake) = [server.Origins(entry: \"api\", env: \"O\")]",
      [],
    ),
  ]
  |> list.each(fn(row) {
    let #(constant, expected) = row
    let text =
      "import gleam/option.{None}\nimport yumemi/server\n\npub const hooks: List(server.Hook) = [server.Hook(name: \"early\", module: \"hooks\")]\n"
      <> constant
      <> "\n"
    #(constant, pending(with_server(text)))
    |> should.equal(#(constant, expected))
  })
}

/// 0.15.0 の宣言だけの App(fixture の server のまま)は 0.16.0 の語の行を 1 つも出さず、写しは空。
pub fn without_new_words_nothing_stops_test() {
  let assert Ok(units) = source.load(fixture)
  pending(units) |> should.equal([])
  let server = server_of(units)
  #(
    server.targets,
    server.generated_reads,
    server.verbs,
    server.wakes,
    server.quotas,
    server.before,
    server.challenge,
    server.systems,
    server.blobs,
    server.seals,
    server.failures,
    server.intake,
  )
  |> should.equal(#(None, [], [], [], [], [], None, [], None, [], [], []))
}

/// 0.15.0 の `Declaration` は `consent: None` で止まらない。
pub fn plain_declaration_is_not_pending_test() {
  let text =
    "import yumemi/server\n\npub const browser: server.BrowserCookie = server.BrowserCookie(cookie: \"b\", key_binding: \"K\", max_age_days: 30, declarations: [server.Declaration(kind: \"adult\", claim: \"a\", max_age_days: 30)])\n"
  let units = with_server(text)
  pending(units) |> should.equal([])
  let assert Some(browser) = server_of(units).browser
  browser.declarations
  |> should.equal([
    model.Declaration(
      kind: "adult",
      claim: "a",
      max_age_days: 30,
      consent: None,
    ),
  ])
}

/// 読めない形は今の const と同じく reader の Error(exit 4)で名指しする。
pub fn unreadable_new_word_is_named_test() {
  reader.read(with_server(
    "import yumemi/server\n\npub const targets: List(server.Target) = [server.Fargate]\n",
  ))
  |> should.equal(
    Error(reader.Unsupported(
      "server",
      "targets: an item that is not Workers / Lambda",
    )),
  )
  reader.read(with_server(
    "import yumemi/server\n\npub const cron: List(server.Cron) = [server.Cron(schedule: \"* * * * *\", jobs: [server.Windowed(service: \"note_edit\", windows: [server.Yesterday(arg: \"d\")])])]\n",
  ))
  |> should.equal(
    Error(reader.Unsupported(
      "server",
      "cron: a window that is not PreviousDay / PreviousMonth / MonthsBefore / HoursBefore / ScheduledAt",
    )),
  )
}

// ── 要件の Challenged(B8)───────────────────────────────────────────────────

/// Service の `requires` の `Challenged(action)` は、便 B8 で生成が入った。業者の宣言 `challenge` が無ければ exit 4(第 70 条)。
pub fn challenged_requirement_needs_a_challenge_test() {
  let assert Ok(units) = source.load(fixture)
  let units =
    list.map(units, fn(item) {
      case item.path {
        "service/note_create" ->
          unit(
            item.path,
            "import yumemi/require\n"
              <> item.text
              <> "\npub const requires = [require.Challenged(action: \"signup\")]\n",
          )
        _ -> item
      }
    })
  let assert Ok(app) = reader.read(units)
  cms.notes(app, units)
  |> list.map(stop.line)
  |> list.filter(fn(text) { string.contains(text, "Challenged") })
  |> should.equal([
    "[exit 4 contradiction] service.note_create requires Challenged: no provider is declared (article 70) — write pub const challenge: server.Challenge in src/server.gleam",
  ])
}

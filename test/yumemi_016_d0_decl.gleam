//// yumemi-016-d0 の test の題材 ── 0.16.0 の宣言の型を全部使う `src/server.gleam` の写し。この module は
//// `gleam test` で型検査され(型の欄が宣言として書けること)、`yumemi_016_d0_test` が同じ file の字を reader に読ませる。
//// 0.15.0 の構成子(`Declaration`・`ManualRead`・`Hooked`・`Fetch`)も並べ、0.15.0 のまま書ける形を一緒に見る。

import gleam/option.{None, Some}
import yumemi/server

pub const targets: List(server.Target) = [
  server.Workers,
  server.Lambda(faces: [server.FaceEntry(face: "www", module: "worker/entry")]),
]

pub const reads: List(server.ManualRead) = [
  server.ManualRead(
    service: "note_list",
    query: "by_tag",
    args: [#("tag", "String")],
    returns: "List(note.Note)",
    imports: ["entity/note"],
    hook: "decode_notes",
  ),
  server.Read(
    service: "note_list",
    query: "recent",
    args: [],
    returns: "List(note.Note)",
    imports: ["entity/note"],
  ),
]

pub const verbs: List(server.ManualVerb) = [
  server.ManualVerb(
    service: "note_edit",
    name: "touch",
    query: "touch",
    args: [#("id", "String"), #("at", "yumemi.At")],
    lock: True,
    checks: ["note_exists"],
  ),
]

pub const wakes: List(server.Wake) = [
  server.Wake(service: "note_edit", query: "due"),
]

pub const quotas: List(server.Quota) = [
  server.Quota(
    name: "search",
    services: ["note_list"],
    party: 500,
    browser: 100,
    zone: "Asia/Tokyo",
  ),
]

pub const before: List(server.Before) = [server.Before(hook: "early")]

pub const challenge: server.Challenge =
  server.Challenge(
    field: "cf_token",
    secret: "TURNSTILE_SECRET",
    provider: "CHALLENGE_PROVIDER",
  )

pub const systems: List(server.System) = [
  server.System(
    name: "crm",
    methods: [
      server.SystemMethod(
        name: "note",
        service: "note_read",
        fields: [
          "id",
          "title",
        ],
      ),
    ],
  ),
]

pub const connectors: List(server.Connector) = [
  server.Connector(
    name: "crm",
    ports: [
      server.Fetch(name: "lookup", module: "crm", js: "lookup", arity: 1),
      server.SystemCall(name: "note", system: "crm", method: "note"),
    ],
  ),
]

pub const blobs: server.Blobs =
  server.Blobs(
    store: "MEDIA",
    record_party: True,
    orphan_hours: 24,
    reclaim: False,
    access: [
      server.BlobAccess(kind: "note", service: "note_read", fields: ["images"]),
    ],
  )

pub const seals: List(server.Seal) = [
  server.Seal(
    name: "chat",
    kek: "KEK_A",
    previous: Some("KEK_A_PREV"),
    dek: server.PerOwner(entity: "note"),
  ),
  server.Seal(
    name: "memo",
    kek: "KEK_B",
    previous: None,
    dek: server.PerOwner(entity: "note"),
  ),
]

pub const failures: List(server.Failure) = [
  server.Status(code: "quota_exceeded", status: 429),
  server.Constraint(name: "note_title_key", code: "title_taken"),
]

pub const cron: List(server.Cron) = [
  server.Cron(
    schedule: "0 16 * * *",
    jobs: [
      server.Hooked(service: "note_edit", hook: "early"),
      server.Windowed(
        service: "note_edit",
        windows: [
          server.PreviousDay(arg: "day", zone: "Asia/Tokyo"),
          server.PreviousMonth(arg: "month", zone: "Asia/Tokyo"),
          server.MonthsBefore(arg: "purge", months: 13, zone: "Asia/Tokyo"),
          server.HoursBefore(arg: "before", hours: 24),
          server.ScheduledAt(arg: "now"),
        ],
      ),
      server.Rekey(seal: "chat"),
    ],
  ),
]

pub const intake: List(server.Intake) = [
  server.EmptyIsNone(service: "note_create"),
  server.Idempotent(service: "note_create", enabled: False),
  server.Origins(entry: "api", env: "API_ORIGINS"),
]

pub const hooks: List(server.Hook) = [
  server.Hook(name: "early", module: "hooks"),
  server.Hook(name: "decode_notes", module: "hooks"),
]

pub const browser: server.BrowserCookie =
  server.BrowserCookie(
    cookie: "b",
    key_binding: "BROWSER_KEY",
    max_age_days: 365,
    declarations: [
      server.Declaration(kind: "adult", claim: "a", max_age_days: 30),
      server.ConsentDeclaration(
        kind: "terms",
        claim: "t",
        max_age_days: 30,
        consent: "terms_v1",
      ),
    ],
  )

pub const consents: List(String) = ["terms_v1"]

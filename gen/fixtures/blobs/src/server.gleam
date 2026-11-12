// ★ src/server.gleam ── back の宣言(yumemi/server)。Service でない HTTP の口と、導出規則を上書きする口。
// blobs(yumemi-016-b11a):lambda_target(article の back に指し先 [Workers, Lambda] と cron の式 2 つ)に、媒体の置き場と認可
// `blobs` と、媒体の key を返す読みの Service `article_media` を足した app(面は持たない)。
import gleam/option.{None}
import yumemi/server.{
  Anyone, Attached, Get, Hook, ImageVariant, Media, Party, Post, ReadSession,
  ScaleDown,
}

// 指し先(0.16.0)。Lambda の殻 shell.lambda.mjs と deploy の表 targets.json が出る
pub const targets: List(server.Target) = [
  server.Workers,
  server.Lambda(faces: []),
]

// cron の式は Workers の 5 欄。Lambda には EventBridge Scheduler の cron(…) に写る(第 59 条)
pub const cron: List(server.Cron) = [
  server.Cron(schedule: "0 16 * * *", jobs: [
    server.Hooked(service: "article_list", hook: "list_args"),
  ]),
  server.Cron(schedule: "*/15 * * * MON-FRI", jobs: [
    server.Hooked(service: "article_list", hook: "list_args"),
  ]),
]

pub const attached: List(server.Attached) = [
  Attached(
    name: "fixture_browser",
    method: Get,
    path: "/fixture/browser",
    who: Anyone,
  ),
  Attached(
    name: "fixture_sync",
    method: Post,
    path: "/fixture/sync",
    who: Party,
  ),
  Attached(name: "blob_copy", method: Post, path: "/api/blobs", who: Party),
  Attached(
    name: "fixture_session",
    method: Get,
    path: "/fixture/session",
    who: Anyone,
  ),
]

// 機関を framework が持つ口の役。面の門(`gen/gate.mjs`)は `ReadSession` の口で session を読む
pub const attached_roles: List(server.AttachedRole) = [
  ReadSession(attached: "fixture_session"),
]

// attached の口の実装(★ の hooks.mjs、生成の http_runtime.mjs が名で引く)
pub const hooks: List(server.Hook) = [
  Hook(name: "attached_fixture_browser", module: "hooks"),
  Hook(name: "attached_fixture_sync", module: "hooks"),
  Hook(name: "attached_blob_copy", module: "hooks"),
  Hook(name: "list_args", module: "hooks"),
]

// 画像の variant(0.12 段 C)── 頁の色の地の画像の URL は生成物 gen/media の theme_background で組む
pub const media: server.Media = Media(
  path: "/media",
  theme_background: "w1600",
  variants: [
    ImageVariant(name: "w1600", width: 1600, height: None, fit: ScaleDown),
  ],
)

// 媒体の置き場と認可(0.16.0 B11a)。置き場は env `MEDIA`(Workers は R2 の binding、Lambda は S3 の bucket の名)
pub const blobs: server.Blobs = server.Blobs(
  store: "MEDIA",
  record_party: True,
  orphan_hours: 24,
  reclaim: True,
  access: [
    server.BlobAccess(kind: "article", service: "article_media", fields: [
      "images",
    ]),
  ],
)

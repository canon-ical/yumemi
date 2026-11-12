// ★ src/server.gleam ── back の宣言(yumemi/server)。
// both_targets(yumemi-016-i1):同じ生成物を Workers と Lambda の両方に立てる app。指し先 [Workers, Lambda]・面 public・読みと書きの
// Service・行ごとの起床 `wakes`・媒体の置き場 `blobs`・入口の前段 `before`・縁 `edge` を持ち、`test/yumemi_016_i1_check.mjs` が
// Workers(workerd)と Lambda(偽の Function URL・Scheduler の event)に同じ要求の並びを流して応答を突き合わせる。
// ★ の JS は Workers の部品に触れない。
import gleam/option.{None, Some}
import yumemi/server.{Hook, ImageVariant, Media, ScaleDown}

// 指し先(0.16.0)。Lambda の殻 shell.lambda.mjs と deploy の表 targets.json が出る
pub const targets: List(server.Target) = [
  server.Workers,
  server.Lambda(faces: []),
]

pub const hooks: List(server.Hook) = [
  Hook(name: "refuse_blocked", module: "front"),
]

// 入口の前段(B7)。`/api/blocked` を dispatch の前に 403 で閉じる(★ src/front.mjs)
pub const before: List(server.Before) = [server.Before(hook: "refuse_blocked")]

// 行ごとの起床(B5)。毎分の式で `note_wake/due` の行を System として回す
pub const wakes: List(server.Wake) = [
  server.Wake(service: "note_wake", query: "due"),
]

pub const media: server.Media = Media(
  path: "/media",
  theme_background: "w800",
  variants: [
    ImageVariant(name: "w800", width: 800, height: None, fit: ScaleDown),
  ],
)

// 媒体の置き場と認可(B11a)。置き場は env `MEDIA`(Workers は R2 の binding、Lambda は S3 の bucket の名)
pub const blobs: server.Blobs = server.Blobs(
  store: "MEDIA",
  record_party: False,
  orphan_hours: 24,
  reclaim: False,
  access: [
    server.BlobAccess(kind: "note", service: "note_media", fields: ["images"]),
  ],
)

// 縁(B11c)。Lambda は変換と縁のキャッシュを落とし、health の `dropped` に出す。purge の設定(EDGE_ZONE ほか)を置かない
// 指し先は縁に置かない
pub const edge: server.Edge = server.Edge(
  images: Some("IMAGES"),
  cache: Some(server.EdgeCache(env: "EDGE", seconds: 60)),
)

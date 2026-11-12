// ★ src/server.gleam ── back の宣言(yumemi/server)。
// quota(yumemi-016-b6):notes に回数の天井を足した app。読みの note_list・note_read を 1 つの天井 `search` で、session の
// party ごとに 1 日 3 回、browser の印ごとに 1 日 2 回(暦日は Asia/Tokyo の 0 時で区切る)。書きの note_create は天井 `post`
// で party ごとに 1 日 1 回、browser の印には使わせない(0)。指し先は [Workers, Lambda](Lambda の limit も数えの表を使う)
import yumemi/server

pub const targets: List(server.Target) = [
  server.Workers,
  server.Lambda(faces: []),
]

pub const quotas: List(server.Quota) = [
  server.Quota(
    name: "search",
    services: ["note_list", "note_read"],
    party: 3,
    browser: 2,
    zone: "Asia/Tokyo",
  ),
  server.Quota(
    name: "post",
    services: ["note_create"],
    party: 1,
    browser: 0,
    zone: "Asia/Tokyo",
  ),
]

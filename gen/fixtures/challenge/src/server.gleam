// ★ src/server.gleam ── back の宣言(yumemi/server)。
// challenge(yumemi-016-b8):notes に人の確かめを足した app。業者は env `CHALLENGE_PROVIDER` の値(`turnstile` /
// `recaptcha`)で選び、siteverify の鍵は秘密 `CHALLENGE_SECRET`。token は本文の欄 `challenge` で運ぶ。要件は note_create の
// `Challenged(action: "note_create")`。指し先は [Workers, Lambda](Lambda の env の表 targets.json に 2 つの名が載る)
import yumemi/server

pub const targets: List(server.Target) = [
  server.Workers,
  server.Lambda(faces: []),
]

pub const challenge: server.Challenge = server.Challenge(
  field: "challenge",
  secret: "CHALLENGE_SECRET",
  provider: "CHALLENGE_PROVIDER",
)

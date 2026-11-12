# BRIEF yumemi-016-b15b ── 冪等の外し・数える口の path・入口ごとの origin

便: yumemi-016-b15b(branch `impl/016-b15b`、作業木 `~/yumemism_repo/yumemi-016-b15b`、基点 `release/0.16.0` の `29641d3`)
起案: 鷹野[PDM]、2026-11-12

**真壁さんへ(Opus)。**止め線は経過 2 時間。commit は `git-as 真壁`。tag・push・publish・`gleam.toml` の version・CHANGELOG・README は触らない。**ゲート 2 は鷹野が起こす。真壁は柏木を起こさない。**

親ゴール: 入口の検査を、アプリが JS の手書きなしに宣言で持ち、runtime は指し先に依らず `Target` だけを読む。
- 障害: 冪等の記録を外したい Service に、アプリが入口の前段で塞ぎ(`secret_once`)を書いている
- 障害: runtime が env を直に読む所が残り、Target だけを渡す指し先(Lambda)で全要求が 404 になる
- 障害: 宣言しないアプリの入口の振る舞いが変わる

## 現在地

- 設計の正典:`~/canonical/tech/_drafts/yumemi-lambda/design.v0.md` の「B15 入力の形と入口の検査」(B15b の行)と「便の割り ── yumemi 0.16.0 の便」の B15b の行
- 消える JS の実物(読むだけ):`~/yumemism_repo/musearch/api/src/http_hooks.mjs` の 1〜168(`routeSkip`・`origin`・`early` ほか)、`~/canonical/tech/_drafts/yumemi-kit/back-sort.md` の B15
- D0 が宣言の型 `Idempotent(service, enabled)`・`Origins(entry, env)` を置いた。今は書くと exit 1(`src/yumemi/gen/reader/server.gleam:1332` の「B15b」)。この便で止めを外す
- B15a の結果:`briefs/results-yumemi-016-b15a.md`(live の GET の patch はここにある)

## どこまで

1. `Idempotent(service:, enabled: False)`:その Service の要求は冪等の記録を引かず書かない。宣言の無い Service は今のまま
2. 数える受け口の path の検査、`Origins(entry:, env:)` の入口ごとの origin。形は design と back-sort.md の B15 に合わせ、決めたことを results に書く
3. 4 便のまとめの見直し(`briefs/gate2-yumemi-016-wave1.md`)の P1-1:runtime が env を直に読む 4 か所を `t.vars` に替える ── `<ENTRY>_HOST`(`http.mjs:306`)、`COOKIE_DOMAIN`(`:76`・`:116`)、`ISOLATE_MARKER`(`:231`・`:238`・`:690`)、MCP の metadata(`mcp.mjs:38`)。env を渡さず Target だけを渡したとき、今は全要求が 404 になる。Target だけを渡す test で縛る
4. C1 のゲート 2 の P1-2・P1-3(`briefs/gate2-yumemi-016-c1.md`):
   - P1-2 MCP の Bearer の `grantHmac(s.env, ..)`(`http.mjs:878`)と `AppSystem` の `this.env` が env から `SECRET_HMAC` を読む。`t.secret` に替える
   - P1-3 `SECRET_HMAC` と browser の鍵に、live・冪等と同じ 32 字の最短長の検査を足す
5. B15a のゲート 2 の P1(`briefs/gate2-yumemi-016-b15a.md`):
   - P1-2 の裁定(鷹野、(a)):live の GET の送りで record の Args を JSON の 1 欄に載せる patch(`results-yumemi-016-b15a.md` の「live」)を、空の `List(record)` で `[]` を送る形に直して入れ、committed fixture の `client.mjs` を取り直す。取り直した fixture の差を results に挙げる
   - P1-1 record と見る型の判定を、back の判定と live の `record_type`(`front.gleam:1689` 付近)の 1 つの関数にまとめる
6. R0 のゲート 2 の P1-2(`briefs/gate2-yumemi-016-r0.md`):`unavailableLog`(`http.mjs:272`)が `unnamed_type` の message を出さない。`unnamed_type` を message を出してよい側に足す(message は class の名と欄の名だけで値を含まない)
7. 宣言しないアプリの生成物の差:`gen/fixtures/` の各 fixture を基点とこの便で生成し、差を全部 results に挙げる(5 の `client.mjs` の取り直しは除いて数える)
8. root の `gleam test`。合否は出力の `passed` / `failures` の字で見る。Hex API の失敗(rate limit)で落ちた件は、その module を単独で回し直して通ったことを書く

## しないこと

- `target/*.mjs`・`worker.mjs`・`back.gleam` の shell・`cron.mjs`(列 S、C4a が並んで走る)
- `runtime.mjs`・`codec.mjs`・`emit/codec.gleam`・`emit/runtime.gleam`(列 R、B3 が並んで走る)。`AppSystem` の直しで `worker.mjs` を触る要があれば、触らずに results に書く
- B13 の `Failure`。musearch のリポ(読むだけ)

## 失敗例

- `test/yumemi_live_check.mjs` の期限の check は 0.15.0 でも負荷の下で揺れる(基点で 4 回中 3 回落ちた)。この便の落ちと取り違えない
- 32 字の検査を足すと、test の fixture の短い鍵で落ちる所が出る。鍵を伸ばすのは test の側だけにし、検査を緩めない

## 返すもの

`briefs/results-yumemi-016-b15b.md`(1〜8 の充足、生成物の差の一覧、test の数、README に足す文の案、確かめていないこと)。commit は 1〜3 個。

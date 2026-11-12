# BRIEF yumemi-016-b8 ── 人の確かめ(`Challenged`・`Challenge`)、業務の失敗の P0001 も status の表を引く

便: yumemi-016-b8(branch `impl/016-b8`、作業木 `~/yumemism_repo/yumemi-016-b8`、基点 `release/0.16.0` の `35c1ac0`)
起案: 鷹野[PDM]、2026-11-12

**真壁さんへ(Opus)。**止め線は経過 2 時間。commit は `git-as 真壁`。tag・push・publish・`gleam.toml` の version・CHANGELOG・README は触らない。**ゲート 2 は鷹野が起こす。真壁は柏木を起こさない。**

親ゴール: 人の確かめ(bot 除け)を宣言で要件に持ち、Cloudflare が落ちている間も Lambda の側は別の業者で確かめを続けられる。★ の JS(musearch の `turnstile.mjs` 124 行)を書かずに済む。
- 障害: 確かめの業者が Cloudflare の Turnstile に決め打ちで、Cloudflare が落ちると Lambda の側でも書きが全部止まる
- 障害: token が Service や log に届く、別の用途の token を使い回せる、他の host で取った token が通る
- 障害: 業者が落ちた・鍵が壊れたときに開く側(通す側)に倒れる
- 障害: 宣言しないアプリの生成と入口の振る舞いが変わる

## 現在地

- 設計の正典:`~/canonical/tech/_drafts/yumemi-lambda/design.v0.md` の「B8 人の確かめ」と便の割りの B8 の行(先に読む)
- 型は D0 で置いてある:`server.gleam:386` の `Challenge(field:, secret:, provider:)`、要件は `yumemi/require` の `Challenged(action)`。待ちの行は `reader/server.gleam:1344`(`"B8"`)
- 置き換える先の実物(読むだけ):musearch `~/yumemism_repo/musearch`(branch staging)の `api/src/turnstile.mjs`(token は body の欄から外して shell に渡す、`action` で用途に縛る、hostname を見る、siteverify の不通・鍵の誤りは閉じる側で 503、試験用の site key の扱い)
- B2b のゲート 2 の P1-1(`briefs/gate2-yumemi-016-b2b.md`):`http.mjs:290-293` で P0001 の業務の失敗の status は `error.status ?? 422` だけで、B13 の `failures` の表を引かない

## どこまで

1. `Challenge(field:, secret:, provider:)`:`provider` は env の名で、その値が `turnstile` なら Cloudflare の siteverify、`recaptcha` なら Google の siteverify を runtime が叩く(値は指し先ごとに替えられる ── 第 62 条)。`secret` は秘密の名(`t.secret` で読む)。`field` は body の欄の名。待ちの行を外す
2. `Challenged(action)` の要件を持つ Service の要求で:body の `field` の token を外して Service に渡し(Args・log に token を残さない)、siteverify に送り、通らなければ 400 `invalid_argument`(field は `field`)。`action` が合わなければ 400。hostname は app の入口の host の集合に入るものだけ(業者の試験用の鍵の扱いは musearch の形に揃え、何をしたかを results に)
3. 閉じる側:siteverify の不通・timeout・読めない応え・鍵の誤りの code・秘密が無い・`provider` の値が知らない名は 503 と log の 1 行(値・token は出さない)
4. siteverify の送り先の host は、Workers と Lambda の両方で `t` の外への fetch。`targets.json` の env の表に `provider` の env の名(vars)と `secret`(secret)を足す
5. B2b の P1-1:`http.mjs` の `failure` で、P0001 の業務の失敗の status も `failureStatus`(B13 の表 → ★ `failure_status` → 422)で引く。`error.status` が先に付いていればそれを優先するかを決めて results に。test を 1 本(表に `ServiceStatus` を置いた確かめの落ちが表の status になる)
6. test:fixture に `Challenge` と `Challenged` を書いた app を 1 つ足し、両方の業者の偽の siteverify(通る・通らない・action 違い・hostname 違い・不通・鍵の誤り)、token が Service と log に届かないこと、`provider` の値の切り替え。宣言しない fixture の生成物と入口の振る舞いが基点と変わらないこと(golden の比べ)
7. root の `gleam test`。合否は出力の `passed` / `failures` の字で見る。Hex API の失敗(rate limit)で落ちた件は、その module を単独で回し直して通ったことを書く。`live_on_workerd_test` の期限の check は基点でも落ちる(C7 で直す)

## しないこと

- 面の widget(front、kit の窓と列 F の範囲)。musearch の `turnstile.mjs` を消すこと(追随便)
- 列 S の `back.gleam` の shell・`worker.mjs`・`target/*`・`cron.mjs`・`outbox.mjs`(C9 が並ぶ。`targets.json` の表の行は `gen/emit/lambda.gleam` の env の表だけを触り、C9 と同じ表に足すので、行の並べ替えをしない)。列 R の `runtime.mjs`(B1a が並ぶ)。列 F の `gen_ffi.mjs`(F1 が並ぶ)
- `server.gleam`・`reader/server.gleam` は C9・B1a も触る。自分の項の所だけを足し、並べ替え・書式の直し・他の項の注記の書き替えをしない。条の番号は第 68 条から(並ぶ便も番号を取るので、results に「merge の順で振り直す」と書けば足りる)

## 失敗例

- 生成の `.gleam` を直したら生成し直す。committed fixture の生成物を手で直さない

## 返すもの

`briefs/results-yumemi-016-b8.md`(1〜7 の充足、5 の決め、使った条の番号、生成物の差の一覧、test の数、README に足す文の案、確かめていないこと)。commit は 1〜3 個。

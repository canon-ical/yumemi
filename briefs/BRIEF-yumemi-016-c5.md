# BRIEF yumemi-016-c5 ── cron を 1 回だけ走らせる鍵(`framework/cron_lease`)と予定の時刻の `at`、outbox と cron の seed

便: yumemi-016-c5(branch `impl/016-c5`、作業木 `~/yumemism_repo/yumemi-016-c5`、基点 `release/0.16.0` の `0afa366`)
起案: 鷹野[PDM]、2026-11-12

**真壁さんへ(Opus)。**止め線は経過 2 時間。commit は `git-as 真壁`。tag・push・publish・`gleam.toml` の version・CHANGELOG・README は触らない。**ゲート 2 は鷹野が起こす。真壁は柏木を起こさない。**DDL を足すので results に `## DDL` の節を置く(当てるのは鷹野)。

親ゴール: Workers と Lambda の両方の cron が同じ式で毎回起きても、仕事は 1 回だけ走り、やり直しで id がずれない。待機の側も毎日起きて、古いまま眠らない。
- 障害: 両方の指し先が同じ起床で仕事を 2 回走らせる
- 障害: 2 つの指し先で `at` がずれ、鍵も B14 の窓も別の起床と読む
- 障害: Queue・cron のやり直しで seed が替わり、`new_<entity>()` の id が試行ごとにずれる(boundary の Service が id を RPC に載せる形で 2 つの行になる)
- 障害: 宣言しないアプリの生成と振る舞いが変わる

## 現在地

- 設計の正典:`~/canonical/tech/_drafts/yumemi-lambda/design.v0.md` の「契約の働き 4」と「便の割り」の C5 の行(先に読む)
- 契約の `scheduled({cron, at}, t)`:Workers は `controller.scheduledTime`、Lambda(C4b)は Scheduler の `at` を渡す。今の `cron.mjs` は `at` を `new Date()` で作る所がある(`cron.mjs:47`・`:56` の既定)
- 試行ごとの seed:`outbox.mjs:76`・`:85`、`cron.mjs:25`・`:41` の `crypto.randomUUID()`。B3 のゲート 2 の P1-1(`briefs/gate2-yumemi-016-b3.md`)
- framework の DDL の出し方の手本:`gen/emit/idempotency.gleam`(`db/framework/idempotency.sql` を ▲ として吐く)
- 生成の `shell.mjs` の scheduled と C4b の `shell.lambda.mjs`・`lambdaApp`(`target/lambda.mjs`)

## どこまで

1. `framework/cron_lease`:`Lambda` を宣言した app にだけ DDL(`db/framework/cron_lease.sql`、`(cron text, at timestamptz, primary key (cron, at))` と古い行の掃除に使う索引)と SQL の既定(`framework/cron_lease_take`:`INSERT … ON CONFLICT DO NOTHING RETURNING 1`、`framework/cron_lease_sweep`)を出す。起床の頭で取れなければ、その起床の仕事を全部飛ばし、log を 1 行(`{"yumemi":"cron.skipped","cron","at"}`)。宣言しない app には出さず、振る舞いも今のまま
2. 掃除:古い鍵の行(例えば 7 日より前)を、今ある framework の掃除(`purgeIdempotency` と同じ起床)で消す。何日にしたかと理由を results に
3. `at` は予定の時刻:`scheduled` が受けた `at` を、cron の仕事の `state.at`・`rollupPageviews`・`purgeIdempotency` まで通し、`new Date()` の既定は契約の外から呼ぶ道だけに残す。Workers の生成の `shell.mjs` が `controller.scheduledTime` を渡しているかを確かめ、渡していなければ渡す(**宣言しない app の `shell.mjs` が変わるなら、差を全部 results に挙げる** ── C4a で cron の app は既に 3 か所変わっている)
4. seed(B3 の P1-1):outbox の 2 か所は `row.id` から、cron の 2 か所は `(cron, at, 仕事の名)` から、決まった seed を導く(同じ入力なら同じ seed、試行が替わっても同じ)。導き方(hash の形)を results に。冪等のやり直しで `new_<entity>()` の id が同じになる test
5. test:両方の指し先の殻(偽の Workers の controller と、C4b の偽の Scheduler の event)で同じ `(cron, at)` を 2 回起こし、仕事が 1 回だけ走ること。鍵の取りが DB の失敗で落ちたときの扱い(走らせない側に倒すか、走らせるか ── 決めて理由を results に)。掃除。seed の安定。宣言しない fixture の生成物が基点と 1 字も変わらないこと(cron の app の `shell.mjs` の差があれば列挙)
6. root の `gleam test`。合否は出力の `passed` / `failures` の字で見る。Hex API の失敗(rate limit)で落ちた件は、その module を単独で回し直して通ったことを書く。`live_on_workerd_test` の期限の check は基点でも落ちる(C7 で直す)

## しないこと

- 列 R の `runtime.mjs`・`emit/runtime.gleam`・`emit/codec.gleam`・`emit/verb.gleam`(B2b が並ぶ)。列 H の `http.mjs`・`live.mjs`(B9 が並ぶ)
- `server.gleam`・`reader/server.gleam`・`model.gleam` の型(B2b・B9 が隣を触る。この便は型を足さない)
- AWS の実機。DDL を DB に当てること

## 失敗例

- 生成の `.gleam` を直したら生成し直す。committed fixture の生成物を手で直さない
- 宣言しない app の生成物の比べは fixture を全部(C4b は 29 fixture・703 file を `diff -r`)

## 返すもの

`briefs/results-yumemi-016-c5.md`(1〜6 の充足、`## DDL`、seed の導き方、鍵の取りが落ちたときの決め、生成物の差の一覧、test の数、README に足す文の案、確かめていないこと)。commit は 1〜3 個。

# BRIEF yumemi-016-b6 ── 回数の天井(`Quota`)と `framework/counter_take`、Lambda の `limit`

便: yumemi-016-b6(branch `impl/016-b6`、作業木 `~/yumemism_repo/yumemi-016-b6`、基点 `release/0.16.0` の `ce0221e`)
起案: 鷹野[PDM]、2026-11-12

**真壁さんへ(Opus)。**止め線は経過 2 時間。commit は `git-as 真壁`。tag・push・publish・`gleam.toml` の version・CHANGELOG・README は触らない。**ゲート 2 は鷹野が起こす。真壁は柏木を起こさない。**DDL を足すので results に `## DDL` の節を置く(当てるのは鷹野)。

親ゴール: 人ごと・暦日ごとの回数の天井と、1 分の流量の制限を、Workers でも Lambda でも同じ宣言で持てる。★ の JS と DO(musearch の `search_quota.mjs` 81 行・`search_quota_do.mjs` 54 行・DO `MusearchSearchQuotaDo`)を書かずに済む。
- 障害: 回数の天井が Workers の DO に閉じ、Lambda では数えられない
- 障害: Lambda の `limit` が今は全部通す(C4a の仮置き)ので、Lambda に切り替えると API key の流量の制限が効かない
- 障害: 暦日の区切りが UTC で、日本の利用者の 0 時とずれる
- 障害: 宣言しないアプリの生成と振る舞いが変わる

## 現在地

- 設計の正典:`~/canonical/tech/_drafts/yumemi-lambda/design.v0.md` の「B6 回数の天井」「契約の働き 8」と便の割りの B6 の行(先に読む)
- 型は D0 で置いてある:`server.gleam:367` の `Quota`。待ちの行は `reader/server.gleam` の `quotas(Quota)`(`"B6"`)
- `limit` の今:`http.mjs:121〜129`(Workers の Rate Limiting の binding を 3 つの名で探す)、Lambda は `target/lambda.mjs` の `limit` が全部通す
- 置き換える先の実物(読むだけ):musearch `~/yumemism_repo/musearch`(branch staging)の `api/src/search_quota.mjs`・`search_quota_do.mjs`
- framework の DDL の手本:`gen/emit/idempotency.gleam`、C5 の `gen/emit/cron_lease.gleam`

## どこまで

1. `framework/counter` の表(DDL、`db/framework/counter.sql`)と `framework/counter_take`(`INSERT … ON CONFLICT (name, key, window_start) DO UPDATE SET n = n + 1 RETURNING n`)。`quotas` を宣言した app と `Lambda` を宣言した app にだけ出す。古い窓の行の掃除を、今ある framework の掃除と同じ起床で(何日で消すかと理由を results に)
2. `Quota(name:, services:, party:, browser:, zone:)`:対象の Service の要求で、session の party があれば party の鍵で、無ければ browser の印の鍵で、`zone` の暦日の窓で数え、上限を超えたら 429 `quota_exceeded`。party も browser の印も無い要求の扱いを決めて results に。待ちの行を外す
3. 読みの Service にも数えの書きが 1 文乗る:読みの transaction の外で数えるか中で数えるかを決め、数えた後に Service が落ちたときに数えを戻すかを results に
4. Lambda の `limit`:`framework/counter_take` を 1 分の窓で使う形に替える(全部通すのをやめる)。Workers は今の binding のまま。Lambda で上限を超えた要求も 1 文書く違いは results の README の案に
5. 第 62 条(env の名):`zone` は IANA の名だけを受け、知らない名は exit 4(条の番号は第 71 条から。並ぶ便も番号を取るので、results に「merge の順で振り直す」と書けば足りる)
6. test:fixture に `Quota` を書いた app を 1 つ足し、party と browser の数え、暦日の区切り(`Asia/Tokyo` の 0 時の前後)、429、Lambda の `limit` の 1 分の窓、掃除。宣言しない fixture の生成物と入口の振る舞いが基点と変わらないこと(golden の比べ)
7. root の `gleam test`。合否は出力の `passed` / `failures` の字で見る。Hex API の失敗(rate limit)で落ちた件は、その module を単独で回し直して通ったことを書く

## しないこと

- musearch の `search_quota*.mjs` を消すこと(追随便)
- 列 R の `runtime.mjs`・`emit/runtime.gleam`・`emit/codec.gleam`・`emit/verb.gleam`(B1b が並ぶ)。列 F の `emit/gate.gleam`・`emit/front.gleam`(F2 が並ぶ)。`target/lambda.mjs` は 4 の `limit` の所だけ(C9 の r2 が merge 待ちで同じ file を触る)
- `server.gleam`・`reader/server.gleam` は B1b も触る。自分の項の所だけを足し、並べ替え・書式の直し・他の項の注記の書き替えをしない

## 失敗例

- 生成の `.gleam` を直したら生成し直す。committed fixture の生成物を手で直さない。fixture に test 用の symlink を置いたら外してから test を回す

## 返すもの

`briefs/results-yumemi-016-b6.md`(1〜7 の充足、`## DDL`、2・3 の決め、掃除の日数、使った条の番号、生成物の差の一覧、test の数、README に足す文の案、確かめていないこと)。commit は 1〜3 個。

# BRIEF yumemi-016-b13 ── 失敗の符号と status(`Failure`)、数える口の Service を route から外す、B15b の P1

便: yumemi-016-b13(branch `impl/016-b13`、作業木 `~/yumemism_repo/yumemi-016-b13`、基点 `release/0.16.0` の `323f230`)
起案: 鷹野[PDM]、2026-11-12

**真壁さんへ(Opus)。**止め線は経過 2 時間。commit は `git-as 真壁`。tag・push・publish・`gleam.toml` の version・CHANGELOG・README は触らない。**ゲート 2 は鷹野が起こす。真壁は柏木を起こさない。**

親ゴール: 業務の失敗の status と DB の制約の違反の写しを、★ の JS(musearch の `failureStatus` 120 行・`dbError`)を書かずに宣言で持てる。
- 障害: 符号ごとの status を ★ の hook が手で返し、Service が増えるたびに JS の分岐が伸びる
- 障害: 数える口の Service を直に叩く route が残り、受け口の検査(origin・bot・先読み)を迂回される
- 障害: 短い鍵や origin の外れで断ったとき、運用から理由が見えない
- 障害: 宣言しないアプリの生成と入口の振る舞いが変わる

## 現在地

- 設計の正典:`~/canonical/tech/_drafts/yumemi-lambda/design.v0.md` の「B13 失敗の符号と status」と「便の割り ── yumemi 0.16.0 の便」の B13 の行(先に読む)
- 型は D0 で置いてある:`src/yumemi/server.gleam:430` の `Failure`(`Status(code:, status:)`・`Constraint(name:, code:)`)。reader は `gen/reader/server.gleam:936` の `failure_of`、`:1323` の待ちの行(`"B13"`)で exit 1
- runtime の今:`http.mjs:258` の `failureStatus` は ★ の hook `failure_status` か 422、`:262` の `failure` が ★ の hook `failure` を呼ぶ。数える口の受け口は `http.mjs:349〜353`
- 手で書いている今の実物(読むだけ):musearch `~/yumemism_repo/musearch`(branch `staging`)の `api/src/http_hooks.mjs` の `failureStatus`(250〜369)、`dbError`(545〜)、`routeSkip`(142)

## どこまで

1. 符号の status:`Status(code:, status:)` を runtime の表に生成し、`failureStatus` が ★ の hook より前にこの表を引く(hook は残す。表に無ければ hook、無ければ 422)。status は 400〜599 だけを受け、外れは exit 4
2. **Service ごとの status(鷹野の裁定)**:musearch の `failureStatus` は Service ごとに同じ符号の status が違う(`not_found` が 404 の Service と 422 のままの Service がある)。`Failure` に `ServiceStatus(service:, code:, status:)` を足し、`ServiceStatus` が `Status` より先に効く。`service` が宣言に無ければ exit 4。musearch の 250〜369 の行を、`Status` で書ける行・`ServiceStatus` で書ける行・どちらでも書けない行に数で分け、results に表で出す(どちらでも書けない行は追随便 U-B13 で ★ に残る)
3. 制約の写し:`Constraint(name:, code:)` を runtime の表に生成し、DB の失敗の `constraint` がこの名なら符号 `code` の業務の失敗(status は 1・2 の表、無ければ 422)に写す。写しの置き場は `http.mjs` の `failure` の中(`runtime.mjs` は列 R の B2a が並んで走るので触らない)。musearch の `dbError` のうち `Constraint` で書ける行の数も 2 の表に足す
4. 同じ `code` の `Status` が 2 つ、同じ `#(service, code)` の `ServiceStatus` が 2 つ、同じ `name` の `Constraint` が 2 つは exit 4。条の番号は第 63 条から merge の順に振り、この便で使った番号を results に書く(B2a も並んで番号を取るので、results に「merge の順で振り直す」と書いておけば足りる)
5. `routeSkip` の置き換え(鷹野の裁定、宣言の語は足さない):門の `pageview` が指す Service は route の表から引かず、受け口(`<prefix>/_yumemi/pageviews`)だけが呼ぶ。route の宣言がその Service を名指していれば exit 4(musearch の `http_hooks.mjs:142` の `routeSkip` が消える形)
6. B15b のゲート 2 の P1(`briefs/gate2-yumemi-016-b15b.md`):
   - P1-1 短い browser の鍵で 503 になるとき、理由(`absent` か `short`)と鍵の名を書いた log を 1 行(値は出さない)
   - P1-3 `Origins` の比べを、scheme と host の小文字化と既定の port(`:443`・`:80`)の除去で揃える。外れたら 1 行の log(要求の origin と入口の名、値の秘密は無い)。API key の入口に `Origins` を書いたときの exit 4 に test を足す
   - P1-4 `unavailableLog` の `unnamed_type` の message の欄の名は、Gleam の値(codec が型を知る record)のときだけ出す。★ の素の object の key は出さない
7. test:fixture に `failures` を書いた app を 1 つ足し、1〜3 の写し(Service ごとが先に効くこと、hook より表が先なこと、表に無ければ前と同じ)、4・5 の止め、6 の 3 つ。宣言しない fixture の生成物と入口の振る舞いが基点と変わらないこと(golden の比べ)
8. root の `gleam test`。合否は出力の `passed` / `failures` の字で見る。Hex API の失敗(rate limit)で落ちた件は、その module を単独で回し直して通ったことを書く

## しないこと

- musearch の `http_hooks.mjs` を消すこと(追随便 U-B13・U-B15)
- 列 R の `runtime.mjs`・`emit/runtime.gleam`・`emit/codec.gleam`・`emit/verb.gleam`(B2a が並んで走る)。列 S の `back.gleam` の shell・`worker.mjs`・`target/*`・`cron.mjs`(C4b が並ぶ)。列 A の `gear.gleam`・`gear_ffi.mjs`・`kit.gleam`(G2 が並ぶ)
- `server.gleam`・`reader/server.gleam` は B2a も触る。自分の項の所だけを足し、並べ替え・書式の直し・他の項の注記の書き替えをしない。`ServiceStatus` は `Failure` の中に足す

## 失敗例

- `test/yumemi_live_check.mjs` の期限の check は 0.15.0 でも負荷の下で揺れる。この便の落ちと取り違えない
- 生成の `.gleam` を直したら生成し直す。committed fixture の生成物を手で直さない

## 返すもの

`briefs/results-yumemi-016-b13.md`(1〜8 の充足、使った条の番号、musearch の行の分けの表、生成物の差の一覧、test の数、README に足す文の案、確かめていないこと)。commit は 1〜3 個。

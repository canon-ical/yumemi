# BRIEF yumemi-016-b1a ── 手書きの読みの行の写し(`Read` の生成、Entity の写し)

便: yumemi-016-b1a(branch `impl/016-b1a`、作業木 `~/yumemism_repo/yumemi-016-b1a`、基点 `release/0.16.0` の `bab8c3a`)
起案: 鷹野[PDM]、2026-11-12

**真壁さんへ(Opus)。**止め線は経過 2 時間。commit は `git-as 真壁`。tag・push・publish・`gleam.toml` の version・CHANGELOG・README は触らない。**ゲート 2 は鷹野が起こす。真壁は柏木を起こさない。**

親ゴール: 手書きの SQL の読みの行を Gleam の値へ写す JS(musearch の `hooks.mjs` の `read_*` 522 行・`decode_*` 184 行と 11 の `*_hooks.mjs` 399 行)を、`returns` の型から生成器が書く。
- 障害: 行の写しを ★ が手で書き、欄の名や型の食い違いが実行時まで落ちない
- 障害: 写せない欄があるとき、黙って欠けた値を返す
- 障害: 宣言しないアプリの生成が変わる

## 現在地

- 設計の正典:`~/canonical/tech/_drafts/yumemi-lambda/design.v0.md` の「B1 手書きの読みの行の写し」と便の割りの B1a の行(先に読む)。B1b は `Read` の app の record の写し(この便は Entity まで、下の「どこまで」)
- 型は D0 で置いてある:`server.gleam:232` の `Read(service:, query:, args:, returns:, imports:)`(`ManualRead` と同じ `reads` に並ぶ)。待ちの行は `reader/server.gleam:1308`(`"B1a"`)
- `ManualRead` の生成(手本):`gen/emit/reads.gleam`。codec の Entity の decoder と `storage` の写像(`gen/emit/codec.gleam`)
- B2a・B2b の写しの表(`gen/emit/manual_verb.gleam`):値型・`Option`・`List`・`Key(<Entity>)` の扱いは揃える
- 置き換える先の実物(読むだけ):musearch `~/yumemism_repo/musearch`(branch staging)の `api/src/hooks.mjs` の `read_*`(1018〜1539)と `decode_*`(57〜240)

## どこまで

1. `Read` の `returns` が Entity(`List(e.E)`・`Option(e.E)`・`e.E`)のとき、codec の Entity の decoder と `storage` の写像で行を写す口を生成器が書く。待ちの行を外す(Entity 以外の `returns` は B1b の待ちの行にして exit 1 で名指す)
2. SQL の列と Entity の欄の突き合わせ:★ SQL の `SELECT` の列の名が分かるときは、Entity の欄と突き合わせ、欠けた欄・余った列を exit 4 で名指す。文言に `ManualRead` に戻す 1 行の書き替えを出す。列の名が字から分からない SQL(`SELECT *`・式)の扱いを決めて results に
3. 条の番号は第 68 条から(並ぶ便も番号を取るので、results に「merge の順で振り直す」と書けば足りる)
4. musearch の数え:`hooks.mjs` の `read_*` のうち、Entity を返す読みで B1a の宣言に移せる数と、B1b(app の record)に残る数を、script で数えて results に
5. test:fixture に `Read` を書いた app を 1 つ足し、3 つの形の `returns`、欄の突き合わせの止め、宣言しない fixture の生成物が基点と 1 字も変わらないこと(golden の比べ)。生成した app を build して偽の DB の行で読みが通ること
6. root の `gleam test`。合否は出力の `passed` / `failures` の字で見る。Hex API の失敗(rate limit)で落ちた件は、その module を単独で回し直して通ったことを書く

## しないこと

- app の record の写し(B1b)。musearch の `hooks.mjs` を消すこと(追随便)
- 列 S の `back.gleam` の shell・`worker.mjs`・`target/*`・`cron.mjs`・`outbox.mjs`(C9 が並ぶ)。列 H の `http.mjs`・`live.mjs`(B9 r2 が並ぶ)。列 F の `gen_ffi.mjs`(F1 が並ぶ)
- `runtime.mjs` は C9 が `reject` の 1 か所を触るので、要るなら読みの振り分けの所だけ
- `server.gleam`・`reader/server.gleam` は C9 も触る。自分の項の所だけを足し、並べ替え・書式の直し・他の項の注記の書き替えをしない

## 失敗例

- 生成の `.gleam` を直したら生成し直す。committed fixture の生成物を手で直さない

## 返すもの

`briefs/results-yumemi-016-b1a.md`(1〜6 の充足、`SELECT *` の決め、4 の数、使った条の番号、生成物の差の一覧、test の数、README に足す文の案、確かめていないこと)。commit は 1〜3 個。

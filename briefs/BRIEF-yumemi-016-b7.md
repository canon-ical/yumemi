# BRIEF yumemi-016-b7 ── 入口の前段 `Before` と、shell の外の export を生成器が指し先ごとに書く

便: yumemi-016-b7(branch `impl/016-b7`、作業木 `~/yumemism_repo/yumemi-016-b7`、基点 `release/0.16.0` の `b52ac07`)
起案: 鷹野[PDM]、2026-11-13

**真壁さんへ(Opus)。**止め線は経過 2 時間。commit は `git-as 真壁`。tag・push・publish・`gleam.toml` の version・CHANGELOG・README は触らない。**ゲート 2 は鷹野が起こす。真壁は柏木を起こさない。**

親ゴール: yumemi で書いたアプリの利用者が、同じ生成物を Workers と Lambda の両方に立てられる(この便は、入口の前段と shell の export を手書きの JS から宣言へ移す)。
- 障害: 入口の前段(musearch の `api/src/worker_entry.mjs`、61 行)が Workers の export の形で手書きされ、Lambda の殻には写らない
- 障害: `AppSystem`・B10 の入口・gear の Workers の module の DO を、利用者が shell の外で手で export し直している
- 障害: 宣言しないアプリの生成物と振る舞いが変わる

## 現在地

- 設計の正典:`~/canonical/tech/_drafts/yumemi-lambda/design.v0.md` の「B7 入口の前段と shell の外の export」の節、便の割りの B7 の行、「契約の働き 1」「契約の働き 7」(先に読む)
- 宣言の型 `Before` は D0 で `server.gleam` に置いてあり、reader は今「生成器の不足:0.16.0 の便 B7 で入る」で exit 1 にしている
- 殻:`src/yumemi/gen/emit/back.gleam`(shell)・`emit/lambda.gleam`、runtime の `src/yumemi/server/worker.mjs`・`target/workers.mjs`・`target/lambda.mjs`・`system.mjs`(C9・C10 の `AppSystem` と B10 の入口)
- musearch の手書きの前段の現物:`~/yumemism_repo/musearch/api/src/worker_entry.mjs`(読むだけ、触らない)
- 列 S の便。同じ列の後続(B5・B14・C8・G3)は B7 の merge を待つ。列 R の B12a、列 H の B11b が並んで走る

## どこまで

1. `pub const before: List(server.Before)` を読んで model に入れ、dispatch の前に宣言の順で ★ の関数 `(request, x) => Promise<Request|Response>` を呼ぶ。Response を返せばそこで閉じ、Request を返せば次へ。`x` は `after`・`secret`・`vars` だけ。Workers と Lambda の両方の入口(HTTP の道)で同じに効く
2. shell の export(`AppSystem`・B10 の入口・gear の Workers の module の DO)を生成器が指し先ごとに書く。Lambda の殻に Workers だけの export(DO)が出ない
3. ★ の関数の名が ★ の module に無いときは生成で止める(条を足すなら第 74・75 条を使う。B12a は 76・77、B11b は 78・79)
4. test:前段が Response で閉じる・Request を替えて次へ渡す・順序、Lambda の殻でも同じに効く、宣言しない fixture の golden の差 0
5. musearch の `worker_entry.mjs` の働きがこの宣言で全部書けるかを results に 1 行ずつ(書けない働きがあれば名指し)

## しないこと

- 列 H の `http.mjs`・`live.mjs`(B11b が並ぶ)、列 R の `runtime.mjs`・`emit/runtime.gleam`・`emit/codec.gleam`・`emit/verb.gleam`(B12a が並ぶ)。要るなら 1 か所までで results に書く
- `server.gleam`・`reader/server.gleam`・`model.gleam` は `Before` の所だけ
- musearch のリポ

## 検収の形(役員 人見 2026-11-13)

- **test はこの便が触った所と足した所だけ。**root の `gleam test` の全体は流さない(全体はデリバリーの時に鷹野が 1 回)。module の単独の回しは `node build/parent/run-module.mjs <module>`(gleeunit と同じ手順、`gleam build --target javascript` の後)。作業木に `node_modules` が無ければ先に `npm ci`
- **test の合否を秒の閾値や時刻の待ちに掛けない。**性質(順序・回数・状態)で縛る
- 宣言しない fixture の生成物が基点と 1 字も変わらないことは golden の比べで見る
- 生成の `.gleam` を直したら生成し直す。committed fixture の生成物を手で直さない

## 返すもの

`briefs/results-yumemi-016-<便>.md`:どこまでの各項の充足、使った条の番号、生成物の差の一覧、走らせた test の module と数、README に足す文の案、確かめていないこと(DDL を足したなら `## DDL`)。commit は 1〜3 個。

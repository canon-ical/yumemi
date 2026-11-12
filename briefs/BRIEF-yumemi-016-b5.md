# BRIEF yumemi-016-b5 ── 行ごとの時刻の起床 `Wake` と毎分の式

便: yumemi-016-b5(branch `impl/016-b5`、作業木 `~/yumemism_repo/yumemi-016-b5`、基点 `release/0.16.0` の `3ac7497`)
起案: 鷹野[PDM]、2026-11-13

**真壁さんへ(Opus)。**止め線は経過 2 時間。commit は `git-as 真壁`。tag・push・publish・`gleam.toml` の version・CHANGELOG・README は触らない。**ゲート 2 は鷹野が起こす。真壁は柏木を起こさない。**DDL を足すなら results に `## DDL`(当てるのは鷹野)。

親ゴール: yumemi で書いたアプリの利用者が、同じ生成物を Workers と Lambda の両方に立てられる(この便は、行ごとの時刻の起床を DO の alarm から Postgres の行と毎分の cron へ移す)。
- 障害: 予約公開のような「行ごとの時刻に起きる」仕事が DO の alarm(musearch の `MusearchReleaseDo`・`release_do.mjs`)にあり、Lambda で起きない
- 障害: Workers と Lambda の両方で起きて、同じ行の仕事が 2 回走る
- 障害: 宣言しないアプリの生成物と振る舞いが変わる

## 現在地

- 設計の正典:`~/canonical/tech/_drafts/yumemi-lambda/design.v0.md` の「B5 行ごとの時刻の起床」の節、便の割りの B5 の行、「契約の働き 4」(先に読む)
- 宣言の型 `Wake` は D0 で `server.gleam` にある。reader は今 B5 の語を exit 1 で止めている
- cron の鍵 `framework/cron_lease` と予定の時刻 `at` は C5 で入っている(`src/yumemi/server/cron.mjs`、`gen/emit/cron_lease.gleam`)。`EachDue` は既存の語
- 入口の前段 `Before` は B7 で入った(`server/before.mjs`、`gen/emit/before.gleam`)
- 列 S の便。後続の B14 は B5 の merge を待つ。並んで走るのは列 H・列 R の便

## どこまで

1. `pub const wakes: List(server.Wake)` を読み、生成器が FW の決め打ちの式 `* * * * *` で `EachDue` を回す。正本は Postgres の行と時刻、粒度は 1 分
2. Workers は Cron Triggers の式を 1 つ、Lambda は Scheduler の `cron(* * * * ? *)` を 1 つ足す(`targets.json`)。既に同じ式があれば重ねない
3. 両方の指し先で起きても、同じ起床は 1 回だけ走る(C5 の鍵)
4. 条を足すなら第 80・81 条を使う
5. test:`Wake` の宣言から毎分の式と `EachDue` が出る、両方の殻で同じ、同じ予定の時刻の 2 回目の起床が仕事を走らせない、宣言しない fixture の golden の差 0
6. musearch の `release_do.mjs`・`hooks.mjs` の `call_release_*`・`http_hooks.mjs` の `reconcileRelease`・16:00 の拾い直しの `EachDue` 2 行がこの宣言で書けるかを results に 1 行ずつ

## しないこと

- `Windowed` は B14。列 H の `http.mjs`・`live.mjs`、列 R の `runtime.mjs`・`emit/runtime.gleam`・`emit/codec.gleam`・`emit/verb.gleam` は要るなら 1 か所までで results に書く
- `server.gleam`・`reader/server.gleam`・`model.gleam` は `Wake` の所だけ

## 検収の形(役員 人見 2026-11-13)

- **test はこの便が触った所と足した所だけ。**root の `gleam test` の全体は流さない(全体はデリバリーの時に鷹野が 1 回)。module の単独の回しは `node build/parent/run-module.mjs <module>`(gleeunit と同じ手順、`gleam build --target javascript` の後)。作業木に `node_modules` が無ければ先に `npm ci`
- **test の合否を秒の閾値や時刻の待ちに掛けない。**性質(順序・回数・状態)で縛る
- 宣言しない fixture の生成物が基点と 1 字も変わらないことは golden の比べで見る
- 生成の `.gleam` を直したら生成し直す。committed fixture の生成物を手で直さない

## 返すもの

`briefs/results-yumemi-016-<便>.md`:どこまでの各項の充足、使った条の番号、生成物の差の一覧、走らせた test の module と数、README に足す文の案、確かめていないこと(DDL を足したなら `## DDL`)。commit は 1〜3 個。

# BRIEF yumemi-016-b14 ── cron の Args の窓 `Windowed`

便: yumemi-016-b14(branch `impl/016-b14`、作業木 `~/yumemism_repo/yumemi-016-b14`、基点 `release/0.16.0` の `9be879a`)
起案: 鷹野[PDM]、2026-11-13

**真壁さんへ(Opus)。**止め線は経過 1 時間 30 分。commit は `git-as 真壁`。tag・push・publish・`gleam.toml` の version・CHANGELOG・README は触らない。**ゲート 2 は鷹野が起こす。真壁は柏木を起こさない。**

親ゴール: yumemi で書いたアプリの利用者が、同じ生成物を Workers と Lambda の両方に立てられる(この便は、cron の仕事の「前日分」「前月分」の窓を手書きの JS から宣言へ移し、どちらの指し先でも同じ窓で走らせる)。
- 障害: 窓の計算が手書きの JS(musearch の `hooks.mjs` 1〜56)で、起きた時刻から組むので、遅れた起床・やり直しの起床で窓がずれる
- 障害: 宣言しないアプリの生成物と振る舞いが変わる

## 現在地

- 設計の正典:`~/canonical/tech/_drafts/yumemi-lambda/design.v0.md` の「B14 cron の Args の窓」の節と便の割りの B14 の行、「契約の働き 4」(先に読む)
- 宣言の型 `Windowed` は D0 で `server.gleam` にある。reader は今 B14 の語を exit 1 で止めている
- 予定の時刻 `at` は C5 で入っている(`src/yumemi/server/cron.mjs`)。毎分の `Wake` は B5 で入った
- 列 S の便。後続の C8 と列 R の B12b が B14 の merge を待つ

## どこまで

1. `Job` に `Windowed(service:, window:)`。`window` は `PreviousDay(zone)`・`PreviousMonth(zone)`・`MonthsBefore(n)`。runtime が契約の `at`(予定の時刻、起きた時刻ではない)から窓を計算して Args に入れる
2. zone は IANA の名。月末・閏年・夏時間のある zone の境で窓が正しい
3. 条を足すなら第 82・83 条を使う
4. test:3 つの窓の値(境の日付を含む)、遅れた起床でも予定の時刻の窓になる、両方の殻で同じ、宣言しない fixture の golden の差 0
5. musearch の `hooks.mjs` 1〜56 の働きがこの宣言で書けるかを results に 1 行ずつ

## しないこと

- 列 H の `http.mjs`・`live.mjs`、列 R の `runtime.mjs`・`emit/runtime.gleam`・`emit/codec.gleam`・`emit/verb.gleam` は要るなら 1 か所までで results に書く
- `server.gleam`・`reader/server.gleam`・`model.gleam` は `Windowed` の所だけ

## 検収の形(役員 人見 2026-11-13)

- **test はこの便が触った所と足した所だけ。**root の `gleam test` の全体は流さない(全体はデリバリーの時に鷹野が 1 回)。module の単独の回しは `node build/parent/run-module.mjs <module>`(gleeunit と同じ手順、`gleam build --target javascript` の後)。作業木に `node_modules` が無ければ先に `npm ci`
- **test の合否を秒の閾値や時刻の待ちに掛けない。**性質(順序・回数・状態)で縛る
- 宣言しない fixture の生成物が基点と 1 字も変わらないことは golden の比べで見る
- 生成の `.gleam` を直したら生成し直す。committed fixture の生成物を手で直さない

## 返すもの

`briefs/results-yumemi-016-<便>.md`:どこまでの各項の充足、使った条の番号、生成物の差の一覧、走らせた test の module と数、README に足す文の案、確かめていないこと(DDL を足したなら `## DDL`)。commit は 1〜3 個。

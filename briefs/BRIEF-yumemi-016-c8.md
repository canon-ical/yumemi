# BRIEF yumemi-016-c8 ── 面を Lambda の関数に入れる(host → 面、同じ process の `APP`、静的な file、`FaceEntry`)

便: yumemi-016-c8(branch `impl/016-c8`、作業木 `~/yumemism_repo/yumemi-016-c8`、基点 `release/0.16.0` の `1f3d9d1`)
起案: 鷹野[PDM]、2026-11-13

**真壁さんへ(Opus)。**止め線は経過 2 時間 30 分。commit は `git-as 真壁`。tag・push・publish・`gleam.toml` の version・CHANGELOG・README は触らない。**ゲート 2 は鷹野が起こす。真壁は柏木を起こさない。**

親ゴール: yumemi で書いたアプリの利用者が、同じ生成物を Workers と Lambda の両方に立てられる(この便は、app だけでなく面も Lambda の 1 つの関数で答えるようにする)。
- 障害: 面が Workers の service binding `APP` で app を呼び、Lambda では面が立たない
- 障害: 面と app を別の関数にして、頁 1 枚の要求が同時実行の枠(アカウントで 10)を 2 つ食う
- 障害: Lambda の関数が静的な file(`priv/static`)を返せない
- 障害: 面の入口が ★(musearch の `www/worker/entry.mjs`)のアプリが Lambda に載らない
- 障害: 宣言しないアプリの生成物と振る舞いが変わる

## 現在地

- 設計の正典:`~/canonical/tech/_drafts/yumemi-lambda/design.v0.md` の「契約の働き 7」「契約の働き 9〜11」の静的な file の行、「生成器の出力」の節(`FaceEntry` と第 58 条)、便の割りの C8 の行(先に読む)
- 殻:Lambda の殻は C4a・C4b(`src/yumemi/server/target/lambda.mjs`、`gen/emit/lambda.gleam`、`shell.lambda.mjs`、`targets.json`)。前段 `Before` は B7、`AppSystem` と B10 の入口の HTTP は C9・C10
- 面の生成物の app の呼び:`gen/emit/front.gleam` の `env.APP.fetch(..)`、`gate.gleam` の `readSession`。Workers は service binding のまま
- `FaceEntry` の宣言の型は D0 で `server.gleam` にある。reader は今「targets の FaceEntry」を C8 で exit 1 にしている
- 列 S の便。後続の G3 は C8 の merge を待つ。列 H の B11c、列 R の B12b が並んで走る

## どこまで

1. Lambda の殻に app と全部の面を入れる。host と path で振り分ける:`<prefix>` と `media.path` で始まる path は app、それ以外は host の入口の面(入口の宣言 `entry.entries` の `hosts`・`prefix` から生成器が引く)
2. 面の殻に渡す env に `APP: {fetch: request => app.fetch(request, t)}` を差し、同じ process の中で呼ぶ。面の生成物は変えない
3. 静的な file:面の `priv/static` を関数の束に入れ、生成器が書く表(path → content-type と hash)で引いて返す
4. `FaceEntry(face:, module:)`:面の入口の ★ の module を名指しできる。第 58 条(面が入口に無い exit 4、module の file が無い exit 3)
5. 条を足すなら第 84・85 条を使う
6. test:host と path の振り分け(app・面・静的な file・知らない host)、面から app の呼びが同じ process で答える、静的な file の content-type、`FaceEntry` の ★ の入口が包む、宣言しない fixture の golden の差 0

## しないこと

- 振り分けと wrangler の `routes` の突き合わせは I1。gear の module を殻へ配るのは G3
- 列 H の `http.mjs`・`live.mjs`、列 R の `runtime.mjs`・`emit/runtime.gleam`・`emit/codec.gleam`・`emit/verb.gleam` は要るなら 1 か所までで results に書く。`back.gleam` の cron の所は B12b が並ぶ
- `server.gleam`・`reader/server.gleam`・`model.gleam` は `FaceEntry` の所だけ

## 検収の形(役員 人見 2026-11-13)

- **test はこの便が触った所と足した所だけ。**root の `gleam test` の全体は流さない(全体はデリバリーの時に鷹野が 1 回)。module の単独の回しは `node build/parent/run-module.mjs <module>`(gleeunit と同じ手順、`gleam build --target javascript` の後)。作業木に `node_modules` が無ければ先に `npm ci`
- **test の合否を秒の閾値や時刻の待ちに掛けない。**性質(順序・回数・状態)で縛る
- 宣言しない fixture の生成物が基点と 1 字も変わらないことは golden の比べで見る
- 生成の `.gleam` を直したら生成し直す。committed fixture の生成物を手で直さない

## 返すもの

`briefs/results-yumemi-016-<便>.md`:どこまでの各項の充足、使った条の番号、生成物の差の一覧、走らせた test の module と数、README に足す文の案、確かめていないこと(DDL を足したなら `## DDL`)。commit は 1〜3 個。

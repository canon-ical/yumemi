# BRIEF yumemi-016-b11b ── 大きな上げ(multipart・presign)、外れた媒体の掃除、presign の PUT の記録

便: yumemi-016-b11b(branch `impl/016-b11b`、作業木 `~/yumemism_repo/yumemi-016-b11b`、基点 `release/0.16.0` の `b52ac07`)
起案: 鷹野[PDM]、2026-11-13

**真壁さんへ(Opus)。**止め線は経過 2 時間 30 分。commit は `git-as 真壁`。tag・push・publish・`gleam.toml` の version・CHANGELOG・README は触らない。**ゲート 2 は鷹野が起こす。真壁は柏木を起こさない。**DDL を足すなら results に `## DDL`(当てるのは鷹野)。

親ゴール: yumemi で書いたアプリの利用者が、同じ生成物を Workers と Lambda の両方に立てられる(この便は、Lambda の本文の上限で媒体の上げが止まらないようにする)。
- 障害: Lambda の本文の上限(字で約 6 MB、binary で約 4.5 MB)が blob の上限 20 MiB より小さく、Lambda の指し先で上げが 413 になる
- 障害: 行から外した媒体・消した行の媒体が置き場に残り続ける
- 障害: presign の PUT で、★ が渡した key に他人が上書きできる
- 障害: 宣言しないアプリの生成物と振る舞いが変わる

## 現在地

- 設計の正典:`~/canonical/tech/_drafts/yumemi-lambda/design.v0.md` の「B11 媒体の一生」の節(B11b の行)と便の割りの B11b の行(先に読む)。**Lambda の指し先では、blob の上げは大きさによらず全部 presign の直の上げにし、関数を通さない(鷹野の裁定)**
- B11a は release に入っている(`bf45b33`)。results `briefs/results-yumemi-016-b11a.md`、柏木の所見 `briefs/gate2-yumemi-016-b11a.md`(P1-1 の 3・P1-3 がこの便)・`gate2-yumemi-016-b11a-r2.md`
- 置き場の口:`src/yumemi/server/blobs.mjs`、S3 の口と presign は `src/yumemi/server/aws/`、生成は `gen/emit/blobs.gleam`。Workers は R2 の multipart
- musearch の分割上げの現物:`~/yumemism_repo/musearch/api/src/post_blob_hooks.mjs`(読むだけ)
- 列 H の便。後続は B11c → C7。列 S の B7、列 R の B12a が並んで走る

## どこまで

1. 大きな上げ:Workers は R2 の multipart、Lambda は S3 の multipart を presign した URL へ直に上げる(始め・部分の URL・終え・やめ)。Lambda の指し先の上げは大きさによらず presign の直の上げだけ
2. presign の PUT も key を FW が作って `framework.blob` に記録してから URL を返す(★ が渡した key への上書きを塞ぐ、B11a の P1-3)
3. 掃除:行から外した媒体・消した行の媒体を拾う。生成器が Entity の `Blob` の欄を知っているので、掃除で生きた参照を引く述語を生成する(musearch の `attachedSql` の働き、B11a の P1-1 の 3)
4. 条を足すなら第 78・79 条を使う(B7 は 74・75、B12a は 76・77)
5. test:multipart の始め〜終え・やめ(偽の S3 と R2)、presign の PUT の key が記録と一致し別の key では通らない、外れた媒体と消した行の媒体が掃除で消え生きた参照は残る、宣言しない fixture の golden の差 0

## しないこと

- 変換と縁のキャッシュは B11c
- 列 S の `back.gleam` の shell・`worker.mjs`・`target/*.mjs`(B7 が並ぶ)、列 R の `runtime.mjs`・`emit/runtime.gleam`・`emit/codec.gleam`・`emit/verb.gleam`(B12a が並ぶ)。要るなら 1 か所までで results に書く
- `server.gleam`・`reader/server.gleam`・`model.gleam` は `Blobs` の所だけ

## 検収の形(役員 人見 2026-11-13)

- **test はこの便が触った所と足した所だけ。**root の `gleam test` の全体は流さない(全体はデリバリーの時に鷹野が 1 回)。module の単独の回しは `node build/parent/run-module.mjs <module>`(gleeunit と同じ手順、`gleam build --target javascript` の後)。作業木に `node_modules` が無ければ先に `npm ci`
- **test の合否を秒の閾値や時刻の待ちに掛けない。**性質(順序・回数・状態)で縛る
- 宣言しない fixture の生成物が基点と 1 字も変わらないことは golden の比べで見る
- 生成の `.gleam` を直したら生成し直す。committed fixture の生成物を手で直さない

## 返すもの

`briefs/results-yumemi-016-<便>.md`:どこまでの各項の充足、使った条の番号、生成物の差の一覧、走らせた test の module と数、README に足す文の案、確かめていないこと(DDL を足したなら `## DDL`)。commit は 1〜3 個。

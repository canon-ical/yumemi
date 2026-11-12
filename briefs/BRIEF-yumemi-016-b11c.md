# BRIEF yumemi-016-b11c ── 媒体の変換と縁のキャッシュ(契約の `cache`)

便: yumemi-016-b11c(branch `impl/016-b11c`、作業木 `~/yumemism_repo/yumemi-016-b11c`、基点 `release/0.16.0` の `377eab6`)
起案: 鷹野[PDM]、2026-11-13

**真壁さんへ(Opus)。**止め線は経過 2 時間。commit は `git-as 真壁`。tag・push・publish・`gleam.toml` の version・CHANGELOG・README は触らない。**ゲート 2 は鷹野が起こす。真壁は柏木を起こさない。**

親ゴール: yumemi で書いたアプリの利用者が、同じ生成物を Workers と Lambda の両方に立てられる(この便は、媒体の変換と縁のキャッシュを契約に載せ、Lambda では見た目と速さだけを落として配る)。
- 障害: 変換(Workers の Images)と縁のキャッシュ(Cache API と purge)が Workers の部品を直に掴み、Lambda で媒体が配れない
- 障害: Lambda で認可やデータまで落ちる(落としてよいのは見た目と速さだけ、役員 人見 2026-11-12)
- 障害: 落としたことが利用者に見えない
- 障害: 宣言しないアプリの生成物と振る舞いが変わる

## 現在地

- 設計の正典:`~/canonical/tech/_drafts/yumemi-lambda/design.v0.md` の「B11 媒体の一生」の B11c の行、「契約の働き 9〜11」の縁のキャッシュの行、「決まったこと」の 2 つ目(先に読む)
- B11a(置き場と認可)・B11b(大きな上げ)は release に入っている。results・所見は `briefs/results-yumemi-016-b11a.md`・`b11b.md`、`briefs/gate2-yumemi-016-b11*.md`
- AWS の口(CloudFront の invalidation、SigV4)は C3 の `src/yumemi/server/aws/`
- musearch の現物(読むだけ):`~/yumemism_repo/musearch/api/src/media_cache.mjs`(259 行)・`screen/image_webp.mjs`(28 行)・`media_runtime.mjs` の配信の部分
- 列 H の便。後続の C7 は B11c の merge を待つ。列 S の B14・C8 が並び得る

## どこまで

1. `Media` の variant の変換:Workers は Images の binding、Lambda は `transform: null` で変換済みの variant だけを配る(変換しない)
2. 縁のキャッシュと purge を契約の `cache` に:Workers は Cache API と Cloudflare の purge、Lambda は CloudFront のキャッシュと `CreateInvalidation`(SigV4)
3. Lambda で落としたもの(変換・縁のキャッシュ)を health の本文と生成の警告の行に出す
4. 認可(B11a の Service の門)は両方の指し先で同じに効く。キャッシュが認可を飛ばして他人の媒体を返さない(公開でない媒体を縁に置かない)
5. 条を足すなら第 86・87 条を使う
6. test:変換の有無で配る variant、purge の口(偽の Cloudflare・偽の CloudFront)、公開でない媒体が縁に置かれない、health と警告の行、宣言しない fixture の golden の差 0

## しないこと

- 列 S の `back.gleam` の shell・`worker.mjs`・`target/*.mjs`(B14・C8 が並ぶ)、列 R の `runtime.mjs`・`emit/runtime.gleam`・`emit/codec.gleam`・`emit/verb.gleam` は要るなら 1 か所までで results に書く
- `server.gleam`・`reader/server.gleam`・`model.gleam` は B11 の語の所だけ

## 検収の形(役員 人見 2026-11-13)

- **test はこの便が触った所と足した所だけ。**root の `gleam test` の全体は流さない(全体はデリバリーの時に鷹野が 1 回)。module の単独の回しは `node build/parent/run-module.mjs <module>`(gleeunit と同じ手順、`gleam build --target javascript` の後)。作業木に `node_modules` が無ければ先に `npm ci`
- **test の合否を秒の閾値や時刻の待ちに掛けない。**性質(順序・回数・状態)で縛る
- 宣言しない fixture の生成物が基点と 1 字も変わらないことは golden の比べで見る
- 生成の `.gleam` を直したら生成し直す。committed fixture の生成物を手で直さない

## 返すもの

`briefs/results-yumemi-016-<便>.md`:どこまでの各項の充足、使った条の番号、生成物の差の一覧、走らせた test の module と数、README に足す文の案、確かめていないこと(DDL を足したなら `## DDL`)。commit は 1〜3 個。

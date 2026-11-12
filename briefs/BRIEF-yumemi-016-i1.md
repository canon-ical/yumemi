# BRIEF yumemi-016-i1 ── 両方の指し先の通し(同じ fixture のアプリを Workers と Lambda で同じ test に通す)

便: yumemi-016-i1(branch `impl/016-i1`、作業木 `~/yumemism_repo/yumemi-016-i1`、基点 `release/0.16.0` の `b7d91fa`)
起案: 鷹野[PDM]、2026-11-13

**真壁さんへ(Opus)。**止め線は経過 2 時間。commit は `git-as 真壁`。tag・push・publish・`gleam.toml` の version・CHANGELOG・README は触らない。**ゲート 2 は鷹野が起こす。真壁は柏木を起こさない。**

親ゴール: yumemi で書いたアプリの利用者が、望めば同じ生成物を Cloudflare Workers と AWS Lambda の両方に立てて冗長化できる(この便は、それが成り立つことを 1 つの fixture で外から確かめる、0.16.0 の受け入れの便)。
- 障害: 便ごとの test は通るのに、組み合わせると片方の指し先で答えが違う
- 障害: wrangler の `routes` と生成器の path の割りが食い違い、同じ URL が指し先で別の所へ行く
- 障害: 宣言しないアプリの生成物と振る舞いが変わる

## 現在地

- 設計の正典:`~/canonical/tech/_drafts/yumemi-lambda/design.v0.md` の便の割りの I1 の行、「契約の働き 1〜11」(先に読む)
- 0.16.0 の便は B4 を除いて release に入っている(C8 の面の振り分け、B5・B14 の cron、B7 の前段、B11 の媒体、B12 の封じ、C9・C10 のアプリの間の呼び)
- Workers の実機に近い検証は workerd(`node_modules` の workerd、既存の `test/*worker*` の手本)、Lambda は node の偽の event(C4a・C4b・C8 の check の手本)

## どこまで

1. fixture のアプリを 1 つ作る(既存の fixture を広げてよい):`targets` に Workers と Lambda の 2 つ、面 1 つ、読みと書きの Service、cron(`Wake`)、媒体(`Blobs`)、前段(`Before`)を持つ
2. 同じ test の並び(読み・書き・面の頁・静的な file・cron の起床・媒体の読み)を、Workers(workerd)と Lambda(偽の event)の両方で走らせ、応答の status と本文が一致することを確かめる。DB は test の Postgres か偽(両方で同じものを使う)
3. wrangler の `routes` と生成器の path の割り(C8 の `target/faces.mjs`)を突き合わせる test
4. 落とした働き(変換・縁のキャッシュ)は Lambda の health の本文に出て、それ以外の応答は一致する
5. test は秒の閾値に掛けない。workerd の起動待ちは ready の印で待つ

## しないこと

- 本物の AWS に資源を作らない
- 便の中身の直しはしない。食い違いを見つけたら results に名指しで書き(どの便のどの file)、直しは鷹野が決める

## 検収の形(役員 人見 2026-11-13)

- **test はこの便が触った所と足した所だけ。**root の `gleam test` の全体は流さない(全体はデリバリーの時に鷹野が 1 回)。module の単独の回しは `node build/parent/run-module.mjs <module>`(gleeunit と同じ手順、`gleam build --target javascript` の後)。作業木に `node_modules` が無ければ先に `npm ci`
- **test の合否を秒の閾値や時刻の待ちに掛けない。**性質(順序・回数・状態)で縛る
- 宣言しない fixture の生成物が基点と 1 字も変わらないことは golden の比べで見る
- 生成の `.gleam` を直したら生成し直す。committed fixture の生成物を手で直さない

## 返すもの

`briefs/results-yumemi-016-<便>.md`:どこまでの各項の充足、使った条の番号、生成物の差の一覧、走らせた test の module と数、README に足す文の案、確かめていないこと(DDL を足したなら `## DDL`)。commit は 1〜3 個。

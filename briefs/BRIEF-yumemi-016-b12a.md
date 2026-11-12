# BRIEF yumemi-016-b12a ── `Sealed` の持ち主ごとの鍵・AAD・開く口

便: yumemi-016-b12a(branch `impl/016-b12a`、作業木 `~/yumemism_repo/yumemi-016-b12a`、基点 `release/0.16.0` の `b52ac07`)
起案: 鷹野[PDM]、2026-11-13

**真壁さんへ(Opus)。**止め線は経過 2 時間。commit は `git-as 真壁`。tag・push・publish・`gleam.toml` の version・CHANGELOG・README は触らない。**ゲート 2 は鷹野が起こす。真壁は柏木を起こさない。**DDL を足すなら results に `## DDL`(当てるのは鷹野)。

親ゴール: yumemi で書いたアプリの利用者が、同じ生成物を Workers と Lambda の両方に立てられる(この便は、封じた値の鍵を契約の秘密で読み、どちらの指し先でも同じに開けるようにする)。
- 障害: 持ち主ごとの鍵(musearch の `api/src/muse_key.mjs`、275 行)が Workers の binding を直に読み、Lambda で Chat が開けない
- 障害: 読む権利の無い人に封じた値が開いて返る
- 障害: 暗号文の形が変わり、今ある Chat の暗号文が読めなくなる
- 障害: 宣言しないアプリの生成物と振る舞いが変わる

## 現在地

- 設計の正典:`~/canonical/tech/_drafts/yumemi-lambda/design.v0.md` の「B12 `Sealed` の持ち主ごとの鍵・鍵の替え・照合の値」の節(B12a の行)、便の割りの B12a の行、「契約の働き 5」(先に読む)
- 宣言の型 `Seal` は D0 で `server.gleam` にある。reader は今 B12 の語を exit 1 で止めている
- 秘密の契約:`src/yumemi/server/target.mjs` の `secret(name)`(Workers・Lambda の両方、C1・C4a)。暗号文の今の形:yumemi の `sealed_ffi.mjs:28`(`grep -rn sealed_ffi src`)
- 読みの allow:B1a〜B1c の `Read` と既存の read の Service の門
- 列 R の便。後続の B12b(鍵の替え・照合の値)は B14 の後。列 S の B7、列 H の B11b が並んで走る

## どこまで

1. `pub const seals: List(server.Seal)` を読む。`Seal(name:, kek:, previous:, dek: PerOwner(entity:))`。値は `sealed.for_owner(value)`、AAD は runtime が Entity の名と行の鍵から組む
2. 開く口は、その読みの Service の allow が通ったときだけ runtime が開く。Gleam に開く関数を出さない
3. KEK は契約の `secret(kek)` で読む(env・binding を直に読まない)。`previous` の鍵でも開ける
4. 暗号文の形は今の `sealed_ffi.mjs:28` のまま。今の形の暗号文を開く test を 1 本(固定の暗号文を fixture に置く)
5. 条を足すなら第 76・77 条を使う(B7 は 74・75、B11b は 78・79)
6. test:持ち主ごとに鍵が違う、AAD を替えた暗号文は開かない、allow が通らない読みでは開かずに返る、previous の鍵で開く、Lambda の偽の秘密でも同じ、宣言しない fixture の golden の差 0

## しないこと

- 鍵の替え(`Rekey`)と照合の値 `lookup` は B12b。cron の file(`cron.mjs`・`back.gleam` の cron)は触らない
- 列 S の `back.gleam` の shell・`worker.mjs`・`target/*.mjs`(B7 が並ぶ)、列 H の `http.mjs`・`live.mjs`(B11b が並ぶ)。要るなら 1 か所までで results に書く
- `server.gleam`・`reader/server.gleam`・`model.gleam` は `Seal` の所だけ

## 検収の形(役員 人見 2026-11-13)

- **test はこの便が触った所と足した所だけ。**root の `gleam test` の全体は流さない(全体はデリバリーの時に鷹野が 1 回)。module の単独の回しは `node build/parent/run-module.mjs <module>`(gleeunit と同じ手順、`gleam build --target javascript` の後)。作業木に `node_modules` が無ければ先に `npm ci`
- **test の合否を秒の閾値や時刻の待ちに掛けない。**性質(順序・回数・状態)で縛る
- 宣言しない fixture の生成物が基点と 1 字も変わらないことは golden の比べで見る
- 生成の `.gleam` を直したら生成し直す。committed fixture の生成物を手で直さない

## 返すもの

`briefs/results-yumemi-016-<便>.md`:どこまでの各項の充足、使った条の番号、生成物の差の一覧、走らせた test の module と数、README に足す文の案、確かめていないこと(DDL を足したなら `## DDL`)。commit は 1〜3 個。

# BRIEF yumemi-016-b12b ── 鍵の替え `Rekey` と照合の値 `lookup`

便: yumemi-016-b12b(branch `impl/016-b12b`、作業木 `~/yumemism_repo/yumemi-016-b12b`、基点 `release/0.16.0` の `1f3d9d1`)
起案: 鷹野[PDM]、2026-11-13

**真壁さんへ(Opus)。**止め線は経過 2 時間。commit は `git-as 真壁`。tag・push・publish・`gleam.toml` の version・CHANGELOG・README は触らない。**ゲート 2 は鷹野が起こす。真壁は柏木を起こさない。**DDL を足すなら results に `## DDL`(当てるのは鷹野)。

親ゴール: yumemi で書いたアプリの利用者が、同じ生成物を Workers と Lambda の両方に立てられる(この便は、封じの鍵の替えと照合の値を契約の秘密の上に作り、手書きの JS を消す)。
- 障害: 鍵の替え(musearch の `chat_rekey_hooks.mjs`)と照合の値(`muse_key.mjs` の HMAC)が手書きで Workers の binding を読み、Lambda で回らない
- 障害: 鍵の替えの途中で落ちて、今の鍵でも前の鍵でも開かない DEK が残る
- 障害: 宣言しないアプリの生成物と振る舞いが変わる

## 現在地

- 設計の正典:`~/canonical/tech/_drafts/yumemi-lambda/design.v0.md` の「B12」の節の B12b の行と便の割りの B12b の行(B12a の P1 の注記は直しを求めない ── 読むだけ)
- B12a は release に入っている:`seals`・`PerOwner`・`framework.<seal>_key`・`canonicalKey`(`src/yumemi/server/seal.mjs`、`gen/emit/seals.gleam`)。results・所見 `briefs/results-yumemi-016-b12a.md`・`briefs/gate2-yumemi-016-b12a.md`
- cron:C5 の鍵、B5 の `Wake`、B14 の `Windowed`(`src/yumemi/server/cron.mjs`、`back.gleam` の cron)
- `Rekey` と `lookup` の宣言の型は D0 で `server.gleam` にある。reader は「cron の Rekey」を B12b で exit 1 にしている
- 列 R の便(列 S の cron の file も触る ── B14 の merge の後に起こした)。列 S の C8 と列 H の B11c が並んで走る

## どこまで

1. cron の `Job` に `Rekey(seal:)`:前の鍵(`previous`)で包んだ DEK を今の鍵で包み直す。行ごとに冪等で、途中で落ちても次の起床が残りを拾い、どの時点でも全部の DEK がどちらかの鍵で開く
2. `secret` に照合の値 `lookup(value, label)`(HMAC、鍵は契約の `secret`)。label ごとに別の値
3. 条を足すなら第 88・89 条を使う
4. test:包み直しの前後で全部開く、途中で落ちた起床の後も開く、2 回目の起床が何もしない、`lookup` の値が label で変わり同じ入力で同じ、両方の殻で同じ、宣言しない fixture の golden の差 0
5. musearch の `chat_rekey_hooks.mjs`・`muse_key.mjs`(`normalizePhone` は musearch に残す)の働きがこの宣言で書けるかを results に 1 行ずつ

## しないこと

- 列 S の `worker.mjs`・`target/*.mjs`(C8 が並ぶ)、列 H の `http.mjs`・`live.mjs`(B11c が並ぶ)は要るなら 1 か所までで results に書く。`back.gleam` は cron の所だけ
- `server.gleam`・`reader/server.gleam`・`model.gleam` は `Rekey`・`lookup` の所だけ

## 検収の形(役員 人見 2026-11-13)

- **test はこの便が触った所と足した所だけ。**root の `gleam test` の全体は流さない(全体はデリバリーの時に鷹野が 1 回)。module の単独の回しは `node build/parent/run-module.mjs <module>`(gleeunit と同じ手順、`gleam build --target javascript` の後)。作業木に `node_modules` が無ければ先に `npm ci`
- **test の合否を秒の閾値や時刻の待ちに掛けない。**性質(順序・回数・状態)で縛る
- 宣言しない fixture の生成物が基点と 1 字も変わらないことは golden の比べで見る
- 生成の `.gleam` を直したら生成し直す。committed fixture の生成物を手で直さない

## 返すもの

`briefs/results-yumemi-016-<便>.md`:どこまでの各項の充足、使った条の番号、生成物の差の一覧、走らせた test の module と数、README に足す文の案、確かめていないこと(DDL を足したなら `## DDL`)。commit は 1〜3 個。

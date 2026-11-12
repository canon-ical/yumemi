# BRIEF yumemi-016-g3 ── gear の module を殻へ配る(`"<gear>:<道>"`、指し先ごとの module)

便: yumemi-016-g3(branch `impl/016-g3`、作業木 `~/yumemism_repo/yumemi-016-g3`、基点 `release/0.16.0` の `4d3a357`)
起案: 鷹野[PDM]、2026-11-13

**真壁さんへ(Opus)。**止め線は経過 2 時間。commit は `git-as 真壁`。tag・push・publish・`gleam.toml` の version・CHANGELOG・README は触らない。**ゲート 2 は鷹野が起こす。真壁は柏木を起こさない。**

親ゴール: yumemi で書いたアプリの利用者が、同じ生成物を Workers と Lambda の両方に立てられる(この便は、gear の Workers の module と Lambda の module を指し先ごとの殻へ配り、Workers の部品が Lambda に黙って入らないようにする)。
- 障害: gear の module を殻へ配る口が無く、利用者が shell の外で手で export・import している
- 障害: Lambda の module が Workers の module を import しても止まらず、Lambda の殻に Workers の部品が入る
- 障害: 契約だけの file が `x.env` を分割代入・別名で読んで第 56 条を抜ける
- 障害: 宣言しないアプリの生成物と振る舞いが変わる

## 現在地

- 設計の正典:`~/canonical/tech/_drafts/yumemi-lambda/design.v0.md` の「gear」「gear の JS の走査」の 2 節と、**便の割りの G3 の行(G1・G2・B7 のゲートの所見の裁定を含む ── 全部この便の「どこまで」)**(先に読む)
- gear の印・第 53〜57 条・JS の走査は G1(`src/yumemi/gen/gear.gleam`・`gear_ffi.mjs`)、置き場とコマンドは G2。所見は `briefs/gate2-yumemi-016-g1.md`・`g2.md`・`b7.md`
- 殻:Workers の殻の export の並びは B7 が test で固めた(`test/yumemi_016_b7_check.mjs`)。Lambda の殻と面は C4a・C4b・C8
- 列 S の便。後続の I1 は G3 の merge を待つ

## どこまで

1. 設計の G3 の行に書いた全部:`"<gear>:<道>"` の module を指し先ごとに殻へ配る、gear の Workers の module の DO を Workers の殻の export に(B7 の P1-1)、G1 の P1-2(lambda の module が workers の module を import したら import を辿って止める)・P1-7(`.gleam` の module の FFI を範囲に入れるかを決めて results に)、G2 の P1-1 の裁定 (a)(Workers の部品を許す file では `<式>.env.<名>` を止めない、契約だけの file では分割代入・別名・素の `env.<名>` も止める、直し方の 1 行を 2 つに分ける)、G2 の P2-1〜5
2. 条を足すなら第 92・93 条を使う
3. test:Workers の殻に gear の Workers の module(DO を含む)が出て Lambda の殻に出ない、Lambda の module が Workers の module を import すると止まる、契約だけの file の分割代入・別名・素の `env` が止まり許す file では止まらない、宣言しない fixture の golden の差 0

## しないこと

- 両方の指し先の通しは I1
- 列 H の `http.mjs`・`live.mjs`(C7 が並び得る)、列 R の `runtime.mjs` は要るなら 1 か所までで results に書く

## 検収の形(役員 人見 2026-11-13)

- **test はこの便が触った所と足した所だけ。**root の `gleam test` の全体は流さない(全体はデリバリーの時に鷹野が 1 回)。module の単独の回しは `node build/parent/run-module.mjs <module>`(gleeunit と同じ手順、`gleam build --target javascript` の後)。作業木に `node_modules` が無ければ先に `npm ci`
- **test の合否を秒の閾値や時刻の待ちに掛けない。**性質(順序・回数・状態)で縛る
- 宣言しない fixture の生成物が基点と 1 字も変わらないことは golden の比べで見る
- 生成の `.gleam` を直したら生成し直す。committed fixture の生成物を手で直さない

## 返すもの

`briefs/results-yumemi-016-<便>.md`:どこまでの各項の充足、使った条の番号、生成物の差の一覧、走らせた test の module と数、README に足す文の案、確かめていないこと(DDL を足したなら `## DDL`)。commit は 1〜3 個。

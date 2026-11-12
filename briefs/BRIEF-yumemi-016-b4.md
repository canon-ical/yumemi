# BRIEF yumemi-016-b4 ── `InObject` を exit 4 で閉じる、第 60 条(`durable_objects`)、gear の解けない相対の import の止め

便: yumemi-016-b4(branch `impl/016-b4`、作業木 `~/yumemism_repo/yumemi-016-b4`、基点 `release/0.16.0` の `b7d91fa`)
起案: 鷹野[PDM]、2026-11-13

**真壁さんへ(Opus)。**止め線は経過 1 時間 30 分。commit は `git-as 真壁`。tag・push・publish・`gleam.toml` の version は触らない(CHANGELOG・README は P1 が書いた 0.16.0 の節に合わせて、この便の分だけ直してよい)。**ゲート 2 は鷹野が起こす。真壁は柏木を起こさない。**

親ゴール: yumemi で書いたアプリの利用者が、同じ生成物を Workers と Lambda の両方に立てられる(この便は、Entity の正本を Postgres だけにし、Workers にしか無い器を語から外す)。
- 障害: `InObject` の Entity が DO の SQLite にあり、Lambda から読めない
- 障害: `Lambda` を宣言した app が `durable_objects` を書いて、Lambda の殻で動かない DO に頼る
- 障害: gear の DO(役員の裁定で「gear の Workers の module から使える」)まで止めてしまう
- 障害: gear の Lambda の module が `./w.mjs?v=1` のような解けない相対の import で Workers の module に届く

## 現在地

- 設計の正典:`~/canonical/tech/_drafts/yumemi-lambda/design.v0.md` の「`InObject` を閉じる段取り」の 2 節、「決まったこと」の 3 つ目、便の割りの B4 の行(G3 のエスカレーションの裁定 (i) を含む)(先に読む)
- musearch は先行便で宣言から `InObject` を消している途中(merge は musearch の移しの後、鷹野が決める。作りは今から)
- `InObject` の生成器の分岐:`grep -rn InObject src/yumemi/gen`。第 60 条の番号は設計の「新しい条文」の節で予約済み
- gear の import の辿り:G3 の第 93 条(`gear.graph_notes`)。所見 `briefs/gate2-yumemi-016-g3.md` の P1-2

## どこまで

1. reader が `InObject` を exit 4 で名指す(「`InObject` は 0.16.0 で閉じた。Entity の正本は Postgres」)。構成子は消さない(0.17.0 で消す ── 消すとアプリの `server.gleam` が型の誤りで落ち、生成器が名指しできないため)。生成器の `InObject` の分岐を撤去する
2. 第 60 条:`Lambda` を宣言した app の `durable_objects` を exit 4。`"<gear>:<道>"` を指す `DurableObject` は止めない
3. gear の中の file の解けない相対の import(`?`・`#` の付いたもの、拡張子の無いもの、無い file)を第 93 条で止める(fail closed)
4. test:`InObject` の exit 4 の文言、宣言しない app と `InObject` を書かない app の生成物が基点と 1 字も変わらない(golden)、第 60 条の止まりと gear の除外、解けない相対の import の止まり

## しないこと

- 構成子の削除(0.17.0)

## 検収の形(役員 人見 2026-11-13)

- **test はこの便が触った所と足した所だけ。**root の `gleam test` の全体は流さない(全体はデリバリーの時に鷹野が 1 回)。module の単独の回しは `node build/parent/run-module.mjs <module>`(gleeunit と同じ手順、`gleam build --target javascript` の後)。作業木に `node_modules` が無ければ先に `npm ci`
- **test の合否を秒の閾値や時刻の待ちに掛けない。**性質(順序・回数・状態)で縛る
- 宣言しない fixture の生成物が基点と 1 字も変わらないことは golden の比べで見る
- 生成の `.gleam` を直したら生成し直す。committed fixture の生成物を手で直さない

## 返すもの

`briefs/results-yumemi-016-<便>.md`:どこまでの各項の充足、使った条の番号、生成物の差の一覧、走らせた test の module と数、README に足す文の案、確かめていないこと(DDL を足したなら `## DDL`)。commit は 1〜3 個。

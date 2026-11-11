# BRIEF yumemi-016-d0 ── 0.16.0 の back の語の宣言の型を `server.gleam` に先に置く

便: yumemi-016-d0(branch `impl/016-d0`、作業木 `~/yumemism_repo/yumemi-016-d0`、基点 `release/0.16.0` = forgejo/main `6908daf` = 0.15.0)
起案: 鷹野[PDM]、2026-11-12

**真壁さんへ(Opus)。**型の欄を決める設計を任せる便。止め線は経過 2 時間。commit は `git-as 真壁`。tag・push・publish・`gleam.toml` の version・CHANGELOG・README は触らない。終端で柏木のゲート 2 を 1 回通す。

親ゴール: 0.16.0 の back の語(指し先と B1〜B15)の宣言の型が 1 つの便で先に揃い、後の 20 本余りの便は自分の語の生成と runtime だけを書けばよい。宣言を使わないアプリの生成物は 0.15.0 と 1 字も変わらない。
- 障害: 便ごとに `server.gleam`・back の reader・`gen/model.gleam` を触り、並べた便が同じ file で食い違う
- 障害: 宣言は読めるのに生成が無い語を書いたアプリが、黙って何も起きずに通る

## 現在地

- 設計の正典:`~/canonical/tech/_drafts/yumemi-lambda/design.v0.md`。とくに「生成器の出力」(`Target`・`FaceEntry`)と「B1」〜「B15」の各節の宣言の叩き台。前提の裁定は同じ file の「決まったこと」と `proposal.v2.md`・`back.v0.md` の「決まったこと」(先に全部読む)
- 宣言の型の今の置き場:`src/yumemi/server.gleam`(`Route`・`Cron`・`Job`・`DurableObject`・`Hook`・`Connector`・`Port`・`Storage`・`ManualRead`・`RootShape` ほか)。生成器の側の写しは `src/yumemi/gen/model.gleam`(447 行付近の `Connector` ほか)、読みは `src/yumemi/gen/reader/` の back の reader
- 申告の `Declaration` と `BrowserCookie` も `server.gleam`
- `InObject` はこの便では触らない(閉じるのは 0.16.0 の B4 の便)

## どこまで

1. `server.gleam` に次の型を足す。欄は design.v0 の各節の叩き台に従い、叩き台で決まっていない欄は真壁が決めて、型の doc comment に理由を 1〜2 行書く
   - 指し先:`Target`(`Workers`・`Lambda(faces)`)と `FaceEntry`、const は `targets`
   - B1 `Read`、B2 `ManualVerb`、B5 `Wake`(const `wakes`)、B6 `Quota`(const `quotas`)、B7 `Before`(const `before`)、B8 `Challenge`(const `challenge`)と要件の `Challenged(action)` の置き場、B9 `Declaration` の `consent`、B10 `System`(const `systems`)と connector の port `System`、B11 `Blobs`(const `blobs`)、B12 `Seal`(const `seals`)と cron の `Job` の `Rekey`、B13 `Failure`(`Status`・`Constraint`、const `failures`)、B14 `Job` の `Windowed` と窓の型、B15 `EmptyIsNone`・`Idempotent`・`Origins` の置き場
   - 既存の型に構成子や欄を足すときは、既存のアプリの `server.gleam` が型の誤りで落ちない形にする(欄を足すなら新しい構成子を足す、など)。落ちる形しか無いものは results に挙げて止める
2. back の reader が新しい const と構成子を読み、`gen/model.gleam` の写しに入れる。無いときは空の表(今の const の扱いと同じ)
3. まだ生成しない語を宣言したアプリは、生成器が exit 1 で止め、`生成器の不足:0.16.0 の便 <名> で入る` と語と便の名を名指しする(便の名は design.v0「便の割り ── yumemi 0.16.0 の便」の名:B1a・B2a・C2 ほか)。黙って通さない
4. 0.15.0 の生成物が変わらないこと:基点で `gen/fixtures/` の各 fixture を生成し、この便の後の生成物と 1 字比べる(差が 0)。件数を results に書く
5. test:新しい const を 1 つずつ持つ小さな fixture で、reader が model に写すこと、3 の exit 1 の文言。既存の test は全部通る
6. root の `gleam test`。合否は出力の `passed` / `failures` の字で見る

## しないこと

生成(emit)と runtime(`src/yumemi/server/*.mjs`)。`InObject` と `durable_objects` の扱い(B4・第 60 条の便)。条文の番号を振ること(条は各便が足す)。front の reader と kit。

## 失敗例

- 宣言の型を後の便が足すたびに `server.gleam` で食い違い、並べた便が止まった(並行便の merge の型)── だからこの便で全部を先に置く
- 既存の構成子に欄を足し、musearch の `server.gleam` が型の誤りで落ちる形にした ── 生成器が名指しできない落ち方は避ける
- 生成器が exit 0 でも、警告の行の字が変われば生成物は変わっている。4 の 1 字比べを省かない

## 返すもの

`briefs/results-yumemi-016-d0.md`(1〜6 の充足、型ごとに決めた欄とその理由、叩き台から変えた所、test の数、1 字比べの件数、確かめていないこと)。commit は 1〜4 個。

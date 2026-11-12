# ゲート 2 yumemi-016-b1a(柏木 Opus)

 yumemi-016-b1a のゲート 2 を終えました。P0 はありません。P1 が 3 件、P2 が 1 件で、P2 は僕が直して commit しました(`e988ef5`)。

## P0
P0 無し。データの形・外から見える契約・認可・競合のどれにも、不可逆な欠陥はありませんでした。
- **1 行の `e.E`:** 0 行は 404 `not_found` で、root の 1 文(`runtime.mjs:319`)と同じ形です。
- **`allow:[]`:** 型から写す読みは viewer の party を穴へ入れません。ただ Service の allow は効いたままなので、認可の穴にはなりません。

## P1(贄川さん、サマリに残してください)
- **P1-1 B1b の範囲(鷹野さんの裁定が要ります):** musearch の数えは僕も独立に数え直しました(171 本、Entity を返す読み 7 本、組を含む読み 73 本、どれも一致)。
  - B1b に残る 164 本の内訳は、アプリの record が約 30、組 73、値型 61(`Option` 31・`List` 17・素の型 13)です。
  - design.v0 の B1 は「アプリの record は欄の名で引く」としか書いておらず、組(列の位置で写す)と値型(1 列で写す)の写し方がありません。
  - 1.5 h で 164 本を覆うのは難しい見込みです。B1b と B1c に割るか、組は `ManualRead` に残すかを決める必要があります。決めないと、親ゴールの 522 行の大半が落ちます。
- **P1-2 全部の読みを `ManualRead` に戻すと Duplicate import になる(B1b の「exit 4 の案内」へ):**
  - 既存の `ManualRead` の口は、読みどうしの import を束ねません。1 本は `entity/note`、もう 1 本は `entity/note.{type Note}` と書くと 2 行になります。試すと `gleam build` が exit 1(Duplicate import)でした。
  - 文言どおり 1〜2 本だけを戻し、残りを `Read` のままにする形なら束ねが効いて exit 0 で通ります。
  - 直し方の案:束ねを「同じ module が 2 度出るときだけ」に広げます。同じ module の 2 行は今も build が落ちるので、build が通る app の生成物は変わりません。
- **P1-3 SELECT の列の名の読みの限り(B1b へ):**
  - 深さ 0 の `a IS [NOT] DISTINCT FROM b AS x` では、列の並びが FROM で切れます。そのため `AS` を付けていても「名が分からない」で止まります(括弧で包めば通ります)。
  - 次の形は PostgreSQL なら名が付きますが、ここでは止めます。どれも `AS` を付ければ通ります:`::double precision`、`::timestamp with time zone`、`CAST(x AS t)`、式に `AS` の無い別名を付けた形。
  - 空白・`,`・`'`・`--` を含む引用の名は割ってしまいます。
  - Entity の読みではまず出ませんが、B1b の record は計算した列が増えます。なお生成で止め漏れても、runtime の `columns` が拾います(hook の decoder の Entity を除く)。黙って欠けた値を返すことはありません。

## P2(直して commit 済み)
- **P2-1 `e988ef5`:** 第 68 条の「`ManualRead` に戻す 1 行」が、そのまま貼っても build が通らない形でした。
  - **直す前:** 引数が写しの表の綴りのまま(`yumemi.Datetime`・`Key(Note)`)で、型の import も `Option` もありませんでした。3 本を貼って生成すると `gleam build` が exit 1 でした(Unknown type 4 件・Unknown module 1 件)。
  - **直した後:** 引数を Gleam の綴りにし、生成の口が入れていた import を足して、同じ module は 1 行に束ねます。例:`imports: ["entity/note.{type Note}", "yumemi/er.{type Key}"]`。2 本を戻して 1 本を `Read` に残した写しで exit 0 になりました。
  - `reads.gleam` の束ねも同じ関数を引くようにしました。前は `{type Note as N}` の中の `as` で行を割っていました。
  - test を 1 件足しました:`back_line_carries_gleam_types_and_imports_test`。

## 依頼の 8 点
1. **行の写し:** 3 つの形とも写し方は正しいです。
   - hook `decode_<module>` を持つ Entity も読みの decoder の表に入ります。宣言から導けない Entity は、生成で `decodable` が exit 4 にします。
   - `Option(e.E)` で 2 行以上返ると、先頭の行を取ります。既存の生成の `option` や musearch の ★(`readApiKeyRedeclare` の `[0]`)と同じです。1 行の `e.E` で 2 行以上のときも、確かめずに先頭の行を取ります。
2. **列の突き合わせ:** 依頼の形(`AS`・`::型`・`AS` の無い別名・`DISTINCT ON`・`WITH`・UNION・注記と字の外し)は正しく読めます。式で `AS` が無ければ exit 4 にする決めには賛成です。PostgreSQL は式の列に `?column?` か関数の名を振るので、欄の名と揃いません。限りは P1-3 に書きました。
3. **`SELECT *`:** runtime が先頭の行で列を見ます。
   - 0 行では見られませんが、値を返さない(空の List・None・404)ので、欠けた値は出ません。
   - 余った列は止めません。
   - 費用は 1 要求ごとに列の数だけの `in` で、無視できます。
4. **戻す 1 行:** 直す前はそのまま貼って通る形ではありませんでした(P2-1 で直しました)。全部を戻すときの残りは P1-2 です。
5. **`manual_verb.gleam`・`runtime.mjs` の差:** B2a・B2b の振る舞いは変わっていません。
   - 第 63 条の文言は直す前と 1 字も違いません。
   - `json` の穴は、表が値型を持つときだけ要素ごとに通します。生成の読みは値型の無い `["json"]` しか出さないので、今までどおりです。
   - `single` と `columns` は `Read` の行にしか出ません。
6. **musearch の数え:** P1-1 に書きました。
7. **宣言しない app:** 新しい道は全部 `generated_reads != []` の下にあり、外した待ちの行も同じ条件のときしか出ていませんでした。僕の直しも、`Read` を持つ Service の束ねの道にだけ効きます。全 fixture の 1 字比べは回し直していません(真壁の 934 file の比べに拠ります)。
8. **並ぶ便との当たり:** `git merge-tree` で試しました。
   - C9 とは `gen.gleam`・`emit/runtime.gleam`・`test/yumemi_016_d0_test.gleam` の 3 file が当たります。どれも import か notes の隣の行で、手で直せる当たりです。
   - B8 とは d0 test の 1 file です。
   - 第 68 条は 3 便とも取っているので、merge の順で振り直してください。

## 走らせた検証
- `git diff --stat 94085bb..7a5f568`:23 file +1781 −13
- musearch の数え直し(`/tmp/claude-1000/-home-yumemism-yumemism-repo-yumemi-016-b1a/86930d2f-29eb-41e3-a7ec-e3d93f33fba7/scratchpad/count.py`):171 本 / Entity 7 本 / 組を含む読み 73 本
- 戻す 1 行を貼った写しの `gleam build`:直す前は exit 1、全部を戻すと exit 1(P1-2)、1〜2 本だけ戻すと exit 0。写しは `build/kw-back/` に置きました。
- `gleam format --check`:exit 0
- `yumemi_016_b1a_test` の単独の走り:12 passed・0 failures
- `node test/yumemi_016_b1a_check.mjs`:ok 20・NG 0
- root の `gleam test` の通しは未実行です。直したのは `typed_read.gleam`・`reads.gleam`(`Read` の在る Service の道だけ)・b1a の test です。

判定:**P0 無し**

以上、贄川さんへ返します。
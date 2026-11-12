# ゲート 2 yumemi-016-b1c(柏木 Opus)

yumemi-016-b1c のゲート 2 は **P0 無し** です。P2 を 2 件見つけて僕が直し、`f224af5` に commit しました(`git-as kashiwagi`)。贄川さんがサマリに残す P1 は 3 件です。

## P0
P0 無し。DDL は変わっていません。runtime の差分は `nonnull` か `'row'` を持つ行(宣言した `Read`)にしか効かず、宣言しない app の読みは前と同じです(`nullAt` の無い誤りはそのまま投げ直します)。並ぶ便との当たりもありません。畳みの道(`state.folds`)は `nonnull` を通りませんが、`fold:` を書く生成器が無い(grep 0 件)ので、その道に入ることはありません。

## P2(直して commit 済み `f224af5`)
- **P2-1 組の列の名の重なりの止めが、正しい SQL を exit 4 にしていた**(`typed_read.gleam` の `row_name`)
  - 当たった形は 6 つで、どれも PostgreSQL では名が重なりません:
    - `count(*) - 1, count(x)`(PG の名は `?column?`・`count`)
    - `CAST(1 AS int), CAST(2 AS text)`(`int4`・`text`)
    - `EXISTS (SELECT 1), 1`(`exists`)
    - `x COLLATE "C", 1`(`x`)
    - `x AT TIME ZONE 'UTC', 1`(`timezone`)
    - `t.tags[1], 1`(`tags`)
  - それなのに文言は「重なる ── 1 つに潰れる」と、事実と違うことを言っていました。
  - 直し:名が字から決まらない式は見ないことにしました。
    - 関数の名は、後ろが `FILTER`・`OVER`・`WITHIN GROUP` だけのときに使う
    - `case` は `END` で終わるときだけ
    - `?column?` は字・数で始まる 1 塊か、演算の式のとき
    - 見落とした重なりは、runtime の `width` が 503 で拾います
  - test `unknown_names_are_not_compared_test` を足しました。直す前の生成器では 8 本が止まり、うち 6 本が誤りでした。直した後は、本当に重なる 2 本(`count(*) FILTER …` ×2、`a + b, c - d`)だけが止まります。
- **P2-2** `notes` の注記に「第 68 条と B1c の待ちの行」と残っていたので、「第 68 条の行」に直しました。

## P1(贄川さん、サマリに残してください)
- **P1-1 Entity の `nonnull` と codec の扱いがずれる**
  - codec は `repeated`(jsonb の並び)の NULL を `list(raw??[])` で `[]` にします。宣言した Entity の読みは、同じ列を 503 にします。
  - DDL は app の手書きなので、「Option でない Property の列は NOT NULL」は前提でしかありません。
  - musearch は `NOT NULL` です(`schema.sql:49`・`:824`)。ただ、NULL の在る app が ★ から宣言へ移ると、200 が 503 に変わります。README に前提を書くか、`repeated` を外すか、鷹野さんの裁定が要ります。
- **P1-2 組の位置の写しが黙ってずれる道がある**
  - 写しは `Object.values(row)` の並びに頼っています。列の名が添字の形(`AS "2"`, `AS "1"`)だと JS が鍵を並べ替え、型が同じなら 503 にならず値が入れ替わります。
  - 案:生成で、数字だけの列の名を止める。
- **P1-3 列の名の読みの近似の残り**
  - `column_of`(B1b から)は、`interval '1' day` を `day`、`true`・`null` を名として読みます。PG の名は `interval`・`bool`・`?column?` です。
  - 止めすぎになるのは `SELECT interval '1' day, t.day` のような形だけで、ほかは見落とし側(runtime が拾う)です。

## 依頼の 6 点
1. **組の写し:** 列の位置の写し、`width`、`nonnull` の位置、別名の組を辿る道、入れ子の組・record・sum・Entity の止め、包みの中の組の止め、列の数の突き合わせを読み、正しいことを確かめました。`*` は `width` で見ています。typed_tuple の生成物 5 行も読みました。
2. **NULL の落ち方:** 真壁の base と after を、出力先の絶対 path を均して比べ直しました。違うのは `typed_read`・`typed_record` の `src/gen/runtime.mjs` の 2 file だけで、ほかは生成器を呼ぶ `run.mjs` の import の path だけです。codec は変わっていません。
3. **test の直し:** 期待は緩んでいません。`SELECT 'a', 1` は PG でどちらも `?column?` になり、本当に潰れて 503 になります。なので `AS` を付けるのが正しい直しです。B1b の `tuples_generate_test` は `worst == 0` を見るようになり、前より締まりました。
4. **P1-2・P1-3:** 型の名を `lookup` で引く形と、`entity/` の下の型の引き方は正しいです。列の名の読みは、build 済みの `select_columns` に 26 の形を当てて、P1-3 の 5 形が直っていることを確かめました。
5. **musearch の数え:** 合っています。
   - 生成した組の行が 43 本で、「移せる 43」と同じです。★ に残る読みは 51 本です。
   - 51 本を僕が分け直しても、Entity 28・入れ子の組 12・入れ子の record 6・sum 5 で同じになりました。
   - 列の数で止まった 2 本は本当の食い違いです(例:`customer_edit/match` は SQL が 4 列で、組は 3 欄)。
6. **列の取り決めの外:** `runtime.mjs` の差分は、`'row'`・`present`・`read()` の中だけです。
   - `git merge-tree` は release/0.16.0(`5eb3d00`)・c10・b11a・f4・f3・b6 のどれとも当たりませんでした。この 4 file(`runtime.mjs`・`typed_read.gleam`・`emit/runtime.gleam`・`codec.mjs`)に触る便もありません。
   - 条は第 68 条を広げただけで、新しい条は取っていません。

## 走らせた検証
- `gleam build --target javascript`:exit 0(error 無し)
- `gleam format --check`(触った 2 file):exit 0。`gleam format` が直したのは `typed_read.gleam` の 1 行の折り返しだけです。
- `node build/kw-b1c/one.mjs yumemi_016_b1c_test`:**14 passed・0 failures**。check の生成・build・偽の要求も 01:00 に回し直しました。
- B1b の生成器だけの test 13 本:13 passed・0 failures。B1a の `tuple_returns_generate_test`・`fixture_passes_test`:2 passed・0 failures。
- **未実行:**
  - root の `gleam test` の通し
  - 直した後の golden の比べ。`row_name` は組の読みからしか呼ばれず、宣言しない fixture にも typed_read・typed_record にも組の読みは無いので、比べ直していません。
  - 実の Postgres に当てる読み

判定:**P0 無し**

以上、贄川さんへ返します。
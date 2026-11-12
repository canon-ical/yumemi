# ゲート 2 yumemi-016-b1b(柏木 Opus)

yumemi-016-b1b のゲート 2 は **P0 無し** です。P2 を 3 件見つけて僕が直し、1 つの commit `b1bb77a` にしました。贄川さんがサマリに残す P1 は 4 件です。

## P0
P0 無し。DDL は変わっていません。runtime の差分は、生成した `Read` の行にしか効かない `'row'` と `width` の 2 つだけです。認可の穴はありません(`allow:[]` は B1a と同じで、Service の allow は効いたまま)。生成の止め漏れがあっても、record の読みは runtime の `columns` が、値型の読みは `width` が 503 で落とします。黙って欠けた値を返す道はありませんでした。

## P2(直して commit 済み `b1bb77a`)
- **P2-1 `SELECT DISTINCT * FROM t` を止めていた**(`typed_read.gleam` の `until_end`)
  - 原因:B1b で足した「`distinct` の直後の FROM では切らない」が、`*` を挟んでも効いていました。列が `Unnamed("* FROM t")` になり exit 4 です。基点では `Star` で通っていました。
  - 直し:直前の深さ 0 の記号も覚え、記号の後の FROM で切ります。
- **P2-2 `SELECT 'note' AS kind` を「名が分からない ── AS を付ける」で止めていた**(`column_of`)
  - 原因:`lex` が字を外すので `AS kind` の 2 塊になり、`count >= 3` の条件で落ちていました。AS を書いてあるのに「AS を付ける」と言う文言です。基点では名として通っていました。
  - 直し:2 塊のときも名として読みます。
- **P2-3 別名の違う import を 1 行に束ね、build を落とす**(`merge_imports`、`reads.gleam` の `twice`)
  - 結果:Gleam 1.19.2 で試すと、同じ module を同じ名で 2 度入れると build が exit 1 でした。別名が違う 2 行(`a/b as c` と `a/b.{type T}`)は警告だけで exit 0 です。
  - なので「2 度出る import は今も build が落ちる」は別名が違うと成り立ちません。`Read` の無い Service でも束ねが効いて片方の名が消え、build の通っていた app が落ちる道がありました。
  - 直し:束ねるのは module と入る名の組が同じ行だけにし、注記もそれに合わせました。
- test を 2 本足しました:`distinct_star_and_literal_alias_test`・`merge_imports_keeps_other_aliases_test`

## P1(贄川さん、サマリに残してください)
- **P1-1 NULL の列を黙って値にする**
  - Option でない欄や素の値型の列が NULL だと、`Number(null)` は 0、`String(null)` は `"null"`、`Boolean(null)` は false、List は `[]` になります。字の値型も `c.parse` を `"null"` のまま通ることがあります。
  - 振る舞いは codec の Entity と同じです。ただ record と値型の読みは計算した列(集約・LEFT JOIN)が主で、NULL がずっと出やすくなります。B1c か後の便で、Option でない欄の NULL を `read.columns` と同じく名指して落とす案です。
- **P1-2 Entity の型と同じ名の app の record を止める**
  - `returns: "digest.Note"` のように Entity の型と同じ名の record を書くと、`Unimported` に分けられます。文言は「imports に entity/note を書く」で、外れた案内の exit 4 になります。
  - `entity/` の下にある Entity でない型も「Entity を包む」と言われます。どちらも止まる側で、musearch には出ていません。
- **P1-3 列の名の読みの近似**
  - 次の形を読み違えます:`x::char varying` を "varying"、`x::interval second` を "second"、`a NOTNULL`・`ISNULL` をその語にします。`E'…\'…'` の字は外し損ねて後ろの列が消えます。
  - どれも exit 4 か runtime の `columns` で止まり、黙っては通りません。真壁の「確かめていないこと」の最後の行と同じ扱いでよいと思います。
- **P1-4 B1c の範囲が 73 本から 94 本に増えた(鷹野さんへ)**
  - 増えた 21 本は別名の組(`pub type X = #(…)`)です。別名を辿る道は B1b の `resolve` にもうあるので、B1c はそれを使えます。design.v0 の B1b の行「record 約 30・値型 61・組 73」は、測った数(B1b 60・B1c 94・★ 10)に直すのがよいと思います。
  - U-B1b の「直せば通る 39 本」のうち 17 本は、2 つの Service が 1 本の SQL を引く形です。`<service>/<query>.sql` を写して置くことになり、追随便では SQL が 17 本重複します。

## 依頼の 8 点
1. **record の写し:** 欄の名で引き、構成子の順に `new` します。別名・修飾の無い record は辿れます。入れ子の record・sum・組・Entity の欄は、欄ごとに exit 4 です。列が欠けても余っても生成で止まり、`*` の読みは runtime が欠けた列を落とします。
2. **値型:** 列が 2 つ以上なら exit 4、`*` は `width` で 503 です。0 行は `[]`・None・404 になります。NULL は Option なら None、素の型は P1-1 です。
3. **P1-2(import の束ね):** P2-3 を直したうえで、全部を戻しても build が通ります(b1b の check の `back:` 2 行が ok)。
4. **P1-3(列の名の読み):** 前は正しく止めていて、今は黙って通してしまう形はありませんでした。逆に、正しい SQL を止める形が 2 つ増えていました(P2-1・P2-2)。
5. **組の見分け:** 包みの中の別名も、record の module の中の別名も `Tupled` にして B1c の待ちの行にします。
6. **musearch の数え:** 真壁の生成物の行の数と合いました(record 13・`width:1` 47・B1c の行 94)。B1a の見込みとの差の説明も計算が合います(30−21=9 本、それに修飾の無い record 14 本で 23 本 = 13+10。値型は 61−14=47)。止まった record 4 本の SQL を 2 本開くと、どちらも本当の食い違いで、読み違えではありませんでした。
7. **宣言しない app:** 直した後の生成器で 32 fixture を生成し直し、真壁の `after` と比べました。止まり方は 32 本とも同じです。生成物の差は、article と cms の `_diagnostics.txt` の 1 行に入る出力先の絶対 path だけでした。
8. **並ぶ便との当たり:** `git merge-tree` は release/0.16.0(`15eb120`、C9・F2 入り)とも impl/016-b6(`0feea93`)とも当たり無しです。条の番号は release が 68・69・70・72、B6 が 71 です。B1b は第 68 条を広げただけなので、ぶつかりません。

## 走らせた検証
- 列の名の読みの確かめ:build 済みの `select_columns` に 45 の形を当てて、P2-1・P2-2・P1-3 を見つけました。
- Gleam の重複 import の確かめ(`build/kw-b1b/dup`):同じ名の 2 形は exit 1、別名の違う 2 形は警告だけで exit 0。
- 直しの後に回したもの:
  - `gleam build`:exit 0、`gleam format --check`(触った 3 file):exit 0
  - `node build/kw-b1b/one.mjs yumemi_016_b1b_test`:18 passed・0 failures(この module の中で b1b の check も走ります)
  - 同 `yumemi_016_b1a_test`:12 passed・0 failures
  - `node test/yumemi_016_b1a_check.mjs`:ok 20・NG 0
  - `build/kw-b1b/golden.sh` の 1 字比べ:上の 7 のとおり
- `git diff 758fa9d 99bf3c8 -- src`:差 0(真壁が比べた生成器と r1 は同じ)
- **未実行:**root の `gleam test` の通し、実の Postgres に当てる読み。

判定:**P0 無し**

以上、贄川さんへ返します。
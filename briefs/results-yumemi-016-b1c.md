# results yumemi-016-b1c ── `Read` の組 `#(…)` の写し、NULL の列を黙って値にしない、B1b のゲートの所見(P1-1・P1-2・P1-3)

便: yumemi-016-b1c(branch `impl/016-b1c`、基点 `release/0.16.0` の `7829ac1`)、真壁[IM](claude-opus-5-5)、2026-11-13

## 1〜7 の充足

| # | 中身 | 充足 |
|---|---|---|
| 1 | 組 `#(…)`(字のままと、別名 `pub type X = #(…)` を `resolve` で辿ったもの)を列の位置で写す。組の欄は record の欄と同じ写しの表で、入れ子の組・record・sum・Entity・2 段の包みの欄は exit 4 で位置と理由を名指す。SELECT の列の数が字から分かれば組の大きさと突き合わせ(違えば exit 4)、`*` は runtime が `width` で見る。待ちの行を外した | 済 |
| 2 | P1-1 NULL:Option でない欄・素の値型・組の欄の列が NULL なら、黙って値にせず列を名指して 503(`read.columns` と同じ落ち方)。B1a(Entity)・B1b(record・値型)・B1c(組)の 3 つとも。`List` の欄の要素の NULL も落とす | 済 |
| 3 | P1-2:Entity と同じ名の app の record(`digest.Note`)は record として写す。`entity/` の下の Entity でない型は app の型と同じに引く(record は写し、sum は「sum」と言う) | 済 |
| 4 | P1-3:`::char varying`・`::national character varying`・`::interval second`・`::interval day to second`・`NOTNULL`・`ISNULL`・`E'…\'…'` を正しく読む。test に各形 | 済 |
| 5 | musearch の数え | 済(下) |
| 6 | fixture `gen/fixtures/typed_tuple`(組の 5 本)、写し・止め・NULL、宣言しない fixture の基点との 1 字比べ、build と偽の DB の読み | 済 |
| 7 | root の `gleam test` | 下の「test」 |

## 作ったもの

- `emit/typed_read.gleam`
  - `Returns` の `Tuple` を外し、組も `Typed`。`resolve` は `glance.TupleType` を `Elements(型, scope)` に読み、`target` が `TupleOf(欄ごとの Result(写し, #(型の字, 理由)))` にする。欄の写しは record の欄と同じ `slot`(素の値・`Option`・`List`・`Option(List)`)。包みの中の組(`List(#(…))` の別名を returns に書く、組の欄に `List(#(…))`)は「包みの中の組」
  - 行:`out:[形,['row',r=>(p=>[欄ごとの写し(p[i])])(Object.values(r))]]`・`width:<組の大きさ>`・`nonnull:[Option でない欄の位置]`。形は record と同じ(`List`→`list`、`Option`→`option`、素→`single` で 0 行は 404)。Gleam の組は JS の配列
  - 口:組の欄に修飾の無い `Option(` があれば、`Option` の import を生成器が足す(`needs_option`。`Option(…)` の returns と同じ道。`ManualRead` に戻す 1 行も同じ)
  - NULL(P1-1):runtime の表の行に `nonnull` を書く。Entity は Option でない Property の列(`Split` の列・payload の列・`Link` は外し、payload を持つ sum は `<prop>_kind`)、record は Option でない欄の名、値型は `[0]`(`Option(値型)` は書かない)、組は Option でない欄の位置。`List` の欄の要素は写しが `n(v,'<欄>[]')` を通す(要素が `Option` なら通さない)。並びの要素を持つ写しだけ `(r,n)=>`、ほかは今までどおり `r=>`
  - P1-2:`returns_of` は型の名を宣言の `imports` で引いてから Entity と比べる(`lookup`)。`entity/<m>` の型 `T` で、Entity(module `m`・型 `T`)なら `Rows`、引けて Entity でなければ `Typed`、引けず Entity の名と同じで修飾が無いか module の名と同じなら `Unimported`(B1a の文言のまま)。`named` の `entity/` の枝は Entity の型だけを「Entity を包む」と言い、ほかは `local_type`(app の型と同じ道)へ
  - P1-3:`lex` は字を空の字 `''` 1 つに替える(前は空白 ── `SELECT 'a', 1` が 1 列に数えられていた。組の列の数の突き合わせに要る)。`E'…'`(前の字が語の字でない `E`・`e`)は `\` の次の字を字の中に数える。`joined_types` に `char varying`・`national character [varying]`・`interval <欄> [to <欄>]`(`second(3)` も)。`not_labels` に `isnull`・`notnull`
  - 組の SELECT の列の名の重なり:行は列の名を鍵にした object で来るので、同じ名の列は 1 つに潰れて位置がずれる。生成で PostgreSQL の付ける名を近似して(名の在る列はその名、名の無い式は関数の名・`case`・`array`・型の付いた字の型の名、ほかは `?column?`。`::型` の式と括弧で始まる式は名が決まらないので見ない)重なれば exit 4。見落としても runtime の `width` が 503 で拾う
- `server/runtime.mjs`(読みの所だけ)
  - `read`:`width` の確かめの後に `nonnull` の確かめ。写す行(`list` は全部、ほかは先頭)の `nonnull` の列が NULL なら log `{"yumemi":"read.columns","read":…,"null":[…],"message":…}` を出して落ちる(入口は 503)。列の名はそのまま、位置は `#<1 から>` と行の列の名(`"#2 title"`)
  - `decodeItem` の `'row'` は写しに `present` を渡す。要素の NULL は `nullAt` を付けた誤りで、`read` が `decodeRows` を包んで受け、同じ log(`"null":["related[]"]`)にして落ちる。`nullAt` の無い誤りはそのまま投げ直す(宣言の無い app の読みは今までどおり)
  - codec(`emit/codec.gleam`・生成の `codec.mjs`)は変えていない

## NULL の落ち方

| 読み | NULL の列 | 落ち方 |
|---|---|---|
| Entity(`List(e.E)`・`Option(e.E)`・`e.E`) | Option でない Property の列 | 503、log `"null":["title"]` |
| record | Option でない欄(Int・Float・Bool・String・値型・時刻・party・Key・`List`) | 503、log `"null":["words"]`(1 行に複数なら全部 ── `["title","pinned","related"]`) |
| record・組の `List` の欄 | 要素の NULL(`array_agg` の LEFT JOIN ほか) | 503、log `"null":["related[]"]`・`["#3[]"]` |
| 値型 `List(v)`・`v` | 唯一の列 | 503、log `"null":["#1 count"]` |
| 値型 `Option(v)` | 唯一の列 | None(今までどおり) |
| 組 | Option でない欄の位置 | 503、log `"null":["#2 title"]` |
| どれも | `Option` の欄・`Option(List)` の欄 | None |

見るのは写す行だけ(`list` は全部の行、`option`・`single`・`one` は先頭の行)。

## 使った条の番号

**第 68 条を広げた(新しい条は取っていない)。**B1c で足した exit 4:

- 組の欄が写せない:`… の returns の組の <n> 番目の欄の型 <型> は写せない: <理由>(写すのは値型・yumemi の時刻と party・Key(<Entity>) と、その Option(…)・List(…)・Option(List(…)) ── 入れ子の組・record・sum・Entity は写さない)── <戻す 1 行>`(理由:入れ子の組・入れ子の record・`Kind は構成子が 2 つ以上の sum`・`Entity Note を包む別名・欄は写せない…`・`包みは Option(…)・List(…)・Option(List(…)) まで`・`型 gone.Thing の module が imports に無い`・包みの中の組 / record)
- 包みの中の組を returns に書く(`odd.Rows = List(#(…))`):`… の returns "odd.Rows" を型から写せない: 包みの中の組 #(Int, Int) は写せない(組は外の List(…)・Option(…) の中だけ) ── <戻す 1 行>`
- 列の数:`… の SELECT の列が <n> 個 ── 組の returns "<字>" は <k> 個の欄を列の位置で写す。列の数を揃えるか、<戻す 1 行>`
- 列の名の重なり:`… の SELECT の列の名 <名> が重なる ── 行は列の名で引くので同じ名の列は 1 つに潰れる。`AS <別の名>` を付けるか、<戻す 1 行>`

B1c の待ちの行(exit 1)は外した。

## musearch の数え(5)

B1b と同じ数え方:musearch staging `cbec96fb4` の `api/` を scratch に写し、`server.reads` 171 本を全部 `Read` に書き替え(hook を外す)て今の生成器で生成し、notes と生成した `gen/runtime.mjs` の行を読みごとに割った(script `/tmp/claude-1000/-home-yumemism-yumemism-repo-yumemi-016-b1c/ebada266-a163-4139-a6e9-557df99d91dc/scratchpad/to_read.py`・`classify_b1c.py`、生成の出力 `…/scratchpad/ms-gen.txt`)。

- **B1c の組:94 本**(字に `#(` 73・別名を辿って組 21 ── B1b の数と同じ)
  - **宣言に移せる:43 本**
    - そのまま通る 12
    - 直せば通る 31:SQL の file を Service ごとに置く 19、args の型を写しの表の綴りに 4、args の綴り+SQL の file 5、args の綴り+`$n` 1、SELECT の列の数 2(`customer_edit/match`・`reservation_phone/confirmed` ── SQL を開くと 4 列・3 列で、★ が名で 3 列・2 列だけ引いている。本当の食い違いで読み違えではない)
  - **★ に残る:51 本**(読みごとに 1 つの主な理由で数えた)
    - 欄に Entity(`muse.Muse`・`muse_schedule.MuseSchedule`・`tweet.Tweet` ほか)28
    - 入れ子の組(欄に `List(#(…))`・`Option(#(…))`・組の別名)12 ── うち `customer_read/customer` は欄の `muse_day.CustomerRow`(組の別名)の module が imports に無いと言われ、imports を足しても入れ子の組で止まる
    - 入れ子の record(`Metrics`・`LedgerStore`・`List(RosterRow)` ほか)6
    - 欄が sum(`Phase`・`tweet_card.Found`・`chat.State`・`report.TargetKind`)5 ── `measure_notify/target` は `report.TargetKind` の module が imports に無いと言われ、足しても sum で止まる
- 組でない読み(B1b の範囲)は B1b の数のまま:移せる 60・★ 10(P1-2 の直しで変わった読みは無い)
- まとめ(Entity を返す 7 本を除く 164 本):**宣言に移せる 103 本**(B1b 60・B1c 43)、**★ に残る 61 本**(B1b 10・B1c 51)

## 生成物の差の一覧

- **宣言しない fixture**:基点 `7829ac1` の `gen/fixtures/*` の 33 本(`typed_read`・`typed_record` を含む全部)を、基点の生成器(`7829ac1` を `git archive` して build)と今の生成器で同じ手順で生成し、生成物・`_diagnostics.txt`・生成器の出力・停止コードを 1 字比べた(script `…/scratchpad/golden.sh`・`cmp.py`、基点 `…/scratchpad/base`、今 `…/scratchpad/after`)
  - 1070 file のうち違うのは 2 file、停止コードは 33 本とも同じ、生成器の出力(log)は 33 本とも同じ
  - 違う 2 file は `Read` を宣言した fixture の `src/gen/runtime.mjs` だけ:
    - `typed_read`:Entity の 3 行の末尾に `,nonnull:['id','title','body_text','created_at']`
    - `typed_record`:record の 2 行は `r=>` が `(r,n)=>`・`List` の欄の要素に `n(v0,'related[]')`・`n(v1,'labels[]')`・末尾に `,nonnull:['id','title','created_at','words','score','pinned','rank','related','note']`、値型の `Int`・`List(NoteTitle)`・`Datetime` の 3 行の末尾に `,nonnull:[0]`(`Option(NoteTitle)` の行は変わらない)
- **宣言した fixture `typed_tuple`(新)**:`src/gen/reads/note_pairs.gleam`(5 つの口、`gleam/option` の import は生成器が足す)、`src/gen/runtime.mjs` の読みの表の 5 行(`(p=>[…])(Object.values(r))`・`width`・`nonnull`)。record の module の import は無い
- **runtime の振る舞い**:宣言の無い app の読みの表には `nonnull` が無く、`'row'` の行も無いので、`nonnull` の確かめは走らず、`decodeRows` を包んだ catch は `nullAt` の無い誤りをそのまま投げ直す

## test

- **root の `gleam test`(通し):890 passed・1 failures**(`build/t-b1c.txt`)
  - 落ちた 1 件:`yumemi_016_y0_test.path_dependency_faces_generate_test`。面の client Out decoder の Gleam build が Hex API の rate limit で落ちた(`build/y0-fx/b/out/public/_diagnostics/public-out-decoder.txt` に `The rate limit for the Hex API has been exceeded`)
  - 単独で回し直した(`…/scratchpad/one.mjs`、compile 済みの test module の `*_test` を順に呼ぶ):`yumemi_016_y0_test` 4 passed・0 failures(`build/re-yumemi_016_y0_test.txt`)
  - 合わせて 891 件・0 failures
- 自分の module:`yumemi_016_b1c_test` 13 passed・0 failures(`build/yumemi_016_b1c_test.txt`)
  - check `node test/yumemi_016_b1c_check.mjs`:ok 21・NG 0(`build/b1c-check.txt`)
- 触った隣の module:`yumemi_016_b1b_test` 19 passed・0 failures(check ok 28・NG 0、`build/b1b-check.txt`)、`yumemi_016_b1a_test` 13 passed・0 failures(check ok 21・NG 0、`build/b1a-check.txt`)
  - B1a・B1b の待ちの行の test 2 本は「組が生成される」test に替えた(`tuple_returns_generate_test`・`tuples_generate_test`)。B1b の `SELECT 'a', 1` は列の名が `?column?` で重なるので、`AS` を付けた SQL に替えた
  - B1a・B1b の check の生成した行の期待の字に `nonnull`・`n` を足し、NULL の行を足した(B1a 1・B1b 6)
- `gleam format --check`:触った `.gleam`(src・test・fixture `typed_tuple`)は通る

## README に足す文の案

> `server.reads` の `Read` の `returns` が組 `#(…)`(字のままか、`pub type X = #(…)` の別名)なら、列の位置で写す ── 組の欄は record の欄と同じ型(値型・`Int`・`Float`・`Bool`・`String`・`yumemi.Datetime`・`Date`・`PartyId`・`Key(<Entity>)` と、その `Option`・`List`)。SELECT の列の数が組の大きさと違えば、列の名が重なれば(行は列の名で引くので 1 つに潰れる)、入れ子の組・record・sum・Entity の欄は、第 68 条が生成で止め、`ManualRead` に戻す 1 行を出す。`SELECT *` は runtime が列の数を見る。
>
> `Read` の読みは NULL を黙って値にしない:Option でない欄・素の値型・組の欄の列が NULL か、`List` の欄の要素が NULL なら、log `{"yumemi":"read.columns","read":…,"null":[…]}` に列を名指して 503 で落ちる(Entity の読みも、Option でない Property の列)。NULL を取りうる列(LEFT JOIN・集約)は欄を `Option` にするか、SQL で `COALESCE` する。

## DDL

無し。

## 確かめていないこと

- 実の Postgres に当てた読み(偽の DB の行だけ)。組は `Object.values(row)` の位置で写すので、driver が行を列の順の object で返す前提。列の名が数字だけ(`AS "1"`)だと JS の object が数字の鍵を先に並べて位置がずれる ── 生成でも runtime でも見ていない
- 組の列の名の重なりの近似:PostgreSQL の付ける名を全部は写していない(`'x'::date` の `date`、副問い合わせの列の名、`ROW(…)` ほか)。分からない名は見ないので、重なりを見落としても runtime の `width` が 503 で拾う。逆に止めすぎる形(正しい SQL を exit 4)は、関数の名・`?column?` が本当に重なる形しか止めない作りだが、全部の形は当てていない
- Entity の `nonnull`:`Link` の Property・`Split` の列・payload の列は見ない(NULL を持ちうる)。hook `decode_<module>` の Entity は列が分からないので見ない。`repeated` の Property(jsonb の並び)は Option でなければ NULL で落とす ── 生成の DDL の NOT NULL と合うかは突き合わせていない
- `Option(List(…))` の欄の要素の NULL は落とす(`List` の要素が Option でないため)。`List(Option(…))` は写しの表に無い(B1b のまま)
- musearch の 43 本を実際に `Read` に書き替えて build・要求を通すこと(追随便)。数えは生成の notes と行までで、gleam build はしていない
- `E'…'` の前の字の見分けは「語の字か `.` でない」。`U&'…'`・`B'…'`・`X'…'` は今までどおり(`\` を字の中に数えない)

## r2(鷹野の裁定、ゲート 2 の P1-1・P1-2)

- **P1-1 Entity の `List` の欄の NULL は `[]`**:`typed_read.gleam` の `entity_nonnull` は `repeated` の Property(jsonb の並び)の列を `nonnull` に書かない。codec の `list(raw??[])` と揃い、★ から宣言へ移しても 200 のまま。ほかの Option でない Property の列は今のまま 503。上の「確かめていないこと」の `repeated` の行はこれで外れる
- **P1-2 数字だけの列の名を止める**:組の読みで SELECT の列の名(`Named`)が数字だけ(`AS "2"`)なら第 68 条で exit 4。文言は「SELECT の列の名 2・1 が数字だけ ── 行の object は数字の鍵を数の順に並べ替えるので、列の位置で写すと欄がずれる。`AS <字で始まる名>` を付けるか、行の写しを ★ に戻すなら…」。数字で終わるだけの名(`"a2"`・`b1`)は止めない。条の行(module の注記)に「・数字だけ(JS が鍵を並べ替える)」を足した。新しい条は取っていない。上の「確かめていないこと」の数字の名の行はこれで外れる
- test:`yumemi_016_b1c_test` に `digit_column_names_test`(P1-2)と `entity_list_column_is_not_nonnull_test`(P1-1:`tags: List(NoteTitle)` を持つ Entity の読みの行が `columns:[…,'tags'],nonnull:['id','title','body_text','created_at']`)
- 生成物:commit 済みの fixture の `src/gen/runtime.mjs` 5 本は `nonnull` を持たず、golden は変わらない(`grep -l "nonnull:"` 0 件)
- 検証(r2 の後):
  - `gleam build --target javascript`:exit 0。warning は既存の `src/yumemi/secret.gleam` の 1 件だけ(`build/r2-build.txt`)
  - `node build/kw-b1c/one.mjs yumemi_016_b1c_test`:**16 passed, 0 failures**(r1 の 14 + 2、`build/r2-b1c-test.txt`)
  - `node test/yumemi_016_b1c_check.mjs`:ok 21・NG 0、`b1b_check`:ok 28・NG 0、`b1a_check`:ok 21・NG 0(`build/r2-{b1c,b1b,b1a}-check.txt`)
  - 回していない:root の `gleam test`(BRIEF で不要)、実の Postgres
- DDL:無し

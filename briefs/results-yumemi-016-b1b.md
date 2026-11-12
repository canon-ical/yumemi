# results yumemi-016-b1b ── `Read` の app の record と値型の写し、B1a のゲートの所見(P1-2・P1-3)

便: yumemi-016-b1b(branch `impl/016-b1b`、基点 `release/0.16.0` の `ce0221e`)、真壁[IM](claude-opus-5-5)、2026-11-12

## 1〜8 の充足

| # | 中身 | 充足 |
|---|---|---|
| 1 | `returns` がアプリの record:欄の名で列を引き、欄の型を写しの表(値型・yumemi の時刻と party・`Key(<Entity>)` と、その `Option`・`List`・`Option(List)`)で写す。入れ子の record・sum・組・Entity の欄は exit 4 で欄を名指し、`ManualRead` に戻す 1 行を添える | 済 |
| 2 | `returns` が値型:`Option(値型)`・`List(値型)`・素の型は 1 列で写す。SELECT の列が 2 つ以上なら exit 4(`SELECT *` は runtime が列の数を見る) | 済 |
| 3 | 組 `#(…)` は B1c の待ちの行(exit 1)。字に `#(` が無くても別名(`pub type Pair = #(…)`)を辿って組なら同じ行 | 済 |
| 4 | P1-2:読みどうしの import を、同じ module が 2 度出るときに 1 行へ束ねる。test 1 本(`every_read_back_to_manual_read_builds_test`、check の `back:` 2 行) | 済 |
| 5 | P1-3:深さ 0 の `IS [NOT] DISTINCT FROM`、空白を含む `::型`、`CAST(… AS …)`、式に AS の無い別名、空白・`,`・`'`・`--`(と `""`)を含む引用の名。test に各形 1 本 | 済 |
| 6 | musearch の数え | 済(下) |
| 7 | fixture `gen/fixtures/typed_record`(record・別名・値型の 6 本)、写し・止め・宣言しない fixture の 1 字比べ、build と偽の DB の読み | 済 |
| 8 | root の `gleam test` | 下の「test」 |

## 作ったもの

- `emit/typed_read.gleam`
  - `Returns` を `Rows`(Entity)・`Unimported`・`Typed(shape, inner)`(record か値型)・`Tuple`(字に `#(`)に。B1a の `Record` は無くなった
  - `target`:`returns` の包みを外した字を glance で型に読み、宣言の `imports` → record の module の import・型の別名(`pub type X = …`)を辿って引く。`String`・`Int`・`Float`・`Bool`・`List`・`Option`(unqualified は import が無くても `gleam/option`)、`yumemi/time` の `Datetime`・`Date`、`yumemi/party` の `PartyId`、`yumemi/er` の `Key(<entity/ の型>)`、`gen/types/*` の値型。app の型は「構成子 1 つ・欄に全部名・型の引数無し・pub・opaque でない・構成子の名が型の名と同じ」の record だけ
  - 写しは JS の式で runtime の表に書く:`out:[<形>,['row', r=>…]]`。record は `new rec_<module>.<名>(欄ごとの写し)`、欄の写しは codec の Entity の decoder と同じ(`c.parse('<値型>',String|Number(v))`・`Number`・`Boolean`・`String`・`c.time.datetime`・`c.time.date`・`c.party.parse`・`c.er.key`、`Option` は `c.option`、`List` は配列か JSON の字を `c.toList`)。record の行は `columns:[欄の名]`、値型の行は `width:1`
  - 形:record は `List`→`list`、`Option`→`option`(先頭の行)、素→`single`(0 行は 404)。値型は `List`→`list`、`Option`→`one`(行が無いか列が NULL なら None)、素→`single`(0 行は 404)。値型は列の名を見ず唯一の列を写す(`SELECT count(*)` が通る)
  - `runtime_imports`:record の module を `gen/runtime.mjs` の頭で `import * as rec_<道の / を $> from '../<道>.mjs'`(record を返す `Read` が無ければ空)
  - `mouth_reads`:口を書く読み(Entity・record・値型)。`Option(…)` の returns の `Option` の import は生成器が足す(B1a の `Option(e.E)` と同じ)
  - SELECT の列の名(P1-3):`lex` が注記・字を外し、引用の名を `"<番号>"` に替えて中身を覚える。`until_end` は直前の語が `distinct` の FROM で切らない。`column_of` は `::` の後の空白を含む型を 1 塊に、`CAST(式 AS 型)` は式の名、2 塊以上で末尾が名で前の塊が演算子・後に式が続く語でなければ AS の無い別名
  - 第 68 条に B1b の行(下)。SQL が無いときの文言の末尾は Entity なら今までどおり「Entity の欄の列を」、record・値型は「returns の列を」
- `emit/reads.gleam`:口と hash を `mouth_reads` で(B1a の Entity だけの fixture は hash も口も同じ)。P1-2:`Read` の無い Service も、import の行(生成の分と `ManualRead` の `imports`)に同じ module が 2 度出るときは束ねる
- `emit/runtime.gleam`:`reads_text` に units を渡し、頭の import に `typed_read.runtime_imports` を足した
- `server/runtime.mjs`(読みの所だけ):`decodeItem` に `'row'`(生成の写しを呼ぶ)、`read` に値型の行の列の数の確かめ(違えば log `{"yumemi":"read.columns","read":…,"columns":[…]}` を出して落ちる、入口は 503)
- `test/yumemi_016_b1a_test.gleam`:B1b の待ちの行の test を B1c の待ちの行に(`tuple_returns_wait_for_b1c_test`、組の returns の文言が「(組)… 便 B1c」になった)

## 使った条の番号

**第 68 条を広げた(新しい条は取っていない)。**B1a の第 68 条(型から写す読み)の続きで、B1b で足した exit 4:

- `returns` の型が引けない・写せない:`… の returns "<字>" を型から写せない: <理由> ── <戻す 1 行>`(理由:sum・opaque・pub でない・型の引数・名の無い欄・module が imports に無い・src/ に無い・値型が types.gleam に無い・中の Option・List・Entity を包む別名・包みの中の record)
- record の欄が写せない:`… の returns の record <道>.<名> の欄 <欄> の型 <型> は写せない(写すのは値型・yumemi の時刻と party・Key(<Entity>) と、その Option(…)・List(…)・Option(List(…)) ── 入れ子の record・sum・組・Entity は写さない)── <戻す 1 行>`(欄ごとに 1 行)
- SELECT の列と record の欄の食い違い:B1a の Entity と同じ文言で「Entity Note」が「record <道>.<名>」、名の無い式は「`AS <record の欄の名>`」
- 値型の読みの SELECT の列が 2 つ以上:`… の SELECT の列が <n> 個 ── 値型の returns "<字>" は 1 列で写す。列を 1 つにするか、<戻す 1 行>`

B1c の待ちの行(exit 1):`server.gleam: reads の Read(service: "…", query: "…") の returns "…"(組) を宣言した ── 生成器の不足:0.16.0 の便 B1c で入る`。

## musearch の数え(6)

数え方は B1a と同じ musearch staging `cbec96fb4` の `api/src/server.gleam` の `reads` 171 本。**今回は推し量らず、今の生成器で数えた**:api を scratch に写し、171 本を全部 `Read` に書き替え(hook を外す)て生成し、notes を読みごとに割った(script `/tmp/claude-1000/-home-yumemism-yumemism-repo-yumemi-016-b1b/f5c49499-eef1-494f-a0d8-f6e43533018c/scratchpad/to_read.py`・`classify.py`、生成の出力 `ms-gen.txt`)。Entity を返す 7 本(B1a)を除く **164 本**:

- **B1b で宣言に移せる:60 本**(record 13・値型 47 ── 生成した `gen/runtime.mjs` の行で数えた:`['row',r=>new rec_…` 13 行、`width:1` 47 行。record の module は `audit_view`・`card_metrics`・`ledger_area`・`ledger_metrics`・`metrics`・`moderation`・`search`・`session_subject` の 8 つ)
  - そのまま通る 21 本
  - 直せば通る 39 本:SQL の file を Service ごとに置く 17(2 つの Service が 1 本の ★ SQL を引く ── `Read` は `<service>/<query>.sql` を引く)、args の型を写しの表の綴りに 4(`Key(muse.Muse)` → `Key(Muse)`、`Date` → `yumemi.Date`)、`$n` 3、SELECT の列 3、組み合わせ 12(args の綴り+SQL の file 5・args の綴り+`$n` 2・args の綴り+SELECT 2・SQL の file+名 2・名 1)
- **B1c(組):94 本**(字に `#(` 73・別名を辿って組 21 ── `muse_day.VisitRow` ほか `pub type X = #(…)`)
- **★ に残る(写せない型):10 本**
  - sum:`muse_affiliation_list/lines`(`affiliation.Line`)
  - 欄が sum:`ledger_store_search/by_name`(`kind: StoreType`)
  - 欄が `Option(Blob)`(Blob は写しの表に無い):`article_search_articles/articles`・`article_search_blogs/blogs`
  - 欄が Entity:`muse_today/rows`(`muse: muse.Muse`)
  - 欄が入れ子の record の並び:`report_list/rows`(`List(MeasureRow)`)・`metrics_site/months`・`metrics_site/month_now`・`metrics_rollup/month_now`(`List(StoreMonth)`)
  - 欄が入れ子の record:`metrics_site/site`(`metrics: Metrics`)

B1a の見込み(record 約 30・値型 61・組 73)との差:B1a は returns の字だけで割った。「record 約 30」のうち 21 本は組の別名(`muse_day.VisitRow` ほか)で B1c に、修飾の無い record(`List(ReviewRow)`・`SiteRead`・`GivenUp` ほか)は字の上で「値型」に数えられていた。

## 生成物の差の一覧

- **宣言しない fixture と typed_read**:`gen/fixtures/*` の 32 本(typed_record を除く全部 ── typed_read も含む)を、基点の生成器(`ce0221e` の build)と今の生成器で同じ手順で生成し、生成物・`_diagnostics.txt`・生成器の出力・停止コードを 1 字比べ → **1025 file 全部同じ、停止コード 32 本とも同じ**(script `…/scratchpad/golden.sh`・`cmp.py`、基点 `…/scratchpad/base`、今 `…/scratchpad/after`。比べは commit `758fa9d` の生成器、その後に生成器は変えていない)
- **宣言した fixture `typed_record`(新)**:`src/gen/reads/note_stats.gleam`(6 つの口、import は module ごとに 1 行)、`src/gen/runtime.mjs` の頭の `import * as rec_digest from '../digest.mjs';` と読みの表の 6 行
- **P1-2 の束ね**:`Read` の無い Service の口の module が変わるのは、import の行に同じ module が 2 度出る app だけ(今は Duplicate import で build が落ちる app)

## test

- **root の `gleam test`(通し、約 5 分):855 passed・4 failures**(`build/t-b1b.txt`)
  - 4 件とも面の Gleam build の Hex API の rate limit(出力の `The rate limit for the Hex API has been exceeded`、`k3` は client Out decoder の build が exit 1 になった連鎖):`yumemi_016_k3_test` 1・`yumemi_failure_test` 2・`yumemi_live2_test` 1
  - 単独で回し直した(`…/scratchpad/one.mjs`、compile 済みの test module の `*_test` を順に呼ぶ):`yumemi_016_k3_test` 21 passed・0 failures(`build/re-yumemi_016_k3_test.txt`)、`yumemi_failure_test` 6 passed・0 failures(`build/re2-yumemi_failure_test.txt`)、`yumemi_live2_test` 16 passed・0 failures(`build/re2-yumemi_live2_test.txt`)。1 回目の回し直しでも 2 件が rate limit で落ち、2 回目で通った
  - 合わせて 859 件・0 failures
- 自分の module:`yumemi_016_b1b_test` 16 passed・0 failures(`build/b1b-test.txt`、fixture の書式を直した後に回し直し)
  - check `node test/yumemi_016_b1b_check.mjs`:ok 22・NG 0(`build/b1b-check.txt`)
- 隣の module:`yumemi_016_b1a_test` 12・`yumemi_016_d0_test` 7・`yumemi_016_b2a_test` 15 passed、どれも 0 failures。`yumemi_016_b2b_test` は単独の 1 回目に Hex の rate limit で 1 件落ち(`build/b2b-fx/unchanged/article/_diagnostics.txt`)、回し直して 18 passed・0 failures(`build/re-yumemi_016_b2b_test.txt`)
- `gleam format --check`:触った `.gleam`(src・test・fixture typed_record)は通る。書式の外れは基点からの file だけ(`build/fmt.txt`)

## README に足す文の案

> `server.reads` の `Read(service:, query:, args:, returns:, imports:)` は、`returns` がアプリの record(`src/` の下の構成子 1 つの record)なら欄の名で列を引き、欄の型(値型・`Int`・`Float`・`Bool`・`String`・`yumemi.Datetime`・`Date`・`PartyId`・`Key(<Entity>)` と、その `Option`・`List`)を写す ── `List` の欄は配列か JSON の字の列。値型(`Option(値型)`・`List(値型)`・素の型)は 1 列を写し、`Option` は行が無いか列が NULL なら None、素の型は 0 行で 404。型は `imports` と record の module の import・型の別名を辿って引く。入れ子の record・sum の欄、2 列以上の値型の SELECT は第 68 条が生成で止め、`ManualRead` に戻す 1 行を出す。組 `#(…)` は 0.16.0 の便 B1c まで待つ。

## 確かめていないこと

- 実の Postgres に当てた読み(偽の DB の行だけ)。fixture の SQL(`IS DISTINCT FROM`・`CAST(… AS double precision)`・`::timestamp with time zone`)が PG で通るか、PG が付ける列の名が読んだ名と同じかは走らせていない
- 値型の読みは「唯一の列」を `Object.values(r)[0]` で写す。PG の driver が行を object で返す前提(配列で返す設定は見ていない)
- `List` の欄の値:PG の配列(driver が JS の配列で返す)と jsonb(object か字)を見る。jsonb の object(配列でない)は空の List になる
- record の欄の値の NULL(Option でない欄):codec の Entity の decoder と同じく `c.parse` の 400 か `String(null)` になる(Entity と同じ振る舞いで、生成では止めない)
- glance が読めない型の字(`returns` の字の書き損じ)は「型の字が読めない」で exit 4 にしたが、test していない
- musearch の 60 本を実際に `Read` に書き替えて build・要求を通すこと(追随便 U-B1b)。数えは生成の notes までで、gleam build はしていない
- AS の無い別名の判定は「末尾が名で、前の塊が演算子・続きの語でない」の近似。PG の文法(`BARE_LABEL` の語の表)とは突き合わせていない ── 外れても止める側(名が分からない式)か、runtime の `columns` が拾う

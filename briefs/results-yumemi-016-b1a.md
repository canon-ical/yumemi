# results yumemi-016-b1a ── 手書きの読みの行の写し(`Read` の生成、Entity の写し)

便: yumemi-016-b1a(branch `impl/016-b1a`、基点 `release/0.16.0` の `bab8c3a`)、真壁[IM](claude-opus-5-5)、2026-11-12

## 1〜6 の充足

| # | 中身 | 充足 |
|---|---|---|
| 1 | `Read` の `returns` が Entity(`List(e.E)`・`Option(e.E)`・`e.E`)のとき、codec の Entity の decoder と `storage` の写像で行を写す口を生成。待ちの行 `B1a` を外し、Entity でない `returns` は B1b の待ちの行(exit 1)で読みを名指す | 済 |
| 2 | SELECT の列と Entity の欄の列の突き合わせ(欠けた欄・余った列を exit 4、`ManualRead` に戻す 1 行の書き替えを文言に)。`SELECT *`・式の扱いは下の「決め」 | 済 |
| 3 | 条の番号は第 68 条(**merge の順で振り直す**) | 済 |
| 4 | musearch の数え(script) | 済(下の「musearch の数え」) |
| 5 | fixture `gen/fixtures/typed_read`、3 つの形の returns・止め・宣言しない fixture の 1 字比べ・build と偽の DB の読み | 済 |
| 6 | root の `gleam test` | 下の「test」 |

## 作ったもの

- `src/yumemi/gen/emit/typed_read.gleam`(新):`returns` の読み(`Rows`・`Unimported`・`Record`)、runtime の読みの表の行、SELECT の列の名の読み、第 68 条と B1b の待ちの行
- `emit/reads.gleam`:`Read` を `ManualRead` と同じ形の口で `gen/reads/<service>.gleam` に並べる。args の型は手書きの verb と同じ写しの表(`manual_verb.slot_of`)の Gleam の型で、その import と `Option(e.E)` の `Option` は生成器が入れる。`Read` の在る Service だけ import を module ごとに 1 行へ束ね、header の hash に `Read` の行を足す(宣言を替えれば hash が変わる)
- `emit/runtime.gleam`:読みの表に `'<service>/<query>':{key,args,allow:[],out,columns}` を足す。`out` は `['list'|'option'|'single',['entity','<module>']]`、穴は `['enc', 値型]`・`['json', 値型]`
- `emit/codec.gleam`:`decodable`(hook `decode_<module>` か宣言から導ける)と `read_columns`(decoder が読む列 ── `Column`・`Split`・payload を持つ sum の `<prop>_kind` と payload の列。`prop_value` と同じ規則)
- `emit/manual_verb.gleam`:`code`(注記と字を外した SQL)・`type_names`(写しの表の字)・`keys_declared` を pub に。B2 の文言は 1 字も変えていない
- `server/runtime.mjs`(読みの所だけ):`out` の `single`(0 行は 404 `not_found`)、`json` の穴に値型があれば要素ごとに ★ の encoder(`jsonEach`、手書きの verb の `['ja', i, 値型]` と同じ値)、`columns` の在る読みは先頭の行に列が揃うかを見て、欠ければ log `{"yumemi":"read.columns","read":…,"missing":[…]}` を出して落ちる(入口は 503)
- `reader/server.gleam`:`pending_notes` の `#(…, "reads の Read", "B1a")` の 1 行を外した(B1b の待ちの行は `typed_read.notes` が読みごとに出す)。他の項は触っていない
- `gen.gleam`:notes に `typed_read.notes` を足した(第 63 条の次)

## `SELECT *`・式の決め

- **`SELECT *`・`t.*` は生成では突き合わせず、runtime が見る。**decoder の読む列を読みの表の `columns` に書き、runtime が先頭の行に全部在るかを見る。欠ければ列を名指して落ちる(黙って欠けた値を返さない)。余った列(`phase` ほか表の列)は写しに出ないので止めない。musearch の Entity を返す読み 7 本は全部 `t.*`(下)なので、追随便はこの道を通る
- **式の列(`upper(x)`・`a || b`・`count(*)` など)は `AS <列>` が無ければ exit 4**(「名が字から分からない ── `AS <Entity の欄の列>` を付ける」)。PostgreSQL は式の列に関数の名か `?column?` を振るので、欄の名と揃う見込みが無い
- 名が分かる形:`AS 名`(`"引用"` も)、`[t.]列`、`[t.]列::型`、`[t.]列 名`(AS の無い別名)。読むのは最初の深さ 0 の SELECT で、WITH の中・注記・字の中は見ない。`DISTINCT [ON (…)]`・`ALL` は外す。UNION の後ろの SELECT は列の名を持たないので見ない
- 深さ 0 の SELECT が無い SQL(`VALUES` だけなど)は生成で見ず、runtime の `columns` が見る
- hook `decode_<module>` の Entity は ★ の decoder が読む列が分からないので、生成も runtime も列を見ない(写しは hook の decoder)

## 第 68 条 型から写す読み(使った番号:68。merge の順で振り直す)

exit 4:`service` が宣言に無い/Service の query と同じ名/同じ Service の `reads` に同じ `query` が 2 つ(`ManualRead` を含む)/`query`・`args` の名が口に使えない(Gleam の予約語と `ctx`・`query`・`step`・`then`)/`args` の型の字が写しの表に無い(`yumemi.At`・`yumemi.NewKey` は読みに書けない)/`returns` の Entity の module が `imports` に無い/Entity の decoder が宣言から導けない/Entity が `InObject`/SQL が生成の SQL か root の 1 文を指す/`args` より多い `$n`/SELECT の列が欄の列と食い違う(欠けた欄・余った列を別の行で)/列の名が字から分からない式。exit 3:SQL の file が無い。
列の食い違いと decoder の止めの文言の末尾は `行の写しを ★ に戻すなら 1 行の書き替え: server.ManualRead(service: "…", query: "…", args: […], returns: "…", imports: […], hook: "read_<service>_<query>")(hooks に Hook(name: "read_<service>_<query>", …) を足し ★ に書く)`。

B1b の待ちの行(exit 1):`server.gleam: reads の Read(service: "…", query: "…") の returns "…"(Entity でない record) を宣言した ── 生成器の不足:0.16.0 の便 B1b で入る`。

## musearch の数え(4)

script:`/tmp/claude-1000/-home-yumemism-yumemism-repo-yumemi-016-b1a/0d593a27-2122-486b-b4c4-202069dccfc8/scratchpad/count_reads.py`(musearch staging `cbec96fb4` の `api/src/server.gleam` の `reads` を項ごとに読み、`returns` を `entity/*.gleam` の `pub fn key(it: X)` の型と照らす)。

- `ManualRead` 171 本(全部読めた)
- **returns が Entity:7 本**(全部 `hooks.mjs` の `read_*`、export は 6 本 ── `read_course_list_all` を 2 本が使う)
  - `course_list/all`・`store_price_list/listed`(`List(course.Course)`、`course` は hook `decode_course` の Entity ── 列は見ない、写しは hook の decoder)
  - `source_label_list/mine`(`List(source_label.SourceLabel)`、穴は `ownerParams(input)` で組み替える ── 写しの表の args に揃えるか SQL を直す要あり)
  - `group_list/subscribers`(`List(fan.Fan)`)
  - `setting_edit/spec`(`Option(muse_setting_spec.MuseSettingSpec)`)
  - `store_today/api_key_redeclare`・`store_api_key_read/redeclare`(`Option(api_key_declaration_text.ApiKeyDeclarationText)`、2 本とも共通の `readApiKeyRedeclare` が別の SQL の名を引く ── `Read` は `<service>/<query>.sql` を引くので、SQL の file を Service ごとに置く要あり)
  - SQL は 7 本とも `SELECT t.*`(runtime の `columns` の道)。decoder が導けない Entity は 0
- **returns が Entity でない(B1b に残る):164 本**(`hooks.mjs` の `read_*` が 104、残り 60 は 11 の `*_hooks.mjs` ほか)。内訳:組 `#(…)` 73・app の record ほか 30・`Option(値型)` 31・`List(値型)` 17・素の型 13
- `hooks.mjs` の `read_*` の export 82 のうち、Entity を返す読みだけが使うもの 6、それ以外 76(宣言に無い export 0)

**B1a で `hooks.mjs` から消せる `read_*` は最大 6 export(約 15 行)**で、親ゴールの 522 行の大半は B1b(record・組・値型)の側。

## 生成物の差の一覧

- 宣言しない fixture:`gen/fixtures/*` の 31 本(typed_read を除く全部)を、基点の生成器(`bab8c3a` の build)と今の生成器で同じ手順で生成し、生成物・`_diagnostics.txt`・生成器の出力・停止コードを 1 字比べ → **934 file 全部同じ**(script `/tmp/claude-1000/-home-yumemism-yumemism-repo-yumemi-016-b1a/0d593a27-2122-486b-b4c4-202069dccfc8/scratchpad/golden.sh` と `cmp.py`)
- 宣言した fixture `typed_read`(新):`src/gen/reads/note_list.gleam`(3 つの口)、`src/gen/runtime.mjs` の読みの表の 3 行、`src/gen/codec.mjs` の `decodeNote`(`r.body_text`)、`src/gen/sql.mjs` の ★ SQL 3 本
- check の `unchanged:` は B2b の check と同じく commit 済みの notes・article・cms と比べる(article・cms の commit 済みの `src/gen/reads/` は基点の生成器でも違うので外す。基点との 1 字比べは上の 934 file)

## test

- **root の `gleam test`(通し)1 回目:809 passed・6 failures**(`build/t-b1a.txt`、約 8 分)
  - 自分の `record_returns_wait_for_b1b_test` 1 件:期待の文言の級(`生成器の不足`)と、SQL の file を置き忘れた(第 68 条の exit 3 が出た ── 振る舞いは正しい)。test を直した
  - failure 2・live2 1・mcp 1:Hex API の rate limit(出力の `The rate limit for the Hex API has been exceeded`)。`live_on_workerd_test` 1:design.v0 の C7 で直す期限の揺れ
- 2 回目は前景の 10 分に収まらないので、B2b と同じく compile 済みの test module 52 個を 1 つずつ子の node で回した(scratch の `one.mjs`、`*_test` の export を順に呼ぶ。`build/mods/*.txt`)
  - k1a 1(Hex の rate limit、`build/k1a-fx/e2e/out/_diagnostics.txt`)・live 1(`live_on_workerd_test`)が落ち(`build/mods-r1/`)、2 module を単独で回し直して k1a 26・live 4 passed、どれも 0 failures
  - 最終:**52 module、815 passed・0 failures**(`build/mods/*.txt` の `passed` / `failures` の行の和)
  - 自分の module:`yumemi_016_b1a_test` 11 passed・0 failures、直した `yumemi_016_d0_test` 7 passed・0 failures。B2 の `b2a` 15・`b2b` 18 passed、どれも 0 failures
- `node test/yumemi_016_b1a_check.mjs`:ok 20・NG 0(`build/b1a-check.txt`)
- d0 の test の直し:`pending_notes` から B1a の行が消えたので、全部の語を並べた App の行を 13 → 12、`Read` だけの App は待ちの行を出さない(B2a のときと同じ形)

## README に足す文の案

> `server.reads` に `Read(service:, query:, args:, returns:, imports:)` を書くと、`returns` が Entity(`List(e.E)`・`Option(e.E)`・`e.E`)の読みは生成器が codec の Entity の decoder で行を写す ── ★ の hook は要らず、SELECT の列が Entity の欄(`storage` の列名)と食い違えば第 68 条が生成で止める(`SELECT *` は実行時に列を見る)。args は手書きの verb と同じ写しの表で書き、写せない読みは `ManualRead` に 1 行で戻せる。

## 確かめていないこと

- 実の Postgres に当てた読み(偽の DB の行だけ)。`latest` の SQL の `DISTINCT … ORDER BY` が PG で通るかは走らせていない
- payload を持つ sum・`Split` の Property を持つ Entity の `read_columns`(規則は codec の `prop_value` に揃えたが、fixture は `Column` だけ)
- decoder が導けない Entity の止め(第 68 条の文言)は test していない(fixture に Multi の Property の Entity が無い)
- musearch の 7 本を実際に `Read` に書き替えて生成・build すること(追随便 U-B1a/U-B1b)
- runtime の `columns` は先頭の行だけを見る(SQL の行は同じ形なので 2 行目以降は見ない)

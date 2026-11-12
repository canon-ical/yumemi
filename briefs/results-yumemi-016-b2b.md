真壁:yumemi-016-b2b の results。branch `impl/016-b2b`、基点 `release/0.16.0` の `0afa366`。

## DDL
無し。fixture `gen/fixtures/manual_lock` の ★ SQL(`app.note_tag` への INSERT・`app.note` の lock)は、生成と偽の DB で通すためだけに置いた。表の DDL は置いていない。本物の Postgres での確かめ(下)は scratch の使い捨ての cluster で行い、表はそこで作って消した。

## 1〜10 の充足

1. **`lock: True`:済**
   - runtime(`runtime.mjs` の `ctx.stage`)が、lock の口の文を transaction の先頭に置く。位置は、先に積んだ lock の文の後で、他の文の前。Logic が最後に呼んでも先頭に入る
   - lock の口の `checks` は lock の文の直後に一緒に置く(musearch の `open_chat` の「lock と check を先頭へ」と同じ形)
   - 冪等の記録(`framework/idempotency_record`)も lock の後ろに入れる。今までの `unshift` だと lock の前に入るため。lock が無い app では位置は今と同じ先頭
   - 1 つの Service に `lock: True` が 2 つ:第 63 条で exit 4。2 行とも名指しする(「同じ名が 2 つ」と同じ文言の形)
   - 待ちの行(`reader/server.pending_notes` の `"B2b"`)は外した
2. **`checks`:済**
   - 名を挙げた ★ query `db/queries/<service>/<名>.sql` を、口の文の直後に確かめの文として積む。lock の口なら先頭の側
   - runtime は ★ の SQL を次の形に包む。末尾の `;` は落とす
     ```sql
     SELECT framework.require_rows(CASE WHEN count(*)>0 AND bool_and(to_jsonb(checked.ok) IS NOT NULL AND to_jsonb(checked.ok)<>'false'::jsonb) THEN 1 ELSE 0 END,'<名>')
     FROM (
     <★ の SQL>
     ) AS checked(ok)
     ```
   - 落ちる形は、0 行、1 列目が偽か NULL の行が 1 つでもある、の 2 つ。どちらも `require_rows` が `<名>` を RAISE(P0001)し、transaction ごと取り消す。1 列目が真偽値でない行(id など)は、NULL でなければ通る
   - 確かめの穴は口と同じ値の先頭から、その SQL が使う `$n` の最大の数だけ渡す。PostgreSQL は使わない穴を渡すと落ちるため。数は生成器が SQL の字から数え、表の行に書く
   - `$n` が口の穴(args の数)を超えると exit 4。SQL が無いと exit 3。名が符号の形(`[a-z][a-z0-9_]*`)でないと exit 4
3. **P1-1 `Key(<Entity>)` と JSON の並び:済**(写しの表は下)
   - `Key(<Entity の型名>)` が書けるのは、生成の key.gleam が key を書く Entity だけ(`back.keyed_entities`)。型と import は `yumemi/er.{type Key}` と `entity/<module>.{type <型>}`。DB へは `er.key` に入れた key の字を渡す(穴 `['a',i,null]`)
   - 「import は生成の key の型」は、`key.<entity>(id)` で作る `Key(<Entity>)` を口がそのまま受ける、と読んだ。別の読みなら直す
   - `List(<表の型>)` は jsonb の穴 `['ja',i]`。`Option(List(…))` の `None` は SQL の NULL
   - 他の Service から import して呼ぶ口の test:fixture の `note_create` が `gen/verbs/note_edit` を import して `tag` を呼ぶ。build・偽の要求で、行 `note_edit/tag` と確かめが create の後に積まれた
4. **P1-2:済**
   - `back.keyed_entities` を pub にした(`back.gleam` の差は `fn` → `pub fn` の 1 行だけ)
   - `reader` は `back` を import できない。`back` → `http` → `reader` の輪になるため。そこで `gen.gleam` が `back.keyed_entities(app)` を 1 回呼び、`reader.key_name_notes(app, keyed)` と `manual_verb.notes(…, keyed の型名)` に渡す形にした
   - reader にあった写しの判定は消した
5. **P1-4:済**
   - header は `//// GENERATED from service.<svc> + server.verbs(<svc>) [sha256:<hash>]`
   - hash は Service の hash に、その Service の `ManualVerb` の行(service・name・query・args・lock・checks)を足した字の `digest.short`
   - check で確かめた:同じ宣言なら同じ header、`checks` を 1 つ替えると hash だけが変わる
6. **P1-5:済**(exit 4)
   - 生成の口の module で、unqualified な型の名、または module の名(path の最後の段)が 2 つの module に重なる形を止める
     - 例:値型 `Verb` は `gen/types/verb` と `yumemi/verb` で型と module の両方が重なる。app の `PartyId` と `yumemi.PartyId` は型が重なる
     - `Context`・`Promise`・`Option`・`Date`、Entity の型名・module の名(`time`・`option`・`er` など)も同じ判定で止まる
   - 第 64 条:key の値型の型名が `Key`(`yumemi/er`)と重なる形、Uuid の key があるときは `Context`・`Promise`(`yumemi/io`)と重なる形
   - `query`・`checks` が root の 1 文(`root`)や生成の SQL(1 行目が `-- GENERATED`)を指す形
7. **P2-1:済**
   - `key_name_notes` の頭で `app.server.declared` が偽なら `[]` を返す
   - test:`server.gleam` を消した写しでは `new_note` の衝突が止まらない。在る写しでは止まる
8. **musearch の数え直し:81 口(143 口の 57%)**(下に詳しく)
9. **test:済**(下の数)
10. **root の `gleam test`:**下の「確かめたこと」に書いた。1 回で通しては回していない(590 秒で打ち切り)。module ごとに回した

## `checks` の失敗の符号の決め

- **符号は `checks` に書いた名そのもの**(= ★ の SQL の file の名)。例:`checks: ["party_kind_conflict"]` は `db/queries/<service>/party_kind_conflict.sql` を指し、落ちたら業務の失敗 `party_kind_conflict` になる。musearch の `party_mark` の符号と同じ形で書ける
- **どこから取るか:**生成器は表の行に `checks:[['<service>/<名>','<名>',穴の数]]` と書く。runtime はこの名を `require_rows` の第 2 引数に入れる
- **status:**入口(`http.mjs` の `failure`)は今までどおり、P0001 の文言を業務の失敗の名として扱う。status は今は 422 固定(`http.mjs:290-293` の `error.status ?? 422`)。B13 の表を引く形は B9 の merge の後に直す(`http.mjs` は列 H)。`http.mjs` は触っていない(r2 で直した。ゲート 2 の P1-1)
- 名は第 63 条で `[a-z][a-z0-9_]*` に限る。SQL の字に埋めても引用符を破らず、入口の業務の失敗の正規表現にも当たる
- Queue・cron の要求で確かめが落ちる(P0001)と(r2 で直した。ゲート 2 の P1-4)
  - Queue:`worker.mjs:41-42` で `message.retry()` に入る。`outbox_done` は落ちた transaction の中なので取り消され、sweep が送り直す。いつも落ちる確かめは回り続ける
  - cron:`cron.mjs:30-32` で飛ばすのは `conflict` と 40001 だけ。他の符号は投げ直すので、その回の残りの行が走らない
  - 直すのは列 S の後の便。★ の P0001 でも前からある振る舞いで、B2b で宣言から起こせるようになった

## 写しの表(B2b の全文)

| 型の字 | 口の Gleam の型 | import | DB へ渡す値 | runtime の穴 |
|---|---|---|---|---|
| `String`・`Int`・`Float`・`Bool` | 同じ | 無し | `c.encode` の素の値 | `['a',i,null]` |
| `yumemi.Datetime` | `Datetime` | `yumemi/time.{type Datetime}` | ISO の字 | `['a',i,null]` |
| `yumemi.Date` | `Date` | `yumemi/time.{type Date}` | `YYYY-MM-DD` の字 | `['a',i,null]` |
| `yumemi.PartyId` | `PartyId` | `yumemi/party.{type PartyId}` | 字 | `['a',i,null]` |
| `src/types.gleam` の値型の型名(`NoteId` …) | 同じ | `gen/types/<名>.{type <型>}` | 字(Range は整数)。hook `encode_<名>` があれば通す | `['a',i,'<名>']` |
| **`Key(<Entity の型名>)`**(生成の key の在る Entity) | `Key(<型>)` | `yumemi/er.{type Key}`・`entity/<module>.{type <型>}` | key の字(`er.key` に入れた字) | `['a',i,null]` |
| **`List(<上のどれか>)`**(Option と List の入れ子は無し) | `List(…)` | 中身の import | jsonb の字(`JSON.stringify(c.encode(…))`)。中の値型は要素ごとに hook `encode_<名>` を通す(r2) | `['ja',i]`(中が値型なら `['ja',i,'<名>']`) |
| `Option(<上のどれか>)`(`Option(List(…))` も) | `Option(…)` | `gleam/option.{type Option}` と中身の import | `None` は SQL の NULL | 中身と同じ |
| `yumemi.At` | 口に出ない | ── | 要求の `at` | `['at']` |
| `yumemi.NewKey` | 口に出ない | ── | `x.nextId()` | `['id']` |

- 表の行の欄:`lock: True` の口は `,lock:true`、`checks` の在る口は `,checks:[[…]]` を足す。どちらも無い口は B2a の行と 1 字も変わらない(check の `unchanged:` の 4 行目で確かめた)
- 表に無いもの(`List(Option(…))`・`List(List(…))`・組・Entity の record・sum・生成の key の無い Entity の `Key`)は第 63 条で止める。文言に書ける型を並べる

## 8 musearch の数え直し

- 数え方:柏木の scratch の `count.mjs` が残っていたので写して使った(`/tmp/claude-1000/-home-yumemism-yumemism-repo-yumemi-016-b2b/12146045-ca3a-4da1-87e6-3998c10835ec/scratchpad/count_b2b.mjs`)。足したのは次の 3 つ
  - `Key(<Entity>)`:生成の key の在る Entity だけ通す。musearch の entity の `key` 関数の戻りが、Range・Int でない値型のもの。`Key(roster.Roster)` の module の前置きは外して見る
  - `List(<表の型>)`:jsonb の穴で書けるのは、手を加えない `JSON.stringify(a[i])` だけで、その引数が `List(…)` のとき
  - 「先頭の文でなければ投げる」lock の除外。ただし柏木の数え方は `case` の 1 行目しか見ないので、実際には効いていない(lock の 7 口は、元から型だけで止まっていた側に数えられていた)
- 結果(musearch staging `cbec96fb4`、出力は `build/b2b-count.txt`)
  - 書ける口は 81 口(57%)。B2a の表では 42 口
  - そのうち `Key(…)` を使う口が 36、`List(…)` を使う口が 6(`add_tweet_groups`・`add_story_groups`・`reorder_rosters`・`reorder_courses`・`set_roster_ranks`・`reorder_store_widgets`)
  - lock の口 7 つ(`lock_muse_schedule` ほか)も、`lock: True` と `Key` で書ける
  - `Key` で使う Entity(Fan・Muse・MuseSchedule・Store・Roster)は、どれも生成の key の在る Entity
- 書けない残りは 62 口
  - 前半の switch:40 名。draft を返す・封じと HMAC・`open_chat`・`schedule_article` の lock と check の差し込み・R2 と purge
  - 型だけで止まる:11 口。sum(`ArticleStep`・`RosterStep`・`StoreRequestStep`)、`Blob`、`ArticleFont`、組の並び、`HeavenDesign`
  - JSON の形:5 口。値を変える `.map`(埋め込み・shopTime)と、入力の全部を JSON にするもの
  - `seed` 2・`state.row` 3・定数 1
- **新しく書ける 39 口(42 → 81)の内訳**(r2 で柏木の数えに直した。ゲート 2 の P2-5)
  - B2a で型だけで止まっていた口から 35(Key 33・List 2)
  - type+json から 4(List)
- **設計の「約 90 口」より 9 口少ない理由:**柏木は JSON の並びを 14 口と数えた。そのうち `List(<表の型>)` をそのまま jsonb にして書けるようになるのは 4 口だけで、10 口は残る。残りは次の形で、jsonb の穴では書けない
  - 組の並び:`List(#(RosterColumnId, DetailValue))`・`List(#(String, String))`・`List(#(Weekday, ShopTime, ShopTime))`
  - 埋め込みや shopTime を `.map` で変えてから JSON にするもの
  - draft の並び
  - 入力の全部(`notice_inbox_mail`)を JSON にするもの
- 2 つ以上の Service が呼ぶ口は、1 つの Service に宣言して他から import する形で書ける(fixture の `note_create` → `note_edit.tag` で確かめた)
  - 注意:1 つの要求が import した lock の口と自分の lock の口を両方呼ぶと、宣言の止め(Service ごとに 1 つ)には掛からない。runtime は呼びの順に先頭へ並べる(check の `stage:` の行)。この並べ方は、musearch の `lock_reservation_send` の「先頭から続く lock だけ許す」と同じ

## 使った条の番号

- **新しい番号は使っていない。**足した止めは全部、第 63 条(手書きの verb の口)と第 64 条(生成の key.gleam の名)の文言の中に入れた
  - lock が 2 つ・checks の名・checks の SQL・`$n`・root と生成の SQL を指す形・型と module の名の重なりは、第 63 条
  - key の値型の型名の重なりは、第 64 条
- 別の番号に分けるなら第 67 条から取る。B9 も並んで番号を取るので、merge の順で振り直す。分けるときに替えるのは、`manual_verb.gleam` の `conflict` と `clause()`、test の `c63` の 3 か所

## 生成物の差の一覧(基点 `0afa366` と本便の生成器で `gen/fixtures/*` の 32 個を生成、`build/b2b-compare.txt`)

- **宣言の無い 30 個:差 0。**停止コードも 30 個とも同じ
  - article・cms の `public/gleam.toml`・`admin/gleam.toml` だけ違う。これは比べの script が依存の道を基点と作業木に書き替えた分で、生成器の差ではない
- `manual_verb`(B2a の fixture):`src/gen/verbs/note_edit.gleam`・`note_create.gleam` の 1 行目だけ変わる。header が `GENERATED from service.<svc> + server.verbs(<svc>) [sha256:<verbs を含む hash>]` になった(P1-4)。`runtime.mjs` は差 0
- `manual_lock`(新しい fixture):基点は exit 4(`Key(Note)` が表に無い・待ちの行)、本便は exit 0。変わる file は `src/gen/verbs/note_edit.gleam`・`src/gen/runtime.mjs`。基点だけにある file は `_diagnostics.txt`
- 生成物 917 file
- commit した fixture(notes・article・cms)との 1 字比べも check の `unchanged:` で通った。B2a の check と同じく、notes の古い 2 file は外した

## test の数

- 新しい gleeunit の test:`yumemi_016_b2b_test.gleam` の **15 本**
  - check の束 6 本(`yumemi_016_b2b_check.mjs` の 23 行)
  - 第 63 条 8 本:通る形・lock 2 つ・checks の SQL・checks の名と `$n`・root と生成の SQL・Key の Entity と `List(Option)`・型と module の重なり
  - 第 64 条 2 本:key の型名、`server.gleam` の無い app
- check の 23 行:generate 6、build 1、hash 1、request 6、stage 1、failure 3、import 1、unchanged 4
- 直した test(この便で中身が変わったもの)
  - `yumemi_016_b2a_test.gleam`:表の文言(`Key(Note)` と `List(…)・Option(…)`)。待ちの行の test は「行が出ない」へ替えた(名を `lock_and_checks_no_longer_wait_test` に)
  - `yumemi_016_d0_test.gleam`:全部の語の行から B2b を外し、14 → 13。**B9 も待ちの行を 1 つ消すので、2 便目の merge で数え直す**(`gleam test` が落ちるので気づける)
- root の合計:**796**(50 module。基点の 780 に、この便の 15 本と、基点で落ちていた 1 本の分)

## README に足す文の案

> **Hand-written SQL verbs: lock, checks, keys and lists (0.16.0).** A `ManualVerb` with `lock: True` is staged at the head of the transaction — after the locks already staged, before every other statement — wherever the Logic calls it; a Service may declare one. `checks: ["<name>"]` stages `db/queries/<service>/<name>.sql` right after the verb's statement, with the verb's values from `$1` up to the highest `$n` the check uses; if the check returns no row, or a row whose first column is false or NULL, the transaction is rolled back and the request fails with the business failure `<name>` (status from `failures`, else 422). `args` also take `Key(<Entity>)` for an Entity with a generated key (pass `key.<entity>(id)`; the database gets the key's text) and `List(<type>)` of any type in the table (the database gets jsonb; each element of a value type goes through its `encode_<name>` hook, the same as a single value). Write a check whose first column is a boolean — `count(*)>0` or `EXISTS (…)`; a bare `count(*)` returns one non-boolean row and never fails. A mouth that several Services call is declared on one Service and imported from `gen/verbs/<service>` by the others. Two locks in a Service, a check name that is not lowercase snake case, a check reaching past the verb's values, a `query` or check that points at `root.sql` or a generated SQL file, and two imports of the same unqualified name in the generated module stop the generator (rule 63, exit 4); a missing check file is exit 3.

## 確かめたこと

- **root の `gleam test`(通し)は 590 秒で打ち切った**(`build/b2b-test.txt`、exit 124、合否の行無し)。そこで、compile 済みの test module 50 個を 1 つずつ子の node で回した(C4b と同じ形。scratch の `mods.mjs`・`one.mjs`。gleeunit と同じく `*_test` の export を順に呼ぶ)
  - 1 回目:791 passed・7 failures(`build/mods-r1/`)
    - 自分の `key_type_names_overlap_test` 1 件:期待の並びが逆だった。test を直し、単独で 15 passed・0 failures
    - k1a 1・k3 1・block_door 1・failure 2・live2 1 の 6 件:中身は Hex API の rate limit(`build/b2b-failure-check.txt` の `The rate limit for the Hex API has been exceeded`)。5 module を単独で回し直し、k1a 26・k3 21・block_door 6・failure 6・live2 16 passed、どれも 0 failures
  - 最終:**50 module、796 passed・0 failures**(`build/mods/*.txt` の `passed` / `failures` の行の和)
  - `live_on_workerd_test`(`yumemi_live_test`)も通った。4 passed・0 failures
- `node test/yumemi_016_b2b_check.mjs`:ok 23・NG 0(`build/b2b-check.txt`)
- **本物の PostgreSQL 18 で、包んだ確かめの SQL を確かめた**(scratch に `initdb` した使い捨ての cluster。psql の `\bind` で穴を渡した。`build/pg-check.sql`・`build/b2b-pg.txt`)。6 通りとも狙いどおり
  - 真の行:`require_rows` 1 で通る
  - 偽の 1 列目:`ERROR: tag_missing`。同じ transaction の INSERT は取り消された(行の数は commit した 1 のまま)
  - 0 行:`ERROR: note_gone`
  - NULL の 1 列目:落ちる
  - 真偽値でない列の 2 行:通る
  - 真と偽の混じり:落ちる
  - ★ の SQL の頭の `-- ★` の注記の行も、包みの中で通った
- 基点との 1 字比べ:fixture 32 個、生成物 917 file(上)
- 生成した fixture の app を `gleam build` で compile し、esbuild で束ね、`dispatch` に PUT・POST を通した(check の build・request の行)
- `gleam format --check`:この便で足した・触った `.gleam` は通る
  - `emit/runtime.gleam` は基点から 1 行(grant の字)が format とずれていて、`--check` は落ちる。その行は触っていない。`gleam format` が直したのは戻した(他の項の書式の直しをしないため)

## 確かめていないこと

- musearch の `api/` に `Key`・`List`・`lock`・`checks` の宣言を書いて、生成・build していない(追随便 U-B2a)。81 口は script の数えで、1 口ずつ SQL の穴の順まで合うかは見ていない
- 本物の Postgres で見たのは、包んだ確かめの文だけ。生成の要求の全体(lock の `FOR NO KEY UPDATE` の待ち、他の transaction との競合、`40001` のやり直しで lock が先頭のままか)は、偽の DB の並びで見ただけ
- 確かめの `$n` の数えは SQL の字の `$<数字>` の最大。~~字の文字列や注記の中の `$3` も数える~~(r2 で注記と字の外だけにした)。`$1` と `$3` を使って `$2` を使わない SQL は、PostgreSQL の側で落ちる(第 63 条では止めていない)
- ~~`List(…)` の中の値型には、hook `encode_<名>` が通らない~~(r2 で通すようにした。fixture の hook で確かめた)
- Queue・cron の下で lock・checks の口を積む道は通していない
- 1 つの要求で、別の Service から import した lock の口と自分の lock の口を両方呼ぶ形を止めるかどうかは決めていない。runtime の並べは test で見た

---

# r2(ゲート 2 の P1 3 件の裁定と P2 5 件)

基点は BRIEF r2 の commit `c3ecab0`。DDL は無し。触った file は r1 で触った file と、r1 で足した fixture `gen/fixtures/manual_lock` の中の新しい `src/hooks.mjs` だけ。

## 1〜9 の充足

1. **P1-2 `$n` の数え:済**
   - `manual_verb.placeholders` は数える前に、`--` の行の注記(`\n`・`\r\n` まで)、`/* */`(入れ子も)、`'…'`(`''` を含む)、`$tag$…$tag$`(`$$` も)を空白 1 つに替える。`$1` は tag にならない(数字で始まる)。閉じない注記・字は終わりまで外す
   - test(`yumemi_016_b2b_test.gleam`)
     - `placeholders_skip_comments_and_strings_test`:頭の注記の `-- … $1 note の id・$2 札の並び` と本文 `$1` で 1、`'$3 は字'`・`'it''s $4'` で 1、入れ子の `/* */`・`$$…$$`・`$tag$…$tag$` の中の `$5`〜`$9` で 2、`\r\n` で終わる注記で 2
     - `check_with_comment_and_string_holes_test`:args 1 つの lock の口に、頭の注記が `$1 … $2 …`、本文の字が `'$3'` の確かめを付ける。第 63 条の止めは無く、表の行は `checks:[['note_edit/note_seen','note_seen',1]]`
   - **直す前の形で 2 本とも落ちた**(`build/r2-before-p12.txt`):前者は `2 should equal 1`、後者は第 63 条の exit 4「`note_seen.sql が $3 を使う`」。直した後は 2 本とも pass(`build/r2-after-p12.txt`)
2. **P1-3 40P01 のやり直し:済**
   - `runtime.mjs` の `transactionWithRetry` が 40001 と 40P01 をやり直す。回数の上限は今のまま(3 回目で投げる)。lock の文の並べ替え・止めは足していない
   - test:check の `retry:` の 1 行。偽の DB が 1 回目の transaction を 40P01 で落とし、2 回目は同じ文の並びで通って 2xx。gleam の `deadlock_is_retried_test` が見る
3. **P1-5 `List(…)` の中の値型にも hook:済**
   - 生成器:`List(<値型>)` の表の行は `['ja',i,'<名>']`(中が値型でない `List(String)`・`List(Key(…))` は `['ja',i]` のまま)
   - runtime:`'ja'` の 3 つ目があれば、`c.encode` の並びの要素ごとに `encoders[<名>]` を通してから `JSON.stringify`(`jsonEach`)。None は SQL の NULL のまま。生成の verb の `['ja',i]` は 3 つ目が無いので今と同じ
   - fixture:`manual_lock` に hook `encode_note_id`(`src/hooks.mjs`、uuid を大文字に)を足した
   - test:check の `request:` の 1 行。単独の NoteId(`verb/edit_note` の `$1`)と `Option(List(NoteId))` の要素が同じ値(大文字の uuid)で DB へ渡る。既存の行の期待(表の行 `['ja',2,'note_id']`、`tags[0].params[2]`)も替えた
   - README の案に 1 文足した(上の節)
4. **P2-1:済**。上の「`checks` の失敗の符号の決め」の status と Queue・cron の行を直した。`manual_verb.gleam` の頭の注記の status も「今は 422 固定。B13 の表は B9 の merge の後」に合わせた
   - README の案の `(status from failures, else 422)` は publish の時点(B9 の merge の後)の文として残した
5. **P2-2:済**。第 63 条の写しの表の文言は `…・NoteBody・Key(Note) ── Option(…)・List(…)・Option(List(…)) で包んでよい。ほかに yumemi.At・yumemi.NewKey`。b2a・b2b の test の期待も替えた
6. **P2-3:済**。`runtime.mjs` の頭の `verbs` の欄に「`verbs` の表は要求の Service と照らさない ── 口の `<service>` は宣言した Service で、他の Service が `gen/verbs/<service>` を import して呼ぶ」を足した
7. **P2-4:済**。README の案に「確かめの 1 列目は真偽値で書く ── `count(*)>0` か `EXISTS (…)`。`count(*)` だけでは非真偽値の 1 行で決して落ちない」を足した
8. **P2-5:済**。上の「8 musearch の数え直し」の内訳を柏木の数え(B2a で型だけで止まっていた口から 35(Key 33・List 2)、type+json から 4、type+json の 14 口のうち 10 は残る)に直した。81 という数と理由は替えていない
9. **test:済**(下)

## test の数(r2)

- `yumemi_016_b2b_test.gleam`:15 → **18 本**(`$n` の 2 本、deadlock の 1 本)
- check の行:23 → **25 行**(`retry:` 1、`request:` 1)。`lock_first_and_checks_after_the_mouth_test` の数は 7 → 8

## 確かめたこと(r2)

- `node test/yumemi_016_b2b_check.mjs`:**ok 25・NG 0**(`build/r2-b2b-check.txt`)
- `node test/yumemi_016_b2a_check.mjs`:**ok 27・NG 0**(`build/r2-b2a-check.txt`)
- gleam の module(compile 済みの `*_test` を順に呼ぶ。r1 と同じ形の runner)
  - `yumemi_016_b2b_test`:**passed 18 failures 0**(`build/r2-b2b-test.txt`)
  - `yumemi_016_b2a_test`:**passed 15 failures 0**(`build/r2-b2a-test.txt`)
- 直す前の形で落ちること
  - P1-2:上の 1 のとおり
  - P1-3・P1-5:`runtime.mjs` の 2 行(40P01 の条件と `'ja'` の 3 つ目)だけ戻して check を回すと、NG 4 行(`build/r2-b2b-check-old-runtime.txt`):`retry:`(503 `unavailable`)、hook の行、Key と List の行(要素が小文字のまま)、「unavailable が出ない」の行(40P01 の `request.unavailable`)。戻した後に build し直して上の ok 25 を取った
- `gleam format --check`(この便で触った `.gleam` 4 file):exit 0

## 確かめていないこと(r2)

- root の `gleam test` は回していない(BRIEF のとおり)。d0 ほかの module も回していない
- 40P01 は偽の DB の符号で見ただけ。本物の PostgreSQL で 2 つの要求に deadlock を起こしてのやり直しは見ていない
- `$n` の数えは PostgreSQL の字句のうち BRIEF の 4 つだけを外す。`E'…'`(`\'` の escape)と `"…"` の識別子の中の `$n` は今までどおり数える
- hook のある値型の並びは fixture の 1 つ(`encode_note_id`)だけ。musearch の `api/` で書いて生成・build はしていない

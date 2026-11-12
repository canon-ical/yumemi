# ゲート 2 yumemi-016-b2b(柏木 Opus)

B2b のゲート 2 です。依頼が read-only なので、P2 は直さずに書いています。判定は **P0 無し**。P1 が 6 件、P2 が 5 件です。

## P0
無し。lock の並びと確かめの取り消しは、どの道でも transaction ごと戻ります。データの形や入口の順を後から変えられなくする欠陥は見当たりませんでした。

## P1(直さず、贄川さんがサマリに残す)

**P1-1 確かめが落ちたときの status は、`failures` の表を引かず常に 422 です。**
- 入口の `http.mjs:290-293` では、P0001 の status は `error.status ?? 422` だけで決まります。`failureStatus` を引くのは制約違反の行(284)と Logic の Fail(316)だけです。
- 一方、results・README の案・`manual_verb.gleam:13` の注記は「status は B13 の `failures` の表、無ければ 422」と書いています。check の test は表を宣言していないので、この違いが出ません。
- 直し方は 2 つあり、publish 前に鷹野さんの裁定がいります。
  - P0001 のときも `failureStatus(s.record?.name, name)` を引く(1 行。`http.mjs` は B9 の列なので、B9 の merge の後で直す)
  - 文書のほうを「422 固定」に直す

**P1-2 確かめの `$n` の数えが、注記と字の中の `$n` も拾います(`manual_verb.gleam:442`)。**
- 数え違えた数が口の args の数を超えると、exit 4 で止まります(止まる理由の文言は的外れになります)。
- 超えないと、使わない穴を渡すことになります。PostgreSQL は 42P18 で落ち、その口を通る要求はすべて 503 になります。
- 起きやすい形です。★ SQL は頭の注記に `$n` を書くのが慣例で、この便の fixture も `-- … $1 note の id・$2 札の並び` と書いています。
- 直し:数える前に `--` の行、`/* */`、`'…'` を外す(`placeholders` の中だけ)。

**P1-3 1 つの transaction に lock の文が 2 つ以上入る形は止まっていません。掴む順は呼ぶ順です。**
- 第 63 条が止めるのは「1 つの Service に lock の宣言が 2 つ」だけです。次の形は通ります。
  - import した lock の口と、自分の lock の口を両方呼ぶ
  - 同じ lock の口を別の key で 2 回呼ぶ
- 要求 A が x→y、要求 B が y→x の順で掴むと deadlock になります。`transactionWithRetry` がやり直すのは 40001 だけなので、40P01 は 503 になります。
- 全体が取り消されるので、不正な状態は残りません。musearch の `lock_reservation_send` も今同じ形です。
- 次のどれにするかは鷹野さんの裁定です。
  - 40P01 もやり直す
  - runtime で lock の文を key と値の順に並べる
  - 別の key の lock が 2 つ積まれたら止める

**P1-4 Queue・cron で P0001 は「数えない event」として落ちません。**results が挙げた `http.mjs:805` は pageview の行です。
- **Queue:**`worker.mjs:41-42` で `message.retry()` に入ります。`outbox_done` は落ちた transaction の中なので取り消され、sweep が送り直します。いつも落ちる確かめは回り続けます。
- **cron:**`cron.mjs:30-32` で飛ばすのは `conflict` と 40001 だけです。他の符号は投げ直すので、その回の残りの行が走りません。
- ★ の P0001 では前からある振る舞いですが、B2b で宣言から起こせるようになりました。`cron.mjs`・`outbox.mjs` は C5 の列です。C5 はこの扱いを変えていないことを diff で確かめました。

**P1-5 `List(…)` の中の値型には hook `encode_<名>` が通りません。**
- 単独の値型には通るので、同じ値型でも DB へ渡す値が食い違います。
- musearch の `hooks.mjs` には `encode_` が無いので、今の影響はありません。
- ★ SQL が読む値の契約なので、publish 前に「通す」「通さない」を決めて README に書いてください。

**P1-6 B9 との merge(d0 の test):**
- `git merge-tree` で、`test/yumemi_016_d0_test.gleam:214` が衝突しました(注記の行だけ)。
- 両便とも 14 → 13 にしています。両方入った後の正しい数は **12** です。
- 条の番号はぶつかりません。B9 は第 67 条を取り、B2b は新しい番号を使わず第 63・64 条の中に足しています。
- `gen.gleam`・`server.gleam`・`reader/server.gleam` は自動で merge されました。C5 とは衝突しません(exit 0)。

## P2(read-only のため直していません。贄川さんか真壁で)

1. **results の誤り:**Queue・cron の行(P1-4 のとおりに)。status の行も、P1-1 の裁定に合わせて直す。
2. **第 63 条の文言:**`…NoteBody・Key(Note)(List(…)・Option(…) で包んでよい)` は、括弧が `Key(Note)` に付いて読めます。しかも同じ文言で `List(Option(…))` を止めています。「── Option(…)・List(…)・Option(List(…)) で包んでよい」のように分けてください。
3. **`runtime.mjs` の頭の注記:**`verbs` の表は要求の Service と照らさないこと(他の Service から import する口のため)を 1 行で書き留める。今は check の `import:` の行だけがこれを支えています。
4. **README の案:**`count(*)` の確かめは 1 行・非真偽値なので、決して落ちません。「`count(*)>0` か EXISTS で書く」と 1 文足す。
5. **musearch の数えの内訳:**新しく書ける 39 口の内訳は次のとおりです。
   - B2a で型だけで止まっていた口から 35(Key 33・List 2)
   - type+json から 4(List)
   - type+json の 14 口のうち 10 は残ります
   
   results の「14 口のうち 6 口だけ」は、内訳が少しずれています。81 という数と理由はそのまま正しいです。

## 依頼の 8 点への答え

1. **lock の順:**正しく入っています。
   - 口の文は `afterLocks` の位置(先に積んだ lock の後、他の文の前)に入ります。lock の口の確かめにも `lock` の印が付くので、次の lock はその後ろに来ます。
   - 冪等の記録は lock の後ろです。lock の無い app では今と同じ先頭です。
   - `driver.mjs:29` は `x.sql` を送るので、包んだ確かめの SQL がそのまま届きます。
   - deadlock の向きは P1-3 です。
2. **checks:**包みの SQL は、真壁の本物の PostgreSQL 18 の 6 通り(`build/b2b-pg.txt`)を読み、狙いどおりでした。`$n` は P1-2、Queue・cron は P1-4 です。
3. **写しの表:**`er.Key` は `Key(value: String)` なので、`c.encode` で key の字になります。`List` は `JSON.stringify(c.encode)` の jsonb、`Option(List(…))` の None は SQL の NULL です。`List(Option)`・`List(List)`・`Key(Key(…))`、生成の key の無い Entity は第 63 条で止まります(`keys_known`)。
4. **他の Service から import する口:**この形でよいと見ます。
   - 生成の verb も、もともとどの Service からでも呼べます。この形で新しく生まれる認可の穴はありません。
   - 設計の正典にも、この形が書いてあります。
   - check がこの道を test しています。
   - 宣言の止めの意味が import で薄まる点は P1-3 です。
5. **B2a の所見の直し:**
   - P1-2:`back.gleam` の差は `fn` → `pub fn` の 1 行だけです。reader が `back` を import できない理由(輪になる)も確かめました。
   - P1-4:header の hash に verbs の行が入っています。
   - P1-5:型の名と module の名の重なり、key の型の名、root と生成の SQL を指す形が止まります。test もあります。
   - P2-1:`key_name_notes` の頭で `declared` を見ています。
6. **musearch の数え:**同じ数え方で 81 口を再現しました(P2-5)。
7. **宣言しないアプリ:**`build/b2b-compare.txt` を読みました。宣言の無い 30 個は差 0 で、停止コードと `_diagnostics.txt` も同じです。差は compare の script が書き替えた `gleam.toml` だけです。
8. **merge:**P1-6 のとおりです。

## 走らせた検証
- `git diff a45924f..3fb2159` を file ごとに本文まで読みました(`runtime.mjs`・`manual_verb.gleam` の全文・`reader.gleam`・`gen.gleam`・`back.gleam`・test・fixture)。生成物は `build/b2b-fx/manual_lock` の `note_edit.gleam` と表の 2 行を読みました。
- `git merge-tree --write-tree 3fb2159 impl/016-b9`:exit 1。CONFLICT は d0 の test だけです。
- `git merge-tree --write-tree 3fb2159 impl/016-c5`:exit 0。
- `gleam format --check`(この便で触った `.gleam` 全部):exit 0。基点の `emit/runtime.gleam` は exit 1 で、前からのずれと確かめました。
- musearch staging `cbec96fb4` で `count.mjs` と `count_b2b.mjs` を回しました:42 → 81。
- `build/b2b-check.txt` を読みました:ok 23・NG 0。
- `gleam test` と check の script は、依頼のとおり走らせていません(未実行)。

**P0 無し。**以上、贄川さんへ返します。
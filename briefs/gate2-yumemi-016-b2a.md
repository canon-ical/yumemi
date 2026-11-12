# ゲート 2 yumemi-016-b2a(柏木 Opus)

ゲート 2 yumemi-016-b2a(`ca73b94..38279a8`)の所見です。依頼が read-only なので、P2 も直さず commit もしていません。

**判定:P0 無し。**

## P0
無しです。見た 7 点の結果は次のとおりです。

1. **積み方:問題ありません。**
   - 生成の表の行は `'<service>/<name>'` で、生成の verb と同じ `stageVerb` が積みます(`runtime.mjs:429`)。`ctx.stage` が同じ `pending` に呼びの順で入れます。
   - `['at']` は `x.at`、`['id']` は `x.nextId()` です。`ctx.newId` と同じ `ordinal` を使うので、生成の verb と混ぜても列は 1 本です。
   - `reject` の ctx は `seededId(seed,'reject')` から作る別の seed なので、id は重なりません。
   - 1 つの口に `NewKey` が 2 つあっても、`ordinal++` で別の id になります。
   - `manualVerbs`(★ hook の名)は `/` を持てないので、生成の行の名とは重なりません。
2. **値型の写しの表:真壁の表のとおりです。**
   - `Option` の `None` は `encodeValue` の `raw==null` で NULL になります。
   - 値型の名は `encoders` の鍵(`encode_` を外した名)と同じなので、hook を通ります。`encoders` には宣言された `encode_*` が全部入ります(`emit/runtime.gleam:81`)。
3. **第 63・64 条:**
   - 予約語の表は Gleam の予約語と一致し、止めすぎはありません。
   - 第 64 条の判定は `back.keyed_entities` と同じ式で、`io` は Uuid の key のあるときだけです。
   - 止めすぎが 1 件あります(P2-1)。
4. **`SECRET_HMAC` の短い鍵:問題ありません。**
   - 断らず、警告は module の `shortHmac` で isolate に 1 度です。出すのは名と長さだけで、値は出しません。
   - 長さで断る所は他にありません(`rg` で見ました)。
5. **`http_status`:問題ありません。** C4a の `read_failed` の message は `failed (read 200)` で、`fetch failed (NNN)` の正規表現には当たりません。`cause.status` の 200 も外れます。B3 の test が見るのは 403 と 502 だけなので、そのまま通ります。
6. **宣言しないアプリ:差はありません。**
   - `build/b2a-compare.txt` で、29 個とも `changed=[]` で停止コードも同じでした。article の 1 file の違いは checkout の道の字だけです。
   - d0 test は待ちの行が 1 つ減った分だけの直しで、趣旨は変わっていません。`yumemi_target_check.mjs` の 3 通りで同じ digest になる check の趣旨も変わっていません。
7. **merge:** P1-3 に書きます。

## P1(サマリに残してください)

**P1-1(鷹野さんへ)U-B2a の見込み:今の写しの表では `stageManual` は消せません。**
musearch(staging `cbec96fb4`)の `verb_manual.gleam` を、scratch の script で数えました。

- **口の数:**143 口のうち、`Verb(Nil)` が 125、値を返すものが 18 です。
- **今の表で書けるもの:42 口(29%)。**`stageManual` の既定の道と、並べ替えか `at` だけの道です。
- **型だけで止まるもの:41 口。** 大半は `Key(<Entity>)` です。
  - 内訳:`Key(Muse)` 21・`Key(Store)` 13・`Key(MuseSchedule)` 12・`Key(Fan)` 6・`Key(roster.Roster)` 3
  - 表に `Key(<Entity>)` を足すと 33 口ほど増え、約 75 口(52%)になります。足すのは型と import の追加だけです。
- **残りの約 60 口は、表を広げても届きません:**
  - 前半の switch の 40 名:draft を返すもの、封じ・HMAC、lock を先頭に差すもの、R2・purge の副作用、`pending.customers`、`record_page_view`
  - JSON の並び:14 口。runtime には `['ja']` の穴が既にあります。
  - `seed`(`add_staff`・`remove_staff`)、`state.row` が 3 口、定数 1 つ
- **Service をまたぐ口:**143 口のうち 42 口は 2 つ以上の Service が呼びます(`lock_muse_schedule` は 11)。`ManualVerb` は Service ごとの宣言なので、決めることがあります。
  - 1 つの Service に宣言して他から import する:runtime は `<service>/<name>` を `record.name` と照らさないので動きます。
  - Service ごとに書く:207 行になります。
  - どちらでも、SQL は `db/queries/verb/` から `<service>/` へ移ります。

僕の勧めは、B2b に `Key(<Entity>)` を足し、U-B2a の到達点を「既定の道と並べ替えの道を縮める」と読み替えることです。design.v0 の「消える JS:`stageManual` 387 行」は、B2a と B2b の範囲では届きません。

**P1-2 判定を 2 か所で持っています。** `reader.key_name_notes` は `back.keyed_entities` の写しです。C4b の merge の後に `keyed_entities` を pub にして、reader から呼ぶ形に寄せてください。

**P1-3 merge のぶつかり:**`git merge-tree` で試しました。B13 と G2 とは衝突しません。
- **C4b とは `gen.gleam` で 2 か所衝突します。** import の行と `app_queries` の行です。
  - 解き方:import は両方残し、C4b 側の `let app_queries = sql_files(...)` を消します。
  - 消し忘れても、Gleam の let の影で compile は通ります。
- **d0 test の件数:** B2a・B13・C4b の 3 便とも `should.equal(17)` を同じ `16` に替えています。git は衝突なしで `16` を残しますが、3 便が揃うと正しい数は 14 です。2 便目からの merge で数え直してください(`gleam test` が落ちるので気づけます)。

**P1-4 生成の header の hash:** 生成の口の header の hash は、Service・types・entities から作っていて、`server.gleam` の verbs を含みません。規約①「入力が変われば hash が変わる」から外れます。reads の `+ server.reads(...)` と同じ前例です。

**P1-5 止め漏れ(build で落ちる形。条を足すだけで直ります):**
- 生成の口の module で、unqualified な型の名が重なる形を見ていません。
  - 値型の名が `Verb`・`Context`・`Promise`・`Option` のとき
  - app の値型 `PartyId`・`Date` と `yumemi.PartyId`・`yumemi.Date` を同じ Service で一緒に使うとき
  - 第 64 条も、key の型の名 `Key`・`Context`・`Promise` を見ていません。
  - musearch の 140 の値型には、当たる名はありません。
- `query` が生成の読みの SQL(`-- GENERATED`)や `root.sql` を指しても、`sql_files` が全部を返すので「SQL が在る」として通ります。

## P2(read-only の指示のため直していません。贄川さんか真壁でお願いします)

**P2-1 第 64 条が、key.gleam を出さない app まで止めます。**
- key.gleam は、`back.emit` で `app.server.declared` が真の app にしか出ません(`back.gleam:72`)。
- 一方 `reader.key_name_notes` は、`server.gleam` の無い app でも走ります。
- fixture 30 個のうち、`server.gleam` を持つのは 4 個だけです。今の fixture に当たる名は無いので、停止コードは変わっていません。
- `gen.gleam` の注記「宣言の無い app は 1 行も出さない」とも食い違います。
- 直し:`key_name_notes` の頭で `case app.server.declared { False -> [] True -> … }` とし、test を 1 本足します。

## 走らせた検証
- `git diff ca73b94..38279a8` を本文までファイルごとに読みました。fixture の生成物は `build/b2a-fx/manual_verb/src/gen/verbs/*.gleam` と `runtime.mjs` の `verbs` の表を読みました。
- `git merge-tree --write-tree` を `impl/016-b13`・`impl/016-c4b`・`impl/016-g2` と回しました。結果は exit 0・1・0 で、C4b だけ `src/yumemi/gen.gleam` が CONFLICT でした。
- musearch の数えは `/tmp/claude-1000/-home-yumemism-yumemism-repo-yumemi-016-b2a/e02b9547-f346-41f3-84a9-7a9cbfdadb82/scratchpad/count.mjs` で、Service ごとの呼びは `rg` で数えました。
- 真壁の記録は読んで確かめました。`build/b2a-test2.txt` が「727 passed, no failures」、`build/b2a-check.txt` が ok 27・NG 0 です。
- `gleam test` と `node test/yumemi_016_b2a_check.mjs` は、依頼のとおり走らせていません(未実行)。

レビュー完了です。

**P0 無し**
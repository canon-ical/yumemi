柏木:yumemi-016-b3 のゲート 2 を返します。P0 はありません。P1 は 5 件で、贄川さんにサマリへ残してもらう分です。P2 は 3 件見つけましたが、依頼が read-only なので直しておらず、commit もしていません。

## P0
**P0 無し。**表・一意・FK は増えていません。id の値も、`new_<entity>()` を呼ばない要求では基点と同じです。外から見える新しい口は生成の `key.new_<entity>()` だけで、0.16.0 の release 前なので形はまだ変えられます。

## とくに見てほしいと言われた 6 点
1. **id の決まり方:**`newId` は `x.nextId()` を verb の `auto_key` と分け合っていて、通し番号の列は 1 本です(`runtime.mjs:471`・`:512`、`stageVerb` は `:423`)。
   - 呼ばない要求は ordinal が進まず、verb の 1 個目は今までどおり `seededId(seed,0)` です。
   - `reject` は `seededId(seed,'reject')` を seed にした別の列で、元の列とは重なりません(`:549`)。
   - `step` に並行の組み合わせは無いので、呼びの順は揺れません。
   - 冪等キーでのやり直しは、記録した応答を返すだけで Logic は走り直しません。同じ鍵が並んで来たときは 2 本目が一意の制約で rollback します。
   - 同じ id が 2 度出る道は見つかりませんでした。やり直しで id がずれる道は 1 つあり、P1-1 に書きました。
2. **形の読み替え:**`fn(Context) -> Promise(<EntityId>)` を `step.read` で受ける形で問題ありません。
   - `step.read` の引数の型(`step.gleam:31`)と同じで、`step.apply(verb.create_x(..))` と同じ「生の操作を step で包む」形です。
   - Pattern と Text の key に出さない線も正しいです。seed から作る UUID は `c.parse` で Pattern の値型に通りません。
   - 宣言は無くてもよく、key が Uuid の Entity なら出ます。
3. **R0 P1-1(`names.mjs` の modules):**
   - `named()` は namespace を `pending` に積むだけで、読むのは後からです(`codec.mjs:37-47`)。registry が呼ぶ時点は前より遅くなり、循環の途中で読む危険は減りました。
   - `names.mjs` を読むのは registry だけです(`back.gleam:110-146`、2 つは常に一緒に出ます)。consumer のリポにも `gen/names.mjs` を直に読む手書きの殻はありませんでした。
   - `sideEffects: false` を写した束の test は `--minify` を併用していて、型の名の表が束を越えて残るところまで縛っています。wrangler の既定の束は R0 のときと同じで未確認です。
4. **R0 P1-3・P1-5 の test:**
   - framework の一覧の test は、構成子を持つ型の module が一覧に無ければ `missing` を出して落ちます。一覧が読めなかったときの空振りも `listed.length > 15` で防いでいます。
   - `front`・`gate`・`gen`・`kit` を外した理由は妥当です。`src/yumemi/server/*.mjs` は gate と front の module を読み込みません。`sealed`・`schema` には構成子がありません。
   - `eachDue` の 6 行と `hooked` の 2 行は、実物の `cron.mjs` を走らせて数・seed・飛ばし・投げ直しを縛っています。
5. **connector の log の status:**`Number.isInteger` と 100〜599 の範囲で絞っているので、log に出るのは数だけです。秘密や本文の字が入る道はありません。ただ C4a の後に意味がずれます(P1-4)。
6. **merge:**`git merge-tree 29641d3 ba5d023 <branch>` を `impl/016-c4a`・`impl/016-b15b`・`impl/016-g1` の 3 本に掛けて、衝突の印は 0 でした。
   - C4a は `back.gleam` の `shell_text`(基点の 1486〜1549 行付近)を触り、この便の hunk(7〜15・540〜620・785〜880・1642 行)と重なりません。
   - C4a の後の `eachDue` は `targetOf({})` を通りますが、b3 の check は `state.env` を見ないので通るはずです。merge の後に 1 回回してください。

## P1(補足、直さない)
- **P1-1 やり直しで id がずれる道:**outbox と cron は試行のたびに `seed:crypto.randomUUID()` を引きます(`outbox.mjs:76`・`:85`、`cron.mjs:21`・`:36`)。
  - Queue のやり直しでは、`new_<entity>()` の id が試行ごとに変わります。
  - commit は 1 回しか勝たないので、DB の中は無害です。
  - 困るのは boundary の Service(`runtime.mjs:525`、commit の後に受け手へ RPC を送る型)が、その id を RPC に載せる場合です。受け手はその id で重複を除けません。
  - 直すなら outbox の seed を `row.id` から導きます。outbox.mjs はこの便の範囲外です。
- **P1-2 id は秘密ではない:**監査の行(`framework/audit_entry`)は要求の seed を持っています(`runtime.mjs:570`)。監査を読める人は、その要求の `auto_key` と `new_<entity>()` の id を全部計算できます。
  - これは基点からある性質ですが、B3 で id を使える場面が広がります。
  - README に「招待の token や URL に埋める能力の鍵には使わない」と書くべきです。
- **P1-3 design への書き戻し:**design.v0.md の「B3」は `Step(EntityId)` のままです。0.16.0 の release 前に、実際の形(`use id <- step.read(key.new_x())`)を正典に書き戻してください(鷹野さん)。
  - 別の案もあります。`gen/reads` と同じく `then` を受け取って Step を返す形にすれば、書き方は `use id <- key.new_x()` になります。
  - どちらも成り立ちます。僕は今の形で問題ないと見ています。
- **P1-4 C4a の後の http_status 200:**C4a の `aws/call.mjs` は、本文の読み取りに失敗したとき(`read_failed`)も `status: response.status` を付けます(C4a の 71 行)。
  - 応答が 2xx だと、merge の後の log は `reason:'http_status', status:200` になって紛らわしくなります。
  - 字が漏れる心配は無く、紛らわしいだけです。`cause.code==='read_failed'` を除くか、400〜599 だけを取る形にしてください。
- **P1-5 生成の名の衝突:**生成の `key.gleam` で、名がぶつかる場合を reader が止めません。どちらも build で大きな音を立てて落ちるので、黙って壊れることはありません。
  - Entity `x` と `new_x` が両方 Uuid の key を持つと、`new_x` が 2 本できます。
  - Entity の module を `io` にすると、`import yumemi/io` と import の名がぶつかります。`er` も基点から同じ形です。

## P2(未修正、read-only のため)
- `src/yumemi/server/codec.mjs:7`・`:36` の注記が、まだ「`gen/names.mjs` が `named(...)` で足す/読み込みの時に呼ぶ」になっています。今は registry の `$named(...$modules)` が呼びます。
- results の README 案(`briefs/results-yumemi-016-b3.md:66`)にある「a retry of the same request gets the same ids」は事実と違います。
  - seed は要求ごとに新しく引きます(`http.mjs:298`)。同じ id になるのは、同じ seed で走り直したとき(★ の `db_error` hook)だけです。
  - 文案:「an idempotent replay returns the recorded response with the same ids; a new request (or a queue retry) draws new ids」。P1-2 の「秘密ではない」の 1 文も足してください。
- `test/yumemi_016_b3_check.mjs:55` の行の名「(a retry does not change them)」は、実際には同じ seed で同じ id になることを確かめています。名を「(the same seed replays the same ids)」に替えてください。

## 走らせた検証
- `git diff --stat be9da18..ba5d023`:17 file、+574 −39。`git status --short` は空です。
- `git merge-tree` で C4a・B15b・G1 の 3 本と試し merge:衝突の印 0。
- そのほかは `rg` / `sed -n` で次を読みました:`runtime.mjs` の id の列・`reject`・冪等の道、`outbox.mjs` と `cron.mjs` の seed、`codec.mjs` の `named`、`step.gleam` の `read`、`reader.gleam` の auto_key の条件、C4a の `aws/call.mjs` と `cron.mjs`、consumer のリポに `names.mjs` を直に読む殻が無いこと。
- test の回し直し(`gleam test`・`yumemi_016_b3_check.mjs`・`yumemi_016_r0_check.mjs`)は、依頼どおり未実行です。

判定:**P0 無し**

以上、贄川さんへ返します。
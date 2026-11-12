# ゲート 2 yumemi-016-c4b(柏木 Opus)

ゲート 2 yumemi-016-c4b の判定は **P0 無し** です。P1 が 5 件、P2 が 5 件あります。

依頼が「read-only で見る」だったので、P2 も作業木では直さず、commit もしていません(sha は無し)。作業木の `git status` は空で、HEAD は `63190d1` のままです。P2 はどれも数行で直るので、直し方を添えて返します。

## P0
無し。データの形・DDL・認可には触れていません。`targets.json` の形と第 59 条の綴りは外から見える契約ですが、0.16.0 はまだ publish していないので、今なら戻せます。

## P1(サマリに残してください)

**P1-1 曜日の数は止めて、名だけを通すべきです(とくに見てほしいことの 5)。** 僕の答えは「数を全部止めて、SUN〜SAT だけを通す」です。
- 僕の記憶では、Cloudflare の文書も 1 = 日曜〜7 = 土曜で、Scheduler と同じに読みます。ただ同じ文書が「紛らわしいので 3 字の名を使え」と勧めていたはずです。
- WebSearch は許可が無く、文書では確かめられていません。
- 読みがずれると、2 つの指し先で別の日に走ります。C5 の鍵は `(cron, at)` で引くので、週に 2 回、間違った曜日に走ることになり、外からは気づけません。
- 後から締めると、通っていた app が exit 4 で止まります。緩めるのは後からでも壊しません。だから publish の前に締めるのが安全です。
- 欄に 1 つだけ書く `L` も同じです。Scheduler では土曜ですが、Cloudflare での読みは分かりません。これも止めるのを推します(`targets.gleam:323`)。
- 止めると、test の `"0 9 * * 2,4"` と `6#2`、README の案の「1–7 or SUN–SAT」も直すことになります。

**P1-2 framework が決め打ちで読む env の名が表に無く、表だけでは deploy できません(6)。** 重いと見ます。publish の前に足すかを鷹野さんが決める件です。
- `DATABASE_URL` が無いと、全部の要求が落ちます(`driver.mjs:18`)。
- `COOKIE_DOMAIN` が無いと、session の cookie が `Domain=undefined` になります(`http.mjs:88`)。
- `SECRET_HMAC` は `t.secret` で読みますが、`secrets` の並びに入っていないので、Lambda では env の素の字から読みます。
  - 後から `secrets` に入れると、Secrets Manager に無いときは null を返し、env には戻りません。env にだけ置いた deploy は、そこで 503 になります。
  - だから置き場所は publish の前に決める必要があります。
- `DATABASE_URL` は env から直に読むので、Lambda では password を含む接続の字が素の env に載ります。これも設計の課題として残してください。

**P1-3 版の印の hash に入れ漏れがあります(4)。** ★ と生成物は入っていて、`build.mjs`・`targets.json`・面を外したのも、`back_hash` と頭の印を替えていないのも正しいです。ただ、次の 3 つは見分けられません。
- 依存の版(`manifest.toml`)── gear や kit の版だけを上げた待機の側
- yumemi の runtime の JS だけの直し ── `release` の値は `input` に入っていません
- ★ が import する `.json` などの、script でない file

足すのは後からでも値が替わるだけで済むので、P1 にします。

**P1-4 応答の本文の上限の決めは、今の形を推しません(2)。**
- 長さの分からない本文を上限の手前で止めて `stream.end()` すると、正しく閉じた 200 に見える、切れた本文が届きます。client には見分けられず、cache に乗る恐れもあります。殻では切らず、Lambda 側の上限に任せる方を推します。
- 20 MiB は真壁の記憶の値です。僕の記憶では、2025 年に 200 MB まで上がっています(これも確かめていません)。
- `content-length` が上限を越える HEAD も 413 になります。

**P1-5 実機では確かめていないものです。** C8 の前の PoC で見てください。
- 空の chunk を先に書いた後に、本文が続く形。読んだ限りでは、prelude を書くきっかけになるだけで、害は無いと見ます。
- SQS の全件 `batchItemFailures` の再配達。
- Scheduler で投げたときの log。

偽の `awslambda` は実機の 2 つの振る舞いを PoC P4 のとおりに写していて、直す前の殻で NG 16・ok 1 になるのも確かめました。

**ほかの点は是としました。**
- Function URL で `app.fetch` が投げたら 500 にする真壁の決めは妥当です。今のままだと 200 の空に化けるためです。
- Scheduler と知らない event の投げを log の 1 行にする形は、鷹野さんの裁定どおりです。
- `lambdaApp` は Workers の `handlers` と同じ順に動きます(health → dispatch → 202 か outbox の後に `t.after(sweep)`)。`crons` に無い式は `scheduled` の前で止まります。
- framework の集計の式 `0 1 * * *` を `crons` に足したのも正しいです。
- viewer-request の Function は毎回 Host から上書きし、Host が無ければ消します。viewer の値は通りません。

## P2(直していません。直し方を添えます)

- **P2-1 `drain` の待ちで handler が止まったまま残ります(2、再現した)。** `lambda.mjs:145`
  - stream が本文の途中で閉じるか落ちると、次の `write` が false を返します。`drained` はもう出た event を待つので、timeout まで返らず、`finally` の `drain(works)` も走りません。
  - 再現:scratchpad の `/tmp/claude-1000/-home-yumemism-yumemism-repo-yumemi-016-c4b/bdb5542a-c6eb-42fb-8a33-afb2edcfc472/scratchpad/hang.mjs` を build の `lambda.mjs` に当てると、`destroy HANG(2s)`・`error HANG(2s)` になりました。
  - 直し:write の前と `drained` の後で `if(stream.destroyed||stream.writableEnded){reader.cancel().catch(()=>{});return;}` を見ます。この 1 行を足した写しでは、どちらも `returned` になりました。
- **P2-2 Function URL の catch が `TargetError` の 503 を 500 にしています(`:89`)。** `t.secret('YUMEMI_ORIGIN_SECRET')` を読み損ねた場合も 500 になり、design の「`TargetError` は status 503」とずれます。`error instanceof TargetError?error.status:500` で直ります。
- **P2-3 失敗の log の `name` と `reason` を字で確かめていません(`:77`、`code` は確かめている)。** 直し:`name` は字のときだけ載せます。`reason` は殻が自分で付ける `'unknown_cron'` だけを載せます。cron の道では、仕事が投げたものの `.reason` がそのまま載るためです。
- **P2-4 CloudFront の path の並びです(`lambda.gleam:243`)。** `/api/*` が `/api/_yumemi/live` より前にあります。台本が並びの順に behavior を作ると、live に届きません。狭い順(live → media → 長い prefix)に並べ、「上から先に当たる」の注を 1 行足します。Scheduler の timezone(`UTC`)も表に 1 欄足すと誤りを防げます。
- **P2-5 警告の頭の名です(`gen.gleam:392`)。** README の呼び方 `cd api && gleam run -m yumemi/gen -- . ..` では `dir_name(".")` が `app` になり、results の「musearch なら `api`」と合いません。path を解いてから最後の名を取れば直ります。results 側の書き方の揺れでもあります。
- 併せて:`lambda.mjs:42` の注は「AWS の文書の値」ですが、results では「記憶の値」です。どちらかに揃えてください。

## 宣言しないアプリと、並ぶ便(8・9)
- **宣言しないアプリ:**差は無いと見ます。
  - `Lambda` の無い app では、`lambda_emit.emit` が back の生成物をそのまま返します。
  - ★ の走査もしません。
  - `build_file(t, input, input)` は前と同じ字を書きます。
  - golden の diff の出力は 0 byte でした。
- **G2:**`workers_parts` の呼び方は変わっていません。fixture の `hooks.mjs` を両方の build で走査すると、C4b は `["10:env.MEDIA.get(","15:caches"]`、G2 は `["10:env.MEDIA.get(","15:caches.default"]` でした。警告の文(`env.MEDIA.get(hooks.mjs:10)ほか 1 か所`)と test の期待は、merge の後も変わりません。
- **merge で手で揃える所(鷹野さんへ):**
  - `gen.gleam`:B2a が `let app_queries` を前に移し、同じ `back.emit(…)` の行を書き替えています。B2a の束ね方を残し、C4b 側の `let app_queries` の行を落とします。
  - `yumemi_016_d0_test.gleam`:C4b・B2a・B13 の 3 つとも `should.equal(17)` を 16 に替えています。3 つ入った後は 14 です。

## 走らせて確かめたもの
- `git diff --stat 70a9bd5..63190d1`:91 file、+4582 −61。
- build の `lambda.mjs` と src は同じ字(`diff -q` で差無し)。
- 上の hang の再現と、直した写しでの確かめ(P2-1)。
- G2 と C4b の走査の比べ(上の 2 行)。
- `build/c4b-lambda-before.txt`:NG 16・ok 1。ok の 1 件は「ちょうど上限の本文は全部届く」。
- `gleam test` は、依頼のとおり回し直していません。

**P0 無し**

以上、贄川さんへ返します。
# ゲート 2 yumemi-016-c10(柏木 Opus)

yumemi-016-c10 のゲート 2 は **P0 無し**です。依頼が read-only なので作業木には書いていません。P2 も直していません。作業木は `c00c629` のままで、`git status --short` は空です。

## P0

P0 無し。

## 依頼の 6 点

1. **やり直しの穴は閉じました。**
   - **署名の字:**`yumemi-system-v2\n時刻\nnonce\nPOST\npath\n本文の sha256` です(`system.mjs:65`)。
   - **v1 は受けません:**`^v2=` と nonce の 32 字の hex に当たらない要求は `unsigned` で断ります(`system.mjs:102`)。
   - **確かめの順:**鍵 → 署名と時刻 → 表(`:170`)→ 口の有無、の順です。署名の合わない要求は表に触れません。
   - **2 回目の断り:**同じ nonce の 2 回目は `:175` で 401 `replay` になります。
   - **表に届かないとき:**`database()` の投げも含めて try の内側で拾い、503 を返します。口は走りません。表を当てる前の 42P01 も同じ道で 503 になります。
   - **時計のずれ:**流し直しを窓の内に通すには、受けの側どうしの時計が 300 秒を越えてずれる必要があります。
     - 行の `at` を署名の時刻にしたので、呼ぶ側の時計のずれは効きません。
     - 行が消えるのは受けの今が `T+600` を越えてから、流し直しが通るのは受けの今が `T+300` 以内のときだけです。
     - 掃除の境も行の時刻も app の時計から取っており、DB の `now()` を混ぜていません。
     - 同じ nonce が同時に 2 本来ても、主キーで 1 本だけが通ります。
     - 同じ nonce が違う時刻で入ることも、署名が時刻を縛るので起きません。
   - **再送は無い:**`readOnly` はこの文を書きに数えます(scratchpad で確かめて false)。`ctx.call` も `systemCall` も再送しないので、正しい呼びが自分の nonce で `replay` に化ける道もありません。
2. **DDL は良い形です。**
   - 形:主キー `nonce`、索引 `system_nonce_at`。全部 `IF NOT EXISTS` です。
   - 出す条件 `signed`(`back.gleam:1507`)は `systems` か `Lambda` で、`systemHttp` を出す条件と一致します。Workers の殻は `declared || with_app`、Lambda の殻は `Lambda` のときです。
   - 殻は `run`・`database` を常に import し、`observe` も `system` より前にあります。読み込みのときに名が無くて落ちる形はありません。
   - 当てる前の 503 は 1 のとおりです。
3. **service binding だけを使う形になっています**(`system.mjs:312`)。
   - 真壁の workerd の出力では、R2・KV・DO の namespace は `fetch` が undefined、Fetcher は function でした。
   - binding でも `fetch` を持つもの(mTLS・Browser・ASSETS)は判定を通ります。ただしその RPC は値を返さずに投げるので、閉じる側に倒れます。
   - Secret Store は下の P1-2 です。
4. **checks の止めと受けの log は良い形です。**
   - 第 63 条の止めは、字が全く同じ `conflict` のときだけです。
   - log の出所:`outbox.mjs:129` で同じ error を WeakMap に覚え、`worker.mjs:48` と `lambda.mjs:181` がそれを引きます。
   - error を包み直す道もありません。runtime の `throw cause`・40001 の再試行・Neon の `transport` は、どれも元の error を投げます。
   - log の欄は `yumemi, kind, id, attempts` だけで、値は出ません。
   - SQS の数は `lambda.mjs:293` で字を数にしています。数の無い record には欄を付けません。
   - 閾値 3 は妥当です。Queues の `max_retries` の既定 3 では、5 にすると 1 度も出ません。
5. **宣言しない app は変わりません。**
   - golden の差は `challenge` と `lambda_target` だけでした(`build/c10-golden-diff.txt`)。
   - `systemEntrypoint` と `appSystem` の RPC は diff に入っていません。`worker.mjs` で変えたのは queue の 1 行だけです。
6. **ぶつかる所は機械的な衝突だけです。**
   - `release/0.16.0`(`5eb3d00`)と merge-tree すると、`back.gleam` の 5 か所が B6 の `counter_*` とぶつかります。両方を残せば済みます。
   - 2 つの fixture の `build.mjs`・`targets.json` の `input` もぶつかります。merge の後に生成し直してください。
   - `lambda.mjs` は自動で合いました。
   - B1c は衝突がありません。B11a はまだ BRIEF だけで、その BRIEF も `outbox`・`system.mjs` を C10 の列としています。
   - 触ってはいけない `http.mjs`・`live.mjs`・`runtime.mjs`・`gen_ffi.mjs` には触れていません。

## P1(直していません。贄川さん、サマリに残してください)

- **P1-1 署名の字に呼ぶ先(host か app の名)が入っていません。**
  - nonce の表は受けの DB ごとにあります。同じ鍵を持つ 2 つの受け、たとえば staging と production、IdP が鍵を使い回した app どうしの間では、5 分の内の流し直しが通ります。
  - これは C9 の P1-2(鍵は app ごとに別の値にする)の運用で塞がる件です。
  - ただ、字を変えて済むのは publish 前のいまだけです。後から入れると v3 になり、IdP の呼び手と版を並べて走らせる必要が出ます。入れるかどうかは鷹野さんの判断が要ります。
- **P1-2(C9 の P1-B の残り)Secret Store の binding の形は workerd の上で確かめていません。**名が重なったときの害がいちばん大きい形なので、staging で一度 `typeof fetch` を見てください。
- **P1-3 README に書くこと。**
  - wrangler の `max_retries` か SQS の `maxReceiveCount` が 3 より小さいと、log は 1 行も出ません。
  - cron の `eachDue` の `conflict` は数えません。
  - (真壁の results の「確かめていないこと」にもあります。)

## P2(read-only のため直していません)

- **P2-1 doc comment がずれました**(`manual_verb.gleam:47-49`)。`/// 写しの表に載る yumemi の型…` の行が、間に入った `conflict_code` に付き、`framework_types` から外れています。`conflict_code` の 2 行を、この行の上に移してください。
- **P2-2 Secret Store を確かめた事実として書いた所が 2 か所あります**(`system.mjs:298` の JSDoc、`test/yumemi_016_c10_check.mjs:9`)。results では「確かめていない」としているので、どちらかを「workerd で確かめたのは R2・KV・DO」に揃えてください。
- **作業木の外:**設計の正典 `design.v0.md:137` が、まだ「nonce の表(DDL)は後の便」と書いています。鷹野さんの持ち物です。

## 走らせたもの

- `git diff --stat c62d4ca..c00c629`:26 file、+927 −50。本文はファイル単位で読みました。
- `readOnly` に `framework/system_nonce_take` の字を渡す script(scratchpad の `ro.mjs`):`false`。書きに数えられ、再試行されません。
- `git merge-tree --write-tree c00c629 release/0.16.0`:6 の衝突のとおりです。
- `git merge-tree c00c629 impl/016-b1c`:衝突なし。
- 読んだ証拠:`build/c10-workerd-bindings.txt`・`build/c10-pg-nonce.txt`・`build/c10-golden-diff.txt`。
- test は依頼のとおり回していません。鷹野さんの c10 の 25 ok と c9 の 79 ok を根拠にしました。

判定:P0 無し

以上、贄川さんへ返します。
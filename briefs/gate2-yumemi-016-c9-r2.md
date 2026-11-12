# ゲート 2(2 回目)yumemi-016-c9 r2(柏木 Opus)

yumemi-016-c9 r2 のゲート 2 は **P0 あり(1 件)** です。鍵の P0-1 は閉じていましたが、consumer の業務の失敗(P1-5)の扱いに新しい P0 が 1 件あります。依頼が read-only なので P2 も直していません。作業木は `9c203ec` のまま、`git status --short` は空です。

## P0

**P0-1 consumer が、CAS に負けた `conflict` も業務の失敗として done にする。同時の書きで負けた Queue の受けが、黙って捨てられる**

- **該当する所**
  - `src/yumemi/server/outbox.mjs:103-108`(r1):`settled` が P0001 を全部 done にする。
  - `src/yumemi/server/runtime.mjs:595`(r2):断りの verb の P0001 をそのまま投げる。断りの verb の CAS の負けも、同じ道で done になる。
- **何が起きるか**
  - verb の CAS の負けは `framework.require_rows(count(*),'conflict')` で、P0001 の `conflict` として投げられる(`verb.gleam:1738` ほか)。
  - consumer が `loadRoot` してから transaction を流すまでの間に、HTTP の要求が同じ root を書くと、この P0001 が出る。
  - 今はこれが done になり、Queue は ack、sweep も送り直さない。前は投げて retry し、新しい root で読み直して通っていた。
  - cron の `eachDue` は `conflict` を分けて、行を次の起床に残している(`cron.mjs:46`)。consumer にはこの分けが無い。
- **確かめた結果**(`/tmp/claude-1000/-home-yumemism-yumemism-repo-yumemi-016-c9/90eb2d2c-ccdb-4255-9899-b5da2a8a1d51/scratchpad/conflict.mjs`)
  - r2:投げずに返り、行は done、log は `{"yumemi":"outbox.failed",…,"reason":"P0001","code":"conflict"}` の 1 行。
  - 基点 `e0e7401`:`conflict` を投げ、行は done にならない(retry に回る)。
- **なぜ不可逆か**:出た後に捨てられた event は戻せません。行は done で、Queue は ack 済みです。「同時実行で不正な状態が残る競合」に当たります。
- **1 回目のゲートで、僕が見落としていました。**r1 の `settled` から入っていた形です。
- **鷹野さん、裁定を。**裁定の字は「業務の失敗(P0001・Fail)は done」で、`conflict` を含むかが決まっていません。
  - **僕の案:**`settled` で、P0001 のうち message が `conflict` のものは投げて retry に回す。cron の「機会を残す」と揃う形です。
  - **案の弱い所:**版付きの kind(`versioned`)で、logic が `args.version` を CAS に渡す作りだと、retry しても通らず DLQ まで回ります。ただ、retry した時に logic が版の食い違いを見て Fail を返せば、done で終わります。

## P1(直さずに、サマリに残してください)

- **P1-1(1 回目から持ち越し)**:5 分の窓の中のやり直しは、まだ断りません(nonce の表が無い)。BRIEF のとおり後の便です。
- **P1-2 IdP の側の鍵の持ち方が決まっていない**
  - HMAC は呼ぶ側と確かめる側で同じ鍵を使い、v1 の署名する字には host が入りません。
  - IdP が全部の app を同じ値の `YUMEMI_APP_SYSTEM_KEY` で呼ぶ置き方をすると、その値を確かめに持つ app のどれでも、他の app の `app/session` を発行できます。
  - 名は app ごとに値を分けられる形なので、不可逆ではありません。IdP の HTTP の呼び手を作る便(design の 524 行)で、「IdP は app ごとに鍵を持つ」と決めてください。
- **P1-3 第 69 条が、app の他の宣言の binding の名との重なりを見ていない**
  - 見ていない名:blobs の R2、KEK・seals、DO の namespace、`<ENTRY>_HOST` ほか(真壁も未確認に挙げている件)。
  - 例:R2 の binding が `FILES` の app で `SystemCall(files, get)` を宣言すると、`typeof === 'object'` の判定を通り、input を key にした R2 の `get` の返りが業務の結果になります。
  - 直し方:`targets.gleam` は `system` を import できるので、止めを `targets.notes` の側へ移せば、`targets.env_rows` を引けます。

## P2(read-only なので直していません。真壁へ)

- **P2-1 `redirect:'error'` を workerd が受けない。merge の前に直す。**(`system.mjs:290`)
  - workerd 2026-09-15 では、`new Request` と `fetch` のどちらも `Invalid redirect value, must be one of "follow" or "manual"` で投げました。
  - そのため、Workers の呼ぶ側が binding を持たずに `<SYSTEM>_URL` へ送る道は、毎回 503 になります。呼ばれる側だけを Lambda に切り替えた組み合わせが通りません。
  - 直し方:`redirect:'manual'` にする。3xx は今の判定のままで投げになります。
  - check は node の fetch で回しているので、ここは拾えません。
- **P2-2 業務の 401 の返り方が、指し先によって割れる**(`system.mjs:296` の `response.status!==401`)
  - Workers の RPC は `{code}` の付いた 401 を `{error, status:401}` の値で返し、HTTP の呼ぶ側は投げます。
  - 署名の断りの 401 は本文が無いので、`{code}` があるかどうかだけで見分けられます。`!==401` は外してよいです。
- **P2-3 第 69 条が、`SystemCall` の口の名を予約の名(`fetch`・`connect` ほか)で止めない**
  - 呼ばれる側はその名を宣言できないので、この呼びは必ず落ちます。生成の時に止めるほうがよいです。
- **P2-4 `YUMEMI_APP_SYSTEM_KEY` とその `_PREVIOUS` の行の注が、読み違えやすい**(`lambda.gleam:261-273`)
  - 今の注は「入口ごとに別の値、…」です。`app` は全部の app で同じ名なので、全部の app で同じ値に揃えてよいと読めます。
  - 「app ごとに別の値(IdP は呼ぶ app ごとに鍵を持つ)」にしてください(P1-2 と同じ件)。
- **P2-5 check の文言が古い**:`test/yumemi_016_c9_check.mjs:79` の文言が、まだ `YUMEMI_SYSTEM_KEY_PREVIOUS` です。

## 依頼の 6 点

1. **P0-1 は閉じました。**本物の `systemHttp`・`httpSystems`・`appMethods` に、入口ごとに別の鍵を置いて流しました(`/tmp/claude-1000/-home-yumemism-yumemism-repo-yumemi-016-c9/90eb2d2c-ccdb-4255-9899-b5da2a8a1d51/scratchpad/p0r2.mjs`)。
   - CRM の鍵と CRM の前の鍵は、`app/session` でも `news_read` でも 401(`mismatch`)。
   - 知らない入口は 401(`unknown`)。
   - path の字を変えた形(`APP`・`%61pp`・`crm_read/../app`)も 401。
   - APP の鍵は `crm_read` では 401。
   - 通ったのは、正しい組み合わせ(CRM の鍵か前の鍵で `crm_read`、APP の鍵で `app/session`)だけです。`issueSession` が受けた party は `['p']` の 1 件で、`victim` には届いていません。
   - 生成の側も揃っています。名から作る鍵の名は入口ごとに別になり(`yumemi_app` も止まる)、受ける表は宣言した入口と `app` だけです。
2. **Workers の HTTP の口:**順は health → system → dispatch で、秘密は env から読んでいます(`envTarget`)。
   - 宣言しない app では `workers_text` が空を返すので、殻は変わりません。31 fixture の差の取り直しはしていません。
   - `Lambda` だけを宣言した app の Workers の殻に `app/*` の HTTP が開くのは、**当**です。IdP が Lambda にあるときに届く道は、これしかありません。鍵が無ければ 401 で閉じ、開くものは Lambda の殻と同じです。
   - 費用は、探りの要求ごとに `system.refused` の log が 1 行出ることだけです。
3. **呼ぶ側:**
   - `https:` だけを受けるのと、`{code}` の無い 4xx を投げるのは、形のとおりです。
   - workerd の上で次のことを確かめました。報告の「確かめていないこと」の 1 つ目は、workerd では通ります。
     - 本物の service binding の stub は `typeof` が `object`
     - 知らない口は、呼び先で `The RPC receiver does not implement the method` と投げる
   - 知らない名・口は、どちらの指し先でも投げに揃っています。
   - `redirect:'error'` は P2-1 のとおり、Workers では効きません。
4. **鍵の受け方:**`live.mjs` の `verifyingKeys` と揃っています。
   - 今の鍵が無い・短いときは断り、前の鍵だけでは通しません。前の鍵が短い・読めないときは 1 行出して、今の鍵だけで続けます。
   - 小さな差が 1 つあります。今の鍵が読めないときの reason が、`unreadable` でなく `key_missing` になります。害はありません。
5. **業務の失敗:**
   - `missingRoot` に当たるのは `runtime.mjs:319`(`loadRoot`)の 1 か所だけで、ほかの 404 は拾いません。
   - P0001 でない DB の失敗は今のまま投げ、connector の失敗は 503 に包まれるので、どちらも retry に回ります。
   - ただし、断りの verb の P0001 に CAS の `conflict` も入ります(P0-1)。
6. **第 69 条:**
   - 止めすぎ:`AWS_`・`LAMBDA_` の頭の止めは広めですが、害はありません。
   - 止め漏れ:P1-3 と P2-3 です。
   - 予約の口の名の並びは、`[a-z][a-z0-9_]*` に当たる WorkerEntrypoint と RPC の stub の名を網羅しています。

## 走らせたもの

- `git diff --stat 0e248dc..9c203ec`:19 file、+840 −201。本文はファイルごとに読みました。
- `node …/scratchpad/p0r2.mjs`:結果は 1 に書いたとおりです。
- `node …/scratchpad/conflict.mjs`:r2 と、`git archive e0e7401` で取り出した基点の両方で走らせました。結果は P0-1 に書いたとおりです。
- `node …/scratchpad/redir/run.mjs`(workerd):`redirect:'error'` で投げました。
- `node …/scratchpad/stub/run.mjs`(workerd):stub の型と、知らない口の投げを見ました。
- `node test/yumemi_016_c9_check.mjs` と gleam の 3 module は未実行です。依頼のとおり、真壁と鷹野さんの 75 ok を根拠にしました。

判定:P0 あり(1 件)

以上、鷹野さんへ返します。
# ゲート 2 yumemi-016-c9(柏木 Opus)

yumemi-016-c9 のゲート 2 の判定は **P0 あり(1 件)** です。依頼が read-only だったので、P2 も直していません。作業木は `8a44054` のまま、`git status --short` は空です。

## P0

**P0-1 鍵が 1 つしかないので、読みの入口を呼ぶ app が、呼ばれる側の `AppSystem` で任意の party の session を発行できる**

- **該当する所**
  - `src/yumemi/server/system.mjs:99`:受ける側は、`app` も B10 の入口も同じ `YUMEMI_SYSTEM_KEY` と `_PREVIOUS` で確かめている。
  - `system.mjs:211-216`:`lambdaSystems` が `app` と入口を 1 つの `systemHttp` に載せている。
  - `system.mjs:235`:呼ぶ側も同じ名の鍵を 1 つ持つだけで、呼ぶ先ごとに分けられない。
  - `src/yumemi/gen/emit/lambda.gleam:259-264`:env の表に「呼ぶ側と呼ばれる側で同じ値」と書いてある。
- **何が起きるか**
  - app X が app Y の `crm_read` を読むには、X の `YUMEMI_SYSTEM_KEY` を Y と同じ値にするしかない。Y の `app/session`・`grant_issue` も同じ鍵で通るので、X は Y の任意の party の session を発行できる。
  - 逆向きも同じです。X の Lambda の殻も同じ鍵で `app/*` を出すので、Y も X の session を発行できる。
  - X が Y と Z の両方を読むと、Y と Z も同じ鍵になる。IdP を含め、繋がった app の全部が 1 つの鍵を共有することになり、どれか 1 つの関数の秘密が漏れれば全部の app で成りすましが利く。
- **確かめた結果**
  - 本物の `systemHttp` と `appMethods` に、B10 の呼び手と同じ鍵で `/api/_yumemi/system/app/session` へ `["victim-party", …]` を署名して流した。
  - 返りは 200 の `{"id":"sess-for-victim-party"}` で、`issueSession` が呼ばれた。
  - 使った script は `/tmp/claude-1000/-home-yumemism-yumemism-repo-yumemi-016-c9/a7b95a12-3010-4d4d-8c0c-d9995d8b9e87/scratchpad/p0.mjs` です。
- **Workers との差**:Workers は service binding の `entrypoint` ごとに能力が分かれ、`CrmRead` の binding しか持たない Worker は `AppSystem` を呼べない。権限が広がるのは Lambda だけです。
- **なぜ不可逆か**:秘密の名、「呼ぶ側と呼ばれる側で同じ値」という置き方、v1 で署名する字(host も呼ばれる側の名も入らない)は、0.16.0 で利用者の配備に載る外の契約です。出た後に分けると、全部の app の鍵を置き直す破壊的な変更になる。
- **鷹野さん、裁定を。**設計の正典(契約の働き 7)が秘密を `YUMEMI_SYSTEM_KEY` の 1 つで書いているので、直し方は僕では決められません。案は次の 3 つです。
  - (a) `AppSystem` の HTTP と B10 の入口で鍵を分ける。受ける側は `app/*` に B10 の鍵を受けない。
  - (b) 呼ぶ側の鍵を呼ぶ先ごとに持つ(`<SYSTEM>_URL` と並べて `<SYSTEM>_KEY`)。こうすれば X が Y と Z を読んでも、Y と Z が同じ鍵にならない。
  - (c) v1 の署名する字に、呼ばれる側の名(host か入口の名)を入れるかを、出す前に決める。
  - どの案でも、第 68 条で `SystemCall(system: "app")` を止める必要がある。今は `systems` の名の `app` だけを止めていて、呼ぶ側の connector の宣言から別の app の `app/session` を呼べる(`src/yumemi/gen/emit/system.gleam:290`)。

## P1(直さずに、サマリに残してください)

- **P1-1 5 分の窓の中のやり直し**:nonce の表を持たないので断らない。
  - B10 は読みだけなので害は小さい。
  - `AppSystem` の `session` は書きで、写した要求を流し直すと、新しく発行された session id が流し直した側に返る。写すには TLS を破る必要がある。
  - nonce の表は後から DDL を足せば入るので P1 にした。P0-1 を直した後も残ります。鷹野さんの判断が要ります。
- **P1-2 呼ぶ側の fetch が redirect を追う**(`system.mjs:241`。指定が無いので follow になる)。
  - 307・308 が返ると、署名の header と本文が別の origin へもう一度送られる。`http:` の `<SYSTEM>_URL` も通してしまう。
  - 鍵そのものは送らないので、漏れるのは input と、その path に 300 秒効く署名だけ。`redirect:'error'` を付けて https だけに絞れば安く塞げる。
- **P1-3 呼ぶ側の 4xx の扱い**(`system.mjs:245`)。
  - yumemi の `{code}` が付かない 4xx(CloudFront・WAF の 403・429、Function URL の 413)を、業務の失敗 `{error:'unavailable', status}` の値として ★ へ返している。基盤の失敗として投げるべきです。
  - 知らない名・口は、Lambda では 404 の値になり、Workers の RPC では投げになる。deploy が食い違ったとき、指し先によって振る舞いが割れる。
- **P1-4 鍵の受け方が `live.mjs` の `verifyingKeys` と揃っていない**(`system.mjs:67-69`)。
  - 今の鍵が無く前の鍵だけがあると、前の鍵だけで通してしまう。live は断る。
  - 前の鍵が 32 字より短いと、全部の要求が 401 `key_short` になる。live は 1 行出して、今の鍵だけで続ける。
- **P1-5 鷹野さんの裁定(P0001・Fail・reject)の外に、まだ回り続ける道がある**。業務の失敗に数えるかは、鷹野さんの判断が要ります。
  - consumer で root の行が消えていると、`loadRoot` の `not_found` 404 になり、retry → DLQ → 毎時の sweep を今も繰り返す。cron の `eachDue` では、その後の行が走らない。
  - `reject` の断りの verb 自身の checks が P0001 を出すと、`runtime.mjs:593` が 503 に包む。P0001 として done にならないので retry に回る。
- **P1-6 Lambda の呼ぶ側から Workers の呼ばれる側へは届かない**。Workers の殻は B10 の HTTP を答えないからです(BRIEF どおり、真壁も「確かめていないこと」に書いている)。指し先の組み合わせを決めるときに要ります。

## P2(依頼が read-only なので直していません。真壁へ)

- **P2-1** 第 68 条が、入口どうしで class の名が重なるのを見ていない。`crm_read`・`crm__read`・`crm_read_` はどれも `CrmRead` になる(`naming.pascal` は `_` で割るだけ)。`shell.mjs` に同じ `export const` が 2 つ出て、bundle で落ちる。
- **P2-2** 第 68 条が、口の名として `WorkerEntrypoint` の予約の名(`fetch`・`connect`・`constructor`・`then`・`dup` など)を止めない。`systemEntrypoint` が `defineProperty` で上書きしてしまう。
- **P2-3** `SystemCall` の名が framework の名とぶつかるのを止めない。
  - `system: "database"` だと `DATABASE_URL` を読む。第 62 条は名の重なりを見ていない。
  - `system: "outbox"` だと binding `OUTBOX` を指す。Queue の `send` は関数なので、口の名が `send` なら Queue へ流れる。
  - binding の判定を `typeof binding === 'object'` に絞れば安く塞げる。

## 依頼の 7 点

1. **署名**
   - 5 行の字、HMAC-SHA256、`same` の比べ、前の鍵は形のとおりでした。
   - 32 字より短い鍵を断るのは、B15b の browser の鍵・live・冪等の鍵と同じ側です。`SECRET_HMAC` を断らないのは、保存した HMAC の像が引けなくなるのを避けるためで、使い捨ての署名の鍵とは理由が違う。食い違いではありません。
   - 401 の log に載るのは reason と、形の合う名・口の名だけで、値は出ない。知らない名・口は、署名を確かめた後に 404 にしている。
2. **入口の主体**
   - `resolved: null` で呼び、句は allow の `System` の句から組んでいる。runtime の側でも `effect` が read かを見ている。返すのは宣言の欄だけ。
   - 第 68 条が allow を `System` の句だけに縛るので、actor の表は `system` になる。
3. **Workers の RPC と Lambda の HTTP**
   - 200・4xx・5xx の返し方は揃っている(P1-3 の 2 点を除く)。
   - `AppSystem` を root の `node_modules` の workerd に載せ、service binding の `entrypoint` から `defineProperty` の口と `systemEntrypoint` を実際に呼んだ。結果は次のとおりです。
     - `session`:`this.env` を持って `issueSession` に届いた
     - `session_read`:`{party}` と null
     - MCP の無い app の `grant_issue`:前と同じく投げる
     - `CrmRead.digest`:200 の本文、410 の `{error, status}`、503 は投げ
   - 真壁の「確かめていないこと」の 1 つ目は、workerd の上では通ります。Cloudflare の実機ではありません。
4. **呼ぶ側**
   - binding を先に見て、無ければ `<SYSTEM>_URL` へ署名だけを送る。鍵そのものは送らない。
   - 外の host に向けたときに漏れるのは、input と、その path に 300 秒効く署名です(P1-2)。
5. **consumer の業務の失敗**
   - `settled` は Fail と P0001 を done にして、投げない。
   - `reject` に `state.eventId` を渡したので、`finish` が `outbox_done` を足し、断りの verb と同じ transaction に入る。
   - `eventId` を置くのは `outbox.mjs` の 2 か所だけなので、HTTP の要求では変わらない。
   - `eachDue` は P0001 の行を飛ばす。`hooked` は変わっていない。
   - DB の失敗はそのまま投げて retry に回る。connector の失敗は `ctx.call` が 503 に包むので、P0001 には化けない。
   - musearch staging の `outbox_get` は `done_at IS NULL` の行しか返さないので、done にした行の 2 回目は来ない。
6. **宣言しない app**
   - `build/c9-golden-diff.txt` で、基点との差は lambda_target の 3 file だけでした。
   - `Lambda` を宣言した app には `app/*` の口が足る。設計のとおりです。
7. **列の取り決めの外**
   - `runtime.mjs` は `reject` の 1 行と注記だけ。
   - `lambda.gleam` は `framework_env` の末尾に 2 行。B8 と同じ所を触るので、merge で字がぶつかりうる。
   - `server.gleam` は触っていない。`reader/server.gleam` は C9 の 2 行と `system_ports` を外しただけ。
   - d0 の test は件数の 13 → 11 と、語ごとの表の 2 行だけ。
   - `http.mjs`・`live.mjs`・`gen_ffi.mjs` は触っていない。
   - 条の番号 68 は、merge の順で振り直すと results に書いてある。

## 走らせたもの

- `git diff --stat e0e7401..8a44054`:23 file、+1707 −66。本文はファイルごとに読んだ。
- `node /tmp/claude-1000/-home-yumemism-yumemism-repo-yumemi-016-c9/a7b95a12-3010-4d4d-8c0c-d9995d8b9e87/scratchpad/p0.mjs`:200 `{"id":"sess-for-victim-party"}`、`issueSession` が受けた party は `['victim-party']`。
- `node /tmp/claude-1000/-home-yumemism-yumemism-repo-yumemi-016-c9/a7b95a12-3010-4d4d-8c0c-d9995d8b9e87/scratchpad/rpc/run.mjs`:workerd の RPC で、結果は 3 に書いたとおり。
- `gleam test` と `node test/yumemi_016_c9_check.mjs` は未実行です。依頼のとおり、真壁と鷹野さんの回し直しを根拠にしました。

判定:P0 あり(1 件)

以上、鷹野さんへ返します。
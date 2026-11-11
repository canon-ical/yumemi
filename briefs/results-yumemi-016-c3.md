# results ── yumemi-016-c3(SigV4 と AWS の口 4 つを、依存なしで runtime に置く)

branch `impl/016-c3`、基点 `83fb233`(release/0.16.0 の brief commit)。真壁 Sonnet(claude-makabe)r1。

## 1〜6 の充足

1. `src/yumemi/server/aws/sigv4.mjs` ── `sign(request, {keyId, secret, sessionToken?, region, service, now})` が
   `authorization`・`x-amz-date`・`x-amz-content-sha256`・(あれば)`x-amz-security-token` を返す。GET・POST・DELETE、本文の SHA-256、
   query は字に戻して RFC 3986 で符号にし直して名・値の順、path は送る形の各区間をもう一度符号にする(S3 以外の規則)。
   署名する header は `request.headers` の全部(小文字・空白を畳む)と host・x-amz-date・x-amz-content-sha256・x-amz-security-token。WebCrypto だけ。 ✔
2. 口 4 つ(`fetch` と `sign` だけ、返りは JSON を読んだ値、失敗は `Error` に `code`・`status`)。共有の 1 本は `aws/call.mjs`(新しい file)。 ✔
   - `aws/sqs.mjs` `sendMessage({queueUrl, body}, creds)`:`AmazonSQS.SendMessage`、JSON の protocol(`x-amz-json-1.0`)。
     送り先と署名の region は queueUrl の host(無ければ creds.region)。botocore が SQS に付ける `x-amzn-query-mode: true` も同じに付けた(誤りの型の名を従来の形に保つ header)
   - `aws/secrets.mjs` `getSecretValue({name}, creds)`:`secretsmanager.GetSecretValue`(`x-amz-json-1.1`)
   - `aws/cloudfront.mjs` `createInvalidation({distributionId, paths, callerReference}, creds)`:REST・XML、署名 region は `us-east-1`、返りは XML から読んだ `{id, status, createTime}`
   - `aws/apigateway.mjs` `postToConnection`・`deleteConnection`(service `execute-api`、署名 region は endpoint の host、無ければ creds.region)。410 は `code: "GoneException"`・`status: 410`
3. `fromEnv(env)`(`sigv4.mjs`):`AWS_ACCESS_KEY_ID`・`AWS_SECRET_ACCESS_KEY`・`AWS_SESSION_TOKEN`・`AWS_REGION`(無ければ `AWS_DEFAULT_REGION`)を `{keyId, secret, sessionToken?, region}` に。鍵か region が無ければ `code: "credentials_missing"` で投げる。 ✔
4. botocore の値:`test/fixtures/sigv4_botocore.json`(botocore 1.44.0 が作った)+ 再生成の script `test/fixtures/make_sigv4_botocore.py`
   (手順は script の冒頭、venv は作業木の外の `~/.cache/yumemi-c3-venv`)。**botocore と比べた件数:署名 12 件**
   - `sign` の入力を手で並べた 7 件:GET(query なし)・GET(query の並べ替え・日本語・`~`・同名の key)・POST 本文あり・POST 本文が日本語と絵文字+session token・GET query+session token・DELETE の符号化した path+token・header の連続空白
   - 口 5 件(SQS・Secrets Manager・CloudFront・`postToConnection`・`deleteConnection`、session token 付き):**要求の URL・header・本文も botocore の serializer が出した値**で、口が組んだ要求がそれと同じ字か(JSON の protocol の本文だけ key の順を保って空白なしに直した。CloudFront の XML は botocore の字そのまま)と、署名が botocore の署名と同じかを縛る。自分の署名と自分の署名を比べてはいない ✔
   - runtime の依存は増やしていない(`gleam.toml`・`package.json` 無変更。botocore は fixture を作る手元の道具だけ) ✔
5. 口の test は偽の `fetch`(AWS に触らない):送った method・URL・header・本文、返りの読み(JSON・XML・空の本文は `null`)、失敗の写し(query 互換の型の名・`__type`・XML の `<Code>`・410 の `GoneException`・型の名が無ければ `http_<status>`・fetch が落ちたら `fetch_failed`)、message に鍵・session token・署名を入れないこと、region の取り方、path の符号化。 ✔
6. `test/yumemi_aws_check.mjs`(1 行 1 件の ok / NG、44 件)・`test/yumemi_aws_test.gleam`・`test/yumemi_aws_test_ffi.mjs`(既存の `*_check.mjs` と `_test_ffi.mjs` の並びと同じ)。 ✔

## test の数

- この便の `yumemi_aws_check.mjs`:**44 件、全部 ok**(sign 9・口 5 件×(要求 2+header 1)+返り 5・口の細部 4・失敗の写し 7・fromEnv 4)。`gleam test` に 1 本(`sigv4_and_the_four_doors_match_botocore_test`)
- 効くかの確認:build 側の `sigv4.mjs` を 5 通りに壊して NG が出るか見た(session token を署名に入れない → 10 件 NG、path を二重に符号にしない → 3 件、query を並べない → 2 件、`x-amz-content-sha256` を署名しない → 14 件、header の連続空白を畳まない → 1 件)。戻して 0 件
- root の `gleam test`(`build/c3-gleam-test2.txt`):**555 passed, 3 failures**(全体 558 本 = 基点の 557 + この便の 1)。3 件はこの便と別:
  - `yumemi_failure_test.generated_failure_page_serves_test`・`yumemi_live2_test.generated_shell_serves_the_fragment_test` ── 生成した面を `gleam build` する段で **Hex API の rate limit**(`The rate limit for the Hex API has been exceeded`)
  - `yumemi_live2_test.live_runtime_in_browsers_test` ── `NG jitter (P1-3)`(ブラウザの待ち時間の散らし、時刻まかせ)。この便の file を触っていない
  - 1 回目は 554 passed・4 failures(Hex の rate limit 4 件)。作業木に `node_modules` が無く 11 件落ちたので `npm ci` を足してから走らせた(`node_modules/` は gitignore)

## README に足す文の案(触っていない)

> **AWS の口(0.16)。** Lambda の指し先のための SigV4 と口 4 つ(SQS `SendMessage`・Secrets Manager `GetSecretValue`・CloudFront `CreateInvalidation`・API Gateway の `@connections`)が `yumemi/server/aws/` にあり、SDK も `aws4fetch` も入れず WebCrypto の `crypto.subtle` と `fetch` だけで書いてある。署名は botocore と同じ値を出すことを test(`test/fixtures/sigv4_botocore.json`、作り直す script は同じ場所)が縛る。鍵は `fromEnv(env)` が Lambda の実行ロールの一時の鍵(`AWS_ACCESS_KEY_ID`・`AWS_SECRET_ACCESS_KEY`・`AWS_SESSION_TOKEN`・`AWS_REGION`)から読み、session token も署名に含める。

## 確かめていないこと

- AWS に実際に要求を送って通るか(brief のとおり触らない)。署名の値の一致は botocore との比べだけで見ている。PoC P10(実機)の仕事
- botocore の署名は SigV4 の本家の実装だが、AWS の側が `@connections` の `=` を含む path や `x-amzn-query-mode` の付いた SQS の要求を受けるかは実機で見ていない
- CloudFront の `Content-Type`:botocore の serializer は付けないので、口も付けていない(AWS の文書の例は `application/xml`)。実機で通るかは未確認
- API Gateway の `postToConnection` の本文は fetch が自動で `content-type: text/plain;charset=UTF-8` を付ける(署名には入れていない。AWS は署名に入っていない header を許す)。実機未確認
- `now` は `creds.now()`(test 用)、無ければ `new Date()`。Lambda の時計のずれは扱っていない
- root の `gleam test` の 3 件(上記、Hex の rate limit 2 件+ブラウザの jitter 1 件)は、この便の変更の外。Hex の rate limit が解けた環境で再実行した結果は見ていない
- 柏木のゲート 2 はこの session では通していない(贄川が起こす)

## ゲート 2(柏木、2026-11-12)

P0 無し。P1 6 件・P2 3 件は `briefs/gate2-yumemi-016-c3.md`。P1-1(AWS の誤りの message に session token が出る道)・P1-2(`code`・`status` の無い素の例外)・P1-3(410 の `GoneException` が header 頼み)は、口を呼ぶ便 C4a の BRIEF に入れて先に直す(鷹野[PDM])。P1-4(query の `+`・`*`・`%7E`・`//`・`user-agent` で botocore と違う)は B11a の presign の便で直す。

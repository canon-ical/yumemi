# BRIEF yumemi-016-c3 ── SigV4 と AWS の口 4 つを、依存なしで runtime に置く

便: yumemi-016-c3(branch `impl/016-c3`、作業木 `~/yumemism_repo/yumemi-016-c3`、基点 `release/0.16.0` = forgejo/main `6908daf` = 0.15.0)
起案: 鷹野[PDM]、2026-11-12

**真壁さんへ(Sonnet)。**新しい file だけの便。止め線は経過 2 時間。commit は `git-as 真壁`。tag・push・publish・`gleam.toml` の version・CHANGELOG・README は触らない。終端で柏木のゲート 2 を 1 回通す。

親ゴール: yumemi の runtime が SDK を入れずに AWS の口を叩ける。署名が botocore と同じ値を出すことを test が縛る。
- 障害: AWS の SDK や `aws4fetch` を入れ、yumemi の依存禁止を破る
- 障害: 署名が 1 字違い、AWS が 403 を返すまで誰も気づかない
- 障害: Lambda の実行ロールの一時の鍵(session token)を署名に含めず、Lambda の上でだけ落ちる

## 現在地

- 設計の正典:`~/canonical/tech/_drafts/yumemi-lambda/design.v0.md` の「契約の働き 3」(SQS)・「5」(Secrets Manager)・「6」(API Gateway の `@connections`)・「9〜11」(CloudFront の invalidation)と、便の割りの C3 の行
- 元にする実物:musearch の `~/yumemism_repo/musearch/api/src/sigv4.mjs`(GET だけ・本文なし・session token なし、WebCrypto、52 行)。`~/yumemism_repo/musearch/api/test/lr-1-relay.test.mjs` が botocore と同じ値を縛っている。写して広げる。musearch のリポは触らない
- yumemi の runtime の外への依存は `@neondatabase/serverless` の 1 つだけ。増やさない

## どこまで

1. `src/yumemi/server/aws/sigv4.mjs`:`sign(request, {keyId, secret, sessionToken?, region, service, now})` が `authorization`・`x-amz-date`・`x-amz-content-sha256`・(あれば)`x-amz-security-token` の header を返す。GET・POST・本文の SHA-256、query の RFC 3986 の並べ、署名する header の選び。WebCrypto(`crypto.subtle`)だけ
2. 口 4 つ(どれも `fetch` と 1 の署名だけで書き、返りは JSON を読んだ値、失敗は `Error` に `code`・`status`):
   - `aws/sqs.mjs` の `sendMessage({queueUrl, body}, creds)`(JSON の protocol、`x-amz-target: AmazonSQS.SendMessage`)
   - `aws/secrets.mjs` の `getSecretValue({name}, creds)`(`secretsmanager.GetSecretValue`)
   - `aws/cloudfront.mjs` の `createInvalidation({distributionId, paths, callerReference}, creds)`(REST・XML の本文、region は `us-east-1`)
   - `aws/apigateway.mjs` の `postToConnection({endpoint, connectionId, data}, creds)` と `deleteConnection`(service `execute-api`)
3. creds の読み:`fromEnv(env)` が `AWS_ACCESS_KEY_ID`・`AWS_SECRET_ACCESS_KEY`・`AWS_SESSION_TOKEN`・`AWS_REGION` を読む(Lambda の実行ロールの一時の鍵)
4. botocore と同じ値を test で縛る:botocore で署名した値を前もって作り、test の fixture に置く(GET・POST・本文あり・session token あり・query あり・4 つの口のそれぞれ 1 件、計 8 件以上)。botocore は runtime の依存にしない。手元の python には botocore が無いので、作業木の外の使い捨ての venv(`python3 -m venv ~/.cache/yumemi-c3-venv && ~/.cache/yumemi-c3-venv/bin/pip install botocore`)で作り、作った script も `test/fixtures/` に残す(再生成の手順として)
5. 口 4 つの test は偽の `fetch` で、送った method・URL・header・本文と、返りの読み・失敗の写しを縛る。AWS には触らない
6. root の `gleam test` と、この便の test が走る形(既存の `test/*_check.mjs` の並びに合わせる)。合否は出力の字で見る

## しないこと

Lambda の殻・`Target` の Lambda の実装(C4a)。SigV4 の口を runtime のどこかから呼ぶこと(呼ぶのは後の便)。AWS に実際に要求を送ること。musearch の `sigv4.mjs` を消すこと(追随便)。

## 失敗例

- IAM の Resource の書き方の誤りで 403 が続き、署名を疑って時間を使った(kimi-relay、`function:<name>` と `function:<name>:*` の併記)── この便は AWS に触らないので、値の一致は botocore との比べだけで見る
- 偽の値で自分の署名と自分の署名を比べる test は何も縛らない。値は必ず botocore で作る

## 返すもの

`briefs/results-yumemi-016-c3.md`(1〜6 の充足、botocore と比べた件数、test の数、README に足す文の案、確かめていないこと)。commit は 1〜3 個。

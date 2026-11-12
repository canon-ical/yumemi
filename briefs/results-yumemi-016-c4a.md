# results yumemi-016-c4a ── Lambda の殻の runtime(`target/lambda.mjs`)

真壁[IM](claude-opus-5-5)、2026-11-12。branch `impl/016-c4a`、基点 `release/0.16.0` の `29641d3`(BRIEF の commit `7f5f677`)。
証跡は `build/c4a-*.txt`(git の外)。

## 1〜8 の充足

| # | 中身 | 状態 | 証跡 |
|---|---|---|---|
| 1 | `lambda(app, options)` が handler を返す。Function URL(payload 2.0)→ `app.fetch`、SQS → `app.deliver`、Scheduler(`{"yumemi":"cron","cron","at"}`)→ `app.scheduled`。どれでもない event は投げる。origin の秘密が合うときだけ `x-forwarded-host`、合わなければ 403 | 済 | `src/yumemi/server/target/lambda.mjs`、check の Function URL・origin・SQS・Scheduler・知らない event の行 |
| 2 | `after`:streamifyResponse の形と、`awslambda` の無い所で応答の前に待つ形の 2 つ | 済(下の「after の形」) | check の after の 6 行 |
| 3 | Lambda の Target:secret(Secrets Manager、5 分持つ、表に無い名は `process.env`)・vars・outbox(SQS)・limit は全部通す・他は null | 済 | check の Target の行 |
| 4 | 生の env を runtime に渡さない。`x.env` は `process.env` の字だけの写し | 済(写しから Target へ戻る印も足した、下) | check の「P1-4」「x.env」の行 |
| 5 | C3 のゲート 2 の P1-1〜3 と P2 3 件 | 済 | `aws/call.mjs`・`aws/apigateway.mjs`、`yumemi_aws_check.mjs` の 8 行を足した(44 → 52) |
| 6 | cron の道で `x.after` を待つ。生成の `scheduled` が cron の仕事に execution を持つ Target を渡す | 済(生成物の差は cron を宣言した app の `shell.mjs` の 3 か所だけ、下) | `yumemi_gen_wgy_test.gleam`、`build/c4a-shells-diff.txt` |
| 7 | test | 済:`test/yumemi_016_c4a_check.mjs` 47 行が全部 ok | `build/c4a-check.txt` |
| 8 | root の `gleam test` | **641 passed, 6 failures**。6 件とも Hex API の rate limit で、単独に回し直して 6 件とも通った(下) | `build/c4a-gleam-test2.txt`、`build/c4a-retry-1.txt`・`build/c4a-retry-2.txt` |

### 1. 殻の振り分けと写し

- 振り分け:`version === '2.0'` で `requestContext.http.method` が字 → HTTP。`Records` が空でなく全部 `eventSource === 'aws:sqs'` → SQS。`yumemi === 'cron'` で `cron`・`at` が字 → Scheduler。どれでもなければ `Error('yumemi lambda: unknown event …')` を投げる(空の event、空の `Records`、SNS、`at` の無い cron、payload 1.0、EventBridge の rule の event を test した)
- Request:method は `requestContext.http.method`、URL は `https://<元の host><rawPath>?<rawQueryString>`、header は `headers` をそのまま(`host` と `x-yumemi-origin-secret` は落とす)、`cookies` は `; ` で繋いで `cookie` へ、本文は `isBase64Encoded` なら base64 を解く(GET・HEAD には付けない)
- 元の host:`t.secret('YUMEMI_ORIGIN_SECRET')` と `x-yumemi-origin-secret` を長さの外は時間の変わらない比べで比べる。**次のどれでも 403 で app を呼ばない**:秘密が違う・header が無い・長さ違い・秘密が env にも Secrets Manager にも無い(閉じる向き)・**秘密は合うが `x-forwarded-host` が無い**。最後のは BRIEF に無い私の決めで、Function URL の host に落とすと `http.mjs` の検査 1 で全部 404 になるので、設定の誤りを 403 で早く見せる方を採った
- 返り:`statusCode`、`headers`(`set-cookie` を除く)、`cookies`(`headers.getSetCookie()`)。本文は content-type が字の形(`text/*`・json・xml・javascript・form・`+json`・`+xml`・svg)で UTF-8 として読めれば字、それ以外は base64 と `isBase64Encoded: true`。空の本文は空の字
- SQS:各 record の本文を JSON に読み `{id: messageId, body}` を `deliver` へ。本文の読めない record(JSON でない・`id` が字でない)は `deliver` に渡さず失敗に入れる。返りは `{batchItemFailures: [{itemIdentifier}]}`(読めない record と `deliver` の `retry`)。`deliver` が投げたら handler も投げる(バッチ全体が失敗)
- Scheduler:`app.scheduled({cron, at}, t)` を待って undefined を返す

### 2. after の採った形

**両方を実装した。`awslambda.streamifyResponse` が在れば(Lambda の Node)streaming の形、無ければ(test の node)応答の前に待つ形。**

- streaming の形:handler は `awslambda.streamifyResponse(async (event, responseStream, context) => …)`。HTTP は `awslambda.HttpResponseStream.from(responseStream, {statusCode, headers, cookies})` に本文を書いて `end()` した後、`after` に溜めた仕事を `Promise.allSettled` で待ってから返る。SQS の返りは JSON の字を stream に書いて閉じる
- 応答の前に待つ形:`async (event, context) => 返り`。返りを組んだ後、返す前に溜めた仕事を待つ
- どちらも `finally` で待つので、app が投げても待ってから投げる。待つ間に足された仕事も待ち切る(`while(works.length) await Promise.allSettled(works.splice(0))`)。落ちた仕事は捨てる(after は確かさを担わない)
- test:偽の `awslambda`(`streamifyResponse` と `HttpResponseStream.from` だけ)で順が `end` → `after` → handler の返り、になることを縛った。実物の `awslambda` では回していない
- Lambda の関数 URL の invoke mode を `RESPONSE_STREAM` にするのは deploy の台本(C4b の `targets.json`)の仕事

### 3. Lambda の Target

- `secret(name)`:`options.secrets`(C4b で `targets.json` の `secrets` から渡す)に在る名は Secrets Manager の `GetSecretValue`。実行環境の中で 5 分持つ(`lambda()` の閉包に持つので、同じ実行環境の別の起動でも読み直さない)。5 分の内の同時の読みは 1 回に畳む。`ResourceNotFoundException` と空は null、`SecretString` の無い binary の秘密と読めない時は `TargetError('secret_unreadable')`。読めなかった値は持たず次の呼びで読み直す。表に無い名は `process.env` の字(空は null)
- `vars(name)`:`process.env` の字の写しから
- `outbox`:`options.queueUrl`、無ければ env `YUMEMI_OUTBOX_QUEUE_URL`(**この env の名は私の決め**。C4b が `targets.json` から渡すなら `options.queueUrl` で足りる)。どちらも無ければ null。送りは SQS `SendMessage` に `{"id":<行の id>}` だけ。落ちたら `TargetError('outbox_unsendable')`(原因は `cause`)
- `limit`:**今は全部通す。B6 で Postgres に替える**
- `signal`・`app`・`assets`・`blobs`・`cache`:null(後の便)
- 鍵:`fromEnv(env)`(`AWS_ACCESS_KEY_ID`・`AWS_SECRET_ACCESS_KEY`・`AWS_SESSION_TOKEN`・`AWS_REGION`)を口を呼ぶたびに読む

### 4. 生の env を runtime に渡さない

- 殻は `app.fetch(request, t)` ほかに Target だけを渡す。`t[envOf]`(`x.env`)は `process.env` の字の値だけの凍結した写し
- **写しと `vars` から `AWS_SECRET_ACCESS_KEY`・`AWS_SESSION_TOKEN` を外した**(私の決め。★ に実行ロールの一時の鍵を見せない。`AWS_ACCESS_KEY_ID`・`AWS_REGION` は見せる)。表に無い名の `secret()` でもこの 2 つは null
- 写しは Target を指す印 `targetFor`(`Symbol.for('yumemi.target.for')`、列挙されない欄)を持ち、`target/env.mjs` の `targetOf` は写しを渡されると binding の読みに包まず元の Target を返す。runtime が env を `targetOf` に渡す所(`runtime.mjs:91` の `targetOf(env).secret('SECRET_HMAC')` ほか)に Lambda の写しが届いても、limit が全部通る・outbox が無い・秘密を env から読む、の道に落ちない。`{...x.env}` のように写し直した値は印を持たない(env の字の Target に落ちる)
- cron の道:`cron.mjs` の `eachDue`・`hooked` が仕事の state に `env: t[envOf]`・`target: t` を分けて渡す。前は渡された値をそのまま `env` に入れていたので、Target を渡すと `x.env` が Target になっていた

### 5. C3 のゲート 2 の P1・P2

- P1-1:AWS の誤りの message から `creds.sessionToken` と `creds.secret` を伏せ(`[redacted]`)、200 字で切る(伏せてから切る)。test:署名の合わない 403 の正規化した要求に token を入れた返りと、短い message に token と鍵を入れた返り
- P1-2:`response.text()` の落ちは `code: 'read_failed'`・`status: <status>`(原因は `cause`)。字でも Uint8Array でもない本文は送らずに `code: 'invalid_body'`・`status: null`。ついでに `sign` の落ちも `code: 'sign_failed'`・`status: null` に写した
- P1-3:410 は header・本文に依らず `GoneException`(`call.mjs` の `fixedCodes`)。`apigateway.mjs` の注記を合わせた
- P1-6(BRIEF の外、ついで):字でない `__type`・`code`・`message` は型の名にも message にも使わない(`[object Object]` を出さない)
- P2:使われない `decoder` を消した、`regionOf` の注記を「署名の region を endpoint の host から取る」に、410 の但しは P1-3 で要らなくなった

### 6. 生成物の差(cron を宣言した app の `shell.mjs` だけ)

**指し先を宣言しない app でも、`server.cron` を宣言した app の `shell.mjs` は 3 か所変わる。**cron を宣言しない app は 1 字も変わらない。

```diff
-import { handlers, appSystem, durableObject } from '../../yumemi/yumemi/server/worker.mjs';
+import { handlers, appSystem, durableObject, workersTarget } from '../../yumemi/yumemi/server/worker.mjs';
 …
   const db=database(env,observe);
+  const t=workersTarget(env,execution);
   execution.waitUntil(purgeIdempotency({db,env,run}));
-  if(controller.cron==='0 16 * * *') execution.waitUntil(Promise.all([listArticle(db,env),publishDue(db,env)]));
+  if(controller.cron==='0 16 * * *') execution.waitUntil(Promise.all([listArticle(db,t),publishDue(db,t)]));
```

- `worker.mjs` が `workersTarget` を export する(Workers の殻の中なので、Lambda の束には入らない)
- 比べ方:`gen/fixtures` の 29 app と、article に cron を足した 1 app の back の生成物を、基点の `back.gleam` と今の `back.gleam` で書いて `diff -r`(`build/c4a-shells-diff.txt`)。差は cron の app の `shell.mjs` の上の 3 か所だけ。fixture には cron を宣言した app が無く、fixture の生成物は変わらない(読めた 23 app のうち back を書く 3 app、残りは back の生成物が無いか reader の負の fixture)
- `cron_runtime.mjs`・`queue_runtime.mjs` は変えていない。sweep と `purgeIdempotency` は今までどおり env を受ける
- 振る舞いの差:仕事の `x.after(work)` が `execution.waitUntil(work)` に届く(前は待たれずに流れた)。`x.env` は前と同じ env

## test の数

- `test/yumemi_016_c4a_check.mjs`(新、`yumemi_016_c4a_test.gleam` が 47 行を縛る):import の木 1、Function URL 9、origin 6、SQS と Scheduler と知らない event 5、after 6、Target 15、cron 5。3 か所を壊して落ちることも見た(import に `worker.mjs` を足す → 1 行 NG、`drain` を待たない → after の 4 行 NG、TTL の `<` を `<=` → secret の 3 行 NG)
- `test/yumemi_aws_check.mjs`:44 → 52 行(失敗の写しの直しの 8 行)
- `test/yumemi_gen_wgy_test.gleam`:cron の shell の期待を `(db,t)` に替え、`workersTarget` の行と import の 2 つを足した
- root の `gleam test`(`npm ci` の後):**641 passed, 6 failures**(`build/c4a-gleam-test2.txt`)。`npm ci` の前は 629 passed, 18 failures(esbuild・playwright・workerd の無い分)

### 落ちた 6 件(どれも Hex API の rate limit)

- `yumemi_016_k1a_test.kit_escapes_are_bundled_into_the_face_client_test`
- `yumemi_016_y0_test.path_dependency_faces_generate_test`
- `yumemi_block_door_test.generated_shell_serves_fixed_fragments_test`
- `yumemi_failure_test.generated_failure_page_serves_test`
- `yumemi_failure_test.regenerated_fixtures_without_a_failure_page_match_test`
- `yumemi_mcp_test.http_and_mcp_answer_the_same_test`

どれも生成器の `[exit 1 生成器の不足] public: client Out decoder 用 Gleam build に失敗した (status=1): Resolving versions error: Hex API failure … The rate limit for the Hex API has been exceeded`。6 件を `gleam run -m`(一時の `test/c4a_retry.gleam`、後で消した)で単独に回し直した:

- 1 回目(`build/c4a-retry-1.txt`):`ok k1a kit_escapes` の後、y0 が同じ Hex の rate limit で落ちて止まった
- 2 回目(`build/c4a-retry-2.txt`、k1a を除いた 5 件):`ok y0 path_dependency`・`ok block_door generated_shell`・`ok failure generated_failure_page`・`ok failure regenerated_fixtures`・`ok mcp http_and_mcp`、exit 0
- 全体を 1 回で `no failures` にはできていない(rate limit の下で回し直しはしていない)

## README に足す文の案

`## Deploy` の節(Workers の後)に 1 段落:

> **Lambda (0.16.0).** `yumemi/server/target/lambda.mjs` exports `lambda(app, options)`, which returns one Lambda handler for a Function URL (payload 2.0), an SQS event source and an EventBridge Scheduler schedule whose input is `{"yumemi":"cron","cron":"<the Workers cron expression>","at":"<aws.scheduler.scheduled-time>"}`. Any other event throws. Put the function behind CloudFront: the handler answers 403 unless the `x-yumemi-origin-secret` header equals the secret `YUMEMI_ORIGIN_SECRET`, and only then takes the host from `x-forwarded-host`. Work passed to `x.after` starts when `x.after` is called and is awaited after the response stream is closed (set the Function URL's invoke mode to `RESPONSE_STREAM`); the handler waits for it before returning, and work that fails is dropped. Secrets listed in `options.secrets` are read from Secrets Manager with the execution role's credentials and kept for five minutes. If a read fails, a value read earlier in the same execution environment is returned, even after the five minutes, and a line naming the secret (never its value) is logged; without such a value the read throws. Other names are read from the environment. `x.env` on Lambda is a frozen copy of the string environment without `AWS_SECRET_ACCESS_KEY` and `AWS_SESSION_TOKEN`; bindings (`.get()`, `.send()`, …) do not exist there. Rate limits are not counted on Lambda yet.

## 確かめていないこと

- AWS の実機(偽の fetch・偽の event・偽の `awslambda` だけ)。とくに:
  - 実物の `awslambda.streamifyResponse` と `HttpResponseStream.from` の metadata に `cookies` を渡す形で `set-cookie` が 2 本出るか
  - streamify した関数を SQS・Scheduler(通常の Invoke)から呼んだとき、stream に書いた JSON が handler の返り(`batchItemFailures`)として読まれるか。読まれなければ SQS と Scheduler を別の関数(streamify しない handler)に分ける必要がある ── PoC P4 で見てほしい
  - 本文の上限(P5 の字 約 6MB・binary 約 4.5MB)は殻で切っていない。streaming の返りは 20MB まで
- 字の本文の判定は content-type の形と UTF-8 の読みで決めた。content-type の無い字の本文は base64 で返る(browser には同じ byte が届く)
- `YUMEMI_OUTBOX_QUEUE_URL` の名と、`x-forwarded-host` が無いときの 403、一時の鍵を `x.env` から外したことは私の決め。C4b・鷹野さんの判断で替えてよい
- 4 便のまとめの見直しの P1-3(connector の log の status)は B3、P1-1 は B15b の担当で触っていない
- `gleam format --check` は私の触った file(`back.gleam`・`yumemi_gen_wgy_test.gleam`・`yumemi_016_c4a_test.gleam`・`yumemi_aws_test.gleam`)は通る。基点から整っていない 8 file(`markdown.gleam`・`emit/runtime.gleam` ほか)はそのまま

## r2(ゲート 2 の P2 3 件と P1-1 の裁定)

真壁(Opus、`--p0`)、2026-11-12。触った file は `src/yumemi/server/target/lambda.mjs`・`test/yumemi_016_c4a_check.mjs`・この results だけ。

- **P2-1**(`after`):`after(work){const p=Promise.resolve(work);p.catch(()=>{});works.push(p);}` の形にした。落ちた仕事の受けを溜める時に付けるので、`drain` までに I/O を挟んでも unhandledRejection にならない。check に「`t.after(Promise.reject(..))` → timer で 5ms 待つ → 返る」の行を足した(`unhandledRejection` の listener で数える)。直す前の形(`build/dev` の写しの 1 行だけを戻した)では、この行が `NG … {"status":200,"unhandled":["早く落ちた仕事"]}` になった(`build/c4a-r2-check-old-after.txt`)
- **P2-2**(`readSecret`):`result` が object でない(null・字)なら `TargetError('secret_unreadable')`。200 の空の本文(`call` が null を返す)もこちらに入る。check を 1 行(200 で `"not an object"`)。直す前の形では `NG … ── null`(`build/c4a-r2-check-old-p22.txt`)
- **P2-3**:上の「README に足す文の案」を「starts when `x.after` is called and is awaited after the response stream is closed」に直した。P1-1 の裁定に合わせて、秘密の読みが落ちたときの 1 文も足した
- **P1-1 の裁定**:実行環境ごとに「最後に読めた値」(`known`、名 → 字か null)を持つ。読みが `secret_unreadable` で落ちたとき、最後に読めた値が字なら、5 分を越えていてもそれを返し、`{"yumemi":"secret.stale","name":"<名>","reason":"<AWS の型の名か code>"}` の 1 行を log に出す(値は入れない)。字を持っていなければ今のまま投げる。null(`ResourceNotFoundException`)は今のまま 5 分持ち、`known` も null に替わる ── 消された秘密の古い字を返さないため
  - 落ちた読みは前と同じく `held` に持たず、次の呼びで読み直す(古い値を返している間も、呼びのたびに Secrets Manager を叩く。その分の待ちと log が呼びの数だけ出る)
  - log の口は `options.log`(既定 `console.error`)。test が差す口として足した
  - check を 2 行:持っている時は古い値と log 1 行(log に値と token が入らない)、持っていない時は `secret_unreadable` を投げて log を出さない。前からの「読めなければ secret_unreadable」の行は、持っていない秘密の形に移した(持っている秘密では投げなくなったため)

### 回したもの

- `gleam build --target javascript`:`Compiled in 3.60s`(`build/c4a-r2-build.txt`)
- `node test/yumemi_016_c4a_check.mjs`:`ok` 51 行、`NG` 0 行(`build/c4a-r2-check.txt`)
- `node test/yumemi_aws_check.mjs`:`ok` 52 行、`NG` 0 行(`build/c4a-r2-aws.txt`)
- root の `gleam test` は BRIEF のとおり回していない

### 贄川さん・鷹野さんへ

- **`test/yumemi_016_c4a_test.gleam:22` が check の行の数を 47 で固定している。**r2 で 4 行足して 51 になったので、このままでは `gleam test` のこの test が落ちる。BRIEF の「触らない file」なので直していない。`should.equal(47)` を `51` に替える 1 行(と 12 行目の doc の「計 47 件」)が要る

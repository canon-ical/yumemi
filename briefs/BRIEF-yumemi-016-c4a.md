# BRIEF yumemi-016-c4a ── Lambda の殻の runtime(`target/lambda.mjs`)

便: yumemi-016-c4a(branch `impl/016-c4a`、作業木 `~/yumemism_repo/yumemi-016-c4a`、基点 `release/0.16.0` の `29641d3`)
起案: 鷹野[PDM]、2026-11-12

**真壁さんへ(Opus)。**止め線は経過 2 時間。commit は `git-as 真壁`。tag・push・publish・`gleam.toml` の version・CHANGELOG・README は触らない。**ゲート 2 は鷹野が起こす。真壁は柏木を起こさない。**

親ゴール: Workers が落ちたとき、同じ生成物の app を Lambda の関数で受けられる(router を書き替えるだけで切り替わる)。
- 障害: Lambda の event と Workers の Request の形が違い、app の入口を書き替えないと受けられない
- 障害: 応答の後の仕事(`after`)が Lambda では handler が返った後に切られ、outbox の送りと合図が落ちる
- 障害: AWS の口の失敗の message に一時の鍵(session token)が出て log に残る

## 現在地

- 設計の正典:`~/canonical/tech/_drafts/yumemi-lambda/design.v0.md` の「指し先の契約」「契約の働き 1〜5」(先に読む)。`Target` の形は `src/yumemi/server/target.mjs`
- Workers の実装は `target/workers.mjs`、指し先に依らない env の互換は `target/env.mjs`(C2 で分けた)。AWS の口は `src/yumemi/server/aws/{sigv4,call,sqs,secrets,cloudfront,apigateway}.mjs`(C3、まだどこからも呼ばれていない)
- 庵野の PoC:`~/canonical/tech/_drafts/yumemi-lambda/poc-p1-p2-p5.md`(P5:Function URL の本文の上限は字で約 6MB・バイナリで約 4.5MB、OAC は POST で落ちる)
- 生成の `shell.mjs` の `scheduled` は `src/yumemi/gen/emit/back.gleam:1542` 付近

## どこまで

1. `target/lambda.mjs`:`lambda(app, options)` が `handler(event, context)` を返す。design「契約の働き 1」の 3 つの event(Function URL payload 2.0・SQS・EventBridge Scheduler)を契約の `fetch`・`deliver`・`scheduled` に写す。どれでもない event は投げる。元の host は `x-yumemi-origin-secret` が秘密 `YUMEMI_ORIGIN_SECRET` と合うときだけ `x-forwarded-host` を信じ、合わなければ 403
2. `after`:response streaming(`awslambda.streamifyResponse`)で本文を閉じた後、溜めた Promise を `Promise.allSettled` で handler の中で待つ。`awslambda` が無い所(test の node)では応答の前に待つ形に落ちてよい。どちらの形を採ったかを results に書く
3. Lambda の `Target`:`secret`(Secrets Manager、実行環境の中で 5 分持つ。表に無い名は `process.env` の字)、`vars`(`process.env`)、`outbox`(SQS の `SendMessage`)、`signal`・`app`・`assets`・`blobs`・`cache` は `null`(後の便)、`limit` は今は全部通して results に「B6 で Postgres に替える」と書く。鍵は env の `AWS_ACCESS_KEY_ID`・`AWS_SECRET_ACCESS_KEY`・`AWS_SESSION_TOKEN`
4. **Lambda では生の env を runtime に渡さない**(C2 のゲート 2 の P1-4、`briefs/gate2-yumemi-016-c2.md`)。`target/env.mjs` の binding の読みに Lambda の env が届くと、`limit` が全部通り outbox も無しになる。Lambda の殻は Target だけを渡し、`x.env` は `process.env` の字だけの写しにする
5. C3 のゲート 2 の P1-1〜3(`briefs/gate2-yumemi-016-c3.md`)を口を呼ぶ前に直す:
   - P1-1 AWS の誤りの message から `creds.sessionToken` を伏せる(長さでも切る)。403 の偽の返りで「message に token が出ない」test を足す
   - P1-2 `response.text()` の途中の落ちと、`postToConnection` の字でも Uint8Array でもない `data` が、`code`・`status` の無い素の例外で抜ける。どちらも `code`・`status` を持つ Error に写す
   - P1-3 410 は header が無くても `GoneException` と読む(`call.mjs` で 410 を固定で写す)。`apigateway.mjs:10` の注記を合わせる
   - C3 の P2 の 3 件(`call.mjs:7` の使われない `decoder`、`regionOf` の注記、410 の但し)もついでに直す
6. 4 便のまとめの見直し(`briefs/gate2-yumemi-016-wave1.md`)の P1-2:cron の道で `x.after` が待たれない。生成の `scheduled` が cron の仕事の state に `execution` を渡す形にする(`back.gleam` の scheduled の shell。`runtime.mjs:466` は `state.execution` を既に読む)。**指し先を宣言しないアプリの `shell.mjs` が変わるなら、差を全部 results に挙げる**
7. test:偽の event 3 種(GET・POST の base64 本文・cookie の配列・`set-cookie` 2 本、SQS の部分失敗の `batchItemFailures`、Scheduler の `cron` と `at`)、知らない event が投げること、origin の秘密の合う・合わない、`after` が handler の返りより前に終わること、秘密の 5 分の持ち(時刻を差し替えて)、Lambda の束の import の木に `cloudflare:workers`・`target/workers.mjs`・`worker.mjs` が入らないこと
8. root の `gleam test`。合否は出力の `passed` / `failures` の字で見る。Hex API の失敗(rate limit)で落ちた件は、その module を単独で回し直して通ったことを書く

## しないこと

- `http.mjs`・`live.mjs`・`mcp.mjs`(列 H、B15b が並んで走る)。4 便のまとめの見直しの P1-1(runtime が env を直に読む 4 か所)は B15b が `t.vars` に替える
- `runtime.mjs`・`codec.mjs`・`emit/codec.gleam`・`emit/runtime.gleam`(列 R、B3 が並んで走る)。まとめの見直しの P1-3(connector の log の status)は B3
- `back.gleam` は scheduled の shell(6)だけ。registry の行(`back.gleam:543` 付近)は B3 が触る
- 生成器が `shell.lambda.mjs`・`targets.json` を書くこと、cron の式の写し(C4b)。cron の鍵(C5)。合図の Lambda の実装(C7)
- AWS の実機。偽の fetch と偽の event だけで縛る

## 失敗例

- `test/yumemi_live_check.mjs` の期限の check は 0.15.0 でも負荷の下で揺れる(基点で 4 回中 3 回落ちた)。この便の落ちと取り違えない
- Node.js 24 からは handler が返った後の未解決の Promise を Lambda が待たない。`after` を handler の外で投げっぱなしにしない

## 返すもの

`briefs/results-yumemi-016-c4a.md`(1〜8 の充足、`after` の採った形、生成物の差の一覧、test の数、README に足す文の案、確かめていないこと)。commit は 1〜3 個。

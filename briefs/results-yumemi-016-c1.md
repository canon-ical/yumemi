# results yumemi-016-c1 ── 指し先の契約 `Target` と、Workers の実装

真壁[IM] r1(claude-opus-5-5)、2026-11-12。branch `impl/016-c1`、基点 `6908daf`(0.15.0)。

## 1〜8 の充足

| # | 内容 | 状態 |
|---|---|---|
| 1 | `src/yumemi/server/target.mjs`:`Target` の JSDoc(after・secret・vars・outbox・limit・signal・app・assets、blobs・cache は null)、`TargetError`(`code`・`status: 503`・`connector: 'target'`) | 済 |
| 2 | `src/yumemi/server/target/workers.mjs`:`workersTarget(env, execution)`。`cloudflare:workers` を import するのは `worker.mjs` だけのまま(`target/workers.mjs` は import しない) | 済 |
| 3 | `worker.mjs` の `handlers` が `target: workersTarget(env, execution)` を dispatch・sweep・consume に渡す。名と引数は同じ | 済 |
| 4 | 秘密 5・waitUntil 2・流量 1・合図 2・outbox 1 を Target の読みに替えた(下の一覧)。短い鍵を断る検査は呼ぶ側に残した。`request.cf` は触っていない | 済 |
| 5 | ★ の `x` に `x.after(promise)`・`x.secret(name)`・`x.vars(name)`。`x.env` は残した | 済 |
| 6 | 既存の test が全部通る。生成物の 1 字比べは差 0 | 済 |
| 7 | test:`test/yumemi_target_check.mjs`(33 行)+ `test/yumemi_target_test.gleam`(1 件) | 済 |
| 8 | root の `gleam test`:**558 passed, no failures** | 済 |

## 替えた所(行は HEAD のもの)

秘密(5 か所。全部 `t.secret(name)` へ。「字ならそれ、`.get()` があれば呼ぶ」に揃った):
- `runtime.mjs:91` `labeledHmac`(`SECRET_HMAC`)── 前は `.get()` だけ。無いときは今までどおり `Error('HMAC key is missing')` を投げる
- `runtime.mjs:427` `Sealed` の KEK ── `x.secret(b)`。無ければ `Error('sealing key is missing')`(前は `undefined.get()` の TypeError)
- `http.mjs:85` browser の鍵 ── 無ければ `Error('browser key is missing')`(前は TypeError)。確かめは今までどおり印なし、署名は 503 `unavailable`
- `live.mjs:43` `keyOf`(`YUMEMI_LIVE_KEY`・`_PREVIOUS`)── absent・short・unreadable の分け方は前と同じ
- `http.mjs:643` `idempotencyHashKeyOf`(`IDEMPOTENCY_HASH_KEY`・`_PREVIOUS`)── 同上

waitUntil(2 か所):
- `worker.mjs:25` 書いた要求の sweep → `target.after(sweep(db,target))`
- `http.mjs:561〜563` 合図 → `t.after(live.publish(t,..))`。`t.after` が null(`waitUntil` の無い execution)なら撃たない(前の「binding か waitUntil が無ければ撃たない」のまま)

流量(1 か所):`http.mjs:137` → `t.limit('api_key', digest, perMinute)`。binding の 3 つの名の探しは `target/workers.mjs` へ移した。投げたら今までどおり 503 `connector:'rate_limit'`

合図(2 か所):`live.mjs:145` `publish` → `t.signal.publish(to)`、`http.mjs:578` socket の受け → `t.signal.accept(request, verified)`。`live.mjs` の `bound`・`stub` は消し、`target/workers.mjs` へ。札の有無の判定(`http.mjs:543`・`:558`・`:569`)は `t.signal` の有無

outbox(1 か所):`outbox.mjs:48` → `t.outbox.send({id})`

ほか:`cron.mjs:51` `purgeIdempotency` の `IDEMPOTENCY_RETENTION_HOURS` を `t.vars` で読む。`runtime.mjs:466〜472` ★ の `x` に after・secret・vars

### env を渡す 0.15.0 の呼び方の受け(`targetOf`)

生成の `shell.mjs` を 1 字も変えないため、env を渡す呼び方は `targetOf(value, execution)`(`target/workers.mjs`)が Workers の Target に包む:
- scheduled の `sweep(db,env)`・cron の仕事(`eachDue` → `sweep(db,env)`・`invoke({env})`)・`purgeIdempotency({env})`
- `AppSystem` の `issueGrant(db,this.env,..)` ほか(`labeledHmac`)
- ★ の `signBrowser(env,..)`・`verifyBrowser(env,..)`(musearch `adult_sync.mjs`・`media_cache.mjs`・`turnstile.mjs`)、test の `rt.grantHmac(env,..)`
- 入口(`host` を通らず `execute` を直に呼ぶ道を含む)は `targetIn(s)`(`http.mjs:62`)が初めて読んだときに `s.target` を組む。dispatch の入力の `rateLimiter`(musearch の `2a-4.test.mjs` が差す)は Workers の Target の limit が先に使う

`targetOf` は runtime の側(`http.mjs`・`runtime.mjs`・`outbox.mjs`・`cron.mjs`)から import している。Lambda の束(C2)は Target を渡すので包みは通らないが、module としては `target/workers.mjs` を引く(この module は `cloudflare:workers` を import しないので Node でも読める)。

### 印と x.env の互換

`target()`(`target.mjs`)が Target に `Symbol.for('yumemi.target')` の印と `envOf`(x.env に見せる env)を付けて凍らせる。consume は Target だけを受けるので(生成の `consume=(message,db,env,connectors)` の 3 つ目)、state の env は `t[envOf]` から取る。

### 振る舞いが変わる所(どれも Workers の正常な設定では起きない)

- 秘密が素の字のとき:`SECRET_HMAC`・`Sealed` の KEK・browser の鍵も読めるようになった(前は `.get()` だけ ── 字なら「無い」扱いで落ちた)。設計 design.v0「契約の働き 5」の揃え
- `.get()` が投げた・字でない値を返したとき:`SECRET_HMAC`・browser の鍵・KEK は `TargetError`(503 `upstream_unavailable`、connector `target`)。前は元の例外(503 `unavailable`)。`.get()` が null を返したとき、前は `String(null)` = 鍵 `"null"` で HMAC を取っていた → 今は「無い」(`HMAC key is missing`)
- `IDEMPOTENCY_HASH_KEY` が `.get()` も字も持たない値のとき:log の理由が `absent` → `unreadable`(どちらも 503 で断る)
- 指し先に `outbox` が無いとき(Workers は binding `OUTBOX` が無いとき):sweep は行を取らずに 0 を返す。前は claim してから `env.OUTBOX.send` の TypeError で落ちていた(claim した行は次の sweep の時刻まで待つ)。設計「契約の働き 3」のとおり
- ★ の `x.after` は、待つ所の無い指し先(`waitUntil` の無い execution)では仕事を流して待たない(reject は握る)

## test の数

- `gleam test`:基点 557 件(Hex API の rate limit で 2 件落ちた回あり、再実行で 557 passed)→ この便 **558 passed, no failures**(+1 は `yumemi_target_test.workers_target_test`)。`build/test-3.txt`
- `test/yumemi_target_check.mjs`:33 行 ok、NG 0。`workersTarget` の `after` を「常に関数」に替えた mutation で 4 行が NG になるのを見て戻した
- `test/yumemi_live_check.mjs`(workerd で `handlers` と DO を通す):93 行 ok
- `test/yumemi_idem_check.mjs server`:75 行 ok(途中の版で `execute` を直に呼ぶ道が `s.target` を持たず落ち、`targetIn` で直した)

## 生成物の 1 字比べ

基点 `6908daf` と HEAD を `git archive` で scratchpad に出し、各々の root から `gen/fixtures/` の 29 fixture を `gleam run -m yumemi/gen -- <fx> <fx>` で生成(face に root の esbuild を link)。
- exit code:29 件すべて一致(0 が 11、1 が 1(`sql_unsupported`)、3・4・5 が残り)
- `diff -r -x build -x node_modules`:**差 0**(751 file、うちこの回に生成器が書いた 497、`shell.mjs` 7)

## README に足す文の案(この便では触っていない)

> **Targets (0.16.0).** The runtime no longer reads Workers bindings or `execution` directly. Each request carries a `Target` (`yumemi/server/target.mjs`): `after(promise)` for work after the response, `secret(name)` (a plain string or a Secret Store binding's `.get()`, `null` when absent), `vars(name)`, `outbox`, `limit`, `signal`, `app` and `assets`. On Workers the generated `shell.mjs` is unchanged and builds it with `workersTarget(env, execution)`. Hooks and connectors get `x.after`, `x.secret` and `x.vars`; prefer them over `x.env` and `x.state.execution.waitUntil`, which stay for 0.16.0. `SECRET_HMAC`, the `Sealed` key and the browser key may now be plain secrets as well as Secret Store bindings.

## DDL

無し

## 確かめていないこと

- 実際の Cloudflare(wrangler dev・deploy)の上では走らせていない。workerd の test(`yumemi_live_check.mjs`)と node の偽で見ただけ
- musearch の ★(`x.state.execution.waitUntil`・`signBrowser(env,..)`・`rateLimiter` を差す test)をこの版で走らせていない。読んで、呼び方が残ることだけ確かめた
- runtime に env を直に読む所がまだ残る:`http.mjs` の `COOKIE_DOMAIN`(`sessionCookie`・`browserSetCookie`)・`ISOLATE_MARKER`・入口の host(`s.env[<NAME>_HOST]`)、`mcp.mjs:38` の認可サーバー、`driver.mjs` の `database(env)`、cron の `invoke({env})`。brief の数(秘密 5・waitUntil 2・流量 1・合図 2・outbox 1)の外なので替えていない。`vars` へ寄せるのは C2 以降
- 生成の `shell.mjs` の scheduled の `execution.waitUntil`(`back.gleam:1293`・`:1348`・`:1354`・`:1361`)は生成物を変えないため残した
- `limit` の `name` と `perMinute` は Workers では使わない(binding の設定が持つ)。Lambda の数え方(C2)との突き合わせはしていない

## ゲート 2(柏木、2026-11-12)

P0 無し。P1 6 件は `briefs/gate2-yumemi-016-c1.md`。P1-1(`waitUntil` の無い execution で `target.after` が null になり、`finally` で応答が潰れる)・P1-2(MCP の Bearer と `AppSystem` が env を包み直して `SECRET_HMAC` を読む)・P1-4(runtime の 4 module が `target/workers.mjs` を import し、Lambda の束に入る)は C2・C4a の BRIEF に入れる。P1-3(`SECRET_HMAC` と browser の鍵に最短長の検査が無い)も同じ便で 32 字の検査を足す(鷹野[PDM])。

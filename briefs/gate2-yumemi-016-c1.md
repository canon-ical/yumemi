柏木:ゲート 2(yumemi-016-c1、`23972c9..3f6086f`)の所見です。

## P0
**P0 無し。** データの形・入口の検査の順・外から見える契約に不可逆な変更はありません。

依頼の 6 点は次のとおりです。

1. **fail closed(秘密 5 か所)**:崩れていません。
   - `SECRET_HMAC`(`runtime.mjs:91`):無い・空は `HMAC key is missing` で落ちます。`.get()` が null を返す場合は、前は鍵 `"null"` で HMAC を取っていたのが「無い」になり、より厳しくなりました。
   - KEK(`runtime.mjs:427`):無ければ投げます。字の値が通っても `sealed_ffi.mjs:7` の 32 byte 検査が残ります。
   - browser の鍵(`http.mjs:85`):確かめは `try/catch` で null(印なし)、署名は投げて 503 です。
   - `YUMEMI_LIVE_KEY`・`IDEMPOTENCY_HASH_KEY`:absent・short・unreadable のどれも断り、32 字の検査は呼ぶ側に残っています。冪等は `http.mjs:515` の 503 のままです。
   - 字の値で黙って通るようになった既存の test は見当たりません。`SECRET_HMAC` を差す既存の test(`yumemi_mcp_check.mjs:239`、`yumemi_mcp_fail_closed_check.mjs:46`)は `.get()` の形のままです。
2. **冪等と合図**:HMAC と記録の経路は鍵の読みだけが替わっています。`liveSocket` の順(upgrade → signal → 鍵 → Origin → 札 → accept)は同じで、`accept` の中身も前の `stub(to).fetch(socketRequest(verified))` と同じです。
3. **`after`**:sweep の条件(202 か `writes.wrote()`)は同じです。合図は `t.signal` と `t.after` の両方を見てから撃ち、`x.after` は待つ所が無ければ reject を握って流します。`worker.mjs:25` だけは P1-1 に書きます。
4. **`targetOf` の互換**:`host` が `s={...input}` なので、`target`・`env`・`execution` はそのまま載ります。musearch の `signBrowser(env,..)`・`verifyBrowser(env,..)`・`x.state.execution.waitUntil`(`image_screen.mjs:248`)・`dispatch({..,rateLimiter})`(`2a-4.test.mjs:26`)は、どれも読みで壊れない形です。consume の `state.env` は `t[envOf]` で元の env を指します。
5. **outbox の無い指し先**:`outbox.mjs:41` で `outbox_sweep` を引く前に 0 を返すので、claim は起きません。claim の後に send が落ちる道は 0.15.0 と同じです。
6. **生成物**:diff は `src/yumemi/server/*`・`test/*`・`briefs/*` の 12 file だけで、生成器(`src/yumemi/gen/**`)には触れていません。751 file の 1 字比べは回し直していません。

## P1(サマリに残してください)
- **P1-1 `worker.mjs:25`**:`waitUntil` の無い execution では `target.after` が null で、`finally` の中で TypeError になり応答が潰れます。sweep は先に走り出しています。0.15.0 と同じ振る舞いで、test も意図として固定していますが、`target.mjs` の JSDoc「null なら始めない」とは食い違います。C2 の Lambda の入口でこの形を写さないでください。
- **P1-2 `http.mjs:856`**:MCP の Bearer の `grantHmac(s.env,..)` と `AppSystem` の `this.env` は、`s.target` ではなく env を包み直して `SECRET_HMAC` を読みます。Workers では同じ結果ですが、C2 で Target を渡すとここだけ Workers の読みになります。
- **P1-3 短い鍵**:`SECRET_HMAC` と browser の鍵には最短長の検査がありません(0.15.0 から)。字の値が通るようになったので、wrangler の `vars` に短い字を置いても鍵として通ります。design「契約の働き 5」どおりの変更ですが、live・冪等と同じ 32 字の検査を足す余地があります。
- **P1-4 `target/workers.mjs` への依存**:runtime の 4 module(`http`・`runtime`・`outbox`・`cron`)が `targetOf` のために `target/workers.mjs` を import しています(真壁の報告どおり)。Lambda の束にも Workers の実装が入ります。
- **P1-5 `rateLimiter`**:dispatch の入力に `target` と `rateLimiter` の両方があると、`rateLimiter` は黙って無視されます(`http.mjs:62`)。今その呼び方をする所はありません。
- **P1-6 log の理由(報告に無い差)**:`YUMEMI_LIVE_KEY` の `.get()` が undefined を返すと、log の理由が `unreadable` から `absent` に変わります。どちらも断ります。

## P2
指摘なし。commit はしていません。

## 走らせた検証
- `git diff --stat 23972c9..3f6086f`:12 files、+547 / −78。
- `node test/yumemi_target_check.mjs`:ok 33 行、NG 0。
- `rg` で `live.bound`・`live.stub`・`keyOf(env)` の残りを確認:yumemi の中にも musearch の ★ にも呼び手はありません。
- `git status --short`:作業木は clean です。基点の `~/yumemism_repo/yumemi` に未追跡の `yumemi-fix-bench-findings.patch` が 1 つあります(名前からこの便のものではなさそうですが、由来は未確認)。
- 未実行:root の `gleam test`(依頼どおり)、生成物の 1 字比べ、musearch の test、実際の Cloudflare。

判定:**P0 無し**

以上、贄川さんへ返します。
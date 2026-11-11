柏木:4 便を合わせた状態(`6908daf..257d8d6`、HEAD `257d8d6`)のまとめのゲート 2 の所見です。新しい P0 はありません。前の P1 にも P0 へ上げるものはありません。依頼どおり read-only で見たので、commit はしていません。

## P0

**P0 無し。**
- 4 便が触った file は 1 つも重なりません。merge で合わさって初めて食い違う所も見つかりませんでした(下の 2)。
- DB の形・外から見える URL・応答・cookie は変わっていません。入口の検査の順(1 → 4 → 5 → 9)も 0.15.0 と同じです。
- 不可逆になり得るのは、publish で固まる `server.gleam` の宣言の型だけです。そのうち欄の形が合わないのは `BlobAccess` だけで、これは B11a で差し替えると裁定済みです(既出 D0 P1-1)。

前の P1 で上げないものの理由:
- **C3 P1-1(session token が Error の message に出る)**:口はまだどこからも呼ばれていません。runtime の失敗の log(`connectorFailureDiagnostic`、`runtime.mjs:213-228`)は message を出さず、`safeStack` も 1 行目を捨てて `at …` の行だけを拾います。漏れるのは呼ぶ側が message を自分で log に出すときだけなので、C4a の前に返す P1 のままにします。既出です。
- **C1 P1-3(鍵の最短長)**:素の字の鍵を受けるのは、design「契約の働き 5」で決めた振る舞いです。Workers の runtime は vars と classic secret を見分けられません。P1 のままにします。既出です。
- **Y0 P1-3(lock の読みの fail open)**:K1・G1 がまだ載っていないので、今は誰もこの読みに頼っていません。既出です。

## 便をまたぐ所(依頼の 2)

食い違いは見つかりませんでした。見た組は次のとおりです。

| 組 | 見たこと |
|---|---|
| C1 × D0 | D0 の宣言は、どれも C1 の `Target` の口に写せます(`Challenge.secret`・`Seal.kek`・`Origins.env` は `t.secret`・`t.vars`)。`targets` は 1 つでも書けば exit 1(C2)で止まるので、runtime が Workers 決め打ちのままでも黙っては通りません |
| D0 × runtime | 要件の `Challenged` が runtime に届いた場合も、`unmetRequirement`(`http.mjs:453-460`)が kind の無い同意と読んで 403 `consent_missing` で閉じます(fail closed) |
| C1 × C3 | `fromEnv(env)` は env を直に読みますが、これを呼ぶのは指し先の実装(`target/lambda.mjs`)の側で、runtime が env を読まない形を崩しません |
| Y0 × D0 | `[yumemi] targets` の字(Y0)と `Workers`・`Lambda` の構成子(D0)の対応は、K1・G1 の便で決めます。design 第 55 条は `["workers"]` の小文字です |

## 0.15.0 のアプリ(依頼の 3、musearch staging `cbec96fb4`)

- **生成物:**合わせた生成器で musearch を通した比べは、どの便も持っていませんでした(D0 は esbuild の無い写しで exit 3、Y0 と C1 は fixture だけ)。そこで、生成物に効く差を分けて確かめました。
  - D0 の差 0(api の 1,638 file)は前の所見のとおりです。C1 と C3 は生成器に触れていません。
  - Y0 の差は musearch の入力では空振りします。7 面の `gleam.toml` に path 依存は 0 行、`manifest.toml` に `source = "local"` も 0 行なので、temp の toml と manifest の書き換えは何もしません。yumemi は hex 依存で `root === null` なので、cache の直しにも届きません。
  - 版の照合:7 つの lock で、0.15.0 の正規表現と今の `locked_yumemi` の版は全部 `0.15.0` で一致しました。`locked_packages` の数(13 か 14)も lock の行の数と一致しています。
- **入口の振る舞い:**musearch の殻 `worker_entry.mjs` と、生成の `shell.mjs`・`queue_runtime.mjs` を読みました。
  - 0.15.0 の呼び方(`sweep(db,env)`・`consume(msg,db,env)`・cron の `job(db,env)`)は、どれも `targetOf` が env を Workers の Target に包んで受けます。
  - C1 で消えた `live.mjs` の export(`bound`・`stub`、env を取る `keyOf`)は、musearch の ★ も生成器の出力も使っていません。
  - musearch の ★ が秘密を直に読む所(`turnstile.mjs:61`・`muse_key.mjs:44` ほか)は `x.env` を読むままで、壊れません。
- **秘密の断り:**無い・空・`.get()` が落ちる・字でない、のどれも、前と同じに断る(`absent`/`unreadable`/503/印なし)か、より厳しく断ります。緩んだのは「素の字を鍵として受ける」1 点だけです(C1 P1-3 として既出)。

## 秘密と外への口(依頼の 4)

- `TargetError` の message は `secret_unreadable` の決まった字です。`unavailableLog` は code と name だけを出し、message は SQLSTATE の類のときにしか出しません。
- `idempotency.key_missing` と `live.key_missing` の log に出るのは、鍵の名と理由だけです。
- `sigv4.mjs` と `call.mjs` に `console` の呼びはありません。
- 鍵・署名・token が返りや log に出る道は、C3 P1-1 の 1 本だけです(既出)。

## P1(新しく見つけたもの。直していません)

1. **runtime には、まだ env を直に読む所が 4 つ残っています。**`host` の `<ENTRY>_HOST`(`http.mjs:284`)、`COOKIE_DOMAIN`(`http.mjs:116`)、`ISOLATE_MARKER`(`:209`・`:216`・`:668`)、MCP の metadata(`mcp.mjs:38`)です。
   - C1 の BRIEF が挙げた行の外で、前の所見にもありません(MCP の Bearer の秘密は C1 P1-2 で既出)。
   - Workers では今と同じに動きます。C2 で Target だけを渡し env を渡さないと、`hostFor` が undefined を返し、全要求が 404 になります(閉じる向きです)。
   - C2 は「Lambda でも env を `s.env` に渡す」か「`t.vars` に替える」かを決めてください。
2. **cron の道では `x.after` が待たれません。**生成の `scheduled` が呼ぶ cron の仕事は、state に `execution` が無いまま `targetOf(state.env)` で Target を組みます(`runtime.mjs:466`)。
   - そのため `t.after` は null になり、★ の `x.after(work)` は待たれずに流れます。
   - queue の道(`worker.mjs` が execution を渡す)とは振る舞いが違います。
   - 契約は「after は確かさを担わない」なので壊れはしません。C2 で `scheduled` の Target を組むときに揃えてください。今 `x.after` を使う ★ はありません。
3. **C3 の失敗が、runtime の connector の log で status を持ちません。**`connectorFailureDiagnostic` の `reason` の正規表現(`^([\w.]+) fetch failed \((\d{3})\)$`)は、aws の口の message(`sqs SendMessage failed (403): …`)に合いません。log には `http_status` が出ません。
   - 失敗そのものは、Error に `status` と `code` を持っています。
   - C4a で口を connector に繋ぐときは、正規表現ではなく `cause.status` から取ってください。

## P2(直していません)

- `README.md:624` は、`browser` の `key_binding` を「a Secret Store binding」と書いたままです。C1 からは素の secret も受けます。0.16.0 の README の更新で追従してください。
- C3 の P2 の 3 件(`call.mjs:7` の使われない `decoder`、`regionOf` の注記、410 の但し)は、まだ残っています(既出)。

## 走らせた検証

- `git diff --stat 6908daf..257d8d6`:46 file、+4,077 −124。src は 21 file です。
- build の runtime 10 file(`target`・`workers`・`http`・`runtime`・`live`・`outbox`・`cron`・`worker`・`aws/call`・`aws/sigv4`)は、src と `cmp` で一致しました。
- `node test/yumemi_target_check.mjs`:exit 0、ok 33、NG 0。
- `node test/yumemi_aws_check.mjs`:exit 0、ok 44、NG 0。
- musearch の 7 lock の比べは、build の `gen_ffi.mjs` を node で読み、0.15.0 の正規表現と並べました。7 つとも `same: true` です。
- 作業木の `build/gate2-merged/` に一時の script を置き、比べの後に消しました。`git status --short` は 0 行です。
- 未実行:root の `gleam test`(依頼どおり)、musearch の生成と api の test、AWS と Cloudflare の実機。

判定:**P0 無し**

以上、贄川さんへ返します。
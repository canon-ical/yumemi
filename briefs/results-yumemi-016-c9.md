# results yumemi-016-c9 ── アプリの間の読みの入口(`System`・`SystemCall`、B10)と `AppSystem` を Lambda の署名付きの HTTP に、consumer の業務の失敗を done に

便: yumemi-016-c9(branch `impl/016-c9`、基点 `release/0.16.0` の `bab8c3a`、BRIEF `e0e7401`)
実装: 真壁[IM](claude-makabe、Opus)、2026-11-12

`server.systems` を宣言した app では、生成器が 2 つの口を書きます。Workers は入口ごとの `WorkerEntrypoint`、Lambda は `POST <prefix>/_yumemi/system/<名>/<口>` で、HTTP の口には HMAC の署名が付きます。
`AppSystem` は、Lambda では同じ HTTP の口に `app` の名で載ります。Workers の側は今のまま変えていません。
呼ぶ側の connector の口 `SystemCall` は、Workers では service binding の RPC、Lambda では `<SYSTEM>_URL` への署名付きの POST になります。
Queue・SQS・sweep で受けた行が業務の失敗(Fail・`reject`・P0001)で終わったときは、行を done にして log を 1 行出します。cron の `eachDue` は、その行を飛ばして残りの行を回します。
宣言しない app の生成物は基点と 1 字も変わりません(32 fixture・855 file を `diff -r` して、差は lambda_target だけでした)。

## 1〜7 の充足

| # | 項 | 状態 | 証拠 |
|---|---|---|---|
| 1 | `systems(System)`:Workers の `WorkerEntrypoint` と Lambda の `POST <prefix>/_yumemi/system/<名>/<口>` を両方書く。主体は入口そのもの、口ごとの Service と返す欄は宣言のとおり。待ちの行を外す | 済 | `gen/emit/system.gleam`(新)の `workers_exports`・`lambda_text`、`server/system.mjs`(新)の `systemMethods`・`systemHttp`、`worker.mjs` の `systemEntrypoint`、`reader/server.gleam` の C9 の 2 行を外した。check の「Workers:」「Lambda:」 |
| 2 | `SystemCall`:Workers は service binding、Lambda は `<SYSTEM>_URL` へ署名付きの POST。`targets.json` に `<SYSTEM>_URL`(vars)と `YUMEMI_SYSTEM_KEY`(secret) | 済 | `system.mjs` の `systemCall`、`back.gleam` の `port_text`、`runtime.gleam` の connector の表、`targets.gleam` の `env_rows`、`lambda.gleam` の `framework_env`。check の「呼ぶ側」6 件、`declared_app_writes_both_mouths_test` |
| 3 | 署名:秘密 `YUMEMI_SYSTEM_KEY`、時刻と本文の hash を含める、ずれは 5 分、時間差の無い比べ、断りは 401 と log の 1 行(値は出さない) | 済(形は下) | `system.mjs` の `sign`・`verify`・`systemHttp`。check の「署名:」10 件と「Lambda:」の断りの 5 件 |
| 4 | `AppSystem` も Lambda で 3 の HTTP の口を持つ。Workers は今の `WorkerEntrypoint` のまま | 済 | `system.mjs` の `appMethods`・`lambdaSystems`。`worker.mjs` の `appSystem` は同じ `appMethods` を包む形にした(口の名・引数・返りは同じ)。check の「Workers:AppSystem」2 件、「Lambda:AppSystem」4 件。`yumemi_mcp_check.mjs` の AppSystem の 4 件も通る |
| 5 | consumer の業務の失敗を done に:Queue・sweep は done と log の 1 行で retry に回さない。cron の `eachDue` は飛ばして残りを回す。DB・connector の失敗は今のまま。決まった seed の下で `reject` の 2 回目が主キーでぶつからない test | 済 | `outbox.mjs` の `settled`・`failed`、`runtime.mjs` の `reject` の 1 行、`cron.mjs` の `eachDue`。check の「Queue」「reject」「sweep」「SQS」「cron」12 件 |
| 6 | test:1〜4 を Workers の偽の binding と Lambda の偽の event の両方で。5 の Queue・sweep・cron。宣言しない fixture の golden | 済 | `test/yumemi_016_c9_check.mjs`(57 件)、`test/yumemi_016_c9_test.gleam`(4 件)、`build/c9-golden-diff.txt` |
| 7 | root の `gleam test` | 808 件のうち 801 passed・7 failures。7 件とも Hex API の rate limit で落ちた。module を単独で回し直して通った(下の「test」) | `build/c9-gleam.txt`・`build/c9-mod-*.txt` |

## 署名の形(v1)

- 秘密:`YUMEMI_SYSTEM_KEY`。32 字以上で、呼ぶ側と呼ばれる側に同じ値を置く。鍵を替える間は `YUMEMI_SYSTEM_KEY_PREVIOUS` も受ける(受ける側だけが見る)。Lambda は 2 つとも Secrets Manager から読む(`targets.json` の `secrets`)
- 署名する字:5 行を `\n` で繋ぐ

  ```
  yumemi-system-v1
  <時刻:unix の秒>
  POST
  <path:URL の pathname。query は含めない ── 例 /api/_yumemi/system/crm_read/digest>
  <本文の SHA-256 の hex>
  ```
- 署名:HMAC-SHA256(鍵 = `YUMEMI_SYSTEM_KEY` の UTF-8)を hex(64 字)にする
- header:`x-yumemi-system-time: <秒>`、`x-yumemi-system-signature: v1=<hex>`
- 受ける側の確かめ(`verify`)は次の順で、最初に当たった理由で断る
  1. 鍵が無い(`key_missing`)。鍵が 32 字より短い(`key_short`)
  2. header が無いか形が違う(`unsigned`)
  3. 時刻のずれが 300 秒を越える(`stale`)。前にずれても後ろにずれても同じ
  4. 署名が合わない(`mismatch`)。比べは字の中身で時間の変わらない形(`same`、`target/lambda.mjs` の origin の比べと同じ)。今の鍵と前の鍵の両方と比べる
- path を署名に含めるので、ある口に宛てた署名を別の口(`app/session` など)へ持っていっても通らない
- 断り:本文の無い 401 と、`{"yumemi":"system.refused","system","method","reason"}` の 1 行。名と口の名は `[a-z][a-z0-9_]*` のときだけ載せ、鍵・署名・本文は載せない。知らない名・口は、署名を確かめた後で 404 にする(署名の無い要求には在る名も無い名も同じ 401)
- 本文:口の引数の並びの JSON。B10 の口は `[input]`、`AppSystem` は `["p-1", "2026-12-01T…", 2]` のような位置引数。並びでなければ 400
- 応答:
  - 200 で返り値の JSON(返りが無ければ `null`)
  - B10 の口の業務の失敗は 4xx の `{code}`。status は `failures` の写しで、`http_runtime` の `logicFailureStatus` を使う。P0001 は符号で写す
  - Args の読めない input は 400 の `{code: invalid_argument, field}`、`not_found` は 404
  - 内部の失敗(DB・投げ)は 503 の `{code:"unavailable"}` と `{"yumemi":"system.failed",system,method,name,code}` の 1 行(文言は出さない)
- やり直し:5 分の窓の内なら、同じ要求のやり直しは断らない(nonce の表を持たない)。下の「確かめていないこと」に書いた

## 入口と呼ぶ側の振る舞い

- 宣言の写し:`systemTable={<入口>:{<口>:{service,fields}}}`。Workers の殻も Lambda の殻も同じ表を持つ
- 口の走り(`systemMethods`、両方の殻で同じ関数)
  1. Service は読みの Service だけ。`c.tag(effect)==='read'` で見る
  2. 句は allow の `System` の句から組む(`phases`・`owner`)
  3. Args は `http_runtime` の `decode` で読む。HTTP と同じ関数で、媒体は MCP の `arguments` と同じ JSON の形
  4. `invoke` を `resolved: null` で呼ぶ(cron と同じ主体の無い呼び)。actor は actor の表の `system`(`SystemActor`)になる
  5. Out は `apiEncode` で写し、宣言の欄だけを返す(Out に無い欄は `null`)
- Workers の RPC(`systemEntrypoint`):口は `<口>(input)`
  - 200 は本文を返す
  - 4xx は `{error, status}` の値で返す。今の musearch の `crm_read.mjs` と同じ契約
  - 5xx は投げる
- 呼ぶ側(`systemCall(system, method)`、runtime の `ctx.call` が `(input, x)` で呼ぶ)
  1. input は `x.c.encode` で JSON に落とす
  2. `x.env` に binding `<SYSTEM>`(入口の名の大文字)があり、口が関数なら RPC を呼ぶ
  3. binding が無ければ `x.vars('<SYSTEM>_URL')` を読む。値は呼ぶ先の入口の prefix までの URL(例 `https://api.example.com/api`)で、そこに `/_yumemi/system/<名>/<口>` を足して `x.secret('YUMEMI_SYSTEM_KEY')` で署名する。timeout は 10 秒
  - 返り:200 は本文、401 以外の 4xx は `{error, status}`
  - 401・5xx・URL が無い・鍵が短い:投げる。runtime の `ctx.call` が 503 `upstream_unavailable` に写す
  - binding を先に見る理由:Lambda の `x.env` は字だけの写しなので binding を持たない。指し先の名で分けずに済む
- connector の `.gleam`:`pub fn <口>(input: a) -> connector.Read(b)`。`Call` と同じく型は ★ が包む。表の鍵は `system:<入口>/<口>` で、`Call` の op の名(`[a-z_]` の素の名)とはぶつからない
- 名の対応:入口 `crm_read` の Workers の class は `CrmRead`(PascalCase)。呼ぶ側の binding は `CRM_READ` で、wrangler の `services` に `{binding: "CRM_READ", service: "<呼ばれる Worker>", entrypoint: "CrmRead"}` と書く。Lambda の env は `CRM_READ_URL`

## consumer の業務の失敗(5)

- `outbox.mjs` の `consume`:受けの全体(consumer の interpret も、そうでない受けの invoke も)を `settled` で包む
  - 返りが `Fail`(logic の Fail、`step.reject`):`framework/outbox_done` を 1 文流し、log を 1 行出す
  - `code === 'P0001'` の投げ(手書きの verb の checks・★ の RAISE):transaction は取り消し済みなので、done を 1 文で入れて log を 1 行出し、投げない
  - log の形:`{"yumemi":"outbox.failed",kind,id,reason,code}`。`reason` は `fail` か `P0001`、`code` は P0001 の符号(`[a-z][a-z0-9_]*` のときだけ)。Fail の値は載せない
  - それ以外の投げ(DB・connector の 503・`reject` の transaction の落ち):今のまま投げる。Workers は `message.retry()`、Lambda は `retry` に入る
  - `runtime.step` を持たない runtime(★ の偽の runtime、c5 の check)では Fail を見ない
- `runtime.mjs` の `reject`(列 R で触ったのはこの 1 行と注記だけ):`isolated` に `eventId:null` でなく `state.eventId??null` を渡す。Queue の受けでは、断りの verb と `outbox_done` が同じ transaction に入る
  - 上の `settled` の done は 0 行の UPDATE になる。musearch の `outbox_done.sql` は `WHERE id=$1 AND done_at IS NULL`
  - HTTP の要求は `eventId` を持たないので変わらない
  - 同じ transaction に入れた理由:断りの verb の commit と done の 1 文の間で落ちると、次の配り直しで断りが同じ主キーでもう一度走る(C5 の決まった seed の下で 23505 → 503 → DLQ)
- 2 回目が来ない理由:`outbox_get`・`outbox_sweep` は `done_at IS NULL` の行しか返さない。Queue の配り直しも sweep の送り直しも、done の行には何もしない
  - check の「reject の歯」:行を done でない形に戻すと、同じ seed の 2 回目は同じ主キーでぶつかって retry になる(基点の DLQ の道)。この test は空振りしない
- `cron.mjs` の `eachDue`:P0001 の投げを `conflict`・40001 と同じく飛ばし、残りの行を回す
  - Fail の返りは前から数えずに次の行へ進んでいた。どちらにも `{"yumemi":"cron.failed",job,reason,code}` の 1 行を足した(行の id は出さない)
  - DB の失敗は今のまま投げ直す
  - `hooked`(1 回だけ呼ぶ仕事)は変えていない。Done でなければ投げる

## 使った条の番号

- **第 68 条 アプリの間の読みの入口**(exit 4)。merge の順で振り直す。止めるものは次のとおり
  - 名の形:入口の名・口の名・`SystemCall` の `system`・`method` が `[a-z][a-z0-9_]*` でない
  - 名の重なり:
    - 入口の名が `app`(`AppSystem` の HTTP の名)
    - 入口の名・同じ入口の中の口の名が 2 つ以上ある
    - 入口の class の名が `AppSystem`・`YumemiLive`・`durable_objects` の class と重なる
  - 口の中身:
    - 口の無い入口
    - 口の Service が無い・読みでない・allow が `System` の句だけでない
    - 返す欄が無い・重なる・Service の `Out` の欄に無い(`Out` が欄を持つ 1 構成子の record でないときも止める)
  - 「allow が System の句だけ」を要るとした理由:runtime は actor の表の `system` の形のときだけ `SystemActor` を渡す。Staff などと混ぜた Service は和の型になり、主体無しの呼びでは `AnyActor` か null になる(cron の仕事と同じ)。入口に出す読みは System だけの Service に分ける
  - 一行ずつ `clause_68_stops_test` で見ている
- 第 62 条:`<SYSTEM>_URL` を env の表(`env_rows`)に足したので、入口の名が形を外れると第 62 条の行も並んで出る

## 生成物の差の一覧

`gen/fixtures` の 32 dir(生成の落ちる 6 つを含む)・855 file を、基点(`e0e7401`。generator は `bab8c3a` と同じ)と今の生成器で書いて `diff -r` した(`build/c9-golden-diff.txt`)。差は `lambda_target` の 3 file だけだった。ほかの 31 dir は 1 字も変わらない。落ちる 6 つは落ちの中身も同じ。

- **宣言しない app**(`systems` も `SystemCall` も無く、`Lambda` も無い):差は無い。`shell.mjs`・`runtime.mjs`・connector の `.gleam` は同じ字。`lambda_app_without_systems_answers_app_system_test` は、Workers の殻に `system` の字が無いことと、runtime に `systemCall` が無いことを見る
- **`Lambda` を宣言した app**(`gen/fixtures/lambda_target`。生成し直して commit した)
  - `src/gen/shell.lambda.mjs`(`AppSystem` の HTTP の口):
    - runtime の import が `{ run }` から `{ issueSession,resolveSession,revokeParty,run }` になる(MCP の口を持つ app は grant の 4 つも)
    - `system.mjs` の import と `const system=systemHttp({prefixes:[…],systems:lambdaSystems({app:appMethods({…}),methods:null,names:[]})});` が足る
    - `lambdaApp({…,system,…})`
    - `secrets` に `YUMEMI_SYSTEM_KEY`・`YUMEMI_SYSTEM_KEY_PREVIOUS` が足る
  - `src/gen/targets.json`:env の表に `YUMEMI_SYSTEM_KEY`・`YUMEMI_SYSTEM_KEY_PREVIOUS`(secret、framework)。`input` の値も変わる
  - `src/gen/build.mjs`:`input` の値だけ
- **`systems` を宣言した app**(commit した fixture には無い。test が lambda_target の写しに足して生成する)
  - `shell.mjs`:
    - worker.mjs の import に `, systemEntrypoint` が足る
    - `system.mjs`・`registry.mjs`・`codec.mjs`・`http_runtime.mjs`・`runtime.mjs` の import が足る
    - `systemTable`・`systems`、入口ごとの `export const <Pascal>=systemEntrypoint(systems,'<名>',[…])` が足る
  - `shell.lambda.mjs`:上の Lambda の差に加えて、同じ表と `methods:systems,names:['<名>']`
- **`SystemCall` を宣言した app**
  - `connector/<名>.gleam`:`call` の external と、口の `pub fn`
  - `runtime.mjs`:`import { systemCall }…`、connectors の表に `'system:<入口>/<口>':systemCall('<入口>','<口>')`、connectorNames に同じ鍵
  - `targets.json`(`Lambda` を宣言した app):`<SYSTEM>_URL`(vars、app)
- framework の `.mjs`
  - `server/system.mjs`(新)
  - `worker.mjs`:`appSystem` は `appMethods` を包む形にした。`systemEntrypoint` を足した
  - `target/lambda.mjs`:`lambdaApp` に `system` の口。health の次、dispatch の前に答える
  - `outbox.mjs`・`runtime.mjs`(`reject` の 1 行)・`cron.mjs`
- `reader/server.gleam`:`systems(System)`・`connectors の SystemCall` の待ちの 2 行と `system_ports` を外した。`gen.gleam` は第 68 条の notes を足しただけ
- 既存の test の期待を直した
  - `yumemi_016_d0_test`:待ちの行が 13 → 11。語ごとの表で systems・SystemCall が止まらなくなった
  - `yumemi_016_c4b_test`:secrets と env の表に `YUMEMI_SYSTEM_KEY`・`YUMEMI_SYSTEM_KEY_PREVIOUS`
  - `yumemi_016_c4b_shell_check.mjs`:偽の `runtime.mjs` に `issueSession` ほか 3 つの export

## test

- `test/yumemi_016_c9_check.mjs`(子の node、57 件、全部 ok)
  - 署名 10 件
  - 生成 4 件
  - Workers の殻 8 件:偽の `WorkerEntrypoint` で、生成の `CrmRead` と `AppSystem` を呼ぶ
  - Lambda の殻 17 件:生成の `handler` に偽の Function URL の event を流す。Secrets Manager は偽の fetch。見る道は次のとおり
    - 署名の合う要求
    - 断る要求:署名の無い・301 秒前・本文の差し替え・鍵の違い・path の差し替え・鍵の無い関数
    - `AppSystem` の `session`・`revoke_session`・投げ
    - 知らない口・405・入口の外の path
  - 呼ぶ側 6 件:本物の runtime の `ctx.call` を通す。Lambda は署名付きの POST を上の handler へ流し、Workers は偽の binding
  - consumer 12 件:本物の `outbox.mjs`・`runtime.mjs`・`worker.mjs` の `handlers().queue`・`lambdaApp().deliver`・`cron.mjs` の `eachDue`
- 歯の確かめ:build の写しを 1 か所ずつ壊して回し、NG が出ることを見てから戻した
  - `reject` の `eventId` を null に戻す:「同じ transaction」の 1 件が NG。最初の版はこの件が空振りしていたので、transaction ごとに見る形に直した
  - 時刻のずれを ms で比べる:「署名」「Lambda」の 5 件が NG
  - Fail の done を外す:「Queue」「sweep」「SQS」の 5 件が NG
- `test/yumemi_016_c9_test.gleam`(4 件)
  - check の 57 件
  - 宣言した app の生成の字
  - 入口の無い `Lambda` の app
  - 第 68 条の 16 行
- root の `gleam test`(`build/c9-gleam.txt`):808 件のうち 801 passed・7 failures。7 件とも、出力に `Hex API failure … The rate limit for the Hex API has been exceeded` がある(面の client Out decoder の Gleam build が Hex を引く)
  - module を単独で回し直した(`build/c9-mod-<module>.txt`):
    - `yumemi_016_b2a_test` 15 passed・0 failures
    - `yumemi_016_k1a_test` 26 passed・0 failures
    - `yumemi_block_door_test` 6 passed・0 failures(単独の 1 回目・2 回目は Hex でまた落ち、3 回目で通った)
    - `yumemi_failure_test` 6 passed・0 failures
    - `yumemi_mcp_test` 4 passed・0 failures
    - `yumemi_live2_test` 16 passed・0 failures(1 回目と 2 回目は Hex でまた落ち、3 回目で通った)
  - 自分の変更に掛かる module は `build/c9-mod-a.txt` と `build/c9-mod-a2.txt`。最後の書式の直しの後に c9・c4b・d0 を回し直した:
    - `yumemi_016_c9_test`・`yumemi_016_d0_test`・`yumemi_016_c5_test`・`yumemi_016_c4b_test`・`yumemi_016_c2_test`・`yumemi_016_c4a_test` で 39 passed・0 failures
    - 書式の後の c9・c4b・d0 で 22 passed・0 failures
  - `yumemi_test.main` の framework checks(25 groups)は `gleam test` で passed

## README に足す文の案

> **アプリの間の読みの入口(0.16.0)。**`pub const systems: List(server.System)` に入口の名と、口ごとの読みの Service と返す欄を書くと、生成器が 2 つの口を書く。Workers には `WorkerEntrypoint`(入口 `crm_read` なら `export const CrmRead`。呼ぶ側の wrangler の `services` に `entrypoint: "CrmRead"`)、Lambda には `POST <prefix>/_yumemi/system/<名>/<口>` を書く。口の Service は読みで、allow は `System` の句だけにする(主体は入口そのもの、`SystemActor`)。返すのは宣言した欄だけ。業務の失敗は `{error, status}` の値で返り、基盤の失敗は投げる(呼ぶ側では 503 `upstream_unavailable`)。
>
> **別のアプリの入口を呼ぶ(0.16.0)。**`server.Connector(name: …, ports: [server.SystemCall(name: "remote_ledger", system: "crm_read", method: "ledger")])` は、Workers では service binding `CRM_READ` の RPC、Lambda では env `CRM_READ_URL`(呼ぶ先の入口の prefix までの URL、例 `https://api.example.com/api`)への署名付きの POST になる。
>
> **署名の鍵 `YUMEMI_SYSTEM_KEY`(0.16.0)。**Lambda の `AppSystem` の口(IdP が呼ぶ session・grant の口、`<prefix>/_yumemi/system/app/<口>`)と入口の HTTP の口は、`YUMEMI_SYSTEM_KEY`(32 字以上、呼ぶ側と呼ばれる側で同じ値)の HMAC-SHA256 の署名が無い要求、または時刻が 5 分を越えてずれた要求を 401 で断る。鍵を替える間は、受ける側に前の鍵を `YUMEMI_SYSTEM_KEY_PREVIOUS` として置く。5 分の内の同じ要求のやり直しは断らないので、HTTPS の外へ要求を出さない。Workers の `AppSystem` は今までどおり service binding で、鍵を読まない。
>
> **Queue・cron の業務の失敗は回り続けない(0.16.0)。**outbox の受けが業務の失敗(logic の `Fail`、`step.reject`、PostgreSQL の `RAISE` の P0001)で終わると、行を done にして `{"yumemi":"outbox.failed",kind,id,reason,code}` を 1 行出し、Queue の retry にも毎時の sweep の送り直しにも回さない。`step.reject` の断りの verb は、行の done と同じ transaction で書く。cron の `EachDue` は、業務の失敗の行を飛ばして残りの行を回し、`{"yumemi":"cron.failed",job,reason,code}` を 1 行出す。DB と connector の失敗は今までどおり再試行する。業務の失敗をやり直したいときは、行を作り直す(done の行は送られない)。

## 確かめていないこと

- 実機の Cloudflare の RPC と AWS は、どちらも走らせていない
  - `WorkerEntrypoint` の prototype に `defineProperty` で置いた口が service binding の RPC で見えるか。`durableObject` と同じ置き方だが、`WorkerEntrypoint` では実機で見ていない
  - `AppSystem` もこの形に変えた。前は class の本文に書いた口だった
- 5 分の窓の内の、同じ要求のやり直し
  - B10 は読みだけなので害は小さい
  - `AppSystem` の `session`・`grant_issue` は書きで、署名ごと写した要求を 5 分の内に流し直すと、同じ party の session をもう 1 つ発行できる。要求を写すには TLS を破る必要がある
  - 塞ぐなら nonce の表(`framework.system_nonce` のような 1 行)が要る。DDL を足すので、この便ではしていない。鷹野さんの判断が要る
- Workers の殻は、B10 の HTTP の口(`<prefix>/_yumemi/system/…`)を答えない
  - BRIEF のとおり Workers は `WorkerEntrypoint` だけにした
  - Lambda の呼ぶ側の `<SYSTEM>_URL` は、呼ばれる側の Lambda の入口(CloudFront)を指す前提になる。呼ぶ側だけが Lambda に倒れ、呼ばれる側が Workers に残る形では届かない
  - Workers の `handlers().fetch` にも同じ `system` の口を差せば届く。差すなら Workers にも `YUMEMI_SYSTEM_KEY` が要る
- 口の走りの Args の decode は、`http_runtime` の `decode` を MCP の媒体(`s.mcp.arguments`)で借りている。`http.mjs`(列 H)は触っていないので、`decodeMcp` の形が変わればこの道も変わる。本物の `http_runtime.mjs` を通した test は無い(check は偽の decode)
- 呼ぶ側の Workers の binding の RPC へ渡す input は `x.c.encode` の JSON。本物の structured clone を通したときの形は見ていない
- `reject` の done を同じ transaction に入れたことで、consumer の `state.eventId` を持つ `makeContext` の `committed` が true で始まる。断りの文脈は `stage` と `finish` しか呼ばないので効かないと読んだが、`enqueue` を断りの中で呼ぶ ★ は見ていない
- musearch の `crm_read.mjs` の置き換え(U-B10)は追随便。今の 4 口(ledger・scout・counts・inflow)は、引数を検査して読みを組み合わせる ★ の JS で、1 つの Service と返す欄の形にそのまま写せるかは見ていない(scout の 2 つの道、inflow の `breakdown` を捨てる所)
- 条の番号 68 は、並ぶ便と merge の順で振り直す

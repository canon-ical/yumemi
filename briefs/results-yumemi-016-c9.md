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

- **第 69 条 アプリの間の読みの入口**(exit 4)。merge の順で振り直す。止めるものは次のとおり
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
  - 一行ずつ `clause_69_stops_test` で見ている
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
- `reader/server.gleam`:`systems(System)`・`connectors の SystemCall` の待ちの 2 行と `system_ports` を外した。`gen.gleam` は第 69 条の notes を足しただけ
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
  - 第 69 条の 16 行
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
- 条の番号は r2 で 69 に振り直した(B1a が 68 番を取って先に merge する。鷹野 2026-11-12)

---

# r2(ゲート 2 の P0-1 と P1・P2、真壁 Opus `--p0`)

BRIEF `briefs/BRIEF-yumemi-016-c9-r2.md`。r1 の `8a44054` と BRIEF の `0e248dc` の上に 1 本積んだ。鷹野さんの追加(条の番号を 69 に)も入れた。

## 結論

- **P0-1 は直った。**鍵は入口ごとに分けた。`AppSystem` の HTTP(`app/*`)は `YUMEMI_APP_SYSTEM_KEY` だけで確かめ、入口 `<名>` は `<NAME>_SYSTEM_KEY` だけで確かめる。柏木の再現(B10 の呼び手の鍵で `app/session` に署名して流す)は、r1 の `system.mjs` だと 200 で `issueSession(['victim-party'])` が呼ばれ、r2 では 401(`mismatch`)で呼ばれない。
- P1-2〜P1-6 と P2-1〜P2-3 も BRIEF のとおりに入れた。P1-1(nonce)はやっていない。
- `node test/yumemi_016_c9_check.mjs`:75 件が全部 ok(r1 の 57 件に 18 件足した)。gleam の 3 module(c9・d0・c4b)も全部 passed。
- 宣言しない app の生成物は r1 と 1 字も変わらない。32 fixture・859 file で、差は lambda_target の 4 file だけ。

## 秘密の名の表(全文)

| 名 | 置き場 | 誰が読む | 置く app | 値を揃える相手 |
|---|---|---|---|---|
| `YUMEMI_APP_SYSTEM_KEY` | secret | framework | `Lambda` を宣言した app(Workers の殻も読む) | その app を呼ぶ IdP(`app/*` を呼ぶ側) |
| `YUMEMI_APP_SYSTEM_KEY_PREVIOUS` | secret(任意) | framework | 同上 | 差し替えの間だけ受ける |
| `<NAME>_SYSTEM_KEY`(例 `CRM_READ_SYSTEM_KEY`) | secret | app(受ける側) | 入口 `<名>` を `systems` に宣言した app | その入口を `SystemCall(system: "<名>")` で呼ぶ app |
| `<NAME>_SYSTEM_KEY_PREVIOUS` | secret(任意) | app(受ける側) | 同上 | 差し替えの間だけ受ける |
| `<NAME>_SYSTEM_KEY` | secret | app(呼ぶ側) | `SystemCall(system: "<名>")` を宣言した app | 呼ぶ先の入口(上の受ける側と同じ値)。前の鍵は持たない(今の鍵だけで署名する) |
| `<NAME>_URL` | vars | app(呼ぶ側) | 同上 | 呼ぶ先の入口の prefix までの `https:` の URL(r1 から。`https:` だけにしたのは r2) |
| ~~`YUMEMI_SYSTEM_KEY`~~・~~`_PREVIOUS`~~ | ── | ── | 無くした | ── |

- `targets.json` の env の表では、鍵の行(`YUMEMI_APP_SYSTEM_KEY`・`<NAME>_SYSTEM_KEY` とそれぞれの `_PREVIOUS`)に、注として「入口ごとに別の値、呼ぶ側と呼ばれる側でその入口の値だけを揃える」を 1 行付けた。
- X が Y の `crm_read` と Z の `news_read` を読む場合、X が持つのは `CRM_READ_SYSTEM_KEY`(Y と同じ値)と `NEWS_READ_SYSTEM_KEY`(Z と同じ値)。Y と Z は鍵を共有しない。X は `YUMEMI_APP_SYSTEM_KEY` を持たないので、Y と Z の `app/*` は呼べない。逆向きも同じで、Y が X の `app/*` を呼ぶには X の `YUMEMI_APP_SYSTEM_KEY` が要る。
- 署名する字は r1 と同じ v1 のまま(path に入口の名が入る)。版の名も変えていない。

## 何を変えたか

- **`server/system.mjs`**
  - 鍵:`keyNames(system)` を足した(`app` は `YUMEMI_APP_SYSTEM_KEY`、ほかは `<NAME>_SYSTEM_KEY`)。`keyName`・`previousKeyName` の export は無くした。
  - `systemHttp`:path の入口の名から、その入口の鍵だけを引く。知らない入口は確かめる鍵が無いので 401(reason `unknown`)。知らない口は、署名を確かめた後に本文の無い 404(業務の `not_found` の 404 と分ける)。
  - P1-4:`verifyingKeys(t, system)` を足した。`live.mjs` と同じで、今の鍵が無い・読めないなら `key_missing`、短いなら `key_short` で断る(前の鍵だけでは通さない)。前の鍵が短い・読めないときは `{"yumemi":"system.key_missing","binding","reason":"short"|"unreadable","system"}` を 1 行出し、今の鍵だけで続ける。`verify` も、今の鍵が無ければ断り、短い前の鍵は使わない形にした。
  - `lambdaSystems` の名を `httpSystems` に替えた(両方の殻が使う)。`app` が null なら `AppSystem` の口を載せない。
  - `systemCall`(呼ぶ側):
    - `system` が `app` なら組んだ時点で投げる
    - binding は `typeof === 'object'` のときだけ使う(P2-3)。binding はあるのに口が関数でないときは投げる(URL へは落とさない)
    - `<SYSTEM>_URL` が `https:` でなければ送らずに投げる(P1-2)
    - 署名は `<SYSTEM>_SYSTEM_KEY` で、fetch は `redirect:'error'`(P1-2)
    - 4xx を値で返すのは、yumemi の `{code}`(`[a-z][a-z0-9_]*`)が付いていて 401 でないときだけ。`{code}` の無い 4xx(WAF・CloudFront の 403・429、Function URL の 413、知らない口の本文の無い 404)は投げる(P1-3)
- **`server/worker.mjs`**:`handlers` に `system` を足した(P1-6)。health の次、dispatch の前に `systemHttp` が答える。Target は `workersTarget(env, execution)` で、秘密は env から読む。`WorkerEntrypoint` の RPC(`AppSystem`・入口の class)はそのまま。
- **`server/outbox.mjs`**(P1-5):consumer の `loadRoot` を `settled` の中に入れた。`not_found` の 404(`missingRoot`)は業務の失敗として done にし、`{"yumemi":"outbox.failed",…,"reason":"not_found"}` を 1 行出す。consumer でない受け(`invoke` の中の `loadRoot`)も同じ判定で done になる。
- **`server/cron.mjs`**(P1-5):`eachDue` は `missingRoot` の行を飛ばし、`cron.failed` を `reason:"not_found"` で 1 行出す。判定は `outbox.mjs` の `missingRoot` を import して使う。
- **`server/runtime.mjs`**(P1-5、593 行あたりの 1 か所):`reject` の断りの verb が投げた P0001 を、503 に包まずそのまま投げる。Queue の受けは `settled` が P0001 として done にする。HTTP では `http.mjs:290` が P0001 を業務の失敗の符号で答えるので、503 から業務の失敗に変わる。
- **生成(`emit/system.gleam`・`back.gleam`・`lambda.gleam`・`targets.gleam`)**
  - Workers の殻(`shell.mjs`):`systems` を宣言した app と `Lambda` を宣言した app には、`systemHttp` の import と `const system=systemHttp({…,systems:httpSystems({app:…,methods:…,names:[…]})})` が足り、`handlers({…,system})` になる。`AppSystem` の HTTP は `Lambda` を宣言した app だけ(Lambda の殻と同じ条件)。入口の表 `systemTable`・`systems` は `handlers` より前に置いた(r1 では末尾にあった)。どれも宣言しない app の殻は変わらない。
  - Lambda の殻:import の名が `httpSystems` になる。`secrets` に、入口ごとの鍵と `YUMEMI_APP_SYSTEM_KEY` が入る。
  - env の表:framework の行は `YUMEMI_APP_SYSTEM_KEY`・`_PREVIOUS`。app の行(`targets.env_rows`、第 62 条と同じ表)には、`system.env_rows` を通して入口ごとの鍵・前の鍵、呼ぶ側の `<SYSTEM>_URL`・`<SYSTEM>_SYSTEM_KEY` が入る。
- **第 69 条**(r1 の第 68 条を振り直した)に足した止め:
  - `SystemCall` の `system` が `app`(P0-1)
  - 入口どうしで class の名が重なる(`crm_read` と `crm__read` はどちらも `CrmRead` になる、P2-1)
  - 口の名が `WorkerEntrypoint` の予約の名(P2-2)。止める名は `fetch`・`connect`・`constructor`・`then`・`dup`・`queue`・`scheduled`・`tail`・`trace`・`email`・`test`・`alarm`・`ctx`・`env`
  - 名から作る env・binding の名が framework の名と重なる(P2-3)
    - 作る名:入口は `<NAME>_SYSTEM_KEY`・その `_PREVIOUS`。`SystemCall` は `<NAME>`・`<NAME>_URL`・`<NAME>_SYSTEM_KEY`
    - framework の名:頭が `YUMEMI_`・`AWS_`・`LAMBDA_` の名と、`DATABASE_URL`・`DATABASE_READ_TIMEOUT_MS`・`DLEAM_SQL_ENDPOINT`・`SECRET_HMAC`・`COOKIE_DOMAIN`・`IDEMPOTENCY_HASH_KEY`(と `_PREVIOUS`)・`IDEMPOTENCY_RETENTION_HOURS`・`MCP_AUTHORIZATION_SERVER`・`ISOLATE_MARKER`・`OUTBOX`・`RATELIMITS`・`API_RATE_LIMIT`・`ASSETS`
    - 例:`database` は `DATABASE_URL`、`outbox` は `OUTBOX`、`yumemi_app` は `YUMEMI_APP_SYSTEM_KEY` とぶつかる
  - 作る env・binding の名が、入口と `SystemCall` の間・`SystemCall` どうしで重なる
    - 入口 `crm_read` と `SystemCall(crm_read)` は、どちらも `CRM_READ_SYSTEM_KEY` を作る。同じ app の中で、受ける鍵と呼ぶ鍵が同じ値になる
    - `SystemCall(news)` の `NEWS_URL` と、`SystemCall(news_url)` の binding `NEWS_URL` も止める
- test:`test/yumemi_016_c9_check.mjs` に 18 件足した。`yumemi_016_c9_test.gleam` は、宣言した app の形の期待を r2 の字に直し、`clause_69_keys_and_names_test`(12 行)を足した。c4b の test は鍵の名の 3 か所を直した。d0 は条の番号の注記だけ。
- `gen/fixtures/lambda_target` は生成し直して commit した(`shell.mjs`・`shell.lambda.mjs`・`targets.json`・`build.mjs`)。

## P1-3 の揃え方(どちらに揃えたか)

**知らない名・口は、Workers の RPC と Lambda の HTTP のどちらでも「投げ」に揃えた。**呼ぶ側の runtime は、どちらも 503 `upstream_unavailable` にする。

- 理由:Workers の RPC は、口の無い binding を呼ぶと投げる。これを値に変える手は無い。deploy が食い違ったのは基盤の失敗なので、業務の失敗(`{error, status}` の値)に混ぜない。
- Lambda の HTTP は、知らない口を本文の無い 404 で答える。呼ぶ側は `{code}` の無い 4xx として投げる。業務の `not_found`(`{code:"not_found"}` の付いた 404)は、今までどおり値で返る。
- 知らない入口は、HTTP では 401(確かめる鍵が無い)になり、呼ぶ側では投げになる。Workers では binding も `<SYSTEM>_URL` も無ければ投げる。どちらも 503。

## 生成物の差(r1 → r2、`build/c9r2-golden-diff.txt`)

`gen/fixtures` の 32 dir・859 file を、r1(`8a44054` を `git archive` して build した)と r2 の生成器で書き、`diff -r` した。差は `lambda_target` の 4 file だけで、ほかの 31 dir は 1 字も変わらない。

- `src/gen/shell.mjs`:`systemHttp` の import と `const system=…httpSystems({app:appMethods({…}),methods:null,names:[]})`、`handlers({…,system})`
- `src/gen/shell.lambda.mjs`:`lambdaSystems` が `httpSystems` に替わり、`systemMethods` の import が抜けた(入口が無いので)。`secrets` の鍵の名が替わった
- `src/gen/targets.json`:鍵の行の名と注。`input` も変わった
- `src/gen/build.mjs`:`input` だけ

## 条の番号の grep(鷹野さんの追加)

`grep -rn '第 6[89] 条' src test briefs/results-yumemi-016-c9.md` の結果を貼る。r2 の節を足す前に取ったので、この節の行は入っていない。「第 68 条」は 0 行。

```
src/yumemi/gen.gleam:310:      // 0.16.0:アプリの間の読みの入口(第 69 条、yumemi-016-c9)。宣言の無い app は 1 行も出さない
src/yumemi/server/system.mjs:38:/** `AppSystem` の HTTP の名(`server.systems` にも `SystemCall` にも使えない ── 第 69 条) */
src/yumemi/gen/emit/system.gleam:18://// 第 69 条 アプリの間の読みの入口(exit 4):入口の名・口の名が `[a-z][a-z0-9_]*` でない、入口の名が `app`(`AppSystem` の
src/yumemi/gen/emit/system.gleam:317:// ── 第 69 条 ────────────────────────────────────────────────────────────────
src/yumemi/gen/emit/system.gleam:351:/// 第 69 条。宣言の無い app は 1 行も出さない
src/yumemi/gen/emit/system.gleam:487:      text: "server.gleam: [第 69 条 アプリの間の読みの入口] " <> text,
test/yumemi_016_c9_test.gleam:2://// HTTP に、consumer の業務の失敗を done に。生成の形と第 69 条をここで、署名・両方の殻・呼ぶ側・Queue・sweep・cron の道は
test/yumemi_016_c9_test.gleam:119:const c69 = "[exit 4 宣言の矛盾] server.gleam: [第 69 条 アプリの間の読みの入口] "
test/yumemi_016_c9_test.gleam:122:  list.filter(notes, fn(line) { string.contains(line, "第 69 条") })
test/yumemi_016_c9_test.gleam:135:/// connector は `system:<入口>/<口>`、`targets.json` に入口ごとの鍵と `<SYSTEM>_URL`・呼ぶ先の鍵(r2)。第 69 条は出ない。
test/yumemi_016_c9_test.gleam:251:/// 第 69 条:名・口・Service・返す欄・SystemCall の形。
test/yumemi_016_c9_test.gleam:324:/// 第 69 条(r2):`SystemCall` の `app`、入口どうしの class の名の重なり、`WorkerEntrypoint` の予約の口の名、名から作る env・
test/yumemi_016_d0_test.gleam:255:    // 便 C9 で生成が入り、systems・SystemCall は止まらない(宣言の止めは第 69 条、生成器の notes)
briefs/results-yumemi-016-c9.md:97:- **第 69 条 アプリの間の読みの入口**(exit 4)。merge の順で振り直す。止めるものは次のとおり
briefs/results-yumemi-016-c9.md:139:- `reader/server.gleam`:`systems(System)`・`connectors の SystemCall` の待ちの 2 行と `system_ports` を外した。`gen.gleam` は第 69 条の notes を足しただけ
briefs/results-yumemi-016-c9.md:166:  - 第 69 条の 16 行
```

## 走らせたもの

- `node test/yumemi_016_c9_check.mjs`(`build/c9r2-check.txt`):`ok` が 75 行、`NG` は 0 行。r2 で足した 18 件は次のとおり。
  - 署名:前の鍵だけなら `key_missing`、短い前の鍵があっても今の鍵で通る、鍵の名
  - Workers の HTTP:入口・`AppSystem` の口に届く、P0-1 の 401、入口の外の path は dispatch へ
  - Lambda:P0-1 の 2 件、前の鍵だけの関数は 401、短い前の鍵は 1 行出して 200
  - 呼ぶ側:https だけ、`{code}` の無い 4xx は投げ、知らない口は両方の指し先で 503、字の binding は使わない、`systemCall('app')` は組めない、Lambda から Workers の殻へ届く(200 と業務の失敗)
  - Queue:root の行が消えた受けと、断りの verb の P0001
- P0-1 の再現を前と後で(`build/c9r2-p0-r1.txt`・`build/c9r2-p0-r2.txt`)
  - r1:柏木の `p0.mjs` を、`git show 8a44054` の `system.mjs`・`target.mjs` に向けて走らせた。`status 200 body {"id":"sess-for-victim-party"} issued [ 'victim-party' ]`
  - r2:同じ攻撃を、入口の鍵と `AppSystem` の鍵を別の値にして走らせた。`status 401 body  issued []` と、`{"yumemi":"system.refused","system":"app","method":"session","reason":"mismatch"}` が 1 行出た
- 歯の確かめ(build の写しを r1 の `.mjs` に戻して回し、元に戻した)
  - `runtime.mjs` を r1 に戻すと 1 件が NG になる(`build/c9r2-teeth-runtime.txt`)。`Queue(P1-5)` の `reject_raise` が `retry` になった
  - `outbox.mjs`・`cron.mjs` を r1 に戻すと、cron の `not_found` の行で `eachDue` が投げて、check の全体が落ちる(`build/c9r2-teeth-outbox.txt`)
- gleam の module(`build/c9r2-mod-each.txt`。build の module の `*_test` を node で順に回した)
  - `yumemi_016_c9_test`:5 passed・0 failures
  - `yumemi_016_d0_test`:7 passed・0 failures
  - `yumemi_016_c4b_test`:11 passed・0 failures
- `node test/yumemi_016_c4b_shell_check.mjs`(`build/c9r2-c4b-shell.txt`):`ok` が 15 行、`NG` は 0 行
- `gleam build --target javascript`(`build/c9r2-build.txt`):error は 0。警告は前からある `secret.gleam` のものだけ
- root の `gleam test` は BRIEF のとおり回していない

## 確かめていないこと(r2)

- 実機の Cloudflare と AWS では走らせていない
  - Workers の `fetch` の HTTP の口と、Workers の秘密(`CRM_READ_SYSTEM_KEY` ほか)の読みは、偽の env で見ただけ
  - 本物の service binding の stub が `typeof === 'object'` になることは見ていない。柏木の workerd の確かめは r1 の形のときのもの
- P1-1(5 分の窓の内のやり直し)は直していない。BRIEF のとおり後の便
- 名の重なりのうち、入口・`SystemCall` から作る名と、app の他の宣言が読む env の名(`<ENTRY>_HOST`・seals・challenge ほか)との重なりは見ていない
  - `system.gleam` は `targets.gleam` から import されるので、`targets.env_rows` を引けない
  - 入口と `SystemCall` の間と、framework の決め打ちの名だけを見ている
- `reject` の P0001 を 503 に包まないようにしたので、HTTP の要求でも断りの verb の P0001 は業務の失敗の符号(422 か failures の写し)で答える。HTTP の側の test(`http.mjs` の道)は回していない
- design の正典(tech の `_drafts/yumemi-lambda/design.v0.md` の「契約の働き 7」)の鍵の名は、まだ `YUMEMI_SYSTEM_KEY` の 1 つのまま。正典は tech にあるので、この便では触っていない
- check の root の行が消えた受け(`flag_gone`)は、consumer でない受け(`invoke` の中の `loadRoot`)で見た。`consumers` の受けの道(`settled` の中に入れた `loadRoot`)は check に無い

# r3(2 回目のゲートの P0-1・P2-1・P1-3・P2-2〜5、真壁 Opus `--p0`)

## 結論

- P0-1:consumer の `settled`(`outbox.mjs`)で、P0001 のうち message が `conflict` のもの(verb の CAS の負け)は done にせず投げる。Workers は `message.retry()`、Lambda の SQS は `retry` に入る。断りの verb の P0001(`runtime.mjs` の `reject`)も同じ `settled` を通るので、`conflict` は投げ、他の P0001 は done(`runtime.mjs` は注だけ直した)。cron の `eachDue` が `conflict` を次の起床に残す形と揃った
- P2-1:呼ぶ側の fetch を `redirect:'manual'` に。3xx は 200 でも 4xx でもないので今の判定のまま投げ(`{code}` が付いていても投げ)
- P2-2:`response.status!==401` を外した。`{code}` の付いた 401 は `{error, status:401}` の値、本文の無い 401(署名の断り)は投げ
- P1-3:第 69 条の名の重なりを、app の他の宣言が読む名とも突き合わせる。`targets.env_rows` を `declared_env_rows`(B10 の外の宣言の行)と `system.env_rows` に分け、`gen.gleam` が `system_emit.notes(app, units, targets.declared_env_rows(app))` で渡す(`targets` が `system` を import するので引数で受ける。`targets.notes` は `targets` を宣言しない app で空を返すので、そちらへは移していない)
- P2-3:`SystemCall` の method が `WorkerEntrypoint` の予約の名なら第 69 条で止める
- P2-4:`YUMEMI_APP_SYSTEM_KEY` と `_PREVIOUS` の行の注を `app ごとに別の値(IdP は呼ぶ app ごとに鍵を持つ)` に(`system.app_key_note`)。fixture `lambda_target` の `targets.json` の 2 行も直した
- P2-5:check の文言を `<NAME>_SYSTEM_KEY_PREVIOUS` に

## 何を変えたか

| file | 変えたこと |
|---|---|
| `src/yumemi/server/outbox.mjs` | `settled` で `error.message==='conflict'` の P0001 を投げる |
| `src/yumemi/server/runtime.mjs` | `reject` の注(`conflict` は Queue の受けで retry に回る) |
| `src/yumemi/server/system.mjs` | `redirect:'manual'`・`!==401` を外す・doc |
| `src/yumemi/gen/targets.gleam` | `declared_env_rows` を切り出し、`env_rows` は `declared_env_rows` + `system.env_rows` |
| `src/yumemi/gen.gleam` | 第 69 条に `targets.declared_env_rows(app)` を渡す |
| `src/yumemi/gen/emit/system.gleam` | `notes` に `declared` を足し、重なりの止めの文言。`SystemCall` の予約の method の止め。`app_key_note` |
| `src/yumemi/gen/emit/lambda.gleam` | `YUMEMI_APP_SYSTEM_KEY`・`_PREVIOUS` の行の注を `app_key_note` に |
| `gen/fixtures/lambda_target/src/gen/targets.json` | 上の 2 行の注 |
| `test/yumemi_016_c9_check.mjs` | 4 件足した(下)・P2-5・redirect の字・鍵の注の check |
| `test/yumemi_016_c9_test.gleam` | 件数 79・`app_key_note` の行・`clause_69_declared_names_test` |

第 69 条の新しい文言:

- `SystemCall の files の名から作る FILES が blobs の store の env・binding の名と重なる ── どちらかの名を書き直す`
- `connectors の crm の SystemCall(news, fetch) の method fetch は WorkerEntrypoint の予約の名(呼ばれる側が宣言できない)── 別の名に書き直す`

## 走らせたもの

- `gleam build --target javascript`(`build/gleam_build.txt`):error 0
- `node test/yumemi_016_c9_check.mjs`(`build/c9r3-check.txt`):`ok` 79 行、`NG` 0 行。r3 で足したのは次の 4 件
  - `Queue(P0-1 r3):CAS の負け(P0001 の conflict)は本体の verb でも断りの verb でも retry、行は done にならず outbox.failed も出ない`
  - `SQS(P0-1 r3):CAS の負けは retry に入り、行は done にならない`
  - `呼ぶ側(P2-1 r3):3xx(302・{code} の付いた 307)は追わずに投げて 503 upstream_unavailable`
  - `呼ぶ側(P2-2 r3):{code} の付いた 401 は {error, status: 401} の値(Workers の RPC と同じ)、本文の無い 401 は 503`
- 歯:build を作り直す前(build の写しが r2 の `outbox.mjs` のまま)に回した check で、上の P0-1 の 2 件が NG(`{"conflict":"ack","reject_conflict":"ack"}` と `outbox.failed` の `code:"conflict"` 2 行、SQS は `{"retry":[]}`)。作り直した後は ok
- 柏木の再現(`…/90eb2d2c-…/scratchpad/conflict.mjs` を作業木に向けて):`thrown: conflict | row done: false | log:`(r2 は done と `outbox.failed` の 1 行)
- gleam の module(`build/c9r3-mod-each.txt`。build の module の `*_test` を node で順に回した)
  - `yumemi_016_c9_test`:6 passed・0 failures
  - `yumemi_016_d0_test`:7 passed・0 failures
  - `yumemi_016_c4b_test`:11 passed・0 failures
  - 追加で `yumemi_016_c5_test`(fixture `lambda_target` を使う):5 passed・0 failures(`build/c9r3-mod-c5.txt`)
- `node test/yumemi_016_c4b_shell_check.mjs`(`build/c9r3-c4b-shell.txt`):`ok` 15 行、`NG` 0 行
- fixture `lambda_target` の写しを生成して、commit した `src/gen/targets.json` と一致することを見た
- root の `gleam test` は BRIEF のとおり回していない

## 確かめていないこと(r3)

- workerd の上で `redirect:'manual'` を走らせていない(check は node の fetch)。柏木の確かめでは workerd は `follow` と `manual` を受ける
- DO の namespace の binding の名は wrangler の側で app が決めるので、framework は知らない。第 69 条で突き合わせているのは `targets.declared_env_rows` に載る名(`<ENTRY>_HOST`・browser の key_binding・KEK・seals・challenge・intake の Origins・blobs の store)と、前からある framework の決め打ちの名(`YUMEMI_LIVE` は `YUMEMI_` の頭で止まる)だけ
- HTTP の要求で断りの verb の CAS の負けが出たときの答え(`http.mjs` で `conflict` は 409 の符号に入っている)は、test で回していない
- 版付きの kind で logic が `args.version` を CAS に渡す作りだと、`conflict` は retry しても通らず DLQ まで回る(柏木の「案の弱い所」のまま)
- fixture の写しの生成で、`targets.json` 以外の tracked な gleam の file(`src/gen/types/*.gleam` ほか 19 本)が commit したものと字で違った。1 本(`types/slug.gleam`)を見ると import の並びだけの差(commit した側は gleam format 済み)で、r3 の変更とは関係しない。残りの 18 本の中身は見ていない
- P1-1(nonce)・P1-2(IdP の側の鍵の持ち方)は BRIEF のとおり触っていない

# r4(release/0.16.0 `3eda6f3` を merge して衝突を解く、真壁 Opus `--p0`)

`git merge forgejo/release/0.16.0`(rebase しない)。入ってきたのは B9・B1a・B8・F1。merge commit は `e61844c`、生成し直しは `b6150c6`。

## 衝突した hunk ごとの解き方

| file | hunk | 解き方 |
|---|---|---|
| `src/yumemi/gen.gleam` | import(C9 の `emit/system as system_emit` と B1a の `emit/typed_read`) | 両方の行を残す |
| `src/yumemi/gen/emit/runtime.gleam` | import(C9 の `emit/system` と B1a の `emit/typed_read`) | 両方の行を残す |
| `src/yumemi/gen/reader/server.gleam` | 待ちの表の前の `let`(C9 は `system_ports` を、B9 側は `consent` を外していた) | 両方外す(`consent`・`system_ports` とも使い手が無くなる) |
| `src/yumemi/gen/reader/server.gleam` | 待ちの表の行(C9 は C9 の 2 行を、release は B8・B9 の行を外していた) | 4 行とも外す。残りは C8・B5・B6・B7・B11a・B12a・B12b・B14 の 8 行 |
| `src/yumemi/gen/targets.gleam` | `env_rows` と `declared_env_rows` の頭 | `env_rows` は `list.flatten([declared_env_rows, system.env_rows, challenge の YUMEMI_CHALLENGE_TEST])`(並びは宣言 → B10 → B8)。`declared_env_rows` は C9 の `pub` のまま、中身は両方で同じ(衝突の外)。注は「B10 と FW の決め打ちの名(B8)の外」に書き足した。第 69 条の突き合わせに `YUMEMI_CHALLENGE_TEST` は入れない(C9 が作る名は `_URL`・`_SYSTEM_KEY`・`_PREVIOUS` で終わるので重ならない、振る舞いは r3 のまま) |
| `test/yumemi_016_d0_test.gleam` | 待ちの行の期待 | B8・B9・C9 の 4 行を外し、8 行(上の表と同じ並び) |
| `test/yumemi_016_d0_test.gleam` | `notes` の件数 | 14 → 8(B2b・B9・B1a・B8・C9 の 2 行)。注に C9 を足した |

## 生成し直し

- 全 34 fixture を `gleam run -m yumemi/gen -- <dir> <dir>` で書いた(exit は全部 0)。merge で差が出たのは `challenge` の 4 file(`build.mjs`・`shell.mjs`・`shell.lambda.mjs`・`targets.json`)で、C9 の AppSystem の殻(`systemHttp`)と `YUMEMI_APP_SYSTEM_KEY`・`_PREVIOUS` の行が入った。`YUMEMI_CHALLENGE_TEST` の行は残っている。commit した
- `lambda_target` は差 0
- `article`・`cms`・`notes` にも差が出たが、この作業木で in-place に書いたときの環境の差(面の `node_modules` に esbuild が無い、gleam format の差、`notes` の `sql.mjs` は 0.13.0 以来触られていない)で merge と関係しない。戻した。`yumemi_016_b1a_check.mjs` の unchanged の 3 件(notes 46・article 155・cms 137 file が committed と一字も違わない)で、生成器の側に差が無いことを見た
- 落ちる側の fixture の in-place 生成で出た untracked(`src/gen/`・`_diagnostics.txt`)は消した

## 走らせたもの

- `gleam build`(`build/r4-build.txt`):exit 0、警告は前からある `secret.gleam` の未使用の constructor だけ
- `node test/yumemi_016_c9_check.mjs`(`build/r4-c9-check.txt`):`ok` 79 行、NG 0
- `node test/yumemi_016_b8_check.mjs <case>`(`build/r4-b8-check-<case>.txt`):`pass` 21・`testkey` 13・`order` 5・`closed` 21・`token` 12・`switch` 1・`plain` 3・`p0001` 6 ok、NG 0(計 82、B8 r2 と同じ件数)
- `node test/yumemi_016_b1a_check.mjs`(`build/r4-b1a-check.txt`):`ok` 20 行、NG 0
- root の `gleam test`(`build/r4-gleam-test.txt`):`849 passed, no failures`。Hex の rate limit で落ちた module は無かった

## 確かめていないこと(r4)

- `env_rows` の並び(宣言 → B10 → B8)は、`challenge` と `systems` を両方宣言した fixture が無いので、その組の `targets.json` は見ていない
- B8・B1a・F1 の README の案と C9 の README の案の文の重なりは見ていない(README は触らない)

# results yumemi-016-c7 ── 合図の Lambda(API Gateway の WebSocket・`framework.live_socket`・期限の sweep)と、`live_check` の期限を性質で縛る

便: yumemi-016-c7(branch `impl/016-c7`、基点 `release/0.16.0` の `99968ca`、BRIEF の commit `5f943e2`)
実装: 真壁[IM](Claude Opus、claude-makabe)、2026-11-13

## どこまでの充足

| # | 項 | 状態 | どこで |
|---|---|---|---|
| 1 | Lambda の合図:`$connect` で `live.verify` を通して `framework.live_socket` に 1 行、`publish(to)` は表を `to` で引いて `@connections/{id}` へ POST、Gone と期限の過ぎた行は消す、`$disconnect` で行を消す | 済 | `live_socket.mjs`(新しい)の `socketSignal`・`socketEvent`、`target/lambda.mjs` の `signal` と event の振り分け、`http.mjs` の socket の口。check `connect` 14・`publish` 9・`disconnect` 4 |
| 2 | 期限:cron の sweep が期限の過ぎた行の接続を閉じる(`DELETE @connections/{id}`)、B5 の毎分の起床に乗せる | 済(下の「見てほしい点」1) | `socketSignal.sweep`。`target/lambda.mjs` の cron の分岐が、どの式の起床でも起床の鍵の外で呼ぶ。check `sweep` 6 |
| 3 | `signal` が `null` の指し先では札を出さない | 済 | 殻が `sockets` を渡さないか env `YUMEMI_LIVE_ENDPOINT` が無ければ `signal: null`。札の作り(`http.mjs` の `liveIssue`)は今のまま `t.signal` を見る。check `none` 4 |
| 4 | `yumemi_live_check.mjs` の期限の検査を時刻の待ちでなく性質で縛る | 済 | `YumemiLive` の `publish(now)`・`expire(now)`(alarm は `expire(Date.now())`)、試験の Worker の `/_test/expire` と header `x-test-now`。負荷平均 26〜29 の下で 5 回 × 4 本の 20 本とも 94 件 ok(下の「走らせた test」) |
| 5 | DDL:`framework.live_socket`(`Lambda` を宣言した app にだけ) | 済 | `emit/live_socket.gleam`(新しい)。下の `## DDL` |
| 6 | 条を足すなら第 90・91 条 | 使っていない | 宣言を足していない(止める入力が無い) |
| 7 | test | 済 | 下の「走らせた test」 |

## 振る舞い(Lambda)

- **`$connect`**:Function URL と同じ確かめ(CloudFront の秘密の header `x-yumemi-origin-secret` が `YUMEMI_ORIGIN_SECRET` と合い、`x-forwarded-host` が在る)の後、Function URL の形の GET に写して `app.fetch` に渡す。`$connect` の event は path を持たないので、`signal.connecting` が真の起動の要求は、入口(`http.mjs` の検査 2)が path に依らず socket の口と読む(他の Service には届けず、API key の入口は 404)。入口は host で決まる(今の `host` の段のまま)ので prefix は要らない
  - 確かめは Workers と同じ口(`liveSocket`):Origin、札の署名(今の鍵・前の鍵)・期限・session の party・party の無い札の browser の印。外れは 403 と `live.refused` の 1 行で、API Gateway は開かない
  - 通れば `signal.accept` が `(connection_id, to, party, exp)` を 1 行入れて 200(同じ connection_id は上書き)
  - Function URL の `<prefix>/_yumemi/live` は札が通っても 426(socket を張れない)。行は入れない
- **合図 `publish(to)`**:`framework/live_socket_to` で宛先の行を引き、`exp` が今より後の行に `1` を POST(SigV4、service `execute-api`、`aws/apigateway.mjs` の `postToConnection`)。Gone(410)の行は消す。期限の過ぎた行には送らず `DELETE` で閉じて消す(Workers の alarm の無い器の `publish()` と同じ)。DELETE が Gone 以外で落ちた行は残し(次の掃除が閉じ直す)、消した後に最初の落ちを投げる(`live.publish` が `live.publish_failed` の 1 行にし、書きの応答は変わらない)
- **掃除 `sweep()`**:`framework/live_socket_expired`(`exp <= 今`、古い順に 500 行まで)の接続を DELETE で閉じ、閉じた行と Gone の行を消す。落ちた行は残して投げる。Lambda の殻の cron の分岐が `app.scheduled` と並べて呼ぶ:**起床の鍵(`takeLease`)の外**で、どの式の起床でも掃く(Workers が鍵を取った起床でも Lambda の表を掃く)。仕事の落ちを先に、掃除の落ちを後に投げる(streamify の殻は log の 1 行)
- **`$disconnect`**:行を消す。`$default`(client から来た字)は読まず 200。client(`front/live_block.mjs`)は ping を送らないので pong も返さない
- 落ち:WebSocket の event の中の落ちは `{"yumemi":"live.socket_failed","event","name","code"}` の 1 行と 500(接続の id・宛先は出さない)
- 時計:Lambda の Target の `now`(殻の `options.now`)で期限を見る。札の作りと確かめは今のまま入口の時刻
- 宣言の無い指し先・宣言しない app:Workers の Target は `connecting` を持たず、生成物は 1 字も変わらない(下の「生成物の差」)

## 振る舞い(Workers の器、期限の時計)

- `YumemiLive.publish(now = Date.now())`・`expire(now)`(閉じた数と次の alarm を返す)を足し、`alarm()` は `expire(Date.now())` にした。本番の呼び(`stub.publish()`・alarm)は今と同じ時刻で動く
- `fetch`(socket の受け)の期限の確かめは今のまま実時間

## `live_check` の直し(性質で縛る)

- **期限**:札の期限を実時間の 10 分先にして(試験の間に実時間の alarm は鳴らない)、器の `expire(now)` に「期限の 1 ms 前」と「期限ちょうど」の時計を渡す。前は 0 個閉じて alarm が一番早い期限(`next === exp*1000`)・socket は開いたまま、ちょうどはその札の 2 本(WebSocket と生の socket)を閉じて a1・c1 は開いたまま、close frame は 4001 `expired`
- **alarm の無い器**:書きの合図に header `x-test-now`(late の期限ちょうど)を渡して `publish(now)`。書きの前は開いたまま、書きで late は閉じて何も届かず、lateLive に `1`
- **来ないはずの合図**(業務の失敗・reject・root の 404・binding/鍵の無い書き・note:n2):`sleep` の後に数えるのをやめ、同じ器への後の書きの `1` が届いた後に数える(`barrier`)
- **遅い合図**:「3 秒の publish が応答を 1.5 秒より待たせない」(秒の閾値)を、「応答の直後に偽の器の終わりの数 `slowDone` が 0」(偽の器は 60 秒待つ)に替えた。binding の呼ばれた数は state を引き直して待つ
- **札の期限の 1 時間**:`|exp − (now + 3600)| <= 5` を、読みの前と後の時刻で挟む形にした
- 来るはずの物を待つ `until` の上限は 20 秒(届けばすぐ次へ。上限は落ちの時にだけ効く)、workerd の起動待ちは 60 秒、gleam の子の node の timeout は 300 秒
- 作業の dir は env `YUMEMI_LIVE_DIR` で替えられる(既定は今の `build/live-workerd`。並べて回すため)
- check の件数は 93 → 94(期限の節が 1 件増えた)。`yumemi_live_test` の数を直した

## 使った条の番号

無し(第 90・91 条は使っていない)。

## 生成物の差の一覧

- **宣言しない fixture:34 個・964 file が、基点 `99968ca` の生成器の出力と 1 字も違わない**(診断の行も同じ)
  - 基点は `git archive 99968ca` を scratchpad に展開し、作業木の `build/packages` を写して build した生成器。同じ `gen/fixtures/*` の写しに基点と作業木の生成器を当てて比べた(scratchpad の `a/`・`b/` の道だけを揃える)
  - script:`build/c7-golden.sh`(生成)・`build/c7-norm.sh`(比べ)、結果 `build/c7-golden.txt`(差は全部 `Lambda` を宣言した 5 個)
- **`Lambda` を宣言した fixture(blobs・challenge・lambda_target・quota・seals、生成し直して commit)**:どれも同じ 5 file
  - `db/framework/live_socket.sql`(新しい、DDL)
  - `src/gen/sql.mjs`:`framework/live_socket_{drop,expired,put,to}` の 4 文
  - `src/gen/shell.lambda.mjs`:`const sockets=env=>({db:database(env,observe),run});` と `lambda(app,{build,crons,secrets,count,sockets})`
  - `src/gen/targets.json`:env の表に `YUMEMI_LIVE_ENDPOINT`(vars、framework、note に `execute-api:ManageConnections`)
  - `src/gen/build.mjs`:版の印の `input`(上の生成物の hash)
  - Workers の殻 `shell.mjs` は変わらない

## 触った file と列

- 列 H:`src/yumemi/server/http.mjs`(検査 2 の socket の口の条件 1 か所と頭の注記)、`live.mjs`(頭の注記 2 行)、`live_socket.mjs`(新しい)
- **列 S**:
  - `target/lambda.mjs`:import 1 行・頭の注記 2 行・`lambda()` の options の注記と `shared` に `sockets`・`lambdaTarget` の `signal` の 1 行(と引数の `sockets`)・`other()` の cron の分岐と WebSocket の分岐。**1 か所に収まらなかった**(Target の欄と event の振り分けが別の所にある)。C8 が同じ file を触っていれば、`other()` と `lambdaTarget` の `signal:` の行で当たり得る
  - `worker.mjs`:`YumemiLive` の class の中だけ(`publish(now)`・`alarm`・`expire(now)` と注記)
  - `gen/emit/back.gleam`:import 1 行、`lease_queries` の中(`live_socket.queries()` を足す)、`lambda_shell` の末尾 2 行(`sockets`)。**2 か所**(SQL の既定は back の `sql.mjs` にしか足せず、殻の字も back が持つ)。C8 が `lambda_shell` の末尾を触っていれば当たる
  - `gen/emit/lambda.gleam`(C4b の Lambda の生成):DDL の file を `others` に足す 1 か所、env の表の 1 行、import と頭の表の注記
- 列 R の `runtime.mjs` は触っていない。`target/env.mjs`・`target/workers.mjs`・`front/live_block.mjs` も触っていない
- test:`yumemi_016_c7_check.mjs`・`yumemi_016_c7_test.gleam`・`yumemi_016_c7_test_ffi.mjs`(新しい)、`yumemi_live_check.mjs`・`yumemi_live_worker.mjs`・`yumemi_live_test.gleam`・`yumemi_live_test_ffi.mjs`(直し)、`yumemi_016_c4b_test.gleam`・`yumemi_016_b6_test.gleam`(殻の末尾の字の期待を `sockets` 入りに)

## 走らせた test

| 何 | 結果 | 出力 |
|---|---|---|
| `node test/yumemi_016_c7_check.mjs` | 37 件 ok、NG 0(connect 14・publish 9・sweep 6・disconnect 4・none 4) | `build/c7-check.txt` |
| 同じ check を実装を壊して(build の写しを書き換え):3 つ同時(期限を見ずに送る・`$connect` を socket の口にしない・cron で掃かない)、期限だけ(`publish`)、cron だけ(`sweep`) | 3 つ同時は connect・publish の 14 件と run の 1 行が NG(`build/c7-check-mutant.txt`)。期限だけは publish の 2 件、cron だけは sweep の 5 件が NG。戻して 37 件 ok | `build/c7-check-mutant.txt` |
| `node test/yumemi_live_check.mjs`(直した後) | 94 件 ok、NG 0 | `build/c7-live-1.txt` |
| 同じ check を器の時計を無視させて(`expire`・`publish` が `Date.now()`) | 期限の 4 件が NG | `build/c7-live-mutant.txt` |
| **負荷の下の live_check**:stress-ng `--cpu 24`(16 core)、1 分の負荷平均が 20 を超えてから 5 回、各回 4 本を並べて | **20 本とも 94 件 ok、NG 0**。負荷平均は各回の頭で 26.40・27.89・29.05・29.05・29.29 | `build/c7-stress.sh`・`build/c7-stress-summary.txt`・`build/c7-stress-<回>-<本>.txt`・`build/c7-stress-load.txt` |
| 比べ:**直す前の** live_check(基点 `99968ca` の check と試験の Worker を今の build に当てる)を同じ負荷(負荷平均 24.72)で 4 本 | **4 本とも 55 件 ok・NG 4**(k3f と同じ落ち:`a token two seconds from its expiry opens`・`close frame is code 4001`・`without the alarm …`・`TypeError … readyState`) | `build/c7-stress-old.sh`・`build/c7-stress-old-summary.txt` |
| DDL と 4 文を使い捨ての PostgreSQL 18(scratchpad の initdb)で:DDL を 2 回当て、put 4 回(同じ id の上書きを含む)・to・expired(順と上限)・drop(無い id を含む) | 期待どおり(上書きで c1 の exp が 300、`to` は 2 行、expired は exp の順で上限まで、drop の後は c1 だけ、列の型も DDL のとおり) | `build/c7-pg.txt` |

gleam module(`gleam build --target javascript` の後、`node build/parent/run-module.mjs <module>`):

- この便の:`yumemi_016_c7_test` **7 passed, 0 failures**(check の 5 つ・生成 2 つ)、`yumemi_live_test` **4 passed, 0 failures**
- 触った file を読む module:`c4b` 11・`b6` 13・`c4a` 1・`c2` 11・`c5` 5・`c10` 6・`c9` 6・`yumemi_target_test` 1・`b11a` 14・`b11c` 12・`b11b` 10・`b12a` 15・`b13` 12・`b9` 12・`b8` 15・`b15a` 9・`b15b` 16・`b7` 8・`b5` 6・`b14` 6・`d0` 7・`yumemi_idem_test` 6・`yumemi_mcp_test` 4。全部 0 failures(`build/c7-mod-<module>.txt`)
- root の `gleam test` は回していない(検収の形のとおり)。`npm ci` を入れた(`build/c7-npmci.txt`)

## 見てほしい点(贄川さん・鷹野さん)

1. **毎分の起床が無い app の掃除の遅れ**:掃除は Lambda の cron の起床ごとに走る。B5 の毎分の起床(`* * * * *`)は `server.wakes` を宣言した app にしか無く、宣言しない app は宣言した cron の間隔(lambda_target は 15 分と日に 1 回)まで期限の過ぎた接続が開いたまま残る(API Gateway の接続の上限 2 時間と無通信の切断 10 分が上限)。**その間も期限の過ぎた接続に合図は送らない**(publish が行の `exp` を見て閉じる)ので、期限の後に合図が届くことは無い。合図を使う `Lambda` の app に毎分の Scheduler の予定を必ず足すかは設計の判断なので、足していない
2. **閉じる code**:API Gateway の DeleteConnection は close code を選べず、Workers の 4001 `expired` にならない。client は開いた後に閉じた socket を同じ札で張り直し、期限切れの 403 で開けなければ倍々で待って札を取り直す(`front/live_block.mjs` は変えていない)ので収まるが、1 回余分に `$connect` が走る
3. **path の無い `$connect`**:`signal.connecting` の起動を入口が path に依らず socket の口と読む形にした。入口は host で決まるので、1 つの host に prefix の違う入口が並ぶ app でも、host の入口の socket の口になる(Workers の path で選ぶ形と、host の内で入口が 1 つなら同じ)

## README に足す文の案

> **Lambda の合図(live)。**`Lambda` を宣言した app の合図は API Gateway の WebSocket API で張ります。`$connect`・`$disconnect`・`$default` の 3 つの route を Lambda の関数(`targets.json` の `function`)に向け、CloudFront で `<入口の prefix>/_yumemi/live` の path だけをその API へ向けてください(client の張り先は Workers と同じ URL のままです)。CloudFront は Function URL と同じく秘密の header `x-yumemi-origin-secret` と `x-forwarded-host` を付け、query の `token` と `Cookie`・`Origin` を API へ通してください。関数の env `YUMEMI_LIVE_ENDPOINT` に `@connections` の endpoint(`https://<api-id>.execute-api.<region>.amazonaws.com/<stage>`)を置き、実行ロールに `execute-api:ManageConnections` を付けます。接続は表 `framework.live_socket`(生成の `db/framework/live_socket.sql`、deploy の前に当てます)に札の期限ごと持ち、期限の過ぎた接続には合図を送らず、cron の起床ごとに閉じます(毎分の起床 `server.wakes` の無い app は宣言した cron の間隔まで)。`YUMEMI_LIVE_ENDPOINT` が無ければ Lambda では札も合図も出ません。

## 確かめていないこと

- AWS の実機(偽の `@connections` だけ)。API Gateway の WebSocket の `$connect` の event の形(header の名の大文字小文字、`queryStringParameters`・`multiValueQueryStringParameters`)は文書の覚えで、実物の event で回していない
- RESPONSE_STREAM の関数を API Gateway の Lambda proxy の統合が呼んだときに、stream に書いた `{"statusCode":…}` が統合の返りとして読まれるか(PoC P4 は SQS・Scheduler で確かめた形。API Gateway では確かめていない)
- CloudFront から WebSocket API へ path を向ける形(PoC P6)と、そのとき CloudFront が `x-forwarded-host` と秘密の header を付けられるか
- `@connections` への POST の遅延、同じ宛先の接続が多いときの同時の POST の数(上限を置いていない)
- 掃除の 1 回 500 行の上限が足りるか(残りは次の起床)
- `targetIn(s)` を入口の検査 2 で作るようになった(Workers でも要求ごとに Target を先に作る)。振る舞いは変わらない(`s.target` に持つ)が、速さは測っていない
- live_check の `slow` の偽の器は 60 秒待つ waitUntil を残したまま workerd を止める(落ちには出ない)
- 直す前の check の負荷の比べは今の build(器に `expire(now)` を足した版)に当てた。器の実時間の振る舞いは変えていないので同じ落ちと見ている(k3f と同じ 4 件)

## DDL

- **path**:`db/framework/live_socket.sql`(生成器が ▲ として吐く。生成 `emit/live_socket.gleam`、commit した fixture は blobs・challenge・lambda_target・quota・seals)。**`server.targets` に `Lambda` を宣言した app にだけ**出る
- **変える表**:新しい表 `framework.live_socket`(`CREATE SCHEMA IF NOT EXISTS framework` と `IF NOT EXISTS` の表・索引。2 回当てても通ることを PostgreSQL 18 で確かめた)
  - 列:`connection_id text NOT NULL`(API Gateway の接続の id)、`"to" text NOT NULL`(宛先 `<entity>:<id>`、`to` は予約語なので引用)、`party text`(null は party の無い札)、`exp bigint NOT NULL`(札の期限、epoch 秒)
  - 制約:`live_socket_pkey PRIMARY KEY (connection_id)`
  - 索引:`live_socket_to ON ("to")`(合図の引き)、`live_socket_exp ON (exp)`(掃除の引き)
- **SQL の既定**(`sql.mjs`、★ が勝つ):`framework/live_socket_put`(upsert)・`_to`(宛先の行)・`_drop`(`connection_id=ANY($1::text[])`)・`_expired`(`exp<=$1` を exp の順に `LIMIT $2`)
- **schema の全体像への追随**:framework の表に `live_socket` が 1 つ増える(`cron_lease`・`counter`・`system_nonce` と同じ「`Lambda` を宣言した app だけ」の組)。app の表は変えない
- 当てる時:`Lambda` を宣言した殻を deploy する前(当てる前の `$connect` は表への 1 行で落ちて開かず、合図は `live.publish_failed` の 1 行)。staging / production には当てていない(鷹野さんの専管)

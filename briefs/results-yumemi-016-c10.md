# results yumemi-016-c10 ── アプリの間の呼びのやり直しを断る nonce、service binding だけを呼ぶ止め、`conflict` が続く受けの log

便: yumemi-016-c10(branch `impl/016-c10`、作業木 `~/yumemism_repo/yumemi-016-c10`、基点 `release/0.16.0` の `15eb120`)
実装: 真壁[IM](Claude Opus 5.5)、2026-11-13

## 1〜6 の充足

| # | BRIEF | 状態 | どこで |
|---|---|---|---|
| 1 | nonce:同じ要求の 2 回目を 401(reason `replay`)。表 `framework.system_nonce`(DDL、主キーで 2 回目を断る、窓の外を掃除)。版の名と v1 の扱いを決める。`systems` か `Lambda` を宣言した app にだけ出す | 済 | `server/system.mjs` の `sign`・`verify`・`takeNonce`・`systemHttp`、`gen/emit/system_nonce.gleam`(新)、`back.gleam` の `signed`・`nonce_queries`・`nonce_files`、`system.gleam` の `http_value`(`systemHttp` に `database,observe,run`)。形と版は下 |
| 2 | 呼ぶ側の binding は `typeof binding.fetch === 'function'` のときだけ。それ以外の object は `<SYSTEM>_URL` の道か投げ。workerd で R2・KV・DO の namespace が `fetch` を持たないことを確かめる | 済・workerd で確かめた | `system.mjs` の `systemCall`。確かめは下の「2 の確かめ」 |
| 3 | `checks` の名の `conflict` を生成で止める(第 63 条に足す) | 済 | `manual_verb.gleam` の `conflict_code` と `checks` の検査 |
| 4 | consumer の受けで `conflict` の retry の数を数え、閾値を越えたら `{"yumemi":"outbox.conflict_repeated",kind,id,attempts}` の 1 行。done にしない | 済(閾値は 3、理由は下) | `outbox.mjs` の `conflictRepeated`・`conflictRepeatedFrom`・`settled`、`worker.mjs` の `queue`、`target/lambda.mjs` の `lambdaApp.deliver` と SQS の record の読み |
| 5 | test:2 回目の断り、窓の外の掃除、DO の stub と同じ名の `SystemCall`、`conflict` の名の止め、retry の数の log。宣言しない fixture の golden | 済 | `test/yumemi_016_c10_check.mjs`(25 件)、`test/yumemi_016_c10_test.gleam`(6 件)、`build/c10-golden-diff.txt`、`build/c10-pg-nonce.txt` |
| 6 | root の `gleam test` | 下の「test」 | `build/c10-gleam-full.txt` |

## nonce の形と版の決め

- **署名の字を v2 に替えた。**`yumemi-system-v2\n<時刻>\n<nonce>\nPOST\n<path>\n<本文の sha256 の hex>` に入口の鍵の HMAC-SHA256。
  - header は `x-yumemi-system-time`(秒)・`x-yumemi-system-nonce`(16 bytes の乱数の hex、32 字の小文字)・`x-yumemi-system-signature: v2=<hex>`
  - nonce は呼ぶ側の `sign` が `crypto.getRandomValues` で毎回引く。同じ本文・同じ秒の正しい 2 回目は nonce が違うので通る
  - nonce は署名する字に入る。差し替えると `mismatch`
- **v1 は受けない。**v1 の字(nonce 無し)と、v1 の署名に nonce の header だけを足した要求は、どちらも `unsigned` で断る。
  - 理由:0.16.0 は publish 前で、v1 で署名する呼び手は世に無い。C9 の `systemCall` は同じ版の framework の中にあり、v2 に揃って替わる。
  - IdP の呼び手は後の便(design の「IdP の HTTP の呼び手を作る便」)なので、最初から v2 で作る。
  - v1 を受けると、写した v1 の要求の流し直しが窓の間ずっと通る。nonce を入れた意味が無くなる。
- **表に入れるのは nonce**(署名ではなく)。nonce は署名の確かめが通った後にしか入れないので、鍵を持たない人が表を埋めたり、他人の nonce を先取りしたりはできない。
- **確かめの順:**鍵 → 署名と時刻(5 分)→ nonce の表 → 口の有無(知らない口の 404)→ 口。
  - 署名の合わない・無い・古い要求は表に触れない(check で `runs` が増えないことを見た)。
  - 表に届かない(DB の失敗)ときは 503 `{code:"unavailable"}` と `{"yumemi":"system.failed",system,method,name,code}` の 1 行。口は走らない(fail closed)。
- **表の行の `at` は署名の時刻**(受けた時刻ではない)。
  - 掃除:`framework/system_nonce_take` が同じ文の CTE で、`at` が「受けの今 − 600 秒」(`nonceKeepSeconds`、窓の 2 倍)より前の行を消す。
  - 窓の 300 秒の内の行は、受けの側どうしの時計のずれが 300 秒未満なら消えない。
  - 消えた行の nonce の流し直しは、時刻の窓で先に `stale` になる。
- 掃除を cron に置かなかった理由:`systems` だけを宣言した Workers の app は cron を持つとは限らない。要求ごとの DELETE は `at` の索引の範囲で引く。
- **Workers の service binding の RPC(`systemEntrypoint`・`AppSystem`)は署名を使わないので、変わらない。**

## DDL

- path:生成器が `db/framework/system_nonce.sql` を吐く(fixture では `gen/fixtures/lambda_target/db/framework/system_nonce.sql`・`gen/fixtures/challenge/db/framework/system_nonce.sql`)。header は `-- GENERATED from yumemi framework.system_nonce [sha256:…]`
- 出す app:`server.systems` を宣言した app、または `server.targets` に `Lambda` を宣言した app(署名付きの HTTP の口 `systemHttp` を出す app と同じ条件)
- 変える表:`framework.system_nonce` を新しく作る(`CREATE SCHEMA IF NOT EXISTS framework` も)
  - 列:`nonce text NOT NULL`、`at timestamptz NOT NULL`
  - 制約:`CONSTRAINT system_nonce_pkey PRIMARY KEY (nonce)`
  - 索引:`system_nonce_at ON framework.system_nonce (at)`
  - 全部 `IF NOT EXISTS`。2 回当てても通る(PG 18 で確かめた)
- SQL の既定 `framework/system_nonce_take`(`sql.mjs` に足す):

  ```sql
  WITH swept AS (DELETE FROM framework.system_nonce WHERE at<$3::timestamptz)
  INSERT INTO framework.system_nonce(nonce,at) VALUES($1,$2::timestamptz) ON CONFLICT DO NOTHING RETURNING 1;
  ```

- schema の全体像への追随:`framework` の schema に表が 1 つ増える。`cron_lease`・`idempotency` と同じ framework の持ち物で、app の表には触れない。
- 当てる順:**この便の殻を deploy する前に当てる。**当てる前の署名付きの HTTP の要求は、表に届かずに 503 になる。
  - 当たるのは、Lambda の `AppSystem` の HTTP、Workers の殻の HTTP の口、B10 の入口の HTTP。
  - Workers の RPC は当たらない。
- staging / production には当てていない(鷹野さん専管)。手元の PG 18.6 の使い捨ての cluster(scratchpad、終わって止めた)で確かめた。結果は `build/c10-pg-nonce.txt`:
  - 1 回目は 1 行
  - 同じ nonce の 2 回目は `INSERT 0 0`
  - 11 分後の要求で、10 分より前の行が消える(4 分後の行は残る)
  - 索引は `system_nonce_at` と `system_nonce_pkey`

## 2 の確かめ(workerd の上の binding の形)

`build/c10-workerd-bindings.txt`(設定は `build/c10-workerd-bindings.capnp`、worker は `build/c10-workerd-bindings.worker.mjs`)。

- 使った workerd:`workerd 2026-09-15`。npm の 1.20260915.1(yumemi の devDependencies と同じ版)、compatibilityDate 2026-09-15
- binding ごとの形:

  | binding | `typeof fetch` | `typeof get` | constructor |
  |---|---|---|---|
  | `r2Bucket` | undefined | function | `R2Bucket` |
  | `kvNamespace` | undefined | function | `KvNamespace` |
  | `durableObjectNamespace` | undefined | function | `DurableObjectNamespace` |
  | named entrypoint の service binding | function | function | `Fetcher` |
  | 素の service binding | function | function | `Fetcher` |

- named entrypoint の RPC(`env.CRM_READ.digest({slug:'a'})`)は `{"title":"T-a"}` を返した。
- R2・KV・DO の namespace は `fetch` を持たない。service binding だけが `fetch` を関数で持つ。BRIEF の判定で分けられる。
- Secret Store の binding は workerd の手元の設定で作れなかったので、確かめていない。runtime の check では `get` だけを持つ形で見た。
- 判定:`binding!==null && typeof binding==='object' && typeof binding.fetch==='function'` のときだけ RPC。それ以外の object は使わない。`<SYSTEM>_URL` があればそこへ署名付きの POST、無ければ投げ(runtime が 503 `upstream_unavailable` に写す)。
- service binding の Fetcher は、`get` を含むどの名にも関数を返す(RPC の stub)。名が `fetch`・`connect` などの予約に当たる口は、第 69 条が既に止めている。

## 4 の閾値

`conflictRepeatedFrom = 3`。Workers の Queue の `attempts` と SQS の `ApproximateReceiveCount`(どちらも 1 から)が 3 以上の `conflict` の受けごとに 1 行出す。

- BRIEF の「例えば 5」にしなかった理由:Cloudflare Queues の `max_retries` の既定は 3 で、配達は 4 回目で DLQ へ落ちる。
- 毎時の sweep の送り直しは新しい message になり、数が 1 に戻る。5 にすると、既定の設定では 1 度も出ない。
- 3 なら、既定の設定で sweep の 1 巡ごとに 2 行(3 回目と 4 回目)出る。
- 行の欄は `yumemi,kind,id,attempts` だけ。payload の値・error の文言は出さない。
- 行は done にせず、retry のまま。`outbox.failed` も出さない。
- 数え方:`outbox.mjs` の `settled` が P0001 の `conflict` を投げるとき、その error を WeakMap に `{kind,id}` で覚える(error は書き換えない)。
  - 殻の受け(Workers の `queue`、Lambda の `deliver`)が、retry に回す前に `conflictRepeated(error, attempts)` を呼ぶ。
  - consume の引数は変えていない(生成の `queue_runtime.mjs` の字を変えないため)。
- Lambda:SQS の record の `attributes.ApproximateReceiveCount`(字)を数にして、message に `attempts` として渡す。
  - 数が無い record には欄を付けない。C4a の check の `{id, body}` の形を保つ。

## 使った条の番号

新しい条は取っていない。第 63 条(手書きの verb の口)に「`checks` の名が `conflict`」の行を足した。文言:

> `[exit 4 宣言の矛盾] server.gleam: [第 63 条 手書きの verb の口] verbs の ManualVerb(service: "note_edit", name: "hold") の checks の名 "conflict" は使えない ── verb の CAS の負けの符号と同じ字で、確かめが落ちても業務の失敗に数えられず retry され続ける。別の名にする`

- SQL の file を置いていても止まる。
- 止めるのは字が全く同じ `conflict` だけ。`conflicted` などは止めない(test で見た)。

## 生成物の差の一覧

`gen/fixtures` の 34 dir の写しを、基点の生成器(この worktree の `c62d4ca` の build。generator は `15eb120` と同じ)と今の生成器で書き、`diff -r` した(`build/c10-golden-diff.txt`)。

- 生成の exit code は 34 dir とも同じだった。
- 生成の log と `_diagnostics.txt` の差は、写しの置き場の dir の名(golden-base / golden-new)だけ。`-I` で外した。
- 差は `Lambda` を宣言した `lambda_target` と `challenge` だけ。ほかの 32 dir は 1 字も変わらない。commit した 2 つの fixture は、生成器で書き直して commit した。

| file | 差 |
|---|---|
| `db/framework/system_nonce.sql` | 新しい(上の DDL) |
| `src/gen/sql.mjs` | `"framework/system_nonce_take": …` の 1 行が足る |
| `src/gen/shell.mjs` | `systemHttp({…,systems:httpSystems({…})` の後に `,database,observe,run` |
| `src/gen/shell.lambda.mjs` | 同じ |
| `src/gen/targets.json`・`src/gen/build.mjs` | `input` の値だけ(`2d260ee54f10` → `787900f62413`、challenge) |

- `systems` を宣言した app(commit した fixture には無い。test が lambda_target の写しに足して生成する):Workers の殻の `systemHttp` も `database,observe,run` を受け、`system_nonce.sql` と SQL の既定が出る。`Lambda` を外した写しでも出る(`systems_only_app_writes_nonce_table_test`)。
- 宣言しない app(`manual_lock`):`system_nonce.sql` も SQL の `system_nonce` も無い(`undeclared_app_has_no_nonce_table_test`)。
- 振る舞いの差:framework の runtime の変更のうち、宣言しない app に届くのは 3 と 4 だけ。
  - 4:`worker.mjs`・`lambda.mjs` の受けで、`conflict` の 3 回目からの 1 行。
  - 3:`checks` を `conflict` と名付けた app の生成の止め。
  - どちらも BRIEF の項目そのもの。1(nonce)と 2(binding)は、署名付きの HTTP の口と `SystemCall` を出す app にだけ届く。

## test

- `node test/yumemi_016_c10_check.mjs`:**ok 25・NG 0**(`build/c10-check.txt`)
  - 署名の v2(5 件)
    - nonce の header と毎回違う nonce
    - 字の 6 行
    - `{ok,time,nonce}`
    - v1 の断り
    - nonce の無い・形の違う・差し替えた要求
  - やり直し(9 件)
    - 2 回目の 401 と口が 1 回だけ走ること
    - 断りの 1 行に値が載らないこと
    - 表に入れる値と掃除の境
    - 正しい 2 回目
    - 署名の合わない要求が表に触れないこと
    - 掃除の境(4 分後は残る、11 分後に消える)
    - 消えた後の流し直しの `stale`
    - 表に届かないときの 503
    - `database`・`run` の無い組みの投げ
  - 殻(2 件):Workers の `handlers` と Lambda の `lambdaApp` を通した 2 回目の 401
  - binding(4 件)
    - R2・KV・DO の namespace・Secret Store の形は `FILES_URL` へ。`get` は 1 回も呼ばない
    - URL が無ければ投げ
    - `fetch` を持つ Fetcher だけ RPC
    - `fetch` が関数でない object も取らない
  - 受けの log(5 件)
    - Workers の attempts 1・2・3・7 → retry 4 件、行は 3 と 7 の 2 行
    - DB の失敗と業務の P0001 は出さない
    - 受けの外の error は出さない
    - SQS の `ApproximateReceiveCount` 2・5・無し → batchItemFailures 3 件、行は 5 の 1 行
- `node test/yumemi_016_c9_check.mjs`:**ok 79・NG 0**(`build/c10-c9check.txt`)。C9 の check の追随:
  - `v1=` → `v2=`
  - 偽の `run` が `framework/system_nonce_take` に主キーを真似て答える
  - 偽の service binding(生成の `CrmRead`)に Fetcher の `fetch` を足した
- `test/yumemi_016_c10_test.gleam` は 6 件:
  - check の 25 件
  - Lambda の app の DDL・SQL・両方の殻
  - `systems` だけの app
  - 宣言しない app
  - 第 63 条の `conflict` の止め
  - `conflicted` は止めない
- 変更に掛かる module を子の node で回した(scratchpad の `mods.mjs`。gleeunit と同じく `*_test` の export を順に呼ぶ):`yumemi_016_c10_test`・`c9`・`b2b`・`c5`・`c4b`・`c4a`・`d0`・`c2` で **65 passed, no failures**(`build/c10-mod-a.txt`)
  - 途中で `c4a` の SQS の message の形(`{id, body}`)の check が 1 件落ちた。数の無い record に `attempts` の欄を付けない形に直して通した
- 歯の確かめ:gleam build の写し(`build/dev/javascript/yumemi/yumemi/server/*.mjs`)だけを一時に基点の形へ戻して `yumemi_016_c10_check.mjs` を回し、戻して 25 ok に戻ることを見た。
  - binding の判定から `typeof binding.fetch==='function'` を外す → NG 4(binding の 4 件、`build/c10-teeth-binding.txt`)
  - `if(!fresh) return refused('replay')` を外す → NG 6(やり直し・掃除・殻の 2 件、`build/c10-teeth-replay.txt`)
  - `settled` で conflict の error を覚えない → NG 2(Workers と SQS の log、`build/c10-teeth-conflict.txt`)
  - 第 63 条の止めの歯は見ていない(gleam test は notes の行を字で比べるので、止めを外せば `[]` で落ちるはず)
- root の `gleam test`(`build/c10-gleam-full.txt`、00:20:51〜00:28:36):**`862 passed, 2 failures`**、`Framework checks passed: 25 groups`。出力に `rate limit` の字は 0 件。2 件はこの便の範囲の外で、単独で回し直して通った。
  - `yumemi_016_k1a_test.kit_escapes_are_bundled_into_the_face_client_test`(kit の面の生成が exit 1)
    - 単独では `yumemi_016_k1a_test` が **26 passed, no failures**(`build/c10-mod-k1a.txt`)
    - 同じ時刻に F3 の便が同じ機械で生成器と Hex を回していた。重なりの影響と見ているが、原因は確かめていない
  - `yumemi_live_test.live_on_workerd_test`
    - 単独で 2 回とも **4 passed, no failures**(`build/c10-mod-live-{1,2}.txt`)
    - g1 の results に書かれた期限の check の揺れと同じ module
  - 通しの最中に、歯の確かめで build の写しの `system.mjs`・`outbox.mjs` を数秒ずつ書き換えた。c9・c10 の module は通しで落ちていない。通しの後に `gleam build` で写しを戻した
  - 通しの前の 1 回目(`build/c10-gleam.txt`、815 passed・49 failures)は、この作業木に `node_modules` が無かった(esbuild・workerd が無く、子の node が loader で落ちた)。`npm ci`(`build/c10-npm-ci.txt`)の後に回し直したのが上の通し
- 通しの前に、自分の test の 1 件 `systems_only_app_writes_nonce_table_test` が落ちた。`[exit 4` の行を全部見ていたが、写しに足した `article_digest` の `faces const が無い` は C9 の test と同じ前からの行だった。第 69 条の行だけを見る形に直した

## README に足す文の案

> **アプリの間の呼びの署名(v2)とやり直しの断り。**署名付きの HTTP の口(`POST <prefix>/_yumemi/system/<名>/<口>`)は、要求ごとの nonce を含む v2 の署名だけを受けます。
> 署名の合った要求の nonce は `framework.system_nonce` に 1 行入り、同じ nonce の 2 回目は 401 で断ります。
> `systems` か `Lambda` を宣言した app は `db/framework/system_nonce.sql` が生成されるので、殻を deploy する前に当ててください。当てる前は署名付きの要求が 503 になります。
> 呼ぶ側の `SystemCall` が env の binding を使うのは、`fetch` を持つ service binding のときだけです。同じ名の DO の namespace・KV・R2・Secret Store の binding は使わず、`<SYSTEM>_URL` へ送ります。
>
> **`conflict` が続く Queue の受け。**verb の CAS の負け(`conflict`)で落ちた受けは retry に回ります。
> 3 回目の配達からは `{"yumemi":"outbox.conflict_repeated",kind,id,attempts}` を 1 行出します。数は Queue の `attempts`、SQS の `ApproximateReceiveCount` です。
> 手書きの verb の `checks` に `conflict` の名は付けられません(第 63 条)。

## 確かめていないこと

- Secret Store の binding の形を workerd の上で見ていない(手元の設定で作れなかった)。check は `get` だけを持つ object で見た
- 本物の Cloudflare Queues の `attempts` と本物の SQS の `ApproximateReceiveCount` の値を、deploy した上では見ていない。値の意味(1 から、配達ごとに増える)は文書と既定の `max_retries` 3 による。app の wrangler の `max_retries`、SQS の redrive の `maxReceiveCount` が 3 より小さいと 1 行も出ない(1・2 なら出ない)
- nonce の表への要求ごとの DELETE の負荷と、同時の要求どうしの行の lock の待ちは測っていない(PG 18 の手元で 1 本ずつの意味だけを見た)
- 受けの側どうしの時計のずれが 300 秒を越える組み合わせでは、窓の内の行を早く消しうる(下限の境は受けの今 − 600 秒)。Workers と Lambda の時計のずれは見ていない
- cron の `eachDue` の `conflict`(次の起床に残す)には数の 1 行を足していない。BRIEF の 4 は consumer の受けだけ
- IdP の呼び手(後の便)が v2 で署名すること。この便の `sign` を使えば揃うが、呼び手はまだ無い
- staging / production への DDL の当て(鷹野さん専管)
- 新しい条は取っていないので、merge の順での振り直しは要らない

---

# r2(真壁 Opus、`--p0`、2026-11-13)

BRIEF:`briefs/BRIEF-yumemi-016-c10-r2.md`。ゲート 2 の P1-1(署名に呼ぶ先の host)、release/0.16.0 の取り込み、P2-1・P2-2。

| # | 完了条件 | 状態 | 証拠 |
|---|---|---|---|
| 1 | `git merge forgejo/release/0.16.0`(rebase しない)、`back.gleam` は両方の行、fixture は生成し直し | 済(merge commit `768b637`) | 下の「merge」、`build/c10r2-gen-*.txt`・`build/c10r2-golden.txt` |
| 2 | P1-1 署名の字に呼ぶ先の host、受けは自分が受けた要求の host、違えば 401 `mismatch` | 済 | 下の「v2 の字」、`build/c10r2-c10check.txt`・`build/c10r2-c9check.txt` |
| 3 | P2-1 `manual_verb.gleam` の doc comment を元の関数へ | 済 | `conflict_code` の 2 行を `/// 写しの表に載る…` の上へ |
| 4 | P2-2 「workerd で確かめたのは R2・KV・DO」に揃える | 済 | `system.mjs` の `systemCall` の JSDoc、`test/yumemi_016_c10_check.mjs` の頭の 3 |
| 5 | c10・c9・b6 の全 case の check と root の `gleam test` 1 回 | 済 | 下の「test」 |

## merge(`768b637`)

`git fetch forgejo` の上で `git merge --no-ff forgejo/release/0.16.0`(`5eb3d00`、B6・B1b・F3)。自動で合わなかったのは `back.gleam` の 5 か所と 2 つの fixture の `build.mjs`・`targets.json`。`lambda.mjs` ほかは自動で合った。

| 所 | 解き方 |
|---|---|
| `back.gleam` の頭の表の行(`system_nonce.sql` と `counter.sql`) | 両方の行を残す(C10 の行、B6 の行の順) |
| `back.gleam` の `generate` の queries(`nonce_queries(app)` と `counter_queries(app)`) | 両方を残す |
| `back.gleam` の `generate` の files(`nonce_files(app)` と `counter_files(app)`) | 両方を残す |
| `back.gleam` の `signed`・`nonce_queries` と `counted`・`counter_queries` | 両方の関数を残す(`signed` → `nonce_queries` → `counted` → `counter_queries`) |
| `back.gleam` の `nonce_files` と `counter_files` | 両方の関数を残す |
| `gen/fixtures/{lambda_target,challenge}/src/gen/{build.mjs,targets.json}` | release の側を取ってから、merge 後の生成器で生成し直し(`input` の sha が変わる) |
| `gen/fixtures/quota`(B6 の新しい fixture、衝突ではない) | `Lambda` を宣言するので `signed` が真 ── 生成し直して `db/framework/system_nonce.sql`・SQL の既定・殻の `,database,observe,run` が入った |

- 生成:`gleam run -m yumemi/gen -- gen/fixtures/<f> gen/fixtures/<f>` を lambda_target・challenge・quota で 3 回、どれも exit 0(`build/c10r2-gen-{lambda_target,challenge,quota}.txt`)
- 確かめ:`gen/fixtures` の 36 dir を scratchpad に写して merge 後の生成器で書き、commit した木と `diff -rq`(`build/c10r2-golden.txt`)。`system_nonce`・`counter`・`shell`・`sql.mjs`・`build.mjs`・`targets.json` の差は `notes/src/gen/sql.mjs` の `framework/audit_entry` の 1 行だけで、これは `57d19af`(0.13.0)からの古い commit の写し。この便の差ではないので触っていない。ほかの差(article の reads、`client.mjs` など)も同じく前からのもの

## v2 の字(全文)

```
yumemi-system-v2
<時刻 ── unix の秒>
<nonce ── 16 bytes の乱数の hex、32 字>
POST
<host ── URL の host。小文字、https の 443・http の 80 は外れる、ほかの port は残る>
<path ── URL の pathname、query は持たない>
<本文の sha256 の hex>
```

7 行を `\n` で繋いだ字に、入口の鍵(32 字以上)で HMAC-SHA256 を掛けた hex を `x-yumemi-system-signature: v2=<hex>`。header は r1 と同じ(`x-yumemi-system-time`・`x-yumemi-system-nonce`)。まだ出していないので版の名は v2 のまま。

- **呼ぶ側**(`systemCall` の HTTP の道):送る先の `new URL(<SYSTEM>_URL + /_yumemi/system/<名>/<口>)` の `url.host` を `sign(key, host, path, body)` に渡す
- **受ける側**(`systemHttp`):`new URL(request.url).host`。入口の検査(`http.mjs:364` の `s.url.host`)と同じ host になる
  - Lambda:`toRequest(event, host)` が URL を `https://<x-forwarded-host>…` で組み、`x-forwarded-host` は origin の秘密が合ったときだけ使う(合わなければ 403 で systemHttp に来ない)。Function URL の `host` header は `toRequest` が落とすので見ない
  - Workers:`request.url` の host(= Host)
- 正規化:両方とも WHATWG URL の `host`(`hostOf`)。小文字にし、既定の port を外す。`canonical` も念のため host を小文字にする
- 受けに host が無い(空・undefined)ときは `mismatch`
- 違う host の要求は署名の比べで `mismatch` になる。nonce の表より前なので表に触れない(流し直しで staging の表は埋まらない)
- Workers の service binding の RPC は今のまま(署名を使わない)
- 公開した名:`canonical(time, nonce, host, path, body)`・`sign(key, host, path, body, now?, nonce?)`・`verify({keys, host, path, headers, bytes, now?})`・`hostOf(url)`。呼ぶ所は `system.mjs` の中と test だけ(grep で確かめた)

## DDL

無し(r2 は表を変えない。r1 の `framework.system_nonce` のまま)。

## test

| 回したもの | 結果 | 証拠 |
|---|---|---|
| `node test/yumemi_016_c10_check.mjs` | 29 ok、NG 0(r1 の 25 + host の 4:`hostOf` の正規化、別の host・port・空の host で `mismatch`、`systemHttp` で別の host の受けは 401 `mismatch` で表に触れず宛てた host は 200、`SystemCall` の署名が `FILES_URL` の host で合う。Workers の殻の check に別の Host で 401 を足した) | `build/c10r2-c10check.txt` |
| `node test/yumemi_016_c9_check.mjs` | 80 ok、NG 0(79 + Lambda の handler で `x-forwarded-host` を見る 1 件:別の `x-forwarded-host` へ流すと 401 `mismatch`、Function URL の Host 宛ての署名も 401、宛てた host は 200) | `build/c10r2-c9check.txt` |
| `node test/yumemi_016_b6_check.mjs <case>`(party・browser・day・order・lambda・sweep) | 6・5・7・10・9・2 ok、NG 0 | `build/c10r2-b6-<case>.txt` |
| root の `gleam test` 1 回(00:58:33〜01:05:33) | **901 passed, no failures**、`Framework checks passed: 25 groups`。rate limit で落ちた module は無い | `build/c10r2-gleam-test.txt` |

- gleam の件数の test(`yumemi_016_c10_test` の 25 → 29、`yumemi_016_c9_test` の 79 → 80)を合わせた
- 1 回目の `gleam test` は Bash の 590 秒の timeout で切った(出力は残っていない)。2 回目を切り離して走らせ、前景で process の終わりを待った

## 確かめていないこと(r2)

- 本物の CloudFront → Function URL で、`x-forwarded-host` に port や大文字が付いて来る形は見ていない(URL の正規化で揃う前提)
- IdP の呼び手(後の便)が host 入りの v2 で署名すること。呼び手はまだ無い
- P1-2(Secret Store の binding の形)・P1-3(README)は BRIEF のとおり触っていない。r1 の README の案(「README に足す文の案」)にも host のことは足していない
- 設計の正典 `design.v0.md` の署名の字(鷹野さんの持ち物)

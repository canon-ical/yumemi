# results yumemi-016-b6 ── 回数の天井(`Quota`)と `framework/counter_take`、Lambda の `limit`

真壁[IM]、2026-11-12。branch `impl/016-b6`、基点 `ce0221e`(BRIEF `4c3f291`)。

## 1〜7 の充足

| # | 項 | 充足 | どこ |
|---|---|---|---|
| 1 | `framework.counter` の表と `framework/counter_take`。`quotas` か `Lambda` を宣言した app にだけ出す。古い窓の掃除を今の掃除と同じ起床で | 済 | `gen/emit/counter.gleam`(DDL・`counter_take`・`counter_sweep`)、`emit/back.gleam` の `counted`(表・SQL・両方の殻の `sweepCounters`)、`server/counter.mjs` の `takeCount`、`server/cron.mjs` の `sweepCounters`(2 日) |
| 2 | `Quota` で数えて 429 `quota_exceeded`、party / browser の鍵、`zone` の暦日、両方無い要求の扱い、待ちの行を外す | 済 | `server/http.mjs` の `quota`(execute の頭)・`failure` の `allowed` と `detail`、`server/counter.mjs` の `dayStart`、`emit/http.gleam` の `quotas_js`、`reader/server.gleam` の待ちの行を 1 行外した |
| 3 | 読みの Service にも数えの 1 文。transaction の内か外か、Service が落ちたら戻すか | 済(外で数え、戻さない) | 下の「決め」 |
| 4 | Lambda の `limit` を 1 分の窓の `counter_take` に。Workers は binding のまま | 済 | `target/lambda.mjs` の `limit`(`options.count`)、Lambda の殻の `count`。Workers の `target/env.mjs` は触っていない |
| 5 | `zone` は IANA の名だけ、知らない名は exit 4 | 済(第 71 条) | `reader/cms.gleam` の `quota_notes`、`gen_ffi.mjs` の `iana_zone` |
| 6 | test:fixture・party と browser・暦日・429・Lambda の 1 分・掃除・宣言しない fixture の golden | 済 | `test/yumemi_016_b6_test.gleam`・`_check.mjs`、`gen/fixtures/quota`、golden は下 |
| 7 | root の `gleam test` | 済(module ごと、下) | `build/b6-test.txt` ほか |

## 2・3 の決め

**数えの鍵**(`http.mjs` の `quota`):
- session(API key・MCP の grant も)の party があれば `p:<party>` と上限 `party`、無ければ browser の印の `b:<id>` と上限 `browser`。party があるときは印を持っていても party で数える
- 行の名は `quota:<Quota の name>`、窓は `zone` の暦日の 0 時(`dayStart`、timestamptz)。Lambda の流量は `limit:<名>` と 1 分の窓 ── 宣言の名と framework の名が同じ表で混ざらない
- 1 つの Service を複数の天井が持てば宣言の順に数え、超えた天井で止める(後の天井は数えない)

**party も browser の印も無い要求は 429 `quota_exceeded`(数えない、DB を触らない)。**理由:yumemi の browser の印は申告の口・数える口が焼くもので、検査 4 は確かめるだけ(印の無い要求に新しい印を作らない)。数えずに通すと、cookie を落とした要求は天井の外になり、`browser` の上限は宣言の飾りになる。天井を持つ Service を印の無い人にも開けたいアプリは、印を先に焼く(申告の口・数える口)か、その Service を `quotas` から外す。上限 0 も同じく数えずに 429(「その主体には使わせない」)。

**数えは Service の transaction の外の 1 文(autocommit)で、Service が落ちても戻さない。**
- 置き場:検査 10(`execute`)の、冪等の記録の引きと人の確かめ(B8)の後・`runtime.invoke` の前。★ の port の道も確かめの後に数える。送り直し(同じ `Idempotency-Key` の記録の応答)と、decode で落ちる要求(400)・確かめで落ちる要求は数えない
- 外にする理由:中に入れると読みの Service の transaction が書きを持ち、同じ人の並んだ要求が counter の行の lock を Service の間じゅう待つ。runtime(`runtime.mjs`、列 R)に触らずに済む
- 戻さない理由:落ちる要求を只にしない(わざと落とす要求で天井を外れる、を作らない)。戻すにはもう 1 文の書きが要る。musearch の DO も数えた後の失敗を戻していない
- 数えの 1 文が DB の失敗で落ちたら、入口の失敗の道(503)へ。musearch の hook は fail-open(数えられなければ通す)だったが、数えと Service が同じ DB なので、数えが落ちる時は Service も落ちる

## 掃除の日数

**窓の始まりが 2 日より前の行を消す**(`cron.mjs` の `counterRetentionDays=2`、`framework/counter_sweep`)。いちばん長い窓は暦日で、始まりから終わりまでは夏時刻の日でも 25 時間。2 日より前に始まった窓はどの時刻帯(+14 の Pacific/Kiritimati、−11 の Pacific/Pago_Pago も check で見た)でも閉じている。今の窓を消すと数えが 0 に戻って天井の 2 倍まで通るので、それより短くはしない。1 分の窓(Lambda の流量)も同じ表なので同じ起床で消える(API key 1 つで最大 2 日 × 1440 行)。

起床は冪等キーの掃除(`purgeIdempotency`)と同じ:Workers の殻は `scheduled` のどの式でも、Lambda の殻は `scheduled` の仕事の並びに足す。cron を 1 つも持たない app(Lambda の `crons` が空)は、冪等キーと同じく起床が無いので掃除も走らない。

## DDL

- path:`db/framework/counter.sql`(生成器が `quotas` か `Lambda` を宣言した app に ▲ として吐く。fixture では `gen/fixtures/{quota,lambda_target,challenge}/db/framework/counter.sql`)
- 変える表:新しい表 `framework.counter`
  - 列:`name text NOT NULL`・`key text NOT NULL`・`window_start timestamptz NOT NULL`・`n integer NOT NULL`
  - 制約:`counter_pkey PRIMARY KEY (name, key, window_start)`(`counter_take` の `ON CONFLICT` の先)
  - 索引:`counter_window_start (window_start)`(掃除の `DELETE … WHERE window_start<$1`)
  - `CREATE SCHEMA IF NOT EXISTS framework` と `IF NOT EXISTS` で、2 回当てても通る
- schema の全体像への追随:framework の表に `counter` が 1 つ増える(`idempotency`・`cron_lease` の並び)。app の schema(`db/schema.sql`)は変わらない
- 当てる時:`quotas` を宣言した app を deploy する前、`Lambda` の殻を deploy する前(当てる前の要求は `counter_take` が落ちて 503)。staging / production には当てていない(鷹野専管)
- 実 PG で流した(使い捨ての PG 18、`build/b6-pg.txt`):DDL を 2 回当てて NOTICE だけ、`counter_take` が 1→2→3、`+09:00` の綴りの同じ時刻が同じ行、翌日の窓は 1、掃除で 2 日より前の 1 分の窓だけ消える、`\d` で列と制約と索引。並んだ 30 本の upsert が 1〜30 を 1 つずつ返した

## 使った条の番号

- **第 71 条 回数の天井の宣言(exit 4)**:`quotas` の `name` が `[a-z_][a-z0-9_]*` でない・`quotas` の中で重なる、`services` が空・在る Service でない、上限が負、`zone` が IANA の時刻帯の名(`Area/Location` の形か `UTC`、この node の ICU が知る名)でない。`+09:00` のようなずれの字と `JST` のような略称・小文字の綴りは断る
- 並ぶ便も番号を取るので、**merge の順で振り直す**(B8 の第 70 条の次として 71 を取った)

## 生成物の差

- **宣言しない app は基点と 1 字も変わらない**:基点の生成器(`ce0221e` の木で build)と今の生成器で `gen/fixtures/` の app(基点 32、今 33)を写しに生成して `diff -r`(時間と tmp の道を正規化)。差は `lambda_target`・`challenge`(どちらも `Lambda` を宣言)と新しい `quota` だけで、他の 30 app は出力・診断・exit code とも同じ(`build/b6-golden.txt`)。exit の内訳は基点と同じ(0 が 13→14 ── 増えたのは quota)
- `Lambda` を宣言した app(`lambda_target`・`challenge`、生成し直して commit):
  - `db/framework/counter.sql` を新しく出す
  - `src/gen/sql.mjs`:`framework/counter_sweep`・`framework/counter_take` の 2 行
  - `src/gen/shell.mjs`:`cron.mjs` の import に `sweepCounters`、`scheduled` に `execution.waitUntil(sweepCounters({db,run,at}))`
  - `src/gen/shell.lambda.mjs`:import に `sweepCounters` と `counter.mjs` の `takeCount`、仕事の並びに `sweepCounters({db,run,at})`、`const count=…takeCount(…)` と `lambda(app,{build,crons,secrets,count})`
  - `src/gen/build.mjs`・`targets.json`:`input` の hash(back の生成物が変わったため)
- 新しい fixture `gen/fixtures/quota`(notes の ★ を写し、`targets = [Workers, Lambda(faces: [])]` と `quotas = [Quota("search", ["note_list", "note_read"], party: 3, browser: 2, "Asia/Tokyo"), Quota("post", ["note_create"], party: 1, browser: 0, "Asia/Tokyo")]`)。`gleam run -m yumemi/gen -- gen/fixtures/quota gen/fixtures/quota` で 38 file、exit 0。`http_runtime.mjs` に `const quotas=[…]` と `http({…,quotas})`
- `quotas` だけを宣言し `targets` の無い(Workers だけの)app は、表・SQL・Workers の殻の掃除(`sweepCounters({db,run})`、予定の時刻を持たない殻なので呼びの時刻)が出て、`cron_lease` と Lambda の殻は出ない(test `workers_only_quota_counts_test`)

## framework の JS の差(生成物の外)

- `server/counter.mjs`(新):`takeCount`・`minuteStart`・`dayStart`(Intl の時刻帯で暦日の 0 時を出す。夏時刻の日も暦日ごとに 1 つの字)
- `server/http.mjs`:`quota`、`allowed` に `quota_exceeded`、本文に `quota` の名
- `server/cron.mjs`:`sweepCounters`・`counterRetentionDays`
- `server/target/lambda.mjs`:`limit` の所だけ(`options.count` を受け、1 分の窓で数えて `n<=perMinute`。`count` が無ければ `TargetError('limit_unavailable')` で投げ、入口が 503 `rate_limit` にする ── 全部通すのをやめた)。C4a の check の「limit は全部通す」の 1 件を新しい振る舞いに直した
- `gen_ffi.mjs`:`iana_zone`

## test

- 新規 `yumemi_016_b6_test`:**12 passed・0 failures**
  - 生成:`quota_is_generated_test`・`regenerated_fixtures_match_test`(quota 6 file、lambda_target 4、challenge 2)・`undeclared_app_has_no_counter_test`・`workers_only_quota_counts_test`
  - 第 71 条:`quota_shape_test`(名の形・重なり・services 空・無い Service・負)、`quota_zone_test`(`+09:00`・`JST`・`Asia/Nowhere`・`asia/tokyo`・空は exit 4、`UTC`・`America/New_York`・`America/Argentina/Buenos_Aires`・`Etc/GMT-9` は通る)
  - 子の node(`yumemi_016_b6_check.mjs`、計 33 件 ok):`party` 6(3 回通って 4 回目 429・2 つの Service が 1 つの数え・別の party・印を持つ party も party で)、`browser` 5(上限 2・`b:<id>`・両方無い 429・上限 0 の 429・party の 1 回)、`day` 7(Asia/Tokyo の 23:59:59.999 と 0:00、UTC との違い、New York の春と秋の切り替えの日、0 時を跨いで数え直し)、`order` 6(数え→Service の順・同じ db・落ちても戻さない・天井の外の Service・`quotas` の無い spec・送り直しは数えない・400 は数えない)、`lambda` 7(1 分 2 回で 3 回目が外・名と窓と env・次の分・`count` 無しは `limit_unavailable`・`count` の失敗は投げる・`takeCount`)、`sweep` 2
  - mutation:`n>limit` を `n>=limit` にすると `party` が 2 件 NG、数えを冪等の引きの前へ移すと `order` の送り直しが NG(戻して全部 ok)
- 直した既存の test:`yumemi_016_d0_test`(待ちの行 10 → 9、`quotas` だけの宣言は止まらない)7/0、`yumemi_016_c4b_test`(Lambda の殻の末尾が `count` 付き)11/0、`yumemi_016_c4a_check.mjs` の 1 件(上記)

## 7 root の test

- 前例(1 回の `gleam test` が 590 秒を超えた)どおり、module を子の node で 1 つずつ回した(`*_test` を順に呼ぶ)。`yumemi_test.main` の頭の framework の検査は gleeunit を外した写しで回した:`Framework checks passed: 25 groups`(`build/b6-fw.txt`)
- 1 回目(`build/b6-test.txt`):55 module で 8 件落ち。c4b の 1 件は私の変更(殻の末尾の字、上で直した)。残りは **Hex API の rate limit**(failure 2・live2 1・mcp 1・y0 1 は出力に `The rate limit for the Hex API has been exceeded`)と、同じ face の build の落ち(b1a・b2b の `unchanged` の article / cms が status 1・`client.mjs` 無し)
- 単独で回し直し(`build/b6-test-b1a-rerun.txt`・`build/b6-rerun.txt`):b1a 12/0・b2b 18/0・y0 4/0・failure 6/0・live2 16/0・mcp 4/0・c4b 11/0
- 合わせて **855 passed・0 failures(55 module)**
- 作業木の root に `node_modules` が無かったので `npm ci` した(gitignore の中)。fixture に symlink は置いていない(golden は写しで回した)

## README に足す文の案

Server declarations の節(`challenge` の箇条の後):

> - **`quotas`** (0.16.0) caps how many times a person may call a Service per calendar day: `pub const quotas: List(server.Quota) = [Quota(name: "search", services: ["search"], party: 500, browser: 100, zone: "Asia/Tokyo")]`. A request to one of `services` is counted against its session's party (limit `party`), or, without a party, against its signed browser mark (limit `browser`); the day turns over at midnight in `zone`, an IANA time zone name such as `Asia/Tokyo` or `UTC` (offsets like `+09:00` and abbreviations like `JST` stop with exit 4, rule 71). Once the count goes past the limit the request is refused with `429 {"code":"quota_exceeded","quota":<name>}`. A limit of `0` keeps that kind of caller out, and a request with neither a party nor a browser mark is refused without being counted, so dropping cookies does not lift the cap. The count is one `INSERT … ON CONFLICT DO UPDATE` on `framework.counter` (the DDL is generated at `db/framework/counter.sql`; apply it before deploying), run after the idempotency lookup and the human check and outside the Service's transaction: read Services gain one write per request, a replay of the same `Idempotency-Key` is not counted, and a request whose Service fails stays counted. Old windows are deleted two days after they start, on the same cron wake that purges idempotency keys.

Targets の節(Lambda の違いの箇条):

> - **API key rate limits on Lambda** are counted in Postgres (`framework.counter`, one-minute windows) instead of Cloudflare's Rate Limiting binding. The Postgres count is exact where the binding is an approximate per-location count, and every API key request writes one statement — including requests over the limit, which on Workers are refused without touching the database. Apply `db/framework/counter.sql` before deploying a Lambda target.

## musearch の追随(U-B6)への申し送り

`search_quota.mjs` との違い。U-B6 で決めが要る:
- musearch は運営の Staff(`resolved.subjects` に `kind: 'staff'`)を数えない。`Quota` に除外の語は無いので、yumemi の天井は Staff も数える
- musearch は言葉(`q`)を入れた検索だけを数える(`search_quota.mjs` の頭の注記。呼ぶ側の分けは見ていない)。`Quota` は Service の要求を全部数える ── 言葉の無い検索を別の Service に分けるか、数えを受け入れるか
- musearch は数えられないとき通す(fail-open)。yumemi は DB の失敗を 503 にする
- musearch の超過は Service の失敗(`Spent(AccountLimit / BrowserLimit)`、面の文言は種類で分かれる)。yumemi は入口の 429 `quota_exceeded` と天井の名だけで、party と browser のどちらの上限かは本文に無い
- musearch の検索は `Declared("adult")` を要るので印が必ずあるが、yumemi の「両方無い要求は 429」はその前提に乗る

## 確かめていないこと

- `gleam test` を 1 回の run で通しきってはいない(module ごとに分けて回した)
- 本物の Workers・Lambda・Neon で数えを回していない。SQL は使い捨ての PG 18(neon の HTTP の driver ではなく psql)で流しただけ。neon の driver が `RETURNING n` の int4 を数で返すことは既存の型の扱い(`types`)に拠り、見ていない(`takeCount` は字でも数にする)
- Workers の Intl が `Asia/Tokyo` 以外の時刻帯で node と同じ暦日を返すことは見ていない(node 24 の ICU でだけ見た)
- MCP の口(`tools/call`)の要求が 429 を JSON-RPC の失敗に写す形は、HTTP と同じ `failure` を通るはずだが test を書いていない
- `quotas` の Service が ★ の port のときの数えは、置いた(確かめの後)だけで test は無い
- cron を持たない app で掃除が走らないこと(冪等キーと同じ)への手当てはしていない
- Lambda の殻の `count` は呼ぶたびに `database(env, observe)` を組む(neon の HTTP の client で接続を持たない)。同時実行が多いときの重さは見ていない

---

# r2 ── ゲート 2 の P1 4 件の裁定と P2、release/0.16.0 の取り込み

真壁[IM]、2026-11-13。BRIEF `briefs/BRIEF-yumemi-016-b6-r2.md`(基点 `0feea93`)。

## 1 release/0.16.0 の取り込み(merge commit `1e1de65`)

`git fetch forgejo` の上で `git merge forgejo/release/0.16.0`(`15eb120`、C9・F2 が入った後)。衝突 8 file を hunk ごとに:

| file | 解き方 |
|---|---|
| `src/yumemi/gen/emit/back.gleam`(`lambda_shell` の import) | release の `runtime.mjs` の import(MCP の有無の `case`)を取り、その後に B6 の `counter.mjs` の `takeCount` の import を足す。殻の末尾(`count` と `lambda(app,{build,crons,secrets,count})`)は自動で混ざった |
| `test/yumemi_016_d0_test.gleam`(notes の件数) | 待ちの行は自動で混ざり C9 の 2 行・B6 の 1 行が外れて 7 行。件数の注記を両方の便を書いた 1 文にし、14 → 7 |
| `gen/fixtures/lambda_target/src/gen/{build.mjs,shell.lambda.mjs,targets.json}` | release の側を取ってから merge 後の生成器で生成し直し(C9 の `system` の殻と B6 の `count`・`sweepCounters` の両方が入る) |
| `gen/fixtures/challenge/src/gen/{build.mjs,shell.lambda.mjs,targets.json}` | 同上 |

衝突しなかった `gen/fixtures/quota` も merge 後の生成器で生成し直して merge commit に入れた(C9 の殻の行が入る)。条の番号は B6 が第 71 条、F2 が第 72 条で重ならない。

## 2〜8 の充足

| # | 項 | どこ |
|---|---|---|
| 2 P1-1 | 429 `quota_exceeded` の本文に `reason`。使い切った(数えた後の数が上限を超えた、と上限 0)は `"exhausted"`、party も印も無ければ `"unidentified"`。status と code は今のまま | `http.mjs` の `quota` |
| 3 P1-2 | 第 71 条:`browser` が 0 より大きい天井で `browser`(BrowserCookie)の宣言が無い app を exit 4。fixture `quota` に申告の種類の無い印 `BrowserCookie(cookie: "_qb", key_binding: "QUOTA_BROWSER_KEY", max_age_days: 400, declarations: [])` を足した | `reader/cms.gleam` の `quota_notes`、`gen/fixtures/quota/src/server.gleam` |
| 4 P1-3 | Service が 5xx で終わった要求は数えを 1 戻す(`framework/counter_give`:`UPDATE … SET n=n-1 WHERE name=$1 AND key=$2 AND window_start=$3 AND n>0` の 1 文)。4xx は戻さない | `http.mjs` の `execute` → `quotaReturned`、`counter.mjs` の `giveCount`、`emit/counter.gleam` |
| 5 P1-4 | Lambda の API key の入口は鍵が resolve できた要求だけを数える(知らない鍵は数えずに 401)。行の名 `limit:api_key`・1 分の窓は今のまま | `target/lambda.mjs` の `limitAfterResolve:true`、`http.mjs` の検査 5・6、`target.mjs` の typedef |
| 6 P2-1 | `dayStart` の注記を「暦日ごとに 1 つに決まる字(その日の最初の時刻とは限らない ── America/Santiago の 2026-09-06 は前日の 23:00 の字)」に。Santiago は node で `2026-09-06T03:00:00.000Z` を確かめた | `counter.mjs` |
| 7 P2-2 | **検査を締めた**(下) | `gen_ffi.mjs` の `iana_zone` |
| 8 P2-3 | Lambda の 1 分の窓を `counter.mjs` の `minuteStart` に | `target/lambda.mjs` の `limit` |

### 決めたこと

- **P1-3 の戻しの範囲**:最後の応答の status が 500 以上なら、この要求で数えた天井を全部 1 戻す(DB・connector の失敗、`unavailable`、★ の port の 5xx も)。`execute` の出口 1 か所で見るので、返り道ごとに書かない。ほかに、並んで来た同じ冪等キーの 2 本目(一意の制約で落ちて 1 本目の記録の応答を返す道)も戻す ── 送り直し(記録の応答)は数えない、の r1 の決めの穴を同じ 1 文で塞いだ。上限を超えた要求(429)と、2 つ目の天井で 429 になった要求の 1 つ目の数えは戻さない(4xx)
- **戻しの 1 文が落ちたとき**:応答は 503 のまま、log の 1 行 `{yumemi:'quota.give_failed',service,quota}`(値は載せない)。数えは 1 多く残る(DB が落ちている時なので、人の 1 日より応答の確かさを取った)
- **P1-4 を Lambda だけにした理由**:Workers の `limit` は binding の数え(行を作らない)で、鍵を引く前に数えると知らない鍵の洪水を DB の前で 429 にできる。Lambda は数え自体が DB の 1 文なので、引く(読み 1 文)の方が安い。Target に `limitAfterResolve`(任意、無ければ今まで)を足し、Lambda の Target だけが立てる。Workers の `target/env.mjs` は差分 0
- **P2-2 の締め方**:Intl は大文字小文字を見ずに正しい綴りへ寄せる(`asia/tokyo`・`Asia/tokyo`・`ASIA/TOKYO` → `Asia/Tokyo`)。寄せた名と大文字小文字だけが違う綴りを断る。ICU が別の名へ寄せる別名(`US/Eastern` → `America/New_York`、`America/Argentina/Buenos_Aires` → `America/Buenos_Aires`)は寄せた先と比べられないので、頭の大文字の形だけを見る(通る)。r1 の報告 52 行目の「小文字の綴りは断る」は、この r2 で「大文字小文字の違う綴りは断る(ICU が別の名へ寄せる別名は頭の 1 字だけ)」になった。診断の文に「大文字小文字も正しい綴り」を足した

## DDL

- path:`db/framework/counter.sql` は**変えていない**(表・列・制約・索引は r1 のまま)。足したのは SQL の既定 `framework/counter_give` の 1 本(`sql.mjs`、DDL ではない)
- schema の全体像への追随:無し。staging / production には当てていない

## test

- `node test/yumemi_016_b6_check.mjs <case>`(`build/b6r2-check-*.txt`):party 6・browser 5・day 7・order 10・lambda 9・sweep 2、**計 39 ok・0 NG**
  - 足した/変えた:429 の `reason`(`exhausted` を全部の 429 の判定に、`unidentified` を両方無い要求に)、Service の 5xx で `counter_take` → `invoke` → `counter_give` の順と同じ (name, key, window) で行が 0、connector の 503 も戻す、業務の失敗(Fail `not_found`)は戻さない、戻しの 1 文が落ちても 503 と `quota.give_failed` の log、**冪等キーの要求が 5xx の後に同じ鍵で送り直されて party: 1 の post でも通り、3 回目は記録の応答、行は 1**、**Lambda の Target で知らない鍵を 5 本流して全部 401・`count` の呼び 0・行 0、引けた鍵は `limit:api_key` で 3 回目が 429**
  - mutation(build の写しで):`limitAfterResolve` を false にすると lambda の 2 件が NG、`quotaReturned` を外すと order の 4 件が NG(戻して全部 ok)
- gleam(`build/b6r2-yumemi_016_*_test.txt`):`yumemi_016_b6_test` 13/0(足した `quota_browser_needs_cookie_test`:宣言を外すと第 71 条の 1 行で exit 4、天井を `browser: 0` にすれば宣言が無くても 0。`quota_zone_test` に `Asia/tokyo`・`ASIA/TOKYO` の止まりと `US/Eastern` の通り)、`yumemi_016_d0_test` 7/0、`yumemi_016_c4b_test` 11/0
- node:`yumemi_016_c4a_check.mjs` 51 ok・0 NG、`yumemi_target_check.mjs` 33 ok・0 NG
- root の `gleam test` を 1 回(`build/b6r2-test.txt`、他の便の `gleam test` が 3 本並んで走る中):**870 passed, 1 failures**。落ちたのは `yumemi_live_test.live_on_workerd_test` の 1 件で、Hex の rate limit ではない。子の `test/yumemi_live_check.mjs` を単独で回すと 1 回目は `expiry:`(期限の 2 秒前の札・close の 4001)の 2 件 NG で他 91 ok(`build/b6r2-live-rerun.txt`)、続けて 2 回回して **2 回とも 93 ok・0 NG**(`build/b6r2-live-rerun{1,2}.txt`)。期限の秒に寄る検査が並走の負荷で揺れたものと見ている(live の socket の道は `quota` を通らず、`quotaReturned` は数えの無い要求をそのまま返す)
- 宣言しない fixture の golden は回し直していない:r2 で生成器に入れた変えは `counter.queries`(`quotas` か `Lambda` の app だけ)・`quota_notes`(`quotas` の行ごと)・`iana_zone`(`quota_notes` からだけ呼ぶ)で、宣言しない app の道に入らない

## README に足す文の案の直し(r1 の案から)

- `429 {"code":"quota_exceeded","quota":<name>}` → `429 {"code":"quota_exceeded","quota":<name>,"reason":"exhausted"|"unidentified"}`(`unidentified` は party も browser の印も無い要求)
- 「a request whose Service fails stays counted」→「a request whose Service fails with a 5xx (database or connector failure) is given its count back, so a transient failure followed by a retry with the same `Idempotency-Key` is counted once; business failures (4xx) stay counted」
- `browser` の文に「A quota with `browser` above 0 needs a `browser` (BrowserCookie) declaration (rule 71)」、zone の文に「spelled with the exact case (`Asia/tokyo` stops)」
- Lambda の箇条の「every API key request writes one statement」→「every API key request whose key resolves writes one statement; unknown keys are refused with 401 without being counted」

## 確かめていないこと(r2)

- `framework/counter_give` の SQL を実 PG で流していない(r1 の使い捨ての PG は残していない)。偽の DB の test でだけ見た
- Lambda で知らない鍵を数えない道は、Lambda の Target と http の検査 5・6 を node でつないだ test でだけ見た。本物の Lambda では回していない
- root の `gleam test` は 1 回で 1 件落ち、その module の子を単独で回して通した(上)。root を通しで回し直してはいない
- P1-5(cron の無い app の掃除)はこの便で触っていない(BRIEF のとおり)

# results yumemi-016-b13 ── 失敗の符号と status(`Failure`)、数える口の Service を route から外す、B15b の P1

真壁[IM]、2026-11-12。基点 `323f230`(release/0.16.0)+ BRIEF `7b35821`。branch `impl/016-b13`。証跡は `build/b13-*.txt`(git の外)。版の行・CHANGELOG・README・tag・push は触っていない。列 R(`runtime.mjs`・`emit/runtime.gleam`・`emit/codec.gleam`・`emit/verb.gleam`)、列 S(`back.gleam`・`worker.mjs`・`target/*`・`cron.mjs`)、列 A(`gear*`・`kit.gleam`)は触っていない。`server.gleam`・`reader/server.gleam` は B13 の所だけ(`ServiceStatus` の 2 行、`failure_of` の 1 枝、待ちの行 `"B13"` の削除)。ゲート 2 は鷹野さんが起こす。

## 1〜8 の充足

| # | 中身 | 置き場 | 充足 |
|---|---|---|---|
| 1 | `Status(code:, status:)` を runtime の表に。`failureStatus` は表 → ★ `failure_status` → 422 | `gen/emit/http.gleam`(`const failures`)、`server/http.mjs`(`failureStatus`) | 済 |
| 2 | `ServiceStatus(service:, code:, status:)` を足し、`Status` より先に効く。無い Service は exit 4。musearch の行の分け | `server.gleam`・`gen/model.gleam`・`gen/reader/server.gleam`・`emit/http.gleam`・`http.mjs` | 済(表は下) |
| 3 | `Constraint(name:, code:)` を表に。DB の失敗(SQLSTATE 23)の `constraint` がその名なら符号 `code` の業務の失敗 | `server/http.mjs` の `failure` の中(★ `failure` より先) | 済(status の引き方は「決めたこと」) |
| 4 | 重なりの exit 4、条の番号 | `emit/http.gleam`(`failure_notes`) | 済。**第 65 条・第 66 条を使った**(下) |
| 5 | `routeSkip` の置き換え:数える口の Service を route の表から引かない、route の宣言が名指せば exit 4 | `server/http.mjs`(`routesFor`)、`emit/http.gleam`(`counted_route_notes`) | 済(`Internal` は止めない ── 下) |
| 6 | B15b のゲート 2 の P1-1・P1-3・P1-4 | `server/http.mjs`、`server/codec.mjs` | 済 |
| 7 | test | `test/yumemi_016_b13_test.gleam`・`_check.mjs`・`_test_ffi.mjs`、d0・r0・b15b の追随 | 済 |
| 8 | root の `gleam test` | 下「test」 | 下 |

## 使った条の番号(merge の順で振り直す)

- **第 65 条** 失敗の符号と status の宣言(exit 4):status が 400〜599 の外、`ServiceStatus` の Service が無い、同じ符号の `Status` が 2 つ、同じ (Service, 符号) の `ServiceStatus` が 2 つ、同じ名の `Constraint` が 2 つ、符号が `[a-z][a-z0-9_]*` でない、制約名が SQL の素の識別子でない
- **第 66 条** 数える口の Service は route を持たない(exit 4):門の `pageview` の `ToService` が指す Service を、`routes` の `Route` / `RouteVia` か `aliases` の `Alias` が名指す

B2a も並んで番号を取るので、merge の順で振り直す(文言の中の「(第 65 条)」「(第 66 条)」と `emit/http.gleam` の注記の 2 か所、test の期待の字)。

## 決めたこと

### 表の形(1〜3)

- 生成器は宣言のある app だけに `const failures={status:{'符号':status,…},services:{'Service':{'符号':status,…},…},constraints:{'制約名':'符号',…}};` を書き、`http({…,failures})` へ渡す。並びは宣言の順。宣言が無ければ字も出ない
- runtime の引き:`services[Service][符号]` → `status[符号]` → ★ `failure_status(service, code)` → 422。表の引きは `Object.hasOwn` で、`constructor` などの継ぎの名を拾わない
- 符号と制約名の綴りを第 65 条で縛ったのは、表の字を JS の literal に `'…'` で書くため(引用符を含む名で生成物が壊れない)と、runtime が業務の失敗と読む綴り(`[a-z][a-z0-9_]*`)に揃えるため

### 制約の写し(3)

- 置き場は `failure` の中、`connector` の 503 の後、★ `failure` の前。写すのは `error.code` が `23` で始まる(SQLSTATE の class 23、一意・FK・CHECK・排他)ときだけ。応答の本文は `{code}` だけ(`apiEncode` を通さない)、unavailable の log は出さない
- **status は `failureStatus` で引く(表 → ★ `failure_status` → 422)。**brief は「1・2 の表、無ければ 422」。★ `failure_status` を挟んだのは、同じ符号が logic の Fail で来たときと制約の違反で来たときに status が割れないようにするため(musearch は U-B13 の途中で `failure_status` を残すので、表に移す前の符号でも Fail と同じ status になる)。表だけにしたいなら `failureStatus` を呼ばず 2 つの表を直に引く 1 行に替えれば足りる
- **★ `db_error` は今のまま表より先に走る**(`execute` の catch が `db_error` を呼んでから `failure` を呼ぶ)。musearch の `dbError` の行は、U-B13 で `Constraint` に移した行から消えていき、残った行(下の表の「書けない」)は `db_error` に残る
- 表に無い制約、class 23 の外の SQLSTATE は前のとおり(503 unavailable と log の 1 行、★ `failure` に届く)

### 数える口の Service(5)

- runtime:`routesFor`(HTTP の照合と MCP の tool の両方が呼ぶ 1 本)が、`pageviews` の `sink.type==='service'` の Service と、その別名の行(`target` がその Service)を除く。受け口(`pageviewService`)は `registry` を直に引くので今までどおり呼ぶ
- 生成器(第 66 条):`Route` / `RouteVia` と `Alias` が名指せば exit 4。**`Internal(service:)` は止めない** ── `Internal` は口を作らない宣言で、「受け口だけが呼ぶ」と食い違わない(registry の行は path が null で、受け口の `registry.find` は引ける)。brief の「route の宣言がその Service を名指していれば」を「口を作る宣言が」と読んだ
- musearch の `routeSkip`(`pageview_record`)は、門の `ToService("pageview_record")` があるのでこの除きで要らなくなる。musearch に `pageview_record` の `Route` / `Alias` があれば第 66 条で止まる(musearch の宣言は見ていない)

### B15b の P1(6)

- **P1-1:**`signBrowser` が鍵を取れずに投げるとき、`{"yumemi":"browser.key_missing","binding":"<名>","reason":"absent"|"short"}` を 1 行。値は出さない。`verifyBrowser`(要求ごとに走る)は今までどおり黙って null(要求ごとに行が出るのを避けた)。503 の応答には前から `request.unavailable` の行も付く
- **P1-3:**`Origins` を宣言した入口だけ、env の項と要求の `Origin` の両方を `URL.origin` に通して比べる(scheme と host の小文字化、`:443`・`:80` の除去、path の除去)。`https?` 以外・読めない値・`null` の Origin は通さない。外れたら `{"yumemi":"origin.refused","entry":"<入口>","origin":"<要求の Origin、200 字まで>"}` を 1 行。socket の口は前から `liveRefused` が reason `origin` の 1 行を出すので、2 行にしない。**宣言の無い入口の比べは前のまま(完全一致、log 無し)。**API key の入口の exit 4 は B15b の止めのまま、test を足した
- **P1-4:**`codec.mjs` の `typeName` の投げる文言で、欄の名は値が prelude の `CustomType`(Gleam の構成子)のときだけ書く。★ の素の object・Gleam でない class は `(fields: not a Gleam value)`。`codec.mjs` は brief の禁止の列挙に無く、置き場がここしか無い(http.mjs は文言から値の種類を見分けられない)。R0 の check の `Mystery` を `CustomType` の子にし、素の class の 1 行を足した(7 → 8 行)

## musearch の行の分け(`~/yumemism_repo/musearch` の branch `staging`、`api/src/http_hooks.mjs`、最後の変更 `798caaf76`)

### `failureStatus`(250〜369 の 120 行)

| 分け | 行 | 表の行に開くと |
|---|---|---|
| `Status` で書ける | **1**(367 `name_taken`・`persona_already_on_store` → 409) | `Status` 2 行 |
| `ServiceStatus` で書ける | **74** | `ServiceStatus` 155 行(重なりを除くと 154 ── `customer_edit`・`name_required` が 317 と 319 に同じ 400 で 2 回。移すときに 1 つにしないと第 65 条で止まる) |
| どちらでも書けない | **0** | ── |
| 判定の行でない | 45(注記 42、`export function`・`return undefined`・`}` の 3) | ── |

- 同じ (Service, 符号) で status の違う行は無い。musearch の行の順(Service ごとの行が先、367 の全体の行が最後)は、表の `ServiceStatus` → `Status` の順と同じ結果になる
- 74 行は全部 `ServiceStatus` で数えた。符号ごとに見ると、どの符号も行の中の status は 1 つ(例:`not_found` は 32 の Service で 404、`invalid_argument` は 25 の Service で 400)。`Status` にまとめられるかは、行に無い Service がその符号を返すか(返すなら今は 422)に依り、この file からは決まらない
- 移せば `failureStatus` の hook は丸ごと消える

### `dbError`(545〜700 の、`if(` で始まる 88 行)

制約名(`error.constraint`)で分ける行 37、分けない行 51(P0001 の文言・connector・Service の名だけ。`if(error.code==='23505') {` などのブロックの頭 3 行を含む)。37 行の分け:

| 分け | 行 | 行番号 |
|---|---|---|
| `Constraint` で書ける(そのまま) | **10** | 652・654・655(23P01 の排他 3 つ)、676(handle 3 つ)、684、686(`key_taken` は `Status(key_taken, 409)` を足す)、689・690・691、697 |
| `Constraint` で書ける(条件付き) | **19** | 573・599・602・604・613・617・621・625・629・632・635・637・641・651・667・678・679・681・687 |
| `Constraint` で書けない | **8** | 571(本文に `field`)、577(Service で符号も status も 503 も変わる)、624・628(同じ制約が Service で違う符号)、638(同じ)、683(本文に持ち主の id を読んで足す)、692(`recoverRosterUpsert`)、693(本文に読んだ id) |

- 「条件付き」は、行が `name===…` で Service を縛っているのに `Constraint` は Service を見ない(その制約が他の Service から落ちても写る。前は 503 か別の行)か、status に表の行を足す要る(617・621・641・667 の `conflict`・`duplicated` の 409 は今の `failureStatus` に無い ── `ServiceStatus` を足すと logic の Fail の同じ符号の status も動く)か、status が Service ごとの表に依る(678 `forbidden`、679 `ledger_store_taken`、687 `already_sent` は今は Service を問わず 403 / 409、表に移すと表に在る Service だけがその status で他は 422)
- 629 は 625 と同じ制約・同じ符号、635 は 632 と同じなので、`Constraint` の行は 1 つずつで足りる
- 書ける 29 行を開くと `Constraint` 41 行(制約名 41)。書けない 8 行は U-B13 の後も ★ `db_error` に残る

## 生成物の差

- **宣言の無い app:差 0。**基点 `323f230` の `git archive` を scratch に置いて `gleam build`(`build/packages` は作業木から写した)、`gen/fixtures/` の top の 27 app(`src/` のある dir)を両方の生成器で生成した。面の `node_modules` に作業木の esbuild を symlink し、面の `gleam.toml` の yumemi の path をそれぞれの root に替えた(この替えた `gleam.toml` は比べから外した)。exit code は 27 とも同じ(0 が 10、1 が 1、3 が 2、4 が 13、5 が 1)、stdout と stderr(path と時間を正規化)も同じ、生成物を含む app の file の 738 件も byte で同じ(`build/b13-compare-top.txt`)
- 宣言のある app:`src/gen/http_runtime.mjs` だけが変わる ── `const failures={…};` の 1 行と、`http({…})` の引数の末尾の `,failures`(`failures_are_generated_test` が字で縛る)
- 入口の振る舞い:宣言の無い app で変わるのは、門の `pageview` が `ToService` の app の数える口の Service が route(HTTP と MCP の tool)から消えること(5 の裁定どおり)。fixture には `ToService` の app が無い(cms は `Store`)。他(P1-1 の log の 1 行、P1-4 の文言)は応答を変えない

## test

- 新しい `yumemi_016_b13_test`:12 本(生成器 6 本、子の node の 6 case)。部分走り(scratchpad の runner が module の `*_test` を呼ぶ)で **12 passed, 0 failures**(`build/b13-sub-1.txt`)
  - 生成器:3 語の表(宣言の順、`ServiceStatus` は Service ごとにまとまる)、同じ符号の `Status`・`ServiceStatus`・別の Service は重なりでない、第 65 条の 8 つの止めと幅の端(400・599 は通る)、宣言の無い app に `failures` の字が無い、API key の入口の `Origins` で exit 4、第 66 条(`Route`・`Alias` で exit 4、`Internal` と名指さない app は 0)
  - node の check(`node test/yumemi_016_b13_check.mjs <case>`、計 48 行 ok・NG 0):`status` 11(`ServiceStatus` → `Status` → hook → 422、表が hook より先、継ぎの名、表の無い spec は前と同じ、Service の Fail の応答)、`constraint` 10(写しと status、Service ごとの status、status の無い符号は 422、hook の status、CHECK、表に無い制約は 503 と log、class 23 の外、表の無い spec、★ `failure` より先、表に無ければ ★ `failure` に届く)、`counted` 6(Service と別名の行が 404、他の Service と宣言の無い spec と `Store` は前と同じ、受け口は呼ぶ)、`keys` 5、`origins` 14、`log` 2
- 追随した test:`yumemi_016_d0_test`(待ちの行 B13 を外し 17 → 16、`failures` 単独は止め無し)7 passed 0 failures。`yumemi_016_r0_test`(`typeName` の行 7 → 8)。`yumemi_016_b15b_check.mjs` の `keys`・`origins` は B13 の新しい log の行で STDERR が付いたので、その 2 case の頭で `console.error` を黙らせた(部分走りで `yumemi_016_b15b_test` 16 passed 0 failures、`yumemi_016_r0_test` 4 passed 0 failures)
- 部分走り:`yumemi_012_y6_test` 14 passed 0 failures。`yumemi_mcp_test` は 1 回目に 1 本が `plain` の写しの生成で `The rate limit for the Hex API has been exceeded`(`build/mcp-fx/gen-plain.txt`)、単独で回し直して **4 passed, 0 failures**(`build/b13-final-yumemi_mcp_test.txt`)。作業木に root の `node_modules` が無かったので `npm ci` を回した(`build/b13-npm-ci.txt`)
- **root の `gleam test`(`build/b13-gleam-test-full.txt`、18:48〜19:12):`723 passed, 1 failures`。**落ちた 1 本は `yumemi_live_test.live_on_workerd_test`(`test/yumemi_live_check.mjs` の expiry の行)。この機械の load average は 20〜21 だった(`uptime`)
  - `node test/yumemi_live_check.mjs` を単独で 3 回:1 回目は NG 4(expiry の 3 行と、その後の run の `readyState` の TypeError)、2 回目は **ok 93・NG 0(期待の 93 行)**、3 回目は NG 2(expiry の 1 行と同じ TypeError)(`build/b13-live-check*.txt`)。runner での module の回し直しは 2 回とも `3 passed, 1 failures`。落ちるのは毎回 expiry(札の期限の秒の計り)の行だけで、brief の失敗例「期限の check は 0.15.0 でも負荷の下で揺れる」の類と見ている。この便は live の札と期限に触れていない(socket の口で変えたのは `Origins` を宣言した入口の Origin の比べだけ)
  - 1 回目の 10 分の枠で切れた run(`build/b13-gleam-test.txt`、340 本まで緑)も残してある
- 全体の run の後に `emit/http.gleam` の module の頭の注記に 1 行(`failures` の表)を足した。注記だけで生成物は変わらない

## README に足す文の案

> **失敗の符号と status(0.16.0)**:`src/server.gleam` に `pub const failures: List(server.Failure)` を書くと、Service の業務の失敗(logic の `Fail`)の HTTP の status を宣言で持てる。`Status(code: "name_taken", status: 409)` は符号ごと、`ServiceStatus(service: "store_read", code: "not_found", status: 404)` はその Service だけで、`ServiceStatus` が先に効く。どちらにも無い符号は ★ の hook `failure_status`、それも無ければ 422。status は 400〜599 だけを書ける。`Constraint(name: "note_title_key", code: "title_taken")` は、DB の制約(一意・FK・CHECK・排他)の違反を符号 `title_taken` の業務の失敗に写す(応答は `{"code":"title_taken"}`、status は同じ表)。表に無い制約の違反は今までどおり 503 `unavailable`。★ の hook `db_error` は表より先に走る。
>
> **数える口の Service は route を持たない(0.16.0)**:面の門の `pageview` が `ToService("<service>")` で指す Service は、受け口(`<prefix>/_yumemi/pageviews`)だけが呼ぶ。その Service の route は HTTP の照合と MCP の tool から外れ(直に叩くと 404)、`routes` の `Route` / `RouteVia` や `aliases` で名指すと生成が止まる(exit 4)。★ の hook `route_skip` で外していた app は、その行を消せる。
>
> **`Origins` の比べ(0.16.0)**:`Origins` の env の項と要求の `Origin` は、scheme と host を小文字にし、既定の port(`https` の `:443`、`http` の `:80`)を除いて比べる。外れた書きは 403 と、要求の origin と入口の名の log の 1 行。
>
> **browser の鍵(0.16.0)**:browser の署名の鍵が無い・32 字より短いと、印を焼く要求は 503 になり、log に `browser.key_missing`(鍵の env の名と理由 `absent` / `short`、値は出さない)の 1 行が出る。鍵を替えると、在来の browser cookie(印と申告)は全部無効になる。

## 確かめていないこと

- musearch の宣言(`pageview_record` に `Route` / `Alias` があるか)と、musearch の `http_hooks.mjs` を表に移したときの振る舞い(U-B13 の仕事)
- MCP の `tools/list` から数える口の Service が消えること:`routesFor` が HTTP と MCP の共通の 1 本なのでそう読んだが、MCP の口で直には回していない
- 実の PostgreSQL の error の object(`code`・`constraint` の欄)は偽の Error で代えた。`postgres.js` / `pg` の欄の名が `constraint` であることは、今の `unavailableLog` と musearch の `dbError` が同じ欄を読んでいることに依る
- 列 R の B2a との merge:`server.gleam`・`reader/server.gleam`・`test/yumemi_016_d0_test.gleam` の待ちの行の並び(B2a も自分の行を外す)は隣の行なので、merge で当たる見込みがある(推測)

## r2(真壁、2026-11-12、BRIEF `briefs/BRIEF-yumemi-016-b13-r2.md`、基点 `f537327`)

ゲート 2(`briefs/gate2-yumemi-016-b13.md`)の P1-1・P1-4・P2-1〜3 と、条の振り直し。P1-2・P1-3・P1-5 は触っていない。触った file は r1 の 14 file の内の 4 つ(`server/http.mjs`・`gen/emit/http.gleam`・`test/yumemi_016_b13_test.gleam`・`test/yumemi_016_b13_check.mjs`)と、この results。証跡は `build/b13r2-*.txt`(git の外)。

### 1〜6 の充足

| # | 中身 | 置き場 | 充足 |
|---|---|---|---|
| 1 | P1-1:`routesFor` で path の無い行(`Internal` の Service)を外す | `server/http.mjs` の `routesFor`(`.filter(r=>typeof r.path==='string')`、System の除き・数える口の除きの後、媒体の比べの前) | 済。check の `counted` に 1 行 |
| 2 | P1-4:63 byte を超える制約名を第 65 条で止める | `emit/http.gleam` の `failure_notes`(素の識別子の形を満たして `string.byte_size > 63` のとき) | 済。gleam の test に 64 byte が止まり 63 byte が通る 3 行 |
| 3 | 条の振り直し:63 → 65、64 → 66(B2a が 63・64 を使う) | `emit/http.gleam`(注記と文言)、`http.mjs:31`(P2-1)、`yumemi_016_b13_test.gleam`、この results の r1 の節 | 済(下に grep) |
| 4 | P2-2:第 66 条の止まる側の 2 つの期待に「(第 66 条)」 | `yumemi_016_b13_test.gleam`(`routes` と `aliases` の期待を文言の末尾まで) | 済。止まらない側の `says(lines, "第 66 条") |> should.be_false` 2 つはそのまま |
| 5 | P2-3:socket の `live.refused`(reason `origin`)に要求の Origin(200 字まで) | `server/http.mjs`(`liveRefused` に追いの欄、HTTP の `origin.refused` と同じ `originLogged`) | 済。check の `origins` に 2 行 |
| 6 | check と gleam の test | 下 | 済 |

### P1-1 の確かめ

- **直す前の形で落ちる:**`http.mjs` を直す前に check の `counted` を回し、新しい行が `NG an Internal Service (path null) does not break the other routes 503`(`request.unavailable` の `TypeError` の log が 2 行)。直した後は ok
- 外した行は path が無いので HTTP の照合にも MCP の tool(`toolsOf` が `routesFor` を引く)にも出られない行で、出せる行は減らない。受け口(`pageviewService`)の `registry.find` は `routesFor` を通らないので今までどおり

### P1-4

- 判定は「素の識別子の形で、かつ 63 byte を超える」とき `…の制約名が 63 byte を超える(第 65 条、PostgreSQL は識別子を 63 byte で切る)`。形の外の名は前のとおり「SQL の素の識別子でない」の 1 行だけ(2 行にしない)。素の識別子は ASCII だけなので byte と字は同じ数

### P2-3

- `liveRefused(s,reason,extra)` に追いの欄を足し、Origin の外れのときだけ `origin` を載せる。字は HTTP の `origin.refused` と同じ口(`originLogged`:要求の Origin の 200 字まで、無ければ null)。他の reason の行は前と同じ
- check:`socket: the refused line carries the request Origin like origin.refused`、`socket: the Origin in the line is cut at 200`

### 振り直した後の grep(`grep -rn "第 6[3-6] 条" src test briefs/results-yumemi-016-b13.md`、`build/b13r2-grep-articles.txt`)

r2 の節を書く前に 37 行、第 65 条 25 回・第 66 条 16 回、**旧番号(63・64)は 0 回**。file ごとに results 9・`emit/http.gleam` 13・`http.mjs` 1・`yumemi_016_b13_test.gleam` 14。src と test の行:

```
src/yumemi/server/http.mjs:31:// route の宣言がその Service を名指すのは生成器が止める(第 66 条)
src/yumemi/gen/emit/http.gleam:163:  // …(`failures`)の止め(第 65 条)と、数える口の Service の route(第 66 条)
src/yumemi/gen/emit/http.gleam:477:/// …名と符号の形は第 65 条が見てある
src/yumemi/gen/emit/http.gleam:530:/// 第 65 条 失敗の符号と status の宣言(exit 4):…
src/yumemi/gen/emit/http.gleam:594:            <> " が 400〜599 の外(第 65 条)",
src/yumemi/gen/emit/http.gleam:604:            <> "\" が [a-z][a-z0-9_]* でない(第 65 条、業務の失敗の綴り)",
src/yumemi/gen/emit/http.gleam:611:              False -> [declared <> "の Service が無い(第 65 条)"]
src/yumemi/gen/emit/http.gleam:619:                declared <> "の制約名が SQL の素の識別子でない(第 65 条)",
src/yumemi/gen/emit/http.gleam:624:                <> "の制約名が 63 byte を超える(第 65 条、PostgreSQL は識別子を 63 byte で切る)",
src/yumemi/gen/emit/http.gleam:635:      "http: failures の Status(code: \"" <> code <> "\")が 2 つ以上ある(第 65 条)"
src/yumemi/gen/emit/http.gleam:642:      <> "\")が 2 つ以上ある(第 65 条)"
src/yumemi/gen/emit/http.gleam:645:      "http: failures の Constraint(name: \"" <> name <> "\")が 2 つ以上ある(第 65 条)"
src/yumemi/gen/emit/http.gleam:662:/// 第 66 条 数える口の Service は route を持たない(exit 4):…
src/yumemi/gen/emit/http.gleam:681:      <> " を名指している ── 数える口の Service は受け口だけが呼び、route を持たない(第 66 条)"
test/yumemi_016_b13_test.gleam:2://// Service を route の表から外すこと(第 66 条)、…
test/yumemi_016_b13_test.gleam:105:/// 第 65 条:status の幅の外・…
test/yumemi_016_b13_test.gleam:115/119/124/127/130/133:(第 65 条)の止まる期待 6 つ
test/yumemi_016_b13_test.gleam:143:  says(lines, "の制約名が 63 byte を超える(第 65 条") |> should.be_true
test/yumemi_016_b13_test.gleam:204:// ── 生成:数える口の Service の route(第 66 条)──
test/yumemi_016_b13_test.gleam:250:  says(lines, "第 66 条") |> should.be_false
test/yumemi_016_b13_test.gleam:261:    "routes の POST /api/pv が…route を持たない(第 66 条)",
test/yumemi_016_b13_test.gleam:274:    "aliases の pv_alt が…route を持たない(第 66 条)",
test/yumemi_016_b13_test.gleam:284:  says(lines, "第 66 条") |> should.be_false
```

results の 9 行は r1 の節(12・20・21・23・31・43・44・59・90 行)の番号を同じく替えたもの。

### test(r2)

- `node test/yumemi_016_b13_check.mjs <case>` の 6 case(`status`・`constraint`・`counted`・`keys`・`origins`・`log`):**ok 51・NG 0**、STDERR 0 行(`build/b13r2-check-b13.txt`)。r1 の 48 行に `counted` 1・`origins` 2 を足した
- `node test/yumemi_016_b15b_check.mjs <case>` の 7 case(`idempotent`・`target`・`keys`・`origins`・`pageview`・`log`・`live`):**ok 42・NG 0**、STDERR 0 行(`build/b13r2-check-b15b.txt`)
- gleam の `yumemi_016_b13_test`(scratchpad の runner が module の `*_test` を呼ぶ):**12 passed, 0 failures**(`build/b13r2-yumemi_016_b13_test.txt`)。念のため `yumemi_016_b15b_test` も **16 passed, 0 failures**(`build/b13r2-yumemi_016_b15b_test.txt`)
- root の `gleam test` は回していない(brief どおり)

### 確かめていないこと(r2)

- 実の `Internal` を使う app の生成物で入口を回すこと(check は registry の行を `path: null` で作って代えた。行の形はゲート 2 の node の確かめと同じ)
- 63 byte の止めが実の PostgreSQL の切り方(byte 単位、多 byte の字の途中)と合うこと:素の識別子は ASCII だけなので字の途中は起きないと読んだ

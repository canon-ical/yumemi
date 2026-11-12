# results yumemi-016-b15b ── 冪等の外し・数える口の path・入口ごとの origin

真壁[IM]、2026-11-12。基点 `29641d3`(release/0.16.0)+ BRIEF `9e0175f`。branch `impl/016-b15b`。証跡は `build/b15b-*.txt`(git の外)。版の行・CHANGELOG・README・tag・push は触っていない。列 S(`target/*.mjs`・`worker.mjs`・`back.gleam`・`cron.mjs`)と列 R(`runtime.mjs`・`codec.mjs`・`emit/codec.gleam`・`emit/runtime.gleam`)も触っていない。ゲート 2 は鷹野が起こす。

## 1〜8 の充足

| # | 中身 | 置き場 | 充足 |
|---|---|---|---|
| 1 | `Idempotent(service:, enabled: False)` の Service は冪等の記録を引かず書かない。宣言の無い Service は今のまま | `gen/emit/http.gleam`(`idempotencyOff` の表)、`server/http.mjs`(`idempotencyOf`) | 済 |
| 2 | 数える受け口の path の検査、`Origins(entry:, env:)` の入口ごとの origin | `server/http.mjs`(`pathField`・`entryOrigins`)、`gen/emit/http.gleam`(`origins` の表) | 済(決めたことは下。`routeSkip` は入れていない ── 下) |
| 3 | runtime が env を直に読む 4 か所を `t.vars` に | `server/http.mjs`・`server/mcp.mjs` | 済 |
| 4 | P1-2 MCP の Bearer を Target で。P1-3 鍵の 32 字 | `server/http.mjs` | **一部。** MCP の Bearer と browser の鍵は済。`AppSystem` と `SECRET_HMAC` の 32 字は禁止域の file にしか置き場が無い(下「矛盾」) |
| 5 | B15a P1-2(a)live の GET の送り、P1-1 record の判定の 1 本化 | `front/interactive.mjs`、committed fixture の `client.mjs` 2 件、`gen/reader.gleam`(`record_of`)、`emit/http.gleam`・`emit/front.gleam` | 済 |
| 6 | R0 P1-2 `unavailableLog` が `unnamed_type` の message を出す | `server/http.mjs` | 済 |
| 7 | 宣言しないアプリの生成物の差 | 下「生成物の差」 | 済、差は `client.mjs` 2 件だけ(5 の取り直しの分)。それを除くと 0 |
| 8 | root の `gleam test` | 下「test」 | 659 passed 相当(下。1 回の `gleam test` は 10 分の枠で切れた) |

## 決めたこと

### `Idempotent`(1)

- 生成器:`enabled: False` の Service の名を `const idempotencyOff=[…]` に書き、`http({…,idempotencyOff})` へ渡す。宣言が無ければ字も出ない。`enabled: True` は既定と同じで表に出ない
- 宣言の矛盾(exit 4):無い Service、読みの Service(冪等の記録は書きの Service だけ)、同じ Service に `True` と `False` の両方
- runtime:`idempotencyOf` の頭で、表に在る Service は null(鍵の無い要求と同じ)。**鍵の形も見ない**(外れた形の鍵も 400 にしない)、hash の鍵(`IDEMPOTENCY_HASH_KEY`)が無くても 503 にしない ── 記録を使わないので鍵に頼らない。MCP の `_idempotency_key` も口が同じ header に入れるので同じに外れる
- musearch の `early`(`secret_once` の Service の `Idempotency-Key` を外す塞ぎ)は、`secret_once` の 3 本に `Idempotent(service: …, enabled: False)` を書けば消せる(U-B15)

### 数える受け口の path(2)

- **`pathField`(受け口の event の `path` と `referrer_path`)が `?`・`#` を含む値を落とす。宣言でなく既定にした。**送り手 `front/pageview.mjs` は `url.pathname` / `referrer.pathname` を送るので `?`・`#` を持たない ── framework の送り手からの event の数え方は変わらない。変わるのは手で組んだ event だけ(`path` に `?`・`#` があれば数えず 202。前は数えた)
- musearch の `argsBefore` の `pageview_record` の `bad_path`(400 → 受け口では黙って 202)はこれで消せる。`suspended` の 403 の行は B15 の外(検査 9 の話)なので残る
- **`routeSkip`(`pageview_record` を直に叩く route を引かない)は入れていない。**design の B15b の語は「数える受け口の path の検査」で、`ToService` の Service を route から外すと、0.12 からある宣言(`ToService`)の振る舞いが変わる。入れるなら宣言の形(例:`ToService` の Service は route を持たない、を既定にするか、`intake` に語を足すか)を鷹野さんに決めてもらう要がある。musearch の `routeSkip` は U-B15 で残る

### `Origins`(2)

- 生成器:`const origins={<入口>:'<env>'}` を書き、`http({…,origins})` へ渡す。宣言が無ければ字も出ない
- 宣言の矛盾(exit 4):無い入口、同じ入口に 2 つ、API key の入口(検査 3 が Origin を見ない)。env の名の形は C2 の第 62 条(`targets.env_names` が `Origins.env` を拾う)が既に見ている
- runtime:宣言した入口の書き(POST / PUT / DELETE)は、App の全 host の origin でなく、`t.vars(<env>)` の値の origin だけを通す
  - 値は `,` か空白で区切った並び。`https://` / `http://` の無い項は host と読んで `https://` を足す(`ADMIN_HOST` の値をそのまま指せる)。末尾の `/` は落とす
  - **値が無い・空なら書きを全部断る(fail closed)**
  - GET は今までどおり見ない。★ の `origin` hook が値を返せば hook が勝つ(今までどおり)
  - socket の口(`/_yumemi/live`)の Origin も同じ並び(宣言が無ければ今までどおり入口の host)
  - 数える受け口(POST)も同じ検査 3 を通るので、宣言した入口の受け口は並びの外の origin で黙って 202
- musearch の `origin` hook との対応:admin の行は `Origins(entry: "admin", env: "ADMIN_HOST")` で消える。`_yumemi_pageviews` を www の origin だけにする行は、`Origins(entry: "www", env: "WWW_HOST")` にすると **www の入口の書き全部**が www の origin だけになる(hook は受け口の 1 本だけ)。www の書きを他の面の origin から受けているかは U-B15 で確かめる

### env を直に読まない(3)

- `hostFor`(`<ENTRY>_HOST`)、`sessionCookie`・`browserSetCookie`(`COOKIE_DOMAIN`)、`response`・`emptyResponse`・`replayedResponse`(`ISOLATE_MARKER`)、MCP の metadata(`MCP_AUTHORIZATION_SERVER`)を `t.vars` に。`mcp.metadata(s, server)` は値を引数で受ける形にした(呼ぶのは `http.mjs` だけ)
- `sessionCookie(id, env, clear)` は export で ★ が env を渡しうるので、`targetOf(env)` で包んで env と Target の両方を受ける
- `s.env` を読むのは `targetIn` の互換(Target の無い入力を包む)1 か所だけになった
- Target だけを渡し env を渡さない入力で、入口が引ける・404 が isolate の印を持つ・cookie の domain・MCP の metadata・MCP の Bearer を test で縛った(`yumemi_016_b15b_check.mjs target`)

### 鍵(4)

- MCP の Bearer:`grantHmac(s.env, ..)` → `grantHmac(targetIn(s), ..)`。`labeledHmac` は `targetOf` で Target をそのまま使う
- browser の鍵:`browserKey` が 32 字より短い値を「無い」と同じに投げる(署名は 503、確かめは印なし。`idempotencyHashKeyMin` と同じ 32)

### record の判定(5、B15a P1-1)

- `reader.record_of(units, path, name)` を 1 本置き、back(`emit/http.gleam` の `custom_type`)と live(`emit/front.gleam` の `record_type`)が両方これを呼ぶ
- 線:置き場の module が app の unit に在り、`gen/types/*`(値型)と `yumemi/*`(framework の型)でなく、opaque でなく、構成子が 1 つで、欄が 1 つ以上で全部名付き。**型引数は見ない**
  - 型引数のある record:back は「`<path>.<名>` は型引数のある record」と言って exit 4(hook を促す。前は「payload を持つ構成子がある」の文言で同じ exit 4)、live は今までどおり JSON で送る
  - `src/gen/` に手で置いた record:前は live が文字列で送り back が record として読んだ(400)。今は両方 record
- 宣言しないアプリの生成物の差は 0(下)── 今ある fixture に、この 2 つの線の違いに当たる型は無い

### live の GET(5、B15a P1-2 (a))

- `interactive.mjs` の `call` の GET の query:欄の wire が `"json"`(`Option` の中も)で値が object か配列なら `JSON.stringify` で 1 欄に載せる。**空の `List(record)` は `[]` を送る**(B15a の patch は値の形で見たので空の配列を何も送らなかった)。wire の無い spec は B15a の patch と同じ値の形の判定(object か object を含む配列)
- `List(scalar)` は今までどおり同じ key の繰り返し、読めない JSON の字は今までどおり文字列

### `unnamed_type`(6)

- `unavailableLog` の message を出す条件に `code === 'unnamed_type'` を足した(`quietCodes`)。SQLSTATE 22 などは今までどおり出さない

## 矛盾(贄川さん・鷹野さんに確認が必要)

- **`SECRET_HMAC` の 32 字の検査(BRIEF 4 の P1-3)は入れていない。**`SECRET_HMAC` を読むのは `runtime.mjs` の `labeledHmac`(`:90-91`)だけで、BRIEF の「しないこと」で `runtime.mjs` は列 R(B3)の持ち物。`http.mjs` の呼び口(`apiKeyHmac`・`grantHmac` の前)で見ると、★ の `claimHmac`・`AppSystem` の `issueGrant` の道が漏れて半端になるので、置かなかった。置くなら `labeledHmac` の `if(raw===null)` の次に `if(raw.length<32) throw new Error('HMAC key is too short')` の 1 行(B3 の後か、B3 の便で)
- **`AppSystem` の `this.env`(BRIEF 4 の P1-2 の後半)は直していない。**`AppSystem` は `worker.mjs:57-72`(列 S、C4a)。今は `issueGrant(.., this.env, ..)` が env を渡し、`labeledHmac` が `targetOf(env)` で包んで `t.secret` で読む ── 秘密の読みそのものは Target の口を通っている。Workers の外の指し先の `AppSystem` は無いので、Target を渡す形にするのは C4a / C9 の便で

## 生成物の差(7)

基点 `29641d3` の `git archive` を scratch に置いて `gleam build`(`build/packages` は作業木から写した)、HEAD と同じ fixture の写しを両方の生成器で生成した。面の `node_modules` に作業木の esbuild を symlink し、面の `gleam.toml` の yumemi の path をそれぞれの root に替えた。exit code・stdout と stderr(path と compile 時間を正規化)・生成物の全 file を比べた。証跡 `build/b15b-compare-top.txt`・`build/b15b-compare-fon.txt`。

- `gen/fixtures/` の top の 28 app:**exit code は 28 とも同じ(0 が 10、1 が 1、3 が 3、4 が 13、5 が 1)、出力も 28 とも同じ。生成物 735 件のうち違うのは 2 件だけ:`article/public/priv/static/_yumemi/client.mjs`・`cms/public/priv/static/_yumemi/client.mjs`(5 の取り直しの分)**
- `front_overlay_negative/` の下の 14 app:exit 3 が 14、出力も生成物(各 1〜2 件)も同じ(どれも `src` だけの断片で、面の生成の手前で止まる)
- 5 の取り直しを除いて数えると **差 0**
- 取り直した `client.mjs` の差(2 件とも同じ):`jsonQuery` の関数(6 行)と、`call` の GET の query の組みで `if (jsonQuery(arg.wire, value)) query.append(arg.name, JSON.stringify(value));` の 1 行を足し、前の `if` を `else if` に。`yumemi_failure_test.regenerated_fixtures_without_a_failure_page_match_test` が取り直した fixture と byte 一致(`build/b15b-unchanged.txt` は取り直す前の NG、取り直した後は shard 3 で ok)

## test(8)

- 新しい test:`test/yumemi_016_b15b_test.gleam` の **16 件**と、子の node の check `test/yumemi_016_b15b_check.mjs`(`idempotent` 6・`target` 8・`keys` 5・`origins` 10・`pageview` 3・`log` 3・`live` 7 の計 42 件の ok、NG 0)
  - 生成:`idempotencyOff` が書かれる・`enabled: True` は出ない・矛盾 3 つで exit 4、`origins` が書かれる・矛盾 2 つで exit 4、3 語を並べた入口の引数の順、宣言の無い app に語が出ない、`reader.record_of` の線(9 通り)、型引数のある record の exit 4
- 既存の test の直し
  - `yumemi_016_d0_test`:`Origins` の止めの行を外した(止めの数 18 → 17、`Origins` 単独は止め無し)
  - `yumemi_016_b15a_test`:`idempotent_and_origins_still_wait_for_b15b_test` を消した(本便の test が生成の通りを見る)
  - `yumemi_012_y5_test_ffi.mjs`・`yumemi_012_y6_test_ffi.mjs`:browser の鍵 `"secret"`(6 字)を `"secret-browser-key-0123456789abcdef"` に伸ばした。**検査は緩めていない**(この 2 件は 32 字の検査で落ちた ── BRIEF の失敗例どおり)
- **root の `gleam test`:1 回目(`build/b15b-full1.txt`)は 590 秒で切れた(exit 124、Bash の前景の上限 10 分の内に終わらない)。**そこで gleeunit の `main` と同じ走らせ方(`test/` の module を名の順に import して `*_test` を順に呼ぶ)の一時の runner を scratch に置き、module を 4 つの切片に割って回した(`build/b15b-shard0〜3.txt`)
  - 切片 0:287 passed、1 failures(`yumemi_016_y0_test.path_dependency_faces_generate_test`)
  - 切片 1:115 passed、1 failures(`yumemi_012_y5_test.runtime_declarations_consents_and_session_test`)
  - 切片 2:117 passed、2 failures(`yumemi_012_y6_test.receiver_to_service_requires_cookie_and_logs_test`・`yumemi_block_door_test.generated_shell_serves_fixed_fragments_test`)
  - 切片 3:138 passed、0 failures
  - 計 657 passed、4 failures。y5・y6 の 2 件は短い鍵(上)で、test の鍵を伸ばして 2 module を回し直し **33 passed、0 failures**(`build/b15b-y56.txt`)。y0・block_door の 2 件は単独で回し直して **10 passed、0 failures**(`build/b15b-retry.txt`。1 回目の全体の run の失敗の出力に `The rate limit for the Hex API has been exceeded` があり、同じ類と見ている)
  - 合わせて 661 件中 659 passed 相当 + 回し直しで残り 2 件も通った。**1 回の `gleam test` で `no failures` は確かめていない**
- 作業木で `npm ci` を回した(esbuild が無く `client.mjs` を取り直せなかったため)。`node_modules` は `.gitignore` 済み。workerd の postinstall は `install-scripts` の承認が無く走っていない(workerd の test はこの run で通っている)

## README に足す文の案

`## Services` の HTTP の節(B15a の `EmptyIsNone` の段落の次):

> **`Idempotent` (0.16.0).** `server.Idempotent(service: "key_issue", enabled: False)` in `pub const intake` turns the idempotency record off for that Service: a request with `Idempotency-Key` (or the MCP argument `_idempotency_key`) runs as if it had no key — nothing is looked up and nothing is stored, so a response that must be shown once (a secret, a claim code) is never replayed. `enabled: True` is the default. A name that is not a Service, a read Service, or both `True` and `False` for one Service is exit 4.

> **`Origins` (0.16.0).** `server.Origins(entry: "admin", env: "ADMIN_ORIGINS")` makes the Origin check of that entry's writes (and of its live socket) accept only the origins listed in the variable — separated by commas or spaces; an item without a scheme is read as a host (`admin.example.com` → `https://admin.example.com`), so a `<NAME>_HOST` variable can be named directly. Without the declaration an entry accepts every host of the App, as before. An empty or missing variable refuses every write and every live socket of that entry. An unknown entry, two declarations for one entry, or an API key entry is exit 4.

数える口の節:

> The receiver drops an event whose `path` contains `?` or `#`, and drops such a `referrer_path` from the event (0.16.0) — the sender always sends a pathname.

`browser` の節(柏木 wave1 の P2、`README.md:624` の「a Secret Store binding」の直しと合わせて):

> The key (`key_binding`) is a Secret Store binding or a plain secret of at least 32 characters (0.16.0); a shorter key is treated as missing.

指し先の節:

> The runtime reads non-secret variables (`<ENTRY>_HOST`, `COOKIE_DOMAIN`, `MCP_AUTHORIZATION_SERVER`, the `Origins` variables) through `t.vars`, so a target that passes only a `Target` (no env) routes requests.

## 確かめていないこと

- 1 回の root の `gleam test` を通しで `no failures`(10 分の枠を越える。上の切片と回し直しで補った)
- `SECRET_HMAC` の 32 字の検査と `AppSystem` の Target 化(上「矛盾」。手を付けていない)
- `routeSkip` の置き換え(上。入れていない)
- 実際の Lambda の殻で Target だけを渡す一周(C4b の殻がまだ無い。`http.mjs` を直に呼ぶ node の check だけ)
- musearch に `Idempotent`・`Origins` を書いて `http_hooks.mjs` の `early`・`origin` を消した生成と api の test(U-B15)
- 生成した live module を build して、GET の Service の record の Args を browser から送る一周(`interactive.mjs` の `call` の node の check と、B15a の back の `queryRaw` の check をつないで見ただけ)
- ゲート 2(鷹野が起こす)

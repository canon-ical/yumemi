# results yumemi-016-f2 ── 生成の門と面の shell が session の読みの browser の `Set-Cookie` を頁の応答へ通す

真壁[IM]、2026-11-12。branch `impl/016-f2`、基点 `ce0221e`(BRIEF の commit `8cf3e6e`)。出どころは B9 のゲート 2 の P1-1。

## 1〜5 の充足

| 項 | 充足 | どこ |
|---|---|---|
| 1 通す行 | 済。通すのは `BrowserCookie` の `cookie` の名の行だけ | `src/yumemi/gen/emit/gate.gleam` の `text_cookies`・`with_cookies`。`src/yumemi/gen/emit/front.gleam` の `passed_cookie`・`shell_holds_cookies` |
| 2 止める道 | 決めた。門の redirect・403・404・失敗の頁にも通す。読みが 2xx でなければ通さない | 下の「2」 |
| 3 宣言しない app | 生成物の差は 0。宣言しない app の門と shell は前と同じ字 | 下の「3」、`build/f2-golden.txt` |
| 4 test | 済。`test/yumemi_016_f2_test.gleam` 8 本、`test/yumemi_016_f2_check.mjs` 27 件 | 下の「4」 |
| 5 root の test | 851 passed・0 failures(Hex の rate limit で落ちた 5 件は単独で回し直して通った) | 下の「5」 |

## 1 通す cookie の名

- 通すのは **`src/server.gleam` の `pub const browser: BrowserCookie` の `cookie` の名**(cms の写しなら `_fx`、musearch なら `_mb`)の行だけ。行の頭の `=` の前を trim して、名と完全に一致したものだけを通す。名の頭が同じ別の名(`_fxx`)は通さない
- 通さないもの:session の cookie(`session=`、`/api/session` が延長や消去で返す行)と、他の名の行すべて
- 行は `response.headers.getSetCookie()` で取り、頁の応答へは `headers.append("set-cookie", line)` で足す(複数の行も 1 行ずつ)
- 字を出すのは **`ConsentDeclaration` を 1 つでも宣言した app だけ**。session の読みが browser の `Set-Cookie` を返すのは B9 の焼き直し(`consentBake`)だけなので、宣言しない app には通すものが無い。そのため字を出さず、生成物を前と同じにした
- 仕組み
  - 門(`gate.mjs`):`readSession` が 2xx の読みから行を預ける(`holdBrowserCookies(request, response)`。要求ごとの `WeakMap`)。URL の `-` を `_` に戻した要求(`routed`)は、元の要求と同じ預け先を指す
  - 外向きの `serve` は、前の `serve` の中身を `serveBare` として包む。応答の最後に、その要求の預けた行を足す
  - shell(`shell.mjs`):門が session を読んでいない面では、session の Vars の読み(`renderPage`・`renderBlock`)が 2xx の応答を `gate.holdBrowserCookies` に渡す
  - 門が読んだ面では、shell は門の session を使うので読み直さない(1 要求で読みは 1 回、test で数えた)

## 2 止める道の決め

**通すのは、session の読みが 2xx で返り、本文が JSON として読めたときに預けた行**(r2 で json の後へ動かした)。応答の種類では分けず、`serve` が返すすべての応答に足す。足した応答の `cache-control` は `private, no-store` に上書きする(r2)。

| 道 | 通すか | 理由 |
|---|---|---|
| 頁(200) | 通す | 本題 |
| 門の sign-in の redirect(`ToSignIn`、302/303) | 通す | 同意を持つ人が門で止まる道(例:`Consented` の別の同意が無い)。通さないと、止まるたびに焼いて行が増える。302 の `Set-Cookie` もブラウザは受ける |
| 門の `Redirect`(`WhenDeclared` などで別の頁へ)・`RedirectTo`・`RedirectBack` | 通す | 行き先の頁の門がまた読む。通さないと、そこでもう 1 回焼いて別の印の行が増える |
| 門の `Deny`(403・404 の平文)・`Admitted` の 403 | 通す | 中身はその人自身のアカウントの同意から作った申告で、止めた理由とは関係が無い。漏れるものは無い |
| 失敗の頁(0.14.3、門の失敗を頁に替えたもの・route に当たらない path の 404) | 通す | 替えた頁は元の応答の header を持たないので、`serve` の外側で足す(test で確かめた) |
| shell の失敗(読みの 403・404・5xx の頁や平文) | 通す | 預けた行は shell が何を返しても `serve` で足す |
| 読みの 5xx・例外・読めない(門の 503) | 通さない | 読みが 2xx でなければ預けない。2xx でも本文が JSON として読めなければ預けない(預けは `response.json()` の後、r2)。B9 の焼きも成功した読みの応答にしか載らない |
| 読みの 401・403(門の sign-in へ) | 通さない | 同上 |
| 匿名・同意の無い人 | 載るものが無い | B9 が焼かない |
| route に当たらず `Every` も無い path・失敗の頁の無い面の `env.SVELTE` | 通さない | session を読まない |
| 失敗の頁と `Every` を持つ面の `env.SVELTE`(頁を求める要求) | 通す | 門が `Every` のために読み、`serve` が足す。`cache-control` は `private, no-store` に上書きする(r2、元の `public, max-age=3600` は捨てる) |

- `serve` を通らない呼び方(手書きの入口が `before_route`・`after_response` を直に呼ぶ形)には足さない。生成の shell は `gate.serve` だけを使う。musearch の www の入口も shell の `default`(= `gate.serve`)を呼ぶ

## 3 宣言しない app の生成物

- **差は 0**。手順は次のとおり
  - `gen/fixtures/` の 34 個を、基点の木(`git archive HEAD` → `gleam build`)とこの木の生成器で、それぞれ写しに生成した
  - 面の `node_modules` には esbuild の symlink を置き、面の `gleam.toml` の yumemi の path を各木に向けた
  - 出力の木と生成の log を突き合わせた(`build/f2-golden.txt`)
- 結果
  - file は 1042 対 1042(片側だけの file は無い)
  - 中身が違うのは 4 file で、どれも手順で yumemi の path を書き換えた面の `gleam.toml`(article と cms の public・admin)。生成物の差ではない
  - 停止コードの分布は両方とも同じ:0 が 4、1 が 1、3 が 4、4 が 13、5 が 1。log の無い 11 は exit 0 の行
- 門と shell の字は、`ConsentDeclaration` が無ければ変わらない。test `none_cookie_is_the_same_text_test` が、`text_cookies(.., None)` と `text_failure` が同じ字であることを、門が読む面・読まない面、失敗の頁の有無、断片の口の有無の全組で縛る
- 宣言した app(cms の写しの `adult` を `ConsentDeclaration(consent: "identity")` にした場合)の門の差は `build/f2-cms-consent-gate.diff` に置いた
  - 版の印(hash)が変わる。`cookie_hash` を足したため
  - `const browserCookie = "_fx";` の 1 行が増える
  - 預けの関数 4 つと `readSession` の 1 行、`routed` の 1 行が増える
  - `serve` は `serveBare` へ名を変え、包んだ `serve` が後ろに付く
  - shell は session の読みの `if (response.ok) session = ...` が 4 行の塊になり、版の印が変わる
  - 生成した `gate.mjs`・`shell.mjs`(public と admin)は `node --check` を通る

## 4 test

`test/yumemi_016_f2_test.gleam`(8 本、8 passed・0 failures、`build/f2-test-f2.txt`)

- 生成
  - `consent_app_gate_passes_the_browser_cookie_test`:cms の写しで `ConsentDeclaration` を宣言すると、門に `browserCookie`・預け・`routed` の預け先・`serveBare` が出て、外向きの `serve` は 1 つになる。shell の session の読みが `gate.holdBrowserCookies` を呼ぶ
  - `plain_app_gate_and_shell_are_unchanged_test`:宣言しない cms では門にも shell にも字が無く、宣言すると版の印が変わる
  - `none_cookie_is_the_same_text_test`:上の「3」
- 振る舞い:`yumemi_016_f2_check.mjs`(27 件 ok・NG 0、`build/f2-check.txt`)
  - 回し方:Gleam が書き出した門(門が読む・失敗の頁つき・門が読まない・名なし の 4 通り)の `serve` を、偽の APP で回す
  - 偽の APP の `/api/session` は B9 の `http.mjs` の `judge` と `execute`(`consentBake`)が答える。応答には session の cookie・`other`・`_fxx` の `Set-Cookie` も足す
  - `page`(7)
    - 同意を持つ人の 1 回目の頁は 200 で、`Set-Cookie` は `_fx` の 1 本だけ。`framework/browser` の行は 1、cookie は申告を持つ
    - **その cookie を持った 2〜4 回目(`/home`・`/article/1`・`/home`)は `Set-Cookie` が無く、行は 1 のまま**
    - session の読みは 1 要求 1 回
    - 対照:cookie を持たない 2 回は行が 2 になる
  - `stops`(8)
    - `Consented` の sign-in の 302・`Deny` の 403・`Redirect` の 302 に `_fx` が載る
    - 載らないもの:同意が無い人の `Deny` の 404・匿名の sign-in の 302・匿名の開いた頁
    - 読みが 500 なら 503 で、読みの応答の `Set-Cookie` は載らない(門の log 1 行も確かめた)
    - route に当たらない path は読まず、何も載らない
  - `failure`(5):門の 403 を替えた失敗の頁と、route に当たらない path の 404 の頁に載る。匿名の 302 には載らない。200 と cookie を持った 2 回目も見た
  - `shell`(4)
    - 門が読まない面では、shell が自分で読んで預けた行が載る
    - cookie を持った 2 回目は載らず、行も増えない
    - `/for-stores`(route `/for_stores`、`routed` の別の要求)でも載る
    - 同意が無い人には載らない
  - `none`(2):名の無い門は `holdBrowserCookies` を持たず、同じ読みでも頁に何も載らない(前のまま)
- 偽の shell は、生成の shell の session の読みと同じ形(2xx なら `gate.holdBrowserCookies` を呼ぶ)を手で書いたもの。生成の `shell.mjs` そのものを build して回してはいない(下の「確かめていないこと」)

## 5 root の test

- `gleam test`(`build/f2-gleam-test.txt`):`Framework checks passed: 25 groups`、**846 passed, 5 failures**
- 落ちた 5 件は、どれも面の Gleam build の `Resolving versions error: Hex API failure ... The rate limit for the Hex API has been exceeded`(`build/k3-fx/worded-build.txt` などに出ている)
  - `yumemi_016_b2a_test.undeclared_apps_unchanged_test`
  - `yumemi_016_k3_test.new_words_keep_generator_verdicts_test`
  - `yumemi_block_door_test.generated_shell_serves_fixed_fragments_test`
  - `yumemi_failure_test.generated_failure_page_serves_test`
  - `yumemi_failure_test.regenerated_fixtures_without_a_failure_page_match_test`
- 4 module を単独で回し直すと、すべて通った(子の node で `*_test` を順に呼ぶ形、`build/f2-rerun-*.txt`)
  - `yumemi_016_b2a_test`:15 passed, 0 failures
  - `yumemi_016_k3_test`:21 passed, 0 failures
  - `yumemi_block_door_test`:6 passed, 0 failures
  - `yumemi_failure_test`:6 passed, 0 failures
- 合わせて **851 passed・0 failures**(新規 8 本を含む)

## README に足す文の案(Declarations の節、B9 の `ConsentDeclaration` の箇条の後)

> - **The written declaration reaches the browser** (0.16.0). When an app declares a `ConsentDeclaration`, the generated face gate and shell pass the browser cookie's `Set-Cookie` lines (the `cookie` name of `browser`, and no other name — not the session cookie) from their own `/api/session` read onto the response of that request: the page, the gate's sign-in and `Redirect` responses, its `Deny` and 404 responses, and the failure page. Lines are passed only when the session read answered 2xx. So a signed-in browser gets the declaration on its first page, and later pages carrying the cookie do not write it again (no new `framework/browser` row). This is done in `gate.serve`; an entry that calls `before_route` / `after_response` itself does not get it. Apps without a `ConsentDeclaration` generate the same gate and shell as before. An app that already passes these lines from its own entry (a hand-written bridge) should drop the bridge when it adopts `ConsentDeclaration`, or a page can carry the line twice.

## 追随便へ(musearch)

- musearch が今のまま `adult_sync`(api)と www・muse_link・muse_editor の手書きの橋渡しで動く間は、何も変わらない。api は `ConsentDeclaration` を宣言していないので、生成の門と shell に字が出ない
- `ConsentDeclaration` に移すときは、橋渡しを同じ便で外す必要がある
  - 理由:橋渡しは門より前に自分で `/api/session` を読む。その読みと門の読みの両方が、cookie の無い要求で焼く
  - 外さないと、1 回の頁で印の違う `_mb` の行が 2 本載り、`framework/browser` も 2 行になる

## 確かめたこと

- `gleam build --target javascript`:exit 0(`build/f2-build.txt`)
- `node test/yumemi_016_f2_check.mjs {page,stops,failure,shell,none}`:ok 27・NG 0(`build/f2-check.txt`)
- 新規の module:8 passed, 0 failures(`build/f2-test-f2.txt`)
- `gleam test`:846 passed, 5 failures。5 件は Hex の rate limit で、4 module を単独で回し直して 48 passed・0 failures
- fixture 34 個を基点とこの木で生成して突き合わせた:1042 対 1042 file、生成物の差 0、停止コードの分布も同じ(`build/f2-golden.txt`)
- cms の写しに `ConsentDeclaration` を宣言して生成した `gate.mjs`・`shell.mjs`(public・admin):`node --check` を通る。差は `build/f2-cms-consent-gate.diff`
- `gleam format --check src test` で未整形と出るのは、触っていない既存の 11 file だけ

## 確かめていないこと

- **生成の `shell.mjs` を build して回してはいない。**shell の側は、生成した字に預けの呼びが入ることを文字列で縛り、振る舞いは同じ形の偽の shell で見た。生成の shell と門を面ごと `gleam build` して、Chromium や workerd で回す形の test(`yumemi_failure_check.mjs` の形)は書いていない
- workerd(Cloudflare Workers の実機)での `Headers.getSetCookie()` と、302 に載せた `Set-Cookie` のブラウザでの受け取り。node 24 の undici でだけ見た。musearch の手書きの橋渡しは同じ `getSetCookie()` を本番で使っている
- client 遷移の fetch(`x-yumemi-navigate`)と断片の口(`x-yumemi-block`)の応答に載った `Set-Cookie` を、ブラウザが同じ origin の fetch で受けること(Fetch の仕様どおりの読み)
- musearch に当てた振る舞い。この便では musearch を読んだだけで、触っていない
- 門の後ろで ★ hook が自分で `s.setCookies` に browser の cookie を積む app(B9 の焼き以外)。`ConsentDeclaration` を宣言していなければ、門は通さない

## r2(ゲート 2 の P1 2 件・P2 2 件、BRIEF r2)

真壁[IM]、2026-11-12。基点は BRIEF r2 の commit `c8943ec`。

| 項 | 充足 | どこ |
|---|---|---|
| 1 P1-1 cache を閉じる | 済。`Set-Cookie` を 1 本でも足す応答は `cache-control: private, no-store` に上書き。足さない応答は触らない | `gate.gleam` の `cookie_lines` の `withBrowserCookies`(`headers.set("cache-control", "private, no-store")` の 1 行) |
| 2 P1-2 名の止め | 済。`BrowserCookie` の `cookie` が `"session"` なら exit 4。**第 72 条を取った**(既にある条で browser の cookie の名を縛るものが無いため) | `reader/server.gleam` の `browser_of` |
| 3 P2-2 預けを json の後へ | 済。門と shell とも `response.json()` が通った後に預ける | `gate.gleam` の `read_session_ok_held`、`front.gleam` の `shell_holds_cookies` |
| 4 P2-1 results の `env.SVELTE` の行 | 済。上の「2」の表を 2 行に分けた(柏木の文案のとおり、cache の扱いを足した) | 上の「2」 |
| 5 test | `yumemi_016_f2_test` 9 passed・0 failures、`yumemi_016_f2_check` ok 31・NG 0 | 下 |

- shell の側は自分で `Set-Cookie` を足さない(預けるだけで、足すのは `gate.serve` の `withBrowserCookies`)。shell の預けた行が載る応答も同じ所を通るので、P1-1 の上書きは 1 か所で門と shell の両方に効く
- 第 72 条の文言:`server: browser: cookie の名 "session" は session の cookie と同じ名(第 72 条)`。reader の `Unsupported("server", ..)` で exit 4。**並ぶ便が番号を取るなら merge の順で振り直す。**振り直す所は `reader/server.gleam` の文言 1 か所と `test/yumemi_016_f2_test.gleam` の `session_named_browser_cookie_stops_test` の期待の文
- 生成の字が変わるのは `ConsentDeclaration` を宣言した app だけ。committed の fixture に宣言したものは無いので、生成し直す fixture は無い(`git status` で生成物の差なし)
- README の文案(上)は「Lines are passed only when the session read answered 2xx」を「answered 2xx with a JSON body」に、「and the failure page.」の後に「A response that carries such a line is sent with `cache-control: private, no-store`.」を足す形にしてほしい(README は触っていない)

### test(r2 で足した・変えたもの)

- `yumemi_016_f2_test.gleam`(9 本、`build/f2r2-test-f2.txt`)
  - `session_named_browser_cookie_stops_test`(新):cms の写しの `cookie: "_fx"` を `"session"` にすると `generate` が Error、worst 4、第 72 条の文
  - `consent_app_gate_passes_the_browser_cookie_test`:預けの順(json の後)と `headers.set("cache-control", "private, no-store")` の字、shell の塊の順
- `yumemi_016_f2_check.mjs`(ok 31・NG 0、`build/f2r2-check.txt`。r1 の 27 に 4 件足した)
  - `page`:1 回目の頁(行あり)は `private, no-store`。cookie を持った 2〜4 回目(行なし)は `cache-control` が無いまま
  - `stops`:読みが 2xx で本文が JSON でない → 503 で `_fx` は載らない
  - `failure`:柏木の probe の形 ── 失敗の頁と `Every` を持つ門で、route に当たらない `/_app/x.js` を `env.SVELTE` の形(200・`public, max-age=3600`)で返す。行が載る応答は `private, no-store`、cookie を持った 2 回目(行なし)は `public, max-age=3600` のまま
  - 偽の shell の預けの順も json の後へ揃えた
- 逆の確かめ:書き出した `build/f2-gate/{plain,failure}/gate.mjs` を r1 の形(預けを json の前・上書き無し)に手で戻して回すと、足した 3 件(`page` の cache・`stops` の JSON でない読み・`failure` の SVELTE)が NG になる。戻した後で元の file に戻した

### 確かめたこと(r2)

- `gleam build --target javascript`:exit 0(`build/f2r2-build.txt`)
- `yumemi_016_f2_test`:9 passed, 0 failures(子の node で `*_test` を順に呼ぶ形、`build/f2r2-test-f2.txt`)
- `node test/yumemi_016_f2_check.mjs {page,stops,failure,shell,none}`:ok 31・NG 0(`build/f2r2-check.txt`)
- reader を触ったので近い module も回した:`yumemi_016_b9_test` 12 passed・0 failures、`yumemi_012_y5_test` 19 passed・0 failures(`build/f2r2-rerun-*.txt`)
- `gleam format --check` を触った 4 file に当てて通る

### 確かめていないこと(r2)

- root の `gleam test`(BRIEF のとおり回していない)
- 生成の `shell.mjs` を build して回すこと(r1 と同じ。shell の字は文字列で縛り、振る舞いは偽の shell)
- workerd・実ブラウザで `private, no-store` が付いた応答の扱い。node 24 の undici でだけ見た
- `env.SVELTE` の実物の応答(偽の 200 `public, max-age=3600` で代えた)

# results yumemi-016-b9 ── 申告をアカウントの同意で満たす(`ConsentDeclaration`)・面が数える口の Service を呼ぶ形の止め(第 67 条)

真壁[IM]、2026-11-12。branch `impl/016-b9`、基点 `0afa366`。

## 1〜6 の充足

| 項 | 充足 | どこ |
|---|---|---|
| 1 読み | 済 | `src/yumemi/server/http.mjs` の `consentDeclared`(検査 9 の頭、`if(s.pageview\|\|s.live) return;` の後・★ `judge` の前) |
| 2 焼き直し | 済 | 同 `consentBake`(`read_session` の役の口の応答の前) |
| 3 入口の範囲 | 数えた。**musearch の console・admin で振る舞いが変わる**(下の表)。型に欄は足さず、1 は全入口に効かせたまま止めた | 下の「3」 |
| 4 第 67 条 | 済 | `src/yumemi/gen/reader/server.gleam` の `counted_call_notes`、`src/yumemi/gen.gleam` が面ごとの使う Service の表を渡す |
| 5 test | 済 | `test/yumemi_016_b9_test.gleam`(9 本)・`test/yumemi_016_b9_check.mjs`(30 件)。golden は全 fixture を基点と比べた |
| 6 root の test | 790 passed・0 failures(回し直し 4 件を含む、下の「6」) | `build/b9-test-{1,2,3}.txt`・`build/b9-rerun*` |

### 1 読み

- `browserCookie.declarations` の項に `consent` を持つものだけが対象。session の主体がいて(`s.resolved`)、API key の入口でなく、MCP(`s.medium==='mcp'`)でない要求で、同意 `consent` を持てば `declared[kind]=true`、持たなければ cookie の申告があっても `delete`。匿名・API key・MCP は cookie の読みのまま
- `consent` の無い申告(`Declaration`)は、ログインしていても cookie の読みのまま
- cookie の読みは `s.browserHeld` に残す(焼き直しが見る)。cookie も同意も無ければ `s.browser` は null のまま。同意で満たしたが cookie が無いときは musearch の `judgeAdult` と同じく `{id:null,claims:{},declared}`
- ★ `judge` はこの後に走るので、`storeOperator` のような入口ごとの上書きを ★ に残せる(test `hook`)
- 同意の照合は kind だけ(subject は見ない。musearch の `accountAdult` と同じ)

### 2 焼き直し

- `read_session` の口で、`s.browserHeld` があり(= 1 の読みが走った)、同意を持ち、cookie が申告を持たない種類だけを焼く。印は今のものを保ち、無ければ作る。他の申告の欄は残す。`framework/browser` に `[id, at, kind]` を種類ごとに 1 行、`Set-Cookie` を 1 本
- 焼けないとき応答はそのまま。DB の失敗は `{"yumemi":"browser.consent_bake_failed","declarations":[kind..]}` の 1 行(値・message は出さない)。鍵の外れは `signBrowser` の既存の `browser.key_missing` の 1 行だけ(2 行にしない)
- **店の session(同意を持てない種)では焼かない**:焼くかは ★ の後の `s.browser.declared` でなく、同意の行と cookie(★ の前の値)で決める。★ が店の session の申告を満たしても焼かない(test `bake` の最後の件)。musearch の `session_resolve.sql:42-44` で同意は `app.consent WHERE v.party=r.party` ── **party ごと**で、主体ごとではない。店の party が `adult` を持たなければ焼かない。ただし同じ party が嬢・客として `adult` を同意済みで店の主体を選んでいる場合は焼く(アカウントは同意済みなので規則どおり)。そういう party が本番に居るかは見ていない

### 3 入口の範囲(musearch の宣言で数えた)

数え方:musearch(staging)`api/src/gen/registry.mjs` の route の行(`entries` の絞り)と `api/src/service/*.gleam` の `requires` の `Declared("adult")`・`allow` の `who` を突き合わせた(`build/b9-musearch-count.mjs`)。`Declared("adult")` を持つ Service は 44。うち `pageview_record` は数える口(route に出ず、受け口は検査 9 の前に抜ける)なので外した。console は `Subjects([Store])`、admin は `Subjects([Staff])`。

- **console × 主体が店の session**:★ `storeOperator` が 1 の後に `adult` を満たすので**変わらない**(`session_read` を除く)
- **console × 主体の無い session**(sign-in 直後、主体を選ぶ前):★ が効かないので cookie → 同意に変わる
- **admin × Staff・主体の無い session**:cookie → 同意に変わる。admin の MCP は 1 の対象外なので変わらない
- `AsFan`・`AsMuse` だけの Service は console・admin では検査 9 の `allow` で先に 403 なので変わらない

| Service | route | allow の who | console | admin |
|---|---|---|---|---|
| article_list | GET /api/muse/:handle/articles | Anyone | 変わる(主体なし) | 変わる(主体なし) |
| article_read | GET /api/articles/:id | AsMuse・Anyone | 変わる(主体なし) | 変わる(主体なし) |
| article_search | GET /api/articles/search | Anyone | 変わる(主体なし) | 変わる(主体なし) |
| article_search_articles | POST /api/articles/search/articles | Anyone | 変わる(主体なし) | 変わる(主体なし) |
| article_search_blogs | POST /api/articles/search/blogs | Anyone | 変わる(主体なし) | 変わる(主体なし) |
| card_scan_record | POST /api/card/scan | Anyone | 変わる(主体なし) | 変わる(主体なし) |
| link_list | GET /api/muse/:handle/links | Anyone | 変わる(主体なし) | 変わる(主体なし) |
| muse_header | GET /api/muse/:handle/header | AsMuse・Anyone | 変わる(主体なし) | 変わる(主体なし) |
| muse_heaven_list | GET /api/muse/:handle/muse_heaven | Anyone | 変わる(主体なし) | 変わる(主体なし) |
| muse_read | GET /api/muse/:handle | AsMuse・Anyone | 変わる(主体なし) | 変わる(主体なし) |
| muse_today | GET /api/today/muses | Anyone | 変わる(主体なし) | 変わる(主体なし) |
| muse_top | GET /api/muse/:handle/top | AsMuse・Anyone | 変わる(主体なし) | 変わる(主体なし) |
| roster_list | GET /api/store/:handle/rosters | AsStore・Staff・Anyone | 変わる(主体なし) | 変わる(Staff・主体なし) |
| roster_read | GET /api/rosters/:id | AsStore・Staff・Anyone | 変わる(主体なし) | 変わる(Staff・主体なし) |
| schedule_availability | GET /api/muse_schedule/:id/availability | Anyone・AsMuse・AsFan | 変わる(主体なし) | 変わる(主体なし) |
| schedule_list | GET /api/muse/:handle/schedule | AsMuse・Anyone | 変わる(主体なし) | 変わる(主体なし) |
| schedule_slots | GET /api/muse_schedule/:id/slots | Anyone・AsMuse・AsFan | 変わる(主体なし) | 変わる(主体なし) |
| space_list | GET /api/muse/:handle/free_spaces | Anyone | 変わる(主体なし) | 変わる(主体なし) |
| space_read | GET /api/muse/:handle/free_spaces/:id | Anyone | 変わる(主体なし) | 変わる(主体なし) |
| store_blog_list | GET /api/store/:handle/store_blogs | AsStore・Staff・Anyone | 変わる(主体なし) | 変わる(Staff・主体なし) |
| store_blog_read | GET /api/store_blogs/:id | AsStore・Anyone | 変わる(主体なし) | 変わる(主体なし) |
| store_diary_list | GET /api/store/:handle/store_diaries | AsStore・Staff・Anyone | 変わる(主体なし) | 変わる(Staff・主体なし) |
| store_price_list | GET /api/store/:handle/price_list | AsStore・Staff・Anyone | 変わる(主体なし) | 変わる(Staff・主体なし) |
| store_read | GET /api/store/:handle | AsStore・Staff・Anyone | 変わる(主体なし) | 変わる(Staff・主体なし) |
| store_reviews | GET /api/store/:handle/reviews | AsStore・Staff・Anyone | 変わる(主体なし) | 変わる(Staff・主体なし) |
| store_schedule_list | GET /api/store/:handle/store_schedule | AsStore・Staff・Anyone | 変わる(主体なし) | 変わる(Staff・主体なし) |
| store_widget_list | GET /api/store/:handle/store_widgets | AsStore・Staff・Anyone | 変わる(主体なし) | 変わる(Staff・主体なし) |
| tweet_read | GET /api/tweets/:id | AsFan・AsMuse・Anyone | 変わる(主体なし) | 変わる(主体なし) |
| widget_list | GET /api/muse/:handle/widgets | Anyone | 変わる(主体なし) | 変わる(主体なし) |

計:Service 29 本が console と admin の両方で変わる(admin の Staff の主体で変わるのはそのうち 9 本)。Service 以外の口:

- attached `media_read`(`/media/:key`)・`post_media_read`(`/api/media/:kind/:id/:key`)の `NeedsDeclared("adult")`:console の主体なし・admin で変わる(店の session は ★ が満たすので変わらない)
- attached `session_read`(`/api/session`)の `declared.adult`:console は**店の session も含めて**変わる(★ `storeOperator` が `session_read` を外しているので、同意を持たない店の party は cookie に申告があっても `false` になる)。console の門は `Declared` を見ないと musearch の注記にある。admin も変わる

**変わるものがあるので、型に入口の範囲の欄は足さずに止めた。**1 は全入口に効く形のまま入れてある。musearch は U-B9 で `ConsentDeclaration` に移すまで今の振る舞いのまま(この便は musearch を触らない)。入口の範囲を宣言に持たせるか、★ `judge` で console・admin の申告を cookie の値(`s.browserHeld`)に戻す形にするかは鷹野さんが決める。後者は今の形のまま ★ でできる。ただし、その戻しは `consentBake` の焼きを止めない(焼くかは同意と cookie で決めるので)。

### 4 第 67 条

- `server_reader.counted_call_notes(app, faces)`:どの面の門の `pageview` が `ToService` で指す Service でも、面(Page・Layout・Block・Widget・Component の `calls`・`reloads`)が使えば exit 4。文:`<面>: 面が門の pageview(<門の面>)の数える口の Service <service> を呼んでいる ── 数える口の Service は受け口だけが呼び、api の route を持たない(実行時に 404、第 67 条)`
- 面が使う Service の表は `gen.gleam` で `front_models` から組む(`model.services` + Component の `calls`・`reloads`。`emit/front.gleam` の `face_service_names` と同じ集め方)。`emit/front.gleam` は触っていない
- 生成で確かめた:cms の写しで Block `Notice` の `In` を `page_resolve.Out` にすると、面の `src/gen/api.gleam:43` に `service.PageResolve` の route が出て、第 67 条で exit 4
- **条の番号:第 67 条を使った。B2b も番号を取るので、merge の順で振り直す。**振り直す所は `reader/server.gleam` の doc と文言、`test/yumemi_016_b9_test.gleam` の期待の 2 か所(`says(lines, "第 67 条")` と期待の文の末尾)

### 生成器の他の差

- `emit/http.gleam`:`ConsentDeclaration` の申告にだけ `,consent:'<名>'` を書く。`Declaration` の行は 1 字も変わらない
- `reader/server.gleam`:D0 の待ちの行 `B9` を外した(B9 の行と、それを数える `consent` の束縛だけ。他の行は触っていない)
- `reader/cms.gleam`:`ConsentDeclaration` の `consent` が `consents` に無ければ exit 4(第 32 条と同じ `consent_note` の文。新しい条は取っていない)
- `test/yumemi_016_d0_test.gleam`:待ちの行から B9 を外し、`should.equal(14)` を 13 に。`each_word_alone` の `ConsentDeclaration` を「止まらない」に

## 生成物の差

- **宣言しない fixture の生成物は基点と同じ**:`gen/fixtures/` の 31 個すべてを、基点(`git archive 0afa366`)とこの木の生成器でそれぞれ生成し、出力の木(854 file)と診断の log(停止コードを含む)を `diff -r` で比べた → 差 0 行(`build/b9-golden.txt`)
- committed fixture の生成物は変えていない(差が無いので生成し直しも不要)
- `ConsentDeclaration` を書いた app(cms の写し)だけ、`src/gen/http_runtime.mjs` の `browserCookie` の項に `consent:'adult'` が足される(test `consent_declaration_is_generated_test`)

## test

- 新規 `yumemi_016_b9_test`:9 passed・0 failures(`build/b9-yumemi_016_b9_test.txt`)
  - 生成:ConsentDeclaration の生成と `browserCookie`、`consents` に無い同意の名の exit 4、宣言しない cms に `consent:` が出ない、第 67 条の出る・出ない
  - 入口(`yumemi_016_b9_check.mjs`、30 件 ok):`read` 11(匿名の有無・同意あり cookie なし・同意あり cookie に無い・同意なし古い申告あり → 403・API key 2・MCP・`consent` の無い申告)、`hook` 2、`bake` 10(Set-Cookie の属性・焼いた cookie の検証・`framework/browser` の行・印と他の申告を保つ・焼かない 5 通り・店の session)、`fail` 4(DB・鍵)、`plain` 3(`consent` の無い宣言では `s.browser` が同じ object のまま・同意が申告にならない・焼かない)
- `yumemi_016_d0_test`:7 passed・0 failures

## 6 root の test

- `gleam test` は 1 回で 590 秒を超えたので(`build/b9-gleam-test.txt`、頭の `Framework checks passed: 25 groups` までは出た)、test の module 50 個を子の node で 1 つずつ回した(`*_test` の関数を順に呼ぶ。c4b の results と同じ形)
- 1 回目:786 passed・4 failures(`build/b9-test-{1,2,3}.txt`)。落ちたのは `yumemi_016_k1a_test.kit_escapes_are_bundled_into_the_face_client_test`・`yumemi_016_y0_test.path_dependency_faces_generate_test`・`yumemi_block_door_test.generated_shell_serves_fixed_fragments_test`・`yumemi_failure_test.generated_failure_page_serves_test`
- 4 件とも単独で回し直すと通り、module ごとの回し直しも通った:k1a 26/0、y0 4/0、block_door 6/0、failure 6/0(`build/b9-rerun-*.txt`・`build/b9-rerun2-*.txt`)。k1a と failure は 1 回目の回し直しでもまた 1 件落ち、2 回目で通った。`yumemi_failure_check.mjs` を単独で 2 回回して 2 回とも ok 63(`build/b9-failure-check-{1,2}.txt`)。基点の木(`git archive 0afa366`)で同じ 2 module を回すと 26/0・6/0。走っている間、同じ機械で別の claude の session が 2 つ動いていた(`ps`)。どれもこの便の触っていない面の生成・workerd の test で、負荷の下の揺れと見ている。Hex の rate limit の行は出ていない
- 合わせて **790 passed・0 failures**(基点 780 passed・1 failure + 新規 9 本 + 基点で落ちていた 1 本)。`yumemi_live_test` は今回 4 passed・0 failures(期限の揺れは出なかった)

## README に足す文の案(Declarations の節、`ReadSession` の箇条の後)

> - **A declaration met by a consent** (0.16.0). `ConsentDeclaration(kind:, claim:, max_age_days:, consent:)` in `browser.declarations` reads the declaration from the account for a signed-in browser request: if the session's party holds the consent `consent` (a name in `consents`, else exit 4), the declaration is met; if it does not, the declaration is absent even when the browser cookie carries it. An anonymous request reads the cookie only; an API-key or MCP request reads the cookie only (an MCP request has no cookie, so it stays `declaration_missing`). This happens at the head of check 9, before the `judge` hook, so the hook can still override it per entry. It applies to every Session entry. When the `ReadSession` route answers a party that holds the consent and the cookie lacks the declaration, it writes the declaration onto the cookie (keeping the mark, or making one) with `Set-Cookie` and a `framework/browser` row, so the browser keeps it after signing out. If that fails (the database or the browser key), the response is unchanged and one line is logged without values. A declaration a hook met without the consent is never written to the cookie. A `consent_bake(s, kinds)` hook, if the app has one, is called with the kinds about to be written (after the `judge` hook); when it returns false nothing is written for that request, so an app can keep a subject or an entry (a store session, say) from writing the declaration.

第 67 条は「Counting pageviews」の `ToService` の箇条の末尾に:

> A face that reads or calls the `ToService` Service itself (a Block, a Widget, a Component's `calls` or `reloads`) stops with exit 4 (rule 67): the runtime never routes that Service, so the face's API route would answer 404.

## 確かめていないこと

- 3 の表の「変わる」は宣言から数えた。musearch を新しい http.mjs で実際に回してはいない(U-B9 の便)。console・admin の面の頁がそれらの Service を実際に読むかも見ていない(面の `gen/service.gleam` は全 Service の列挙で、絞りの手掛かりにならない)
- musearch の本番に「店の主体を選んだ session の party が `adult` を同意済み」という行があるかは見ていない(あれば console の `/api/session` で焼く)
- MCP を 1 の対象外にしたのは brief の「ブラウザの要求」に合わせた私の読み。MCP(admin)で `Declared` の Service を同意で通すべきかは決めていない(今は前と同じく常に `declaration_missing`)
- 焼き直しの `Set-Cookie` を面の入口が頁の応答へ通すか(musearch の `worker/entry.mjs` の役)は、kit の窓の範囲で見ていない
- Lambda の指し先での焼き直しは test していない(`signBrowser` は `t.secret`、行は `spec.runtime.run` で、指し先の差は Target が吸う形)
- `gleam test` を 1 回の run で通しきってはいない(module ごとに分けて回した)

## r2(ゲート 2 の P1-2・P1-3・P1-1 の一部・P2-1・P2-2)

真壁[IM]、2026-11-12。基点 `d13293d`(BRIEF r2)。

| 項 | 充足 | どこ |
|---|---|---|
| 1 P1-2 印と欄は ★ の前の cookie から | 済 | `http.mjs` の `consentDeclared` / `consentBake` |
| 2 P1-3 ★ `consent_bake(s, kinds)` | 済 | `http.mjs` の `consentBake`、頭の注記の `hooks`、README の案に 1 文 |
| 3 P1-1 の一部 鍵が無いときに行を書かない | 済 | `consentBake`(署名を行より先に) |
| 4 P2-1 | 済 | `reader/server.gleam` の第 67 条の注記に Widget |
| 5 P2-2 | 済 | `yumemi_016_b9_test.gleam` に 3 本 |
| 6 test | 済 | 下の「test」 |

### 1 印と欄

- `consentDeclared` は cookie の読みを写しにして `s.browserHeld={id, claims, declared}` に残す(cookie が無ければ `{id:null, claims:{}, declared:{}}`)。r1 は `declared` だけを残していた。`s.browser` も `claims` を写した新しい object にする ── ★ が `s.browser.claims` をその場で書き換えても `s.browserHeld` に届かない
- `consentBake` は焼くかの判定・印・他の申告の欄を全部 `s.browserHeld` から取る。`s.browser` は見ない
- **★ の契約の変化:** r1 の `s.browserHeld` は申告の種類 -> true の表だった。r2 は `{id, claims, declared}` で、★ が cookie の申告を読むなら `s.browserHeld.declared[kind]`。r1 は未 merge なので musearch の ★ にはまだ書かれていない(U-B9 で書くときにこの形)

### 2 `consent_bake`

- 焼く種類が 1 つ以上あるときだけ、★ `judge` の後・署名と行の前に `consent_bake(s, kinds)` を呼ぶ(`kinds` は種類の名の並び、例 `["adult"]`)。**hook が在り、偽を返せば焼かない。**hook が無ければ焼く。値は `await` する(async でもよい)
- 偽で判定するので、hook を置いて何も返さない(`undefined`)と焼かない ── 閉じる向きに倒れる。README の案の文は「returns false」と書いた。厳密に `=== false` にするかは鷹野さんの判断(今は falsy)
- musearch の `adult_sync.mjs:27`(店の session を外す)は `consent_bake: (s) => s.resolved?.subject_kind !== 'store'` と書ける。test で 1 本(店の session で同意あり → 焼かない、muse の主体 → 焼く)

### 3 鍵

- 申告の欄を先に組み、`signBrowser` を `framework/browser` の `run` より先にした。鍵が無い・短いと `signBrowser` が `browser.key_missing` の 1 行を出して投げ、行を書かずに抜ける。行の失敗(DB)は署名の後なので、`Set-Cookie` は付けない(r1 と同じ)
- 門と shell の `Set-Cookie` を捨てる件(P1-1 の本体)は触っていない(列 F、F2)

### 5 第 67 条の test

- `widget_calling_a_counted_service_stops_test`:cms の Layout の `Widget(of: service.WidgetList)` を `PageResolve` に替える → exit 4 と第 67 条の文
- `component_calls_a_counted_service_stops_test`:写しに `public/src/components/count_send.gleam`(`calls = [service.PageResolve]`)を書く → 同
- `component_reloads_a_counted_service_stops_test`:同じ Component で `calls = [service.WidgetList]`、`reloads.read = service.PageResolve` → 同
- 写しに file を書く ffi `write_file` を `yumemi_016_b9_test_ffi.mjs` に足した
- 3 本が集め方に効いているかを mutation で確かめた:`gen.gleam` の Component の `calls`・`reloads` の足しだけを外しても 3 本とも通る ── `reader/front.gleam` の `service_references` が `front.services` に Widget・Component の `calls`・`reloads` をすでに入れているため(gen.gleam の足しは重ね。face_service_names と同じ形なので残した)。`service_references` の Component の項と Widget の項も外すと 3 本とも落ちる(9 passed・3 failures、`build/b9r2-mutant.txt`)。戻して 12 passed

### test

- 直す前(test だけ足した状態):`build/b9r2-before.txt` で NG 10・ok 24(read 1・bake 8・fail 1)。落ちたのは「the cookie's own reading is kept」(形の変更)、★ が `s.browser` を null・置き換え・その場の書き換えにしたときの印と region の 3 件(柏木の probe の 1 の形)、`consent_bake` の 5 件、「no browser key: no framework/browser row」
- 直した後:`node test/yumemi_016_b9_check.mjs <case>` で read 11・hook 2・bake 18・fail 5・plain 3、計 **39 ok・NG 0**(`build/b9r2-check.txt`)
- gleam の `yumemi_016_b9_test`(子の node で `*_test` を順に呼ぶ):**12 passed・0 failures**(`build/b9r2-yumemi_016_b9_test.txt`)
- `gleam format --check` で `test/yumemi_016_b9_test.gleam`・`src/yumemi/gen/reader/server.gleam` は整形済み(全体には基点からの未整形の file が別にある)
- root の `gleam test` は回していない(BRIEF のとおり)

### 確かめていないこと(r2)

- `consent_bake` を musearch の実際の ★ に書いて回してはいない(U-B9)
- `http.mjs` の変更が他の module の test(`framework/browser` を使う `declare` の口など)に効くかは root の `gleam test` を回していないので見ていない。`declare` の口のコードは触っていない
- 生成物(fixture の golden)は `http.mjs` を写すだけで生成の字は変わらない読み。生成し直しはしていない

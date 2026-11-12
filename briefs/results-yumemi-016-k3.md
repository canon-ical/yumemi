# results yumemi-016-k3 ── 逃げ道に上げ口・`attr.sandbox`・Style の `Hide`(kit の便 3)

真壁[IM]、2026-11-12。基点 `release/0.16.0` = `29641d3`(+ BRIEF の `60061ee`)。branch `impl/016-k3`。証跡は `build/*.txt`(git の外)。版の行・CHANGELOG・README・tag・push は触っていない。条文の番号は足していない。DDL 無し。

## 1〜6 の充足

| # | 中身 | 置き場 | 充足 |
|---|---|---|---|
| 1 印 7 | `interactive.mjs` の今の `upload(file)` に `export` を付けただけ(中身はそのまま、上げ先の path は runtime の 1 か所のまま)。生成器は**逃げ道(面の・kit の)のある面だけ** `import { upload as yumemiUpload } from ".../interactive.mjs";` を足し、`yumemi: { block: X, upload: yumemiUpload }` を書く。逃げ道の無い面は import も `yumemi:` の行も今のまま(`Live` だけの面は `{ block: liveBlock }` のまま)。逃げ道は `mount(element, yumemi)` で `yumemi.upload(file) -> Promise<key>` を受ける。`block` の口は今のまま | `src/yumemi/front/interactive.mjs`、`src/yumemi/gen/emit/front.gleam`(`client_text`・`escape_upload`) | 済 |
| 2 印 8 | `attr.sandbox(List(attr.Sandbox))`。語は型で受け、字の素通しは無い。書いた順に空白で繋ぎ、重なりは 1 つに。空の list は値の空の `sandbox`(全部禁止)。語は 12:`AllowDownloads`・`AllowForms`・`AllowModals`・`AllowOrientationLock`・`AllowPointerLock`・`AllowPopups`・`AllowPopupsToEscapeSandbox`・`AllowPresentation`・`AllowSameOrigin`・`AllowScripts`・`AllowTopNavigation`・`AllowTopNavigationByUserActivation`。heaven_frame の 4 語は入っている。仕様の `allow-top-navigation-to-custom-protocols` は Chromium の `sandbox.supports` が false を返したので外した(13 語で回して 12 しか通らなかった) | `src/yumemi/front/attr.gleam` | 済 |
| 3 印 4 | `css.Hide`(`display: none`)を Style に足した。`State(Succeeded, [Hide])`・`State(Failed, [Hide])`・`Responsive` の中でも使える。生成のクラスの `display` に勝つことは実の Chromium で見た(下)。**Service を名指す状態の語は入れていない** ── 下の「印 4 の Service の語」の 2 案。止めた理由:`css.gleam` は yumemi の library で、Service の値の型 `gen/service.Service` はアプリの package の生成物。library からアプリの型は import できず(輪より強い向きの制約)、`Style` は型の引数を持たないので値で受ける口が無い | `src/yumemi/front/css.gleam`・`sketch_css.gleam` | 「隠す」だけ済。Service の語は 2 案で止め |
| 4 | (a) 新しい語の Block でも生成器の判定が変わらない:article の fixture の写しを 2 つ作り、片方の Block に `attr.sandbox`・`css.State(css.Succeeded, [css.Hide])` を使う関数を足して両方を生成。exit(どちらも 0)・逃げ道と生の CSS の行(`[exit 0 警告] public: 逃げ道 ── escape 1 種 2 か所(うち interactive Component の中 1)、生の CSS 2 file 4 規則、数える口の送り先 ToService 0`)・`停止コード: 0`・束ねた client.mjs が同じ。(b) 宣言の無い面の生成物:下の「生成物の差」 | `test/yumemi_016_k3_check.mjs` の `gen:` の 3 件 | 済 |
| 5 | 消えるかの見立て | 下 | 済 |
| 6 | root の `gleam test` | 下 | 全体 645 passed / 11 failures。11 件のわけは下に全部書いた(自分の symlink 6、Hex の rate limit 5)。部分走りで回し直して、3 件が rate limit のまま残った |

## 生成物の差の確かめ方(4)

- 基点 `29641d3` を `git archive` で scratchpad に出し、`gen/fixtures/article`・`gen/fixtures/cms` をそこで生成(esbuild を面に link)。作業木でも同じく生成し、`diff -r -x node_modules -x build -x manifest.toml` で比べた(`build/gen-diff-article.txt`・`build/gen-diff-cms.txt`)
- **cms(逃げ道の無い面と admin):差 0 行**(diff の exit 0)
- **article:差は public の client.mjs の 1 行だけ** ── `yumemi: { block },` → `yumemi: { block, upload },`(article の public は逃げ道 `clock` を持つ)。この 1 行は commit した
- 1 回目は cms の client.mjs も 1 行変わった:esbuild は class の中の注を束ねに残す(`static yumemiApi` の上の `///`)。その注を元の字に戻して差 0 にした。file の頭の注と関数の上の注は束ねに残らないことも、この比べで見た
- `src/gen/reads/*.gleam` の 9 本(article 5・cms 4)は基点でも作業木でも commit した字と違う形に出る(`const x = io.Relation(` の折り返し)。基点の生成物と作業木の生成物は同じなので、この便の差ではない。commit には載せていない(元に戻した)

## 語ごとの test

`test/yumemi_016_k3_test.gleam`(10 test)。browser と生成器の分は `test/yumemi_016_k3_check.mjs`(17 件の ok / NG、1 回の走りを語ごとの test が読む)。

| 語 | Gleam の test | check の行(すべて ok、`build/k3-check.txt`) |
|---|---|---|
| `yumemi.upload` | `upload_reaches_face_and_kit_escapes_test`、`upload_only_on_faces_with_escapes_test`(commit した article の client.mjs に `yumemi: { block, upload }`、cms の client.mjs に `yumemi: {` が無い、`"/api/blobs"` は runtime に 1 か所) | 面の逃げ道 `probe` と kit の逃げ道 `kit_k3.pick` の両方に `upload` と `block` が渡り、同じ関数。`upload(file)` が `/api/blobs` に `content-type: image/png` と本文で 1 回ずつ上げ、`blob-1`・`blob-2` を返す。500 なら `blob upload failed` で reject。頁の error 0 |
| `attr.sandbox` | heaven_frame の 4 語の字、空の list(`<iframe sandbox></iframe>`)、重なりは 1 つ | SSR の頁の iframe の `getAttribute("sandbox")` が Gleam の字と同じ、12 語はどれも `sandbox.supports` が true で別々、空は `""`、断片を `block.mjs` の `morph` で当てた iframe も SSR と同じ字 |
| `css.Hide` | `State(Succeeded, [Hide])` の CSS が `:is(:state(ok) *)` と `:is([data-yumemi-state~="ok"] *)` の 2 通りで `display: none`、`Responsive` の中も 2 通り | 実の Chromium:送りの前は `Flow` の `flex`・`grid` のまま、裸の `Hide` は `none`。host に `:state(ok)` を立てると、同じ class の `Flow(Stack)` と `Flow(Grid)` が `none`(Style を書く順を逆にしても)、`State(Failed, [Hide])` は `flex` のまま。`error` に替えると戻り、Failed の側が `none`。`data-yumemi-state` の規則は `@supports not selector(:state(ok))` の中なので、`:state()` のある Chromium では字で見た |

勝つわけ:`.css-X:is(:state(ok) *)` の詳細度は (0,2,0)、`Flow` の `.css-X` は (0,1,0)。規則の順に依らない。`hidden` 属性や要素の `style` は使っていない。

既存の test の期待を 3 か所替えた:`yumemi_block_door_test` の 2 か所と `yumemi_live2_test` の 1 か所(`yumemi: { block: yumemiBlock },` → `{ block: yumemiBlock, upload: yumemiUpload }`、`liveBlock` も同じ)。どちらも article の public(逃げ道 `clock` を持つ)を生成した字なので、upload が渡るのが正しい。

## 印 4 の Service の語 ── 2 案(止めた所)

要るのは「この Component の、名指した Service の最後の送りが通った間」= host に `ok` と `sent-<Service>` が両方ある間(選択子 `:is(:state(ok):state(sent-X) *)`、写しは `[data-yumemi-state~="ok"][data-yumemi-state~="sent-X"]`)。

- **案 A ── 生成の live module が状態の値を出す。**`css.Interaction` に `@internal` の `SentOk(service: String)` を足し、生成器が `gen/live/<service>.gleam` に `pub const succeeded: css.Interaction = css.SentOk("<service>")` を書く。★ は `css.State(publish.succeeded, [css.Hide])`。字は生成器だけが書くので ★ は字を書けない。名指しは Service の値でなく Service の module(`gen/live/article_publish`)── `publish.send`・`publish.when` と同じ並び。css に足すのは 1 構成子、生成器は live module に 1 行。小さい
- **案 B ── 生成の `gen/service` の上に Style を組む関数。**生成器が `gen/style.gleam` に `pub fn sent_ok(service: service.Service, styles: List(css.Style)) -> css.Style` を書き(中は案 A の `SentOk` の字を Service の名の表で引く ── r0 の「module の export の名の表」と同じ引き方)、★ は `style.sent_ok(service.ArticlePublish, [css.Hide])`。`after_send` と同じく `service.Service` の値で名指せる。生成の file が 1 つ増え、Style の const に関数の呼びが入るので const で書けない(Gleam の const は関数を呼べない)── ★ の Style の書き方(const の list)と合わない

推し:案 A(const で書け、名指しの並びが `publish.when` と揃う)。brief の「`after_send` と同じく Service の値で」に字どおり合うのは案 B。どちらにするかは鷹野さんに。

## 消えるかの見立て(5、musearch には触っていない)

- **fold_on_ok(3 面、40 行)**:今の `Hide` だけでは消えない。要るのは「名指した Service の送りが通った間」で、同じ Component に送りが 1 つなら `css.State(css.Succeeded, [css.Hide])` で書ける(`Succeeded` は最後の送りの成功 ── 送りが 1 つの Component では `ok` と `sent-<その Service>` が同じ意味)。Story の返信・通報・同意のように 1 Component に送りが 1 つの所は、今の語で Gleam に書き直せる。送りが 2 つ以上ある Component の所は、上の案 A か B が入ってから消える。MutationObserver も要素の `style` も要らなくなる
- **heaven_frame(2 面、58 行)**:iframe の組み立て(`src`・`sandbox`・`referrerpolicy`・`loading`・`title`・`width`・`height`)は `html.iframe(class, [attr.sandbox([attr.AllowScripts, attr.AllowSameOrigin, attr.AllowPopups, attr.AllowPopupsToEscapeSandbox]), attr.referrerpolicy("no-referrer"), attr.loading("lazy"), attr.title(..), attr.width(..)/attr.height(..)], [])` で SSR に描ける。先の origin の確かめ(`https://blogparts.cityheaven.net/widget/?` で始まる)は Block の Gleam で書ける。**残る所**:(1) 写メ日記(`type=24`)の「高さ = 枠の幅 + 44px」── `height: calc(100cqw + 44px)` と親の `container-type: inline-size`。`css.Length` に `cqw` と `calc` が無く、Style に `container-type` が無い。(2) `frameborder="0"` ── `attr` に無い(`border: 0` は `css.Border` で書けるので、古い browser の枠だけ)。(3) `width="100%"` ── `attr.width` は Int なので `%` を書けない(`css.Space(Width, ..)` に `%` の長さも無い)。(1) が残るので、type 24 だけ逃げ道に残るか、語が入るまで固定の高さに倒すか。type 18・13・19(`data-height` の固定の高さ)は全部 Gleam に書ける
- **blob_field・thumbnail_crop の上げ(console・muse_editor・www)**:`upload(file, fetcher)` の関数(各 10 行、`fetch("/api/blobs", ..)`)は `yumemi.upload(file)` に替えられる。**ただし 2 つが残る**:(1) blob_field は 415(画像の型の断り)を `error.status === 415` で見分けて「JPEG と PNG だけ」の文言を出す。runtime の今の `upload` は `new Error("blob upload failed")` を status 無しで投げるので、そのままでは見分けられない。runtime の `throw` に `status` を載せると、interactive.mjs を束ねる全部の面(逃げ道の無い cms も)の client.mjs が 1 行変わるので、この便ではしなかった(「runtime の今の `upload` をそのまま」)。直すなら次の便で、全面の束ねの 1 行の差を認めてから。(2) `reupload` の `fileRequest("/api/blobs", file)`(止められた後に上げ直す控え)が path の literal を持つ ── 設計の正典どおり `onUploaded(key, request)` に替える kit 便 2 の仕事で、`request` を yumemi が渡す口はまだ無い(印 1・印 3 の側)。thumbnail_crop の 415 は文言を分けていないので (1) は当たらない

## README に足す文の案

`## yumemi/front ── Named escapes (0.12)` の節の末尾に:

> Since 0.16.0 the second argument of `mount(element, yumemi)` also carries `yumemi.upload(file)`, which uploads a `File` or `Blob` to the runtime's blob route and resolves to its key (it rejects when the upload fails). Escapes and kit escapes (`<kit>.<name>`) use it instead of writing the upload route themselves. Faces without escapes are generated as before.

`## yumemi/front ── Elements and attributes (0.12)` の節に:

> `attr.sandbox([attr.AllowScripts, attr.AllowPopups, ..])` writes an iframe's `sandbox` from typed allow tokens (12, those Chromium supports); `attr.sandbox([])` forbids everything. There is no way to pass a raw string. Do not combine `AllowScripts` and `AllowSameOrigin` for a same-origin frame.

`## yumemi/front ── Style (0.11.10)` の節に:

> `css.Hide` is `display: none`. Inside `css.State(css.Succeeded, [css.Hide])` (or `Failed`) it hides the element while the enclosing interactive Component's last send succeeded (or failed), and it wins over the class's own `display` from `Flow`.

## gleam test(6)

- 全体(`build/gleam-test.txt`、10 分 22 秒):**`645 passed, 11 failures`**。前景の上限(600 秒)を超えて背景に回された(待たずに results を書いていた)
- 11 件のわけ:
  - **6 件は自分の置いた物**:4 の確かめで `gen/fixtures/{article,cms}/*/node_modules/.bin/esbuild` に symlink を置いたまま走らせた。fixture を写す check が `EEXIST: file already exists, symlink ...` で落ちた(k1a の 5 件・block_door の shell・failure の頁)。symlink 4 つを消した(`git clean -ndX gen/fixtures` が空)
  - **5 件は Hex の rate limit**:`The rate limit for the Hex API has been exceeded`(他の便と並んで生成器の中の `gleam build` が依存を引く所)
  - `yumemi_live_test.live_on_workerd_test` は字が `True should equal False` だけ。部分走りでは通った
- 消した後、落ちた module と手を入れた module を部分走りで回した(scratchpad の runner が各 module の `*_test` を呼ぶ。gleeunit の全走りではない):
  - `yumemi_016_k3_test`・`yumemi_block_door_test`・`yumemi_live2_test`・`yumemi_live_test`:**34 passed, 2 failures**(`build/sub-1.txt`)。2 件は block_door と live2 の shell の check で、NG の行は `error: Hex API failure ... The rate limit for the Hex API has been exceeded` の 1 行だけ
  - `yumemi_016_k1a_test`・`yumemi_016_y0_test`・`yumemi_failure_test`:**33 passed, 3 failures**(`build/sub-3.txt`)。3 件とも生成器の `[exit 1 生成器の不足] public: client Out decoder 用 Gleam build に失敗した ... The rate limit for the Hex API has been exceeded`(`build/k1a-fx/e2e-gen.txt`・`build/y0-fx/c-gen.txt`)
  - rate limit の 5 件を 1 回ずつ回し直した(`build/sub-2.txt`・`build/sub-4.txt`):`yumemi_016_y0_test.path_dependency_faces_generate_test` は **ok**。残りの 3 件(`yumemi_block_door_test.generated_shell_serves_fixed_fragments_test`・`yumemi_live2_test.generated_shell_serves_the_fragment_test`・`yumemi_016_k1a_test.kit_escapes_are_bundled_into_the_face_client_test`)と `yumemi_failure_test.generated_failure_page_serves_test` は、回し直しも同じ rate limit の字で落ちた。brief どおり 1 回で止めた

## 確かめていないこと

- rate limit で落ちたままの 4 件。特に `yumemi_016_k1a_test.kit_escapes_are_bundled_into_the_face_client_test` は、kit の逃げ道だけを持つ面の束ねに `upload` が入ることを実の生成で見る所(この便の check は、生成の client.mjs の形で runtime を回して、kit の名 `kit_k3.pick` に渡ることを見ている。`escape_upload` は `kit_escapes != []` でも True になる)。Hex が戻ってから全体の `gleam test` を 1 回回すこと
- 全体の `gleam test` を symlink を消した後に通しでは回していない(部分走りの合計で見た)
- `:state()` の無い browser(写しの `data-yumemi-state` の規則)は実の browser で回していない。CSS の字が `@supports not selector(:state(ok))` の中にあることだけを見た
- `allow-top-navigation-to-custom-protocols` は Chromium(playwright-core の版)でだけ見て外した。Firefox・Safari は見ていない
- Hide の語の生成物(`style.css`)への出方は、写しの Block の関数が頁で描かれないので見ていない(class の CSS は `sketch_css.collect` で見た)
- musearch の逃げ道を実際に書き直してはいない(見立てだけ)

## r2

真壁[IM]、2026-11-12(新しい session、r1 = `53dc267` を受けて)。経過 約 20 分。条文の番号は足していない。DDL 無し。版の行・CHANGELOG・README・tag・push は触っていない。証跡は `build/*.txt`(git の外)。

### 1〜6 の充足

| # | 中身 | 置き場 | 充足 |
|---|---|---|---|
| 1 案 A | `css.Interaction` に `SentOk(service: String)`。生成器が `gen/live/<service>.gleam` に `pub const succeeded: css.Interaction = css.SentOk("<service>")`(doc の注 1 行と空行で 3 行)を書く。★ は `css.State(publish.succeeded, [css.Hide])`。CSS は host に `ok` と `sent-<service>` が両方ある間:`:is(:state(ok):state(sent-<service>) *)`(`@supports selector(:state(ok))` の中)と写し `:is([data-yumemi-state~="ok"][data-yumemi-state~="sent-<service>"] *)`(`@supports not` の中)。`Responsive` の中は 2 通りの選択子を並べる(`Succeeded` と同じ扱い)。Service の名(`[a-z0-9_]+`)でない字は規則を出さない(選択子への字の差し込みの柵) | `src/yumemi/front/css.gleam`・`sketch_css.gleam`・`src/yumemi/gen/emit/front.gleam`(`live_module_text`) | 済 |
| 2 第 3 条 | `is_internal_reference` の表に `"yumemi/front/css", "SentOk"`。const の中・unqualified の別名(`css.{SentOk as Ok2}`)でも止まる(`references` は const も unqualified も引く)。生成の live module は GENERATED の印で ★ の読みから外れるので止まらない | `src/yumemi/gen/reader/front.gleam` | 済 |
| 3 上げの status | `throw Object.assign(new Error("blob upload failed"), { status: response.status })`。message は今のまま | `src/yumemi/front/interactive.mjs` | 済 |
| 4 Chromium | 送り 2 つの Component(実の runtime の `start` と submit、route は試験の server)で下の check | `test/yumemi_016_k3_check.mjs` | 済 |
| 5 部分走り | 下 | | 済(全部 ok) |
| 6 symlink | 生成の前に fixture の 4 面に置いた esbuild の symlink は、test の前に `node_modules` ごと消した。`find gen/fixtures -type l` が空、`git clean -ndX gen/fixtures` が空 | | 済 |

### 語ごとの test(r2 で足した分)

`test/yumemi_016_k3_test.gleam`(r1 の 10 + r2 の 7 = 17 test)。check は `build/k3-check-r2.txt`(27 行すべて ok、NG 0)。

| 語 | Gleam の test | check の行 |
|---|---|---|
| `SentOk` の CSS | `sent_ok_names_the_service_css_test`(2 通りの選択子、名指しの無い `:is(:state(ok) *)` は出ない)、`sent_ok_in_responsive_and_bad_name_test`(`Responsive` の中、`"x) *, body :is(y"` は規則 0) | `SentOk: the rule needs both ok and sent-<service>`・`a name that is not a service name writes no rule` |
| 生成の `succeeded` | `live_module_carries_succeeded_test`(commit した fixture の `article_publish.gleam`) | `gen: the live module carries succeeded`・`gen: the worded copy really uses publish.succeeded / create.succeeded in the two-send Component`・`gen: the worded face type-checks with publish.succeeded (gleam build)`(article の写しの `article_manage`(送り 2 つ)に `css.State(publish.succeeded, [css.Hide])` と `create.succeeded` を足して生成し、生成した public を `gleam build` で型検査 ── exit 0) |
| 第 3 条 | 通る形 `sent_ok_through_live_module_does_not_stop_test`(送り 2 つの Component の const の class に `publish.succeeded`、`第 3 条` の停止 0・その Component の停止 0)。止まる形 `sent_ok_written_by_hand_stops_test`(`css.SentOk("article_publish")` と別名 `Ok2("article_create")` を書いた ★ ── 第 3 条の停止が 1 つ(同じ口は 1 つにまとめる `list.unique`)、字に `css.SentOk`、停止コード 4)。kit `sent_ok_in_kit_stops_test`(`kit_unit_notes` で第 3 条、停止コード 4) | ── |
| 2 送りの Chromium | `sent_ok_two_sends_in_browser_test` | 送りの前:a `flex`・b `grid`。`k3_a` の成功:a `none`・b `grid`。`k3_b` の成功:a `flex`(戻る)・b `none`。`k3_b` の失敗(400):a `flex`・b `grid`。route を叩いた順が `["a","b","b"]`。頁の error 0 |
| upload の status | (r1 の `upload_reaches_face_and_kit_escapes_test` が `upload:` の行を全部読む) | `upload: a failed upload's Error carries the response status (415 tells the image-type refusal from 500)` ── kit の逃げ道 `kit_k3.pick` の `upload` が 415 で `{ message: "blob upload failed", status: 415, isError: true }`、500 で `status: 500` |

既存の test の期待を 1 か所替えた:`yumemi_gen_test.front_emit_blob_fields_issue_tokens_and_upload_only_registered_tokens_test` が runtime の `throw new Error("blob upload failed");` の字を持っていた → `throw Object.assign(..., { status: response.status });`。

check の `gen:` の 1 行を替えた:写しの Component を替えたので束ねた client.mjs の頭の 1 行(Component の source の hash)が違う。2 行目からを比べる(`body(client(plain)) === body(client(worded))`、ok)。

### 生成物の差(r1 と同じ方法)

基点 `29641d3` と作業木を `git archive` で scratchpad に出し(作業木は未 commit の `src`・`gen/fixtures` を重ねた)、両方で `gen/fixtures/{article,cms}` を生成して `diff -r -x node_modules -x build -x manifest.toml`(`build/gen-diff-r2-cms.txt`・`build/gen-diff-r2-article.txt`)。生成はどれも exit 0。

- **cms(逃げ道も interactive Component も無い面と admin):差は public の client.mjs の 1 行だけ** ── `if (!response.ok) throw new Error("blob upload failed");` → `... throw Object.assign(new Error("blob upload failed"), { status: response.status });`(5 行の diff、hunk 1 つ)
- **article:** 上の 1 行 + r1 の `yumemi: { block },` → `{ block, upload },` + `gen/live/` の 6 本(`article_blob_save`・`article_create`・`article_publish`・`article_title`・`blob_copy`・`widget_list`)にそれぞれ 3 行(注・`pub const succeeded`・空行)。他は差 0
- live module の 3 行は案 A の決めそのもの。interactive Component の無い面には live module が無いので出ない
- `src/gen/reads/*.gleam` の折り返しの差は r1 と同じく基点でも出る(基点と作業木の間に差は無い)。commit には載せていない
- commit した fixture は作業木で生成し直した物で、scratchpad の作業木の生成物と `reads` を除いて差 0

### 部分走り(5)

scratchpad の runner(module の `*_test` を全部、または名指した 1 つを呼ぶ。gleeunit の全走りではない)で 1 回ずつ。

- 手を入れた module と、触った src の振る舞いを見る module:`yumemi_016_k3_test`・`yumemi_012_y3_test`(第 3 条・live module)・`yumemi_0121_test`(状態の CSS と `sent-`)・`yumemi_gen_test`(live module の字・runtime の字)── **`294 passed, 0 failures`**(`build/r2-sub-1.txt`)。k3 は 17 件とも ok
- r1 で rate limit のまま残った 4 件 ── **`4 passed, 0 failures`**(`build/r2-sub-2.txt`):`yumemi_block_door_test.generated_shell_serves_fixed_fragments_test`・`yumemi_live2_test.generated_shell_serves_the_fragment_test`・`yumemi_016_k1a_test.kit_escapes_are_bundled_into_the_face_client_test`・`yumemi_failure_test.generated_failure_page_serves_test`
- この便の中で Hex の rate limit には当たらなかった

### 消えるかの見立て(r2 で替わった所、musearch には触っていない)

- **fold_on_ok:全部消える。**送りが 1 つの Component も 2 つ以上の Component も、`css.State(<live の別名>.succeeded, [css.Hide])` を畳む要素の class に書けば、MutationObserver も要素の `style` も要らない。名指しは Service の live module(`publish.succeeded`)で、その live module を import できるのは第 19 条で `calls` に並べた Component の中だけ ── 「この Component の、名指した Service」に合う
- **blob_field の上げ:415 の見分けは書ける。**`try { key = await yumemi.upload(file) } catch (error) { error.status === 415 ? "JPEG と PNG だけ" : "上げられませんでした" }`。残るのは r1 に書いた `reupload` の `fileRequest("/api/blobs", file)`(印 1・3 の側、kit 便 2)だけ
- heaven_frame は r1 の見立てのまま(type 24 の `100cqw + 44px`・`frameborder`・`width="100%"` が残る)

### README に足す文の案(r1 の案に足す・替える)

`## yumemi/front ── Named escapes (0.12)` の r1 の案の末尾に:

> When the upload fails, the rejected `Error` carries the response `status` (for example `415` when the blob route refuses the content type), so an escape can tell the cases apart.

`## yumemi/front ── Style (0.11.10)` の r1 の案を替えて:

> `css.Hide` is `display: none`. Inside `css.State(css.Succeeded, [css.Hide])` (or `Failed`) it hides the element while the enclosing interactive Component's last send succeeded (or failed), and it wins over the class's own `display` from `Flow`. To name one Service of a Component that sends more than one, use the generated live module's `succeeded`: `css.State(publish.succeeded, [css.Hide])` hides while that Service's last send succeeded, and comes back when another Service is sent. `css.SentOk` itself is internal (Article 3); write it only through the live module.

### 確かめていないこと(r2)

- 全体の `gleam test` は回していない(brief どおり、publish の前に鷹野さん)
- `:state()` の無い browser での `SentOk` の写し(`data-yumemi-state` の 2 つの属性の選択子)は実の browser で回していない。CSS の字と、その規則が `@supports not selector(:state(ok))` の中にあることだけを見た
- 第 19 条で `publish.succeeded` を `calls` の外(Block や別の Component)から使えないことは test を書いていない(既存の第 19 条の import の検査に乗る、と読んだだけ)
- 読みの Service(`widget_list`・`article_title`)の live module にも `succeeded` が出る。runtime は読みの成功でも `ok` と `sent-<read>` を立てる(`interactive.mjs` の `yumemiDone`)ので効くはずだが、読みでは browser で見ていない
- 生成の `css.SentOk(...)` の字の検査(生成器が書く service の名が `[a-z0-9_]+` に収まること)は、live module の名が snake であることに頼っている。名の検査自体は sketch_css の柵(外れた字は規則 0)で見た

## r3(ゲート 2 の P2 の 4 件)

| # | 所見 | 直し | test |
|---|---|---|---|
| P2-1 | record update で第 3 条をすり抜ける | `references`(`src/yumemi/gen/reader/front.gleam`)で `glance.RecordUpdate` も解く。`module: Some(alias)` は `imported_module`、`None` は `unqualified_value`。`references` を使う他の所(逃げ道の数え・第 31・43・49 条)にも構成子の参照が 1 つ増えるだけで、どの表にも無い名なので判定は変わらない | ★:`sent_ok_record_update_stops_test`(`css.SentOk(..i, service: "article_create")` を関数の中で書く)。kit:`sent_ok_record_update_in_kit_stops_test`(qualified と unqualified `SentOk(..i, …)` の 2 本を別々の unit で)。どれも第 3 条 1 件・`css.SentOk`・重さ 4 |
| P2-2 | 別名の test が別名を見ていない | 直書きと別名を別の unit・別の test に分けた(共通の `star_stops_once`) | `sent_ok_written_by_hand_stops_test`(直書きだけ)、`sent_ok_aliased_stops_test`(`{SentOk as Ok2}` だけ)。それぞれ第 3 条 1 件 |
| P2-3 | `Responsive` の中で柵を外れる名の test が無い | test だけ足した | `sent_ok_bad_name_in_responsive_no_rule_test`(`Responsive(SP, [State(SentOk("x) *, body :is(y"), [Hide])])` の CSS に `body`・`display: none`・`sent-` が無い) |
| P2-4 | `Hide` の注が強すぎる | `css.gleam` の注を「`State` の中で使うと状態の選択子の分だけ強く、`Flow` に勝つ。裸の `Hide` は `Flow` と同じ規則に入るので書いた順で決まる」に直した | ── |

- 直しが効いていることの確かめ:`references` の直しだけを HEAD に戻して build し、k3 を回すと `sent_ok_record_update_in_kit_stops_test`・`sent_ok_record_update_stops_test` の 2 件が `0 should equal 1` で落ちる(`build/r3-without-fix.txt`、`19 passed, 2 failures`)。直しを戻すと通る
- `test/yumemi_016_k3_test.gleam` は HEAD の時点で `gleam format --check` が通っていなかったので、`gleam format` を掛けた(字の差は整形だけ)。`src` の 2 file は check が通る

### 部分走り(5)

scratchpad の runner(module の `*_test` を全部呼ぶ。gleeunit の全走りではない)で `yumemi_016_k3_test`・`yumemi_012_y3_test` ── **`61 passed, 0 failures`**(`build/r3-sub-3.txt`、整形の後)。全体の `gleam test` は回していない(鷹野さんが publish の前に回す)。Hex の rate limit には当たらなかった

### 確かめていないこと(r3)

- 全体の `gleam test`(指示どおり回していない)
- 生成の印を偽った file(P1-1)・`Hide` の端の強さ(P1-2)は直していない(P1 は直さない指示)

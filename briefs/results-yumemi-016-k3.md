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

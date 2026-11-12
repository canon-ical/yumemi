真壁:yumemi-016-b3 の results。branch `impl/016-b3`、基点 `29641d3`。commit は 1 本。

## DDL
無し。

## 1〜6 の充足

1. **`new_<entity>()`:済**
   - `src/gen/key.gleam` に `pub fn new_<entity>() -> fn(Context) -> Promise(<EntityId>)` を足す(key が **Uuid** の値型の Entity だけ。Pattern・Text の key は runtime の seed 由来の id が通らないので出さない。`auto_key` と同じ条件)。
   - 形は `use id <- step.read(key.new_note(), …)`。design の `Step(EntityId)` は、`step.read` が受ける read(`fn(Context) -> Promise(value)`)を零引数の関数で返す形にした。`Step(out, err, state)` は err と state を持つので、零引数で `Step` を返す形は型に書けない。この解釈は鷹野さんが替えてよい
   - runtime:`makeContext` の ctx に `newId(scalar)` を足し、`x.nextId()`(= `seededId(seed, ordinal++)`)を呼んで値型の `parse` に通す。**通し番号は verb の `auto_key` の id と同じ `ordinal` ── 別に数えない**。生成の `operations_ffi.mjs` に `new_id`(`operations.mjs` の `ctx.newId`)を足す
   - 既存の id の値は変わらない:`new_<entity>` を呼ばない要求は `ordinal` を進めないので、verb の 1 個目は今までどおり `seededId(seed, 0)`。呼んだ要求では、呼んだ数だけ verb の id が後ろへずれる(同じ id は 2 度出ない)
2. **R0 のゲート 2 の P1:3 つとも済**
   - P1-1:`names.mjs` は `export const modules = [...]`、registry は `import { named as $named }`(codec)と `import { modules as $modules } from './names.mjs'` を書き、`$named(...$modules);` を import の直後に置く(`import './names.mjs'` は無くなった)。alias は `$` 付き(Gleam の module 名に現れないので Service 名と重ならない)。`sideEffects: false` を写した束(esbuild の plugin で build の module を全部 `sideEffects: false` で解く)で `Ignoring this import` の警告が出ず、束が読めて 200 を返す test を `yumemi_016_r0_check.mjs` に足した。**基点の生成器では 2 行とも NG**(警告が出て、読み込みで `unnamed_type`)
   - P1-3:`yumemi_016_b3_check.mjs` の「framework list」。`src/yumemi/*.gleam` の `pub type X {` の中に構成子がある module が `server/codec.mjs` の `framework=[…]` に揃っていること(`framework` の一覧を `import * as` の path から module 名に直して照合)。一覧に無くてよい 4 つ(`front`・`gate`・`gen`・`kit`)は理由付きの exempt。`effect` を一覧から外すと `missing: effect` で NG になるのを確かめた(確かめた後に戻した)
   - P1-5:cron の `eachDue`・`hooked` を実際に走らせる(`build/dev/.../server/cron.mjs` を直接呼ぶ)。`eachDue` 6 行:列挙の読みの引数、行ごとに Args へ id、`Done`/`Accepted` だけ数えて sweep、`Fail` と **`Done` を名乗る別 class** は数えない、system で seed が 4 つ別、conflict と 40001 は飛ばして後の行へ、基盤の失敗は投げ直す。`hooked` 2 行:`Done` だけ通る、`Accepted`・`Fail`・同名の別 class は `article release did not complete`
3. **`connectorFailureDiagnostic`:済**(`runtime.mjs`)。`cause.status` が 100〜599 の整数ならそれを `http_status` の `status` に出す。無いとき(整数でないもの・範囲外・null)は今までの `<名> fetch failed (NNN)` の正規表現にだけ落とす(`cause.status` が両方にあれば `cause.status` が勝つ)。log に message・code は出ない(test で縛る)。基点の runtime は `sqs SendMessage failed (403)` + `status: 403` で status が出ないのを確かめた
4. **宣言しないアプリの生成物の差:下の一覧**
5. **test:済**(下の数)
6. **root の `gleam test`:**下の「確かめたこと」

## 宣言しないアプリの生成物の差(基点 `29641d3` と本便で `gen/fixtures/*` の 29 個を生成)

同じ入口(`gen.mjs` の `main`)で、fixture を scratch に写して 1 つずつ生成した。2 つの build の停止コードは 29 個とも同じ(0〜5 が混じるのは、負の fixture と、面に esbuild が無い fixture のため。基点も同じ)。**増える・変わるのは次の 8 file だけ。他の file は 1 字も変わらない。**

| fixture | file | 差 |
|---|---|---|
| article、cms、notes | `src/gen/names.mjs` | `import { named } from '…/codec.mjs';` の 1 行が消え、末尾の `named(a, b, …);` が `export const modules = [a, b, …];` に替わる |
| article、cms、notes | `src/gen/registry.mjs` | `import './names.mjs';` が `import { named as $named } from '…/codec.mjs';` と `import { modules as $modules } from './names.mjs';` の 2 行に替わり、`$named(...$modules);` が 1 行(+空行)足される |
| notes | `src/gen/key.gleam` | `import yumemi/io.{type Context, type Promise}`、`@external … new_id` の宣言、`pub fn new_note() -> fn(Context) -> Promise(NoteId)` が足される(既存の `note(id)` は 1 字も変わらない) |
| notes | `src/gen/operations_ffi.mjs` | `export { new_id } from '…/operations.mjs';` の 1 行 |

- article・cms は key が Pattern なので `key.gleam` は変わらない(`new_` は出ない)。key が Uuid の fixture は notes だけ
- `names.mjs` と `registry.mjs` が変わるのは、registry を持つ app(article・cms・notes)だけ。他の fixture は registry を出さない
- **Entity の id の並び(runtime の通し番号)は変わらない。**`ordinal` は `new_<entity>` を呼ばない要求では今までと同じに進む
- コミットした fixture:上の 8 file は基点の生成物と committed の fixture が同じだったので、本便の生成物に置き換えた(他の file は動かしていない。committed の fixture には他にも基点の生成物と違う file があるが、本便とは無関係なので動かしていない)

## test の数

- 新しい gleeunit の test:**7 本**(`yumemi_016_b3_test.gleam` 6 本、`yumemi_016_r0_test.gleam` に 1 本)。root の合計は基点 646 → 653
- 1 行 1 件の check:`yumemi_016_b3_check.mjs` 37 行(newId 7、connectorFailureDiagnostic 6、eachDue 6、hooked 2、framework list 6、generate 2、build 1、request 7)、`yumemi_016_r0_check.mjs` に 3 行(sideEffects false の束)
- 依頼の 3 つ(`new_<entity>()` を 3 回呼んで 3 つ違う id、同じ seed で回し直して同じ id、1 個目が今の `nextId` と同じ値):`newId:` の 7 行のうち 4 行。生成した app でも通している(`request:` の 7 行)。notes の写しの `note_create` の Logic が `key.new_note()` を 3 回呼んでから create を足す Service を生成・build・束ねて POST を通し、3 つの id が seed の列の 0〜2 番、作った行の id が 3 番(重ならない)であることを、audit 行が運ぶ要求の seed から `seededId` で計算して比べる

## 確かめたこと

- `gleam build`:エラー無し
- `node test/yumemi_016_b3_check.mjs`:37 ok、NG 0。`node test/yumemi_016_r0_check.mjs`:18 ok、NG 0
- 基点の生成器・runtime での落ち方(直す前に落ちること):`sideEffects false` の 2 行が NG(読み込みで `unnamed_type`)、`ctx.newId` が無い(TypeError)、`connectorFailureDiagnostic` が aws の 403 で status を出さない
- root の `gleam test`(`build/test1.txt`):**651 passed、2 failures**
  - `yumemi_016_k1a_test.kit_escapes_are_bundled_into_the_face_client_test`:全体の中では落ち(`NG kit escapes: the face generates with exit 0 …`)、`gleam run -m` で単独に回すと通った(`build/b3-retry.txt` はこの次の `live_on_workerd` の panic で止まっているが、k1a の呼びは先に通っている)。**別の便の `gleam test` が同じ時間に走っていた**(`yumemi-016-c4a`・`g1` の作業木)ので、負荷と Hex API の取り合いの類と見ている。原因までは見ていない
  - `yumemi_live_test.live_on_workerd_test`:依頼の「失敗例」の期限の check の揺れ。`node test/yumemi_live_check.mjs` を単独で 2 回回して、1 回目は NG が 2 行(`NG expiry: without the alarm the expired socket is still open before a write`、`NG run TypeError … readyState`)、2 回目は NG 無し。本便は `live.mjs` を触っていない
  - 1 回目の全体(出力を `tail -25` で切ったので名が分かるのは 3 件)は 646 passed、7 failures:`live2_test.generated_shell_serves_the_fragment_test`(Hex API の rate limit)・`live_test.live_on_workerd_test`・`mcp_test.http_and_mcp_answer_the_same_test`(`NG generator: … admin = SessionMcp generates with exit 0`)。残り 4 件の名は取れていない。出力を `build/test1.txt` に取って 2 回目の全体を回し、上の 2 件になった(1 回目の 3 件のうち 2 回目で落ちなかったものは、負荷か Hex の取り合いの揺れ)
- `node_modules` を `yumemi-016-r0` の作業木から写した(この作業木に無かったため。`.gitignore` 済み)

## 確かめていないこと

- musearch の現物での `new_<entity>()`(読むだけの指示。`secondId`・`nthId` の置き換えは U-B3)
- key が Uuid で、`step.read` の中で `new_<entity>()` を呼ぶ Logic が、verb の `created` の id と**同じ要求で**同じ値を取る場合の冪等キー(`idempotency`)の再投稿での振る舞い。通し番号は seed と呼びの順だけで決まるので再投稿でも同じはずだが、冪等の道では試していない
- `reject`(断りの verb の isolated な ctx)の中で `new_<entity>()` を呼ぶ場合:isolated の seed は `seededId(seed, 'reject')` で、通し番号は別。この道の `new_<entity>` の id は 1 個目の id と重ならないが、test は書いていない
- wrangler・webpack・Rollup で束ねたときの `$modules` の読み(R0 のゲート 2 が未確認と書いた所のまま)
- 全体の `gleam test` を 1 回で `no failures` にはできていない(上の 2 件)
- 副次の観察:`sideEffects: false` の束で esbuild が `Import "cursorArgs" will always be undefined because there is no matching export in "…/gen/codec.mjs"` と警告する。基点にも在る(`gen/codec.mjs` の export の一覧に `cursorArgs` が無い。runtime は `c.cursorArgs` を spec で受ける)。本便では触っていない

## README に足す文の案(Entity の `auto_key` の節)

> A Service that needs more than one new id in one request (for example a customer row and its first reservation) calls `key.new_<entity>()` from the generated `gen/key` module: `use id <- step.read(key.new_reservation())`. Each call returns the next id of the same per-request series that the generated `create_<entity>` verbs draw from (derived from the request's seed), so ids never repeat inside a request. An idempotent replay returns the recorded response with the same ids; a new request (or a queue retry) draws new ids. The ids are not secrets ── anyone who can read the audit rows can recompute them ── so do not use them as capability keys in invitation tokens or URLs. `new_<entity>()` exists for Entities whose key is a `Uuid` value type.

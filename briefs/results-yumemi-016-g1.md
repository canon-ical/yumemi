# results yumemi-016-g1 ── gear の印・第 53〜57 条・gear の JS の走査

便: yumemi-016-g1(branch `impl/016-g1`、基点 `release/0.16.0` = `29641d3`)。真壁 r1(Claude Opus 5.5)。2026-11-12。

## 1〜7 の充足

| # | 中身 | 状態 | 証拠 |
|---|---|---|---|
| 1 | gear の印(lock の `[yumemi] gear = true`)、読めない package は止める | 済 | `gear_mark_reads_gear_true_from_the_lock_test`、第 53 条の止まる形 4 本 |
| 2 | 第 53〜57 条(exit 4) | 済 | 下の「条ごとの test」 |
| 3 | 第 56 条の走査を `src/yumemi/gen/gear_ffi.mjs` に、関数は export | 済 | `scan_js`・`workers_parts`(JS)、`gear.scan`・`gear.workers_parts`(Gleam)。C4b はどちらからでも呼べる |
| 4 | 指し先ごとの module の読みと、その指し先の部品を許す走査 | 済(読みは狭い読み、下の「判断 1」) | `article_55_passes_per_target_modules_test`・`article_53_stops_an_unreadable_target_table_test` |
| 5 | 止めの文言(条の番号・file と行・直し方の 1 行) | 済 | 形は `<file>:<行>: <事実>(第 N 条 <題>、<理由>)── <直し方>` |
| 6 | 各条の止まる形・通る形、別名の抜けの固定、fixture の生成物が基点と 1 字も変わらない | 済 | `test/yumemi_016_g1_test.gleam` 22 本、下の「1 字比べ」 |
| 7 | root の `gleam test` | 下の「gleam test」 | `build/test-*.txt` |

## 入れた物

- `src/yumemi/gen/gear_ffi.mjs`(新規)
  - 走査:`js_code_view`(注釈と、文字列・template の字の部分・正規表現の中身を空白にした字。長さと行は元のまま、template の `${ … }` の式は残す)、`scan_js`(`[行, 種, 字]`、種は `import`・`workers`・`name`)、`workers_parts`(Workers の部品だけ、`cloudflare:*` の import を含む ── C4b の第 60 条の警告が呼ぶ口)、`gleam_externals`(Gleam の `@external(javascript, "<指し先>", …)`)
  - 読み:`gear_entries`。app の lock を `gen_ffi.mjs` の `locked_packages`(lock が無ければ `unlocked_packages`、`gleam.toml` も無ければ空)で受け、`yumemi.gear`・`yumemi.targets` をその返りから取る(読み直さない)。返りに無い `[yumemi.targets.<指し先>] module` だけを gear の `gleam.toml` から狭く読む
- `src/yumemi/gen/gear.gleam`(新規):第 53〜57 条、`check(app_dir, 指し先)`・`notes(app, app_dir)`、gear の印の読み `packages`・`gears`
- `src/yumemi/gen.gleam`:`gear.notes(app, app_dir)` を notes に足した 3 行だけ
- `gen_ffi.mjs`・`server.gleam`・`back.gleam`・`runtime.mjs`・`http.mjs`・`model.gleam` は触っていない

## 条ごとの test(`test/yumemi_016_g1_test.gleam`、`build/g1/<case>/` に手書きの lock と gear を置く。Hex を叩かない)

| 条 | 止まる形 | 通る形 |
|---|---|---|
| 印 | ── | `gear_mark_reads_gear_true_from_the_lock_test`(`gear = true` の package だけを gear と読む) |
| 第 53 条 gear の出どころ | `article_53_stops_a_gear_from_hex_test`、`..._stops_an_unreadable_lock_row_test`(source が `ftp`)、`..._stops_a_local_package_without_gleam_toml_test`、`..._stops_an_unreadable_target_table_test`(`[yumemi.targets.workers]` に `module` 以外の key) | `article_53_passes_a_gear_by_path_and_hex_without_toml_test`(path の gear、`gleam.toml` の無い Hex の package) |
| 第 54 条 gear が持てないもの | `article_54_stops_service_collection_allow_in_a_gear_test`(3 つとも行つき、注釈の中の `pub const allow` は数えない) | `article_54_passes_private_consts_and_functions_test`(private の `const service`・`pub const services`・`pub fn allow`) |
| 第 55 条 gear の指し先 | `article_55_stops_a_workers_gear_in_a_lambda_app_test`、`..._stops_workers_parts_in_an_untargeted_gear_test`(「targets を書く」)、`..._stops_a_missing_target_module_and_bad_names_test`(module の file が無い = exit 3、知らない指し先、空の targets) | `article_55_passes_a_workers_gear_in_a_workers_app_test`、`article_55_passes_per_target_modules_test`(workers の module に DO と `env.X.idFromName`、lambda の module に `node:crypto`) |
| 第 56 条 gear の JS は契約だけを触る | `article_56_stops_imports_outside_the_contract_test`(`node:fs`・npm・gear の外の相対・字でない動的 import・yumemi の `http.mjs`・Gleam の `@external` の `cloudflare:workers`)、`..._stops_workers_parts_outside_the_workers_module_test`(両方の指し先を書いた gear の module でない file の `env.KV.put`) | `article_56_passes_the_contract_imports_test`(gear の中の相対・`../gleam.mjs`・`gleam_stdlib`・`yumemi/server/target.mjs`、注釈と字の中の `node:fs`、Gleam の `@external` の相対) |
| 第 57 条 gear はアプリの名を知らない | `article_57_stops_literal_names_test`(`x.secret("…")`・`x.vars?.('…')`・`` x?.vars(`…`) ``) | `article_57_passes_names_from_the_app_test`(`x.secret(names.key)`) |
| 走査の限り | `scan_misses_aliases_by_design_test`(`const b = env.X; b.get()`・`const { Y } = env; Y.put()`・`x["secret"]("A")` が**抜ける**ことを固定) | `scan_reads_code_not_comments_or_strings_test`(注釈・字・正規表現の中は拾わず、template の `${}` の中は拾う) |
| 宣言しない app・gear を使わない app | `fixtures_have_no_gear_notes_test`(`gen/fixtures/` の top 27 個に第 53〜57 条の行が 0) | |
| 生成器の繋ぎ | `generate_reports_gear_notes_test`(article の写しに gear を足すと生成器の notes に第 57 条が出る) | |

node で直に回して `22 passed, 0 failures`(`build/g1-run.txt`)。

### 止めの文言の例

```
manifest.toml: gear hexgear を hex から取っている(第 53 条 gear の出どころ、gear は Hex から取らない)── clone して自分の置き場に置き、path か自分の git で足す(gleam.toml の [dependencies] に hexgear = { path = "…" } か { git = "…", ref = "…" })
g/src/g/decl.gleam:3: gear が pub const service を持っている(第 54 条 gear が持てないもの、Entity・Service・Authorization はアプリにだけ置く)── pub const service の宣言をアプリの src/ へ移し、gear は関数と型だけを持つ(名や設定はアプリから引数で渡す)
g/gleam.toml: gear g の指し先は Workers だけで、app は Workers・Lambda を宣言している(第 55 条 gear の指し先、gear は app の宣言した全指し先で動くものだけを入れる)── gear に [yumemi.targets.lambda] module = "…" で Lambda の module を足すか、app の server.gleam の targets から Lambda を外す
g/src/g_ffi.mjs:3: env.MEDIA.get( は Workers の部品(第 55 条 gear の指し先、targets を書かない gear は宣言した全指し先で動くと読む)── gear の gleam.toml の [yumemi] に targets = ["workers"] を書くか、Workers の部品を [yumemi.targets.workers] module = "…" の module へ移し、Lambda の module を並べる
g/src/g/io.mjs:2: import "left-pad" は bare な名(npm の package)か絶対の path・URL(第 56 条 gear の JS は契約だけを触る、gear が触るのは指し先の契約だけ)── gear の中の相対の道・../yumemi/yumemi/server/target.mjs・許しの表(gleam_stdlib・gleam_json・gleam_time)の build だけを import する。npm の package は使わない
g/src/g/keys.mjs:2: secret("HEAVEN_KEY") の名が字の literal(第 57 条 gear はアプリの名を知らない、env の名はアプリの宣言が決める)── 名はアプリから引数で受け取り、x.secret(name) と書く
```

## 走査が拾う形と拾わない形

拾う(注釈と文字列の中身を外した字で):

- import:`import … from "x"`・`export … from "x"`・`import "x"`・`import("x")`・`require("x")`。`import(y)`・`import("x" + y)`・`${}` を持つ template は読めない印 `?` で止める。Gleam の `@external(javascript, "x", …)` も import と見る
- import の分け(gear の `src/<file>` は build で `<gear>/<file>` に置かれるので、相対を build の root からの道に直す):通すのは `<gear>/…`・`yumemi/yumemi/server/target.mjs`・`prelude.mjs`・許しの表(`kit/lock` の `allowed` = `gleam_stdlib`・`gleam_json`・`gleam_time`)の build。`cloudflare:*` は Workers の部品、`node:*` は Lambda の部品、それ以外(bare・絶対・URL・yumemi の他の module・他の package・build の外)は止める
- Workers の部品:`env` の欄に続く `.get(`・`.put(`・`.delete(`・`.list(`・`.send(`・`.sendBatch(`・`.limit(`・`.idFromName(`・`.idFromString(`・`.fetch(`・`.run(`・`.input(`(`env.X.`・`env["X"].`・`env?.X?.`、`x.env.`・`this.env.` も)、大域の `caches`・`WebSocketPair`・`HTMLRewriter`(`globalThis.`・`self.` を前に付けた形も。欄の名の `x.caches` は見ない)、`request.cf`・`req.cf`
- アプリの名:`.secret(` / `.vars(`(`?.secret(`・`.secret?.(` も)の最初の引数が字の literal(`"…"`・`'…'`・`` `…` ``)。`"A" + y` も literal で始まるので止める
- 走査する file:gear の `src/` の下の `.mjs`・`.js`・`.cjs`・`.ts`・`.mts`・`.cts`・`.jsx`・`.tsx`

拾わない(字の検査の限り。抜けた分は Lambda の殻の test で落ちる ── design.v0 のとおり):

- 別名に入れて呼ぶ形 `const b = env.X; b.get()`、分割代入 `const { X } = env; X.get()`、引数の名が `env` でない binding(`function f(e) { e.X.get() }`)
- 字で引く欄 `x["secret"]("A")`、分割代入した `const { secret } = x; secret("A")`
- 正規表現と割り算の見分けは直前の字で決める近似(`)`・`]`・語・数の後は割り算)。外れると後ろの字の空白の当て方がずれ、拾い落としか誤検出が出うる
- gear の Gleam の依存(gear が `[dependencies]` に書いた Hex の package)の JS は見ない

## 1 字比べ(6)

- 対象:`gen/fixtures/` の 42 app(top の 27 個 + `front_overlay_negative` とその下の 14 個。`docs` は app でないので外した)。どれも `targets` を宣言せず gear も使わない
- 基点 = `29641d3` を `git archive` で scratch に展開して build、新 = 作業木。各 app で `yumemi/gen.generate` を両方の build から呼び、返りの file(道と中身)と notes(分類と字)を JSON に書いて `cmp`
- **差 0**(701 file、両方 713785 byte で一致)
- musearch の `api`(staging、読むだけ。lock 13 行・gear 0)でも同じ比べをして差 0(3841 file・notes 75 件、うち第 53〜57 条 0)。musearch の作業木は前後とも `git status --short` 0 行
- 加えて musearch の lock を持つ 13 dir と yumemi の root の lock で、`gear_entries` の止まる行(読めない行のうち、Hex・yumemi の `gleam.toml` の無さを除いた物)が 0
- 基点の比べは in-memory の `generate` の返りまで(`run` の書き出しと esbuild の束ねは通していない)。gear の変更は notes を足すだけで、書き出しと束ねは notes を読まない

## gleam test(7)

- 1 回目 `build/test-1.txt`:`650 passed, 18 failures`。作業木に `node_modules` が無く(`esbuild が無い(yumemi の root で npm ci する)`)、束ねと workerd を使う test が落ちた。root で `npm ci`(exit 0、workerd の postinstall は install-scripts の許しが無く走らないが、`node_modules/.bin/workerd` は在る)
- 2 回目 `build/test-2.txt`(終端の通し):**`663 passed, 5 failures`**(test の数 668、うちこの便の 22 本)。5 件の内訳と回し直し:
  - `yumemi_016_k1a_test.kit_escapes_are_bundled_into_the_face_client_test`・`yumemi_016_y0_test.git_dependency_face_generates_and_reads_as_git_test`・`yumemi_block_door_test.generated_shell_serves_fixed_fragments_test`・`yumemi_failure_test.generated_failure_page_serves_test`:出力に `The rate limit for the Hex API has been exceeded` / `Hex API failure`。module を単独で回し直して `yumemi_016_k1a_test` 26 passed 0 failures、`yumemi_016_y0_test` 4 passed 0 failures、`yumemi_block_door_test` 6 passed 0 failures、`yumemi_failure_test` 6 passed 0 failures(`build/rerun-*.txt`)
  - `yumemi_live_test.live_on_workerd_test`:`test/yumemi_live_check.mjs` の期限の check(`NG expiry: …`)。単独で 3 回回して 3 回とも NG 2 件(`build/live-{1,2,3}.txt`)。**基点 `29641d3` の展開でも 2 回回して 2 回とも同じ `NG expiry: …`(NG 2 件と 4 件)**で、BRIEF の失敗例の揺れ。この便は生成器の notes だけを足し、runtime と live の check は触っていない
- この便の test は `test/yumemi_016_g1_test.gleam` の 22 本で、2 回の通しとも全部 pass(`build/g1-run.txt` も `22 passed, 0 failures`)

## 判断したこと(鷹野さんに見てほしい順)

1. **`[yumemi.targets.<指し先>] module` は `locked_packages` の返りに無い。**`gen_ffi.mjs` の `readPackageToml` は `[yumemi]` の表の `targets`(字の並び)だけを返し、`[yumemi.targets.workers]` の表は `tables` に読むが `locked_packages` が落とす。BRIEF の「`gen_ffi.mjs` の TOML の読みは触らない」に従い、`gear_ffi.mjs` で gear(印のある package)の `gleam.toml` からこの表だけを狭く読んだ:読める形は見出し `[yumemi.targets.workers]`・`[yumemi.targets.lambda]` と `module = "<道>"` の 1 行・空行・注釈だけで、`yumemi.` で始まる他の見出し・他の key・2 回の見出し・`module` の無い表は第 53 条の「読めない」で止める(fail closed)。**列 F への頼み:`readPackageToml` の `yumemi` に `targets` の表の形(`{workers: {module}}`)を足してもらえれば、この狭い読みを消して返りに乗せ替えられる**
2. **`[yumemi] targets = [..]` と `[yumemi.targets.*]` の両方を書いた gear は第 55 条で止める**(本物の TOML では `targets` の key が 2 回になり、Gleam も読めない)。指し先ごとの module を書いた gear の指し先は、module を書いた指し先の集まり
3. **読めない package の扱いは kit の第 46 条に揃えた。**Hex の package と local の yumemi は `gleam.toml` の無さ(`gleam deps download` の前)で止めない。Hex の gear は取ってきた後に第 53 条が止める。それ以外(local・git の `gleam.toml` の無さ、source が未知、lock の行の型)は第 53 条で止める。app に lock が無く `gleam.toml` も無い(fixture の形)なら依存は空と読む
4. **第 55 条の「`targets` を書かない gear の Workers の部品」は、app の指し先によらず止める**(gear の書き方の誤りなので、Workers だけの app でも止める)。`cloudflare:*` の import も Workers の部品と数える
5. **部品を許す file**:指し先が 1 つの gear(`targets = ["workers"]` か、module を 1 つだけ書いた gear)は全 file でその指し先の部品を許す。指し先が 2 つの gear は、その指し先の module の file だけ。module の file から import した他の file は許さない(module の file に寄せる)
6. 第 56 条の Workers の部品(指し先を書いた gear の、Workers の module でない file)と第 55 条(指し先を書かない gear)は、同じ見つけ物を gear の書き方で 2 つの条に分けた。`node:*` は Lambda の module でなければ第 56 条
7. 第 56 条の import の対象に Gleam の `@external(javascript, …)` を足した(design.v0 は `.mjs` だけを書く)。Gleam から `cloudflare:workers` を直に import する抜け道を塞ぐため
8. 第 57 条は member の呼び(`.secret(`・`.vars(`)だけを見る。素の `secret("A")` は ★ や gear の自前の関数と見分けられないので拾わない
9. 第 54 条は design.v0 の文のとおり `pub const` だけ。private の `const service` は止めない
10. 止めの file の書き方は kit と同じく package の名から(`g/src/…`)。app の lock は `manifest.toml:`(lock が無ければ `gleam.toml(lock 無し):`)

## README に足す文の案(README は触っていない)

```markdown
### Gears — back extensions that run on every target you declare (0.16.0)

A gear is a Gleam package with `[yumemi] gear = true` in its `gleam.toml`, added to the app by path or by your own
git (never Hex, article 53). A gear holds functions and types only: `pub const service`, `collection` and `allow`
belong to the app (article 54). Its JS touches only the target contract — imports inside the gear,
`yumemi/server/target.mjs` and the allow table (`gleam_stdlib`, `gleam_json`, `gleam_time`); no npm, no `node:*`,
no `cloudflare:*`, no `env.X.get()` (article 56) — and it never knows the app's names: take them as arguments,
`x.secret(name)`, not `x.secret("API_KEY")` (article 57). A gear that needs Workers parts says so with
`targets = ["workers"]`, and an app that declares `Lambda` cannot use it (article 55); to run on both, give each
target its own module with `[yumemi.targets.workers] module = "…"` and `[yumemi.targets.lambda] module = "…"`.
The check reads the text of the JS; it catches slips, not deliberate detours such as `const b = env.X; b.get()`.
```

## 確かめていないこと

- git の gear(`build/packages/<gear>/` に clone された物)を実際に置いた形。test は local の gear と、手書きの hex の行だけ
- 指し先ごとの module を殻へ配ること(G3)と、Lambda の殻の test で別名の抜けが落ちること
- 第 54 条の対象が `pub const` の 3 つで足りるか(Entity の型を gear が `pub type` で持つ形は止めていない)
- in-memory の `generate` でなく `gleam run -m yumemi/gen` の書き出し・束ねまでの 1 字比べ(上の「1 字比べ」の最後の行)


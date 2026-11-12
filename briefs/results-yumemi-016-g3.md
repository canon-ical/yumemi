# results yumemi-016-g3 ── gear の module を殻へ配る(`"<gear>:<道>"`、指し先ごとの module)

便: yumemi-016-g3(branch `impl/016-g3`、基点 `release/0.16.0` の `4d3a357`)。真壁[IM](claude-opus-5-5)、2026-11-13。

宣言しない app の生成物は基点と 1 字も変わりません(全 fixture 38 個・1296 件、下の「golden」)。gear を使う app だけ、殻と import の道が変わります。

## どこまで ── 充足

| # | 項 | 状態 | どこ |
|---|---|---|---|
| 1a | `"<gear>:<道>"` の module を殻へ配る(`Hook`・`Fetch`・`Pure`・`DurableObject`) | 済 | `gear.import_path`。生成物は `'../../<gear>/<道>.mjs'`(connector の `@external` は `"../../../<gear>/<道>.mjs"`)。書く所は `http.gleam`・`codec.gleam`・`runtime.gleam`・`back.gleam`(cron・DO・Fetch・Pure)・`before.gleam` の 8 か所 |
| 1b | 指し先ごとの module を指し先ごとの殻へ | 済 | `gear.shell_modules` → `model.Server.gear_shells` → `back.gear_imports`。Workers の module は `shell.mjs`、Lambda の module は `shell.lambda.mjs` に `import '../../<gear>/<module>.mjs';` を 1 行ずつ足す |
| 1c | gear の Workers の module の DO を Workers の殻の export に(B7 の P1-1) | 済 | `DurableObject(module: "<gear>:<道>")` が `shell.mjs` に import と `export const <class>=durableObject(…)` を出す。Lambda の殻には出ない。DO の行が同じ file を import するときは、1b の import を足さない |
| 1d | G1 の P1-2:Lambda の module が Workers の module を import したら止める | 済 | 第 93 条(`gear.graph_notes`)。辿りは 1 段ずつ見る(下の判断 3) |
| 1e | G1 の P1-7:`.gleam` の module の FFI を範囲に入れるか | 決めた・済 | 入れる。範囲は module の file と、`.gleam` ならその `@external` が指す gear の中の JS(判断 2) |
| 1f | G2 の P1-1 の裁定 (a) | 済 | `gear.env_note`、走査は `gear_ffi.mjs`(判断 4) |
| 1g | G2 の P2-1〜5 | 済 | P2-1 `globalThis?.caches`・`self?.caches`。P2-2 import する package 用の文言。P2-3 式の頭を `foo()`・`a[0]`・`import.meta` まで辿る(`chainStart`)。P2-4 一時 dir に書けなければ exit 4 の行。P2-5 README の案を下に直した |
| 2 | 条を足すなら第 92・93 条 | 済 | 第 92 条 gear の module の指し方、第 93 条 指し先ごとの module の import |
| 3 | test | 済 | `test/yumemi_016_g3_test.gleam`(20 件)。golden は `build/g3-golden-diff.txt` |

## 使った条

- **第 92 条 gear の module の指し方(exit 4。file が無いのは exit 3)**:app の `"<gear>:<道>"` の道が読めない、file が無い、という 2 つを止めます。ほかに次の 2 つも止めます。
  - 両方の殻が引く `Hook`・`Fetch`・`Pure` が、指し先の 1 つだけの module を指している。止めるのは、その module の指し先が app の指し先と同じ 1 つだけでないとき
  - `DurableObject` が Lambda の module を指している
- **第 93 条 指し先ごとの module の import(exit 4)**:指し先ごとの module の範囲にある file を、範囲の違う file が import しているときに止めます。
  - Lambda の module → Workers の module
  - 指し先に依らない file → 指し先ごとの module
- **第 53 条**:`"<gear>:<道>"` の `<gear>` が app の lock の gear でないときです。design のとおり第 53 条で止めます。
- **第 56 条**:env の読みの線を裁定 (a) に替えました。

## 判断したこと(鷹野さんに見てほしい順)

1. **配りの形 ── 殻は指し先ごとの module を import するだけで、名を引かない。**
   - `Hook`・`Fetch`・`Pure` の module は、`http.mjs`・`runtime.mjs`・`codec.mjs`・`cron_runtime.mjs`・connector から引きます。どれも両方の殻が引く file なので、ここで指し先ごとの module を選ぶ口はありません。
   - そこで次の形にしました。
     - gear の指し先ごとの module は、module の上の段で gear の中の共有の file(例 `egress.mjs` の `provide`)へ実装を渡す
     - 殻はその module を `import '…';` で読み込むだけにする
     - app は共有の口(`"heaven:read"`)を指す
   - app が指し先ごとの module を `Hook` などから指すと第 92 条で止めます。ただし app の指し先がその 1 つだけなら通します。
   - 配るのは、app の lock にある gear のうち、app の宣言した指し先の module だけです。指し先を書かない app は Workers と読みます。
   - 形は test の `heaven` に置きました(`target_modules_go_to_their_own_shell_test`)。
   - musearch の heaven はこの形で書けます。DO の adapter と `provide` を Workers の module に、素の `fetch` を Lambda の module に置きます。
2. **P1-7 の範囲:`.gleam` の module は、その `@external` の FFI まで含める。**
   - Gleam の `import` で引く module と、JS の module が import する file は範囲に入れません。指し先に依らない file として、契約だけを触る扱いです。
   - 範囲を import の閉包まで広げる案は外しました。外した理由は、上の共有の口(`slot.mjs`)が両方の module の範囲に入ってしまうことです。そうなると第 93 条で止まるか、Workers の部品を許してしまいます。
   - 1 つの FFI を共有の file も import していれば、その import で第 93 条が止まります。
3. **第 93 条の辿りは 1 段ずつ見る。**
   - Lambda の module → 共有の file → Workers の module の形は、共有の file の import の行で止まります。この共有の file は Lambda の殻にも入るからです。
   - 指し先ごとの module が 1 つ(Workers だけ)の gear は辿りません。どの file もその指し先の殻にしか入らないからです(`one_target_module_gear_is_not_traced_test`)。
4. **裁定 (a) の読み方。Workers の部品を許す file では「env を丸ごと変数に入れる形」を止める。**
   - 許す file は、Workers だけの gear と Workers の module の範囲です。
   - 許す file で通すもの:`<式>.env.<名>` と素の `env.<名>`(`keyFromBinding(this.env.KEK_A)`・`const ns = this.env.EGRESS`・`(request, env)` の `env.X`)
   - 許す file で止めるもの:分割代入・別名の `const { A } = this.env`・`const e = this.env`。直し方は「口まで 1 続きで呼ぶ」です。
   - 契約だけの file では、全部の形と `process.env` を止めます。直し方は「x.secret・x.vars で読む」です。
   - `process.env` は許す file でも止め、契約の文言を出します。
   - 裁定は「許す file では止めない」と「直し方を 2 つに分ける」の 2 つです。許す file で止まる形が 1 つも無いと、2 つ目の「口まで 1 続き」の行が出る所がありません。そこで丸ごと入れる形だけを止めました。**許す file でも丸ごと入れる形を通すなら、`env_note` の `True, _` の枝を `Error(Nil)` にするだけです。**
   - 拾う形:`= <語>.env`・`= env` で、後に欄も呼びも続かないもの(既定の引数 `({B} = ctx.x.env)` を含む)
   - 拾わない形:`f(x.env)` の引数、`=> x.env`。test で固めてあります。
5. **P2-4 は条を付けない exit 4 の行。**gear の誤りではなく手元の環境の問題なので、条を付けませんでした。直し方は「TMPDIR を書ける dir に向けて打ち直す」です。`gear_self` は `Result` を返します。
6. **G1・G2 の test の期待を 3 つ、裁定に合わせて替えた。**
   - `scan_misses_aliases_by_design_test`:素の `env.X` と分割代入を拾うようになった。`b.get(`・`x["secret"]` は抜けたまま
   - `p1_4_env_reads_are_found_test`:`this.env = env` の `env` を拾う
   - `p1_4_env_reads_stop_even_in_a_workers_only_gear_test` を `p1_4_env_reads_pass_in_a_workers_only_gear_test` に替えた:Workers だけの gear の `x.env.API_KEY` は 0 行
7. **入口の前段の `"<gear>:<道>"`。**
   - 第 75 条は gear の `src/<道>.mjs` の export を読みます(`before.star_notes`)。
   - lock の gear でなければ第 75 条は黙り、gear の第 53 条が止めます。

## 生成物の差

- **宣言しない fixture(gear の無い app 全部):差 0。**
  - 全 fixture(`gen/fixtures` の 38 個、1296 件。file の字と notes)を、基点 `4d3a357` の生成器と今の生成器でそれぞれ生成して突き合わせました。結果は `same 1296 diff 0`(`build/g3-golden-diff.txt`)です。
  - 基点は `git archive 4d3a357` を scratchpad で build しました。手順は `build/g3-golden/dump.mjs`・`cmp.mjs`(c8 と同じ中身)です。
- **gear を使う app:**
  - `shell.mjs`:Workers の module ごとに `import '../../<gear>/<module>.mjs';` が足されます(`sweep,consume` と DO の import の後)。DO の行が同じ file を import していれば足しません。
  - `shell.lambda.mjs`:Lambda の module ごとに `import '../../<gear>/<module>.mjs';` が足されます(`sweep,consume` の後)。
  - `"<gear>:<道>"` の Hook・DO・前段の import:道が `'../../<gear>/<道>.mjs'` になります。
  - connector の `@external`:`"../../../<gear>/<道>.mjs"` になります。
- committed fixture の生成物は触っていません(gear を持つ fixture は無いので、生成し直す物はありません)。

## test

回し方は `gleam build --target javascript` の後に `node build/parent/run-module.mjs <module>` です。root の `gleam test` の全体は流していません(検収の形のとおり)。

| module | 数 | 結果 | 出力 |
|---|---|---|---|
| `yumemi_016_g3_test`(新) | 20 | 20 passed | `build/g3-yumemi_016_g3_test.txt` |
| `yumemi_016_g1_test`(期待 1 つを裁定に合わせた) | 22 | 22 passed | `build/g3-yumemi_016_g1_test.txt` |
| `yumemi_016_g2_test`(期待 2 つを裁定に合わせた。子の `g2_check` を回す件を含む) | 31 | 31 passed | `build/g3-yumemi_016_g2_test.txt` |
| `yumemi_016_b7_test`(前段・両方の殻の export の並び) | 8 | 8 passed | `build/g3-yumemi_016_b7_test.txt` |
| `yumemi_016_c4b_test`(Lambda の殻) | 11 | 11 passed | `build/g3-yumemi_016_c4b_test.txt` |
| `yumemi_016_c8_test`(面を入れた Lambda の殻) | 8 | 8 passed | `build/g3-yumemi_016_c8_test.txt` |
| `yumemi_live_test`(`model.Server` を組む test) | 4 | 4 passed | `build/g3-yumemi_live_test.txt` |

g3 の 20 件の内訳:

- **走査 4 件**:分割代入・別名・素の env、env でない語、式の頭、`?.caches`
- **gear check:env 3 件**:Workers だけの gear、契約だけの file、Workers の module と共有の file
- **第 93 条と範囲 6 件**:Lambda → Workers、共有の file 経由、1 つの module の gear は辿らない、共有の口の形は通る、`.gleam` の FFI と Gleam の import、FFI を共有の file が import
- **P2-2・P2-4 2 件**
- **生成 5 件**:次の 5 つを見ます。
  - Workers の殻に DO と Workers の module が出て、Lambda の殻には出ない。逆向きも同じ。両方の殻が引く file は指し先ごとの module を引かない
  - DO の無い配り
  - Hook の gear の道
  - 第 53・92 条の 5 行
  - Workers だけの app

## README に足す文の案(G2 の案の差し替え。P2-5)

```
A gear's JS touches only the target contract: no npm, no `node:*`, no `cloudflare:*`, and no `x.env` / `env` /
`process.env` reads — read secrets and settings with `x.secret(name)` and `x.vars(name)`, taking the names from the app.
A gear that only runs on Workers (`[yumemi] targets = ["workers"]`), and a gear's Workers module, may use bindings
(`x.env.NAME.get(…)`, `keyFromBinding(x.env.KEK)`); write the binding in one expression from `x.env.NAME` and don't put
the whole `x.env` in a variable. Packages a gear imports (other than Hex packages and gears) get the same check.

A gear that needs Workers-only parts can still run on both targets with one module per target:

    [yumemi.targets.workers]
    module = "egress_do"        # may use bindings, cloudflare:*; may export a Durable Object class
    [yumemi.targets.lambda]
    module = "egress_direct"    # may use node:*

The generated Workers shell imports the Workers module and the Lambda shell imports the Lambda module; nothing else
does. Each target module hands its implementation to a shared file of the gear at load time (e.g. `provide(f)` in
`egress.mjs`), and the rest of the gear calls through that shared file. A target module must not import the other
target's module, and a shared file must not import a target module (article 93).

From the app, point at a gear's module as `"<gear>:<path>"` (path from the gear's `src/`, no extension) in `Hook`,
`Fetch`, `Pure` and `DurableObject`. `Hook` / `Fetch` / `Pure` are loaded by both shells, so they point at the gear's
shared files; a `DurableObject` may point at the gear's Workers module (article 92).
```

## 列の外

- 列 H の `http.mjs`・`live.mjs`、列 R の `runtime.mjs`(framework の `src/yumemi/server/`)は触っていません。触ったのは 0 か所です。
- `model.Server` に `gear_shells` の欄を 1 つ足しました。組む所は `reader/server.gleam`・`model.empty_server` の 2 か所で、test の `Server(..)` は spread なので影響しません。
  - 同じ列 S の I1・B4 が `model.Server` を組むなら、この欄が要ります。

## 確かめていないこと

- 殻の動きはまだ見ていません。gear の Workers の module を引いた `shell.mjs` を workerd で、`shell.lambda.mjs` を node で実際に読み込んで、DO の class が export され `provide` が呼ばれるところまでは走らせていません。生成物の字と、両方の殻が引く file の字を見ただけです。両方の指し先の通しは I1 の範囲です。
- 生成した connector の `@external(javascript, "../../../<gear>/<道>.mjs", …)` と、gear の `.gleam` の指し先ごとの module を、`gleam build` で build していません。
- `Lambda` を宣言した app の版の印(`lambda.deploy_hash`)は gear の file を含みません。中身は app の ★・生成物・`manifest.toml` だけです。
  - git の gear は `manifest.toml` の版が変われば印も変わります。
  - path の gear は、中身を替えても印が変わりません。
  - 待機の側の古い版を見分ける網(F4)に穴が残ります。直すかは I1 か鷹野さんの判断です。
- root の `gleam test` の全体は流していません。
- 第 93 条の辿りは、字の走査が拾える import だけを見ています。拾えるのは静的な import・`export … from`・字の literal の動的 import・`require`・Gleam の `import`・`@external` です。別名の動的 import(`import(name)`)は第 56 条が `?` で止めます。

## DDL

無し。

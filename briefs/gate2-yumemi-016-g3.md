柏木:yumemi-016-g3 のゲート 2(`4d3a357..20c846a`、真壁 Opus r1)を見ました。**P0 はありません。ただし鷹野さんに裁定をお願いしたい件が 1 つあるので、判定は「エスカレーション」です。**read-only の指示どおり、commit も修正もしていません。作業木は `20c846a` のままで、`git status --short` は 0 行です。

## エスカレーション(1 件)

**gear の DO を Workers の殻から export できるのは、app が `durable_objects` を宣言したときだけです。この形は役員の裁定とぶつかります。**

- 実装の中身:
  - DO の `export const <class>=durableObject(…)` が出るのは、app が `DurableObject(module: "<gear>:<道>")` を書いたときだけです(`back.gleam:1808`・`:1847`)。
  - 宣言が無ければ、Workers の module は `import '…';` で読み込まれるだけで、DO の class は export されません(`workers_module_is_imported_without_a_durable_object_test` のとおり)。
- 設計の正典との違い:
  - `design.v0.md:541`(役員 2026-11-12)は「`durable_objects` は FW の語から外す。`Lambda` を宣言した app は exit 4(第 60 条)、構成子は 0.17.0 で消す。DO そのものは gear の Workers の module から使える」です。
  - `design.v0.md:297` も「gear の Workers の module の DO は生成器が指し先ごとに書く」としています。
- このままだと起きること:
  - 両方の指し先を宣言する app(musearch の heaven の DO はこれに当たります)は、第 60 条が入ると gear の DO を export する手がなくなります。
  - test の `target_modules_go_to_their_own_shell_test` は、まさに「Lambda を宣言して `durable_objects` を書く」組み合わせを、通る形として固めています。
  - README の案にある "a `DurableObject` may point at the gear's Workers module" も同じ形を利用者に勧めています。
- 第 60 条の `durable_objects` の止めは、便の割りのどの便にもまだ割り当たっていません(design では `:191`・`:541` にしか出てきません)。
- 決めていただきたいのは次のどちらかです。
  - (i) G3 の形を 0.16.0 のつなぎとして認める。第 60 条で `"<gear>:<道>"` を指す `DurableObject` を除外し、gear の側から DO を export する口は 0.17.0 に回す
  - (ii) gear の側で DO を宣言する口(例:`[yumemi.targets.workers]` に class と method を書く)を水無瀬さんに設計してもらい、G3 か I1 で入れる

## P0

ありません。データの形・外の契約・競合に、不可逆な変更はありません。宣言しない app の生成物は基点と 1 字も変わりません(下の検証)。

## P1(サマリに残してください)

1. **Workers の module の中でも `this.env = env` で止まります。**`env_whole` の判定で第 56 条になります。
   - musearch の DO の constructor はどれもこの形です:`api/src/heaven_egress_do.mjs:18`(G3 が例に挙げる DO そのもの)と `poc/app/framework/src/framework/do_adapter.mjs:47`・`:219`。
   - U-G の移行では必ず当たります。heaven の DO は `this.env` を使っていないので、行を消せば通ります。
   - 真壁の判断 4(`env_note` の `True, _` の枝を `Error(Nil)` にすれば通す)をどちらにするか、鷹野さんの判断が要ります。
2. **第 93 条の辿りは、解けない相対の import を黙って落とします。**
   - `./w.mjs?v=1`・`./w.mjs#a`・`./w`・`./nothere.mjs` は、どれも 0 行で通りました。
   - node は `./w.mjs?v=1` を `w.mjs` として読み込みます。つまり Lambda の module から Workers の module に届きます。
   - design の「見分けられない import は止める(fail-closed)」に合わせるなら、gear の中の file に解けない相対の import は、第 56 条の `?` で止めるのが筋です。
3. **env の網の外に、ほかの形も残っています。**
   - 拾わない形:`const { env: e } = this`・`const { env: { KEK } } = this`・`({ env: { KEK } }) =>`・`(x.env)`・`c ? x.env : …`・`x['env']`・`return x.env`・`{ ...x.env }`・`Object.assign(o, x.env)`・`for (k in x.env)`・`process['env']`
   - results が挙げている「拾わない形」は `f(x.env)` と `=> x.env` だけです。
   - design は字の網なので迂回は止めない、という立場です。ただし `{ env: e } = this` は、裁定の「分割代入」に入るとも読めます。
4. **`lambda.deploy_hash` は gear の file を含みません**(`emit/lambda.gleam:12`)。path の gear は中身を替えても印が変わらないので、F4 の網に穴が残ります。真壁の申し送りと同じ見立てです。
5. **app の ★(`src/*.mjs`)が `../../<gear>/<Workers の module>.mjs` を直に import しても、何も出ません。**C4b の ★ の警告は Workers の部品の字を見るだけで、gear の module への import は辿りません。

## P2(直していません)

1. **第 92 条は、`.gleam` の module の FFI を指し先ごとの module として見ていません**(`gear.gleam:340-346`)。
   - 持ち主の判定を `package.modules` の道だけで行っていて、判断 2 で決めた範囲(`module_ranges`)が第 92 条に追従していません。
   - 当てた結果:Workers の module `egress_do.gleam` の FFI `egress_do_ffi.mjs` は、`cloudflare:workers` の import、`x.env.EGRESS.get`、DO の class を持っています。`Hook(name: "list_args", module: "heaven:egress_do_ffi")` と書くと、gear の条の行は **0 行** でした。
   - そのまま `src/gen/cron_runtime.mjs` が `import { listArgs } from '../../heaven/egress_do_ffi.mjs'` を出し、`shell.lambda.mjs` は `./cron_runtime.mjs` を import します。
   - 比べると、`heaven:egress_do` を指せば第 92 条で止まります。逆向きの形(`DurableObject` → Lambda の module の FFI)も同じ穴です。
   - 直し方は、持ち主の判定を `owners(module_ranges(…), path.mjs)` に替えることです。**I1 の前に直すのを勧めます。**
2. 範囲が両方に入る file への import の文言が「Workers・Lambda の module の w.mjs を import」「Lambda の殻に Workers・Lambda の部品が入る」になります(`gear.gleam:1117` 付近)。
3. `x. env.A`(`.` の後に空白)は、`x.env.A` と `env.A` の 2 行で出ます。
4. 入口の前段から `.gleam` で書いた gear の module を指すと、第 92 条は通りますが、第 75 条が「file が無い」(exit 3)で止まります。file が無いときは、第 92 条と第 75 条の両方が exit 3 を出し、同じことを 2 行で言います。

## 依頼の各項への答え

- **Lambda の殻に Workers の部品が入る道:**
  - import の辿りでは、次の形がどれも第 93 条で止まりました:Lambda → Workers、共有の file → 指し先ごとの module、`import('./w.mjs')`、`../g/w.mjs`、`l.gleam` の `@external` → `w.mjs`、2 つの module が同じ FFI を持つ形、FFI → FFI。
  - 残っている道は P2-1(FFI を app から指す形)と P1-2(解けない相対の道)です。
- **env の読み:**
  - 契約だけの file では、分割代入・別名・素の `env.<名>`・`<式>.env.<名>` が「x.secret・x.vars で読む」で止まります。
  - 許す file では、`<式>.env.<名>` と素の `env.<名>` が通り、丸ごと入れる形と `process.env` が止まります。
  - 線の残りは P1-1 と P1-3 です。
- **gear の外を指せないこと:**
  - `heaven:../x` は第 92 条で exit 4、`nothere:x` は第 53 条で止まります。`<gear>` の名は lock の gear の名と照らしています。
  - `[yumemi.targets.*] module` の道は、従来どおり第 55 条の `valid_module` が見ています。
- **宣言しない app:** 差 0(下の検証)。
- **第 92・93 条:** 番号は src の中で重なっていません。gear.gleam の頭の表にも載っています。

## 走らせた検証

- `gleam build --target javascript` の後、`node build/parent/run-module.mjs <module>` で次を回し、全部通りました。
  - `yumemi_016_g3_test` 20 passed
  - `yumemi_016_g1_test` 22 passed
  - `yumemi_016_g2_test` 31 passed
  - `yumemi_016_b7_test` 8 passed
  - `yumemi_016_c4b_test` 11 passed
  - `yumemi_016_c8_test` 8 passed
  - `yumemi_live_test` 4 passed
- **golden の取り直し:**
  - 基点を `git archive 4d3a357` で scratchpad に展開して build しました。その build に G3 の関数(`shell_modules`・`gear_shells`)が無いことも確かめています。
  - 基点の build と今の build で `gen/fixtures` の 38 個を dump して比べた結果は `same 1296 diff 0` で、真壁の `base.json` とも一致しました。
- **生成の当て:** fixture の lambda_target に gear `heaven` を足して 3 通り当てました。結果は上の P2-1 のとおりです。生成した `shell.lambda.mjs` が `./cron_runtime.mjs` を import することも確かめました。
- **gear check の当て:** 10 通り当てました。結果は上の P1-1・P1-2・P2-2 と、依頼への答えの辿りの節のとおりです。
- **走査の当て:** `scan_js` に 31 通りの形を当てました。結果は上の P1-3・P2-3 です。
- **真壁の「確かめていないこと」の 1 つ目を確かめました:**
  - scratch の package に `@external(javascript, "../../../heaven/read.mjs", …)` を置いて build すると、gleam は道を変えずにそのまま出しました(`import { heavenRead as read } from "../../../heaven/read.mjs"`)。
  - 実際に読み込んで走らせることは、まだしていません。
- **release との合わせ:** `git merge-tree release/0.16.0(0a195cb) 20c846a` はぶつかりませんでした。両方が触っている file は `back.gleam` と `reader/server.gleam` で、B12b は `Server(` を組んでいません。

以上、鷹野さんへ返します。

エスカレーション
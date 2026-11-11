# results yumemi-016-r0 ── codec と認可が型の名を `constructor.name` で読まない

便: yumemi-016-r0(branch `impl/016-r0`、基点 `257d8d6`)。真壁[IM]、2026-11-12 04:34〜05:10 JST。

## 充足

| 項 | 状態 | 証拠 |
|---|---|---|
| 1. `constructor.name` に頼る見分けを全部替える | 済 | 下の「拾った所」。front を除く `src/yumemi` を `rg "constructor\.name|constructor\?\.name"` で引くと、当たるのは注記の 3 行(codec.mjs・contracts.mjs・emit/back.gleam)だけ |
| 2. 表に無い class は名の分かる字で投げる | 済 | `typeName` が `code: 'unnamed_type'`、字に class の名と欄の名(例 `a value of class 'Mystery' (fields: slug)`)。null も同じ形で投げる(以前は `Cannot read properties of null`) |
| 3. fixture を `--bundle --minify`(`--keep-names` 無し)で束ねる test | 済 | `test/yumemi_016_r0_check.mjs` 15 件 ok。基点の runtime では束の 4 件が NG(下) |
| 4. 指し先を宣言しないアプリの生成物の差 | 済 | 新しい file 1 つ + 既存の file に 1 行。下の「生成物の差」 |
| 5. root の `gleam test` | 済 | `573 passed, no failures`(2 回目)。1 回目は Hex の rate limit で 5 件落ち、やり直して通した(下) |

## 拾った `constructor.name` の所

| 所 | 読んでいたもの | 直し |
|---|---|---|
| `src/yumemi/server/codec.mjs:15` `tag` | 全部の `c.tag(...)`(http.mjs の 20 か所余り:System の Service の除外・effect・admit・subject・ReadOnly・ApiKey・要件・句の相と owner、失敗の code)、runtime.mjs の `tag` の穴と verb の遷移、`encode` の構成子だけの値 | 名の表で引く `typeName` に |
| `src/yumemi/server/contracts.mjs:6` `validateWho` | 句の Who(`gen/allow/<entity>` の `System`) | `typeName(c.who)==='system'` に |
| `src/yumemi/server/cron.mjs:21,36` `eachDue`・`hooked` | 結果の `Accepted`・`Done` | `yumemi/step` の class への `instanceof` に(結果は必ず framework の step の値なので表を使わない) |
| 生成器が書く `src/gen/*.mjs` | 無し。`runtime.mjs` の `phase(module, raw)` は module の namespace を export の名で引くので束ねても変わらない | 変えない |
| `src/yumemi/front/**` | `this.constructor.yumemiSpec`(静的な欄、名でない)のみ | 対象外 |

## 採った形と理由

推しの形(生成器が `new Map([[System,'system'], …])` を書く)でなく、**生成器が module の namespace を並べ、runtime が namespace の export の名から表を作る**形にした。

- 表の名は ES module の namespace の欄の名(= export の名)。束ね手は namespace が外へ出る所で export の名を保つ(仕様の上の名で、`--minify` でも変わらない)。Gleam の JS は構成子の class を構成子と同じ名で export する(Gleam 1.19 で確かめた。`Object`・`Map` の構成子も `export class Object` のまま)
- 構成子を 1 つずつ並べる形は、生成器が framework と app の全部の型の全部の構成子を知っていなければならず、漏れが出やすい。namespace なら module 単位で漏れない。名は `typeName` が `^[A-Z][A-Za-z0-9]*\$?$` の export のうち class(`prototype` を持つ関数)だけを取る ── Gleam 1.19 が足す `Who$System`・`Who$isSystem` などは `$` を含むので外れる
- **framework の module**(`gleam.mjs`・`option`・`yumemi/{blob,connector,effect,entry,er,front/color,io,page,party,query,require,secret,server,spec,step,time,vector,verb,verbs}`)は `codec.mjs` が自分で import する。どれも Gleam の module で、外の FFI は `*_ffi.mjs` の小さな関数だけ。`gate`・`front` は面の物なので入れない
- **app の module** は生成物 `src/gen/names.mjs` が import して `named(...)` で足す。並べるのは構成子を持つ型を宣言する module だけ:
  - Entity・Service・collection・`entry` から import で届く app の module(届かない module は入れない ── `cloudflare:workers` を読む ★ を Lambda の束に引き込まないため)
  - この回に書く `src/gen/**/*.gleam`(`allow`・`face`・`phase`・`subject`・`draft`・`root`・`query`・`types` ほか)。**`src/gen/entry/` は除く**:`http_runtime.mjs` を経て registry へ戻る循環になる
- `names.mjs` を import するのは `registry.mjs`(1 行)。`gen/codec.mjs` から import しない ── Service → `gen/reads` → `gen/runtime.mjs` → `gen/codec.mjs` の道があるので、codec から Service を import すると循環し、`gen/runtime.mjs` の上段の `c.decode*` の読みの順が変わる。registry は Service を既に import する最上段なので、ここで足しても新しい循環は無い
- 表は**最初に引く時に**作る(`named` は namespace を積むだけ)。循環の途中で namespace の欄が未だ無くても、積む時は読まない

**振る舞いの変わる所**:`encode` は欄の無い値を `tag` に回すので、表に無い class の値と欄の無い素の object(`{}`)は、以前の `'object'` などでなく `unnamed_type` で投げる。root の test では当たらなかった。

## 生成物の差

`gen/fixtures/` の 29 個を基点(`257d8d6` を `git archive` で `build/r0-base` に書き出して compile)とこの便の生成器で写しに生成し、`diff -rq`(`build`・`node_modules`・`*.toml` は除く)で比べた。終了コードは 29 個とも基点と同じ。

| fixture | 差 |
|---|---|
| article | 新しい file `src/gen/names.mjs`(40 行)・`src/gen/registry.mjs` の 3 行目に `import './names.mjs';` の 1 行の足し |
| cms | 同じ(`names.mjs` 40 行・registry に 1 行) |
| notes | 同じ(`names.mjs` 25 行・registry に 1 行) |
| 他の 26 個(composite_root_route・docs・entry_prefix_validation・faces_empty_entries・faces_missing_entry・faces_unknown・flag・flag_advance_all・flag_no_key・flag_parent・flag_phase_collision・front_overlay_negative・ordered_create・ordered_create_negative・relation・relation_option_order・relation_text_order・root_warning・route_ambiguous・route_external・route_methods・route_nested・route_suffix・sql_unsupported・value_prop_column・verb_features) | 無し(back を宣言しないか、停止して back を書かない) |

面の生成物には差が無い。commit した fixture の `article`・`cms`・`notes` に `names.mjs` と registry の 1 行を写した(`yumemi_failure_unchanged_check` が commit した fixture と再生成を file ごとに比べるため)。commit してあった registry は基点の生成と同じ字だったので、足したのはこの 1 行だけ。

## test

- `test/yumemi_016_r0_test.gleam`(3 本)→ `test/yumemi_016_r0_check.mjs`(15 件)
  - notes の fixture の写しに System だけの Service `note_sweep`(path 無し、面無し)を足して生成し、back を Gleam の package として build し、`gen/entry/http.mjs` の `dispatch` を esbuild の JS API で `bundle: true, minify: true, keepNames: false` で束ねる。束に `class System`・`class AnyPhase` などの字と `__name(` が無いことを確かめる(名が消えていること)
  - 束を node で読み、偽の DB で `GET /api/notes/<id>` が 200(行の title)、知らない path が 404(System の行の除外が効かないと path が null の行で `split` が落ちて 503)、無い行の読みが 404、`request.unavailable` の log が無い
  - `typeName`:framework の class は足さずに引ける・表に無い class は名と欄を字に入れて `unnamed_type` で投げる・null も同じ・`named` で足した class は export の名の snake・`validateWho` は class 自身の名でなく表の名で System を見分ける
- **直す前の runtime で落ちることの確かめ**:`build/r0-base`(基点)に同じ check を置いて走らせ、束の 4 件が NG(`{"status":503,"body":"{\"code\":\"unavailable\"}"}`、log は `"name":"TypeError"`)、`typeName` の 1 件が NG(export が無い)。生成・build・束の名の消えは ok で、test が縛っているのは runtime の直しだと分かる。出力は `build/r0-base-check.txt`
- article・cms でなく notes にした理由:article と cms は `gen/codec.mjs` で entity の `import * as tag` と codec の `export const {…tag…}` が重なり、back を node で読めない(`Identifier 'tag' has already been declared`、基点から)。notes は既存の runtime の test(idem・0122)と同じ題材

**root の `gleam test`**:

- 1 回目(`build/test1.txt`):`568 passed, 5 failures`。5 件とも Hex API の rate limit(`yumemi_016_y0_test.path_dependency_faces_generate_test`・`yumemi_block_door_test.generated_shell_serves_fixed_fragments_test`・`yumemi_failure_test.generated_failure_page_serves_test`・`yumemi_failure_test.regenerated_fixtures_without_a_failure_page_match_test`・`yumemi_mcp_test.http_and_mcp_answer_the_same_test`、どれも `Resolving versions error: Hex API failure … The rate limit for the Hex API has been exceeded`)
- 間を置いて block_door・mcp の check を node で走らせ直し、`ok=18 NG=0`・`ok=73 NG=0`
- fixture に `names.mjs` を写して 2 回目(`build/test2.txt`):`573 passed, no failures`

## README に足す文の案

> **Bundling.** The runtime tells the generated values apart by the export names of their modules, not by class names, so the back bundles with any bundler setting — `esbuild --bundle --minify` without `--keep-names` included. The generator writes `src/gen/names.mjs` (the app modules that declare constructors, imported by `src/gen/registry.mjs`). A value of a class that is in none of those modules fails with `unnamed_type` and the class name in the message; regenerate the app if you see it.

## 確かめていないこと

- musearch の api の束(PoC P1 の現物)を、この runtime で `--keep-names` 無しに束ねて通すこと。yumemi の fixture(notes)だけで見た
- ★ の hook(`hooks.mjs` ほか手書きの JS)だけが作る、Entity・Service・`entry` から import で届かない app の module の型の値。表に無いので `unnamed_type` で投げる(黙って別の名にはならない)。musearch で当たる所があるかは見ていない
- `--minify` の束での書きの Service・queue・cron・MCP の道(読みと振り分けだけを束で通した。書きの runtime は束ねない既存の test が見ている)
- Workers(wrangler)の束での振る舞い(名を保つ既定なので以前と同じはず、走らせていない)
- 柏木のゲート 2(この便では起こしていない)

## ゲート 2(柏木 Opus 5.5 xhigh、2026-11-12)

P0 無し。P1 5 件は `briefs/gate2-yumemi-016-r0.md`。esbuild と Rollup の minify 束の両方で、System の振り分けが通ることを柏木が確かめた。

- P1-1(`registry.mjs` の名を使わない `import './names.mjs'` が `sideEffects: false` の束で落ちる)は C4a で、`names.mjs` が module の一覧を export し registry がそれを使う形に直す(鷹野[PDM])
- P1-2(`unnamed_type` の message を log に出す)は B15b で、P1-3(framework の module の一覧の揃いの test)・P1-5(cron の `eachDue`・`hooked` を走らせる test)は B3 で
- C2 との merge は `cron.mjs` の import の 2 行だけがぶつかる。C2 の `target/env.mjs` を採り、R0 の `step.mjs` の import を残す

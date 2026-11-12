# results yumemi-016-c8 ── 面を Lambda の関数に入れる(host → 面、同じ process の `APP`、静的な file、`FaceEntry`)

真壁[IM](claude-opus-5-5)、2026-11-13。branch `impl/016-c8`、基点 `1f3d9d1`(BRIEF `1c9f6dc`)。

## 鷹野さんに見てほしい判断 1 つ ── `FaceEntry` の `module` の起点を面の `src/` から面の dir に替えた

- D0 の doc(`server.gleam`)と C2 の第 58 条は「`module` は面の `src/` からの道」で、`<面>/src/<module>.mjs` か `.gleam` を探していた
- この形だと ★ の JS の入口を置けない
  - 面の `src/` の `.mjs` は第 5 条が止める(`src/escapes/` と `src/gen/` の外)
  - `src/escapes/` に置くと第 6 条が止める(`mount` を export していない)。article の写しで実際に生成して確かめた
  - `.gleam` は gleam の build に写るが、`default` の `fetch` を export できず、生成の shell を包む FFI の `.mjs` も第 5 条に当たる
- BRIEF の障害が名指す musearch の ★ は `www/worker/entry.mjs`(面の dir の直下、`src/` の外)。design.v0 の例 `FaceEntry(face: "www", module: "worker/entry")` も、面の dir からの道で読めばこの file になる
- そこで起点を面の dir にした:`module` は面の dir からの道(拡張子無し)で、`<面の dir>/<module>.mjs` を探す。`.gleam` は数えない
- 変えた所
  - `targets.gleam` の第 58 条の探し方と文言
  - `server.gleam` の `FaceEntry` の doc(BRIEF が許す `FaceEntry` の所だけ)
  - `test/yumemi_016_c2_test.gleam` の第 58 条の期待 3 か所
- 戻すなら `targets.gleam` の 1 か所と `emit/lambda.gleam` の `face_build_path` の 1 か所

## どこまで

| # | 項 | 充足 | 証拠 |
|---|---|---|---|
| 1 | Lambda の殻に app と全部の面を入れ、host と path で振り分ける | 済 | `target/faces.mjs`、`emit/lambda.gleam` の `with_faces`。check 5 件(app・面・admin・知らない host・403) |
| 2 | 面の env に `APP: {fetch: request => app.fetch(request, t)}` を差し、同じ process で呼ぶ。面の生成物は変えない | 済 | check 3 件(順・網へ出ない・env の形・waitUntil)。`face_outputs_do_not_change_test`(面の生成物が宣言の有無で 1 字も同じ) |
| 3 | 静的な file:面の `priv/static` を関数の束に入れ、生成器の表(path → content-type と hash)で引いて返す | 済 | check 7 件。`targets.json` の `statics` |
| 4 | `FaceEntry(face:, module:)` と第 58 条(面が入口に無い exit 4、file が無い exit 3) | 済(起点は上の判断) | `face_entry_names_the_star_module_test`・`clause_58_test`、check の ★ の包み 1 件 |
| 5 | 条を足すなら第 84・85 条 | 足していない | 第 58 条の探し方を替えただけ |
| 6 | test | 済 | 下の「test」 |

### 振り分け(`src/yumemi/server/target/faces.mjs`、新)

- 入口ごとに `<NAME>_HOST`(`t.vars`)を宣言の順で比べ、先に当たった入口を取る。app の `http.mjs` の host の照合と同じ規則
- `media.path` と、当たった入口の `<prefix>` で始まる path は app へ
- それ以外は、その入口の面へ
- 当たる入口が無い host と、面を持たない入口は app へ。知らない host は app が今までどおり 404 を返す
- origin の秘密の照合(C4b)は振り分けより前のまま。合わない要求は面にも app にも届かない
- 面の入口の呼び:`(module.default ?? module).fetch(request, env, ctx)`
  - `env` は `x.env` と同じ字だけの写しに `APP` を差したもの
  - `ctx.waitUntil` は `t.after` に写す

### 静的な file

- 面へ渡す前に、GET と HEAD だけ表を引く。Workers の assets が worker より先に配るのと同じ順
- 表にある道だけを、関数の束の `<root>/static/<面>/<道>` から読んで返す
  - `root` は env `LAMBDA_TASK_ROOT`、無ければ cwd。表に無い道は読まないので、道を辿って外へ出る形は無い
- 返す header:content-type は表の値。ETag は表の hash。cache-control は `public, max-age=0, must-revalidate`
- `If-None-Match` が合えば 304。HEAD は本文無しで content-length を付ける
- 表の hash は生成の時に引く
  - ★ の file は byte の sha256 の頭 12 桁
  - 生成の file(`_yumemi/style.css`)は字の hash
  - `_yumemi/client.mjs` は gen の `bundle_front` が生成の後に esbuild で書き替えるので、表の hash は `null`。殻は読んだ byte の sha256 を ETag にする
- 表にあって束に無い file は、値を含まない log の 1 行(`static.missing`)にして面へ渡す
- 根の `_headers`・`_redirects`・`.assetsignore` は表に入れない。Workers の assets の設定 file で、配らないため

### 束の形(design.v0 が C8 の最初に決めるとした所)

- 殻(`<app>/build/dev/javascript/<app>/gen/shell.lambda.mjs`)から、面の入口を相対の道で import する
  - 既定:面の build の生成の shell `../../../../../<面の dir>/build/dev/javascript/<面の package>/gen/shell.mjs`
  - `FaceEntry` を宣言した面:★ の `../../../../../<面の dir>/<module>.mjs`。gleam の build に写らない file なので、面の dir を直に指す
- 面ごとに `gleam build` してから殻を束ねれば、面の依存は面の build から引かれる。app の build に面を写し込む手順は要らない
- `targets.json` に足した欄
  - `faces`:面ごとの `face`・`dir`・`module`(app の dir からの道)
  - `statics`:面ごとの `from`(`<面の dir>/priv/static`)・`to`(`static/<面>`)・`files`(数)
- CloudFront:面を持つ app は `paths` の最後に `*` → lambda(既定の behavior)を足す。注にも 1 行

## 使った条の番号

- 第 58 条(既存):`FaceEntry` の探し方を面の dir からの `.mjs` に替えた。exit 4・exit 3 の別は変えていない
- 新しい条は無い(第 84・85 条は使っていない)
- `reader/server.gleam` の `pending_notes` から「targets の FaceEntry」(C8、exit 1)の行を外した

## 生成物の差の一覧

- 宣言しない fixture:差は 0
  - 全 fixture(`gen/fixtures` の 38 個、file の字と notes で 1296 件)を基点 `1f3d9d1` の生成器(`git archive` を scratchpad で build)と今の生成器で生成し、突き合わせた。入力の fixture はどちらも基点の写し
  - 結果は `same 1291 diff 5`(`build/c8-golden-diff.txt`)。手順は `build/c8-golden/dump.mjs`・`cmp.mjs`(b14 と同じ中身)
  - 差の 5 件は全部 `Lambda` を宣言した fixture(blobs・challenge・lambda_target・quota・seals)の `src/gen/targets.json` で、どれも `"faces": [],` の 1 行が足されただけ。面を持たないので、殻(`shell.lambda.mjs`)と `input` の hash は変わらない
- committed の fixture:上の 5 つの `targets.json` を `gleam run -m yumemi/gen -- gen/fixtures/<名> <scratch>` で生成し直し、fixture に在る file のうち差のあるものだけを写した。差のある file はこの 5 つだけだった
- 面を持ち `Lambda` を宣言した app(article の写しに `[Workers, Lambda(faces: [])]`)の生成物
  - `src/gen/shell.lambda.mjs`:頭に面ごとの `import * as face_<面> from '…'`。`const faces={routes:[{host:'PUBLIC_HOST',prefix:'/api',face:'public'},…],media:'/media',modules:{…}}` と `const statics={'public':[['/fixture.css','text/css; charset=utf-8','6cc780eb0d64'],…]}`。最後の行は `export const handler=lambda(app,{build,crons,secrets,count,faces,statics});`
  - `src/gen/targets.json`:`faces`・`statics` の行、`paths` の最後の `*`、注の 1 行
  - 面の生成物(`public/`・`admin/` の下):変わらない(`env.APP.fetch` のまま)

## 触った file

- 新:`src/yumemi/server/target/faces.mjs`
- 変更
  - `src/yumemi/server/target/lambda.mjs`:`faces`・`statics`・`root` の option、`respond` から振り分けへ。Target の `app` は null のまま(C4a の test が固めている。面 → app は面の env の `APP` に差す)
  - `src/yumemi/gen/emit/lambda.gleam`:`Face` 型、`static_files`、`with_faces`、`content_type`、`targets.json` の欄
  - `src/yumemi/gen/emit/lambda_ffi.mjs`:`static_files`
  - `src/yumemi/gen.gleam`:`lambda_faces`(`Lambda` を宣言した app だけ面の `priv/static` を読む)
  - `src/yumemi/gen/targets.gleam`:第 58 条の探し方
  - `src/yumemi/server.gleam`:`FaceEntry` の doc だけ
  - `src/yumemi/gen/reader/server.gleam`:`pending_notes` の FaceEntry の行だけ
- 列 H(`http.mjs`・`live.mjs`)、列 R(`runtime.mjs`・`emit/runtime.gleam`・`emit/codec.gleam`・`emit/verb.gleam`)、`back.gleam` は触っていない
  - 殻の字は `back.lambda_shell` が書いた後に `emit/lambda.gleam` が面の分を差し込む(`const observe=` の前に import、最後の handler の行を置き換え)
  - B12b と並ぶ `back.gleam` を避けるためにこの形にした。どちらかの字が変われば `let assert` で落ちる

## test

`gleam build --target javascript` の後に `node build/parent/run-module.mjs <module>` で回した。出力は `build/c8-<module>.txt`。

| module | 結果 | 中身 |
|---|---|---|
| `yumemi_016_c8_test`(新) | 8 passed, 0 failures | 殻の面の import と表、`targets.json`、FaceEntry、第 58 条、面の生成物が変わらない、面の無い app の殻、content-type、子の check(17 件 ok) |
| `yumemi_016_c2_test` | 11 passed, 0 failures | 第 58 条の期待を面の dir からの道に替えた |
| `yumemi_016_d0_test` | 7 passed, 0 failures | 待ちの行を 2 → 1(FaceEntry を外した) |
| `yumemi_016_c4b_test` | 11 passed, 0 failures | 殻の runtime の check 20 件・生成の殻の check 15 件を含む。`regenerated_fixture_matches_test` は生成し直した後に通る |
| `yumemi_016_c4a_test` | 1 passed, 0 failures | `lambda.mjs` を触ったので |
| `yumemi_016_c9_test`・`yumemi_016_b5_test` | 6・6 passed | `targets.json` を読む test |
| `yumemi_016_b6_test`・`b8`・`b11a`・`b11b`・`b12a` | 13・15・14・10・15 passed | 生成し直した fixture(quota・challenge・blobs・seals)を読む test |

子の check `test/yumemi_016_c8_check.mjs` の 17 件:

- 振り分け 5 件:prefix と media は app、prefix の外は面、admin の host、知らない host は app、秘密が合わなければ 403
- 静的な file 7 件:content-type・ETag・cache-control、304、HEAD、hash の無い行、GET 以外と面ごとの表、束に無い file、`targets.json` の `statics`
- 面 → app 3 件:順は `face:start → app → face:end`、網へ出ない、Lambda の Target、面の env の形、`waitUntil` が handler の返りの前に済む
- FaceEntry 1 件:★ が生成の shell を包む
- 生成 1 件
- 合否は呼びの順と回数と状態で縛り、時刻の待ちには掛けていない。`waitUntil` の仕事は `setImmediate` を 50 回回してから印を付け、handler が返った時点で印があるかを見る

## README に足す文の案

> **面も Lambda の 1 つの関数で答える(0.16.0)。**`Lambda` を宣言した app の殻 `src/gen/shell.lambda.mjs` は、app と全部の面を 1 つの関数に入れる。要求は host と path で振り分ける。`<prefix>` と `media.path` で始まる path は app、それ以外は host の入口の面へ行く。面が `env.APP.fetch` で app を呼ぶと、同じ process の中の関数の呼び出しになる(同時実行の枠を 2 つ食わない)。
>
> **束ね方:**面ごとに面の dir で `gleam build` し、app の dir で `gleam build` してから、`build/dev/javascript/<app>/gen/shell.lambda.mjs` を esbuild で束ねる(`--keep-names`)。殻は面の build を相対の道で import する。面の `priv/static` は `targets.json` の `statics` の `from` から関数の束の `to`(`static/<面>`)へ写す。殻はそこから、生成器が書いた表にある道だけを返す。
>
> **面の入口を ★ にする:**`server.Lambda(faces: [server.FaceEntry(face: "www", module: "worker/entry")])` と書くと、面 `www` の入口は `www/worker/entry.mjs` になる。`module` は面の dir からの道(拡張子無し)で、`src/` の外に置く。module は Workers の main と同じく、`default` の `fetch(request, env, ctx)` を export する。面が入口に無ければ exit 4、file が無ければ exit 3(第 58 条)。
>
> **Workers との違い:**面の env は Lambda の env の字だけで、binding(`SVELTE` ほか)は無い。静的な file の html の扱い(`/about` → `about.html` ほか)と `_headers`・`_redirects` は Lambda には無く、表の道がそのまま一致したときだけ返す。

## 確かめたこと

- 触った module と、生成し直した fixture を読む module の test(上の表)。全部 0 failures
- golden:`same 1291 diff 5`。差は Lambda を宣言した 5 fixture の `targets.json` の `"faces": [],` の 1 行だけ(`build/c8-golden-diff.txt` に足された行を書き出した)
- article の写しで `src/escapes/edge.mjs` に ★ を置くと第 6 条で止まること(起点を替えた理由)

## 確かめていないこと

- 実機の Lambda と CloudFront:殻の束を esbuild で束ねて動くか、`LAMBDA_TASK_ROOT` の下の `static/<面>` の読み、面と app の 2 つの yumemi の写しが 1 つの束に入って壊れないか(`--keep-names` の下で codec の `constructor.name` は同じ名のまま、のはず)。面の入口は偽の module で見た。本物の面の build を import して頁を描くのは I1 の通しの仕事
- 振り分けと wrangler の `routes` の突き合わせ(I1)
  - 例:`attached` の path のうち prefix の外にあるもの(article の `/fixture/browser`)は、Lambda では面へ行く。Workers の routes でどちらに行くかは見ていない
  - 面の門が読む session の口(`/fixture/session`)は面から `env.APP` で呼ぶので、この割りに依らず app に届く
- 入口の宣言の `hosts` が空の入口:生成器の model は `hosts` を持たないため、表には全部の入口の `<NAME>_HOST` を載せた。`http.mjs` は Host の variant を持たない入口を照合しない。`<NAME>_HOST` を置かなければ当たらないので、振る舞いは同じ(推測)
- 面の env の名(`PUBLIC_<入口>_ORIGIN`・`PUBLIC_IDP_ORIGIN`・`YUMEMI_DEV`)は `targets.json` の `env` の表に載せていない。deploy の台本はこれらを Lambda の env に置く必要がある。どの名を読むかは面の頁の宣言で決まるため、表に足すのは I1 か後の便
- 静的な file の表の hash は生成の時のもの。`priv/static` を生成の後に手で替えて生成し直さないと、ETag が古いまま 304 を返す。`client.mjs` だけは byte から引く
- musearch の `www/worker/entry.mjs` を実際に `FaceEntry` で生成したことはない。中の `import shell from "../build/dev/javascript/musearch_www/gen/shell.mjs"` の形は、check の ★ と同じ形
- `gleam test` の全体は流していない(BRIEF の検収の形どおり)

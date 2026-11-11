柏木:yumemi-016-r0 のゲート 2 の所見です。結論は P0 無し、P1 が 5 件、P2 は無し(commit もしていません)。見た範囲は `git diff 2227f17..86ce0f2`(14 ファイル)で、作業木は clean、HEAD は `86ce0f2` のままです。

## P0
無し。DB の形、外へ見える契約、後の便に作り直しを強いる構造のどれにも触れていません。`names.mjs` と `named()` は同じ版の生成器と runtime の間の取り決めなので、作り直せば替えられます。

## 依頼の 5 点

**1. 束ね方に依らないか、表に無い class での落ち方**
- **esbuild:** `--minify`、`--keep-names` 無しの束(`build/r0-fx/bundle.mjs`)で、class の名は消えて namespace の欄の名だけが残っています(`System:()=>Lo`、`AnyPhase:()=>os` など)。
- **Rollup:** 同じ入口を Rollup 4.59.0 で束ね、esbuild の transform で minify(keepNames 無し)して偽の要求を通しました。
  - 束ねたまま:読み 200、知らない path 404、無い行 404、`request.unavailable` の log 0 件
  - minify 後:同じく 200 / 404 / 404 / log 0 件
- **wrangler:** 既定で名を保つので、表の引き方はどちらでも同じ結果になります。走らせてはいません。
- **webpack:** namespace を値として渡すので export の名は縮められないはずですが、未確認です。
- **表に無い class:** `unnamed_type` で投げ、黙って null にはなりません。ただし弱い所があり、P1-1 と P1-2 に書きました。

**2. 拾い漏れ**
- この branch の `src/yumemi/**` と emitter に残る `constructor.name` は注記の 3 行だけです。
- `toString` はどれも 16 進への変換、`.name` は record の欄か Error の name でした。
- 生成物の型の見分けは `instanceof <ns>.<Variant>` と namespace の欄の名で引いていて、名には頼っていません。
- 並んで走る 7 本の branch にある `constructor.name` は、基点の 4 か所(この便が直した所)だけで、新しく足されたものはありません。
- `tag` を呼ぶ所は全部たどりました。どれも codec の framework の一覧か `names.mjs` に入っている module の class に当たります。

**3. 0.15.0 と同じ振る舞いか**
- **`validateWho`:** 見分けは同じです(`'System'` の比べが `'system'` の比べに替わっただけ)。
- **System の Service の振り分け(PoC で 503 になった道):** esbuild と Rollup のどちらの minify 束でも、知らない path が 404 になり、System の Service が外れていることを確かめました。
- **cron:** `build/dev` の `cron.mjs` を直接呼んで確かめました。
  - `eachDue`:`Done`・`Accepted`・`Fail`・同名の別 class の 4 行のうち、数えたのは 2 行(sweep も 2 回)
  - `hooked`:`Done` だけが通り、`Accepted`・`Fail`・同名の別 class は "did not complete" で投げる

  0.15.0 との違いは、step の値でない同名の class を数えなくなったことだけで、これは狙いどおりです。

**4. C2 との merge**(`git merge-tree` で試しました。作業木は変えていません)
- **r0 と `impl/016-c2`:** ぶつかるのは `src/yumemi/server/cron.mjs` の import の 2 行だけです。直し方は、C2 の `import { targetOf } from './target/env.mjs';` を採り、r0 の `import { Accepted, Done } from '../step.mjs';` を残す、です。
- **`back.gleam`:** 自動で merge され、r0 の `names_text` と C2 の `build_files`・`shell_health` が両方残ります。C2 が足す `build.mjs` は JS なので、名の表には関わりません。
- **r0 と `release/0.16.0`:** ぶつかりません。0.16.0 で足された framework の module は `kit.gleam`(CLI)だけで、runtime の型は持っていません。

**5. 生成物が増えることで壊れる既存の利用**
- **`names.mjs` は束に新しい module を入れない:** Gleam 1.19 は型だけの import にも JS の import を書きます(`note_sweep.mjs` の `gen/face`・`gen/types/note_id` で確かめました)。なので `names.mjs` が import するのは、Service・Entity・entry が既に読み込んでいる module だけです。束に `cloudflare:workers` が新しく入ることはありません。
- **codec が足した framework の 21 個の module:** FFI の import は `../gleam.mjs` だけで、Workers や Node に固有のものは引きません。生成器も `gen_ffi.mjs` → `contracts.mjs` を経てこれらを読み込みますが、root の test は通っています。
- **手書きの殻:** 確かめた範囲で壊れるものは見当たりません。例外は `sideEffects: false` の場合で、P1-1 に書きました。

## P1(後で直せる。贄川さん、サマリに残してください)
- **P1-1 `registry.mjs` の `import './names.mjs';` は名を使わない import です。**
  - app の生成物が side effect 無しと扱われると(package.json の `"sideEffects": false` など)、esbuild はこの import を落とします。
  - esbuild の plugin でその状態を写して確かめたところ、`Ignoring this import …` と警告し、束の読み込み時に `unnamed_type`(class `'ns'`、`validateWho` の Who)で落ちました。
  - 黙って壊れはしませんが、束ね方に依存しています。
  - 直し方の案:`names.mjs` が module の一覧を export し、registry がそれを使う(`named(...modules)`)形にする。
- **P1-2 落ち方の手がかりが log に残りません。**
  - `http.mjs` の `unavailableLog` は SQLSTATE の類しか message を出さないので、503 の log には `code:"unnamed_type"`、`name:"Error"` だけが残ります。
  - minify した束では class の名も縮んだ名(`'ns'`)になり、手がかりは欄の名だけです。
  - message は class の名と欄の名だけで、値は含みません。`unnamed_type` は message を出してよい側に足すのが良いと思います(列 H の便で)。
- **P1-3 codec の framework の module の一覧は手で保っています。**
  - 今は抜けがありません(front・gate・gen 以外で構成子を持つ framework の module 18 個と `front/color`)。
  - 構成子を持つ framework の module を足したときに一覧へ足し忘れても、test は気づきません。
  - `src/yumemi/*.gleam` の `pub type X {` が一覧に揃っていることを確かめる test があるとよいです。
- **P1-4 `encode` が欄の無い値で投げるようになりました。**
  - 表に無い class(`{}`・`Date`・`Map` など)は、以前は文字列(`"object"`・`"date"`)になっていましたが、今は 503 です。
  - 以前の文字列も正しい値ではなく、root の test も当たりません。真壁の results にも書いてあります。
- **P1-5 cron の `eachDue`・`hooked` を走らせる test がありません。** test にあるのは生成した字の確かめ(`yumemi_gen_wgy_test`)だけです。今回は手で確かめ、上の 3 のとおりでした。

## P2
無し。results の数字(注記 3 行、`names.mjs` の行数 40/40/25、framework の一覧)はコードと合っていました。

## 走らせたもの
- 真壁の出力を照合しました。
  - `build/r0-base-check.txt`:基点では束の 4 件と `typeName` の 1 件が NG で、束の 3 件は `503 unavailable`、log は `"name":"TypeError"`
  - `build/test2.txt`:`573 passed, no failures`
  - root の test は依頼どおり回し直していません。
- 僕が足したのは `build/kashiwagi-rollup/` の 3 本で、git の外です。
  - `run.mjs`:Rollup 4.59.0 で束ね、minify して偽の要求を通す(上の 1)
  - `side_effects.mjs`:`sideEffects: false` を写して `names.mjs` が落ちるかを見る。生成した束 `se-bundle.mjs` は読み込み時に `unnamed_type` で落ちた
  - `cron.mjs`:`eachDue` は 2 行を数えて sweep 2 回、`hooked` は `Done` だけが通る
- 未確認:wrangler・webpack で束ねたときの振る舞い、musearch の現物の束。

P0 無し

以上、贄川さんへ返します。
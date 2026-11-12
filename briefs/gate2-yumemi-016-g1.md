柏木:yumemi-016-g1 のゲート 2 です。判定は **P0 無し** です。

依頼に「read-only で見て」とあったので、P2 も直していません。作業木は `b6fb458` のままで、`git status --short` は 0 行です。P2 を僕が直して commit するなら、そう言ってください。

## P0

ありません。この便は notes に条文の行を足すだけで、生成物・データの形・外の契約(URL・応答・cookie)には触れていません。gear を使わない app の生成は構造上、基点と変わりません。

## P1(直さずサマリに残す)

1. **`caches`・`HTMLRewriter`・`WebSocketPair` を名だけで拾うので、無関係なコードでも止まります**(`gear_ffi.mjs:190`)。gear の中で `const caches = new Map()`、引数名の `caches`、`{ HTMLRewriter: 1 }` と書いただけで第 55 条が 3 行出ます。キャッシュを書く gear ではよくある名前です。C4b の ★ の警告も同じ関数を呼ぶので、警告も誤って出ます。直す案は、拾う形を `caches.default`・`caches.open(`・`new WebSocketPair`・`new HTMLRewriter` に絞ることです。
2. **Lambda の module が Workers の module を import しても止まりません。**`l.mjs` に `import * as w from "./w.mjs"` と書くと、`w.mjs` が `cloudflare:workers` と `env.KV.get(` を持っていても 0 行です。module でない file から import した場合も同じです。BRIEF の親ゴールの障害(Workers の部品が Lambda の app に黙って入る)のうち、字の検査で塞げる部分が残っています。殻へ配る G3 で、import を辿って確かめるのが自然です。
3. **gear の Gleam の依存を通すと、Workers の部品が見えません。**gear でない local の package(`cloudflare:workers` と `env.KV.get(` を持つ)を gear が Gleam の `import` で使っても 0 行でした。kit は kit 自身の lock に第 46 条を当てています(`kit.gleam:749`)が、gear には同じ検査がありません。design の判断なので、0.16.0 の publish の前に G2 の `yumemi gear check` へ入れるかを鷹野さんに決めてほしいです。
4. **第 56・57 条の網の外が残ります**(design の列挙どおりなので、design 側の判断です)。`x.env.HEAVEN_KEY` のような欄の読み、`process.env.NAME`、`Buffer` などの Node の大域はどれも拾いません。`x.env` は契約の欄ではないので、第 56 条の「契約だけを触る」にも、第 57 条の「アプリの名を知らない」にも反します。
5. **Workers の部品の一覧は design と完全に揃っていますが、design の一覧そのものに漏れがあります。**D1 の `prepare`・`batch`、R2 の `head`、KV の `getWithMetadata`、DO の `newUniqueId`、Analytics Engine の `writeDataPoint` が入っていません。水無瀬さんに一覧の見直しを頼むのがよいです。
6. **指し先ごとの module の表を 2 か所で読んでいます**(`gear_ffi.mjs` の `targetModules` と `gen_ffi.mjs` の `readPackageToml`)。読めない形は止まるので fail closed は保てています。列 F が `readPackageToml` の返りにこの表を足したら、そちらへ乗せ替えます(真壁の頼みのとおり)。
7. **module を `.gleam` で書くと、その FFI(`w_ffi.mjs`)は module として扱われず、第 56 条で止まります。**`.gleam` を module として認める意味が薄くなります。module の範囲は G3 で決めてください。
8. **Hex の gear は、`gleam.toml` を取ってくる前は第 53 条を抜けます。**kit の第 46 条にある、名が yumemi の側か許しの表かの条件を gear は付けていません。back の依存は任意の Hex なので、この判断は妥当です。`gleam run` は先に依存を取ってくるので、抜けるのは狭い窓だけです。記録だけ残します。

## P2(read-only の依頼なので直していません)

1. **`gear_ffi.mjs:172`**:`;` を書かない JS で、`export const a = 1` から後ろの `… from "x"` までを 1 つとして拾い、import の行番号が `export` の行になります。`add(match.index + match[0].length - 1, …)` とすれば直ります。
2. **`gear_ffi.mjs:186`**:`env.KV.get?.("k")` を拾いません。`.secret?.(` は拾っているので揃っていません。`\(` の前に `(?:\?\.)?` を足せば直ります。
3. **`gear.gleam:267`**:`[yumemi] targets` と `[yumemi.targets.*]` の両方を書いた gear に、「targets を消す」と「targets = ["workers"] を書く」の矛盾する 2 行が出ます。
4. **`gear.gleam:422`(第 55 条の直し方の 1 行)**:`[yumemi] targets` で指し先を書いた gear にも「[yumemi.targets.<x>] module を足す」と案内しています。そのとおりに直すと、P2-3 の「両方ある」で止まります。宣言の無い app にも「Workers を宣言している」と書いています。
5. **`gear_ffi.mjs:344` から `gear.gleam:202`**:`[yumemi.targets.*]` の表が読めないとき、置き場は `manifest.toml:`、条は第 53 条になっています。gear だと分かった後の書き方の誤りなので、`g/gleam.toml:` と第 55 条が合います。
6. **`gear_ffi.mjs:142`**:`` x.secret(`${p}_KEY`) `` の文言が `` secret(`?`) の名が字の literal `` になり、何を指しているか読めません。

## 見てほしいことへの答え

- **1. 止め漏れ:**読めない package・`[yumemi]` の型違い・lock の行の型違いは、どれも第 53 条で止まります。Hex と yumemi の `gleam.toml` が無いだけなら通す線が空けるのは、P1-8 の窓だけです。
- **2. 走査:**注釈と字を外す読みは正しく動きます。template の入れ子、`${}` の中、`"/*"` を含む字、`/\/*/` の正規表現、`import.meta` を確かめました。`)` の直後の正規表現を割り算と取り違える誤検出と、JSX の `</div>` で行の残りが消えることは、真壁が書いた近似の限りの内です。許しの表は `lock.allowed` を共有しているので kit と同じです。見分けられない import は `?` で止まります。別名の抜けを test で固定したのは BRIEF の 6 のとおりで、妥当です。
- **3. 真壁の判断 2 つ:**
  - 狭い読み:BRIEF の「`gen_ffi.mjs` は触らない」と「指し先ごとの module を読む」がぶつかる中で、fail closed にして results に列 F への頼みを残しています。妥当です(残りは P1-6)。
  - Gleam の `@external` を import と見る判断:Gleam から `cloudflare:workers` を直に import する抜け道を塞いでいます。止めすぎの心配も小さく、賛成です。
- **4. 止めすぎ:**
  - musearch の 7 dir(api・admin・auth・console・www・muse_editor・muse_link)と yumemi の root の lock で `gear_entries` を回しました。全行(各 12〜14 行)の `gleam.toml` を実際に読めて、止まる行は 0 です。取ってくる前で空振りした数字ではありません。
  - kit は面の lock、gear は app の lock を見るので、同じ package に kit と gear の文言が 2 つ出る形はありません。gear の中で 2 行出るのは P2-3 だけです。
- **5. 第 57 条:**
  - 拾う:`"A"`・`'A'`・`` `A` ``、`?.` の形、`` `${p}_KEY` ``(文言は P2-6)。
  - 拾わない:変数 `x.secret(name)`。
  - 揃っていない所:連結の `"A" + y` は止まり、`y + "A"` は通ります。字で始まるかどうかで分けています。第 57 条を厳しめに読むなら、このままで構いません。
- **6. 列の外:**`gen.gleam` の 3 行は `targets.notes` と `cms.notes` の間にあります。b15b・b3・c4a・k3 の branch はどれも `gen.gleam`・`kit.gleam`・`gen_ffi.mjs`・`kit/lock.gleam` を触っていないので、ぶつかりません。C4b が呼ぶ `gear.workers_parts` と JS の `workers_parts` は export されています。

## 走らせた検証

- `git diff --stat 6552f00..b6fb458`:5 file、+1681 行。
- scratch の node から build 済みの `gear_ffi.mjs` の `scan_js` を 27 通りの JS に当てました。抜けた・誤った結果は上の P1-1・P2-1・P2-2 です。
- scratch に手書きの app と gear を置き、`gear.check` を 8 通り当てました。
  - `caches_var`:3 行(P1-1)
  - `cross_import`:0 行(P1-2)
  - `both_forms`:矛盾する 2 行(P2-3)
  - `via_helper_pkg`:0 行(P1-3)
  - `gleam_workers_module`:第 56 条が 1 行(P1-7)
  - `process_env`:0 行(P1-4)
  - `lambda_only_default_app`:第 55 条が 1 行(P2-4 の文言)
  - `hex_gear_no_toml`:0 行(P1-8)
- test の数:`rg -c` で 22 本。`build/g1-run.txt` に `22 passed, 0 failures`、`build/test-2.txt` に `663 passed, 5 failures` とあります。この 2 つは読んだだけで、`gleam test` は依頼どおり回していません。

判定:**P0 無し**。レビュー完了です。
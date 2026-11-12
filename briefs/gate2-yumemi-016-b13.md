# ゲート 2 yumemi-016-b13(柏木 Opus)

ゲート 2(yumemi-016-b13)のレビュー完了です。**P0 無し。**P1 が 5 件、P2 が 3 件です。依頼が read-only だったので、P2 も直していません。commit は無しです。

## P0
無し。

## P1(直していません。贄川さん・鷹野さんのサマリに残してください)

1. **前からの穴(この便の diff の外)── `Internal` の Service が System の Service でないと、入口の route の照合が全部落ちます。**
   - その Service の registry の行は `path: null` で、`routesFor` の `depth` が `r.path.split` で投げます。入口の全要求が 503 になります。
   - node で `http.mjs` を直に呼んで確かめました。`THROWS Cannot read properties of null (reading 'split')` が出ます。
   - この便の `countedOnly` は、数える口の Service を `Internal` にした場合だけ、たまたま救っています。同じ行を `countedOnly` に入れると `['b','a']` が返りました。
   - 基点 323f230 から同じ穴です。今の利用者は `Internal` を使っていません(musearch の `server.gleam` に無い)。`routesFor` で `r.path` の無い行を外す 1 行で塞がります。どの便で直すかは鷹野さんが決めてください。

2. **生成器が止めるのは、route の宣言(`Route`/`RouteVia`/`Alias`)だけです(第 64 条)。**
   - 面が数える口の Service を呼ぶ書き方は止まりません。`emit/front.gleam:4474` の api の route は「面が使う Service」で絞るだけなので、呼べば生成は通り、実行時に 404 になります。生成して確かめてはいません。
   - 後から止めを足せる類で、不可逆ではありません。

3. **`Constraint` は Service を見ません(真壁の表の「条件付き」19 行)。**
   - 枠組みとしては妥当です。★ `db_error` が表より先に走るので、Service ごとの行は ★ に残せます。
   - ただし、U-B13 で表に移すときは 1 行ずつ確かめが要ります。他の Service から同じ制約が落ちたとき、503 だった応答に符号が出ます。musearch には、存在を漏らさないためにわざと 503 にしている行があります(577 の注記)。U-B13 の BRIEF に「条件付きの行は、他の Service から落ちる道と、漏らしてよいかを確かめてから移す」と書いてください。

4. **63 字を超える制約名を、第 63 条が止めません。**
   - PostgreSQL は識別子を 63 byte で切るので、`error.constraint` には切った名が来ます。宣言どおりの名とは一致しないので、黙って写らなくなります。

5. **merge で黙って当たる所(見てほしいことの 8):`test/yumemi_016_d0_test.gleam` の `should.equal(17)`。**
   - B2a・B13・C4b の 3 便が、どれも同じ行を 17 → 16 に替えています。同じ変更なので、git は衝突させずに 16 で merge します。3 便とも入った後の正しい数は 14 です。
   - root の `gleam test` で落ちるので検知はできますが、merge のときに直してください。
   - `reader/server.gleam` の待ちの行は、B13 が 1323、B2a が 1307、C4b が 1257〜1304 で、hunk は分かれています。G2 は、この便の触った file を 1 つも触っていません。`server.gleam`・`model.gleam` を触ったのは B13 だけです。

## P2(read-only の依頼なので直していません)

1. **results の 23 行の振り直しの一覧に漏れがあります。**`src/yumemi/server/http.mjs:31` の「(第 64 条)」が入っていません。注記の側は `emit/http.gleam` の 163・477・530・652 行です。

2. **第 64 条の test は、振り直しの漏れを捕まえられません。**
   - 止まることを確かめる 2 つの期待(`yumemi_016_b13_test.gleam` の 213 行あたりと 224 行あたり)の文字列に、条の番号が入っていません。
   - 止まらないことを確かめる 231・262 行の `says(lines, "第 64 条") |> should.be_false` は、振り直した後は何を確かめても通ります。B2a が先に入ると、「第 64 条」は B2a の条(key.gleam の名)になります。
   - 止まる側の 2 つの期待の文字列に「(第 64 条)」を足すのがよいと思います。第 63 条の期待には番号が入っているので、そちらは漏れても落ちます。

3. **socket の口で Origin が外れたときの log に、要求の Origin が載っていません。**HTTP の `origin.refused` には載っていて、socket の `live.refused` は reason と入口の名だけです。揃っていません。

## 見てほしいこと 1〜8 への答え

1. **宣言しない app:**
   - `spec.failures` が無ければ `own()` は undefined を返し、`failureStatus` は hook、それも無ければ 422 で、前と同じ道です。`failure` の写しの行も素通りします。
   - `ToService` を使う app は、musearch とその作業木だけです。`bench-0122`・`yumemi-016-g1` の当たりは yumemi 自身の test でした。
   - musearch の `pageview_record` には `Rootless`/`Carried` しかなく(`server.gleam:2924〜2954`)、`Route`/`Alias` はありません。もともと `routeSkip` で 404 なので、振る舞いも生成も変わりません。
   - 生成物が基点と byte で同じことは、真壁の証跡 `build/b13-compare-top.txt` で確かめました(27 app とも差 0)。

2. **制約の写し:**
   - class 23 だけを写し、応答は `{code}` だけ。status を `failureStatus` で引く判断には賛成です。logic の Fail で来ても制約の違反で来ても、同じ符号なら同じ status になります。
   - ★ `db_error` が先に走る順は、移し替えの間も正しく効きます(`http.mjs:613→616`)。
   - 実の DB の口(`driver.mjs` の neon)は、SQLSTATE の形でない失敗を先に connector の失敗(503)にするので、写しの行の前に分かれます。

3. **順序と数え:**
   - コードの順は ServiceStatus → Status → hook → 422 です(`http.mjs:274`)。
   - musearch の 250〜369 を node で数え直しました。判定の行は Service の行 74 と全体の行 1(367)、注記 42、その他 3 で 120 行。開くと 155 行、重なりを除いて 154 行です。重なりは `customer_edit/name_required` の 1 件(317 と 319、どちらも 400)、同じ (Service, 符号) で status の違う行は 0 で、results と合います。
   - `dbError` の 37 行は 571・573・577・599〜641・676〜693 を抜き取りで見て、分けは合っていました。

4. **数える口:**
   - `Internal` を止めない判断には賛成です。口を作らない宣言なので食い違いません。
   - MCP の `tools/list`(997 行)と `tools/call`(1010 行)は、どちらも `toolsOf` から `routesFor` を通るので、数える口の Service は消えます。コードを読んで確かめただけで、実際には回していません。

5. **B15b の P1:**
   - **P1-1:** 妥当です。
   - **P1-3:** `URL.origin` で揃えても、CSRF の穴は開きません。browser が付ける Origin は偽れず、`null` は断られます。Origin を log に載せるのは是としてよいと思います。JSON で escape され、200 字で切られ、秘密の値ではありません。
   - **P1-4:** 妥当です。各 package の `gleam.mjs` は `export * from "../prelude.mjs"` で同じ prelude を共有するので、`instanceof CustomType` は package をまたいで効きます。`codec.mjs` は B2a の触った file に入っていません。

6. **test の直し:**
   - b15b の `keys`・`origins` は、ok / NG を `out` に積む作りで、log の行に依っていません。黙らせても、見るべき行は隠れません。新しい 2 行は b13 の check が積極的に確かめています。
   - Node の捕まえられない例外は `console.error` を通らないので、落ちれば見えます。
   - r0 の 7 → 8、d0 の 17 → 16 も妥当です。d0 の数は P1-5 の merge のときに直します。

7. **条の振り直しで直す所:**
   - `emit/http.gleam`:163・477・530・594・604・611・616・625・632・635・652・671
   - `http.mjs:31`
   - `yumemi_016_b13_test.gleam`:2・105・115・119・124・127・130・133・185・231・262
   - results の 20〜23 行
   - 漏れても test で気づけないのは、第 64 条の分です(P2-2)。

8. P1-5 のとおりです。

## 走らせた検証
- `git diff 7b35821..fe6dfbf`(14 file)と、関係する実ファイルを読みました。作業木の `git status --short` は空のままです。
- node で `http.mjs` を直に呼び、`path:null` の行での `routesFor` を確かめました。数える口の Service でない行では `THROWS Cannot read properties of null (reading 'split')`、`countedOnly` に入れると `['b','a']` が返りました。
- node で musearch の `failureStatus` を数え直しました(75・42・3、155 → 154、重なり 1、食い違い 0)。
- 証跡ファイルを読みました。`build/b13-gleam-test-full.txt` は `723 passed, 1 failures` で、落ちたのは `yumemi_live_test.live_on_workerd_test` です。`build/b13-final-yumemi_mcp_test.txt` は `4 passed, 0 failures` でした。
- B2a・C4b・G2 の作業木で、`323f230..HEAD` の diff を突き合わせました。
- 依頼どおり、test は回し直していません。

**判定:P0 無し**

以上、贄川さんへ返します。
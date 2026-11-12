柏木:ゲート 2(yumemi-016-c8、`1f3d9d1..50c31a8`、真壁 Opus r1)のレビュー完了です。判定は **P0 無し**。直しを求める所見はありません。

作業木は read-only で見て、commit はしていません。出力は ignore された `build/kashiwagi-c8/` に置いたので、`git status` は clean のままです。

## P0
無し。見てほしいと言われた 6 点は、どれも不可逆な欠陥にはなっていません。

- **app の口が面に落ちないか:**`<prefix>`(`/_yumemi/system`・health を含む)と `media.path` は app へ行きます。prefix の外は host の入口の面です。知らない host と面を持たない入口は app へ行き、app が 404 を返します。
- **面が app の口に化けないか:**`..` と `%2e%2e` は URL の解釈で畳まれた後に振り分けに掛かります。`/%61pi/…`・`/api%2F..%2F…`・`/API/…` は app ではなく面へ行きます。
- **束の外の file を返さないか:**表の道と完全に一致したときだけ `static/<面>/<道>` を読みます。生成器の走査は symlink を拾いません(`isFile`)。
- **origin の秘密の照合:**振り分けより前のままです。
- **面から app の呼びが認可を飛ばさないか:**飛ばしません。
  - 面は元の要求と同じ host の URL(`/api/session` ほか)で `env.APP.fetch` を呼び、それが `app.fetch(inner, t)` に直接入るので、app の検査を全部通ります。
  - 振り分けには戻らないので、面と殻の間で呼びが回り続けることもありません。
  - 面の env からは AWS の一時の鍵を抜いてあります。
- **宣言しない app:**`emit` の宣言しない側の分岐は変わっていません。golden も差 0 でした(下の「走らせた検証」)。

## 鷹野さんの裁定が要る 1 件
`FaceEntry.module` の起点を、面の `src/` から面の dir に替えた件です(真壁の提起)。僕も替えた形でよいと見ます。

- design.v0 の例 `FaceEntry(face: "www", module: "worker/entry")` を musearch の実物 `www/worker/entry.mjs` に当てると、面の dir から引く読みでしか成り立ちません。
- 面の `src/` に置いた `.mjs` は、第 5・6 条が止めます。
- musearch の ★ は `default` が `{fetch, scheduled}` の形で、殻の呼びと合っています。
- 0.16.0 は未リリースなので、どちらに決めても戻せます。

## P1(サマリに残す)
1. **版の印 `input` に面の中身が入らない。**`deploy_hash` は `src/` で始まる生成物しか数えません。面の Gleam の ★、面の生成物(`<面>/src/…`)、`FaceEntry` の ★ の module は数えません。面だけを替えた deploy では health の `input` が変わらず、待機の側が古いままでも見分けられません(障害 F4)。静的な file の hash は殻の字に載るので、そこだけは効きます。
2. **Workers の assets にある html の扱いが Lambda に無い。**musearch の `www/priv/static/study/jyoshou/index.html` は、Workers では `/study/jyoshou/` で配られますが、Lambda では面へ渡ります。I1 で突き合わせが要ります。
3. **静的な file の配り方が粗い。**
   - ETag は生成の時の hash です。生成し直さずに束ねると、古い ETag のまま 304 を返します(results に記載あり)。
   - Range の要求に答えないので、表にある mp4/webm は Safari で再生できない見込みです。
   - 要求のたびに file 全体をメモリに読みます。Lambda の本文の上限があり、base64 では約 4.5 MB が上限になります。
4. **面の `scheduled` を Lambda で誰も呼ばない。**musearch の ★ は `scheduled` を export していますが、殻はそれを呼びません。どの便が持つかを決める必要があります(G3 か I1)。
5. **`with_faces` が `back.lambda_shell` の字を `let assert` で切り貼りしている。**B12b などがその最後の行か `const observe=` を替えると、面を持つ Lambda の app の生成器が exit code ではなく panic で落ちます。c8 の test が拾うので、merge の時に注意してください。
6. results の「確かめていないこと」にある次の 3 点は、僕も後の便の仕事と見ます。
   - Host の variant が無い入口の照合が `http.mjs` と違う
   - prefix の外の `attached` が Lambda では面へ行く
   - 面の env の名が `targets.json` の `env` に無い

## P2
1. design.v0 の 165 行の `FaceEntry` の doc は「面の `src/` からの道」のままです。canonical なので、裁定の後に鷹野さんが直してください。
2. 同じ面の `FaceEntry` が 2 つあっても止めず、先の 1 つを黙って取ります。`module` に `..` や頭の `/` があっても止めません。
3. `quoted` が逃がすのは `\` と `'` だけです。`priv/static` の file 名に改行があると、殻の字が JS として壊れます。
4. `faces.mjs` の頭の注「`http.mjs` の host の照合と同じ」は、P1-6 の 1 点で正確ではありません。

## 走らせた検証
- `gleam build --target javascript`:Compiled
- `node build/parent/run-module.mjs`:全部 0 failures
  - `yumemi_016_c8_test`:8 passed
  - `yumemi_016_c2_test`:11 passed
  - `yumemi_016_d0_test`:7 passed
  - `yumemi_016_c4a_test`:1 passed
  - `yumemi_016_c4b_test`:11 passed
- `node test/yumemi_016_c8_check.mjs`:17 件とも ok
- **golden を独立に取り直した。**基点 `1f3d9d1` を `git archive` して `build/kashiwagi-c8/base` で build し、38 fixture を基点の写しから両方の生成器で生成しました。
  - 結果は `same 1291 diff 5` でした。
  - 差の 5 件は、Lambda を宣言した fixture(blobs・challenge・lambda_target・quota・seals)の `targets.json` に `"faces": [],` が 1 行足されただけです。
  - その 5 つの `shell.lambda.mjs` は 1 字も変わっていません。
  - commit された 5 つの `targets.json` は、どれも今の生成器の出力と一致しました。
- **境界の入力の probe(29 本):**`build/kashiwagi-c8/probe.mjs` で流し、行き先は全部上の P0 の節のとおりでした。
  - `/api` ちょうどは app、`/apix` は面でした。
  - `/media/../fixture.css` は畳まれて静的な file として返りました。
  - `/..%2Ffixture.css` と `/fixture.css%00` は面へ行きました。
  - 大文字の host と `:443` は当たり、`:8443` と末尾が `.` の host は app へ行きました。
  - admin の host の `/api/articles` は admin の面へ行きました。

以上、鷹野さんへ返します。

**判定:P0 無し**
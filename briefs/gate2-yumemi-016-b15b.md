柏木:ゲート 2(yumemi-016-b15b)のレビュー完了です。**P0 無し。**P1 は 5 件、P2 は 2 件を直して commit しました(`8c5a0fc`)。

## P0
無し。見てほしいと言われた 9 点のうち 1〜7 の結果です(8 は下の別節)。

1. **宣言しないアプリ:**生成物に `idempotencyOff`・`origins` の字は出ません。runtime の分岐は、宣言が無ければ前と同じ道を通ります(`spec.idempotencyOff??[]`、`spec.origins?.[..]` が null)。
   - 数える受け口の `?`・`#`:framework の送り手は `url.pathname` と `referrer.pathname` だけを送るので、数えは変わりません。
   - musearch は前から `http_hooks.mjs:79` で `?`・`#` の path を 400 にしていたので、ここも減りません。
   - 黙って減るのは、query 付きの path を送る手書きの送り手だけです。README の案に載っています。
2. **`Origins`:**値が空・無いときは、書きも socket も断ります(fail closed)。
   - API key の入口を exit 4 で止めるのは妥当です。検査 3 が `isApiKeyEntry` で先に return するので、書いても効かない宣言になるからです。
   - MCP の口は route の段で earlyResponse になり、検査 3 を通りません。`SessionMcp` の入口に書いても、効くのは HTTP の route だけです。
3. **`Idempotent(enabled: False)`:**`s.idempotency` が立たないので、runtime の `finish` も `reject` の isolated な ctx(`{...state}`)も記録しません。outbox は書きの回数だけ行が増えますが、二度書く以外の害は見つかりませんでした。別名の route は `routeRecord` が Service の名に戻すので、表の名で外れます。
4. **env の直読みの撤去:**`s.env` を読むのは `targetIn` の互換の 1 か所だけになりました。
   - Workers では `envTarget.vars` が同じ字を返します。違うのは `ISOLATE_MARKER` を数の 1 で置いたときだけで、これは test 用の印です。
   - Target だけを渡したときの 404 は、check で縛ってあります。
5. **鍵:**MCP の Bearer は `grantHmac(targetIn(s))` から `labeledHmac`・`targetOf` へ渡り、Target をそのまま使います。投げる Error の文言に鍵の値は入りません。
6. **live の GET:**
   - `jsonQuery` は、wire が `"json"`(`{option:"json"}` も)なら object と配列を JSON の 1 欄で送ります。空の `List(record)` は `[]` です。
   - `List(scalar)` は前のまま key を繰り返します。back がこれを読めないのは基点からで、B15a のゲート 2 で既出です。
   - 取り直した `client.mjs` 2 件の差は、`jsonQuery` の 6 行と `call` の 2 行だけで、送りの直しの分に収まっています。
7. **`reader.record_of`:**back(`custom_type`)と live(`record_type`)が同じ関数を呼びます。B15a P1-1 の 2 点はこう決まりました。
   - 型引数のある record:back は新しい文言で exit 4、live は JSON で送ります。
   - `src/gen` に手で置いた record:back も live も record として扱います。

## P1(直していません)
1. **短い browser の鍵が、運用から見えません。**
   - 署名で落ちると 503 になりますが、log は `{"name":"Error","message":null}` で理由が出ません(probe で確かめました)。確かめの側は黙って null を返すので、在来の cookie の申告が全部消えます。
   - live・冪等と同じ形で、理由(`absent`/`short`)を書いた log を 1 行出すのがよいと思います。
   - 鍵を替えると在来の browser cookie が全部無効になります。この一言を README と CHANGELOG に入れてください。
   - musearch の鍵の長さは確かめていません。
2. **`SECRET_HMAC` の 32 字(B2a へ送る分)は、browser の鍵より重いです。**断る形にすると、鍵を替えるしかなくなります。そうすると、保存してある HMAC の像(API key・MCP の grant・claim code)が全部引けなくなります。B2a で、断るか、警告と移行の道を付けるかを決める要があります。
3. **`Origins` は文字列の完全一致です。**
   - `Admin.Test`、`https://admin.test:443`、空白だけの値は 403 になり、log もありません(probe で確かめました)。閉じる向きなので P0 ではありません。後の便で小文字化・既定の port の除去、または 1 行の log を入れる余地があります。
   - API key の入口で exit 4 になる枝には、test がありません。
4. **`unnamed_type` の message には `Object.keys` が入ります。**Gleam の値なら欄の名だけです。ただ ★ が素の object を渡すと、key そのものがデータのことがあります。500 字で切ってはあります。
5. **K3 と merge でぶつかる所:**`interactive.mjs`、`emit/front.gleam`、`client.mjs` 2 件の 4 file が重なります。
   - `git merge-tree` では K3・C4a・B3・G1 のどれとも衝突しません。
   - `client.mjs` は両方の便が取り直しています。merge の後に `yumemi_failure_test.regenerated_fixtures_without_a_failure_page_match_test` を回し直してください。
   - C4a の `targetOf` の印(`x.env` から Target へ戻る)とは噛み合います。★ が `sessionCookie(id, x.env)` を呼んでも Lambda で通ります。

## 真壁が入れなかった 3 件(見てほしい点の 8)
3 件とも妥当です。
- **`SECRET_HMAC` の 32 字:**置き場が列 R の `runtime.mjs` です。design の B2a の行が既に持っています。
- **`AppSystem`:**列 S です。今も `targetOf` を通って `t.secret` を読んでいます。Lambda で通すのは C9 です。
- **`routeSkip`:**鷹野さんの裁定が design の B13 の行に入っています(宣言の語は足さない)。results の 31 行はその裁定より前の書きぶりです。

## P2(直して commit 済み、`8c5a0fc`)
- `http.mjs:764` の `pathField` の注記:`referrer_path` は event を落とさず、その欄だけを落とす、と正しました。
- results の README の案:同じく `referrer_path` の文と、空の `Origins` は socket も断る、という文を足しました。

## 走らせた検証
- `node test/yumemi_016_b15b_check.mjs` の 7 case:ok 42、NG 0。先に `build/dev` の `http.mjs`・`mcp.mjs`・`target.mjs`・`target/env.mjs` が src と byte で同じことを `cmp` で確かめました。
- 自前の probe(`/tmp/claude-1000/-home-yumemism-yumemism-repo-yumemi-016-b15b/5518dae5-faa8-486d-b4da-6f382c975512/scratchpad/probe.mjs`):
  - Origins の値ごとの結果:`Admin.Test` は 403、`https://admin.test:443` は 403、`"   "` は 403、`https://admin.test/` は 200
  - 空の Origins の socket:403、reason は `origin`
  - 短い鍵の署名:503、log の message は null
- `git merge-tree --write-tree` で K3・C4a・B3・G1 と試しました。どれも衝突なしです。
- P2 の後に `node --check src/yumemi/server/http.mjs` が通りました。
- root の `gleam test` は未実行です(鷹野さんの指示どおり、test は読んで確かめました。gleam 16 件、node 42 件、数は報告と合っています)。

判定:**P0 無し**

以上、贄川さんへ返します。
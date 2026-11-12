# ゲート 2(2 回目)yumemi-016-b11a r2(柏木 Opus)

ゲート 2(2 回目、`21b6681..2cf55b3`)の所見です。依頼が read-only なので、P2 は直していません。作業木は `2cf55b3` のままで、`git status --short` は空です。

## P0

**P0 無し。1 回目の P0-1(媒体の読みが Service の門を飛ばす)は閉じています。**
- 検査 2(`http.mjs:422-435`)で、`kind` の Service を `routesFor(s.entry)` から引いて `s.record` に置くようになりました。そのため検査 7(入口)・検査 9(judge)・`challenged`・`quota` が、直に呼ぶときと同じ関数で当たります。
- 1 回目の probe を r2 の build で走らせ直しました。3 件とも、媒体の口と直の呼び出しが同じ status・同じ本文になります。

  | 宣言 | 直に呼ぶ | 媒体の口 |
  |---|---|---|
  | `Declared("adult")` | `403 {"code":"declaration_missing","declaration":"adult"}` | 同じ |
  | `phaseGates` | `403 {"code":"forbidden"}` | 同じ |
  | `entry: "admin"` | `403 {"code":"forbidden"}` | 同じ |
  | 宣言なし | `200` | `200 SECRET` |

## 依頼の各項

1. **Service の引き方**
   - route を持たない Service と、allow が `system` だけの Service は、どちらの口でも 404 になりました(probe で確かめました)。
   - 別の入口の Service は、検査 7 で 403 になります。
   - API key の入口にしか口の無い Service は、session の入口の媒体の口から引けず 404 です。直の呼び出しも同じです。
   - decode(`:539-543`)が Args に入れるのは path の id だけで、`queryKeys=null` なので query は読みません。
   - allow が通らないときを 404 から 403 に替えた真壁の決めは、妥当と見ます。403 になるかは閲覧者の who の集合と `kind` の Service の allow だけで決まり、id にも行にも依りません。読めない id は検査 8 で先に 404 になるので、行の在る無しは漏れません。
2. **付いた印**
   - `claimBlobs`(`blobs.mjs:141`)は、`driver.mjs` の素の object を `Object.create` で包みます。最初の `transaction` の lock の文の後に 1 文を足し、40001・40P01 のやり直しでも同じ包みを通ります。
   - 1 文の CTE の中で `FOR UPDATE` と `attached_at IS NULL` を見るので、並んだ 2 本目は lock の解けた後に新しい行の版で条件を見直して外れます。musearch のように文を 2 つに割る必要はありません。真壁の PG 18 の test がそれを確かめているのを読みました。
   - 並んだ同じ冪等キーの 2 本目は `blob_not_found` で落ちますが、`executed` の catch が記録を引き直して 1 本目の応答を返します。
3. **媒体の応答**:200・304・HEAD に CSP の sandbox・`nosniff`・`vary: Cookie` が付きます。presign の PUT は `X-Amz-SignedHeaders=content-type%3Bhost` で、botocore 1.44.0 の値と 1 byte も違いません。
4. **key の区間(P1-4)・欄の型(P1-5)**
   - `checkKey` が、R2 と S3 の get・put・delete と S3 の presign の全部に入っています。
   - 第 73 条は `List(List(Blob))`・`Option(String)` を止め、`blob.Blob`・`option.Option(Blob)` の書き方は通します。
5. **宣言の無い app**:変わっていません。
   - 新しい分岐は全部 `blobs` か `s.media` を見てから開きます。
   - `presign` の `headers` の既定は空で、前からの 5 件の URL は同じです。
   - `s3Store`・`r2Store` を使うのは blobs の口だけです。
   - module の import に環はありません(`target.mjs` は何も import しません)。

## P1(直していません。サマリに残してください)

**P1-1 付いた key をもう一度送る書きが断られる(真壁の「気づいた点」の 1 つ目)。追随便の前に鷹野さんの裁定が要ります**
- 編集の画面が、既にある画像の key を `List(Blob)` でまとめて送り直すと、`blob_not_found` になります。
- musearch は app の側で差を取り、足した key だけを確かめていました(`post_blob.mjs:94`)。FW には、どの行に付いたかの記録がありません。
- 抜け道として、残す key を `String` で受ける形にすると、その欄には持ち主の確かめが掛かりません。★ が「今の行に在る key だけ」と確かめない限り、他人の付いた key を自分の行に入れて読める穴が戻ります。
- 案は 2 つです。
  - (a) `record_party` のとき、同じ party の付いた key は通す(SQL の字だけの変更)。
  - (b) 今の厳しい形のままにし、編集の Service の型の決まりと ★ の確かめを追随便の BRIEF に書く。
- どちらも ALTER は要りません。

**P1-2 断り(`reject`)の transaction にも印の文が入る**
- `reject` は同じ `state.db` で `makeContext` を組みます(`runtime.mjs:616`)。そのため、断りの verb が何か書くと、正しい key に印が立ちます。
- 真壁は「残し過ぎの側」と書いていますが、それに加えて、同じ key で送り直すと「付いている」ので `blob_not_found` になります。上げ直すしかなく、印の立った媒体は B11b まで消えません。
- 断りの transaction は包みから外すのがよいと見ます。

## P2(不整合・追従漏れ。read-only なので直していません)

- **第 73 条が r2 の前提に追いついていない。**`emit/blobs.gleam:211` の `access_notes` は、`service` に route が無いこと(`InternalRoute`)も、allow が `system` だけなことも止めません。r1 の `registry.find` ではこの形で配れましたが、r2 では全部 404 になり、生成器は黙って通します。`server.gleam` の注記は「入口に口の在る Service」と書いているので、条で止めるべきです。
- **★ の口の `x.blobs` の引数の誤りが `400 {"code":"unavailable"}` になる。**`invalid_key`・`invalid_body` は status 400 を持ちますが、文言が業務の失敗の綴りではないため、`failure` が符号を `unavailable` に畳みます。5xx ではないので log の 1 行も出ません。`invalid_body` は ★ の誤りなので、503 と log の 1 行の方が合っていると見ます。

## 走らせた検証

- `build/dev` の 9 file(`http`・`blobs`・`cron`・`aws/s3`・`aws/sigv4`・`target`・`target/lambda`・`target/env`・`runtime`)が `src` と同じことを `cmp` で確かめました。
- probe を走らせました:`/tmp/claude-1000/-home-yumemism-yumemism-repo-yumemi-016-b11a/ed45e96d-4792-4c72-bc04-3f6f0f1aba9d/scratchpad/probe_r2.mjs`。1 回目の 3 件に route 無し・`system` だけ・宣言なしを足した 6 通りで、結果は上の表のとおりです。
- `~/.cache/yumemi-c3-venv/bin/python -I test/fixtures/make_sigv4_botocore.py | cmp - test/fixtures/sigv4_botocore.json` を走らせました。結果は `SAME`(botocore 1.44.0)です。
- check の 8 case・`yumemi_aws_check.mjs`・gleam の module・`claim_pg` は回し直していません(依頼のとおり、読んで確かめました)。

判定:**P0 無し**。P1-1 は鷹野さんの裁定が要ります。以上、返します。
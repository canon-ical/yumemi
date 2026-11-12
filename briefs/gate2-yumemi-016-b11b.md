柏木:ゲート 2(yumemi-016-b11b、`b52ac07..9f13eee`)の所見です。生きた媒体を消す欠陥が 1 件あるので、P0 として贄川さんへ返します。依頼が read-only なので、P2 も直していません。作業木の `git status --short` は空のままです。

## P0

**P0-1 Entity の record 型の欄に入れた `Blob` が、掃除の述語から漏れる。付いた生きた媒体が戻されて消える**

- 該当:`src/yumemi/gen/emit/blobs.gleam:162`(`columns`)と `:193`(`live_sql`)。
  - 述語が拾うのは、型がちょうど `yumemi/blob.Blob` の欄だけです(`Blob`・`List(Blob)`・`Option(Blob)`)。
- 一方で、付いた印は record の中まで辿って立ちます。
  - Args の decode は record を辿ります(`http.mjs:227` の `case 'record'` から `:246` の `case 'blob'` へ進み、`s.blobKeys` に入れる)。
  - そのため、`cover: Cover`(`Cover(image: Blob, alt: String)`)を Args に持つ書きの Service は、key に印を立てます。
  - Entity はその値を jsonb `{"image": key, "alt": …}` として持ちます。
- fixture の写しで確かめました。Tag に `cover: Cover` を足し、`article_blob_save` の Args にも `cover: Cover` を足しました。
  - 生成は止まりません。出た診断は前からある ★ の Workers の警告 1 件だけです。
  - Args の表は `['cover',['record','entity/tag','Cover',[['image',['blob']],['alt',['text']]]]]` になりました。
  - `framework/blob_detach`・`framework/blob_sweep` の述語は `icon`・`gallery`・`thumb` だけで、`cover` がありません。
- その生成の文を PG 18(作業木の `build/` に立てた使い捨ての cluster。もう止めて消しました)で流しました。
  - 準備:`app.tag.cover = {"image":"t/cover.png"}`。`t/cover.png` は付いた行です。
  - `blob_detach` を流すと `"t/cover.png"` が返り、印が戻りました。
  - `blob_sweep` を `orphan_hours` の後の境で流すと `"t/cover.png"` が返り、行が消えました。`sweepBlobs` はこのあと置き場の媒体も消します。
  - 流した後も Tag の行は `t/cover.png` を指したままです。残った blob の行は `t/icon.png` だけでした。
- `pub type Banner = Blob` の alias の欄も述語に入りません。ただし、alias の欄に Args で印が立つかは確かめていません。
- なぜ不可逆か:B11a では、付いた媒体は消えませんでした。この便から「述語が見ない所に在る付いた媒体」が `orphan_hours` の後に黙って消えるようになり、消えた媒体は戻せません。
  - record の欄(`List(Image(key, alt))` の画廊など)は自然な書き方です。それでいて生成器は何も言いません。
- 直しの方向(案):
  - 生成器は Entity の型を全部知っています。1 つの構成子の record(その `List`・`Option`)を辿って jsonb の道の述語を組みます。
    - 例:`t."cover"->>'image'=b.key`
    - 例:`t."covers" @> jsonb_build_array(jsonb_build_object('image',b.key))`
  - alias は解いて `Blob` に戻します。`storage` の `SplitColumns` も見ます。
  - 組めない形は第 78 条で止めます。または、その app には戻しを出しません。
  - test に record・`List(record)`・alias の 3 つを足します。

## P1(直しは求めません。サマリに残してください)

- **P1-1 ★ の表にも key を持つ app の消し過ぎ(鷹野さんの裁定が要ります)。**
  - Entity に `Blob` の欄が 1 つでもあると、★ の表だけが指す付いた媒体が戻されて消えます。
  - results に「限り」として書かれていて、★ の SQL で上書きする逃げ道があります。それでも既定の動きは「黙って消す」で、B11a の「消し過ぎより残し過ぎ」と逆向きです。
  - 案:`server.Blobs` に戻しの on/off を宣言させるか、今の既定のままにするか。P0-1 と根は同じです。
- **P1-2 Lambda で、raw_body の上げ口(`hook('raw_body')` から `x.blobs.put`、`http.mjs:556`)はまだ関数を通ります。**
  - BRIEF の「どこまで」1 と design は「Lambda の上げは大きさによらず presign だけ」です。約 4.5 MB を超えると 413 になります。
  - 真壁は results で裁定を求めています。鷹野さんに決めてもらってください。
- **P1-3 `upload` は部分の URL を全部一度に返します(最大 10000)。**
  - Lambda の URL は `X-Amz-Security-Token` を持つので、1 本 1〜2 KB の見積もりです(実測はしていません)。
  - 3000 部分(約 30 GiB)あたりで、応答が Lambda の 6 MB を超えます。1 要求で 10000 回署名もします。
  - 案:上限を下げるか、部分の URL を分けて出す口にします。
- **P1-4 `blob_detach` が `created_at` を今に書き換えます。**上げた時刻は消え、列の意味が「最後に付かなくなった時刻」に変わります。DDL の注記は追従していません。
  - 戻った key は `blob_pending` を通るので、終え・やめを受けます(今は害がありません)。
- **P1-5 戻しの文は、毎回の起床で付いた行を全部なめます。**
  - 欄ごとに EXISTS を引くので、app の列に索引(jsonb の GIN など)が無いと重さは行数の積になります。索引の判断は results のとおり鷹野さんの専管です。
- **P1-6 Workers の部分の口(`http.mjs:798`)は、`content-length` が無いと本文を上限なしに読み切ってから比べます。**
  - 札を持つ人だけの話ですが、MCP の口のように読みながら札の大きさで切る形にできます。
- **P1-7 付いた後も、presign の PUT の URL は期限まで使えます(最大 7 日)。**上げた本人は、同じ型・同じ大きさで中身を差し替えられます。自分の媒体に限られ、新しい権限は生みません。

## P2(read-only なので直していません)

- **P2-1 部分の口の検査の順序が、注記と results に合いません。**
  - 注記と results は「Lambda の部分の口は 404」としています。実際は札の検査が先なので、偽の札は 403、`SECRET_HMAC` が無ければ 503 になります。404 になるのは正しく署名された札のときだけです。
- **P2-2 test が無い形があります。**`ArrayColumn`(`text[]`)の述語と、`InSchema` の表の字を縛る test がありません(results の「確かめていないこと」のとおり)。

## 確かめて閉じたもの

- **他人の上げに混ざれない。**
  - 札は `[key, upload, part, bytes, expires]` への HMAC で、label `yumemi.blob.part:` を付けています。札を作るのは、新しい key を作る `upload` だけです。
  - 同じ `SECRET_HMAC` を使う他の HMAC(label 付きの像・browser の cookie の署名)と、互いに通り合う形はありません。
  - 終え・やめは `blob_pending` で「付いていない・期限の内・同じ party」の行に絞っています。
- **presign の PUT。**
  - key は FW が作り、`blob_record` で記録してから URL を返します。
  - 文字列の key を渡す形は、記録の前に `presign_put_key` で断ります。
  - `'put'` のような小文字の method は、`s3Store` が `invalid_method` で断ります。★ の key への上書きの道は塞がっています。
- **Lambda の上げは関数を通らない。**`presignPart` は `uploadId`・`partNumber`・`content-length` に署名します(botocore の値で縛っています)。S3 の置き場には `uploadPart` がありません。
- **宣言しない app。**
  - 生成器の差は `emit/blobs.gleam` の `Some(blobs)` の枝の中だけです。`queries` と `spec_js` の `None` の枝は変わっていません。
  - runtime の部分の口も `blobs&&` の下にあります。
  - `sigv4.presign` は、query の無い URL では前と同じ字を返します。
- **DDL** は無し(`db/framework/blob.sql` は diff に入っていません)。**第 78・79 条**は使っていません。

## 走らせた検証

- `gleam build --target javascript`:exit 0。
- `node build/parent/run-module.mjs yumemi_016_b11b_test`:**7 passed, 0 failures**。子の check `s3`・`r2`・`presign`・`sweep` も、この中で回ります。
- `node build/parent/run-module.mjs yumemi_016_b11a_test`:**14 passed, 0 failures**。
- `node build/parent/run-module.mjs yumemi_aws_test`:**1 passed, 0 failures**。
- P0-1 の再現:fixture の写しの生成(record・alias・Args の 3 通り)と、PG 18 での戻しと掃除(結果は上のとおり)。
  - script:`/tmp/claude-1000/-home-yumemism-yumemism-repo-yumemi-016-b11b/e128fad2-0961-443b-a186-55859c0e95bc/scratchpad/gen_try.mjs`
  - script:`/tmp/claude-1000/-home-yumemism-yumemism-repo-yumemi-016-b11b/e128fad2-0961-443b-a186-55859c0e95bc/scratchpad/pg_record.mjs`
- 走らせていないもの:真壁の `sweep_pg` の 6 件、宣言しない 36 fixture の golden の比べ、root の `gleam test`。

判定:**P0 あり(1 件)**。以上、贄川さんへ返します。P1-1・P1-2 は鷹野さんの裁定が要ります。
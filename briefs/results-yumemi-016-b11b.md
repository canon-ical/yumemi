# results yumemi-016-b11b ── 大きな上げ(multipart・presign)、外れた媒体の掃除、presign の PUT の記録

便: yumemi-016-b11b(branch `impl/016-b11b`、基点 `release/0.16.0` の `b52ac07`)
実装: 真壁[IM](Claude Opus、claude-makabe)、2026-11-13

## どこまでの充足

| # | 項 | 状態 | どこで |
|---|---|---|---|
| 1 | 大きな上げ:Workers は R2 の multipart、Lambda は S3 の multipart を presign した URL へ直に(始め・部分の URL・終え・やめ)。Lambda の上げは関数を通らない | 済 | `blobs.mjs` の `x.blobs.upload`・`complete`・`abort`、`r2Store` の multipart、`aws/s3.mjs` の `createMultipart`・`presignPart`・`completeMultipart`・`abortMultipart`、`http.mjs` の部分の口(Workers だけ)。check `s3` 15・`r2` 9 |
| 2 | presign の PUT も key を FW が作って `framework.blob` に記録してから URL を返す(B11a の P1-3) | 済 | `x.blobs.presign('PUT', {contentType, prefix, size})`。★ が key を渡す形は `presign_put_key` で断る。check `presign` 7 |
| 3 | 掃除:行から外した媒体・消した行の媒体を拾う。生きた参照を引く述語を生成する(B11a の P1-1 の 3) | 済 | `emit/blobs.gleam` の `columns`・`live_sql`・`framework/blob_detach`、`framework/blob_sweep` の「参照の無い」、`sweepBlobs` の戻し。PG 18 の `sweep_pg` 6 件 |
| 4 | 条を足すなら第 78・79 条 | 足していない | 下の「使った条の番号」 |
| 5 | test(multipart の始め〜終え・やめ、presign の PUT の key、掃除、golden の差 0) | 済 | 下の「走らせた test」 |

## 大きな上げの形

★ の Attached の口(上げてよい人の判定は ★ が持つ ── musearch の `museOnly` と同じ所)が `x.blobs` を呼ぶ。指し先の分岐は ★ に書かせない。

- `x.blobs.upload({contentType, prefix, extension?, size, expires = 3600})`
  - key `<prefix>/<uuid>.<ext>` を作り、`framework/blob_record` を書いてから、置き場の multipart を始める
  - 返り:`{key, upload, partBytes, parts: [{part, url, bytes}]}`。部分は 10 MiB(`partBytes`)で、最後だけ残り。`size` は 1..10 MiB × 10000
  - 上げる人は部分ごとに `url` へ `bytes` ちょうどの本文を PUT し、応答の `ETag` を集める。それを ★ の終えの口へ送る
  - Lambda(S3):`url` は UploadPart の presign。`content-length` を署名するので、大きさ・key・番号を替えると S3 が 403 を返す。本文は関数を通らない
  - Workers(R2 の binding は presign を持たない):`url` は `<入口の origin><prefix>/_yumemi/blobs/part?t=<札>`
    - 札は `[key, upload, part, bytes, expires]` への `SECRET_HMAC` の HMAC(label `yumemi.blob.part:`)
    - 口は札の署名・期限を確かめる(外れれば 403)。本文が札の大きさちょうどでなければ 400(`content-length` で読む前に断る)
    - 通れば R2 の `uploadPart` で置き、`{part, etag}` と header `ETag` を返す
    - 部分を受けない置き場(Lambda の S3)では 404、`blobs` を宣言しない app には口が無い
- `x.blobs.complete({key, upload, parts: [{part, etag}]})` / `x.blobs.abort({key, upload})`
  - `framework/blob_pending` で「付いていない・`orphan_hours` の内・(`record_party` なら)同じ party」の行を引く。無ければ 404 `not_found`
  - 終えは S3 の CompleteMultipartUpload(200 の本文の `<Error>` も落ちとして 503)、R2 の `complete`
  - やめは行を残す(掃除が消す)
- 引数の誤り(`invalid_size`・`invalid_part`・`content_type_missing`・`presign_put_key`・`invalid_length`)は B11a r3 と同じく ★ の誤りとして扱う:503 `unavailable` と log の 1 行(code だけ)
- 部分の大きさ 10 MiB は musearch の `VIDEO_PART_BYTES` と同じ値。S3・R2 の決まり(最後以外は 5 MiB 以上で同じ大きさ)を満たし、Workers の部分の口の 1 本は `maxBlobBytes`(20 MiB)より小さい

## presign の PUT(B11a の P1-3)

- `x.blobs.presign('PUT', {contentType, prefix, extension?, size, expires?})`:key を作って記録してから URL を返す
  - 返り:`{key, url, headers: {'content-type'}}`
  - URL は `content-length;content-type;host` を署名する。別の key・大きさ・型では通らない(偽の S3 が署名を組み直して確かめる)
  - `size` は 1..5 GiB で、必須にした
- ★ が key を渡す形 `presign('PUT', 'post/x.png')` は `presign_put_key` で断る(記録しない)
- `presign('GET', key, {expires})` は今のまま
- Workers は今のまま `presign_unavailable`(503)。Workers の上げは `upload` を使う
- 置き場の層の `s3Store.presign('PUT', key, {contentType, length?})` は key を取ったまま(★ には出ない)。`length` を足した

## 外れた媒体の掃除(B11a の P1-1 の 3)

- 生成器は Entity の欄 `TypeValue(yumemi/blob.Blob)` を拾う。`Blob`・`Option(Blob)` は text の列、`List(Blob)` は既定で jsonb の配列、`storage` の `ArrayColumn` なら `text[]`。そこから「`b.key` がどこかの行に在る」の述語を組む
  - text:`t."col"=b.key`
  - jsonb:`t."col" @> jsonb_build_array(b.key)`(musearch の `attachedSql` と同じ形)
  - `text[]`:`b.key=ANY(t."col")`
- `framework/blob_detach`:付いた行のうち参照の無い行を `sweepBatch` 行まで処理する。`attached_at` を NULL に、`created_at` を今にする
  - `ORDER BY attached_at LIMIT $2 FOR UPDATE SKIP LOCKED` で、並んだ付いた印の文とは待ち合わない
  - `sweepBlobs` が消しの前に、満ちる限り(1 起床 10 回まで)回す
- `framework/blob_sweep` は「参照の在る key を消さない」を足した。並んだ書きが戻しの後に同じ key を行に入れても、その媒体は消えない
  - ★ が Args を通さず Entity の欄に書いた key(B11a の「確かめていないこと」の 2 つ目)も、参照がある限り消えない
- 戻した行は `orphan_hours` の後の起床で、まだ参照が無ければ消える。間に同じ party が書けば、付いた印の文でまた付く(PG で確かめた)
- **Entity に `Blob` の欄の無い app は述語も戻しの文も出さない**
  - 掃除の文は B11a の字のまま、宣言の表に `detach` も出ない(gleam の test が字を縛る)
  - 理由:Entity の外の ★ の表だけに key を持つ app で、付いた媒体を全部消さないため
- **限り(気づいた点)**:
  - Entity の欄と ★ の表の両方に key を持つ app では、★ の表だけが指す付いた媒体が戻されて消える
  - その app は `framework/blob_detach`・`framework/blob_sweep` を ★ の SQL で上書きし、述語に自分の表を足す(SQL の既定は ★ が勝つ)
  - sum の payload の中の `Blob` は拾っていない

## 使った条の番号

- **足していない**(第 78・79 条は使っていない)
- 生成器が止める矛盾は出なかった:述語は Entity の欄から機械的に組めて、宣言の型を足していない(`server.gleam`・`reader/server.gleam`・`model.gleam` は触っていない)

## DDL

- **無し**。`db/framework/blob.sql` の字は変わらない(golden の比べで blobs の fixture の差は 4 file だけで、`blob.sql` は入っていない)
- 足したのは SQL の既定 3 つ(`framework/blob_pending`・`framework/blob_detach`・`blob_sweep` の述語)だけ
- 述語は app の表を読む:`app.<entity>` の `Blob` の欄を、戻しと掃除の 1 起床ごとに引く。行の多い app は `List(Blob)` の jsonb に GIN の索引(musearch の `experience_images` と同じ)、text の欄に btree の索引を置く ── app の DDL の判断(鷹野専管)
- staging / production には当てていない

## 生成物の差の一覧

- **宣言しない fixture:36 個・1090 件(file と診断)が、基点 `b52ac07` の生成器の出力と 1 字も違わない**
  - 基点は `git archive b52ac07` を scratchpad に展開して build した生成器。同じ `gen/fixtures/*` に当てて比べた
  - script:`/tmp/claude-1000/-home-yumemism-yumemism-repo-yumemi-016-b11b/cfbecd5b-c1c3-4927-b097-af58ba9a4feb/scratchpad/dump.mjs`
- 宣言した fixture `gen/fixtures/blobs`(★ の `entity/tag.gleam` に `icon: Blob, gallery: List(Blob), thumb: Option(Blob)` を足した)の、基点の生成器と同じ入力での差は 4 件:
  - `src/gen/sql.mjs`:`framework/blob_detach`・`framework/blob_pending` が足され、`framework/blob_sweep` に述語が付く
  - `src/gen/http_runtime.mjs`:`detach:true`(と header の hash)
  - `src/gen/build.mjs`・`targets.json`:input の hash
- commit した `gen/fixtures/blobs` は生成器で生成し直した(手で直していない)。差は 44 file:
  - Tag の欄を足した分(`draft/tag.gleam`・`verb.gleam`・`codec.mjs`・`query/field.gleam` ほか)
  - **基点の時点でこの fixture が追いついていなかった他の便の差**:`shell.mjs`・`shell.lambda.mjs` の `systemHttp({…,database,observe,run})`、`db/framework/system_nonce.sql`、各 file の header の hash
  - 基点 `b52ac07` の生成器の出力でも、`shell.mjs` は `b52ac07` で commit した字と違い、`system_nonce.sql` も出る(scratchpad の `base.json` で確かめた)。B11a の `regenerated_fixture_matches_test` が `shell.mjs` を縛るので、基点ではこの test が落ちていたと読む(基点では回していない)

## 触った file と列

- 列 H:`src/yumemi/server/http.mjs`。部分の口の検査 2・8・9・10 の分岐と `blobPart`。どれも `blobs` を宣言した app だけ
- 媒体:`src/yumemi/server/blobs.mjs`、`src/yumemi/server/aws/s3.mjs`、`src/yumemi/server/aws/sigv4.mjs`
  - `sigv4.mjs` の直しは `presign` の 1 か所:URL の query を先に置き、署名の欄を後ろに足す(botocore と同じ)
  - query の無い URL は今と同じ字になる(前からの presign 6 件の値で確かめた)
- 生成器:`src/yumemi/gen/emit/blobs.gleam`
- `src/yumemi/server/target.mjs`:`BlobStore` の typedef の注記だけ(multipart の 5 つの口)
  - BRIEF の「しないこと」の `target/*.mjs` には入らない file だが、列 S の B7 と同じ file なので書いておく(注記の行だけ、衝突は注記の中)
- 列 S の `back.gleam`・`worker.mjs`・`target/*.mjs`、列 R の `runtime.mjs`・`emit/runtime.gleam`・`emit/codec.gleam`・`emit/verb.gleam`、`server.gleam`・`reader/server.gleam`・`model.gleam` は触っていない
- test:`test/yumemi_016_b11b_check.mjs`・`yumemi_016_b11b_test.gleam`・`yumemi_016_b11b_test_ffi.mjs`(新しい)
  - `yumemi_016_b11a_test.gleam`:fixture の宣言の表の `detach:true` と、掃除の文の頭の 2 か所
  - `yumemi_aws_check.mjs`・`yumemi_aws_test.gleam`(66 → 69 件)
  - `test/fixtures/make_sigv4_botocore.py`・`sigv4_botocore.json`

## 部分の URL の値(botocore 1.44.0)

`make_sigv4_botocore.py` に 3 件を足して作り直した(`~/.cache/yumemi-c3-venv`)。**前からの `botocore`・`sign`・`s3`・`ports` と presign の 6 件は 1 字も変わらない**(足した欄は持つ case だけに置いた)。

- `presign-put-content-length`:`put_object` に `ContentLength`(SignedHeaders は `content-length;content-type;host`)
- `presign-upload-part-virtual`:`upload_part`
  - query は `uploadId`・`partNumber` の順
  - upload id に `+`・`/`・`=`・`~`、key に空白と `+`
- `presign-upload-part-r2-path`:R2 の path-style・`auto`・日本語の key・token 無し

## 走らせた test

- `node test/yumemi_016_b11b_check.mjs <case>`:`s3` 15・`r2` 9・`presign` 7・`sweep` 2 件、全部 ok・NG 0(`build/b11b-check-<case>.txt`)
- `sweep_pg`:**6 件 ok・NG 0**(`build/b11b-check-sweep_pg.txt`)
  - PG 18(`~/.cache/dleam-front-ci-rw/dleam-pg`)の使い捨ての cluster を scratchpad に立てた(`B11B_PG_HOST=127.0.0.1 B11B_PG_PORT=55439 B11B_PG_USER=postgres`)。止めてある
  - 行から外した `old_g`・消した行の `gone_icon`・`gone_g` だけが戻る
  - 戻した直後の掃除では消えず、古い付いていない参照の無い 1 件だけが消える
  - 24 時間後に戻した 3 件と新しい 1 件が消え、生きた 6 件が残る
  - 戻した key を同じ party が書けばまた付く
- `node test/yumemi_aws_check.mjs`:**69 件 ok**(`build/b11b-aws-check.txt`)
- B11a の check(`blobs.mjs`・`http.mjs`・`s3.mjs` を触ったので):`s3` 17・`r2` 9・`targets` 17・`read` 24・`gates` 7・`record` 15・`sweep` 5、`claim_pg` 14(同じ PG)。全部 ok・NG 0(`build/b11b-b11a-check-<case>.txt`)
- gleam module(`node build/parent/run-module.mjs <module>`、`gleam build --target javascript` の後):
  - `yumemi_016_b11b_test` **7 passed, 0 failures**
  - `yumemi_016_b11a_test` **14 passed, 0 failures**
  - `yumemi_aws_test` **1 passed, 0 failures**
  - `http.mjs` を読む module:`yumemi_016_b13_test` 12・`b15a` 9・`b15b` 16・`b9` 12・`b6` 13・`b8` 15・`yumemi_idem_test` 6・`yumemi_target_test` 1・`yumemi_mcp_test` 4。全部 0 failures(`build/b11b-mod-<module>.txt`)
- `gleam build --target javascript`:error 無し(警告は既存の `secret.gleam` の 1 件)
- root の `gleam test` は回していない(検収の形のとおり)

## README に足す文の案

> **大きな上げ(`x.blobs.upload`)。**`server.blobs` を宣言した app の Attached の口では、次の 3 つで大きな媒体を上げられます。どれも Workers と Lambda で同じ形です。
>
> 1. `x.blobs.upload({contentType, prefix, size})` で上げを始めると、`{key, upload, partBytes, parts: [{part, url, bytes}]}` が返ります
> 2. 上げる人は、部分ごとに `url` へ `bytes` ちょうどの本文を PUT し、応答の `ETag` を集めます
> 3. ★ の終えの口で `x.blobs.complete({key, upload, parts: [{part, etag}]})` を呼びます(やめるときは `x.blobs.abort({key, upload})`)
>
> 指し先ごとの違い:
> - Lambda:`url` は S3 の UploadPart を presign した URL です。本文は関数を通らないので、Lambda の本文の上限(約 6 MB)に掛かりません。bucket の CORS で、面の origin の `PUT` を許し、`ETag` を `ExposeHeaders` に入れてください
> - Workers:`url` は入口の `/_yumemi/blobs/part` です。札に署名する `SECRET_HMAC` が要ります
>
> 終えとやめは、上げた本人(`record_party`)の、まだ行に付いていない `orphan_hours` の内の媒体にしか効きません。それ以外は 404 です。
>
> Lambda で 1 回の PUT で上げるときは `x.blobs.presign('PUT', {contentType, prefix, size})` を使います。framework が key を作って記録し、その key・型・大きさちょうどの URL を返します(key を渡す形はありません)。
>
> (r2 で差し替え)`reclaim: True` を宣言した app では、行から外した媒体と消した行の媒体を、Entity の `Blob` の欄(record・`List`・`Option`・alias の中も)を framework が引いて見つけ、`orphan_hours` の後の掃除で消します。述語にできない型の欄があると生成が止まります(第 78 条)。Entity の外の表にも key を持つ app は `reclaim: False`(既定の書き方)にしてください。付いた媒体は消えません。
>
> 終えもやめもされない上げの部分は、置き場の側の決まりで消します。R2 は 7 日で自動で消えます。S3 は lifecycle の `AbortIncompleteMultipartUpload` を置いてください。

## 確かめていないこと

- AWS と R2 の実機(偽の HTTP・偽の binding だけ)
  - R2 の S3 互換の口が、`content-length` を署名した presign の UploadPart を受けるか(botocore と同じ URL であることまで確かめた)
  - ブラウザから presign の URL へ PUT したとき、CORS の下で `ETag` が読めるか
- Workers の部分の口は、検査 3(origin)・5・6 を他の POST と同じに通る。面の origin からの PUT の preflight(OPTIONS)は他の口と同じ扱いで、この便では見ていない
- 終えもやめもされない multipart は、framework が upload id を持たない(列を足していない)ので消せない。置き場の lifecycle に任せる(README の案)
- **設計の判断(贄川さん・鷹野さんへ)**:Lambda で ★ が `s.blobRaw` を `x.blobs.put` で置く道は止めていない
  - `put` は ★ が自分で作る bytes(縮図・QR)にも使うので、「Lambda の上げは全部 presign」は `upload` / `presign('PUT')` を使うことで満たす形にした
  - Lambda で raw_body の上げ口そのものを止めるかは決めていない
- 外れた印の戻しと並んだ書きが同じ key を行に入れると、その key は「付いていないが参照がある」行になる
  - 消しは参照を見るので消えない
  - `orphan_hours` を過ぎた後に本人が同じ key を `Blob` の Args で送り直すと `blob_not_found` になる(付いた印の文の期限)
- `storage` の `ArrayColumn`(`text[]`)の欄の述語と、`InSchema` の schema の表は、生成の字を test で見ていない(text・jsonb・Option だけ)
- Neon の HTTP の transaction で `FOR UPDATE SKIP LOCKED` の戻しの文(PG 18 で見た)
- root の `gleam test`

---

# r2(真壁 Opus、`--p0`、2026-11-13)── ゲート 2 の P0-1 と、鷹野の足し(柏木の P1-1)

BRIEF:`briefs/BRIEF-yumemi-016-b11b-r2.md`。基点 `697250d`。

## どこまでの充足

| # | 指示 | 状態 | 証拠 |
|---|---|---|---|
| 1 | Entity の型を辿り、record(`List`・`Option`・入れ子)・alias の欄の `Blob` を jsonb の道の述語に入れる。`SplitColumns` も見る | 済 | `src/yumemi/gen/emit/blobs.gleam` の `columns`・`placed`・`templates`・`live_sql` |
| 2 | 述語を組めない形は第 78 条で止める | 済 | 同 `notes`、test `unreadable_blob_places_stop_generation_test` |
| 3 | test:record・`List(record)`・alias で、付いた媒体が戻らず消えない。外れた媒体は消える。PG で流す | 済 | 生成の test 10 件、PG 18 の `sweep_pg` 6 件(下) |
| 4 | P1 は直さない。results に r2 の節 | 済 | この節 |
| 足し | `server.Blobs` に戻しの宣言、既定は戻さない。宣言しない app は戻さない test を 1 本 | 済 | `reclaim: Bool`、test `without_reclaim_attached_media_are_not_detached_test` |

## 戻しの宣言 `reclaim`(鷹野の裁定、柏木の P1-1)

- `server.Blobs(store:, record_party:, orphan_hours:, reclaim:, access:)`。`reclaim` は必須の欄(Gleam の構成子に既定は無い)
  - **`reclaim: False`**:述語も `framework/blob_detach` も出さない。`framework/blob_sweep` は B11a の字(付いていない行だけ)、宣言の表に `detach` が無い。付いた媒体は戻らず消えない(★ の表だけが指す媒体を守る)
  - `reclaim: True`:「付いた媒体は Entity の `Blob` の欄にだけ在る」の宣言。r1 の戻しと掃除の述語を出す
- 第 78 条も `reclaim: True` の app だけが見る(戻さない app は述語が要らない)
- 前から `Blobs` を書いている所は `reclaim: False` を足した:`test/yumemi_016_d0_decl.gleam`・`yumemi_016_d0_test.gleam`(2 か所)・`yumemi_016_c9_test.gleam`。fixture `gen/fixtures/blobs` は `reclaim: True`

## 述語の組み方(P0-1)

- Entity の型を source から辿る(`reader.shape_in` で欄の注釈を TypeShape にし、record は `reader.record_of`、alias は `find_type_alias`)。
  `FieldDef` は `Option`・`List` を潰して持つので使わない。関係(`Has` ほか)と `Derived` の Property は見ない
- `Blob` の在る所を「型紙」にする:`Key`・`Member(欄, …)`・`Each(…)`。`Option` は型紙に出ない(値か null)。形は codec の `encode` に合わせた
  - 欄が `key` か `value` の 1 つだけの record は `encode` が中の値に潰すので、型紙も潰す
  - Gleam の JavaScript が `$` を付ける欄の名(`then`・`constructor`・`prototype`)は `then$` で書く(scratchpad で Gleam に吐かせて確かめた)
- 列の形ごとの述語:
  - text の列で型紙が `Key`(`Blob`・`Option(Blob)`・alias `= Blob`):`t."c"=b.key`
  - jsonb の列(`List(…)`、`entity/*` の別 module の record):`t."c" @> <型紙の jsonb>`。`List(Blob)` は r1 と同じ字 `jsonb_build_array(b.key)`
  - **text の列で一番外が record**(同じ module の record の欄は text の列になる ── `cover: Cover` の verb は `$5` で `::jsonb` が無い):
    driver(pg の `prepareValue`)が object を JSON の字にして入れるので、`t."c"::jsonb @> <型紙>`
  - `storage` の `Split`:欄が `Blob`・`Option(Blob)` の列だけ `=`、割らない欄は書かれないので見ない
  - `storage` の `Array`(`text[]`):`b.key=ANY(…)`
- fixture の Tag に `cover: Cover`・`covers: List(Cover)`・`banner: Option(Banner)`(`Cover(image: Blob, alt: String)`、`Banner = Blob`)を足し、生成し直した。今の述語:

```
… OR EXISTS(SELECT 1 FROM app.tag t WHERE t."cover"::jsonb @> jsonb_build_object('image',b.key))
  OR EXISTS(SELECT 1 FROM app.tag t WHERE t."covers" @> jsonb_build_array(jsonb_build_object('image',b.key)))
  OR EXISTS(SELECT 1 FROM app.tag t WHERE t."banner"=b.key)
```

## 使った条の番号

- **第 78 条 媒体の戻し**(exit 4、`stop.Conflict`)。`reclaim: True` で、`Blob` の在る所を述語にできない欄:
  - 構成子が 2 つ以上・欄に名の無い・opaque・型引数のある型の中、組の中、型引数のある alias の中、自分を欄に持つ record の中
  - text の列に key の字でも JSON の object でもなく入る(alias `= List(Blob)` は driver が SQL の配列の字にする)、その他の SQL の型の列
  - `storage` の `Split` の列の奥(列に JSON の字で入る)・`Split` が record の欄でない・`Text`・`text[]` でない `Array`
  - Durable Object の器の Entity
- framework の型(`yumemi/*`、`er.Key(E)` ほか)の型引数は値を持たないので見ない
- 第 79 条は使っていない

## DDL

- 無し。`db/framework/blob.sql` の字は変わらない

## 生成物の差

- `gen/fixtures/blobs`:Tag の欄を足した分(43 file、verb・codec・draft・query ほか)と `sql.mjs` の述語、各 file の input の hash。生成器で生成し直した(手で直していない)
- 宣言しない 36 fixture:比べていない。`blobs` の出力は `app.server.blobs` が `Some` の app だけで変わり、他の差は `blobs.queries`・`spec_js` の引数(units)と `verb.sql_type_field` の `pub` だけ

## 走らせた test(`node build/parent/run-module.mjs <module>`)

- `yumemi_016_b11b_test`:**10 passed, 0 failures**(`build/b11b_r2_t1.txt`)。r2 で足した・変えた:
  - `live_references_come_from_entity_blob_fields_test`:述語に cover・covers・banner(r1 の 3 つに足した)
  - `nested_records_build_json_templates_test`:別 module(`widget.Extra`)の record・record の中の `List(record)`・`Option(alias)`・`then$`・`Pin(key: Blob)` の潰し
  - `without_reclaim_attached_media_are_not_detached_test`:`reclaim: False` は `blob_detach` も `b.key` の述語も無く、掃除は B11a の字、`detach` が無い
  - `unreadable_blob_places_stop_generation_test`:alias `= List(Blob)`・構成子 2 つの型・組で exit 4 と第 78 条の字。同じ alias でも `reclaim: False` は exit 0
- `yumemi_016_b11a_test` 14 passed・`yumemi_016_d0_test` 7 passed・`yumemi_016_c9_test` 6 passed(`build/b11b_r2_yumemi_016_*.txt`)
- **PG 18**(`build/pg18_r2` に使い捨ての cluster、port 55418。流した後に止めて消した):
  - `B11B_PG_PORT=55418 node test/yumemi_016_b11b_check.mjs sweep_pg` **6 ok**(`build/b11b_r2_pg.txt`)。表に `cover text`・`covers jsonb`・`banner text` を足した
    - 戻しは外れた 6 つ(`old_g`・`old_c`・消した行の `gone_icon`・`gone_g`・`gone_cover`・`gone_c`)だけを返し、`cover.png`・`c1.png`・`c2.png`・`banner.png`・`cover_b.png` は付いたまま
    - `orphan_hours` の後の掃除は外れた 6 つと `fresh` を消し、record・`List(record)`・alias の媒体は残る
  - 足しの確かめ(`build/b11b_r2_pg_extra.txt`):入れ子の型紙(`then$`・`rows[].images[]`・`rows[].extra.poster`)の `@>` が当たり、無い key は外れる。B11a の字の掃除は付いた行を消さない

## 気づいた事(直していない)

- 自分を欄に持つ record を Entity に置くと、生成器の `emit/codec.gleam`(`annotation_of`)が `Maximum call stack size exceeded` で落ちる(前からの不具合)。第 78 条の「自分を欄に持つ record」はそこまで届かないので、test に入れていない
- 同じ module の record の欄は text の列で、`List(record)` の verb の口の型が `covers: entity_tag.Cover`(`List` が落ちる)と生成される(fixture の `verb.gleam`)。前からの生成。r2 の述語は列の中身(text は JSON の字・jsonb)に合わせただけ
- P1-2(Lambda の raw_body の上げ口)は触っていない

## 確かめていないこと(r2)

- driver(`@neondatabase/serverless`)が text の穴に渡した record の object を JSON の字にすること。pg の `prepareValue` の振る舞いとして置いた。node_modules に package が無く、中身を見ていない
  - text の列に JSON でない字が入った行があると、`::jsonb` で戻しと掃除の文が error になる(消さない側に倒れ、掃除が止まる)
- `storage` の `Split`・`Array`・Durable Object の器の Entity の述語と第 78 条の字は、生成で回していない(コードを読んだだけ)
- 宣言しない 36 fixture の golden の比べ、root の `gleam test`

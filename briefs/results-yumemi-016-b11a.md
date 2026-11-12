# results yumemi-016-b11a ── 媒体の置き場と認可(`Blobs`・`BlobAccess`)、Lambda の S3 の口と presign

便: yumemi-016-b11a(branch `impl/016-b11a`、基点 `release/0.16.0` の `a30c70d`)
実装: 真壁[IM](Claude Opus、claude-makabe)、2026-11-13

## 1〜7 の充足

| # | 項 | 状態 | 証拠 |
|---|---|---|---|
| 1 | 契約 `blobs`(get・put・delete・list)。Workers は R2 の binding、Lambda は S3 の API(endpoint は env で S3 にも R2 の S3 互換の口にも)。`Target.blobs`、`targets.json` の env の表 | 済 | `server/blobs.mjs`(`r2Store`・`guarded`)、`server/aws/s3.mjs`、`target/env.mjs`・`target/lambda.mjs` の `blobs(store)`、`emit/blobs.gleam` の `env_rows`。check `s3`・`r2`・`targets` |
| 2 | C3 の P1-4 を直してから S3 の presign(GET・PUT、期限付き)。値が botocore と同じ | 済 | `server/aws/sigv4.mjs` の `sign`・`presign`。botocore 1.44.0 の値 20 件(下の「presign の値の確かめ」) |
| 3 | `BlobAccess(kind, service, fields)` への差し替え。`kind` の URL の `:id` の行を閲覧者で `service` を読み、`fields` に key が在るときだけ返す。読めなければ 404 | 済 | `server.gleam`・`gen/model.gleam`・`gen/reader/server.gleam` の `BlobAccess` の所だけ。`http.mjs` の `mediaRead`。check `read` |
| 4 | 記録と掃除(上げた party の記録・付かない媒体を消すまでの時間)。掃除は framework の掃除と同じ起床。DDL | 済 | `blobs.mjs` の `portBlobs`・`attachBlobs`・`sweepBlobs`、`cron.mjs` の `purgeIdempotency` の 1 か所、`db/framework/blob.sql`(下の `## DDL`)。check `record`・`sweep` |
| 5 | 待ちの行を外す。条は第 73 条から | 済 | `reader/server.gleam` の `blobs(Blobs)` の行を外した。第 73 条(下)。**並ぶ便も番号を取るので、merge の順で振り直す** |
| 6 | test:両方の指し先の偽の置き場で get・put・delete・list、presign の値、読む権利の無い媒体が 404、掃除。宣言しない fixture の生成物と振る舞いが基点と同じ(golden) | 済 | `test/yumemi_016_b11a_test.gleam`(11 件)・`yumemi_016_b11a_check.mjs`(6 種 66 件)・`yumemi_aws_test`(65 件)。golden は全 fixture 1051 件が基点と 1 字も違わない(下) |
| 7 | root の `gleam test` | 済(module ごと、下の「test の数」) | `build/b11a-mod-results.txt`・`build/b11a-root-test.txt` |

## 契約 `blobs` の形

`Target.blobs` は `(store: string) => BlobStore|null`(置き場の env の名を受ける ── 宣言の `store` を runtime が渡す)。`BlobStore`(`target.mjs` の typedef):

- `get(key)` → `{body: Uint8Array, contentType, size, etag}` か null(無い key)
- `put(key, body, {contentType})`・`delete(key)`(無い key も成功)・`list({prefix, cursor, limit})` → `{keys: [{key, size, uploaded}], cursor}`
- `presign(method: 'GET'|'PUT', key, {expires})` → 期限付きの URL。Lambda(S3)だけで、Workers(R2 の binding)は null
- 落ちた口は `TargetError('blobs_unavailable')`(503、`connector: 'target'`)。入口の応答は今の写しで 503 `upstream_unavailable`

| 指し先 | 置き場 | env |
|---|---|---|
| Workers | R2 の binding `<store>` | `<store>`(binding) |
| Lambda | S3 の REST(SigV4、S3 の規則) | `<store>`(bucket の名)・`<store>_ENDPOINT`(任意、在れば path-style ── R2 は `https://<account>.r2.cloudflarestorage.com`)・`<store>_REGION`(任意、既定 `AWS_REGION`、R2 は `auto`)・秘密 `<store>_ACCESS_KEY_ID`・`<store>_SECRET_ACCESS_KEY`(任意、両方で R2 の API token の鍵、無ければ実行ロールの一時の鍵、片方だけは `blobs_unavailable`) |

`Blobs` の注記(`server.gleam`、D0)の「Lambda は S3 の bucket の名」に合わせ、Lambda の bucket は env `<store>` の字にした。endpoint の無い S3 は AWS の virtual-hosted(`https://<bucket>.s3.<region>.amazonaws.com/`、us-east-1 は `s3.amazonaws.com`)で、URL の形は botocore の `addressing_style` virtual・path と同じ。

## presign の値の確かめ

`test/fixtures/make_sigv4_botocore.py` に足して botocore 1.44.0(`~/.cache/yumemi-c3-venv`)で作り直した(`sigv4_botocore.json`)。**前からの `sign` 7 件と `ports` 5 件は作り直しても 1 字も変わらない**(比べて確かめた)。

- C3 のゲート 2 の P1-4 の 5 件(`sign` の後ろ):query の `+`(`a=1+2&b=c%20d`)、`*`・`%7E`・`~`、path の `//`(`/a//b///c/`)、`user-agent` と `x-amzn-trace-id`(署名から外す)、値の無い query(`?flag&b=`)。直し方は botocore に揃えた:query は送る形の字のまま並べ(符号にし直さない)、S3 以外の path は空の区間と `.` を畳んでから区間ごとに符号にし直し、`user-agent`・`expect`・`transfer-encoding`・`x-amzn-trace-id` を署名しない
- S3 の署名 3 件(`S3SigV4Auth`):path を正規化せず二重に符号にしない(`post//a%20b%2Bc.png`)、PutObject の content-type、R2 の `auto` の ListObjectsV2
- presign 5 件(`generate_presigned_url`):virtual-hosted の GET(session token あり、key に空白と `+`)・PUT、token 無しの us-east-1(key に `~` と `*`)、R2 の path-style の GET(日本語の key)・PUT(`//` を含む key)
- 結果:`yumemi_aws_check.mjs` の 65 件が全部 ok(`sign` 12・`s3` 3・`presign` 5 ほか)。presign の query の並びと符号(X-Amz-Algorithm・Credential・Date・Expires・SignedHeaders・Security-Token、最後に Signature)まで URL の字で一致

## 認可の形

- 口:`<入口の prefix>/_yumemi/media/<kind>/<id>/<key>` の GET と HEAD(`server.blobs` を宣言した app だけ、`http.mjs` の検査 2 で `_yumemi/live` と同じに拾う)。key は残り全部(`/` を含む、`%2F` も同じ key)
- 段:入口・origin・browser・session の段はそのまま通り(`s.resolved` が閲覧者)、検査 8(decode)・9(judge)は飛ばし、検査 10 で `mediaRead`
- 読み:`BlobAccess` の `kind` の行の `service`(読みの Service)を、URL の `<id>` を Args の 1 つ目の欄にして、閲覧者の allow の句(judge と同じ組み方)で `invoke`。返りを `apiEncode` して `fields` のどれか(字か字の並び)に要求の key が在るときだけ、置き場の `get` を返す(`cache-control: private, max-age=60`・`x-content-type-options: nosniff`・ETag と `If-None-Match` の 304)
- **404 に畳むもの**(本文はどれも `{"code":"not_found"}`):種類が無い、Service が読みでない・無い、allow が閲覧者に通らない、id が Args に読めない、Service の業務の失敗(Fail・RAISE P0001・4xx の投げ)、欄に key が無い、置き場に無い、path の符号が壊れている。**503 のまま**:Service の内部の失敗(`request.unavailable` の 1 行)、置き場の落ち
- 宣言の無い app は口が無い(route の照合に落ちて今までどおり)

musearch の `GET /api/media/:kind/:id/:key`(`post_blob_hooks.mjs` の `attachedPostMediaRead`)は、入口 `/api` なら `GET /api/_yumemi/media/:kind/:id/:key` になる(URL が変わる。追随便で面の組み立てを替える)。成人の申告(`NeedsDeclared`)は Attached の役で、この口には掛からない(下の「確かめていないこと」)。

## 記録と掃除

- 記録:★ の Attached の口に `x.blobs` を渡す(宣言した app だけ)。`x.blobs.put(body, {contentType, prefix, extension?})` が key `<prefix>/<uuid>.<ext>` を作り、`framework/blob_record`(key・`record_party` なら上げた party・時刻)を置き場より先に書いてから置く(musearch と同じ順 ── 行だけ残っても媒体が無いだけで掃除が消す)。`get`・`delete`・`list`・`presign` は置き場のまま
- 付いた印:書きの Service の Args の `Blob`(`Option`・`List` の中も)の key に、Service を走らせる前に `framework/blob_attach`(`record_party` なら上げた party と書く party が同じ行だけ)。Service が落ちても印は残す(消し過ぎより残し過ぎ)。読みの Service・宣言の無い app は立てない
- 掃除:`framework/blob_sweep` が付かないまま `orphan_hours` を過ぎた行を古い順に 100 行まで消して key を返し、その key の媒体を置き場から消す(行が先)。満ちた回はもう 1 回、1 起床で 10 回まで。媒体の消しが落ちたら `{"yumemi":"blobs.sweep_failed","code":…}` を 1 行出して残りを続け、最後に投げる
- 起床:**`cron.mjs` の `purgeIdempotency` の最後の 1 行**(`sweepBlobs` を呼ぶ)。冪等キーの掃除は両方の殻がどの式の起床でも呼ぶ(`Lambda` を宣言した app は起床の鍵を取った起床だけ)ので、殻(`back.gleam`)を触らずに同じ起床に乗る。掃除の宣言は生成の `http_runtime.mjs` が `http(spec)` に渡す `blobs` を `blobs.mjs` が覚える(1 つの束に 1 つの app)
- `post_blob.mjs` の「付いた」の判定(`attachedSql`、app の表の jsonb を見る)は FW では「書きの Args に `Blob` として来た」に替えた。app の SQL を FW が組まずに済む代わり、★ が Service の Args を通さず key を書く道(移しの SQL など)の key は付いた印が立たない(下の「確かめていないこと」)

## DDL

- path:`db/framework/blob.sql`(`blobs` を宣言した app にだけ出す。fixture `gen/fixtures/blobs/db/framework/blob.sql`)
- 表 `framework.blob`:`key text NOT NULL`(主キー `blob_pkey`)・`party text`(`record_party` でなければ NULL)・`created_at timestamptz NOT NULL`・`attached_at timestamptz`(付いた時刻、NULL は付いていない)
- 索引 `blob_unattached ON framework.blob (created_at) WHERE attached_at IS NULL`(掃除の引き)
- SQL の既定(`sql.mjs`):`framework/blob_record`(INSERT)・`framework/blob_attach`(UPDATE、`record_party` なら `AND party=$3::text`)・`framework/blob_sweep`(DELETE … RETURNING key)
- schema の全体像への追随:framework の表に `blob` を 1 つ足す(`counter`・`cron_lease` と同じ ▲ の DDL)。musearch の `framework.post_blob`・`framework.image_blob` から移すのは追随便(`kind`・`qr_text`・`upload_id` ほか musearch の欄は持たない)
- staging / production には当てていない(鷹野専管)

## 使った条の番号

- **第 73 条 媒体の置き場(exit 4)**:`orphan_hours` が 1 未満、`access` の `kind` が `[a-z][a-z0-9_]*` でない・2 つ以上、`service` が無い・読みの Service でない・Args が欄を持たない、`fields` が空・重なる・Service の `Out` の欄に無い(`Out` が欄を持つ 1 構成子の record でない)。置き場の env の名の形と Lambda の名との重なりは既存の第 62 条、他の宣言の env の名との重なりは第 69 条(`declared_env_rows` に 5 つの名を入れた)
- **並ぶ便も番号を取るので、merge の順で振り直す**

## 生成物の差の一覧

- 宣言しない app:**全 fixture(36 個)の生成物 1051 件(file と診断)が基点 `a30c70d` の生成器と 1 字も違わない**(基点の worktree で build した生成器と並べて比べた。scratchpad の `dump.mjs`)。test `undeclared_app_has_no_blobs_test` は lambda_target の 5 file を commit した字と比べる
- 宣言した app(新しい fixture `gen/fixtures/blobs`、lambda_target に `blobs` と読みの Service `article_media` を足した):
  - `src/gen/http_runtime.mjs`:`const blobs={store:'MEDIA',recordParty:true,orphanHours:24,access:[…]};` と `http({…,blobs})`
  - `src/gen/sql.mjs`:`framework/blob_{attach,record,sweep}` の 3 つ
  - `db/framework/blob.sql`:新しい
  - `src/gen/targets.json`:env の表に `MEDIA`・`MEDIA_ENDPOINT`・`MEDIA_REGION`(vars)・`MEDIA_ACCESS_KEY_ID`・`MEDIA_SECRET_ACCESS_KEY`(secret)
  - 殻(`shell.mjs`・`shell.lambda.mjs`)は宣言に依らず変わらない(掃除は `purgeIdempotency` の中)
- 生成の待ちの行 `server.gleam: blobs(Blobs) を宣言した ── 生成器の不足:0.16.0 の便 B11a で入る` は出なくなった(D0 の test の数を 7 → 6)

## 触った file と列

- 列 D の 3 file は `BlobAccess` の所だけ(裁定どおり)。`Blobs` の型と注記は触っていない
- 列 S:`target.mjs`(typedef)・`target/env.mjs`(1 行と import)・`target/lambda.mjs`(`blobs` の欄)、`cron.mjs` は `purgeIdempotency` の 1 か所と import。`back.gleam` は shell の外の 2 つの並び(SQL の既定と ▲ の file の並び、`blobs.queries`・`blobs.files`)に 1 行ずつと import だけで、shell の字は触っていない
- 列 H:`http.mjs`
- 列 A 相当(新しい):`server/blobs.mjs`・`server/aws/s3.mjs`・`gen/emit/blobs.gleam`、`aws/sigv4.mjs` の直し
- その他:`emit/http.gleam`(spec の 2 か所)・`reader/cms.gleam`(notes の 1 行)・`targets.gleam`(env の行)

## test の数

- `test/yumemi_016_b11a_test.gleam` 11 件:生成 4(`blobs_are_generated`・`without_record_party_attach_has_no_party`・`regenerated_fixture_matches`(6 file)・`undeclared_app_has_no_blobs`)、第 73 条 1(7 通り)、子の node 6(`s3` 11・`r2` 6・`targets` 16・`read` 20・`record` 8・`sweep` 5、計 66 件 ok)
- `yumemi_aws_test`:52 → 65 件(P1-4 の 5・S3 の署名 3・presign 5)
- `yumemi_016_d0_test`:BlobAccess の差し替えと待ちの行の外しに合わせた
- `yumemi_target_check.mjs`・`yumemi_016_c4a_check.mjs`:「`blobs` は null」の 2 件を「`blobs` は置き場の名を受ける関数で、binding・bucket の env が無ければ null」に直した(B11a で定める欄の仮の縛りだった)
- 単独:`node <scratchpad>/run_module.mjs yumemi_016_b11a_test yumemi_aws_test yumemi_016_d0_test` → **19 passed, 0 failures**(`build/b11a-modules.txt`)
- root の `gleam test`:
  - 1 回目(`build/b11a_test.txt`)は 844 passed, 56 failures。worktree に `node_modules` が無く(esbuild を読む test が全部落ちた)、走っている間に自分で `gleam build` を当てていた。`npm ci` を入れ(`build/b11a-npmci.txt`、workerd の postinstall は install scripts の止めで走っていない)、本当の落ち 3 つ(`yumemi_target_test`・`yumemi_016_c4a_test` の「blobs は null」、`yumemi_016_c9_test.clause_69_declared_names_test` の「blobs の store」の出どころの字)を直した
  - 2 回目(`build/b11a-root-test.txt`)は 590 秒の timeout で切れた(`Framework checks passed: 25 groups` までは出た)。前例どおり module を子の node で 1 つずつ回した:**59 module、897 passed, 3 failures**(`build/b11a-mod-results.txt`)
  - 落ちた 3 つは単独で回し直して通った:`yumemi_016_k1a_test` 26/0・`yumemi_016_y0_test` 4/0・`yumemi_live_test` 4/0 を 2 回(`build/b11a-live-rerun{1,2}.txt`)。Hex の rate limit の落ちは無かった
  - 1 回の `gleam test` を通しきってはいない

## README に足す文の案

> **媒体の置き場と認可(`blobs`)。**`pub const blobs: server.Blobs = server.Blobs(store: "MEDIA", record_party: True, orphan_hours: 24, access: [server.BlobAccess(kind: "post", service: "post_read", fields: ["images"])])` を `src/server.gleam` に書くと、framework が置き場を読み書きし、`<入口の prefix>/_yumemi/media/<kind>/<id>/<key>` で媒体を配ります。配るのは、`kind` の行を閲覧者として `service`(読みの Service、Args の 1 つ目が id)で読めて、返りの `fields` のどれかに key が在るときだけで、それ以外は全部 404 です。置き場は Workers では R2 の binding `MEDIA`、Lambda では env `MEDIA` の S3 の bucket(`MEDIA_ENDPOINT` を置けば R2 の S3 互換の口にも向けられます)。★ の Attached の口は `x.blobs.put(bytes, {contentType, prefix})` で上げると、上げた party と時刻が `framework.blob` に残り、`Blob` の Args を持つ書きの Service に渡らないまま `orphan_hours` を過ぎた媒体は cron の起床で消えます。Lambda では `x.blobs.presign('GET' | 'PUT', key, {expires})` が期限付きの URL を返します。表の DDL は生成の `db/framework/blob.sql` です。

## 確かめていないこと

- AWS と R2 の実機(偽の HTTP と偽の binding だけ)。R2 の S3 互換の口が botocore の path-style の presign をそのまま受けるかは実機で見ていない
- 付いた印は Service の前の autocommit の 1 文で、Service の transaction の中ではない。掃除が行を消した直後に同じ key を書く要求が来ると、書いた行が置き場に無い key を指す(`orphan_hours` ちょうどの競合。musearch は 23 時間と 24 時間の窓の差で避けていた)。★ が Args を通さず key を書く道は付いた印が立たず、`orphan_hours` の後に消える
- `record_party` は「上げた party と書く party が違う key には印を立てない」までで、他人の key を書く要求を断ってはいない(musearch の `postBlobsOwned` の断りは追随便で ★ に残すか、FW の検査にするかの判断が要る ── 贄川さん・鷹野さんに確認が必要な設計の点として残す)
- 掃除の宣言は module の中の 1 つの値(`declareSweep`)で、1 つの束に 2 つの app の `http(spec)` が在る形は考えていない
- 媒体の読みの口は Attached の役(`NeedsDeclared` の成人の申告ほか)を掛けない。musearch の `post_media_read` の成人の申告は、追随便で口を移すときに要る(宣言の足しが要る ── 列 D の型)
- Range(206)・variant(`?v=`)・縁のキャッシュは持たない(B11c)。本文は 1 回で読む(20 MiB の上限の内)
- Lambda の `x.env` の写しを `targetOf` に渡す道(`cron.mjs` の `purgeIdempotency` に Lambda の殻が `env:t` を渡す)で `blobs` が引けることは、子の node の `targets` では Target を直に使って見た。生成の殻を通した起床で掃除が走ることは、殻を node で起こす test を書いていない(`purgeIdempotency` を直に呼んで見た)

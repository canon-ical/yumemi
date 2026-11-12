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

---

# r2 ── 媒体の読みを Service の門に通す(P0-1)、付いた印を書きの transaction の中で確かめる(P1-1)、媒体の応答を閉じる(P1-2)ほか

便: yumemi-016-b11a r2(BRIEF `briefs/BRIEF-yumemi-016-b11a-r2.md`、基点 `21b6681`)
実装: 真壁[IM](Claude Opus、claude-makabe `--p0`)、2026-11-13

## 1〜7 の充足

| # | 項 | 状態 | 証拠 |
|---|---|---|---|
| 1 | P0-1 媒体の読みを検査 7・8・9・天井に通す | 済 | `http.mjs` の検査 2(媒体の口)・8(decode)・9(judge)・`mediaRead`。check `gates` 7 件・`read` 24 件 |
| 2 | P1-1 の 1・2 付いた印を書きの transaction の中で確かめる | 済 | `blobs.mjs` の `claimBlobs`・`emit/blobs.gleam` の `framework/blob_attach`。check `record` 12 件、PG 18 で `claim_pg` 10 件 |
| 3 | P1-2 媒体の応答を閉じる・presign の PUT は content-type を署名 | 済 | `mediaRead` の header、`sigv4.mjs` の `presign` の `headers`・`s3.mjs` の `presign`。botocore の値 1 件足し(`presign-put-content-type`) |
| 4 | P1-4 空・`.`・`..` の区間の key を両方の口で断る | 済 | `blobs.mjs` の `checkKey`(`r2Store`・`s3Store` の get・put・delete・presign)。check `s3`・`r2` |
| 5 | P1-5 第 73 条で `fields` の型を見る | 済 | `emit/blobs.gleam` の `blob_field`。gleam `clause_73_test`・`clause_73_field_types_test` |
| 6 | P2 4 つ | 済 | 下の「P2」 |
| 7 | check の全 case・aws の check・gleam の 2 module | 済 | 下の「確かめたこと」 |

## P0-1 媒体の読み

- 検査 2:`<prefix>/_yumemi/media/<kind>/<id>/<key>` の `kind` から `BlobAccess` を引き、**その入口の `routesFor`(直に呼べる Service の候補)から** `service` の record を引いて `s.record` に置く。`s.pathArgs` は Args の 1 つ目の欄に `<id>`。record が無い・読みでない・Args が無い・★ の `route_skip` が外す・key の形が外れる(P1-4)は 404
- 検査 7(入口 `entry`・`entries`・入口の主体の集合)・8(decode。媒体の口は path の id だけを Args にし、query は読まない ── `?id=` で行を替えさせない。読めない id は r1 と同じ 404)・9(judge:`consentDeclared`・★ の `judge`・allow・`phaseGates`・`needs_declared`・`unmetRequirement`)が直に呼ぶときと同じに当たる。`mediaRead` は `challenged` と `quota` を通してから `invoke(s)`(Service の 5xx は `quotaReturned` が数えを戻す)
- **振る舞いの差(r1 から)**:allow が閲覧者に通らない媒体は 404 → **403 `forbidden`**(直に呼ぶときと同じ。閲覧者の状態で決まり、行の在る無しは漏らさない ── ゲート 2 の判断と同じ筋)。API key の入口にだけ口の在る Service を session の入口の媒体の口から読む道は、r1 では 200 で配っていた(`routesFor` を通らず credential を見ていなかった)のを 404 にした。Service の業務の失敗・欄に無い・置き場に無いは r1 のまま全部同じ 404
- 確かめ:check `gates` は柏木の probe の 3 件(`Declared("adult")`・`phaseGates`・`entry: "admin"`)と ★ の `judge`・allow の 5 通りで、媒体の口と直の呼び出しが同じ status と同じ本文(`{"code":"declaration_missing","declaration":"adult"}` ほか)、どれも Service を走らせない。天井(`quotas` に `note_media`)は party の超えが 429 `exhausted`、匿名が 429 `unidentified`
- **直す前の形で 200 になること**:build の写しの `http.mjs`・`blobs.mjs`・`cron.mjs`・`aws/*.mjs` を r1(`6527524`)の字に戻して同じ check を回した → `gates` は 7 件 NG(3 件の probe と ★ の judge は `{"viaMedia":[200,"ONE"],…}`、天井は 2 本とも 200、allow は 404)。`read` の「API key の入口にだけ在る Service」も r1 は `{"status":200,"text":"ONE"}`

## P1-1 付いた印(書きの transaction の中)

- 書きの前の autocommit の 1 文(`attachBlobs`)はやめた。`claimBlobs(config, s, keys, statement)` が `s.db` を包み、**Service が次に送る transaction の lock の文の後に `framework/blob_attach` の 1 文を足す**。commit した後は足さない(enqueue の後の transaction に入らない)。40001 のやり直しと ★ の `db_error` の走らせ直しは同じ包みを通るので、落ちた transaction の後も足す。足した文の返りは取り除いて runtime に返す(runtime は返りを文の順で読む ── 作った行の order)。Service が返ったら包みを閉じる
- 文(`record_party`):`WITH held AS (SELECT key FROM framework.blob WHERE key=ANY($1) AND attached_at IS NULL AND created_at>$3 AND party=$4 FOR UPDATE), attached AS (UPDATE … SET attached_at=$2 WHERE key IN (SELECT key FROM held) RETURNING key) SELECT framework.require_rows(CASE WHEN count(*)=cardinality($1) THEN 1 ELSE 0 END,'blob_not_found') FROM attached`。$3 は `at − orphan_hours`(掃除の境と同じ式)。`record_party: False` は `party` の条件だけ無い
- 外れれば RAISE(P0001 `blob_not_found`)で書きごと取り消し、入口は業務の失敗 `blob_not_found`(status は B13 の表 → 既定 422)
- runtime.mjs(r1 で触っていない file)は触らずに、`db` の包みで transaction に入れた。musearch の `claimPostBlobsStatements` と同じく 1 つの transaction の中で確かめと書きが揃う
- 確かめ(PG 18.6、scratchpad の使い捨ての cluster、`node test/yumemi_016_b11a_check.mjs claim_pg`):本人の未付着・期限内の 2 key は書きと一緒に付く/他人の key・付いた key・期限の過ぎた key・行の無い key・良い key と悪い key の混ざりは `ERROR: blob_not_found` で書きも取り消し(良い key も付かない)/書きが一意の制約で落ちると印も立たない/別の party の書きは付けられない/並んだ 2 本は 2 本目が 1 本目の lock を待ち(≥ 0.9 秒)、1 本目の commit の後に断られる。**10 件全部 ok**(`build/b11a-r2-check-claim_pg.txt`)。`record_party: False` の形(party の条件を除いた文)も同じ PG で PREPARE・EXECUTE して付くことを見た
- 気づいた点(直していない):
  - **付いた key をもう一度送る書きは断られる**(「まだ付いていない」の条件)。編集の画面が既存の画像の key を `Blob` の Args でもう一度送る Service は `blob_not_found` になる。BRIEF の条件どおりにしたが、編集の Service は既存の key を `Blob` 以外の型で受けるか、新しい key だけを `Blob` にする必要がある(追随便で musearch の編集の Service を見るとき要る)
  - Service が `reject` の verb で業務の失敗を書く transaction にも同じ 1 文が入る(`makeContext` が同じ `state.db` を使う)。悪い key なら業務の失敗が `blob_not_found` に替わり、良い key なら付く(行から参照されない媒体が残る ── 残し過ぎの側)
  - `framework/blob_attach` を ★ の SQL で上書きした app は、穴が 3 つから 4 つ(`$3` が境の時刻、`$4` が party)に変わる。今 ★ で上書きしている app は無い(B11a で足した既定)
  - `framework.require_rows` に依る(生成の verb の CAS・B2b の checks と同じ関数。`blob.sql` には足していない ── 下の DDL)

## P1-2 媒体の応答と presign の PUT

- 媒体の応答(200・304・HEAD)に `content-security-policy: default-src 'none'; sandbox`・`x-content-type-options: nosniff`(r1 から)・`vary: Cookie`(P2)
- presign:`sigv4.presign` が `headers` を受けて host と一緒に署名する(`X-Amz-SignedHeaders=content-type%3Bhost`)。`s3Store.presign('PUT', key, {expires, contentType})` は `contentType` を必ず受け(無ければ `content_type_missing`)、`content-type` を署名する。GET は今までどおり host だけ
- botocore 1.44.0 で `generate_presigned_url('put_object', Params={…, 'ContentType': 'image/png'})` の値を 1 件足した(`presign-put-content-type`)。作り直した `sigv4_botocore.json` の `botocore`・`sign`・`s3`・`ports` は 1 字も変わらず、`presign` の前の 5 件も URL が同じ(足したのは `input.contentType: null` の欄)。`yumemi_aws_check.mjs` は **66 件全部 ok**(65 → 66)

## P1-4・P1-5

- `checkKey`(`blobs.mjs`):空でない字で、`/` で割った区間に空・`.`・`..` が無い。外れれば `code: 'invalid_key'`(`guarded` は 503 に包まない ── 呼び手の誤り)。`r2Store` と `s3Store` の get・put・delete、`s3Store.presign` で見る。媒体の読みの口は検査 2 で同じ形を見て 404。check:7 つの形 × 3 つの口で全部 `invalid_key`、置き場に 1 回も届かない(S3 は fetch 0 回、R2 は binding 0 回)
- 第 73 条:`fields` の欄の型が `Blob`・`List(Blob)`・`Option(Blob)`(`blob.Blob`・`option.Option(Blob)` の書き方も)でなければ「access の "a" の欄 slug の型が Blob・List(Blob)・Option(Blob) でない(Service article_media の Out)」。`List(List(Blob))`・`Option(String)` も止める

## P2

- `s3.mjs` の `put`(と `r2Store.put`・★ の `x.blobs.put`)は本文が字・`Uint8Array`・`ArrayBuffer` でなければ `invalid_body`(`Blob`・stream・数・null)。`ArrayBuffer` は bytes のまま置く。R2 の binding も同じに断るのは、Workers だけで通る ★ を作らないため(BRIEF は s3 だけを書いていたが、両方の口を揃えた)。`x.blobs.put` は記録の行より先に本文を見る
- 媒体の応答に `vary: Cookie`
- 掃除で媒体を消せなかったときは `{"yumemi":"blobs.sweep_failed","code":…}` の 1 行で key を含まない(r1 のまま)。**行は先に消えているので、消せなかった媒体は行も log も無く二度と追えない**(置き場の側の生涯の決まりで消す)── `sweepBlobs` の注記に足した
- `purgeIdempotency` は宣言の無い app で `targetOf(env)` を組まない(`sweepDeclared()`)

## DDL

- **無し(表・索引は r1 のまま)**。`db/framework/blob.sql` の字は変わらない(regenerated の test で比べた)
- 変えたのは SQL の既定 `framework/blob_attach` の文だけ(上の P1-1)。この文は `framework.require_rows(bigint, text)` を呼ぶ ── 生成の verb の CAS と B2b の checks が既に依る関数で、app の ▲ の schema が持つ(fixture `notes`・`quota`・`challenge` の `db/schema.sql` と同じ)。`blobs` を宣言する app の DB に無ければ、付いた印の文が落ちて書きが 503 になる
- staging / production には当てていない

## 確かめたこと

- `node test/yumemi_016_b11a_check.mjs <case>`:`s3` 17・`r2` 9・`targets` 17・`read` 24・`gates` 7・`record` 12・`sweep` 5 件、全部 ok・NG 0(`build/b11a-r2-check-<case>.txt`)。`claim_pg` 10 件 ok(PG 18.6、gleam の test からは呼ばない ── `B11A_PG_HOST`・`B11A_PG_PORT`・`B11A_PG_USER` を渡して手で回す)
- `node test/yumemi_aws_check.mjs`:66 件 ok・NG 0(`build/b11a-r2-aws-check.txt`)
- gleam module(子の node で `*_test` を順に呼ぶ):`yumemi_016_b11a_test`・`yumemi_aws_test` → **14 passed, 0 failures**(`build/b11a-r2-modules.txt`)。r1 で触った `yumemi_target_test`・`yumemi_016_d0_test`・`yumemi_016_c4a_test` も **9 passed, 0 failures**(`build/b11a-r2-mod-others.txt`)
- golden:今の生成器で全 fixture(37 個)を生成し、基点 `a30c70d` の生成器の出力(r1 の scratchpad の `base.json`)と比べた → **宣言しない fixture の 1051 件は 1 字も違わない**。`gen/fixtures/blobs` は生成し直して `sql.mjs`(付いた印の文)・`build.mjs`・`targets.json`(input の hash)の 3 file だけが変わった
- `gleam build`:警告は既存の `secret.gleam` の 1 件だけ

## 確かめていないこと

- root の `gleam test` は回していない(BRIEF のとおり)
- AWS・R2 の実機。content-type を署名した presign の PUT を R2 の S3 互換の口が受けるか(botocore と同じ URL であることまで)
- Neon の HTTP の transaction での付いた印の文(PG 18 の BEGIN … COMMIT で見た。Neon の `sql.transaction` も 1 つの transaction で順に流す前提)
- P1-1 の 3(行から外した媒体・消した行の媒体を掃除で拾う)と P1-3(presign の PUT の key と記録)は B11b(BRIEF の「しないこと」)
- 媒体の口に `Challenged` の要件を持つ読みの Service を指したとき、`<img>` は token を運べないので 400 になる(直の GET と同じ)。そういう Service を `BlobAccess` に書けないようにはしていない

## 変更の file

`src/yumemi/server/http.mjs`・`blobs.mjs`・`cron.mjs`・`aws/s3.mjs`・`aws/sigv4.mjs`・`src/yumemi/server.gleam`(注記)・`src/yumemi/gen/emit/blobs.gleam`・`gen/fixtures/blobs/src/gen/{sql,build}.mjs`・`targets.json`・`test/yumemi_016_b11a_check.mjs`・`yumemi_016_b11a_test.gleam`・`yumemi_aws_check.mjs`・`yumemi_aws_test.gleam`・`test/fixtures/make_sigv4_botocore.py`・`sigv4_botocore.json`。どれも r1 で触った file

# r3 ── 自分の付いた key の送り直しを通す(P1-1 案 a)、断りの transaction に印を入れない(P1-2)、第 73 条と ★ の口の誤り(P2)

真壁[IM](claude-opus-5-5、`--p0`)、2026-11-13。基点は BRIEF r3 の commit `4595e3e`。ゲート 2(2 回目)は `briefs/gate2-yumemi-016-b11a-r2.md`。

## 1〜5 の充足

| # | 項 | 状態 | どこで |
|---|---|---|---|
| 1 | P1-1 案 a:`record_party` なら同じ party の付いた key を通す。期限は未付着の key だけ。`record_party` でなければ付いた key は断ったまま | 済 | `emit/blobs.gleam` の `framework/blob_attach`。PG 18.6 の `claim_pg` 14 件 |
| 2 | P1-2:`reject` の断りの transaction を `claimBlobs` の包みから外す | 済(**`runtime.mjs` を 1 行触った。下の「BRIEF との差」**) | `blobs.mjs`・`runtime.mjs` の `reject`。check `record` 1 件 |
| 3 | P2-1:第 73 条で、入口の口の無い Service・allow が System だけの Service を止める | 済 | `emit/blobs.gleam` の `access_notes`。`clause_73_routes_test` |
| 4 | P2-2:★ の口の `x.blobs` の `invalid_key`・`invalid_body` は 503 と log の 1 行(値は出さない) | 済 | `blobs.mjs` の `checkKey`・`checkBody`。check `record` 2 件 |
| 5 | check の全 case・aws の check・gleam の module | 済 | 下の「確かめたこと」 |

## P1-1 付いた印の 1 文(案 a)

- `record_party: True` の文:`WHERE key=ANY($1) AND party=$4 AND (attached_at IS NOT NULL OR created_at>$3) FOR UPDATE`、`SET attached_at=COALESCE(attached_at,$2)`
  - 自分の付いた key は、付いていない key と一緒に送っても、`orphan_hours` を過ぎていても通る。付いた時刻は最初のまま
  - 他の party の key は、付いていてもいなくても今のまま `blob_not_found`
  - 全 key の数を `count(*)=cardinality($1)` で見るのは r2 のまま(`attached` は held の全行を返す)
- `record_party: False` の文は **r2 と 1 字も同じ**。持ち主を確かめられないので、付いた key は断る(gleam の test が字を縛る)
- 並んだ 2 本(同じ party・同じ key)は、2 本目が 1 本目の lock を待ち(≥ 0.9 秒)、commit の後に「付いた・同じ party」を見て通る。付いた時刻は 1 本目の値。他の party の 2 本目は断られる
- 掃除の文(`attached_at IS NULL` の行だけを消す)は変えない。付いた行の送り直しが行を古いまま残しても、掃除の対象にならない

## P1-2 断りの transaction

- `claimBlobs` は、包む前の db を `s.unclaimedDb` に置く。runtime の `reject` は `makeContext({...state, db: state.unclaimedDb ?? state.db, …})` で組む。断りの verb の書きには印の文が入らない
- 宣言の無い app・読みの Service・`Blob` の Args の無い書きは `s.unclaimedDb` が無いので、`state.db` のまま(今までと同じ)
- test は本物の `runtime(spec)` の `makeContext(...).reject(...)` を、`claimBlobs` で包んだ state で回し、transaction の文に `framework/blob_attach` が無いことを見る

## BRIEF との差

- **「しないこと:r2 で触った file の外」に対して、`src/yumemi/server/runtime.mjs` を 1 行(と注記 2 行)触った。**
  - 断りの transaction の db は runtime の `reject` が `state.db` から取る。http.mjs・blobs.mjs の中だけで外すには、包みが「断りの transaction か」を見分ける必要がある
  - 見分けられる手掛かりは、audit の文の seed(`seededId(seed,'reject')`)ぐらいだった。runtime の内側の形に依るので、使わなかった
  - 変えたのは `reject` の db の取り方だけで、`unclaimedDb` が無い要求の振る舞いは変わらない。`yumemi_idem_check.mjs server`(本物の runtime の reject を通る)は 75 件 ok・NG 0
  - 受けられなければ戻す。戻すと P1-2 は閉じない
- P2-2 は `invalid_key`・`invalid_body` の `status` を 400 から null にした(`aws/apigateway.mjs` の `invalid_body` と同じ形)。`failure` は内部の失敗として 503 `unavailable` を返し、`request.unavailable` の 1 行(`code` だけ、`message` は null)を出す。presign の引数の誤り(`invalid_method`・`invalid_expires`・`content_type_missing`)は r2 から既に status null で、同じ道

## P2-1 第 73 条

- allow が System だけ:「access の "a" の Service X の allow が System だけ(媒体の口は閲覧者として呼ぶ)」
- どの入口にも口が無い(`Internal`、入口に面が無いなど。`entry.routes(app)` に Service が無い):「access の "a" の Service X がどの入口にも口を持たない(媒体の口は入口の口の Service を引く)」
- System だけの Service はもともと入口の口を持たないので、System の文だけを出す(2 行出さない)

## DDL

- **無し**。表・索引は r1 のまま(`db/framework/blob.sql` の字は変わらない ── `regenerated_fixture_matches_test`)
- 変えたのは SQL の既定 `framework/blob_attach` の `record_party: True` の文だけ。staging / production には当てていない

## 確かめたこと

- `node test/yumemi_016_b11a_check.mjs <case>`:`s3` 17・`r2` 9・`targets` 17・`read` 24・`gates` 7・`record` 15・`sweep` 5 件、全部 ok・NG 0(`build/r3_check_<case>.txt`)
- `claim_pg`:**14 件 ok・NG 0**(PG 18.6、scratchpad の使い捨ての cluster、`B11A_PG_HOST=127.0.0.1 B11A_PG_PORT=55438 B11A_PG_USER=postgres`。`build/r3_check_claim_pg.txt`)。cluster は消した
- `node test/yumemi_aws_check.mjs`:66 件 ok・NG 0(`build/r3_aws_check.txt`)
- gleam module(子の node で `*_test` を順に呼ぶ):`yumemi_016_b11a_test`・`yumemi_aws_test` → **15 passed, 0 failures**(`build/r3_modules.txt`)
- `node test/yumemi_idem_check.mjs server`:75 件 ok・NG 0(runtime の `reject` を触ったので。`build/r3_idem_check.txt`)
- `gen/fixtures/blobs` を生成し直した:`sql.mjs`・`build.mjs`・`targets.json`(input の hash)の 3 file だけが変わった。停止コード 0(★ が `env.MEDIA` に触る警告 1 件は r2 のまま)
- `gleam build`:error 無し

## 確かめていないこと

- root の `gleam test` は回していない(BRIEF のとおり)
- 全 fixture の golden(宣言しない fixture 1051 件)は回し直していない。生成器の変更は `blobs` を宣言した app の分岐の中だけ(`undeclared_app_has_no_blobs_test` は pass)
- Neon の HTTP の transaction での新しい文(PG 18 の BEGIN … COMMIT で見た)
- `record_party: True` で party の無い要求(`s.resolved` が null)の書きは $4 が null で全部断られる(r2 のまま)

## 変更の file

`src/yumemi/gen/emit/blobs.gleam`・`src/yumemi/server/blobs.mjs`・`src/yumemi/server/runtime.mjs`(r2 の外、上の「BRIEF との差」)・`gen/fixtures/blobs/src/gen/{sql,build}.mjs`・`targets.json`・`test/yumemi_016_b11a_check.mjs`・`test/yumemi_016_b11a_test.gleam`

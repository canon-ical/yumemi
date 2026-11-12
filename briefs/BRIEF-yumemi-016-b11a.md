# BRIEF yumemi-016-b11a ── 媒体の置き場と認可(`Blobs`・`BlobAccess`)、Lambda の S3 の口と presign

便: yumemi-016-b11a(branch `impl/016-b11a`、作業木 `~/yumemism_repo/yumemi-016-b11a`、基点 `release/0.16.0` の `a30c70d`)
起案: 鷹野[PDM]、2026-11-13

**真壁さんへ(Opus)。**止め線は経過 2 時間 30 分。commit は `git-as 真壁`。tag・push・publish・`gleam.toml` の version・CHANGELOG・README は触らない。**ゲート 2 は鷹野が起こす。真壁は柏木を起こさない。**DDL を足すなら results に `## DDL` の節を置く(当てるのは鷹野)。

親ゴール: 媒体の置き場の読み書きと「誰がどの媒体を読めるか」を宣言で持ち、Workers でも Lambda でも同じに動く。★ の JS(musearch の `post_blob.mjs`・`post_blob_hooks.mjs` の記録と掃除、`media_keys.mjs`、`http_hooks.mjs` の `attachedBlobCopy`)を書かずに済む。
- 障害: 置き場が Workers の R2 の binding に閉じ、Lambda では読み書きできない
- 障害: 媒体の key を知っている人が、読む権利の無い媒体を読める
- 障害: どこにも付かない媒体が置き場に残り続ける
- 障害: S3 の presign の署名の値が botocore と違い、直の上げ・読みが 403 になる
- 障害: 宣言しないアプリの生成と振る舞いが変わる

## 現在地

- 設計の正典:`~/canonical/tech/_drafts/yumemi-lambda/design.v0.md` の「B11 媒体の一生」「契約の働き 9〜11」と便の割りの B11a の行(先に読む)。置き場の選びと R2 → S3 の写しは利用者の責任(決まったこと、design の 532 行)── FW は S3 の protocol で両方の指し先から読み書きできる口までを持つ
- 型は D0 で置いてある:`server.gleam:405` の `Blobs`、`:416` の `BlobAccess(prefix:, service:)`、`gen/model.gleam:556`、`gen/reader/server.gleam:890`。待ちの行は `blobs(Blobs)`(`"B11a"`)
- **D0 のゲート 2 の P1-1 の裁定(鷹野):**`BlobAccess(prefix, service)` を `BlobAccess(kind, service, fields)` に差し替える ── `kind` は URL の種類の字、`service` は `:id` の行を viewer で読む read の Service、`fields` は key を持つ行の欄。**この 1 つの型に限り列 D の 3 file(`server.gleam`・`model.gleam`・`reader/server.gleam`)を触ってよい**
- AWS の口:`src/yumemi/server/aws/sigv4.mjs`・`call.mjs`(C3)。C3 のゲート 2 の P1-4(`briefs/gate2-yumemi-016-c3.md`):query の `+`・`*`・`%7E`、path の `//`、`user-agent` で botocore と値が違う ── **presign の前に直す**
- 置き換える先の実物(読むだけ):musearch `~/yumemism_repo/musearch`(branch staging)の `api/src/post_blob.mjs`・`post_blob_hooks.mjs`・`media_keys.mjs`・`http_hooks.mjs` の `attachedBlobCopy`

## どこまで

1. 契約 `blobs`(get・put・delete・list):Workers は R2 の binding、Lambda は S3 の API(SigV4、endpoint は env で替えられる ── S3 にも R2 の S3 互換の口にも向けられる)。`Target` の `blobs` に入れる。`targets.json` の env の表に置き場の名・endpoint・bucket を足す
2. C3 の P1-4 を直してから、S3 の presign(GET・PUT、期限付き)を足す。値が botocore と同じになる test(既にある C3 の test の値の作り方に揃える)
3. `BlobAccess(kind, service, fields)` への差し替え(上の裁定)。媒体の読みの要求で、`kind` の URL の `:id` の行を viewer で `service` を読み、行の `fields` に要求の key があるときだけ返す。読めなければ 404(存在を漏らさない)
4. `Blobs` の記録と掃除:上げた party を記録するか、どこにも付かない媒体を消すまでの時間を宣言のとおりに。掃除は今ある framework の掃除と同じ起床で。記録の表が要るなら DDL を `## DDL` に
5. 待ちの行を外す。条を取るなら第 73 条から(並ぶ便も番号を取るので、results に「merge の順で振り直す」と書けば足りる)
6. test:両方の指し先の偽の置き場(R2 の binding・S3 の偽の HTTP)で get・put・delete・list、presign の値、読む権利の無い媒体が 404、掃除。宣言しない fixture の生成物と振る舞いが基点と変わらないこと(golden の比べ)
7. root の `gleam test`。合否は出力の `passed` / `failures` の字で見る。Hex の rate limit で落ちた件は、その module を単独で回し直して通ったことを書く

## しないこと

- 大きな上げ(multipart、B11b)・変換と縁のキャッシュ(B11c)。musearch の JS を消すこと(追随便)。AWS の実機
- 列 R の `runtime.mjs` ほか(B1c が並ぶ)。列 S の `back.gleam` の shell・`outbox.mjs`・`cron.mjs`・`system.mjs`(C10 が並ぶ ── 掃除の起床に要るなら `cron.mjs` の掃除の並びの 1 か所まで、results に書く)。列 F の `gen_ffi.mjs`(F3 がゲート中)
- `server.gleam`・`model.gleam`・`reader/server.gleam` は `Blobs`・`BlobAccess` の所だけ

## 失敗例

- 生成の `.gleam` を直したら生成し直す。committed fixture の生成物を手で直さない。fixture に test 用の symlink を置いたら外してから test を回す

## 返すもの

`briefs/results-yumemi-016-b11a.md`(1〜7 の充足、`## DDL`(要れば)、presign の値の確かめ、認可の形、使った条の番号、生成物の差の一覧、test の数、README に足す文の案、確かめていないこと)。commit は 1〜3 個。

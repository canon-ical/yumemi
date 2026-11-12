# ゲート 2 yumemi-016-b11a(柏木 Opus)

ゲート 2(yumemi-016-b11a、`57d3d7c..6527524`)の所見です。認可の穴が 1 件あるので P0 として返します。依頼が read-only なので P2 も直していません。作業木は `6527524` のまま、`git status --short` は空です。

## P0

**P0-1 媒体の読みの口が、読みの Service に宣言した `requires`・相の門・入口の制限を飛ばす(依頼の 1)**
- 該当:`src/yumemi/server/http.mjs:732-771` の `mediaRead`。
- 揃っているのは allow の句の組み方(`:741`)だけです。judge(`:640-658`)と検査 7(`:517-525`)の残りは当たりません。当たらないのは次のものです。
  - `unmetRequirement`:`Declared`・`Consented`・`ConsentedFor`・`Challenged`
  - `spec.phaseGates`、`needs_declared` の役
  - `record.entry` / `entries`、入口の subject の集合、API key の入口と session の入口の区別(`credential`)
  - ★ の `judge` hook、`quota`
- 確かめ:`http(spec)` に読みの Service を 1 つ置き、同じ Service を直に呼んだときと媒体の口から呼んだときを比べました(probe は `/tmp/claude-1000/-home-yumemism-yumemism-repo-yumemi-016-b11a/54753762-1ed6-48bd-98f1-b523ea89f9a6/scratchpad/probe_judge.mjs`)。

  | 宣言 | Service を直に呼ぶ | 媒体の口 |
  |---|---|---|
  | `requires: [Declared("adult")]` | `403 {"code":"declaration_missing","declaration":"adult"}` | `200` で本文が出る |
  | `phaseGates` | `403 forbidden` | `200` で本文が出る |
  | `entry: "admin"`(別の入口から呼ぶ) | `403 forbidden` | `200` で本文が出る |

- 実害の筋:musearch の `api/src/service/tweet_read.gleam:25` は `requires = [Declared("adult")]` を持ちます。追随便で `BlobAccess(kind: "tweet", service: "tweet_read", fields: ["images"])` と書けば、成人の申告の無い閲覧者に Tweet の画像を配ります。今の `/api/media/:kind/:id/:key` は申告の無い人に 403 を返していました。
- P0 にした理由:入口の配線の認可の穴です。宣言を書いた app の媒体は、読まれた時点で戻せません。
- 直し方の案:検査 2 で `kind` から Service の record を引いて `s.record` に置き、`s.pathArgs` に id を入れます。そうすれば検査 7・8・9 がそのまま当たり、検査 10 で返りの `fields` と key を照らせば済みます。judge の 403(申告・同意)は閲覧者の状態で決まり、行の在る無しを漏らさないので 403 のままで構いません。

## P1(直していません。サマリに残してください)

**P1-1 付いた印の作りについて、鷹野さんの裁定が要ります(依頼の 2。真壁の「確かめていないこと」の 2 点と同じ根です)**

1. **所有を断らない。**`Blob` は空でない字なら何でも通ります(`blob.gleam:7`)。そのため、key を知る人は自分の行の書きにその key を入れ、自分の行の `kind` から媒体を読めます。BRIEF の障害 2 が閉じきっていません。
   - 例:期限の切れた Story、非公開にした投稿、取り下げた投稿の画像を読み続けられます。
   - musearch の `claimPostBlobsStatements`(`post_blob.mjs:97`)は、書きの transaction の中で次の条件を確かめ、外れれば `blob_not_found` で断っていました:同じ party、23 時間以内、まだ付いていない、`FOR UPDATE`。
   - FW は書きの前に autocommit の 1 文で `attached_at` を立てます。このため ★ に同じ確かめを残すと、「まだ付いていない」の条件が必ず外れます。つまり ★ に残す道も塞がっています。
2. **`record_party` のときは消し過ぎが起きる。**上げた人と書く人の party が違うと、書きは通るのに印が立たず、`orphan_hours` の後に参照されている媒体が消えます。
   - 例:共同で編集する画面、匿名で上げてから書く流れ。
   - 上げてから `orphan_hours` を過ぎて書いた場合も、書きは通りますが、媒体はもう消えています。
   - どちらも「消し過ぎより残し過ぎ」の方針の逆向きで、黙って起きます。
3. **印が戻らない。**行から外した媒体と、消した行の媒体は永久に残ります。musearch の `attachedSql` は掃除のたびに app の表を引き直すので、編集で外した画像も、取り下げた投稿の画像も消えていました。BRIEF の障害 3 が一部しか閉じていません。

- 案:`record_party` のときは、書きの transaction の中で、持ち主・期限・未付着を確かめて断る形にします(musearch と同じ)。印が戻らない件は、生成器が Entity の `Blob` の欄を知っているので、掃除で生きた参照を引く述語にできます。
- どちらの案も `framework.blob` の ALTER は要らないので、P0 にはしませんでした。B11b(presign の直の上げ)がこの上に乗るので、B11b の起票の前に決めてください。

**P1-2 媒体の応答が、上げた人の決めた `content-type` を API の origin でそのまま返す(依頼の 1・3)**
- 該当:`http.mjs:766`。
- `newKey` の拡張子の表は `image/svg+xml` を持っています。presign の PUT(`s3.mjs:101`)は署名するのが host だけなので、上げる人が `text/html` でも何でも置けます。
- どちらも API の origin の上でスクリプトとして走ります。同じ origin の要求は検査 3 の Origin の確かめを通るので、閲覧者として書きもできます。
- design の B11b では、Lambda の上げは全部 presign の直の上げです。なので B11b の前に塞ぐ必要があります。
- 案:媒体の応答に `content-security-policy: default-src 'none'; sandbox` を付けます。presign の PUT は `content-type` を署名する header に入れます(botocore も `ContentType` を渡せば署名します)。

**P1-3 `presign('PUT', key)` は key を作らず、記録もしない(依頼の 3)**
- ★ が渡した key の媒体を、付いた媒体も含めて上書きできます。
- 上げた物は `framework.blob` に行が無いので、掃除からも付いた印からも外れます。
- `put` と同じく、key を作って記録してから URL を返す形にするかを B11b で決めてください。

**P1-4 S3 の口では、`.`・`..` の区間を含む key が別の object を指す(依頼の 1・4)**
- `encodeKey`(`s3.mjs:13`)は `.` を符号にしません。そのため WHATWG の URL が区間を畳みます。
- 確かめ:key `post/../secret.png` を presign すると、JS は `…/secret.png`、botocore 1.44.0 は `…/post/../secret.png` を返しました。
- R2 の binding はこの key を字のまま扱うので、Workers と Lambda で読む物が違います。
- 今は Blob が任意の字を通すので、新しい権限は生みません。ただ、P1-1 で持ち主の確かめを足すと、その確かめを外す道になります。
- 案:`s3Store` で空・`.`・`..` の区間の key を断ります。

**P1-5 第 73 条が `fields` の型を見ていない**
- 注記(`server.gleam`)は `Blob`・`List(Blob)`・`Option(Blob)` と書いていますが、`emit/blobs.gleam:303` は欄の名しか見ていません。
- `title` のような字の欄を書けば、利用者が書いた字と key の照らしになります。

## P2(不整合・追従漏れ。直していません)

- `s3.mjs:75` の `put`:本文が `Blob` や stream だと、`new Uint8Array(…)` が 0 byte になり、黙って空の object を上げます(node で `new Uint8Array(new Blob(['abc'])).length === 0` を確かめました)。R2 の binding は受けるので、Workers だけで通る ★ ができます。型が違えば断ってください。
- 媒体の応答に `vary: Cookie` がありません(musearch の `mediaHeaders` は付けています)。
- 掃除が媒体を消せなかったとき、行は消えていて key も log に出ないので、その object は二度と追えません(意図した設計と読みましたが、results に一文あるとよいです)。
- `cron.mjs` の `purgeIdempotency`:宣言の無い app でも `targetOf(env)` を組みます(振る舞いは変わりません)。

## 依頼の各項の確かめ(問題なし)

- 3:presign の期限は 1〜604800 秒の整数に縛られ、既定は 900 秒です。
- 5:DDL は主キー `key` と、未付着の部分索引 `(created_at) WHERE attached_at IS NULL` で、掃除の引きに合っています。宣言した app にだけ出ます。掃除の DELETE は外側でも `attached_at IS NULL` を見直すので、付いたばかりの行は消しません。
- 6:列 D の 3 file の差は `BlobAccess` の型と、待ちの行 1 行に限られていました。
- 7:`http.mjs` の検査 2・decode・port・attach は、どれも `blobs` が null なら開きません。他の fixture の生成物は commit に差がありません。
- 8:`release/0.16.0`(B1c 済み)、`impl/016-c10`、`impl/016-f4` と試しに merge しました(`git merge-tree`)。どれも衝突なしです。第 73 条は他の枝と重なっていません(他は第 72 条まで)。

## 走らせた検証

- `python -I test/fixtures/make_sigv4_botocore.py | cmp - test/fixtures/sigv4_botocore.json`(botocore 1.44.0):1 byte も違いません。P1-4 の 5 件、S3 の署名 3 件、presign 5 件の値は、本物の botocore の値です。
- `build/dev` の 8 file(`http.mjs`・`blobs.mjs`・`aws/s3.mjs`・`aws/sigv4.mjs`・`cron.mjs`・`target.mjs`・`target/lambda.mjs`・`target/env.mjs`)が `src` と同じことを `cmp` で確かめた上で、P0-1 の probe(上の表の 3 件)と、`.`・`..` の key の presign の比べを走らせました。
- test は回し直していません(依頼のとおり)。

判定:**P0 あり(1 件)**。贄川さんへ返します。P1-1 は鷹野さんの裁定が要ります。
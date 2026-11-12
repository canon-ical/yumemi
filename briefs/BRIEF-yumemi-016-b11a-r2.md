# BRIEF yumemi-016-b11a r2 ── 媒体の読みが Service の門を飛ばす P0、付いた印を書きの transaction の中で確かめる、媒体の応答を閉じる

便: yumemi-016-b11a r2(branch `impl/016-b11a`、作業木 `~/yumemism_repo/yumemi-016-b11a`、基点はこの BRIEF の commit(r1 `6527524` の上))
起案: 鷹野[PDM]、2026-11-13

**真壁さんへ(Opus、`--p0`)。**止め線は経過 2 時間。commit は `git-as 真壁`。tag・push・publish・`gleam.toml` の version・CHANGELOG・README は触らない。**ゲートは鷹野が起こす(P0 の直しなので r2 の後にもう 1 回掛ける)。真壁は柏木を起こさない。**

親ゴール: 媒体は、その媒体を持つ行を読める人にだけ、Service に宣言した門(申告・同意・相・入口)を全部通って配られる。key を知っているだけでは他人の媒体を自分の行に付けられない。

## 現在地

柏木のゲート 2:`briefs/gate2-yumemi-016-b11a.md`(P0 1 件、P1 5 件、P2 4 件)。probe は gate の P0-1 に。

## どこまで(鷹野の裁定)

1. **P0-1 媒体の読みを検査 7・8・9 に通す**(柏木の案):検査 2 で `kind` から読みの Service の record を引いて `s.record` に置き、`s.pathArgs` に id を入れる。検査 7(入口・相・credential)・8(decode)・9(judge ── `unmetRequirement`・`phaseGates`・`needs_declared`・★ の `judge` の hook)・`quota` がそのまま当たる。検査 10 で返りの `fields` と key を照らし、無ければ 404。judge の 403(申告・同意)は 403 のまま。柏木の probe の 3 件(`Declared`・`phaseGates`・`entry`)が直に呼ぶときと同じ 403 になる test。直す前の形で 200 になることを確かめる
2. **P1-1 の 1・2 付いた印は書きの transaction の中で確かめる**(musearch の `claimPostBlobsStatements` と同じ形):書きの Service の Args の `Blob` ごとに、同じ transaction で `framework.blob` の行を `FOR UPDATE` で引き、行が在る・まだ付いていない・`orphan_hours` の内・`record_party` なら上げた party と書く party が同じ、を確かめて `attached_at` を立てる。外れれば transaction ごと取り消して業務の失敗 `blob_not_found`(status は B13 の表 → 422)。書きの前の autocommit の 1 文はやめる。test:他人の key・付いた key・期限の過ぎた key が断られ、正しい key は付く。書きが落ちたら印も立たない
3. **P1-2 媒体の応答を閉じる**:媒体の応答に `content-security-policy: default-src 'none'; sandbox` と `x-content-type-options: nosniff` を付ける。presign の PUT は `content-type` を署名する header に入れる(botocore と同じ値になる test を 1 件足す)
4. **P1-4**:`s3Store` と R2 の口の両方で、空・`.`・`..` の区間を持つ key を断る
5. **P1-5**:第 73 条で `BlobAccess` の `fields` の欄の型が `Blob`・`List(Blob)`・`Option(Blob)` でなければ止める
6. P2:`s3.mjs` の `put` は `Uint8Array`・`ArrayBuffer`・字でない本文を断る、媒体の応答に `vary: Cookie`、掃除で媒体を消せなかったとき key を含まない log を 1 行(results にも 1 文)、宣言の無い app で `purgeIdempotency` が `targetOf` を組まない
7. `node test/yumemi_016_b11a_check.mjs <case>` の全 case・`node test/yumemi_aws_check.mjs` と gleam の `yumemi_016_b11a_test`・`yumemi_aws_test` の module を回し、合否を出力の字で見る。root の `gleam test` は回さなくてよい

## しないこと

P1-1 の 3(行から外した媒体・消した行の媒体を掃除で拾う ── 生きた参照を引く述語、B11b)、P1-3(presign の PUT で key を作って記録する、B11b)。r1 で触った file の外。

## 返すもの

`briefs/results-yumemi-016-b11a.md` に「r2」の節を足す。commit は r2 の 1 本(この BRIEF の commit の上に積む)。

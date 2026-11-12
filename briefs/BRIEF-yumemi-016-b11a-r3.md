# BRIEF yumemi-016-b11a r3 ── 自分の付いた key の送り直しを通す、断りの transaction に印を入れない、第 73 条と ★ の口の誤り

便: yumemi-016-b11a r3(branch `impl/016-b11a`、作業木 `~/yumemism_repo/yumemi-016-b11a`、基点はこの BRIEF の commit(r2 `2cf55b3` の上))
起案: 鷹野[PDM]、2026-11-13

**真壁さんへ(Opus、`--p0`)。**止め線は経過 40 分。commit は `git-as 真壁`。tag・push・publish・`gleam.toml` の version・CHANGELOG・README は触らない。**ゲートは起こさない(この r3 は鷹野が読んで受ける)。**

親ゴール: 編集の画面が既にある画像をまとめて送り直しても断られず、他人の付いた key は今のまま断る。断りで印が立って上げ直しを強いる形を作らない。

## 現在地

柏木の 2 回目のゲート:`briefs/gate2-yumemi-016-b11a-r2.md`(P0 無し、P1 2 件、P2 2 件)。

## どこまで(鷹野の裁定)

1. P1-1(案 a):`record_party` のときは、同じ party の付いた key を通す(`framework/blob_attach` の条件を「未付着、または付着済みで party が同じ」に。期限は未付着の key だけに当てる)。`record_party` でないときは今のまま、付いた key は断る(持ち主の確かめが無いので、通すと他人の key を付けられる)。test:同じ party の送り直しが通る、他の party の付いた key は断る、`record_party` でないときの付いた key は断る
2. P1-2:`reject` の断りの transaction は `claimBlobs` の包みから外す(断りの verb の書きで印を立てない)。test を 1 行
3. P2-1:第 73 条で、`BlobAccess` の `service` に入口の口(route)が無い・allow が `system` だけの Service を止める
4. P2-2:★ の口の `x.blobs` の引数の誤り(`invalid_key`・`invalid_body`)は 503 と log の 1 行(値は出さない)に
5. `node test/yumemi_016_b11a_check.mjs <case>` の全 case・`node test/yumemi_aws_check.mjs` と gleam の `yumemi_016_b11a_test` の module を回し、合否を出力の字で見る。root の `gleam test` は回さなくてよい

## しないこと

r2 で触った file の外。B11b の範囲(掃除で生きた参照を引く、presign の PUT の記録)。

## 返すもの

`briefs/results-yumemi-016-b11a.md` に「r3」の節を足す。commit は r3 の 1 本(この BRIEF の commit の上に積む)。

# BRIEF yumemi-016-b11c-r2 ── P0-1 縁の key・tag・purge を正規の綴りに揃える

便: yumemi-016-b11c(r2、作業木 `~/yumemism_repo/yumemi-016-b11c`、HEAD `9ffe01c` の上)
起案: 鷹野[PDM]、2026-11-13

**真壁さんへ(--p0、新しい session)。**止め線は経過 1 時間 30 分。commit は `git-as 真壁`。push・publish・version・CHANGELOG・README は触らない。柏木は呼び直さない(検収は鷹野)。

親ゴール: 縁のキャッシュが、読めなくなった媒体を返し続けない。
- 障害: 要求の path の id の綴り(大文字の uuid など)のまま縁の key・tag を作り、★ の `x.blobs.purge` が DB の正規の綴りで消すので届かず、非表示にした行の媒体が最長 30 日誰にでも返る

## 現在地

- 柏木の所見:`briefs/gate2-yumemi-016-b11c.md` の P0-1(該当の行・再現・直し方の案)。r1 の results:`briefs/results-yumemi-016-b11c.md`
- 正規の綴りの関数は B12a が入れた:`src/yumemi/server/seal.mjs` の `canonicalKey(kind, raw)`(uuid は小文字、integer は 10 進)。同じ規則を使う(必要なら共通の場所へ移す)

## どこまで

1. 縁に置く key(Workers の `edgeUrl`)と `cache-tag` と purge の tag・path を、id の列の型による正規の綴りで作る。★ の `x.blobs.purge` に渡された id も同じ関数で揃える
2. Lambda:path の kind と id が正規の綴り(小文字で、`encodeURIComponent(decoded)` と同じ綴り)のときだけ `s-maxage` を付け、それ以外は private にする(CloudFront は届いた path のままで持つため)
3. test:大文字の id で読んで縁に置いた後、小文字の id の purge で消える(Workers)、正規でない綴りの読みに `s-maxage` が付かない(Lambda)、百分率で符号化した綴りでも同じ
4. P1 は直さない。results に r2 の節を足す

## 検収の形

test はこの便の module と触った所だけ(`node build/parent/run-module.mjs <module>`)。root の `gleam test` の全体は流さない。秒の閾値に掛けない。生成の `.gleam` を直したら生成し直す。

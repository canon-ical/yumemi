# BRIEF yumemi-016-b1c r2 ── Entity の並びの NULL は codec に揃える、数字だけの列の名を止める

便: yumemi-016-b1c r2(branch `impl/016-b1c`、作業木 `~/yumemism_repo/yumemi-016-b1c`、基点はこの BRIEF の commit(r1 `00c078d`・柏木の P2 `f224af5` の上))
起案: 鷹野[PDM]、2026-11-13

**真壁さんへ(Opus、`--p0`)。**止め線は経過 40 分。commit は `git-as 真壁`。tag・push・publish・`gleam.toml` の version・CHANGELOG・README は触らない。**ゲートは起こさない(この r2 は鷹野が読んで受ける)。**

親ゴール: ★ の読みを宣言へ移したときに、今 200 で返る読みが 503 に変わらない。組の値が黙って入れ替わらない。

## 現在地

柏木のゲート 2:`briefs/gate2-yumemi-016-b1c.md`(P0 無し、P1 3 件、P2 は柏木が `f224af5` で直した)。

## どこまで(鷹野の裁定)

1. P1-1:宣言した Entity の読みで、`repeated`(jsonb の並び)の欄の NULL は codec と同じく `[]` にする(503 にしない)。他の Option でない欄の NULL は今のまま 503。test を 1 行
2. P1-2:組の読みで、SELECT の列の名が数字だけ(`AS "2"` ほか、JS が鍵を並べ替える形)なら生成で止める(第 68 条の文言に揃える)。test を 1 行
3. `node test/yumemi_016_b1c_check.mjs`・`b1b_check`・`b1a_check` と gleam の `yumemi_016_b1c_test` の module を回し、合否を出力の字で見る。root の `gleam test` は回さなくてよい

## しないこと

P1-3(列の名の読みの近似の残り、見落とし側は runtime が拾う)。r1 で触った file の外。

## 返すもの

`briefs/results-yumemi-016-b1c.md` に「r2」の節を足す。commit は r2 の 1 本(この BRIEF の commit の上に積む)。

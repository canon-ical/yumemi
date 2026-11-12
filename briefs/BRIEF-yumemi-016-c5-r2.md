# BRIEF yumemi-016-c5 r2 ── 生成の cron の仕事の引数の並びを保つ、予定の時刻を分に揃える

便: yumemi-016-c5 r2(branch `impl/016-c5`、作業木 `~/yumemism_repo/yumemi-016-c5`、基点はこの BRIEF の commit(r1 `3de74ac`・柏木の P2 `7960ee0` の上))
起案: 鷹野[PDM]、2026-11-12

**真壁さんへ(Opus、`--p0`)。**止め線は経過 40 分。commit は `git-as 真壁`。tag・push・publish・`gleam.toml` の version・CHANGELOG・README は触らない。**ゲートは起こさない(この r2 は鷹野が読んで受ける)。**

親ゴール: `server.targets` を宣言した app が、既存の cron の仕事の呼び方を変えずに 1 回だけの鍵を使える。2 つの指し先の予定の時刻が ms でずれても 2 回走らない。

## 現在地

柏木のゲート 2:`briefs/gate2-yumemi-016-c5.md`(P0 無し、P1 6 件、P2 は柏木が `7960ee0` で直した)。

## どこまで(鷹野の裁定)

1. P1-1:生成の cron の仕事の引数で、`schedule` を `invokeImpl` の前に入れたのを、**最後の位置**へ移す。既存の位置引数(`releaseDue(db,{},at,invoke,sweep)` の形、musearch の `cron-10b.test.mjs:11`・`services-10b.test.mjs:668`)が、`server.targets` を宣言した後も同じ意味で通ること。test を 1 本(宣言した app の生成の仕事を、基点と同じ位置引数で呼んで通る)
2. P1-5:`scheduledAt` で予定の時刻を分に切り捨ててから ISO の ms 付きの字にする(鍵・seed・`state.at` の全部が同じ字を使う)。Workers の `scheduledTime` と Scheduler の `scheduled-time` が秒・ms でずれても、同じ鍵になる test
3. `node test/yumemi_016_c5_check.mjs`・`node test/yumemi_016_c4b_shell_check.mjs`・`node test/yumemi_016_c4b_lambda_check.mjs` と gleam の `yumemi_016_c5_test`・`yumemi_016_c4b_test` の module を回し、合否を出力の字で見る。fixture の生成物が変われば生成し直して commit。root の `gleam test` は回さなくてよい

## しないこと

P1-2・P1-3・P1-6(README と運用の手順、P1 の便)、P1-4(consumer の `reject` の行が done にならない件、列 S の後の便)。r1 で触った file の外。

## 返すもの

`briefs/results-yumemi-016-c5.md` に「r2」の節を足す。commit は r2 の 1 本(この BRIEF の commit の上に積む。r1 と squash しない)。

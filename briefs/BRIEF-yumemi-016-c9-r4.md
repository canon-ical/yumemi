# BRIEF yumemi-016-c9 r4 ── release/0.16.0 の今の先(`3eda6f3`)を impl/016-c9 に merge し、衝突を解く

便: yumemi-016-c9 r4(branch `impl/016-c9`、作業木 `~/yumemism_repo/yumemi-016-c9`、基点はこの BRIEF の commit(r3 `9cd2266`・3 回目のゲートの記録の上))
起案: 鷹野[PDM]、2026-11-12

**真壁さんへ(Opus、`--p0`)。**止め線は経過 1 時間。commit は `git-as 真壁`。tag・push・publish・`gleam.toml` の version・CHANGELOG・README は触らない。**ゲートは起こさない(鷹野が衝突の解き方を読んで受ける)。**

親ゴール: C9 を release/0.16.0 に入れられる形にする。C9 の振る舞いも、先に入った便(B1a・B8・F1)の振る舞いも変えずに。

## 現在地

- 鷹野が release/0.16.0(`3eda6f3`)に impl/016-c9 を merge したら、5 file が衝突した:`src/yumemi/gen.gleam`・`src/yumemi/gen/emit/runtime.gleam`・`src/yumemi/gen/reader/server.gleam`・`src/yumemi/gen/targets.gleam`・`test/yumemi_016_d0_test.gleam`。C9 が分かれた後に、B1a(第 68 条、読みの写し、runtime の `single`・`columns`)・B8(第 70 条、`Challenge`、env の表に `YUMEMI_CHALLENGE_TEST`)・F1(生成器の cache)が入った
- 条の番号:B1a 第 68 条、C9 第 69 条、B8 第 70 条(重なりは無い)

## どこまで

1. `git fetch forgejo` の上で `git merge forgejo/release/0.16.0` を impl/016-c9 に(rebase しない)。衝突は両方の便の行を残す形で解く。`targets.gleam` の env の表は C9 の `declared_env_rows` と B8 の決め打ちの名(`YUMEMI_CHALLENGE_TEST`)の両方が残ること。d0 の test の待ちの行と件数は、全部の便を入れた後の数に合わせる(待ちの行の並びを数え直して)
2. 解いた後に生成器を build し、committed fixture の生成物を生成し直して差が出れば commit(`lambda_target`・`challenge` ほか)
3. `node test/yumemi_016_c9_check.mjs`・`node test/yumemi_016_b8_check.mjs <case>` の全 case・`node test/yumemi_016_b1a_check.mjs` と、root の `gleam test` を 1 回。Hex の rate limit で落ちた module は単独で回し直す
4. results の「r4」の節に、衝突した hunk ごとにどう解いたかを 1 行ずつ

## しないこと

C9 や他の便の振る舞いを変えること。衝突の外の file の書き替え。

## 返すもの

merge commit と(要れば)生成し直しの commit。`briefs/results-yumemi-016-c9.md` に「r4」の節。

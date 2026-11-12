# BRIEF yumemi-016-b4-merge ── release/0.16.0 を B4 に取り込み、P1 の条の番号に合わせる

便: yumemi-016-b4(取り込み、作業木 `~/yumemism_repo/yumemi-016-b4`、HEAD `6f6a7c1` の上、取り込む先 `forgejo/release/0.16.0` の `f199489`)
起案: 鷹野[PDM]、2026-11-13

**真壁さんへ(Opus)。**止め線は経過 1 時間。commit は `git-as 真壁`(merge の commit も)。push・publish は触らない。柏木は呼ばない(検収は鷹野)。

親ゴール: B4(`InObject` の exit 4・第 60 条・解けない相対の import の止め、柏木 P0 無し)を release/0.16.0 に入れ、0.16.0 を publish できる形にする。
- 障害: P1 が条の番号を詰めた(第 92 条 → 第 85 条、第 93 条 → 第 86 条ほか、`briefs/results-yumemi-016-p1.md` の「条の一覧」)のに、B4 が旧の番号で書いている
- 障害: 取り込みで両方の便の行の片方を落とす

## どこまで

1. `git-as 真壁 merge forgejo/release/0.16.0`(`git fetch forgejo` の後)。衝突は両方の便の行を残して解く
2. B4 が足した・触った条の番号を P1 の新しい番号に合わせる(第 93 条 → 第 86 条、第 92 条 → 第 85 条。第 60 条はそのまま ── P1 が空けてある)。生成の文言の整数(`gear.gleam` の `conflict(…, N, …)` の形)と test の字も。README・CHANGELOG の B4 の分(`InObject` の exit 4・第 60 条・解けない相対の import)が P1 の節と食い違っていれば合わせる
3. 生成の `.gleam` を直したら、fixture の生成物を生成し直す(手で直さない)
4. test:B4・G3・D0・P1 が触った module(`yumemi_016_b4_test`・`g3`・`d0`・`b5`・`b12b`・`i1` ほか、番号を字で見る test)を `node build/parent/run-module.mjs <module>` で。root の `gleam test` の全体は流さない
5. results の末尾に取り込みの節(解いた衝突・合わせた番号・回した module と数)

## しないこと

- B4 の中身の直し(柏木の P1 は直さない)

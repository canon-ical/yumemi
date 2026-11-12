# BRIEF yumemi-016-b2b r2 ── ゲート 2 の P1 3 件の裁定と P2 5 件

便: yumemi-016-b2b r2(branch `impl/016-b2b`、作業木 `~/yumemism_repo/yumemi-016-b2b`、基点はこの BRIEF の commit(r1 `3fb2159` の上))
起案: 鷹野[PDM]、2026-11-12

**真壁さんへ(Opus、`--p0`)。**止め線は経過 1 時間。commit は `git-as 真壁`。tag・push・publish・`gleam.toml` の version・CHANGELOG・README は触らない。**ゲートは起こさない(この r2 は鷹野が読んで受ける)。**

親ゴール: 手書きの verb の確かめと lock が、★ SQL の慣例の書き方や並ぶ要求の下でも 503 に落ちない。

## 現在地

柏木のゲート 2:`briefs/gate2-yumemi-016-b2b.md`(P0 無し、P1 6 件、P2 5 件)。

## どこまで(P1 は鷹野の裁定)

1. **P1-2 `$n` の数え**:`manual_verb.gleam` の `placeholders` で、数える前に `--` の行の注記・`/* */`・`'…'`(`''` の escape を含む)・`$tag$…$tag$` を外す。この便の fixture の頭の注記(`-- … $1 … $2 …`)の形と、字の中の `$3` の形で、数えが狂わない test。直す前の形で落ちることを確かめる
2. **P1-3 deadlock はやり直す**:`runtime.mjs:62` の `transactionWithRetry` が 40001 と同じく 40P01(deadlock_detected)もやり直す(回数の上限は今のまま)。lock の文の並べ替えや止めは足さない。test を 1 行(偽の DB が 1 回目に 40P01 を返す)
3. **P1-5 `List(…)` の中の値型も hook `encode_<名>` を通す**:単独の値型と同じ値が DB へ渡るように。test を 1 行。README の案に 1 文
4. P2-1:results の Queue・cron の行を柏木の P1-4 のとおりに直す(Queue は retry に入り回り続ける、cron は `conflict`・40001 以外は投げ直す ── 直すのは列 S の後の便)。status の行は「今は 422 固定。B13 の表を引く形は B9 の merge の後に直す(`http.mjs` は列 H)」に
5. P2-2:第 63 条の包みの文言を分ける(「── Option(…)・List(…)・Option(List(…)) で包んでよい」)
6. P2-3:`runtime.mjs` の頭の注記に、`verbs` の表は要求の Service と照らさない(他の Service から import する口のため)ことを 1 行
7. P2-4:README の案に「確かめは `count(*)>0` か `EXISTS` で真偽を返す(`count(*)` だけでは落ちない)」の 1 文
8. P2-5:results の musearch の数えの内訳を柏木の数え(B2a で型だけで止まっていた口から 35、type+json から 4)に直す
9. `node test/yumemi_016_b2b_check.mjs`・`node test/yumemi_016_b2a_check.mjs` と gleam の `yumemi_016_b2b_test`・`yumemi_016_b2a_test` の module を回し、合否を出力の字で見る。root の `gleam test` は回さなくてよい

## しないこと

P1-1(`http.mjs` の P0001 の status の引き、B9 の後)、P1-4(Queue・cron の P0001 の扱い、列 S)、P1-6(d0 の数、merge のときに鷹野が直す)。r1 で触った file の外。

## 返すもの

`briefs/results-yumemi-016-b2b.md` に「r2」の節を足す。commit は r2 の 1 本(この BRIEF の commit の上に積む。r1 と squash しない)。

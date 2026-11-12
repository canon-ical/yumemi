# BRIEF yumemi-016-f4 r2 ── 解き直しが落ちた build の指紋を預けない

便: yumemi-016-f4 r2(branch `impl/016-f4`、作業木 `~/yumemism_repo/yumemi-016-f4`、基点はこの BRIEF の commit(r1 `8b89ec0` の上))
起案: 鷹野[PDM]、2026-11-13

**真壁さんへ(Opus、`--p0`)。**止め線は経過 40 分。commit は `git-as 真壁`。tag・push・publish・`gleam.toml` の version・CHANGELOG・README は触らない。**ゲートは起こさない(この r2 は鷹野が読んで受ける)。**

親ゴール: 一度の Hex の rate limit で、生成器の cache が壊れたまま残り、以後の生成がずっと落ちる形を作らない。

## 現在地

柏木のゲート 2:`briefs/gate2-yumemi-016-f4.md`(P0 無し、P1 2 件、P2 2 件)。実験 `build/kashiwagi-f4/poison.mjs`(結果は `poison.txt`)。

## どこまで(鷹野の裁定)

1. P1-1:`persistDependencyCache` で、`build/packages/packages.toml` が無ければ(gleam が解き直しと download を終えていない)預けない。build が 0 以外で終わったときも預けない。柏木の `poison.mjs` の形(1 回目は Hex に届かず落ちる、2 回目は網あり)で、2 回目が通る test。直す前の形で 2 回目が落ちることを確かめる
2. P2-1・P2-2:results の「同じ lock なら同じ字を書く」を「解いた結果が lock と同じなら manifest を書かない」に、「前に作られた悪い cache は残る」の範囲を「0.16 の開発版で作った cache だけ」に直す
3. `node test/yumemi_016_f4_check.mjs`・`node test/yumemi_016_f3_check.mjs` と gleam の `yumemi_016_f4_test` の module を回し、合否を出力の字で見る。root の `gleam test` は回さなくてよい

## しないこと

P1-2(lock が追いついていない面が毎回冷える件、解き直した manifest を預ける形は後で)。`gen_ffi.mjs` の cache の外の行。

## 返すもの

`briefs/results-yumemi-016-f4.md` に「r2」の節を足す。commit は r2 の 1 本(この BRIEF の commit の上に積む)。

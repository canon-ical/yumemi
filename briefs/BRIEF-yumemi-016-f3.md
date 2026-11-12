# BRIEF yumemi-016-f3 ── 生成器の依存の cache の key に path 依存の `gleam.toml` を足す

便: yumemi-016-f3(branch `impl/016-f3`、作業木 `~/yumemism_repo/yumemi-016-f3`、基点 `release/0.16.0` の `15eb120`)
起案: 鷹野[PDM]、2026-11-13

**真壁さんへ(Opus)。**止め線は経過 1 時間。commit は `git-as 真壁`。tag・push・publish・`gleam.toml` の version・CHANGELOG・README は触らない。**ゲート 2 は鷹野が起こす。真壁は柏木を起こさない。**

親ゴール: 生成器の依存の cache が、別の中身の path 依存(kit・gear)を取り違えて、版を解き直さずに古い manifest のまま build しない。
- 障害: 字の同じ面が別の中身の kit を指すと、cache の指紋で版を解き直さない(gleam 1.19.2 は path 依存の `gleam.toml` が指紋より新しいときだけ照らし直し、cache から戻した指紋は写した時刻を持つ)
- 障害: 同じ置き場で kit をその場で書き換えても、cache が古いまま効く(前からの穴)
- 障害: 生成物が変わる、Hex への問いが増える

## 現在地

- F1 の柏木の所見:`briefs/gate2-yumemi-016-f1.md` の P1-1(この便の出どころ)と冒頭の実験(`build/kashiwagi-f1/fp*.sh` の結果)
- cache の key:`src/yumemi/gen_ffi.mjs` の `dependencyCacheDirectory`(F1 で置き場の path を外した)
- 設計の正典:`~/canonical/tech/_drafts/yumemi-lambda/design.v0.md` の便の割りの F3 の行

## どこまで

1. cache の key に、面の lock(か `gleam.toml`)が指す yumemi 以外の path 依存ごとの `gleam.toml` の字を足す(path そのものは足さない ── F1 の置き場によらない共有を保つ)。path 依存の `gleam.toml` が読めなければ cache を使わない(fail closed)
2. test:字の同じ 2 つの面が、`gleam.toml` の違う 2 つの kit を指すとき、別の cache を使うこと。同じ置き場で kit の `gleam.toml` を書き換えると cache が替わること。同じ中身なら置き場が違っても同じ cache を使うこと(F1 の効き目を保つ)
3. Hex への問いの数を F1 の道具(`briefs/f1-hex-meter/`)で数え直し、F1 の後の数(冷えて 17・温まって 15)から増えていないことを results に
4. 宣言しない fixture の生成物が基点と 1 字も変わらないこと(golden の比べ)。root の `gleam test` を 1 回。Hex の rate limit で落ちた件は、その module を単独で回し直す

## しないこと

- 生成物を変えること。`gen_ffi.mjs` の cache の外の行。列 S・R・H の file(C10・B1b・B6 が並ぶ)

## 返すもの

`briefs/results-yumemi-016-f3.md`(1〜4 の充足、key に足したもの、3 の数、確かめていないこと)。commit は 1〜2 個。

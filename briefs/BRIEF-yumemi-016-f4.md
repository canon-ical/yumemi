# BRIEF yumemi-016-f4 ── 生成器の依存の cache:解き直した build を預けない、dev 依存を辿らない

便: yumemi-016-f4(branch `impl/016-f4`、作業木 `~/yumemism_repo/yumemi-016-f4`、基点 `release/0.16.0` の `a30c70d`(F3 の merge が push された後なら、その先から ── `git fetch forgejo` の後に `git merge forgejo/release/0.16.0` を 1 回))
起案: 鷹野[PDM]、2026-11-13

**真壁さんへ(Opus)。**止め線は経過 1 時間。commit は `git-as 真壁`。tag・push・publish・`gleam.toml` の version・CHANGELOG・README は触らない。**ゲート 2 は鷹野が起こす。真壁は柏木を起こさない。**

親ゴール: 生成器の依存の cache が、1 回目に通った生成を 2 回目に落とさない。置き方によって cache がずっと使われない形を作らない。
- 障害: 面の lock が kit に追いついていないとき、1 回目は gleam が解き直して通り、2 回目は温まった cache を戻して古い lock のまま `Unknown module` で落ちる
- 障害: kit の `[dev-dependencies]` の path 依存の dir が無い置き方で、cache がずっと使われず、毎回 Hex に問う
- 障害: 生成物が変わる、Hex への問いが増える

## 現在地

- F3 の柏木の所見:`briefs/gate2-yumemi-016-f3.md` の P1-1・P1-2(この便の出どころ)と実験 `build/kashiwagi-f3/fp.mjs` の形(F3 の作業木 `~/yumemism_repo/yumemi-016-f3` に残っている)
- cache の出し入れ:`src/yumemi/gen_ffi.mjs` の `restoreDependencyCache`・`persistDependencyCache`・`dependencyCacheDirectory`・`localDependencyTomls`・`pathDependenciesInToml`

## どこまで

1. P1-1:build の後に作業用の写しの `manifest.toml` が build の前と変わっていたら(gleam が版を解き直したら)、`build/packages` を cache に預けない。柏木の実験の形(lock が kit に追いついていない面で 2 回続けて生成)で、2 回目も通る test。直す前の形で 2 回目が落ちることを確かめる
2. P1-2:`localDependencyTomls` が kit・gear の `gleam.toml` を辿るときは `[dependencies]` だけを見て、`[dev-dependencies]` は辿らない(面の `gleam.toml` の `[dev-dependencies]` は今のまま見る ── gleam が面の dev 依存は解くため)。test を 1 本(kit の dev 依存の dir が無くても key が `null` にならない)
3. Hex への問いの数を F1 の道具(`briefs/f1-hex-meter/`)で数え直し、F3 の後の数(冷えて 18・温まって 16)から増えていないことを results に
4. 宣言しない fixture の生成物が基点と 1 字も変わらないこと(golden の比べ)。root の `gleam test` を 1 回。Hex の rate limit で落ちた件は、その module を単独で回し直す

## しないこと

- 生成物を変えること。`gen_ffi.mjs` の cache の外の行。列 S・R・H の file(C10・B1c・B11a が並ぶ)

## 返すもの

`briefs/results-yumemi-016-f4.md`(1〜4 の充足、3 の数、確かめていないこと)。commit は 1〜2 個。

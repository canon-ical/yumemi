# BRIEF yumemi-016-c4a r2 ── ゲート 2 の P2 3 件と、秘密の古い値の裁定

便: yumemi-016-c4a r2(branch `impl/016-c4a`、作業木 `~/yumemism_repo/yumemi-016-c4a`、基点はこの BRIEF の commit(r1 `f69a016` の上))
起案: 鷹野[PDM]、2026-11-12

**真壁さんへ(Opus、`--p0`)。**止め線は経過 40 分。commit は `git-as 真壁`。tag・push・publish・`gleam.toml` の version・CHANGELOG・README は触らない。**ゲートは起こさない(この r2 は鷹野が読んで受ける)。**

親ゴール: Lambda の殻が、★ の `after` の失敗や Secrets Manager の一時の落ちで process ごと落ちない。

## 現在地

柏木のゲート 2:`briefs/gate2-yumemi-016-c4a.md`(P0 無し、P2 3 件、P1 6 件)。

## どこまで

1. P2-1(`target/lambda.mjs:88`):`after` に渡した仕事が早く落ちると、`drain` までに I/O を挟んだ所で unhandledRejection になり process が落ちる。`after(work){const p=Promise.resolve(work);p.catch(()=>{});works.push(p);}` の形にする。check に「reject → timer で 5ms 待つ → 返る」の行を足し、直す前の形で NG になることを確かめる
2. P2-2(`readSecret`):Secrets Manager が 200 で object でない本文を返すと null として 5 分持つ。`result` が object でなければ `TargetError('secret_unreadable')` を投げる。check を 1 行
3. P2-3:results の「README に足す文の案」の「runs after the response stream is closed」を「is awaited after the response stream is closed(the work starts when `x.after` is called)」の意味に直す
4. P1-1 の裁定(鷹野):Lambda は可用性のための待機の側なので、Secrets Manager の読みが**落ちた**(`secret_unreadable` になる失敗)ときは、前に読めた値を持っていればそれを返し続ける(5 分を越えても)。持っていなければ今のまま投げる。null(`ResourceNotFoundException`)は今のまま 5 分持つ。古い値を返したことは、値を含まない 1 行を log に出す(秘密の名と理由だけ)。check を 2 行(持っている時は古い値、持っていない時は投げる)
5. `node test/yumemi_016_c4a_check.mjs` と `node test/yumemi_aws_check.mjs` を回し、合否を出力の字で見る。root の `gleam test` は回さなくてよい

## しないこと

P1-2〜6(C4b ほかへ回した)。`lambda.mjs` と `test/yumemi_016_c4a_check.mjs`・results の外の file。

## 返すもの

`briefs/results-yumemi-016-c4a.md` に「r2」の節を足す。commit は r2 の 1 本(この BRIEF の commit の上に積む。r1 と squash しない)。

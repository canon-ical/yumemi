# BRIEF yumemi-016-b13 r2 ── ゲート 2 の P1 2 件と P2 3 件、条の番号を第 65・66 条へ

便: yumemi-016-b13 r2(branch `impl/016-b13`、作業木 `~/yumemism_repo/yumemi-016-b13`、基点はこの BRIEF の commit(r1 `fe6dfbf` の上))
起案: 鷹野[PDM]、2026-11-12

**真壁さんへ(Opus、`--p0`)。**止め線は経過 40 分。commit は `git-as 真壁`。tag・push・publish・`gleam.toml` の version・CHANGELOG・README は触らない。**ゲートは起こさない(この r2 は鷹野が読んで受ける)。**

親ゴール: B13 を release/0.16.0 へ入れる前に、入口の route の照合が 1 つの宣言で全部落ちる穴を塞ぎ、条の番号を B2a と重ならない形にする。

## 現在地

柏木のゲート 2:`briefs/gate2-yumemi-016-b13.md`(P0 無し、P1 5 件、P2 3 件)。

## どこまで

1. P1-1(基点からの穴):`Internal` の Service が System の Service でないと、registry の行が `path: null` になり、`routesFor` の `depth` が `r.path.split` で投げて入口の全要求が 503 になる。`routesFor` で `path` の無い行を外す。test に「数える口でない `Internal` の Service を持つ app で、他の route が引ける」を 1 本。直す前の形で落ちることを確かめる
2. P1-4:63 byte を超える制約名を第 63 条(→ 第 65 条)で止める(PostgreSQL は識別子を 63 byte で切るので、宣言の名と一致しなくなる)。test を 1 行
3. **条の番号の振り直し(鷹野の決め):**B2a(列 R)が第 63・64 条を使い、先に merge する。この便の第 63 条を**第 65 条**、第 64 条を**第 66 条**にする。直す場所はゲートの「見てほしいこと 7」の一覧と `http.mjs:31`(P2-1)。振り直した後に `grep -rn "第 6[3-6] 条"` で src・test・results の字を全部並べ、この便の条が 65・66 だけになったことを results に貼る
4. P2-2:第 66 条の止まる側の 2 つの期待(`yumemi_016_b13_test.gleam` の 213・224 行あたり)の字に「第 66 条」を入れる。止まらない側の `says(lines, "第 66 条") |> should.be_false` はそのまま
5. P2-3:socket の口で Origin が外れたときの `live.refused` の log に、HTTP の `origin.refused` と同じく要求の Origin(200 字まで)を載せる
6. `node test/yumemi_016_b13_check.mjs <case>` の 6 case と `node test/yumemi_016_b15b_check.mjs <case>` の 7 case を回し、合否を出力の字で見る。gleam の test は `yumemi_016_b13_test` の module だけ。root の `gleam test` は回さなくてよい

## しないこと

P1-2(面が数える口の Service を呼ぶ形の止め)・P1-3(U-B13 の移し方)・P1-5(d0 の test の数、merge のときに鷹野が直す)。この便の r1 で触った file の外。

## 返すもの

`briefs/results-yumemi-016-b13.md` に「r2」の節を足す。commit は r2 の 1 本(この BRIEF の commit の上に積む。r1 と squash しない)。

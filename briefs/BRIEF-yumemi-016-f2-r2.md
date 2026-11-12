# BRIEF yumemi-016-f2 r2 ── `Set-Cookie` を足す応答の cache を閉じる、browser の cookie の名が session と同じなら止める

便: yumemi-016-f2 r2(branch `impl/016-f2`、作業木 `~/yumemism_repo/yumemi-016-f2`、基点はこの BRIEF の commit(r1 `5cf8ecd` の上))
起案: 鷹野[PDM]、2026-11-12

**真壁さんへ(Opus、`--p0`)。**止め線は経過 40 分。commit は `git-as 真壁`。tag・push・publish・`gleam.toml` の version・CHANGELOG・README は触らない。**ゲートは起こさない(この r2 は鷹野が読んで受ける)。**

親ゴール: 人ごとの署名入りの cookie が載った頁が、どこかの cache に載って他人に配られる道を、配置に頼らずコードで閉じる。

## 現在地

柏木のゲート 2:`briefs/gate2-yumemi-016-f2.md`(P0 無し、P1 2 件、P2 2 件)。

## どこまで(鷹野の裁定)

1. P1-1:`withBrowserCookies`(`gate.gleam:260` 付近)と shell の同じ所で、`Set-Cookie` を 1 本でも足すときは応答の `cache-control` を `private, no-store` に上書きする。柏木の probe の形(失敗の頁と `Every` を持つ面の `env.SVELTE` の `public, max-age=3600`)で、足した応答が `private, no-store` になる test。足さない応答の `cache-control` は今のまま
2. P1-2:reader で `BrowserCookie` の `cookie` の名が session の cookie の名(`session`)と同じなら exit 4(既にある条の文言に揃え、新しい条を取るなら第 72 条から)。test を 1 行
3. P2-2:門と shell の預けを `response.json()` が通った後へ 1 行ずつ動かす(本文が読めない 2xx では預けない)。results の「2 止める道の決め」の該当の行を実装に合わせる
4. P2-1:results の `env.SVELTE` の行を 2 つに分ける(柏木の文案のとおり)
5. `node test/yumemi_016_f2_check.mjs <case>` の全 case と gleam の `yumemi_016_f2_test` の module を回し、合否を出力の字で見る。committed fixture の生成物が変われば生成し直して commit。root の `gleam test` は回さなくてよい

## しないこと

r1 で触った file の外(2 の reader の 1 か所を除く)。

## 返すもの

`briefs/results-yumemi-016-f2.md` に「r2」の節を足す。commit は r2 の 1 本(この BRIEF の commit の上に積む)。

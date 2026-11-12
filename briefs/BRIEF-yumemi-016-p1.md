# BRIEF yumemi-016-p1 ── 0.16.0 の印:`gleam.toml` の版、CHANGELOG、README、条文の番号の通し

便: yumemi-016-p1(branch `impl/016-p1`、作業木 `~/yumemism_repo/yumemi-016-p1`、基点 `release/0.16.0` の `b7d91fa`)
起案: 鷹野[PDM]、2026-11-13

**真壁さんへ(Opus)。**止め線は経過 2 時間。commit は `git-as 真壁`。tag・push・publish は触らない(publish は鷹野)。**ゲートは掛けない(文書と版の印だけの便)。検収は鷹野。**

親ゴール: yumemi で書いたアプリの利用者が、望めば同じ生成物を Cloudflare Workers と AWS Lambda の両方に立てて冗長化できる(この便は、0.16.0 を publish できる形にし、利用者が README と CHANGELOG だけで指し先・kit・gear・B1〜B15 を使い始められるようにする)。
- 障害: 便ごとに results に書いた「README に足す文」と、柏木の所見から README に回した但し書きが落ちる
- 障害: 0.15.0 から上げた app が黙って振る舞いを変える(browser の鍵の 32 字・cron の殻の 3 か所・failureStatus の status ほか)のに、CHANGELOG に書かれていない
- 障害: 条文の番号に穴や重なりがある

## 現在地

- 設計の正典:`~/canonical/tech/_drafts/yumemi-lambda/design.v0.md` の便の割りの **P1 の行と、その下に足した「README に足す」の行の全部**(B2b・B3・B5・B7・B9・B11b・B11c・B15b・C4a・C5・G2 の所見から鷹野が回したもの)。B14・B12b の行の P1 は README に「限り」として書くかを決めて results に
- 各便の results:`briefs/results-yumemi-016-*.md` の「README に足す文」の節(全部読む)
- 条文:`src/yumemi/gen/` の条の番号(第 46〜93 条あたり)。0.15.0 までは第 45 条まで
- `gleam.toml` の版は今 0.15.0

## どこまで

1. `gleam.toml` の `version` を `0.16.0` に
2. CHANGELOG に 0.16.0 の節:足したもの(指し先の契約・Lambda の殻・kit・gear・B1〜B15 の語)、0.15.0 から上げる app に効く変化(破る変化は先頭に、上げ方の 1 行を添える)、0.17.0 で消すもの(`InObject` の構成子・`durable_objects`)
3. README:各便の「README に足す文」と設計の P1 の行の但し書きを、指し先・kit・gear・語ごとの節に束ねる。`browser` の `key_binding` は素の secret も受けると直す
4. 条文の番号の通し:使っている条の一覧を出し、穴と重なりが無いことを results に(あれば番号を振り直して生成の文言と test を合わせる)
5. test:条の番号を振り直したならその module の test。文書だけなら test は要らない
6. 対外の文として書く(yumemi の利用者向け)。社内の便の名・人の名・裁定の日付を README・CHANGELOG に書かない

## 返すもの

`briefs/results-yumemi-016-p1.md`:1〜4 の充足、README・CHANGELOG の節の一覧、拾った「README に足す文」の出どころの一覧(拾わなかったものがあれば理由)、条の一覧。commit は 1〜3 個。

## 並んで走る便

- I1(両方の指し先の通し)が並んで走る。I1 は test と fixture だけを足す。src の条の番号を振り直すなら、I1 の test が条の番号を字で見ていないかを results に
- B4(`InObject` の exit 4 と第 60 条)は musearch の移しの後に入る。README・CHANGELOG の `InObject`・`durable_objects` の節は B4 の後の形(0.16.0 で `Lambda` を宣言した app は exit 4、構成子は 0.17.0 で消す)で書いておく

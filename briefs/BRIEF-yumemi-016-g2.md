# BRIEF yumemi-016-g2 ── gear の置き場とコマンド(`yumemi gear …`)、G1 のゲート 2 の所見

便: yumemi-016-g2(branch `impl/016-g2`、作業木 `~/yumemism_repo/yumemi-016-g2`、基点 `release/0.16.0` の `323f230`)
起案: 鷹野[PDM]、2026-11-12

**真壁さんへ(Opus)。**止め線は経過 2 時間。commit は `git-as 真壁`。tag・push・publish・`gleam.toml` の version・CHANGELOG・README は触らない。**ゲート 2 は鷹野が起こす。真壁は柏木を起こさない。**

親ゴール: back の拡張(gear)を、kit と同じ手つきで作り・確かめ・出し・app に足せる。足す前に、宣言した全指し先で動かない gear を止める。
- 障害: gear の置き場とコマンドが kit と違う形になり、利用者が 2 通り覚える
- 障害: gear が Gleam で import する gear でない package、`x.env` の欄の読み、一覧に漏れた Workers の部品を通って、Workers にしか無い部品が Lambda の app に黙って入る
- 障害: 名だけで `caches` などを拾い、無関係な gear を止める(C4b の ★ の警告も同じ関数を呼ぶので、誤った警告も出る)
- 障害: kit のコマンドの振る舞いが変わる

## 現在地

- 設計の正典:`~/canonical/tech/_drafts/yumemi-lambda/design.v0.md` の「gear ── 印と出どころは kit に揃え…」「gear の JS の走査」と「便の割り ── yumemi 0.16.0 の便」の G2 の行(先に読む)。kit の置き場とコマンドの決めは `~/canonical/tech/_drafts/yumemi-kit/design.v0.md`
- kit のコマンド(k1b):`src/yumemi/kit.gleam`(1057 行)・`kit_ffi.mjs`。入口は `gleam run -m yumemi/kit -- <面の dir> kit <動詞> …`(`kit.gleam:23`)で、`kit` 以外の語は使い方の exit 2。`briefs/results-yumemi-016-k1b.md` に動詞ごとの決め、`test/yumemi_016_k1b_check.mjs`(57 件)
- gear の検査(G1):`src/yumemi/gen/gear.gleam`(`check(app_dir, 指し先)`・`notes`・`scan`・`workers_parts`)・`gear_ffi.mjs`(`scan_js`・`workers_parts`)。`briefs/results-yumemi-016-g1.md`
- G1 の柏木の所見:`briefs/gate2-yumemi-016-g1.md`(P1 8 件・P2 6 件)

## どこまで

1. `yumemi gear new|add|check|list|update|remove|publish`:入口の `kit` の語の位置に `gear` を受ける。置き場は `~/.yumemi/gears/<name>/`。動詞ごとの振る舞いは kit の決め(k1b の results の「コマンドの決め」)に揃え、違うのは印(`[yumemi] gear = true`)・置き場の dir・check の中身だけ。**kit と gear で同じ手続きを 2 つ書かず、種(kit / gear)を引数にした 1 本にする**。kit の振る舞いと文言は変えない(`test/yumemi_016_k1b_check.mjs` の 57 件がそのまま通ること)
2. `gear new <name>` の雛形:`gleam.toml`(`gleam_stdlib`・yumemi の要求・`[yumemi] gear = true`、`targets` は書かない)、`.gitignore`、`src/<name>/.gitkeep`、`git init -b main`。commit はしない
3. `gear check`:gear 1 つに、app に依らずに当たる条(第 54・56・57 条と、第 55 条の「Workers の部品があるのに `targets` を書いていない」)を当てる入口を `gear.gleam` に足し、exit は生成器と同じ(0・3・4・5)。`gen.gleam` は触らない(入口は `gear.gleam` に置いて `kit.gleam` から呼ぶ)。`publish` と `add <url>` は check を挟む(kit と同じ)
4. G1 のゲート 2 の P1 のうち、この便で直すもの(`briefs/gate2-yumemi-016-g1.md`):
   - P1-1 `caches`・`HTMLRewriter`・`WebSocketPair` を名だけで拾わず、`caches.default`・`caches.open(`・`new WebSocketPair`・`new HTMLRewriter` に絞る。`const caches = new Map()`・引数の `caches`・`{ HTMLRewriter: 1 }` が通る test
   - P1-3(鷹野の裁定):gear が Gleam で import する、gear でない local・git の package にも同じ走査(第 56 条)を当てる(fail closed)。Hex の package は当てない(G1 の P1-8 の読みのまま)。app の生成の第 56 条と、`gear check` の両方で
   - P1-4(鷹野の裁定):gear の JS の `x.env.<名>`・`x.env[…]`・`process.env` の読みも第 56 条で止める。gear は `x.secret`・`x.vars` だけで読む。直し方の 1 行にそう書く
   - P1-5:Workers の部品の一覧に D1 の `.prepare(`・`.batch(`、R2 の `.head(`、KV の `.getWithMetadata(`、DO の `.newUniqueId(`、Analytics Engine の `.writeDataPoint(` を足す。一覧の正は design の「gear の JS の走査」の行
5. G1 のゲート 2 の P2-1〜6 を全部直す(行番号は G1 の時点のもの)
6. test:1 の各動詞の通る形・止まる形を gear で(kit の check の型に揃え、git は `file://` だけ、生成器の段は stub か本物のどちらを使ったか書く)、3 の入口、4 の 4 件、5 の 6 件。gear を使わない fixture の生成物が基点と 1 字も変わらないこと
7. root の `gleam test`。合否は出力の `passed` / `failures` の字で見る。Hex API の失敗(rate limit)で落ちた件は、その module を単独で回し直して通ったことを書く

## しないこと

- G1 の P1-2(lambda の module が workers の module を import しても止まらない)と P1-7(`.gleam` の module の FFI を module の範囲に入れるか)。殻へ配る G3 で決める。P1-6 の二重の読みは列 F の `readPackageToml` が表を返すまで今のまま
- `gen.gleam`・`gen_ffi.mjs`(列 F)。列 S の `back.gleam` の shell・`target/*`・`cron.mjs`(C4b が並ぶ)。列 R の `runtime.mjs` ほか(B2a が並ぶ)。列 H の `http.mjs`・`live.mjs`(B13 が並ぶ)。`server.gleam`・`reader/*`
- gear の module を殻へ配ること(`"<gear>:<道>"`、G3)

## 失敗例

- `test/yumemi_live_check.mjs` の期限の check は 0.15.0 でも負荷の下で揺れる。この便の落ちと取り違えない
- 置き場の test で本物の `~/.yumemi` に書かない(`YUMEMI_HOME` を test の dir に向ける)

## 返すもの

`briefs/results-yumemi-016-g2.md`(1〜7 の充足、kit と gear で分けた所・分けなかった所、動詞ごとの決め、test の数、README に足す文の案、確かめていないこと)。commit は 1〜3 個。

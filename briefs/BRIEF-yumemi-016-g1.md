# BRIEF yumemi-016-g1 ── gear の印・第 53〜57 条・JS の走査

便: yumemi-016-g1(branch `impl/016-g1`、作業木 `~/yumemism_repo/yumemi-016-g1`、基点 `release/0.16.0` の `29641d3`)
起案: 鷹野[PDM]、2026-11-12

**真壁さんへ(Opus)。**止め線は経過 2 時間。commit は `git-as 真壁`。tag・push・publish・`gleam.toml` の version・CHANGELOG・README は触らない。**ゲート 2 は鷹野が起こす。真壁は柏木を起こさない。**

親ゴール: back の拡張(gear)を、宣言した全指し先で動くものだけ app に入れられる。
- 障害: Workers にしか無い部品を使う gear が、Lambda を宣言した app に黙って入る
- 障害: gear が Entity・Service・Authorization やアプリの名を持ち、app の宣言を迂回する
- 障害: 宣言しないアプリと gear を使わないアプリの生成が変わる

## 現在地

- 設計の正典:`~/canonical/tech/_drafts/yumemi-lambda/design.v0.md` の「新しい条文」「gear ── 印と出どころは kit に揃え…」「gear の JS の走査」(先に読む)。back の拡張の分け方は `~/canonical/tech/_drafts/yumemi-lambda/back.v0.md`
- lock の読み:kit の便 k1a が `locked_packages` を fail closed にした(`src/yumemi/gen_ffi.mjs`、`[yumemi]` の表の `kit`・`gear`・`targets` を読む、:751 付近)。読めない package は `unreadable` で返る。gear はこの返りに乗せ、読み直さない
- kit の条文の作り(真似る先):`src/yumemi/gen/kit.gleam`(第 46〜52 条)、`briefs/results-yumemi-016-k1a.md`。kit の字の走査(`import_specifiers`・`path_literals`、comment を外して読む)は `gen_ffi.mjs`
- 指し先の宣言の読み:`src/yumemi/gen/targets.gleam`(C2、第 58・61・62 条)

## どこまで

1. gear の印:lock の package のうち `[yumemi] gear = true` のものを gear と読む。読めない package(`unreadable`)は止める(fail closed)
2. 第 53〜57 条(exit 4)を design の文どおりに置く:53 出どころが `hex` / 54 `pub const service`・`collection`・`allow` を持つ / 55 `targets = ["workers"]` の gear を `Lambda` を宣言した app が使う、`targets` を書かない gear で Workers の部品が見つかれば「targets を書く」で止める / 56 gear の JS は契約だけを触る / 57 `x.secret("…")`・`x.vars("…")` の引数が字の literal
3. 第 56 条の走査を新しい `src/yumemi/gen/gear_ffi.mjs` に置く:comment と文字列を外した字で、import の出どころ(gear の中の相対・`yumemi/server/target.mjs` の公開の口・kit と同じ許しの表だけを通す、見分けられない import は止める)と Workers の部品(design の一覧)を拾う。**走査の関数は export し、C4b の第 60 条の警告(app の ★)が同じ関数を呼べる形にする**
4. 指し先ごとの module(`[yumemi.targets.workers] module = …`・`[yumemi.targets.lambda] module = …`)は、その指し先の部品を許して走査する。読みと走査だけで、殻へ配るのは G3
5. 止めの文言は kit と同じ型(条の番号・file と行・直し方の 1 行)
6. test:各条の止まる形と通る形を 1 本ずつ以上、別名に入れて呼ぶ形(`const b = env.X; b.get()`)が抜けることを「抜ける」と固定した test 1 本(字の検査の限りを明示する)、gear を使わない app と宣言しない app の生成物が基点と 1 字も変わらないこと(`gen/fixtures/` の各 fixture)
7. root の `gleam test`。合否は出力の `passed` / `failures` の字で見る。Hex API の失敗(rate limit)で落ちた件は、その module を単独で回し直して通ったことを書く

## しないこと

- `gen_ffi.mjs` の TOML の読み(列 F、kit の持ち物)。足りない読みがあれば触らずに results に書く
- `yumemi gear …` のコマンドと置き場(G2)、`"<gear>:<道>"` の指し方と殻へ配ること(G3)、第 59・60 条(C4b)
- `server.gleam`・back の reader・`model.gleam` の宣言の型(列 D)。`back.gleam`・`runtime.mjs`・`http.mjs`(C4a・B3・B15b が並んで走る)。生成器への繋ぎは `src/yumemi/gen.gleam` に呼びの数行だけ
- musearch のリポ(読むだけ)

## 失敗例

- `test/yumemi_live_check.mjs` の期限の check は 0.15.0 でも負荷の下で揺れる(基点で 4 回中 3 回落ちた)。この便の落ちと取り違えない
- k1a の 1 回目の通しで、`gleam deps download` の前の面の lock が `missingToml` で全部止まり 22 failures になった(`results-yumemi-016-k1a.md` の「1」)。gear の印を読むときも、hex の package を `gleam.toml` の無さで止めない

## 返すもの

`briefs/results-yumemi-016-g1.md`(1〜7 の充足、条ごとの test の名の表、走査が拾う形と拾わない形、生成物の差、test の数、README に足す文の案、確かめていないこと)。commit は 1〜3 個。

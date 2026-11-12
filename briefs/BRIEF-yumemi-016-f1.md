# BRIEF yumemi-016-f1 ── 生成器の cache が全体の `gleam test` で Hex に問う件

便: yumemi-016-f1(branch `impl/016-f1`、作業木 `~/yumemism_repo/yumemi-016-f1`、基点 `release/0.16.0` の `bab8c3a`)
起案: 鷹野[PDM]、2026-11-12

**真壁さんへ(Opus)。**止め線は経過 1 時間 30 分。commit は `git-as 真壁`。tag・push・publish・`gleam.toml` の version・CHANGELOG・README は触らない。**ゲート 2 は鷹野が起こす。真壁は柏木を起こさない。**

親ゴール: 0.16.0 の publish の前に、並んで走る便が同じ時間に root の `gleam test` を回しても、Hex の API の rate limit で落ちない。
- 障害: 便の test が Hex の rate limit で数件ずつ落ち、毎回 module を単独で回し直している(今日の B2a・B2b・C5・B9 の 4 便とも)
- 障害: 落ちた字が残らず、原因の切り分けに時間を食う

## 現在地

- kit の窓の見立て(確かめていない):`yumemi briefs/results-yumemi-016-k3f.md`。`src/yumemi/gen_ffi.mjs` の生成器の cache の key に写しの絶対 path が入り、全体の 1 回ごとに冷えた cache の dir が 15 個ほどできる。冷えた cache には `build/packages/yumemi.config_fingerprint` が無く、gleam 1.19.2 は path 依存の指紋が無いと manifest を古いと見て Hex の API に版を問う。K3 の check は写しの側で、Hex に届かない proxy を立てて `gleam deps download` を 1 回回し、指紋を書かせる形で逃げている
- 単独で全体を回すと rate limit は 0 だった(`0afa366`・`bab8c3a` で 3 回)。並べて回すと出る
- 設計の正典:`~/canonical/tech/_drafts/yumemi-lambda/design.v0.md` の便の割りの F1 の行

## どこまで

1. まず確かめる:全体の `gleam test` の 1 回で、Hex の API に何回、どの test・どの写しの dir から問いが出ているかを数える(`HEX_API_URL` を記録だけする local の proxy に向けるなど、Hex に届かない形で)。kit の窓の見立てが合っているか、他の出どころ(test が自分で `gleam build` を回す写し)があるかを results に表で
2. 直す:出どころに合わせて、cache の key を写しの path に依らせない、冷えた cache に指紋を書く、test の写しが Hex に問わない形(K3 の check の逃げ方を共通の helper にする、など)のどれか。test の期待を緩めない。生成器の振る舞い(生成物)は変えない
3. 直した後に 1 をもう一度回し、問いの数が減ったこと(0 が目標)を数で
4. root の `gleam test` を 2 回。合否は出力の `passed` / `failures` の字で見る

## しないこと

- 生成物を変えること。`gleam.toml` の依存。他の便の test の期待
- 列 S・R・H の file(C9・B1a・B9 r2 が並ぶ)。`server.gleam`・`reader/*`

## 返すもの

`briefs/results-yumemi-016-f1.md`(1 の表、2 の直し方と理由、3 の数、4 の結果、確かめていないこと)。commit は 1〜3 個。

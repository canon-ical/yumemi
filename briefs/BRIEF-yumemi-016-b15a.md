# BRIEF yumemi-016-b15a ── 空の字を None と読む宣言と、入れ子の record の Args

便: yumemi-016-b15a(branch `impl/016-b15a`、作業木 `~/yumemism_repo/yumemi-016-b15a`、基点 `release/0.16.0` の `257d8d6`)
起案: 鷹野[PDM]、2026-11-12

**真壁さんへ(Sonnet)。**止め線は経過 1 時間 30 分。commit は `git-as 真壁`。tag・push・publish・`gleam.toml` の version・CHANGELOG・README は触らない。終端で柏木のゲート 2 を 1 回通す。

親ゴール: 画面の空の欄と入れ子の record を、アプリが JS の手書きなしに Service の Args として受けられる。
- 障害: 画面の空の欄 `''` が `Option(_)` の Args で None にならず、アプリが入口の前段で書き替えている
- 障害: 入れ子の record を Args に持てず、アプリが 2 本の並びに畳んでいる
- 障害: 宣言しないアプリの入口の読みが変わる

## 現在地

- 設計の正典:`~/canonical/tech/_drafts/yumemi-lambda/design.v0.md` の「B15 入力の形と入口の検査」(B15a の行)。musearch で消える JS の実物は `~/yumemism_repo/musearch/api/src/http_hooks.mjs` の 1〜168 行(`argsBefore`・`arg_*`・`attachedArgs`、読むだけ)と、`~/canonical/tech/_drafts/yumemi-kit/back-sort.md` の B15
- D0 が宣言の型 `Intake`(`EmptyIsNone(service)`・`Idempotent(service, enabled)`・`Origins(entry, env)`)と const `intake` を `src/yumemi/server.gleam` に置いた。今は `EmptyIsNone` を書くと exit 1(「生成器の不足:0.16.0 の便 B15a で入る」、`src/yumemi/gen/reader/server.gleam:1327` 付近)。この便で `EmptyIsNone` の止めだけを外す(`Idempotent`・`Origins` は B15b)
- 入口の Args の読み:`src/yumemi/server/http.mjs:160` の `decodeArg`(語彙は `option`・`list` ほか)、`:193` の `decodeArgs`。語彙は生成器が `args` の表に書く(`http.mjs:9` の注記)

## どこまで

1. `EmptyIsNone(service:)` を宣言した Service の Args では、`Option(_)` の欄に来た空の字 `''` を None と読む。宣言の無い Service は今のまま(`''` は今の読み)
2. 入れ子の record の Args:生成器が Args の欄の型が record のとき `['record', [[欄, 型の語彙], …]]` の語彙を `args` の表に書き、`decodeArg` がそれを読んで record を組む(JSON の object を受ける)。record の中の `Option`・`List`・値型・入れ子の record も今の語彙で読む。読めない欄は今の `invalid_argument` と同じ形で `field` に欄の道を入れる
3. live(画面の送り)の側:生成の live が入れ子の record の Args をどう送るかを確かめ、今の「record の欄は JSON の本文をそのまま送る」(README の 0.11.2 の節)で足りるかを results に書く。足りなければ直す
4. 宣言しないアプリの生成物が変わらないこと:`gen/fixtures/` の各 fixture を基点とこの便で生成し、1 字比べる。入れ子の record の Args を持つ fixture が今あって生成物が変わるなら、差を全部 results に挙げる
5. test:`EmptyIsNone` の有無で `''` の読みが分かれること、入れ子の record(`Option` と `List` を中に持つもの)が組めること、読めない欄の `field` の道、GET の query と POST の本文の両方
6. root の `gleam test`。合否は出力の字で見る。Hex API の失敗で落ちた件は、やり直して通ったことを書く

## しないこと

B15b(`Idempotent`・数える受け口の path・`Origins`)と、C1 のゲートの P1-2・P1-3(B15b の便)。`codec.mjs`・`contracts.mjs`(R0 が並んで走る)。`worker.mjs`・`target/*.mjs`・`back.gleam` の shell(C2 が並んで走る)。musearch のリポ(読むだけ)。

## 失敗例

- `test/yumemi_live_check.mjs` の期限の check は 0.15.0 でも負荷の下で揺れる(基点で 4 回中 3 回落ちた)。この便の落ちと取り違えない
- 宣言の無い Service の `''` の読みまで変えると、既存のアプリの入力の扱いが黙って変わる。1 の線を守る

## 返すもの

`briefs/results-yumemi-016-b15a.md`(1〜6 の充足、`decodeArg` の語彙に足したもの、test の数、1 字比べの件数、README に足す文の案、確かめていないこと)。commit は 1〜3 個。

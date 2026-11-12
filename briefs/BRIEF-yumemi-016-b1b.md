# BRIEF yumemi-016-b1b ── `Read` の app の record と値型の写し、B1a のゲートの所見

便: yumemi-016-b1b(branch `impl/016-b1b`、作業木 `~/yumemism_repo/yumemi-016-b1b`、基点 `release/0.16.0` の `ce0221e`)
起案: 鷹野[PDM]、2026-11-12

**真壁さんへ(Opus)。**止め線は経過 2 時間。commit は `git-as 真壁`。tag・push・publish・`gleam.toml` の version・CHANGELOG・README は触らない。**ゲート 2 は鷹野が起こす。真壁は柏木を起こさない。**

親ゴール: 手書きの読みのうち、app の record と値型を返す読み(musearch の約 90 本)の行の写しを、★ の JS を書かずに `returns` の型から生成器が書く。
- 障害: 行の写しを ★ が手で書き、欄の名や型の食い違いが実行時まで落ちない
- 障害: 全部の読みを `ManualRead` に戻すと Duplicate import で build が落ち、戻す道が塞がる
- 障害: 計算した列の名の読み違えで、正しい SQL を止める
- 障害: 宣言しないアプリの生成が変わる

## 現在地

- 設計の正典:`~/canonical/tech/_drafts/yumemi-lambda/design.v0.md` の「B1 手書きの読みの行の写し」と便の割りの B1b・B1c の行(先に読む。組 `#(…)` は B1c)
- B1a の実装:`gen/emit/typed_read.gleam`(Entity の写し・第 68 条・SELECT の列の名の読み)、`runtime.mjs` の `single`・`columns`。`briefs/results-yumemi-016-b1a.md`
- B1a の柏木の所見:`briefs/gate2-yumemi-016-b1a.md`(P1-2・P1-3 をこの便で)
- B2a・B2b の写しの表(`gen/emit/manual_verb.gleam`):値型・`Option`・`List`・`Key(<Entity>)` の扱いを揃える
- 置き換える先の実物(読むだけ):musearch `~/yumemism_repo/musearch`(branch staging)の `api/src/hooks.mjs` の `read_*`・`decode_*` と 11 の `*_hooks.mjs`

## どこまで

1. `returns` が app の record(`src/` の下の record、Entity でない):欄の名で列を引き、欄の型を写しの表(値型・`Option`・`List`・`Key(<Entity>)`)で写す。入れ子の record・sum の欄は exit 4 で欄を名指し、`ManualRead` に戻す 1 行を文言に出す
2. `returns` が値型:`Option(値型)`・`List(値型)`・素の型は 1 列で写す(列が 2 つ以上なら exit 4)
3. 組 `#(…)` は B1c の待ちの行(exit 1)で名指す
4. B1a の P1-2:読みどうしの import を、同じ module が 2 度出るときに 1 行へ束ねる(全部の読みを `ManualRead` に戻しても build が通る)。test を 1 本
5. B1a の P1-3:SELECT の列の名の読みで、深さ 0 の `IS [NOT] DISTINCT FROM`、空白を含む `::型`(`::double precision`・`::timestamp with time zone`)、`CAST(… AS …)`、式に `AS` の無い別名、空白・`,`・`'`・`--` を含む引用の名を正しく読む。test に各形を 1 行
6. musearch の数え:B1a と同じ数え方で、B1b で宣言に移せる読みの数と、B1c(組)・★ に残る数を results に
7. test:fixture に record と値型の `Read` を足し、写し・止め・宣言しない fixture の生成物が基点と 1 字も変わらないこと(golden の比べ)。生成した app を build して偽の DB の行で読みが通ること
8. root の `gleam test`。合否は出力の `passed` / `failures` の字で見る。Hex API の失敗(rate limit)で落ちた件は、その module を単独で回し直して通ったことを書く

## しないこと

- 組の写し(B1c)。musearch の hooks を消すこと(追随便)
- 列 H の `http.mjs`・`live.mjs`(B6 が並ぶ)。列 F の `emit/gate.gleam`・`emit/front.gleam`(F2 が並ぶ)。列 S の `back.gleam` の shell・`target/*`
- `server.gleam`・`reader/server.gleam` は B6 も触る。自分の項の所だけを足し、並べ替え・書式の直し・他の項の注記の書き替えをしない。新しい条を取るなら第 71 条から(results に「merge の順で振り直す」と書けば足りる)

## 失敗例

- 生成の `.gleam` を直したら生成し直す。committed fixture の生成物を手で直さない。fixture に test 用の symlink を置いたら外してから test を回す

## 返すもの

`briefs/results-yumemi-016-b1b.md`(1〜8 の充足、6 の数、使った条の番号、生成物の差の一覧、test の数、README に足す文の案、確かめていないこと)。commit は 1〜3 個。

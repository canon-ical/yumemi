# BRIEF yumemi-016-b1c ── `Read` の組 `#(…)` の写し、NULL の列を黙って値にしない

便: yumemi-016-b1c(branch `impl/016-b1c`、作業木 `~/yumemism_repo/yumemi-016-b1c`、基点 `release/0.16.0` の `7829ac1`)
起案: 鷹野[PDM]、2026-11-13

**真壁さんへ(Opus)。**止め線は経過 2 時間。commit は `git-as 真壁`。tag・push・publish・`gleam.toml` の version・CHANGELOG・README は触らない。**ゲート 2 は鷹野が起こす。真壁は柏木を起こさない。**

親ゴール: musearch の手書きの読みのうち組を返す 94 本の行の写しを、★ の JS を書かずに `returns` の型から生成器が書く。計算した列が NULL のときに黙って 0 や `"null"` を返さない。
- 障害: 組の読みが ★ の JS に残り、列の並びと型の食い違いが実行時まで落ちない
- 障害: Option でない欄・素の値型の列が NULL だと、黙って 0・`"null"`・false・`[]` になる
- 障害: 宣言しないアプリの生成が変わる

## 現在地

- 設計の正典:`~/canonical/tech/_drafts/yumemi-lambda/design.v0.md` の「B1 手書きの読みの行の写し」と便の割りの B1c の行(先に読む)
- B1a・B1b の実装:`gen/emit/typed_read.gleam`(`resolve` で別名を辿る、組は今 B1c の待ちの行)、`runtime.mjs` の `single`・`columns`・`width`・`'row'`。`briefs/results-yumemi-016-b1b.md`
- B1b の柏木の所見:`briefs/gate2-yumemi-016-b1b.md`(P1-1・P1-2・P1-3 をこの便で)
- 置き換える先の実物(読むだけ):musearch `~/yumemism_repo/musearch`(branch staging)の `api/src/hooks.mjs` の `read_*` のうち組を返すもの

## どこまで

1. 組 `#(…)`(字のままと、別名 `pub type X = #(…)` を `resolve` で辿ったもの):列の位置で写す。組の各欄は写しの表(値型・`Option`・`List`・`Key`)で、入れ子の組・record・sum の欄は exit 4 で名指す。SELECT の列の数が字から分かるときは組の大きさと突き合わせ、違えば exit 4。`*` は runtime が列の数を見る。待ちの行を外す
2. B1b の P1-1 NULL:Option でない欄・素の値型の列が NULL なら、黙って値にせず欄(か列の位置)を名指して 503 の失敗にする(`read.columns` と同じ落ち方)。B1a(Entity)・B1b(record・値型)・B1c(組)の 3 つとも。Entity の codec の振る舞いを変えるなら、宣言しない app の読みが変わらないことを確かめて results に
3. B1b の P1-2:Entity の型と同じ名の app の record、`entity/` の下の Entity でない型の案内を正しい文言に
4. B1b の P1-3:列の名の読みの近似(`::char varying`・`::interval second`・`NOTNULL`・`ISNULL`・`E'…\'…'`)を正しく読む。test に各形 1 行
5. musearch の数え:B1b と同じ数え方で、B1c で宣言に移せる組の数と ★ に残る数を results に
6. test:fixture に組の `Read` を足し、写し・止め・NULL・宣言しない fixture の生成物が基点と 1 字も変わらないこと(golden の比べ)。生成した app を build して偽の DB の行で読みが通ること
7. root の `gleam test`。合否は出力の `passed` / `failures` の字で見る。Hex の rate limit で落ちた件は、その module を単独で回し直して通ったことを書く

## しないこと

- musearch の hooks を消すこと(追随便)
- 列 H の `http.mjs`・`live.mjs`(B6 r2 が並ぶ)。列 S の `back.gleam` の shell・`target/*`・`outbox.mjs`・`cron.mjs`・`system.mjs`(C10 が並ぶ)。列 F の `gen_ffi.mjs`(F3 が並ぶ)
- `server.gleam`・`reader/server.gleam` は自分の項の所だけ。新しい条を取るなら第 73 条から(results に「merge の順で振り直す」と書けば足りる)

## 失敗例

- 生成の `.gleam` を直したら生成し直す。committed fixture の生成物を手で直さない。fixture に test 用の symlink を置いたら外してから test を回す

## 返すもの

`briefs/results-yumemi-016-b1c.md`(1〜7 の充足、NULL の落ち方、5 の数、使った条の番号、生成物の差の一覧、test の数、README に足す文の案、確かめていないこと)。commit は 1〜3 個。

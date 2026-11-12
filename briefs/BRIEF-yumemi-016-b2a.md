# BRIEF yumemi-016-b2a ── 手書きの verb の口(`ManualVerb`)の生成と runtime の振り分け

便: yumemi-016-b2a(branch `impl/016-b2a`、作業木 `~/yumemism_repo/yumemi-016-b2a`、基点 `release/0.16.0` の `323f230`)
起案: 鷹野[PDM]、2026-11-12

**真壁さんへ(Opus)。**止め線は経過 2 時間。commit は `git-as 真壁`。tag・push・publish・`gleam.toml` の version・CHANGELOG・README は触らない。**ゲート 2 は鷹野が起こす。真壁は柏木を起こさない。**

親ゴール: 手書きの SQL の書きを、★ の JS の振り分け(musearch の `stageManual` 387 行)を書かずに、宣言 1 行で app に入れられる。
- 障害: 引数の並べ替え・値型の写し・`at` と新しい id の差し込みを ★ が手で書き、型の検査を通らずに DB で落ちる
- 障害: `SECRET_HMAC` が短い app が、保存した HMAC の像(API key・MCP の grant・claim code)を失う形で止まる
- 障害: 宣言しないアプリの生成が変わる

## 現在地

- 設計の正典:`~/canonical/tech/_drafts/yumemi-lambda/design.v0.md` の「B2 手書きの verb の口」と「便の割り ── yumemi 0.16.0 の便」の B2a の行(先に読む)
- 型は D0 で置いてある:`src/yumemi/server.gleam:241` の `ManualVerb(service:, name:, query:, args:, lock:, checks:)`。reader は `gen/reader/server.gleam:766` の `manual_verb_of` で読み、`:1307` の待ちの行(`"B2a"`)で exit 1 にしている。`lock`・`checks` は `:1309` の行で B2b を名指す
- 手で書いている今の実物(読むだけ):musearch `~/yumemism_repo/musearch`(branch `staging`)の `api/src/hooks.mjs` の `stageManual`(417〜803)と値型の写し(241〜294)、Gleam の `verb_manual.gleam`・`verb_legacy.gleam`
- 既存の verb の生成は `gen/emit/verb.gleam`、runtime の `stageVerb` は `runtime.mjs:423` 付近。B3 の `new_<entity>()` と `ctx.newId` は `runtime.mjs` と生成の `key.gleam`(`briefs/results-yumemi-016-b3.md`)

## どこまで

1. `verbs(ManualVerb)` の待ちの行を外し、生成器が `src/gen/verbs/<service>.gleam` に型付きの口 `<name>` を書く。SQL は `db/queries/<service>/<query>.sql`(★)。`args` の並びの順に値を置き、型の字を Gleam の型と DB の値型の写しに引く。`"yumemi.At"` は runtime が要求の `at` を、`"yumemi.NewKey"` は B3 と同じ通し番号の列から新しい id を入れる(呼ぶ側の口の引数に出さない)
2. runtime の振り分け:生成の口が積んだ文を、既存の verb と同じ transaction に同じ順で積む。冪等のやり直しで `NewKey` の id がずれないこと(B3 の `newId` と同じ seed の列)
3. 読みで止める(exit 4、条の番号は第 63 条から merge の順。この便で使った番号を results に書く):`query` の SQL file が無い(exit 3 でよい)、`args` の型の字が写しの表に無い、`service` が宣言に無い、同じ Service に同じ `name` が 2 つ
4. `lock: True`・`checks` が空でないものは、今の待ちの行のまま B2b を名指して止める(この便では外さない)
5. B15b が残した C1 のゲート 2 の P1-3 の残り(鷹野の裁定):`runtime.mjs:90` の `labeledHmac` で `SECRET_HMAC` が 32 字より短いとき、**断らず**、isolate ごとに 1 度だけ警告の log を 1 行出す(値を含めない、名と長さだけ)。断ると鍵を替えるしかなく、保存した HMAC の像が全部引けなくなるため(`briefs/gate2-yumemi-016-b15b.md` の P1-2)
6. B3 のゲート 2 の P1-4(`briefs/gate2-yumemi-016-b3.md`):connector の log の `http_status`(`runtime.mjs:230`)は 400〜599 だけを取る。C4a の `aws/call.mjs` の `read_failed` が 200 を付けるため
7. B3 のゲート 2 の P1-5:生成の `key.gleam` の名の衝突(Entity `x` と Entity `new_x`、Entity の module の名 `io`・`er` ほか生成の module と重なる名)を reader で止める(exit 4)
8. test:fixture に `ManualVerb` を書いた app を 1 つ足し、生成の口の字・runtime で `At`・`NewKey` が入ること・冪等のやり直しで id が同じこと、3 と 7 の止め、5 の警告が 1 度だけ出て値を含まないこと、6 の 200 が `http_status` に出ないこと。宣言しない fixture の生成物が基点と 1 字も変わらないこと(golden の比べ)
9. root の `gleam test`。合否は出力の `passed` / `failures` の字で見る。Hex API の失敗(rate limit)で落ちた件は、その module を単独で回し直して通ったことを書く

## しないこと

- `lock` の先頭と `checks`(B2b)。musearch の `stageManual` を消すこと(追随便 U-B2a)
- 列 H の `http.mjs`・`live.mjs`(B13 が並んで走る)。列 S の `back.gleam` の shell・`worker.mjs`・`target/*`・`cron.mjs`(C4b が並ぶ)。列 A の `gear.gleam`・`gear_ffi.mjs`・`kit.gleam`(G2 が並ぶ)
- `server.gleam`・`reader/server.gleam` は B13 も触る。自分の項の所だけを足し、並べ替え・書式の直し・他の項の注記の書き替えをしない

## 失敗例

- `test/yumemi_live_check.mjs` の期限の check は 0.15.0 でも負荷の下で揺れる。この便の落ちと取り違えない
- 生成の `.gleam` を直したら生成し直す。committed fixture の生成物を手で直さない

## 返すもの

`briefs/results-yumemi-016-b2a.md`(1〜9 の充足、使った条の番号、値型の写しの表、生成物の差の一覧、test の数、README に足す文の案、確かめていないこと)。commit は 1〜3 個。

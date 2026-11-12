# BRIEF yumemi-016-c4b ── 生成器が `shell.lambda.mjs` と `targets.json` を書く、cron の式の写しと第 59 条

便: yumemi-016-c4b(branch `impl/016-c4b`、作業木 `~/yumemism_repo/yumemi-016-c4b`、基点 `release/0.16.0` の `323f230`)
起案: 鷹野[PDM]、2026-11-12

**真壁さんへ(Opus)。**止め線は経過 2 時間。commit は `git-as 真壁`。tag・push・publish・`gleam.toml` の version・CHANGELOG・README は触らない。**ゲート 2 は鷹野が起こす。真壁は柏木を起こさない。**

親ゴール: `targets` に `Lambda` を書いた app は、1 回の gen で Lambda の関数に置ける殻と deploy の表が出て、router を書き替えるだけで Workers から切り替わる。
- 障害: 殻と表を利用者が手で書き、Workers の側と版や cron の式がずれる
- 障害: 待機の側が Service や ★ の古いまま眠り、health では見分けられない(障害 F4)
- 障害: viewer が `x-forwarded-host` を名乗り、app の別の入口の host に成りすます
- 障害: 宣言しないアプリの生成が変わる

## 現在地

- 設計の正典:`~/canonical/tech/_drafts/yumemi-lambda/design.v0.md` の「契約の働き 1・2・4」「生成器の出力」「新しい条文」の第 59・60 条と、「便の割り ── yumemi 0.16.0 の便」の C4b の行(先に読む)
- 殻の runtime(C4a):`src/yumemi/server/target/lambda.mjs` の `lambda(app, options)`。`briefs/results-yumemi-016-c4a.md`、柏木の所見 `briefs/gate2-yumemi-016-c4a.md`(P1-2・3・4・6 をこの便で拾う)
- C2 の読みと出力:`targets` の読み、`build.mjs`・health(`gen/emit/back.gleam:1443` の `build_files`・`:1475` の `shell_health`)。`Lambda` を宣言すると今は `gen/reader/server.gleam:1304` の待ちの行(`"C4b"`)で exit 1。柏木の所見 `briefs/gate2-yumemi-016-c2.md` の P1-2
- 庵野の PoC:`~/canonical/tech/_drafts/yumemi-lambda/poc-p1-p2-p5.md`(P5 の本文の上限は字で約 6MB・バイナリで約 4.5MB)、`poc-p4.md`(streamify した handler を SQS・Scheduler から呼べるか)
- ★ の警告に使う走査:`gen/gear.gleam` の `workers_parts`(G2 が並んで中身を絞る。この便は呼ぶだけ)

## どこまで

1. 待ちの行を外し、`Lambda` を含む app にだけ `src/gen/shell.lambda.mjs` と `src/gen/targets.json` を書く(design「生成器の出力」)。`shell.lambda.mjs` は `lambda(app, {build, crons, secrets, …})` を呼ぶ
2. **handler の export(P4 の答え、`poc-p4.md`)**:streamify した handler の 1 本で足りる(3 つの入口とも event が届き、SQS の `batchItemFailures` も読まれた)。`shell.lambda.mjs` の export は `handler` の 1 本。ただし実機で壊れた 2 か所を `lambda.mjs` で直す:
   - **投げが成功に化ける**:streamify した handler の中で投げると、通常の Invoke(SQS・Scheduler)では成功(payload 0 byte)になり、SQS では `deliver` が投げたバッチが再配達も DLQ も無く消えた。SQS の道は投げを捕まえて、そのバッチの全件を `batchItemFailures` に返す(行は残り、Queue が配り直す)
   - **Scheduler の道の投げ(鷹野の裁定)**:関数を 2 つに割らない。投げを捕まえて値を含まない log を 1 行出し、正常に返す。確かさは次の起床と cron の sweep が持つ(design「契約の働き 2」と同じ考え)。知らない event も、投げても成功に化けるので同じく log の 1 行にする(Function URL の道は今のまま 4xx・5xx を返す)。`stream.destroy(err)` は Node 24 で process ごと落ちたので使わない
   - **本文の無い応答の status と header が落ちる**:403・302・204・304 が 200 の空になり、302 の `location` と殻自身の 403 も落ちた。`HttpResponseStream.from` の後、本文が無くても空の chunk を 1 つ書く
   - **test の偽の `awslambda` を実機の振る舞いに寄せる**:今の偽物では上の 2 つが通ってしまう。偽物は「chunk を 1 つも書かなければ status と header を捨てる」「handler の投げを成功(空の返り)として返す」の 2 つを真似る。直す前の `lambda.mjs` で test が落ちることを確かめる
3. cron の式の写し:`server.cron` の Workers の 5 欄の式を EventBridge Scheduler の `cron(…)` に写す(`"0 16 * * *"` → `cron(0 16 * * ? *)`)。第 59 条(exit 4、`Lambda` を宣言した app だけ):5 欄でない、日と曜日の両方が `*` でない、Scheduler に無い綴り。文言に写した先の式を添える。`targets.json` に Workers の式と Scheduler の式の組
4. **版の印の `input`(C2 の P1-2、鷹野の裁定)**:health・`build.mjs`・`targets.json` の `input` を、宣言の字だけでなく back の生成物と ★ の中身まで含めた hash にする。待機の側が Service や ★ の古いまま眠るのを見分けるため。**今の `back_hash`(`back.gleam:218`)は生成物の頭の印にも使われるので替えない**。別の hash を足し、`Lambda` を宣言した app の 3 つにだけ使う(宣言しない app の生成物の頭が 1 字も変わらないこと)。`build.mjs` 自身と `targets.json` は hash に入れない。何を入れたかを results に並べる
5. `x-forwarded-host`(C4a の P1-3):CloudFront の viewer-request の Function が Host から毎回上書きする形を、Function の JS の字ごと `targets.json` に載せる(か生成の file にして `targets.json` が名指す)。viewer の header を通すと利用者が `<NAME>_HOST` を名乗れることを、表の注に 1 行
6. framework の env の名(C4a の P1-4):`YUMEMI_OUTBOX_QUEUE_URL`(字)・`YUMEMI_ORIGIN_SECRET`(秘密)を `targets.json` の env の表に、app の宣言の名と並べて載せる
7. streaming の道(C4a の P1-6):`lambda.mjs` の本文の書き出しで `write` が詰まったら `drain` を待つ。本文の上限(P5)を越える要求・応答で何が起きるか(Function URL が先に 413 を返すか、殻で見るか)を決め、殻で見るなら 413 にする。決めと理由を results に
8. ★ の警告(条でない、exit 0、design「新しい条文」の最後の行):`Lambda` を宣言した app の ★ の JS が Workers の部品に触れていれば `[exit 0 警告] <面>: ★ が Workers の部品に触れている ── <最初の 1 か所>ほか N か所。Lambda では動かない` を 1 行。`gear.workers_parts` を呼ぶ
9. test:fixture に `targets = [Workers, Lambda(faces: [])]` と cron を書いた app を 1 つ足し、2 の export・3 の写しと第 59 条の止め・4 の hash が ★ を 1 字替えると変わること・5・6 の表の中身・7・8。`shell.lambda.mjs` を node で import して、偽の Function URL・SQS・Scheduler の event が通ること(C4a の check の偽の event を借りてよい)。宣言しない fixture の生成物が基点と 1 字も変わらないこと(golden の比べ)
10. root の `gleam test`。合否は出力の `passed` / `failures` の字で見る。Hex API の失敗(rate limit)で落ちた件は、その module を単独で回し直して通ったことを書く

## しないこと

- cron の鍵 `framework/cron_lease` と outbox・cron の seed(C5)。面を Lambda の関数に入れること(`faces` の中身・静的な file、C8)。合図(C7)。deploy の台本
- 列 R の `runtime.mjs`・`emit/runtime.gleam`・`emit/codec.gleam`・`emit/verb.gleam`(B2a が並ぶ)。列 H の `http.mjs`・`live.mjs`(B13 が並ぶ)。列 A の `gear.gleam`・`gear_ffi.mjs`・`kit.gleam`(G2 が並ぶ、呼ぶだけ)
- `server.gleam`・`reader/server.gleam` は B2a・B13 も触る。自分の項の所だけを足し、並べ替え・書式の直し・他の項の注記の書き替えをしない
- AWS の実機

## 失敗例

- `test/yumemi_live_check.mjs` の期限の check は 0.15.0 でも負荷の下で揺れる。この便の落ちと取り違えない
- 生成の `.gleam` を直したら生成し直す。committed fixture の生成物を手で直さない

## 返すもの

`briefs/results-yumemi-016-c4b.md`(1〜10 の充足、`targets.json` の形の全文の例、hash に入れたもの、使った条の番号、生成物の差の一覧、test の数、README に足す文の案、確かめていないこと)。commit は 1〜3 個。

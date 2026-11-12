# BRIEF yumemi-016-c9 ── アプリの間の読みの入口(`System`・`SystemCall`、B10)と `AppSystem` を Lambda の署名付きの HTTP に、consumer の業務の失敗を done に

便: yumemi-016-c9(branch `impl/016-c9`、作業木 `~/yumemism_repo/yumemi-016-c9`、基点 `release/0.16.0` の `bab8c3a`)
起案: 鷹野[PDM]、2026-11-12

**真壁さんへ(Opus)。**止め線は経過 2 時間 30 分。commit は `git-as 真壁`。tag・push・publish・`gleam.toml` の version・CHANGELOG・README は触らない。**ゲート 2 は鷹野が起こす。真壁は柏木を起こさない。**

親ゴール: アプリの間の読みと IdP が app を呼ぶ口が、Workers でも Lambda でも同じ宣言で動く。Queue と cron の受けが、業務の失敗で回り続けない。
- 障害: アプリの間の読みが ★ の JS(musearch の `crm_read.mjs` 143 行)と Workers の service binding に閉じ、Lambda では呼べない
- 障害: Lambda の HTTP の入口に、署名の無い呼びや古い署名のやり直しが通る
- 障害: 業務の失敗(P0001・Fail)で終わった受けが done にならず、Queue の再試行と毎時の sweep で送り直され続ける(C5 の決まった seed の後は主キーがぶつかり 503 → DLQ を毎時くり返す)
- 障害: 宣言しないアプリの生成と振る舞いが変わる

## 現在地

- 設計の正典:`~/canonical/tech/_drafts/yumemi-lambda/design.v0.md` の「B10 アプリの間の読みの入口」「契約の働き 7」の最後の行(`AppSystem` と B10 の入口は Lambda で `POST <prefix>/_yumemi/system/<name>/<method>` に HMAC、秘密 `YUMEMI_SYSTEM_KEY`)と、便の割りの C9 の行(先に読む)
- 型は D0 で置いてある:`server.gleam:390` の `System`、`:183` の `SystemCall(name:, system:, method:)`。待ちの行は `reader/server.gleam:1314`・`:1315`(`"C9"`)
- 今の `AppSystem`:`worker.mjs:40〜65` の `WorkerEntrypoint`。Lambda の殻は `target/lambda.mjs`(C4a・C4b、`lambdaApp`)
- 業務の失敗の受け:`worker.mjs:41`(Queue の `message.retry()`)、`runtime.mjs:561`(`reject` が `outbox_done` を入れない)、`cron.mjs:30〜32`(`conflict`・40001 以外は投げ直す)。柏木の所見 `briefs/gate2-yumemi-016-b2b.md` の P1-4、`briefs/gate2-yumemi-016-c5.md` の P1-4
- 置き換える先の実物(読むだけ):musearch `~/yumemism_repo/musearch`(branch staging)の `api/src/crm_read.mjs`

## どこまで

1. `systems(System)`:生成器が Workers の `WorkerEntrypoint` の口と、Lambda の `POST <prefix>/_yumemi/system/<name>/<method>` の口を両方書く。主体は入口そのもの(Staff でない)。口ごとの Service と返す欄は宣言のとおり。待ちの行を外す
2. `SystemCall`:呼ぶ側の connector の port。Workers は service binding、Lambda は env `<SYSTEM>_URL` へ HMAC の署名付きの POST。生成の `targets.json` の env の表に `<SYSTEM>_URL`(vars)と `YUMEMI_SYSTEM_KEY`(secret)を足す
3. 署名:秘密 `YUMEMI_SYSTEM_KEY`、時刻と本文の hash を署名に含め、時刻のずれ(例えば 5 分)を越えたら断る、比べは時間差の無い形。断りは 401 と log の 1 行(値は出さない)。署名の形を results に
4. `AppSystem`(IdP が app を呼ぶ口)も 3 の HTTP の口を Lambda で持つ。Workers は今の `WorkerEntrypoint` のまま
5. **consumer の業務の失敗を done に(鷹野の裁定)**:Queue の受けと sweep の送り直しで、業務の失敗(P0001・Fail・`reject`)で終わった行は done にして log を 1 行出し、retry に回さない。cron の `eachDue` は業務の失敗の行を飛ばして残りの行を回す(`conflict`・40001 と同じ扱い)。DB・connector の失敗は今のまま再試行。C5 の決まった seed の下で、`reject` が auto_key の Entity を作る受けが 2 回目に主キーでぶつからないこと(done になるので 2 回目が来ない)の test
6. test:1〜4 を Workers の偽の binding と Lambda の偽の event の両方で(署名の合う・合わない・古い時刻・本文の差し替え)、5 の Queue・sweep・cron の 3 つの道。宣言しない fixture の生成物が基点と 1 字も変わらないこと(golden の比べ)
7. root の `gleam test`。合否は出力の `passed` / `failures` の字で見る。Hex API の失敗(rate limit)で落ちた件は、その module を単独で回し直して通ったことを書く

## しないこと

- musearch の `crm_read.mjs` を消すこと(追随便)。AWS の実機
- 列 R の `runtime.mjs` は 5 の `reject` の done の所だけ(B1a が並んで `runtime.mjs` を触るので、他の行に触らない)。列 H の `http.mjs`・`live.mjs`(B9 r2 が並ぶ)。列 F の `gen_ffi.mjs`(F1 が並ぶ)
- `server.gleam`・`reader/server.gleam` は B1a も触る。自分の項の所だけを足し、並べ替え・書式の直し・他の項の注記の書き替えをしない。条の番号は第 68 条から(並ぶ便も番号を取るので、results に「merge の順で振り直す」と書けば足りる)

## 失敗例

- 生成の `.gleam` を直したら生成し直す。committed fixture の生成物を手で直さない

## 返すもの

`briefs/results-yumemi-016-c9.md`(1〜7 の充足、署名の形、使った条の番号、生成物の差の一覧、test の数、README に足す文の案、確かめていないこと)。commit は 1〜3 個。

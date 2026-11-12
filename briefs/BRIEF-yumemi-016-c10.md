# BRIEF yumemi-016-c10 ── アプリの間の呼びのやり直しを断る nonce、service binding だけを呼ぶ止め、`conflict` が続く受けの log

便: yumemi-016-c10(branch `impl/016-c10`、作業木 `~/yumemism_repo/yumemi-016-c10`、基点 `release/0.16.0` の `15eb120`)
起案: 鷹野[PDM]、2026-11-13

**真壁さんへ(Opus)。**止め線は経過 2 時間。commit は `git-as 真壁`。tag・push・publish・`gleam.toml` の version・CHANGELOG・README は触らない。**ゲート 2 は鷹野が起こす。真壁は柏木を起こさない。**DDL を足すので results に `## DDL` の節を置く(当てるのは鷹野)。

親ゴール: アプリの間の呼びと Queue の受けで、C9 のゲートが残した穴を publish の前に閉じる。
- 障害: 署名付きの HTTP の要求を写した人が、5 分の窓の内に `app/session` を流し直して新しい session を得る
- 障害: wrangler で決める DO・KV・R2 の binding の名と `SystemCall` の名が重なり、その binding の `get` の返りが業務の結果になる
- 障害: verb の `checks` に `conflict` の名を付けると、業務の確かめの落ちが CAS の負けに化けて retry され続ける
- 障害: `conflict` が続く受けが、log を出さずに DLQ と毎時の sweep を回り続ける
- 障害: 宣言しないアプリの生成と振る舞いが変わる

## 現在地

- 設計の正典:`~/canonical/tech/_drafts/yumemi-lambda/design.v0.md` の便の割りの C10 の行と「契約の働き 7」の最後の行(先に読む)
- C9 の柏木の所見:`briefs/gate2-yumemi-016-c9.md`(P1-1)、`briefs/gate2-yumemi-016-c9-r2.md`(P1-1)、`briefs/gate2-yumemi-016-c9-r3.md`(P1-A・P1-B)
- 署名の確かめ:`src/yumemi/server/system.mjs` の `verify`・`systemHttp`、呼ぶ側の `systemCall`。consumer の受け:`outbox.mjs` の `settled`、`worker.mjs:48`、`target/lambda.mjs` の SQS の道。verb の checks の名の検査:`gen/emit/manual_verb.gleam`
- framework の DDL の手本:`gen/emit/cron_lease.gleam`・`gen/emit/counter.gleam`(B6 は r2 で並ぶ)

## どこまで

1. nonce:署名の字に要求ごとの nonce(呼ぶ側が作る乱数)を足すか、`(署名)` そのものを 5 分の窓のあいだ覚える表 `framework/system_nonce`(DDL、主キーで 2 回目を断る、窓の外を掃除)を置き、同じ要求の 2 回目を 401(reason `replay`)にする。署名の版の名は、字を変えるなら v2 にし、v1 を受けるかを決めて results に。`systems` か `Lambda` を宣言した app にだけ出す
2. 呼ぶ側の binding:`systemCall` が binding を使うのは `typeof binding.fetch === 'function'`(service binding)のときだけ。それ以外の object は使わず `<SYSTEM>_URL` の道か投げ。workerd の上で R2・KV・DO の namespace の stub が `fetch` を持たないことを確かめて results に(確かめられなければ書く)
3. `checks` の名の `conflict`:手書きの verb の `checks` に `conflict` の名を付けたら生成で止める(既にある第 63 条の止めに足す)
4. `conflict` が続く受け:consumer の受けで `conflict` の retry の数を数え(Queue の `attempts`、Lambda の SQS の `ApproximateReceiveCount`)、閾値(例えば 5)を越えたら log を 1 行(`{"yumemi":"outbox.conflict_repeated",kind,id,attempts}`、値は出さない)。done にはしない
5. test:2 回目の同じ要求が断られること、窓の外の掃除、DO の stub と同じ名の `SystemCall` が binding を使わないこと、`conflict` の名の止め、retry の数の log。宣言しない fixture の生成物と振る舞いが基点と変わらないこと(golden の比べ)
6. root の `gleam test`。合否は出力の `passed` / `failures` の字で見る。Hex の rate limit で落ちた件は、その module を単独で回し直して通ったことを書く

## しないこと

- 列 H の `http.mjs`・`live.mjs`(B6 r2 が並ぶ)。列 R の `runtime.mjs` は要るなら 1 か所まで(B1b が並ぶ)。列 F の `gen_ffi.mjs`(F3 が並ぶ)
- `server.gleam`・`reader/server.gleam` は自分の項の所だけ。新しい条を取るなら第 73 条から(results に「merge の順で振り直す」と書けば足りる)

## 失敗例

- 生成の `.gleam` を直したら生成し直す。committed fixture の生成物を手で直さない。fixture に test 用の symlink を置いたら外してから test を回す

## 返すもの

`briefs/results-yumemi-016-c10.md`(1〜6 の充足、`## DDL`、nonce の形と版の決め、2 の確かめ、使った条の番号、生成物の差の一覧、test の数、README に足す文の案、確かめていないこと)。commit は 1〜3 個。

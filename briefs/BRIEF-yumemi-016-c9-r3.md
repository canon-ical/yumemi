# BRIEF yumemi-016-c9 r3 ── 2 回目のゲートの P0-1(CAS の `conflict` を done にして捨てる)、workerd の `redirect`、P1-3・P2

便: yumemi-016-c9 r3(branch `impl/016-c9`、作業木 `~/yumemism_repo/yumemi-016-c9`、基点はこの BRIEF の commit(r2 `9c203ec` の上))
起案: 鷹野[PDM]、2026-11-12

**真壁さんへ(Opus、`--p0`)。**止め線は経過 1 時間。commit は `git-as 真壁`。tag・push・publish・`gleam.toml` の version・CHANGELOG・README は触らない。**ゲートは鷹野が起こす。真壁は柏木を起こさない。**

親ゴール: 同時の書きで負けた Queue の受けが黙って捨てられない。Workers の呼ぶ側が Lambda の呼ばれる側へ届く。

## 現在地

柏木の 2 回目のゲート:`briefs/gate2-yumemi-016-c9-r2.md`(P0 1 件、P1 3 件、P2 5 件)。再現の script はゲートの「走らせたもの」に。

## どこまで(鷹野の裁定)

1. **P0-1 `conflict` は投げて retry に回す**:`outbox.mjs` の `settled` で、P0001 のうち message が `conflict`(verb の CAS の負け、`framework.require_rows(…,'conflict')`)は done にせず投げる(Workers は `message.retry()`、Lambda は `retry`)。`runtime.mjs:595` の断りの verb の P0001 も同じ扱い(`conflict` は投げ、他の P0001 は done)。cron の `eachDue` が `conflict` を次の起床に残す形と揃える。柏木の再現(`conflict.mjs`)で、r2 は done、r3 は retry になる test
2. **P2-1(merge の前に要る)**:呼ぶ側の fetch の `redirect:'error'` を `redirect:'manual'` に(workerd は `error` を受けず毎回 503 になる)。3xx は今の判定のまま投げる。test で 3xx が投げになること
3. P1-3:第 69 条の名の重なりの止めを `targets.notes` の側へ移し(または `targets.env_rows` を引いて)、app の他の宣言の binding・env の名(blobs の R2、KEK・seals、DO の namespace、`<ENTRY>_HOST` ほか)との重なりも止める。test に 1 行(R2 の binding `FILES` と `SystemCall(files, …)`)
4. P2-2:呼ぶ側の `response.status!==401` を外し、`{code}` の有無だけで業務の 4xx と基盤の失敗を見分ける
5. P2-3:第 69 条で `SystemCall` の口の名も `WorkerEntrypoint` の予約の名で止める
6. P2-4:`YUMEMI_APP_SYSTEM_KEY` と `_PREVIOUS` の行の注を「app ごとに別の値(IdP は呼ぶ app ごとに鍵を持つ)」に
7. P2-5:`test/yumemi_016_c9_check.mjs:79` の古い文言
8. `node test/yumemi_016_c9_check.mjs` と gleam の `yumemi_016_c9_test`・`yumemi_016_d0_test`・`yumemi_016_c4b_test` の module を回し、合否を出力の字で見る。root の `gleam test` は回さなくてよい

## しないこと

P1-1(nonce)、P1-2(IdP の側の鍵の持ち方、IdP の呼び手の便)。r1・r2 で触った file の外。

## 返すもの

`briefs/results-yumemi-016-c9.md` に「r3」の節を足す。commit は r3 の 1 本(この BRIEF の commit の上に積む)。

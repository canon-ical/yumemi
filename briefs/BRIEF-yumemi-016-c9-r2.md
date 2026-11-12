# BRIEF yumemi-016-c9 r2 ── ゲート 2 の P0-1(鍵が 1 つで他の app の session を発行できる)と P1・P2

便: yumemi-016-c9 r2(branch `impl/016-c9`、作業木 `~/yumemism_repo/yumemi-016-c9`、基点はこの BRIEF の commit(r1 `8a44054` の上))
起案: 鷹野[PDM]、2026-11-12

**真壁さんへ(Opus、`--p0`)。**止め線は経過 1 時間 30 分。commit は `git-as 真壁`。tag・push・publish・`gleam.toml` の version・CHANGELOG・README は触らない。**ゲートは鷹野が起こす(P0 の直しなので r2 の後にもう 1 回掛ける)。真壁は柏木を起こさない。**

親ゴール: アプリの間の読みの入口を開けても、呼ぶ app に呼ばれる app の session の発行や他の入口の口が渡らない。Workers の service binding と同じ「入口ごとの能力」を Lambda の署名でも持つ。

## 現在地

柏木のゲート 2:`briefs/gate2-yumemi-016-c9.md`(P0 1 件、P1 6 件、P2 3 件)。柏木の再現の script は gate の「走らせたもの」に。

## どこまで(鷹野の裁定)

1. **P0-1 鍵を入口ごとに分ける**(柏木の案 (a)+(b) を合わせた形):
   - `AppSystem`(IdP が app を呼ぶ `app/*`)の HTTP は専用の秘密 `YUMEMI_APP_SYSTEM_KEY`(と `_PREVIOUS`)だけで確かめる。B10 の入口の鍵では `app/*` を通さない
   - B10 の入口 `<name>` は、その入口だけの秘密 `<NAME>_SYSTEM_KEY`(と `_PREVIOUS`)で確かめる。呼ぶ側の `SystemCall(system: "<name>")` も同じ名の秘密で署名する。X が Y と Z の入口を読んでも、Y と Z は鍵を共有しない
   - `YUMEMI_SYSTEM_KEY` の 1 つの名は無くす。`targets.json` の env の表を入口ごとの名に、注に「入口ごとに別の値、呼ぶ側と呼ばれる側でその入口の値だけを揃える」を 1 行
   - 署名の字は path(`/_yumemi/system/<name>/<method>` で入口の名を含む)のままでよい。版の名は v1 のまま(まだ出していない)
   - 第 68 条で `SystemCall(system: "app")` を止める
   - 柏木の再現(B10 の呼び手の鍵で `app/session` を流す)が 401 になる test。直す前の形で 200 になることを確かめる
2. **P1-6 Workers の殻も B10 と `app/*` の HTTP の口を答える**:Lambda の呼ぶ側から Workers の呼ばれる側へ届くように(指し先の組み合わせに依らず、片方だけ Lambda に切り替えても呼べる)。Workers の `WorkerEntrypoint` の RPC は今のまま残す
3. **P1-2**:呼ぶ側の fetch に `redirect: 'error'` を付け、`<SYSTEM>_URL` は `https:` だけを受ける(他は投げる)
4. **P1-3**:呼ぶ側で yumemi の `{code}` の付かない 4xx(CloudFront・WAF の 403・429、Function URL の 413)は基盤の失敗として投げる。知らない名・口の振る舞いを Workers の RPC と Lambda の HTTP で揃える(どちらに揃えたかを results に)
5. **P1-4**:鍵の受け方を `live.mjs` の `verifyingKeys` に揃える(今の鍵が無ければ断る、前の鍵が短ければ log を 1 行出して今の鍵だけで続ける)
6. **P1-5 業務の失敗に数える(鷹野の裁定)**:consumer で root の行が消えている(`loadRoot` の `not_found`)は done にして log を 1 行、cron の `eachDue` はその行を飛ばす。`reject` の断りの verb 自身の checks が出す P0001 を 503 に包まず P0001 として done にする(`runtime.mjs:593` 付近の 1 か所)
7. P2-1〜3:第 68 条で入口どうしの class の名の重なり、`WorkerEntrypoint` の予約の口の名(`fetch`・`connect`・`constructor`・`then`・`dup` ほか)、`SystemCall` の名が framework の名(`database`・`outbox` ほか)とぶつかる形を止める。binding の判定を `typeof binding === 'object'` に絞る
8. `node test/yumemi_016_c9_check.mjs` と gleam の `yumemi_016_c9_test`・`yumemi_016_d0_test`・`yumemi_016_c4b_test` の module を回し、合否を出力の字で見る。root の `gleam test` は回さなくてよい

## しないこと

P1-1(5 分の窓の内のやり直し、nonce の表と DDL は後の便)。r1 で触った file の外(Workers の殻の口に要るなら `worker.mjs`・`back.gleam` の shell まで)。

## 返すもの

`briefs/results-yumemi-016-c9.md` に「r2」の節を足す(秘密の名の表の全文を貼る)。commit は r2 の 1 本(この BRIEF の commit の上に積む。r1 と squash しない)。

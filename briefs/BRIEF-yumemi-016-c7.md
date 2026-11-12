# BRIEF yumemi-016-c7 ── 合図の Lambda の実装(API Gateway の WebSocket・`framework.live_socket`・期限の sweep)と、`live_check` の期限の検査を性質で縛る

便: yumemi-016-c7(branch `impl/016-c7`、作業木 `~/yumemism_repo/yumemi-016-c7`、基点 `release/0.16.0` の `99968ca`)
起案: 鷹野[PDM]、2026-11-13

**真壁さんへ(Opus)。**止め線は経過 2 時間 30 分。commit は `git-as 真壁`。tag・push・publish・`gleam.toml` の version・CHANGELOG・README は触らない。**ゲート 2 は鷹野が起こす。真壁は柏木を起こさない。**DDL を足すので results に `## DDL`(当てるのは鷹野)。

親ゴール: yumemi で書いたアプリの利用者が、同じ生成物を Workers と Lambda の両方に立てられる(この便は、合図(live)を Lambda でも同じ URL と同じ札で張れるようにする)。
- 障害: 合図が DO(`YumemiLive`)にあり、Lambda で socket を持てない
- 障害: 期限の過ぎた socket が Lambda で閉じずに残る
- 障害: 他人の `to` の合図を受けられる(札の確かめが Lambda の道で抜ける)
- 障害: `test/yumemi_live_check.mjs` の期限の検査が時刻の待ちで揺れ、負荷の下で 5 回中 4 回落ちる(load 21、11-12 の k3f。0.15.0 の `6908daf` でも 4 回中 3 回落ちる既存の揺れ)
- 障害: 宣言しないアプリの生成物と振る舞いが変わる

## 現在地

- 設計の正典:`~/canonical/tech/_drafts/yumemi-lambda/design.v0.md` の「契約の働き 6」と便の割りの C7 の行(先に読む)
- 札と確かめ:`src/yumemi/server/live.mjs`(`issue`・`verify`)。Workers の実装は `worker.mjs` の `YumemiLive`。AWS の口(`@connections` の POST・DELETE、SigV4)は C3 の `src/yumemi/server/aws/`、410 の `GoneException` の扱いも C3・C4a
- 毎分の cron は B5(`Wake`)、cron の鍵は C5。Lambda の殻は C4a・C4b、面を同じ関数に入れたのは C8(並んで走っているかもしれない ── `target/lambda.mjs` を触るなら 1 か所までで results に書く)
- 揺れている test:`test/yumemi_live_check.mjs` の期限の check(「a token two seconds from its expiry opens」「without the alarm the expired socket is still open before a write」ほか)。落ちは expiry の行・close 4001・`readyState` の TypeError
- 列 H の最後の便

## どこまで

1. Lambda の合図:API Gateway の WebSocket の `$connect` で `live.verify` を通し、`framework.live_socket(connection_id, to, party, exp)` に 1 行。`publish(to)` は表を `to` で引いて `@connections/{id}` へ POST、`GoneException` と期限の過ぎた行は消す。`$disconnect` で行を消す
2. 期限:cron の sweep が期限の過ぎた行の connection を閉じる(`DELETE @connections/{id}`)。B5 の毎分の起床に乗せる
3. `signal` が `null` の指し先では札を出さない(今の振る舞いと同じ)
4. **`yumemi_live_check.mjs` の期限の検査を、時刻の待ちでなく性質で縛る形に直す。**時計を差し替えられる形(`now` を渡す)にし、「期限の前は開く・後は閉じる・alarm が無ければ書きの前まで開いている」を、実時間の経過に依らずに確かめる。秒の閾値・`setTimeout` の待ちで合否を決めない
5. DDL:`framework.live_socket` を results の `## DDL` に(`Lambda` を宣言した app にだけ出す)
6. 条を足すなら第 90・91 条を使う
7. test:`$connect` の札の確かめ(他人の `to`・期限切れ・偽の札は入れない)、publish が `to` の行だけに送る、Gone と期限の行の掃除、宣言しない fixture の golden の差 0。`yumemi_live_check.mjs` は直した後に負荷をかけて(例えば `stress` か並べて 4 本)5 回回し、5 回とも通ることを results に

## しないこと

- client(`front/live_block.mjs`)の張り先は変えない(CloudFront で path を向ける形、PoC P6)
- 列 S の `back.gleam` の shell・`worker.mjs`・`target/*.mjs` は要るなら 1 か所までで results に書く。列 R の `runtime.mjs` も同じ

## 検収の形(役員 人見 2026-11-13)

- **test はこの便が触った所と足した所だけ。**root の `gleam test` の全体は流さない(全体はデリバリーの時に鷹野が 1 回)。module の単独の回しは `node build/parent/run-module.mjs <module>`(gleeunit と同じ手順、`gleam build --target javascript` の後)。作業木に `node_modules` が無ければ先に `npm ci`
- **test の合否を秒の閾値や時刻の待ちに掛けない。**性質(順序・回数・状態)で縛る
- 宣言しない fixture の生成物が基点と 1 字も変わらないことは golden の比べで見る
- 生成の `.gleam` を直したら生成し直す。committed fixture の生成物を手で直さない

## 返すもの

`briefs/results-yumemi-016-<便>.md`:どこまでの各項の充足、使った条の番号、生成物の差の一覧、走らせた test の module と数、README に足す文の案、確かめていないこと(DDL を足したなら `## DDL`)。commit は 1〜3 個。

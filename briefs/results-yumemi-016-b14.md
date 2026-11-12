# results yumemi-016-b14 ── cron の Args の窓 `Windowed`

便: yumemi-016-b14(branch `impl/016-b14`、基点 `release/0.16.0` の `9be879a`、BRIEF `a6f1198`)
実装: 真壁[IM](claude-makabe、Opus)、2026-11-13

`Windowed(service:, windows:)` を宣言すると、生成器は窓を Args の欄の順に並べて framework の `cron.windowed` に渡す仕事を書く。
窓は runtime(`yumemi/server/window.mjs`)が、起床の予定の時刻 `at` から時刻帯の暦で計算する。起きた時刻は使わない。
だから遅れた起床・やり直しの起床・2 つ目の指し先の起床でも、窓は同じになる。
宣言しない app の生成物は基点と 1 字も変わらない(全 fixture 1290 件で `same 1290 diff 0`)。

## どこまで の充足

| # | 項 | 状態 | 証拠 |
|---|---|---|---|
| 1 | `Job` に `Windowed`。runtime が契約の `at`(予定の時刻)から窓を計算して Args に入れる | 済 | 型は D0 のまま(下の「型について」)。`emit/back.gleam` の `cron_text` が `cron.windowed({record,windows:[[arg,kind,zone,n],…],…})` を書く。`server/cron.mjs` の `windowed` が `window.mjs` で窓を引き、`new Args(...)` で Service を 1 回呼ぶ。reader の B14 の exit 1 を外した |
| 2 | zone は IANA の名。月末・閏年・夏時間のある zone の境で正しい | 済 | 生成時に第 83 条で名を見る。runtime は `Intl.DateTimeFormat` で壁時計を出す。夏時間の境の扱い:無い時刻は後ろへずらし、2 度ある時刻は早い方を取る(Temporal の `compatible` と同じ)。`yumemi_016_b14_check.mjs` の「窓の値」5 件 |
| 3 | 条を足すなら第 82・83 条 | 第 82・83 条を使った(下) | `windowed_fields_clause_test`・`windowed_zone_clause_test` |
| 4 | test:3 つの窓の値(境の日付を含む)、遅れた起床でも予定の時刻の窓、両方の殻で同じ、宣言しない fixture の golden の差 0 | 済 | `test/yumemi_016_b14_test.gleam`(6 件)、`test/yumemi_016_b14_check.mjs`(13 件)、`build/b14-golden-diff.txt` |
| 5 | musearch の `hooks.mjs` 1〜56 の働きがこの宣言で書けるか | 下の「musearch」に 1 行ずつ | musearch の写し(scratchpad)で 5 つの `Hooked` を `Windowed` に替えて、今の生成器で生成した |

### 型について

D0 が入れた型は、BRIEF の叩き台(`window:` 1 つ・`MonthsBefore(n)`)とは形が違う。
D0 の型は `windows: List(Window)` で、各窓が欄の名 `arg` を持つ。窓の種類は 5 つ(`PreviousDay`・`PreviousMonth`・`MonthsBefore`・`HoursBefore`・`ScheduledAt`)。`MonthsBefore` は `months`・`zone` を持つ。
変えた理由は D0 の `server.gleam` の doc に書いてある。BRIEF が `server.gleam` に触ってよいとするのは `Windowed` の所だけで、この型を変える要は無かったので、D0 の型のまま生成を入れた。

## 条

- **第 82 条 cron の Args の窓**(exit 4)
  - Args の欄と窓が 1 対 1 でない。具体的には、窓の無い欄がある・Args に無い欄の窓がある・同じ欄に窓が 2 つある
  - 欄の型が窓と合わない。`PreviousDay` は `Date`、`PreviousMonth` は `Option(Date)`、ほかの 3 つは `Datetime`(いずれも `yumemi/time` の型)
  - `months`・`hours` が 1 より小さい
  - 同じ Service に別の窓の `Windowed` か `Hooked` を重ねた。仕事の JS の名は Service ごとに 1 つなので、重ねると名がぶつかる
- **第 83 条 窓の時刻帯**(exit 4):`zone` が IANA の時刻帯の名でない
  - 名が読めないとき(時差の字 `+09:00`、在らない名):名でないと言う
  - 大文字・小文字の違いや別名で、正の名と字が違うとき(`asia/tokyo`、`JST` を含む):生成器の Node が読む正の名を示す
  - 見るのは生成器の Node の `Intl`(`emit/window_ffi.mjs`)
- `Windowed` を宣言しない app には 1 行も出さない(`gen.gleam` の notes に `window_emit.notes(app)`)

## 作りの決め

- **窓の計算を runtime に置いた**
  - 生成器は表 `[[arg, kind, zone, n], …]` だけを書く。計算は `yumemi/server/window.mjs` の 1 か所にある
  - 両方の殻は同じ `cron_runtime.mjs` の仕事を呼ぶので、窓の値は殻に依らない
- **欄の順**:生成器は窓を、宣言の順ではなく Service の Args の欄の順に並べ直す。`new record.module.Args(...)` の位置に合わせるため
- **指し先を宣言しない app**
  - 殻は 0.15.0 の形のままで、`at` を仕事に渡さない
  - ただし窓の仕事にだけは `scheduledAt(controller.scheduledTime)` を渡し、`scheduledAt` を import する。これが無いと、窓が起きた時刻から引かれる
  - `Windowed` を宣言しない app の字は変わらない
- **仕事の返り**:`cron.windowed` は欄の名ごとの窓の字を返す。今の hook の `report` と同じ置き場
- **夏時間**:`MonthsBefore` は時刻帯の壁時計で n か月を戻す。月末は、行き先の月の最終日に寄せる
  - 例:New York の 4/15 12:00 EDT の 1 か月前は 3/15 12:00 EDT、3/15 12:00 EDT の 1 か月前は 2/15 12:00 EST
- 列 H・列 R の file(`http.mjs`・`live.mjs`・`runtime.mjs`・`emit/runtime.gleam`・`emit/codec.gleam`・`emit/verb.gleam`)は触っていない
- `server.gleam`・`model.gleam` も触っていない。reader で触ったのは、`pending_notes` の B14 の行(`Windowed` の所)だけ

## 生成物の差の一覧

- committed の fixture:差は無い
  - 全 fixture(`gen/fixtures` の 38 個、file の字と notes で 1290 件)を、基点 `9be879a` の生成器(`git archive` を scratchpad で build)と今の生成器でそれぞれ生成して突き合わせた
  - 結果は `same 1290 diff 0`(`build/b14-golden-diff.txt`)。手順は `build/b14-golden/dump.mjs`・`cmp.mjs`(b5 と同じもの)
- `Windowed` を宣言した app の生成物(lambda_target の写しの `article_title` を時刻の Args にした場合):
  - `src/gen/cron_runtime.mjs`:`export async function titleArticle(db,env,at=…,invokeImpl=invoke,schedule=null) { return cron.windowed({record:byName.article_title,windows:[['day','previous_day','Asia/Tokyo',null],…],db,env,at,invoke:invokeImpl,schedule,job:'titleArticle'}); }`
  - `src/gen/shell.mjs`・`shell.lambda.mjs`:式の分岐に `titleArticle(db,t,at,undefined,controller.cron)` / `(…,cron)` が入る(`Hooked` と同じ呼び)
  - 指し先を宣言しない app の `shell.mjs`:`titleArticle(db,t,scheduledAt(controller.scheduledTime))` が入り、`import { scheduledAt } from '…/seed.mjs'` が足る
  - `targets.json`:変わらない(式の表は仕事に依らない)
- 触った file:
  - 新:`src/yumemi/gen/emit/window.gleam`、`src/yumemi/gen/emit/window_ffi.mjs`、`src/yumemi/server/window.mjs`
  - 変更:`emit/back.gleam`(`cron_text` の Windowed の仕事、Workers の殻の宣言しない app の呼びと import)、`server/cron.mjs`(`windowed`)、`gen.gleam`(notes)、`reader/server.gleam`(B14 の待ちの行を消す)
  - test:新 `test/yumemi_016_b14_test.gleam`・`yumemi_016_b14_check.mjs`・`yumemi_016_b14_test_ffi.mjs`。変更 `test/yumemi_016_d0_test.gleam`(B14 の待ちの行を外した期待。notes 3 → 2)

## test

- 回した module(`gleam build --target javascript` の後、`node build/parent/run-module.mjs <module>`)
  - `yumemi_016_b14_test`:6 passed, 0 failures(`build/b14-test.txt`)。この中で `yumemi_016_b14_check.mjs` の 13 件が全部 ok(`build/b14-check.txt`)
  - `yumemi_016_d0_test`:7 passed, 0 failures(B14 の待ちの行を外した期待に直した)
  - `yumemi_016_b5_test`:6 passed, 0 failures(`back.gleam` の cron の道を触ったので)
  - `yumemi_016_c5_test`:5 passed, 0 failures(同上)
  - `yumemi_016_c4b_test`:11 passed, 0 failures(同上、Lambda の殻)
- root の `gleam test` の全体は回していない(BRIEF の検収の形どおり)
- check の作り(`yumemi_016_b14_check.mjs`):合否は秒や待ちに掛けていない。値・回数・同じかどうかだけで見る
  - **窓の値**(5 件):3 つの窓のそれぞれについて、境の時刻を表で見る
    - Asia/Tokyo:月末・閏年(2028-02-29)・平年・年の境
    - America/New_York:夏時間の始まり(3/8)と終わり(11/1)。無い時刻・2 度ある時刻を含む
    - Europe/London:夏時間の始まりの日
    - `HoursBefore`・`ScheduledAt` も見る
    - musearch の手書きの `cronPeriods`(写し)と、2024〜2030 の毎日 3 つの時刻(JST 0:59 前・0:00・1:00、計 7671 件)で一致する
  - **両方の殻**:lambda_target の写しの `article_title` の Args を 5 つの時刻の欄にし、`0 16 * * *` に `Windowed` を足して生成する
    - Workers の殻と Lambda の殻を同じ予定の時刻(JST 3/1 01:00)で起こすと、Service に渡る Args・`at`・seed が同じ
  - **遅れた起床**:時計(`new Date()`・`Date.now()`)を 2 日 3 時間進めても、両方の殻の Args は予定の時刻の窓のまま
  - **やり直しの起床**:同じ予定の時刻の 2 度目の起床(時計は別)でも、窓と seed は 1 度目と同じ
  - **1 回**:同じ予定の時刻に Workers と Lambda が起きても、窓の仕事は 1 回だけ走る(C5 の鍵)
  - **宣言しない app**:Workers の殻は `controller.scheduledTime` を渡すので、時計が 5 時間進んでいても同じ窓になる
  - check が効くかを確かめた:`cron.windowed` が `at` の代わりに `new Date()` を使うよう build の写しを一時的に壊すと、遅れた起床・やり直し・宣言しない app・仕事の返りの 4 件が NG になった。確かめた後で戻した

## musearch(`api/src/hooks.mjs` 1〜56 がこの宣言で書けるか)

musearch の写し(`git archive HEAD api`、scratchpad)の `server.gleam` で、下の 5 つの `Hooked` を `Windowed` に替えて今の生成器で生成した。
第 82・83 条は出ず、5 つとも `cron.windowed` の仕事になり、殻は `scheduledAt(controller.scheduledTime)` を渡した(musearch は指し先を宣言していない)。notes は替える前と同じ 71 行。musearch は書き換えていない。

- 1〜4 行(`purge_hooks`・`retirement_hooks`・`chat_rekey_hooks`・`chunk_rule` の import):**窓と関係が無い**。窓の hook でない export のために残る
- 5〜6 行(注):1〜56 が消えれば一緒に消える
- 7〜25 行(`dateText`・`cronPeriods`):**消える**。JST の前日・前月・13 か月前の計算は `window.mjs` が持つ。JST の写しと全日一致した(上の check)
- 26〜32 行 `metricsRollupArgs`:**書ける**
  - 書き方:`Windowed(service: "metrics_rollup", windows: [PreviousDay(arg: "day", zone: "Asia/Tokyo"), PreviousMonth(arg: "month", zone: "Asia/Tokyo"), MonthsBefore(arg: "purge_before", months: 13, zone: "Asia/Tokyo")])`
  - 違い:13 は Service の `pub const retention_months` から読まれていたが、宣言に字で書く。値の置き場が 2 つになる
- 33〜37 行 `postBlobSweepArgs`:**書ける**
  - 書き方:`Windowed(service: "post_blob_sweep", windows: [HoursBefore(arg: "before", hours: 24)])`
  - 違い:`ttl_hours` は上と同じく字で書く
- 39〜43 行 `storyExpireArgs`:**書ける**
  - 書き方:`Windowed(service: "story_expire", windows: [ScheduledAt(arg: "before")])`
- 45〜49 行 `imageSettleArgs`:**書ける**
  - 書き方:`Windowed(service: "image_settle", windows: [ScheduledAt(arg: "now")])`
- 51〜55 行 `chatRekeyArgs`:**書けない**
  - Args は `limit: Int`(1 回に包み直す行数 `batch`)で、時刻の窓ではない
  - 鍵の替えの仕事は B12b の `Rekey` が持つ。musearch の chat_rekey がそれに移せるかは B12b の便で見る
- (1〜56 の外)1407 行 `purgeArgs`:**書ける**
  - 書き方:`HoursBefore(arg: "before", hours: 720)`(`grace_days` 30 日を時間にした値)
  - 違い:`grace_days` は字で書く。日の単位の窓(`DaysBefore`)は無いので、日数×24 で書く

## README に足す文の案

> **cron の Args の窓(`Windowed`)**:前日分・前月分の集計や、保持期間を過ぎた行の掃除のように、Args に期間の境を入れて Service を 1 回呼ぶ仕事は、hook を書かずに `server.Windowed(service: "metrics_rollup", windows: [server.PreviousDay(arg: "day", zone: "Asia/Tokyo"), server.PreviousMonth(arg: "month", zone: "Asia/Tokyo"), server.MonthsBefore(arg: "purge_before", months: 13, zone: "Asia/Tokyo")])` と書く。窓は起床の予定の時刻から計算するので、遅れた起床・やり直し・Workers と Lambda のどちらで起きても同じ値になる。`PreviousDay` は前日の `Date`、`PreviousMonth` は月の 1 日なら前月の 1 日(`Some(Date)`)でほかは `None`、`MonthsBefore` は n か月前の同じ壁時計の時刻(月末は月の最終日に寄せる)、`HoursBefore` は n 時間前、`ScheduledAt` は予定の時刻(いずれも `Datetime`)。`zone` は IANA の時刻帯の名(`Asia/Tokyo`、`America/New_York`)で、夏時間に従う。Args の欄は全部窓で埋める(第 82 条)。

## DDL

無し。

## 確かめていないこと

- **時刻帯の表の版**:runtime は実行環境の `Intl`(ICU の tz の表)で壁時計を出す
  - Workers・Lambda の Node の tz の表が、生成器の Node(v24.22.2)と違う版のことがある
  - 時刻帯の規則が変わる国では、指し先ごとに窓がずれうる。本物の Workers と Lambda では起こしていない
- **第 83 条の判定は生成器の Node に依る**
  - 正の名の判定は `Intl` の `resolvedOptions().timeZone` との字の一致で見ている。古い Node では別名を正の名に揃えることがあり、同じ宣言が通ったり止まったりしうる
  - この Node では `Etc/UTC` が `UTC` に揃うので、`Etc/UTC` は止まり `UTC` と書けと言う
- 本物の Workers の Cron Triggers・EventBridge Scheduler・Postgres では起こしていない。偽の controller・Scheduler の event・偽の DB だけ
- 生成した `cron_runtime.mjs` が、本物の生成の registry・codec で Gleam の Service の `Args` を作れるか(`Date`・`Option(Date)`・`Datetime` の値の形):check は偽の registry で、Args に渡る値の型名と字だけを見た。musearch の写しでは生成までで、仕事は走らせていない
- やり直しの起床は、check では鍵を空にして仕事まで通した。鍵を取った後に 1 度目が落ちた場合、2 度目は C5 の鍵で飛ぶ。この扱いは C5 のままで、この便では変えていない
- root の `gleam test` の全体(デリバリーの時に鷹野さんが回す)

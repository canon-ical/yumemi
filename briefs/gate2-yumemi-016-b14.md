柏木:ゲート 2(yumemi-016-b14、`9be879a..bdd0b24`、真壁 Opus r1)の所見です。判定は **P0 無し** です。P1 が 1 件、P2 が 2 件あります。作業木は read-only のままで、commit はしていません。

## P0

**P0 無し。** 見た 4 点はどれも満たしています。

- **窓を `at` から引く:** `window.mjs` は `at` だけから窓を出します。`new Date()` と `Date.now()` は使いません。`at` の出どころは 3 つで、どれも予定の時刻です。
  - 宣言した app の Workers の殻:`scheduledAt(controller.scheduledTime)`(`back.gleam:1897`)
  - 宣言しない app の窓の仕事:同じく `scheduledTime` から(`back.gleam:1808`)
  - Lambda の殻:Scheduler の `at`(`lambda.mjs:199`)
  - 生成の `cron_runtime.mjs` の仕事を呼ぶ所は、ほかにありません。
- **遅れた起床・やり直し・両方の殻:** check がこの 3 つと「両方が起きても 1 回」を、値と回数と seed で見ています。
- **月末・閏年・夏時間の境:** 下の Temporal との突き合わせで、不一致は 0 でした。
- **宣言しない app:** 生成物の差は 0 です。runtime の差は、`cron.mjs` に `windowed` が足されたことと、`window.mjs` の import だけです。
- **第 82・83 条:** 番号は他と重なっていません。条の一覧の file はリポに無いので、追従の漏れもありません。reader の「cron の Service が無い」は `WindowedJob` にも掛かっています(`reader/server.gleam:1146`)。

## P1(直しは求めません。サマリに残してください)

1. **第 83 条が IANA の正の名を止め、古い別名を「正の名」として書かせる。**(`window_ffi.mjs:9`、`window.gleam` の `zone_notes`)
   - 判定は `resolvedOptions().timeZone` との字の一致です。この Node(v24.22.2)の ICU は古い別名へ揃えます。
   - `zone1970.tab` の正の名 312 個のうち **15 個が exit 4** になります。例:
     - `Asia/Kolkata` → 「`"Asia/Calcutta"` と書く」と言う
     - ほかに `Europe/Kyiv`、`Asia/Ho_Chi_Minh`、`Asia/Kathmandu`、`Asia/Yangon`、`America/Nuuk`、`America/Argentina/Buenos_Aires` など
   - runtime の `Intl` はどちらの名でも動くので、止める理由がありません。文面も事実と逆です。
   - 不可逆ではありません。生成器の判定だけを後で緩めれば返せます(そのとき、言われて別名を書いた利用者を止めないこと)。
   - results の「確かめていないこと」は Node の版に依ることには触れていますが、この 15 個には触れていません。

## P2(read-only の指示なので直していません)

1. results の「`gen/fixtures` の 38 個」は、実際は 39 個です(dump の接頭は 39、うち `#error` が 6)。件数 1290 は合っています。
2. `server.gleam:133,136,138` の `Windowed` の doc が型を `DateTime` と書いています。実際の型は `yumemi/time.Datetime` です(D0 から残っている揺れ)。

## 走らせた検証

- **build と test module:** `gleam build --target javascript` の後、`node build/parent/run-module.mjs <module>`。root の `gleam test` の全体は回していません。

  | module | 結果 |
  |---|---|
  | `yumemi_016_b14_test` | 6 passed, 0 failures(中の check の 13 件は全部 ok) |
  | `yumemi_016_d0_test` | 7 passed, 0 failures |
  | `yumemi_016_b5_test` | 6 passed, 0 failures |
  | `yumemi_016_c5_test` | 5 passed, 0 failures |
  | `yumemi_016_c4b_test` | 11 passed, 0 failures |

- **golden の取り直し:** `git archive 9be879a` を作業木の `build/kashiwagi-b14/base` に出して build し、基点と今の生成器で全 fixture を dump して比べました。→ `same 1290 diff 0`。真壁の結果を再現しました。
- **Temporal との突き合わせ:** `node --harmony-temporal build/kashiwagi-b14/temporal.mjs <root> 180` → `count 1043120 bad 0`
  - 時刻帯は 17:`Lord_Howe`(30 分の夏時間)、`Santiago` と `Havana`(0 時に切り替わる)、`Troll`(2 時間)、`Apia`(2011 年に 1 日を飛ばした)、`Casablanca`、`Chatham`、`New_York`、`London` ほか
  - 期間は 2010〜2030 年の 3 時間刻みです。
  - 見たのは `previous_day`、`previous_month`、`months_before`(n は 1〜13)です。無い時刻は後ろへずらし、2 度ある時刻は早い方を取る扱いも Temporal と一致しました。
- **第 82 条の型の判定:** 修飾の書き方(`time.Date`、`option.Option(time.Date)`)は通ります。型が違えば 3 行止まります。別名の import(`type Date as Day`)では止まりますが、これは reader の既存の限界で、http の decode も同じ所で止まります。この便の欠陥ではありません。
- **musearch との照合:** 実物の `api/src/hooks.mjs` 1〜56(staging)を読みました。check の中の `cronPeriods` の写しは実物と同じです。results の 1 行ずつの対応(26〜32・33〜37・39〜43・45〜49 は書ける、51〜55 は書けない)も実物の行と合っています。
- **後始末:** 基点の build と dump は消しました。`build/kashiwagi-b14/` に probe の script(`temporal.mjs`・`qualified.mjs`)を 2 つ残しています。`build/` は git の外です。tracked の file に差は無く、HEAD は `bdd0b24` のままです。

判定:**P0 無し**

以上、贄川さんへ返します。
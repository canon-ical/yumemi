# results yumemi-016-c5 ── cron を 1 回だけ走らせる鍵(`framework/cron_lease`)と予定の時刻の `at`、outbox と cron の seed

便: yumemi-016-c5(branch `impl/016-c5`、基点 `release/0.16.0` の `0afa366`、BRIEF `e6ba52f`)
実装: 真壁[IM](claude-makabe、Opus)、2026-11-12

`Lambda` を宣言した app は、Workers と Lambda の両方の殻が起床の頭で `(cron, at)` の鍵を取る。取れた側だけが仕事を走らせる。
`server.targets` を宣言した app の殻は、予定の時刻を ISO の字に揃え、仕事・冪等キーの掃除・集計まで渡す。仕事には式も渡す。
outbox の受けの seed は行の id から、cron の仕事の seed は `(式, at, 仕事の名[, 行の id])` から導く。
宣言しない app の生成物は基点と 1 字も変わらない(31 fixture・821 file を `diff -r`、差は lambda_target だけ)。

## 1〜6 の充足

| # | 項 | 状態 | 証拠 |
|---|---|---|---|
| 1 | `framework/cron_lease`:`Lambda` を宣言した app にだけ DDL と SQL の既定。取れなければ起床の仕事を全部飛ばし、log を 1 行。宣言しない app は今のまま | 済 | `gen/emit/cron_lease.gleam`(新)、`back.gleam` の `leased`・`lease_queries`・`lease_files`、`cron.mjs` の `takeLease`。`lambda_app_takes_the_lease_test`・`undeclared_app_keeps_the_shell_test`、check の「両方:」4 件 |
| 2 | 古い鍵の行の掃除(冪等キーの掃除と同じ起床) | 済。7 日(理由は下) | `cron.mjs` の `sweepLeases`・`leaseRetentionDays`。check の `sweepLeases`・`at:` の 2 件 |
| 3 | `at` は予定の時刻。仕事の `state.at`・`rollupPageviews`・`purgeIdempotency` まで通す。Workers の殻が `controller.scheduledTime` を渡す | 済。基点の Workers の殻は渡していなかった(仕事は各自の `new Date()`)ので渡す形にした。ただし `server.targets` を宣言した app だけ(宣言しない app の `shell.mjs` は変わらない) | `back.gleam` の `woken`・`shell_text`・`lambda_shell`、`seed.mjs` の `scheduledAt`、`target/lambda.mjs` の `lambdaApp.scheduled`。check の `at:` 4 件 |
| 4 | seed:outbox の 2 か所は `row.id` から、cron の 2 か所は `(cron, at, 仕事の名)` から | 済。eachDue は行の id も入れた(下) | `seed.mjs` の `derivedSeed`、`outbox.mjs`、`cron.mjs` の `seedOf`。check の `eachDue`・`hooked`・`outbox` 5 件 |
| 5 | test:両方の殻で同じ `(cron, at)` を 2 回 → 1 回、鍵の取りの DB の失敗、掃除、seed の安定、宣言しない fixture の差 0 | 済 | `test/yumemi_016_c5_check.mjs`(22 件)、`test/yumemi_016_c5_test.gleam`(4 件)、`build/c5-golden-diff.txt` |
| 6 | root の `gleam test` | 785 件、落ち 0(Hex で落ちた件は単独で回し直して通った。下の「test」) | `build/c5-gleam.txt`・`build/c5-full-0{0..4}.txt` |

## DDL

- path:`db/framework/cron_lease.sql`(生成器が ▲ として吐く。`Lambda` を宣言した app にだけ出る)
- 足す表:`framework.cron_lease`
  - 列:`cron text NOT NULL`(Workers の 5 欄の式)、`at timestamptz NOT NULL`(予定の時刻)
  - 制約:`cron_lease_pkey PRIMARY KEY (cron, at)`
  - 索引:`cron_lease_at ON framework.cron_lease (at)`(掃除の `DELETE … WHERE at<$1` に使う)
  - `CREATE SCHEMA IF NOT EXISTS` / `CREATE TABLE IF NOT EXISTS` / `CREATE INDEX IF NOT EXISTS` なので 2 回当てても落ちない
- 変える表:無し(既存の表に列・制約・索引を足さない)
- schema の全体像への追随:framework の schema に表が 1 つ増える。app の表とは関係を持たない(外部キー無し)
- 当てる順:`Lambda` を宣言した殻(Workers の `shell.mjs` も含む)を deploy する前に当てる。当てる前に起床すると、鍵の INSERT が「表が無い」で落ち、その起床の仕事は走らない(下の「鍵の取りが落ちたとき」)
- SQL の既定(`sql.mjs` に足す。app に ★ があれば app が勝つ):
  - `framework/cron_lease_take`:`INSERT INTO framework.cron_lease(cron,at) VALUES($1,$2::timestamptz) ON CONFLICT DO NOTHING RETURNING 1;`
  - `framework/cron_lease_sweep`:`DELETE FROM framework.cron_lease WHERE at<$1::timestamptz;`
- staging / production には当てていない(鷹野専管)

## seed の導き方

`src/yumemi/server/seed.mjs` の `derivedSeed(use, parts)`:

- 字:`'yumemi.seed\n' + use + '\n' + JSON.stringify(parts)`
- その SHA-256 の頭 16 byte に、runtime の `seededId` と同じ版の bit(4)と variant の bit(10)を立てる
- UUID の形の字にする(audit の `request_id uuid` にそのまま入る。b3 の check の UUID の正規表現にも合う)
- 部品は JSON で並べる。区切りの字が部品に入っても衝突しない

| 道 | use | parts |
|---|---|---|
| outbox の受け(consumer の道と invoke の道の 2 か所) | `outbox` | `[row.id]` |
| cron の `hooked` | `cron` | `[式, scheduledAt(at), 仕事の名]` |
| cron の `eachDue` | `cron` | `[式, scheduledAt(at), 仕事の名, 行の id]` |

- **eachDue に行の id を足した理由**:`(cron, at, 仕事の名)` だけだと、1 回の起床で回す全部の行が同じ seed になる。各行の `new_<entity>()` が同じ id を出し、2 行目から主キーがぶつかる。BRIEF の 3 つ組に行の id を足した(**私の決め**)
- **仕事の名**:生成の JS の関数の名(`listArticle` など、`job:'…'` で渡す)。無ければ Service の名(`record.name`)。同じ Service を 2 つの hook で回しても seed が分かれる
- **at の字の形**:`scheduledAt` で ms 付きの ISO に揃えてから hash する。Workers の `scheduledTime`(ms の数)と Scheduler の `2026-11-12T16:00:00Z`(秒まで)が同じ seed になる(check の「同じ起床なら指し先が違っても同じ seed」)
- **式の無い呼び**(宣言しない app の殻、契約の外から仕事の関数を直に呼ぶ道):今までどおり `crypto.randomUUID()`。宣言しない app の振る舞いを変えないため
- outbox は宣言によらず全部の app で行の id からになる。framework の `.mjs` の振る舞いの変更で、生成物は変わらない(B3 の P1-1 の直しそのもの)

## 鍵の取りが DB の失敗で落ちたとき ── 走らせない側に倒す(投げる)

- `takeLease` は DB の失敗を握らずに投げる。その起床の仕事・冪等キーの掃除・鍵の掃除・sweep は全部走らない
  - Workers:`scheduled` が投げる。Workers の起動の失敗として見える
  - Lambda:`lambdaApp.scheduled` が投げる。C4b の殻が `{"yumemi":"lambda.failed","entry":"cron",…}` の 1 行にして正常に返す
  - `cron.skipped`(鍵が先に取られた、の印)とは別の行なので見分けられる
- 理由:
  - 走らせる側に倒すと、片方の指し先の鍵の INSERT だけが落ち、もう片方は鍵を取れた、という時に仕事が 2 回走る(この便が防ぐ障害そのもの)
  - 仕事は全部同じ DB を使う。鍵の INSERT が落ちる DB では、走らせても仕事の方が落ちる見込みが高い
  - 1 回飛ばしても取り戻せる仕事が多い。`eachDue` は次の起床でまだ due の行を拾い、掃除と sweep は毎回の起床で回る
  - 取り戻せないのは `Hooked` の日次の 1 回(日報など)で、その日の 1 回を落とす。2 回走るより害が小さいと見た
- 付随:Lambda の非同期の再試行(timeout など)で同じ event がもう一度来た時も、鍵は既にあるので飛ばす。cron の仕事は「多くとも 1 回」になる

## 掃除の日数 ── 7 日

- `sweepLeases` は予定の時刻が `at` の 7 日より前の行を消す。`purgeIdempotency` と同じ起床で(どの式の起床でも)回る
- 7 日にした理由:鍵は同じ起床の 2 つ目の指し先(数秒〜数分の後)と再試行を弾ければ足りる
  - 再試行の窓の長い方は EventBridge Scheduler の再試行(既定で最大 24 時間)と Lambda の非同期の再試行(最大 6 時間)
  - 7 日はその数倍で、行の数は「式の数 × 1 日の起床の数 × 7」に収まる(毎分の式でも 1 万行ほど)
  - 行が残っても害は無いので、短すぎて重なりを弾けない側の誤りを避けた
- 日数は env で替えられる形にはしていない(`IDEMPOTENCY_RETENTION_HOURS` のような口は足していない)

## 生成物の差の一覧

31 fixture・821 file を基点(`0afa366`)と今の生成器で書いて `diff -r` した(`build/c5-golden-diff.txt`)。
差は `lambda_target` だけ。基点と今で生成が落ちる 6 fixture(docs・flag_advance_all・flag_parent・front_overlay_negative・relation_option_order・relation_text_order。docs は `src/types.gleam` の無い dir、ほかの 5 つは止まることを見る負の fixture)は、落ちの中身も同じ。

- **宣言しない app**(`server.targets` が無い):差は無い。cron の式を持つ app の `shell.mjs`・`cron_runtime.mjs` も変わらない(`undeclared_app_keeps_the_shell_test` は lambda_target から `targets` を消した写しで、`(db,t)`・`purgeIdempotency({db,env,run})` のまま、`scheduledAt`・`takeLease`・`schedule` が無いことを見る)
- **Workers だけを宣言した app**(`targets: [Workers]`):
  - `shell.mjs` に `scheduledAt` の import と `const at=scheduledAt(controller.scheduledTime);` が足る
  - `purgeIdempotency`・`rollupPageviews` に `at` を渡し、仕事を `(db,t,at,controller.cron)` で呼ぶ
  - `cron_runtime.mjs` の仕事が `schedule=null` を受け、`schedule,job:'<名>'` を framework へ渡す
  - 鍵は取らない。`cron_lease.sql`・`framework/cron_lease_*` も出ない(`workers_only_app_passes_at_without_the_lease_test`)
- **`Lambda` を宣言した app**(`gen/fixtures/lambda_target`、生成し直して commit):
  - 新:`db/framework/cron_lease.sql`
  - `src/gen/shell.mjs`:上の Workers だけの差に加え、`takeLease, sweepLeases` の import、`if(!await takeLease({db,run,cron:controller.cron,at})) return;`、`execution.waitUntil(sweepLeases({db,run,at}));`
  - `src/gen/shell.lambda.mjs`:`scheduled(cron,db,t)` → `async scheduled(cron,db,t,at)`、頭に `if(!await takeLease({db,run,cron,at})) return [];`、`purgeIdempotency({db,env:t,run,at})`・`sweepLeases({db,run,at})`、仕事を `(db,t,at,cron)` で呼ぶ
  - `src/gen/cron_runtime.mjs`:上の Workers だけの差と同じ
  - `src/gen/sql.mjs`:`framework/cron_lease_take`・`framework/cron_lease_sweep` の 2 行
  - `src/gen/build.mjs`・`src/gen/targets.json`:`input` の値だけ(生成物の中身が変わったので。頭の印は変わらない)
- framework の `.mjs`:
  - `server/seed.mjs`(新):`derivedSeed`・`scheduledAt`
  - `server/cron.mjs`:`eachDue`・`hooked` に `schedule`・`job`(既定 null と Service の名)、`takeLease`・`sweepLeases`・`leaseRetentionDays`
  - `server/outbox.mjs`:受けの seed を行の id から
  - `server/target/lambda.mjs`:`lambdaApp.scheduled` が `at` を `scheduledAt` で揃えて生成の `scheduled` の 4 つ目に渡し、返りを `await` する(C4b の殻の同期の `scheduled(cron,db,t)` もそのまま動く)

## test

- 新:`test/yumemi_016_c5_check.mjs`(22 件、子の node)と `test/yumemi_016_c5_test.gleam`(4 件)
  - 両方の殻:lambda_target を生成し、Workers の殻(偽の controller、`scheduledTime` は ms の数)と Lambda の殻(偽の Scheduler の event、`at` は秒までの字)を、鍵の表を 1 つ持つ偽の DB に向けた。cron の仕事は生成の `cron_runtime.mjs` の本物を置いた
  - 見たこと:
    - Workers → Lambda、Lambda → Workers、同じ指し先を 2 回、のどれも仕事は 1 回。後の起床は仕事・掃除・sweep を全部飛ばし、`cron.skipped` の 1 行を出す
    - 予定の時刻か式が違えば別の鍵で走る
    - 鍵・`state.at`・hook の `at` が `2026-11-12T16:00:00.000Z` に揃う
    - 冪等キーの掃除は 24 時間前、鍵の掃除は 7 日前で引く
    - 鍵の DB の失敗:Workers は投げ、Lambda は `entry:"cron"` の失敗の 1 行。どちらも仕事は 0
    - seed:同じ起床なら Workers と Lambda で同じ。eachDue は行ごとに別で、やり直しで同じ。式の無い呼びは試行ごと
    - outbox:同じ行のやり直しで seed と `ctx.newId("note_id")`(`new_<entity>()` の id)が同じ。別の行は別
- 直した既存の test:
  - `yumemi_016_c4b_shell_check.mjs`:偽の `run` が `framework/cron_lease_take` に 1 行返すようにした(返さないと鍵が取れず、仕事が走らない)
  - `yumemi_016_c4b_test.gleam`:Lambda の殻の仕事の呼びの期待を `listArticle(db,t,at,cron)` に
- root の `gleam test`(`build/c5-gleam.txt`):785 件のうち 754 passed・31 failures
  - 30 件はこの worktree に `node_modules` が無かったため(esbuild の import の `ERR_MODULE_NOT_FOUND`)。途中で `npm ci` した
  - 1 件は自分の変更(c4b の殻の字の期待)で、上のとおり直した
  - Hex の rate limit で落ちた件もあった
- 直した後、全 50 の test module の `*_test` を module ごとに node で回し直した。5 つに割って 785 passed・0 failures(`build/c5-full-0{0..4}.txt`。`gleam test` 本体と同じ 785 件)
  - その前の module ごとの回し直しで Hex の rate limit で落ちた 5 件は、module を単独で回し直して通った(`build/c5-mod-*.txt`):
    - `yumemi_failure_test`、`yumemi_block_door_test`、`yumemi_016_k3_test`、`yumemi_016_y0_test`
    - `yumemi_016_k1a_test`(2 回目で通った)
  - `live_on_workerd_test` はこの回は通った(期限の揺れ)
  - `yumemi_test.main` の framework checks(25 groups)は最初の `gleam test` で passed

## README に足す文の案

> **cron は両方の指し先で起きても 1 回だけ走る(0.16.0)。**`server.targets` に `Lambda` を宣言した app は、Workers と Lambda の両方の cron が同じ式で起き、起床の頭で `framework.cron_lease` に `(式, 予定の時刻)` の 1 行を入れる。入れられた側だけが仕事を走らせ、もう片方は `{"yumemi":"cron.skipped","cron","at"}` を 1 行出して何もしない。表の DDL は `db/framework/cron_lease.sql`(生成物)で、殻を deploy する前に当てる。鍵の INSERT が落ちたら、その起床の仕事は走らない(2 回走るより 1 回飛ばす。`eachDue` は次の起床で拾う)。古い鍵は 7 日で消える。
>
> **cron の `at` は予定の時刻。**`server.targets` を宣言した app では、仕事の `at`・冪等キーの掃除・集計が受ける時刻は `controller.scheduledTime`(Workers)と Scheduler の `at`(Lambda)で、両方の指し先で同じ字になる。
>
> **やり直しで id がずれない。**outbox の受け(Queue の再配達)は outbox の行の id から、cron の仕事は `(式, 予定の時刻, 仕事の名[, 行の id])` から seed を導く。やり直しても `new_<entity>()` の id が同じなので、受け手はその id で重複を除ける。宣言しない app の cron の仕事の seed は今までどおり試行ごと。seed は秘密ではない(B3 の P1-2 と同じ。招待の token や URL に埋める能力の鍵には使わない)。

## 確かめていないこと

- 実機:Workers・Lambda・Postgres のどれでも走らせていない
  - 鍵の INSERT は偽の DB で真似ただけ。`ON CONFLICT DO NOTHING RETURNING 1` が 2 本目で 0 行を返すことは Postgres の仕様どおりと見ているが、実物では当てていない
  - DDL も DB に当てていない
- Scheduler の `<aws.scheduler.scheduled-time>` の字の形:`2026-11-12T16:00:00Z`(秒まで、Z)を前提にした
  - `scheduledAt` は `Date` が読める字なら揃えるので、ms 付きやオフセット付きでも同じ字になる
  - 読めない字なら `RangeError` で投げ、Lambda の殻の失敗の 1 行になる
- `rollupPageviews` に `at` を渡す字(`rollupPageviews({db,run,at})`)は、`pageview.stored` が真の fixture が無く、生成も走らせていない
  - 生成の分岐は冪等キーの掃除と同じ `at_arg` を使う
- 既にあった振る舞い(この便で変えていない):生成の `scheduled` の `else execution.waitUntil(sweep(db,env))` は式の分岐の `else` に繋がっている。そのため、app の式に当たった起床では outbox の sweep が回らない(0.11 からの形)
- 鍵で「多くとも 1 回」になったので、Lambda の timeout の後の非同期の再試行は仕事を走らせない。走りの途中で落ちた仕事の続きは、次の起床に任せる形になる(上の「付随」)

## r2(ゲート 2 の P1-1・P1-5、BRIEF r2 `efb3a0c`)

実装: 真壁[IM](claude-makabe、Opus `--p0`)、2026-11-12

### 1. P1-1 生成の cron の仕事の引数の並び ── 済

`server.targets` を宣言した app の仕事は、式 `schedule` を**最後の引数**で受ける。

- `eachDue` の仕事:`(db,env,at=…,invokeImpl=invoke,sweepImpl=sweep,schedule=null)`
- `Hooked` の仕事:`(db,env,at=…,invokeImpl=invoke,schedule=null)`
- 殻の呼び:間を `undefined` で既定に落とす(`back.gleam` の `woke_call`)
  - Workers:`listArticle(db,t,at,undefined,controller.cron)`・`publishDue(db,t,at,undefined,undefined,controller.cron)`
  - Lambda:`listArticle(db,t,at,undefined,cron)`・`publishDue(db,t,at,undefined,undefined,cron)`
- 基点の位置引数 `releaseDue(db,env,at,invoke,sweep)`(musearch の `cron-10b.test.mjs:11`・`services-10b.test.mjs:668` の形)は、宣言の後も同じ意味で通る。式を渡さない呼びの seed は今までどおり試行ごと
- 宣言しない app の字は変わらない(`undeclared_app_keeps_the_shell_test` が r1 のまま通る)

test:
- check の 5 節:写しの `0 16 * * *` に `EachDue(article_publish, due)` を足して生成し、生成の `publishDue({}, {}, AT, myInvoke, mySweep)` と `listArticle({}, {}, AT, myInvoke)` を位置で呼ぶ。渡した invoke・sweep が使われ、偽の runtime の invoke は使われない。殻から起こすと `publishDue` の行の seed は `derivedSeed('cron', [式, at, 'publishDue', 行の id])`
- gleam:`declared_app_keeps_the_job_arguments_test`(仕事の引数の字と、両方の殻の呼びの字)

### 2. P1-5 予定の時刻を分に揃える ── 済

`seed.mjs` の `scheduledAt` は分に切り捨ててから ISO の ms 付きの字にする(`setUTCSeconds(0,0)`)。Workers の殻(`scheduledAt(controller.scheduledTime)`)と Lambda の殻(`lambdaApp.scheduled`)の両方がこれを通る。そのため、鍵・seed・`state.at`・hook の `at`・掃除は、全部同じ字を使う。

test(check の 5 節と 4 節):
- Workers が `16:00:00.250`、Scheduler が `16:00:07Z` で起きても、鍵は `[式, 16:00:00.000Z]` で 1 つ。2 つ目は走らず `cron.skipped` の `at` も分の頭
- ずれた 2 つの起床の seed は同じで、分の頭の `derivedSeed` とも同じ
- `scheduledAt`:`+59999 ms`・`:42` 秒・`.001` は同じ字、`16:01` は別の字

### 生成物

`gen/fixtures/lambda_target` を生成し直して commit した。変わったのは次の 5 file。

- `cron_runtime.mjs`:`schedule=null` が最後の位置へ
- `shell.mjs`・`shell.lambda.mjs`:仕事の呼びが `(db,t,at,undefined,…)` に
- `build.mjs`・`targets.json`:`input` の値だけ

ほかの fixture の file(`*.gleam` の format・`db/queries`)は生成器の生の出力と字が違うが、元から commit の形のまま。触っていない。

### DDL

無し。

### test(r2)

| コマンド | 結果 | 出力 |
|---|---|---|
| `node test/yumemi_016_c5_check.mjs` | ok 31・NG 0(r1 の 22 件 + r2 の 9 件) | `build/c5r2-yumemi_016_c5_check.txt` |
| `node test/yumemi_016_c4b_shell_check.mjs` | ok 15・NG 0 | `build/c5r2-yumemi_016_c4b_shell_check.txt` |
| `node test/yumemi_016_c4b_lambda_check.mjs` | ok 20・NG 0 | `build/c5r2-yumemi_016_c4b_lambda_check.txt` |
| gleam `yumemi_016_c5_test`・`yumemi_016_c4b_test`(`gleam build` の後、module の `*_test` を node で回す) | 16 passed・0 failures(`regenerated_fixture_matches_test` を含む) | `build/c5r2-mod.txt` |
| gleam `yumemi_gen_wgy_test`(宣言しない app の殻の字 `listArticle(db,t),publishDue(db,t)`) | 27 passed・0 failures | `build/c5r2-wgy.txt` |

root の `gleam test` は回していない(BRIEF のとおり)。

### 確かめていないこと(r2)

- 実機の `scheduledTime` と `scheduled-time` の字・値。分に切り捨てたので、どちらかが秒・ms でずれても同じ鍵になる。ただし、分の境目をまたいでずれる(片方が `15:59:59.9`)場合は別の鍵になる。cron の予定の時刻は分の頭のはずなので起きないと見ているが、確かめていない
- musearch の test(`cron-10b.test.mjs`・`services-10b.test.mjs`)そのものは回していない。同じ形の位置引数の呼びを check の 5 節で真似た
- 柏木の P1-2・P1-3・P1-4・P1-6 は BRIEF のとおり触っていない

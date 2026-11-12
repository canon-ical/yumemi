# results yumemi-016-b5 ── 行ごとの時刻の起床 `Wake` と毎分の式

便: yumemi-016-b5(branch `impl/016-b5`、基点 `release/0.16.0` の `3ac7497`、BRIEF `aca1df9`)
実装: 真壁[IM](claude-makabe、Opus)、2026-11-13

`pub const wakes: List(server.Wake)` を宣言した app では、生成器が FW の決め打ちの式 `* * * * *` で `EachDue` を回す。
その式は `server.cron` の表に混ぜ、殻の分岐・仕事・`targets.json` まで今の cron と同じ道で流す。
両方の指し先で起きても、C5 の鍵 `framework/cron_lease` が同じ予定の時刻の 2 回目を止める。
宣言しない app の生成物は基点と 1 字も変わらない(全 fixture 1187 件、`same 1187 diff 0`)。

## どこまで の充足

| # | 項 | 状態 | 証拠 |
|---|---|---|---|
| 1 | `wakes` を読み、FW の決め打ちの式 `* * * * *` で `EachDue` を回す。正本は Postgres の行と時刻、粒度は 1 分 | 済 | `src/yumemi/gen/emit/wake.gleam` の `schedule`・`cron`。`back.gleam` の `jobs` と両方の殻の分岐が `wake.cron(app)` を引く。reader の B5 の exit 1 を外した |
| 2 | Workers は Cron Triggers の式、Lambda は Scheduler の `cron(* * * * ? *)` をそれぞれ 1 つ(`targets.json`)。同じ式が既にあれば重ねない | 済 | `lambda.gleam` の `crons` に `#("* * * * *", "server.wakes")`。同じ式は既存の fold が先の行だけを残す。`server.cron` に `* * * * *` があれば、`wake.cron` がその行の仕事に足す(同じ `EachDue` も重ねない)。`existing_minute_cron_is_not_doubled_test` |
| 3 | 両方の指し先で起きても、同じ起床は 1 回だけ走る(C5 の鍵) | 済。鍵は C5 のまま(`Lambda` を宣言した app だけ) | `test/yumemi_016_b5_check.mjs` の「1 回:」5 件 |
| 4 | 条を足すなら第 80・81 条 | 第 80・81 条を使った(下) | `wake_clauses_test` |
| 5 | test:宣言から毎分の式と `EachDue`、両方の殻で同じ、同じ予定の時刻の 2 回目が走らない、宣言しない fixture の golden の差 0 | 済 | `test/yumemi_016_b5_test.gleam`(6 件)、`test/yumemi_016_b5_check.mjs`(15 件)、`build/b5-golden-diff.txt` |
| 6 | musearch の 4 つがこの宣言で書けるか | 下の「musearch」に 1 行ずつ | musearch の写し(scratchpad)を今の生成器で生成した |

## 条

- **第 80 条 行ごとの時刻の起床**
  - exit 4:`wakes` の `service` が Service に無い。同じ `Wake` を 2 度並べた
  - 警告(exit 0):`server.cron` の(毎分でない式の)`EachDue` が `wakes` と同じ読み。毎分の起床が同じ行を拾うので、その行は要らない。musearch の 16:00 の 2 行がこれに当たる
- **第 81 条 行ごとの時刻の起床の読み**(exit 3):読みが無い。次の 2 つのどちらも無いときに止める
  - ★ の SQL `db/queries/<service>/<query>.sql`
  - Service の module の `pub const <query>: q.Select`(生成の SQL)
  - 後者を足した理由:musearch の `store_blog_release/due` は後者で、★ の SQL が無い。初めは前者だけを見ていて、musearch で誤って止まった
- `wakes` を宣言しない app には 1 行も出さない(`gen.gleam` の notes に `wake_emit.notes(app, app_queries)`)

## 作りの決め

- **model に混ぜず、生成の側で混ぜる**
  - reader と model は `wakes` を宣言どおりに持つ。`server.cron` に混ぜるのは `wake.cron(app)` だけ
  - 理由:混ぜた後の表で照合すると、Service の無い Wake が「cron * * * * * の Service が無い」と言われ、どこに書いた誤りか分からない。第 80 条で `wakes` の語のまま名指しする
- **式を混ぜる場所**:`server.cron` に `* * * * *` があればその行に足し、無ければ表の末尾に 1 行足す。殻の `if…else if` の連なりで同じ式の分岐が 2 つになると、後の分岐が死ぬ。だから重ねない
- **`targets.json` の出どころ**:毎分の行が `wakes` だけから来たら `"source": "server.wakes"`。`server.cron` に同じ式があれば `"server.cron"`(先の行が残る)
- **指し先を宣言しない app にも出す**
  - 殻は 0.15.0 の形のまま `publishDue(db,t)`。鍵と `targets.json` は無い
  - Workers だけの app は鍵を取らない(Cron Triggers は 1 つの式で 1 回しか起きないので、重ならない)
- **Workers の殻の末尾の `else sweep(db,env)`**:毎分の起床は表に在る式なので、末尾の outbox の sweep を回さない。`eachDue` が Done の行ごとに sweep する(今の `EachDue` と同じ)

## 生成物の差の一覧

- committed の fixture:差は無い。lambda_target も変えていない
  - 全 fixture(`gen/fixtures` の 38 個、file の字と notes で 1187 件)を、基点 `3ac7497` の生成器と今の生成器でそれぞれ生成して突き合わせた
  - 結果は `same 1187 diff 0`(`build/b5-golden-diff.txt`)。手順は `build/b5-golden/dump.mjs`・`cmp.mjs`(b7 と同じもの。基点は `git archive 3ac7497` を scratchpad で build)
- `wakes` を宣言した app の生成物(test の写しで確かめた中身。lambda_target に `Wake(article_publish, due)` を足した場合):
  - `src/gen/cron_runtime.mjs`:`publishDue(db,env,at,invokeImpl,sweepImpl,schedule)` が `cron.eachDue({record:byName.article_publish,query:'article_publish/due',idKey:'slug',…})` を呼ぶ
  - `src/gen/shell.mjs`:`if(controller.cron==='* * * * *') execution.waitUntil(Promise.all([publishDue(db,t,at,undefined,undefined,controller.cron)]));` と import
  - `src/gen/shell.lambda.mjs`:`if(cron==='* * * * *') work.push(publishDue(db,t,at,undefined,undefined,cron));` と、`crons` の `{workers:'* * * * *',scheduler:'cron(* * * * ? *)'}`
  - `src/gen/targets.json`:`crons` に `* * * * *` / `cron(* * * * ? *)` / `server.wakes` の 1 行。`input` の値もそれに連れて変わる
- 触った file:
  - 新:`src/yumemi/gen/emit/wake.gleam`
  - 変更:`emit/back.gleam`(`jobs` と両方の殻の分岐の 3 か所を `wake.cron(app)` に)、`emit/lambda.gleam`(`crons`)、`gen.gleam`(notes)、`reader/server.gleam`(B5 の待ちの 1 行を消す)
  - `server.gleam`・`model.gleam` は触っていない。列 H・列 R の file も触っていない

## test

- 回した module(`gleam build --target javascript` の後、`node build/parent/run-module.mjs <module>`)
  - `yumemi_016_b5_test`:6 passed, 0 failures(`build/b5-test.txt`)。この中で `yumemi_016_b5_check.mjs` の 15 件が全部 ok(`build/b5-check.txt`)
  - `yumemi_016_d0_test`:7 passed, 0 failures(B5 の待ちの行を外した期待に直した。14 → 4)
  - `yumemi_016_c5_test`:5 passed, 0 failures(`back.gleam` の cron の道を触ったので)
  - `yumemi_016_c4b_test`:11 passed, 0 failures(同上、Lambda の殻)
- root の `gleam test` の全体は回していない(BRIEF の検収の形どおり)
- check(`yumemi_016_b5_check.mjs`)の作り
  - lambda_target の写しに `Wake(article_publish, due)` と読みの SQL を足して生成する
  - 両方の殻を、鍵の表と予定の時刻つきの行(a・b は 03:00、c は 03:01)を持つ同じ偽の DB に向けて起こす
  - 合否は秒や待ちに掛けていない。回数・順序・状態だけで見る
  - 見たこと:
    - 両方の殻:Workers だけ・Lambda だけで起こすと、行・予定の時刻・seed・読みの穴 `$1` まで同じ
    - 1 回:4 通りの組(Workers → Lambda、Lambda → Workers、Workers → Workers、Lambda → Lambda)の 2 回目は、読みも仕事も走らず `cron.skipped` の 1 行
    - 1 回:行が due のまま残っていても、2 回目は鍵で止まる
    - 次の分:03:01 は別の鍵で走り、c だけを拾う
    - 式の分け:毎分の起床は `listArticle` を回さず、`0 16 * * *` の起床は Wake の仕事を回さない

## musearch(この宣言で書けるか)

musearch の写し(`api/`、scratchpad)の `server.gleam` に `Wake(article_release, due)`・`Wake(store_blog_release, due)` を足し、今の生成器で生成した。毎分の分岐 `releaseDue(db,t),blogReleaseDue(db,t)` が出た。第 81 条は出ず、16:00 の 2 行に第 80 条の警告が出た。musearch は書き換えていない。

- `release_do.mjs`:**書ける**
  - alarm の時刻に `article_release` / `store_blog_release` を `Args(id)` で呼ぶ仕事は、`Wake` の 2 行と `due` の読み(`publish_at<=$1`)でそのまま書ける
  - idKey は `article_id` / `store_blog_id` で、`release_do.mjs` の `c.parse` と同じ
  - 消えた行(404)は `eachDue` が `not_found` で飛ばす
  - 違い:公開が alarm の秒から最大 1 分遅れる
- `hooks.mjs` の `call_release_*`(connector `release` の 4 口):**要らなくなる**
  - 予約の正本が行の `phase`・`publish_at` になるので、DO に置く・外す呼びが無くなる
  - Service の宣言から connector の呼びを外すのは U-B5
- `http_hooks.mjs` の `reconcileRelease`:**要らなくなる**
  - DO が Neon の transaction の外で動くことの後始末だった。行だけが正本になれば、戻った transaction と食い違う物が無い
  - `dbError` の頭の 1 行も一緒に消える
- 16:00 の拾い直しの `EachDue` 2 行(`server.gleam` の `article_release`・`store_blog_release`):**`Wake` に吸われる**
  - 毎分の起床が同じ読みで拾う。残すと第 80 条の警告が出る(止めはしない)

## README に足す文の案

> **行ごとの時刻の起床(`wakes`)**:予約公開のように「行に書いた時刻を過ぎたら Service を 1 回呼ぶ」仕事は、`pub const wakes: List(server.Wake) = [Wake(service: "article_release", query: "due")]` と書く。生成器は毎分の式 `* * * * *` で、読み `<service>/<query>`(穴 `$1` は起床の予定の時刻)が返す行ごとに Service を呼ぶ。粒度は 1 分で、式は書かない。`Lambda` を宣言した app は `targets.json` の `crons` に Scheduler の `cron(* * * * ? *)` が出て、Workers と Lambda の両方で起きても同じ分の仕事は 1 回だけ走る(`framework/cron_lease`)。Workers の Cron Triggers(`wrangler.toml` の `[triggers] crons`)には `"* * * * *"` を足す。`server.cron` に同じ読みの `EachDue` があれば、その行は要らない(第 80 条の警告)。

## DDL

無し。鍵の表は C5 の `framework.cron_lease` をそのまま使う(`Lambda` を宣言した app だけに出る)。

## 確かめていないこと

- **毎分の起床で DB が眠らなくなる費用**(設計の B5 の「費用」に無い):
  - 毎分、鍵の INSERT(`Lambda` を宣言した app)と `due` の読みが Postgres に届く
  - Neon のように使っていない間に compute を止める DB では、止まる間が無くなり、compute が常に動く見込みが高い(musearch の `release_do.mjs` の注も「空の alarm で DB を起こさない」ことを気にしている)
  - Neon の止まるまでの時間・課金はこの便で確かめていない。鷹野さんに確認が要る
- Workers だけの app の Cron Triggers:生成器は `wrangler.toml` を書かない。`* * * * *` を triggers に足すのは利用者(pageview の `0 1 * * *` と同じ扱い)。宣言したのに足していないことを見る検査は無い
- 同じ意味の別の綴り(`*/1 * * * *`)が `server.cron` にあっても「同じ式」とは見ない。字で比べている
- 本物の Workers の Cron Triggers・EventBridge Scheduler・Postgres では起こしていない。偽の controller・Scheduler の event・偽の DB だけ
- musearch の写しでの生成は notes が 73 行出た。うち 2 行が第 80 条の警告で、残りはこの便と関係が無い(musearch が 0.16.0 の生成器にまだ追随していないためと見たが、中身は読んでいない)。Wake の 2 行の生成と第 80・81 条の振る舞いだけを見た
- root の `gleam test` の全体(デリバリーの時に鷹野さんが回す)

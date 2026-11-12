# ゲート 2 yumemi-016-b6(柏木 Opus)

 ゲート 2 の所見です。判定は **P0 無し** です。依頼が read-only だったので、P2 は直さずに書くだけにしました(commit はありません)。

## P0
指摘なし。

- **データの形:** `framework.counter` は主キー `(name, key, window_start)` と `window_start` の索引で、作りは `idempotency`・`cron_lease` と同じです。`n integer` は一つの窓の数なので溢れる心配はありません。
- **入口の検査の順:** `quota` は `execute` の中に置かれています(`http.mjs:677`)。冪等の記録の引きと人の確かめの後、`invoke` の前で、try の内側です。送り直し、decode の 400、judge の 403、`early` は数えません。
- **同時の要求:** 数えは autocommit の upsert 1 文と `RETURNING n` なので、並んでも上限は抜けません。driver は INSERT をやり直さない側に分ける(`read_retry.readOnly`)ので、二重にも数えません。
- **外から見える契約:** `quota_exceeded` を `allowed` に足し、本文には `quota` の名だけを載せています。

## とくに見てほしいこと 1〜7

1. **party も印も無い要求の 429:** FW の既定として閉じるのは妥当だと思います。数えずに通すと、cookie を落とすだけで `browser` の上限が外れます。印を毎回作っても同じことです。印を焼く口(`declare`・`read_session`・数える口)は `execute` の中で `quota` より前に返るので、印を焼く口と数えがぶつかることはありません。ただし P1-1・P1-2 が残ります。
2. **数えの位置:** 上の「入口の検査の順」と「同時の要求」のとおりです。抜け道はありませんが、送り直しが二重に数えられる道が一つあります(P1-3)。
3. **暦日の窓:** `dayStart` を 12 の時刻帯で 2 年分、15 分刻みで回しました(Santiago・Asuncion・Havana・Beirut・New_York・Lord_Howe・Chatham・Apia ほか)。
   - 暦日ごとの字は 1 つで、食い違いは 0 件でした。窓の始まりが時刻より後になる件も 0 件です。
   - 窓の長さは最大 24.75 時間なので、2 日の掃除で今の窓を消すことはありません。
   - `Asia/Tokyo` は 14:59:59.999Z と 15:00Z の境で窓が分かれました。列が timestamptz なので、`Z` と `+09:00` の綴りは同じ行になります(`b6-pg.txt` でも確かめられます)。
   - 注記に一つ誤りがあります(P2-1)。
4. **Lambda の `limit`:** 行の名が `limit:` と `quota:` で分かれ、天井の名は `[a-z_]…` の形なので混ざりません。Workers の `target/env.mjs` は差分 0 です。殻の `count` は `database(copy,…)` で組み、dispatch と同じ env の写しを使います。
5. **DDL と掃除:** 上の「データの形」に加え、掃除は冪等キーの掃除と同じ起床で回ります(Workers は `waitUntil`、Lambda は仕事の並び)。cron の無い app で掃除が走らない件は P1-5 です。
6. **第 71 条:** `iana_zone` の形の検査と Intl で、`+09:00`・`JST`・`asia/tokyo` は止まります。ただし `Asia/tokyo` と `ASIA/TOKYO` は通ります(P2-2)。走るときの Intl も大文字小文字を区別しないので、振る舞いは壊れません。F2 は第 72 条を取っているので、番号の並びとも合います。
7. **宣言しない app:** `build/b6-golden.txt` で差が出たのは `challenge`・`lambda_target`・`quota` だけでした。`gen_ffi.mjs` は末尾に足しただけで、F2 も B1b も触っていません(`merge-tree` で衝突 0)。今の release/0.16.0(7fa1fde、C9 が入った後)とは 8 file がぶつかります(下の「確かめたこと」)。

## P1(サマリに残してください)

1. **印が無いことと使い切ったことが、同じ 429 `quota_exceeded` で返る。** cookie が止められた初めての人に「今日の上限」と見せる形になります。後から欄を足せば互換は保てますが、本文の契約なので 0.16.0 を出す前に決めたい所です。裁定は鷹野さんへ。
2. **第 71 条が `browser > 0` で `browser` の宣言(cookie)が無い app を止めない。** その app では上限が飾りになり、匿名の要求はいつも 429 になります。fixture の `quota` がまさにこの形です(`browserCookie=null`、`browser: 2`)。
3. **冪等キーを付けた要求の送り直しが二重に数えられる。** Service が 5xx で落ちると記録が残らないので、同じキーで送り直すと 2 回目も数えます。`party: 1` の天井では、一時的な失敗が 1 回あるだけで、その日は 429 になります。「戻さない」決めと冪等キーの約束がぶつかる所です。
4. **Lambda では形だけ正しい知らない API key でも行が増える。** `limit` は検査 5(resolve の前)にあるので、鍵ごと・1 分ごとに新しい行を書きます。掃除までの 2 日、相手の速さで表が伸びます。
5. **cron の無い app では `framework.counter` の掃除が走らない。** 冪等キーと同じ状態で、真壁の報告にも書いてあります。

## P2(依頼が read-only なので直していません。直し方を添えます)

1. `src/yumemi/server/counter.mjs:44` の注記「0 時が飛ぶ日は、その日の最初の時刻に寄った字」は不正確です。Santiago・Asuncion・Havana では前日の 23:00(その地の時刻)の字が返ります(例:Santiago の 2026-09-06 は `03:00Z`、その地の 9 月 5 日 23:00)。Beirut は 01:00 です。注記は「暦日ごとに 1 つに決まる字(その日の最初の時刻とは限らない)」とするのが正確です。
2. 報告の 52 行目と `cms.gleam` の注記にある「小文字の綴りは断る」は、頭の 1 字のことしか言えていません。注記の方を直すか、検査を締めるかのどちらかです。
3. `src/yumemi/server/target/lambda.mjs:232` が 1 分の窓を自前で計算しています。`counter.mjs` には `minuteStart` が export されていますが、使っているのは test だけです。

## 確かめたこと
- `git diff 4c3f291..1e1f4cc` を、framework の JS 4 file、生成器 3 file、reader と ffi、既存 test の書き替え 3 件について読みました。既存 test の検査は弱まっていません。
- `dayStart` の総当たり(上の 3)と、`iana_zone` と同じ式で 8 の綴りを試しました。
- `git merge-tree` で重ねました。
  - B6 と F2、B6 と B1b:衝突 0。
  - B6 と release/0.16.0(7fa1fde):衝突 8 file(`emit/back.gleam` の import の 1 か所、`d0_test` の行数 8 と 9、`lambda_target`・`challenge` の生成物)。merge した後に生成し直しと数の直しが要ります。merge の後、`d0_test` の待ちの行は 7 になるはずです。
  - `target/lambda.mjs` と `cron.mjs` は自動で混ざり、`count` の配線も残ります。
- musearch の `search_quota*.mjs` と見比べました。違いは真壁の申し送りのとおりです(Staff を除くこと、fail-open、`q` の有無)。
- `gleam test` と check は回していません(依頼どおり)。

判定:**P0 無し**

以上、贄川さんへ返します。
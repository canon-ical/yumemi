# ゲート 2 yumemi-016-c5(柏木 Opus)

ゲート 2(yumemi-016-c5)のレビュー完了です。**P0 はありません。**P1 が 6 件、P2 が 1 件で、P2 は僕が直して commit しました(`7960ee0`)。test は回していません(依頼どおり読みで判断。走らせたのは直した file の `node --check` だけです)。

## P0
無し。とくに見てほしいと言われた 7 点は次のとおりです。

1. **1 回だけ:**鍵の字は `(式, 予定の時刻)` で、どちらの殻も ISO の ms 付きの字に揃えて入れます(Workers は `scheduledAt(controller.scheduledTime)`、Lambda は `lambdaApp.scheduled` で揃える)。
   - 表の型が `timestamptz` なので、字の形が違っても主キーは同じ時刻として比べられます。
   - Lambda の入口は `at` が字でない event を断ります(`target/lambda.mjs:263`)。
   - 本物の driver の `query` は行の配列を返すので、`taken?.length` の判定は成り立ちます。INSERT は読みだけの文ではないので、driver はやり直しません。
   - Lambda の非同期の再試行と Scheduler の再試行は、鍵が残っているので飛ばされます。
2. **取りが落ちたら走らせない:**この決めに賛成です。走らせる側に倒すと、片方の指し先だけが落ちたときに 2 回走ります。Workers だけの基点でも、cron は失敗しても再試行されないので、後戻りではありません。落ちる道は P1-3 に書きました。
3. **seed:**作り方は runtime の `seededId` と同じ版と variant の bit で、部品の並びは JSON なので区切りの字はぶつかりません。
   - outbox の受けの書きは 1 つの transaction で、`outbox_done` まで入ります(`runtime.mjs:577`)。musearch の `outbox_get` は `done_at IS NULL` の行だけを引くので、commit の後の再配達は何もしません。
   - commit の前に落ちたときは何も残らないので、同じ id で書き直しても主キーはぶつかりません。
   - `outbox_child` は `ON CONFLICT(parent_event_id,kind)` なので、二重には書かれません。
   - audit の `request_id` には一意の制約がありません(notes と musearch で確認)。
   - ぶつかる道は 1 つだけ見つけ、P1-4 に書きました。
   - `eachDue` に行の id を足した決めは要ります。足さないと 1 回の起床の全部の行が同じ seed になり、作る id が同じになります。
4. **DDL:**`idempotency.sql` と同じ形です(`IF NOT EXISTS`、主キー `(cron, at)`、`at` の索引)。当てる前に起床すると 42P01 で投げ、どちらの殻も仕事を走らせません(P1-3)。
5. **掃除:**`at` の 7 日より前の行を消し、`purgeIdempotency` と同じ起床で回ります。いちばん長い再試行の窓(Scheduler の 24 時間)より長いので足ります。
6. **宣言しない app:**golden の比べで差は `lambda_target` だけでした。宣言しない app を見る test と、Workers だけを宣言した app を見る test も揃っています。
7. **列の外:**`git merge-tree` で、HEAD と `impl/016-b2b`・`impl/016-b9` のどちらも衝突しません。B2b の `keyed_entities` は 796 行で、今回の変更の範囲から離れています。B2b の `runtime.mjs` の変更は seed に触れていません。

## P1(直さない。サマリに残してください)
- **P1-1 生成の cron の仕事の引数の並びが変わる(`server.targets` を宣言した app だけ)。**`schedule` が `invokeImpl` の前に入りました(`back.gleam` の `cron_text`)。
  - musearch の test は仕事を位置引数で呼んでいます(`cron-10b.test.mjs:11`・`:18` の `releaseDue(db,{},at,invoke,sweep)`、`services-10b.test.mjs:668`)。
  - musearch が `server.targets` を宣言した時点で、渡した `invoke` が `schedule` に入り、`sweep` が `invokeImpl` に入ります。test は大きな音で落ちますが、事実上の契約が変わります。
  - 引数を最後に置くか、名前付きの欄にするかを、0.16.0 の release の前に決めてください(鷹野さん)。
- **P1-2 cron の seed は公開の材料だけで計算できる。**式・予定の時刻・仕事の名だけから導くので、audit を読めない人でも、cron の仕事が作った `new_<entity>()` の id を計算できます(B3 の P1-2 より範囲が広い)。
  - README の案の「seed は秘密ではない」に、cron の仕事の id は式と時刻から当てられる、と足すべきです。
  - 秘密を鍵にした HMAC で導く手もあります。
- **P1-3 「多くとも 1 回」で仕事が落ちる道と、DDL を当て忘れたとき。**仕事が落ちる道は 3 つあります。
  - 鍵を取った後に仕事が落ちたとき。
  - 鍵の INSERT は commit したが、応答が失われたとき。このときは両方の指し先が飛ばします。
  - Lambda が timeout した後の再試行。
  - どれも、その起床の `Hooked` の日次の仕事は戻りません。
  - DDL を当てる前は、両方の指し先で cron の全部(outbox の sweep・冪等キーの掃除・集計)が止まります。
  - 運用の手順書に 3 つ要ります:落ちた起床のやり直し方(鍵の行を消してから起こし直すか、仕事を `at` 付きで直に呼ぶ)、`lambda.failed` の `entry:"cron"` の見張り、deploy の前に DDL を当てること。
- **P1-4 consumer の `step.reject` が作る行で、主キーがぶつかる道がある(全部の app)。**元からの問題の上に乗っています。
  - 元の形:`reject` は自分の transaction に `outbox_done` を入れず(`eventId:null`、`runtime.mjs:561`)、`consume` は ack します。そのため毎時の sweep が送り直します(`done_at IS NULL` かつ送って 1 時間を過ぎた行)。
  - 断りの verb が auto_key の Entity を作るとき:基点では毎時、断りの行が増えていました。今回からは同じ id で主キーがぶつかり、503 → Queue の再試行 → DLQ を毎時くり返します。
  - 二重に書かないぶん改善ですが、音が出る形に変わります。元の問題(Fail で終わった受けが done にならない)は別の便で扱ってください。
- **P1-5 鍵は時刻が ms まで一致することに頼っている。**Workers の `scheduledTime` と Scheduler の `scheduled-time` は、どちらも分の境目の予定の時刻のはずです。ただ実機では確かめていません。
  - `scheduledAt` で分に切り捨てておけば、もしずれていても 2 回走りません。
  - Scheduler の timezone は C4b で `UTC` に固定済みです。
- **P1-6 README の 504 行。**「`purgeIdempotency` を起床ごとに回す」とありますが、`Lambda` を宣言した app では鍵を取った起床だけです。README の案に足してください。

## P2(直した)
- `7960ee0`:`cron.mjs` の注記をこの便の変更に合わせました。
  - `eachDue` の「`$1` = 起動時刻」は、`$1` が `at` で、宣言した app では予定の時刻になる、に直しました。
  - `purgeIdempotency` の「起動のたびに呼ぶ」に、`shell.lambda.mjs` も呼ぶこと、鍵を取った起床だけであることを足しました。
  - 版の印の `input` の hash は app の生成物と ★ から作るので、fixture は変わりません。注記の字を読む test もありません。

## 確かめたこと
- 読んだもの:`git diff e6ba52f..3de74ac`(19 file)、`driver.mjs` の `query`、`read_retry.readOnly`、`runtime.mjs` の `seededId`・`makeContext`・`reject`・`finish`、`step.gleam`、`worker.mjs:41`。
- 外のリポ:musearch-al-2 の `outbox_get`・`outbox_done`・`outbox_child`・`outbox_sweep` の SQL と audit の DDL、musearch の test が生成の仕事をどう呼んでいるか。
- `build/c5-golden-diff.txt`(差は `lambda_target` だけ)、c5 の check の作り(本物の生成の殻と本物の `cron.mjs` を、偽の DB に向けている)。
- `git merge-tree` で HEAD と B2b・B9 を比べ、どちらも衝突なし。
- `node --check src/yumemi/server/cron.mjs` → 通った。

以上、贄川さんへ返します。

**P0 無し**
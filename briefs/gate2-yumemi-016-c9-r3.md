# ゲート 2(3 回目)yumemi-016-c9 r3(柏木 Opus)

ゲート 2(3 回目)の判定は **P0 無し**です。2 回目のゲートの P0-1(CAS に負けた `conflict` を done にして捨てる)は閉じました。r3 が開けた新しい穴も見つかりませんでした。依頼が read-only なので作業木には書いておらず、`9cd2266` のまま `git status --short` は空です。

## P0

P0 無し。

## 依頼の 4 点

1. **P0-1 は閉じました。**
   - `outbox.mjs:108` で、P0001 の `conflict` だけが投げに回ります。
   - 断りの verb の道(`runtime.mjs:596`)は `cause` をそのまま投げ直すので、message の `conflict` は `settled` まで残ります。断りの transaction には `outbox_done` が同じ transaction で入っていますが、これも一緒に取り消されます。
   - 受けの側は、Workers が `worker.mjs:48` の `message.retry()`、Lambda が `lambda.mjs:180` の `retry` に入ります。
   - 2 回目の再現(`conflict.mjs`)を r3 に向けて走らせ、`thrown: conflict | row done: false | log:` でした(r2 は done になり、`outbox.failed` が 1 行出ていました)。
   - 広げた再現(`conflict3.mjs`)では、次のとおりでした。
     - `conflict`(P0001):投げる、done にならない、log 無し
     - `closed`(P0001):done、`P0001/closed`
     - root の消えた受け(`not_found`):done
     - `Fail`:done
     - `40001`・`08006`:投げる
     - 冪等:P0001 でない `conflict` も投げます。cron の `eachDue` は message だけで分けるので、扱いは同じです。
2. **retry の行き先:**`conflict` が一時的なら、retry のときに新しい root から読み直して、通るか `Fail`(done)で終わります。続く `conflict` は DLQ まで回り、Fail で done に落ちることはありません。そのあとは毎時の sweep が送り直す輪になります(`outbox_claim` の 1 時間)。行は done にならないので失われず、手で done にすれば戻せます。基点 `e0e7401` の P0001 全部と同じ振る舞いなので、害は計算資源と DLQ の騒ぎに限られます。続く形は下の P1-A のとおりです。
3. **`redirect:'manual'`:**本物の `systemCall` を両方の上で走らせました。URL だけを局所に差し替え、init は `systemCall` が組んだものをそのまま渡しています。
   - **workerd:**`manual` を受けました。302 と、`{code}` の付いた 307 はどちらも `system call failed: 30x` で投げます。`{code}` の付いた 401 は `{error:'unauthorized',status:401}` を返し、本文の無い 401 は投げます。
   - **node(本物の fetch と http server):**結果は workerd と同じでした。redirect の先へは要求が 1 本も届かず(hits は元の 5 本だけ)、追っていません。
   - 呼ばれる側の署名の断りは、本文の無い 401 です(`system.mjs:137`)。`!==401` を外しても、断りが値に化けることはありません。
4. **第 69 条の重なり:**
   - **止めすぎ:**ありません。重なりは名の字が全部同じときだけ止まり、`declared_env_rows` は r2 の `env_rows` から B10 を除いた行と同じです。
   - **止め漏れ:**生成器から見える名の中にはありません。runtime が決め打ちで読む名は、すべて `reserved_envs` か頭の止めに入っています。ひとつだけ外れる `APP`(`target/env.mjs:27`)も、名から作るのは `app` の名だけで、`app` は別の行で止まります。
   - **Secret Store の binding(`.get()` を持つ):**`SystemCall(x, get)` と重なると秘密を値として返すので、いちばん害の大きい形です。r3 で、browser の key_binding・KEK・seals・challenge が突き合わせに入りました。
   - **`SystemCall` の予約の method:**止まります(`system.gleam:466`)。
   - **残る名:**wrangler の側で app が決める binding(DO の namespace・KV・D1・OUTBOX 以外の Queue)は、生成器から見えません(P1-B)。

## P1(直していません。贄川さん、サマリに残してください)

- **P1-A `conflict` が続く形が 3 つ残る。DLQ と毎時の sweep を、log を出さずに回り続けます。**
  - 版付きの kind で、logic が `args.version` を CAS に渡す作り(2 回目のゲートの「案の弱い所」のまま)。
  - 並び順の親の lock(`verb.gleam:1146`・`1477`):消えた親の下に子を作る受けです。
  - B2b の `checks` を `conflict` と名付けた場合:`manual_verb.gleam:662` は名の字の形しか見ないので、業務の確かめが落ちたことが CAS の負けに化けて retry されます。
  - 投げの道は `worker.mjs:48` と `lambda.mjs:180` が黙って飲むので、行が詰まっていることは DLQ の深さにしか出ません。基点からの振る舞いで、失われるものはありません。
  - 後の便でやる案:checks の名の `conflict` を生成の時に止める。retry の数を数えて log を 1 行出す。
- **P1-B 第 69 条には、app が wrangler で決める binding の名が見えない。**
  - 例:DO の namespace `FILES` と `SystemCall(files, get)` が重なると、`namespace.get(value)` の返りが業務の結果になります。
  - 後の便でやる案:runtime の呼ぶ側の止めとして、`systemCall` が binding を使うのは `typeof binding.fetch==='function'` のとき(service binding)だけにする。R2・KV・DO の namespace・Secret Store は `fetch` を持たないはずですが、workerd の上では未確認です。
- **P1-1(nonce)と P1-2(IdP の側の鍵の持ち方)は、2 回目から持ち越し**です(BRIEF のとおり)。

## P2

r3 の範囲に P2 は無く、直したものもありません。注の文言(`app_key_note`)、fixture `lambda_target` の `targets.json`、check の文言(P2-5)、gleam test の件数 79 は揃っています。

## 走らせたもの

- `git diff --stat 1edcb69..9cd2266`:11 file、+192 −26。本文はファイルごとに読みました。
- `node …/90eb2d2c-…/scratchpad/conflict.mjs <作業木>`:`thrown: conflict | row done: false | log:`
- `node /tmp/claude-1000/-home-yumemism-yumemism-repo-yumemi-016-c9/83e8cc97-8223-4f0a-ae9a-142a5210e8ff/scratchpad/conflict3.mjs <作業木>`:結果は依頼の 1 のとおりです。
- `node /tmp/claude-1000/-home-yumemism-yumemism-repo-yumemi-016-c9/83e8cc97-8223-4f0a-ae9a-142a5210e8ff/scratchpad/redir3/run.mjs`(workerd、r3 の `system.mjs` と `target.mjs` を埋め込み):`{"ok":{"value":{"title":"T"}},"r302":{"throw":"system call failed: 302",…},"r307c":{"throw":"system call failed: 307",…},"c401":{"value":{"error":"unauthorized","status":401}},"b401":{"throw":"system call failed: 401",…},"c422":{"value":{"error":"closed","status":422}},"redirect":["manual"]}`
- `node /tmp/claude-1000/-home-yumemism-yumemism-repo-yumemi-016-c9/83e8cc97-8223-4f0a-ae9a-142a5210e8ff/scratchpad/node_redir.mjs <作業木>`(Node v24.22.2):判定は workerd と同じで、hits は元の 5 本だけでした。
- `node test/yumemi_016_c9_check.mjs` と gleam の module は、依頼のとおり回していません。真壁と鷹野さんの 79 ok を根拠にしました。

判定:P0 無し

以上、贄川さんへ返します。
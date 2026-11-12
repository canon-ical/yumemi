# ゲート 2 yumemi-016-b8(柏木 Opus)

ゲート 2 yumemi-016-b8(`f4c9645..7deaa43`)の所見です。依頼が read-only だったので、P2 は直さず一覧に挙げます(commit なし)。

**判定:P0 無し**(P1 が 4 件、P2 が 2 件)

## P0

ありません。閉じる向き・token・順・業者の切り替え・P0001 の status をそれぞれ実物で読みました。不可逆な欠陥(データの形、入口の配線の抜け、外から見える契約の誤り)は見つかりませんでした。

## P1(直さない。サマリに残してください)

**P1-1 試験用の鍵を秘密だけで見分けているので、musearch より開く側に倒れます。** `http.mjs:695-696`(判定)、`:747-750`(hostname と action の省略)。
- musearch は試験用かどうかを site key(`TURNSTILE_SITE_KEY`)で見分けます。本物の site key のまま秘密だけ試験用(`1x…AA`)が入った本番では、応えの hostname が `example.com` になるので弾かれ、閉じます。全部通すには、site key と秘密の両方を試験用にする必要があります。
- yumemi は秘密だけで `test` を決めます。秘密を 1 つ置き間違えるだけで、どんな文字列の token でも通ります。しかも log が出ないので、気付く手がかりがありません。
- results:36 と `http.mjs:38` は「musearch と同じ穴/同じ」と書いていますが、正しくありません。
- 案は 2 つです。最低でも、試験用の鍵で通したときに `challenge.test_key` を 1 行出す。より閉じるなら、試験用の秘密は明示の vars(例:`<provider>_TEST`)がある指し先でだけ認め、無ければ 503 `key` にする。どちらを取るかは鷹野さんの判断です。直すのは `http.mjs` の中だけで、データや契約には及びません。

**P1-2 第 68 条が `action` に `-` を許していますが、reCAPTCHA v3 の側で通らないおそれがあります。** `cms.gleam:270-276`。
- Turnstile の action は英数字・`_`・`-` で 32 字までです。reCAPTCHA v3 の action は、僕の記憶では「英数字・`/`・`_` だけ」と Google の文書にあります。WebSearch が許可されなかったので**確かめていません**。
- これが正しい場合、`note-create` のような action は Turnstile では通ります。ところが Cloudflare が落ちて `recaptcha` に切り替えたとき、つまりこの便が狙う場面で、widget か突き合わせのどちらかで全部 400 になりえます。
- 両方の業者に通る文字は英数字と `_` だけです。0.16.0 を出す前なら、`-` を外すだけで済みます。出した後に絞ると、宣言を書き換えさせる破壊的な変更になります。

**P1-3 依頼の 3(順)の test がありません。** `yumemi_016_b8_check.mjs` には `Idempotency-Key` を付けた要求も、port の道もありません。
- 順そのものは読んで正しいと確かめました(`:660-668`)。冪等の記録を引いて、記録があれば返し、無いときだけ `challenged` に進みます。`request_hash` は token を外した `rawArgs` から作るので、token を替えても同じ鍵なら記録を返します。
- 業務の失敗は記録に残らないので、送り直しは同じ token で `timeout-or-duplicate` になり、400 が返ります。閉じる側なので問題はありませんが、results と README の案に書いておくと親切です。
- 「同じ鍵の送り直しは siteverify を呼ばずに記録した応答を返す」「1 本目が 400 なら、新しい token で 2 本目が通る」の 2 件を足すよう勧めます。

**P1-4 追随便(U-B8・musearch の merge)への申し送り。**
- (a) P0001 が `failureStatus` を引くようになったので、★ の `failure_status` がある app では status が変わります。対象は、`db_error` が拾わずに `failure` まで落ちてくる RAISE です。例えば musearch の `reservation_phone` × `not_found` は 422 から 404 になります。BRIEF の意図どおりの変更ですが、musearch を上げるときに確かめる項目です。
- (b) hostname の集合は app の入口だけです。musearch にあった `AUTH_HOST`(IdP)は入りません。
- (c) `ToService` が `Challenged` の Service を指すと、黙って落ちます。生成器では止めていません(results:128 に記載済み)。

## P2(read-only の依頼なので直していません)

- P2-1 `http.mjs:38-39` の注記「musearch `turnstile.mjs` と同じ」は、P1-1 のとおり見分ける鍵が違います。「秘密で見分ける」に直すべきです。reCAPTCHA の試験用の鍵で score も見ないことが、注記から抜けています。
- P2-2 results の README の案(:115)の「published test secrets skip …」の後に、「試験用の秘密を本番に置くと、どの token も通る」という警告の 1 文が要ります。

## 見て問題なかったところ

- **閉じる向き:**不通・timeout・2xx でない・JSON でない・`success` が真偽値でない・鍵の誤りの 4 code・秘密が無い/読めない・`provider` が無い/知らない名は、すべて `closed` が throw して 503 になります。
  - 503 は `failure:293` の connector の枝で返ります。
  - `Object.hasOwn` で、`constructor` のような名が業者として引かれることはありません。
  - Lambda の `secret` が読めないときも閉じます。
  - 通す側に倒れる道は P1-1 以外に見つかりませんでした。
- **入口の道:**どの入口も `challenged` を通るか、Service を走らせません。
  - ToService の `pageviewService:990` は `s.pageview` 付きの `unmetRequirement` で止まります。
  - MCP は `mcpCall` が同じ `t` で decode・judge・execute を通ります。
  - port は port の前で見ます。
  - `early` は Service を走らせずに 202 を返すだけです。
  - token の WeakMap は `s` を鍵にしているので、musearch の `early` が `s.request` を差し替えても外れません。
  - ★ `db_error` も確かめの失敗を受け取りますが、musearch の `dbError` に当たる条件はありません。
- **token:**`rawArgs`・Args・`s`・★ の hook・log・Lambda の `lambda.failed` の行には載りません。log は `service`・`provider`(知っている名だけ)・`reason` だけです。
- **P0001:**`driver.mjs:10` が `status` を付けるのは SQLSTATE でない失敗だけなので、RAISE は必ず表を引きます。先に付いた `status` を優先するという決めも妥当です。
- **生成器:**
  - `cms.gleam` の変更は 3 つです。`Requirement.kind` に action を入れること、第 68 条の 5 つの止め、B8 の待ちの行を外すこと。
  - `front.gleam:1618` は `Challenged` を拾わないので、影響はありません。
  - `reader/server.gleam` は 1 行を外しただけ、`require.gleam` は doc の 1 行だけです。
  - `emit/lambda.gleam`・`targets.gleam` は触っていません。env の表の行は D0 の `targets.gleam:500-503` にすでにあり、fixture の `targets.json` と `shell.lambda.mjs` の `secrets` に出ています。
  - `server.gleam` は触っていません。
- **宣言しない app:**fixture の差は `challenge` だけで、esbuild の symlink は 2 つとも外れています。
- **条の番号:**`impl/016-c9` と `impl/016-b1a` も第 68 条を使っています。merge の順で振り直す、という results の記述どおりです。

## 走らせたもの

- `git diff --stat f4c9645..7deaa43`:61 file、+2213 −22。
- `git diff -- gen/fixtures` の差は、新しい fixture `gen/fixtures/challenge` だけでした。
- `ls gen/fixtures/{article,cms}/public/node_modules/.bin/esbuild`:2 つとも「そのようなファイルはありません」。
- `git grep 第 68 条`:c9・b1a の branch で使われていることを確かめました。
- musearch staging の `turnstile.mjs` の全文と、`http_hooks.mjs` の `dbError`・`early`・`failureStatus` を読みました。
- test は依頼どおり回していません(**未実行**)。reCAPTCHA の action の文字の制約は、WebSearch が拒否されたので**未確認**です。

以上、贄川さんへ返します。
柏木:yumemi-016-c4a のゲート 2 です。`git diff 7f5f677..f69a016`(15 file、+887 −32)と実ファイルから見ました。依頼が read-only だったので、P2 も直していません。commit はありません。

## P0
P0 無し。

## P2(直していません。merge 前に直してください)

**P2-1 `after` に渡した仕事が早く落ちると、Lambda の process が落ちます(`src/yumemi/server/target/lambda.mjs:88`)。**依頼 2 の「`after` が落ちても応答を壊さない」を満たしていません。
- 原因:`after(work){works.push(Promise.resolve(work));}` は、落ちたときの受けを `drain` まで付けません。その間に I/O を 1 回でもはさむと、Node が unhandledRejection を出します。
- 確かめたこと:node で、app の fetch が `t.after(Promise.reject(..))` の後に timer を 5ms 待ってから返す形で回しました。
  - listener ありでは `unhandledRejection: after failed` が出ました。
  - listener 無し(既定)では handler が返る前に `Error: after failed` で exit 1 でした。
- Lambda の Node の runtime も unhandledRejection を受けると invocation を誤りにして process を落とすので、HTTP は 502、SQS はバッチごと再配達になるはずです(実機では未確認)。Workers は `waitUntil` が受けるので落ちません。
- check の after の行は、reject の後すぐ返る形なので、この隙間を通りません。
- 今は framework の `live.publish` も musearch の `afterVerdict` も自分で catch しています。危ないのは ★ が `x.after(p)` を直に呼ぶときと、後の便で `worker.mjs:34` の `target.after(sweep(..))` を Lambda にも写すときです。
- 直し方:`after(work){const p=Promise.resolve(work);p.catch(()=>{});works.push(p);}`。test は上の「reject → timer → 返る」の形を 1 行足せば足ります。

**P2-2 `readSecret`(`lambda.mjs:126`)。**Secrets Manager が 200 で object でない本文を返すと、`null`(無い)として 5 分持ちます。契約では「読めない」は `TargetError('secret_unreadable')` です。`result` が object でなければ投げる 1 行で直ります。

**P2-3 README の文案。**「Work passed to `x.after` runs after the response stream is closed」は誤りです。仕事は呼ばれたときに始まり、閉じた後に待たれるだけです。「is awaited after …」にしてください。

## P1(贄川さん、サマリに残してください)
- **P1-1 Secrets Manager が 5 分を越えて落ちたとき。**古い値は返さず、持っていた値も上書きされて投げます。`respond` の外へ抜けるので、HTTP は `http.mjs` の 503 ではなく Function URL の 502 になります。契約どおりで閉じる向きです。ただ、Lambda は待機の側で、可用性のために置くものです。落ちたときに古い値を返すかは鷹野さんの裁定です。`ResourceNotFoundException` の null も 5 分持ちます。
- **P1-2 streamify した handler を SQS・Scheduler から呼ぶ形(通常の Invoke)は確かめていません。**PoC P4 で通らなければ handler を 2 本に分けることになり、C4b の `shell.lambda.mjs` の export の形が変わります。C4b はこの答えを待ってから形を決めてください。
- **P1-3 `x-forwarded-host` を信じてよいのは、CloudFront がこの header を毎回上書きするときだけです。**viewer-request の CloudFront Function で Host から書き直す形にします。viewer の header をそのまま通すと、利用者が app の `<NAME>_HOST` のどれでも名乗れます。秘密の header は custom origin header なので、viewer の値は上書きされて問題ありません。C4b の BRIEF に書いてください。
- **P1-4 `YUMEMI_OUTBOX_QUEUE_URL`・`YUMEMI_ORIGIN_SECRET` は framework が持つ env の名です。**app の宣言に無いので第 62 条の照合は通りません。C4b の `targets.json` が運ぶ必要があります。名そのものは `[A-Z][A-Z0-9_]*` に合い、`AWS_` 始まりでも Lambda の予約名でもないので問題ありません。
- **P1-5 指し先を宣言しない app でも、cron を宣言すると `shell.mjs` が 3 か所変わります。**design.v0 の「1 字も変わらない」の例外で、musearch は 0.16.0 へ上げると `shell.mjs:22` の 8 つの仕事が `(db,t)` になります。CHANGELOG と design.v0 に但し書きを足すのは鷹野さんの手です。
- **P1-6 streaming の道。**`stream.write` の詰まり(backpressure)を見ていません。本文の上限(P5)も切っていません。後の便の仕事です。

## 依頼の 1〜7 の答え
1. **event の写し:**BRIEF と design のとおりです。比べは長さの外は時間差の無い形で、秘密の header と `host` は app へ渡しません。知らない event の Error には event の中身が入りません。
2. **`after`:**順(stream を閉じる → 仕事を待つ → handler が返る)は正しいです。崩れるのは P2-1 だけです。
3. **秘密:**
   - C3 P1-1〜3 は直っています。鍵と token を伏せてから 200 字で切っています。XML や字の誤りの本文は message に入りません。410 は `fixedCodes` で固定です。
   - `x.env`・`vars`・表に無い名の `secret()` は、どれも一時の鍵 2 つを出しません。
   - `lambda.mjs` は log を書きません。
4. **生の env の道を閉じた形:**`targetOf` に足したのは symbol を 1 つ見る行だけで、Workers の env はその印を持たないので、前と同じ `envTarget` に落ちます。cron の道で生の env を渡す呼び方は、前に runtime が組んでいた Target と同じものになります。B3 の `targetOf(env).vars('COOKIE_DOMAIN')` も、Lambda の写しでは印で Lambda の Target に戻ります。
5. **cron の shell の差:**仕事の `state.env` は `t[envOf]`、つまり Workers の生の env のままです。musearch の hook の `x.env?.MEDIA`・`x.env`(`hooks.mjs:423〜619`)は壊れません。test の `cron-10b`・`services-10b`・`3-7-kek-rotation` は仕事を生の env で呼んでいて、`targetOf` が包むので通ります。`afterVerdict` は cron に execution が無いので、前と同じくその場で待ちます。
6. **真壁が自分で決めた 3 点:**3 点とも妥当です。
   - `x-forwarded-host` が無いときの 403 は、全部 404 になるより設定の誤りが早く見えます。
   - AWS の鍵を外したことは、musearch の ★ が `AWS_*` を読まないので影響がありません。
   - env の名は P1-4 のとおり問題ありません。
7. **merge でぶつかる所:**`git merge-tree --write-tree` で、B15b(91ad537)・B3(ba5d023)・G1(47bdb91)の 3 本とも clean でした。同じ file を触るのは B3 の `back.gleam` だけです。B3 は registry の 540〜860 行、こちらは scheduled の shell の 1486〜1554 行で、場所が離れています。

## 走らせた検証
- `git diff --stat 7f5f677..f69a016`:15 files、+887 −32
- node で `after` を探る 2 回:listener ありで `unhandledRejection: after failed` が 1 回、listener 無しで exit 1
- 3 本との merge-tree:3 本とも clean
- 基点の checkout の `git status --short`:無関係な `yumemi-fix-bench-findings.patch`(2026-10-13)が 1 本あるだけで、真壁の書き損じはありません
- `gleam test` と check は依頼どおり回し直していません(未実行)

判定:P0 無し

以上、贄川さんへ返します。
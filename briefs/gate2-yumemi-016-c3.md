柏木:ゲート 2(yumemi-016-c3、`83fb233..34ce585`)の所見です。依頼どおり read-only で見たので、commit はありません。

## P0

P0 無し。データの形・入口の配線・外から見える契約に触る変更は無く、口はまだどこからも呼ばれていません。

## P1(呼ぶ便 C4a の前に返してほしいもの)

1. **session token が Error の message に出る道があります**(`call.mjs:56-57`)。
   - AWS の本文の `message` をそのまま足しています。署名が合わないときの AWS の message は正規化した要求を返し、そこに `x-amz-security-token:<値>` の行が入ります。
   - 偽の fetch でその形の 403 を返すと、`e.message.includes(token)` が true でした。呼ぶ側が log に出せば一時の鍵が残ります。
   - `yumemi_aws_check.mjs:124` の漏れの test は `fetch_failed` の定型の message しか見ておらず、この道を縛っていません。
   - 直し方:message から `creds.sessionToken` を伏せるか AWS の message を長さで切り、403 の偽の返りで test を足す。src の挙動が変わるので P2 にはしていません。
2. **`code`・`status` の無い素の例外が抜ける道が 2 つあります。**
   - `response.text()` が途中で落ちる場合(`call.mjs:46`):`code: undefined / status: undefined` の素の TypeError でした。
   - `postToConnection` の `data` が字でも Uint8Array でもない場合:`crypto.subtle.digest` の `ERR_INVALID_ARG_TYPE` がそのまま出ます。
   - BRIEF の「失敗は Error に code・status」から外れます。秘密は出ません。
3. **410 の `GoneException` は `x-amzn-errortype` の header があるときだけです。**
   - 本文が `{"message":"Gone"}` だけ、または空だと `http_410` になります(実測)。
   - `apigateway.mjs:10` の注記と results は「410 は `GoneException`」と言い切っています。C4a は `status === 410` で行を消すか、`call.mjs` で 410 を固定で写すかを決めてください。
4. **query の署名は 4 つの口の外で、botocore と値が違う入力があります。**
   - 追加で botocore 1.44.0 と 9 件比べ、4 件が同じ、5 件が違いました。
   - 違った 5 件:query の `+`(こちらは `%20`、botocore は素通し)、`*` と `%7E`(こちらは符号にし直す、botocore は素通し)、path の `//`、`user-agent`(botocore は署名から外す)。
   - 同じだった 4 件:path の `'*()!`、`..` の畳み、port 付きの host と日本語の path、header の大文字と前後の空白。
   - 4 つの口は query を持たないので今は効きません。B11a の S3 の presign は、path を二重に符号にしない規則と合わせて `sign` に足す必要があります。
5. **`sendMessage` は `{queueUrl, body}` だけで、FIFO の `MessageGroupId` や `DelaySeconds` の口がありません。** BRIEF どおりで、後から足せます。
6. **誤りの本文の `__type`・`message` が字でないと `code` が `[object Object]` になります**(実測)。AWS は返さない形なので軽微です。

## P2(直していません。贄川さんか真壁で)

- `call.mjs:7` の `const decoder = new TextDecoder();` が未使用です。
- `call.mjs:66` の `regionOf` の注記「返り値の読み用」は実態(署名の region を host から取る)と合いません。
- `apigateway.mjs:10` と results の 2・5 の「410 は `GoneException`」に「header があれば」の但しが要ります(P1-3 の裁き次第)。

## とくに見てほしいと言われた 4 点

1. **SigV4 の正しさ:問題なし。** path の二重の符号化、query の並べ、header の畳み、session token の署名、本文の hash を実ファイルで確かめました。fixture は自分と自分の比べではありません。`make_sigv4_botocore.py` を venv の botocore で回し直すと、`sigv4_botocore.json` と 1 byte も違いませんでした。口の要求(URL・header・本文)も botocore の serializer の値です。
2. **秘密の漏れ:P1-1 の 1 本だけ。** `console` や log の呼びは無く、`fetch_failed` の message は定型、`fromEnv` の誤りに値は入りません。
3. **依存禁止:守られています。** `gleam.toml`・`package.json`・`manifest.toml` は無変更で、`aws/` の import は `./call.mjs` と `./sigv4.mjs` だけです。
4. **失敗の写し:読めない本文では投げません。** HTML の 502、JSON の字や配列の 500、空の 410 はどれも `http_<status>` に落ちました。例外は P1-2 の 2 つです。

## 走らせた検証

- `node test/yumemi_aws_check.mjs`:44 行すべて `ok`、NG は 0 件。build 側の 6 file は src と `cmp` で一致しています。
- fixture の再生成と `cmp`:同一。
- botocore との追加の比べ 9 件と、偽の fetch での失敗の写し 10 件は上のとおりです。
- root の `gleam test` は依頼どおり未実行です。`build/c3-gleam-test2.txt` を読み、`555 passed, 3 failures`(Hex の rate limit 2 件、jitter 1 件)が真壁の報告と合うことだけ見ました。
- 作業木の `git status --short` は空です。基点の `yumemi` に未追跡の `yumemi-fix-bench-findings.patch` が 1 つありますが、2026-10-13 の日付でこの便の誤書き込みではありません。
- AWS の実機には触っていません。CloudFront の `Content-Type` 無しと `@connections` の実際の 410 の形は未確認で、PoC P10 の仕事です。

判定:**P0 無し**(P1 6 件、うち P1-1 は C4a で口を呼ぶ前に返すこと。P2 3 件は未修正)


柏木:ゲート 2(yumemi-016-c7、`99968ca..4e9c5f8`)のレビューが終わりました。**判定は P0 無し**です。read-only の指示なので、P2 は直さず一覧にしています。

## P0
P0 はありません。見てほしいと言われた点ごとの結論:

- **他人の `to` の合図は受けられません。**
  - 行を入れるのは `liveSocket` で全部の確かめ(Origin・署名・期限・session の party・browser)を通った後の `accept` だけで、行の `to` は署名済みの札の `verified.to` です。
  - connection_id は `requestContext.connectionId` から取っています。`connection` は Target の中に持ち、Target は起動ごとに作るので、別の起動に持ち越されません。
  - Function URL では `connection===null` なので 426 になり、行は入りません。
  - CloudFront の秘密の header が無い・違う `$connect` は、`respond` で 403 になります。
- **行の掃除に漏れはありません。** `$disconnect` は行を消します。Gone の行は publish でも sweep でも消えます。期限の過ぎた行には送らず、DELETE で閉じてから消します。DELETE が Gone 以外で落ちた行は残し、次の掃除が閉じ直します。
- **期限の過ぎた接続は閉じます。** publish の比べ(`exp > floor(now/1000)`)と sweep の比べ(`exp<=$1`)は、器の `exp*1000<=now` と同じ境界です。
- **`signal: null` の指し先では札を出しません。** `liveIssue` は `targetIn(s).signal` を見ています。`YUMEMI_LIVE_ENDPOINT` か `sockets` が無ければ null になり、check の `none` の 4 件で確かめています。
- **時計の差し替えは本物の器から叩けません。** `x-test-now` と `/_test/expire` は `test/yumemi_live_worker.mjs` にしか無く、`src/` を rg しても 0 件でした。本番の呼び方は次の 3 つで、要求の中身が時計に届く道はありません。
  - `target/env.mjs:61` は `stub(to).publish()` を引数なしで呼ぶ
  - `alarm()` は `expire(Date.now())` を呼ぶ
  - 生成の殻は `now` を渡さない
- **DDL `framework.live_socket` に問題はありません。** 主キーは connection_id で、索引は `"to"` と `exp` に張っています。`IF NOT EXISTS` なので 2 回当てても通ります。出るのは `Lambda` を宣言した app(`leased`)だけです。
- **宣言しない app は変わりません。**
  - Workers の signal は `connecting` を持たないので、`http.mjs:416-423` は今と同じに動きます。
  - `targetIn(s)` は検査 1 の `hostFor` で既に作られているので、作る時期は変わりません。
  - `YumemiLive` は、本番の呼び方では今と同じ時刻で動きます。
  - 生成物は下の「走らせた検証」の 1 字比べで同じでした。

## P1(直さず、サマリに残してください)
1. **毎分の起床が無い app では、掃除が遅れるか、走りません。** sweep は Lambda の cron の起床に乗っています(`target/lambda.mjs:328`)。
   - `server.wakes` の無い app は、宣言した cron の間隔ごとにしか掃きません。cron が 1 つも無い Lambda の app は、一度も掃きません。
   - その間、期限の過ぎた接続は API Gateway の無通信の切断(10 分)か上限(2 時間)まで開いたままです。ただし publish が `exp` を見るので、期限の後に合図は届きません。
   - `$disconnect` が届かなかった行のうち、その後一度も合図の無い `to` の行は、cron の無い app では消えずに残り続けます。
   - BRIEF は「B5 の毎分の起床に乗せる」と書いていますが、設計の正典は「毎分の cron(B5)**なら**閉じる遅れは 1 分まで」です。毎分の Scheduler を必ず足すかは、鷹野さんの裁定です(results の「見てほしい点」1 と同じ)。
2. **API Gateway の WebSocket から streamify した handler を呼んだときの返りを確かめていません。** `lambda.mjs:116` は `{"statusCode":…}` を stream に書くだけです。これが統合の返りとして読まれなければ、Lambda では `$connect` が 1 本も開きません。この便の働きが AWS で動くかの要なので、I1 か PoC で実機の event で確かめてください(results の「確かめていないこと」にもあります)。
3. **`@connections` への並列の数に上限がありません。** 次の 2 か所が `Promise.all` で全部を一度に投げます。`@connections` の流量の制限や socket の枯渇に当たり得ます。results は publish 側しか挙げていません。
   - publish(`live_socket.mjs:67`)の POST
   - sweep(`live_socket.mjs:41`)の最大 500 本の DELETE
4. **client が ping を送らないので、何も起きない頁は API Gateway の無通信の切断(10 分)で切られます。** client はその都度張り直し、張るたびに取り直しの要求が 1 回ずつ増えます。設計の正典は ping を「便で確かめる(推測)」としていましたが、results は「client は ping を送らない」と書くだけで、この帰結に触れていません。
5. **Lambda の接続を閉じるときの close code が 4001 になりません**(DeleteConnection では code を選べない)。results の見てほしい点 2 のとおりで、client は期限の 1 分前に札を取り直すので、影響は取り直しを逃した client に限られます。

## P2(read-only の指示なので、直していません)
1. `src/yumemi/server/target.mjs:21`:`Target.signal` の型の注記が `publish`/`accept` だけです。`http.mjs:416` が読むようになった `connecting` が無く、Lambda の `sweep`/`disconnect` も載っていません。
2. `src/yumemi/server/target/lambda.mjs:321`・`:335`:`other()` の注記(「SQS と Scheduler」)と、知らない event のときの投げの文に、WebSocket の event が入っていません。
3. `src/yumemi/server/live.mjs:19-20`:「signal が無ければ札も合図も無い」の条件に Workers(binding `YUMEMI_LIVE`)しか書いていません。Lambda の条件(`sockets` が無い、または `YUMEMI_LIVE_ENDPOINT` が無い)が抜けています。

## 走らせた検証
出力は作業木の `build/kashiwagi/` に置きました(git の無視の内)。

- `gleam build --target javascript`:exit 0
- `node build/parent/run-module.mjs yumemi_016_c7_test`:**7 passed, 0 failures**
- `yumemi_live_test`:**4 passed, 0 failures**(live_check の 94 件を、負荷なしで 1 回)
- 触った所を読む module:`yumemi_016_c4b_test` 11、`yumemi_016_b6_test` 13、`yumemi_016_c4a_test` 1、`yumemi_016_c5_test` 5。いずれも 0 failures
- **golden の比べ(真壁とは別に取り直しました):** `git archive 99968ca` で基点を写し、基点の生成器と作業木の生成器を 39 個の fixture の同じ写しに当てて比べました(`build/kashiwagi/golden2.sh`・`norm.sh`、結果は `golden3.txt`)。
  - 宣言しない 34 個は、964 file と診断の行が 1 字も違いません。比べる前に、写しの道と compile の行だけ揃えています。
  - `Lambda` を宣言した 5 個(blobs・challenge・lambda_target・quota・seals)の差は、`build.mjs`・`shell.lambda.mjs`・`sql.mjs`・`targets.json` の 4 file と、DDL の 1 file の追加だけです。
  - この 5 個は、作業木の生成器の出力と commit 済みの fixture が同じでした(手で直していません)。
- 回していないもの:root の `gleam test`、負荷の下の繰り返し(指示どおり)、AWS の実機

**P0 無し**

以上、贄川さんへ返します。
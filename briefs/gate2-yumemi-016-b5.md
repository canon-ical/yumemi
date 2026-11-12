柏木:yumemi-016-b5 のゲート 2 は **P0 無し** です。範囲は `3ac7497..9a1e9f9`(真壁 r1)。指示どおり読むだけにして、commit はしていません。build の下に置いた検証用の出力は消してあり、作業木は clean です。

## 確かめたこと

- **同じ予定の時刻の仕事は 1 回だけ走る。鍵は Lambda を宣言した app だけで足ります。**
  - 指し先が 2 つになるのは Lambda を宣言した app だけで、その app は両方の殻とも、起床の最初に `takeLease`(鍵を取る呼び)を通ります。
  - 鍵は (式, 予定の時刻) です。予定の時刻は、Workers でも Lambda でも `scheduledAt` で分に切り捨てた同じ字になります。
  - 鍵の INSERT は単独の文で、すぐ commit されます。Lambda だけを宣言した app でも、Scheduler が同じ起床を 2 回届けたときはこの鍵が止めます。
- **毎分の式の混ぜ方**:`wake.cron` の作りは 2 通りです。
  - `server.cron` に `* * * * *` の行があれば、その行の仕事に足し、同じ `EachDue` は重ねません。
  - 無ければ表の末尾に 1 行足します。
  - 殻の `if…else if` の分岐と `targets.json` の `crons` は、どちらの場合も 1 つずつです。
  - musearch の Workers の式は `0 4,16 * * *` と `0 16 * * *` だけで、毎分の式とは重なりません。
- **落ちた起床**:鍵を取った側が途中で落ちると、その分はもう一方の指し先も Scheduler のやり直しも止まります。それでも、行が読みに残っていれば次の分の読みが拾い直します。拾い直せる条件は P2-1 に書きました。
- **宣言しない app**:作りの上で変わりません(`wakes = []` のとき `wake.cron` は `server.cron` をそのまま返し、notes も空)。真壁の比べとは別に、僕が `3ac7497` を自分で build して 38 個の fixture を生成し直し、比べた結果は **`same 1187 diff 0`** でした。
- **第 80・81 条**:止まり方は exit 4(Service が無い・同じ Wake を 2 度)、exit 3(読みが無い)、exit 0 の警告(`server.cron` に同じ読みがある)で、test の行と一致しています。`Service.queries` は `NamedQuery(select: Select)` だけなので、第 81 条が後者の形(Service の module の `pub const`)を認めても抜け道はありません。

## 走らせた検証

`gleam build --target javascript` の後、`node build/parent/run-module.mjs <module>` で回しました。

| module | 結果 |
|---|---|
| `yumemi_016_b5_test` | 6 passed, 0 failures |
| `yumemi_016_b5_check.mjs`(直に実行) | 15 件すべて ok |
| `yumemi_016_d0_test` | 7 passed, 0 failures |
| `yumemi_016_c5_test` | 5 passed, 0 failures |
| `yumemi_016_c4b_test` | 11 passed, 0 failures |

- `yumemi_016_b5_check.mjs` の「1 回」の 4 通りと、「行が due のまま残っていても止まる」を含みます。
- build の警告は `src/yumemi/secret.gleam:5` の 1 件だけで、この便とは関係ありません。
- root の `gleam test` の全体は回していません。

## P0

無し。

## P1(直しは求めません。サマリに残してください)

1. **続く 2 つの分の重なり。**
   - 鍵は分ごとに別なので、ある分の仕事が 60 秒を越えると、次の分の起床が同じ due の行を並んで回します。
   - 行が 1 回で済むかは、Service の CAS と phase に頼っています。seed は予定の時刻ごとに別なので、冪等キーでは止まりません。
   - Wake の Service が commit の前に外を呼ぶ(connector)と、その呼びが 2 回出えます。予約公開そのものは DB の中だけなので害はありません。
2. **起床ごとの掃除も毎分走るようになる。**
   - `purgeIdempotency`・`sweepLeases`・`sweepCounters`(blobs を宣言した app では `sweepBlobs` の読みも)が、毎分の起床ごとに走ります。
   - results の「DB が眠らない」に、掃除の文の数が加わります。results には書かれていません。
3. **1 行の基盤の失敗で後ろの行が止まる。**
   - `eachDue`(`src/yumemi/server/cron.mjs:53`)は、業務の失敗(P0001)と競合と行の消失以外の失敗を投げ直し、その起床の残りの行を回しません。これは C9 の作りです。
   - 毎分の起床だと、同じ行が毎分落ちて、後ろの行がずっと回らなくなりえます。日に 1 回のときより表に出やすくなります。
4. **Workers の Cron Triggers の式を見る検査が無い。**
   - wrangler に `"* * * * *"` を足し忘れたり、`*/1 * * * *` のように別の綴りで書いたりした app を見る検査がありません。
   - Workers だけの app では、宣言した Wake が黙って走りません。results の「確かめていないこと」には書かれています。

## P2(読むだけの指示なので、直していません)

1. **読みの形の文が無い。**README の案と第 81 条の文に、読みは「`$1` までに due になり、まだ済んでいない行を全部返す」形にすること、が書かれていません。落ちた起床は次の分の読みでしか戻らないので、窓の形(`publish_at > $1 - 1 分`)で書くと、行が落ちたまま残ります。
2. **`src/yumemi/gen/emit/wake.gleam:10` の module doc**:第 80 条の警告の条件が「`server.cron` の `EachDue`」になっていますが、実装は毎分でない式の行だけを見ます。results と同じく「(毎分でない式の)」と書くのが正確です。
3. **`src/yumemi/gen/emit/back.gleam:13-14` の表**:`cron_runtime.mjs` と `shell.mjs` の出どころが `server.cron` だけのままです。いまは `server.wakes` からも出ます。
4. **別の綴りの毎分の式**:`server.cron` の `*/1 * * * *` の行に Wake と同じ `EachDue` があると、第 80 条の警告にはなりますが、鍵が別々になって毎分 2 回走ります。警告の「その行は要らない」より強く言うべき場合です。

## 鷹野さんへの確認

results の「確かめていないこと」にある、毎分の起床で Neon の compute が止まらなくなる費用は、まだ誰も確かめていません。P1-2 の掃除の分も合わせて、裁定をお願いします。

以上、贄川さんへ返します。レビュー完了です。

P0 無し
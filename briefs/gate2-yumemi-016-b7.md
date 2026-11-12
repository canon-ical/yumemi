柏木:ゲート 2(yumemi-016-b7、`b52ac07..1dc6262`、真壁 Opus r1)のレビュー完了です。判定は **P0 無し** です。read-only の指示なので commit はしていません。P2 も直していません。

## P0

無し。

鷹野さんから挙がっていた点は、すべて実物で確かめました。

- **前段の位置:** health → system → 前段 → dispatch の順で、両方の殻で同じです(`src/yumemi/server/worker.mjs:34-42`、`src/yumemi/server/target/lambda.mjs:174-181`)。Lambda の origin の検査(`lambda.mjs:344-348`)は前段より前にあります。
- **Response/Request でない返り:** `TypeError` を投げ、文言に hook の名が入ります。dispatch は呼びません。
- **`x` に `env`・`Target` が漏れないか:** `x` は `after`・`secret`・`vars` の 3 つの関数を持つだけの新しい object で、`t` には届きません(`src/yumemi/server/before.mjs:14-18`)。形は runtime の ★ の `x`(`runtime.mjs:522-523`)と同じです。
- **Lambda の殻の export:** `handler` だけです。殻の字に `EgressAdapter`・`worker.mjs`・`durableObject` はありません。
- **宣言しない app:** 生成物は golden の差 0 です。runtime の側は `before` が undefined なら素通りします。変わったのは Workers の `workersTarget` を DB を開く前に作るようにした所だけで、作るのは 1 回のままです。
- **第 74・75 条:** exit 4/3/4 で、test は 5 件あります。

## P1(サマリに残してください)

1. **BRIEF のどこまで 2 のうち「gear の Workers の module の DO」が入っていません。** results では「済(注)」とありますが、実際は G3 に回しています。`back.gleam` の殻の生成に gear の扱いは 1 か所も無く、gear の module を殻に配るのは G3 の仕事です(design.v0 の 434 行)。列 S では G3 が B7 の後に来るので、回したこと自体は筋が通ります。**鷹野さん、G3 の BRIEF に明記してください。**
2. **Lambda で前段から `x.secret` を呼ぶと、`targets.json` の `secrets` に無い名は `process.env` の素の字を読みます。** ★ が読む秘密の名を宣言する手がありません。runtime の ★ も同じ制約を持つ既存の形で、results にも書いてあります。musearch の Turnstile を Lambda に載せるときに効いてきます。
3. **前段が投げたときの応答の形が、指し先ごとに違います。** `x.secret` の `TargetError('secret_unreadable')` もここに入ります。
   - Workers は platform の例外の応答になります。
   - Lambda は 503(`TargetError`)か、500 と `lambda.failed` になります(`lambda.mjs:91`)。
   - dispatch の中の ★ の失敗は `http.mjs` の失敗の形に写るので、それとも揃っていません。

## P2(直していません)

1. results の 73 行(`MusearchHeavenEgressDo` の行)は、`durable_objects` に書くよう勧めています。しかし design.v0 の 535 行は「`durable_objects` は FW の語から外す。`Lambda` を宣言した app は exit 4(第 60 条)」です。musearch は Lambda も宣言するので、この勧めは止まります。「gear の Workers の module(G3・U-G1)」と書くのが正しいです。
2. check の fixture は「Lambda を宣言した上で `durable_objects`」という組み合わせで、上の止めが入ると DO の検査(`test/yumemi_016_b7_check.mjs:126-130`・`:189-190`)を組み直す必要があります。また、`:9` の頭の注は「after は応答の後に待たれる」と書いていますが、検査していません。`:213` の検査名は secret に触れていますが、値を見ていません。
3. `src/yumemi/gen/emit/before_ffi.mjs:40` は `export const a = 1, guardTwo = …` の 2 つめの名を拾いません。そのため正しい module でも、第 75 条が exit 4 で止めます。試した結果、scanner の返りが `['a','later']`、実際の export が `['a','guardTwo','later']` でした。
4. hook の名を、escape せずに JS の字と import の名に入れています(`src/yumemi/gen/emit/before.gleam:63-76`)。ふだんは第 75 条の名の照合が守ります。ただし、辿れない `export * from '<package>'` のせいで照合を飛ばすときは、`'` や `-` を含む名が通り、殻が構文の誤りになります。

## 走らせた検証

- `gleam build --target javascript` → exit 0
- `node build/parent/run-module.mjs` の結果
  - `yumemi_016_b7_test`:8 passed(子の check は 19 行・NG 0 を assert しています)
  - `yumemi_016_d0_test`:7 passed
  - `yumemi_016_c4b_test`:11 passed
  - `yumemi_016_c9_test`:6 passed
  - `yumemi_016_c2_test`:11 passed
  - `yumemi_016_c4a_test`:1 passed
- golden は自分で作り直しました。`git archive b52ac07` を `build/` の下で build し、基点の版であることは `before.mjs` が無いことで確かめました。真壁の `dump.mjs` で 38 fixture を基点と今の生成器の両方で生成し、`cmp.mjs` で突き合わせて **`same 1187 diff 0`** でした。
- 殻の生成物を目で確かめました。`build/b7-shell/app/gen/shell.mjs:18-21,26`、`shell.lambda.mjs:17-20,27` です。
- musearch の `api/src/worker_entry.mjs` を読み、results の 5 項めの表と突き合わせました。P2-1 の行を除けば合っています。
- 禁止の file は触れていません。`reader/server.gleam` の差は B7 の待ちの 1 行だけです。author は真壁、作業木は clean です。一時物(`build/k7-*`)は消しました。

判定:**P0 無し**

以上、贄川さんへ返します。
柏木:ゲート 2(yumemi-016-c2、`71559ac..9650fe8`)の所見です。P0 はありません。

## P0
**P0 無し。** データの形は変わっていません。入口の順(health → host の照合 → dispatch)は依頼どおりの作りです。外から見える契約(`<prefix>/_yumemi/health` の URL と本文の 4 欄、`build.mjs` の形)も design.v0 と合っています。後の便に既存の作り直しを強いる形もありません。

依頼の 6 点は次のとおりです。

1. **宣言の無い app の生成物は変わりません。** `None` のとき、次のどれも何も足しません:`build_files`(`back.gleam:1285`)、`shell_health`(`("","")`)、`targets.notes`(`[]`)。こちらは exists も呼びません。`pending_notes` から外した C2 の行は、宣言した app でしか出ない行です。fixture 29 個に `targets` を書いたものはありません。test でも、宣言無しは `build.mjs` を書かず、shell の行は 0.15.0 と同じ字です。29 個の 1 字比べは回し直していません。
2. **health から秘密・行・DB の失敗の字が本文に載る道はありません。**
   - 本文は `{target, yumemi, input, db}` だけで、`db` は `ok`・`error`・`timeout` の 3 つの字だけです。
   - `open()` が投げても `.then` の中なので `error` になります。`DATABASE_URL is missing` の字も載りません。
   - 2 秒の race は `clearTimeout` で片付けています。負けた側の query の reject も握っているので、unhandled になりません。
   - GET 以外は `new URL` の前に null を返し、他の path も null で dispatch へ流れます。driver は Neon HTTP なので、要求ごとに開いても接続は漏れません。
3. **P1-1:真壁の読みに同意します。** `target.mjs` の JSDoc「null なら始めない」に合います。`waitUntil` 無しで sweep を流しっぱなしにすると、claim の途中で切られえます。それより、始めずに cron に任せるほうが安全です。
4. **P1-4:0.15.0 の env を渡す呼び方は崩れていません。** `target/env.mjs` は元の `workers.mjs` と、名前(`workersTarget` → `envTarget`)とコメントしか違いません。`target/workers.mjs` は同じ名で再 export しています。import の木にも Workers の部品は入りません。
5. **第 58・61・62 条の当て方に、止め漏れ・止めすぎは見当たりません。**
   - Lambda の名の照合は `lambda && lambda_name(name)` で、`Lambda` を宣言した app だけに当たります。
   - 第 61 条は字の頭だけを見ます。穴の route が FW の口を奪わないことは `http.mjs` の検査 2(pageviews・live・mcp が route の照合より先)で確かめました。health は dispatch の前に答えます。
   - env の名の出どころ(key_binding・Sealed の KEK・seals・challenge の secret と provider・Origins・blobs の store)は、どれも `server.gleam` の注記で「env の名」と書かれています。
   - AWS の一覧は、今日 AWS の頁を読み直したところ、写しと字で一致しました(Reserved 21、Unreserved 11、`NODE_OPTIONS` を含む)。ただし頁は `AWS_` を頭で予約するとは書いていません。頭で止めるのは BRIEF の決めです。
   - musearch の `api/src/server.gleam` には `_yumemi` の path が無く、key_binding は `MB_KEY` です。face の `www` は入口の名なので、宣言しても通ります。
6. **`Lambda` を含む宣言:** `build.mjs` に `['workers','lambda']` を書き、shell に health を足し、`shell.lambda.mjs` と `targets.json` は書かずに C4b の exit 1 で名指します(test で確認)。

## P1(サマリに残してください)
- **P1-1 版の字の決め打ち(`back.gleam:56`):** `release = "0.16.0"` は `gleam.toml`(今は 0.15.0)と、機械では揃いを見ていません。次からの版上げで `build.mjs` と health が古い版を言いえます。`gleam.toml` と突き合わせる test が 1 本あると防げます。
- **P1-2 `input` の届く範囲:** `back_hash` は entry・entities・`server.gleam` の字だけを見ています。Service・★・面の中身だけが古いまま眠った待機の側は、同じ `input` を返します。design どおりですが、障害 F4 で見分けられるのは宣言の差だけです。C4b の `targets.json` の前に、鷹野さんの判断が要ります。
- **P1-3 health の負荷と字:** 認証無しで host の照合の前に答え、GET 1 回ごとに `SELECT 1` を 1 本流します。上限はありません。本文には yumemi の版も出ます。どちらも design が受け入れたものですが、isolate ごとに結果を短く覚えておく余地があります。2 秒で切った後の裏の query は止めていません(真壁の報告どおり)。
- **P1-4 `target/env.mjs` の中身:** Workers の binding の読み方そのままです。Lambda で生の env が `targetOf` に届くと、黙って `limit` が全部通し、outbox も無しになります。C4a・C4b では Target だけが runtime に届く形を保つか、env の道を Lambda で閉じる形にしてください。
- **P1-5 第 62 条で後に足すもの:**
  - B10 の `SystemCall` が Lambda で読む `<SYSTEM>_URL` は照合に入っていません。B10 の便で足してください。
  - AWS は名の長さを 2 字以上と定めていますが、`[A-Z][A-Z0-9_]*` は 1 字を通します。

## P2(直して commit しました)
- **`33af624`:** 第 58 条「targets が空」の案内は「Workers だけなら targets の const を消す。無ければ [Workers] と読む」でした。ところが const を消すと `build.mjs`・health・条文がまとめて消えるので、`[Workers]` と書くのと同じではありません。「Workers だけなら [server.Workers]。const を消すと 0.15.0 の生成物に戻り、build.mjs と health も消える」に替え、test の期待の字も揃えました。字だけの変更で、止まり方と生成物は変わりません。`briefs/results-yumemi-016-c2.md:50` の引用は真壁の報告なので、古い字のまま残しています。

## 走らせた検証
- `git diff --stat 71559ac..9650fe8`:22 file、+1267 / −105。README・CHANGELOG・`gleam.toml` には触れていません。
- `node test/yumemi_016_c2_check.mjs`:12 行すべて ok、NG 0(2 秒の timeout を含めて約 5 秒)。
- `node test/yumemi_target_check.mjs`:ok 33、NG 0。
- `gleam format --check`(直した 2 file):OK。`gleam build`:成功。
- build した `yumemi_016_c2_test` を node で直に呼びました(P2 の後):
  - reader の条の test 6 本はすべて ok。
  - 生成を回す test 3 本(宣言無し・`[Workers]`・`Lambda`)もすべて ok。
- build の中の runtime 8 file は src と同じ字(cmp で一致)。
- `git -C ~/yumemism_repo/yumemi status --short`:未追跡の `yumemi-fix-bench-findings.patch` が 1 つあるだけです。C1 のときと同じもので、この便のものではありません。
- 未実行:
  - root の `gleam test`(依頼どおり)
  - fixture 29 個の 1 字比べのやり直し
  - test の残り 2 本(`clause_58_through_the_generator_test`・`health_and_shell_test`)
  - musearch での宣言
  - 実際の workerd

判定:**P0 無し**

以上、贄川さんへ返します。
柏木:ゲート 2(yumemi-016-b12b、`1f3d9d1..a525e7b`、真壁 Opus r1)の所見です。判定は **P0 無し** です。

`git diff` と実ファイルから見ました。test と probe を回し、生成の 3 文は本物の Postgres でも流しています。作業木には何も書いていません(`git status` は空、HEAD は `a525e7b` のまま)。

## P0

**P0 無し。**

いちばん気にしていた「鍵の替えの途中で落ちても、全部の DEK が `previous` か `kek` で開くか」は成り立っています。

- **書き:** 1 行の書きは CAS の UPDATE 1 文です。条件は持ち主・古い dek・古い key_id で、これを `previous` の key_id から `kek` の包みへ変えます(`seal.mjs:220`)。包む中身は `previous` で開いた生の DEK で、AAD は `wrapAad(seal.name, owner)` です。書きの道(`dekFor`)と同じ字になります。
- **probe(d):** 9 行で CAS を 1 文書くたびに全部の値を開き直しました。最小は 9 / 9 です。
- **途中で落ちたとき:** 頁の transaction の途中で落ちる偽の DB でも、全部開きました(test の `crash`)。
- **二重の包み:** 起きません。開いてから包むので、包みの上に包みは重なりません。同時に 2 本走っても、後の CAS は 0 行になります(test の `crash` で 30 行を合わせて 30 回)。Postgres の READ COMMITTED では、待たされた UPDATE は新しい版の行で WHERE を見直すので、本物でも同じです。
- **頁の飛ばし方:** 頁は `OFFSET failed` で進みます。開けなかった行は、読んだ順に残りの集合の先頭に並ぶので、この飛ばし方は合っています。probe(a) では、開けない 5 行を 3 頁にまたがって散らしました。結果は `rewrapped 15, failed 5`で、`kek` だけで開くのが 15 / 15 です。
  - 同時に書かれて順がずれると、その起床で拾いこぼす行が出ます。ただし次の起床が拾うので、進み具合だけの話です。

## P1(直しは求めません。サマリに残してください)

1. **開けない行が並びの先頭に 1,000 行以上あると、どの起床も 1 行も包み直さない。** 起床ごとに頭から読み直し、1 回の上限(100 行 × 10 頁)を開けない行で使い切るためです(`seal.mjs:211`)。
   - probe(b)では、開けない 6 行を先頭に置き、上限を 2 × 3 にして 3 回起こしました。3 回とも `{"rewrapped":0,"failed":6,"remaining":12}` でした。
   - 壊れるデータはありません。`previous` で全部開きますし、log の `failed` で止まりが見えます。ただ `remaining` が 0 にならないので、`previous` を外せないまま止まります。
   - あわせて、頁の文は `key_id` に索引が無く、`OFFSET` で頭から舐め直します。行の多い表で重くなる点は results の「確かめていないこと」と同じです。
2. **★ の `x.lookup(label, value)` が label を検査しない。しかも引数の順が `secret.lookup(value, label)` と逆。** `runtime.mjs:539`
   - probe では、`x.lookup("+819012345678", "customer.phone")`(逆順)・`"Customer.Phone"`・`"a\nb"`・`""` が、どれも投げずに値を返しました。Gleam の `lookup` は同じ label で `Invalid lookup label` を投げます。
   - 逆に渡すと、読みの穴と合わない値が黙って DB に入ります。作り直すには平文が要ります。
   - `runtime.mjs:119` の注記「label は改行を含まない」も、★ の道では保証されていません。`secret_ffi.mjs` の `LABEL` を `x.lookup` にも掛ければ済みます。

## P2(書くだけ、直していません)

- **列 S の C8(`impl/016-c8` の `50c31a8`)と 2 file で当たる。** `git merge-tree` で次の 2 つが CONFLICT になることを確かめました。どちらも pending の行を消す側同士です。
  - `src/yumemi/gen/reader/server.gleam`(`pending_notes`)
  - `test/yumemi_016_d0_test.gleam`(notes の数と注記)
  - results が当たりうると書いた `back.gleam`・`cron.mjs` は当たりません。後から merge する側で、pending の表を空にし、d0 の数を直す必要があります。
  - B11c(`7ffb97b`)とは当たりません。

## 確かめて問題が無かったもの

- **本物の Postgres 18**(scratchpad に使い捨ての cluster を立てた):生成の page・swap・count を、型の無い穴のまま PREPARE しました。
  - 推された型:page は `{text,bigint,bigint}`。swap は uuid の列で `{uuid,text,…}`、text の列で `{text,…}`。count は `{text,text}`
  - uuid の列の `::text` は小文字で返ります(大文字で入れた行も)。B12a の `canonicalKey` の字と合います
  - CAS は合えば 1 行、古い dek が違えば 0 行です
  - count は `$2` が NULL でも動きます(remaining 2・unknown 2)
- **開けない行:** 飛ばして key_id を残し、`failed` に数えます。どちらの key_id とも違う行は `unknown` に数えるだけで、触りません。
- **log:** `cron.rekey` の 1 行は名・時刻・4 つの数だけです(test の `cron` が `sha256:`・40 字以上の hex・平文の無いことを見ています)。
  - `seal.mjs` の例外は code だけです。生の DEK は `finally` で 0 で埋めます。
  - Lambda の `secret` は、無い秘密を null で返します(`lambda.mjs:284`)。そのため `previous` を外した後の起床は、count だけを読みます。
- **`lookup` の鍵と label:** 鍵は `SECRET_HMAC` で、像は `"yumemi.lookup\n"+label+"\n"+value` です。
  - claim の像(`claimLabel + value`)とは、app の `claimLabel` が `yumemi.` で始まる字や空の字でない限り重なりません。
  - `hmac` の要求は `labelOf` が null を返すので、前と同じ道を通ります。
- **宣言しない app:** 基点 `1f3d9d1` の生成器を scratchpad で build し、今の生成器と `gen/fixtures/` の全部を突き合わせました。file の字と notes で `same 1296 diff 0` です。
  - 生成器の差は `seals.rekeyed(app)` で囲われています。
  - runtime の差は、`hmac` の道が同じことと、`x.lookup` が足されたことだけです。
- **条:** 第 88 条は C8・B11c と重なりません(B11c は第 86 条)。第 89 条は使っていません。

## 走らせた検証

`gleam build --target javascript` の後、`node build/parent/run-module.mjs <module>` で回しました。

| module | 結果 |
|---|---|
| `yumemi_016_b12b_test` | 10 passed, 0 failures |
| `yumemi_016_d0_test` | 7 passed, 0 failures |
| `yumemi_016_b12a_test` | 15 passed, 0 failures |
| `yumemi_016_b14_test` | 6 passed, 0 failures |
| `yumemi_016_b5_test` | 6 passed, 0 failures |
| `yumemi_016_c5_test` | 5 passed, 0 failures |
| `yumemi_idem_test` | 6 passed, 0 failures |
| `yumemi_016_c4b_test` | 11 passed, 0 failures |
| `yumemi_gen_test` | 224 passed, 0 failures |

`yumemi_016_c1_test` は module が在りませんでした。僕の名の取り違えで、失敗ではありません。

probe と scratchpad の file は次のとおりです(作業木の外)。
- `/tmp/claude-1000/-home-yumemism-yumemism-repo-yumemi-016-b12b/9f5f90ee-e7d0-408c-9d5e-0eff92c257c8/scratchpad/golden.mjs`:生成物の突き合わせ
- `/tmp/claude-1000/-home-yumemism-yumemism-repo-yumemi-016-b12b/9f5f90ee-e7d0-408c-9d5e-0eff92c257c8/scratchpad/rekey.sql`:Postgres の 3 文
- `/tmp/claude-1000/-home-yumemism-yumemism-repo-yumemi-016-b12b/9f5f90ee-e7d0-408c-9d5e-0eff92c257c8/scratchpad/probe_rekey.mjs`:probe(a)〜(d)
- `/tmp/claude-1000/-home-yumemism-yumemism-repo-yumemi-016-b12b/9f5f90ee-e7d0-408c-9d5e-0eff92c257c8/scratchpad/probe_lookup.mjs`:`x.lookup` の label

**回していないもの:**
- Neon の HTTP の `transaction` の実機。返りの形は driver の `sql.transaction` から読んで、行の並びと見ました
- workerd・Lambda の実機
- root の `gleam test` の全体

**判定:P0 無し。** P1 を 2 件、サマリに残してください。以上、贄川さんへ返します。
柏木:ゲート 2(yumemi-016-b12a、`b52ac07..41f657d`、真壁 Opus r1)を返します。判定は **P0 あり(1 件)** です。

`git diff` と実ファイルから見て、test と probe を回しました。作業木には何も書いていません(`git status` は空、HEAD は `41f657d` のまま)。

## P0(1 件)

**P0-1 持ち主の鍵を、保存した値ではなく入力の字のまま AAD と DEK の引きに使っている。大文字の uuid が 1 回来ると、開けない暗号文と壊れた DEK の行が残る**

- **どこ:**
  - 書きでは `src/yumemi/server/runtime.mjs:502` の `const owner=ownerProp===null?id:c.encode(input[ownerProp])` が、入力の字をそのまま `sealForOwner`(`seal.mjs:119`)に渡す。その字が `valueAad`・`wrapAad`・`framework/seal_<name>_get/put` の穴になる。
  - 型 `Uuid` の検査(`src/yumemi/spec.gleam:22-26`)は大文字を通し、小文字に揃えない。
  - 一方で値の行は `$2::uuid` で揃えて入る(`gen/fixtures/seals/src/gen/sql.mjs:42`)。読みの decoder は `sealedOwner(r.body,'chat','message',r.chat_id,r.id)`(`gen/fixtures/seals/src/gen/codec.mjs:49`)で、DB が返す小文字の字で AAD を組む。
- **回した probe**(scratchpad の `probe_case.mjs`・`probe_poison.mjs`。中身は今の runtime と seal.mjs、DB は偽):
  - yumemi の DDL(text の列)のとき:大文字の chat_id で書くと書きは通る。DEK の行は大文字の字で別にでき、読みは `sealed_open 503` になる。
  - musearch の `framework.chat_key`(uuid の列)のとき:その Chat で最初の封じが大文字だと、DEK は `chat_key\n<大文字>` の AAD で包まれ、小文字の鍵の行に入る。その後は小文字の書きも読みもずっと `sealed_open 503` になる(`1st (upper): write ok, read sealed_open 503` / `2nd (lower): write sealed_open 503` / `3rd (lower): write sealed_open 503`)。
  - `openOut` は値 1 つで開けないと全体を投げる(`seal.mjs:149,167`)。そのため悪い行が 1 つあるだけで、その Chat を返す読みは両方の当事者とも 503 になる。
- **なぜ不可逆か:**
  - 書かれた暗号文と包みの AAD は、行からは組み直せない。後の便で正規化を足しても、それまでに入った行と DEK は戻らない。
  - 起点は普通の client の入力で、競りは要らない(MCP の tool の引数も同じ道)。
  - B12a が作る中心(AAD の組み方と `framework.<seal>_key` の key)の形の誤りで、musearch の今の表(U-B12a の受け先)にも当たる。
- **直し方の案:** AAD と DEK の引きに使う owner・row を、DB が返す正規の字に揃える。たとえば key の型が `Uuid` なら小文字にする(生成器が型を知っているので、穴の token に印を足す)。test に「大文字の uuid の入力で書き、小文字の行の字で開ける」を足す。今の小文字の暗号文(fixture と musearch)の AAD はそのまま開くので、互換は崩れない。

## P1(直しは求めない。贄川さんか鷹野さんのサマリに残してください)

1. **門を通らずに作った句でも開く。** 数える口の器の `resolve`(`http.mjs:1132`)、cron、outbox は、Service の allow を見ずに句を作って `invoke` し、読みの Service なら開く。
   - cron と outbox は返りを外へ出さないので害は無い。
   - `resolve` は返りの `rollup_by` の欄を `String(..)` で `framework` の pageview の dims に書く(`http.mjs:1136`)。`rollup_by` の型を止める条は無いので、封じた欄を次元に名指しすると平文が集計の表に残る。生成器で `Sealed(String, OwnerKey)` を `rollup_by` から外すか、作った句では開かない形がよい。
2. **開けない値が 1 つあると、読み全体が 503 になる。** previous を外した後の `key_id_mismatch` の DEK でも同じことが起きる。値ごとに null と log の 1 行にするかは設計の判断。
3. **開く段が値ごとに DEK の SELECT と KEK の読み・import をする**(N+1)。100 通の Chat なら 100 往復になる。`openOut` の中で持ち主ごとに覚えれば済む。
4. **DDL:持ち主の表への外部 key が無い(真壁が既に鷹野さんへ上げている点)。** DEK の行を書きの transaction の外で先に作るので、在りもしない持ち主の DEK の行が残る(書ける人なら数を増やせる)。持ち主を消しても DEK は消えない(暗号の上の消去ができない)。後で FK を張るなら、text から uuid への ALTER が要る。当てる前に裁定してほしい。
5. **update の verb が `Sealed(String, OwnerKey)` の欄にも出る**(`update_message_body`、`['a',1,null]` と `decode($2,'hex')`)が、動かない。`for_owner` を渡すと hex にならずに落ち、閉じた値を渡すと NULL になる。`for_staff` の今と同じ形なので新しい欠陥ではないが、第 77 条で止めるか生成しないのがよい。

## P2(書くだけ、直していません)

- **release/0.16.0(B7 が merge 済み)と 3 file で当たる。** `git merge-tree` で `src/yumemi/gen.gleam`・`src/yumemi/gen/reader/server.gleam`・`test/yumemi_016_d0_test.gleam` の CONFLICT を確かめた。d0 の行数は「14 → 5」ではなく、B7 と合わせた数に直す必要がある。

## 確かめて問題が無かったもの

- **開く道:**
  - http は検査 9 の `judge` が `matched` を `s.clauses` に置き、無ければ 403。
  - MCP は `mcpCall` が `subject → decode → judge` を通る。
  - 媒体の読みも judge の後。
  - live は `invoke` を呼ばない。
  - ★ は `db_error` に `invoke` を渡すだけで、app のコード。
  - 書きの Service・句が無い・`Fail`・`Accepted` では開かない。
  - API の応答は `no-store` で、読みは冪等の記録に入らない。
  - 値の平文と暗号文は WeakMap にあり、isolate をまたぐ cache は無い。
  - Gleam に開く関数は無い。
- **KEK:**
  - `seal.mjs` は `t.secret` しか呼ばない。書きは `x.secret`、開きは `targetOf(state.target??state.env)` が Target をそのまま返す。
  - Lambda の殻の `secrets` に `KEK_A`・`KEK_A_PREV` がある。
  - previous は key_id が違うときだけ読む。
- **musearch との互換:**
  - `chat_do.mjs` の `keyAad`・`bodyAad`・key_id(`sha256:` と生の KEK の hex)・生の 32 byte の DEK・bytea の中身(生の包み)が、字で一致する。
  - 固定の暗号文 `test/fixtures/seal_b12a.json` を、yumemi の seal.mjs を使わない別の実装で musearch の AAD のまま開いた(`keyIdMatches:true, dekBytes:32, plainMatches:true`)。
- **宣言しない app:**
  - 生成器の変更は全部 `seals.declared` / `seals.used` / `owner_type` で囲われている。
  - `build/golden_sweep.txt` は `total 1155 differ 0`(`verb_features` を含む)。
  - runtime も `spec.seals` が無ければ前と同じ。
- **条:** 第 76・77 条は他と重ならない(B7 は 74・75)。

## 走らせた検証

`gleam build --target javascript` の後、`node build/parent/run-module.mjs <module>`:

- `yumemi_016_b12a_test`:13 passed, 0 failures
- `yumemi_016_d0_test`:7 passed, 0 failures
- `yumemi_gen_test` 224・`yumemi_016_c2_test` 11・`yumemi_016_r0_test` 4・`yumemi_016_b2b_test` 18・`yumemi_idem_test` 6・`yumemi_016_c4a_test` 1・`yumemi_016_c9_test` 6:いずれも 0 failures
- `yumemi_016_b11a_test`:13 passed, 1 failure(`regenerated_fixture_matches_test`、`gen/fixtures/blobs` の `sql.mjs`)。この diff は blobs の fixture を触っていない。基点でも落ちるという真壁の話と矛盾しないが、基点での再現はしていない。
- probe(scratchpad、作業木の外):`probe_case.mjs`・`probe_poison.mjs`(P0-1)、`verify_fixture.mjs`(固定の暗号文)、`gen_one.mjs`(verb_features の update の verb の形)
- 回していないもの:本物の Postgres・workerd・Lambda、root の `gleam test` の全体

**判定:P0 あり(1 件)。**贄川さん、P0-1 を真壁に戻してください。以上、贄川さんへ返します。
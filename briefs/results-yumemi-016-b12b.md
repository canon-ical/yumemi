# results yumemi-016-b12b ── 鍵の替え `Rekey` と照合の値 `lookup`

便: yumemi-016-b12b(branch `impl/016-b12b`、基点 `release/0.16.0` の `1f3d9d1`)。真壁(Opus)。

## どこまで ── 各項の充足

1. **cron の `Rekey(seal:)`** ── 済。
   - 生成:`cron_runtime.mjs` に仕事 `rekey<Seal>` が出る。中身は framework の `cron.rekey` に、封じの名・KEK の名と、生成の runtime の `run`・`statement` を渡すだけ。Service は呼ばない
   - 殻:Workers と Lambda の殻は、他の仕事と同じ呼び方で式の分岐に入れる
   - 本体:`seal.mjs` の `rekeySeal`。`previous` の key_id の DEK を持ち主の順に頁で読み、`previous` で開いて `kek` で包み直す。書きは行ごとの CAS(持ち主・古い dek・古い key_id が条件)で、1 頁を 1 つの transaction に入れる
   - 1 回の起床で見るのは最大 100 行 × 10 頁。開けない行は `failed` に数え、OFFSET でその数だけ飛ばす
   - **どの時点でも、各行は古い包み(`previous` で開く)か新しい包み(`kek` で開く)のどちらか。**済んだ行は key_id が替わって候補から抜けるので、次の起床は残りだけを拾う。済んだ後の起床は、空の頁を 1 回読んで数えるだけで、何も書かない
   - 終わりに log を 1 行出す:`{"yumemi":"cron.rekey",seal,at,rewrapped,failed,remaining,unknown}`。数だけで、key_id・包み・平文は載せない。`remaining` が 0 になったら `previous` の秘密を外してよい
   - KEK は Target の `secret` で読む
2. **`secret.lookup(value, label)`** ── 済。
   - 値:`HMAC-SHA256(SECRET_HMAC, "yumemi.lookup\n" + label + "\n" + value)` の hex 64 字。鍵は契約の秘密で、指し先の `secret` で読む
   - 読みの Args の `Secret` の欄に置くと、runtime が穴へ像を渡す。★ の verb は `x.lookup(label, value)` で同じ値を作る
   - label の形は `[a-z][a-z0-9_]*` を `.` で繋いだ字。合わなければ `lookup` が投げる。label が改行を含まないので、`secret.hmac` の像(`claimLabel + value`)とは字が重ならない。`secret.hmac` の像は前と同じ
3. **条** ── 第 88 条を 1 つ使った。第 89 条は使っていない(label は値なので生成器では見ない。runtime の検査で足りると見た)
4. **test** ── 全部入れた(下の「走らせた test」)
5. **musearch の写し** ── 下の「musearch の働きがこの宣言で書けるか」

## 使った条の番号

- **第 88 条 鍵の替えの宣言(exit 4)**。止めるのは次の 2 つ
  - `Rekey` の `seal` が `seals` の `name` に無い
  - その封じが `previous` を持たない(`previous: None`。包み直す前の鍵が無い)
- 文面は `server.gleam: [第 88 条 鍵の替えの宣言] Rekey(seal: "<name>") の …`。`emit/seals.gleam` の `notes` に足した。`gen.gleam` は触っていない

## 足した・触った file

- `src/yumemi/server/seal.mjs`:`rekeySeal`・`rekeyPageRows`・`rekeyPages`
- `src/yumemi/server/cron.mjs`(列 S):`rekey`(Target を組み、log を 1 行出す)
- `src/yumemi/server/runtime.mjs`(列 R)
  - `lookupHmac` を足した
  - 読みの穴 `secret` が label を見るようにした
  - ctx に `x.lookup` を足した
- `src/yumemi/secret.gleam`・`secret_ffi.mjs`:`lookup` と `labelOf`
- `src/yumemi/gen/emit/seals.gleam`
  - `rekeyed`・`seal_js` を足した。`queries` は `Rekey` を宣言した封じにだけ、3 文 `framework/seal_<name>_rekey_{page,swap,count}` を足す
  - 第 88 条を足した
  - spec の `seals` の字を `seal_literal` に寄せた(出る字は同じ)
- `src/yumemi/gen/emit/back.gleam`:cron の所だけ。仕事 `RekeyJob` の関数と、`Rekey` のある app だけ `statement` を import する行
- `src/yumemi/gen/reader/server.gleam`:`pending_notes` の B12b の行を消し、`unknown_jobs` の注記を直した
- `server.gleam`・`model.gleam` は触っていない
- 列 S の `worker.mjs`・`target/*.mjs`、列 H の `http.mjs`・`live.mjs` は触っていない
- test
  - 新:`test/yumemi_016_b12b_test.gleam`・`yumemi_016_b12b_check.mjs`・`yumemi_016_b12b_test_ffi.mjs`
  - 変更:`test/yumemi_016_d0_test.gleam`。B12b の待ちの行が消えた分で、notes は 2 → 1、Rekey の単独の宣言は止まらない
- commit した fixture は変えていない。`Rekey` の生成は test の中で `gen/fixtures/seals` の写しに足して見た

## 生成物の差の一覧

- **宣言しない app:差 0**
  - 基点 `1f3d9d1` の生成器(`git archive` を scratchpad で build)と今の生成器で、`gen/fixtures/` の全部を `generate` して突き合わせた
  - 対象は file の字と notes。`seals`(Rekey なし)も含む
  - 結果は `same 1296 diff 0`(`build/b12b-golden-diff.txt`)。手順は b14 の `dump.mjs`・`cmp.mjs`
- `Rekey(seal: "chat")` を足した app(seals の写し)にだけ出るもの
  - `src/gen/sql.mjs`:次の 3 文
    - `framework/seal_chat_rekey_page`:`SELECT chat_id::text AS owner, encode(dek,'hex') AS dek, key_id FROM framework.chat_key WHERE key_id=$1 ORDER BY chat_id LIMIT $2 OFFSET $3;`
    - `framework/seal_chat_rekey_swap`:`UPDATE … SET dek=decode($2,'hex'), key_id=$3 WHERE chat_id=$1 AND dek=decode($4,'hex') AND key_id=$5 RETURNING chat_id;`
    - `framework/seal_chat_rekey_count`
    - 持ち主の穴に型を付けないので、musearch の uuid の列にも、yumemi の DDL の text の列にも合う
  - `src/gen/cron_runtime.mjs`:`import { run, invoke, statement } from './runtime.mjs';` と、次の関数

    ```js
    export async function rekeyChat(db,env,at=new Date().toISOString(),invokeImpl=invoke,schedule=null) {
     return cron.rekey({seal:{name:'chat',kek:'KEK_A',previous:'KEK_A_PREV'},db,env,at,run,statement});
    }
    ```

  - `src/gen/shell.mjs`:`rekeyChat(db,t,at,undefined,controller.cron)`。指し先を宣言しない app では `rekeyChat(db,t)`
  - `src/gen/shell.lambda.mjs`:`rekeyChat(db,t,at,undefined,cron)`
  - `targets.json`:変わらない。KEK と previous の秘密は B12a から既に出ている

## 走らせた test

`npm ci` → `gleam build --target javascript` の後、`node build/parent/run-module.mjs <module>` で回した。

- `yumemi_016_b12b_test`(足した):10 passed, 0 failures(`build/test_b12b.txt`)
  - 生成は 4 件
    - Rekey の SQL・仕事・殻 2 つ
    - 指し先を宣言しない殻
    - Rekey の無い app に何も足さない
    - 第 88 条の 2 つ
  - 子の node は 6 群 39 件 ok・NG 0。各群で見たこと
    - `rekey`:前後で全部開く。頁と起床の上限。途中では previous を外すと済んだ行だけが開く。2 回目の起床が何も書かない。previous が無い・kek と同じ値なら書かない。開けない行は飛ばして後ろを包み直す。どちらの key_id とも違う行は数えるだけ。kek が無ければ 503
    - `crash`:頁の途中で落ちた起床の後も全部開き、次の起床が残りを拾い、previous を外しても全部開く。同時の 2 本は 1 行を 1 回だけ包み直す
    - `cron`:`cron.rekey` の返りと、log の 1 行が数だけであること
    - `lambda`:Secrets Manager の偽で包み直し、Workers が今の鍵だけで開く。両方の殻で同じ key_id になる
    - `lookup`:label で値が変わり、同じ入力で同じ。式どおりの hex になる。`secret.hmac` の像は前のまま。Workers の字と binding と Lambda で同じ。label の形。JSON に出ない。`SECRET_HMAC` が無ければ止まる
    - `star`:★ の `x.lookup` が読みの穴と同じ値になる
  - test が落ちうることも確かめた。build 済みの `seal.mjs` を 2 通り壊して回した(scratchpad で戻した)
    - OFFSET を 0 にした:`rekey` が NG
    - CAS の古い dek を null にした:`crash` が NG 4 件
- 触った所に掛かる既存の module は、どれも 0 failures
  - `yumemi_016_d0_test` 7・`yumemi_016_b12a_test` 15・`yumemi_016_b14_test` 6・`yumemi_016_b5_test` 6
  - `yumemi_016_c5_test` 5・`yumemi_016_c4b_test` 11・`yumemi_016_c4a_test` 1・`yumemi_gen_test` 224
  - `yumemi_idem_test` 6・`yumemi_016_c10_test` 6・`yumemi_mcp_test` 4・`yumemi_016_r0_test` 4
  - `yumemi_016_c2_test` 11・`yumemi_016_b2b_test` 18・`yumemi_016_c9_test` 6・`yumemi_016_b11a_test` 14
  - `yumemi_gen_test` は、`npm ci` の前は esbuild が無くて 2 failures だった。`npm ci` の後に 224 passed

## musearch の働きがこの宣言で書けるか

`chat_rekey_hooks.mjs`

- `REWRAP_OBJECT`・`rewrapObject`(CHAT DO に包み直しを頼む):要らなくなる。KEK は契約の `secret` で読むので、DO を通さない(U-B12a で Chat の封じを `seals` に替えた後)
- `rekeyChats`(古い版の行を `limit` 行まで包み直す)の本体:書ける。`Rekey(seal: "chat")` の 1 行で、AAD `chat_key\n<chat_id>`・key_id `sha256:`・CAS の条件(chat_id・古い dek・古い key_id)が同じ。違いは 3 つ
  - 起床の上限が Args の `batch` でなく framework の 1,000 行
  - 返りの 4 つの数は log の 1 行
  - 頁は uuid の cursor でなく OFFSET
- `candidatesSql`・`swapSql`・`countSql`:書ける。生成の `framework/seal_chat_rekey_{page,swap,count}` になる
- 頁ごとの `key_id_changed` の止め:要らない。起床の頭で今の鍵を 1 回読み、その鍵の版で全頁を書く
- **手で起こす `chat_rekey_now`(Staff の Route):書けない。**`Rekey` は cron の仕事だけで、Service でも口でもない。要るなら別の便(鷹野さんの判断)

`muse_key.mjs`

- `loadKek`・`kek`・`previousKek`・`kekFor`(KEK_P の読みと選び):書ける。`Seal(name: "muse", kek: "KEK_P", previous: Some("KEK_P_PREV"), dek: PerOwner(entity: "muse"))` にすると契約の `secret` で読む
- `museKey`・`museKeyIfExists`(嬢ごとの DEK の作りと引き):DEK の表と包みは書ける。AAD は `muse_key\n<muse_id>`、表は `framework.muse_key(muse_id)`、key_id の形は B12a の `wrapAad`・`<owner>_id` と字で一致する。ただし 2 つ違う
  - 持ち主の行が無いときの 404 `muse_not_found`(FK の 23503)は yumemi に無い。B12a の DDL は FK を張らない
  - 作るのは書きの verb の時だけ(`owner_sealed`)
- **`handle.seal`・`handle.open`(値の封じと開き):そのままでは書けない。**musearch は DEK から HKDF(salt は muse_id、info は `muse_key.seal`)で導いた鍵で封じ、AAD は `muse_seal\n<muse>\n<用途>\n<行>`。yumemi は生の DEK で封じ、AAD は `<Entity>\n<持ち主>\n<行>`。今の暗号文を読むには作り直しが要る。用途ごとの分けは Entity の分けで代わる(customer と reservation は別の Entity)
- **`handle.match`(照合の値):形は `secret.lookup(phone, "customer.phone")` で書けるが、性質が違う。**musearch は嬢ごとの鍵で導くので、嬢が違えば同じ番号でも値が違う。`lookup` の鍵はアプリに 1 本の `SECRET_HMAC` なので、同じ番号は名義をまたいで同じ値になる。label に muse_id は入れられない(label は `-` を含めない)。DB の列の値も作り直しになる。嬢ごとに分けるかは鷹野さんの判断
- 照合の値を書きの verb に置く所(`createManualCustomer`・`sealReservationPhone` の第 9 引数):生成の verb は `Secret` の欄を持たないので、★ の verb で `x.lookup("customer.phone", phone)` を使って書く
- `museKeyIds`・`rewrapMuseKeys`・`rekeyMuseKeys`(KEK_P の包み直し):書ける。上の `Seal(name: "muse", …)` に `Rekey(seal: "muse")` を足すと、今の `framework.muse_key` の DEK をそのまま包み直す。AAD と key_id が一致する。値を ★ が封じたままでも、封じの宣言に `Sealed(String, OwnerKey)` の欄は要らない(第 77 条は欄にだけ掛かる)
- `normalizePhone`・`normalizedPhoneOrEmpty`:musearch に残す(指示どおり)

## README に足す文の案

> **Key rotation and lookup values (0.16.0).** To rotate a seal's KEK, put the new key in `kek`, keep the old one in `previous`, and add
> `server.Rekey(seal: "<name>")` to a `cron` schedule. Each wake re-wraps up to 1,000 DEKs from `previous` to `kek` with a per-row compare-and-swap. Every DEK opens with one of the two keys at every point, even if a wake fails half way, and the next wake continues.
> Each wake logs `{"yumemi":"cron.rekey",…,"remaining":n}`. Once `remaining` is 0, remove the `previous` secret.
> A `Rekey` whose seal is not declared, or has no `previous`, stops generation (article 88).
> `secret.lookup(value, label)` makes a lookup value: an HMAC-SHA256 under the target's `SECRET_HMAC`, separated by `label` (dotted lowercase words, e.g. `customer.phone`).
> Put it in a read's `Secret` argument to match stored values without storing the plaintext. Hand-written verbs get the same value from `x.lookup(label, value)`.

## DDL

無し。鍵の替えは B12a の `framework.<name>_key` を読み書きするだけで、表・列・索引を足していない。

## 決めたこと(設計判断に近いので書いておく)

- **起床 1 回の上限は framework の定数**(100 行 × 10 頁)。`Rekey` に上限の欄が無いため
  - Workers の 1 起動の subrequest の天井に掛からないよう、頁ごとに読み 1・書きの transaction 1 にした
  - musearch は Args の `batch` で変えられた。宣言で変えたいなら `Rekey` に欄が要る(`server.gleam` の型の変更)
- **開けない行は飛ばして残す**。musearch の `broken` と同じ扱い。数は `failed` に出る。止めると後ろの行が永久に包み直されない
- **kek が無い・DB の失敗は投げる**。scheduled の失敗として見える。書いた頁は残る
- **lookup の鍵は `SECRET_HMAC`**。新しい秘密の名を足さなかった(「鍵は契約の `secret`」)。label の分けは、label を改行で囲んだ字を前に付けてする
- **lookup の label の検査は runtime だけ**。`lookup` を呼んだ所で投げる。Gleam の logic の中では 500 になる

## 確かめていないこと

- 本物の Postgres(SQL は偽の DB と字の上でしか見ていない)。見ていないのは次の 4 つ
  - 型の無い穴 `$1` が uuid の列(musearch)と text の列(yumemi の DDL)の両方に合うこと
  - `LIMIT $2 OFFSET $3` の型の推し
  - `decode($4,'hex')` との bytea の比べ
  - Neon の `transaction` の返りが文ごとの行の並びであること(driver の形から推した)
- 頁の読みは `key_id` に索引が無いので表を舐める。行の多い表での重さは測っていない
- workerd・Lambda の実機。Lambda は `lambda()` の殻と Secrets Manager の偽の fetch まで。生成した `cron_runtime.mjs` の `rekeyChat` を殻から通して回してはいない(生成の字は gleam の test、`cron.rekey` は子の node で別々に見た)
- root の `gleam test` の全体(検収の形どおり流していない)
- C8(列 S)・B11c(列 H)との merge。`back.gleam` の cron の所と `cron.mjs` は C8 も触りうる

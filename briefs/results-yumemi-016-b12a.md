# results yumemi-016-b12a ── `Sealed` の持ち主ごとの鍵・AAD・開く口

便: yumemi-016-b12a(branch `impl/016-b12a`、基点 `release/0.16.0` の `b52ac07`)。真壁(Opus)。

## どこまで ── 各項の充足

1. **`pub const seals: List(server.Seal)` を読む** ── 済。reader の待ちの行(exit 1「B12a で入る」)を外した。欄は
   `Sealed(String, OwnerKey)`(`yumemi/sealed` に `OwnerKey` と `for_owner(value)` を足した)。どの封じに当たるかは Entity から決める:
   Entity が `PerOwner(entity:)` の持ち主そのものなら行の鍵が持ち主、そうでなければ Option でも List でもない `Held` / `Has` の関係の先が
   持ち主。AAD は runtime が組む ── 値は `<Entity の module>\n<持ち主の鍵>\n<行の鍵>`、DEK の包みは `<seal>_key\n<持ち主の鍵>`
2. **開く口は allow が通ったときだけ** ── 済。読みの欄の値は `SealedValue`(暗号文と AAD の材料を WeakMap に閉じ込め、外から見える欄は
   `value` 1 つで開くまで null)。開くのは runtime の `invoke` だけで、条件は「Service の effect が Read・allow の句(`state.clauses`)が
   1 つ以上・業務の失敗でも受け付けでもない」。書きの Service・句の無い呼び・★ の読みで得た値は閉じたまま、応答の欄は null
   (framework の `codec.encode` が `{value}` 1 欄の object を中の値に写す規則にそのまま乗る)。Gleam に開く関数は出していない
3. **KEK は契約の `secret(kek)`** ── 済。`seal.mjs` は Target の `secret` だけを呼ぶ(書きの段は `x.secret`、開きの段は `invoke` の
   Target)。包むのは常に `kek`、開くのは包みの key_id で `kek` か `previous`(`previous` は key_id が `kek` と違うときだけ読む)
4. **暗号文の形は今のまま** ── 済。版 1 byte(1)・nonce 12・暗号文と tag 16、列は bytea(穴は hex、`decode($n,'hex')`)。
   `sealed_ffi.mjs` の封じの行は変えていない(`forOwner`・`inputOf` の 2 行を足しただけ)。固定の暗号文の test は
   `test/fixtures/seal_b12a.json` ── musearch `chat_do.mjs` の `keyAad`・`bodyAad` と同じ AAD で、yumemi の `seal.mjs` を使わない別の実装で
   1 回だけ作った(`seal: "chat"`・Entity `message` なら DEK の表 `framework.chat_key(chat_id, dek, key_id)` と AAD が chat_do と字で一致する)
5. **条** ── 第 76 条(封じの宣言)・第 77 条(持ち主ごとの欄)。下に本文
6. **test** ── 全部入れた(下の「走らせた test」)

## 使った条の番号

- 第 76 条 封じの宣言(exit 4):`name` が `[a-z_][a-z0-9_]*` でない・2 つ以上、`kek` が空、`previous` が `kek` と同じ、`PerOwner` の
  `entity` が Entity に無い・`InObject`・key が 1 つでない。env の名の形と重なりは第 62 条(targets の env の表は D0 で既に kek・previous を出す)
- 第 77 条 持ち主ごとの欄(exit 4):`Sealed(String, OwnerKey)` の欄の Entity が、持ち主でもなく持ち主への関係も持たない・2 つ以上の
  `seals` に当たる・その欄を 2 つ以上持つ(AAD は欄の名を持たない ── 同じ行の欄の取り違えを AAD で止められないので 1 つに限った)・
  key が 1 つでない・`InObject`、欄が `Option` か `List`、`seals` を宣言していない

## 足した・触った file

- 新:`src/yumemi/server/seal.mjs`(runtime の封じ・開き・DEK の行)、`src/yumemi/gen/emit/seals.gleam`(DDL・SQL・spec・verb の穴・
  decoder の式・第 76・77 条)
- `src/yumemi/sealed.gleam`(`OwnerKey`・`for_owner`)、`src/yumemi/sealed_ffi.mjs`(`forOwner`・`inputOf`)
- 列 R:`server/runtime.mjs`(verb の穴 `owner_sealed` ── 行の鍵が決まってから封じる・`invoke` の開く段)、`emit/runtime.gleam`
  (`const seals` と spec の `,seals`)、`emit/verb.gleam`(穴と、`kek_bindings` に持ち主ごとの欄を混ぜない)、`emit/codec.gleam`(decoder)
- `reader.gleam`:持ち主ごとの欄に `<prop>_key_id` の列を足さない(key_id は DEK の行が持つ)。`reader/server.gleam`:B12a の待ちの行を外す
- `gen.gleam`:第 76・77 条の notes と DDL の file を足す
- **列 S の `back.gleam` を 1 か所**:SQL の既定の束に `seals.queries(app)` を 1 行(と import)。shell の部分は触っていない
- `test/yumemi_016_d0_test.gleam`:B12a の待ちの行が消えた分(14 → 5、`seals` 単独は止まらない)。**B7 が同じ 2 か所(`before` の行の隣)を
  触るはずで、merge で当たる**
- fixture `gen/fixtures/seals`(lambda_target の写しに `seals`・Entity Chat・Message・型 `chat_id`・`message_id`、CLI で生成した生成物を commit)

## 生成物の差の一覧

- 宣言しない app:**差 0**。基点 `b52ac07` の生成器と今の生成器で `gen/fixtures/` の 38 個(`seals` の外の全部)を `generate` し、path と字を
  全部比べた ── 1,155 file、差 0(`build/golden_sweep.txt`。`Sealed(String, StaffKey)` を持つ `verb_features` も含む)
- 宣言した app(`gen/fixtures/seals`)にだけ出るもの:
  - `db/framework/seal_chat.sql`(▲ DDL、下の `## DDL`)
  - `src/gen/sql.mjs` の `framework/seal_chat_get`・`framework/seal_chat_put`
  - `src/gen/runtime.mjs` の `const seals={chat:{name:'chat',kek:'KEK_A',previous:'KEK_A_PREV'}};` と `runtime({..., ...labels,seals})`、
    verb の穴 `['owner_sealed','body',['chat','message','chat']]`
  - `src/gen/codec.mjs` の `import { sealedOwner } from '../../yumemi/yumemi/server/seal.mjs';` と
    `sealedOwner(r.body,'chat','message',r.chat_id,r.id)`(今まで `Sealed` の欄を持つ Entity は decoder が出なかった ── `OwnerKey` の欄は出る)
  - `src/gen/targets.json` の secret `KEK_A`・`KEK_A_PREV`(D0 で既に出ていた行)

## 走らせた test

`gleam build --target javascript` の後、`node build/parent/run-module.mjs <module>`:

- `yumemi_016_b12a_test`(足した):13 passed, 0 failures(`build/test_b12a.txt`)。子の node の check は 8 群 42 件 ok・NG 0
  (`build/check_b12a.txt`):持ち主ごとに DEK が別・同じ持ち主は 1 本・競りの負けは入った行を読み直す / AAD の行・Entity・持ち主・版を
  替えると開かない / allow の句が通った読みだけ開く・句が無い・書き・業務の失敗・★ の読み・seals の無い spec は閉じたまま、framework の
  codec の encode で null と平文 / 書きの段の穴(行の鍵が後の穴でも封じは鍵が決まってから)・自分が持ち主の Entity / previous で開く・
  無ければ `key_id_mismatch`・新しい DEK は今の KEK / Lambda の Target(Secrets Manager の偽)で封じて開く・Workers と Lambda の間で
  互いに開く・Workers の `.get()` の binding / 固定の暗号文 / KEK は `secret` だけ・無ければ 503 で DEK を作らない・32 byte でなければ 503
- `yumemi_016_d0_test`(直した):7 passed, 0 failures
- 触った所に掛かる既存:`yumemi_gen_test` 224 passed・`yumemi_016_c2_test` 11・`yumemi_016_r0_test` 4・`yumemi_016_b2b_test` 18・
  `yumemi_idem_test` 6・`yumemi_016_c4a_test` 1・`yumemi_016_c9_test` 6、いずれも 0 failures
- `yumemi_016_b11a_test`:13 passed, **1 failure(`regenerated_fixture_matches_test`)── 基点 `b52ac07` でも同じに落ちる**(基点を
  scratchpad に `git archive` で出して同じ module を回して確かめた)。commit した `gen/fixtures/blobs/src/gen/sql.mjs` に
  `framework/system_nonce_take` が無く、今の生成器(基点も)は出す。この便の差ではない。fixture を CLI で生成し直せば直る(この便では触らない)

## README に足す文の案

> **Per-owner sealing (0.16.0).** Declare `pub const seals: List(server.Seal)` in `src/server.gleam`, e.g.
> `Seal(name: "chat", kek: "KEK_A", previous: Some("KEK_A_PREV"), dek: PerOwner(entity: "chat"))`, and type a field
> `Sealed(String, OwnerKey)` on the owner Entity or on an Entity that holds it (`Held`/`Has`). Write it with
> `sealed.for_owner(value)`. Each owner row gets its own 32-byte DEK, wrapped by the KEK read through the target's `secret(kek)`
> (Workers binding or Lambda Secrets Manager) and stored in `framework.<name>_key` (apply `db/framework/seal_<name>.sql`
> before deploying). The AAD binds the value to the Entity, the owner key and the row key. A read Service returns the plaintext only
> when its allow passed; elsewhere the field encodes as `null`. There is no function to open a sealed value in Gleam. During a KEK
> rotation, set `previous` to the old KEK so DEKs wrapped by it still open; re-wrapping (`Rekey`) arrives with B12b.

## DDL

- path:`db/framework/seal_<name>.sql`(fixture は `gen/fixtures/seals/db/framework/seal_chat.sql`)。`seals` の 1 つに 1 file
- 表:`framework.<name>_key`(`CREATE SCHEMA IF NOT EXISTS framework` / `CREATE TABLE IF NOT EXISTS`)。列は
  `<持ち主の module>_id text NOT NULL`(PK `<name>_key_pkey`)・`dek bytea NOT NULL CHECK (octet_length(dek) BETWEEN 16 AND 256)`・
  `key_id text NOT NULL CHECK (char_length(key_id) BETWEEN 1 AND 80)`。索引は PK だけ
- **持ち主の表への外部 key は張らない**:DEK の行は書きの transaction の外(autocommit の 1 文)で最初に封じるとき作るので、持ち主と
  封じる値を同じ要求で作れるように。持ち主の行を消しても DEK の行は残る(値の行は消えるので開く物は無い)── 鷹野さんの判断が要るなら
  ここ。消すときに DEK も消す(暗号の上の消去)なら外部 key か掃除が要る
- 既にある表との互換:SQL の穴に型を付けていないので、musearch の `framework.chat_key(chat_id uuid ... REFERENCES app.chat(id))`
  (`013_2c-1-chat.sql:23`)にそのまま当たる(`CREATE TABLE IF NOT EXISTS` は何もしない)。ただし musearch の表は外部 key を持つので、
  そこでは Chat の行が先に commit されている必要がある(musearch は Chat を作るとき鍵も作るので今の流れでは当たらない)
- schema の全体像への追随:yumemi は app の schema の全体像を持たない(生成するのは file だけ)。当てるのは鷹野さん

## 決めたこと(設計判断に近いので書いておく)

- 「allow が通った」の判定は `state.clauses` が 1 つ以上。入口の門(http の `matched`)・System の入口(`who: System` の句)・
  数える口の Service・cron と outbox の合成の句(`[{phases:null, owner:'no_owner'}]`)がこれに当たる ── **System の読み(B10)は
  allow に `System` の句があれば開いて他のアプリへ返る**。cron と outbox は Read の Service の返りを外へ出さないので害は無いと見た
- 開くのは `invoke` の返り(`Out`)の中の値だけで、Service の logic の途中(`ctx.read` の返り)では開かない ── logic は平文を見られない
- DEK は musearch `chat_do.mjs` と同じく生の 32 byte をそのまま AES-GCM の鍵にする(`muse_key.mjs` の HKDF は使わない)── U-B12a で
  今の Chat の暗号文を作り直さずに読めるように
- 書きは create の verb だけ(`owner_sealed` の穴)。update の verb で `Sealed(String, OwnerKey)` の欄を書く形は今の `for_staff` と同じく無い

## 確かめていないこと

- 本物の Postgres:DDL を当てていない。`encode(dek,'hex')`・`decode($2,'hex')`・型の無い穴が uuid の列と text の列の両方に合うこと、
  bytea の列が読みの JSON で `\x..` の字になることは偽の DB と字の上でしか見ていない
- 生成した decoder(`sealedOwner(r.body, …)`)を通った値が本物の生成の読み(`ctx.read` → `decodeRows`)から `Out` に入り、http の応答で
  平文になる通しは回していない(decoder の字は生成の test、開く段は runtime の test、応答の写しは framework の codec の test で別々に見た)
- workerd・Lambda の実機。Lambda は `lambda()` の殻と Secrets Manager の偽の fetch まで
- root の `gleam test` の全体(検収の形どおり流していない)
- B7・B11b との merge(`yumemi_016_d0_test.gleam` は B7 と同じ所を触る)

## r2 ── ゲート 2 の P0-1(持ち主の鍵を DB の返す字に揃える)

真壁 r2(claude-opus-5-5、--p0)。BRIEF `BRIEF-yumemi-016-b12a-r2.md`。

### 直したこと

- `seal.mjs` に `canonicalKey(kind, raw)` を足した。列の SQL の型で、DB が返す字に揃える:
  - `uuid`:小文字の 8-4-4-4-12(`{..}` と hyphen 無しの 32 字も同じ字へ)。uuid の形でない字はそのまま(DB が断る)
  - `integer`(`bigint`・`smallint` も):10 進の字(`-0` → `0`、`+7` → `7`)
  - 他(`text` など)と型が無いとき:入力の字のまま
- `runtime.mjs` の `owner_sealed` の段:持ち主(`ownerProp` の値、または自分の行の `id`)と行の鍵(`id`)を `canonicalKey` に通してから
  `sealForOwner` に渡す。AAD(`valueAad`・`wrapAad`)と `framework/seal_<name>_get/put` の穴は揃えた字になる。値の行の列(`['f','chat',..]`)
  は今までどおり入力の字(DB が `::uuid` で揃える)
- 生成器:穴の token の 3 つ目を `[seal, Entity, 持ち主の prop | null, 持ち主の列の型, 行の鍵の列の型]` にした(`seals.token_js` が
  `kind` を受け、`verb.gleam` が `model.field_for_prop` → `sql_type_field` で列の型を渡す)。関係の欄は相手の key の型(fixture の
  Message の `chat` は `uuid`)
- fixture `gen/fixtures/seals` を CLI(`gleam run -m yumemi/gen -- gen/fixtures/seals gen/fixtures/seals`)で生成し直した。差は
  `runtime.mjs` の `create_message` の token(`['chat','message','chat','uuid','uuid']`)と、生成物の hash を含む `input`
  (`build.mjs`・`targets.json`)だけ。宣言しない app の生成物は変わらない(token は `Sealed(String, OwnerKey)` の欄にだけ出る)

### uuid 以外の key の型

- text の列(`Pattern`・`Text` など):DB は入れた字のまま返す。食い違いは起きない
- integer の列(`Range`):`validInteger` は先頭の 0 と `+` を断るが `-0` は通す(min が 0 以下のとき)。DB は `0` を返すので同じ食い違いが
  起き得る ── 同じ手(`canonicalKey('integer', ..)`)で揃えた
- 古い形の token(列の型が無い)は揃えない(今までどおり)

### 互換

- 今の小文字の暗号文:小文字の uuid は `canonicalKey` で変わらないので、AAD も DEK の引きも同じ字。固定の暗号文
  `test/fixtures/seal_b12a.json` はそのまま開く(`fixed` と `canonical` の check)

### test(足した・直した)

- `yumemi_016_b12a_check.mjs canonical`(13 件):
  - text の列の偽の DB と uuid の列の偽の DB(引きが大文字小文字を区別しない、musearch の `framework.chat_key` の形)の両方で、
    最初の封じが大文字の uuid、次が小文字 → DEK の行は小文字の字で 1 行、どちらの値も小文字の行の字で開く、1 つの読みで両方開く
  - 小文字の uuid は前と同じに封じて開く、固定の暗号文の持ち主は既に正規の字で開く、`canonicalKey` の型ごとの字
- `stage` の check の token を新しい形にした
- `yumemi_016_b12a_test.gleam`:`seals_are_generated_test` の token の字を直し、`owner_kind_follows_key_type_test`(`chat_id` を `Range`、
  `message_id` を `Pattern` にすると token が `'integer','text'`)と `canonical_test` を足した
- 直す前の runtime で落ちることを確かめた:build 済みの `runtime.mjs` だけ `canonicalKey` を外して `canonical` を回すと
  `NG ... DEK row is keyed by the lowercase chat id ── ["ABCDEF12-...","abcdef12-..."]` と `threw sealed_open`。戻して 13 ok

### 走らせた test(r2)

`gleam build --target javascript` の後、`node build/parent/run-module.mjs <module>`(出力は `build/r2_<module>.txt`):

- `yumemi_016_b12a_test`:15 passed, 0 failures
- `yumemi_016_d0_test`:7 passed, 0 failures
- `yumemi_gen_test`:224 passed, 0 failures
- `yumemi_016_c2_test`:11 passed, 0 failures

### DDL

無し(`framework.<seal>_key` の DDL は r1 のまま、字も変わらない)

### 直さなかったもの

- ゲート 2 の P1 1〜5 と P2(BRIEF どおり)
- `seals.gleam`・`yumemi_016_b12a_test.gleam` の `gleam format` の差(r1 の行。r2 で触った hunk には差が無い)

### 確かめていないこと(r2)

- 本物の Postgres(uuid の列の比較と、decoder が受ける `r.<列>` の字が小文字であること)は偽の DB と driver の既知の振る舞いまで
- date・timestamptz など、他の型の key の持ち主(key に使う形を見ていない。揃えずに字のまま)
- 既に大文字の字で入った DEK・暗号文の行の救い(r1 は未 merge で、そうした行は無い前提)

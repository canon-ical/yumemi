真壁:yumemi-016-b2a の results。branch `impl/016-b2a`、基点 `release/0.16.0` の `323f230`。

## DDL
無し。fixture `gen/fixtures/manual_verb` の ★ SQL(`app.note_touch`・`app.note_stamp`・`app.create_stamp` への INSERT)は生成と偽の DB で通すためだけのもので、表の DDL は置いていない。

## 1〜9 の充足

1. **生成の口:済**(`src/yumemi/gen/emit/manual_verb.gleam`、新しい module)
   - `verbs(ManualVerb)` の待ちの行(`reader/server.gleam` の `pending_notes` の B2a の 1 行)を外した
   - 生成器が `src/gen/verbs/<service>.gleam` を Service ごとに 1 本書く。`ManualVerb` 1 行につき `pub fn <name>(<見える引数>) -> Verb(Nil)`。中身は `verb.staged(fn(ctx) { stage(ctx, "<service>/<name>", <入力>) })`、FFI は生成の `operations_ffi.mjs` の `stage`(生成の verb と同じ口)
   - 入力は見える引数が 0 個なら `Nil`、1 個ならその値、2 個以上なら組
   - 型の字は下の「値型の写しの表」で Gleam の型と import に引く(`ManualRead` と違って `imports` の欄が無いので、表が import まで持つ)
   - `yumemi.At`・`yumemi.NewKey` は口の引数に出さない
   - SQL は ★ の `db/queries/<service>/<query>.sql`。sql.mjs には今までどおり `db/queries/**` の全部が `<service>/<query>` の鍵で入る(生成器は SQL を書かない)
2. **runtime の振り分け:済**
   - 生成の `gen/runtime.mjs` の `verbs` の表に `'<service>/<name>':{key:'<service>/<query>',tuple:…,params:[…]}` を足す(`emit/runtime.gleam` が `emit/verb.runtime_table` の後ろに `manual_verb.runtime_table` を繋ぐ)
   - 穴は `args` の並びの順。見える引数は `['a', 何番目, 値型の名|null]`、`At` は `['at']`、`NewKey` は `['id']`
   - **積むのは生成の verb と同じ `stageVerb`**。だから `ctx.stage` が同じ `pending` に Logic の呼びの順で積み、同じ transaction に入る。`at` は `x.at`(要求の at)、`id` は `x.nextId()`(B3 の `ctx.newId` と同じ `ordinal` の列)
   - **`runtime.mjs` の dispatch は 1 字も変えていない**(spec の注記に 2 行足しただけ)
   - 表の名を `<service>/<name>` にしたのは、名前空間を分けるため。別の Service の同じ名の口や、生成の verb の名(`edit_note` ほか)と重ならない。`/` は Gleam の名に現れないので、`manualVerbs`(★ hook)の名とも重ならない
   - 冪等のやり直し:同じ seed で積み直すと、`NewKey` の id は同じになる。冪等キーの再投稿は、記録した応答(同じ id)を返して書きを積み直さない。どちらも test で見た
3. **読みで止める:済**(第 63 条、`manual_verb.notes`。`gen.gleam` の notes に繋いだ)
   - `service` が宣言に無い:exit 4
   - 同じ Service に同じ `name` が 2 つ:exit 4(2 行とも名指し)
   - `args` の型の字が写しの表に無い:exit 4。文言に書ける型の一覧を並べる
   - `query` の SQL file が無い:**exit 3**
   - 足したもの(口が build で壊れる形を先に止める):`name`・引数の名が Gleam の名(`[a-z][a-z0-9_]*`)でない、Gleam の予約語、口の中で使う `ctx`・`stage`・`verb`、1 つの口に同じ引数の名が 2 回。どれも exit 4
4. **`lock`・`checks`:今の待ちの行のまま**(B2b を名指す exit 1。test で縛った)
5. **`SECRET_HMAC` の短い鍵:済**(`runtime.mjs` の `labeledHmac`)
   - 32 字より短くても断らない
   - isolate に 1 度だけ `console.warn` に 1 行 `{"component":"secret_short","name":"SECRET_HMAC","length":<n>,"minimum":32}` を出す。値は出さない
   - 「出したか」の印は module の `shortHmac` に持つ。`runtime(spec)` を 2 度呼んでも 1 度
6. **`http_status` は 400〜599 だけ:済**(`connectorFailureDiagnostic`)
   - `cause.status` も、`<名> fetch failed (NNN)` の字から拾う status も、400〜599 のときだけ取る
   - B3 の test の「100〜599 の整数を取る」は 403・502・429 しか見ていないので、そのまま通る
7. **key.gleam の名の衝突:済**(第 64 条、`reader.key_name_notes`。exit 4)
   - key.gleam が書く関数の名(`<entity>`・`new_<entity>`・`seeded_new_id`)と、import の名(`entity/<entity>`・`yumemi/er`・Uuid の key があれば `yumemi/io`・key の値型の `gen/types/<型>`)を、`emit/back.keyed_entities` と同じ判定で集める。重なる名を名指す
   - `io` は Uuid の key の Entity が在るときだけ import されるので、そのときだけ止める
   - `back.gleam` は列 S なので触らず、判定は reader に写した
8. **test:済**(下の数)
9. **root の `gleam test`:**下の「確かめたこと」

## 使った条の番号

- **第 63 条 手書きの verb の口**(exit 4、SQL の file が無いのは exit 3)
- **第 64 条 生成の key.gleam の名**(exit 4)

merge の順で番号がずれるなら、`manual_verb.gleam` の `clause()` と `reader.gleam` の `key_name_notes` の字、test の `c63`・`c64` と `"[第 63 条"`・`"[第 64 条"` を替える。

## 値型の写しの表

| 型の字 | 口の Gleam の型 | import | DB へ渡す値 | runtime の穴 |
|---|---|---|---|---|
| `String`・`Int`・`Float`・`Bool` | 同じ | 無し | `c.encode` の素の値 | `['a',i,null]` |
| `yumemi.Datetime` | `Datetime` | `yumemi/time.{type Datetime}` | ISO の字 | `['a',i,null]` |
| `yumemi.Date` | `Date` | `yumemi/time.{type Date}` | `YYYY-MM-DD` の字 | `['a',i,null]` |
| `yumemi.PartyId` | `PartyId` | `yumemi/party.{type PartyId}` | 字 | `['a',i,null]` |
| `src/types.gleam` の値型の型名(`NoteId`・`Slug` …) | 同じ | `gen/types/<名>.{type <型>}` | 字(Range は整数)。hook `encode_<名>` があれば通す | `['a',i,'<名>']` |
| `Option(<上のどれか>)` | `Option(…)` | `gleam/option.{type Option}` と中身の import | `None` は SQL の NULL | 中身と同じ |
| `yumemi.At` | 口に出ない | ── | 要求の `at` | `['at']` |
| `yumemi.NewKey` | 口に出ない | ── | `x.nextId()`(`seededId(seed, ordinal++)`) | `['id']` |

- 同じ module の型は 1 行の import にまとめる(`yumemi/time.{type Date, type Datetime}`)
- 表に無いもの(`List(…)`・Entity の record・sum・`Option(yumemi.At)`)は第 63 条で止める
- `List` を足すなら jsonb の穴(`['ja',i]`)になる。musearch の `create_links` の形は B2b か追随便で要るかを見て決める

## 宣言しないアプリの生成物の差(基点 `323f230` と本便で `gen/fixtures/*` を生成)

基点を `git archive 323f230` で scratch に出し、同じ `build/packages` で build した。同じ入口(`gen.mjs` の `main`)で、fixture を写して 1 つずつ生成し、file ごとに比べた(比べた script は `build/b2a-compare.txt` の元。scratch の `compare.mjs`)。

- **宣言の無い 29 個:差 0。**停止コードも 29 個とも同じ
  - article の `public/_diagnostics/public-out-decoder-manifest.toml` だけ字が違う。中身は yumemi の checkout の道(scratch の基点と作業木)で、生成器の差ではない
  - article は両方 exit 1。面の decoder の build が Hex API の rate limit で落ちたためで、基点も同じ
- 新しい fixture `manual_verb`:基点は exit 1(`verbs(ManualVerb)` の待ちの行)、本便は exit 0。増える file は `src/gen/verbs/note_edit.gleam`・`src/gen/verbs/note_create.gleam`。変わる file は `src/gen/runtime.mjs`(`verbs` の表に 3 行)。基点だけにある file は `_diagnostics.txt`
- 生成物 798 file、fixture 30 個

## test の数

- 新しい gleeunit の test:`yumemi_016_b2a_test.gleam` の **15 本**
  - check の束 6 本(`yumemi_016_b2a_check.mjs` の 27 行)
  - 第 63 条 7 本(通る形・Service・2 つ・型・SQL・名・lock/checks)
  - 第 64 条 2 本(`new_x`、`er`・`io`)
- root の合計は **727**(この便の 15 本を含む)
- `yumemi_target_check.mjs` の鍵を直した:`"hmac-secret"`(11 字)を 32 字を超える字に替えた。5 の警告が stderr に出ると、`workers_target_test` は stderr があれば落ちる作りなので落ちた。test の趣旨(3 つの読み方で同じ digest)は変わらない
- `yumemi_016_d0_test.gleam` を直した:B2a の待ちの行が消えたので、全部の語の行が 17 → 16、`ManualVerb` だけの server は止まらない(`[]`)
- check の 27 行:generate 6、build 1、request 8、idempotent 2、hmac 4、connector 3、unchanged 3
- unchanged の 3 行は、commit した fixture(notes・article・cms)と 1 字比べる。notes は fixture が 0.13.0 の生成物のまま commit してある。そのため `db/framework/audit_entry.sql` と `src/gen/sql.mjs` の 2 file は基点の生成器でも違い、この 2 つだけ比べから外した(理由は check の注記)

## README に足す文の案

> **Hand-written SQL verbs (0.16.0).** Declare `pub const verbs: List(server.ManualVerb)` in `src/server.gleam` — `ManualVerb(service:, name:, query:, args:, lock: False, checks: [])` — and put the statement in `db/queries/<service>/<query>.sql` with `$1…` in the order of `args`. The generator writes a typed mouth `gen/verbs/<service>.<name>(…) -> Verb(Nil)` that the Service's Logic calls with `step.apply`, and the runtime stages it in the same transaction as the generated verbs, in the order the Logic calls them. `args` are `#(name, type)`: `String`, `Int`, `Float`, `Bool`, `yumemi.Datetime`, `yumemi.Date`, `yumemi.PartyId`, a value type of `src/types.gleam` (by its type name), or `Option(…)` of one of these. `yumemi.At` (the request's `at`) and `yumemi.NewKey` (a new id from the same series as `key.new_<entity>()`) are filled by the runtime and are not arguments of the mouth. An unknown Service, the same name twice in a Service, a type outside that list, or a name that cannot be a Gleam name stops the generator (rule 63, exit 4); a missing SQL file is exit 3. `lock` and `checks` arrive in a later 0.16 build.

`SECRET_HMAC` の文の案(B15b の README 案に足す 1 文):

> A `SECRET_HMAC` shorter than 32 characters still works (the stored HMAC images must keep matching), but each isolate logs one warning line with the name and length — never the value; rotate to a longer key when you can re-issue the API keys, grants and claim codes.

## 確かめたこと

- root の `gleam test`(`build/b2a-test2.txt`):**`727 passed, no failures`**
  - 1 回目は `724 passed, 3 failures` だった(`build/b2a-test.txt`)
    - `key_function_new_x_collides_test`:名の並びの期待が逆だった。test を直した
    - `workers_target_test`:5 の警告が stderr に出た。鍵を直した(上)
    - `live_on_workerd_test`:単独で回すと 93 行とも ok、stderr は空(`build/live.txt`)。brief の「負荷の下で揺れる」の件。2 回目は通った
  - Hex API の失敗で落ちた件は無い
- `node test/yumemi_016_b2a_check.mjs`:ok 27・NG 0(`build/b2a-check.txt`)
- 基点との 1 字比べ:fixture 30 個、生成物 798 file(`build/b2a-compare.txt`)。宣言の無い 29 個は差 0 で、停止コードも同じ
- 生成した fixture の app を `gleam build` で compile して、esbuild で束ね、`dispatch` に PUT・POST を通した(check の build・request の行)
- `gleam format --check`:この便で足した・触った src・test・fixture の `.gleam` は通る

## 確かめていないこと

- musearch の `api/` に `ManualVerb` を書いて生成・build していない(`stageManual` の置き換えは追随便 U-B2a)。musearch の口が使う型(`List(…)`・Entity の record・`LedgerStoreId` のような ER の外の型)は今の写しの表に無い
- 本物の Postgres に流していない。`$n::uuid` などの cast と値の形は偽の DB の params で見ただけ
- Queue・cron の下で ManualVerb を積む道は通していない。ただ、同じ `ctx.stage` で、要求ごとの seed は B3 のゲート 2 の P1-1 のとおり試行ごとに変わる
- 短い鍵の警告が Workers の isolate の再利用で 1 度になることは、node の 1 process で見ただけ

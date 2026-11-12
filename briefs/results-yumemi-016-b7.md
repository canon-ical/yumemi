# results yumemi-016-b7 ── 入口の前段 `Before` と、shell の外の export を生成器が指し先ごとに書く

便: yumemi-016-b7(branch `impl/016-b7`、基点 `release/0.16.0` の `b52ac07`、BRIEF `82f14ad`)
実装: 真壁[IM](claude-makabe、Opus)、2026-11-13

`pub const before: List(server.Before)` を宣言した app では、両方の殻(Workers の `shell.mjs`・Lambda の `shell.lambda.mjs`)が ★ の関数を宣言の順に import し、dispatch の前に呼びます。
前段が Response を返せばそこで閉じ、Request を返せば次の前段(最後なら dispatch)へその Request を渡します。`x` は `after`・`secret`・`vars` の 3 つだけです。
前段を回す口は framework の `server/before.mjs` の `front` 1 つで、Workers の `handlers` と Lambda の `lambdaApp` が同じ位置(health・system の次、dispatch の前)で呼びます。
宣言しない app の生成物は基点と 1 字も変わりません(全 fixture 1187 件、下の「golden」)。

## どこまでの充足

| # | 項 | 状態 | 証拠 |
|---|---|---|---|
| 1 | `before` を model に入れ、dispatch の前に宣言の順で ★ `(request, x) => Promise<Request\|Response>` を呼ぶ。Response で閉じ、Request は次へ。`x` は `after`・`secret`・`vars` だけ。Workers と Lambda の両方の入口で同じに効く | 済 | reader は D0 で model に読んであった(`model.server.before`)。待ちの行(`reader/server.gleam` の B7)を外した。`server/before.mjs`(新)の `front`、`worker.mjs` の `handlers`・`target/lambda.mjs` の `lambdaApp` の `before` の口、`gen/emit/before.gleam`(新)の `shell_text` を `back.gleam` の両方の殻に足した。check の「Workers:」「Lambda:」 |
| 2 | shell の export(`AppSystem`・B10 の入口・gear の Workers の module の DO)を指し先ごとに書く。Lambda の殻に Workers だけの export が出ない | 済(下の注) | Workers の殻の export は `default`・`AppSystem`・`YumemiLive`・`durable_objects` の DO・B10 の入口、Lambda の殻の export は `handler` だけ。check で module の export の名の並びを両方の殻で突き合わせ、Lambda の殻が `cloudflare:workers` を引かないことも見た |
| 3 | ★ の関数の名が ★ の module に無いときは生成で止める | 済 | 第 74 条・第 75 条(下)。`yumemi_016_b7_test.gleam` の 5 件 |
| 4 | test:Response で閉じる・Request を替えて次へ・順序、Lambda の殻でも同じ、宣言しない fixture の golden の差 0 | 済 | `test/yumemi_016_b7_check.mjs`(19 件)、`test/yumemi_016_b7_test.gleam`(8 件)、`build/b7-golden-diff.txt` |
| 5 | musearch の `worker_entry.mjs` の働きがこの宣言で全部書けるか | 一部書けない(下の表) | 書けないのは `mediaFront`・`syncAdult`・purge の drain の 3 つ |

2 の注:殻の export は C9 の時点で既に指し先ごとでした(Workers の殻が `AppSystem`・B10 の入口・DO・`YumemiLive` を書き、Lambda の殻は `handler` だけ)。
musearch が手で export し直していたのは、前段を書く場が無く、wrangler の `main` を手書きの入口に向けていたからです。この便で前段が殻に入ったので、`main` を生成の `shell.mjs` に向ければ手での export は要りません。
この便では指し先ごとの export の並びを test で固め、生成器の字は変えていません。
gear の module(`"<gear>:<道>"`)を `durable_objects` などから指す形は G3 の便の範囲で、この便では入れていません。今の `durable_objects`(`src/` の ★)は Workers の殻にだけ出ます。

## 決めたこと

- **前段を呼ぶ位置は health と system の口の次、dispatch の前。**`/_yumemi/health` と署名付きの `/_yumemi/system/…` は前段を通りません。Turnstile のような前段が health の見張りや app の間の呼びを断らないようにするためです。check の「health の口は前段を通らない」「system の口も前段を通らない」で見ています
- **Response でも Request でもない返りは投げる。**`TypeError` の文言に前段の名(`hooks` の名)が入ります。dispatch は呼びません。Workers では fetch が投げます。Lambda では streamify の殻がその投げを 500 と `lambda.failed` の 1 行にします(`target/lambda.mjs:91`)。test の素の handler は投げのままなので、check は投げを見ています
- **`x.after` は待つ所が無ければ待たずに流す。**runtime の ★ の `x.after`(`runtime.mjs:522`)と同じ形です。`x` に `env` も `Target` そのものも渡しません
- **殻の import は `<関数> as before<n>` の別名。**殻の他の名(cron の仕事の名・DO の adapter・`dispatch` ほか)と ★ の関数の名がぶつからないようにするためです。関数の名は `hooks` の名の camelCase で、cron の ★ と同じ写しです
- Workers の `handlers` の中で `workersTarget(env, execution)` を作る所を、DB を開く前に移しました。作るのは 1 回のままです。前段の無い app の振る舞いは変わりません(c9・c4b・c4a・c2 の module で確かめた)

## 条

| 条 | 止めるもの | exit |
|---|---|---|
| 第 74 条 入口の前段 | `before` の `hook` が `hooks` に無い。同じ `hook` を 2 度並べた | 4 |
| 第 75 条 入口の前段の ★ | `hooks` の `module` の file `src/<module>.mjs` が無い | 3 |
| 第 75 条 入口の前段の ★ | その file が関数の名(`hook` の camelCase)を export しない。文言に export している名の一覧を付ける | 4 |

- export の読みは字の検査です(`gen/emit/before_ffi.mjs`)。拾う形は `export (async) function 名`・`export const|let|var|class 名`・`export { a as 名 }`(`from` 付きも)で、相対の `export * from` は辿ります。注釈の中は外してから読みます
- 相対でない `export * from '<package>'` は辿れないので、名が見つからなくても止めません。読めない所で止めると、在る関数まで止めてしまうからです
- `before` を宣言しない app は ★ の file を読まず、第 74・75 条の行も 1 行も出しません
- ★ は `.mjs` に限ります。`src/<module>.gleam` の FFI でない Gleam の関数は snake_case で export されるので、camelCase の名とは合いません

## 生成物の差

- 宣言しない app:無し。全 fixture(`gen/fixtures` の 38 個、1187 件:file の字と notes)を、基点 `b52ac07` の生成器と今の生成器でそれぞれ生成して突き合わせ、`same 1187 diff 0`(`build/b7-golden-diff.txt`)。手順は `build/b7-golden/dump.mjs`・`cmp.mjs`(基点は `git archive b52ac07` を別の dir で build)
- 宣言した app(check の写し):両方の殻に次の字が足ります

  ```
  import { front } from '../../yumemi/yumemi/server/before.mjs';
  import { stampFirst as before0 } from '../front.mjs';
  import { gate as before1 } from '../front.mjs';
  import { stampSecond as before2 } from '../front.mjs';
  …handlers({…,system,before:front([['stamp_first',before0],['gate',before1],['stamp_second',before2]])});   // shell.mjs
  …lambdaApp({…,system,before:front([…]),health:…});                                                        // shell.lambda.mjs
  ```

- committed fixture の生成物は触っていません。前段を宣言した fixture は無いので、生成し直す物はありません

## musearch の `worker_entry.mjs` の働きをこの宣言で書けるか

| 働き(`worker_entry.mjs`) | 書けるか | どう書く・何が足りない |
|---|---|---|
| Turnstile の 2 口の確かめ(`guard`、`turnstile.mjs`) | 書ける | 前段 1 つ。断りは Response(`closed()`・`invalid()`)で閉じ、通れば token を外した本文の `new Request` を返す。`env.TURNSTILE_SITE_KEY`・`*_HOST` は `x.vars`、`env.TURNSTILE_SECRET.get()` は `x.secret` に書き替える。B8 の `Challenged` に移す本命は U-B8 |
| 公開の画像を縁のキャッシュから返す(`mediaFront`、`media_cache.mjs`) | 書けない | 形(当たれば Response、外れは同じ Request を渡す)は前段に合う。ただ `caches.default`(Workers だけ)、DB の読み(`publicMedia`)、R2 の binding(`serveObject` の `env`)が要り、`x` の 3 つの口では届かない。B11c(縁のキャッシュ)の便の範囲 |
| 申告済みのアカウントの session で `_mb` を焼き直す(`syncAdult`、`adult_sync.mjs`) | 書けない | 応答の後に `set-cookie` を足す後段で、DB も読む。前段は応答を見られない。B9 の `consent` が持つ |
| 書きの要求・queue・cron の後に purge の待ち行列を空ける(`drainsAfter`・`drainMediaPurge`) | 書けない | 応答を見て決める後の仕事で、DB を使い、queue と scheduled の入口にも掛かる。前段は HTTP の入口だけで応答を見ない。B11c の便の範囲 |
| `AppSystem`・DO 4 つ・`YumemiLive` の出し直し | 書ける(宣言は要らない) | 生成の `shell.mjs` が既に export する。wrangler の `main` を `gen/shell.mjs` に向ければ出し直しは要らない |
| `CrmRead`(`crm_read.mjs`) | 書ける | B10 の `systems`(C9)。生成の `shell.mjs` が `WorkerEntrypoint` を export する(U-B7・B10) |
| `MusearchHeavenEgressDo` | 書ける(Workers だけ) | `durable_objects` に `DurableObject(class: "MusearchHeavenEgressDo", module: "heaven_egress_do", adapter: "HeavenEgressDoAdapter", methods: ["get"])` を書けば Workers の殻が export する。Lambda の module と並べる形は G3 |

まとめ:`worker_entry.mjs` の 61 行のうち、前段で書けるのは Turnstile だけです。
`mediaFront`・`syncAdult`・purge の drain の 3 つは、応答を見る後段か、`x` に無い口(DB・R2・`caches`)を要るので、B7 の宣言だけでは消せません。

## test

| module | 数 | 結果 | 出力 |
|---|---|---|---|
| `yumemi_016_b7_test`(新) | 8(うち 1 件が子の check 19 件を回す) | 8 passed | `build/b7-yumemi_016_b7_test.txt`・`build/b7-check.txt` |
| `yumemi_016_d0_test`(B7 の待ちの行を外し 6 → 5) | 7 | 7 passed | `build/b7-yumemi_016_d0_test.txt` |
| `yumemi_016_c4b_test`(Lambda の殻と `lambdaApp`) | 11 | 11 passed | `build/b7-yumemi_016_c4b_test.txt` |
| `yumemi_016_c9_test`(両方の殻の system の口) | 6 | 6 passed | `build/b7-yumemi_016_c9_test.txt` |
| `yumemi_016_c4a_test`(Workers の `handlers` と Target) | 1 | 1 passed | `build/b7-yumemi_016_c4a_test.txt` |
| `yumemi_016_c2_test`(health・`handlers`) | 11 | 11 passed | `build/b7-yumemi_016_c2_test.txt` |

回し方は `gleam build --target javascript` の後に `node build/parent/run-module.mjs <module>`。root の `gleam test` の全体は流していません(検収の形のとおり)。
check の 19 件の内訳は、生成 1 件、Workers の殻 10 件(順序・差し替え・`x`・after・閉じ・投げ・health・system・export の並び・DO)、Lambda の殻 8 件(順序と差し替え・`x`・閉じ・投げ・health・export の並び・`cloudflare:workers` を引かない・殻の字)です。
合否は呼ばれた順・回数・応答の status と本文・export の名で見ており、時刻や秒は使っていません。

## README に足す文の案

> **入口の前段(0.16.0)。**`server.gleam` に `pub const before: List(server.Before) = [server.Before(hook: "guard")]` を書くと、生成の殻(Workers・Lambda の両方)が dispatch の前に宣言の順で ★ の関数を呼びます。関数は `hooks` に `Hook(name: "guard", module: "front")` で置き、`src/front.mjs` から camelCase の名(`guard`、`media_front` なら `mediaFront`)で export します。形は `async (request, x) => Request | Response` で、Response を返せばそこで応答し、Request を返せば次の前段へ(最後なら app へ)その Request を渡します。`x` は `x.after(promise)`・`await x.secret(name)`・`x.vars(name)` だけで、env も binding も渡りません。`/_yumemi/health` と `/_yumemi/system/…` は前段を通りません。前段は応答を見られないので、応答の後に header を足す・応答を縁のキャッシュに置く働きは書けません。名が `hooks` に無い・2 度並べた(第 74 条)、file が無い・名を export しない(第 75 条)は生成で止まります。

## 確かめたこと・確かめていないこと

確かめたこと:
- `node test/yumemi_016_b7_check.mjs` → ok 19・NG 0
- `run-module` で b7(8)・d0(7)・c4b(11)・c9(6)・c4a(1)・c2(11)→ 全部 passed
- golden:基点と今の生成器で全 fixture → `same 1187 diff 0`
- 生成された殻の字に、前段の import と `before:front([...])` が両方の殻にあること(`build/b7-shell/app/gen/shell*.mjs`)

確かめていないこと:
- root の `gleam test` の全体(検収の形のとおり、鷹野がデリバリーで 1 回)
- 実機の Workers(wrangler)と Lambda(AWS)で前段を回すこと。偽の `cloudflare:workers` と偽の Function URL の event だけで見ています
- Lambda の `x.after` が応答の後に待たれること。前段から渡した仕事が `t.after` に載ることは Workers の側だけで見ました(Lambda の `t.after` の待ちそのものは C4a・C4b の test の範囲)
- Lambda の `x.secret` が Secrets Manager の表(`targets.json` の `secrets`)にある名を読むこと。check の前段の秘密は表に無い名なので、`process.env` の道だけを通りました。前段が読む秘密の名を生成器が `targets.json` に載せる手は、この便では入れていません(★ が `x.secret("…")` に渡す名を生成器は知りません)
- musearch の `turnstile.mjs` を実際に前段へ書き直して回すこと(musearch のリポは触らない)

## DDL

無し。

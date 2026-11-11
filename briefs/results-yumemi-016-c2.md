# results yumemi-016-c2 ── 指し先の宣言 `targets` の読み・版の印・health・第 58・61・62 条

便: yumemi-016-c2(branch `impl/016-c2`、基点 `257d8d6`)/ 真壁[IM](claude-opus-5-5)/ 2026-11-12

## 充足

| # | 依頼 | 状態 |
|---|---|---|
| 1 | `targets` の読みを生かす | 済。D0 の exit 1(「targets」C2)を外した。無ければ `None`(`[Workers]` と読む)で生成物は 0.15.0 のまま。`[Workers]` は止まらない。`Lambda` を含む宣言は build.mjs と health までを書き、`targets の Lambda の殻(shell.lambda.mjs・targets.json)` を C4b の不足(exit 1)で名指す。`FaceEntry` は C8 の不足のまま |
| 2 | `build.mjs` と health | 済。`targets` を宣言した app にだけ `src/gen/build.mjs` を書き、生成の `shell.mjs` が `build` と framework の `health.mjs` を import して `handlers({..,health:health({build,target:'workers',prefixes:[..]})})` を渡す |
| 3 | 第 58・61・62 条 | 済。`src/yumemi/gen/targets.gleam`。文言は下 |
| 4 | C1 のゲート 2 の P1-1・P1-4 | 済。下 |
| 5 | 宣言しない app の 1 字比べ | 済。fixture 29 個・生成物 697 file で `diff -r` の差 0、exit code 29 個とも同じ |
| 6 | test | 済。Gleam 11 本(`test/yumemi_016_c2_test.gleam`)+ 子の node の検査 12 行(`test/yumemi_016_c2_check.mjs`) |
| 7 | root の `gleam test` | 581 本。この便の test は全部通った。落ちたのは Hex API の rate limit と、基点でも落ちる live の期限の check(下) |

## 1・2 生成物の形

- model:`Server.targets` を `List(Target)` から `Option(List(Target))` に替えた。`None` は宣言無し、`Some([])` は空の宣言(第 58 条で止める)。reader は `declared_items` で const の有無と空を分ける
- `src/gen/build.mjs`(宣言した app だけ。`input` は back の他の生成物の頭の hash と同じ `back_hash`):

```js
//// GENERATED from server.targets [sha256:f73d0a56be22] — 手で編集しない
export const build={yumemi:'0.16.0',input:'f73d0a56be22',targets:['workers']};
```

- 生成の `shell.mjs` の差(notes の fixture に `[server.Workers]` を足した場合。宣言が無ければ 1 字も変わらない):

```diff
+import { health } from '../../yumemi/yumemi/server/health.mjs';
+import { build } from './build.mjs';
-const worker=handlers({dispatch,database,observe,sweep,consume});
+const worker=handlers({dispatch,database,observe,sweep,consume,health:health({build,target:'workers',prefixes:['/api']})});
```

- `src/yumemi/server/health.mjs`(指し先に依らない。C4b の Lambda の殻も同じ口を呼ぶ想定):
  - GET の `<prefix>/_yumemi/health` だけを答える(prefix は全入口、重ねない)。他の method・path は null で dispatch へ
  - `SELECT 1`(引数無し、key `framework/health`)を 2 秒で切る。200 `db:"ok"`、落ちた・開けない 503 `db:"error"`、切れた 503 `db:"timeout"`
  - 本文は `{"target":"workers","yumemi":"0.16.0","input":"<hash>","db":"ok"}` の 4 欄だけ。DB の失敗の字は載せない。`content-type: application/json; charset=utf-8`、`cache-control: no-store`
  - `handlers` は `health` を渡されたときだけ、dispatch の前(入口の検査 1 の host の照合の前)に呼ぶ。DB は health の要求にだけ開く。**host を見ない**ので、どの host で来ても prefix が合えば答える(認証無し・秘密無しの口なので、router が workers.dev の名でも Function URL の名でも引けるほうを取った)
- 版の字 `0.16.0` は `back.gleam` の const `release` に置いた。`gleam.toml` の version は触っていない(0.15.0 のまま)ので、publish の便で揃える。揃いの機械の検査は無い

## 3 条ごとの文言

どれも `targets` を宣言した app だけに当てる(宣言の無い app は 1 行も出さない ── 親ゴールの「1 字も変わらない」を優先した)。

**第 58 条**(exit 4、file が無いのは exit 3。「空」の案内は柏木のゲート 2 の P2 `33af624` で替わった字)

```
[exit 4 宣言の矛盾] server.gleam: [第 58 条 指し先の宣言] targets が空 ── 指し先を 1 つ以上書く(Workers だけなら [server.Workers]。const を消すと 0.15.0 の生成物に戻り、build.mjs と health も消える)
[exit 4 宣言の矛盾] server.gleam: [第 58 条 指し先の宣言] targets に Workers が 2 つ以上ある ── 指し先は 1 つずつ書く(Lambda の面は 1 つの Lambda(faces: [..]) にまとめる)
[exit 4 宣言の矛盾] server.gleam: [第 58 条 指し先の宣言] targets の FaceEntry(face: "www", module: "worker/entry") の面 www が入口に無い ── face は src/entry.gleam の入口の名(public・admin)から書く
[exit 3 宣言の不足] server.gleam: [第 58 条 指し先の宣言] targets の FaceEntry(face: "public", module: "worker/entry") の file が無い: public/src/worker/entry.mjs(.gleam も無い)── module は面の src/ からの道(拡張子無し)で書き、その file を置く
[exit 3 宣言の不足] server.gleam: [第 58 条 指し先の宣言] targets の FaceEntry(face: "admin", module: "edge") の面 admin の package が無い ── module を探す admin/src/ が無い。面の package を置くか、FaceEntry を消す(生成の shell.mjs を入口にする)
```

- file は面の package(生成器が見つけた面)の `src/<module>.mjs` か `src/<module>.gleam` のどちらかが在れば通す。design.v0 は拡張子を決めていない(C8 で決まれば片方に絞る)

**第 61 条**(exit 4)

```
[exit 4 宣言の矛盾] server.gleam: [第 61 条 FW の口] attached の fixture_browser の path /api/admin/_yumemi/system/crm/note が入口 admin の /api/admin/_yumemi/ の下にある ── /api/admin/_yumemi/ の下(health・live・mcp・system/… ほか)は FW の口なので、path をその外へ移す
```

- 見るもの:`routes`(`Route`・`RouteVia`)・`aliases`(Service・attached の両方)・`attached` の path が、どれかの入口の `<prefix>/_yumemi` そのものか `<prefix>/_yumemi/` の下。`pageviews` も FW の口なので含む
- 0.15.0 の reader に同じ検査は無かった(`_yumemi` を見る所は生成の front の字と `http.mjs` の照合だけ)。寄せる先が無いので新しく置いた
- 見ないもの:穴(`/api/:a/:b`)が `_yumemi` に当たる形。FW の口は route の照合より先に答える(`http.mjs` の検査 2)ので、その route が FW の口を奪うことは無い

**第 62 条**(exit 4)

```
[exit 4 宣言の矛盾] server.gleam: [第 62 条 env の名] browser の key_binding の env の名 browser-key が [A-Z][A-Z0-9_]* でない ── 英大文字で始め、英大文字・数字・_ だけで書き直す(どの指し先でも同じ名で読む)
[exit 4 宣言の矛盾] server.gleam: [第 62 条 env の名] browser の key_binding の env の名 AWS_BROWSER_KEY が Lambda の定める名(AWS_ で始まる名・_HANDLER・_X_AMZN_TRACE_ID・LAMBDA_TASK_ROOT・LAMBDA_RUNTIME_DIR・LANG・PATH・LD_LIBRARY_PATH・NODE_PATH・NODE_OPTIONS・PYTHONPATH・GEM_PATH・TZ)と重なる ── 別の名に書き直す(Lambda では値を置けないか、runtime の値に替わる)
```

- 照合する名(`targets.env_names`):入口の host(`<入口の名の大文字>_HOST`)、`browser.key_binding`、`Sealed` の KEK(`verb.kek_bindings`、生成の verb と同じ写し)、`seals` の `kek`・`previous`、`challenge` の `secret`・`provider`、`intake` の `Origins` の env、`blobs` の `store`。FW が決め打ちで読む名(`COOKIE_DOMAIN`・`DATABASE_URL`・`SECRET_HMAC` ほか)は綴りが決まっているので見ない
- 形の検査は `targets` を宣言した app 全部。Lambda の名との重なりは `Lambda` を宣言した app だけ(Workers だけの app に AWS の名を禁じる理由が無い)

## Lambda が定める env の名(写した一覧と出典)

出典:AWS Lambda Developer Guide「Defined runtime environment variables」、https://docs.aws.amazon.com/lambda/latest/dg/configuration-envvars.html#configuration-envvars-runtime (2026-11-12 に読んだ。`configuration-envvars-runtime.html` 単独の頁は中身を返さなかった)

- Reserved(21):`_HANDLER`・`_X_AMZN_TRACE_ID`・`AWS_DEFAULT_REGION`・`AWS_REGION`・`AWS_EXECUTION_ENV`・`AWS_LAMBDA_FUNCTION_NAME`・`AWS_LAMBDA_FUNCTION_MEMORY_SIZE`・`AWS_LAMBDA_FUNCTION_VERSION`・`AWS_LAMBDA_INITIALIZATION_TYPE`・`AWS_LAMBDA_LOG_GROUP_NAME`・`AWS_LAMBDA_LOG_STREAM_NAME`・`AWS_ACCESS_KEY`・`AWS_ACCESS_KEY_ID`・`AWS_SECRET_ACCESS_KEY`・`AWS_SESSION_TOKEN`・`AWS_LAMBDA_RUNTIME_API`・`LAMBDA_TASK_ROOT`・`LAMBDA_RUNTIME_DIR`・`AWS_LAMBDA_MAX_CONCURRENCY`・`AWS_LAMBDA_METADATA_API`・`AWS_LAMBDA_METADATA_TOKEN`
- Unreserved(11、Lambda が値を置くが上書きできる):`LANG`・`PATH`・`LD_LIBRARY_PATH`・`NODE_PATH`・`NODE_OPTIONS`・`PYTHONPATH`・`GEM_PATH`・`AWS_XRAY_CONTEXT_MISSING`・`AWS_XRAY_DAEMON_ADDRESS`・`AWS_LAMBDA_DOTNET_PREJIT`・`TZ`
- 止め方:`AWS_` で始まる名は頭で止め、残り 12 個(`targets.lambda_defined`)は字で止める。Unreserved も止めるのは、上書きすると runtime の振る舞い(`TZ`・`NODE_OPTIONS` ほか)が替わるため。`_` で始まる 2 つは `[A-Z][A-Z0-9_]*` の検査が先に止める

## 4 C1 のゲート 2 の P1

- **P1-1**(`worker.mjs`):`target.after` が無い(`waitUntil` の無い execution)ときは sweep を始めずに応答を返す。`target.mjs` の JSDoc「null なら始めない」に合わせた ── 「待たずに流す」を「sweep を投げっぱなしで走らせる」とは読まなかった(Workers では `waitUntil` 無しの Promise は応答の後に切られうる。送りの確かさは cron の sweep が持つ)。`yumemi_target_check.mjs` の「TypeError を投げる」を固定していた 1 行を「202 が返り sweep は始まらない」に替えた(行の数 33 は同じ)
- **P1-4**:env を包む互換の口(`envTarget`・`bound`・`targetOf`)を `target/workers.mjs` から指し先に依らない `target/env.mjs` へ移した(`git mv`、中身は名前の `workersTarget` → `envTarget` だけ)。runtime の 4 module(`http`・`runtime`・`outbox`・`cron`)は `target/env.mjs` を import する。`target/workers.mjs` は `workersTarget`(= `envTarget`)と `bound`・`targetOf` の再 export だけを持ち、import するのは Workers の殻 `worker.mjs` だけ。子の node で import の木を取り、runtime 5 module と `target/env.mjs`・`health.mjs` の木に `target/workers.mjs`・`worker.mjs`・`cloudflare:workers` が入らないことを確かめた
  - 残り:`target/env.mjs` の中身は binding の形の env の読み(`OUTBOX`・`YUMEMI_LIVE`・`RATELIMITS` ほか Workers の binding の名)で、Lambda の束にもこの読みは入る。0.15.0 の呼び方(env を渡す ★・生成物)を受けるための互換で、Lambda の殻は Target を渡すので通らない

## 5 1 字比べ

- 手順:基点 `257d8d6` を `git archive` で scratchpad に展開、`gen/fixtures/` を scratchpad に写した 1 組を入力に、基点とこの便の生成器で fixture ごとに `gleam run -m yumemi/gen -- <fixture> <out>`、`diff -r`
- 件数:**fixture 29 個、生成物 697 file(`_diagnostics.txt` を含む)、差 0。**exit code 29 個とも同じ(0 が 8・1 が 1・3 が 6・4 が 13・5 が 1)。stdout(出力先の道を除く)と stderr(`Running` の後)も 29 個とも同じ。最後の src の変更の後にもう一度回して同じ結果
- musearch の `api/` では比べていない

## 6 test

- `test/yumemi_016_c2_test.gleam` 11 本:宣言無しで何も足さない / `[Workers]` の build.mjs の全文と shell の 2 か所 / `Lambda` で build・health を書き C4b で止まり殻を書かない / 第 58 条(空・2 つ・入口に無い・file 無し・package 無し・file が在れば通る)/ 第 58 条を生成器に通した配線 / 第 61 条(routes・attached、境界の `_yumemix`、宣言無しは見ない)/ 第 62 条(形・AWS の名・Workers だけは止めない・宣言無しは見ない)/ 照合する名の出どころ / `env_name`・`lambda_name` の字 / 子の node の検査
- `test/yumemi_016_c2_check.mjs` 12 行:import の木(P1-4)/ health の 200・SELECT 1 の引数・全入口・503 error・開けない DB・2 秒で切れる(実測 1.9〜3 秒の間)・答えない method と path・空の prefix / handlers が dispatch の前に答える・他は dispatch・health 無しは 0.15.0 のまま
- `test/yumemi_016_d0_test.gleam`:C2 の行を外し、Lambda の行の字を替え、`targets` の写しを `Some(..)` / `None` に
- 生成を回す test は 4 本に絞った(1 回ごとに面の client の build が Hex を引き、rate limit を押すため)。条の文言は reader の写しに `targets.notes` を当てて見る

## 7 root の `gleam test`

- `npm ci` の前:567 passed, 13 failures(playwright・esbuild・workerd が無い 13 本。この便の test は通過)
- `npm ci` の後の 3 回:576 passed / 4 failures、580 passed / 1 failure、577 passed / 4 failures(最後の回、`build/c2-test-3.txt`)
  - Hex API の `The rate limit for the Hex API has been exceeded`:`yumemi_block_door_test.generated_shell_serves_fixed_fragments_test`・`yumemi_failure_test.generated_failure_page_serves_test`(他の回では `regenerated_fixtures_without_a_failure_page_match_test`・`yumemi_mcp_test.http_and_mcp_answer_the_same_test` も同じ理由)。どれも別の回では通っている
  - `yumemi_live_test.live_on_workerd_test`:`node test/yumemi_live_check.mjs` を単独で 2 回、`NG expiry: a token two seconds from its expiry opens` と `NG expiry: the close frame is code 4001` の 2 行。**基点 `257d8d6` の build で 2 回回しても同じ 2 行が落ちる**(同じ `node_modules`)。依頼の「失敗例」の期限の check の揺れで、この便の落ちではない。2 回目の全体の回では通っている
  - `yumemi_live2_test.live_runtime_in_browsers_test`:jitter の時間の check が 1 回落ちた。単独で 3 回回して 2 回は 48 ok(1 回は同じ jitter の 1 行)、基点は 1 回で 48 ok。2 回目の全体の回では通っている
- **4 本とも落ちずに通った 1 回の全体の回は無い。**この便の test(`yumemi_016_c2_test`・`yumemi_016_d0_test`・`yumemi_target_test`)は全部の回で通った

## README に足す文の案

> **指し先の宣言(0.16.0)。**`src/server.gleam` に `pub const targets: List(server.Target)` を書くと、生成器が版の印 `src/gen/build.mjs`(`{yumemi, input, targets}`)を書き、各入口に `<prefix>/_yumemi/health` の GET を足します。health は `SELECT 1` を 2 秒で切り、通れば 200、通らなければ 503 で、本文は `{"target","yumemi","input","db"}` だけです(認証は無く、秘密も行も載せません)。待機の側が古い版のまま眠っていないかは、health の `input` と手元の `src/gen/build.mjs` の `input` を比べて見ます。`targets` を書かなければ `[Workers]` と読み、生成物は 0.15.0 と変わりません。宣言した app では、`<prefix>/_yumemi/` の下に route を置けず(第 61 条)、宣言が読む env の名は `[A-Z][A-Z0-9_]*` で、`Lambda` を宣言したら Lambda の定める名(`AWS_` で始まる名ほか)と重ねられません(第 62 条)。`Lambda` の殻(`shell.lambda.mjs`・`targets.json`)は後の版で入ります。

## 確かめていないこと

- musearch の `api/` で 1 字比べと `targets` の宣言を回していない
- 実際の Cloudflare(workerd)の上で、生成の `shell.mjs` の health を叩いていない(`handlers` と `health.mjs` を子の node で偽の DB で確かめただけ)。生成の `shell.mjs` の import の道(`../../yumemi/yumemi/server/health.mjs`)は他の framework の import と同じ形で書いたが、生成した app を build して解いてはいない
- health の `SELECT 1` は `driver.mjs` の読みの経路(`readWithRetry`、`DATABASE_READ_TIMEOUT_MS`)を通るので、2 秒の前に読みの再試行が走りうる。2 秒で切るのは race で、裏の query は止めない
- 第 61 条:穴が `_yumemi` に当たる route(`/api/:a/:b`)と、`tail_path` の attached が `_yumemi` の下を食う形は見ていない
- 第 62 条:connector の Fetch の口・DO の binding・`media` が読む名は照合に入れていない(宣言から env の名が出ない、または Workers の binding の名)
- `release` の const(`0.16.0`)と `gleam.toml` の version の揃いは検査していない
- design.v0 は第 58 条の file の拡張子を決めていない。`.mjs` と `.gleam` の両方を通した

## ゲート 2(柏木、`71559ac..9650fe8`)

**判定:P0 無し。**所見の全文は柏木の run(`kashiwagi-20261112-050658-1829697-18604` の `last-message.md`)。claude-kashiwagi(claude-opus-5-5)で起こした ── codex-kashiwagi は model `gpt-6.1-sol` が ChatGPT の account で使えず 4 秒で落ちた。

- P2(柏木が直して commit `33af624`):第 58 条「targets が空」の案内。const を消すと build.mjs・health・条文も消えるので「[Workers] と同じ」ではない、と字を替えた。止まり方と生成物は同じ
- P1(サマリに残す):
  - P1-1 版の字 `release = "0.16.0"`(`back.gleam`)と `gleam.toml` の揃いを機械で見ていない。突き合わせる test を 1 本足す余地(今は gleam.toml が 0.15.0 なので、publish の便で足すのが合う)
  - P1-2 `input`(`back_hash`)は entry・entities・`server.gleam` の字だけを見る。Service・★・面の中身だけが古い待機の側は同じ `input` を返す。design どおりだが、C4b の `targets.json` の前に鷹野さんの判断が要る
  - P1-3 health は認証無し・host の照合の前で、GET ごとに `SELECT 1` を 1 本流す(上限無し)。isolate ごとに結果を短く覚える余地。2 秒で切った後の裏の query は止めない
  - P1-4 `target/env.mjs` は Workers の binding の読みそのまま。Lambda で生の env が `targetOf` に届くと `limit` が全部通し outbox も無しになる。C4a・C4b で Target だけが runtime に届く形を保つか、env の道を Lambda で閉じる
  - P1-5 第 62 条で後に足すもの:B10 の `SystemCall` が Lambda で読む `<SYSTEM>_URL`。AWS は名を 2 字以上と定めるが `[A-Z][A-Z0-9_]*` は 1 字を通す
- 柏木の確かめ:AWS の頁を読み直して一覧が字で一致(Reserved 21・Unreserved 11)。頁は `AWS_` の頭を予約とは書いていない(頭で止めるのは BRIEF の決め)。musearch の `api/src/server.gleam` に `_yumemi` の path は無く、key_binding は `MB_KEY`
- P2 の後に root の `gleam test` は回し直していない(柏木が build した `yumemi_016_c2_test` の reader の条の 6 本と生成の 3 本を node で直に呼んで ok)

## ゲート 2 の受け(鷹野[PDM]、2026-11-12)

ゲート 2 は真壁が自分で起こした(BRIEF の「終端で柏木のゲート 2 を 1 回通す」を真壁への指示と読んだ。以後の BRIEF は「ゲートは鷹野が起こす」と書く)。codex の経路は model の不一致で落ち、claude の経路(Opus 5.5 xhigh)で回った所見を受ける。所見の全文は `briefs/gate2-yumemi-016-c2.md`。P0 無し。

- P1-2 の裁定(鷹野):health の `input` は宣言の字だけでなく、back の生成物と ★ の中身まで含めた hash にする。待機の側が Service や ★ の古いまま眠るのを見分けるため。C4b の便で `targets.json` と一緒に入れる
- P1-1(版の字と `gleam.toml` の突き合わせの test)は publish の便 P1 で、P1-4(Lambda で生の env を閉じる)は C4a で、P1-5(`<SYSTEM>_URL` と名の 2 字以上)は B10 と C4b で

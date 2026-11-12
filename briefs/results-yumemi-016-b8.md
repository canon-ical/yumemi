# results yumemi-016-b8 ── 人の確かめ(`Challenge`・`Challenged`)、P0001 の業務の失敗の status

真壁[IM]、2026-11-12。branch `impl/016-b8`、基点 `35c1ac0`(BRIEF `f4c9645`)。

## 1〜7 の充足

| 項 | 充足 | どこ |
|---|---|---|
| 1 `Challenge` の生成・待ちの行を外す | 済 | `gen/reader/server.gleam`(B8 の行を外した)、`gen/emit/http.gleam`(`const challenge={field,secret,provider}` と `http({..,challenge})`、宣言の無い app には書かない) |
| 2 要件 `Challenged(action)` | 済 | `server/http.mjs` の `takeChallenge`(検査 8)・`challenged`(検査 10)、`gen/reader/cms.gleam`(第 70 条) |
| 3 閉じる側 | 済 | `challenged` の `closed`(503 `upstream_unavailable`、connector `challenge`、log 1 行) |
| 4 送り先・env の表 | 済 | siteverify は global の `fetch`(`t` の外、両指し先で同じ)。env の表は D0 の `targets.env_rows` に既に在り、fixture の `targets.json` と `shell.lambda.mjs` の `secrets` に出ることを test で見た |
| 5 B2b の P1-1 | 済 | `server/http.mjs` の `failure` の `status` の 1 行、`emit/manual_verb.gleam` の頭の注記 |
| 6 test | 済 | `test/yumemi_016_b8_test.gleam`(13 本)・`test/yumemi_016_b8_check.mjs`(68 件)・fixture `gen/fixtures/challenge` |
| 7 root の test | 829 passed・0 failures(module ごとに回した、下の「7」) | `build/b8-test-{1,2,3}.txt`・`build/b8-rerun.txt`・`build/b8-fw.txt` |

### 2 入口の振る舞い

- **token の取り出し(検査 8 `decode`)**:要件に `Challenged` を持つ Service の要求だけ、本文の JSON(MCP は `arguments`)から欄 `challenge.field` を外す。外した token は closure の `WeakMap`(要求 → token)に置き、`s` に載せない ── ★ の hook(`args_before`・`judge` ほか)、`s.rawArgs`(冪等の `request_hash`)、Args、log のどれにも届かない。`Challenged` の無い Service は欄を触らない
- **siteverify(検査 10 `execute`)**:冪等の記録の引き(`idempotentReplay`)の後・Service の `invoke` の前。port の Service は port の前。要件の検査(検査 9)より後に置いたのは、403 の要求で token を使い潰さないためと、**同じ `Idempotency-Key` の送り直しが使い済みの token(`timeout-or-duplicate`)でも記録した応答を返す**ため(Service は走らない)
- 送り:`POST`、form `secret`・`response`、`AbortSignal.timeout(5000)`。`remoteip` は送らない(musearch と同じ)
  - `turnstile` → `https://challenges.cloudflare.com/turnstile/v0/siteverify`
  - `recaptcha` → `https://www.google.com/recaptcha/api/siteverify`
- 400 `invalid_argument`(field は `challenge.field`)と log `{"yumemi":"challenge.rejected","service","provider","reason"}` の 1 行:token が無い・空・文字列でない・2048 字を超える(siteverify を呼ばない、reason `token_missing`)、`success:false`(`token`)、`action` が違う(`action`)、hostname が入口の host の集合に無い(`hostname`)、reCAPTCHA の score が 0.5 より下か無い(`score`)
- hostname:`s.hosts`(検査 1 が全入口の `<NAME>_HOST` を `t.vars` で読んだ並び)と、小文字・`:port` を外して比べる
- **reCAPTCHA の score の下限 0.5 は私が決めた**(Google の既定の目安)。宣言の欄は足していない。v2 の鍵は `action` も `score` も返さないので、本番の reCAPTCHA は v3 の鍵が要る。下限を宣言に持たせるかは鷹野さんの判断
- `Challenged` の Service を数える口(`ToService`)が呼ぶ形は、`unmetRequirement` が満たさないと読む(event は token を運ばない)── 黙って落ちる

### 試験用の鍵(musearch の形に揃えた)

musearch は site key(`TURNSTILE_SITE_KEY`)で見分けていたが、yumemi の宣言は秘密しか持たないので**秘密で見分ける**。

- Turnstile:秘密が `/^[123]x0{10,}/`(Cloudflare の公式のダミーの秘密 `1x…AA`・`2x…AA`・`3x…AA`)
- reCAPTCHA:秘密が Google の公開の試験用の秘密 `6LeIxAcTAAAAAGG-vFI1TnRWxMZNFuojJ4WifJWe`
- 試験用の鍵のときだけ、hostname を見ず(Turnstile は `example.com`、reCAPTCHA は `testkey.google.com` を返す)、応えに `action` が無くても通し、reCAPTCHA の score も見ない。`action` が在って違えば断る。`success:false`(`2x…` の鍵)は断る
- 本番の env に試験用の秘密を置くと全部通る。musearch の site key の形と同じ穴で、log は出していない(r2 で塞いだ:試験用の秘密は vars `YUMEMI_CHALLENGE_TEST=1` の指し先でだけ認め、無ければ 503 `key`。下の「r2」)

### 3 閉じる側

503 `{"code":"upstream_unavailable","connector":"challenge"}` と log `{"yumemi":"challenge.unavailable","service","provider","reason"}` の 1 行。`provider` は知っている名(`turnstile` / `recaptcha`)のときだけ、知らない値は null(env の値を出さない)。token・秘密・例外の文言は出さない。

| 場合 | reason |
|---|---|
| fetch が投げた(不通) | `unreachable` |
| 5 秒の timeout | `timeout` |
| 2xx でない応え | `status_<n>` |
| JSON でない・`success` が真偽値でない | `unreadable` |
| `missing-input-secret`・`invalid-input-secret`・`bad-request`・`internal-error` | `key` |
| 秘密が無い・空 / `t.secret` が投げた | `secret_missing` / `secret_unreadable` |
| `provider` の env が無い / 知らない名 | `provider_missing` / `provider_unknown` |
| spec に `challenge` が無いのに `Challenged`(生成器が第 70 条で止めるので、手の spec だけ) | `undeclared` |

connector の名は musearch の `turnstile` でなく `challenge` にした(業者を env で替えるので名に業者を出さない)。面の側が `connector` を見ていれば U-B8 で合わせる。

### 5 P0001 の status ── 決め

**`error.status` が先に付いていればそれを優先する。**無ければ P0001 の業務の失敗は `failureStatus(service, 符号)`(`failures.services` → `failures.status` → ★ `failure_status` → 422)。

- 理由:driver(`driver.mjs`)は P0001 に `status` を付けないので、確かめ(B2b の `checks`)の RAISE は常に表を引く。`status` が付いているのは ★ が自分で付けて投げたものだけで、★ の明示を表で上書きしない(422・400 の業務の失敗と同じ扱い)
- 変わったのは `http.mjs` の `failure` の `status` の 1 行。test は check `p0001`(6 件):`failures.status`・`ServiceStatus`・★ `failure_status`・表も hook も無ければ 422・先の status が勝つ・符号でない文言は 503 のまま。BRIEF の「表に `ServiceStatus` を置いた確かめの落ちが表の status になる」は 2 件目(410)
- `emit/manual_verb.gleam` の頭の注記の「status は今は 422 固定。B13 の `failures` の表を引く形は B9 の merge の後」を「`failures` の表 → ★ `failure_status` → 422、0.16.0 B8」に直した

## 条の番号

**第 70 条を使った(r1 は第 68 条、r2 で鷹野さんの指示により B1a が 68・C9 が 69 を取る順に振り直した)。並ぶ便(F1)も番号を取るので、merge の順で振り直す。**振り直す所は `gen/reader/cms.gleam` の `challenge_notes`(doc と文言の 3 か所の `(第 70 条)`)と `test/yumemi_016_b8_test.gleam`・`test/yumemi_016_d0_test.gleam` の期待の文の末尾。

第 70 条(exit 4、宣言の矛盾):
- 要件 `Challenged` があるのに `challenge` の宣言が無い
- `action` が文字列の literal でない・英数字と `_` の 32 字までの名でない(Turnstile と reCAPTCHA の両方に通る字。r1 は `-` も許していた、r2 で外した)
- `Challenged` を読みの Service に置いた(token は本文で運ぶ。GET の query に置くと URL と access log に残る)
- `challenge.field` が `Challenged` の Service の Args の欄と同じ名
- `challenge.field` が `[a-z_][a-z0-9_]*` の名でない

`secret`・`provider` の env の名の形は既存の第 62 条が見る(D0 から)。

## 生成器の他の差

- `gen/reader/cms.gleam`:`Requirement` の `kind` に `Challenged` の `action` を入れる(`kind` → `action` → 位置の引数の順)。`Challenged` の B8 の待ちの行(exit 1)を外した。使わなくなった `server_reader` の import を外した
- `gen/reader/server.gleam`:待ちの表から B8 の 1 行だけを外した(他の行・注記は触っていない)
- `require.gleam`:`Challenged` の doc に 400・503 を 1 行
- `test/yumemi_016_d0_test.gleam`:待ちの行から B8 を外し 12 → 11、`each_word_alone` の `challenge` を「止まらない」、`challenged_requirement_is_pending_test` を第 70 条の期待(業者の宣言が無い)に替えて `challenged_requirement_needs_a_challenge_test` に

## 生成物の差

- **宣言しない fixture は基点と同じ**:基点 `35c1ac0` の `git archive` を scratch に置いて `gleam build`(`build/packages` は作業木から写した)、`gen/fixtures/` の top の 30 app(`challenge` を除く、`src/` のある dir)を両方の生成器で別の出力の dir へ生成し、出力の木と診断(path と時間を正規化)を比べた → **出力の 859 file の `diff -r` が 0 行、診断の差 0、exit code は 30 とも同じ**(0 が 13、1 が 1、3 が 2、4 が 13、5 が 1)(`build/b8-golden.txt`)
  - 1 回目は今の生成器の article だけ Hex の rate limit で exit 1(client の build)。article を単独で回し直して exit 0、差 0
  - 面の `node_modules/.bin/esbuild` は比べの間だけ article・cms の `public` に symlink した(後で外した。下の「7」)
- committed fixture の生成物は変えていない
- **新しい fixture `gen/fixtures/challenge`**(notes の ★ を写し、`server.gleam` に `targets = [Workers, Lambda(faces: [])]` と `challenge = Challenge(field: "challenge", secret: "CHALLENGE_SECRET", provider: "CHALLENGE_PROVIDER")`、`note_create` に `requires = [Challenged(action: "note_create")]`)。`gleam run -m yumemi/gen -- gen/fixtures/challenge gen/fixtures/challenge` で生成して commit(exit 0)。宣言の差が出る生成物:
  - `src/gen/http_runtime.mjs`:`const challenge={field:'challenge',secret:'CHALLENGE_SECRET',provider:'CHALLENGE_PROVIDER'};` と `http({..,challenge})`
  - `src/gen/targets.json` の env の表:`CHALLENGE_SECRET`(secret、app、「challenge の secret」)・`CHALLENGE_PROVIDER`(vars、app、「challenge の provider」)
  - `src/gen/shell.lambda.mjs` の `secrets` の先頭に `CHALLENGE_SECRET`
  - test `regenerated_fixture_matches_test` が 6 file(`http_runtime.mjs`・`registry.mjs`・`targets.json`・`shell.lambda.mjs`・`shell.mjs`・`build.mjs`)の再生成と byte 一致を見る

## test

- 新規 `yumemi_016_b8_test`:**13 passed・0 failures**(`build/b8-test-2.txt`)
  - 生成:`challenge_is_generated_test`・`regenerated_fixture_matches_test`・`undeclared_app_has_no_challenge_test`(notes の `http_runtime.mjs` が committed と同じで `challenge` の字を持たない)
  - 第 70 条:宣言が無い・action の形(空白・literal でない・33 字、32 字は通る)・読みの Service・field が Args と重なる・field の形
  - 入口(子の node、`yumemi_016_b8_check.mjs`、計 68 件 ok):`pass` 25(両業者 × 通る/断る/使い済み/action 違い/action 無し/hostname 違い/入口の host(大小・port)、score、試験用の鍵 4)、`closed` 21(両業者 × 不通・timeout・5xx・読めない・success 無し・鍵の誤りの code 3 つ、秘密が無い・読めない、業者の名が無い・知らない、閉じた間 Service が走らない)、`token` 12(Args・`rawArgs`・`s`・★ の hook・log 3 通り・token の形 4・MCP の arguments)、`switch` 1(同じ spec で env の値を替えると送り先が替わる)、`plain` 3、`p0001` 6
  - mutation:P0001 の行を基点に戻すと `p0001` が 3 件 NG、欄を外さない形にすると `token` が 3 件 NG(戻して全部 ok)
- `yumemi_016_d0_test`:7 passed・0 failures

## 7 root の test

- 1 回の `gleam test` は B9 で 590 秒を超えたので、B9・C4b と同じく module を子の node で 1 つずつ回した(`*_test` を順に呼ぶ)。`yumemi_test.main` の頭の framework の検査は gleeunit を外した写しで回した:`Framework checks passed: 25 groups`(`build/b8-fw.txt`)
- 1 回目:819 passed・10 failures(k1a 5・y0 1・block_door 1・failure 2・live2 1)。**原因は私が golden の比べのために置いた `gen/fixtures/{article,cms}/public/node_modules/.bin/esbuild` の symlink**で、test が写しに同じ symlink を張ろうとして「already exists」で落ちていた(k1a の 1 件で確かめた)。symlink を外して 5 module を回し直し:k1a 26/0・y0 4/0・block_door 6/0・failure 6/0・live2 16/0(`build/b8-rerun.txt`)
- 合わせて **829 passed・0 failures**(53 module)。基点の 815 passed・1 failure に、新規 13 本と、基点で落ちていた `live_on_workerd_test`(今回は通った)の 1 本。Hex の rate limit で落ちた test は無い
- 作業木の root に `node_modules` が無かったので `npm ci` した(gitignore の外には出ていない。workerd の postinstall は走っていないが `node_modules/workerd/bin/workerd` は在り、live の test は通った)

## README に足す文の案

Requirements の節(`Declared` / `Consented` の箇条の後):

> - **`Challenged(action)`** (0.16.0) admits a request only after a human check. The provider is declared once in `src/server.gleam` as `pub const challenge: server.Challenge = Challenge(field:, secret:, provider:)`: `field` is the JSON body field that carries the widget's token, `secret` the secret holding the siteverify key, and `provider` the env var whose value picks the provider (`turnstile` for Cloudflare Turnstile, `recaptcha` for Google reCAPTCHA v3). Because the provider is an env value, each target can use its own (rule 62): a Lambda target can run on `recaptcha` while Cloudflare is down. The runtime takes the token out of the body before the arguments are decoded, so it never reaches the Service, its arguments, the idempotency hash or the logs, and posts it to the provider after the idempotency lookup and before the Service runs (a retry with the same `Idempotency-Key` replays the stored response). A token that fails, was issued for another `action`, or was issued on a host that is not one of the app's entry hosts is `400 {"code":"invalid_argument","field":<field>}` (reCAPTCHA also needs a score of 0.5 or more). If the provider cannot be reached, times out, answers something unreadable or says the key is wrong, or the secret or the provider value is missing or unknown, the request is refused with `503 {"code":"upstream_unavailable","connector":"challenge"}` and one log line without values. The providers' published test secrets are accepted only on a target whose `YUMEMI_CHALLENGE_TEST` var is `1`: there they skip the hostname check (and reCAPTCHA's score) and accept an answer without `action`, and each pass logs one `challenge.test_key` line; without the var a test secret is refused with the same 503. Never put a test secret or `YUMEMI_CHALLENGE_TEST` on a production target: together they let any token through. `Challenged` stops with exit 4 (rule 70) without a `challenge`, with an `action` that is not a literal of up to 32 letters, digits or `_` (the characters both Turnstile and reCAPTCHA accept), on a read Service, or when `field` collides with the Service's arguments.

Failures の節(`failures` の箇条の末尾):

> A PostgreSQL `RAISE` (SQLSTATE P0001) business failure, such as a failed `checks` statement of a hand-written verb, reads the same table (0.16.0): `ServiceStatus`, then `Status`, then the `failure_status` hook, then 422.

## 確かめていないこと

- 本物の siteverify(Cloudflare・Google)へは送っていない。応えの形(試験用の鍵が `action` を返さない、hostname が `example.com` / `testkey.google.com`)は musearch の実測の注記と公開の文書に拠った。reCAPTCHA の試験用の鍵の応えは見ていない
- Lambda の指し先で global の `fetch` が siteverify に届くか(VPC の外への出口)は回していない。Workers も偽の fetch でしか見ていない
- musearch の申告の口 `POST /api/browser/adult` は attached の `declare` の役で Service でないので、`Challenged` を置けない。U-B8 で `turnstile.mjs` を消すには、attached の役に確かめを足すか、★ `before`(B7)で持つかの決めが要る(この便は Service の要件だけ)
- 面の widget(`action` を render に渡す、`field` の欄で送る)は触っていない(列 F・kit の窓)
- `gleam test` を 1 回の run で通しきってはいない(module ごとに分けて回した)
- 数える口の `ToService` が `Challenged` の Service を指す形は、`unmetRequirement` で落ちる読みのコードだけで、test は書いていない

## r2(鷹野の裁定 P1-1〜P1-3・P2-1・P2-2、追加の条の振り直し)

基点 `7c06c74`(BRIEF r2)。P1-4(U-B8 の申し送り)は触っていない。

| 項 | 状態 | 所 |
|---|---|---|
| P1-1 試験用の秘密は印のある指し先だけ | 済 | `server/http.mjs` の `challenged`、`gen/targets.gleam` の `env_rows`、fixture `challenge` の `targets.json` |
| P1-2 action は英数字と `_` だけ | 済 | `gen/reader/cms.gleam` の `action_name` と文言・doc |
| P1-3 順の test | 済 | check `order`(5 件) |
| P2-1 `http.mjs` の頭の注記 | 済 | `challenge` の箇条 |
| P2-2 README の案の警告 | 済 | 上の「README に足す文の案」を書き替えた(r1 の節の中) |
| 追加:条の振り直し(第 68 条 → 第 70 条) | 済 | src・test・results。下に grep |

### P1-1 試験用の秘密

- 判定は `provider.test(secret)`(r1 と同じ秘密の見分け)かつ `varsOf(s,'YUMEMI_CHALLENGE_TEST')==='1'`。**印が無い(`1` 以外も)のに試験用の秘密なら、siteverify へ送らず 503 `upstream_unavailable`(connector `challenge`)と log `{"yumemi":"challenge.unavailable",service,provider,"reason":"key"}` の 1 行。**見る順は秘密が読めた直後で、token の形より先(閉じる側を先に、`secret_missing` と同じ並び)
- 印があって試験用の秘密で通したときは、全部の確かめの後に `{"yumemi":"challenge.test_key","service":…,"provider":…}` の 1 行(`reason` は無い)。断ったとき(action 違い・`2x…` の鍵)は出さない
- 印は本物の秘密の確かめを緩めない(hostname・score は見る。test で確かめた)
- env の表:`YUMEMI_CHALLENGE_TEST`(vars)は名が決め打ちなので、`targets.env_rows` を「宣言の名(`declared_env_rows`、第 62 条が見る)+ 宣言があるときだけの決め打ちの名」に分けた。`env_names`(第 62 条)は宣言の名だけのままで、`yumemi_016_c2_test` の期待は変わらない
- 表の行の注は `EnvRow.note` でなく `source` に書いた(「challenge の試験の印(任意、1 のときだけ業者の公開の試験用の秘密を認める。本番に置かない)」)。`note` に置くには `emit/lambda.gleam` を触る(r1 の file の外)ので、`ISOLATE_MARKER` の行と同じく出どころの字に入れた。`by` は `app`(`env_rows` の行は全部 `app` になる)。framework の表(`framework_env`)に入れると宣言しない app の `targets.json` も全部変わるので、宣言した app だけに出す形にした
- fixture `challenge` を再生成(`gleam run -m yumemi/gen -- gen/fixtures/challenge gen/fixtures/challenge`、exit 0、37 file)。差は `targets.json` の 1 行(6 行)だけ

### P1-2 action の字

`action_name` の字から `-` を外した(英数字・`_`、1〜32 字)。文言は「英数字・_ の 32 字までの名でない(Turnstile と reCAPTCHA の両方の widget に載らない)」。test に `note-create` が exit 4 で止まる 1 件を足した。reCAPTCHA の action の字の制約は鷹野さんの裁定に従った(私も本物の文書は引いていない)

### P1-3 順の test(check `order`)

記録の DB を Map の偽(`framework/idempotency_find`・`framework/idempotency_repair`)にして、`Idempotency-Key` 付きで送る。
- 1 本目:siteverify 1 回、Service 1 回、記録 1 行
- 同じ鍵・同じ token(siteverify は `timeout-or-duplicate` を返す偽):200、`idempotency-replayed: true`、本文は 1 本目と同じ、**siteverify 0 回**、Service は走らない
- 同じ鍵・別の token:同じく記録の応答(token は hash に入らない)
- 別の鍵で 1 本目が 400(token の誤り):記録は増えない。同じ鍵・新しい token の 2 本目:200、replayed でない、siteverify は新しい token で 1 回、Service が走る

### P2-1 注記

`http.mjs` の頭の `challenge` の箇条を「秘密と vars `YUMEMI_CHALLENGE_TEST` で見分ける」に直し、hostname・action・reCAPTCHA の score を見ないこと、印が無ければ 503 `key`、通したら `challenge.test_key`、本番に置かないことを書いた。「musearch と同じ」は消した

### 条の振り直し

鷹野さんの指示で B1a が第 68 条、C9 が第 69 条、B8 が**第 70 条**。替えた所:`gen/reader/cms.gleam`(doc 1・文言 2)、`test/yumemi_016_b8_test.gleam`(期待の文 7・見出し 1・絞りの関数の字 1、関数名も `clause_68` → `clause_70`)、`test/yumemi_016_d0_test.gleam`(doc 1・期待の文 1)、この results(r1 の節の本文と README の案の `rule 68` → `rule 70`)。results に残る「第 68 条」は 65 行目の「r1 は第 68 条」の経緯の 1 か所だけ。

`grep -rn '第 [67][0-9] 条' src test`(92 行。番号ごと:60 が 3・61 が 5・62 が 10・63 が 17・64 が 10・65 が 19・66 が 11・67 が 9・**70 が 14**、68・69 は 0):

```
src/yumemi/server.gleam:385:/// env の名(値は `turnstile` / `recaptcha`)。業者を宣言でなく env で選ぶのは、指し先ごとに値を替えるため(第 62 条)
src/yumemi/gen/reader.gleam:509:/// 第 64 条 生成の key.gleam の名(exit 4、B3 のゲート 2 の P1-5)。`src/gen/key.gleam` は key が値型 1 つの
src/yumemi/gen/reader.gleam:569:            text: "src/gen/key.gleam: [第 64 条 生成の key.gleam の名] "
src/yumemi/gen/targets.gleam:9://// - 第 61 条 `<prefix>/_yumemi/` の下は FW のもの(exit 4):route・alias・attached の path が、どれかの入口の
src/yumemi/gen/targets.gleam:12://// - 第 62 条 env の名は全指し先で 1 つ(exit 4):宣言が読む env の名が `[A-Z][A-Z0-9_]*` でない。`Lambda` を宣言した
src/yumemi/gen/targets.gleam:402:// ── 第 61 条 ────────────────────────────────────────────────────────────────
src/yumemi/gen/targets.gleam:460:// ── 第 62 条 ────────────────────────────────────────────────────────────────
src/yumemi/gen/targets.gleam:470:/// FW が決め打ちの名で読む env(`challenge` の試験の印、0.16.0 B8)も足す ── 名は決まっているので第 62 条は見ない。
src/yumemi/gen/emit/manual_verb.gleam:16://// 第 63 条 手書きの verb の口(exit 4、SQL の file が無いのは exit 3):`service` が宣言に無い、同じ Service に
src/yumemi/gen/emit/manual_verb.gleam:61:/// Entity かは第 63 条が `keyed` で見る)
src/yumemi/gen/emit/manual_verb.gleam:169:/// 写しの表の型の字(第 63 条の文言に並べる)。`keyed` は生成の key の在る Entity の型名
src/yumemi/gen/emit/manual_verb.gleam:539:// ── 第 63 条 ────────────────────────────────────────────────────────────────
src/yumemi/gen/emit/manual_verb.gleam:541:/// 第 63 条。`app_queries` は app の `db/queries/**`(道は `.sql` 無し)、`keyed` は生成の key の在る Entity の型名
src/yumemi/gen/emit/manual_verb.gleam:839:  "server.gleam: [第 63 条 手書きの verb の口] "
src/yumemi/server/http.mjs:44:// route の宣言がその Service を名指すのは生成器が止める(第 66 条)
src/yumemi/gen/emit/verb.gleam:2821:/// app の `Sealed` の欄が読む KEK の env の名(重ねない)。第 62 条の照合が使う(0.16.0、yumemi-016-c2)。
src/yumemi/gen/emit/http.gleam:164:  // 失敗の符号と status・制約名と符号(0.16.0 B13、`failures`)の止め(第 65 条)と、数える口の Service の route(第 66 条)
src/yumemi/gen/emit/http.gleam:499:/// `status` より先に効く)、`constraints` は DB の制約名 -> 符号。並びは宣言の順。名と符号の形は第 65 条が見てある
src/yumemi/gen/emit/http.gleam:552:/// 第 65 条 失敗の符号と status の宣言(exit 4):status が 400〜599 の外、`ServiceStatus` の Service が無い、同じ符号の
src/yumemi/gen/emit/http.gleam:616:            <> " が 400〜599 の外(第 65 条)",
src/yumemi/gen/emit/http.gleam:626:            <> "\" が [a-z][a-z0-9_]* でない(第 65 条、業務の失敗の綴り)",
src/yumemi/gen/emit/http.gleam:633:              False -> [declared <> "の Service が無い(第 65 条)"]
src/yumemi/gen/emit/http.gleam:641:                declared <> "の制約名が SQL の素の識別子でない(第 65 条)",
src/yumemi/gen/emit/http.gleam:646:                <> "の制約名が 63 byte を超える(第 65 条、PostgreSQL は識別子を 63 byte で切る)",
src/yumemi/gen/emit/http.gleam:657:      "http: failures の Status(code: \"" <> code <> "\")が 2 つ以上ある(第 65 条)"
src/yumemi/gen/emit/http.gleam:664:      <> "\")が 2 つ以上ある(第 65 条)"
src/yumemi/gen/emit/http.gleam:667:      "http: failures の Constraint(name: \"" <> name <> "\")が 2 つ以上ある(第 65 条)"
src/yumemi/gen/emit/http.gleam:684:/// 第 66 条 数える口の Service は route を持たない(exit 4):門の `pageview` が `ToService` で指す Service を、`routes` の
src/yumemi/gen/emit/http.gleam:703:      <> " を名指している ── 数える口の Service は受け口だけが呼び、route を持たない(第 66 条)"
src/yumemi/gen/emit/lambda.gleam:262:/// app の宣言が読む名(第 62 条と同じ表)と、framework が決め打ちで読む名。同じ名は先の行(app の宣言)を残す。
src/yumemi/gen/gear.gleam:18://// 警告(C4b、第 60 条)も同じ `workers_parts` を呼ぶ。
src/yumemi/gen/gear.gleam:128:/// Workers の部品だけ(`cloudflare:*` の import を含む)を `#(行, 字)` で。app の ★ の警告(第 60 条)が呼ぶ。
test/yumemi_016_b13_test.gleam:2://// Service を route の表から外すこと(第 66 条)、B15b のゲート 2 の P1(browser の鍵の log・`Origins` の比べと log・
test/yumemi_016_b13_test.gleam:105:/// 第 65 条:status の幅の外・無い Service・同じ宣言が 2 つ・符号と制約名の綴りは、宣言の矛盾(exit 4)。
test/yumemi_016_b13_test.gleam:115:  says(lines, "Status(code: \"moved\")の status 302 が 400〜599 の外(第 65 条)")
test/yumemi_016_b13_test.gleam:119:    "ServiceStatus(service: \"note_edit\", code: \"big\")の status 600 が 400〜599 の外(第 65 条)",
test/yumemi_016_b13_test.gleam:124:    "ServiceStatus(service: \"no_such\", code: \"x\")の Service が無い(第 65 条)",
test/yumemi_016_b13_test.gleam:127:  says(lines, "Status(code: \"dup\")が 2 つ以上ある(第 65 条)") |> should.be_true
test/yumemi_016_b13_test.gleam:130:    "ServiceStatus(service: \"note_edit\", code: \"twice\")が 2 つ以上ある(第 65 条)",
test/yumemi_016_b13_test.gleam:133:  says(lines, "Constraint(name: \"note_key\")が 2 つ以上ある(第 65 条)")
test/yumemi_016_b13_test.gleam:143:  says(lines, "の制約名が 63 byte を超える(第 65 条") |> should.be_true
test/yumemi_016_b13_test.gleam:204:// ── 生成:数える口の Service の route(第 66 条)─────────────────────────────
test/yumemi_016_b13_test.gleam:250:  says(lines, "第 66 条") |> should.be_false
test/yumemi_016_b13_test.gleam:261:    "routes の POST /api/pv が門の pageview(public)の数える口の Service page_resolve を名指している ── 数える口の Service は受け口だけが呼び、route を持たない(第 66 条)",
test/yumemi_016_b13_test.gleam:274:    "aliases の pv_alt が門の pageview(public)の数える口の Service page_resolve を名指している ── 数える口の Service は受け口だけが呼び、route を持たない(第 66 条)",
test/yumemi_016_b13_test.gleam:284:  says(lines, "第 66 条") |> should.be_false
src/yumemi/gen/reader/cms.gleam:183:/// 人の確かめ(0.16.0 B8、第 70 条)。要件 `Challenged(action)` は業者の宣言 `challenge` を要し、`action` は業者が
src/yumemi/gen/reader/cms.gleam:196:              <> "\" が [a-z_][a-z0-9_]* の名でない(第 70 条)",
src/yumemi/gen/reader/cms.gleam:254:      |> list.map(fn(text) { Note(stop.Conflict, text <> "(第 70 条)") })
src/yumemi/gen/reader/server.gleam:1264:/// 第 67 条 面は数える口の Service を呼ばない(exit 4、0.16.0 B9 ── B13 のゲート 2 の P1-2):どこかの面の門の `pageview` が
src/yumemi/gen/reader/server.gleam:1267:/// route は生成を通っても実行時に 404 になる。route の宣言の側は第 66 条(`emit/http.gleam`)が止める。
src/yumemi/gen/reader/server.gleam:1294:          <> " を呼んでいる ── 数える口の Service は受け口だけが呼び、api の route を持たない(実行時に 404、第 67 条)",
test/yumemi_016_b2b_test.gleam:61:// ── 第 63 条・第 64 条 ────────────────────────────────────────────────────────
test/yumemi_016_b2b_test.gleam:134:const c63 = "[exit 4 宣言の矛盾] server.gleam: [第 63 条 手書きの verb の口] "
test/yumemi_016_b2b_test.gleam:179:    "[exit 3 宣言の不足] server.gleam: [第 63 条 手書きの verb の口] "
test/yumemi_016_b2b_test.gleam:345:const c64 = "[exit 4 宣言の矛盾] src/gen/key.gleam: [第 64 条 生成の key.gleam の名] "
test/yumemi_016_b2b_test.gleam:376:/// 第 64 条は key.gleam を出す app(`server.gleam` を宣言した app)だけに当てる(B2a のゲート 2 の P2-1)
src/yumemi/gen.gleam:260:  // 生成の key.gleam を書く Entity(第 63 条の `Key(<Entity>)`・第 64 条は同じ判定を引く、B2a のゲート 2 の P1-2)
src/yumemi/gen.gleam:306:      // 0.16.0 B9:面が数える口の Service を呼ぶ形(第 67 条)
src/yumemi/gen.gleam:328:      // 0.16.0:手書きの verb の口(第 63 条)と生成の key.gleam の名(第 64 条)。宣言の無い app は 1 行も出さない
test/yumemi_016_b2a_test.gleam:1://// 0.16.0 B2a ── 手書きの SQL の verb の口(`server.verbs` の `ManualVerb`)、第 63 条(口の宣言)・第 64 条(生成の
test/yumemi_016_b2a_test.gleam:55:// ── 第 63 条・第 64 条 ────────────────────────────────────────────────────────
test/yumemi_016_b2a_test.gleam:105:const c63 = "[exit 4 宣言の矛盾] server.gleam: [第 63 条 手書きの verb の口] "
test/yumemi_016_b2a_test.gleam:175:    "[exit 3 宣言の不足] server.gleam: [第 63 条 手書きの verb の口] verbs の ManualVerb(service: \"note_edit\", name: \"touch\") の SQL が無い: db/queries/note_edit/nowhere.sql ── $1 から args の並びの順に穴を書いて置く",
test/yumemi_016_b2a_test.gleam:206:/// `lock`・`checks` は便 B2b で入り、待ちの行は出ない(SQL の無い `checks` の止めは第 63 条、`yumemi_016_b2b_test`)
test/yumemi_016_b2a_test.gleam:249:const c64 = "[exit 4 宣言の矛盾] src/gen/key.gleam: [第 64 条 生成の key.gleam の名] "
test/yumemi_016_c2_test.gleam:78:    || string.contains(line, "[第 61 条")
test/yumemi_016_c2_test.gleam:79:    || string.contains(line, "[第 62 条")
test/yumemi_016_c2_test.gleam:288:    "[exit 4 宣言の矛盾] server.gleam: [第 61 条 FW の口] routes の note_list の path /api/_yumemi/live が入口 public の /api/_yumemi/ の下にある ── /api/_yumemi/ の下(health・live・mcp・system/… ほか)は FW の口なので、path をその外へ移す",
test/yumemi_016_c2_test.gleam:289:    "[exit 4 宣言の矛盾] server.gleam: [第 61 条 FW の口] attached の fixture_browser の path /api/admin/_yumemi/system/crm/note が入口 admin の /api/admin/_yumemi/ の下にある ── /api/admin/_yumemi/ の下(health・live・mcp・system/… ほか)は FW の口なので、path をその外へ移す",
test/yumemi_016_c2_test.gleam:305:/// notes の fixture の server を `text` に替えて読み、第 62 条の行だけ。
test/yumemi_016_c2_test.gleam:321:    "[exit 4 宣言の矛盾] server.gleam: [第 62 条 env の名] browser の key_binding の env の名 browser-key が [A-Z][A-Z0-9_]* でない ── 英大文字で始め、英大文字・数字・_ だけで書き直す(どの指し先でも同じ名で読む)",
test/yumemi_016_c2_test.gleam:331:    "[exit 4 宣言の矛盾] server.gleam: [第 62 条 env の名] browser の key_binding の env の名 AWS_BROWSER_KEY が Lambda の定める名(AWS_ で始まる名・_HANDLER・_X_AMZN_TRACE_ID・LAMBDA_TASK_ROOT・LAMBDA_RUNTIME_DIR・LANG・PATH・LD_LIBRARY_PATH・NODE_PATH・NODE_OPTIONS・PYTHONPATH・GEM_PATH・TZ)と重なる ── 別の名に書き直す(Lambda では値を置けないか、runtime の値に替わる)",
src/yumemi/gen/gear_ffi.mjs:11:// - `scan_js`・`workers_parts` は app の ★ の警告(C4b、第 60 条)も呼ぶ
test/yumemi_016_b9_test.gleam:2://// 呼ぶ形の止め(第 67 条、B13 のゲート 2 の P1-2)。生成器は cms の fixture の写しに宣言を書いて生成し、入口の検査
test/yumemi_016_b9_test.gleam:124:// ── 生成:面が数える口の Service を呼ぶ(第 67 条)────────────────────────────
test/yumemi_016_b9_test.gleam:176:  says(lines, "第 67 条") |> should.be_false
test/yumemi_016_b9_test.gleam:181:    "public: 面が門の pageview(public)の数える口の Service page_resolve を呼んでいる ── 数える口の Service は受け口だけが呼び、api の route を持たない(実行時に 404、第 67 条)",
test/yumemi_016_b9_test.gleam:187:  "public: 面が門の pageview(public)の数える口の Service page_resolve を呼んでいる ── 数える口の Service は受け口だけが呼び、api の route を持たない(実行時に 404、第 67 条)"
test/yumemi_016_b9_test.gleam:237:  "//// 数える口の Service を呼ぶ Component(第 67 条の test)。
test/yumemi_016_d0_test.gleam:232:      // 便 B2a で生成が入り、lock・checks の無い ManualVerb は止まらない(口の宣言の止めは第 63 条、生成器の notes)
test/yumemi_016_d0_test.gleam:366:/// Service の `requires` の `Challenged(action)` は、便 B8 で生成が入った。業者の宣言 `challenge` が無ければ exit 4(第 70 条)。
test/yumemi_016_d0_test.gleam:387:    "[exit 4 宣言の矛盾] service.note_create requires の Challenged に業者の宣言が無い ── src/server.gleam に pub const challenge: server.Challenge を書く(第 70 条)",
test/yumemi_016_b8_test.gleam:54:  list.filter(lines, fn(line) { string.contains(line, "第 70 条") })
test/yumemi_016_b8_test.gleam:133:// ── 第 70 条 ────────────────────────────────────────────────────────────────
test/yumemi_016_b8_test.gleam:157:    "[exit 4 宣言の矛盾] service.note_create requires の Challenged に業者の宣言が無い ── src/server.gleam に pub const challenge: server.Challenge を書く(第 70 条)",
test/yumemi_016_b8_test.gleam:170:    "[exit 4 宣言の矛盾] service.note_create requires の Challenged の action \"note create\" が英数字・_ の 32 字までの名でない(Turnstile と reCAPTCHA の両方の widget に載らない)(第 70 条)",
test/yumemi_016_b8_test.gleam:179:    "[exit 4 宣言の矛盾] service.note_create requires の Challenged の action \"note-create\" が英数字・_ の 32 字までの名でない(Turnstile と reCAPTCHA の両方の widget に載らない)(第 70 条)",
test/yumemi_016_b8_test.gleam:192:    "[exit 4 宣言の矛盾] service.note_create requires の Challenged の action は文字列の literal で書く(第 70 条)",
test/yumemi_016_b8_test.gleam:229:    "[exit 4 宣言の矛盾] service.note_list requires の Challenged が読みの Service にある ── token は本文で運ぶので、書きの Service だけに置く(第 70 条)",
test/yumemi_016_b8_test.gleam:242:    "[exit 4 宣言の矛盾] service.note_create requires の Challenged の Service の Args に challenge の field \"title\" と同じ名の欄がある(token は本文のその欄から外す)(第 70 条)",
test/yumemi_016_b8_test.gleam:251:    "[exit 4 宣言の矛盾] server.gleam: challenge の field \"cf-turnstile-response\" が [a-z_][a-z0-9_]* の名でない(第 70 条)",
```

### 走らせたもの

- `gleam build`:exit 0(警告は既存の `secret.gleam:5` の 1 つだけ)
- `node test/yumemi_016_b8_check.mjs <case>` の全 case(`build/b8r2-check-<case>.txt`):`pass` 21 ok・`testkey` 13 ok・`order` 5 ok・`closed` 21 ok・`token` 12 ok・`switch` 1 ok・`plain` 3 ok・`p0001` 6 ok、**NG 0**(計 82 件。`pass` は r1 の 25 から試験用の鍵の 4 件を `testkey` へ移した)
- gleam の module を子の node で `*_test` を順に呼んで回した:`yumemi_016_b8_test` **15 passed・0 failures**(r1 の 13 + `test_secret_needs_the_mark_test`・`idempotent_retry_and_fresh_token_test`)、`yumemi_016_d0_test` 7 passed・0 failures、`yumemi_016_c2_test`(`env_rows` を分けたので)11 passed・0 failures(`build/b8r2-yumemi_016_*_test.txt`)
- mutation(build の写しの `http.mjs` を替えて戻した):印の 1 行を消すと `testkey` が 6 件 NG。`challenged` を記録の引きの前へ移すと `order` が 2 件 NG(送り直しの 2 件)
- root の `gleam test` は回していない(BRIEF のとおり)

### 確かめていないこと(r2)

- reCAPTCHA v3 の action の字の制約(英数字・`/`・`_`)を本物の文書で見ていない。`-` を外したのは両方に通る側へ寄せる裁定
- 宣言しない app の生成物が変わらないことは、`lambda_target` の `targets.json` に `YUMEMI_CHALLENGE_TEST` が出ないことと notes の `http_runtime.mjs` で見ただけ。r1 のような 30 app の golden の比べは回していない(`env_rows` の足しは `challenge` が `Some` のときだけ)

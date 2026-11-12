# results yumemi-016-b8 ── 人の確かめ(`Challenge`・`Challenged`)、P0001 の業務の失敗の status

真壁[IM]、2026-11-12。branch `impl/016-b8`、基点 `35c1ac0`(BRIEF `f4c9645`)。

## 1〜7 の充足

| 項 | 充足 | どこ |
|---|---|---|
| 1 `Challenge` の生成・待ちの行を外す | 済 | `gen/reader/server.gleam`(B8 の行を外した)、`gen/emit/http.gleam`(`const challenge={field,secret,provider}` と `http({..,challenge})`、宣言の無い app には書かない) |
| 2 要件 `Challenged(action)` | 済 | `server/http.mjs` の `takeChallenge`(検査 8)・`challenged`(検査 10)、`gen/reader/cms.gleam`(第 68 条) |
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
- 本番の env に試験用の秘密を置くと全部通る。musearch の site key の形と同じ穴で、log は出していない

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
| spec に `challenge` が無いのに `Challenged`(生成器が第 68 条で止めるので、手の spec だけ) | `undeclared` |

connector の名は musearch の `turnstile` でなく `challenge` にした(業者を env で替えるので名に業者を出さない)。面の側が `connector` を見ていれば U-B8 で合わせる。

### 5 P0001 の status ── 決め

**`error.status` が先に付いていればそれを優先する。**無ければ P0001 の業務の失敗は `failureStatus(service, 符号)`(`failures.services` → `failures.status` → ★ `failure_status` → 422)。

- 理由:driver(`driver.mjs`)は P0001 に `status` を付けないので、確かめ(B2b の `checks`)の RAISE は常に表を引く。`status` が付いているのは ★ が自分で付けて投げたものだけで、★ の明示を表で上書きしない(422・400 の業務の失敗と同じ扱い)
- 変わったのは `http.mjs` の `failure` の `status` の 1 行。test は check `p0001`(6 件):`failures.status`・`ServiceStatus`・★ `failure_status`・表も hook も無ければ 422・先の status が勝つ・符号でない文言は 503 のまま。BRIEF の「表に `ServiceStatus` を置いた確かめの落ちが表の status になる」は 2 件目(410)
- `emit/manual_verb.gleam` の頭の注記の「status は今は 422 固定。B13 の `failures` の表を引く形は B9 の merge の後」を「`failures` の表 → ★ `failure_status` → 422、0.16.0 B8」に直した

## 条の番号

**第 68 条を使った。並ぶ便(C9・B1a・F1)も番号を取るので、merge の順で振り直す。**振り直す所は `gen/reader/cms.gleam` の `challenge_notes`(doc と文言の 2 か所の `(第 68 条)`)と `test/yumemi_016_b8_test.gleam`・`test/yumemi_016_d0_test.gleam` の期待の文の末尾。

第 68 条(exit 4、宣言の矛盾):
- 要件 `Challenged` があるのに `challenge` の宣言が無い
- `action` が文字列の literal でない・英数字と `_` `-` の 32 字までの名でない(Turnstile の widget の `action` の制約)
- `Challenged` を読みの Service に置いた(token は本文で運ぶ。GET の query に置くと URL と access log に残る)
- `challenge.field` が `Challenged` の Service の Args の欄と同じ名
- `challenge.field` が `[a-z_][a-z0-9_]*` の名でない

`secret`・`provider` の env の名の形は既存の第 62 条が見る(D0 から)。

## 生成器の他の差

- `gen/reader/cms.gleam`:`Requirement` の `kind` に `Challenged` の `action` を入れる(`kind` → `action` → 位置の引数の順)。`Challenged` の B8 の待ちの行(exit 1)を外した。使わなくなった `server_reader` の import を外した
- `gen/reader/server.gleam`:待ちの表から B8 の 1 行だけを外した(他の行・注記は触っていない)
- `require.gleam`:`Challenged` の doc に 400・503 を 1 行
- `test/yumemi_016_d0_test.gleam`:待ちの行から B8 を外し 12 → 11、`each_word_alone` の `challenge` を「止まらない」、`challenged_requirement_is_pending_test` を第 68 条の期待(業者の宣言が無い)に替えて `challenged_requirement_needs_a_challenge_test` に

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
  - 第 68 条:宣言が無い・action の形(空白・literal でない・33 字、32 字は通る)・読みの Service・field が Args と重なる・field の形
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

> - **`Challenged(action)`** (0.16.0) admits a request only after a human check. The provider is declared once in `src/server.gleam` as `pub const challenge: server.Challenge = Challenge(field:, secret:, provider:)`: `field` is the JSON body field that carries the widget's token, `secret` the secret holding the siteverify key, and `provider` the env var whose value picks the provider (`turnstile` for Cloudflare Turnstile, `recaptcha` for Google reCAPTCHA v3). Because the provider is an env value, each target can use its own (rule 62): a Lambda target can run on `recaptcha` while Cloudflare is down. The runtime takes the token out of the body before the arguments are decoded, so it never reaches the Service, its arguments, the idempotency hash or the logs, and posts it to the provider after the idempotency lookup and before the Service runs (a retry with the same `Idempotency-Key` replays the stored response). A token that fails, was issued for another `action`, or was issued on a host that is not one of the app's entry hosts is `400 {"code":"invalid_argument","field":<field>}` (reCAPTCHA also needs a score of 0.5 or more). If the provider cannot be reached, times out, answers something unreadable or says the key is wrong, or the secret or the provider value is missing or unknown, the request is refused with `503 {"code":"upstream_unavailable","connector":"challenge"}` and one log line without values. The providers' published test secrets skip the hostname check and accept an answer without `action`. `Challenged` stops with exit 4 (rule 68) without a `challenge`, with an `action` that is not a literal of up to 32 letters, digits, `_` or `-`, on a read Service, or when `field` collides with the Service's arguments.

Failures の節(`failures` の箇条の末尾):

> A PostgreSQL `RAISE` (SQLSTATE P0001) business failure, such as a failed `checks` statement of a hand-written verb, reads the same table (0.16.0): `ServiceStatus`, then `Status`, then the `failure_status` hook, then 422.

## 確かめていないこと

- 本物の siteverify(Cloudflare・Google)へは送っていない。応えの形(試験用の鍵が `action` を返さない、hostname が `example.com` / `testkey.google.com`)は musearch の実測の注記と公開の文書に拠った。reCAPTCHA の試験用の鍵の応えは見ていない
- Lambda の指し先で global の `fetch` が siteverify に届くか(VPC の外への出口)は回していない。Workers も偽の fetch でしか見ていない
- musearch の申告の口 `POST /api/browser/adult` は attached の `declare` の役で Service でないので、`Challenged` を置けない。U-B8 で `turnstile.mjs` を消すには、attached の役に確かめを足すか、★ `before`(B7)で持つかの決めが要る(この便は Service の要件だけ)
- 面の widget(`action` を render に渡す、`field` の欄で送る)は触っていない(列 F・kit の窓)
- `gleam test` を 1 回の run で通しきってはいない(module ごとに分けて回した)
- 数える口の `ToService` が `Challenged` の Service を指す形は、`unmetRequirement` で落ちる読みのコードだけで、test は書いていない

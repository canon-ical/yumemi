# results yumemi-016-c4b ── 生成器が `shell.lambda.mjs` と `targets.json` を書く、cron の式の写しと第 59 条

便: yumemi-016-c4b(branch `impl/016-c4b`、基点 `release/0.16.0` の `323f230`、BRIEF `70a9bd5`)
実装: 真壁[IM](claude-makabe、Opus)、2026-11-12

`targets` に `Lambda` を書いた app は、1 回の gen で Lambda の殻 `src/gen/shell.lambda.mjs`(export は `handler` の 1 本)と deploy の表 `src/gen/targets.json` が出る。宣言しない app の生成物は基点と 1 字も変わらない(29 fixture・703 file を `diff -r`、差 0)。

## 1〜10 の充足

| # | 項 | 状態 | 証拠 |
|---|---|---|---|
| 1 | 待ちの行(`reader/server.gleam` の `"C4b"`)を外し、`Lambda` を含む app にだけ `shell.lambda.mjs`・`targets.json` を書く | 済 | `gen/emit/lambda.gleam`(新)、`gen.gleam` の配線。`lambda_target_writes_the_shell_and_the_table_test` |
| 2 | export は `handler` の 1 本。SQS の投げ → 全件 `batchItemFailures`、Scheduler・知らない event の投げ → 値を含まない log の 1 行で正常に返す、本文の無い応答は空の chunk を 1 つ書く、偽の `awslambda` を実機に寄せる | 済。直す前の `lambda.mjs` で新しい check は 17 件中 16 件が NG(`build/c4b-lambda-before.txt`)、直した後は 17 件全部 ok | `server/target/lambda.mjs`、`test/yumemi_016_c4b_lambda_check.mjs` |
| 3 | cron の式の写しと第 59 条(exit 4、`Lambda` を宣言した app だけ)、文言に写した先の式、`targets.json` に式の組 | 済 | `targets.gleam` の `scheduler`・`cron_notes`。`scheduler_expressions_test`・`clause_59_through_the_generator_test` |
| 4 | 版の印の `input` を back の生成物と ★ まで含めた hash に。`back_hash` は替えない。`Lambda` を宣言した app の health・`build.mjs`・`targets.json` だけ | 済 | `lambda.deploy_hash`。`input_follows_the_stars_test`(★ の JS・SQL・Service の Gleam を 1 字替えると変わり、頭の印は JS と SQL では変わらない) |
| 5 | `x-forwarded-host`:viewer-request の CloudFront Function の JS の字を `targets.json` に、注 1 行 | 済 | `targets.json` の `cloudfront.viewerRequest.code`・`cloudfront.notes` |
| 6 | `YUMEMI_OUTBOX_QUEUE_URL`(字)・`YUMEMI_ORIGIN_SECRET`(秘密)を env の表に、app の宣言の名と並べる | 済 | `targets.json` の `env` |
| 7 | streaming の道:`write` が詰まったら `drain` を待つ。本文の上限の決め | 済(決めは下の「7 の決め」) | `lambda.mjs` の `pour`・`responseLimitBytes` |
| 8 | ★ の警告(exit 0) | 済 | `lambda.star_notes`(`gear.workers_parts` を呼ぶ) |
| 9 | test(fixture・export・写しと第 59 条・hash・表・drain・警告・node で import して偽の event・golden) | 済 | `test/yumemi_016_c4b_test.gleam`(10 件)、check 2 本、`gen/fixtures/lambda_target` |
| 10 | root の `gleam test` | 721 passed・1 failure(`yumemi_live_test.live_on_workerd_test`、基点でも同じく落ちる期限の check)。全体が 10 分の枠を越えるので module に割って回した(下) | `build/c4b-split*.txt`・`build/c4b-heavy-*.txt` |

## 2 の中身 ── `lambda.mjs` の直し

- **投げ**(streamify の道だけ。素の handler は今のまま投げる ── 実機の素の handler では投げが `FunctionError` として届くので):
  - SQS:`deliver` か DB を開くところで投げたら、バッチの全件の `messageId` を `batchItemFailures` に返す
  - Scheduler:投げを捕まえて log の 1 行にし、正常に返す(鷹野の裁定)
  - 知らない event:log の 1 行にし、正常に返す
  - Function URL:`app.fetch` が投げたら 500(空の chunk 付き)+ log の 1 行。BRIEF は「今のまま 4xx・5xx」だが、今のままだと投げは 200 の空に化けるので 500 にした(**私の決め**)
  - log の行は `{"yumemi":"lambda.failed","entry":"sqs|cron|unknown|http","name","code","input"}`。message は載せない(値が混じりうる)。`input` は版の印。`stream.destroy` は使っていない
- **本文の無い応答**:`HttpResponseStream.from` の直後に `stream.write(new Uint8Array(0))` を毎回書く
- **`crons`(新しい option)**:表に無い式の Scheduler の event は `scheduled` を呼ばずに log の 1 行(`reason: "unknown_cron"`)。古い版の予定が残ったときに、知らない式で仕事を走らせないため
- **`build`(新しい option)**:log の行に `input` を載せるのに使う
- **`lambdaApp`(新しい export)**:生成の殻が渡す部品(dispatch・database・observe・sweep・consume・health・cron の分岐)から契約の 3 つの入口を組む。Workers の `handlers` と同じ順で動く
  - fetch:health を先に答え、202 か outbox へ書いた要求の後に `t.after(sweep(db,t))`
  - deliver:message ごとに consume し、投げた message を retry に返す
  - scheduled:仕事を全部待ち、落ちた仕事があれば最初の 1 つを投げる
- **偽の `awslambda`**(`yumemi_016_c4b_lambda_check.mjs`):次の 2 つを真似る
  - chunk を 1 つも書かなければ status と header を捨て、200 の octet-stream にする
  - handler の投げを、成功(`functionError: null`、書いた所までの payload)として返す
  - ほかに、水位を越えたら `write` が false を返し、1 ms 後に `drain` を出す
  - `C4B_LAMBDA_MJS` で殻の file を差し替えられる。直す前の殻での結果は `build/c4b-lambda-before.txt`(NG 16)

### 7 の決め ── 本文の上限

- **要求**:殻では見ない。event の JSON で 6,291,456 byte を越える要求は、Function URL が殻より先に 413 を返す(PoC P5 で確かめた)ので、殻には届かない。その 413 の本文は Lambda の JSON で、yumemi の `{code}` ではない
- **応答**:殻で見る。`responseLimitBytes` の既定は 20 MiB で、Lambda の response streaming の応答の上限という私の記憶の値。**AWS の文書でも PoC でも確かめていない**
  - `content-length` が上限を越える応答は、書き始めずに 413 `{"code":"response_too_large"}` を返し、log に 1 行
  - 長さの分からない本文は、上限を越える chunk の手前で書くのを止めて閉じ、log に 1 行。status は書いた後なので替えられない。切れた本文が届く
- **backpressure**:`write` が false を返したら、`drain`・`close`・`error` のどれかが来るまで次を書かない

## 3 の中身 ── cron の式の写しと第 59 条

- 写し:日と曜日のどちらかを `?` にし(両方 `*` なら曜日を `?`)、年の欄 `*` を足す。例:`"0 16 * * *"` → `cron(0 16 * * ? *)`、`"*/15 * * * MON-FRI"` → `cron(*/15 * ? * MON-FRI *)`
- 通す綴り(両方の指し先が同じ意味に読むものだけ):`*`・数・`a-b`・`/n`・`,`。名は月の JAN〜DEC と曜日の SUN〜SAT。日の欄は `L` と `<n>W`、曜日の欄は `L` と `<d>#<n>`(欄に 1 つだけ)
- 第 59 条で止めるもの(exit 4):
  - 5 欄でない式
  - 日と曜日の両方が `*` でない式
  - Scheduler に無い綴り:曜日の `0`、曜日の `/`、`?`、範囲の外の数、知らない名
- 曜日の数は 1〜7(1 = 日曜)とした。Cloudflare が曜日を 1〜7 と読むか 0〜6 と読むかは確かめていない(下の「確かめていないこと」)
- 文言の例:
  - `server.gleam: [第 59 条 cron の式] server.cron の式 "0 0 1 * MON" は日と曜日の両方が * でない ── Scheduler は日と曜日の片方を ? にするので写せない。日だけなら cron(0 0 1 * ? *)、曜日だけなら cron(0 0 ? * MON *) に写る(Workers の式もそのどちらかに書き直す)`
  - 綴りと欄の数の止めは「写した先の式: 無し」と書く。写せる形が無いため
- 写せない式は `targets.json`・殻の `crons` から外す(第 59 条が exit 4 で止めるので、書いた生成物は使われない)
- `targets.json` の `crons` に載るもの:`server.cron` の式と、器 `Store` に数える面のある app の framework の式 `0 1 * * *`(`source: "framework: 数える口の集計"`)

## 4 の中身 ── 版の印の hash に入れたもの

`deploy_hash`(sha256 の頭 12 桁)は、次の行を道の順に並べて hash する。各行は「印 道\n中身」で、行の区切りは `\n\0\n`。

- ★(印 `★`):
  - `src/**/*.gleam`。生成の印を持たない file 全部(source の units)
  - `src/**/*.{mjs,js,cjs}`。`//// GENERATED` で始まらない file。`node_modules`・`build` は外す
  - `db/queries/**/*.sql`(`sql_files` の返り)
- 生成物(印 `gen`):この回の生成物のうち `src/` の下の全部。back の生成物と、app の側の生成の Gleam・SQL の道を含み、`shell.lambda.mjs` も入れる
  - 入れないもの:`src/gen/build.mjs`、`src/gen/targets.json`、面の生成物(`public/…` ほか、C8 で面が Lambda に入るときに見直す)
- `back_hash` は替えていない。頭の印(`[sha256:…]`)は `build.mjs`・`shell.lambda.mjs` を含めて今までどおり `back_hash`
- `input` を替えたのは `Lambda` を宣言した app の `build.mjs` の `input:` だけ。health は `build.mjs` を読み、`targets.json` には同じ値を書く。Workers の殻の health も同じ `build.mjs` を読むので、両方の側で同じ値が見える
- Workers だけを宣言した app の `build.mjs` の `input` は今までどおり `back_hash`(`without_lambda_nothing_is_added_test`)

## 使った条の番号

- 第 59 条(cron の式は全指し先へ写せる、exit 4):`targets.gleam`。design.v0「新しい条文」の番号のまま
- ★ の警告は条ではない(exit 0、警告の class)
- 第 60 条(指し先で動かない宣言)は、この便では入れていない

## `targets.json` の形の全文の例(`gen/fixtures/lambda_target/src/gen/targets.json`)

```json
{
  "yumemi": "0.16.0",
  "input": "df93e440ec2e",
  "targets": [
    "workers",
    "lambda"
  ],
  "function": {
    "module": "src/gen/shell.lambda.mjs",
    "export": "handler",
    "runtime": "nodejs24.x",
    "invokeMode": "RESPONSE_STREAM",
    "authType": "NONE"
  },
  "env": [
    {
      "name": "PUBLIC_HOST",
      "kind": "vars",
      "source": "入口 public の host(入口の名の大文字 + _HOST)"
    },
    {
      "name": "ADMIN_HOST",
      "kind": "vars",
      "source": "入口 admin の host(入口の名の大文字 + _HOST)"
    },
    {
      "name": "YUMEMI_OUTBOX_QUEUE_URL",
      "kind": "vars",
      "source": "framework: outbox を送る SQS の queue の URL(無ければ outbox は送らず、cron の sweep の側に残る)"
    },
    {
      "name": "YUMEMI_ORIGIN_SECRET",
      "kind": "secret",
      "source": "framework: CloudFront が origin へ付ける x-yumemi-origin-secret の値"
    }
  ],
  "crons": [
    {
      "workers": "0 16 * * *",
      "scheduler": "cron(0 16 * * ? *)",
      "source": "server.cron",
      "input": {
        "yumemi": "cron",
        "cron": "0 16 * * *",
        "at": "<aws.scheduler.scheduled-time>"
      }
    },
    {
      "workers": "*/15 * * * MON-FRI",
      "scheduler": "cron(*/15 * ? * MON-FRI *)",
      "source": "server.cron",
      "input": {
        "yumemi": "cron",
        "cron": "*/15 * * * MON-FRI",
        "at": "<aws.scheduler.scheduled-time>"
      }
    }
  ],
  "queue": {
    "receives": false,
    "env": "YUMEMI_OUTBOX_QUEUE_URL",
    "reportBatchItemFailures": true,
    "maximumConcurrency": 2
  },
  "statics": [],
  "cloudfront": {
    "paths": [
      {
        "pattern": "/api/*",
        "origin": "lambda"
      },
      {
        "pattern": "/api/admin/*",
        "origin": "lambda"
      },
      {
        "pattern": "/media/*",
        "origin": "media"
      },
      {
        "pattern": "/api/_yumemi/live",
        "origin": "live"
      },
      {
        "pattern": "/api/admin/_yumemi/live",
        "origin": "live"
      }
    ],
    "originHeader": {
      "name": "x-yumemi-origin-secret",
      "secret": "YUMEMI_ORIGIN_SECRET"
    },
    "originRequestPolicy": "AllViewerExceptHostHeader",
    "viewerRequest": {
      "runtime": "cloudfront-js-2.0",
      "code": "function handler(event) {\n  var request = event.request;\n  var host = request.headers.host;\n  if (host) request.headers['x-forwarded-host'] = { value: host.value };\n  else delete request.headers['x-forwarded-host'];\n  return request;\n}\n"
    },
    "notes": [
      "viewerRequest の Function を全ての behavior の viewer-request に付け、x-forwarded-host を viewer の Host から毎回上書きする。viewer の x-forwarded-host をそのまま origin へ通すと、利用者が app のどの <NAME>_HOST でも名乗れる"
    ]
  }
}
```

- `function`:`src/gen/shell.lambda.mjs` の `handler`、`nodejs24.x`、Function URL は `RESPONSE_STREAM`・`NONE`(PoC P4・P5 の形)
- `queue.receives`:Service が `queue.<kind>` を呼ぶ app だけ true(`back.queue_kinds`)。mapping の `ReportBatchItemFailures`・最大同時実行 2 は design.v0 の値
- `statics`:C8 で埋める(今は空)
- `cloudfront.paths`:
  - `<prefix>/*` → lambda
  - `media.path/*` → media(`server.media` を宣言した app だけ)
  - `<prefix>/_yumemi/live` → live(C7 で中身を決める)
- 殻(`shell.lambda.mjs`)の `crons`・`secrets` は `targets.json` の `crons`・env の秘密と同じ値を写す。gleam の build は `.json` を写さないので、殻に直に書いた。揃っていることは check の最後の行で見る

## 生成物の差の一覧

- 宣言しない app と、Workers だけの app:差は無い
  - 29 fixture・703 file を基点と今の生成器で書いて `diff -r` し、差は 0(`build/c4b-golden-diff.txt`)
  - article・cms は `yumemi_failure_test` の「commit した fixture と 1 字も違わない」でも通る
- `Lambda` を宣言した app:
  - 新しく `src/gen/shell.lambda.mjs`・`src/gen/targets.json` が出る
  - `src/gen/build.mjs` の `input:` の値が変わる(頭の印は変わらない)
  - 他の生成物(Workers の `shell.mjs` を含む)は変わらない
  - 生成器の不足の行(exit 1)が無くなる
- `gen/fixtures/lambda_target` を足した:article の ★ に、`targets`・`cron` の 2 式・`Hook(list_args)` と、Workers の部品に 2 か所触れる `src/hooks.mjs` を足した app。面は持たない。生成物は commit した

## test

- 新しい test:
  - `test/yumemi_016_c4b_test.gleam`:10 件
  - `test/yumemi_016_c4b_lambda_check.mjs`:17 行、偽の awslambda
  - `test/yumemi_016_c4b_shell_check.mjs`:15 行。生成の `shell.lambda.mjs` を node で import し、偽の Function URL(GET・POST の後の sweep・302・秘密の違い・health)・SQS・Scheduler(2 式・表に無い式・仕事の投げ)・知らない event を流す
- 直した test:
  - `yumemi_016_c2_test`:`lambda_writes_build_and_names_c4b_test` → `lambda_writes_build_and_the_lambda_shell_test`。C4b の exit 1 を待っていた
  - `yumemi_016_d0_test`:C4b の待ちの行 2 か所と、行の数 17 → 16。他の便の行には触れていない
- root の `gleam test`(`build/c4b-gleam-test.txt`):
  - 1 回目は全体で 590 秒の枠を越えて切れた。切れるまでに出た失敗は `yumemi_016_k1a_test.kit_escapes_are_bundled_into_the_face_client_test` の 1 件で、Hex API の rate limit(`build/k1a-fx/e2e-gen.txt`)。後の切片では通った
  - そこで compile 済みの test module を 46 個、1 つずつ子の node で回した(scratchpad の `mods.mjs`。gleeunit と同じく `*_test` の export を順に呼ぶ)。重い 5 つ(k1b 129 秒・k3・y0・failure・live2)は単独で回した
  - 合計 **721 passed、1 failures**
- 残る 1 件は `yumemi_live_test.live_on_workerd_test`。中の `yumemi_live_check.mjs` の `NG expiry: without the alarm the expired socket is still open before a write` と、その後の `NG run TypeError … readyState` で落ちる
  - 今の木で 3 回回して 3 回とも落ちた
  - 基点 `323f230` を `git archive` で書き出して同じ check を 2 回回すと、2 回とも同じ行で落ちた(1 回は他の expiry・signal の行も)
  - BRIEF の失敗例の揺れ。この便の差ではない
- `yumemi_test.main` の framework の checks は、1 回目の `gleam test` で `Framework checks passed: 25 groups` が出た

## README に足す文の案

> **Lambda target** — declaring `Lambda` in `targets` makes the generator also write `src/gen/shell.lambda.mjs` (export `handler`, one function for the Function URL, SQS and EventBridge Scheduler) and `src/gen/targets.json` (the table a deploy script reads: the handler, env names with `vars`/`secret`, each cron expression paired with its Scheduler `cron(…)`, the SQS mapping, and the CloudFront path split with the viewer-request Function that overwrites `x-forwarded-host` from `Host` on every request — never pass the viewer's `x-forwarded-host` through, or a viewer can claim any `<NAME>_HOST`). A cron expression must translate to Scheduler (clause 59): five fields, not both day-of-month and day-of-week set, and weekdays by name only (`SUN`–`SAT`, ranges such as `MON-FRI`, lists such as `TUE,THU`, and `FRI#2`); weekday numbers (`0`–`7`) and a lone `L` are refused because the two targets may read them differently. The `input` in `build.mjs`, `targets.json` and `/_yumemi/health` hashes the yumemi release, `manifest.toml`, the declarations, every hand-written file under `src/` (any extension) and SQL, and the generated back, so a standby that still runs an older Service or hook shows a different `input`. On Lambda a failure inside SQS delivery returns every message of the batch for redelivery, and a failed Scheduler run is logged as one line and retried by the next wake-up and the cron sweep.

## DDL

無し。

## 確かめていないこと

- AWS の実機:BRIEF のとおり当てていない。次の 4 つは、PoC P4 の観察を偽の `awslambda` に写した上での確かめにとどまる
  - 空の chunk を先に書く形で、本文のある応答が壊れないか(PoC も「推測」)
  - SQS の全件 `batchItemFailures` で再配達されるか
  - Scheduler の投げの log
  - drain の待ち
- Cloudflare の cron の曜日の数:1〜7 と読むか 0〜6 と読むかを確かめていない。検索では Cloudflare の文書の曜日の行が取れなかった。2 通りの読みのずれを避けるため、曜日の数の `0` は止め、名(SUN〜SAT)を勧める形にした
  - 1〜7 の数を Workers と Scheduler が同じ曜日に読むかは未確認。数で書いた曜日(`2,4` ほか)が 1 日ずれる恐れがある。**数を止めて名だけを通す方が安全かは鷹野さんの裁定**
- Scheduler の `L`・`W`・`#` の細かい規則(`#` を 1 つだけ、`LW` を通さない)は AWS の文書の要約から決めた。実機で `cron(…)` を作っていない
- 応答の上限 20 MiB は記憶の値。超えたときに実機で何が起きるかは見ていない
- `targets.json` の env の表に、framework が決め打ちで読む名(`DATABASE_URL`・`SECRET_HMAC`・`COOKIE_DOMAIN`・`ISOLATE_MARKER`・`IDEMPOTENCY_RETENTION_HOURS`・`DATABASE_READ_TIMEOUT_MS`・`DLEAM_SQL_ENDPOINT`)は載せていない。BRIEF の 6 は 2 つの名だけ
  - deploy の台本が表だけで Lambda の env を組むなら、この 7 つも要る。とくに `SECRET_HMAC` は `x.secret` で読むので、`secrets` に入れないと Secrets Manager ではなく env の字から読む
  - **足すかは鷹野さんの裁定**
- env の表の字と秘密の別:
  - `<NAME>_HOST`・Origins は `x.vars`、browser の鍵・Sealed の KEK は `x.secret` で読む作りなので、そのとおりに分けた
  - `seals` の kek・previous と `challenge` の secret は秘密、`challenge` の provider と `blobs` の store は字とした。この 4 つは生成が後の便(B12a・B8・B11a)なので、そこで見直す
- ★ の警告:back の app の ★ の JS だけを走査した。面の ★ は C8 で面が Lambda に入るときに足す。警告の頭の名は app の dir の名(musearch なら `api`)
- `shell.lambda.mjs` は AppSystem(service binding の RPC)と Durable Object を export しない(Lambda に無い)。`durable_objects` を宣言した app を止めるのは第 60 条で、この便では入れていない
- Lambda の殻の import の木に `cloudflare:workers` が入らないこと:新しく import した `outbox.mjs` は C4a の check が木を見ていて通る。ただ、生成の `runtime.mjs`・`entry/http.mjs` の木は shell の check で偽に差したので見ていない(★ が触れる所は警告が拾う)
- 生成の Gleam(`gleam format` に掛かる)は hash を取る時点の字で、format の後の字ではない。同じ入力なら同じ hash になることは test で見た

## r2(ゲート 2 の P1 4 件の裁定と P2 5 件、2026-11-12)

基点 `83a0c02`(BRIEF r2)。commit は r2 の 1 本。

| # | どこまで | 状態 | 証拠 |
|---|---|---|---|
| 1 | P1-1 曜日は名だけ | 済 | `targets.weekday_check`。数 `0`〜`7`・欄の `L`・`/` を止め、`SUN`〜`SAT`(`*`・`名-名`・`,`・`<名>#<n>`)だけ。test の `2,4` → `TUE,THU`、`6#2` → `FRI#2`。止める例に `7`・`2,4`・`MON-5`・`6#2`・`L` を足した。README の案も名だけに直した |
| 2 | P1-2 framework が読む env を表に | 済 | `lambda.framework_env`。各行に `by`(`framework` / `app`)、`DATABASE_URL` に `note`。全文は下 |
| 3 | P1-3 版の印の入れ漏れ | 済 | `deploy_hash` の頭に `yumemi <release>`、★ に `manifest.toml` と `src/` の下の生成の印の無い file を拡張子によらず全部。test は `src/labels.json` を 1 字替える・`manifest.toml` の版を替えると input が変わる |
| 4 | P1-4 本文の上限は殻で切らない | 済 | `responseLimitBytes`・413・途中で閉じる道と `:42` の注を外した。drain の待ちは残す |
| 5 | P2-1 drain の待ちで止まる | 済 | `pour` が read の後と `drained` の後で `closed(stream)`(`destroyed`・`writableEnded`)を見て reader を cancel して返る。`drained` は既に閉じていれば即座に返る |
| 6 | P2-2 TargetError は 503 | 済 | Function URL の catch で `error instanceof TargetError ? error.status : 500` |
| 7 | P2-3 log の name と reason | 済 | `name` は字のときだけ。`reason` は殻の印(module の Symbol)を持つ投げにだけ `'unknown_cron'` |
| 8 | P2-4 path の並びと timezone | 済 | live → media → 長い prefix の順。`cloudfront.notes` の先頭に「上から先に当たる」。`crons[].timezone: "UTC"` |
| 9 | P2-5 警告の頭の名 | 済 | `lambda_emit.app_label`(`path.resolve` の後に basename)。`gen.gleam` は `dir_name` の本体だけ替えた |
| 10 | 回した check と test | 済 | 下 |

### `targets.json` の env の表(fixture `lambda_target` の全文)

```json
[
  {
    "name": "PUBLIC_HOST",
    "kind": "vars",
    "by": "app",
    "source": "入口 public の host(入口の名の大文字 + _HOST)"
  },
  {
    "name": "ADMIN_HOST",
    "kind": "vars",
    "by": "app",
    "source": "入口 admin の host(入口の名の大文字 + _HOST)"
  },
  {
    "name": "DATABASE_URL",
    "kind": "vars",
    "by": "framework",
    "source": "Postgres の接続の字(driver.mjs が env から直に読む。無ければ全部の要求が落ちる)",
    "note": "接続の字に password を含む。Lambda の env に素で載る(Secrets Manager へ移すのは後の便)"
  },
  {
    "name": "DATABASE_READ_TIMEOUT_MS",
    "kind": "vars",
    "by": "framework",
    "source": "読みの timeout の ms(任意、無ければ driver の既定)"
  },
  {
    "name": "DLEAM_SQL_ENDPOINT",
    "kind": "vars",
    "by": "framework",
    "source": "SQL の HTTP の送り先(任意、無ければ接続の字の host)"
  },
  {
    "name": "SECRET_HMAC",
    "kind": "secret",
    "by": "framework",
    "source": "API key・claim・grant の token の digest の HMAC の鍵"
  },
  {
    "name": "COOKIE_DOMAIN",
    "kind": "vars",
    "by": "framework",
    "source": "session と browser の cookie の Domain"
  },
  {
    "name": "IDEMPOTENCY_HASH_KEY",
    "kind": "secret",
    "by": "framework",
    "source": "冪等キーの request_hash の鍵(32 字以上、鍵付きの書きに要る)"
  },
  {
    "name": "IDEMPOTENCY_HASH_KEY_PREVIOUS",
    "kind": "secret",
    "by": "framework",
    "source": "冪等キーの前の鍵(任意、差し替えの間だけ)"
  },
  {
    "name": "IDEMPOTENCY_RETENTION_HOURS",
    "kind": "vars",
    "by": "framework",
    "source": "冪等キーを持つ時間(任意、正の数、既定 24)"
  },
  {
    "name": "YUMEMI_LIVE_KEY",
    "kind": "secret",
    "by": "framework",
    "source": "live の札の HMAC の鍵(32 字以上)"
  },
  {
    "name": "YUMEMI_LIVE_KEY_PREVIOUS",
    "kind": "secret",
    "by": "framework",
    "source": "live の札の前の鍵(任意、差し替えの間だけ)"
  },
  {
    "name": "MCP_AUTHORIZATION_SERVER",
    "kind": "vars",
    "by": "framework",
    "source": "MCP の口の metadata が名指す認可サーバーの URL(任意、IdP が無ければ空)"
  },
  {
    "name": "ISOLATE_MARKER",
    "kind": "vars",
    "by": "framework",
    "source": "test の印(任意、1 のときだけ効く。本番には置かない)"
  },
  {
    "name": "YUMEMI_OUTBOX_QUEUE_URL",
    "kind": "vars",
    "by": "framework",
    "source": "outbox を送る SQS の queue の URL(無ければ outbox は送らず、cron の sweep の側に残る)"
  },
  {
    "name": "YUMEMI_ORIGIN_SECRET",
    "kind": "secret",
    "by": "framework",
    "source": "CloudFront が origin へ付ける x-yumemi-origin-secret の値"
  }
]
```

- `kind`:`vars` は Lambda の env に字で置く、`secret` は Secrets Manager。`secret` の名は殻の `secrets` の並びにも入る(`SECRET_HMAC`・`IDEMPOTENCY_HASH_KEY`・`IDEMPOTENCY_HASH_KEY_PREVIOUS`・`YUMEMI_LIVE_KEY`・`YUMEMI_LIVE_KEY_PREVIOUS`・`YUMEMI_ORIGIN_SECRET`)。Secrets Manager に無い名は null で、`SECRET_HMAC` が無ければ HMAC を使う要求は落ちる(閉じる向き)
- `DATABASE_URL` は `kind: vars`(`driver.mjs` が env から直に読むので、置き場は Lambda の env)とし、`note` を付けた。BRIEF の「env に置く」を、置き場が `vars` と同じ Lambda の env なので 3 つ目の kind にはしなかった
- grep で見つけて足した名(BRIEF に挙がっていない):`IDEMPOTENCY_HASH_KEY`・`IDEMPOTENCY_HASH_KEY_PREVIOUS`(`http.mjs` が `t.secret`)、`YUMEMI_LIVE_KEY`・`YUMEMI_LIVE_KEY_PREVIOUS`(`live.mjs` が `t.secret`)、`MCP_AUTHORIZATION_SERVER`(`mcp.mjs` の名を `http.mjs` が `t.vars`)
- 載せないもの:Workers だけの binding(`YUMEMI_LIVE`・`OUTBOX`・`RATELIMITS`・`API_RATE_LIMIT`・`MEDIA`・`APP`・`ASSETS`)と、Lambda が定義する `AWS_REGION` ほか
- framework の行は app の宣言に依らず全部載せる(live・MCP・鍵付きの書きを使わない app にも出る)。任意の名は `source` に「任意」と書いた

### 版の印(`deploy_hash`)の並び(r2)

1. `yumemi <release>`(1 行)
2. `★`:`src/**/*.gleam`(reader の unit)、`src/` の下の生成の印 `//// GENERATED` で始まらない file(拡張子によらない。`.gleam` は 1 に入るので外す。`node_modules`・`build` も外す。JS は字、ほかは `sha256:<hex>`)、`manifest.toml`(字)、`db/queries/**/*.sql`。この回に生成器が書く道(印の無い `targets.json` ほか)は ★ から外し、生成物の側で数える
3. `gen`:`src/` の下の生成物(`build.mjs`・`targets.json` を除く)

fixture に `manifest.toml` と `src/labels.json` を足した。input は `df93e440ec2e` → `d8236c0e4535`。

### 走らせて確かめたもの

- `node test/yumemi_016_c4b_lambda_check.mjs`:ok 20・NG 0
- 同じ check を r1 の殻(`63190d1` の `lambda.mjs`)に当てた:ok 14・NG 6(`build/c4b-r2-lambda-before.txt`)。NG は「21 MiB の content-length」「25 MiB の長さの分からない本文」「drain の待ちの間の destroy(HANG(2s))」「同 error(HANG(2s))」「TargetError が 500」「name に object・reason に仕事の字」
- `node test/yumemi_016_c4b_shell_check.mjs`:ok 15・NG 0(`build/r2-shell-check.txt`)
- `node test/yumemi_016_c4a_check.mjs`:ok 51・NG 0(`build/r2-c4a-check.txt`)
- gleam の `yumemi_016_c4b_test`:11 passed・0 failures(`build/r2-c4b-test.txt`)、`yumemi_016_c2_test`:11 passed・0 failures(`build/r2-c2-test.txt`)。module の `*_test` を子の node で順に呼ぶ形(r1 と同じ。`gleam test -- --module` は全部を回し始めたので止めた)
- fixture の生成物は `gleam run -m yumemi/gen -- gen/fixtures/lambda_target <scratch>` で生成し直し、fixture に在る file だけを写した(変わったのは `targets.json`・`build.mjs`・`shell.lambda.mjs`)。`regenerated_fixture_matches_test` が通る

### 確かめていないこと(r2)

- `.json` の test が r1 の生成器で落ちること(r1 の FFI は JS だけを読むので落ちるはずだが、走らせていない)
- root の `gleam test`(BRIEF のとおり回していない)。宣言しない 29 fixture は `lambda_emit.emit` の宣言しない道を触っていないので差は無いと見るが、golden の diff は取り直していない
- 実機(P1-5、C8 の前の PoC):Lambda の側の応答の上限を越えたときの振る舞い、Scheduler の `ScheduleExpressionTimezone` に `UTC` を渡す形
- `IDEMPOTENCY_HASH_KEY` ほかを `secrets` に入れたので、Lambda では Secrets Manager に無い名を 5 分ごとに 1 回 `GetSecretValue` で引く(null を 5 分持つ)。費用と遅れは見ていない


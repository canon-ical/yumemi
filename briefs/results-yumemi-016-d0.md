# RESULTS yumemi-016-d0 ── 0.16.0 の back の語の宣言の型を `server.gleam` に先に置く

便: yumemi-016-d0(branch `impl/016-d0`、基点 `bf6f478` = brief の commit、その親 `6908daf` = 0.15.0)
実装: 真壁[IM](claude-opus-5-5、2026-11-12)

## 1〜6 の充足

| # | 中身 | 充足 |
|---|---|---|
| 1 | `server.gleam`(と `require.gleam`)に型を足す | 済。既存の構成子に欄は足していない。足したのは新しい型と、既存の型への新しい構成子だけ |
| 2 | back の reader が読み、`gen/model.gleam` の写しに入れる。無ければ空 | 済。`model.Server` に 12 欄。無い const は `[]` / `None` |
| 3 | 未生成の語は exit 1 で語と便の名を名指し | 済。`[exit 1 生成器の不足] server.gleam: wakes(Wake) を宣言した ── 生成器の不足:0.16.0 の便 B5 で入る` の形で、語ごとに 1 行 |
| 4 | 0.15.0 の生成物の 1 字比べ | 済。fixture 29 個・生成物 697 file で差 0。musearch `api/` の 1,638 file でも差 0(下) |
| 5 | test | 済。`test/yumemi_016_d0_test.gleam` の 7 本と、型検査用の題材 `test/yumemi_016_d0_decl.gleam` |
| 6 | root の `gleam test` | `564 passed, no failures`(`build/test-d0-2.txt`) |

## 型ごとに決めた欄と理由

置き場は `src/yumemi/server.gleam` の末の「0.16.0」の節(既存の型への構成子は、その型の所)。model の写しは `src/yumemi/gen/model.gleam`、読みは `src/yumemi/gen/reader/server.gleam` の「0.16.0 の語(便 D0)」の節。

| 語 | 型と const | 欄 |
|---|---|---|
| 指し先 | `Target { Workers  Lambda(faces) }`・`FaceEntry(face, module)`、`targets: List(Target)` | 叩き台どおり |
| B1 | `ManualRead` の型に構成子 `Read(service, query, args, returns, imports)`、const は今の `reads` | **別の const にせず `reads` に並べた。**写せない欄に当たったとき `ManualRead` へ 1 行の書き替えで戻せるため。model は `Server.generated_reads`(`reads` は `ManualRead` だけのまま、emit を触らないため) |
| B2 | `ManualVerb(service, name, query, args, lock, checks)`、`verbs: List(ManualVerb)` | 叩き台どおり。**const の名を `manual_verbs` にしなかった:**reader が ER の外の top-level module の `manual_verbs` を手書きの verb の名として読む(`reader.gleam:260` `external_manual_verbs`)ので、`server` の同名の const を取り違える |
| B5 | `Wake(service, query)`、`wakes` | 叩き台どおり |
| B6 | `Quota(name, services, party: Int, browser: Int, zone)`、`quotas` | 叩き台どおり `Int`。0 を「その主体には使わせない」と doc に書いた |
| B7 | `Before(hook)`、`before` | `hook` は `hooks` の名(★ の置き場は `hooks` が持つ)。model は名の `List(String)` |
| B8 | `Challenge(field, secret, provider)`、`challenge: Challenge`。要件は `yumemi/require` の `Requirement` に構成子 `Challenged(action)` | **要件の置き場は `require.gleam`。**今の要件(`Declared`・`Consented`)と同じ型に並べ、reader/cms の `requirements` がそのまま読む。門(`yumemi/gate`)の `Challenged` は front なので入れていない |
| B9 | `Declaration` の型に構成子 `ConsentDeclaration(kind, claim, max_age_days, consent: String)` | **叩き台は `Declaration` に `consent: Option(String)` を足す形。**欄を足すと 0.15.0 の `Declaration(kind:, claim:, max_age_days:)`(musearch が書いている)が型の誤りで落ちるので、構成子を分け、`consent` は必須の字にした。model の `Declaration` は `consent: Option(String)` を持つ(`Declaration` は None) |
| B10 | `System(name, methods: List(SystemMethod))`・`SystemMethod(name, service, fields)`、`systems`。connector の port に `SystemCall(name, system, method)` | **port の名を叩き台の `System` から `SystemCall` に替えた。**入口の型 `System` の構成子と同じ module に並び、Gleam は同じ module に同じ名の構成子を 2 つ置けない。入口の側を `System` にしたのは、他の 1 構成子の型(`Hook`・`Cron`・`Connector`)と同じく型の名 = 構成子の名にするため |
| B11 | `Blobs(store, record_party, orphan_hours, access: List(BlobAccess))`・`BlobAccess(prefix, service)`、`blobs: Blobs` | 叩き台の「置き場の env の名・上げた party を記録するか・付かない物を消すまでの時間・対象ごとの認可の読み」を欄にした。**対象の分け方は鍵の頭(`prefix`)**:musearch の媒体の鍵が `post/<uuid>.<ext>` の形で、種類が鍵の頭に出ている(`post_blob_hooks.mjs`) |
| B12 | `Seal(name, kek, previous: Option(String), dek: SealKey)`・`SealKey { PerOwner(entity) }`、`seals`。cron の `Job` に `Rekey(seal)` | 叩き台どおり。`SealKey` は `PerOwner` 1 つ(今の `for_staff` は宣言を要らないので足さない)。照合の値 `lookup` は runtime の関数で宣言でないので型に無い |
| B13 | `Failure { Status(code, status: Int)  Constraint(name, code) }`、`failures` | 叩き台どおり |
| B14 | cron の `Job` に `Windowed(service, windows: List(Window))`、`Window { PreviousDay(arg, zone)  PreviousMonth(arg, zone)  MonthsBefore(arg, months, zone)  HoursBefore(arg, hours)  ScheduledAt(arg) }` | **叩き台の `window: Window` 1 つを、欄ごとの `windows` にした。**musearch の rollup(`hooks.mjs` `metricsRollupArgs`)は 1 つの Args に前日・前月・保持の境の 3 欄を入れる。欄の名は `Window` の `arg`。**`HoursBefore`・`ScheduledAt` を足した:**`hooks.mjs` 1〜56 の `postBlobSweepArgs`(`ttl_hours` 前)・`storyExpireArgs`・`imageSettleArgs`(起床の時刻)も同じ範囲にあり、これが無いと 1〜56 が消えない。**`MonthsBefore(n)` は `months` に名を替え、`zone` を足した**(月の数え方が時刻帯に依る) |
| B15 | `Intake { EmptyIsNone(service)  Idempotent(service, enabled: Bool)  Origins(entry, env) }`、`intake: List(Intake)` | 叩き台は置き場を決めていない。3 つとも「入口が Service の前にする扱いの上書き」なので 1 つの const に並べた。入れ子の record の Args は宣言を要らない(生成器の decode の仕事)ので型に無い |

## exit 1 の語と便の名

`server_reader.pending_notes`(と要件の `Challenged` は `cms.requirement_notes`)。語の便が生成を入れたら、その行を外す。

| 宣言 | 便 |
|---|---|
| `targets`(どの値でも) | C2 |
| `targets` の `Lambda` | C4b |
| `targets` の `FaceEntry`(`Lambda(faces: [_, ..])`) | C8 |
| `reads` の `Read` | B1a |
| `verbs` | B2a |
| `verbs` の `lock: True` か `checks` が空でない | B2b |
| `wakes` | B5 |
| `quotas` | B6 |
| `before` | B7 |
| `challenge`、要件の `Challenged` | B8 |
| `browser.declarations` の `ConsentDeclaration` | B9 |
| `systems`、connector の `SystemCall` | C9(B10 は design.v0 の 37 本に単独の便が無く「C9 … B10 と同じ便」) |
| `blobs` | B11a |
| `seals` | B12a |
| cron の `Rekey` | B12b |
| `failures` | B13 |
| cron の `Windowed` | B14 |
| `intake` の `EmptyIsNone` | B15a |
| `intake` の `Idempotent`・`Origins` | B15b |

- `targets = [Workers]` も C2 で止める。今の生成物と同じ意味だが、第 58 条(空・重なり)の検査が C2 で入るまでは読みの検査が無いため。止めないほうがよければ 1 行で外せる
- 読めない形(知らない構成子など)は今の const と同じく reader の `Error` → exit 4 で名指し(test `unreadable_new_word_is_named_test`)

## 叩き台から変えた所(まとめ)

1. B9:`Declaration` に欄を足さず、構成子 `ConsentDeclaration` を足した(`consent` は必須の字)
2. B10:connector の port の名を `System` → `SystemCall`
3. B14:`window: Window` → `windows: List(Window)`、`Window` に `arg` を持たせ、`HoursBefore`・`ScheduledAt` を足し、`MonthsBefore(n)` → `MonthsBefore(arg, months, zone)`
4. B1:`Read` は別の型でなく `ManualRead` の型の構成子(同じ `reads` に並ぶ)
5. B2:const の名は `verbs`(`manual_verbs` を避けた)

## 触った file と、列の取り決めから外れた所

- `src/yumemi/server.gleam`・`src/yumemi/gen/model.gleam`・`src/yumemi/gen/reader/server.gleam`(列 D の 3 file)
- `src/yumemi/require.gleam`(`Challenged`)、`src/yumemi/gen/reader/cms.gleam`(要件の `Challenged` を exit 1 に。import 1 行と分岐 3 行)
- **`src/yumemi/gen/emit/back.gleam`(列 S の file)を 4 か所・計 9 行触った。**model の `CronJob` に `WindowedJob`・`RekeyJob`、`ConnectorPort` に `SystemPort` を足したので、back.gleam の網羅の `case`(`job_name`・`cron_text` の 2 か所・`port_text`)が型の誤りで落ちる。新しい構成子の枝だけを足した(生成は exit 1 で止めるので空の字)。**C1 と同時に走るなら、`back.gleam` の cron の節(1160〜1250 行)と `port_text` で merge の衝突があり得る。**model を別の表に分ければ back.gleam を触らずに済んだが、cron の仕事の順(`Hooked` と `Windowed` が同じ式の中で並ぶ順)を失い、B14・B12b・C9 が model の型を触り直すことになるので、構成子で足す方を採った
- test 2 file(新規)

## 4 の 1 字比べ

- 手順:基点 `bf6f478` を `git archive` で scratchpad に展開して build、`gen/fixtures/` を scratchpad に写した 1 組を入力にして、基点の生成器とこの便の生成器で fixture ごとに `gleam run -m yumemi/gen -- <fixture> <out>` を回し、`diff -r`
- 件数:**fixture 29 個、生成物 697 file(`_diagnostics.txt` を含む)、`diff -r` の差 0。**exit code 29 個とも同じ(0 が 8・1 が 1・3 が 6・4 が 13・5 が 1)。比べは root の `node_modules` を入れる前に回した(両方とも同じ環境)。生成器の stderr(`Running` の後)と stdout(出力先の道を除く)も 29 個とも同じ
- design.v0 は「fixture 31 個」と書くが、`gen/fixtures/` の dir は 29 個
- 足した確かめ:musearch `api/`(`cbec96fb4` を `git archive`)を同じく基点とこの便の生成器で回し、**どちらも exit 3、1,638 file、`diff -r` の差 0、stderr 同じ**

## test

- `test/yumemi_016_d0_test.gleam` の 7 本:全部の語を model に写す / 全部の語で 20 行の exit 1(`stop.worst` = 1)/ 語を 1 つずつ 18 通り / 0.15.0 の宣言で 0 行・写しは空 / `Declaration` は `consent: None` で止まらない / 読めない形は exit 4 / 要件の `Challenged` は B8 の exit 1
- `test/yumemi_016_d0_decl.gleam`:全部の新しい型を `yumemi/server` の値として書いた module。`gleam test` が型検査し、同じ file の字を reader が読む(型の欄と reader の読みが食い違えば test が落ちる)
- `gleam test`:**564 passed, no failures**(基点は 557 本。差の 7 本がこの便)
- 経過:worktree に `node_modules` が無い状態では基点・この便とも同じ 11 本が落ちた(esbuild・workerd・browser)。`npm ci` の後は 563 passed, 1 failure で、落ちた 1 本(`yumemi_failure_test.regenerated_fixtures_without_a_failure_page_match_test`)は test の中の build の `Hex API failure … rate limit`。もう一度回して 564 passed, no failures
- musearch の型:`cbec96fb4` の `api/` の yumemi の依存をこの worktree の path に替えて `gleam build` → `Compiling yumemi`・`Compiling musearch_api`、error 0。0.15.0 の構成子だけを書いた `server.gleam` が新しい型で落ちないこと

## README に足す文(P1 が束ねる)

> 0.16.0 の back の語(`targets`・`verbs`・`wakes`・`quotas`・`before`・`challenge`・`systems`・`blobs`・`seals`・`failures`・`intake`、`reads` の `Read`、cron の `Windowed`・`Rekey`、connector の `SystemCall`、申告の `ConsentDeclaration`、要件の `Challenged`)は `yumemi/server`(要件は `yumemi/require`)に型がある。生成が入っていない語を宣言すると、生成器は exit 1 で「生成器の不足:0.16.0 の便 <名> で入る」と語ごとに名指しする。

(P1 の時点で全部の便が入っていれば、この段は不要になる)

## 確かめていないこと

- 柏木のゲート 2 は、この便の中では通していない(起こすのは贄川さん)
- 宣言の型の欄が、後の便の生成と runtime で足りるか。欄は叩き台と musearch の手書きの JS(`hooks.mjs` 1〜56、`post_blob_hooks.mjs` の頭)を読んで決めたが、生成を書いてはいない
- 名の照合(`Wake` の Service、`Before` の hook、`Quota` の Service、`Rekey` の seal、`ConsentDeclaration` の同意が `consents` にあるか ほか)の exit 4 は入れていない。語の便が生成と一緒に入れる前提
- 門(`yumemi/gate`)の `Challenged` は front の範囲なので入れていない(back.v0 は「語は門と `requires` の `Challenged(action)`」)
- runtime の `http.mjs` の `unmetRequirement` は `Challenged` を知らない。生成器が exit 1 で止めるので、宣言したアプリはここまで届かない前提
- musearch 以外の利用者の `server.gleam`(型の誤りで落ちないか)は見ていない

## ゲート 2(柏木、2026-11-12)

P0 無し。P1 5 件は `briefs/gate2-yumemi-016-d0.md`、P2 1 件は柏木が直した(`3e4e4c3`)。

- P1-1 の裁定(鷹野[PDM]):B11 の `BlobAccess(prefix, service)` は musearch の媒体の認可を写せない(3 種が `post/` を共有し、種類は URL の `:kind`、認可は「`:id` の行を viewer で引き、行のどの欄に key が在るか」)。**B11a の便で `BlobAccess(kind, service, fields)` に差し替える。**`kind` は URL の種類の字、`service` は `:id` の行を viewer で読む read の Service、`fields` は key を持つ行の欄の名の並び。B11a はこの 1 つの型に限って列 D の 3 file(`server.gleam`・back の reader・`gen/model.gleam`)を触ってよい。0.16.0 は未 publish なので互換は要らない
- P1-3:`Window` の数値と Service の定数の二重、`Rekey` の 1 回の行数は B14・B12b の便で決める
- P1-2・P1-4・P1-5 は記録のみ(P1-5 の `back.gleam` は C1 と重ならなかった)

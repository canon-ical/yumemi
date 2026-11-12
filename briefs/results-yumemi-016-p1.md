# results yumemi-016-p1 ── 0.16.0 の印:`gleam.toml` の版、CHANGELOG、README、条文の番号の通し

真壁(Opus)、2026-11-13。branch `impl/016-p1`、基点 `b7d91fa`(+ BRIEF の `318c80e`)。tag・push・publish は触っていない。
証跡は `build/p1-gleam-test{,-2,-3}.txt`(git の外)。

## どこまで

| # | 項 | 充足 | 証拠 |
|---|---|---|---|
| 1 | `gleam.toml` の `version` を `0.16.0` に | 済 | `gleam.toml:2`。生成器の `release` の定数(`emit/back.gleam:74`・`emit/lambda.gleam:62`)は既に `0.16.0` だった |
| 2 | CHANGELOG の 0.16.0 の節(上げ方は破る変化を先頭に 1 行の上げ方付き、0.17.0 で消すもの) | 済 | 下の「CHANGELOG の節」 |
| 3 | README:各便の案と設計の P1 の行の但し書きを、指し先・kit・gear・語ごとの節に束ねる。`browser` の `key_binding` は素の secret も受けると直す | 済 | 下の「README の節」「拾った案の出どころ」。`key_binding` は Worker env の行と Declarations の節の 2 か所 |
| 4 | 条文の番号の通し | 済(振り直した) | 下の「条の一覧」。穴 7 つを詰めた。重なりは無し(第 60 条の注記の取り違えを 1 つ直した) |
| 5 | test | 済(1 件は外の要因) | 振り直した module の test の字を合わせた。全体の `gleam test`:1039 passed、1 failure(`k1b new_test`、Hex に 0.16.0 が無い ── 下) |
| 6 | 対外の文 | 済 | README・CHANGELOG の足した行に、社内の便の名・人の名・裁定の日付・日本語が無いことを `rg` で見た(0 件) |
| + | 鷹野さんの追加:I1 の「見つけた食い違い」1・2 を README に | 済 | 「Faces on Lambda」の **Workers routes**、`blobs` の **Write `Blob` itself in Entities a face reads** |

commit:checkpoint 2 本(`c0d8d6e` 条の番号、`2b270c1` 版と文書)を 1 本へ squash。

## 条の一覧

**使っている条は第 1〜86 条で、穴は第 60 条だけ(B4 の席、設計の「第 60 条 指し先で動かない宣言」)。重なりは無い。**
数え方:`src` の `第 N 条` と、`第 a・b 条`・`第 a〜b 条`・`第 a 条・第 b 条` の並びを全部拾う script(scratchpad の `arts.py`)と、gear の止めの文言が整数で受ける番号(`gear.gleam` の `conflict(…, 92, …)` の形)を両方見た。

振り直し(旧 → 新、0.15.0 の第 1〜45 条と第 46〜78 条は動かさない):

| 旧 | 新 | 条 | 触った所 |
|---|---|---|---|
| 80 | 79 | 行ごとの時刻の起床(exit 4、`EachDue` の重なりは警告) | `emit/wake.gleam`、`gen.gleam` の注記、test b5・d0 |
| 81 | 80 | 行ごとの時刻の起床の読み(exit 3) | 同上 |
| 82 | 81 | cron の Args の窓 | `emit/window.gleam`・`window_ffi.mjs`・`server/window.mjs`、test b14 |
| 83 | 82 | 窓の時刻帯 | 同上 |
| 86 | 83 | 媒体の変換と縁のキャッシュ | `emit/blobs.gleam`、test b11c |
| 88 | 84 | 鍵の替えの宣言 | `emit/seals.gleam`・`reader/server.gleam`、test b12b・d0 |
| 92 | 85 | gear の module の指し方 | `gear.gleam`(字の注記と、文言を組む整数 3 か所)、test g3 |
| 93 | 86 | 指し先ごとの module の import | `gear.gleam`(同、整数 2 か所)、test g3 |

穴だった番号:第 79・84・85・87・89・90・91 条(b11b・b11c・b12b の results が「使っていない」と書いた番号と、空けたまま使われなかった番号)。

重なりの見直し:`gear.gleam:24`・`:135` と `gear_ffi.mjs:12` の注記が、app の ★ が Workers の部品に触れる**警告**(条でない exit 0 の行、`emit/lambda.gleam:27`)を「第 60 条」と書いていた。B4 が入れる第 60 条(`Lambda` と `durable_objects`)と重なるので「条でない exit 0 の行」に直した(文言には出ていない、注記だけ)。

条の題(第 46〜86 条):46〜52 kit(lock の 3 分け・Hex の kit・import・kit の形・escapes の作り直し・minor・逃げ道の JS)、53〜57 gear(source・pub const・指し先の覆い・JS の import・名の literal)、58 指し先の宣言、59 cron の式の写し、60(空き、B4)、61 `<prefix>/_yumemi/` の下、62 env の名、63 手書きの verb の口、64 生成の key.gleam の名、65 失敗の符号と status、66 数える口の Service の route、67 面が数える口の Service を呼ぶ、68 型から写す読み、69 アプリの間の読みの入口、70 人の確かめ、71 回数の天井、72 browser の cookie の名、73 媒体の置き場、74 入口の前段、75 入口の前段の ★、76 封じの宣言、77 持ち主ごとの欄、78 媒体の戻し、79・80 行ごとの時刻の起床(と読み)、81・82 cron の Args の窓(と時刻帯)、83 媒体の変換と縁のキャッシュ、84 鍵の替えの宣言、85 gear の module の指し方、86 指し先ごとの module の import。

### 並んで走る便への申し送り

- **I1:**作業木 `~/yumemism_repo/yumemi-016-i1` を 05:2x に見たとき、`git status` は空(test を足す前)。基点の `test/yumemi_016_g3_test.gleam` は `第 92 条`・`第 93 条` を字で見ている(この便で 85・86 に直した)。I1 が g3 の test を写したり、第 79〜93 条を字で見る test を足したりしたら、P1 の後に merge する側で番号を合わせる要る。I1 の results(11-13 の版)の「使った条の番号」の節は未読
- **B4:**design の B4 の行は「第 93 条の辿り」(G3 のゲート 2 の P1-2)を名指している。P1 の後では第 86 条。第 60 条は空けたまま

## README の節

足した節(`##` の順):

- `## Targets: Cloudflare Workers and AWS Lambda (0.16.0)`(宣言・契約・build.mjs と health・止まる条 58/59/61/62・★ の警告)
  - `### The Lambda shell`(CloudFront、after、秘密、`x.env`、失敗、本文の上限、流量の数え、AWS の口)
  - `### Faces on Lambda`(束ね方、bundler の設定、★ の面の入口、**Workers routes**、Workers との違い)
  - `### cron on both targets`(鍵・多くとも 1 回・やり直し方・`at`・id の seed)
  - `### The live signal on Lambda`
- `## Kits (0.16.0)`(条 46〜52、`yumemi` コマンド、URL から取る kit・gear は持ち主の lock の yumemi で build して走る、git・path の依存)
- `## Gears (0.16.0)`(コマンド、条 53〜57・85・86、指し先ごとの module、`"<gear>:<道>"`、検査の限り)
- `## yumemi/server ── the 0.16.0 declarations`
  - `### Typed reads (Read)` / `### Hand-written SQL verbs (verbs)` / `### More than one new id in a request` / `### A Service per due row (wakes)` / `### Windows for cron Args (Windowed)` / `### Daily caps per person (quotas)` / `### A step before the app (before)` / `### A human check (challenge, Challenged)` / `### Calls between apps (systems, SystemCall)` / `### Declarations met by a consent` / `### Media storage (blobs)` / `### Image variants and the edge cache (edge)` / `### Per-owner sealing, key rotation and lookup values` / `### Failure codes and statuses (failures)` / `### Intake (intake)`(record の Args を含む) / `### Business failures in queues and cron`

既存の節に足した・直した行:

- 頭の 1 文:「on Cloudflare Workers」→「on Cloudflare Workers and AWS Lambda」。Layout の表に `yumemi/server/target/*.mjs`・`aws/*.mjs` と `yumemi/kit`
- Elements:`attr.sandbox`。Named escapes:`yumemi.upload(file)` と失敗の `status`。Style の表:`Hide` と live module の `succeeded`
- 0.13 の `purgeIdempotency` の行:`Lambda` の app は鍵を取った起床だけ
- Worker env の行:`key_binding` は Secret Store binding か素の secret、32 字以上。0.16.0 の名は `targets.json` に
- Storage:`InObject` は 0.16.0 で閉じた(exit 4、構成子は 0.17.0 で消す)、`durable_objects` は `Lambda` の app で exit 4(第 60 条、gear の Workers の module を指す `DurableObject` は除く)、構成子は 0.17.0 で消す ── B4 の後の形で書いた
- Declarations:**The key** の箇条(32 字・短い鍵は 503 と `browser.key_missing`・鍵を替えると在来の cookie が全部無効)
- 数える口の受け:`?`・`#` を含む path を落とす。`ToService`:route を持たない(第 66 条)、面が呼ぶと止まる(第 67 条)

## CHANGELOG の節

`## 0.16.0 (unreleased)` の下に:

- `### Upgrading from 0.15.0`(破る変化を先頭に、各行に *Upgrade:*):`InObject` の exit 4 / browser の鍵の 32 字(503、鍵を替えると cookie が全部無効)/ 面の lock の全部の package の検査(第 46〜52 条)/ `RAISE`(P0001)が status の表を引く / Queue と cron の業務の失敗を回さない / 数える口の Service は route を持たない / 短い `SECRET_HMAC` の警告 / 数える口が `?`・`#` の path を落とす / Queue のやり直しで id が動かない / 生成物(`names.mjs`、`server.cron` の app の `shell.mjs` の 3 か所)
- `### Targets` / `### Kits and gears` / `### Declarations`(語ごとに 1 行と条の番号)
- `### Removed in 0.17.0`(`InObject` の構成子、`durable_objects` と `DurableObject` の構成子)

## 拾った「README に足す文」の出どころ

| 出どころ | 拾った先 | 拾わなかった・直した字 |
|---|---|---|
| y0 | Kits の「Dependencies by git or path」、CHANGELOG | 無し |
| d0 | 拾わない | 「生成が入っていない語は exit 1」の段は、全部の語の生成が入って要らなくなった(`reader/server.gleam` の `pending_notes` が空、D0 の results の注記どおり) |
| c1 | Targets の「The contract」 | 無し |
| c2 | Targets の宣言・health・条 58/61/62 | 「`Lambda` の殻は後の版で入る」は古いので落とした。条 58〜62 は `targets` を宣言した app だけに掛かる(`targets.gleam:50`)と書き足した |
| c3 | The Lambda shell の「AWS calls」 | 無し |
| c4a | The Lambda shell | `x.after` は「呼ばれたときに始まり、閉じた後に待たれる」(ゲート 2 の P2-3)。「Rate limits are not counted on Lambda yet」は B6 で古くなったので落とし、B6 の文に替えた |
| c4b | Targets の表・条 59・The Lambda shell の失敗 | 無し |
| c5 | cron on both targets | 設計の P1 の行(C5 P1-2・P1-3・P1-6)を足した |
| c7 | The live signal on Lambda | 無し |
| c8 | Faces on Lambda | `--keep-names` は R0 で要らなくなったので落とした |
| c9 | Calls between apps、Business failures | 鍵の名を今の字(`YUMEMI_APP_SYSTEM_KEY`・`<NAME>_SYSTEM_KEY`・`_PREVIOUS`、`system.mjs:9`・`:53`)に直した。「5 分の内のやり直しは断らない」は C10 の nonce で古いので落とした。IdP が app ごとに別の値を持つ但しを足した |
| c10 | Calls between apps、Business failures の `conflict` | ゲート 2 の P1-3(`max_retries`・`maxReceiveCount` が 3 未満なら log が出ない、cron の `conflict` は数えない)を足した |
| r0 | Faces on Lambda の「Any bundler setting」 | 無し |
| b1a・b1b・b1c | Typed reads | b1b の「組は B1c まで待つ」を落とした。B1c のゲート 2 の P1-1(Entity の読みは non-Option の列が NOT NULL の前提、codec の `[]` との違い)を足した。B1c の P1-2(数字だけの列の名)は直っていた(`typed_read.gleam:1737`)ので止めとして書いた |
| b2a・b2b | Hand-written SQL verbs | b2a の「lock と checks は後の版」を落とした。b2b の P1-5 は設計の行どおり「`List` の中の値型も `encode_<名>` を通る」。`conflict` を check の名にできない(C10)を足した。`SECRET_HMAC` の文は CHANGELOG へ |
| b3 | More than one new id | 「a new request (or a queue retry) draws new ids」は C5 の後は事実と違う(`outbox.mjs:7`・`:95`)ので、Queue のやり直しは同じ id と直した。秘密でない但しは設計の P1 の行のまま |
| b5 | wakes | ゲート 2 の P1(60 秒越え・毎分の掃除・`eachDue` の基盤の失敗)と P2-1(読みの形)・P2-4(`*/1` の綴り)を足した。条の番号は 79・80 |
| b6 | quotas、The Lambda shell の Rate limits | r1 の案の直し 4 つを当てた |
| b7 | A step before the app、The Lambda shell の秘密 | ゲート 2 の P1-2・P1-3 を足した |
| b8 | A human check、failures の P0001 | ゲート 2 の P2-2(試験用の秘密を本番に置かない)、P1-4 の (b)(c)、token の 2 度目は 400 を足した |
| b9・f2 | Declarations met by a consent | ゲート 2 の P1-4・P1-5・P1-6 を足した。第 67 条の文は `ToService` の箇条へ |
| b11a・b11b・b11c | Media storage、edge | 設計の P1 の行(B11b・B11c)を全部足した。I1 の 2(alias の `Blob`)も |
| b12a・b12b | Per-owner sealing | b12a の「Rekey は B12b で」を落とした。B12b のゲート 2 の P1-1・P1-2 を「限り」として書いた(下) |
| b13 | failures、`ToService`、Intake の Origins、browser の鍵 | 無し |
| b14 | Windowed | ゲート 2 の P1 を「限り」として書いた(下)。条の番号は 81・82 |
| b15a・b15b | Intake、record の Args、数える口、browser の鍵、契約の vars | 無し |
| g1・g2・g3 | Gears | g3 の差し替え(G2 の P2-5)を使った。設計の P1 の行(G3 のゲート 2:DO の export の条件・網の迂回・path の gear と印・★ の直の import)と G2 の P1-2(`add <url>` が持ち主の lock の yumemi で走る)を足した。条の番号は 85・86 |
| k1a・k1b | Kits | 無し |
| k3 | Elements・Named escapes・Style | r2 の案(差し替え込み)を使った |
| f1・f3・f4・k3f | 案の節が無い | f3・f4 の cache の直しは Kits の 1 文に。f1・k3f は test の中の Hex の扱いで、利用者に効かない |
| 設計の P1 の行 | 上の各行 | 全部拾った。`browser` の `key_binding` の直し、`kit add <url>` / `gear add <url>`、32 字と鍵の替え(README・CHANGELOG)、B3 の id、`server.cron` の `shell.mjs` の 3 か所(CHANGELOG) |
| I1(鷹野さんの追加) | Faces on Lambda の Workers routes、blobs の alias | 無し |

### B14・B12b の P1 を「限り」として書くか

- **B14(第 82 条が IANA の正の名 15 個を止める):書いた。**利用者が正しい名を書いて exit 4 に当たり、文言が古い別名を指すので、知らないと迷う。Windowed の節に「限り」として、例の名と「どちらの綴りも runtime では動く」を書いた
- **B12b P1-1(開けない行が頭に 1,000 行以上あると包み直しが進まない):書いた。**`remaining` が 0 にならず `previous` を外せない形で、`failed` を見ることを書いた
- **B12b P1-2(`x.lookup(label, value)` の順が Gleam の逆で、label を見ない):書いた。**取り違えると読みの穴と合わない値が黙って入るので、順が逆であることを名指した

## test

- 1 回目(条の振り直しの後):1034 passed、6 failures。g3 の 5 件は gear の文言が整数で番号を受けていた所(`gear.gleam:357`・`:382`・`:400`・`:1103`・`:1117`)の直し漏れ → 直した。k3 の 1 件は「The rate limit for the Hex API has been exceeded」(`build/k3-fx/plain.txt`)
- 2 回目(版を 0.16.0 に上げた後):1034 passed、6 failures。g2・k1b の 5 件は test が home の lock の minor を `0.15.0` の字で見ていた(`yumemi_016_k1b_check.mjs:145`・`:156`・`:178`、`yumemi_016_g2_check.mjs:176`・`:207`)→ `0.16.0` / `0.17.0` に直した。y0 の 1 件は Hex の rate limit(`build/y0-fx/a-gen.txt`)。fixture の 4 つの面の lock の yumemi も `0.16.0` に上げた(0.15.0 の版上げの commit `4e62149` と同じ形)
- 3 回目:**1039 passed、1 failure**。残る 1 件は `yumemi_016_k1b_test.new_test` の「the scaffold builds as a Gleam package」── scaffold の `gleam.toml` が Hex の `yumemi = ">= 0.16.0 and < 0.17.0"` を引き、`The package yumemi has no versions in the range >= 0.16.0 and < 0.17.0`(`build/k1b-fx/04-kit_a-build.txt`)。Hex に 0.16.0 が出るまで通らない。0.15.0 の間は 0.15.0 が Hex に在ったので通っていた。publish の後に流し直せば通る見込み(推測)。test の形は変えていない

## 気づいたこと(直していない)

- CHANGELOG の `## 0.15.0` は「(unreleased)」のまま。tag `v0.15.0`(2026-11-02)はある。Hex に出したかを俺は知らないので触っていない
- `gleam.toml` の `description` は「A framework for Gleam on Cloudflare Workers」のまま(指示が版だけなので触っていない)。README の頭の 1 文は Lambda を足した
- `src/yumemi/server/http.mjs:1406` の MCP の `initialize` が `spec.version??'0.15.0'` を既定に持つ
- 第 46 条は全部の面の `manifest.toml` の全部の package に掛かる(`kit.gleam:133` の `dependency_notes`)。dev 依存(`gleeunit` ほか)も lock に載るので止まる、と code から読んだ(走らせていない)。CHANGELOG の上げ方には「`manifest.toml` の package」とだけ書いた

## 確かめたこと / 確かめていないこと

確かめたこと:全体の `gleam test` 3 回(上)。条の番号の通しを script で 1〜86 に穴が第 60 条だけと確かめた。README・CHANGELOG の足した行に社内の名・日付・日本語が無いこと(`rg`)。案の字を code と突き合わせた所:system の鍵の名(`system.mjs`)、outbox の seed(`outbox.mjs`)、browser の鍵の 32 字と `absent`/`short`(`http.mjs:95`・`:131`)、Lambda の流量の数え(`target/lambda.mjs:223`)、health の本文と `dropped`(`health.mjs`)、条 58〜62 は `targets` を宣言した app だけ(`targets.gleam:50`)、生成の DDL の条件(`emit/back.gleam` の表)、`Challenged` の action の字(`cms.gleam:187`)、wakes の第 79・80 条の中身(`wake.gleam:9`)、第 46 条が全部の面に掛かること(`gen.gleam:291`)。
確かめていないこと:README の文を実の Lambda・CloudFront・API Gateway で確かめてはいない(各便の results の範囲を写した)。B4 が入った後の `InObject`・`durable_objects` の文言と README の字が合うかは B4 の後に見る要る。I1 の作業木の新しい test が条の番号を字で見るか(見たときは未着手)。`k1b new_test` が publish の後に通るか。

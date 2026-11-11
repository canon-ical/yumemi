# BRIEF yumemi-016-c2 ── 指し先の宣言 `targets` の読み・版の印・health・第 58・61・62 条

便: yumemi-016-c2(branch `impl/016-c2`、作業木 `~/yumemism_repo/yumemi-016-c2`、基点 `release/0.16.0` の `257d8d6`)
起案: 鷹野[PDM]、2026-11-12

**真壁さんへ(Opus)。**止め線は経過 2 時間。commit は `git-as 真壁`。tag・push・publish・`gleam.toml` の version・CHANGELOG・README は触らない。終端で柏木のゲート 2 を 1 回通す。

親ゴール: アプリが `targets` を宣言すると、生成器が版の印と health の口を書き、宣言の誤りを条文で止める。宣言しないアプリの生成物は 0.15.0 と 1 字も変わらない。
- 障害: 待機の側が古い版のまま眠り、router が生きているかしか見ない
- 障害: `<prefix>/_yumemi/` の下の FW の口(health・live・mcp・system)とアプリの route が重なる
- 障害: env の名が指し先ごとに違い、アプリに指し先の分岐が生まれる

## 現在地

- 設計の正典:`~/canonical/tech/_drafts/yumemi-lambda/design.v0.md` の「生成器の出力」「新しい条文」(第 58・61・62 条)、便の割りの C2 の行(先に読む)
- D0 が宣言の型 `Target`・`FaceEntry` と const `targets` を `src/yumemi/server.gleam` に置き、reader が読んで model に入れ、今は `targets` を書くと exit 1(「生成器の不足:0.16.0 の便 C2 で入る」、`src/yumemi/gen/reader/server.gleam:1305` 付近)で止まる。この便でその止めを外す(`targets = [Workers]` も含めて)
- C1 が `Target` の契約(`src/yumemi/server/target.mjs`・`target/workers.mjs`)を入れた。C1 のゲート 2 の所見:`briefs/gate2-yumemi-016-c1.md`
- 生成の `shell.mjs` は `src/yumemi/gen/emit/back.gleam:1341` 付近が書く

## どこまで

1. `targets` の読みを生かす:無ければ `[Workers]` と読み、生成物は今と 1 字も変わらない。`Lambda` を含む宣言は、この便では `build.mjs` と health までを書き、`shell.lambda.mjs` と `targets.json` は C4b の便の不足として exit 1 のまま名指しする
2. `targets` を宣言したアプリにだけ:`src/gen/build.mjs`(`{yumemi, input: <back_hash と同じ入力の hash>, targets}`)、生成の `shell.mjs` が `build` を import し、各入口の `<prefix>/_yumemi/health` の GET を答える(`SELECT 1` を 2 秒で切る、200 / 503、本文は design.v0 の形、秘密も行も載せない、認証無し)
3. 条文:第 58 条(`targets` が空・同じ指し先が 2 つ・`FaceEntry` の面が入口に無い は exit 4、module の file が無い は exit 3)、第 61 条(route・alias・attached が `<prefix>/_yumemi/health`・`/live`・`/mcp`・`/system/…` と重なる は exit 4。今の reader に同じ検査があれば寄せる)、第 62 条(宣言が読む env の名が `[A-Z][A-Z0-9_]*` でない、または Lambda の予約の名 ── `AWS_` で始まる名、`_HANDLER`、`LAMBDA_TASK_ROOT` ほか、AWS の文書「定義済みの環境変数」から写す ── と重なる は exit 4)。止める文言は条の番号と、どう書き直せばよいかを添える
4. C1 のゲート 2 の P1 のうち、列 S の 2 つを直す:
   - P1-1:`waitUntil` の無い execution で `worker.mjs` の `finally` が `target.after` の null で TypeError を投げ、応答が潰れる。`after` が無ければ待たずに流す形にする(sweep の確かさは cron が持つ)
   - P1-4:runtime の `http`・`runtime`・`outbox`・`cron` の 4 module が `targetOf` のために `target/workers.mjs` を import している。Workers の実装が Lambda の束に入らないよう、env を包む互換の口を指し先に依らない置き場に移すか、Workers の殻の側だけで包む形に替える
5. 宣言しないアプリの生成物が変わらないこと:`gen/fixtures/` の各 fixture を基点とこの便で生成し、1 字比べる(差 0)
6. test:`targets` を持つ小さな fixture で、`build.mjs` と health の答え(DB の偽が通る・落ちる・2 秒で切れる)、条ごとの止まりの文言
7. root の `gleam test`。合否は出力の字で見る。Hex API の失敗で落ちた件は、やり直して通ったことを書く

## しないこと

Lambda の殻(`target/lambda.mjs`・`shell.lambda.mjs`・`targets.json`、C4a・C4b)。C1 のゲートの P1-2(MCP と `AppSystem` が env から `SECRET_HMAC` を読む)と P1-3(最短長の検査)── `http.mjs`・`runtime.mjs` は並んで走る便(B15a・R0)が触るので、B15b の便に回す。`codec.mjs`・`contracts.mjs`(R0)。

## 失敗例

- 生成の `shell.mjs` の呼び方を変え、宣言しないアプリの生成物が変わった ── 5 の 1 字比べで止める
- `test/yumemi_live_check.mjs` の期限の check は 0.15.0 でも負荷の下で揺れる。この便の落ちと取り違えない

## 返すもの

`briefs/results-yumemi-016-c2.md`(1〜7 の充足、条ごとの文言、写した Lambda の予約の名の一覧と出典、test の数、1 字比べの件数、README に足す文の案、確かめていないこと)。commit は 1〜4 個。

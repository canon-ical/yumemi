# BRIEF yumemi-016-c1 ── 指し先の契約 `Target` と、Workers の実装

便: yumemi-016-c1(branch `impl/016-c1`、作業木 `~/yumemism_repo/yumemi-016-c1`、基点 `release/0.16.0` = forgejo/main `6908daf` = 0.15.0)
起案: 鷹野[PDM]、2026-11-12

**真壁さんへ(Opus)。**runtime の芯を替える便。止め線は経過 2 時間。commit は `git-as 真壁`。tag・push・publish・`gleam.toml` の version・CHANGELOG・README は触らない。終端で柏木のゲート 2 を 1 回通す。

親ゴール: runtime が env と execution を直に読まず、指し先の契約 `Target` だけを読む。Workers の上の振る舞いと、生成の `shell.mjs` は 0.15.0 と変わらない。
- 障害: runtime が Workers の部品(`waitUntil`・binding の `.get()`・Rate Limiting・DO の stub)を直に掴み、2 つ目の指し先を足せない
- 障害: 秘密の読み方が 3 通りに割れていて、指し先ごとに読みを足す所が散る
- 障害: ★ が runtime の内側の欄(`x.state.execution.waitUntil`)から `waitUntil` を取る

## 現在地

- 設計の正典:`~/canonical/tech/_drafts/yumemi-lambda/design.v0.md` の「棚卸しに足すもの」「指し先の契約」「契約の働き 1〜8」(先に読む。Lambda の実装の段は読むだけで、この便では書かない)
- 今 Workers を直に読む所(design.v0 が行で挙げている):`worker.mjs:13〜30`(`handlers`・`waitUntil`・`queue`)、`http.mjs:552`(合図の `waitUntil`)、`http.mjs:121〜129`(Rate Limiting)、秘密は `runtime.mjs:85`(`SECRET_HMAC`)・`runtime.mjs:422`(`Sealed` の KEK)・`http.mjs:76`(browser の鍵)が `.get()` だけ、`live.mjs:47` と `http.mjs:630` が「`.get()` か素の値」、`live.mjs:150`(DO の stub)、`outbox.mjs:231`(`env.OUTBOX.send`)
- 生成の `shell.mjs` は `handlers({dispatch,database,observe,sweep,consume})` を呼ぶ(`src/yumemi/gen/emit/back.gleam:1341` 付近)。この呼び方と生成物は変えない

## どこまで

1. `src/yumemi/server/target.mjs` に契約を置く:`Target` の形(JSDoc、design.v0 の叩き台の `after`・`secret`・`vars`・`outbox`・`limit`・`signal`・`app`・`assets`。`blobs`・`cache` は `null` の欄だけ)と `TargetError`(`code`・`status: 503`・`connector: 'target'`)
2. `src/yumemi/server/target/workers.mjs` に `workersTarget(env, execution)`:今の振る舞いのまま組む(秘密は「字ならそれ、`.get()` があれば呼ぶ」、limit は今の 3 つの binding の名の探し、outbox は `OUTBOX`、signal は `YUMEMI_LIVE`、app は `APP`)。`cloudflare:workers` を import する module は `worker.mjs` と `target/workers.mjs` の側だけに残す
3. `worker.mjs` の `handlers` が `target: workersTarget(env, execution)` を dispatch・sweep・consume に渡す。`handlers` の名と引数は変えない
4. `http.mjs`・`runtime.mjs`・`live.mjs`・`outbox.mjs`・`cron.mjs` を `Target` の読みに替える(秘密 5 か所・`waitUntil` 2 か所・流量 1 か所・合図 2 か所・outbox 1 か所)。秘密の短い鍵を断る検査は呼ぶ側に残す。`request.cf`(`http.mjs:698`)はこの便では触らない
5. ★ への口:connector と hook が受ける `x` に `x.after(promise)`・`x.secret(name)`・`x.vars(name)` を足す。`x.env` は残す(既存の ★ を壊さない)
6. 振る舞いが変わらないこと:既存の test(`gleam test` の 557 本ほか、`test/*_check.mjs`)が全部通る。生成物が変わらないこと:基点で `gen/fixtures/` の各 fixture を生成し、この便の後と 1 字比べる(差が 0)
7. test:偽の env と偽の execution で `workersTarget` を組み、秘密の 3 形(字・`.get()`・無い)、`after` が `waitUntil` に渡ること、`limit` の binding の探し、outbox の `send`
8. root の `gleam test`。合否は出力の `passed` / `failures` の字で見る

## しないこと

Lambda の実装(`target/lambda.mjs`)・`targets` の宣言の読み・`build.mjs`・health(C2・C4a の便)。SigV4(C3)。`src/yumemi/server.gleam` と back の reader(D0 の便が触る)。`request.cf`。

## 失敗例

- 生成の `shell.mjs` の呼び方を変え、指し先を宣言しないアプリの生成物が変わった ── 1 字比べで止める
- 秘密の読みを揃えるとき、`.get()` だけを読む所に字の値を通すようにして、Secret Store の binding の無い test が黙って通るようになった ── 無いときの振る舞い(fail closed の 503・log の行)は今のまま
- `waitUntil` が無い execution(test の偽)で、合図が投げずに落ちた ── 今の `http.mjs:550` の「binding か waitUntil が無ければ撃たない」を `after` でも保つ

## 返すもの

`briefs/results-yumemi-016-c1.md`(1〜8 の充足、替えた所の一覧と行、test の数、1 字比べの件数、README に足す文の案、確かめていないこと)。commit は 1〜4 個。

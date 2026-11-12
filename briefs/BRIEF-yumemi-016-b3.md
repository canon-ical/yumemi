# BRIEF yumemi-016-b3 ── 1 要求で n 個の id(`new_<entity>()`)

便: yumemi-016-b3(branch `impl/016-b3`、作業木 `~/yumemism_repo/yumemi-016-b3`、基点 `release/0.16.0` の `29641d3`)
起案: 鷹野[PDM]、2026-11-12

**真壁さんへ(Sonnet)。**止め線は経過 1 時間 30 分。commit は `git-as 真壁`。tag・push・publish・`gleam.toml` の version・CHANGELOG・README は触らない。**ゲート 2 は鷹野が起こす。真壁は柏木を起こさない。**

親ゴール: 1 つの要求の中で同じ Entity の id を何個でも、アプリが JS の手書きなしに作れる。
- 障害: Logic が id を 1 個しか得られず、アプリが seed から 2 個目以降を `@external` の JS で導いている
- 障害: 宣言しないアプリの生成物と id の並びが変わる

## 現在地

- 設計の正典:`~/canonical/tech/_drafts/yumemi-lambda/design.v0.md` の「B3 1 要求で n 個の id」
- runtime は既に seed と通し番号から id を導いている:`src/yumemi/server/runtime.mjs:83` の `seededId`、`:468` の `nextId`
- 生成の key:`src/gen/key.gleam`(`src/yumemi/gen/emit/back.gleam:843` 付近が書く)
- 消える JS の実物(読むだけ):`~/yumemism_repo/musearch/api/src/muse_day_ffi.mjs` の `secondId`・`nthId`、`service/customer_add.gleam`・`service/muse_settings_put.gleam` の `@external`

## どこまで

1. 生成の `gen/key.gleam` に `new_<entity>()`(`Step(EntityId)`)を足し、runtime の通し番号から id を作る。同じ要求の中で呼ぶたびに別の id、同じ seed と同じ呼びの順なら同じ id(やり直しで変わらない)。今の 1 個目の id と同じ通し番号の列を使い、既存の id の値を変えない
2. R0 のゲート 2 の P1(`briefs/gate2-yumemi-016-r0.md`)を 3 つ直す:
   - P1-1 生成の registry の `import './names.mjs';` は名を使わない import で、`"sideEffects": false` の束で落とされる。`names.mjs` が module の一覧を export し、registry がそれを使う(`named(...modules)`)形にする。`sideEffects: false` を写した束で落ちないことを test で縛る
   - P1-3 codec の framework の module の一覧は手で保っている。`src/yumemi/*.gleam` の構成子を持つ型の module が一覧に揃っていることを確かめる test を足す
   - P1-5 cron の `eachDue`・`hooked` を走らせる test を足す(生成の字の確かめでなく、走らせて振る舞いを見る)
3. 4 便のまとめの見直し(`briefs/gate2-yumemi-016-wave1.md`)の P1-3:`runtime.mjs` の `connectorFailureDiagnostic` が aws の口の失敗(`sqs SendMessage failed (403): …`)で status を出さない。正規表現でなく `cause.status` から取る(今の `fetch failed (NNN)` の形も出し続ける)
4. 宣言しないアプリの生成物の差:`gen/fixtures/` の各 fixture を基点とこの便で生成し、差を全部 results に挙げる。増えるのは新しい関数か行の足しだけにする
5. test:`new_<entity>()` を 3 回呼んで 3 つ違う id、同じ seed で回し直して同じ id、1 個目が今の `nextId` と同じ値
6. root の `gleam test`。合否は出力の `passed` / `failures` の字で見る。Hex API の失敗(rate limit)で落ちた件は、その module を単独で回し直して通ったことを書く

## しないこと

- `http.mjs`・`live.mjs`・`mcp.mjs`(列 H、B15b)。R0 の P1-2(`unnamed_type` を log に出す)は B15b
- `target/*.mjs`・`worker.mjs`・`back.gleam` の shell(列 S、C4a)。`back.gleam` は registry の行と key の書きだけを触る
- `server.gleam`・back の reader・`model.gleam` の宣言の型(列 D)。B2a の `ManualVerb`
- musearch のリポ(読むだけ)

## 失敗例

- `test/yumemi_live_check.mjs` の期限の check は 0.15.0 でも負荷の下で揺れる(基点で 4 回中 3 回落ちた)。この便の落ちと取り違えない
- 通し番号を新しく別に数えると、既存の `nextId` と同じ id が 2 度出る

## 返すもの

`briefs/results-yumemi-016-b3.md`(1〜6 の充足、生成物の差の一覧、test の数、README に足す文の案、確かめていないこと)。commit は 1〜3 個。

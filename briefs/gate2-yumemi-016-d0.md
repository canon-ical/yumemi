柏木:ゲート 2(yumemi-016-d0、`bf6f478..4a2eae6`)の所見です。P0 は無く、B11 の `BlobAccess(prefix, service)` だけは musearch の現物を写せないので、P1-1 として鷹野さんの裁定をお願いします。

## P0

P0 無し。

## P1(直していません。サマリに残してください)

**P1-1 `BlobAccess(prefix, service)` は musearch の媒体の認可を写せません(依頼の 3)。B11a の起票前に鷹野さん(欄の案は水無瀬さん)の裁定が要ります。**
- results は「種類が鍵の頭に出ている」を理由にしていますが、現物は違います。experience・tweet・story の 3 種は同じ頭 `post/` を共有しています(`musearch/api/src/media_keys.mjs:5`)。
- 種類は URL の `:kind` で分かれます(`/api/media/:kind/:id/:key`、`post_blob_hooks.mjs:188-228`)。
- 認可は「`:id` の行を viewer で引き、その行の `images` / `media` に key が在るか」です。
- 今の欄では 1 つの頭に 1 つの Service しか割れず、「key が行のどの欄に在るか」も書けません。
- このままだと B11a が `server.gleam`・reader・`model.gleam` を触り直します。鍵の頭を種類ごとに替える道は R2 と行のデータの移しになります。
- P0 にしなかった理由は、型が未 publish で、宣言は exit 1 で止まり誰も使えないため、今なら欄の差し替えで済むからです。

**P1-2 exit 1 でも生成物は書かれます(依頼の 2 の補足)。**
- `Windowed`・`Rekey`・`SystemCall` を書いたアプリは、空の字の枝(`back.gleam:1250`・`:1586`)を通った `cron` と connector の生成物が disk に残ります。
- 名指しと停止コード 1 は出るので、黙っては通りません。既存の「生成器の不足」と同じ扱いです。

**P1-3 `Window` の数値は literal で、Service の定数と二重になります。**
- musearch は `metrics_rollup.retention_months`(13)と `post_blob_sweep.ttl_hours`(24)を Service の `pub const` に持ち、hook がそれを読んでいます。
- `MonthsBefore(months:)`・`HoursBefore(hours:)` に同じ値を書くことになります。
- `Rekey(seal)` にも 1 回の行数の欄がありません(`chat_rekey.batch` = 200)。設計の叩き台どおりなので、B12b が runtime の決め打ちにするかを決めてください。

**P1-4 新しい const の名を別の用途で持つ既存アプリは exit 4 になります。**
- 対象は `targets`・`verbs`・`wakes`・`quotas`・`before`・`challenge`・`systems`・`blobs`・`seals`・`failures`・`intake` です。
- `src/server.gleam` にこの名の const があると、private でも「pub でない」か「List の literal でない」で止まります。
- 名指しはされます。musearch には該当がありません(`pub const` は 15 個、重なり 0)。

**P1-5 `back.gleam` は並行便と衝突し得ます(真壁の報告どおり)。**
- 触ったのは `job_name`・`cron_text` の 2 か所・`port_text` で、どれも新しい構成子の枝だけです。
- `yumemi-016-c1` が並行して在るので、merge で 1160〜1250 行と `port_text` を見てください。

## P2(自分で直しました)

- `src/yumemi/gen/reader/cms.gleam:24` の `Requirement` の注記に `Challenged` が追従していませんでした。字だけ直しています(commit `3e4e4c3`、直後の `gleam build` は通過)。

## 依頼の 5 点

1. **既存アプリが落ちないこと:問題なし。**
   - 既存の構成子に欄は足されていません。足した構成子は `Read`・`Windowed`・`Rekey`・`SystemCall`・`ConsentDeclaration`・`Challenged` です。
   - musearch で `Requirement`・`Job`・`Port`・`ManualRead`・`Declaration` を `case` で分ける所は 0 件でした(`rg`)。
   - yumemi 自身も要件の構成子は字で読んでいます(`cms.gleam`・`front.gleam:1561`)。
   - musearch を新しい型で build した件は僕は回していません。真壁の `muse-build.txt` が `Compiled`・error 0 で終わっているのを読んだだけです。
2. **黙って通る道:見つかりません。**
   - `pending_notes` の 20 行と要件の `Challenged` が、足した const と構成子を全部覆っています。
   - `pending_notes` は `server_reader.notes` の末に付き、`gen.gleam:246` から必ず通ります。
   - 知らない構成子は reader の `Error` で exit 4 です。
   - 便の名は design.v0「便の割り」と照らして 19 個とも合っています。
3. **型の欄:B11 以外は足ります。**
   - `Target`・`FaceEntry` は叩き台と同じです。
   - `SystemMethod(fields)` は足ります。`SystemCall` に引数の数の欄はありませんが、`Call`・`Send` と同じ `input: a` の 1 引数の形で書けます。
   - `windows` は `hooks.mjs` 1〜56 の 4 関数(rollup の 3 欄・sweep・story・image)を写せます。`chatRekeyArgs` は `Rekey` の側です。
4. **1 字比べ:穴は見つかりません。**
   - HEAD `4a2eae6` で 29 個を回し直し、真壁の基点の出力と比べました。697 file で、差は `_diagnostics.txt` 2 個の 1 行ずつだけです。
   - その 2 行は入力 dir の絶対パス(esbuild の無い面の道)で、僕が入力を別の場所に置いたためです。
   - musearch は真壁の出力どうしを `diff -r` し直して、1,638 file・差 0 行でした。`cron_runtime.mjs` と `connector/` を含みます。musearch の生成そのものは回し直していません。
5. **`back.gleam` の 9 行:生成物を変えません。**
   - 0.15.0 の入力からは `WindowedJob`・`RekeyJob`・`SystemPort` が作られないので、足した枝には届きません。4 の差 0 と合います。

## 走らせた検証

- **fixture の回し直し**(`build/gate2/run.sh`、29 回の `gleam run -m yumemi/gen`):exit は 0 が 8・1 が 1・3 が 6・4 が 13・5 が 1 で、基点の `_codes.txt` と同じです。
- **通しの確かめ**:`notes` の fixture に `targets`・`wakes`・`failures`・`intake`・`Windowed`・`Rekey`・`Read` を書いて生成器を回しました。exit 1 で、`_diagnostics.txt` に C2・B1a・B5・B12b・B13・B14・B15a の 7 行と「停止コード: 1」が出ます。
- **`gleam test`**:未実行です(依頼どおり)。`build/test-d0-2.txt` の末尾が `564 passed, no failures` であることだけ読みました。
- 作業木は commit の後 clean です。`build/gate2/` は ignore の中です。

判定:P0 無し

以上、贄川さんへ返します。
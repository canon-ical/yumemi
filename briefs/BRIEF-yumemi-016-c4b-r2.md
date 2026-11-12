# BRIEF yumemi-016-c4b r2 ── ゲート 2 の P1 4 件の裁定と P2 5 件

便: yumemi-016-c4b r2(branch `impl/016-c4b`、作業木 `~/yumemism_repo/yumemi-016-c4b`、基点はこの BRIEF の commit(r1 `63190d1` の上))
起案: 鷹野[PDM]、2026-11-12

**真壁さんへ(Opus、`--p0`)。**止め線は経過 1 時間。commit は `git-as 真壁`。tag・push・publish・`gleam.toml` の version・CHANGELOG・README は触らない。**ゲートは起こさない(この r2 は鷹野が読んで受ける)。**

親ゴール: 0.16.0 を publish する前に、外から見える契約(第 59 条の綴り・`targets.json` の形・版の印)を、後から締め直さずに済む形に決める。

## 現在地

柏木のゲート 2:`briefs/gate2-yumemi-016-c4b.md`(P0 無し、P1 5 件、P2 5 件)。

## どこまで(P1 は鷹野の裁定)

1. **P1-1 曜日は名だけ**:第 59 条で曜日の欄の数(`0`〜`7` のどれも)と、欄に 1 つだけ書く `L` を止める。通すのは `SUN`〜`SAT` の名(範囲・`,`・`<名>#<n>` を含む)。文言に名での書き方を添える。test の `"0 9 * * 2,4"`・`6#2` を名に、results の README の案の「1–7 or SUN–SAT」を直す
2. **P1-2 framework が読む env の名を `targets.json` の表に足す**:framework の runtime が決め打ちで読む env の名を全部挙げ(`DATABASE_URL`・`SECRET_HMAC`・`COOKIE_DOMAIN`・`ISOLATE_MARKER`・`IDEMPOTENCY_RETENTION_HOURS`・`DATABASE_READ_TIMEOUT_MS`・`DLEAM_SQL_ENDPOINT` と、grep で見つかる他の名)、表に載せる。分け方:
   - `t.secret` で読む鍵(`SECRET_HMAC` ほか)は `secrets`(殻の `secrets` の並びにも入れ、Secrets Manager から読む。無ければ null で 503 になる ── 閉じる向きで正しい)
   - `DATABASE_URL` は今 `driver.mjs` が env から直に読むので env に置き、表の注に「接続の字に password を含む。Lambda の env に素で載る」を 1 行。Secrets Manager へ移すのは後の便(この便では `driver.mjs` を触らない)
   - 残りは `vars`
   - 各行に「framework」と「app の宣言」の別を付ける
3. **P1-3 版の印の入れ漏れ**:`deploy_hash` に `manifest.toml`(依存の版)、yumemi の `release` の値、`src/` の下の生成の印の無い file を拡張子によらず全部(`.json` ほか。`node_modules`・`build` は外す)を足す。test を 1 本(`.json` を 1 字替えると変わる)
4. **P1-4 応答の本文の上限は殻で切らない**:`responseLimitBytes` と、`content-length` の 413・長さの分からない本文を途中で閉じる道を外す。上限は Lambda の側に任せる。`lambda.mjs:42` の注も消す。drain の待ち(backpressure)は残す
5. P2-1(drain の待ちで止まる):write の前と `drained` の後で `stream.destroyed||stream.writableEnded` を見て、reader を cancel して返す。柏木の再現(`destroy`・`error` で HANG)を check に 2 行、直す前の形で落ちることを確かめる
6. P2-2:Function URL の catch で `TargetError` は `error.status`(503)、他は 500
7. P2-3:失敗の log の `name` は字のときだけ、`reason` は殻が付ける `'unknown_cron'` だけ
8. P2-4:`targets.json` の CloudFront の path の並びを狭い順(live → media → 長い prefix)にし、「上から先に当たる」の注を 1 行。Scheduler の timezone(`UTC`)の欄を足す
9. P2-5:★ の警告の頭の名を、path を解いてから最後の名で取る
10. `node test/yumemi_016_c4b_lambda_check.mjs`・`node test/yumemi_016_c4b_shell_check.mjs`・`node test/yumemi_016_c4a_check.mjs` と gleam の `yumemi_016_c4b_test`・`yumemi_016_c2_test` の module を回し、合否を出力の字で見る。fixture の生成物は生成し直して commit。root の `gleam test` は回さなくてよい

## しないこと

P1-5(実機の確かめ、C8 の前の PoC)。`driver.mjs` を Secrets Manager に替えること。`gen.gleam` は 9 の 1 か所だけ(B2a と同じ所を書き替えているので、他の行に触らない)。r1 で触った file の外。

## 返すもの

`briefs/results-yumemi-016-c4b.md` に「r2」の節を足す(`targets.json` の env の表の全文を貼る)。commit は r2 の 1 本(この BRIEF の commit の上に積む。r1 と squash しない)。

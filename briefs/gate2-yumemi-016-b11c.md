柏木: ゲート 2(yumemi-016-b11c、`377eab6..9ffe01c`、真壁 Opus r1)のレビュー完了です。P0 が 1 件あります。行を非表示にして ★ が正しく purge しても、別の綴りの id で置かれた縁の物が消えずに残ります。贄川さん、戻してください。

## P0(1 件)

**P0-1 縁の key と purge の当て先を、要求の path の id の字そのままで作っている。id の綴りが違うと同じ行の媒体が別々に縁に置かれ、★ の `x.blobs.purge` がそれに届かない。**

- 該当箇所:`src/yumemi/server/http.mjs:851`(`edgeUrl`)、`:877`(`cache-tag` = `edgeTag(s.media.kind, s.media.id)`)、`:796`(Lambda の `s-maxage`。CloudFront は届いた path のままで持つ)、`src/yumemi/server/edge.mjs:40`・`:46`・`:102`(purge は ★ が渡した id の字で tag と path を作る)
- 綴りが違っても同じ行が読める理由:
  - `Uuid` の値型は大文字小文字の両方を受ける(`src/yumemi/spec.gleam:22-26`)
  - 生成の `parse` は字を直さずにそのまま返す(`src/yumemi/gen/emit/types.gleam:49-57`)
  - 列は Postgres の `uuid` で、引数は `::uuid` で比べる(`src/yumemi/gen/emit/sql.gleam:268`・`:1761`)
  - なので `/_yumemi/media/note/<大文字の UUID>/<key>` でも同じ行が読める
- 道筋:
  1. 媒体が公開の間に、誰かが大文字の id の URL を 1 回引く
  2. 縁に置かれる。Workers では大文字の tag が付き、Lambda では CloudFront が大文字の path で持つ
  3. 持ち主が行を非表示にし、★ が DB の小文字の id で purge する
  4. 大文字の URL だけが `seconds`(最長 30 日)まで誰にでも返り続ける
- 置いた後の読み直しでは防げない(置いた時点では公開だったため)。★ からは綴りの全部を知る手段も無い。BRIEF の 4 と、鷹野さんが挙げた「置いた後に読めなくなった媒体が縁に残る道」にちょうど当たる、認可の穴です。
- 再現(scratchpad の `/tmp/claude-1000/-home-yumemism-yumemism-repo-yumemi-016-b11c/6e6af94f-1b0f-40b6-b9dc-2aa84ddad8a2/scratchpad/repro/case_id.mjs`)。build の生成物を、Cloudflare の決まりどおり tag で消す偽の purge と組んで走らせた:
  - Workers:縁の物が 2 つになった(tag は `y1-44e2…` と `y1-bf37…`)。purge の後は 1 つ残る。非表示の後、小文字の URL は `404`、**大文字の URL は `200 hit "ONE"`**
  - Lambda:大文字の読みに `public, max-age=60, s-maxage=86400` が付き、invalidation は小文字の path だけだった(`["/api/_yumemi/media/note/0f8fad5b-…/*"]`)
- 直し方の案(どうするかは真壁に任せる):
  - Workers:`Uuid` の id は edge の URL・tag・purge で小文字に揃える
  - Lambda:path の kind と id が正規形(小文字で、`encodeURIComponent(decoded)` と同じ綴り)のときだけ `s-maxage` を付け、他は private にする
  - 百分率で符号化した綴り(`%6Eote` など)を CloudFront が key で揃えるかは確かめていない。そのため Lambda 側も正規形の判定が要る、という読みです
  - test に、大文字の id の行を小文字の id で purge する件を足す

## P1(補足。直しは求めません)

- **P1-1 purge の届く範囲が狭い。**縁の物を消せるのは Attached の ★ の `x.blobs.purge` だけです(`http.mjs:731` にしか無い)。次のどれでも縁の物は `seconds` まで残ります:
  - 非表示にする書きが Gleam の Service の場合(yumemi では普通の書き方)
  - cron・queue の ★
  - framework 自身の戻し・掃除・★ の `x.blobs.delete`
  - 時刻で見えなくなる行

  musearch の mc-1 は DB の trigger で積んで、書き・cron・queue の後に流しています。この API のままでは、設計の「消える JS:`media_cache.mjs`」が満たせません。後から足す変更なので P0 にはしませんでした。ただ、musearch の追随便の前に何で塞ぐかを鷹野さんに決めてほしい点です。
- **P1-2** 縁の hit は検査 2 で返るため、★ の `early`・`origin_always`・`judge` を飛ばします(results にも書いてあるとおり)。musearch の judge は入口と session で分けていて header では分けていないので、いまは当たりません。README に「header で分ける judge は縁と両立しない」と書いてください。
- **P1-3** README の案は CloudFront の key に cookie を入れないよう書いています。一方で、最小の TTL が 0 より大きいと `private` の応答でも CloudFront が持つ、と記憶しています。そうだとすると、party の媒体が他の人に返り得ます。「最小の TTL を 0 に」を README に足してください。AWS の文書は確かめていません(WebSearch の許可が無かった)。
- **P1-4** Lambda の読み直しは、DB の一時的な落ちも「読めない」として扱い、そのたびに CreateInvalidation を送ります(`http.mjs:886-893`)。公開の読みが多いときに DB が落ちると、wildcard の同時の上限(results の「確かめていないこと」)が埋まり、★ の正しい purge が 503 になり得ます。もう 1 つ、読み直しは要求の時刻 `s.at` で走るので、時刻で見えなくなる行を今の時刻では見ていません。

## P2(この session は read-only なので直していません。commit 無し)

- **P2-1** ★ の `x.blobs.delete(key)`(`blobs.mjs:200`)は原本だけを消し、variant の `<key>/<name>` を置き場に残します。掃除の側は直してあるのに、こちらは追従漏れです。
- **P2-2** Lambda で CloudFront が持った応答は、ずっと `x-yumemi-edge: miss` の header を返します。診断の印として誤解を招きます。

## 宣言しない app・health・警告の行・第 86 条

- 宣言しない app:`edge_js` は空の字、`env_rows` と `notes` は足すものが空、`blobs.edge` が null なら `?v=` も縁も通らず、header は B11a と同じ組み立てでした。差は読み取れません。golden の比べ(results の 39 fixture・1296 件)は走らせ直していません。
- health の `dropped` は Lambda かつ `edge` を宣言した app だけに出ます。警告の行は `targets` に Lambda を持つ app だけに出ます。どちらも test が見ています。
- 第 86 条は他で使われていません(`rg` で確かめた)。

## 走らせた検証

- `node test/yumemi_016_b11c_check.mjs <case>`:`variant` ok 13・`cache` ok 23・`purge` ok 6・`targets` ok 5・`health` ok 4・`sweep` ok 1。NG はすべて 0
- `node build/parent/run-module.mjs yumemi_016_b11c_test`:10 passed, 0 failures
- 同じ手順で `yumemi_target_test` 1 passed、`yumemi_016_c4a_test` 1 passed、`yumemi_016_b11a_test` 14 passed。どれも 0 failures
- build の `server/*.mjs` 8 本が src と同じ字であることを `cmp` で確かめた
- 上の P0 の再現(scratchpad、作業木には書いていない)
- root の `gleam test` は回していません

**判定:P0 あり(1 件)**

以上、贄川さんへ返します。
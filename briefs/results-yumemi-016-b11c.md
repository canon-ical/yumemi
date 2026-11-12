# results yumemi-016-b11c ── 媒体の変換と縁のキャッシュ(`edge`、契約の `transform`・`cache`)

便: yumemi-016-b11c(branch `impl/016-b11c`、基点 `release/0.16.0` の `377eab6`、BRIEF の commit `2a9df43`)
実装: 真壁[IM](Claude Opus、claude-makabe)、2026-11-13

## どこまでの充足

| # | 項 | 状態 | どこで |
|---|---|---|---|
| 1 | `Media` の variant の変換:Workers は Images の binding、Lambda は `transform: null` で変換済みの variant だけを配る | 済 | `http.mjs` の検査 2(`?v=`)・`variantOf`、`edge.mjs` の `imagesTransform`、`target/env.mjs`・`target/lambda.mjs` の `transform`。check `variant` 13 |
| 2 | 縁のキャッシュと purge を契約の `cache` に:Workers は Cache API と Cloudflare の purge、Lambda は CloudFront と `CreateInvalidation`(SigV4) | 済 | `edge.mjs` の `workersCache`・`purgeRows`、`aws/cloudfront.mjs` の `cloudfrontCache`、`http.mjs` の `edgeHit`・`edgePut`・`recheck`、★ の口の `x.blobs.purge`。check `cache` 23・`purge` 6・`targets` 5 |
| 3 | Lambda で落としたものを health の本文と生成の警告の行に出す | 済 | `health.mjs` の `dropped`(`blobs.mjs` の `droppedOn`)、`emit/blobs.gleam` の `edge_notes` の警告の行。check `health` 4、gleam `edge_is_generated_test` |
| 4 | 認可は両方の指し先で同じ。キャッシュが認可を飛ばして他人の媒体を返さない(公開でない媒体を縁に置かない) | 済 | 縁に置くのは「session も印も API key も Set-Cookie も無い閲覧者が Service の門と欄の照合を通って読めた」媒体だけ(`publicViewer`)。置いた後に読み直し、読めなければ消す。check `cache` の 9 件 |
| 5 | 条は第 86・87 条 | 第 86 条だけ使った | 下の「使った条の番号」 |
| 6 | test | 済 | 下の「走らせた test」 |

## 宣言の形

```gleam
pub const edge: server.Edge = server.Edge(
  images: Some("IMAGES"),
  cache: Some(server.EdgeCache(env: "MEDIA_CACHE", seconds: 86400)),
)
```

- 別の const にした(`Blobs` に欄を足さない)。B11a・B11b の `Blobs` の宣言と commit した fixture は 1 字も変わらない
- `images`:Workers の Images の binding の名。variant の形は既存の `media`(0.12)の `ImageVariant` の表を使う(新しい表を足さない)
- `cache`:`env` は purge の設定の env の名の頭。Workers は `<env>_ZONE`(zone の ID、32 桁の hex)と秘密 `<env>_TOKEN`(Cloudflare の API token、字か Secret Store の binding)、Lambda は `<env>_DISTRIBUTION`(CloudFront の distribution の ID、実行ロールの鍵で署名)。`seconds` は縁に残す長さ
- 型は `server.gleam`・`gen/model.gleam`・`gen/reader/server.gleam` の B11 の所だけに足した(`Edge`・`EdgeCache`、`Server.edge`)

## 振る舞い

媒体の読みの口は B11a の `<入口の prefix>/_yumemi/media/<kind>/<id>/<key>` のまま。`edge` を宣言した app だけが次を持つ。

- **variant**:`?v=<name>`(`media` の variant の名、知らない名は 404)。置き場の `<key>/<name>` に在ればそれを配る
  - Workers(Images の binding が在る):無ければ原本を WebP(品質 80、`width`・`height`・`fit`)にして `<key>/<name>` に置いてから配る。次からは置いた物を配り、変換は 1 回
  - Lambda(`transform: null`)・binding の無い Workers・画像でない原本・変換の落ち:原本を配り、`x-yumemi-variant: original` を付ける。この応答は縁に置かない。変換の落ちは `{"yumemi":"media.transform_failed"}` の 1 行(key は出さない)
  - 掃除(`sweepBlobs`)は原本と一緒に variant の `<key>/<name>` も消す
  - `edge` の無い app は今までどおり `?v=` を読まない(B11a の応答のまま)
- **縁のキャッシュ**(purge の設定が在る指し先だけ ── 消せない物は置かない。musearch `media_cache.mjs` と同じ決まり)
  - 縁に置く応答:session の party・API key・印(`_mb` の申告・同意)・応答の Set-Cookie のどれも無く、人の確かめ(`Challenged`)を要らない Service で読めた媒体。header は `cache-control: public, max-age=60`(Lambda は `, s-maxage=<seconds>`)、`vary: Cookie` を外し、`x-yumemi-edge: miss`
  - それ以外の応答は B11a のまま `private, max-age=60`・`vary: Cookie`
  - Workers:検査 2(session・DB より前)で Cache API を引き、在れば `x-yumemi-edge: hit` で返す(Service も置き場も走らない、`If-None-Match` の 304 も)。Range の要求は引かない。外れた公開の GET は応答の後の仕事で Cache API に置く(`cache-control: public, max-age=<seconds>`、行ごとの `cache-tag`)。縁の key は入口の origin・prefix・kind・id・key・variant・置き方の版で、cookie を入れない
  - Lambda:関数の中では引かず置かない。公開の応答の `s-maxage` で前の CloudFront に持たせる
  - **置いた後の読み直し**:置いた後(Lambda は応答の後)に同じ読みの Service をもう一度走らせ、欄に key が無い・落ちたら、Workers はその場の縁から消し、Lambda は行の path を invalidation する。読んでから置くまでの間に非表示が commit された取りこぼしを塞ぐ(musearch の `recheckAfterPut` と同じ考え)
- **purge**:★ の Attached の口の `x.blobs.purge([{kind, id}])`。行を非表示にした・媒体を外した書きの後に ★ が呼ぶ
  - Workers:Cloudflare の `POST /client/v4/zones/<zone>/purge_cache` に行の tag(`y1-` + SHA-256(`kind\nid`) の先頭 32 桁、100 個ずつ)
  - Lambda:`CreateInvalidation` に行の path の頭を入口ごとに(`<prefix>/_yumemi/media/<kind>/<id>/*`、id は符号化、1000 個ずつ)
  - 設定の無い指し先・`edge` の無い app は何も送らず 0。落ちた purge は `TargetError('cache_unavailable')`(503)
- **health**:`edge` を宣言した app の Lambda の本文に `"dropped":["transform","cache"]`(`images` を書けば `transform`、`cache` を書けば `cache`)。Workers と宣言の無い app の本文は変わらない
- **生成の警告の行**(exit 0、`targets` に `Lambda` を持つ app):`[exit 0 警告] server.gleam: edge ── Lambda では 媒体の変換(Images)── …、関数の中の縁のキャッシュ(Cache API)── … を落とす(health の dropped にも出る)`

### 「縁のキャッシュを落とす」の読み(贄川さん・鷹野さんに見てほしい点)

BRIEF の 2 は「Lambda は CloudFront のキャッシュと `CreateInvalidation`」、3 は「Lambda で落としたもの(変換・縁のキャッシュ)」。両方を満たす形として、Lambda で落とすのは**関数の中の縁(Cache API の引きと置き)**とし、公開の媒体は CloudFront が持つ(purge は実装した)。health の `dropped` の `cache` はこの意味で、警告の行にもそう書いた。CloudFront を前に置かない・`<env>_DISTRIBUTION` を置かない Lambda では縁は無い(全部 private)。health はこの env の有無を見ていない(health の口は env を受けない ── 殻を触らないため)。

## 契約(`target.mjs`)

- `Target.cache: (name) => EdgeCache|null` ── `{front, match, put, delete, purge({tags, paths})}`。Workers は `front: false` で match・put・delete を持ち、purge は tag を使う。Lambda は `front: true` で match・put・delete が null、purge は path を使う
- `Target.transform: ((binding) => Transform|null)|null` ── `{transform(body, {width, height, fit}) → {body, contentType}}`。Lambda は null
- `target()` の既定に `transform: null` を足した(`cache: null` は C1 から在る)

## 使った条の番号

- **第 86 条 媒体の変換と縁のキャッシュ(exit 4)**:`edge` を宣言したのに `blobs` が無い、`images` を書いたのに `media` の variant が無い、`images`・`cache` の `env` の名が `[A-Z][A-Z0-9_]*` でない、`seconds` が 60〜2592000(30 日)の外
- 第 87 条は使っていない
- env の名の Lambda の予約との重なり(第 62 条)・他の宣言との重なり(第 69 条)は、`targets.json` の env の表に `<env>_DISTRIBUTION` を足したので既存の検査が見る(`blobs.env_rows`)。Workers だけの `<env>_ZONE`・`<env>_TOKEN`・Images の binding は表に出していない

## 生成物の差の一覧

- **宣言しない fixture:39 個・1296 件(file と診断)が、基点 `377eab6` の生成器の出力と 1 字も違わない**
  - 基点は `git archive 377eab6` を scratchpad に展開し、作業木の `build/packages` を写して build した生成器。同じ `gen/fixtures/*` の写しに当てて比べた
  - script:`/tmp/claude-1000/-home-yumemism-yumemism-repo-yumemi-016-b11c/5bbe3e20-b073-4570-b357-c89ab096824e/scratchpad/dump.mjs`(出力 `base.json`・`new.json`)
- commit した fixture は 1 つも変えていない(`edge` を宣言した fixture は足さず、gleam の test が `gen/fixtures/blobs` の写しに `edge` を足して生成する)
- `edge` を宣言した app(blobs の写し)の差:
  - `src/gen/http_runtime.mjs`:`const blobs={…,detach:true,edge:{images:'IMAGES',cache:{env:'MEDIA_CACHE',seconds:86400},variants:{w1600:{width:1600,height:null,fit:'scale-down'}}},access:[…]}`
  - `src/gen/targets.json`:env の表に `MEDIA_CACHE_DISTRIBUTION`(vars)
  - 警告の行 1 つ(exit 0)
  - 殻(`shell.mjs`・`shell.lambda.mjs`)と `sql.mjs` は入力の hash の行の外は変わらない(test が縛る)

## 触った file と列

- 列 H:`src/yumemi/server/http.mjs`(媒体の口の検査 2 と `mediaRead`、その下に variant と縁の関数)
- 媒体:`src/yumemi/server/edge.mjs`(新しい)・`blobs.mjs`(`x.blobs.purge`・掃除の variant・`droppedOn`)・`health.mjs`(`dropped`)・`aws/cloudfront.mjs`(`cloudfrontCache` を足した。`createInvalidation` は変えていない)・`target.mjs`(typedef と `transform` の既定)
- 宣言:`server.gleam`・`gen/model.gleam`・`gen/reader/server.gleam`(B11 の語の所だけ)、`gen/emit/blobs.gleam`
- **列 S の `target/*.mjs` を 1 か所ずつ触った**:`target/env.mjs` は `target({…})` の `blobs` の次に `cache`・`transform` の 2 行と import 1 行、`target/lambda.mjs` は `blobs` の次に `cache`・`transform` の 2 行(と注記 1 行)と import 1 行。Target の欄を足すのに要る最小の所で、B11a が `blobs` を足したのと同じ所
- 列 S の `back.gleam`・`worker.mjs`、列 R の `runtime.mjs`・`emit/runtime.gleam`・`emit/codec.gleam`・`emit/verb.gleam` は触っていない
- test:`test/yumemi_016_b11c_check.mjs`・`yumemi_016_b11c_test.gleam`・`yumemi_016_b11c_test_ffi.mjs`(新しい)。`yumemi_target_check.mjs`・`yumemi_016_c4a_check.mjs` の「`cache` は null」の 2 件(C1・C4a の仮の縛り)を「名を受ける関数で、設定が無ければ null」に直した(B11a が `blobs` で同じ直しをした)

## 走らせた test

- `node test/yumemi_016_b11c_check.mjs <case>`:`variant` 13・`cache` 23・`purge` 6・`targets` 5・`health` 4・`sweep` 1 件、全部 ok・NG 0(`build/b11c-check-counts.txt`)。合否は回数(変換・置き・引き・invoke・purge の呼び)と状態(置き場・縁の中身・header)で縛り、時刻を待たない
- gleam module(`node build/parent/run-module.mjs <module>`、`gleam build --target javascript` の後):
  - `yumemi_016_b11c_test` **10 passed, 0 failures**(生成 4・子の node 6)(`build/b11c-mod-b11c.txt`)
  - 触った file を読む module:`yumemi_016_b11a_test` 14・`b11b` 10・`yumemi_aws_test` 1・`yumemi_target_test` 1・`c2` 11・`c4a` 1・`c4b` 11・`c9` 6・`d0` 7・`b7` 8・`b6` 13・`b13` 12・`b15a` 9・`b15b` 16・`b9` 12・`b8` 15・`yumemi_idem_test` 6・`yumemi_mcp_test` 4・`c10` 6・`b12a` 15。全部 0 failures(`build/b11c-mod-<module>.txt`)。`yumemi_target_test`・`c4a` は上の仮の縛りを直す前は 1 failure ずつ
- `gleam build --target javascript`:error 無し(警告は既存の `secret.gleam` の 1 件)。`npm ci` を入れた(`build/b11c-npmci.txt`)
- root の `gleam test` は回していない(検収の形のとおり)

## README に足す文の案

> **媒体の variant と縁のキャッシュ(`edge`)。**`pub const edge: server.Edge = server.Edge(images: Some("IMAGES"), cache: Some(server.EdgeCache(env: "MEDIA_CACHE", seconds: 86400)))` を `src/server.gleam` に書くと(`blobs` と `media` が要ります)、媒体の読みの口 `<入口の prefix>/_yumemi/media/<kind>/<id>/<key>?v=<name>` が `media` の variant を配ります。Workers では Images の binding `IMAGES` で最初の 1 回だけ WebP に変換し、置き場の `<key>/<name>` に置きます。Lambda は変換しません ── 置き場に変換済みの `<key>/<name>` があればそれを、無ければ原本を配ります(`x-yumemi-variant: original`)。縁のキャッシュは、ログインも申告の印も無い閲覧者が読めた媒体だけを置き、Workers では Cache API(purge は env `MEDIA_CACHE_ZONE` と秘密 `MEDIA_CACHE_TOKEN` の Cloudflare の purge by tag)、Lambda では応答の `s-maxage` で前の CloudFront に持たせます(purge は env `MEDIA_CACHE_DISTRIBUTION` への `CreateInvalidation`、実行ロールに `cloudfront:CreateInvalidation` が要ります)。purge の設定が無い指し先は縁に置きません。行を非表示にしたら、★ の口で `x.blobs.purge([{kind: "post", id}])` を呼んでください。呼ばなければ縁の物は `seconds` まで残ります。CloudFront の cache policy は query の `v` を key に入れ、cookie を key に入れないでください。Lambda で落とすもの(変換、関数の中の縁)は `/_yumemi/health` の `dropped` と生成の警告の行に出ます。

## 確かめていないこと

- Cloudflare・AWS の実機(偽の Images・Cache API・purge の API・CloudFront だけ)。Images の binding の `input().transform().output()` の形は musearch `screen/image_webp.mjs` の写しで、本物の Images で回していない
- CloudFront の wildcard の invalidation は同時に進めてよい数に上限がある(wildcard の path は 15 個まで同時に進行、と覚えているが文書で確かめていない)。行ごとに入口の数だけ wildcard を送るので、非表示が続く app は上限に当たり得る。落ちた purge は ★ に 503 で返る(数えて間引くことはしていない)
- Lambda の読み直しは応答の後の仕事だが、CloudFront が応答を持ち終える前に走り得る。読み直しの後・CloudFront が持つ前に非表示と invalidation が来ると、その物は `seconds` まで残る(musearch の Cache API の形より窓が広い)
- 縁に置く判定は「session も印も無い閲覧者で通った」で、★ の `judge` の hook が header(国・UA ほか)で分けている app では、ある閲覧者に通った物が縁から誰にでも返る。縁の hit は検査 2 で返るので、検査 3〜9 の ★ の hook(`early`・`origin_always`・`judge`)も走らない
- purge は ★ の Attached の口だけで、cron・queue の仕事の ★ からは呼べない(`x.blobs` が Attached の口にしか無い ── B11a のまま)。framework が自分で purge するのは置いた後の読み直しだけで、B11b の戻し(行から外れた媒体)では purge しない(縁の物は `seconds` まで残る)
- Workers の Cache API に置く物の大きさは見ていない(Cache API の 1 物の上限 512 MB より、媒体の上限 20 MiB が小さい前提)
- health の `dropped` は宣言から出し、purge の env の有無は見ていない(上の「読み」)
- Range(206)は B11a のまま持たない。Range の要求は縁を引かず、通常の道で全体を 200 で返す(公開なら置き直す)

## DDL

無し。

---

## r2 ── P0-1 縁の key・tag・purge を正規の綴りに揃える(真壁、claude-opus-5-5、--p0、2026-11-13)

BRIEF r2(`19c0b89`)。柏木のゲート 2 の P0-1 だけを直した。P1 は直していない。

### 直したこと

| # | 項 | どこで |
|---|---|---|
| 1 | 縁の key(Workers の `edgeUrl`)・`cache-tag`・purge の tag と path の id を、`<id>` の列の型の正規の綴りで作る。★ の `x.blobs.purge` に渡された id も同じ関数で揃える | `edge.mjs` の `edgeId(access, kind, id)`(B12a の `seal.mjs` の `canonicalKey` をそのまま使う ── 移さず import)。`http.mjs` の検査 2 が `s.media.id` を正規の綴りにする(`edgeUrl`・`edgePut`・`recheck` はそれを使う)。`purgeRows` は `access` を受けて行の id を揃える(`blobs.mjs` が `config.access` を渡す) |
| 2 | Lambda:path の kind と id の区間が `encodeURIComponent(正規の綴り)` と同じ字のときだけ `s-maxage`。他は private で縁に置かない(読み直しもしない) | `http.mjs` の `s.media.canonical` と `mediaRead` の `cache`(`front` の縁だけに掛ける。Workers は key を正規の綴りに作り直すので、綴りが違っても置く) |
| 3 | 生成:`edge` を宣言した app の `blobs.access` の各行に `id:'<SQL の型>'`(読みの Service の Args の 1 つ目の欄の型 ── Uuid の値型は `uuid`、`Int`・`Range` は `integer`、`Key(E)` は E の key の列の型、他は `text`) | `emit/blobs.gleam` の `id_kind`・`shape_kind`。`edge` の無い app は出さない(B11a・B11b の生成物と commit した fixture は変わらない ── `undeclared_app_has_no_edge_test` が fixture との一致で縛る) |

- 列の型を path の Args の欄の型から取ったのは、`<id>` が入るのがその欄で、その欄の型が SQL の比較の cast(`::uuid`)を決めるため。`text` の列は字のまま(大文字と小文字は別の行)
- `edgeId` は `access` に `id` の無い kind を字のままにする(`canonicalKey` の `default`)

### 走らせた test(この便の module と触った所だけ)

| module | 結果 | 出力 |
|---|---|---|
| `yumemi_016_b11c_test` | 12 passed, 0 failures(r1 の 10 に `access_carries_id_kind_test`・`canonical_test` を足した) | `build/r2-yumemi_016_b11c_test.txt` |
| `yumemi_016_b11a_test`(`http.mjs`・`blobs.mjs` を触った) | 14 passed, 0 failures | `build/r2-yumemi_016_b11a_test.txt` |
| `yumemi_016_b11b_test`(`blobs.mjs`) | 10 passed, 0 failures | `build/r2-yumemi_016_b11b_test.txt` |
| `yumemi_016_b12a_test`(`seal.mjs` を import した) | 15 passed, 0 failures | `build/r2-yumemi_016_b12a_test.txt` |

check `canonical`(`test/yumemi_016_b11c_check.mjs`)の 9 件。偽の Cloudflare は渡した偽の Cache API から `cache-tag` の合う物を消す(Cloudflare の purge by tag の決まり、柏木の再現と同じ組み方):

- Workers:大文字の uuid で読んだ物が小文字の id の key と tag で置かれる/小文字・`%6Eote`・`%30f8f…` の綴りが同じ 1 つの物に hit する/★ の小文字の purge で消える/非表示の後は 3 つの綴りとも 404 で縁から返らない/★ が大文字で渡しても小文字の tag/`id` の無い kind は字のまま
- Lambda:大文字の id・百分率の id・百分率の kind は `private, max-age=60` で `x-yumemi-edge` 無し/小文字の正規の path だけ `s-maxage=86400` で読み直しも 1 回だけ/★ が大文字で purge しても invalidation は小文字の path
- 直す前の `http.mjs`・`edge.mjs`・`blobs.mjs`(`9ffe01c`)に戻して同じ check を回すと 9 件中 8 件が NG(「非表示の後」は大文字の URL が `[200, 縁から]` ── P0 の再現)。戻して直した版で全部 ok

`gleam format` を `emit/blobs.gleam` と `test/yumemi_016_b11c_test.gleam` に当てた(r1 の 2 か所の折り返しも変わった)。

### 確かめていないこと(r2)

- 生成器の `id_kind` で `Int`・`Range`・`Key(E)` の枝は test で回していない(`text` と `uuid` だけ)
- Args の 1 つ目の欄が `String` で列が `uuid` の app(Service の Args と Entity の key の型が違う)は `text` になり、揃えない。生成器はその食い違いを止めていない
- CloudFront が百分率の綴りを key で揃えるかは確かめていない(揃えても揃えなくても、正規でない綴りは private にしたので縁に載らない)
- P1(柏木の補足)は直していない

### DDL(r2)

無し。

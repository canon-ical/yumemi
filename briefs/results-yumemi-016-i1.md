# results yumemi-016-i1 ── 両方の指し先の通し(同じ fixture のアプリを Workers と Lambda で同じ test に通す)

真壁[IM](claude-opus-5-5)、2026-11-13。branch `impl/016-i1`、基点 `b7d91fa`(BRIEF `6391ecc`)。

## 鷹野さんに見てほしいこと 2 つ

1. **fixture は既存のものを広げず、新しく `gen/fixtures/both_targets` を作った。**
   - 最初は `blobs`(B11a)に article の面 `public` を足したが、2 か所で止まった
     - 生成が exit 1 で止まる:下の「見つけた食い違い」の 2
     - 生成を通しても、app の `gleam build` が 17 件の型の誤りで落ちる:下の 3
   - article 系の back(`article`・`blobs`・`lambda_target`)は生成器の入力の見本で、今の yumemi では compile できない
   - そこで notes / manual_verb(B2a の check が build している形)を土台に、小さい app と面を一から書いた
2. **wrangler の `routes` は yumemi が書かない(利用者の file)。**
   - そこで fixture に `wrangler.jsonc` を 2 本置き、test はこの 2 本と生成の振り分けを突き合わせた
   - musearch の今の `api/wrangler.jsonc` は prefix を `<host>/api/*` だけで書いている。この形だと素の `/api` と `/media` の行き先が指し先で違う(下の 1)

## どこまで

| # | 項 | 充足 | 証拠 |
|---|---|---|---|
| 1 | fixture のアプリ 1 つ:`targets` 2 つ、面 1 つ、読みと書きの Service、cron(`Wake`)、媒体(`Blobs`)、前段(`Before`) | 済 | `gen/fixtures/both_targets`。生成は exit 0(警告 2 行) |
| 2 | 同じ test の並びを Workers(workerd)と Lambda(偽の event)で走らせ、status と本文が一致する。DB は両方で同じ偽 | 済 | check の 60 件。下の「check の中身」 |
| 3 | wrangler の `routes` と生成器の path の割り(C8 の `target/faces.mjs`)を突き合わせる | 済 | 30 の URL が同じ所へ行く。`<prefix>/*` だけの表は食い違いとして捕まる |
| 4 | 落とした働き(変換・縁のキャッシュ)は Lambda の health の本文に出て、ほかの応答は一致する | 済 | health:Lambda は `"dropped":["transform","cache"]`、Workers は欄無し。`target` と `dropped` を除いた本文は一致 |
| 5 | test は秒の閾値に掛けない。workerd の起動待ちは ready の印で待つ | 済 | `--control-fd` の `{"event":"listen","socket":"http","port":N}` で待つ。spawnSync に timeout は置いていない |

### fixture `gen/fixtures/both_targets`

- app(back)
  - Entity `Note(id, title, body)`。`auto_key` の id で、主体も相も無い
  - Service
    - `note_read`:読み、Anyone
    - `note_create`:書き、Anyone、`NoteCreated` を返す
    - `note_wake`:書き、System だけ。題を `woken` に替える
    - `note_media`:読み。媒体の key `cover.png` を返す
  - 入口 2 つ
    - `public`:host `PUBLIC_HOST`、prefix `/api`、`AllPages`。面 `public` を持つ
    - `ops`:host `OPS_HOST`、prefix `/api`、`NoPages`。面を持たない
- `server.gleam` の宣言
  - `targets`:`[Workers, Lambda(faces: [])]`
  - `wakes`:`Wake("note_wake", "due")`。毎分の式 `* * * * *` が殻に出る
  - `before`:`refuse_blocked`(★ `src/front.mjs`)。`/api/blocked` を dispatch の前に 403 で閉じる
  - `media`・`blobs`:`BlobAccess("note", "note_media", ["images"])`
  - `edge`:`Edge(images: Some("IMAGES"), cache: Some(EdgeCache("EDGE", 60)))`
- 面 `public`
  - 頁 2 つ
    - `/note/:id`:`note_read` を `APP` で引き、block `Note` に描く
    - `/status`:app を引かない
  - `priv/static/fixture.css`
- ★ の JS は Workers の部品に触れない(生成の警告は面の逃げ道の数と edge の落としの 2 行だけ)
- `wrangler.jsonc`(app)と `public/wrangler.jsonc`(面)
  - app の routes:`www.example.com/api`・`/api/*`・`/media`・`/media/*`、`ops.example.com/*`
  - 面の routes:`www.example.com/*`。ほかに `assets` と `services: APP`

### check の中身(`test/yumemi_016_i1_check.mjs`、子の node)

- 写しの木(`build/i1/both_targets`)で、app と面を `gleam build`
  - `gleam.toml` と manifest は B2a の check と同じく article/public から写す
- 偽の DB:node の HTTP 1 つ
  - 両方の殻の `driver.mjs` を `test/yumemi_016_i1_driver.mjs` に差す。Workers は esbuild の plugin、Lambda は registerHooks
  - driver は鍵と穴の値を POST する。表と答えは node の側が持つ
  - 並びの前に、表を同じ初めの形に戻す
  - 要求ごとに引いた鍵の並びも、指し先ごとに記録して比べる
- 偽の置き場:node の HTTP 1 つ(path-style)
  - Lambda は生成の殻の S3 の口(`MEDIA_ENDPOINT`、SigV4)で引く
  - Workers は workerd の wrapped binding(`test/yumemi_016_i1_r2.mjs`、R2 の binding の形)で、同じ HTTP を引く
- Workers は workerd 1 つに 3 つの Worker を載せる
  - app:生成の `shell.mjs` の束
  - 面:面の生成の `shell.mjs` の束
  - 縁:`test/yumemi_016_i1_edge.mjs`。Cloudflare の縁の代わり
    - fixture の wrangler 2 本の routes で、app か面へ振る
    - 面に当たった GET は、先に `assets`(disk の service)を引く
    - app の `scheduled` は service binding の `scheduled()` で起こす。compat flag `service_binding_extra_handlers` が要るので、workerd に `--experimental` を渡す
  - workerd の外向きは network の service で 127.0.0.1 を許す
- Lambda は同じ process で生成の `shell.lambda.mjs` を import する
  - Function URL の event:`x-forwarded-host` と origin の秘密を付ける
  - Scheduler の event:`{yumemi:'cron', cron, at}`
  - 秘密は Secrets Manager の偽で返す。静的な file は `LAMBDA_TASK_ROOT/static/public/` に置く
- 並び 18 段(どの段も status と本文を突き合わせる。本文は作った id を `<created-id>` に替えて比べる)
  1. 読み
  2. 書き(ops の入口)
  3. 作った覚え書きの読み
  4. Type の上限を超える書きは 400
  5. 起床で題が `woken` になる
  6. 同じ予定の時刻の 2 回目の起床は鍵だけ取って何も走らない
  7. 起床の後の読み
  8. 無い覚え書きは 404
  9. 面の頁(面 → app):頁の HTML に app の答え `woken / the body of fresh` が入る
  10. 無い覚え書きの頁は 404
  11. app を引かない頁
  12. 静的な file
  13. 媒体の読み
  14. Service の挙げない key は 404
  15. 前段の 403
  16. ops の host の `/note/…` は app の 404(面へ行かない)
  17. 素の `/api` は app の 404
  18. health
- 各段で比べるもの
  - status と本文が同じ
  - content-type が同じ(静的な file を除く。下の「確かめていないこと」)
  - 引いた文の鍵が同じ順
  - 起床の段だけは別の比べ方
    - 4 つの掃除は Promise で並ぶので、鍵の並びは集合で比べる
    - 掃除の外の文(列挙・root・書き・監査)は順で比べる
- 作った id は要求ごとの乱数の seed から採番する(`http.mjs:365`)ので、指し先の違いでなく要求の違い。両方が uuid で、互いに違うことを 1 件で見る
- 起床は両方の指し先で起きても 1 回だけ:同じ偽の DB を共に引いて、順を替えて 2 回試す
  - Workers → Lambda(同じ予定の時刻):仕事は Workers で 1 回走る。Lambda は `framework/cron_lease_take` だけ引いて何もしない
  - Lambda → Workers(次の分):逆の側で同じになる
- routes の突き合わせ
  - 振り分けの表 `const faces=…` は生成の殻から読む。`faceRouter` の表がそれ
  - 2 つの host × 15 の path の行き先(app か面)を比べる
    - wrangler の側:`test/yumemi_016_i1_routes.mjs` の `pickRoute`
    - 生成の側:`faceRouter`
  - 網の目の確かめ:prefix を `<prefix>/*` だけで書いた表を渡すと、食い違いが捕まる。捕まるのはちょうど `www.example.com` の `/api` と `/media` の 2 件(Lambda は app、Workers は面)

## 見つけた食い違い(直しはしていない。どの便のどの file か)

1. **musearch `api/wrangler.jsonc` の routes(musearch `049ad01b5`)は prefix を `<host>/api/*`・`<host>/media/*` だけで書いている。**
   - 素の `/api` と `/media` の行き先が指し先で違う
     - Workers:api の Worker に当たらない。production は `www/wrangler.jsonc` の custom domain で面の Worker へ行く(staging は www の routes 次第)
     - Lambda:`src/yumemi/server/target/faces.mjs` の `under` が、prefix そのものも app に数える
   - 今の害は小さい。どちらも 404 だが、本文が違う(app の JSON と面の頁)
   - 直しの向きは鷹野さんが決める。候補は 2 つ
     - (a) README で「`<prefix>` と `<prefix>/*` の 2 本を書く」と言う
     - (b) `faces.mjs` を `<prefix>/` で始まる path だけにする
   - fixture の wrangler は (a) の形で書いた
2. **B11b の fixture `gen/fixtures/blobs` の Tag(`banner: Option(Banner)`、`pub type Banner = Blob`)に面を足すと、生成が exit 1 で止まる。**
   - 面の Out の module(`src/yumemi/gen/emit/front.gleam:6639` が書く `public/src/gen/out/article_read.gleam`)に `banner: Option(Banner)` が出る
   - `Banner` が定義も import もされず、`gen_ffi.mjs:431` の「client Out decoder 用 Gleam build に失敗した」で止まる
   - 指し先の違いではない。Entity の `Blob` の欄に alias を使い、その Entity を面が読む app は生成できない
   - 便は B11b(媒体の欄)と面の Out の生成の境目
3. **article 系の fixture(`article`・`blobs`・`lambda_target`、`cms` も同じ形)の back は、今の yumemi で `gleam build` できない。**
   - 主な誤り
     - `yumemi/idp` が無い(`entity/staff.gleam`)
     - `Http` に `pages` が無い
     - `q.Article`・`q.ArticleEntered…`(今は `gen/query/from`・`field`)
     - `verb.advance_article` の引数が 2 つ(今は 3 つ)
     - `yumemi/page.PageSize`
     - `article_blob_save` に `logic` が無い
   - 生成器の入力の見本としては働いている。build を要る便は、notes 系の fixture か新しい fixture を使う
4. (指し先の違いではない、浅い確かめ)**`auto_key` でない Entity の create は、Draft の鍵の欄を使わず、鍵を採番する。**
   - runtime の表の穴が `['id']`(`src/yumemi/server/runtime.mjs:479` の `x.nextId()`)
   - 最初に書いた `Note(slug)` で、Args の slug `fresh` を `NoteDraft(slug: …)` に渡した
     - 応答は `{"slug":"fresh"}` だった
     - 偽の DB の `verb/create_note` の `$1` には uuid が来た
   - article の `verb/create_article` の表も同じく `['id']`
   - 意図した振る舞いかは確かめていない

## 使った条の番号

- 新しい条は足していない
- fixture の生成が触れる既存の条
  - 第 58 条(指し先の宣言)・第 59 条(cron の式の写し。`* * * * *` → `cron(* * * * ? *)`)
  - B5 の Wake の条(第 80・81 条。行は出ない)
  - 第 61 条(`<prefix>/_yumemi/` は FW のもの。fixture は重ねていない)

## 生成物の差の一覧

- 生成器(`src/`)は 1 字も触っていない:`git diff b7d91fa -- src/` は 0 行
  - 宣言しない fixture(既存 39 個)の生成物は、作りの上で基点と同じ
  - 全 fixture を舐める `yumemi_016_g1_test`(第 53〜57 条の行が出ない)は、新しい fixture を含めて 22 件通った
- 足した生成物:`gen/fixtures/both_targets` の全部(86 file)
  - ★ 以外は `gleam run -m yumemi/gen -- gen/fixtures/both_targets gen/fixtures/both_targets` で生成した
  - 面の esbuild は root の `node_modules/.bin/esbuild` を一時の symlink で指し、生成の後に消した
  - 手で直した生成物は無い
- `regenerated_fixture_matches_test` が、今の `generate` の出力と committed の file を比べる
  - 比べないもの:`.gleam` は在ることだけを見る(main が整形して import の順が変わる)。`db/queries/verb/` は main が書かない

## 触った file

- 足した
  - `gen/fixtures/both_targets/**`
  - `test/yumemi_016_i1_test.gleam`・`_test_ffi.mjs`・`_check.mjs`・`_driver.mjs`・`_edge.mjs`・`_r2.mjs`・`_routes.mjs`
- 変えた:無い(`src/`・`gleam.toml`・`package.json`・CHANGELOG・README は触っていない)

## test

`gleam build --target javascript` の後に `node build/parent/run-module.mjs <module>` で回した。root の `gleam test` は流していない。

| module | 結果 | 出力 |
|---|---|---|
| `yumemi_016_i1_test`(新) | 2 passed, 0 failures | `build/i1-test.txt` |
| `yumemi_016_g1_test`(全 fixture を舐める) | 22 passed, 0 failures | `build/i1-g1.txt` |

- `yumemi_016_i1_test` の中身
  - `both_targets_answer_the_same_test`:check の 60 件が全部 ok
  - `regenerated_fixture_matches_test`
- check は単独でも 3 回回し、3 回とも 60 ok / 0 NG(`build/i1-check-1.txt`〜`-3.txt`)
- workerd が残らないことを `pgrep` で確かめた
  - 途中で投げた回の workerd が 1 本残っていたので止めた
  - その後 `process.on("exit")` で殺すように直した

## README に足す文の案

> ### 同じアプリを Workers と Lambda の両方に立てる
>
> `src/server.gleam` に `pub const targets = [server.Workers, server.Lambda(faces: [])]` を書くと、生成器は Workers の殻 `src/gen/shell.mjs` と Lambda の殻 `src/gen/shell.lambda.mjs` を 1 回の gen で書きます。2 つは同じ `build.mjs`(版の印 `input`)を import し、`<prefix>/_yumemi/health` がその印を返します。
>
> - **振り分けを揃える。**Lambda は 1 つの関数に app と全部の面を入れ、host と path で振ります。`media.path` と入口の `<prefix>` で始まる path が app、ほかは host の入口の面です。Workers では同じ割りを wrangler の `routes` に手で書きます。app の Worker には `<host><prefix>` と `<host><prefix>/*` の 2 本(`media.path` も同じ)を書き、面の Worker には `<host>/*` を書きます。`<prefix>/*` だけでは、素の `<prefix>` が面へ行きます。
> - **cron は両方で起きてよい。**同じ式の同じ予定の時刻の起床は、`framework.cron_lease` の 1 行で 1 回だけ走ります。待機の側も毎回起きるので、古いまま眠りません。
> - **Lambda で落ちる働き。**画像の変換(Images)と関数の中の縁のキャッシュは Lambda にありません。Lambda の health の本文の `dropped` に `["transform","cache"]` と出ます。変換済みの variant だけを配り、公開の媒体は `s-maxage` で CloudFront に持たせます。
> - **流量の制限の違い。**Workers の Rate Limiting は場所ごとの近似で、Lambda は Postgres で厳密に数えます。Lambda では API key の要求ごとに書きが 1 文増え、上限を超えた要求も 1 文書きます。
> - **★ の JS。**Lambda の `x.env` は字だけを持ちます。★ が Workers の binding(`env.MEDIA.get` ほか)に触れると、生成器が警告し、Lambda で落ちます。媒体は `x.blobs`、秘密は `x.secret` から使ってください。

## 確かめていないこと

- Cloudflare の route の当て方
  - 複数当たるときは、host に `*` の無い方、次に path の長い方を取ると読んだ(`yumemi_016_i1_routes.mjs`)
  - custom domain と route の重なりの順は真似ていない(fixture は custom domain を使わない)
- 静的な file の content-type と ETag
  - 縁の Worker の assets の代わりは workerd の disk の service で、`application/octet-stream` を返す
  - Workers の本物の assets は `text/css` を返す(はず)。この段だけ本文と status を比べ、content-type は比べていない
- 本物の R2・S3・Secrets Manager・Postgres
  - R2 は wrapped binding の偽、S3 は path-style の偽。署名は検めていない
  - DB は鍵で答える偽で、SQL は走らせていない
- Lambda の response streaming(`awslambda.streamifyResponse`)の経路:偽の event は `awslambda` の無い経路を通る
- Workers の本物の cron の起床。workerd の `scheduled()` は experimental の service binding からの起こしで、waitUntil の終わりまで待つことを状態で見た
- `limit`(流量の制限)・outbox(SQS / Queue)・合図(live)・system の入口は並びに入れていない
- `targets.json` の CloudFront の `paths` と wrangler の routes の突き合わせ(生成の殻の `faces` の表とだけ比べた)
- 見つけた食い違い 4(create の鍵の採番)の意図
- root の `gleam test` の全体(デリバリーで鷹野さんが 1 回)

# ゲート 2 yumemi-016-g2(柏木 Opus)

yumemi-016-g2 のゲート 2 です。判定は **P0 無し** です。

依頼が「read-only で見て」だったので、P2 も直していません。作業木は `d27e676` のままで、`git status --short` は 0 行です。fixture は scratchpad に置きました。P2 を僕が直して commit するなら、そう言ってください。

## P0

ありません。

- **kit の振る舞い:** 前の版と変わっていません。文言は hunk ごとに、`word(Kit)`=`kit`・`host(Kit)`=`面` に置き換えた形で 1 字ずつ照らしました。check が通らない道(CRLF、認証情報の URL、`.incoming`、detached)も同じ手続きのままです。
- **`remove` の止めの組み替え:** `dependency_line` と `dependency_remove` は、どちらも同じ `find_table`/`find_key` で行を探します。止まる行の範囲も、出る文言も前と同じです。
- **生成器の口:** `gear.notes(app, app_dir)` の型は変わっていません。gear を使わない app には、新しい行が構造上 1 つも出ません。

## P1(直さずサマリに残す)

1. **env の読みで止まる線が、書き方によって割れています。直し方の 1 行も、binding の書き方には合いません。**(`gear_ffi.mjs:215-226`、`gear.gleam:848`)
   - 抜ける書き方:
     - `const { HEAVEN_KEY } = x.env`
     - `const e = x.env; e.HEAVEN_KEY`
     - 引数の素の `env.API_KEY`
   - 止まる書き方:Workers だけの gear と Workers の module でも、次の 2 つが止まります。
     - `const ns = this.env.EGRESS`
     - `keyFromBinding(this.env.KEK_A)`
   - 直し方の文言は「x.secret(name)・x.vars(name) で読み」ですが、DO の namespace や鍵の binding は x.secret では読めません。利用者が実際に取れる書き直しは「口まで 1 続きで呼ぶ」ことですが、文言にありません。
   - musearch の `poc/app/framework/src/framework/do_adapter.mjs:262` に `keyFromBinding(this.env.KEK_A)` の形が実際にあります。U-G の移行で当たるはずです。
   - 鷹野さんに、次の 2 つのどちらに揃えるかの裁定を頼みたいです。
     - (a) Workers の部品を許す file では、`<式>.env.<名>` を止めない
     - (b) 部品の頭でない `<式>.env` を、分割代入も含めて全部止める
2. **`gear add <url>` は、他人の gear の lock の yumemi で check を走らせます。**gear の `gleam.toml` か lock が yumemi を git や path に差し替えていれば、持ち主が中を読む前にその code が走り、exit 0 を返すこともできます。
   - k1b の柏木が申し送った件と同じです(`results-yumemi-016-k1b.md:72`)。この便で gear にも同じ形が広がりました。
   - design にはまだ裁定がありません。
   - アプリの生成が、アプリの lock の yumemi で第 53〜57 条を当て直すので、網は 1 枚残っています。

## P2(read-only の依頼なので直していません)

1. **`gear_ffi.mjs:202`**:`globalThis?.caches.open(` と `self?.caches.default` を拾いません。results には「`?.` も」とありますが、`?.` で拾えるのは `caches?.default` の側だけです。
2. **`gear.gleam:875-894`**:gear が import する package の `node:*` と npm の import に、gear の file 用の文言がそのまま出ます。たとえば「この file は Lambda の module でない…その module へ移す」です。Workers の部品の側には import する package 用の 1 行があるので、揃っていません。
3. **`gear_ffi.mjs:221-225`**:式の頭が語でないとき、字の切り出しが欠けます。`foo().env.A` は `.env.A`、`import.meta.env.X` は `meta.env.X` と出ます。
4. **`gear_ffi.mjs:410`**:一時 dir が書けないと、捕まえない例外になり、stack を出して exit 1 で終わります。kit からは 0 以外に見えるので止まります(fail closed)。ただ、生成器の 0・3・4・5 からは外れます。
5. **README の案**(`results-yumemi-016-g2.md:104`):「no `env.X.get()`」は、Workers だけの gear と Workers の module には当てはまりません。

## 見てほしいことへの答え

- **1. kit:** 上の P0 の節のとおりで、変わっていません。kit の `run` の型が変わりましたが、他の module からは呼ばれていません。k1b の test が使う pub の関数の型も同じです。
- **2. G1 の直し:**
  - P1-1:`caches.default.match(`、`globalThis.caches.open(`、`self.caches.default.put(`、`caches?.default`、`new globalThis.HTMLRewriter()` はどれも拾います。`const caches = new Map()`、`{ HTMLRewriter: 1 }`、`x.caches.default` は通ります。抜けは上の P2-1 だけです。
  - P1-3:辿り漏れと循環を確かめました。h1→h2→h1 の循環、2 段の依存、git の package 2 段(clone の無い物は第 53 条)、Hex は見ない、届かない local は見ない。どれも期待どおりでした。部品を許すのは、指し先が 1 つの gear のその指し先だけです(lambda だけの gear の依存の `node:fs` は通りました)。
  - P1-4:上の P1-1 のとおりです。
  - P1-5:一覧は 18 個で、design と並びまで同じです。
  - P2-1〜6:どれも直っています(行・`get?.(`・両方の書き方・文言・第 55 条への移し・template の字)。
- **3. 入口:**
  - exit は、gear でない dir が 3、`gleam.toml` が無いと 3、読めない・型違いは 4、使い方の誤りは 2 です。
  - 一時 dir は `mkdtemp` で作り、`finally` で消すので、同時に 2 つ走ってもぶつかりません。走った後に残っていませんでした。
  - 書けない一時 dir は上の P2-4 のとおりです。
- **4. 止め漏れ:**`add <url>` は、check が 0 以外ならアプリに書きません(コードと check の test)。結果は `gear-checks/<name>` に残り、kit の `checks/` とは混ざりません。
- **5. 列の外:**
  - 触った file は `gear.gleam`・`gear_ffi.mjs`・`kit.gleam` と test・results だけです。C4b・B2a・B13 の branch は、どれもこの 3 file と g1 の test を触っていません。
  - C4b の fixture `hooks.mjs` に G2 の `workers_parts` を当てると、`[[10,"env.MEDIA.get("],[15,"caches.default"]]` が返ります。C4b の test の期待「env.MEDIA.get(hooks.mjs:10)ほか 1 か所」と合うので、ぶつかりません。

## 走らせた検証

- `git diff --stat 60cc465..d27e676`:8 file、+2062 −386。
- `src` と build の `gear_ffi.mjs` を `cmp` しました。同じで、build の `gear.mjs` には `gear_check` があります。
- build の `scan_js`/`workers_parts` を 36 通りの JS に当てました。抜けと誤りは、上の P1-1 と P2-1・P2-3 です。
- `gear.gear_check` を 12 通りの fixture に当てました。
  - helper 2 段と循環:第 56 条が 2 行
  - 依存が Workers だけの gear:0 行
  - 指し先ごとの module を持つ gear の依存:2 行
  - lock の無い git の依存:第 53 条が 1 行
  - gear でない:Missing
  - gleam.toml 無し:Missing
  - 読めない:第 53 条
  - Workers だけの gear の `this.env.EGRESS`・`this.env.KEK_A`:2 行。分割代入と素の `env.SECRET` は 0 行
  - targets の無い gear の `caches.default`:第 55 条
  - gear の型違い:第 53 条
  - gear に依る gear:内側の gear の第 55 条
- アプリの `gear.check` を、手書きの lock で workers+lambda と lambda に当てました。届かない `u` は見られず、h3 の `node:fs` は通り、第 55 条の文言は P2-4 のとおりでした。
- git の package を持つ gear の lock で `gear_check` を回しました。2 段目まで見られ、clone の無い物は第 53 条で止まりました。
- `gear.mjs` の `main` を node から呼び、exit を見ました。違反のある gear 4、違反の無い gear 0、gleam.toml 無し 3、読めない 4、使い方 2、一時 dir が無い 1(stack あり)でした。
- `gleam test`・`yumemi_016_g2_check.mjs`・`k1b_check.mjs` は、依頼どおり回していません(未実行)。

判定:**P0 無し**。レビュー完了です。

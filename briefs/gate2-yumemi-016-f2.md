# ゲート 2 yumemi-016-f2(柏木 Opus)

ゲート 2(yumemi-016-f2)の所見です。依頼が read-only なので、作業木には何も書いておらず、commit もしていません(`git status --short` は空)。P2 は直さずに文案だけ添えます。

## 判定:P0 無し

## P0
ありません。

- 渡すのは、名が完全に一致する行だけです(`gate.gleam:253`)。`=` の前を trim して比べ、大文字小文字は区別します。`_fxx`、`session=`、`other=` は通りません。
- 預けるのは、読みが 2xx のときだけです。
  - 門は `!response.ok` で先に return します。
  - shell は `if (response.ok) {` の中で預けます。
- 属性は書き換えません。`Domain=COOKIE_DOMAIN; Path=/` が手を加えずにそのまま通ります(`http.mjs:155`)。musearch の橋渡しと同じ扱いです。
- 預け先は要求ごとの `WeakMap` です。別の要求の行が混ざる道は見つかりませんでした。
  - `routed` は同じ配列を指します。
  - shell の `request` は `before.request` です。
- `before_route`・`after_response` を直に呼ぶ入口には行が届きません。預けた行は誰も読まず、GC で消えます。直に呼んでいるコードは、yumemi の src にも musearch にもありません(musearch では docs が言及しているだけ)。
- 手書きの橋渡しと二重に載る形は、results の「追随便へ」と README の文案に書いてあります。musearch の `startsWith("_mb=")` と門の完全一致は、どちらも `_mb` を通します。両方が動けば 2 本載ります。
- 宣言の無い app で字が変わらないことは、コードを読んで確かめました。
  - None の道は `with_cookies` が runtime をそのまま返し、`cookie_hash` は `""` です。
  - `front.gleam:1554` は整形だけです。
  - committed の fixture に `ConsentDeclaration` を宣言したものはありません(rg で確認)。
- B9 と繋いだときも、2 回目の頁では焼きが走りません。`consentBake` は `held.declared[kind]` があれば抜けます。`build/f2-check.txt` は ok 27・NG 0 で、「2 回目以降は Set-Cookie 無し・行は 1 のまま」の ok を含みます。

## P1(サマリに残してください)

**P1-1:`Set-Cookie` を足すとき、応答の `cache-control` を見ていません。**
- 場所:`gate.gleam:260` の `withBrowserCookies`
- 条件:失敗の頁と `Every` の規則を持つ面で、route に当たらない頁を求める要求が来たとき
  - 門は session を読みます(0.14.3)。
  - 応答は `env.SVELTE` のものです。
  - `cache-control: public, max-age=3600` が付いていても、その人の署名入りの `_fx` が載ります。
- 生成済みの `build/f2-gate/failure/gate.mjs` を回した probe で、実際に載ることを確かめました。
- 他人に配られる道は、今の配置では見つかりませんでした。Worker の応答は edge の cache に載らず、service binding の間にも cache が無いためです。
- それでもコードでは防いでいません。案は 2 つです。
  - 足すときに `cache-control: private, no-store` へ上書きする
  - `public` の応答には足さない
- 生成の頁の 200 は `cache-control` を持ちません(`front.gleam:6069`)。失敗の頁と断片は no-store です(`front.gleam:6223`・`6380`)。

**P1-2:reader が `BrowserCookie(cookie: "session")` を拒みません。**
- 場所:`reader/server.gleam:294`
- F2 の絞り込みは、名が session の cookie(`http.mjs:107` の `session`)と違うことを前提にしています。
- 名が同じだと、session の延長や消去の行まで頁に載ります。B9 の焼きもその時点で壊れる設定です。
- reader に 1 行の検査を足せば防げます。

## P2(read-only のため直していません。文案を添えます)

**P2-1:`results-yumemi-016-f2.md:42` の `env.SVELTE` の行が「通さない」になっています。**
- 失敗の頁と `Every` の規則を持つ面では通ります(probe で確かめました)。
- 文案:行を 2 つに分けます。
  - 「route に当たらず `Every` も無い path・失敗の頁の無い面の `env.SVELTE`|通さない|session を読まない」
  - 「失敗の頁と `Every` を持つ面の `env.SVELTE`(頁を求める要求)|通す|門が `Every` のために読み、`serve` が足す。`cache-control` は見ない(P1-1)」

**P2-2:`results-yumemi-016-f2.md:39` の「読めない(門の 503)は通さない」が実装と食い違っています。**
- 預けるのは `response.json()` より前です(`gate.gleam:231`、shell も同じ)。
- そのため、2xx で本文が JSON でない読みでは、門の 503 にも行が載ります(probe で確かめました)。
- 規則が掛からない route で頁が session の Vars を持つときは、shell が読み直して 2 本目を預け得ます。
- 起きるのは、App の `/api/session` が JSON 以外を返す ★ の場合だけです。
- 直し方は 2 通りです。
  - 文を実装に合わせる:「読みが 2xx を返したら、本文が読めなくても預ける」
  - 実装を文に合わせる:門と shell の hold を json の後ろへ 1 行ずつ動かす

## 走らせた確かめ
- `git diff --stat 8cf3e6e..5cf8ecd`:6 files、+789 −4
- `rg` で次を確かめました。
  - `ConsentDeclaration` を宣言した committed の app・fixture は無い
  - `before_route`・`after_response` を直に呼ぶコードは、yumemi の src にも musearch にも無い
  - shell が session を読む箇所は 1 つ(`front.gleam:6281`)で、renderPage と renderBlock が共用している
- scratchpad の probe(`/tmp/claude-1000/-home-yumemism-yumemism-repo-yumemi-016-f2/74aef5b6-8f94-4d1c-a687-a367c16a40b7/scratchpad/probe.mjs`)で `build/f2-gate/failure/gate.mjs` の `serve` を回しました。
  - SVELTE の道:`200 public, max-age=3600` に `_fx` が 1 本載る。`session=` は載らない
  - 2xx で JSON でない読み:`503` に `_fx` が 1 本載る
- `build/f2-check.txt`:ok 27・NG 0(依頼のとおり、test は回し直していません)

レビュー完了です。以上、鷹野さんへ返します。
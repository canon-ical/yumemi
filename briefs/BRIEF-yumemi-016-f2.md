# BRIEF yumemi-016-f2 ── 生成の門と面の shell が session の読みの `Set-Cookie` を頁の応答へ通す

便: yumemi-016-f2(branch `impl/016-f2`、作業木 `~/yumemism_repo/yumemi-016-f2`、基点 `release/0.16.0` の `ce0221e`)
起案: 鷹野[PDM]、2026-11-12

**真壁さんへ(Opus)。**止め線は経過 1 時間 30 分。commit は `git-as 真壁`。tag・push・publish・`gleam.toml` の version・CHANGELOG・README は触らない。**ゲート 2 は鷹野が起こす。真壁は柏木を起こさない。**

親ゴール: `ConsentDeclaration` の焼き直しの cookie が、手書きの橋渡しの無い app でもブラウザに届き、頁を移るたびに焼きが走って行が増えることが無い。
- 障害: 生成の門と面の shell が `/api/session` の読みの本文だけを使い、`Set-Cookie` を捨てる
- 障害: cookie が届かないので、同意を持つログイン済みの人が頁を移るたびに焼きが走り、cookie の無いブラウザでは毎回新しい印で `framework/browser` に行が増える
- 障害: 通してはいけない `Set-Cookie`(session の cookie の上書きなど)まで頁の応答に載る
- 障害: 宣言しないアプリの面の生成物が変わる

## 現在地

- B9 の柏木の所見:`briefs/gate2-yumemi-016-b9.md` の P1-1(この便の出どころ)。B9 の実装は `http.mjs` の `consentBake`
- 門の session の読み:`gen/emit/gate.gleam:549` 付近の `readSession`(`env.APP.fetch` で `/api/session` を読み本文だけを使う)
- 面の shell の session の読み:`gen/emit/front.gleam:6232` 付近
- musearch の手書きの橋渡し(読むだけ):`~/yumemism_repo/musearch`(branch staging)の `api/src/adult_sync.mjs` と `www/worker/entry.mjs`(自分の読みの応答の `Set-Cookie` を頁の応答へ通す)
- 設計の正典:`~/canonical/tech/_drafts/yumemi-lambda/design.v0.md` の便の割りの F2 の行

## どこまで

1. 門と面の shell が `/api/session` を読んだ応答の `Set-Cookie` のうち、browser の cookie(`BrowserCookie` の名)の行だけを、その要求の頁の応答に足す(複数の `Set-Cookie` を `headers.append` で、`getSetCookie()` で取る)。他の名の cookie は通さない。どの名を通したかを results に
2. 門が頁を返さずに redirect する道・404・失敗の頁でも、通す・通さないを決めて results に
3. `ConsentDeclaration` を宣言しない app でも、`/api/session` の応答に browser の `Set-Cookie` が付かなければ何も変わらない。宣言しない fixture の面の生成物が変わるなら差を全部 results に挙げる(門と shell の字が変わるのは避けられない見込み ── そのときは「宣言の無い app で振る舞いが変わらない」ことを test で縛る)
4. test:fixture の面で、session の読みが browser の `Set-Cookie` を返すと頁の応答に載り、session の cookie など他の名は載らないこと。2 回目の頁の要求で cookie を持てば焼きが走らないこと(B9 の `consentBake` と繋いで、`framework/browser` の行が増えないこと)
5. root の `gleam test`。合否は出力の `passed` / `failures` の字で見る。Hex API の失敗(rate limit)で落ちた件は、その module を単独で回し直して通ったことを書く

## しないこと

- `http.mjs`(列 H、B6 が並ぶ)。`server.gleam`・`reader/*`(B1b・B6 が並ぶ)。musearch の手書きの橋渡しを消すこと(追随便)
- `gen_ffi.mjs`(F1 がゲート中)

## 失敗例

- 生成の `.gleam` を直したら生成し直す。committed fixture の生成物を手で直さない。fixture に test 用の symlink を置いたら外してから test を回す

## 返すもの

`briefs/results-yumemi-016-f2.md`(1〜5 の充足、通す cookie の名、2 の決め、生成物の差の一覧、test の数、README に足す文の案、確かめていないこと)。commit は 1〜3 個。

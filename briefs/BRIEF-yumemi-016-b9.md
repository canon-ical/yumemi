# BRIEF yumemi-016-b9 ── 申告をアカウントの同意で満たす(`ConsentDeclaration`)、数える口の Service を面から呼ぶ形の止め

便: yumemi-016-b9(branch `impl/016-b9`、作業木 `~/yumemism_repo/yumemi-016-b9`、基点 `release/0.16.0` の `0afa366`)
起案: 鷹野[PDM]、2026-11-12

**真壁さんへ(Opus)。**止め線は経過 2 時間。commit は `git-as 真壁`。tag・push・publish・`gleam.toml` の version・CHANGELOG・README は触らない。**ゲート 2 は鷹野が起こす。真壁は柏木を起こさない。**

親ゴール: ログインした人の申告を、そのアカウントの同意 1 か所で決め、ブラウザの cookie にも焼き直す。★ の JS(musearch の `adult_sync.mjs` 50 行と `judgeAdult`)を書かずに宣言で持てる。
- 障害: ログイン済みの人の申告がブラウザの cookie だけで読まれ、アカウントで同意したのに別のブラウザで申告を求められる
- 障害: 同意を持たないアカウントで、ブラウザに残った古い申告が通る
- 障害: 店の担当者・運営の面など、申告を求めない入口の振る舞いが変わる
- 障害: 宣言しないアプリの生成と入口の振る舞いが変わる

## 現在地

- 設計の正典:`~/canonical/tech/_drafts/yumemi-lambda/design.v0.md` の「B9 申告をアカウントの同意で満たす」と「便の割り」の B9 の行(先に読む)
- 型は D0 で置いてある:`src/yumemi/server.gleam:313` の `ConsentDeclaration(kind:, claim:, max_age_days:, consent:)`(`Declaration` に欄を足さず構成子を分けた)。reader は `gen/reader/server.gleam:338`、待ちの行は `:1318`(`"B9"`)
- 置き換える先の実物(読むだけ):musearch `~/yumemism_repo/musearch`(branch staging)の `api/src/adult_sync.mjs`(焼き直し)と `api/src/http_hooks.mjs` の `accountAdult`・`signedIn`・`storeOperator`・`judgeAdult`(169〜203)。規則の出どころ(役員 人見 2026-10-14):「ログインしているかをまず見て、ログイン済みならアカウントの同意だけを、匿名ならブラウザの申告だけを見る」
- 入口の検査 9(`http.mjs` の `judge` の hook を呼ぶ所)、`signBrowser`・`verifyBrowser`、`framework/browser` の SQL

## どこまで

1. 読み:`ConsentDeclaration` を宣言した申告の `kind` について、session の主体がいるブラウザの要求(API key の要求でない)では、アカウントの同意 `consent` を持つかだけで申告を決める(持てば満たす、持たなければブラウザの申告があっても満たさない)。匿名ではブラウザの申告だけ。検査 9 の頭で `s.browser.declared` に写し、★ の `judge` の hook はその後に走る(musearch の `storeOperator` のような入口ごとの例外を ★ に残せる順)
2. 焼き直し:session の読み(`/api/session` に当たる framework の口)の応答で、アカウントが同意を持ち、ブラウザの cookie が申告を持たなければ、cookie に申告の欄を焼いて `Set-Cookie` を足し、`framework/browser` に申告の行を書く。焼けなかったとき(DB・鍵)は応答をそのまま返し log を 1 行(値は出さない)。主体が同意を持てない種(musearch の店の session)では焼かない ── 同意の行が無いので 1 の読みで自然にそうなるはず、確かめて results に
3. **入口の範囲の確かめ**:musearch は規則を www・muse_link・muse_editor の入口だけに効かせ、console・admin はブラウザの申告のまま。1 を全入口に効かせたときに musearch の console・admin で振る舞いが変わる Service(`Declared(<kind>)` を requires に持ち、その入口から呼ばれるもの)を musearch の宣言で数え、results に表で出す。**変わるものがあれば、型に欄を足さずに止めて results に書く**(入口の範囲を宣言に足すかは鷹野が決める)
4. B13 のゲート 2 の P1-2(`briefs/gate2-yumemi-016-b13.md`):面が数える口の Service を api の route として呼ぶ形を生成器で止める(今は route の宣言だけを第 66 条で止め、面から呼ぶと実行時に 404)。止めは back の reader の側で、面が使う Service の表と突き合わせる(`emit/front.gleam` は列 F の file なので触らない)。条の番号は第 67 条から(B2b も並んで番号を取るので、results に「merge の順で振り直す」と書けば足りる)
5. test:fixture に `ConsentDeclaration` を書いた app を 1 つ足し、匿名・同意ありのログイン・同意なしのログイン(ブラウザに古い申告あり)・API key の 4 通りの申告の読み、焼き直しの `Set-Cookie` と行、焼けないときに応答が壊れないこと、★ の `judge` が後から上書きできること、4 の止め。宣言しない fixture の生成物と入口の振る舞いが基点と変わらないこと(golden の比べ)
6. root の `gleam test`。合否は出力の `passed` / `failures` の字で見る。Hex API の失敗(rate limit)で落ちた件は、その module を単独で回し直して通ったことを書く。`live_on_workerd_test` の期限の check は基点でも落ちる(C7 で直す)

## しないこと

- musearch の `adult_sync.mjs`・`http_hooks.mjs` を消すこと(追随便 U-B9)。面の側の `www/worker/adult_sync.mjs`(kit の窓の範囲)
- 列 R の `runtime.mjs`・`emit/runtime.gleam`・`emit/codec.gleam`・`emit/verb.gleam`(B2b が並ぶ)。列 S の `back.gleam` の shell・`target/*`・`cron.mjs`・`outbox.mjs`(C5 が並ぶ)
- `server.gleam`・`reader/server.gleam` は B2b も触る。自分の項の所だけを足し、並べ替え・書式の直し・他の項の注記の書き替えをしない。型に欄を足さない

## 失敗例

- 生成の `.gleam` を直したら生成し直す。committed fixture の生成物を手で直さない
- 宣言しない app の生成物の比べは fixture を全部

## 返すもの

`briefs/results-yumemi-016-b9.md`(1〜6 の充足、3 の表、使った条の番号、生成物の差の一覧、test の数、README に足す文の案、確かめていないこと)。commit は 1〜3 個。

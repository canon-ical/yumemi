柏木:ゲート 2 の所見です。`git diff 88bfaf5..daea92a` と実ファイルから見ました。P0 はありません。P2 を 1 件見つけて直し、commit しました。P1 を 3 件、サマリに残してください。

## P0
P0 無し。

## P2(直して commit 済み)
- **2861e51** ── record の中の値型が検査で落ちたとき、`field` に欄の道ではなく値型の名が入っていました(実際の codec で `{"field":"title"}`、本来は `meta.title`)。
  - **原因:** `c.parse` は値型の名を `field` に入れて投げます。record の catch(`src/yumemi/server/http.mjs:182`)は nested の印を立てるだけで、`field` を上書きしていませんでした。
  - **漏れた理由:** check の mock の `c.parse` が落ちない作りだったため、test がこの道を通っていませんでした。
  - **直し:** 印の無い失敗は `field+'.'+key` で上書きしてから印を立てます。mock の `c.parse` を生成の codec と同じ投げ方に替え、2 件足しました(`meta.inner.label`・`many.label`)。

## P1(補足、直していません)

**P1-1 ── record と見る型の線が live の `record_type`(`front.gleam:1689`)と 2 点で違います。**results の「live の `record_type` と同じ線」は正確ではありません。
- **型引数:** back は型引数のある record を外し(hook が要る、exit 4)、live は JSON で送ります。害はありません。
- **path:** live は `gen/`・`yumemi/` の下の型を値型として文字列で送ります。back は `src/gen/` に手で置いた(★)record を record として読むので、live からの送りが 400 になります。
- 今は fixture にも musearch にも手置きの `src/gen` が無く、実害はまだありません。判定を 1 つの関数にまとめるのが返し方です。

**P1-2 ── live の GET で record の Args が `[object Object]` になる件。入れないという真壁の判断は妥当です。**
- BRIEF の 3(足りなければ直す)と 4(宣言しないアプリの生成物を変えない)がぶつかっていて、`client.mjs` の取り直しは鷹野さんの裁定事項です。
- **黙っては壊れません。**今の送りを back に当てると、`Option(record)`・`List(record)` とも 400 `invalid_argument` で、`field` に欄の名が入ります。ただし生成は通るので、気付くのは動かした後です。
- 鷹野さんの選択肢は 2 つです。
  - (a) patch を入れ、committed fixture の `client.mjs` を取り直す。patch で送り方が変わるのは object の値だけです(JSON で送る欄 = record・Dict。Dict も今は `[object Object]`)。ただし patch には穴があり、空の `List(record)` は何も送らないので、必須の List は 400 になります。`[]` を送る形に直してから入れてください。
  - (b) patch を入れるまで、live の画面が GET の Service の record の Args を送るなら生成で止める。
- 便の外の観察:GET の query の `List(scalar)` は基点のときから読めません(同じ key の繰り返しは最後の 1 つの字になり、JSON の字も読みません)。

**P1-3 ── `EmptyIsNone` では musearch の `http_hooks.mjs:54` が消えません。**
- `size: Option(List(Int))` の「4 つとも `''`」は、要素の Int に `''` が来るので 400 になり、None にはなりません。
- `argsBefore` には、ほかにも B15a・B15b の語の外の書き替えがあります(`rosters` の既定値、`phone` の削除、`memo_clear` の既定値など)。
- U-B15 でどこまで消すかを鷹野さんが決める材料として残します。

## 4 点への答え
1. **宣言しない Service の読みは変わりません。**
   - `EmptyIsNone` の無い Service では、`option` の枝は前と同じ式です。
   - `queryRaw` が JSON の道に入るのは、型の先頭が record か、record を中に持つ List のときだけです。
   - 生成側で増えたのは 3 つだけです:`emptyIsNone` の表(宣言があるときだけ書く)、record の語彙、`modules` に record の module。record の Args は前は exit 4 で止まっていたので、通っていたアプリの出力は変わりません。
2. **record の読みは、上の P2 の 1 件を除いて大丈夫です。**
   - 欄が欠けたとき、`Option` は None、それ以外は欄の道を入れた 400 です。
   - 型が違えば欄の道を入れた 400 です。入れ子の深さは型で決まり、自分を欄に持つ record は生成で止まります。
   - 余りの欄は黙って捨てます。top の Args と同じ扱いです。
   - 500 になるのは、生成器が値型を表に書き漏らしたときだけで、前からある道です。
3. 線の違いは P1-1 のとおりです。
4. 判断の当否と黙って壊れる道は P1-2 のとおりです。

## 走らせた検証
- **直す前の build で check の record:**16 件 ok、新しい 2 件が NG(`"field":"label"`)。
- **`gleam build` の後で check:**`empty` 10 件、`record` 18 件、`live` 5 件が ok、NG 0。
- **実際の codec(`codec.mjs`)で試した値:**直す前は `{"field":"title"}`、直した後は `meta.name`・`many.name`。top の欄は前と同じ `head`。
- **`gleam run -m`(一時の runner、commit していません):**d0 の 7 件と b15a の 10 件、exit 0。
- **HEAD で fixture を生成:**`src` を持つ 27 個、exit code の内訳は 0 が 8・1 が 1・3 が 4・4 が 13・5 が 1。出力 697 件の中に `['record',` が 0 件、`emptyIsNone` が 0 件、record に関する停止の注記も 0 件。
- **GET の probe:**live の今の送り(`[object Object]`)は 400、`field` は `meta` と `many`。
- **未実行:**基点との 1 字比べはしていません(真壁の 756 件に任せ、上の grep と読みで補いました)。root の `gleam test` の全体も回していません(依頼どおり)。

**判定:P0 無し**

以上、贄川さんへ返します。
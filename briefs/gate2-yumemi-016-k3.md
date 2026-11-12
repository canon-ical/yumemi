柏木:ゲート 2(yumemi-016-k3)の所見です。判定は **P0 無し** です。ただし `SentOk` を第 3 条で止める塞ぎに抜け道が 1 つあり、P2-1 としてこの便の中で直すことを勧めます。今回は読むだけの依頼なので、作業木には書いていませんし commit もしていません。試しのコードは scratchpad にだけ置きました。

## P0

無し。

## P2(直しは鷹野さんから真壁へ)

**P2-1 record update の形だと第 3 条をすり抜けます。**この便で直すことを勧めます。
- 第 3 条の検査(`src/yumemi/gen/reader/front.gleam:4548` の `references`)は、`FieldAccess` と `Variable` の形しか拾いません。glance 7.0.0 は record update の構成子名を式ではなく字(`module: Option(String), constructor: String`)で持つので、この形は検査に引っかかりません。
- そのため ★ も kit も、次の書き方で任意の Service 名の `SentOk` を作れます。
  ```gleam
  case i { css.SentOk(..) -> css.SentOk(..i, service: "article_create")  _ -> i }
  ```
- 実際に走らせて確かめました。
  - build 済みの reader の `kit_unit_notes` に 4 つの形を当てました。直書き・module の別名(`c.SentOk`)・パイプは、どれも第 3 条で 1 件止まります。record update だけが 0 件です。
  - 依存の無い scratch の project を Gleam 1.19.2 で build しました。この形は警告(`Redundant record update`)だけで通り、走らせると `{"service":"article_create"}` が返ります。
- これまで第 3 条の表にある構成子(`el.Node`・`el.RawText`・`el.Attribute`)は opaque な型のもので、`live.MinLength` などは欄に名がありません。どちらも record update はできません。この形が実際に効くのは `SentOk` が初めてです。
- 害は CSS の範囲に収まります。`[a-z0-9_]+` の柵が効くので、選択子に字を差し込むことはできません。できるのは、名を字で書いて別の Service を指すことだけです。
- 直し方:`references` で `glance.RecordUpdate` も解く。`module: Some(alias)` なら `imported_module` で、`None` なら `unqualified_value` で引く。あわせて、止まる形の test に record update の形を 1 本足す。

**P2-2 別名の test が別名を見ていません。**`sent_ok_written_by_hand_stops_test` は、`css.SentOk` と `Ok2` を同じ 1 つの unit に書いています。2 つは `list.unique` で 1 件にまとまるので、別名の解決が壊れていてもこの test は通ります。別名の形は unit を分けて、それぞれに期待を書くべきです。コードとしては、別名を引けることを上の probe で確かめました。

**P2-3 `Responsive` の中で柵を外れる名の test がありません。**柵を外れる名(`"x) *, body :is(y"`)を見ている test は、`State` が裸のときだけです。`component_state_in_media` の柵(`sketch_css.gleam:445`)は読んで効いていることを確かめましたが、test では押さえていません。

**P2-4 `Hide` の注の書き方が強すぎます。**`css.gleam` の `Hide` の注は「規則の強さが高いので、同じ class の `Flow` に勝つ」と読めます。勝つのは `State` の中で使ったときだけです。裸の `Hide` は `Flow` と同じ規則の中に入るので、書いた順で決まります。

## P1(直さずにサマリに残す)

1. **生成の印を偽った file は、★ の条文をまとめて抜けます。**この便より前からある穴です。
   - `source.load` は、`src/gen/` にあって `//// GENERATED` で始まる file を、生成器が実際に作った物かどうかを見ずに読みから外します。
   - 生成器は、もう作らなくなった file も消しません。証拠に、どの Component も呼んでいない `gen/fixtures/article/public/src/gen/live/article_read.gleam` が 0.12 から残っています。今回作り直した後も、この file だけ `succeeded` がありません。
   - kit には、作り直した物と比べる第 50 条がありますが、面にはありません。`SentOk` が使える害は柵の内側に限られます。
2. **`Hide` の強さの端の形。**`State(Succeeded, [Hide])` は (0,2,0) です。
   - `State(Hover|Focus|Disabled, [Flow])` とは同点になり、書いた順で決まります。
   - `State(Current, [Flow])` は (0,3,0) なので負けます。
   - `Responsive` の中と `@supports not` の写しの形では負けません。写しの属性の選択子も同じ (0,2,0) です。`SentOk` は (0,3,0) です。
3. **results の見立ての書き過ぎ。**「`succeeded` を使えるのは `calls` に並べた Component だけ」とありますが、第 19 条が見るのは Component だけです。Block や Page が `gen/live` を import するのを止める条は、読んだ範囲では見つかりませんでした。害はありません。interactive Component の host の外では、その規則は当たりません。
4. **kit の逃げ道しか持たない面の test が無い。**こういう面の生成物に `upload: yumemiUpload` が出ることは、実の生成では見ていません。browser の check は手で書いた client の形で回しています。コードは `escape_upload` と `yumemi:` の行が同じ条件で分かれていて、読んだ限り正しいです。

## とくに見てほしいこと、への返し

1. **第 3 条の塞ぎ:**直書き・別名・const・関数の値・パイプ・関数の中・kit は止まります。record update だけ抜けます(P2-1)。生成の印を偽る形は、この便より前からの穴(P1-1)です。
2. **選択子への字の差し込み:**`SentOk` の字が出る口は 2 つで、`sent_ok_state` と `component_state_in_media` です。どちらも `is_service_name` を通ります。`State` の入れ子も `to_sketch` を回ってこの柵に戻ります。写しの `data-yumemi-state` の選択子も、この同じ柵の下で作られます。`@supports` の字は `:state(ok)` で固定です。生成器が書く名は `naming.snake` を通るので、いつも柵に収まります。
3. **sandbox:**語は型で受ける 12 語です。空の list は `<iframe sandbox>` になり、重なりは `list.unique` で 1 つにまとまります。字を素通しする道はありません。`string` は pub でなく、`attr.data` は `data-` の前置きが付き、`el.attribute` は第 3 条で止まります。
4. **upload:**逃げ道の無い cms の生成物の差は、status の 1 行だけです。commit した fixture の client.mjs は 2 本とも、新しい行に作り直されていました。上げ先の path は runtime の 1 か所のままです。認可は Cookie と server の側のままで、逃げ道は前から同じ origin へ `fetch` できたので、できることは広がっていません。
5. **Hide の強さ:**`Flow` には `Responsive` の中でも写しでも勝ちます。端の形は P1-2 に書きました。
6. **B15b との列:**B15b は既に `release/0.16.0` に merge されています(e6849ca)。`git merge-tree 29641d3 release/0.16.0 impl/016-k3` で、merge を書き込み無しで試しました。両方が変えた file は 4 つあります(`interactive.mjs`・`emit/front.gleam`・fixture の client.mjs 2 本)。どれも衝突の印は出ませんでした。B15b が触るのは GET の query の JSON(`jsonQuery`・`call`)と `record_type`、k3 が触るのは `upload`・`client_text`・`live_module_text` で、意味のぶつかりもありません。merge の後に fixture を作り直して、差が 0 であることは見てください。

## 走らせた検証

- build 済みの reader に scratchpad の `probe.mjs` で 4 つの形を当てました。結果は直書き 1・別名 1・パイプ 1・record update 0 です。build は src より新しく、`SentOk` が入っていることを確かめてから使いました。
- scratch の Gleam project(`gleam build`)で、record update の形が警告 1 つだけで通り、`{"service":"article_create"}` を返すことを見ました。
- commit した fixture の確かめ:client.mjs は 2 本とも古い `throw` の行が 0 で、新しい行があります。live module は `article_read.gleam` を除いて全部に `succeeded` があります。
- 依頼どおり、`gleam test` と `yumemi_016_k3_check.mjs` は回していません(未実行)。

**判定:P0 無し**

以上、鷹野さんへ返します。
# BRIEF yumemi-016-k3 ── 逃げ道に上げ口を渡す・`attr.sandbox`・Style の表示の語(kit の便 3)

便: yumemi-016-k3(branch `impl/016-k3`、作業木 `~/yumemism_repo/yumemi-016-k3`、基点 `release/0.16.0` = `29641d3`)
起案: 鷹野[PDM]、2026-11-12

**真壁さんへ(Opus)。**細かい設計は任せる。止め線は経過 1 時間 30 分。commit は `git-as 真壁`。tag・push・publish・`gleam.toml` の version・CHANGELOG・README は触らない(README に足す文の案は results に書く)。サブエージェントを起こさない。長い処理は前景で timeout を付け、背景に回さない。**ゲート 2 は鷹野が起こす。真壁は柏木を起こさない。**

親ゴール: kit と面の逃げ道が、yumemi に語の無い所だけに縮む(語がある物は Gleam で書ける)。
- 障害: 逃げ道が `/api/blobs` への上げを各自 `fetch` で書き、kit の JS に path の literal が残る(印 7)
- 障害: `attr` に `sandbox` が無く、iframe を SSR に安全に描けないので、iframe を逃げ道で組んでいる(印 8)
- 障害: Style に表示の語が無く、「送りが通ったら畳む」を MutationObserver の逃げ道で書いている(印 4)

## 現在地

- 設計の正典:`~/canonical/tech/_drafts/yumemi-kit/design.v0.md` の「yumemi の語に上げる印」(印 4・7・8)と「便の割り」の便 3。先に読む
- 0.16.0 の割り:`~/canonical/tech/_drafts/yumemi-lambda/design.v0.md` の「便の割り ── 列」。この便は列 F(K1 の後)。同じ時間に列 S・H・R の便が別の作業木で走る。`runtime.mjs`・`http.mjs`・`live.mjs`・`worker.mjs`・`server.gleam`・`gen_ffi.mjs` には触らない
- 消したい逃げ道の現物(musearch の staging、読むだけ・触らない):
  - 印 7:`~/yumemism_repo/musearch/*/src/escapes/blob_field.mjs`・`thumbnail_crop.mjs`(`/api/blobs` への上げを自前で書く)
  - 印 8:`~/yumemism_repo/musearch/www/src/escapes/heaven_frame.mjs`(頭の注に、逃げ道になった理由がある)
  - 印 4:`~/yumemism_repo/musearch/www/src/escapes/fold_on_ok.mjs`(`ok` と `sent-<Service>` の間だけ `display: none`)
- 今の口:上げは `src/yumemi/front/interactive.mjs:137` の `upload(file)`。`mount(element, yumemi)` の `yumemi` は `start({… yumemi})` で渡り、生成側は `src/yumemi/gen/emit/front.gleam:1545` 付近(今は `block` だけ、逃げ道か Live があるときだけ出る)。送りの状態は runtime が `ok`・`error`・`waiting` と `sent-<Service>` を立てる(`interactive.mjs:388`・`:419`・`:435`)。Style の状態は `css.State(css.Succeeded, [..])`(`src/yumemi/front/css.gleam:132`、写しは `sketch_css.gleam:365`・`:408`)

## どこまで

1. **印 7 上げ口**:`mount` の 2 つ目の引数に `upload(file) -> Promise<key>` を足す。runtime の今の `upload` をそのまま使い、上げ先の path を逃げ道に見せない。面の逃げ道と kit の逃げ道(`<kit>.<name>`)の両方に渡ることを test で見る。`block` の口は今のまま
2. **印 8 `attr.sandbox`**:許しの語を型で受ける(例 `attr.sandbox([attr.AllowScripts, attr.AllowPopups, …])`、空の list は `sandbox=""`)。字の素通しは置かない。HTML の仕様の許しの語のうち、heaven_frame が使う 4 つ(`allow-scripts`・`allow-same-origin`・`allow-popups`・`allow-popups-to-escape-sandbox`)は必ず入れ、他をどこまで入れるかは任せる。SSR と client の両方で同じ字が出ることを test で見る
3. **印 4 表示の語**:Style に「隠す」(`display: none`)の語を足し、`css.State(..)` の中で使えるようにする。fold_on_ok が要るのは「この Component の、名指した Service の最後の送りが通った間」なので、Service を名指す状態の語も足す。Service は字でなく、`after_send` と同じく Service の値で名指す。生成のクラスの `display`(Flow の `flex`・`grid`)に勝つことを、出た CSS の字か実の browser で確かめる。`css.gleam` から Service を名指すと import の輪ができるなら、形を 2 案にして results に書き、「隠す」の語だけを入れて止める
4. **検査の語**:新しい語が既存の条文(生の CSS の第 29〜31 条、逃げ道の条)の判定を変えないこと。宣言の無いアプリの生成物が 1 字も変わらないことを、既存の fixture の生成物の差で確かめる
5. **消えるかの見立て**:新しい語で fold_on_ok・heaven_frame・blob_field の上げの部分を Gleam(または `yumemi.upload`)で書き直せるかを、musearch に触らず results に書く。heaven_frame の「高さ = 枠の幅 + 44px」(`100cqw`・`container-type`)のように、まだ語が無くて残る所は名指す
6. root の `gleam test`。合否は出力の `passed` / `failures` の字で見る。Hex API の rate limit で落ちた test は、ログの字を results に写し、その test だけを 1 回回し直す

## しないこと

musearch に触ること(kit 便 2 と追随便が持つ)。kit image・ui・tour を作ること。印 1〜3・5・6 と、印 4 の `@keyframes`・iOS の `-webkit-touch-callout`(別の便)。上げ先の path を設定にすること(path は runtime の 1 か所のまま)。条文の番号を足すこと(足すなら第 63 条以降は Lambda の窓の割りなので、要るなら止めて results に書く)。

## 失敗例

- 逃げ道の口に足した関数が、逃げ道の無い面の生成物(`yumemi: {…}` の行)まで変えた ── 宣言の無いアプリの生成物を変えない(4)
- `hidden` 属性や要素の `style` で隠すと、生成のクラスの `display` に負ける・勝つが browser で揺れる(fold_on_ok の注)。CSS の規則の強さで勝たせる
- 0.16.0 の他の便と並ぶと Hex API の rate limit で test が落ちる。落ちを便の欠陥と書かない。ログの字で見分ける

## 返すもの

`briefs/results-yumemi-016-k3.md`(1〜6 の充足、語ごとの test、生成物の差の確かめ方、消えるかの見立て、README に足す文の案、確かめていないこと)。

## r2(鷹野、2026-11-12、r1 = 53dc267 を受けて)

**真壁さんへ(Opus、新しい session)。**r1 の results を先に読む。止め線は経過 1 時間。決めと足す仕事は 3 つ。**ゲート 2 は鷹野が起こす。真壁は柏木を起こさない。**

1. **印 4 の Service の語は案 A で入れる。**`css.Interaction` に `SentOk(service: String)` を足し、生成器が `gen/live/<service>.gleam` に `pub const succeeded: css.Interaction = css.SentOk("<service>")` を書く。★ は `css.State(publish.succeeded, [css.Hide])`
2. **字の口を ★ から塞ぐ。**`SentOk` を、第 3 条の `is_internal_reference`(`src/yumemi/gen/reader/front.gleam:4584`)の表に `"yumemi/front/css", "SentOk"` として足す。★ と kit が `css.SentOk("…")` を直に書くと第 3 条で止まることを、通る形(`publish.succeeded`)と止まる形を 1 本ずつ test で見る。条の番号は足さない
3. **上げの失敗に status を載せる。**runtime の `upload` が投げる Error に、応答の `status` を載せる(例 `Object.assign(new Error("blob upload failed"), { status })`)。逃げ道が 415 を見分けられることを check で見る。全部の面の client.mjs が 1 行変わるのは認める。宣言の無い面の生成物の差は、この 1 行だけであることを r1 と同じ方法で確かめて results に書く
4. 送りが 2 つある Component で、名指した Service の成功の間だけ隠れ、もう一方の Service の成功では隠れないことを、実の Chromium で見る
5. root の `gleam test` は、Lambda の窓の 4 便と同じ時間なので、全体を回さない。手を入れた module と r1 で rate limit のまま残った 4 件だけを部分走りで 1 回。全体の通しは publish の前に鷹野が回す
6. r1 の失敗例を足す:fixture に置いた symlink は、test を回す前に消す

results は `briefs/results-yumemi-016-k3.md` に `## r2` の節を足す。

## r3(鷹野、2026-11-12、ゲート 2 = `briefs/gate2-yumemi-016-k3.md` を受けて)

**真壁さんへ(Opus、新しい session)。**ゲート 2 の所見を先に読む。止め線は経過 40 分。P0 は無し。P2 の 4 件だけを直す。P1 は直さない。**柏木は起こさない(ゲートは便に 1 回で済んだ)。**

1. **P2-1:**第 3 条の `references`(`src/yumemi/gen/reader/front.gleam:4548` 付近)で `glance.RecordUpdate` も解く。`module: Some(alias)` なら `imported_module`、`None` なら `unqualified_value` で引く。止まる形の test に `css.SentOk(..i, service: "…")` の形を 1 本足す(★ と kit の両方)
2. **P2-2:**`sent_ok_written_by_hand_stops_test` の直書きと別名を、別々の unit に分け、それぞれに 1 件止まる期待を書く
3. **P2-3:**`Responsive` の中で柵を外れる名が規則 0 になる test を 1 本足す
4. **P2-4:**`css.gleam` の `Hide` の注を直す。勝つのは `State` の中で使ったとき。裸の `Hide` は `Flow` と書いた順で決まる
5. 部分走りで `yumemi_016_k3_test` と、第 3 条を見る `yumemi_012_y3_test` を 1 回。全体は回さない

results は `## r3` の節を足す。

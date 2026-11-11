# BRIEF yumemi-016-k1a ── kit の条文(第 46〜52 条)と、生成器の kit の段

便: yumemi-016-k1a(branch `impl/016-k1a`、作業木 `~/yumemism_repo/yumemi-016-k1a`、基点 `release/0.16.0` = `2218631`、Y0 の merge の後)
起案: 鷹野[PDM]、2026-11-12

**真壁さんへ(Opus)。**細かい設計は任せる。止め線は経過 2 時間。commit は `git-as 真壁`。tag・push・publish・`gleam.toml` の version・CHANGELOG・README は触らない(0.16.0 の印は最後の便がまとめて打つ。README に足す文の案は results に書く)。サブエージェントを起こさない。長い処理は前景で timeout を付け、背景に回さない。終端で柏木のゲート 2 を 1 回通す。

親ゴール: 利用者(AI に書かせるバイブコーダー)が、yumemi に語が無いときも、自分の kit を import して拡張でき、その kit も ★ と同じ検査を通る。
- 障害: 依存先の package に書いた `@external`・`el.element`・`el.raw_text` が、生成器を exit 0 で通る(`~/canonical/tech/_drafts/yumemi-kit/poc-bypass.md`)
- 障害: `locked_packages` が読めない行を黙って `hex` や `yumemi: {}` に落とし、kit の印が見えなくなる(柏木の Y0 のゲート 2 の P1-3)
- 障害: kit の逃げ道を束ねる口が無く、面ごとに JS を手で写している(musearch で 17 種・9,950 行)

## 現在地

- 設計の正典:`~/canonical/tech/_drafts/yumemi-kit/design.v0.md`。先に全部読む。とくに「kit の印」「依存の検査 ── 推しは A」「kit に当てる条文」「kit でない依存の扱い」「kit の逃げ道」「逃げ道の行」「版」「AI への案内」「確かめたこと」の節。裁定は「裁定」の節(役員 人見 2026-11-12)
- 実物の確かめ:`~/canonical/tech/_drafts/yumemi-kit/poc-4points.md`(git 依存の lock の形、kit の逃げ道の束ね、metafile の仕分け、置き場から gleam.toml を書く)と `poc-bypass.md`(今の抜け道)
- Y0 が入れた物:`src/yumemi/gen_ffi.mjs` の `locked_packages`(lock の全 package と各 `[yumemi]` の表を返す)。K1・K2 はこれに乗る。柏木の所見は `briefs/gate2-yumemi-016-y0.md`。P1-3 の 6 つの形を、この便で fail closed に直す
- 条文の番号:今の最後は第 45 条(2026-11-12、yumemi の全枝で確かめた)。K1〜K7 は、この順で第 46〜52 条。gear は第 53〜57 条、指し先は第 58〜62 条で、別の便が持つ
- 並んで走る便:D0(宣言の型)・C1(指し先の契約)が別の作業木で走っている。k1b(`yumemi/kit` のコマンドと置き場)はこの便と同時に走り、`gleam run -m yumemi/gen -- --kit <dir>` を呼ぶ。この便は、その入口の形(下の 4)を守る

## どこまで

1. **`locked_packages` を fail closed に**:`briefs/gate2-yumemi-016-y0.md` の P1-3 の 6 つの形(`source` が欠ける・未知の字、入れ子の `{}`、複数行の `targets`、型の違う `kit`・`gear` の値、`build/packages/<name>/gleam.toml` が無い、1 行に並んだ packages)のどれでも、黙って落とさない。読めない package は `unreadable`(理由つき)として返し、K1 はそれを止める(exit 4、名と理由を出す)。形ごとに test を 1 本。P1-4(壊れた `\u` で `locked_yumemi` ごと落ちる)も、ついでに直す
2. **K1〜K7 = 第 46〜52 条**:design.v0 の「kit に当てる条文」のとおり。K1 は案 A(lock の全 package を「yumemi の側・kit・許しの表」の 3 つに分け、どれでもなければ止める)。許しの表は yumemi の中に定数で置く(中身は design.v0 の「kit でない依存の扱い」)。K7 は esbuild を `--preserve-symlinks` で束ね、metafile の入力で見分けられない物は止める。条ごとに、止まる形と通る形の test を 1 本ずつ
3. **kit に ★ の記述面の条文を当てる**:第 1・3・4・7・8・23〜25 条を kit の module に、第 2・5・6 条を kit の `gleam.toml` と `src/` に当てる。poc-bypass の抜け道(path 依存・Hex 依存の package に書いた `@external`・`el.element`・`el.raw_text`、依存先の中の lustre)が全部止まることを test で縛る
4. **生成器の kit の段**:`gleam run -m yumemi/gen -- --kit <dir>` が kit に条文を当て、`src/<kit>/gen/escapes.gleam` を書き直す。exit の意味は面の生成と同じ(0・3・4・5)。k1b はこの入口だけを呼ぶ
5. **kit の逃げ道**:DOM の名は `<kit>.<name>`、面の client.mjs が依存する kit の逃げ道を全部束ねる。`src/escapes/lib/*.mjs` は `mount` を求めず、行数を数える(面にも当てる)。逃げ道の行に kit の分を足す(design.v0 の「逃げ道の行」の形)
6. **止めるときの文言**:design.v0 の「AI への案内」のとおり、第 3〜5 条と K1・K3 の文言に「1. yumemi の語 → 2. 置き場の kit → 3. kit に書く → 4. 逃げ道」の順を出す
7. **既存の面で新しい止まりが 0 件**:musearch の 5 面(`~/yumemism_repo/musearch` の admin・console・muse_editor・muse_link・www、branch staging、読むだけで書かない)の `manifest.toml` と `build/packages` に K1・K2・K3 を当てて、新しく止まる所が 0 件であることを確かめる。musearch の作業木に生成物を書かない(写して temp で回すか、検査だけの関数を node で呼ぶ)。止まる所が出たら、直さずに件数と理由を results に書いて止める
8. root の `gleam test` と、`gen/fixtures/` の生成物の 1 字比べ(基点 `2218631` と比べて差 0、または差が kit の条文の導入だけで説明できること)。合否は出力の `passed` / `failures` の字で見る

## しないこと

`yumemi kit` のコマンドと置き場(k1b が持つ)。kit image・ui・tour を作ること、musearch の面を替えること(0.16.0 の publish の後の追随便)。gear(第 53〜57 条)と指し先の契約。back(`api/`)。

## 失敗例

- Y0 の `locked_packages` は、読めない物を黙って `hex` に落としていた(fail open)。「読めなければ通す」の向きを、この便では 1 か所も残さない
- 生成器が exit 0 でも、警告の行に新しい字が出ていれば生成物は変わっている。8 の 1 字比べを省かない
- git の fixture の commit はフックで止まる。test の中では `git -c user.name=t -c user.email=t@t commit` を使い、`git-as` は作業木の commit にだけ使う(Y0 の BRIEF と同じ)
- 生成の印の行を手で書いた file が、生成物を名乗って検査を抜けた例がある(musearch の `heaven_ffi.mjs`)。K5 は印を信じず、作り直して比べる

## 返すもの

`briefs/results-yumemi-016-k1a.md`(1〜8 の充足、条ごとの test、musearch の 5 面の結果、1 字比べの件数、README に足す文の案、確かめていないこと)。commit は条の塊ごとに分けてよい。

# results yumemi-016-k1a ── kit の条文(第 46〜52 条)と、生成器の kit の段

便: yumemi-016-k1a(branch `impl/016-k1a`、基点 `release/0.16.0` = `2218631`)。真壁 r1(Claude Opus 5.5)。2026-11-12。

## 1〜8 の充足

| # | 中身 | 状態 | 証拠 |
|---|---|---|---|
| 1 | `locked_packages` を fail closed に(P1-3 の 6 つの形、P1-4) | 済 | check の `P1-3 (1)〜(6)`・`P1-4` 7 件 ok |
| 2 | K1〜K7 = 第 46〜52 条、許しの表、K7 の束ねは `--preserve-symlinks` + metafile | 済 | `test/yumemi_016_k1a_test.gleam` の第 46〜52 条の test 14 本 |
| 3 | kit に ★ の記述面の条文(第 1・3・4・7・8・23〜25 条を module に、第 2・5・6 条を `gleam.toml` と `src/` に) | 済 | `star_articles_apply_to_kit_modules_test`(条ごとの止め)・`star_articles_pass_a_clean_kit_test` |
| 4 | 生成器の kit の段 `gleam run -m yumemi/gen -- --kit <dir>`(exit 0・3・4・5、`src/<kit>/gen/escapes.gleam` を書き直す) | 済 | check の `--kit:` 6 件 ok |
| 5 | kit の逃げ道(`<kit>.<name>`、面の client.mjs に全部束ねる)、`src/escapes/lib/`、逃げ道の行 | 済 | check の `kit escapes:` 4 件 ok(実生成で client.mjs に `"kit_e2e.pick"` が入った) |
| 6 | 止めの文言の 4 段の案内(第 3〜5 条、第 46・48 条) | 済 | `stop_text_guides_word_kit_write_escape_in_order_test` |
| 7 | musearch の 5 面で新しい止まり 0 件 | 済、**0 件** | 下の「musearch の 5 面」 |
| 8 | root の `gleam test` と `gen/fixtures/` の 1 字比べ | 済 | 下の「1 字比べ」「gleam test」 |

## 入れた物

- `src/yumemi/gen_ffi.mjs`:TOML の読みを書き直した(inline table の入れ子・複数行の配列・複数行の文字列・comment・1 行に並んだ packages・壊れた `\u` は例外で返す)。`locked_packages` は読めない package を `unreadable`(理由)と `missingToml` を持つ要素で返し、黙って `hex` や `yumemi: {}` に落とさない。lock の file そのものが読めなければ名の無い 1 つの `unreadable`。足した口:`unlocked_packages`(lock の無い面は `gleam.toml` の path 依存を辿った閉包)、`lock_entries`・`package_info`・`module_names`・`home_kits`・`import_specifiers`・`path_literals`(どちらも comment を外して読む)・`escape_names`・`format_text`・`line_count`。束ねは `--preserve-symlinks --metafile` を付け、入力が「入口・prelude・面自身・yumemi の側・kit・許しの表の build」の外なら client.mjs を出さずに第 52 条で止める
- `src/yumemi/gen/kit/lock.gleam`:lock の読みと 3 つの分け(yumemi の側 = yumemi から requirements の閉包、kit = `[yumemi] kit = true` かつ source が local・git、許しの表 = `gleam_stdlib`・`gleam_json`・`gleam_time` の定数)。emit/front と kit の両方が使うので条文から切り分けた
- `src/yumemi/gen/kit.gleam`:第 46〜52 条、kit に当てる ★ の条文、面の段(`face_notes`)と kit の段(`run_kit`)
- `src/yumemi/gen/kit/guide.gleam`:止めの文言の 4 段と、2 段目をこの面の kit・置き場の kit の名で埋める `fill`(置き場は面の `[yumemi] home`、無ければ `YUMEMI_HOME`、無ければ埋めない)
- `src/yumemi/gen/emit/front.gleam`:第 5 条(`src/escapes/` の下の dir は `lib/` だけ、他の dir の下の `.mjs` は止める)、`lib/*.mjs` は `mount` を求めず行数を数える、逃げ道の行に kit の分と補助の JS、client.mjs に kit の逃げ道の import と `"<kit>.<name>"` の表、`kit_escapes_text`
- `src/yumemi/gen/reader/front.gleam`:第 3・4 条の文言に案内、`kit_unit_notes`・`kit_form_uses`
- `src/yumemi/gen.gleam`:`--kit <dir>` の入口、面ごとに `kit.face_notes` と `guide.fill`、束ねに面ごとの通す package の名
- `gen/scripts/k1a-musearch.mjs`:musearch の 5 面に当てる検査(読むだけ)

## 条ごとの test(止まる形・通る形)

`test/yumemi_016_k1a_test.gleam`(`build/k1a/<case>/` に手書きの lock と package を置く。Hex を叩かない)

| 条 | 止まる形 | 通る形 |
|---|---|---|
| 第 46 条 K1 | `article_46_stops_a_hex_package_outside_the_three_test`(Hex の houdini)、`..._stops_lustre_inside_a_kit_test`(kit の中の lustre)、`..._stops_an_unreadable_lock_row_test` | `article_46_passes_the_article_fixture_lock_test` |
| 第 47 条 K2 | `article_47_stops_a_kit_from_hex_test` | `article_47_passes_a_kit_by_path_test` |
| 第 48 条 K3 | `article_48_stops_a_yumemi_side_import_and_an_undeclared_kit_test` | `article_48_passes_a_declared_kit_and_stdlib_test` |
| 第 49 条 K4 | `article_49_stops_face_shapes_and_app_names_in_a_kit_test` | `article_49_passes_a_parts_only_kit_test` |
| 第 50 条 K5 | `article_50_stops_a_hand_written_generated_file_test`(印の行を手で書いた file、無い file) | `article_50_passes_after_the_kit_stage_writes_it_test` |
| 第 51 条 K6 | `article_51_stops_a_requirement_over_two_minors_test` | `article_51_passes_one_minor_test` |
| 第 52 条 K7 | `article_52_stops_npm_and_app_paths_in_escapes_test`(bare な npm・kit の path の literal・別の面の build)、check の `第 52 条 metafile: an input outside the build stops…` | `article_52_passes_lib_and_yumemi_imports_test`、check の `…the face's own build and the prelude pass` |

poc-bypass の抜け道:path 依存の kit に書いた `@external`・`el.element`・`el.raw_text`(第 3・4 条)、Hex の houdini(第 46 条)、kit の中の lustre(第 46 条と kit の `gleam.toml` に第 2 条)、kit の `src/x.mjs`(第 5 条)が全部止まる(上の test)。

`test/yumemi_016_k1a_check.mjs`(gleam test の 4 本が 1 回の走りを見る):19 件 ok(`build/k1a-check.txt`)。

## musearch の 5 面(staging、読むだけ)

`node gen/scripts/k1a-musearch.mjs`(`build/musearch-k.txt`)。各面の `manifest.toml` と `build/packages` に第 46・47・48 条、第 52 条の静的な側、第 2・5・6 条を当てた。

| 面 | lock の package | 読めない | 第 46 | 第 47 | 第 48 | 第 52(静的) | 第 2・5・6 |
|---|---|---|---|---|---|---|---|
| admin | 13 | 0 | 0 | 0 | 0 | 0 | 0 |
| console | 14(gleam_time あり) | 0 | 0 | 0 | 0 | 0 | 0 |
| muse_editor | 14 | 0 | 0 | 0 | 0 | 0 | 0 |
| muse_link | 14 | 0 | 0 | 0 | 0 | 0 | 0 |
| www | 13 | 0 | 0 | 0 | 0 | 0 | 0 |

**新しい止まりは 0 件。**途中で、第 52 条の静的な読みが comment の中の字(`import \`・\``)を import と読み違えて muse_editor と muse_link の `muse_nav_here.mjs`・`pwa_prompt.mjs` で 4 件の誤検出を出した。comment を外して読むように直して 0 件。

検査が空回りでないことの確かめ:www を scratch に写して block に `import sketch/css` を 1 行足すと、第 48 条で 1 件止まった(`sketch は直接の依存でない`)。musearch の作業木は前後とも `git status --short` 0 行。

## 1 字比べ(8)

- 対象:`gen/fixtures/` の 41 app(top の 27 個 + `front_overlay_negative` の下の 14 個。`docs` は app でないので外した)。fixture を写し、面の `gleam.toml`・`manifest.toml` の yumemi の path をそれぞれの root の絶対にし、article・cms の面に esbuild を置いて束ねまで通した
- 基点 = `2218631` を `git archive` で scratch に展開して build、新 = 作業木。生成物 698 file・各 app の exit・stdout と stderr(生成器の出力)を比べた
- **差 0**:`diff -r` の行 0、exit の表 0 差、stdout と stderr の違う app 0。article・cms の public は両方とも `runtime build and esbuild PASS`(新は metafile の第 52 条を通った)
- 第 3・4・5 条の文言は変えたが、fixture にその止めは無いので生成物には出ない。逃げ道の行の kit・補助の JS の句は、どちらかがあるときだけ足す形にして今の行を 1 字も変えない

## gleam test

- `build/test-2.txt`:`585 passed, 2 failures`。2 件は `yumemi_failure_test.generated_failure_page_serves_test` と `yumemi_live2_test.generated_shell_serves_the_fragment_test` で、どちらも `The rate limit for the Hex API has been exceeded`(外の要因)。その 2 module を個別に回し直して `6 passed, 0 failures`・`16 passed, 0 failures`
- 終端の通し `build/test-3.txt`:`585 passed, 2 failures`。2 件は `yumemi_block_door_test.generated_shell_serves_fixed_fragments_test` と `yumemi_failure_test.generated_failure_page_serves_test` で、どちらも同じ Hex の rate limit。2 module を個別に回し直して `6 passed, 0 failures`・`6 passed, 0 failures`。Hex の rate limit 以外の失敗は 0

## 判断したこと(鷹野さんに見てほしい順)

1. **Hex の package と yumemi は、自分の `gleam.toml` が無くても名で分ける。**`locked_packages` は無い物を `unreadable`(`missingToml`)で返し、第 46 条は止める。ただし source が hex(または local の yumemi)で、名が yumemi の側か許しの表なら止めない。Hex の package は kit にならず、`[yumemi]` の表で分け方が変わらないため。これをしないと `gleam deps download` の前の面(`gen/fixtures/article` ほか)と、写した面の lock が指す yumemi の path が無い test の写しが全部止まる(最初の通しの `build/test-1.txt` で 22 failures の大半がこれ)。kit・git の package・許しの表の外の名は、`gleam.toml` が無ければ止める
2. **第 46 条は面(と kit)の lock に当て、app(`api/`)の lock には当てない。**BRIEF の「しないこと」の back に合わせた。design.v0 の「当てる範囲:app と面」とずれる
3. **lock の無い面は、`gleam.toml` の path 依存を辿った閉包を lock の代わりにする。**git の依存は clone が無いので止める(exit 4、「面で gleam build して manifest.toml を作る」)。Y0 の (c)(相対 path の kit で lock の無い面)が exit 0 のまま
4. 束ねの通す package は、生成器が渡す名に、temp build で Gleam が解いた lock の yumemi の閉包(Hex のもの)を足す。lock の無い面は yumemi の推移的な依存が見えないため
5. 第 49 条に、design.v0 の 5 つ(components・pages・layout・shell・gate)に加えて `src/blocks/`・`src/style.gleam`・`src/<kit>/` の外の module を足した(kit は Block を持たない・module の名は 1 つの空間、の 2 つを条で縛る)
6. 第 51 条は版の範囲の字だけを見る。kit の yumemi が path・git の依存(手元の開発の形)と、yumemi に依存しない kit は照合しない
7. 第 52 条の静的な側(import の指し先と kit の path の literal)は、生成器が束ねない kit の段でも効くように足した。面の逃げ道にも import の指し先だけ当てる
8. `[yumemi]` の表の知らない key は読み飛ばす(打ち間違いの `kits = true` は kit と見なされず、第 46 条が止める)
9. 面の逃げ道の行には design.v0 の句「(kit の逃げ道も数える。語にできるものは yumemi へ)」を足さなかった(fixture の 1 字比べを 0 に保つため)。kit の段の行には足した

## README に足す文の案(README は触っていない)

```markdown
### Kits — your own parts, checked like ★ (0.16.0)

When yumemi has no word for what a face needs, look in this order: 1. a yumemi word (yumemi/front), 2. a kit this face
or your kit home already has, 3. write a kit in Gleam, 4. an escape (`src/escapes/<name>.mjs`) only when JS is needed.

A kit is a Gleam package with `[yumemi] kit = true` in its `gleam.toml`, added to a face by path or by your own git
(never Hex). The generator checks every package in the face's lock: it must be yumemi's side, a kit, or on the allow
table (`gleam_stdlib`, `gleam_json`, `gleam_time`); anything else stops with exit 4 (articles 46–52). A kit's modules
pass the same surface articles as ★ (no lustre, no `@external`, no `el.element`/`el.raw_text`), live under
`src/<kit>/`, and may hold escapes in `src/escapes/<name>.mjs` (DOM name `<kit>.<name>`) and helper JS in
`src/escapes/lib/`. Run `gleam run -m yumemi/gen -- --kit <kit dir>` in the kit to check it and to write
`src/<kit>/gen/escapes.gleam`; the face generator rebuilds that file and stops (exit 3) if it differs.
```

## 確かめたこと

- `node test/yumemi_016_k1a_check.mjs`:19 件 ok、NG 0(`build/k1a-check.txt`)
- `test/yumemi_016_k1a_test.gleam` を node で直に回して `25 passed, 0 failures`
- `gleam test`(`build/test-3.txt`、終端):585 passed、失敗 2 は Hex の rate limit、その 2 module を回し直して全部 pass
- 1 字比べ:41 app・698 file・exit・stdout/stderr とも差 0
- musearch の 5 面:新しい止まり 0、www の写しに `import sketch/css` を足すと第 48 条で 1 件止まる
- musearch の作業木は `git status --short` 0 行のまま

## 柏木 ゲート 2 の追記(2026-11-12)

- 柏木の P2 の commit:`76d43d4`(lock の file が在るのに読めない形 ── 開けない・`[[packages]]` ── を空の lock にしない、kit の `src/gen/` を第 5 条・第 49 条で外さない)、`e049af3`(lock の無い面で `[dependencies."x"]`・`[ dependencies . x ]` の path 依存を hex に落とさない、walk の読み直しの `{}` 落ちを消す、`k1a-musearch.mjs` を面の形に追従)、`5e6860e`(第 46 条の「読めない」の案内を、`gleam.toml` が無いときは `gleam deps download` に)
- 件数:check は 22 件 ok(上の 19 件 + `lock file:` 3 件)、`test/yumemi_016_k1a_test.gleam` は 26 本 pass、musearch の 5 面は新しい止まり 0 のまま
- 1 字比べ(41 app)は回し直していない。代わりに `gen/`・root の `build/packages`・musearch の 147 dir で、直す前後の `locked_packages`・`package_info`・`unlocked_packages` の返りが差 0

## ゲート 2 の後の通し(真壁)

柏木の判定は **P0 無し**(所見は柏木の run_dir `kashiwagi-20261112-045742-1791672-15904` の last-message.md)。1 回目の起こしは前景の 590 秒で切れ、所見を残さずに落ちた(その session の未 commit の直しは柏木が `76d43d4` で読んで commit)。2 回目は切り離して起こし、前景で終わりを待った。

柏木の P2 の 4 本の上で回し直した:

- 1 字比べ(41 app、基点 `2218631` と比べる):698 file・exit・stdout/stderr とも**差 0**
- `gleam test`(`build/test-4.txt`):`587 passed, 1 failures`。失敗は `yumemi_failure_test.generated_failure_page_serves_test` の Hex の rate limit で、その module を回し直して `6 passed, 0 failures`
- `node test/yumemi_016_k1a_check.mjs`(`build/k1a-check-final.txt`):22 件 ok、NG 0

柏木の P1(直していない、サマリに残す):

- P1-1:`.js`・`.cjs`・`.ts` の file は第 5 条と逃げ道の行の外(Gleam は build に写す。`./x.js` の import は自分の package なので第 52 条も通る)。面では前からの穴で、kit にも同じに及ぶ
- P1-2:`gleam.toml` の root に `dependencies = { … }` と inline で書く形は依存 0 と読まれる(lock の無い面で第 46 条が何も見ない。import が第 48 条で止まるので結果は止まる向き)
- P1-3:第 47 条は `kit = true` の hex だけを止める。design.v0 は「`[yumemi]` の表を持つ hex」。gear の便(第 53〜57 条)で揃える
- P1-4:lock の無い面は yumemi の側の名を出どころを見ずに束ねに通す(path で差し替えた側は第 46 条が exit 4 で止めるが、client.mjs は書かれる)
- P1-5:git の kit を使う面は、生成の前に面で `gleam deps download` が要る(無いと第 46・48 条で止まる)。CI の手順に書く

## 確かめていないこと

- 実ブラウザで `<yumemi-escape name="<kit>.<name>">` を動かすこと(client.mjs に `"kit_e2e.pick"` の表と中身が入ったところまで)
- musearch の面を実際に束ねて metafile の第 52 条を当てること(静的な側だけ当てた。生成物を書かないため)
- git の kit に逃げ道を持たせた形での全部の通し(git の kit の生成は Y0 の (a) が通る、逃げ道の束ねは path の kit で見た)
- `[yumemi] home` と `YUMEMI_HOME` で置き場の kit を並べるところの、本物の置き場での見え方(k1b の置き場ができた後)
- P1-1・P1-2・P1-5・P1-6(BRIEF の範囲の外、手を付けていない)

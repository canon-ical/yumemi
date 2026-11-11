# results yumemi-016-y0 ── 生成器の 2 つの直しと、lock と toml の読みを 1 つの関数に

真壁[IM]、2026-11-12。基点 `522fc66`(release/0.16.0 の `6908daf` + BRIEF の commit)。branch `impl/016-y0`。証跡は `build/*.txt`(git の外)。版の行・CHANGELOG・README・tag・push は触っていない。DDL 無し。

## 1〜6 の充足

| # | 中身 | 置き場 | 充足 |
|---|---|---|---|
| 1 | `persistDependencyCache` の写しで `.git` を除く(cpSync の `filter`)。2 回写す原因:out decoder の build の後と runtime の build の後に同じ cache へ `force` で写し、1 回目に写った `.git/objects/*/*`(0444)を 2 回目が上書きして EACCES。`.git` を写さないうえで、cache は書く前に消して作り直す(前の巡の file を上書きしない) | `src/yumemi/gen_ffi.mjs` の `persistDependencyCache` | 済 |
| 2 | temp build に写す前に、面の `gleam.toml`(`[dependencies]`・`[dev-dependencies]`、`[dependencies.x]` の形も)と `manifest.toml`(local の package の `path`・`[requirements]` の path 依存)の相対 path を、元の面(`sourceFace`)基準の絶対にする。絶対は触らない。元の面の file は書き換えない(temp にだけ書く)。yumemi の path 依存の既存の書き換え(`manifestForPathDependency`)はそのまま先に走り、その後ろに足した | `gen_ffi.mjs` の `prepareTemporaryPackage`(`gleamTomlWithAbsolutePaths`・`manifestWithAbsolutePaths`)。manifest.toml の無い面・yumemi が path 依存でない面も同じ道を通る(前者は temp の manifest を消す、後者は元は verbatim の写し、今は絶対化だけ) | 済 |
| 3 | `locked_packages(dir)`:`<dir>/manifest.toml` の全 package を lock の順に `{name, version, source: "hex"\|"git"\|"local", path?, repo?, commit?, yumemi: {kit?, gear?, from?, targets?}}` で返す。`locked_yumemi` はこの上に載せ替えた(返りは同じ:yumemi の行の版、無ければ "") | `gen_ffi.mjs`(JS の配列を返す。Gleam の外部宣言はまだ置いていない ── 呼ぶ便が足す) | 済 |
| 4 | test:poc-4points の 1・4 の再現を fixture にした。(a) `file://` の git 依存の kit、(b) 絶対 path の path 依存(Gleam が lock を相対に書き直す形)、(c) 相対 path の path 依存で lock 無し。3 つとも `yumemi/gen` が exit 0。`locked_packages` が (a) で `source: "git"`(repo・commit・`[yumemi]`)、(b) で `source: "local"`(絶対 path・`[yumemi]`)を返す | `test/yumemi_016_y0_check.mjs`(19 件の ok / NG)、`test/yumemi_016_y0_test.gleam`(4 test)、`test/yumemi_016_y0_test_ffi.mjs` | 済 |
| 5 | 0.15.0 の生成物が変わらない:基点で `gen/fixtures/` の各 fixture を生成し、直した後の生成物と 1 字比べた | 下 | 済、差 0 |
| 6 | root の `gleam test` | 下 | **561 passed, no failures** |

## 1 字比べ(5)

- 対象:`gen/fixtures/` の 42 app(top の 28 個 + `front_overlay_negative` の下の 14 個。全部を `gleam run -m yumemi/gen -- <app> <out>` に通した)。article と cms は面ごとに `node_modules/.bin/esbuild` を置いて client の束ね(2 回の `gleam build`)まで通した
- 比べたもの:**生成物の全 file(824 件)・各 app の exit code・stdout・stderr(gleam の compile の行を除いた生成器の出力)**。基点 = 直す前の `522fc66`(`build/genall-base.txt`)、直した後 = 作業木(`build/genall-new.txt`)。`diff -r` の行数 **0**(`build/genall-diff.txt`)。基点側 824 件・直した後 824 件
- 非 0 の exit は基点と同じ 32 app(宣言の矛盾などの意図した停止 fixture、exit code も同じ)
- 比べるのに使った一時の esbuild の symlink(`gen/fixtures/*/node_modules`)は比べた後に消した(`.gitignore` の `node_modules/` で commit には載らないが、他の test の写しが衝突した)

## test の表と証拠

| # | 何を | 結果 | 証拠 |
|---|---|---|---|
| 1 | `gleam test`(終了コードでなく出力の字) | **`561 passed, no failures`**(0.15.0 の 557 + 本便の 4)。1 回目・2 回目は Hex の rate limit(`The rate limit for the Hex API has been exceeded`)で他の 3 件(`yumemi_block_door_test`・`yumemi_failure_test`・`yumemi_live2_test` の生成器を走らせる test)が落ちた(558 passed, 3 failures。うち 1 回目は私の置いた fixture の symlink との衝突も含む)。2.5 分置いて 3 回目で 561 passed | `build/test-1.txt`・`build/test-2.txt`(落ち)、`build/test-3.txt`(通り) |
| 2 | `node test/yumemi_016_y0_check.mjs` | ok 19、NG 0 | `build/y0-check-2.txt` |
| 3 | 直す前の `gen_ffi.mjs` に差し替えて同じ check | **再現した**:(a) は EACCES(`persistDependencyCache` の `cp`、`.git/objects/f8`)で exit 1、(b)(c) は `canonicalise <bundle-temp>/public-out-check/../../kit_*` で exit 1、temp build の絶対化 2 件・`locked_packages` の件が NG(ok 8 件のみ) | `build/y0-check-base.txt`、`build/y0-fx/*-gen.txt` |

check の 19 件の中身:(a) 8 件(`gleam deps download` で lock、`yumemi/gen` exit 0、元の面の `gleam.toml`・`manifest.toml` が書き換わらない、`locked_packages` が git の kit・hex の package・yumemi(local)を正しく返す、cache に `.git` が無い、2 回目の生成が cache から復元して exit 0 で出力の全 file が同じ)、(b) 4 件、(c) 2 件、temp build の単体 3 件(`gleam.toml` の両 table・manifest の local と `[requirements]`・元の面は不変)、`locked_packages` の手書きの lock 2 件(hex・git・local・無い path、`kit`・`gear`・`from`・`targets`、`[yumemi]` 以外の表の `kit = true` は拾わない、lock 無し・yumemi 行無しは `[]` と `""`)。

## 採った形と退けた形

- **`path` は lock の相対を `dir` 基準の絶対にして返す**(`path.resolve(dir, <lock の path>)`)。kit・gear の検査はその位置の `gleam.toml` を読むので、呼ぶ側が基準を取り直さずに済む。lock に書いてある字そのままが要る呼び手が出たら足す(推測)
- **`yumemi` の表の読み先**:local は `path` の `gleam.toml`、hex・git は `<dir>/build/packages/<name>/gleam.toml`(git の clone は Gleam が `build/packages` に残す、poc-4points の 1)。無ければ `{}`。`[yumemi]` の中の `kit`・`gear`(真偽)、`from`(文字)、`targets`(文字の配列)だけを、型が合うものだけ取る(合わなければ落とす、止めない。止める判断は検査の便)
- **lock の読みは正規表現でなく小さな TOML の値の読み**(文字・真偽・数・配列・inline table)。`repo = "https://…/a,b.git"` のように値に `,` を含んでも崩れない。1 行 1 package の形(Gleam が書く形)だけを読む。読めない行は黙って飛ばす(`locked_yumemi` が前は正規表現で、読めない lock は "" を返していたのと同じ向き)
- **cache は `.git` を除くだけでなく、書く前に消す。** `.git` を除けば 0444 の file は入らないが、将来の 0444 の file(Gleam が他にそういう file を置いたとき)でも 2 回目で落ちないようにした。cache は build の写しなので消して作り直して意味が変わらない。退けた形:`force` の上書きの前に dest の権限を `chmod` で開ける(file が増えるたびに歩く)
- **cache から `.git` の無い git 依存を復元しても Gleam は clone し直さず build を通す**(2 回目の生成の test で確認、`(a)` の 1 件)。もしこれが Gleam の版で変わったら、この test が落ちて知らせる
- **`[dependencies.x]` の形**も絶対化の対象にした(`[dependencies` で始まる table 名)。kit・gear を足すのは今は inline table の形だけ(`kit add` の `path = "…"`)だが、人が書く形を落とさない
- **(b) の lock は Gleam に作らせた**(`gleam deps download`)。fixture の manifest.toml は残して、新しい依存だけを解かせた(全部を解き直すと Hex の rate limit に当たった、poc-4points の 1 と同じ)。落ちたら 20 秒おきに最大 5 回やり直す

## README に足す文の案(足すのは最後の便)

> A face may depend on a Gleam package by git (`kit = { git = "file://…", ref = "<sha>" }`) or by an absolute or relative path (`kit = { path = "…" }`). The generator copies the face to a temporary build before bundling; local paths are made absolute from the face's own directory, and the `.git` of a git dependency is not cached, so neither shape stops the generator any more.

(CHANGELOG の案:`Fixed: yumemi/gen no longer stops with EACCES on a face that has a git dependency, and a face with a path dependency (relative or absolute) is built from its temporary copy. Added: the lock reader behind the version check lists every locked package with its source and its [yumemi] table.`)

## 確かめていないこと

- git 依存の **branch の ref**(`ref = "main"`)の面と、`ssh://`・`https://` の git 依存。`file://` の sha の ref だけ通した。lock の `repo`・`commit` の形は同じ(poc-4points)なので `locked_packages` は同じに読めるはずだが、`gleam` を走らせて確かめていない
- Windows の path(`\`)。`tomlPath` で重ねる処理は元からある形を揃えたが、走らせていない
- `[dependencies.x]` の table の形の面(単体の字面の test が無い。regex の読みで通る見込みだが、`prepareTemporaryPackage` の単体 test は inline table の形だけ)
- 面の外の package(path 依存の kit)が持つ**さらに別の path 依存**(kit の gleam.toml の相対 path)。Gleam が kit の位置基準で解く物なので temp build でも崩れないはずだが、(b)(c) の kit は依存が hex だけで、走らせていない
- `gen/fixtures/` の 42 app の比べは、article・cms 以外の app は面を持たない(束ねを通らない)ので、temp build の道は article と cms の面だけが通った
- Hex の rate limit は環境の事象。`gleam test` は 3 回目で通ったが、連続で回すと本便の check を含む生成器を走らせる複数の test が落ちうる(本便の check は最大 5 回のやり直しで耐える作りだが、既存の 3 test は耐えない)

## ゲート 2(柏木、2026-11-12)

P0 無し。P1 6 件は `briefs/gate2-yumemi-016-y0.md`。P1-3(`locked_packages` が読めない物を黙って `hex` や `{}` に落とす fail open)は、kit の K1・K2 と gear の G1 が載る前に直す ── その便の BRIEF に入れる(鷹野[PDM])。P1-1・P1-2(path の絶対化の取りこぼし、どれも build が落ちて黙っては通らない)・P1-4〜6 も同じ便で拾う。

# results yumemi-016-f4 ── 生成器の依存の cache:解き直した build を預けない、dev 依存を辿らない

真壁(Opus)、2026-11-13。branch `impl/016-f4`、基点 `a30c70d` に `forgejo/release/0.16.0`(F3 の merge `5eb3d00`)を 1 回 merge した `a487417`。触ったのは `src/yumemi/gen_ffi.mjs` の cache の行(`pathDependenciesInToml`・`localDependencyTomls`・`restoreDependencyCache`・`persistDependencyCache` と、その 2 か所ずつの呼び)、新しい test 3 file(`test/yumemi_016_f4_*`)、この results。生成物・`gleam.toml` の version・CHANGELOG・README・既存の test・cache の外の行・列 S・R・H の file は触っていない。DDL 無し。証跡は `build/f4-*`(git の外)。

## 充足

| # | 完了条件 | 結果 | 証跡 |
|---|---|---|---|
| 1 | P1-1:build の後に写しの `manifest.toml` が変わったら預けない。lock が kit に追いついていない面で 2 回続けて生成し、2 回目も通る | 満たした。直す前は 2 回目が `Unknown module` で exit 1 | `test/yumemi_016_f4_check.mjs` の `seed`・`stale`・`fresh` |
| 2 | P1-2:辿った kit・gear の `gleam.toml` は `[dependencies]` だけ。面の `[dev-dependencies]` は今のまま | 満たした。kit の dev 依存の dir が無くても key は null にならない | 同じ check の `dev` |
| 3 | Hex への問いが F3 の後の数(冷えて 18・温まって 16)から増えない | 生成器の分は増えていない(冷えて 7・温まって 5、F3 と同じ)。測った字は 20・18 で、+2 は B1b の check | 下の「3」 |
| 4 | 宣言しない fixture の生成物が基点と 1 字も変わらない。root の `gleam test` を 1 回 | golden の差 0。`gleam test` は 896 passed・2 failures で、2 件とも Hex の rate limit。単独で回し直して通った | 下の「4」 |

## 1・2 直したこと

- `restoreDependencyCache` は戻す前に写しの `manifest.toml` の字(無ければ null)を返し、`persistDependencyCache` はそれを受け取る。build の後の字と違えば(gleam が版を解き直して書き換えたら)何も預けずに戻る。呼びは `compileCurrentOutDecoders`・`bundleOne` の 2 か所
- `pathDependenciesInToml(toml, base, withDev)`:`withDev` が false なら `[dev-dependencies]` と `[dev-dependencies.<名>]` を読まない。面の `gleam.toml` は true、辿った先は false
- 冷えた build でも字は変わらない(gleam は解き直しても同じ lock なら同じ字を書く)ことを、`gen/fixtures` の article・cms の面 4 つで本物の gleam で確かめてから入れた(4 つとも `Resolving versions` 1、`manifest same true`)。だから温まった cache は今までどおり作られる(下の 3 の数)

**test**(`test/yumemi_016_f4_check.mjs`、gleam の test は `test/yumemi_016_f4_test.gleam` の 3 本):生成器と同じ順(key → 書き直し → 戻す → `gleam build` → 預ける)を、本物の gleam で回す。依存はすべて local で、proxy は死なせている(Hex に問わない)。柏木の `build/kashiwagi-f3/fp.mjs` の B の形。

| 行 | HEAD | 直す前(`a487417` の `gen_ffi.mjs` の 2 関数に `export` だけを付けたもの、`F4_GEN_FFI` で差し替え) |
|---|---|---|
| seed:gear を持たない面の lock を作る | ok | ok |
| stale:1 回目は解き直して通る | ok | ok |
| stale:解き直した build は預けない | ok | **NG** `exit=0 warm=false kept=true resolving=1` |
| stale:2 回目も通る | ok | **NG** `exit=1 warm=true … error: Unknown module` |
| fresh:lock が合っていれば預ける | ok | ok |
| fresh:2 回目は温まった cache、`Resolving` 0 | ok | ok |
| dev:kit の `[dev-dependencies]` の dir が無い → null でない | ok | **NG** `null` |
| dev:kit の `[dev-dependencies.helper]` の表 → null でない | ok | **NG** `null` |
| dev:kit の `[dev-dependencies]` の後の `[dependencies]` は辿る | ok | **NG** `null null` |
| dev:面の `[dev-dependencies]` の dir が無い → null(今のまま) | ok | ok |

ok 10・NG 0。直す前は NG 5。F3 の check(`node test/yumemi_016_f3_check.mjs`)も ok 11・NG 0 のまま。

## 3 Hex への問いの数(F1 の道具 `briefs/f1-hex-meter/`)

| 回 | 状態 | gleam の起動 | 問いの来た起動 | CONNECT | 字 |
|---|---|---|---|---|---|
| after-1 | 生成器の cache を消した後 | 75 | **20** | 21 | `875 passed, 23 failures`、186 秒 |
| after-2 | 続けてもう 1 回 | 77 | **18** | 19 | `876 passed, 22 failures`、555 秒 |

(failures は計測の proxy が問いを落とすため。合否は 4 で見る)

**F3 の後の数(18・16)との突き合わせ**(問いの来た行を cwd・呼び・呼び手で並べて diff、`build/f4-meter/{f3,f4}-asked{,-2}.txt`):

- 差は両方の回とも `test/yumemi_016_b1b_check.mjs` の 2 行だけ:`build/b1b-fx/back` と `build/b1b-fx/typed_record` の `gleam build --target`。B1b(`7829ac1`)は F3 の計測の基点 `15eb120` に入っていない。写しを check が自分で build するもので、生成器の cache を通らない
- 生成器の分(cwd が `<gen-temp>/public-out-check`)は、冷えて 7(b2a・k1a・k3 が各 1、y0 が 4)、温まって 5(k1a 1・y0 4)。F3・F1 と同じ
- それを除くと 18・16 で、F3 と同じ
- 表の全行:`build/f4-meter/after-1/tally.md`・`build/f4-meter/after-2/tally.md`

## 4 生成物と `gleam test`

- **golden:差は 0。**F3 の道具(`build/f4-golden/golden.mjs`、repo の path だけ替えた写し)で、基点 `a487417` と HEAD の checkpoint `d4e40e0` を `git archive` で `build/f4-golden/{base,new}` に出して `gleam build` し、`gen/fixtures` の 36 個を各木の生成器で生成した。cache は同じ種(F3 の golden の cache とこの作業木の cache)を両方に写した
  - 結果:file は 1015 対 1015(片側だけの file は無い)、中身の違う file は 0。36 個の exit code は同じ、生成の log 36 個も字が同じ(`build/f4-golden/compare2.txt`)
  - 1 回目の比べは基点にだけ `doc/api_v1.gleam` が 4 file 出た(`compare.txt`)。出どころは道具で、生成器は `docs/api-v1.md` を `gen/golden/docs` から読む。article・cms は `docs` より先に回るので、前の回の `gen/golden/docs` が残っていた基点の側にだけ出た。両側を種から回し直す(両側とも `gen/golden/docs` が残った同じ条件)と差 0
  - 1 回目の基点の回は Hex の rate limit で article の out decoder の build が落ちた(`base-gen.txt` の前の回)。種を足してからの回はどちらも `Resolving` 0
- **root の `gleam test`(本物の Hex、計測の shim 無し):**`896 passed, 2 failures`、308 秒(`build/f4-gleam-test.txt`)。2 件とも出力に `The rate limit for the Hex API has been exceeded`:
  - `yumemi_016_k3_test.new_words_keep_generator_verdicts_test` → module を単独で回し直して 21 passed, 0 failures(`build/f4-rerun-yumemi_016_k3_test.txt`)
  - `yumemi_016_y0_test.path_dependency_faces_generate_test`(c の面、lock が無いので毎回解く) → 1 回目の回し直しも rate limit で落ち、計測の後の 2 回目で 4 passed, 0 failures(`build/f4-rerun-yumemi_016_y0_test{,-2}.txt`)
  - 単独の回しは gleeunit と同じ手順(module を import して `_test` の関数を順に await)。この便の `yumemi_016_f4_test` も単独で 3 passed, 0 failures
- この作業木は新しく、最初は `node_modules` が無く 52 件落ちた(esbuild が無い)。`npm ci` の後に回したのが上の数
- `gleam format --check test/yumemi_016_f4_test.gleam`:通った

## 確かめていないこと

- **前に作られた悪い cache は残る。**key は変えていないので、直す前に lock の追いついていない面で預けた cache(古い lock と合わない packages)が `build/yumemi-gen-front-cache` にあれば、それを戻した build は直した後も落ちる。消せば戻る。この便では消す仕組みを足していない
- **lock の無い面は預けなくなった。**build の前に `manifest.toml` が無く gleam が書くと「字が変わった」になる。lock が無ければ gleam は毎回解くので Hex への問いは変わらない(y0 の c の面、計測で生成器の分は増えていない)が、Hex の package の download は毎回になる。計測の道具は CONNECT を数えるので、`repo.hex.pm` からの download が増えたかは道具の数に出る範囲でしか見ていない(出ていない)
- golden の 36 個で cache を預けたかどうかの差は見ていない(生成物と log の字だけを比べた)
- 柏木の実験の D・E の形(同じ置き場で kit・gear を書き換える)は F3 の key で閉じているので、この便の check には入れていない

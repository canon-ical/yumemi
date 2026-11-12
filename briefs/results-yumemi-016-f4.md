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
- 冷えた build でも字は変わらない(gleam 1.19.2 は、解いた結果が lock と同じなら manifest を書かない。CRLF の lock も写しの絶対 path も byte 単位でそのまま残る ── ゲート 2 の P2-1 で柏木が確かめた。r2 で書き方を直した)ことを、`gen/fixtures` の article・cms の面 4 つで本物の gleam で確かめてから入れた(4 つとも `Resolving versions` 1、`manifest same true`)。だから温まった cache は今までどおり作られる(下の 3 の数)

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

- **0.16 の開発版で作った悪い cache は残る。**key は変えていないので、直す前の 0.16 の開発版で lock の追いついていない面に預けた cache(古い lock と合わない packages、または解き直しが落ちた回の指紋だけ)が `build/yumemi-gen-front-cache` にあれば、それを戻した build は直した後も落ちる。消せば戻る。v0.15.0 の key は面の path(`path.resolve(sourceFace)`)を入れているので 0.16 の key と重ならず、出した版で作った cache は当たらない(ゲート 2 の P2-2、r2 で範囲を絞った)。この便では消す仕組みを足していない
- **lock の無い面は預けなくなった。**build の前に `manifest.toml` が無く gleam が書くと「字が変わった」になる。lock が無ければ gleam は毎回解くので Hex への問いは変わらない(y0 の c の面、計測で生成器の分は増えていない)が、Hex の package の download は毎回になる。計測の道具は CONNECT を数えるので、`repo.hex.pm` からの download が増えたかは道具の数に出る範囲でしか見ていない(出ていない)
- golden の 36 個で cache を預けたかどうかの差は見ていない(生成物と log の字だけを比べた)
- 柏木の実験の D・E の形(同じ置き場で kit・gear を書き換える)は F3 の key で閉じているので、この便の check には入れていない

## r2 ── 解き直しが落ちた build・落ちた build を預けない(ゲート 2 の P1-1、P2-1・P2-2)

真壁(Opus、`--p0`)、2026-11-13。基点は BRIEF r2 の commit `0477af0`。触ったのは `src/yumemi/gen_ffi.mjs` の `persistDependencyCache` とその呼び 2 か所、`test/yumemi_016_f4_check.mjs`・`test/yumemi_016_f4_test.gleam`、この results。DDL 無し。証跡は `build/r2/`(git の外)。

| # | 鷹野の裁定 | 結果 | 証跡 |
|---|---|---|---|
| 1 | P1-1:`build/packages/packages.toml` が無ければ預けない。build が 0 以外でも預けない。1 回目は解き直しが落ち、2 回目が通る test。直す前の形で 2 回目が落ちる | 満たした。直す前は 2・3 回目が `Unknown module` で exit 1 | check の `broken`・`failing`、`build/r2/f4-check-{post,pre}.txt`、`build/r2/poison-post.txt` |
| 2 | P2-1・P2-2:results の書き方を直す | 直した(上の「1・2」の 3 つ目の点と「確かめていないこと」の 1 つ目) | この file |
| 3 | f4・f3 の check と gleam の `yumemi_016_f4_test` | f4 16 ok・0 NG、f3 11 ok・0 NG、gleam 5 passed・0 failures | 下の「走らせたもの」 |

**直したこと:**`persistDependencyCache(tempFace, cacheDir, manifestBefore, buildStatus)` に build の status を足した。manifest が変わった回(r1)に加えて、`buildStatus !== 0` の回と、`build/packages/packages.toml` が無い回は預けない。呼びの `compileCurrentOutDecoders` は `build.status`、`bundleOne` は `runtimeBuild.status` を渡す。

- 2 つの条件はどちらも要る。直す前の形で 2 回目(温まった cache・`Resolving` 0・`Unknown module`)の写しには `packages.toml` があった(gleam は落ちる build でも書く)。`packages.toml` だけ見ると、悪い cache を戻した回が預け直す
- 面の src の誤りで build が落ちた回も預けない(裁定どおり)。依存の download は済んでいても次の生成は冷えて解き直す。直せば預ける(check の `failing`)

**test**(`test/yumemi_016_f4_check.mjs` に 6 行、gleam の test は 2 本足して 5 本):
- `broken`:lock が kit に追いついていない面(kit が gear を足した)で、1 回目の build の間だけ gear の dir を退けて解き直しを落とす。Hex に届かない回の代わりで、check は今までどおり local の依存だけ・proxy は死なせたまま(Hex に問わない)。落ちた写しは柏木の poison と同じ形(`kit.config_fingerprint`・`yumemi.config_fingerprint`・`gleam.lock` があり、`packages.toml` が無い)であることを先に確かめた
- `failing`:lock が合った面で面の src を誤らせて build を落とす → 預けない。直して回す → 預ける

| 行 | 直した後 | 直す前(r1 `8b89ec0` の gen_ffi.mjs、`F4_GEN_FFI` で差し替え) |
|---|---|---|
| broken:1 回目は解き直しで落ちる | ok | ok |
| broken:落ちた解き直しの指紋を預けない | ok | **NG** `exit=1 warm=false kept=true resolving=1 error: File IO failure` |
| broken:2 回目は解き直して通る | ok | **NG** `exit=1 warm=true kept=true resolving=0 error: Unknown module` |
| broken:3 回目も通る | ok | **NG** 同上 |
| failing:src の誤りで落ちた build を預けない | ok | **NG** `exit=1 warm=false kept=true resolving=1 error: Unknown module value` |
| failing:直せば預ける | ok | ok |

**柏木の poison の形(本物の Hex)で 1 回:**`build/kashiwagi-f4/poison.mjs` の写し(`build/r2/poison-r2.mjs`、置き場と、預ける呼びに `r.status` を渡すところだけ変えた)を直した後の gen_ffi で回した(`build/r2/poison-post.txt`)。
- 1(Hex に届かない):`exit=1 resolving=1 kept=false`(柏木の回は `kept=true`)
- 2・3(網あり):`exit=0 warm=false resolving=1 manifestChanged=true kept=false`(柏木の回は `exit=1 warm=true resolving=0 Unknown module`)
- 4(cache を消した後):`exit=0 resolving=1 kept=false`
- この回で Hex に 4 回問うた(seed と 2・3・4 の解き直し)。check には網を使う回を入れていない

**走らせたもの:**
- `node test/yumemi_016_f4_check.mjs`:16 行すべて ok(`build/r2/f4-check-post.txt`)
- `F4_GEN_FFI=<r1 の gen_ffi.mjs の写し> node test/yumemi_016_f4_check.mjs`:上の表の NG 4 行、他は ok(`build/r2/f4-check-pre.txt`)。写しは `build/dev/javascript/yumemi/yumemi/makabe_pre_r2_gen_ffi.mjs` に一時的に置き、回した後に消した
- `node test/yumemi_016_f3_check.mjs`:11 行すべて ok(`build/r2/f3-check.txt`)
- gleam の `yumemi_016_f4_test`:`gleam build --target javascript` の後、gleeunit と同じ手順で module を単独で回した(`build/r2/run-module.mjs`)。`5 passed, 0 failures`(`build/r2/gleam-f4-module.txt`)
- `gleam format --check test/yumemi_016_f4_test.gleam`:通った。`gleam format --check src` は `src/yumemi/front/markdown.gleam` を挙げるが、この便では触っていない(基点 `0477af0` から差が無い)
- root の `gleam test` は裁定どおり回していない

**確かめていないこと(r2):**
- 実際の rate limit の応答(429)で落ちた回は見ていない。網を切った回(proxy を死なせる)と、path 依存を退けた回の 2 つで、どちらも `packages.toml` が無く exit 1 だった
- 生成器の全体(`gen front` の 2 回の build)を通して回してはいない。`persistDependencyCache` の単体の順(check と poison)と、呼び 2 か所に status を渡す字を読んだだけ。golden は回し直していない(成功した build の預け方は r1 と同じで、変わるのは落ちた build だけ)
- P1-2(lock が追いついていない面が毎回冷える)は裁定どおり手を付けていない


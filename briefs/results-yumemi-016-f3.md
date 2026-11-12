# results yumemi-016-f3 ── 生成器の依存の cache の key に path 依存の `gleam.toml` を足す

真壁(Opus)、2026-11-13。branch `impl/016-f3`、基点 `15eb120`。触ったのは `src/yumemi/gen_ffi.mjs` の cache の key(`dependencyCacheDirectory` と、その上に足した 2 つの関数 `pathDependenciesInToml`・`localDependencyTomls`)、新しい test 3 file(`test/yumemi_016_f3_*`)、この results。生成物・`gleam.toml`・既存の test・cache の外の行・列 S・R・H の file は触っていない。

## 1〜4 の充足

| # | 中身 | 充足 | 証拠 |
|---|---|---|---|
| 1 | key に yumemi 以外の path 依存の `gleam.toml` の字。path は足さない。読めなければ cache を使わない | 満たした | 下の「key に足したもの」 |
| 2 | test:字の同じ面が違う kit → 別の cache。同じ置き場で書き換え → cache が替わる。同じ中身で置き場違い → 同じ cache | 満たした。ok 11・NG 0。直す前の key では 7 件 NG | `test/yumemi_016_f3_check.mjs` |
| 3 | Hex への問いが F1 の後の数(冷えて 17・温まって 15)から増えない | 増えていない。測った字は 18・16 だが、+1 は B1a の check で、F1 の計測の後に入った便。生成器の cache は通らない | 下の「3」 |
| 4 | 宣言しない fixture の生成物が基点と 1 字も変わらない。root の `gleam test` を 1 回 | 生成物の差は 0。`gleam test` は 864 passed, no failures で、回し直しは無し | `build/f3-golden.txt`・`build/f3-gleam-test.txt` |

## key に足したもの

`dependencyCacheDirectory` の hash は、F1 の 3 つ(面の `gleam.toml`・`manifest.toml`・yumemi の `gleam.toml`)の後に、次の字を名の順で足す。1 件ごとに `"\n" + 名 + "\n" + gleam.toml の字`。

- **集める path 依存:**次の 3 つから集め、path を解いた dir で重ねを除く。名が `yumemi` のものは除く(yumemi の `gleam.toml` は前から key に入っている)
  - 面の `gleam.toml` の `[dependencies]`・`[dev-dependencies]` にある `名 = { path = "..." }` と、`[dependencies.<名>]` の表の `path`
  - 面の `manifest.toml` の `source = "local"` の package
  - path 依存の `gleam.toml` の path 依存(その dir 基準)。kit が指す gear まで辿る
- **path は key に入れない:**dir は `gleam.toml` を読むためだけに使う。同じ字なら置き場によらず同じ key になる(F1 の共有はそのまま)
- **fail closed:**辿った path 依存のどれかの `gleam.toml` が読めなければ、`null` を返す。`null` は今の `restoreDependencyCache` と `persistDependencyCache` がすでに「cache を使わない」として扱っている
- **yumemi 以外の path 依存が無い面:**key は F1 と同じ(足す字が無い)。今の fixture の面はどれもこれに当たるので、温まった cache は冷えない。golden の生成で、基点の木と HEAD の木が作った cache の key の dir は 26 個で、すべて同じ名だった
- test のために `dependencyCacheDirectory` に `export` を付けた。呼び手は変えていない

**test**(`test/yumemi_016_f3_check.mjs`、gleam を回さずに key の dir だけを比べる。Hex には問わない):

- `differ`:同じ字の面が、字の違う kit(description だけ違う)を指す → 別の key
- `share` ×2:同じ字の面と kit を、別の置き場に置く → 同じ key。もう 1 つは深い置き場
- `rewrite` ×2:同じ置き場で kit の `gleam.toml` を書き換える → key が替わる。元に戻す → 最初の key に戻る
- `transitive`:kit の path 依存(gear)の `gleam.toml` を書き換える → key が替わる
- `lock`:`gleam.toml` には無く、lock だけが指す local の package → その `gleam.toml` が key に入る
- `table`:`[dependencies.kit]` の表で書いた path 依存 → その `gleam.toml` が key に入る
- `closed` ×2:path 依存の dir が無い(toml の側と lock の側)→ `null`
- `plain`:yumemi だけを path 依存に持つ面 → key は F1 の式の値と一致する

直す前の key(基点の `gen_ffi.mjs` に `export` だけを付けたもの)で回すと、`differ`・`rewrite`(書き換え)・`transitive`・`lock`・`table`・`closed` ×2 の 7 件が NG、残りの 4 件は ok になる。

## 3 Hex への問いの数(F1 の道具 `briefs/f1-hex-meter/`)

| 回 | 状態 | gleam の起動 | 問いの来た起動 | CONNECT | 字 |
|---|---|---|---|---|---|
| after-1 | 生成器の cache が無い(新しい作業木) | 68 | **18** | 19 | `845 passed, 19 failures` |
| after-2 | 続けてもう 1 回 | 70 | **16** | 17 | `848 passed, 16 failures` |

(failures は、計測の proxy が問いを落とすため。数えるための回で、合否は 4 で見る)

**F1 の後の数(冷えて 17・温まって 15)との突き合わせ:**

- **+1 は `test/yumemi_016_b1a_check.mjs` の写し:**`R/build/b1a-fx/typed_read` の `gleam build`。B1a の commit `7a5f568` は F1 の計測の基点 `bab8c3a` に入っておらず、F1 の merge の後に release へ入った。この check は写しを自分で `gleam build` するもので、生成器の cache を通らない
- **それを除くと冷えて 17・温まって 15 で、F1 と同じ:**
  - 生成器の分は、冷えて 7(b2a・k1a・k3 が各 1、y0 が 4)、温まって 5(k1a 1・y0 4)。F1 と同じ
  - 写しの分は 10(g2 3・k1b 5・y0 の lock 2)。F1 と同じ
- 表の全行:`build/f3-meter/after-1/tally.md`・`build/f3-meter/after-2/tally.md`

## 4 生成物と `gleam test`

- **golden:差は 0。**手順は次のとおり(`build/f3-golden/golden.mjs`)
  - 基点 `15eb120` と HEAD(checkpoint `73e44c5`、squash 前で key と test は同じ字) を、それぞれ `git archive` で `build/f3-golden/{base,new}` に出し、`gleam build` した
  - `gen/fixtures` の 34 個を、各木の `gen/golden/<fx>` に写した。面の yumemi の相対 path(`../../../..`)は、その木を指す。面の `node_modules` には esbuild の symlink を置いた
  - 各木の生成器で生成した。cwd はその木で、cache は F2 の作業木の cache を両方に同じく写して種にした
  - 結果:file は 931 対 931(片側だけの file は無い)、中身の違う file は 0。34 個の exit code は同じ、生成の log 34 個も字が同じ
  - esbuild まで通るのは article・cms の 2 つ。基点と HEAD が作った cache の key の dir は同じ名の組だった
- **root の `gleam test`(本物の Hex、計測の shim 無し):**`864 passed, no failures`、270 秒。rate limit で落ちた件は無く、回し直していない(`build/f3-gleam-test.txt`)
- `gleam format --check test/yumemi_016_f3_test.gleam`:通った

## 確かめたこと

- `node test/yumemi_016_f3_check.mjs`:ok 11・NG 0。基点の key に差し替えて回すと NG 7(上記)
- `gleam build --target javascript`:exit 0(`build/f3-build.txt`)
- golden:931 対 931 file、差 0、exit code と log も同じ(`build/f3-golden.txt`)
- 計測 2 回:問いの来た起動は 18・16。b1a の 1 を除けば 17・15(`build/f3-meter/after-{1,2}/tally.md`)
- root の `gleam test`:864 passed, no failures

## 確かめていないこと

- **kit を持つ面で、本物の gleam が新しい key の下でどう build するか。**字の違う kit が別の cache を引くことは key の比べで見た。冷えた cache で gleam が版を解き直し、manifest の古さを拾うところまでは回していない。今の fixture と test に、yumemi 以外の path 依存の指紋を温まった cache に持つ面が無いため(F1 の柏木の見立てでは y0 の (b) の 1 つだけ)〔柏木 ゲート 2 の注:local だけの依存で生成器の道(key → 戻す → `gleam build` → 預ける)を本物の gleam 1.19.2 で回した(`build/kashiwagi-f3/fp.mjs`・`fp.txt`)。字の同じ面が別の中身の kit を指す・同じ置き場で kit を書き換える・kit の先の gear を書き換えるの 3 つで、F1 の key は温まった cache を戻して解き直さず落ち(exit 1、`Resolving` 0)、F3 の key は冷えた cache で解き直して通った(exit 0、`Resolving` 1)。ただし面の lock が kit に追いついていないと、F3 でも同じ key の 2 回目は温まった cache を戻して解き直さず落ちる(P1)。gleam は gear の指紋を書かない(kit と yumemi だけ)〕
- **path 依存の `gleam.toml` 以外の変更**(kit の src など)は key に入らない。src は gleam が path から compile するので、cache の取り違えにはならないと読んでいる。確かめてはいない
- `[dependencies]` を TOML の複数行の inline table や、ほかの書き方で書いた path 依存は読まない。gleam が書く形と、`[dependencies.<名>]` の表だけを読む
- 基点の木で計測の回を回していない。b1a の 1 が基点でも出ることは、呼び手と cwd から読んだもので、走らせてはいない
- gleam 1.19.2 以外での振る舞い

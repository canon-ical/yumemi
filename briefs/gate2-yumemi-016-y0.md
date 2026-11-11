柏木:便 yumemi-016-y0 のゲート 2 の所見です。

## P0

**P0 無し。** 差分は `src/yumemi/gen_ffi.mjs` の関数の中に閉じていて、データの形・入口の配線・外から見える契約に触れていません。下の P1 はどれも、後の便で関数の中を直せば返せます。

## 依頼の 4 点

1. **temp build の path の絶対化 ── 元の面は書き換わりません。** `prepareTemporaryPackage` の書き込み先は `tempFace` だけで、temp から面へ書き戻す道はありません。手書きの面で走らせ、面の `gleam.toml`・`manifest.toml` が実行前と 1 字同じことを確かめました。
   - 基準はどちらも `sourceFace` で、Gleam が lock の相対を面の dir 基準で書く形と合っています。
   - 絶対になった形:inline(`a = { path = "../a" }`、`e = {path="../e"}`)、`[dependencies.f]` の下の `path = "../f"`、`[dev-dependencies]`、manifest の local の行と `[requirements]`。
   - 触らなかった形:既に絶対の `/abs/c`、`[other]` の下の `path`。
   - 取りこぼしが 2 つあります(P1-1・P1-2)。
2. **cache を消す範囲 ── 外に出る道はありません。** 消す先は常に `<cwd>/build/yumemi-gen-front-cache/<safeFace>/<sha256 の 64 字>/packages` です。
   - `safeFace` は `.` を通すので face が `..` でも `<cwd>/build/<64 字>/packages` に留まり、空の字でも `<cache>/<64 字>/packages` です。
   - `cacheDir === null` は手前で return します。
3. **`locked_packages` ── Gleam が書く形は取りこぼしません。** 1 行 1 package、`requirements = ["a", "b"]` の配列、git の `repo`・`commit`、local の `path` を読みます。
   - `locked_yumemi` は、作業木にある lock 5 個(root と `gen/fixtures` の下の 4 個)で基点の実装と返りが同じでした。
   - 黙って落ちる形は実在します(P1-3)。
4. **0.15.0 の生成物 ── 真壁の 824 file の比べは証跡から検算できません。** `build/genall-base.txt`・`build/genall-new.txt` の中身は `done 42` の 8 byte だけで、比べた出力の dir は残っていません(`genall-diff.txt` は 0 byte)。
   - 代わりに、基点 `522fc66` の `gen_ffi.mjs` と今の物を並べ、`gen/fixtures` の下と root の全 package 5 個で比べました。`prepareTemporaryPackage` が temp に書く `gleam.toml`・`manifest.toml` は差 0、`locked_yumemi` の返りも差 0 です。
   - 生成物に効く入力が同じなので、「変わらない」は成り立つと見ます。
   - 42 app の生成そのものは回し直していません。

## P1(直していません。サマリに残してください)

- **P1-1:`path` という名の依存を path 依存と取り違えます。** `[dependencies]` に `path = ">= 1.0.0 and < 2.0.0"` があると、temp の `gleam.toml` で `path = "<面>/>= 1.0.0 and < 2.0.0"` に化けます(`absolutePathInLine` の `\bpath\s*=\s*"`、`gen_ffi.mjs:178`)。build は落ちるので黙っては通りません。inline table の中か `[dependencies.x]` の下に限れば直ります。
- **P1-2:literal string と quote 付きの key は相対のまま残ります。** `b = { path = '../b' }` と `"d" = { "path" = "../d" }` です。直す前と同じ canonicalise の失敗で止まるので、黙っては通りません。
- **P1-3:`locked_packages` は読めない物を黙って落とし、落ちる向きが fail open です**(`gen_ffi.mjs:625-657`)。K1・K2・G1 を載せる前に、止めるか `unreadable` を返すかを決める必要があります。走らせて確かめた形は次のとおりです。
  - `source` が欠けるか未知の字(`"mystery"`)なら `"hex"` になります。
  - 行の中に入れ子の `{ x = 1 }` があると最初の `}` で切れ、後ろの `source = "git"`・`repo`・`commit` が消えて `"hex"` になります。
  - `[yumemi]` の `targets` が複数行の配列だと、`targets` ごと落ちます。package の `gleam.toml` は人が書くので起こりえます。
  - `gear = "yes"` のように型が違う値は落ちます。
  - hex・git の package で `build/packages/<name>/gleam.toml` が無いと(`deps download` の前)、`yumemi: {}` になり kit・gear の印が見えません。
  - `packages = [{…}, {…}]` と 1 行に並ぶと、先頭の 1 個しか読みません。
- **P1-4:壊れた `\u` で例外を投げます。** 行の中に `"\uZZZZ"` があると `String.fromCodePoint(NaN)` が RangeError を投げ、`locked_yumemi` ごと落ちます(`gen_ffi.mjs:541`)。基点の実装は版を返していました。Gleam が書く lock では起きません。
- **P1-5:cache の rm と cp は不可分ではありません。** 同じ面を同じ cwd で 2 つ同時に生成すると、片方の `rmSync` がもう片方の `restoreDependencyCache` の途中に当たりえます(`gen_ffi.mjs:106`)。
- **P1-6:`[dependencies.x]` の形の test がありません。** 真壁の「確かめていないこと」のとおりです。僕の手書きの面では絶対になりました。

## P2

指摘なし。commit はありません。

## 走らせた検証

- `git diff --stat 522fc66..b29c85c`:5 file、+567 −18。src は `gen_ffi.mjs` だけです。
- 手書きの面と lock を `build/` の下に置き、`prepareTemporaryPackage`・`locked_packages`・`locked_yumemi` を node で実行しました(上の 1・3 と P1-1〜4 の根拠)。build 済みの `gen_ffi.mjs` が src と同じことは `cmp` で確かめています。
- 基点と今の `gen_ffi.mjs` の比べ:`{"dirs":5,"withLock":5,"lockSame":5,"lockDiff":0,"tempSame":5,"tempDiff":0}`。
- 真壁の証跡:`build/test-3.txt` に `561 passed, no failures`、`build/y0-check-2.txt` に ok 19 行。`check(` は 19 個で、gleam の 4 test の件数 8+6+3+2 と合います。
- `gleam test` と 42 app の生成は未実行です(依頼どおり)。
- 僕が置いた一時 file は消しました。作業木は `git status --short` で 0 行です。基点の repo に未追跡の `yumemi-fix-bench-findings.patch` が 1 つありますが、名前から本便の物ではないと見ています(中身は未確認)。

判定:**P0 無し**

以上、贄川さんへ返します。
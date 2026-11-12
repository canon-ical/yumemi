# results yumemi-016-f1 ── 生成器の cache と test の写しが全体の `gleam test` で Hex に問う件

真壁(Opus)、2026-11-12。branch `impl/016-f1`、基点 `bab8c3a`。触ったのは `src/yumemi/gen_ffi.mjs`(cache の key の 1 か所)、`test/yumemi_hex_quiet.mjs`(新しい helper)、写しを `gleam build` する test の check 8 つ(各 2 行。K3 は既存の逃げ方を helper に置き換え)、`briefs/f1-hex-meter/`(計測の道具)。生成物・`gleam.toml`・test の期待・列 S・R・H の file は触っていない。

## 1. 数え方と、直す前の数

**数え方**(`briefs/f1-hex-meter/`):`run.sh` が root の `gleam test` を 1 回回す。PATH の先頭の shim(`gleam`)が gleam の起動ごとに id・cwd・引数・親の process・`build/packages/yumemi.config_fingerprint` の有無を `gleam.tsv` に書き、`HTTPS_PROXY` を記録だけの proxy(`proxy.mjs`)へ、id を userinfo に入れて向ける。proxy は CONNECT を 1 行書いて 403 で閉じる(**Hex に届かない**)。`tally.mjs` が id で突き合わせて表にする。呼び手が自分で proxy を指す起動(K3 の死んだ proxy)はそのまま残す。

- 問いは 1 起動につき CONNECT 1〜2(最初の `repo.hex.pm/packages/<名>` で落ちる)。本物の Hex では 1 起動が依存の数だけ問う。下の数は「版を解きに行った gleam の起動」の数
- 問いが落ちるので、その後の手順(生成器の runtime の build など)は走らず、test は落ちる。数えるための回で、合否は 4 で見る

| 回 | 状態 | gleam の起動(format・test を除く) | 問いの来た起動 | CONNECT | 字 |
|---|---|---|---|---|---|
| before-1 | 直す前・生成器の cache を消した後 | 43 | **33** | 34 | `762 passed, 42 failures` |
| before-2 | 直す前・続けてもう 1 回 | 54 | **22** | 23 | `766 passed, 38 failures` |
| after-1 | 直した後・cache を消した後 | 67 | **17** | 18 | `790 passed, 14 failures` |
| after-2 | 直した後・続けてもう 1 回 | 69 | **15** | 16 | `791 passed, 13 failures` |

(起動の数が増えたのは、問いで落ちていた後の手順が走るようになったのと、helper の `gleam deps download` の分。helper の分は死んだ proxy へ行くので問いに入らない)

**出どころの内訳(直す前):**

| 出どころ | before-1 | before-2 | 中身 |
|---|---|---|---|
| test が自分で回す写しの `gleam build` / `deps download` | 17 | 17 | b2a・b2b・b3・r0・block_door_shell・failure・live2_shell(各 1)、g2(3)、k1b(5)、y0(2)。写しは毎回 `rmSync` してまっさら → 指紋が無い → 毎回版を解く |
| 生成器の cache(`<tmp>/yumemi-gen-front-*/public-out-check` ほか) | 16 | 5 | before-1 は b2a 以外の置き場(k1a・k3×2・y0×4・block_door・failure・failure-unchanged×2・live2・mcp×4)が冷えた cache。before-2 は k1a×1・y0×4 だけ |

**kit の窓の見立てとの照合:**
- 「生成器の cache の key に写しの絶対 path が入り、冷えた cache に指紋が無いと Hex に問う」は**合っていた**(before-1 の 16)。ただし**同じ作業木の 2 回目からは 5 に減る**:写しの置き場は test ごとに決まった `build/<x>-fx/...` で、key は回をまたいで同じ
- 「全体の 1 回ごとに冷えた cache の dir が 15 個ほどできる」は**違った**。k3f が数えた `find -newer` は dir の mtime で、`persistDependencyCache` が毎回 `packages` を消して写し直すので、使い回した dir も新しく見える。2 回目に本当に新しく冷えるのは、毎回 commit の変わる git kit を宣言する面(y0・k1a)だけ
- **毎回の主な出どころは、test が自分で回す写しの build だった**(before-2 の 22 のうち 17)。kit の窓の見立てに無かった出どころ

## 2. 直し方と理由

1. **生成器の cache の key から面の置き場の path を外した**(`gen_ffi.mjs` の `dependencyCacheDirectory`)。key は面の `gleam.toml`・`manifest.toml` と yumemi の `gleam.toml` の字だけ。同じ宣言の写し(article の写しを置き場違いで 10 個ほど)が 1 つの cache を共にし、2 つ目からは指紋がある
   - 生成物は変わらない:cache が持つのは `build/packages`(`gleam.lock`・指紋・git の package)だけで、版は manifest が決める。〔柏木 ゲート 2 の注:元の「相対の path 依存の行き先が置き場で違っても、指紋は gleam が照らし直す」は違った。gleam 1.19.2 は path 依存の gleam.toml が指紋より新しいときだけ照らし直し、`restoreDependencyCache` の写しで指紋は写した時刻を持つので、温まった cache では照らさず manifest のまま build する。字の同じ面が置き場違いの別の中身の kit を指すと、冷えた cache なら版を解くところを解かない(P1)。計測の後の cache で yumemi 以外の指紋を持つのは y0 の (b)(絶対 path の kit)の 1 つだけ〕
   - 指紋の値を見た:直す前の、別々の置き場の cache 6 つの `yumemi.config_fingerprint` はどれも同じ値で、直した後の 5 つも同じ `3588877713323244066`。置き場に依らない
2. **写しの build の前に指紋を書かせる共通の helper**(`test/yumemi_hex_quiet.mjs` の `primeFingerprint(face)`)。K3 の check の逃げ方(Hex に届かない proxy で `gleam deps download` を 1 回、gleam 自身に指紋を書かせる)をそのまま関数にした。指紋が既にあれば回さない。入れた所:b2a・b2b・b3・r0・block_door_shell・failure・live2_shell(各 import 1 行と build の前の 1 行)、K3(自前の 3 行を helper の呼びに置き換え、`worded-build.txt` の字の形は同じ)
   - 手で 1 回確かめた:block_door の写しで toml は絶対 path・manifest は相対 path のまま、helper の手順 → `gleam build` は exit 0、proxy への CONNECT 0(`build/f1-meter/prime-try/`)
   - 選ばなかったもの:生成器に指紋の置き場(依存の gleam.toml の hash で引く)を足す案。面の manifest が yumemi の依存に追いついていないとき、今は冷えた cache で版を解き直して通るが、他の面の指紋を貸すと版を解かずに build が落ちうる(振る舞いが変わる)。key から path を外すだけなら、cache を共にするのは字の同じ宣言だけ

## 3. 直した後の数

- 冷えた状態:**33 → 17**(生成器 16 → 7、写し 17 → 10)
- 温まった状態:**22 → 15**(生成器 5 → 5、写し 17 → 10)
- 0 には届いていない。残りの 15 のうち写しの 10(k1b・g2・y0 の lock)は gleam が版を解き直すのが正しい場面、生成器の 5(y0・k1a)は冷えた cache に指紋が無いため(key が回ごとに変わるので、この直しでは消えない。柏木 ゲート 2 の注):
  - k1b(5)・g2(3):`kit add` / `kit update` で requirements を書き換えた face・app、`kit new` した kit(yumemi を版の範囲で要る)、home の lock(fixture の manifest の requirements と home の toml が違う)。test は「add の後に gleam build が通り lock が commit を指す」を見ているので、版を解かずには見られない
  - y0(2):`lockFace` が依存を足して `gleam deps download` で lock する(test の手順そのもの)
  - y0(4)・k1a(1)の生成器:毎回作り直す git kit の commit が面の宣言に入り、key が回ごとに変わる。測った回は先の `deps download` が死んだ proxy で落ちて manifest に kit が無いので、指紋に依らず版を解く。本物の Hex の下で何回問うかは数えていない
  - これらの test には rate limit で 20〜100 秒置いてやり直す loop が既にある(k1b・g2・y0・b2a 系)

## 4. root の `gleam test`(直した後、本物の Hex、計測の shim 無し)

| 回 | 字 | 時間 |
|---|---|---|
| 1 | `804 passed, no failures` | 274 秒(load average 4) |
| 2 | `804 passed, no failures` | 405 秒 |

全文:`build/f1/full-1.txt`・`build/f1/full-2.txt`。回 2 の後、写しの build の字に `Resolving` は 0(b2a・b2b・b3・r0・block_door・failure・live2 の `build.txt`)。K3 の `worded-build.txt` の 1 は、helper がわざと死んだ proxy で回す `deps download` の分(先頭の行 `exit 1 指紋 true`)。

## 確かめていないこと

- **並んで走る便と同じ時間に回したときに rate limit で落ちないこと**(ゴールそのもの)。2 回とも、この作業木だけで回した。問いの起動は温まった状態で 22 → 15 に減ったが 0 ではない
- 本物の Hex の下での 1 起動あたりの HTTP の数(計測は最初の問いで落とすので 1〜2)。残りの 15 起動が実際に何回 Hex を叩くか
- y0・k1a の生成器の問いが本物の Hex の下で何回か(上記)
- 別の作業木・cache の無い状態で、key を変えた後の最初の回が通ること(この作業木では after-1 の後の本物の回 1 が、key を変えた cache で通った)
- gleam 1.19.2 以外での指紋の振る舞い

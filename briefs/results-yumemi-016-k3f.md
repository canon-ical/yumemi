# results yumemi-016-k3f ── 全体の `gleam test` の中でだけ落ちる K3 の check

真壁(Opus)、2026-11-12。branch `impl/016-k3f`、基点 `323f230`。触ったのは `test/yumemi_016_k3_check.mjs` と `test/yumemi_016_k3_test_ffi.mjs` だけ(`src/` と他の便の test は触っていない)。

## 原因

**鷹野さんの見立て(root の build の書き直し)は違った。**`"NG exit 1       ^"` の正体は、**check の中の生成器が Hex に問って落ち、その後の `readFileSync(client.mjs)` が ENOENT を投げて子の node が落ちた**こと。

1. 生成器(`src/yumemi/gen_ffi.mjs` の client Out decoder の build)は、仮の face を root の `build/yumemi-gen-front-cache/<face>/<key>/packages` から戻して `gleam build` する。cache が冷えていると(key は写しの path・写しの gleam.toml / manifest・root の gleam.toml の hash)`build/packages/yumemi.config_fingerprint` が無い
2. gleam(1.19.2)は path 依存の指紋が無いと manifest を古いと見て(`GLEAM_LOG=debug` で `manifest_outdated` → `Resolving versions`)、Hex の API に版を問う。rate limit なら生成器は exit 1(`client Out decoder 用 Gleam build に失敗した`)で、`priv/static/_yumemi/client.mjs` を書かない
3. check の末尾の `client(plain)` が ENOENT を投げ、check は ok / NG を最後にまとめて出す作りなので stdout は空、子は exit 1
4. FFI は `stderr.slice(-600)` を付けた。node の ENOENT の stderr を 600 字で切ると、先頭の行が `^` の行の空白の途中になる。test は `NG exit` で始まる 1 行しか拾わないので、`^` だけが残った

それを示した字:
- 再現(下記 A)の stderr を旧 FFI と同じく `slice(-600)` で切った先頭の行は `"            ^"`(run1 の `"NG exit 1       ^"` と同じ形)。全文は
  ```
  node:fs:483
      return binding.readFileUtf8(path, stringToFlags(options.flag));
                     ^
  Error: ENOENT: no such file or directory, open '…/build/k3-fx/plain/article/public/priv/static/_yumemi/client.mjs'
      at client (file:///…/test/yumemi_016_k3_check.mjs:315:28)
  ```
  生成器のログ(`build/k3-fx/plain.txt`)は `[exit 1 生成器の不足] public: client Out decoder 用 Gleam build に失敗した (status=1):  Resolving versions error: Dependency resolution failed …`
- run1 の作業木 `yumemi-016-rel` では、K3 の写しの生成器の cache(`46ee9c99…`(plain)・`56e9d010…`(worded))が **birth 15:14:45 / 15:14:47**。merge `323f230` は 15:11:21。つまり run1 が、その作業木で K3 を初めて回した、cache が冷えた回。run2 は modify 15:18:48(cache が温まり、指紋は失敗した回にも書かれ cache に残る)ので生成器は通り、毎回まっさらな写しの `gleam build` だけが rate limit で落ちた(`full-run2.txt` の字と合う)
- 見立てを捨てた根拠:check は Gleam の module をすべて先頭の `await import` で読み終えてから生成器を回す。生成器を回した後に `build/dev/javascript` で新しくなった file は `gleam@@private_main_v1.19.2.mjs` と、手で直した `yumemi_016_k3_check.mjs` の写しの 2 つだけ(`find -newer`)。check が読む module は書き直されていない

## 再現の手

- A(手で):写しの `gleam.toml` / manifest を書き換えて生成器の cache key を新しくし(= 冷えた cache)、`unshare -rn sh -c 'ip link set lo up && node test/yumemi_016_k3_check.mjs'`(Hex に届かない)で回した → exit 1、stdout は空、stderr は上の ENOENT(`build/k3f/alone-netcut.txt`)
- 全体の 1 回目(`build/k3f/full-1.txt`、FFI に全文の file を足した後・check の直しの前):`710 passed, 2 failures`。2 件とも K3 で、写しの `gleam build` の `The rate limit for the Hex API has been exceeded`。`^` は出なかった(cache は温かかった)。全体での再現はこの 1 回で止め、A で仕組みを再現した

## 直した形

1. **落ちた字を全部残す(FFI)**:子が 0 以外で終わったら、`build/k3-fx/check-child.txt` に exit・signal・stdout・stderr の全文を書く。NG の行は `NG exit <status> signal <signal> (build/k3-fx/check-child.txt) <…Error: …の行> <at file:///…:行:列>`。check の側は `process.on("exit")` で、0 以外で終わっても、それまでの ok / NG を出す
2. **生成器の失敗で投げない**:`client.mjs` が無いときは ENOENT で落ちずに、`gen: the bundled client.mjs …` を NG にする(detail に `client.mjs plain <有無> worded <有無>`)。check の数(27)と、見ている性質は同じ
3. **root の build を書かない**:生成器を `gleam run -m yumemi/gen`(cwd root)でなく、親の build 済みの `build/dev/javascript/yumemi/yumemi/gen.mjs` の `main` を直に node で回す(`build/k3-fx/gen-main.mjs` が import して呼ぶ。`gleam run` の入口と同じ 2 行)。cwd は root のまま(生成器の cache の場所が変わらない)
4. **写しの build を Hex に問わない**:
   - `gleam.toml` だけ絶対 path にしていたのを、`gleam.toml` と `manifest.toml` の両方を同じ相対 path に書き換える
   - それでも、まっさらな `build/packages` には指紋が無く、gleam は版を解き直す。指紋は gleam が版を解く**前**に書く(`GLEAM_LOG=debug` で `writing_file …yumemi.config_fingerprint` → `manifest_outdated` の順)。そこで先に、Hex に届かない proxy(`HTTPS_PROXY=http://127.0.0.1:9` ほか)で `gleam deps download` を 1 回回し、gleam 自身に指紋を書かせる(解けずに exit 1 で落ちるのが正しい、0.9 秒)。その後の本番の `gleam build` は manifest のままで版を解かない。2 つの字は `build/k3-fx/worded-build.txt` に並べて残す
   - 指紋の値を自分で算出するのはやめた(SipHash の候補 8 通りが合わず、gleam の内部に依る)

Hex を切った状態の確認:`unshare -rn`(network 無し、lo だけ)で check を単独で回して **exit 0、27 件とも ok、5.2 秒**(`build/k3f/alone-netcut-2.txt`)。`Resolving` が出たのは、わざと落とす proxy 付きの `gleam deps download` の 1 か所だけ(`grep -c Resolving` で worded-build.txt 1、plain.txt 0、worded.txt 0)

## 全体の `gleam test`(直した後)

| 回 | 字 | K3 | K3 以外 |
|---|---|---|---|
| 2 | `707 passed, 5 failures` | 落ち無し | 下記 |
| 3 | `712 passed, no failures` | 落ち無し | 無し |
| 4 | 回し切れていない | ── | ── |

**3 回続けて通すところまで届いていない。**通ったのは 2 回とも K3 の落ちが無いことと、回 3 の `no failures` の 1 回まで。回 3 は機械の load average が 21(他の作業木の `gleam test` が 3 本並走)で 29 分かかり、止め線(1 時間 30 分)の前に回 4 を止めた。直ったと書けるのは「K3 は直した後の 2 回とも落ちなかった」まで。

回 2 の K3 以外の 5 件:
- Hex の rate limit 4 件(便の欠陥でない)。字:`NG face: the generated Gleam (… ) compiles ──   Resolving versions … The rate limit for the Hex API has been exceeded`(block_door・failure・live2)、y0 は `build/y0-fx/c/out/_diagnostics.txt` の `[exit 1 生成器の不足] public: client runtime 用 Gleam build に失敗した (status=1):  Resolving versions error: Hex API failure … The rate limit for the Hex API has been exceeded`。1 つずつ単独で 1 回回し直して 4 件とも PASS(`build/k3f/rerun-2.txt`)
  - `yumemi_016_y0_test.path_dependency_faces_generate_test`
  - `yumemi_block_door_test.generated_shell_serves_fixed_fragments_test`
  - `yumemi_failure_test.generated_failure_page_serves_test`
  - `yumemi_live2_test.generated_shell_serves_the_fragment_test`
- **Hex でない 1 件**:`yumemi_live_test.live_on_workerd_test`(`True should equal False`)。単独の回し直しでも落ちた。`live_check` を直に 5 回呼ぶと 1 回は 93 行で NG 無し、4 回は 64 行で `NG expiry: a token two seconds from its expiry opens null` / `NG expiry: the close frame is code 4001 "expired" ""` / `NG expiry: without the alarm the expired socket is still open before a write [false,null]` / `NG run TypeError: Cannot read properties of undefined (reading 'readyState')`。期限の 2 秒前の token を見る、時間に依る check で、load 21 の下で揺れていると見る(確かめていない)。K3 の file と関わりは無く、他の便の test なので手を入れていない。**鷹野さんの判断が要る**

鷹野さんへの材料:全体の 1 回で、生成器の cache の新しい dir が **15 個**できる(回 2・回 3 とも `find build/yumemi-gen-front-cache -newer`)。他の test の写しの path が回ごとに変わり、cache が毎回冷えるので、1 回の全体で生成器が Hex の API に 15 回ほど問う。rate limit の主な出どころはここと見る(確かめていない)。直すのは `src/yumemi/gen_ffi.mjs`(cache の key に写しの絶対 path が入る/冷えた cache で指紋が無い)か各便の test で、この便の範囲の外。

## わざと壊した 1 回

check の 81 行目(試験の server の前)に `const k3fBroken = null; k3fBroken.deliberately;` を入れ、K3 の test を 1 つ単独で回した(`build/k3f/broken.txt`、戻しは `git checkout`):

```
FAIL yumemi_016_k3_test.hide_beats_generated_display_in_browser_test
"ok Hide: the rule is display:none under :state(ok), and under data-yumemi-state=ok inside @supports not
NG exit 1 signal null (build/k3-fx/check-child.txt) TypeError: Cannot read properties of null (reading 'deliberately') at file:///…/test/yumemi_016_k3_check.mjs:81:35"
should equal "(all ok: Hide:)"
```

`build/k3-fx/check-child.txt` には、stdout の ok 3 行と、stderr の全文(`file:///…check.mjs:81` → 該当の行 → `^` → `TypeError: …` → `at …:81:35` → `Node.js v24.22.2`)が残った。

## 確かめていないこと

- 全体の `gleam test` を 3 回続けて `no failures`(回 3 の 1 回だけ。回 2 は K3 以外で 5 件、回 4 は止めた)
- 冷えた生成器の cache(新しい作業木、root の `gleam.toml` の version を上げた直後)では、生成器が今も Hex に問う。rate limit なら、K3 は `gen:` の NG と生成器のログの字で落ちる(今は `^` ではなく原因の字が出る)。これは `src/` の振る舞いで、触っていない
- proxy で指紋を書かせる手は、gleam 1.19.2 の「指紋を、版を解く前に書く」順に依る。gleam が順を変えると、本番の build が再び `Resolving versions` を出す(`worded-build.txt` に残る)
- 写しの build が、gleam の global cache(`~/.cache/gleam/hex`)に無い tarball を要すると、CDN(repo.hex.pm)から落とす。API ではないが、network は使う
- `live_on_workerd_test` の落ちの原因
- 作業木 `yumemi-016-rel` は読んだだけ(cache の時刻)。run1 の時の stderr そのものは残っていないので、run1 の原因は時刻と字の形からの推定

# results yumemi-016-k1b ── `yumemi kit` のコマンドと、マシンの中の置き場

真壁[IM]、2026-11-12。基点 `release/0.16.0` = `2218631`(+ BRIEF の commit `6311a2f`)。branch `impl/016-k1b`。証跡は `build/*.txt` と `build/k1b-fx/`(どちらも git の外)。版の行・CHANGELOG・README・tag・push・publish は触っていない。生成器の中(`src/yumemi/gen/`・`gen_ffi.mjs`)には触っていない(`gen_ffi.mjs` の `locked_yumemi`・`halt` を `@external` で読むだけ)。DDL 無し。

## 1〜5 の充足

| # | 中身 | 置き場 | 充足 |
|---|---|---|---|
| 1 | 置き場 `~/.yumemi/`(`YUMEMI_HOME` で替える)を yumemi に依存する Gleam package にし、kit は `kits/<name>/` に 1 つずつ(各 kit は自分の git リポ)。最初の 1 回の手順は `kit.init_steps(<要求>)`、1 行の shell の包みは `kit.wrapper()`。包みは `cd` の前に `set -- "$PWD" "$@"` で面の dir を引数の頭に積む。置き場の場所を決めるのは包みの 1 か所で、`yumemi/kit` は process の cwd(包みが `cd` した先)を置き場とする(ゲート 2 の P1-8 で、env を読み直す形から替えた)。置き場の package には `src/` が要る(無いと `gleam run` が `canonicalise …/src` で落ちた。手順の `mkdir` に入れた) | `src/yumemi/kit.gleam` の `home`・`wrapper`・`init_steps` | 済 |
| 2 | module `yumemi/kit`:`new`・`publish`・`add <name\|url> [--git]`・`update`・`remove`・`list`・`check [<name>]`。exit は 0 済み・1 止めた(理由と次の手を stderr に)・2 使い方。`check` と、check を挟む `publish`・`add <url>` の止まりは、生成器の kit の段の exit をそのまま返す | `src/yumemi/kit.gleam`、`src/yumemi/kit_ffi.mjs` | 済 |
| 3 | 面の `gleam.toml` は `[dependencies]` の中の 1 行だけを足す・替える・消す。足す先は表の最後の鍵の行の後(表の後ろの空行とコメントは次の表の物として残す)。表が無ければ末尾に表ごと足す。CRLF の file は CRLF で足す。path は置き場の kit の絶対 path、git は `{ git = <origin>, ref = <HEAD の sha> }`(branch の名は書かない) | `kit.dependency_add`・`dependency_replace`・`dependency_remove`・`table_set` | 済。書いた後の面で `gleam build` が通る(path・git・git の ref を上げた後の 3 回) |
| 4 | test:コマンドごとに通る形と止まる形。git は `file://` だけ、fixture の commit は hook 無しの素の git、生成器の kit の段は PATH の頭の stub の `gleam` | `test/yumemi_016_k1b_check.mjs`(57 件)、`test/yumemi_016_k1b_test.gleam`(コマンド 10 + toml などの単体 16 = 26 test)、`test/yumemi_016_k1b_test_ffi.mjs` | 済、57 ok / 0 NG |
| 5 | root の `gleam test` | `build/k1b-test.txt` | **588 passed, no failures** |

## コマンドの決め(細かい設計)

- **入口**:`gleam run -m yumemi/kit -- <面の dir> kit <動詞> …`。`kit` の語を受けるのは、包みの `yumemi` が後で `gear` などの別の語を持つ余地のため(今は `kit` 以外は使い方で exit 2)
- **new**:yumemi の要求は置き場の lock(`<home>/manifest.toml` の yumemi の版)の minor 1 つ(`0.15.0` → `>= 0.15.0 and < 0.16.0`)。lock が無ければ止めて最初の 1 回の手順を指す。雛形は `gleam.toml`(`gleam_stdlib`・yumemi の要求・`[yumemi] kit = true`)、`.gitignore`(`build/`)、`src/<name>/.gitkeep`、`src/escapes/.gitkeep`、`git init -b main`。commit はしない(持ち主が打つ)
- **publish**:origin が無い → 止めて `git -C <dir> remote add origin <自分の git の URL>` を出す。commit 無し・detached → 止める。check(kit の段)→ 通らなければその exit で止め、出さない。check の後に commit していない変更(`--untracked-files=all`、git の設定で隠れる追跡外も)があれば止める(check が `escapes.gleam` を書き直した分も含めて commit させるため)。通れば `git push -u origin <branch>`
- **kit の dir**:置き場の kit は自分の git リポであること(`rev-parse --show-toplevel` が kit の dir)を git を叩く前に見る。`.git` の無い kit で外側のリポに git を掛けないため(P1-1)
- **add <name>**:置き場に無い名・`[yumemi] kit = true` の無い dir は書かない(止めに置き場の kit を並べる)。面に既にある名は止めて `update` を指す。今いる dir が gleam.toml を持たない・kit そのもの・置き場そのもの、のときも止める
- **add --git**:kit に origin が無い、または HEAD が origin の追跡枝のどれにも入っていない(`git branch -r --list 'origin/*' --contains <sha>` が空)なら止めて `publish` を指す。他のマシンが取れない sha を書かないため。origin の URL に認証情報(`https://user:token@…`)があれば書かずに止める
- **add <url>**:`://` も `git@` も無い物は面の dir から見た path として解く。置き場の `kits/.incoming` に clone(`git clone -- <url>`) → 名は clone した `gleam.toml` の `name` → kit の印・名・置き場の重なりを見て、だめなら `.incoming` を消して止める → `kits/<name>` へ移し、`[yumemi] from = "<url>@<commit>"` を書き(URL の認証情報は落とす。既にあれば替える)、他人の origin を外して、from を kit のリポに commit する → check → 通れば面の gleam.toml を読み直してから書く(check の間の手の直しを消さない)。check を通らない kit は置き場に残し(以後は自分の kit なので直せる)、面には書かない。url の見分けは `://`・`git@`・`.git` の終わり・`/` を含む
- **update**:面の行が置き場の kit の path なら、置き場の作業木をそのまま見るので書き換えない。git なら、面の行の URL が置き場の kit の origin と同じときだけ `ref` を今の commit の sha に替える(origin に無ければ止める)。置き場の外を指す path(面の共有)・違う URL・Hex の版の行は止める(P1-3)
- **remove**:面の `[dependencies]` からその 1 行を消す。置き場の kit は消さない。置き場の kit を指さない path の行と、Hex の版の行は消さずに止める(P1-4)。git の行は消す
- **list**:`<name>  yumemi <要求>  check: 通った(exit 0, <sha7>)` / `止まった(exit 4, …)` / `未`。最後の check の後に kit の HEAD が進んでいれば「の後に commit が進んだ」を足す。check の結果は `<home>/checks/<name>`(`exit <n>` と `commit <sha>`)に残す ── kit のリポを汚さないため
- **check**:名なしは、今いる dir が kit ならそれ、でなければ置き場の全 kit(exit は最大)

## コマンドごとの test(`build/k1b-check.txt`、48 ok / 0 NG)

| コマンド | 通る形 | 止まる形 |
|---|---|---|
| 最初の 1 回 | 置き場の package が `gleam deps download` で lock を作り、yumemi(root の path)を lock する | ─ |
| new | exit 0、kit の印と置き場の lock の minor、`src/<name>/`・`src/escapes/`・`.git`、雛形が `gleam build` で通る | 置き場に既にある名、package の名にならない名、yumemi の lock の無い置き場 |
| check | exit 0 で kit の dir で kit の段が走る。名なしで今いる kit。名なしで kit の外なら全 kit(exit は最大)。stub の exit 4 と出力をそのまま返す | 置き場に無い名(置き場の kit を並べる) |
| list | kit・yumemi の要求・最後の check(通った・止まった)。空の置き場は「kit が無い」 | ─(止めは無い) |
| add(path) | **包みの shell 関数から、置き場で本物の `gleam run -m yumemi/kit` を走らせ**、面の dir が `cd` の前の物で渡る。`[dependencies]` の最後に 1 行足しただけで他は 1 字同じ。面で `gleam build` exit 0、lock に `source = "local"` | 面に既にある、置き場に無い名、gleam.toml の無い dir、置き場そのもの |
| publish | origin(`file://` の bare)に kit の commit が入る | origin 無し(足し方を出す)、check で止まる kit は push されない(exit 4)、commit していない変更、`status.showUntrackedFiles=no` で隠れた追跡外、check が file を書き直した、`.git` の無い kit |
| add --git | origin と HEAD の sha を書く。面で `gleam build` が通り、lock の commit がその sha | origin の無い kit |
| update | git の ref を新しい sha に替え(他は 1 字同じ)、面で `gleam build` が lock の commit を進める。path の依存は書き換え無し | 面が使っていない kit、origin に無い commit、置き場の外を指す path |
| remove | 面の gleam.toml が add の前と 1 byte も違わない。置き場の kit は残る | 面が使っていない kit、置き場の外を指す path、Hex の依存(`gleam_stdlib`) |
| add <url> | 置き場に clone、`[yumemi] from` に url と commit、from を commit して他人の origin を外す、check が面に書く前に走る、面に絶対 path の行。面から見た相対 path | kit の印の無いリポ(`.incoming` も残らない)、package の名にならない名、check で止まる kit(置き場に残り、面に書かない)、置き場に同じ名がある |

単体(`test/yumemi_016_k1b_test.gleam`):表の最後の鍵の後に足す・引用の鍵 `"gleam_stdlib"` を読む・`[dev-dependencies]` を読まない・表が無ければ末尾に足す・CRLF を保つ・替える・消す・`[yumemi] from` を足して替える・path/git/Hex の見分け・kit の印と名・minor の要求・名と url の見分け・包みが `cd` の前に `$PWD` を取る・表の無い CRLF の file に表を足す・行の中の `key = "…"` の読み・URL の認証情報を落とす。

## 確かめたこと(コマンドと結果)

- `node test/yumemi_016_k1b_check.mjs > build/k1b-check.txt` → ok 57、NG 0(各コマンドの出力は `build/k1b-fx/NN-*.txt`)
- `gleam test > build/k1b-test.txt` → ゲート 2 の直しの後に **`588 passed, no failures`**。直す前は `585 passed, no failures`。その前の 1 回目は作業木に `node_modules` が無く 13 件、2 回目は他の test の Hex の rate limit で 5 件落ちた(k1b の test はどちらも落ちていない)。`npm ci` の後に通った
- 面の `gleam build`(`build/k1b-fx/*face-build-*.txt`):path で `Compiling kit_a`、git で lock の `commit` が add 時の sha、update の後に新しい sha(`face_git/manifest.toml` の kit_a の行で確認)
- 包みの 1 回(`build/k1b-fx/*wrapper-add.txt`):置き場で yumemi を compile してから `yumemi/kit` が走り、面の gleam.toml に書いた

## ゲート 2(柏木、2026-11-12)

**P0 無し**(所見の全文は柏木の run_dir `kashiwagi-20261112-044614-1707780-13555` の `last-message.md`)。柏木の手元の `gleam test` は 582 passed, 3 failures で、落ちたのは k1b の外の 3 件(`yumemi_block_door_test`・`yumemi_failure_test` は Hex の rate limit、`yumemi_live_test.live_on_workerd_test` は原因不明)。k1b の 23 件と check の 48 件は通っていた。1 回目の起こしは 590 秒の timeout で切れ、2 回目で所見が返った。

| P1 | 中身 | この便で |
|---|---|---|
| 1 | `.git` の無い kit で git が外側のリポに掛かる | 直した(`with_kit` が `--show-toplevel` を見る)。test 有り |
| 2 | publish の変更の判定が `status.showUntrackedFiles` で変わる | 直した(`--untracked-files=all`)。test 有り |
| 3 | update が置き場の外の path・違う URL を置き場の kit に替える | 直した(止める)。path の test 有り、違う URL の test は無し |
| 4 | remove が kit でない依存も外す | 直した(Hex の行・置き場の外の path は止める)。test 有り |
| 5 | `--git` の「origin にあるか」が他の remote も見る | 直した(`--list 'origin/*'`)。test は無し |
| 6 | URL の認証情報が `from`・commit のメッセージ・面に残る | 直した(`from` からは落とす、`--git` は止める)。単体 test だけ(認証の要る git は fixture に無い) |
| 7 | `add <url>` の相対 path が面でなく置き場から解かれる | 直した。test 有り |
| 8 | 置き場の場所が包みと process で別々に決まる、`cwd == home` が字の比べ | 直した(置き場 = process の cwd、比べは実体の path) |
| 9 | `add <url>` が check の前に読んだ面の gleam.toml で書く | 直した(書く前に読み直す)。test は無し(check の間に手で直す形は作っていない) |
| 10 | test の抜け(名なしの全 kit の check、名で止まる url、check が file を書き換える publish) | 3 つとも足した |

P2 の 4 件のうち 3 件(表を足すときの CRLF、clone の `--`、rename の失敗で `.incoming` を残す)を直した。`add <url> --git` が 1 回では必ず止まる件は、止めの文言が publish を指すので残した。直した後の差分は柏木のゲートを通していない(ゲートは便に 1 回)。

**鷹野さんへの申し送り(柏木から、そのまま写す):**`add <url>` は、他人の kit の dir で `gleam run -m yumemi/gen` を走らせる。kit の gleam.toml や lock が yumemi や stdlib を git や path で差し替えていれば、持ち主が中を読む前にその code が走る。設計 v0 の「check は kit の lock の yumemi で走る」による物で、check の前に「yumemi が Hex から来ているか」を見るかを裁定に掛けてほしい。

## 確かめていないこと

- **k1a の生成器の kit の段そのもの**。`kit check` は stub(`gleam run -m yumemi/gen -- --kit .` を受けて 0 か 4)でしか通していない。k1a と合わせた後に、kit の lock の yumemi で本物の段が走ることと、`escapes.gleam` の書き直しで publish が「commit していない変更」で止まる流れを見る
- **Hex の yumemi を要求する置き場**。test の置き場は yumemi を root の path で持つ。0.16.0 を publish した後の `yumemi = ">= 0.16.0 and < 0.17.0"` の置き場と、そこで作った kit を面が解決する形は走らせていない
- 本物の Forgejo(ssh・https の origin)への publish と `add --git`。`file://` の bare リポだけで見た
- zsh・fish での包み。bash でだけ走らせた(zsh は同じ書き方で通るはず、fish は通らない)
- `[dependencies.<name>]` の表の形・単引用の鍵・`["dependencies"]` で書かれた依存は `[dependencies]` の行として見えず、`add` が重ねて書く(柏木の確かめで、どれも gleam.toml の parse で落ち、黙っては通らない)。直していない
- P1-3 の違う URL・P1-5・P1-9 は直したが、その形を走らせる test は無い
- `git init -b` は git 2.28 以降が要る
- check の結果は HEAD の sha と対で残すので、commit していない変更の上で回した check も HEAD の結果として並ぶ

## README に足す文の案

```markdown
## kit ── your own parts, checked like your faces

A kit is a Gleam package you keep in your own place on your machine (`~/.yumemi/kits/<name>/`, each one its own git repo).
Faces import it like any dependency, and yumemi checks it with the same rules as a face. Kits never come from Hex.

First time only (sets up `~/.yumemi` as a small Gleam package that depends on yumemi, and the `yumemi` command):

    mkdir -p ~/.yumemi/kits ~/.yumemi/src && cd ~/.yumemi
    printf 'name = "yumemi_home"\nversion = "0.1.0"\ntarget = "javascript"\n\n[dependencies]\nyumemi = ">= 0.16.0 and < 0.17.0"\n' > gleam.toml
    gleam deps download
    echo 'yumemi() { set -- "$PWD" "$@"; (cd "${YUMEMI_HOME:-$HOME/.yumemi}" && gleam run --no-print-progress -m yumemi/kit -- "$@"); }' >> ~/.bashrc

Then:

    yumemi kit new <name>            # scaffold a kit in your place
    yumemi kit check <name>          # run yumemi's kit checks on it
    yumemi kit publish <name>        # check, then push to your own git (origin)
    yumemi kit add <name> [--git]    # in a face: add the kit (absolute path, or your origin pinned to a commit sha)
    yumemi kit add <url>             # take someone's published kit into your place, check it, then add it
    yumemi kit update <name>         # in a face: move a git kit to the kit's current commit
    yumemi kit remove <name>         # in a face: drop the kit (your place keeps it)
    yumemi kit list                  # your kits, their yumemi requirement, the last check

`kit add` writes an absolute path; commit faces that build elsewhere (CI) with `--git`.
This `yumemi` command is separate from an app's generated CLI entrance.
```

(`yumemi = ">= 0.16.0 and < 0.17.0"` は publish する版の minor に合わせる。`kit.init_steps` が同じ文を出す。)

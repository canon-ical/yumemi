# results yumemi-016-g2 ── gear の置き場とコマンド(`yumemi gear …`)、G1 のゲート 2 の所見

真壁[IM](Claude Opus 5.5)、2026-11-12。branch `impl/016-g2`、基点 `release/0.16.0` = `323f230`(+ BRIEF の `60cc465`)。証跡は `build/*.txt`・`build/g2-fx/`・`build/test-mod/`・`build/rerun/`(どれも git の外)。版の行・CHANGELOG・README・tag・push・publish は触っていない。`gen.gleam`・`gen_ffi.mjs`・列 S・R・H の file・`server.gleam`・`reader/*` は触っていない。DDL 無し。

## 1〜7 の充足

| # | 中身 | 置き場 | 充足 |
|---|---|---|---|
| 1 | `yumemi gear new\|add\|check\|list\|update\|remove\|publish`。入口 `gleam run -m yumemi/kit -- <dir> gear <動詞> …`(`kit` の語の位置に `gear`)、置き場 `~/.yumemi/gears/<name>/`。動詞の手続きは種 `Kind`(`Kit`・`Gear`)を引数にした 1 本 | `src/yumemi/kit.gleam` | 済。kit の 57 件はそのまま通る(`build/k1b-check.txt` 57 ok / 0 NG) |
| 2 | `gear new <name>` の雛形:`gleam.toml`(`gleam_stdlib`・yumemi の要求・`[yumemi] gear = true`、`targets` 無し)、`.gitignore`、`src/<name>/.gitkeep`、`git init -b main`。commit しない | `kit.gear_toml`・`new` | 済 |
| 3 | `gear check`:`gear.gleam` に入口 `main`(`--gear <dir>`)と `gear_check(dir)`。exit は生成器と同じ。`publish`・`add <url>` は check を挟む | `src/yumemi/gen/gear.gleam`・`gear_ffi.mjs` の `gear_self` | 済 |
| 4 | G1 の P1-1・P1-3・P1-4・P1-5 | `gear_ffi.mjs` の `scan`・`gear.gleam` の `helper_notes` | 済 |
| 5 | G1 の P2-1〜6 | 同上 | 済(6 件) |
| 6 | test | `test/yumemi_016_g2_check.mjs`(64 件)、`test/yumemi_016_g2_test.gleam`(31 本)、`test/yumemi_016_g1_test.gleam`(期待を 3 本直した) | 済 |
| 7 | root の `gleam test` | 下の「gleam test」 | 通しは 595 秒で切れた。47 module を 1 つずつ回して 738 passed・5 failures、5 件(Hex の rate limit)は単独で回し直して通った |

## kit と gear で分けた所・分けなかった所

分けなかった(1 本の手続き。`Kind` を引数にとる):`new`・`publish`・`add`(path・`--git`・`<url>`)・`update`・`remove`・`list`・`check`、`with_face`・`with_kit`・`with_line`・`write_face`・`check_kit`・`last_check`、`gleam.toml` の 1 行の読み書き(`dependency_*`・`table_set`)、`[yumemi] from` の書き方、origin・認証情報・`.git` の確かめ、`.incoming` の扱い。

分けた(`kit.gleam` の「種で違う所」の 6 つの関数と、`case kind` の 4 か所):

| | kit | gear |
|---|---|---|
| 印(`is_marked`) | `[yumemi] kit = true` | `[yumemi] gear = true` |
| 置き場の dir(`folder`) | `kits/` | `gears/` |
| check の中身(`stage`) | `gleam run -m yumemi/gen -- --kit .` | `gleam run -m yumemi/gen/gear -- --gear .` |
| check の結果の置き場(`checks_dir`) | `checks/<name>`(k1b のまま) | `gear-checks/<name>`(kit と同じ名でも混ざらない。`checks/gears/` にしないのは、`gears` という名の kit の結果の file と重なるため) |
| 足す先の呼び名(`host`) | 面 | アプリ |
| 雛形 | `src/escapes/.gitkeep` を足す | 足さない |
| `new` の後と `add` の後の「次:」の 1 行 | 逃げ道・面の lock の生成器 | JS は契約の口だけ・gear の第 53〜57 条はアプリの生成が当てる |
| 使い方の `check` の行 | 生成器の kit の段 | gear の条文(アプリに依らない条) |

kit の文言は 1 字も変えていない(`word(Kit)` = `kit`、`host(Kit)` = `面` で組み立て直し、57 件で確かめた)。使い方(exit 2)だけは、`kit`・`gear` 以外の語のとき両方の動詞を並べる(kit の行の字は同じ)。`remove` の「`[dependencies]` に無い」の止めは、`dependency_remove` の Error から出していたのを、行が無いことを先に見て同じ字で止める形に替えた(`dependency_remove` は pub で単体 test があるので、文言を種で分けるために手前で止めた)。

## 動詞ごとの決め(gear)

kit の決め(`results-yumemi-016-k1b.md` の「コマンドの決め」)と同じ。違う所だけ:

- **check の段**:kit と同じく gear の dir で `gleam run` し、gear の lock の yumemi で走る(design.v0 の「check は kit の lock の yumemi で走る」に揃えた)。BRIEF の「入口は `gear.gleam` に置いて `kit.gleam` から呼ぶ」は、`gear.gleam` に `main` を置き、`kit.gleam` が `gleam run -m yumemi/gen/gear` で呼ぶ形と読んだ。process の中で直に呼ぶ形にすると置き場の lock の yumemi で走り、kit と違う版で check することになるため
- **gear check で当てる条**(`gear.gear_check`):gear 自身に第 54 条・第 55 条の指し先の書き方(Workers の部品があるのに targets を書いていない・両方の書き方・空・知らない指し先・module の file が無い = exit 3・表が読めない)・第 56 条・第 57 条。gear の lock の package には app の生成と同じ行ごとの検査(第 53 条:Hex の gear・読めない package。lock の中の他の gear にも同じ条)。第 55 条の覆い(app の宣言した指し先)は当てない
- gear でない dir は exit 3(`[yumemi] gear = true が無い`)、`gleam.toml` が無いのも exit 3、読めない `gleam.toml` は第 53 条で exit 4
- **gear 自身の読み**:`readPackageToml` は export されておらず `gen_ffi.mjs` も触れないので、`gear_ffi.mjs` の `gear_self` が OS の一時 dir に「gear を path で持つ 1 行の仮の package」を置いて `unlocked_packages` に読ませ、最初の 1 つ(gear)を受ける。`[yumemi]` の読みを 3 つ目に増やさないため。一時 dir は `finally` で消す
- **with_face**:gear の dir で `gear add` を打つと止める(kit の dir で kit を足すのを止めるのと同じ)。kit の dir で gear を足すのは止めない(kit の振る舞いを変えないため、印は自分の種だけを見る)
- **list**:形は kit と同じ(`<name>  yumemi <要求>  check: …`)。gear の `targets` は並べていない

## G1 のゲート 2 の直し

| 所見 | 直し | test |
|---|---|---|
| P1-1 名だけで拾う | `caches.default`・`caches.open(`・`new WebSocketPair`・`new HTMLRewriter` に絞った(`globalThis.`・`self.`・`?.` も)。`x.caches.default` は見ない。`workers_parts` の字も `caches` → `caches.default` などに変わる(C4b の ★ の警告の字) | `p1_1_names_alone_are_not_workers_parts_test`(`const caches = new Map()`・引数の `caches`・`{ HTMLRewriter: 1 }`・素の `WebSocketPair`)、`p1_1_global_workers_parts_are_found_test`、G1 の `scan_reads_code_not_comments_or_strings_test` の期待を `caches.default` に |
| P1-3 gear が Gleam で import する gear でない package | lock の `requirements` を gear から辿り、gear でない local・git の package(yumemi を除く)に第 56 条の走査を当てる(閉包。Hex・gear・yumemi で辿るのを止める)。部品を許すのは指し先が 1 つの gear のその指し先だけ。第 57 条は当てない。app の生成(`check`・`notes`)と `gear check` の両方 | `p1_3_scans_local_packages_a_gear_imports_in_the_app_test`(2 段の依存まで、使わない package と Hex は見ない)、`p1_3_allows_the_parts_of_a_one_target_gear_in_its_imports_test`、`p1_3_scans_imports_in_gear_check_too_test`(Gleam の `@external` の `node:fs`)、コマンドの check の 1 件 |
| P1-4 env の読み | 新しい種 `env`:`<式>.env.<名>`・`<式>.env[…]`(`?.` も)・`process.env`。Workers の部品の頭の `x.env.KV.get(` は部品の側で 1 つ。どの file でも第 56 条(Workers だけの gear・指し先ごとの module でも)。直し方の 1 行は「x.secret(name)・x.vars(name) で読み、名はアプリから引数で受け取る」。`workers_parts` には入れない | `p1_4_env_reads_are_found_test`、`p1_4_env_reads_stop_even_in_a_workers_only_gear_test`、コマンドの check の 1 件 |
| P1-5 一覧の漏れ | `prepare`・`batch`・`head`・`getWithMetadata`・`newUniqueId`・`writeDataPoint` を足した(design.v0 の一覧と同じ 18 個) | `p1_5_more_workers_methods_are_found_test` |
| P2-1 import の行 | 行を指し先の字の位置で数える | `p2_1_import_line_is_the_specifiers_line_test` |
| P2-2 `get?.(` | `\(` の前に `(?:\?\.)?` | `p2_2_optional_call_on_a_binding_is_found_test` |
| P2-3 両方の書き方で 2 行が食い違う | 両方を書いた gear は指し先ごとの module の側で読む(「両方がある」の 1 行 + module の検査)。「targets を書く」は出ない | `p2_3_both_forms_give_one_consistent_fix_test` |
| P2-4 第 55 条の直し方 | `[yumemi] targets` の gear には「targets に "lambda" を足すか、指し先ごとの module に分ける」、module の gear には「[yumemi.targets.lambda] module を足す」。app が targets を書いていなければ「app は targets を書いていない(Workers と読む)」と「targets に <gear の指し先> を書く」。そのため `gear.check_targets(app_dir, Option(指し先))` を足した(`notes` はこれを呼ぶ。`check` は今の形のまま) | `p2_4_fix_follows_the_gears_form_test`、`p2_4_app_without_targets_is_not_said_to_declare_test`、G1 の `article_55_stops_a_workers_gear_in_a_lambda_app_test` の期待 |
| P2-5 表の読めなさの置き場と条 | `gear_entries` が `unreadable`(第 53 条)と指し先の表の読めなさ(第 55 条、`g/gleam.toml:`)を分けて返す。表が読めない gear には第 54 条だけを当て、走査は当てない | `p2_5_unreadable_target_table_is_article_55_at_the_gear_test`、G1 の test を `article_55_stops_an_unreadable_target_table_test` に改名して期待を直した |
| P2-6 template の名 | `${}` を持つ template は元の字のまま見せる(`` secret(`${p}_KEY`) ``) | `p2_6_a_template_name_is_shown_as_written_test` |

## test の数

- `node test/yumemi_016_g2_check.mjs > build/g2-check.txt` → **64 ok / 0 NG**。内訳:init 1・usage 2・new 7・check 8・list 3・kit/gear 3・add 11・publish 5・add --git 4・update 6・remove 5・add <url> 9。git は `file://` だけ(bare の origin、他人の gear は別 dir の素の git)。**gear の check の段は本物**:PATH の頭の stub の `gleam` は `run -m yumemi/gen/gear -- --gear .` だけを受け、compile 済みの `yumemi/gen/gear` の `main` を node で gear の dir から呼ぶ(`gleam run` の依存の取り込みだけを省く)。kit の段(`kit check` を 1 回)は k1b と同じ stub。アプリの `gleam build` は article の fixture の public の写しで 2 回(path・git)、その lock に `gear.check` を当てて 0 行
- `test/yumemi_016_g2_test.gleam` → **31 passed, 0 failures**(`build/g2-run.txt`)。コマンド 9 本(上の 64 件を種ごとに数える)・雛形と印 2・入口 5・P1-3 3・走査 8・第 55 条の書き方と文言 4
- `test/yumemi_016_g1_test.gleam` → 22 passed, 0 failures(`build/g1-run.txt`)
- `node test/yumemi_016_k1b_check.mjs > build/k1b-check.txt` → **57 ok / 0 NG**(kit の振る舞いと文言)

## 1 字比べ(6)

- 基点 `323f230` を `git archive` で scratch に展開し、`build/packages` を写して build(gear.mjs に `gear_check` が無いことで基点の build と確かめた)。`gen/fixtures/` の 42 app(top の 27 個 + `front_overlay_negative` とその下の 14 個、`docs` を除く)に両方の build の `yumemi/gen.generate` を当て、返りの file と notes を JSON にして `cmp`
- **差 0**(両方 758691 byte、Ok 23・Error 19、file 701・notes 28)
- in-memory の `generate` の返りまで(書き出しと esbuild の束ねは通していない ── G1 と同じ限り)

## gleam test(7)

- 1 回目 `timeout 595 gleam test > build/test-1.txt`:**595 秒で切れた**(exit 124)。作業木に `node_modules` が無く(`esbuild が無い(yumemi の root で npm ci する)`)、esbuild を使う test も落ちていた。root で `npm ci`(exit 0、workerd の postinstall は install-scripts の許しが無く走らないが `node_modules/.bin/workerd` は在る)
- 通しは 10 分を超えるので、test の 47 module を gleeunit と同じ手順(module を import して `_test` の関数を順に await)で 1 つずつ回した(`build/test-batch-{1,2,3,4}.txt`、出力は `build/test-mod/<module>.txt`)。**計 738 passed, 5 failures**(test の数 743、うちこの便の 31 本)
- 5 件はどれも出力に Hex API の失敗(`The rate limit for the Hex API has been exceeded` / `Hex API failure`、または面の build が落ちて `client.mjs` が無い):
  - `yumemi_block_door_test`(5/1)→ 単独で回し直して **6 passed, 0 failures**
  - `yumemi_failure_test`(5/1)→ **6 passed, 0 failures**
  - `yumemi_016_k1a_test`(25/1)→ **26 passed, 0 failures**
  - `yumemi_live2_test`(15/1)→ **16 passed, 0 failures**
  - `yumemi_mcp_test`(3/1)→ **4 passed, 0 failures**(回し直しは 3 分余りかかった)
- `yumemi_live_test` は 4 passed, 0 failures(BRIEF の失敗例の期限の揺れは今回出なかった)

## README に足す文の案(README は触っていない)

```markdown
### gear ── your own back extensions, checked like your apps

A gear is a Gleam package with `[yumemi] gear = true`, kept in your place (`~/.yumemi/gears/<name>/`, each its own git repo)
and added to an app by path or by your own git — never Hex. The commands are the kit's, with `gear` in place of `kit`:

    yumemi gear new <name>            # scaffold a gear in your place (no targets: it must run on every target)
    yumemi gear check <name>          # run yumemi's gear checks on it (articles 54–57, without an app)
    yumemi gear publish <name>        # check, then push to your own git (origin)
    yumemi gear add <name> [--git]    # in an app: add the gear (absolute path, or your origin pinned to a commit sha)
    yumemi gear add <url>             # take someone's published gear into your place, check it, then add it
    yumemi gear update <name>         # in an app: move a git gear to the gear's current commit
    yumemi gear remove <name>         # in an app: drop the gear (your place keeps it)
    yumemi gear list                  # your gears, their yumemi requirement, the last check

A gear's JS touches only the target contract: no npm, no `node:*`, no `cloudflare:*`, no `env.X.get()`, and no
`x.env.NAME` or `process.env` — read secrets and settings with `x.secret(name)` and `x.vars(name)`, taking the names from
the app. Packages a gear imports (other than Hex packages and gears) get the same check. When the app is generated,
yumemi also checks that every gear runs on every target the app declares (article 55).
```

## 判断したこと(鷹野さんに見てほしい順)

1. **gear check は `gleam run -m yumemi/gen/gear` の別 process**(上の「動詞ごとの決め」)。`gen.gleam` に `--gear` を足さず、入口を `gear.gleam` の `main` に置いた
2. **P1-3 の「import する」は lock の requirements の閉包**で読んだ(Gleam の `import` の文を module ごとに package へ当てる形ではない)。依存に書いた package は import できるので、fail closed の側。Hex・gear・yumemi で辿るのを止める。指し先が 1 つの gear の依存はその指し先の部品を許す(gear 自身と同じ扱い)、指し先ごとの module を持つ gear の依存は部品を許さない(どの指し先の module から読まれるか分からない)
3. **P1-4 の env の読みは、Workers だけの gear・Workers の module でも止める**。binding は `x.env.KV.get(` の形(部品の頭)で書けば通る。`const ns = this.env.EGRESS` のように binding を別名に入れる形は止まる(binding の口を直に呼ぶ形に書く)。素の `env.X`(引数の名)は部品の頭としてだけ見て、読みとしては拾わない(`(request, env)` の Workers の手書きと見分けられないため)
4. **P2-3 の両方の書き方は、module の側で読む**ので、module が 1 つ(Workers だけ)なら全 file で Workers の部品を許す(G1 の判断 5 のまま)
5. `checks/` でなく `gear-checks/` に gear の check の結果を残す(上の表)

## 確かめていないこと

- **root の `gleam test` の 1 回の通し**。10 分の枠に収まらず、module ごとの回しで代えた(gleeunit と同じ手順だが、gleeunit の reporter そのものではない)
- **本物の `gleam run -m yumemi/gen/gear`**。gear の段は compile 済みの module を node で呼んで本物の条文を当てたが、gear の dir で `gleam run` が依存を取って compile して走る所は通していない。0.16.0 を publish した後に、Hex の yumemi を要求する gear で 1 回見る
- `gear_self` の一時 dir の置き場(`os.tmpdir()`)が書けない環境
- gear check の lock の行が git の package(clone された物)を持つ形。test は path と手書きの Hex の行だけ
- 本物の Forgejo(ssh・https)への `gear publish`・`add --git`。`file://` の bare だけ
- `.gleam` の module の FFI(P1-7)と lambda の module からの workers の module の import(P1-2)は G3 のまま。P1-6 の二重の読みも今のまま(`gear_self` は `unlocked_packages` に乗せたので増えていない)
- C4b の ★ の警告の文言が `caches` → `caches.default`・`new WebSocketPair` に変わる。C4b の test がその字を見ていれば合わせが要る(C4b の branch は見ていない)

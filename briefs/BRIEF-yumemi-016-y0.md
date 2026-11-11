# BRIEF yumemi-016-y0 ── 生成器の 2 つの直しと、lock と toml の読みを 1 つの関数に

便: yumemi-016-y0(branch `impl/016-y0`、作業木 `~/yumemism_repo/yumemi-016-y0`、基点 `release/0.16.0` = forgejo/main `6908daf` = 0.15.0)
起案: 鷹野[PDM]、2026-11-12

**真壁さんへ(Sonnet)。**止め線は経過 1 時間 30 分。commit は `git-as 真壁`。tag・push・publish・`gleam.toml` の version・CHANGELOG・README は触らない(0.16.0 の印は最後の便がまとめて打つ)。終端で柏木のゲート 2 を 1 回通す。

親ゴール: 面が git 依存の package や絶対 path の path 依存の package を持っても、生成器が落ちずに通る。kit・gear の検査が、同じ 1 つの lock の読みに乗る。
- 障害: git 依存の面で生成器が exit 1 で落ちる(`.git` の読み取り専用の file を写して EACCES)
- 障害: temp build に写した面で、相対 path の依存が別の場所を指して解けない
- 障害: lock と `gleam.toml` を読む所が kit と gear で別々に書かれ、食い違う

## 現在地

- 設計の正典:`~/canonical/tech/_drafts/yumemi-lambda/design.v0.md` の「便の割り ── 全便の最初の共通の便 Y0 に、生成器の 2 つの直しを抜き出す」と、`~/canonical/tech/_drafts/yumemi-kit/poc-4points.md` の「1. git 依存の lock の形」「4. 置き場の package から面の gleam.toml を書けるか」(再現の手順と原因はここにある。先に両方読む)
- 直す所:`src/yumemi/gen_ffi.mjs` の `persistDependencyCache`(98 行)が cpSync で `.git` の読み取り専用の file を 2 回写して EACCES。`manifestForPathDependency`(107 行)・`prepareTemporaryPackage`(165 行)が temp build を作る。`locked_yumemi`(459 行)が lock を読む
- 後の便(kit の K1・K2、gear の G1)が、この便の lock と toml の読みの関数を呼ぶ

## どこまで

1. `persistDependencyCache` の写しで `.git` を除く(cpSync の filter)。2 回写す原因も直す
2. temp build に写す前に、面の `gleam.toml` と `manifest.toml` の local path の依存を全部絶対の path にする。元の面の file は書き換えない
3. lock(`manifest.toml`)の全 package と、各 package の `gleam.toml` の `[yumemi]` の表を読んで、`{name, version, source: "hex"|"git"|"local", path?, repo?, commit?, yumemi: {kit?, gear?, from?, targets?}}` の並びを返す関数を 1 つ置く(名は `locked_packages` か、それに近い名)。今は呼ぶ所が無くてよいが、test で形を縛る。`locked_yumemi` はこの関数の上に載せ替え、返りを変えない
4. test:poc-4points の 1 と 4 の再現を fixture にする。(a) `file://` の git 依存の kit を持つ面、(b) 絶対 path の path 依存を持つ面の 2 つで、`gleam run -m yumemi/gen` が exit 0 になること。3 の関数が (a) で `source: "git"`、(b) で `source: "local"` と `[yumemi]` の表を返すこと
5. 0.15.0 の生成物が変わらないこと:直す前の基点で `gen/fixtures/` の各 fixture を生成し、直した後の生成物と 1 字比べる(差が 0)。比べた件数を results に書く
6. root の `gleam test`。合否は終了コードでなく出力の `passed` / `failures` の字で見る

## しないこと

kit・gear の印の検査や条文(K1〜K7、第 53〜57 条)。esbuild の束ね(`bundleOne`)と `--preserve-symlinks`。`yumemi kit` のコマンド。`gen_ffi.mjs` の上の 4 関数と新しい関数の外の書き換え。

## 失敗例

- 版の行を替えて fixture の lock を直さず root の test が落ちた(0.14.4)── この便は版を替えない
- git の操作がフックで止まり、git 依存の lock の実物を見られなかった(poc-4points の 1)。fixture の git の repo は test の中で `git init` し、commit は `git -c user.name=t -c user.email=t@t commit` で作る。`git-as` は作業木の commit にだけ使う
- 生成器が `exit 0` でも、警告の行に新しい字が出ていれば生成物は変わっている。5 の 1 字比べを省かない

## 返すもの

`briefs/results-yumemi-016-y0.md`(1〜6 の充足、test の数、1 字比べの件数、README に足す文の案、確かめていないこと)。commit は 1〜3 個。

# BRIEF yumemi-016-k3f ── 全体の `gleam test` の中でだけ落ちる K3 の check を洗って直す

便: yumemi-016-k3f(branch `impl/016-k3f`、作業木 `~/yumemism_repo/yumemi-016-k3`、基点 `release/0.16.0` = `323f230`)
起案: 鷹野[PDM]、2026-11-12

**真壁さんへ(Opus)。**細かい設計は任せる。止め線は経過 1 時間 30 分。commit は `git-as 真壁`。tag・push・publish・`gleam.toml` の version・CHANGELOG・README は触らない。サブエージェントを起こさない。長い処理は前景で timeout を付け、背景に回さない。**柏木は起こさない。ゲートが要るかは鷹野が results を見て決める。**

親ゴール: 0.16.0 の publish の前に、root の `gleam test` が 1 回で全部通る。
- 障害: K3 の check(`test/yumemi_016_k3_check.mjs`)が、単独では 27 件とも ok なのに、全体の `gleam test` の中で回すと落ちることがある。落ちた字が `^` 1 字しか残らず、原因が分からない
- 障害: check の中の `gleam build`(worded の写し)が Hex に版を問い、他の便と同じ時間だと rate limit で落ちる

## 現在地

- 落ちた記録:`briefs/k3f-logs/` に 3 本。先に読む
  - `full-run1.txt`:merge 直後の全体の 1 回目。K3 の test 5 件が `"NG exit 1       ^"` で落ちた(子の node が exit 1、stdout は空、stderr の尾が `^`。JS の文法エラーの印の形)。再現していない
  - `full-run2.txt`:2 回目。2 件が check の中の `gleam build` の Hex の rate limit で落ちた
  - `check-alone.txt`:check を単独で回した出力(rate limit の 1 件を除き ok)
- 子の起こし方:`test/yumemi_016_k3_test_ffi.mjs` が `spawnSync(node, [check])` を 1 回だけ。出力は `stdout + "\nNG exit <status> " + stderr.slice(-600)`。test 側が 1 行だけ拾って見せるので、stderr の全文は残っていない
- check の中身:`build/dev/javascript` の module を import して実の Chromium で見る。後半で `gleam run -m yumemi/gen`(cwd は root)と、写しの `gleam build`(cwd は `build/k3-fx/.../public`)を spawn する
- 鷹野の見立て(確かめていない):親の `gleam test` が root の build を持っている間に、子が root で `gleam run` を起こし、`build/dev/javascript` を書き直す。その間に読んだ module が書きかけで、文法エラーになる。違っていたら捨てる

## どこまで

1. **落ちた字を全部残す。**子の stdout・stderr の全文を `build/k3-fx/` の file に書き、NG の行にその path を載せる。test が拾う 1 行で、原因まで辿れるようにする
2. **再現する。**root の全体の `gleam test` を回し、落ちるまで最大 4 回。落ちたら 1 の file で原因を名指す。4 回とも落ちなければ、見立ての形(子が import している間に、root の build を書き直す)を、手で起こして再現を試す。再現の手と結果を results に書く
3. **直す。**原因を断つ。check の中で root の build を書かない形を推す(例:生成器を、親の build 済みの JS から直に呼ぶ。写しの build を root と別の dir で行う)。test の数と、見ている性質は減らさない。閾値や回し直しで隠さない
4. **Hex に問わない。**写しの `gleam build` が Hex に版を問わずに通る形にする(例:root の `manifest.toml` と `build/packages` を写しに置く)。Hex を切った状態でも写しの build が通ることを確かめる
5. **確かめる。**直した後、root の全体の `gleam test` を続けて 3 回。3 回とも `failures` が無いこと。わざと check を壊した build で、K3 の test が落ち、1 の file に原因の字が残ることを 1 回見る
6. 落ちたのが K3 以外の test で、Hex の rate limit なら、ログの字を results に写し、その test だけを 1 回回し直す。便の欠陥と書かない

## しないこと

`src/` の振る舞いを変えること(要るなら止めて results に書く)。K3 の語(`yumemi.upload`・`attr.sandbox`・`css.Hide`・`SentOk`)の test の期待を緩めること。他の便の test に手を入れること。musearch に触ること。

## 失敗例

- 1 回通ったので直ったと書いた ── 落ちたのは 2 回に 1 回以下。3 回続けて通すまで直ったと書かない(5)
- 子の stderr を `slice(-600)` で切り、肝の行を落とした ── 全文を file に残す(1)
- fixture に置いた esbuild の symlink が残って test が落ちた(K3 r1)── test を回す前に消す

## 返すもの

`briefs/results-yumemi-016-k3f.md`(原因と、それを示したログの字、再現の手、直した形、全体の 3 回の `passed` / `failures` の字、わざと壊した 1 回の字、確かめていないこと)。

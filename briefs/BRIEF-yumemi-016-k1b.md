# BRIEF yumemi-016-k1b ── `yumemi kit` のコマンドと、マシンの中の置き場

便: yumemi-016-k1b(branch `impl/016-k1b`、作業木 `~/yumemism_repo/yumemi-016-k1b`、基点 `release/0.16.0` = `2218631`)
起案: 鷹野[PDM]、2026-11-12

**真壁さんへ(Opus)。**細かい設計は任せる。止め線は経過 1 時間 30 分。commit は `git-as 真壁`。tag・push・publish・`gleam.toml` の version・CHANGELOG・README は触らない(README に足す文の案は results に書く)。サブエージェントを起こさない。長い処理は前景で timeout を付け、背景に回さない。終端で柏木のゲート 2 を 1 回通す。

親ゴール: 利用者が自分のマシンの中で、kit を yumemi のコマンドで作り・出し・入れ・上げ・外せる。
- 障害: 今の yumemi の入口は `gleam run -m yumemi/gen` だけで、アプリの外で動くコマンドが無い
- 障害: 面の `gleam.toml` に path 依存を手で書くと、相対 path で生成器が落ちた(Y0 で直った。この便では絶対 path を書く)

## 現在地

- 設計の正典:`~/canonical/tech/_drafts/yumemi-kit/design.v0.md` の「マシンの中の kit の置き場と yumemi のコマンド」「入口 ── 案 3(推し)」「配り方」「版」「裁定」の節。先に読む
- 裁定(役員 人見 2026-11-12):kit は自分のローカルか自分の git にある。他人が publish した kit は、`add <url>` で自分の置き場に取り込めば自分の kit になる。Hex は使わない。動詞は publish・add・update・remove。元の kit との差は追わない(`[yumemi] from` に元の URL と commit を残すだけ)
- 実物の確かめ:`~/canonical/tech/_drafts/yumemi-kit/poc-4points.md` の 1(git 依存の lock の形、`ref` は必須、branch の ref では `gleam update` が進まない)と 4(置き場の package から面の `gleam.toml` を書ける、包みは `cd` の前の `$PWD` を渡す)
- 並んで走る便:k1a が生成器の kit の段 `gleam run -m yumemi/gen -- --kit <dir>` を作っている(exit の意味は面の生成と同じ 0・3・4・5)。この便の `kit check` と `kit publish` はその入口を呼ぶだけにし、生成器の中(`src/yumemi/gen/`・`gen_ffi.mjs`)には触らない。test では入口を stub してよい

## どこまで

1. **置き場**:`~/.yumemi/`(`YUMEMI_HOME` で替えられる)を、yumemi に依存する Gleam package にする。kit は `~/.yumemi/kits/<name>/` に 1 つずつ、各 kit は自分の git リポ。`yumemi kit init` に当たる最初の 1 回の手順と、`yumemi` の 1 行の shell の包み(`~/.yumemi` で `gleam run -m yumemi/kit -- "$PWD" "$@"` を呼ぶ)を置く
2. **module `yumemi/kit`** と、そのコマンド:
   - `kit new <name>`:置き場に kit の雛形(`[yumemi] kit = true`、置き場の lock の minor での yumemi の要求、`src/<name>/`、`src/escapes/`、`git init`)
   - `kit publish <name>`:置き場の kit を check してから自分の git(origin)へ出す。check を通らない kit は出さない。origin が無ければ止めて、足し方を出す
   - `kit add <name | url> [--git]`:今いる面の `gleam.toml` に、絶対 path の path 依存(`--git` なら kit の origin と今の commit の sha の git 依存)を書く。url なら、置き場に clone し、`[yumemi] from` に元の URL と commit を書き、check を回してから面に書く。置き場に無い名は書かない
   - `kit update <name>`:今いる面が使う kit を、置き場の kit の今の版に上げる。git 依存なら ref を今の commit の sha に書き換える(branch の名は書かない)
   - `kit remove <name>`:今いる面の依存から kit を外す。置き場の kit は消さない
   - `kit list`:置き場の kit と、各 kit の yumemi の要求、最後の check の結果
   - `kit check [<name>]`:kit の dir で `gleam run -m yumemi/gen -- --kit .` を呼び、exit と出力をそのまま返す
3. **面の `gleam.toml` の書き方**:`[dependencies]` の中の 1 行だけを足す・替える・消す。ほかの行・並び・コメントは 1 字も変えない。書いた後、面で `gleam build` が通ることを test で見る(poc-4points の 4 と同じ形)
4. **test**:コマンドごとに、通る形と止まる形を 1 本ずつ。git の fixture の commit は `git -c user.name=t -c user.email=t@t commit`(フックを避ける、`git-as` は作業木の commit にだけ)。`file://` の git を使い、外のネットに出ない
5. root の `gleam test`。合否は出力の `passed` / `failures` の字で見る

## しないこと

生成器の中(k1a が持つ)。kit の条文。kit image・ui・tour を作ること、musearch に触ること。gear のコマンド(`yumemi gear …`、別の便)。Hex への publish。

## 失敗例

- Gleam は `gleam build` の後、`manifest.toml` の path を相対に書き戻す。面の `gleam.toml` には絶対 path を書き、lock の相対は Y0 の直しが受ける。相対を書かない
- branch の名を `ref` に書くと、`gleam update` が進まない(poc-4points の 1)。`ref` は常に sha
- 包みが `cd ~/.yumemi` をしてから `$PWD` を取ると、面の dir が分からなくなる。`cd` の前に取る

## 返すもの

`briefs/results-yumemi-016-k1b.md`(1〜5 の充足、コマンドごとの test、README に足す文の案、確かめていないこと)。

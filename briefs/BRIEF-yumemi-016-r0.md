# BRIEF yumemi-016-r0 ── codec と認可が型の名を `constructor.name` で読まない

便: yumemi-016-r0(branch `impl/016-r0`、作業木 `~/yumemism_repo/yumemi-016-r0`、基点 `release/0.16.0` の `257d8d6`)
起案: 鷹野[PDM]、2026-11-12

**真壁さんへ(Opus)。**止め線は経過 1 時間 30 分。commit は `git-as 真壁`。tag・push・publish・`gleam.toml` の version・CHANGELOG・README は触らない(0.16.0 の印は最後の便がまとめて打つ)。終端で柏木のゲート 2 を 1 回通す。

親ゴール: yumemi の生成物をどんな束ね方(esbuild の `--minify`、`--keep-names` 無し)で束ねても、値の型の見分けが変わらず、要求が通る。
- 障害: 束ねるときに class の名が変わり、codec の `tag` と認可の主体の見分けが外れ、全要求が 503 になる
- 障害: 落ち方(`Cannot read properties of null (reading 'split')`)から原因に辿り着けない

## 現在地

- 庵野の PoC P1 の実測:`~/canonical/tech/_drafts/yumemi-lambda/poc-p1-p2-p5.md` の「P1 ── `cloudflare:workers` を外すのに要ったのは…」「P1 ── design.v0 の作りを変える要は 1 つ…」(先に読む)。musearch の api を esbuild で `--keep-names` 無しに束ねると全要求が 503
- 名で読んでいる所:`src/yumemi/server/codec.mjs:15` の `tag`(`value.constructor.name` を snake にする)、`src/yumemi/server/contracts.mjs:6`(`c.who.constructor.name`)。ほかに無いか全部を grep で拾う(`src/yumemi/**` と、生成器が書く `src/gen/*.mjs` の型の見分け)
- Gleam が出す JS の class は Gleam の compiler が書くので、yumemi の生成器は class に欄を足せない。class の参照(値)は束ねても同じ物を指す
- 裁定(鷹野):案 a ── FW の側で直す。deploy の手順に `--keep-names` を必須と書く案は採らない

## どこまで

1. `constructor.name` に頼る型の見分けを全部、束ね方に依らない形に替える。推しの形:生成器が、見分けに要る class の参照と名の表(例:`new Map([[System, 'system'], …])`、Gleam の module から import した構成子の class)を `src/gen/*.mjs` に書き、runtime はその表で引く。別の形のほうが小さく確かなら、理由を results に書いて採ってよい
2. 表に無い class に当たったら、黙って null にせず、型の名の分かる字で投げる(落ち方から原因に辿れる)
3. test:musearch でなく yumemi の fixture のアプリ(`gen/fixtures/article` か `cms`)を生成し、生成物の back の入口を esbuild の `--bundle --minify`(`--keep-names` 無し)で束ね、node の偽の要求で読みの Service 1 本と System の主体の振り分けが通ることを縛る。直す前の runtime ではこの test が落ちることも確かめる
4. 指し先を宣言しないアプリの生成物の差:表を書くために生成物が増えるなら、増えるのは新しい file か既存の file の行の足しだけにし、何が増えたかを results に書く。増えない形が取れればなおよい。`gen/fixtures/` の各 fixture を基点とこの便で生成し、差を全部 results に挙げる
5. root の `gleam test`。合否は出力の `passed` / `failures` の字で見る。Hex API の失敗(`Hex API failure`・rate limit)で落ちた件は、やり直して通ったことを書く

## しないこと

`http.mjs` の入口の検査(列 H の便)。`target/*.mjs`・`worker.mjs`・`back.gleam` の shell(列 S の便、C2 が並んで走っている)。B3 の `new_<entity>()`。

## 失敗例

- 0.15.0 の `test/yumemi_live_check.mjs` の期限の check は負荷の下で揺れる(基点でも 4 回中 3 回落ちた)。この便の落ちと取り違えない
- 束ねの test を「`--keep-names` 付き」で書くと、直す前でも通ってしまい何も縛らない

## 返すもの

`briefs/results-yumemi-016-r0.md`(1〜5 の充足、拾った `constructor.name` の所の一覧、採った形と理由、生成物の差の一覧、test の数、README に足す文の案、確かめていないこと)。commit は 1〜3 個。

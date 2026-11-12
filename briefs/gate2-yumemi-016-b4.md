柏木:yumemi-016-b4 のゲート 2(`b7d91fa..e0e300e`、真壁 Opus r1)を見ました。**P0 はありません。**read-only の指示どおり commit はしておらず、作業木は `e0e300e` のまま `git status --short` も 0 行です。merge は design の `:237`・`:445` のとおり M3 の production の後です。鷹野さんの側で、その順を守ってください。

## P0

ありません。見てほしいと言われた 4 点は、どれも実物で確かめました。

- **`InObject` の exit 4:**
  - `storage_of`(`reader/server.gleam:615`)が `Error` を返し、`reader.gleam:2419` で `Unsupported("server", …)` になり、Conflict の exit 4 で止まります。
  - 実際の文言は `server: storage: InObject tag ── InObject は 0.16.0 で閉じた。Entity の正本は Postgres(…)` です。
  - 構成子は `yumemi/server.gleam:194` に残っています。
- **分岐を撤去しても、`InObject` を書かない app の出力は 1 字も変わらない:**
  - 消した分岐はどれも `storage.in_object` が True のときだけ通る形でした。`verb.sql`・`runtime_table`、`sql` の矢印と読み、`runtime.reads_text`、`blobs.placed`、`typed_read` の notes、`seals` の第 76・77 条、reader の notes・`storage_notes`・`storage_target` を、行ごとに読んで確かめました。
  - `rg "InObject|in_object" src/` に残るのは、構成子と reader の分岐・注記だけです。
  - 下の golden と、宣言を足した 12 通りでも裏を取りました。
- **第 60 条:**
  - `targets.notes` は `Some(targets)` の中で、しかも `has_lambda` のときだけ回ります。
  - 実物の gear `heaven` を lock に足して、端から端まで当てました。
    - Workers の module と、指し先に依らない module を指す行は 0 行で、Workers の殻だけが export します。
    - Lambda の module を指す行は第 92 条で止まります。
    - `"heaven:"` は第 92 条、`":egress_do"` は第 53 条で止まります。
    - app の module を指す行だけが第 60 条で止まります。
  - `gear.reference` は `split_once` で切るだけですが、すり抜けの穴は第 53 条と第 92 条が塞いでいます。
- **第 93 条:**
  - 止まる形:`import "./w.mjs?x"`(副作用だけの import)、`export * from "./w.mjs#a"`、`export {…} from "./nothere.mjs"`、`"./lib/"`、`"../g/w.mjs?v"`、入れ子の dir の `./gleam.mjs`、`./d.json`。
  - 止まらない形:`../../gleam.mjs`(入れ子の prelude)、入れ子の FFI(`./m_ffi.mjs`)、`./a/m.mjs`(Gleam の module)、`./u.js`、`../gleam_stdlib/…`、注釈と字の中の import。
  - 既にあった越境の検出(`l.mjs` → `w.mjs`)も、そのまま出ます。
  - 辺の組み立て(`result.values`)は以前と同じなので、`module_ranges` も変わりません。

## P1(サマリに残してください)

1. **`targets = [Lambda]` だけの app が、gear の Workers の module の DO を書いても 0 行で通ります。**
   - `shell.mjs` は書かれて DO を export しますが、Lambda だけを立てる app ではその殻を立てる先がありません。
   - 裁定 (i) の範囲の外なので止めなくてよいですが、この DO はどこでも動きません。0.17.0 で gear の側に DO を宣言する口を作るときに、一緒に決めるのを勧めます。

## P2(直していません)

1. **`InObject` の行が 2 つ以上あると、名指されるのは最初の 1 行だけです。**`items` が `list.try_map` で最初の誤りで止まるためです。musearch には 2 行ありました(`:808〜809`)。M2c の後には無くなる行です。
2. **第 93 条の文言が、在る file を「在らない file」と読ませます。**`./d.json` のように gear に在る JS でない file も止まります。build に写らない file なので fail closed で正しいのですが、文言の括弧書きを読むと「file が無い」と取れます。
3. **`server.gleam:12-13` の doc の書き方が実際より狭いです。**「`"<gear>:<道>"`(gear の Workers の module)を指す行だけ書ける」とありますが、実際には指し先に依らない gear の module も通ります。

## 走らせた検証

- `gleam build --target javascript`:通りました。warning は既にあった他の file の分だけです。
- `node build/parent/run-module.mjs <module>` を 14 本走らせ、どれも 0 failures でした。

| module | 件数 |
|---|---|
| `b4` | 12 |
| `wgy` | 27 |
| `0145` | 9 |
| `0146` | 9 |
| `c2` | 11 |
| `c4b` | 11 |
| `g1` | 22 |
| `g2` | 31 |
| `g3` | 20 |
| `b12a` | 15 |
| `b12b` | 10 |
| `b1b` | 19 |
| `b11a` | 14 |
| `c7` | 7 |

- **golden:**
  - 基点 `b7d91fa` を `git archive` で `build/kashiwagi-b4/base` に出し、自分で build しました。
  - 全 fixture 39 個・1301 件を比べて `same 1301 diff 0` でした。
  - 真壁の `base.json` とも `same 1301 diff 0` です。
- **宣言を足した 12 通り**(`/home/yumemism/yumemism_repo/yumemi-016-b4/build/kashiwagi-b4/vars.mjs`):
  - `same 1191 diff 142` でした。
  - 差は意図した 3 通りの中だけです。
    - `in_object`:exit 4 になる。
    - `unknown_row`:文言から `InObject /` が抜ける。
    - Lambda の app の `do_app`:第 60 条の行が 1 行増える。
  - 次の通りは 0 差でした:`InSchema`・`ReadFrom`・`Column`+`InSchema`・`Derived`、`durable_objects` を宣言なしと Workers だけの app に足したもの、Lambda の app の gear の DO、`typed_read`・`seals`。
- **第 60 条の端から端までの当て**(`/home/yumemism/yumemism_repo/yumemi-016-b4/build/kashiwagi-b4/heaven.mjs`)が 7 通り、**第 93 条の当て**(`/home/yumemism/yumemism_repo/yumemi-016-b4/build/kashiwagi-b4/g93.mjs`)が 14 通りです。結果は上の P0 の節のとおりです。書き出しは gitignore された `build/kashiwagi-b4/` の下だけです。
- root の `gleam test` の全体は回していません(指示どおり)。musearch への当ては未実行です。

レビュー完了です。

P0 無し
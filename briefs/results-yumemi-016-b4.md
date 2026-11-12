# results yumemi-016-b4 ── `InObject` を exit 4 で閉じる、第 60 条(`durable_objects`)、gear の解けない相対の import の止め

便: yumemi-016-b4(branch `impl/016-b4`、基点 `release/0.16.0` の `b7d91fa`)。真壁[IM](claude-opus-5-5)、2026-11-13。

宣言しない app と `InObject` を書かない app の生成物は、基点と 1 字も変わりません(全 fixture 39 個・1301 件、下の「golden」)。

## どこまで ── 充足

| # | 項 | 状態 | どこ |
|---|---|---|---|
| 1a | reader が `InObject` を exit 4 で名指す | 済 | `reader/server.gleam` の `storage_of`。`Unsupported("server", …)` → exit 4(宣言の矛盾)。文言は下 |
| 1b | 構成子は消さない | 済 | `yumemi/server.gleam` の `InObject` は残し、doc を「0.16.0 で閉じた、0.17.0 で消す」に。test で型検査を通ることを縛った |
| 1c | 生成器の `InObject` の分岐を撤去 | 済 | 内部の `model.Storage` から `InObject` を外し、`storage.in_object`・`in_object_named` を消した。使っていた 7 か所(`verb.sql`・`verb.runtime_table`・`sql` の読みと矢印・`runtime` の読みの表・`blobs`・`typed_read`・`seals` の第 76・77 条)と、reader の `InObject` との重ねの検査 4 つ(`InSchema`・`Derived`・`ReadFrom`・器が `durable_objects` に無い)を外した |
| 2 | 第 60 条 | 済 | `targets.gleam` の `object_notes`。`Lambda` を宣言した app の `durable_objects` の行のうち、`gear.reference` が読めない(`"<gear>:<道>"` でない)行を exit 4。宣言しない app・Workers だけの app は見ない |
| 3 | 解けない相対の import を第 93 条で止める | 済 | `gear.package_graph` が辺と一緒に「gear の中を指すのに file に解けない相対の import」を返し、`graph_notes` が 1 つずつ exit 4 |
| 4 | test | 済 | `test/yumemi_016_b4_test.gleam`(12 件)。既存 3 module の `InObject` を使う test を直した(下)。golden は `build/b4-golden-diff.txt` |

## 使った条

- **`InObject`(条番号なし、reader の exit 4)**:文言は
  `[exit 4 宣言の矛盾] server: storage: InObject tag ── InObject は 0.16.0 で閉じた。Entity の正本は Postgres(Durable Object の SQLite は Lambda から読めない)── この行を外し、Entity を Postgres の表に置く(器の行は Postgres へ移してから。構成子は 0.17.0 で消す)`
  設計の「新しい条文」に番号が無いので、条番号は振っていません。reader の止まりなので、この 1 行だけで止まります(ほかの notes は出ない)
- **第 60 条 指し先で動かない宣言(exit 4、`Lambda` を宣言した app だけ)**:
  `server.gleam: [第 60 条 指し先で動かない宣言] durable_objects の DurableObject(class: "TagDo") が app の module "tag_do" を指す ── Lambda を宣言した app は durable_objects を書けない(…)。器の行は Postgres の表に移し、Workers だけで動かす DO は gear の Workers の module に置いて module: "<gear>:<道>" で指す`
  `"<gear>:<道>"` を指す行は止めない(裁定 (i))。gear の Lambda の module を指す形は従来どおり第 92 条、`<gear>` が lock の gear でないのは第 53 条
- **第 93 条 指し先ごとの module の import**:gear の中を指す相対の import(`./`・`../` で始まり、解くと gear の `src/` の中)が、gear の中の file にも Gleam の module の `.mjs` にも当たらないとき。`./w.mjs?v=1`・`./w.mjs#a`・`./w`・`./nothere.mjs`、`import("./w.mjs?fresh")`、`.gleam` の `@external(javascript, "./shared_ffi", …)` が止まる

## 判断したこと(鷹野さんに見てほしい順)

1. **第 93 条の解けない import は、第 93 条の辿りを当てる gear だけで見る。**指し先ごとの module を持ち、指し先が 1 つでない gear(`graph_notes` を回す gear)だけです。指し先が 1 つの gear と指し先ごとの module の無い gear は、範囲が無く越えようがないので、G3 の決め(「辿らない」)のまま見ません(`one_target_module_gear_is_not_traced_test` で縛った)。全部の gear で止めるなら `gear_notes` の条件を外すだけです
2. **gear の build の頭の `gleam.mjs`(`./gleam.mjs`・`../gleam.mjs`)は解けない import にしない。**Gleam の FFI が prelude を引く普通の形で、src には無い file です。止めると FFI を持つ gear が全部落ちます
3. **gear の外を指す相対の道(`../gleam_stdlib/…`)と相対でない指し先は第 93 条に掛けない。**従来どおり第 56 条が見ます
4. **`InObject` の止まりを reader の Error(exit 4)にした。**生成器の notes の 1 行として出す形も取れましたが、内部の model から `InObject` を外して分岐を全部消すには、reader で止めるのが一番小さい。reader の Error なので `InObject` の行があると他の notes は出ません(直して生成し直せば出る)
5. **第 60 条の置き場は `targets.gleam`(第 58・59・61・62 条と同じ `targets.notes`)。**`gear.reference` を使うため `targets` が `gear` を import する(循環は無い)
6. 既存 test の直し(`InObject` を宣言の例に使っていたもの):`yumemi_gen_wgy_test` の `storage_moves_entities_and_renames_columns_test` → `storage_renames_columns_test`(`InObject` の行と「tag の SQL が出ない」の確かめを外した)、同 `storage_text_split_and_unknown_names_test`(器の名指しを外し 3 → 2 行)、`yumemi_0145_storage_test` の `in_schema_stops_test`(5 → 4 行)・`derived_stops_test`(13 → 12 行)、`yumemi_0146_readfrom_test` の `read_from_stops_test`(5 → 4 行)
7. reader の「`… でない項`」の文言から `InObject /` を外した(`InSchema / Derived / ReadFrom / Column / Text / Split / Array でない項`)。fixture に当たる物は無く golden は 0 差

## 生成物の差の一覧

- 宣言しない app・`InObject` を書かない app:**差 0**(golden)
- `InObject` を書いた app:生成せず exit 4(以前は exit 0 で、その Entity の verb・読みの SQL を出さなかった)
- `Lambda` を宣言して `durable_objects` に app の module を書いた app:exit 4(第 60 条)が増える。生成物の file は変わらない
- 指し先ごとの module を 2 つ持つ gear の中に解けない相対の import がある app と `yumemi gear check`:exit 4(第 93 条)が増える

## 走らせた test

`gleam build --target javascript` の後、`node build/parent/run-module.mjs <module>`(`npm ci` 済み)。全部 0 failures。

| module | 件数 |
|---|---|
| `yumemi_016_b4_test`(新) | 12 passed |
| `yumemi_gen_wgy_test` | 27 passed |
| `yumemi_0145_storage_test` | 9 passed |
| `yumemi_0146_readfrom_test` | 9 passed |
| `yumemi_016_c2_test`(targets の条) | 11 passed |
| `yumemi_016_c4b_test` | 11 passed |
| `yumemi_016_g1_test` | 22 passed |
| `yumemi_016_g2_test` | 31 passed |
| `yumemi_016_g3_test` | 20 passed |
| `yumemi_016_b12a_test`(seals) | 15 passed |
| `yumemi_016_b12b_test`(seals) | 10 passed |
| `yumemi_016_b1b_test`(typed_read) | 19 passed |
| `yumemi_016_b11a_test`(blobs) | 14 passed |

出力は `build/b4-test-<module>.txt`。root の `gleam test` の全体は流していません(検収の形どおり)。

## golden

- 全 fixture(`gen/fixtures` の 39 個、1301 件。file の字と notes)を、基点 `b7d91fa` の生成器(`git archive` を scratchpad で build)と今の生成器でそれぞれ生成して突き合わせ、`same 1301 diff 0`(`build/b4-golden-diff.txt`)
- 手順は `build/b4-golden/dump.mjs`・`cmp.mjs`(g3 と同じ中身)。fixture は写しに当てた(committed の fixture は触っていない)

## README に足す文の案(P1 の 0.16.0 の節へ)

この便では README の Storage の節(`InObject` が Durable Object に置く、`InObject` との重ねで止まる、の 4 文)だけを今の形に直しました。CHANGELOG は 0.16.0 の節がまだこの基点に無いので触っていません。0.16.0 の節に足す案:

- **`InObject` is closed.** An Entity's rows live in Postgres only, so both targets read them. `InObject(entity:, object:)` in `server.storage` stops the generator (exit 4, `InObject は 0.16.0 で閉じた。Entity の正本は Postgres`); move the rows to a Postgres table and drop the line. The constructor stays in 0.16.0 so the app's `server.gleam` still type-checks and the generator can name the line; it goes in 0.17.0.
- **`durable_objects` with `Lambda` (rule 60, exit 4).** An app that declares `Lambda` among its `targets` may not list a `DurableObject` whose `module` is the app's own: a Durable Object does not run in the Lambda shell. A `DurableObject` that points at a gear's Workers module (`module: "<gear>:<path>"`) is allowed and is exported by the Workers shell only. A way for a gear to declare its Durable Objects itself comes in 0.17.0, together with the removal of `durable_objects`.
- **Unresolvable relative imports in a gear (rule 93, exit 4).** In a gear with a module per target, a relative import that points inside the gear but does not name one of its files (with `?` or `#`, without an extension, or a file that is not there) stops the generator and `yumemi gear check`: it cannot be traced, so it might reach another target's module. Write the path of the file with its extension (`<path>.mjs` for a Gleam module).

## 確かめていないこと

- musearch の `api/` に当てていない(先行便が `InObject` を消している途中)。`InObject` を消した後の musearch が B4 の生成器で exit 4 を出さないことは、M3 の後に鷹野さんの側で
- `Lambda` を宣言した実アプリの `durable_objects` の有無(musearch は `targets` をまだ宣言していないはず、未確認)
- 第 93 条の解けない import の網は字の走査(`scan_js` の `import`)と `@external` に乗る。走査が拾わない import の形は従来どおり見ない
- root の `gleam test` 全体(デリバリーの時に鷹野さん)
- `## DDL`:無し

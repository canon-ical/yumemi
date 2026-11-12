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

## 取り込み(yumemi-016-b4-merge、release/0.16.0 の `f199489` を B4 に)

`git fetch forgejo` の後 `git-as 真壁 merge forgejo/release/0.16.0`。上の節の「第 93 条」「第 92 条」は B4 の r1 の時の番号で、取り込みの後は第 86 条・第 85 条(P1 の「条の一覧」)。

### 解いた衝突(2 つ)

| file | 両方の便 | 解き方 |
|---|---|---|
| `src/yumemi/gen/gear.gleam`(`graph_notes`) | B4 が関数を作り直した(解けない import の `unresolved_notes` を足し、辿りの止めを `crossing` に分けた)。P1 は同じ所の整数 `93` → `86` と注記の番号替え | B4 の版を取り、P1 の番号替えを全部当てた(`第 92・93 条` → `第 85・86 条`、`第 53・92 条`・`第 53〜57・92・93 条`、整数 `92` → `85` 3 か所、`93` → `86` 3 か所 ── B4 の解けない import の 1 か所を含む)。P1 の注記の直し(`(C4b、第 60 条)`・`★ の警告(第 60 条)` → 「条でない exit 0 の行」)も当てた。B4 の版から変えた行は 17 行 = P1 の変えた 16 行 + B4 が足した整数 1 か所 |
| `README.md`(Storage の頭の段) | B4 は段の中に「`InObject` は 0.16.0 で閉じた」を書いた。P1 は「B4 の後の形」で段を「(closed in 0.16.0, below)」とし、段の下に `InObject` と `durable_objects`(第 60 条)の 2 行を足していた | P1 の段と 2 行を取った(B4 の段を残すと同じ事が 2 度書かれる)。B4 が直した `InSchema`・`Derived`・`ReadFrom` の行(`InObject` との重ねを外した)は自動で B4 の側が入った |

### 合わせた番号と文

- `src/yumemi/gen/targets.gleam:13` の注記「Lambda の module を指す形は第 92 条が止める」→ 第 85 条(B4 が書いた行)
- `test/yumemi_016_b4_test.gleam` の `第 93 条` 6 か所 → `第 86 条`(文言の字を見る test の `string.contains` を含む)
- 第 60 条はそのまま(P1 が空けた席)
- README の Gears の段(第 86 条の行)に、B4 の解けない相対の import の 1 文を足した(P1 の節に無かった)。`InObject` と第 60 条は P1 の README・CHANGELOG の字が B4 の振る舞いと合っていたので触っていない
- `src`・`test` に `第 87〜99 条` は残っていない(`rg '第 ?(8[7-9]|9[0-9]) ?条'`、briefs と build を除く)

### fixture

`gleam run -m yumemi/gen -- gen/fixtures/both_targets gen/fixtures/both_targets`(I1 の fixture、取り込みで入った)を取り込みの生成器で生成し直した:60 file、exit 0、作業木の差分 0(`build/merge/regen-both.txt`)。直した `.gleam` は gear・targets の文言と注記だけで、ほかの fixture の生成物には効かない(B4 の golden は 39 個 0 差)。

### 回した module(`node build/parent/run-module.mjs`、`gleam build` の後)

| module | 結果 |
|---|---|
| `yumemi_016_b4_test` | 12 passed, 0 failures |
| `yumemi_016_g3_test` | 20 passed, 0 failures |
| `yumemi_016_d0_test` | 7 passed, 0 failures |
| `yumemi_016_b5_test` | 6 passed, 0 failures |
| `yumemi_016_b12b_test` | 10 passed, 0 failures |
| `yumemi_016_b14_test` | 6 passed, 0 failures |
| `yumemi_016_b11c_test` | 12 passed, 0 failures |
| `yumemi_016_i1_test` | 2 passed, 0 failures |
| `yumemi_016_g1_test` | 22 passed, 0 failures |
| `yumemi_016_g2_test` | 31 passed, 0 failures |
| `yumemi_0145_storage_test` | 9 passed, 0 failures |
| `yumemi_0146_readfrom_test` | 9 passed, 0 failures |
| `yumemi_gen_wgy_test` | 27 passed, 0 failures |

計 173 passed, 0 failures(出力は `build/merge/<module>.txt`)。条の番号を字で見る test は `rg -l '第 (79|8[0-6]) 条|第 60 条' test` で拾った 7 つ(b11c・b12b・b14・b4・b5・d0・g3)を全部含む。root の `gleam test` の全体は流していない(指示どおり)。

- `## DDL`:無し

# results yumemi-016-b15a ── 空の字を None と読む宣言と、入れ子の record の Args

真壁[IM]、2026-11-12。基点 `88bfaf5`(release/0.16.0 の `257d8d6` + BRIEF)。branch `impl/016-b15a`。証跡は `build/*.txt`(git の外)。版の行・CHANGELOG・README・tag・push は触っていない。ゲート 2(柏木)は私からは起こせない(作業木の外の起動 script に触れない)ので、贄川[ORC]に残す。

## 1〜6 の充足

| # | 中身 | 置き場 | 充足 |
|---|---|---|---|
| 1 | `EmptyIsNone(service:)` の Service の Args で、`Option(_)` に来た `''` は None。宣言の無い Service は今のまま(`''` は `Some('')`)。reader の止め(`pending_notes` の `EmptyIsNone` の行)を外した。`Idempotent`・`Origins` の止めは残した(B15b) | `gen/reader/server.gleam`、`gen/emit/http.gleam`(`emptyIsNone` の表)、`server/http.mjs`(`decodeArgs`) | 済 |
| 2 | 入れ子の record の Args。生成器は欄の型が record のとき語彙を `args` の表に書き、`decodeArg` が JSON の object から組む。中の `Option`・`List`・値型・入れ子の record・別 module の record も読む。読めない欄は `invalid_argument` の `field` に `meta.inner.on` のような道を入れる | `gen/emit/http.gleam`(`custom_type`)、`gen/reader.gleam`(`shape_in` を公開)、`server/http.mjs` | 済 |
| 3 | live の送り | 下「live」 | **POST は足りている。GET の query は足りない ── 直しは 4 の線と衝突するので入れず、patch を下に置いた** |
| 4 | 宣言しないアプリの生成物が変わらない | 下「1 字比べ」 | 済、差 0(`client.mjs` の bundle を除く。下) |
| 5 | test | 下 | 済 |
| 6 | root の `gleam test` | 下 | **575 passed、5 failures(全部 本便の外。下)。本便の 10 件は通っている** |

## decodeArg の語彙に足したもの

- `['record', module, 構成子の名, [[欄, 型の語彙]…]]` ── **BRIEF の `['record', [[欄, 型]…]]` から、`module` と構成子の名を足した。** record を JS で組むには構成子の class が要るので、`enum` と同じく `modules` の表(生成物が `import * as m_<path>`)から `spec.modules[module][構成子]` を引く。欄は型の宣言順に `new 構成子(...欄の値)`
- record と見る型:構成子が 1 つ、欄が 1 つ以上で全部名付き、opaque でなく、型引数が無い custom type(live の `record_type` と同じ線)。構成子が複数の sum と全部 payload 無しの sum(`enum`)は今まで通り
- 自分を欄に持つ record(`Tree(kids: List(Tree))`)は導けない(exit 4、`hook arg_<欄>` を促す今までの文言の形)。組・`Dict` を欄に持つ record も導けない
- 欄の型の注釈は record を書いた module の import で引く(`reader.shape_in`。record を別 module に置いても読める)
- hook `arg_<service>_<欄>` / `arg_<欄>` が在る欄は今まで通り hook が勝つ(record の語彙は出ない)
- GET の query:record(と record を中に持つ `List` / `Option`)の欄は、query の文字列を JSON として読む(`queryRaw`)。読めない綴りは文字列のまま decode に渡り `invalid_argument`。record を持たない型の query の読みは変えていない
- `emptyIsNone`:`intake` に `EmptyIsNone` が在る Service の名の表。`decodeArgs` が Service ごとに `empty` を決め、`decodeArg` の `option` で `''` を None にする。**欄の中の record の `Option` と `List` の要素の `Option` にも掛かる**(「画面の空の欄」は入れ子の中でも空の字で来るため)。宣言した Service が無いときは exit 4(`EmptyIsNone(service: "…")の Service が無い`)
- 失敗の道:record の中で落ちたとき `error.nested` を立て、`decodeArgs` の top の catch が欄の名で上書きしない。top の欄の失敗は今まで通り欄の名(hook の `invalid('x')` も今まで通り欄の名に上書きされる)

## live(3)

- 読み:`gen/emit/front.gleam` の `arg_wire` は、record・組・`Dict`・record の `List` を `JsonWire` にする(0.11.2)。欄は文字列の JSON を持ち、`interactive.mjs` の `wireValue('json')` が `JSON.parse` して object で送る。`Option(record)` の `''` は null。**POST / PUT / DELETE は JSON の本文の object になり、本便の `decodeArg` の `record` がそのまま受ける。** README の 0.11.2 の節(「record の欄は JSON の本文をそのまま送る」)で足りる。`test/yumemi_016_b15a_check.mjs live` で 5 件(欄の JSON → object、空の `Option` は null、`List(record)` は配列、JSON でない字は文字列のまま、POST の本文)
- **足りないところ:GET の送り。**`interactive.mjs` の `call` は GET の Args を query に載せるとき `String(value)` で書くので、object は `[object Object]` になる(record の `List` も)。この欄は back に届かず `invalid_argument` になる
- 直しは書いて確かめた(object と、object を含む配列は `JSON.stringify` で 1 欄に載せる。他の型は不変)。**入れなかった:`interactive.mjs` は生成物の `priv/static/_yumemi/client.mjs` に bundle されるので、入れると宣言しないアプリ全部の `client.mjs` が変わる(article・cms の committed fixture 2 件が実際に落ちた)。** 4 の線を守って戻した。入れるなら鷹野の判断(committed fixture の `client.mjs` を取り直す)。patch:

```diff
--- a/src/yumemi/front/interactive.mjs
+++ b/src/yumemi/front/interactive.mjs
@@ call(spec, args, signal, uploadFile, key = null)  GET の query を組む所
-      if (Array.isArray(value)) for (const item of value) query.append(arg.name, String(item));
-      else query.append(arg.name, String(value));
+      // record(と record の List)は JSON の本文を 1 つの query の欄に載せる
+      if (typeof value === "object" && (!Array.isArray(value) || value.some((item) => item !== null && typeof item === "object"))) query.append(arg.name, JSON.stringify(value));
+      else if (Array.isArray(value)) for (const item of value) query.append(arg.name, String(item));
+      else query.append(arg.name, String(value));
```

  back の側(`queryRaw` が JSON を読む)は本便に入っている。live の GET に record の Args を使う app が出るまでは、READ を POST にするか hook `arg_*` で受ける
- MCP の `inputSchema` は record の欄を今まで通り `{}`(制約なし)のまま。`emit/mcp.gleam` を変えると hook で受けている app の `mcp_tools` が変わるので触らなかった(`shape_schema` に record の枝を足せば object の schema にできる)

## 1 字比べ(4)

- 対象:`gen/fixtures/` の 29 app(top 階層。`gleam run -m yumemi/gen -- <app> <out>`)。基点 = `257d8d6` の `git archive`、後 = この便の変更。exit code・stdout・stderr(path と compile 時間を正規化)・生成物の全 file(756 件)を比べた
- 結果:**exit code は 29 とも同じ(0 が 8、1 が 1、3 が 6、4 が 13、5 が 1)、生成物 756 件は 1 字も違わない。**exit 3 の 6 件は面の `node_modules` に esbuild が無く(scratch の tree)、面の生成までは進まない ── その分の `client.mjs` は scratch では比べられていない。比べは全体の `gleam test` の `regenerated_fixtures_without_a_failure_page_match_test` が補った(article 154 件・cms 136 件の committed fixture と byte 一致。`interactive.mjs` を入れた版ではここが `client.mjs` 1 件ずつ落ちた ── 上の live の理由)
- 入れ子の record の Args を持ち、hook の無い fixture は **無い**(exit code が全部同じなので、今まで止まっていた fixture が通るようにもなっていない)。生成物が変わる fixture は 0 件
- `front_overlay_negative` の下の 14 app は比べていない(Y0 は比べた。本便の変更は `args` の表と `emptyIsNone` だけで、宣言の無い app の出力は出ない)

## test(5・6)

- 新しい test:`test/yumemi_016_b15a_test.gleam` の **10 件**と、子の node の check `test/yumemi_016_b15a_check.mjs`(`empty` 10 件、`record` 16 件、`live` 5 件の ok、NG 0)
  - 生成(Gleam):record が `args` の表に入る(入れ子・`Option`・`List`・`modules` の import)、別 module の record、自分を欄に持つ record は exit 4、`EmptyIsNone` で生成が通り `emptyIsNone` の表が入口へ渡る、宣言の無い app の `http_runtime.mjs` に `emptyIsNone` の語が無い、無い Service は exit 4、`Idempotent`・`Origins` は B15b まで exit 1 のまま
  - 入口の読み(node):`EmptyIsNone` の有無で `''` の読みが分かれる(top の `Option`・record の中・入れ子の record の中・`Option(record)`・GET の query、宣言の無い Service は `Some('')`、宣言の無い app では `Option(record)` に `''` は invalid)。record が組める(`Option` と `List` を中に持つもの、`Option(record)`、`List(record)`)。読めない欄の `field`(`meta.size`・`meta.tags`・`meta.inner.on`・`meta.memo`・`meta`・`many.on`)、record に文字列・配列・null、GET の query の record・`List(record)`・JSON でない綴り・query の中の欄の失敗、top の欄は今まで通り欄の名
- 既存の test の直し:`yumemi_016_d0_test.gleam` の `EmptyIsNone` が止める行を外した(止めの数 20 → 19、`EmptyIsNone` 単独の行は止め無し)
- `gleam test`:**575 passed、5 failures**(`build/b15a-full2.txt`)。前の回は 575 passed、4 failures(`build/b15a-full1.txt`。この回は `interactive.mjs` を入れていた)。**落ちた 5 件は本便の変更と無関係:**
  - `yumemi_block_door_test.generated_shell_serves_fixed_fragments_test`・`yumemi_failure_test.generated_failure_page_serves_test`・`yumemi_live2_test.generated_shell_serves_the_fragment_test`:`Hex API failure … The rate limit for the Hex API has been exceeded`
  - `yumemi_live2_test.live_runtime_in_browsers_test`(jitter の時刻の check)・`yumemi_live_test.live_on_workerd_test`:全体を回す負荷の下の揺れ
  - この 5 件は、`gleam run -m` で単独に呼ぶと**全部通った**(`build/b15a-retry.txt`、exit 0)。全体を 1 回で `no failures` にはできていない。1 回目の全体(`b15a-first.txt`)は `npm ci` の前で 16 件落ちていた(面の esbuild・playwright 無し)
- 一時の scratch(`test/b15a_scratch.gleam`)は消した。`npm ci` で作業木に `node_modules` ができた(`.gitignore` 済み)

## README に足す文の案(`## Services` の Args の節、line 170 の隣と 411 の節)

- 170 行の `Args are typed.` の文の末尾の「A Service whose Args field is a record, a tuple, a `Dict` or a `List` of non-scalars cannot be in `calls`」は、`calls` の話のまま。ここには足さない
- HTTP の節に 1 段落:

> **A record Arg is read from a JSON object (0.16.0).** An Args field whose type is a record (one constructor, every field labelled, no type parameters, declared in the Service's module or any module of the app) is read from a JSON object; its fields are read by the same rules as an Args field — `Option`, `List`, value types, enums and nested records — and a field that cannot be read is `invalid_argument` with `field` set to the path (`"meta.inner.on"`). On a `GET` the field is the JSON text in one query key. A record with a field the decoder cannot derive (a tuple, a `Dict`, a record that contains itself) still needs the hook `arg_<service>_<field>`.

> **`EmptyIsNone` (0.16.0).** `pub const intake: List(server.Intake) = [server.EmptyIsNone(service: "note_create")]` reads an empty string `''` in an `Option(_)` of that Service's Args (also inside a record and a list) as `None`, for a form whose empty field arrives as `''`. A Service without the declaration reads `''` as before (`Some("")`). A name that is not a Service is exit 4.

## 確かめていないこと

- 生成した live module を build して、record の Args を画面から送る一周(browser から back まで)。`arg_wire` の読みと `interactive.mjs` の `wireValue`・`call` の node の check、back の `decodeArg` の node の check をつないで見ただけ
- `front_overlay_negative` の下の 14 app の 1 字比べ。面の `client.mjs`(esbuild が要る fixture)の scratch での比べ(committed fixture との byte 一致の test で補った)
- `EmptyIsNone` を Args に `Option` の無い Service に宣言したときの扱い(何もしない。止めない)
- 全体の `gleam test` を 1 回で `no failures` にすること(Hex の制限と、負荷の下の jitter・workerd の check の揺れで、5 件が毎回別の理由で落ちうる)
- ゲート 2(柏木)

## ゲート 2(柏木 Opus 5.5 xhigh、2026-11-12)

P0 無し。P2 1 件は柏木が直した(`2861e51`、record の中の値型の失敗の `field` に欄の道)。P1 3 件は `briefs/gate2-yumemi-016-b15a.md`。

- P1-2 の裁定(鷹野[PDM]):(a) を採る。live の GET の送りの patch を、空の `List(record)` で `[]` を送る形に直してから入れ、committed fixture の `client.mjs` を取り直す。束ねた framework の JS は版とともに変わる(README の 0.11.15 の先例)。B15b の便で入れる
- P1-1:record と見る型の判定を、live の `record_type` と back で 1 つの関数にまとめる。B15b の便で
- P1-3:`EmptyIsNone` では musearch の `http_hooks.mjs:54`(`Option(List(Int))` の要素の `''`)と `argsBefore` の既定値・削除の書き替えは消えない。追随便 U-B15 の範囲は、その便の BRIEF で決める

# ゲート 2 yumemi-016-f3(柏木 Opus)

 ゲート 2 の判定は **P0 無し** です。F1 の P1-1 は塞がっています。P1 は 2 件、P2 は 1 件で、P2 は僕が直して commit しました(`68cda21`)。

## P0
無し。触ったのは `build/` の下の cache の key だけで、cache を消せば戻ります。生成物と外から見える契約は変わりません。

## P1(直していません。サマリに残してください)
1. **面の lock が kit に追いついていないとき、同じ key の 2 回目の生成が落ちます。**場所は `src/yumemi/gen_ffi.mjs` の `persistDependencyCache`(161 行あたり)です。
   - 1 回目は冷えた cache なので、gleam が版を解き直して通ります。ただ、解き直した manifest は作業用の写しにしか書かれず、預けるのは指紋の入った `build/packages` だけです。
   - 2 回目は温まった cache を戻すので、解き直さずに古い lock のまま build し、`Unknown module` で exit 1 になります。
   - F1 の key でも F1 より前の key でも同じ形で起きる、前からの穴です。F3 で起きる回数は増えていません。ただ「1 回目は通り、2 回目は落ちる」という、紛らわしい見え方になります。
   - 生成器は `api/` から回すので、面の lock は gleam に直されないまま入ってきます。この場面は実際に起こりえます。
   - 後の便での直し方:build の後に作業用の写しの `manifest.toml` が書き換わっていたら(gleam が解き直したら)、cache に預けない。
2. **kit の `[dev-dependencies]` にある path 依存まで辿っています**(`localDependencyTomls` が kit の `gleam.toml` にも `pathDependenciesInToml` をかけているため)。
   - gleam は依存先の dev 依存を解きません。それでも、その dir が無い置き方だと `null` になり、その面では cache がずっと使われません。
   - 間違った build にはならず、遅くなり、Hex への問いが毎回出るだけです。

## P2(直しました、commit `68cda21`)
- results の「確かめていないこと」の 1 点目に、本物の gleam で回した僕の実験の結果を注として足しました。真壁の原文はそのまま残しています。

## とくに見てほしいこと 1〜5 への答え
1. **P1-1 は閉じました。**`build/kashiwagi-f3/fp.mjs` で、生成器と同じ順(key → 書き直し → 戻す → `gleam build` → 預ける)を F1 の key と F3 の key の両方で回しました。依存はすべて local で、proxy は止めてあります。結果は `fp.txt` です。

   | 場面 | F1 の key | F3 の key |
   |---|---|---|
   | 字の同じ面が別の中身の kit を指す(B) | 温まった cache を戻す、`Resolving` 0、exit 1 | 冷えた cache、`Resolving` 1、exit 0 |
   | 同じ置き場で kit を書き換える(D) | 温まった cache、exit 1 | key が替わり、exit 0 |
   | kit の先の gear を書き換える(E) | 温まった cache、exit 1 | key が替わり、exit 0 |

   - gleam は gear の指紋を書きません(書くのは kit と yumemi だけ)。gear まで key に入れている F3 のほうが、gleam 自身より厳しい側です。
2. **集める範囲は足りています。**
   - 頼れるのは lock の `source = "local"` の行です。gleam が書く lock は gear のような間接の依存も、面の dir から見た相対 path で載せています。
   - toml を読む側は `'...'` の文字列と `kit.path =` の書き方を拾いません。ただし lock が拾うか、lock が無ければ gleam がもともと解き直すので、穴にはなりません。
   - git と Hex の package は、manifest の commit と checksum が key に入っているので、集めなくて正しいです。
   - 辿りがぐるりと回っても、dir を一度だけ読むので止まります。
3. **fail closed は合っています。**`null` を受けた `restoreDependencyCache` と `persistDependencyCache` は何もせずに戻ります。足した行で例外を投げうるのは `readFileSync` だけで、それは捕まえています。生成が遅くなるだけで、落ちません。
4. **F1 の効き目は保たれています。**
   - 置き場が違っても中身が同じ C は、温まった cache で `Resolving` 0 でした。
   - `gen/fixtures` の面 4 つ(article と cms の public と admin)は、HEAD の key と F1 の式の key が 4 つとも同じでした(`keys.txt`)。
5. **生成物が変わらないこと:**真壁の `build/f3-golden.txt` では、file が 931 対 931 で差 0、生成の log も 34 対 34 で差 0 でした。`build/f3-gleam-test.txt` の最後の行は `864 passed, no failures` です。どちらも僕は回し直していません。

## 走らせた検証
- `git diff 45bdafb..a23a153` を全部読みました。BRIEF、results、F1 の所見も読みました。
- `node test/yumemi_016_f3_check.mjs` は ok 11・NG 0、exit 0 でした。
- toml を読む関数に 9 つの書き方を食わせました。`'...'` の文字列、`kit.path =`、`[dependencies]` 以外の表の 3 つは拾わず、残りの 6 つは拾いました。
- 実験 `build/kashiwagi-f3/fp.mjs` の結果は上の表のとおりです。F3 の key では B・D・E の 2 回目が 3 つとも exit 1 で、これが P1-1 です。落ちた理由の行は `error: Unknown module … import bolt` でした。
- 実験 `build/kashiwagi-f3/keys.mjs` の結果は `{ same: 4, differ: 0, nul: 0, skip: 0 }` でした。
- root の `gleam test` と Hex の計測は、依頼のとおり回していません。

P0 無し。以上、贄川さんへ返します。
# ゲート 2 yumemi-016-f4(柏木 Opus)

ゲート 2 yumemi-016-f4 の所見です。判定は P0 無しです。依頼が read-only だったので、P2 は直さず、ここに書くだけにしています。commit はしていません。

## P0
無し。触ったのは `build/` の下の cache の出し入れだけです。golden の比べ(`build/f4-golden/compare2.txt`)は 1015 file 対 1015 file で、中身の違いは 0 でした。生成の log 36 個も字が同じです。

## P1(直していません。サマリに残してください)

1. **冷えた build の解き直しが Hex に届かずに落ちると、指紋だけが cache に預けられます。lock が kit に追いついていない面では、以後の生成がずっと落ちます。**場所は `src/yumemi/gen_ffi.mjs:175` の `persistDependencyCache` です。
   - gleam は版を解き直す前に `<名>.config_fingerprint` を書きます。解き直しが落ちると manifest は書き換わらないので、F4 の検査を通って預けられます。
   - 次の生成は指紋を戻すので、gleam は解き直しをしません。古い lock のまま build して `Unknown module` で落ちます。網が戻っても、cache を消すまで続きます。
   - 実験は `build/kashiwagi-f4/poison.mjs`(結果は `poison.txt`)です。1 回目は proxy を止めて回し、Hex に届かず exit 1、それでも預けられました。2 回目と 3 回目は網ありで、温まった cache・`Resolving` 0・`Unknown module` で exit 1。cache を消した 4 回目は exit 0 で、預けませんでした。
   - F3 から同じ形で起きる、前からの穴です。F4 で成功した生成は預けなくなったので、穴は狭まっています。ただ、該当の面は 1 回の生成で冷えた解き直しを 2 回(out decoder と runtime)、毎回走らせます。そのたびに rate limit に当たると、この穴に落ちます。
   - 同じ原因で、逆向きの見え方もあります。kit の version だけを上げた面では、1 回目が `Incompatible locked version` で落ち、2 回目は通ります(`build/kashiwagi-f4/benign.txt`)。F3 でも F4 でも同じでした。
   - 後の便での直し方:`build/packages/packages.toml` が無ければ、gleam が解き直しと download を終えていないので預けない。落ちた回では、この file が無いことを確かめました。
2. **lock が kit に追いついていない面は、毎回冷えます。**BRIEF のとおりの選択です。ただ、面の lock が直されるまで、生成のたびに Hex へ 2 回問います。生成器はそのことを知らせません。後で返すなら、解き直した manifest も packages と一緒に預け、写しに戻す形があります。

## P2(read-only の依頼なので、直していません)

1. results の 1・2 節にある「gleam は解き直しても同じ lock なら同じ字を書く」は、仕組みの書き方がずれています。実際の gleam 1.19.2 は、解いた結果が lock と同じなら manifest を書きません。CRLF の lock も、写しの絶対 path も、byte 単位でそのまま残りました。結論は同じで、むしろ強くなります。
2. results の「前に作られた悪い cache は残る」は範囲を絞れます。v0.15.0 の key には面の path(`path.resolve(sourceFace)`)が入っているので、0.16 の key とは重なりません。残りうるのは、まだ出していない 0.16 の開発版で作った cache だけです。

## とくに見てほしいこと 1〜4 への答え

1. **P1-1 は閉じました。**
   - 字の並びだけが変わって毎回冷える道は、見つかりませんでした(`build/kashiwagi-f4/ws.txt`)。CRLF の lock、末尾の改行が無い lock、yumemi を相対 path で指す面、絶対 path で指す面、symlink の下の置き場の 5 つで試しました。どれも 1 回目は `Resolving` 1 で manifest がそのまま残って預けられ、2 回目は温まった cache で `Resolving` 0 でした。
   - Hex の版も動きません(`hex.txt`)。lock が gleam_stdlib を 0.60.0 に留め、yumemi が `< 2.0.0` まで許す形にしました。冷えた解き直しでも 0.60.0 のままで、預けられ、2 回目は温まっていました。
2. **P1-2 は閉じました。**
   - 辿った先の `[dev-dependencies]` と `[dev-dependencies.<名>]` は読みません。
   - `withDev=true` のときの動きは、元の正規表現と同じであることを読んで確かめました。面の dev 依存は今のまま読んでいます。
3. **Hex への問いは増えていません。**
   - `build/f4-meter/{f3,f4}-asked{,-2}.txt` を diff しました。差は両方の回とも `test/yumemi_016_b1b_check.mjs` の 2 行だけです。
   - 生成器の分(`<gen-temp>/public-out-check`)は、冷えて 7(1+1+1+4)、温まって 5(1+4)で、F3 と同じです。
4. **F1・F3 の効き目は保たれています。**
   - key の計算で変わったのは、kit の dev 依存を入力から外したことだけです。置き場の path は入っていません。
   - ws の実験(symlink を含む)で、2 回目は `Resolving` 0 でした。

## 走らせたもの
- `node build/kashiwagi-f4/ws.mjs`:置き方 5 つとも、1 回目は預けられ、2 回目は `Resolving` 0 で exit 0
- `node build/kashiwagi-f4/hex.mjs`:本物の Hex に問う。版は 0.60.0 → 0.60.0 で、2 回目は温まっていた
- `node build/kashiwagi-f4/benign.mjs`:直す前と F4 を比べた。kit の version を上げる形、kit が依存を外す形とも、両方で同じ結果
- `node build/kashiwagi-f4/poison.mjs`:上の P1-1 の結果
- 直す前の形を比べるため、`a487417` の gen_ffi.mjs に export を足した写しを `build/dev/.../kashiwagi_pre_f4_gen_ffi.mjs` に一時的に置き、比べた後に消しました。`git status` は clean です
- root の `gleam test` と F4・F3 の check は、依頼のとおり回し直していません

P0 無し。以上、贄川さんへ返します。
# ゲート 2 yumemi-016-f1(柏木 Opus)

ゲート 2 の判定は **P0 無し** です。P1 が 3 件、P2 が 4 件で、P2 は僕が直して commit しました(`0818fd2`)。

**gleam の指紋は中身を照らし直していません。**真壁の読み「置き場が違っても指紋は gleam が照らし直す」は、同じ文が results の §2.1 とコードの注記の両方にありましたが、違いました。gleam 1.19.2 は、path 依存の `gleam.toml` が指紋のファイルより新しいときだけ照らし直します。`restoreDependencyCache` の `fs.cpSync` は、戻した指紋に写した時刻を付けます。このため温まった cache では一度も照らさず、manifest のまま build します。

小さな実験(`build/kashiwagi-f1/fp.sh`・`fp2.sh`・`fp3.sh`)で見ました。

- **値は置き場に依らない:**dep の toml の字が同じなら、置き場が違っても指紋は同じ `4554921097748033881` でした。description を 1 行変えると `9210494164845733875` になりました
- **値の食い違いでは解き直さない:**別の値の指紋を写した状態で build しても `manifest_outdated` は出ず、指紋も書き換わりませんでした
- **mtime で門がある:**dep の toml を touch すると解き直しました。dep の toml に Hex の依存を足しても、mtime が古ければ解き直さず exit 0 でした
- **写しで時刻が変わる:**cache の指紋を cpSync すると、mtime が 14:12:16 から 14:27:25 に変わりました

## P0
無し。今回の直しが触るのは `build/` の下の cache と test の写しだけで、消せば戻ります。外から見える契約と生成物は変わりません。

## P1(直さない。サマリに残してください)

1. **cache の key に、yumemi 以外の path 依存の `gleam.toml` が入っていません**(`src/yumemi/gen_ffi.mjs:77`)。上の mtime の門と合わさると、字の同じ面が置き場違いの別の中身の kit を指したとき、版を解き直さずに manifest のまま build します。冷えた cache なら解き直す場面です。
   - 今は起きません。計測の後の cache で yumemi 以外の指紋を持つのは y0 の (b) だけで、その kit は絶対 path(字が一意)です。
   - 同じ種類の穴は前からあります。同じ置き場で kit をその場で書き換えた場合で、F1 はそれを置き場違いの面にも広げました。
   - 後の便での直し方は、path 依存ごとの `gleam.toml` の字を key に足すことです。前からある穴も同じ直しで塞がります。
2. **`primeFingerprint` を入れた 8 つの写しの build は、fixture の manifest を照らさずに信じます。**yumemi の `gleam.toml` の依存を変える便が fixture の manifest を直さないと、8 つが compile で落ちます。前はうち 7 つが版を解き直して通っていました。期待を緩めたのではなく、締めた側です。今の fixture の manifest にある yumemi の requirements(argv・glance・gleam_stdlib・glexer・simplifile・sketch)は、root の `[dependencies]` と一致しています。helper の注記に書き足しました(P2)。
3. **残りの 15 の読みは半分だけ当たっています。**
   - 写しの 10(k1b 5・g2 3・y0 の lock 2)は、requirements の書き換えか lock なので、解き直すのが正しい場面です。
   - 生成器の 5(y0×4・k1a×1)は違います。冷えた cache に指紋が無いからで、manifest は足りうる場面です。生成器の側で指紋を書かせると、manifest が古い面の振る舞いが変わります。BRIEF が生成物を変えることを禁じているので、この便では消せません。
   - helper の返り値を記録するのは K3 だけで、残りの 7 つは捨てています。gleam が書く順を変えると、Hex に問わない効き目が黙って消えます。ただし build の check は残るので、test が黙って通る道にはなりません。

## P2(直しました、commit `0818fd2`)
- `gen_ffi.mjs` の注記で、誤っていた「その指紋は gleam が照らし直す」を正しい振る舞いに書き直しました。
- `test/yumemi_hex_quiet.mjs` の注記に、yumemi の依存を変えた便は fixture の manifest も追いつかせる旨を足しました。
- results の §2.1 の誤りと、§3 の「残りの 15 はどれも正しい場面」に、柏木の注を付けました。真壁の原文は §2.1 では注の中に引いて残し、§3 では書き換えました。

## とくに見てほしいこと 1〜5 への答え
1. **cache の共有の範囲:**cache は `process.cwd()/build/` の下にあり、test は root を cwd にして生成器を回すので、作業木をまたいで共有しません。
   - 競合は無いと見ます。check はすべて `spawnSync` から起こされ、gleeunit は test を順に回すので、2 つの生成が同じ cache を同時に書く道はありません。
   - git の package は manifest の commit が、kit の版は manifest の `version` が key に入るので、取り違えません。
   - local の package は cache に入らず、path から compile されるので、違う package の build は混ざりません。穴は P1-1 だけです。
2. **生成物:**変わらない、で合っています。指紋の値が置き場に依らないことを実験でも確かめました。真壁の全体の回 2 つ(`build/f1/full-1.txt`・`full-2.txt`)は、どちらも `804 passed, no failures` で、字を照らす check も含みます。
3. **helper:**
   - proxy の env は漏れません。`deadEnv` は `process.env` の写しで、元は書き換えていません。本物の build は自分の env で走ります。
   - helper が落ちても test は黙って通りません(P1-3)。
4. **残りの 15:**P1-3 のとおりです。
5. **8 つの check の差:**7 つは import と build の前の 1 行ずつで、check と rate limit のやり直しの loop は前のままです。
   - K3 は check が同じで、`worded-build.txt` の字の形も同じです。
   - 違いは 2 つで、指紋の旗が yumemi だけでなくどの指紋でも立つようになり、指紋が既にあれば `deps download` を飛ばします。写しは毎回 `rmSync` してまっさらなので、実際には毎回回ります。期待は緩んでいません。

## 走らせた検証
- `git diff d54706a..093daf4` を全部読みました。cache の 10 の dir の中身と `packages.toml` も見ました。
- 7 つの写しの `build.txt` は、どれも `Resolving` 0・`Compiled in` 1 でした。K3 の `worded-build.txt` の `Resolving` 1 は helper がわざと落とす分で、先頭の行は `exit 1 指紋 true` でした。
- 直した 2 つの mjs に `node --check` を走らせ、通りました。
- `gleam test` は回していません。依頼のとおりで、僕の直しは注記だけです。

P0 無し。以上、贄川さんへ返します。
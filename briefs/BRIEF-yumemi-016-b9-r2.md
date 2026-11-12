# BRIEF yumemi-016-b9 r2 ── 焼き直しの印と欄を ★ の前の cookie から、★ が焼きを止める口、鍵が無いときに行を書かない

便: yumemi-016-b9 r2(branch `impl/016-b9`、作業木 `~/yumemism_repo/yumemi-016-b9`、基点はこの BRIEF の commit(r1 `6f60467` の上))
起案: 鷹野[PDM]、2026-11-12

**真壁さんへ(Opus、`--p0`)。**止め線は経過 1 時間。commit は `git-as 真壁`。tag・push・publish・`gleam.toml` の version・CHANGELOG・README は触らない。**ゲートは起こさない(この r2 は鷹野が読んで受ける)。**

親ゴール: 申告の焼き直しが、ブラウザの今の印と他の申告を壊さず、入口ごとの例外を ★ が契約の口で書け、焼けないときに行を増やさない。

## 現在地

柏木のゲート 2:`briefs/gate2-yumemi-016-b9.md`(P0 無し、P1 6 件、P2 3 件)。入口の範囲は鷹野の裁定で「FW は全入口で 1 つの規則、入口ごとの例外は ★」。

## どこまで(P1 は鷹野の裁定)

1. **P1-2 印と欄は ★ の前の cookie から**:`consentDeclared` で cookie の読み(`{id, claims, declared}`)をそのまま `s.browserHeld` に残し、焼き(`http.mjs:573` 付近)は印と他の申告の欄をそこから取る。★ が `s.browser` を null にしても、id と claims を落として置き換えても、今の印と欄が保たれる test(柏木の probe の 1 の形)。直す前の形で落ちることを確かめる
2. **P1-3 ★ が焼きを止める口**:任意の ★ hook `consent_bake(s, kinds)` を足し、偽を返せば焼かない(既定は焼く)。hook は `consentDeclared`・★ `judge` の後、焼きの前に呼ぶ。musearch の店の session の除き(`adult_sync.mjs:27`)をこの hook で書けることを test で 1 本。README の案に 1 文
3. **P1-1 の一部 ── 鍵が無いときに行を書かない**:焼きで `signBrowser` を `framework/browser` の `run` より先にし、鍵が取れなければ行を書かずに抜ける。test を 1 行。生成の門と shell が session の読みの `Set-Cookie` を捨てる件の本体は列 F の便(F2)に回すので触らない
4. P2-1:`reader/server.gleam:1264` の注記に Widget を足す
5. P2-2:第 67 条の test に Widget と Component の `calls`・`reloads` の件を足す
6. `node test/yumemi_016_b9_check.mjs <case>` の全 case と gleam の `yumemi_016_b9_test` の module を回し、合否を出力の字で見る。root の `gleam test` は回さなくてよい

## しないこと

P1-1 の本体(門と shell の `Set-Cookie`、列 F)、P1-4〜6(README、P1 の便)、条の番号の振り直し(merge のときに鷹野)。r1 で触った file の外(hook の型の注記に要るなら `http.mjs` の頭の注記まで)。

## 返すもの

`briefs/results-yumemi-016-b9.md` に「r2」の節を足す。commit は r2 の 1 本(この BRIEF の commit の上に積む。r1 と squash しない)。

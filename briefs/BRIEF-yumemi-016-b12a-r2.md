# BRIEF yumemi-016-b12a-r2 ── P0-1 持ち主の鍵を正規の字に揃える

便: yumemi-016-b12a(r2、作業木 `~/yumemism_repo/yumemi-016-b12a`、HEAD `41f657d` の上)
起案: 鷹野[PDM]、2026-11-13

**真壁さんへ(--p0、新しい session)。**止め線は経過 1 時間。commit は `git-as 真壁`。push・publish・version・CHANGELOG・README は触らない。柏木は呼び直さない(検収は鷹野)。

親ゴール: 封じた値を Workers と Lambda のどちらでも同じに開け、開けない行を作らない。
- 障害: 入力の字(大文字の uuid)のまま AAD と DEK の引きに使い、DB が返す小文字の字で開けず、その持ち主の読みが全部 503 になる

## 現在地

- 柏木の所見:`briefs/gate2-yumemi-016-b12a.md` の P0-1(どこ・probe・直し方の案)。r1 の results:`briefs/results-yumemi-016-b12a.md`
- 書きの道:`src/yumemi/server/runtime.mjs:502`、`seal.mjs:119`。読みの decoder は DB の字で AAD を組む

## どこまで

1. AAD と DEK の引き(`framework/seal_<name>_get/put` の穴)に使う owner・row を、DB が返す正規の字に揃える。key の型が `Uuid` なら小文字(生成器が型を知っているので、穴の token に印を足す形でよい)。uuid 以外の key の型で同じ食い違いが起き得るかも見て、起き得るなら同じ手で揃える
2. test:大文字の uuid の入力で書き、小文字の行の字で開ける。今の小文字の暗号文(fixture)がそのまま開く
3. P1 は直さない。results に r2 の節を足す

## 検収の形

test はこの便の module と触った所だけ(`node build/parent/run-module.mjs <module>`)。root の `gleam test` の全体は流さない。秒の閾値に掛けない。生成の `.gleam` を直したら生成し直す。

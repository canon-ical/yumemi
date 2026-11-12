# BRIEF yumemi-016-b11b-r2 ── P0-1 record・alias の欄の Blob を掃除の述語に入れる

便: yumemi-016-b11b(r2、作業木 `~/yumemism_repo/yumemi-016-b11b`、HEAD `9f13eee` の上)
起案: 鷹野[PDM]、2026-11-13

**真壁さんへ(--p0、新しい session)。**止め線は経過 1 時間 30 分。commit は `git-as 真壁`。push・publish・version・CHANGELOG・README は触らない。柏木は呼び直さない(検収は鷹野)。

親ゴール: 掃除が付いた生きた媒体を消さない。
- 障害: Entity の record 型の欄(`Cover(image: Blob, …)`・その `List`・`Option`)や alias の欄に入れた `Blob` に付いた印は立つのに、掃除の述語が見ず、`orphan_hours` の後に置き場から消える

## 現在地

- 柏木の所見:`briefs/gate2-yumemi-016-b11b.md` の P0-1(該当の行・PG 18 で流した再現・直しの方向)。r1 の results:`briefs/results-yumemi-016-b11b.md`
- 述語:`src/yumemi/gen/emit/blobs.gleam:162`(`columns`)・`:193`(`live_sql`)。印は Args の decode が record を辿って立てる(`http.mjs:227`→`:246`)

## どこまで

1. 生成器が Entity の型を辿り、1 つの構成子の record(その `List`・`Option`、入れ子も)と alias の欄の `Blob` を jsonb の道の述語に入れる。`storage` の `SplitColumns` も見る
2. 述語を組めない形(印は立つのに述語が見られない形)は第 78 条で生成を止める。**黙って掃除が消す形を残さない**
3. test:record・`List(record)`・alias の 3 つで、付いた媒体が `blob_detach`・`blob_sweep` で戻らず消えない。外れた媒体は今どおり消える。可能なら柏木と同じく PG で流す(使い捨ての cluster、後で消す)
4. P1 は直さない。results に r2 の節を足す

## 検収の形

test はこの便の module と触った所だけ(`node build/parent/run-module.mjs <module>`)。root の `gleam test` の全体は流さない。秒の閾値に掛けない。生成の `.gleam` を直したら生成し直す。

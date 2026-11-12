# BRIEF yumemi-016-c10 r2 ── 署名の字に呼ぶ先の host を入れる、release/0.16.0 の取り込み、P2

便: yumemi-016-c10 r2(branch `impl/016-c10`、作業木 `~/yumemism_repo/yumemi-016-c10`、基点はこの BRIEF の commit(r1 `c00c629` の上))
起案: 鷹野[PDM]、2026-11-13

**真壁さんへ(Opus、`--p0`)。**止め線は経過 1 時間 30 分。commit は `git-as 真壁`。tag・push・publish・`gleam.toml` の version・CHANGELOG・README は触らない。**ゲートは起こさない(この r2 は鷹野が読んで受ける)。**

親ゴール: 同じ鍵を持つ 2 つの受け(staging と production、鍵を使い回した app)の間で、写した要求を 5 分の内に流し直せない。署名の字を変えて済む publish 前のいまのうちに。

## 現在地

柏木のゲート 2:`briefs/gate2-yumemi-016-c10.md`(P0 無し、P1 3 件、P2 2 件)。release/0.16.0 は B6・F3 が入って先へ進み、`back.gleam` の 5 か所と 2 つの fixture がぶつかる。

## どこまで(鷹野の裁定)

1. **先に release/0.16.0 を取り込む**:`git fetch forgejo` の上で `git merge forgejo/release/0.16.0`(rebase しない)。`back.gleam` は両方の便の行を残し、`lambda_target`・`challenge` ほかの fixture は生成し直す。hunk ごとの解き方を results に 1 行ずつ
2. **P1-1 署名の字に呼ぶ先の host を入れる**:v2 の字(まだ出していないので版の名は v2 のまま)に、呼ぶ側が送る先の URL の host(小文字、既定の port を外す)を足す。受ける側は自分が受けた要求の host(入口の検査が使う host ── Lambda では origin の秘密が合ったときの `x-forwarded-host`、Workers では Host)で確かめる。違えば 401 `mismatch`。test:同じ鍵・同じ nonce の要求を別の host の受けに流すと 401、正しい host は通る。Workers の service binding の RPC は今のまま(署名を使わない)
3. P2-1:`manual_verb.gleam:47-49` の doc comment を元の関数に戻す(`conflict_code` の 2 行を上へ)
4. P2-2:`system.mjs:298` の JSDoc と `test/yumemi_016_c10_check.mjs:9` を「workerd で確かめたのは R2・KV・DO」に
5. `node test/yumemi_016_c10_check.mjs`・`node test/yumemi_016_c9_check.mjs`・`node test/yumemi_016_b6_check.mjs <case>` の全 case と、root の `gleam test` を 1 回。Hex の rate limit で落ちた module は単独で回し直す

## しないこと

P1-2(Secret Store の binding の形、staging で見る)、P1-3(README に書く件)。r1 で触った file と衝突の file の外。

## 返すもの

`briefs/results-yumemi-016-c10.md` に「r2」の節を足す(v2 の字の全文を貼る)。commit は merge commit と r2 の 1 本(要れば生成し直しの 1 本)。

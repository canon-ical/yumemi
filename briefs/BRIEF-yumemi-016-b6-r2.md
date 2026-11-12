# BRIEF yumemi-016-b6 r2 ── ゲート 2 の P1 4 件の裁定と P2、release/0.16.0 の取り込み

便: yumemi-016-b6 r2(branch `impl/016-b6`、作業木 `~/yumemism_repo/yumemi-016-b6`、基点はこの BRIEF の commit(r1 `1e1f4cc` の上))
起案: 鷹野[PDM]、2026-11-13

**真壁さんへ(Opus、`--p0`)。**止め線は経過 1 時間 30 分。commit は `git-as 真壁`。tag・push・publish・`gleam.toml` の version・CHANGELOG・README は触らない。**ゲートは起こさない(この r2 は鷹野が読んで受ける)。**

親ゴール: 回数の天井が、匿名の人に誤った理由を見せず、一時の失敗で人の 1 日を潰さず、知らない鍵で表を伸ばさない。

## 現在地

柏木のゲート 2:`briefs/gate2-yumemi-016-b6.md`(P0 無し、P1 5 件、P2 3 件)。release/0.16.0 は C9・F2 が入って先へ進み、この branch と 8 file がぶつかる(ゲートの「確かめたこと」)。

## どこまで(P1 は鷹野の裁定)

1. **先に release/0.16.0 を取り込む**:`git fetch forgejo` の上で `git merge forgejo/release/0.16.0`(rebase しない)。衝突は両方の便の行を残す形で解き、`lambda_target`・`challenge` ほかの fixture は生成し直す。d0 の test の待ちの行と件数は並びを数え直して合わせる。条の番号は B6 が第 71 条、F2 が第 72 条(重なりは無い)。hunk ごとの解き方を results に 1 行ずつ
2. **P1-1 理由を分ける**:429 `quota_exceeded` の本文に `reason` を足す ── 使い切ったら `"exhausted"`、party も印も無ければ `"unidentified"`。status と code は今のまま
3. **P1-2**:第 71 条で、`browser` が 0 より大きいのに `BrowserCookie` を宣言していない app を止める。fixture `quota` を合わせて直す
4. **P1-3 一時の失敗は戻す**:Service が 5xx(DB・connector の失敗、`unavailable`)で終わった要求は、数えを 1 戻す(`n - 1` の 1 文)。業務の失敗(4xx)は戻さない(落ちる要求を只にしない、の決めはそのまま)。冪等キーの送り直しで二重に数えない test
5. **P1-4 Lambda の `limit` は鍵が引けてから数える**:API key の入口では、鍵が resolve できた要求だけを数える(知らない鍵は数えずに 401)。行の名・窓は今のまま。test を 1 行(知らない鍵を何本流しても行が増えない)
6. P2-1:`counter.mjs:44` の注記を「暦日ごとに 1 つに決まる字(その日の最初の時刻とは限らない)」に
7. P2-2:第 71 条の IANA の名の大文字小文字を正しい綴りだけに締めるか、注記を直す(どちらにしたかを results に)
8. P2-3:`target/lambda.mjs` の 1 分の窓を `counter.mjs` の `minuteStart` に
9. `node test/yumemi_016_b6_check.mjs <case>` の全 case と gleam の `yumemi_016_b6_test`・`yumemi_016_d0_test` の module、root の `gleam test` を 1 回。Hex の rate limit で落ちた module は単独で回し直す

## しないこと

P1-5(cron の無い app の掃除、README に書く件)。r1 で触った file と衝突の file の外。

## 返すもの

`briefs/results-yumemi-016-b6.md` に「r2」の節を足す。commit は merge commit と r2 の 1 本(要れば生成し直しの 1 本)。

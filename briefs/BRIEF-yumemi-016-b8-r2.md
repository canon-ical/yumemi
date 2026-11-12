# BRIEF yumemi-016-b8 r2 ── 試験用の秘密を明示の印がある所だけで認める、action の字を両方の業者に通る形に、順の test

便: yumemi-016-b8 r2(branch `impl/016-b8`、作業木 `~/yumemism_repo/yumemi-016-b8`、基点はこの BRIEF の commit(r1 `7deaa43` の上))
起案: 鷹野[PDM]、2026-11-12

**真壁さんへ(Opus、`--p0`)。**止め線は経過 1 時間。commit は `git-as 真壁`。tag・push・publish・`gleam.toml` の version・CHANGELOG・README は触らない。**ゲートは起こさない(この r2 は鷹野が読んで受ける)。**

親ゴール: 秘密を 1 つ置き間違えても bot 除けが全部通る形にならない。Cloudflare が落ちて reCAPTCHA に切り替えた場面で、宣言した action が通る。

## 現在地

柏木のゲート 2:`briefs/gate2-yumemi-016-b8.md`(P0 無し、P1 4 件、P2 2 件)。

## どこまで(P1 は鷹野の裁定)

1. **P1-1 試験用の秘密は明示の印のある指し先だけ**:業者の公開の試験用の秘密は、vars `YUMEMI_CHALLENGE_TEST` が `1` の指し先でだけ認める(hostname と action の省略もそのときだけ)。印が無いのに試験用の秘密なら 503(理由 `key`)と log の 1 行。印があって試験用の秘密で通したときも `{"yumemi":"challenge.test_key",...}` を 1 行。`targets.json` の env の表に `YUMEMI_CHALLENGE_TEST`(vars、注「本番に置かない」)。test:印なしで試験用の秘密 → 503、印ありで通る・log が出る
2. **P1-2 action は英数字と `_` だけ**:第 68 条の action の字から `-` を外す(Turnstile と reCAPTCHA の両方に通る字、32 字まで)。test の期待を直す
3. **P1-3 順の test**:check に 2 件 ──「同じ `Idempotency-Key` の送り直しは siteverify を呼ばずに記録した応答を返す」「1 本目が 400 なら、新しい token の 2 本目が通る」
4. P2-1:`http.mjs:38-39` の注記を「秘密と `YUMEMI_CHALLENGE_TEST` で見分ける」に直し、reCAPTCHA の試験用の鍵で score を見ないことを書く
5. P2-2:results の README の案に、試験用の秘密と印を本番に置かない警告の 1 文
6. `node test/yumemi_016_b8_check.mjs <case>` の全 case と gleam の `yumemi_016_b8_test` の module を回し、合否を出力の字で見る。root の `gleam test` は回さなくてよい

## しないこと

P1-4(追随便 U-B8 の申し送り)。r1 で触った file の外(env の表に要るなら `gen/targets.gleam` の該当の行まで)。

## 返すもの

`briefs/results-yumemi-016-b8.md` に「r2」の節を足す。commit は r2 の 1 本(この BRIEF の commit の上に積む。r1 と squash しない)。

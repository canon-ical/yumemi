# BRIEF yumemi-016-b2b ── 手書きの verb の `lock` の先頭と `checks`、写しの表に `Key(<Entity>)` と JSON の並び、B2a のゲートの所見

便: yumemi-016-b2b(branch `impl/016-b2b`、作業木 `~/yumemism_repo/yumemi-016-b2b`、基点 `release/0.16.0` の `0afa366`)
起案: 鷹野[PDM]、2026-11-12

**真壁さんへ(Opus)。**止め線は経過 2 時間。commit は `git-as 真壁`。tag・push・publish・`gleam.toml` の version・CHANGELOG・README は触らない。**ゲート 2 は鷹野が起こす。真壁は柏木を起こさない。**

親ゴール: musearch の手書きの書き(`stageManual`)の既定の道と並べ替えの道を、宣言の `ManualVerb` へ移せる。約 90 口が宣言で書け、残りだけが ★ に残る。
- 障害: 行を掴む文(lock)が transaction の途中に積まれ、掴む前に読んだ値で書く
- 障害: 「入れて、種類を確かめる」(`party_mark`)の確かめが別の transaction になる
- 障害: musearch の口の多くが使う `Key(<Entity>)` と JSON の並びが写しの表に無く、宣言で書けない
- 障害: 生成の口の型の名の重なり・生成の SQL を指す `query` が、build か実行時まで落ちない
- 障害: 宣言しないアプリの生成が変わる

## 現在地

- 設計の正典:`~/canonical/tech/_drafts/yumemi-lambda/design.v0.md` の「B2 手書きの verb の口」(「届く範囲の見直し」の行まで)と「便の割り」の B2b の行(先に読む)
- B2a の実装:`gen/emit/manual_verb.gleam`、`reader.gleam` の `key_name_notes`、生成の `runtime.mjs` の `verbs` の表と `stageVerb`。`briefs/results-yumemi-016-b2a.md`(値型の写しの表)
- B2a の柏木の所見:`briefs/gate2-yumemi-016-b2a.md`(P1-1・P1-2・P1-4・P1-5・P2-1 をこの便で)
- 待ちの行:`gen/reader/server.gleam` の `verbs の lock・checks`(`"B2b"`)
- 置き換える先の実物(読むだけ):musearch `~/yumemism_repo/musearch`(branch staging)の `api/src/hooks.mjs` の `stageManual`(417〜803)、Gleam の `verb_manual.gleam`・`party_mark.gleam`

## どこまで

1. `lock: True`:その文を transaction の先頭(他の文より前)に置く。1 つの Service に `lock: True` が 2 つあれば exit 4(既にある条の文言に合わせる)。待ちの行を外す
2. `checks`:名を挙げた query を、同じ transaction の書きの後に積む確かめの文にする(`party_mark` の「入れて、種類を確かめる」)。確かめが 0 行・偽を返したら transaction ごと取り消し、業務の失敗にする(符号を何にするか、どこから取るかを決めて results に)。名の query の SQL が無ければ exit 3
3. P1-1(鷹野の裁定、design の「届く範囲の見直し」):写しの表に `Key(<Entity>)`(Entity の key の型、import は生成の key の型)と JSON の並び(`List(<表の型>)` を runtime の `['ja']` の穴へ)を足す。2 つ以上の Service が呼ぶ口は、1 つの Service に宣言して他の Service から import して呼べることを test で 1 本
4. P1-2:`reader.key_name_notes` の判定を `back.keyed_entities` を pub にして呼ぶ形に寄せ、二重持ちをやめる(`back.gleam` は判定の関数を pub にするだけ。shell の部分は触らない)
5. P1-4:生成の口の header の hash に `server.gleam` の verbs を入れる(reads の `+ server.reads(...)` と同じ形)
6. P1-5:止め漏れを条で止める(exit 4):生成の口の module で unqualified な型の名が重なる形(値型の名が `Verb`・`Context`・`Promise`・`Option`、app の値型 `PartyId`・`Date` と `yumemi.PartyId`・`yumemi.Date` を同じ Service で使う)、第 64 条の key の型の名(`Key`・`Context`・`Promise`)、`query` が生成の SQL(`-- GENERATED`)や `root.sql` を指す形
7. P2-1:第 64 条を `app.server.declared` の app だけに当て、test を 1 本
8. musearch の数え直し:3 を入れた後に、musearch の `verb_manual.gleam` の 143 口のうち宣言で書ける口の数を、柏木と同じ数え方(柏木の scratch の `count.mjs` が残っていれば使う)で出し、results に。設計の「約 90 口」と離れていれば理由を
9. test:`lock` の先頭の順、2 つの `lock` の止め、`checks` の成功と取り消し、3〜7。宣言しない fixture の生成物が基点と 1 字も変わらないこと(golden の比べ)
10. root の `gleam test`。合否は出力の `passed` / `failures` の字で見る。Hex API の失敗(rate limit)で落ちた件は、その module を単独で回し直して通ったことを書く。`live_on_workerd_test` の期限の check は基点でも落ちる(C7 で直す)

## しないこと

- musearch の `stageManual` を消すこと(追随便 U-B2a)
- 列 H の `http.mjs`・`live.mjs`(B9 が並ぶ)。列 S の `back.gleam` の shell・`target/*`・`cron.mjs`・`outbox.mjs`(C5 が並ぶ。`back.gleam` は 4 の pub だけ)
- `server.gleam`・`reader/server.gleam` は B9 も触る。自分の項の所だけを足し、並べ替え・書式の直し・他の項の注記の書き替えをしない。条の番号は第 67 条から(B9 も並んで取るので、results に「merge の順で振り直す」と書けば足りる)

## 失敗例

- 生成の `.gleam` を直したら生成し直す。committed fixture の生成物を手で直さない

## 返すもの

`briefs/results-yumemi-016-b2b.md`(1〜10 の充足、`checks` の失敗の符号の決め、写しの表の全文、8 の数、使った条の番号、生成物の差の一覧、test の数、README に足す文の案、確かめていないこと)。commit は 1〜3 個。

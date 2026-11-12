# ゲート 2 yumemi-016-b9(柏木 Opus)

**判定は P0 無しです。** P1 は 6 件で、どれも贄川さんのサマリに残してください。P2 は 3 件ありますが、依頼が read-only だったので直していません。commit もしていません。

## P0
無し。今回の差分で不可逆なものは見つかりませんでした。cookie の形、`framework/browser` の行、`/api/session` の本文、生成の `consent:` の欄は、どれも既存の `declare` の口と同じ形です。宣言しないアプリでは、`consentDeclared` も `consentBake` も頭の判定で何もせずに抜けます。

## P1(技術的負債。サマリに残してください)

**P1-1 生成の門と shell が焼きの `Set-Cookie` を捨てるので、遷移のたびに行が増える**
- `emit/gate.gleam:549` の `readSession` と `emit/front.gleam:6232` の session の読みは、`env.APP.fetch` で `/api/session` を読み、本文だけを使ってヘッダは捨てます。ブラウザ側の runtime は `/api/session` を直に読みません。
- そのため、手書きの橋渡しを持たないアプリでは、同意を持つログイン済みの人が頁を移るたびに次のことが起きます。
  - cookie に申告が無い限り、焼きが毎回走ります。
  - cookie そのものが無いブラウザでは、毎回新しい印で `framework/browser` に行を書きます。musearch の SQL は id ごとの INSERT なので、1 回の頁の読み込みで最大 2 行増えます。
  - 焼いた cookie はブラウザに届きません。
- musearch は今も api の `syncAdult` が全 host の `/api/session` に掛かっており、www の `worker/entry.mjs` が cookie を通すので収まっています。FW の既定としては収まりません。
- 直し方の候補は 3 つです。門と shell が session の読みの `Set-Cookie` を頁の応答へ通す(列 F)。焼く条件を絞る。`signBrowser` を `run` より先にして、鍵が無いときの行を書かない。

**P1-2 焼きが ★ の後の `s.browser` から印と他の申告を取る**
- `http.mjs:573` は `s.browser?.id` と `claims` を ★ `judge` の後の値から取ります。
- ★ が入口の読みを戻すときに `s.browser` を null にする、あるいは id と claims を落として置き換えると、焼きは新しい印を作ります。今の cookie の印と他の申告の欄(region など)は消え、cookie は上書きされます。
- probe で確かめました。console で ★ が `s.browser=null` にすると `baked id kept: false region kept: false` でした。
- 注記には「★ の前の値を見る」とありますが、焼くかどうかの判定は ★ の前の値、印と欄は ★ の後の値で、揃っていません。`consentDeclared` で cookie そのもの(`{id,claims}`)を残し、そこから焼く形が素直です。鷹野さんの読み(★ が `s.browserHeld` で戻す)を採るなら、少なくとも「★ は id と claims を保つ」を契約に書く必要があります。

**P1-3 ★ は入口ごとに焼きを止められない**
- 焼くかどうかは同意と cookie だけで決まります。鷹野さんの読みを採ると、console と admin の `/api/session` でも、同意を持つ party の cookie に焼きます。
- 主体が店の session でも、party が `adult` を持っていれば焼きます。musearch の `adult_sync.mjs:27` は店の session を外していました(二重の守り)。
- 申告の無い人が読める道にはなりません(party が同意済みのため)。ただし U-B9 で musearch の振る舞いが変わる点で、受けるかは鷹野さんの判断です。★ の手は `s.browserHeld` を書き換えることしか無く、宣言された契約ではありません。

**P1-4 申告の口(`declare:<kind>`)の応答が読みと食い違う**
- `ConsentDeclaration` の kind について、同意を持たないログイン済みの人が申告の口を叩くと、応答は `declared.adult:true` で、cookie と行も焼かれます。
- ところが次の `/api/session` は `false` を返します(probe 2 で確かめました)。ログアウトした後に匿名で読めるのはブラウザの正当な申告なので、閉じる向きには反しません。musearch も今は同じ挙動です。

**P1-5 数える口は「1 つの規則」の外にある**
- `s.pageview` は `consentDeclared` より前に抜けるので、`pageviewOnly` の `Declared` と `ToService` の `requires` は、ログイン済みでも cookie しか読みません。
- 応答は常に 202 なので、読める道は開きません。README に一文が要ります。

**P1-6 焼いた申告は取り消せないことを README に書く**
- 同意を失うと(`consent_version` の版が上がる、取り下げる)、ログイン中は断られますが、ログアウトすると `maxAgeDays`(395 日)のあいだ申告済みとして読めます。
- musearch の `adult_sync` と既存の `declare` の口と同じ重さで、規則どおりです。真壁の README の文案にこの点が書かれていません。

## P2(read-only の指示なので、直さずに書きます)
- `reader/server.gleam:1264` の注記は「Page・Layout・Block・Component」です。Widget も placement から数えているので、results の文と揃えて Widget を書き足すとよいです。
- 第 67 条の test は Block の道しか通していません。Widget と、Component の `calls`・`reloads` の件が無いです(集め方は front と同じなので、漏れの危険は低いです)。
- 依頼文では 1 回目の落ち 4 件を「Hex の rate limit」としていますが、results では「rate limit の行は出ていない、負荷の下の揺れ」です。branch の欠陥ではなく、伝え方の違いです。

## 依頼の 1〜7 への答え
1. **読み:** 依頼のとおりです。順は `consentDeclared`、★ `judge`、許可(`who`)、`needs_declared`、`unmetRequirement` で、★ が後から上書きできます。同意の照合を kind だけにしたのは正しいです。musearch の `app.consent` は party ごとの行で(`session_resolve.sql:42-44`)、`subject` は同意の対象の頁 URL(`consent_give` の `subject: Option(PageUrl)`)です。名義を切り替えた session で別の名義の同意が効くのは、同じ人の同意なので規則どおりで、`Consented(kind)` とも musearch の `accountAdult` とも一致します。
2. **焼き:** 焼くのは `read_session` の口だけです。店の session で ★ が申告を満たしても焼きません(test で確かめてあります)。DB と鍵の失敗では応答は 200 のままで、log は 1 行、値と message は出ません。印と欄の取り方は P1-2、行の増え方は P1-1 です。
3. **入口の範囲:** 全入口に効かせても、申告の無い人が読める道は開きません。新しく通るのは同意を持つ party だけです。新しく閉じるのは、主体の無い session と、店の session の `session_read` で cookie に古い申告がある場合で、★ は `s.browserHeld` と `s.browser` と `s.resolved.consents` を読めるので戻せます。ただし焼きの入口ごとの止め(P1-3)と、印と欄の保ち方(P1-2)は ★ には書けません。
4. **第 67 条:** 集め方は `emit/front.gleam:4519` の `face_service_names` と同じです(`front.services` に Widget と Block の placement が入り、そこに Component の `calls` と `reloads.read` を足す)。Widget も Component の `reloads` も漏れていません。
5. **`reader/cms.gleam`:** `cms.notes` は全アプリで走ります(`gen.gleam:337`)。既存の `consent_note` を使って Conflict(exit 4)を返し、test はその文面まで確かめています。
6. **宣言しないアプリ:** `build/b9-golden.txt` を読みました。`diff -r` は exit 0・0 行、file は 854 対 854、停止コードは全 fixture で基点と一致しています。生成し直しはしていません。
7. **列の取り決めの外:** 差分は自分の項の行だけです。`reader/server.gleam` は待ちの行 `B9` と `consent` の束縛を外し、関数を 1 つ足しただけ。d0 の test は 14 を 13 にしただけ。`http.mjs` は先頭の注記、関数 2 つ、呼ぶ行 2 つだけです。第 67 条は merge の順で振り直します(results に書いてあるとおり)。

## 走らせた検証
- `git diff --stat a92a2ff..6f60467`:10 file、+649 −12。
- `cmp` で、手元の build の `http.mjs` が HEAD と同じことを確かめました。
- `node test/yumemi_016_b9_check.mjs` を read、hook、bake、fail、plain で回しました。ok の数は 11、2、10、4、3 で計 30、NG は 0 です。
- probe(`/tmp/claude-1000/-home-yumemism-yumemism-repo-yumemi-016-b9/b872202b-b800-41c4-9f56-25f7d823a68a/scratchpad/probe.mjs`)を回しました。結果は 2 行です。
  - `1 baked id kept: false region kept: false adult: true`
  - `2 declare says adult: true next session read says adult: false`
- 真壁の test の log を読みました。b9 は 9 passed・0 failures、d0 は 7 passed・0 failures。回し直しの 2 回目は k1a 26/0、failure 6/0 です。`gleam test` 全体は回し直していません(依頼どおり)。

判定:**P0 無し**。以上、贄川さんへ返します。
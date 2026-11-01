# results y-mcp-a ── HTTP の入口を MCP にも写す(宣言・生成・口・鎖・grant の照合)(0.15.0)

真壁、2026-11-01〜02。branch `impl/y-mcp-a`、基点 `forgejo/main` `6367917`(0.14.7)。設計の正は tech `_drafts/gleam-framework/88-mcp-entry.v0.md`。

## 充足

| # | 内容 | 結果 |
|---|---|---|
| 1 | `Credential.SessionMcp`、`entry.mcp(Entry) -> Bool`(`src/yumemi/entry.gleam`)。HTTP の側は Session と同じ。生成器の model に `SessionMcpCredential`(route の表は `Session` の字)。既存の入口の宣言・fixture の宣言は 1 字も変えずに `gleam test` が通る | 済 |
| 2 | 検査 2 の候補を `routesFor(entry)` に切り出し(`http.mjs`)、HTTP の照合と MCP の `tools/list`・`tools/call` が呼ぶ。`tools/list` は入口の subject で通る句を持つ Service だけ、並べない tool も名で呼べて検査 7・9 で弾く | 済 |
| 3 | 導出(`src/yumemi/gen/emit/mcp.gleam`):name・inputSchema(Args、HTTP の decode と同じ語彙)・outputSchema(local の `Out` record のときだけ)・description(`////` の最初の段落、1,000 字)・annotations(method の表、`openWorldHint` は `step.call`)。書きに `_idempotency_key`。`src/gen/mcp-tools.json` と `src/gen/mcp_tools.mjs`。`upload_file`・`current_subject` | 済(下の「設計からずらしたところ」1) |
| 4 | 口 `<prefix>/_yumemi/mcp`(`src/yumemi/server/mcp.mjs` と `http.mjs` の `mcpEndpoint`)。状態なし、POST 1 つに JSON-RPC 1 つ、JSON、GET 405。5 つの method。失敗は `isError` と `structuredContent` に HTTP の body | 済 |
| 5 | 鎖は案 A。口が持つのは 2(名で引く)・3(飛ばす)・5・6 だけで、7・8・9・10 は HTTP と同じ `subject`・`decode`・`judge`・`execute`。8 は頭だけ媒体で割った(`decodeMcp` → 共通の `decodeRaw`)。cookie は読まない。401 + `WWW-Authenticate: Bearer resource_metadata="…/_yumemi/mcp/metadata"`、metadata の口(env `MCP_AUTHORIZATION_SERVER`) | 済 |
| 6 | `framework.grant`(DDL・既定の SQL 3 本)、検査 6 は ★ `framework/grant_resolve` の 1 文 + 機関が行の欄(取り消し・期限・credential_floor・entry)で確かめ直す。入口の名が違えば 401。`issueGrant`・`refreshGrant`・`revokeGrant`(runtime)と `AppSystem` の `grant_issue`・`grant_refresh`・`grant_revoke`。access 1 時間、grant は呼び手が渡す期限(IdP の `policy.session_seconds`)で refresh で延びる | 済 |
| 7 | audit に `entry`・`medium`・`client`(`framework/audit_entry`、全 app に既定を生成。無い bundle は今までの 6 穴)。MCP の読みは `{"yumemi":"mcp.read","grant":..,"tool":..}` を 1 行 | 済 |
| 8 | 一致の test(`test/yumemi_mcp_check.mjs`、`yumemi_mcp_test.gleam` から)。fixture の写しの admin を SessionMcp にして生成、100 呼び出しで HTTP と MCP が一致し、HTTP から作らない表とも一致。違うのは「誰でもない」の 403 / 401 だけ。集合の一致・System 無し。壊して落ちる 3 本 | 済 |
| 9 | README に「`yumemi/entry` ── The MCP endpoint of an entry (0.15.0)」の節(SessionMcp と `////` の最初の 1 文の規約)、framework の SQL の表と Worker env。CHANGELOG 0.15.0。`gleam.toml` 0.15.0、fixture 4 面の lock 0.15.0 | 済(README に Entry・Service の節が無かったので新しい節に置いた) |
| 10 | 全部の test、DDL | 済(下) |

## test

- `gleam test`:**556 passed, no failures**(基点は npm ci の後 553。足したのは `yumemi_mcp_test.gleam` の 3 件)。出力 `build/t3.txt`
- `node test/yumemi_mcp_check.mjs`:**67 行すべて ok**(`build/mcp1.txt`)。内訳:
  - 生成 12:写しで public の宣言は同じ字、★ grant_resolve 無しは exit 4、在れば exit 0、`gen/entry/http.gleam`・`registry.mjs`・admin の `gate.mjs` は SessionMcp でも頭の hash の行を除いて同じ字、MCP の無い app には MCP の file・grant の SQL・`mcpTools` が無い、全 app に audit_entry、annotations・description・inputSchema・outputSchema・mcpEntries の中身
  - 一致 3・集合 4:`parity: 100 calls (6 Services × subject kinds × Args)`、主体は 誰でもない・subject 無しの party・Staff・停止中の Staff・入口の集合の外の kind(muse)、Args は 正しい・Spec に外れる・root の無い鍵・業務の失敗。ok・accepted・invalid_argument・forbidden・suspended・not_found・業務の code に届く。`tools/list` = 生成の route の表の admin の Service 6 本、System の Service は HTTP 404 で tool にも無い
  - 壊して落ちる 3:口の検査 9 を飛ばした `http.mjs`、`routesFor` を MCP だけ `[...registry,...attached]` にした `http.mjs`、共有の検査 9 で誰でも通す `http.mjs`(HTTP も MCP も同じに通るが表で落ちる ── 期待を HTTP から作っていない)
  - 口 22:Bearer 無し・cookie だけ・形の外れ・期限・取り消し・別の入口・credential_floor・grant の期限・知らない token が 401 + resource_metadata、GET 405、metadata、initialize・通知 202・ping・-32601・-32700、知らない tool は `isError` not_found、tools/list に生成の定義、`_idempotency_key`(外れは 400 `idempotency_key`、鍵無しは 503)、content の JSON、読みの log の 1 行、framework の tool 4、audit 3
  - grant 8・AppSystem 4:発行(token の形・1 時間)、行は HMAC の像、回転(古い refresh は 1 回で効かない、古い access は 401)、取り消し、floor の下は発行しない、RPC の入口・kind の照合、MCP の無い app は RPC を断る
- 柏木 ゲート 2(`fdc313e`)で `yumemi_mcp_test.gleam` に 1 件(`mcp_fails_closed_test`、`node test/yumemi_mcp_fail_closed_check.mjs` の 12 行)を足した。gleam test は 556 + 1 = 557 件の想定で、全体は回していない(回したのは足した 1 件と check の 12 行だけ、どちらも ok。4e62149 の実装に当てると 12 行のうち 6 行が NG)
- 実 PG(18、`build/pg` に一時のクラスタ、終わって止めた):DDL 2 本を 2 回ずつ当てて通る(IF NOT EXISTS)、生成の `audit_entry`・`grant_issue`・`grant_refresh`・`grant_revoke` と写しの ★ `grant_resolve` を PREPARE / EXECUTE。発行 → 引ける、回転 → 古い refresh は 0 行・古い access は引けない、floor を上げる → 引けない・回転できない・古い版は発行できない、取り消し → 引けない。`build/pg-check.sql` / `build/pg-check.txt`

## 設計からずらしたところ

1. **runtime が読む定数は `src/gen/mcp_tools.mjs`**(88 の `src/gen/entry/mcp.gleam` でなく)。読むのが JS の `http.mjs` で、`http_runtime.mjs` が import して `mcpTools` を渡すだけで済むため。中身は Service -> tool の定義と、MCP の入口 -> 主体にできる kind(`AppSystem` の照合)
2. **tool の結果に `_meta: {"yumemi/status": <HTTP の status>}`** を足した。`isError` だけでは 200 と 202(受理)が分けられず、一致の test の class が作れないため
3. **tool の集合は「`routesFor(entry)` の Service のうち、path がその入口の prefix の下(より長い prefix の別の入口の下でない)」**。HTTP の route は prefix を見ずに path で照らすので、article の fixture では public の別名(`/api/articles`)と admin の route(`/api/admin/articles`)が同じ Service に 2 本ある。入口に属する route を prefix で選んだ。musearch のように全部の面が同じ prefix なら全部が入り、同じ Service は 1 本にまとまる
4. **`framework/audit_entry` は全 app に生成**(MCP の無い app も)。brief 7 の列は媒体の記録で MCP に限らないため。app の bundle にこの key が無ければ今までの `framework/audit`。**0.15.0 を deploy する前に DDL を当てる要がある**(当てないと全部の書きが列が無くて落ちる)── 下の「DDL」
5. **検査 6 の 1 文 `framework/grant_resolve` は ★**(session の 1 文と同じ射影は app の主体の表に依るので生成できない)。無ければ生成器が exit 4。★ が条件を落としても通さないよう、機関が行の `revoked_at`・`access_expires_at`・`expires_at`・`credential_version` / `credential_floor`・`entry` を確かめ直し、欠けた欄は通さない
6. **面の発見(`src/yumemi/gen/face.gleam`)が `HttpApi` を読むようにした**(credential が `Session` か `SessionMcp` のときだけ)。これまで `Http(` だけを面の入口と数えていたので、admin を `HttpApi(.., SessionMcp)` にすると face.admin が「入口の無いフォルダ」で exit 3 になった。`ApiKey` の入口は今までどおり数えない
7. **既定の `framework/grant_issue`・`_refresh` は `framework.credential_floor(party, version)` を引く**(musearch の ★ の表の形)。表の形が違う app は ★ を置けば勝つ

## DDL

当てる順(どれも staging / production には当てていない。当てるのは鷹野):

1. `db/framework/audit_entry.sql` ── **全 app**、0.15.0 の Worker を deploy する前
2. `db/framework/grant.sql` ── `credential: SessionMcp` の入口を持つ app だけ、その app を deploy する前(`framework.credential_floor` が先に在ること)
3. deploy

変える表・列・制約・索引の要旨:`framework.audit` に列 `entry text`・`medium text`・`client text`(NULL 可、既存の行は NULL)。新しい表 `framework."grant"`(主キー `grant_pkey (id)`、一意 `grant_access_hash_key (access_hash)`・`grant_refresh_hash_key (refresh_hash)`、`CHECK (credential_version >= 0)`、索引 `grant_party (party)`)。`grant` は予約語なので常に `"grant"` と書く。schema の全体像への追随:framework の schema に表が 1 つ、audit に列が 3 つ増える。

`db/framework/audit_entry.sql` の全文:

```sql
-- GENERATED from yumemi framework.audit_entry [sha256:65609a1718db] — 手で編集しない
-- ▲ app の DB に当てるのは DDL の便。audit の段の行に入口・媒体・client の列(0.15.0)。
-- medium は session・api_key・mcp、client は MCP の client の id(ほかは NULL)。queue の consumer の行は 3 列とも NULL。
-- 0.15.0 の Worker を deploy する前に当てる(生成の `framework/audit_entry` がこの列に書く)。
ALTER TABLE framework.audit ADD COLUMN IF NOT EXISTS entry text;
ALTER TABLE framework.audit ADD COLUMN IF NOT EXISTS medium text;
ALTER TABLE framework.audit ADD COLUMN IF NOT EXISTS client text;
```

`db/framework/grant.sql` の全文:

```sql
-- GENERATED from yumemi framework.grant [sha256:6ae1116b8164] — 手で編集しない
-- ▲ app の DB に当てるのは DDL の便。MCP の口の OAuth の grant を 1 行(0.15.0)。
-- token は平文を持たず HMAC の像(`SECRET_HMAC`)。主体(party・subject)は同意の画面で選んだ 1 つで動かない。
-- 効くのは revoked_at が NULL、期限(access・grant)の内、credential_version が credential_floor 以上の行だけ。
CREATE SCHEMA IF NOT EXISTS framework;

CREATE TABLE IF NOT EXISTS framework."grant" (
  id uuid NOT NULL,
  party text NOT NULL,
  entry text NOT NULL,
  subject_kind text NOT NULL,
  subject_id text NOT NULL,
  client text NOT NULL,
  credential_version integer NOT NULL CHECK (credential_version >= 0),
  access_hash text NOT NULL,
  access_expires_at timestamptz NOT NULL,
  refresh_hash text NOT NULL,
  expires_at timestamptz NOT NULL,
  created_at timestamptz NOT NULL,
  used_at timestamptz,
  revoked_at timestamptz,
  CONSTRAINT grant_pkey PRIMARY KEY (id),
  CONSTRAINT grant_access_hash_key UNIQUE (access_hash),
  CONSTRAINT grant_refresh_hash_key UNIQUE (refresh_hash)
);
-- party ごとの一覧・取り消し
CREATE INDEX IF NOT EXISTS grant_party ON framework."grant" (party);
```

## 確かめていないこと

- MCP の SDK の client(claude.ai・Claude Code)で実際に繋いでいない。JSON-RPC の形は手の request で確かめただけ。`outputSchema` を宣言した tool の `isError` の結果を client が schema で弾かないか(TS の SDK は `isError` のとき検証しない、と理解しているが未確認)
- 一致の test の Service の Logic は fixture の宣言(effect・allow の句)を読んだ偽物で、生成の Logic・root の SQL は走らせていない(api の Gleam を compile する fixture が無い)。workerd でも起こしていない
- article の fixture に相・同意・申告の要件が無いので、`Retiring`・同意なし・申告なしの組は一致の test に無い(関数は同じなので構造では同じ)。申告(`Declared`)は browser の cookie で、MCP の口は cookie を読まないので **MCP では申告の要る Service が常に `declaration_missing`** になる ── HTTP との意図した差だが表には書いていない
- `tools/list` に並べない tool(入口の subject で通る句を持たない Service)を名で呼んで forbidden になる組は、article の admin に該当の Service が無いので test に無い
- `upload_file` は `raw_body` の hook と `POST <..>/blobs` の付属の口を持つ app でしか出ない(article の admin には出ない)。test は合成の入口で確かめた
- musearch の側(admin の 58 本、wrangler の route、`/.well-known/oauth-protected-resource` を根に置くか)は触っていない
- fixture の `notes` ほか、article・cms 以外の fixture の `src/gen/sql.mjs` は生成し直していない(byte の比べの test が article・cms だけ)

---

# r2 ── 柏木の P1 のうち、MCP を ON にする前に塞ぐ 4 つと `grant_subjects`(真壁、2026-11-02)

基点 `1536e17`(柏木の P2)。P1-3(DDL の順)・P1-6(tool の集合の 2 か所)は触っていない。musearch も触っていない(`api/src/http_hooks.mjs` の `early` を読んで fixture に写しただけ)。

## 済

1. **P1-1 済(framework の側)**:`mcpCall` が `_idempotency_key` を呼び出しの `Idempotency-Key` header に入れ、本文の無い `Request` に替えてから検査 7〜10 と ★ の hook に渡す。`idempotencyOf` は header だけを読む(`s.mcp.idempotencyKey` の道は消した)。MCP の POST 自体の `Idempotency-Key` は外す。header に置けない値(文字列でない)は空の header ── 書きなら 400 `idempotency_key`(今までと同じ答え)
2. **P1-2 済**:`grantLive` は `suspended`・`subject_party` の列も要り、`suspended` が真偽値でない・`subject_party` が字でない(主体の行が無い NULL を含む)行は 401。`subject_party !== party` は 403 → 口は 401。README の ★ `grant_resolve` の節に要る列を表で全部並べた。`issueGrant` は ★ `framework/grant_subjects` で主体がその party のものかを確かめ、違えば throw(IdP に頼らない)
3. **P1-4 済**:`grant_refresh` が回した refresh の像を `framework.grant_refresh_used` に残し、`refreshGrant` が 0 行のとき `framework/grant_refresh_reuse` で、使い済みの像なら grant を取り消す(log `grant.refresh_reused`)。知らない refresh は何も取り消さない。同じ refresh で並んだ 2 本目も取り消しになる(OAuth 2.1 の通り。柏木の見た「行の lock で 0 行」は、今は取り消しまで進む)
4. **P1-5 済**:MCP の POST は `content-length` が `upload_file` の上限(`maxBlobBytes` の base64 = `ceil(20MiB/3)*4` + 包み 64KiB)を超えれば本文を読む前に 413、無い・偽る本文は読みながら同じ上限で切って 413。読んだ後、`upload_file` の呼び出しでない message が 20MiB(`maxBlobBytes`、HTTP の上げ口の上限)を超えれば 413。JSON の HTTP の本文には framework の上限が無いので、HTTP の本文の上限 = 上げ口の `maxBlobBytes` と読んだ
5. **6(鷹野の追加)済**:`AppSystem.grant_subjects(party, entry) -> [{kind, id, name?}]`。MCP の入口でなければ throw、入口の subject の集合の外の kind は出さない、★ が返しても他の party の行(`party` の列が無い行も)は落とす、`name` は字のときだけ。★ `framework/grant_subjects`(穴:party、行 `{party, kind, id, name?}`)が無ければ生成器は exit 4(`grant_resolve` と別に止まる)。test の fixture の写しに ★ を置いた。生成の `runtime.mjs`・`shell.mjs` が `grantSubjects` を渡す

## test(r2)

| 何 | 結果 | 証拠 |
|---|---|---|
| `gleam test` 全体 | **557 passed, no failures**(1 分 44 秒) | `build/r2-gleam-test.txt` |
| `node test/yumemi_mcp_check.mjs` | **73 行すべて ok**(67 → 73:refresh の「使い済み」1 行を再利用の 2 行に替え、exit 4 の grant_subjects・発行の主体の照合・AppSystem の grant_subjects 2 本・grant_issue の主体を足した) | `build/r2-mcp-check.txt` |
| `node test/yumemi_mcp_fail_closed_check.mjs` | **24 行すべて ok**(12 → 24:列 4、冪等の鍵 4、本文 4) | `build/r2-fail-closed.txt` |
| 直しを外すと落ちる(build の写しを 1 つずつ戻して走らせ、元に戻して `diff -q` で同じを確認) | P1-1 を戻す → 「MCP の鍵も外れる」が NG 1。P1-2 の列を戻す → NG 3。発行の主体の照合と party の絞りを戻す → NG 4。P1-4 を戻す → NG 1。P1-5 を戻す → NG 3(content-length 400、読み切る 200、20MiB 超の書き 200) | このセッションの実行 |
| 生成の grant の SQL・DDL を手元の PostgreSQL 16(scratchpad の使い捨て、止めた)に当てる | DDL は 2 回当てて冪等。発行 → 回転で `grant_refresh_used` に 1 行 → 同じ refresh で 0 行 → 知らない像の reuse は 0 行 → 使い済みの像の reuse で `revoked_at` が入る → 新しい refresh も 0 行 → grant を消すと used の行も消える(CASCADE) | `build/r2-pg-grant.txt` |

fixture の P1-1 の形:`secret_issue`(module に `secret_once: true` の書き)と、musearch の `early` の写し(`secret_once` なら `Idempotency-Key` を外した Request に替える)。普通の書きは HTTP・MCP とも鍵が記録に載る(対照)、`secret_issue` は HTTP の header も MCP の `_idempotency_key` も載らずに書きは走る。

## DDL

- path:`db/framework/grant.sql`(生成、MCP の入口がある app だけ。r1 の `framework."grant"` の DDL に足した。r1 も未適用)
- 足す表:`framework.grant_refresh_used`(`refresh_hash text` PK・`grant_id uuid NOT NULL` → `framework."grant"(id)` ON DELETE CASCADE・`used_at timestamptz NOT NULL`)、索引 `grant_refresh_used_grant (grant_id)`
- 既存の表・列・制約は変えない。`IF NOT EXISTS` で 2 回当てても同じ(PG 16 で確認)
- schema の全体像:framework の grant は `grant` と `grant_refresh_used` の 2 表。SQL の既定は `grant_issue`・`grant_refresh`(used に 1 行足す CTE に変えた)・`grant_refresh_reuse`(新)・`grant_revoke`。★ は `grant_resolve`・`grant_subjects`(新)
- staging・production には当てていない。当てる順は r1 と同じく、0.15.0 の deploy の前(鷹野)

```sql
CREATE TABLE IF NOT EXISTS framework.grant_refresh_used (
  refresh_hash text NOT NULL,
  grant_id uuid NOT NULL,
  used_at timestamptz NOT NULL,
  CONSTRAINT grant_refresh_used_pkey PRIMARY KEY (refresh_hash),
  CONSTRAINT grant_refresh_used_grant_fkey FOREIGN KEY (grant_id) REFERENCES framework."grant" (id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS grant_refresh_used_grant ON framework.grant_refresh_used (grant_id);
```

## 確かめていないこと(r2)

- musearch の ★ `grant_resolve` は `subject_party`・`suspended` を返す形か(musearch を触っていない)。返さなければ r2 の 0.15.0 では全部 401 になる ── m-mcp-1 で ★ を書くときに README の表で照らす
- musearch の ★ `grant_subjects` は未作(m-mcp-1)。muse・fan の `phase IN ('onboarded','retiring')` を session の `subjects` と揃えるのは app の側
- `issueGrant` の主体の照合と発行の INSERT は別の文(同じ transaction でない)。照合の後・発行の前に主体が他の party へ移る間は塞いでいない ── 使うときは `grant_resolve` の `subject_party` の照合が毎回効く
- 本文の上限は workerd では走らせていない(Node の `Request` と `ReadableStream` で確かめた)。Workers の `content-length` の扱いは未確認
- `grant_refresh_used` の古い行の掃除は無い(grant を消せば CASCADE で消える。grant の期限切れの行を消す口は r1 から無い)

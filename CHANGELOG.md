# Changelog

## [1.0.0] - 2027-01-01

`yumemi` 1.0.0 is the runtime and the declaration vocabulary only. The code generator and the identity provider moved to their own packages.

### Breaking changes

- **Package split**: the generator (`yumemi/gen`, `yumemi/kit`, `yumemi/new`) now lives in `yumemi_gen`, and the identity provider (`yumemi/auth`, `yumemi/auth_text`, the `Auth*` declaration types and the `AuthCall` / `AuthTask` ports) in `yumemi_auth`. `yumemi` depends only on `gleam_stdlib` and `sketch`; `glance`, `glexer`, `simplifile` and `argv` are no longer dependencies.
- **Opaque configuration records**: `entry.Entry`; `front.Layout`, `Page`, `Frame` and `Area`; `live.After` and `Reloads`; `markdown.Options`, `Look` and `Part`; `theme.Defaults`; `gate.Gate`, `SignIn`, `Rule`, `Redirect`, `Csp` and `Pageview`; `verbs.Order`; and the declaration records of `yumemi/server` (`Route`, `Alias`, `Attached`, `Cron`, `Hook`, `Connector`, `ManualRead`, `ManualVerb`, `BrowserCookie`, `Declaration`, `Media`, `Variant`, `FaceEntry`, `Wake`, `Quota`, `Challenge`, `System`, `SystemMethod`, `Blobs`, `BlobAccess`, `Edge`, `EdgeCache`, `Seal`) are built with constructor functions and `with_*` builders.
- **Merged constructors**: `front.StyledFrame` is `front.Frame` with `with_style`; `server.ConsentDeclaration` is `server.Declaration` with `with_consent`; `server.Read` is `server.ManualRead` without a hook.
- **`secret.Secret`** is an external type with no constructors.
- **`runtime(spec)`** no longer imports the auth task module: pass `spec.authTask` (`{ stage, flush }`) to use `auth_task:` verbs. Without it, an `auth_task:` verb throws `authTask runtime is not configured`.
- `server.Port` has six constructors; `AuthCall` and `AuthTask` are gone.

### Changed

- All public documentation is in English and links to <https://yumemi.dev/references>.
- `yumemi/front/sketch_css` and `yumemi/internal/*` are internal modules and are hidden from the documentation.
- `yumemi/io.Relation` is `@internal`.

### Added

- `SECURITY.md`.

Releases before 0.14.1 are described in the README sections (each names the version that brought it) and in the git history.

## 0.21.6 (2026-12-23)

### Added

- **`yumemi/auth` gate layout (`server.GateBrand`)**: Add `GateBrand(name, face, logo, css)` to `server.Brand` to render band-less gate pages with a custom CSS file (LF-normalized before CSP `style-src` SHA-256 hashing) and inline logo at the top of `<main>`. Existing `Brand(name, face, logo)` constructors keep working; note that exhaustive pattern matches or record updates on `server.Brand` now see two constructors.
- **`yumemi/auth` viewer sign-in destination & lead**: Show `<p class="auth-host">` and viewer-specific `<title>` / `Texts.viewer_sign_in_lead` on `/auth/sign-in` when returning to `/oauth/viewer?host=<valid>` with a valid configured viewer domain.
- **`yumemi/auth` upstream button icons**: Add attribute-only inline SVG icons (Google / GitHub, no `<style>` or `style=""`) to upstream sign-in and link buttons, and add `gap:10px` to default `.submit button` CSS (updating the default `Brand` `pageCss` / `styleSrc` hash by that single declaration).

## 0.21.5 (2026-12-23)

### Fixed

- **`yumemi/auth` CSP `form-action` for upstream OAuth redirects**: Include `https://accounts.google.com` and `https://github.com` in `form-action` on `sign-in` (for enabled providers) and `link` (for unlinked providers) so Chromium does not block the 303 redirect from `/auth/upstream/{google,github}/start` and `/auth/link/{google,github}/start`.

## 0.21.4 (2026-12-22)

### Changed

- **Repository cleanup**: Remove internal working notes (`briefs/`) from the tree and rename test fixtures, sample apps and development scripts to neutral sample names. No change to the public API, the generated output or runtime behavior.

## 0.21.3 (2026-12-20)

### Fixed

- **`yumemi/auth` legacy empty-AAD `auth.email` decryption fallback**: `decryptEmail` accepts legacy empty-AAD `auth.email` ciphertexts only when `HMAC(EMAIL_HMAC, plaintext)` matches the stored `email_hmac` in constant time, and all `auth.email` read queries/callers pass `lower(e.email_hmac)` as `expectedEmailHmac`. `encryptEmail` continues to seal with `AAD = "email"`.

## 0.21.2 (2026-12-20)

### Fixed

- **`yumemi/auth` `AuthSystem.mail()` reads `config.mail.fromEnv`**: Read `config.mail.fromEnv` emitted by the generator (with fallback to `config.mail.from` for legacy callers/tests) instead of `undefined` `config.mail.from`.

## 0.21.1 (2026-12-20)

### Fixed

- **`yumemi/auth` cron sweep resilience**: Run expired-row database cleanup before `ShortTokens` key rotation in `sweepAuth` and isolate key-rotation errors so database cleanup is never skipped when key rotation fails.
- **`yumemi/auth` signing-key cache across per-request database wrappers**: Key `liveKeyCache` by normalized database identity, IdP host, and KEK binding name so `guardedDatabase` wrappers hit the 60-second cache per request without cross-tenant or cross-database cache pollution.
- **`yumemi/auth` deterministic email selection in `IdentityClient`**: Order verified email candidates by `ord, ts DESC, provider ASC` in `auth/access_code_consume`.
- **`yumemi/auth` return target allowlist for `/auth/link`**: Allow `https://<idpHost>/auth/link` in `resolveReturnTarget` on both `OwnHost` and `SharedHost` IdPs.
- **`yumemi/auth` `credential_version` CAS on `auth/browser_issue`**: Require `auth.party.credential_version` match and `disabled_at IS NULL` when inserting `auth.browser`, rejecting stale mid-flight sign-ins with `401 invalid_credentials`.
- **`yumemi/auth` constant-time Argon2id verification on Workers**: Derive raw bytes with `outputType: 'binary'` in `createWorkersPasswordHasher` and compare digests via `timingSafeEqualBytes` instead of `argon2Verify` string `===`.
- **Dev dependency isolation**: Pin `hash-wasm@4.12.0` in `devDependencies` and remove cross-repository `node_modules` lookups from tests.

## 0.21.0 (2026-12-20)

Built-in authentication and standalone IdP generation arrive via `pub const auth: server.Auth` in `src/server.gleam`, covering password and upstream OAuth (Google/GitHub), Firebase SMS checks, an OAuth 2.1 MCP authorization server, ES256 signing key rotation with JWKS, RFC 8693 Token Exchange, `AuthTask.ProofRevoke`, Viewer Tokens, and an isolated `IdentityClient`. **An app without `server.auth` gets the same generated files as 0.20.0, byte for byte** (apart from the version line). See "Built-in Authentication & IdP (0.21.0)" in the README.

### Added

- **Authentication declarations and static checks (Articles 92–104).** `src/yumemi/gen/emit/auth_notes.gleam` validates methods, explicit `same_email`, `OwnHost`/`SharedHost` and `HostOnly`/`CookieDomain`, mail/human/phone gates, MCP `clients` separation, brand SVG safety, `short_tokens`, schema/env isolation, `AuthCall`/`AuthTask` boundaries, and `pub const auth` placement.
- **Standalone IdP generation (`db/auth/{auth,oauth,short_tokens}.sql`, `src/gen/auth/*`).** Password auth (Argon2id/PBKDF2), email verification/reset, Google/GitHub upstream OAuth with `Separate`/`Merge` and link/unlink, Firebase SMS checks with `day_budget` row locks and 60-second replay sealing, App/IdP schema isolation guards, and `yumemi-system-v2` signed HTTP + Workers RPC (`AuthSystem` / `AppSystem`).
- **OAuth 2.1 MCP authorization server (`src/yumemi/auth/oauth.mjs`).** RFC 8414 metadata, public-only DCR with sliding-window IP limits, CIMD with strict SSRF checks and 1-hour cache, Static clients (loopback, fixed URIs, `FromEnv`, optional confidential secret), PKCE `S256`, atomic code consumption, reuse/cross-client forced revocation linked with `auth.proof`, and shape-filtered `/oauth/revoke`.
- **ES256 signing keys and JWKS (`src/yumemi/auth/keys.mjs`, `src/yumemi/gen/emit/auth_sql_tokens.gleam`).** WebCrypto P-256 key generation sealed with AES-GCM (`AAD = kid`) under `short_tokens.kek`, automatic `current` + `next` initialization, 30-day promotion / 15-minute `previous` retirement / `next` refill under cron `takeLease`, raw 64-byte IEEE P1363 JWT signing, and public-only `GET /.well-known/jwks.json` (`Cache-Control: public, max-age=300` + CORS).
- **RFC 8693 Token Exchange and `AuthTask.ProofRevoke` (`src/yumemi/auth/exchange.mjs`, `src/yumemi/server/auth_client.mjs`).** Strict `medium`-bound subject token extraction (never reading `__Host-auth`), `sub`/`aud` re-verification on the App side, `AudiencePattern` enforcement, `auth.proof` / `auth.browser.app_session_hash` ledger checks, declared `names` claims, `auth.mint` logging, and idempotent `proof_revoke`. System hook refusals (4xx/503) throw structured errors for consistent RPC and HTTP normalization.
- **Viewer Token (`src/yumemi/auth/viewer.mjs`).** Non-CORS `GET /oauth/viewer` and `POST /oauth/viewer/token` with single-label `plausibleViewerHost` validation, 60-second one-time `auth.viewer_code` (burned on verifier mismatch), and ES256 JWT issuance omitting `client_id` and `act`.
- **Isolated `IdentityClient` (`src/yumemi/auth/identity_client.mjs`).** Strictly isolated in one file (never reverse-imported by `oauth.mjs`, `exchange.mjs`, `viewer.mjs`, `upstream.mjs`, or `password_flow.mjs`). Non-CORS `GET <path>` and `POST <path>/token`, closed when env vars are empty, constant-time SHA-256 secret verification, 60-second one-time `auth.access_code`, and verified-email-only disclosure.
- **README / version.** Updated `README.md` with the Auth section, `COOKIE_DOMAIN` omission note for `HostOnly`, Articles 92–104, and `>= 0.21.0 and < 0.22.0` setup requirement.

### Fixed

- **Lambda cron scheduling for `auth_task` retry (`src/yumemi/gen/emit/lambda.gleam`).** Apps declaring `server.auth` now always receive the `* * * * *` `auth_task` retry schedule when no `* * * * *` schedule is already present, even when other daily/custom crons are declared.

## 0.20.0 (2026-12-20)

An app can reach an ordinary Postgres (Supabase, RDS, Cloud SQL, a Postgres of your own) over the wire protocol instead of Neon's HTTP endpoint, with one declaration: `pub const database: server.Database = server.Postgres(env: "HYPERDRIVE")`. On Workers it goes through Hyperdrive; on Lambda the same declaration reads a connection string from the env and keeps its connection within the execution environment. **An app without the declaration gets the same generated files as 0.19.0, byte for byte, and its database connector (`driver.mjs`) behaves as in 0.19.0.** See "The database: plain Postgres, Hyperdrive and Lambda (0.20.0)" in the README.

### Added

- **`yumemi/server.Database`** (`NeonHttp`, `Postgres(env)`) and the const `database` in `src/server.gleam`. `NeonHttp` is the same as not declaring it.
- **`yumemi/server/postgres.mjs`**: `postgres(name)` returns `database(env, observe)` with the same `query(text, params, key)` and `transaction(operations)` as `driver.mjs`, over `pg` (8.16.3 or later). The connection comes from `env[name]`: a Hyperdrive binding's `connectionString` or a connection string. One connection per statement (per transaction), closed when done; nothing is carried across requests. `postgresDatabase(source, options)` takes another way of holding connections.
- **Failures on the Postgres connector are told apart on its side.** A database error is thrown as it is (`code`, `constraint`); a refused, cut or timed-out connection, a failure while connecting, and the SQLSTATEs a server sends when it drops the connection (`57P01`, `57P02`, `57P03`, `57P05`, `25P03`, `53300`, class `08` except `08P01`), and `28P01`, `28000`, `3D000` and `58000` at any time (Hyperdrive answers them to the first statement, after the Worker has connected; `58000` when it cannot reach the database), are a 503 with `connector: "postgres"`. `08P01` after connecting (a statement sent a hole its SQL does not use) is a database error and is not retried. Reads are cut after `DATABASE_READ_TIMEOUT_MS` by closing the connection and retried once on a new connection; writes and transactions are not retried; a failed transaction's connection is dropped, so nothing of it stays.
- **A guard against Hyperdrive's read cache**, for a configuration where it was left on (the README says to turn it off): when the env holds a Hyperdrive binding, every statement that starts with `SELECT`, `WITH`, `VALUES` or `TABLE` goes out with an unused common table expression that calls `random()` (`with _yumemi_fresh as (select random()) select …`; in a `WITH` statement it is the first entry), so Hyperdrive does not answer a read right after a write with an old value. Postgres does not run it, and rows, columns and types do not change. Writes, `BEGIN` and `COMMIT` go out unchanged, and a plain connection string and Lambda get no guard. A volatile function's name in a comment does not stop the cache, as was found on a real Hyperdrive.
- **Postgres on Lambda.** `Postgres(env)` works with `Lambda` in `targets` (`[Lambda]` and `[Workers, Lambda]` alike, one declaration). The generated `shell.lambda.mjs` builds `database` with `postgresPool(env)` from `postgres.mjs`, which reads the connection string from the Lambda env (`x.env`) and keeps one connection per execution environment across invocations (one per concurrent invocation where `AWS_LAMBDA_MAX_CONCURRENCY` is set). Before a write or a transaction runs on a connection carried from an earlier invocation, the connector sends `SELECT 1` and, if no answer comes within 2 seconds or it fails, drops that connection and opens a new one, so a write is never the first thing sent on a connection that went stale while the environment was frozen or idle. A connection the server or a pooler closes while idle is dropped when that is noticed; reads are not checked first and retry once on a new connection. Failed, timed-out and cut connections are dropped (and the idle ones with them after a failure outside the database). An idle connection does not keep the Node event loop alive. The connector uses only unnamed statements and no session state, so it works under a transaction-mode pooler (Supabase's Supavisor on port 6543).
- **`targets.json` of an app that declares `Postgres(env)`** lists the declared name (a string in the Lambda env, with the note that the password sits there in the clear) and no longer lists `DATABASE_URL` (unless it is the declared name) or `DLEAM_SQL_ENDPOINT`, which only the Neon connector reads.
- **Article 91** (exit 4): the env name of `Postgres(env)` must be `[A-Z][A-Z0-9_]*`, must not be a name the framework reads or reserves (`SECRET_HMAC`, `OUTBOX`, `ASSETS` and the others, names starting with `YUMEMI_`, `AWS_` or `LAMBDA_`; `DATABASE_URL` is allowed), must not be a name Lambda defines when the app declares `Lambda` (`PATH`, `TZ`, …), and must not be a name another declaration of the app reads or makes (`<ENTRY>_HOST`, a blob store, a KEK, an entry's or a `SystemCall`'s names, …).
- README: "The database: plain Postgres, Hyperdrive and Lambda (0.20.0)" (Workers with Hyperdrive, `pg` and `nodejs_compat`, turning the cache off, `--origin-connection-limit` below the database's `max_connections`, placing the Worker near the database; Lambda: the transaction-mode pooler, TLS, one connection per execution environment, reads waiting for it within `DATABASE_READ_TIMEOUT_MS`, the secrets still read from Secrets Manager), "A Service per due row" (`wakes`): the read must use `$1`, and `pg` in "Imports outside the package" and the Worker env. The home's requirement in the one-time setup is `>= 0.20.0 and < 0.21.0`.

### Changed

- `read_retry.readWithRetry` takes an optional `transient` (how to tell a failure outside the database). Without it, it is the 5-character SQLSTATE test of 0.19.0, so `driver.mjs` behaves as before.
- A `reject` stage's failure without a `connector` is labelled with the database handle's connector (`postgres` on the Postgres connector), still `neon` with `driver.mjs`.

## 0.19.0 (2026-12-13)

A face that does not write `src/failure.gleam` shows yumemi's standard failure page instead of plain text when a page fails. **A face with `src/failure.gleam`, and every request that does not want a page, gets the same answer as 0.18.0, byte for byte.** See "The standard failure page (0.19.0)" in the README. **`yumemi new <name>` starts an app** with one page, and the README gains "Getting started".

### Added

- **The standard failure page** (`yumemi/front/standard_failure.mjs`, `standardFailurePage(status)`). On a face without `src/failure.gleam`, a request that wants a page (`GET` / `HEAD` without `x-yumemi-block`, with `sec-fetch-dest: document`, `text/html` in `accept`, or `x-yumemi-navigate`) and fails — at the gate (the session read's 503 / 404 / 403, `Admitted`, `Deny`) or after it (the root read's 403 / 404 / other 4xx / 5xx, a path no Page matches, an exception) — gets one dark English page with the yumemi logo, the status code and its reason, and one sentence by kind, with the original status. The page loads nothing from outside: inline CSS, inline SVG, the system font, no script, and `content-security-policy: default-src 'none'; style-src 'unsafe-inline'` (a route's own `Csp` replaces it after the gate). It shows no path, no env var name, no `Deny` body and no link.
- **`failure(request, env, status)` on every face.** The generated `src/gen/shell.mjs` of a face without `src/failure.gleam` exports it too: the standard page for a page request, the plain text otherwise.

- **`yumemi new <name>`** creates an app in `<name>/` under the current directory, as `gleam new` does: an entry `www` and its face with one page that says "Hello, world!", one test, and a Wrangler config (14 files; no backend, no database). It runs `git init -q -b main` after every file is written, unless the directory is already inside a git work tree, and the app's yumemi requirement is one minor of the version `~/.yumemi` locks. A name follows the kit rule (a lower-case letter, then lower-case letters, digits and `_`); `yumemi`, `gleam` and `gleam_*` are refused. An existing directory is exit 1, a wrong argument count exit 2. The command's words are English. After it: `cd <name> && gleam run -m yumemi/gen -- . .`, `cd www && gleam test`, `npm install && npx wrangler dev`.
- **`yumemi/new/template`**: `files(name, requirement)` returns the files of a new app as `#(path, content)`, `next_steps(name)` the commands after it, and `package_name(name)` checks a name. It has no side effect and imports only `gleam_stdlib`; the getting-started page and the demo call it, so the text a new app starts from lives in one place.
- README: "Getting started", the generator's exit codes, "How an app fits together" (entries, face folders, page paths, how a service's name gives its route and writes, the parts of a service module, the backend Worker and the `APP` binding) and "The database: what you create" (the `framework` schema's floor DDL). The home's requirement in the one-time setup is `>= 0.19.0 and < 0.20.0`.

### Changed

- **A face without `src/failure.gleam`**: its generated `src/gen/shell.mjs` and `src/gen/gate.mjs` change (the shell imports the standard page and passes its plain failures through it; the gate exports `plain`, `isPlain`, `wantsPage` and takes `serve(dispatch, failure)`). Their first lines' hashes do not change. Apart from comment lines (above) and a page loader's unused `_it` (under Fixed), no other generated file changes: the route table, the gate's tables, the fragment answer, `client.mjs` (the standard page is server-side only), `style.css` and the back (a Lambda app's `targets.json`, `build.mjs` and `shell.lambda.mjs` aside, below) are the same as 0.18.0.
- **Exceptions become a 500 on every face.** `renderPage`, `renderBlock` and the reads' decoders now run inside a `try` on faces without a failure page too: the exception is logged (`yumemi shell: render error`) and the answer is a 500 — the standard page for a page request, the plain text `unavailable` otherwise — instead of the Worker's exception page (Cloudflare's 1101).
- **The generator's words are English.** Every stop and warning is one English line, `[exit <N> <class>] <where>: <why> (article <N>) — <how to fix>`; the exit codes do not change, the class names do (below). An article is written `(article N)` only, without its Japanese title, and two articles are two of them (`(article 46) (article 48)`). The exit line is `Exit code: N`, the count line `Wrote N files -> <dir>`, and the usage `Usage: gleam run -m yumemi/gen -- <app dir> <out dir>`. The comments the generator writes into generated files are English too: the first line ends `— do not edit`, the first line of each `db/framework/*.sql` is `-- Apply this to the app's database before you deploy this version; yumemi does not run it.`, and the body comments follow. So every generated file with comments differs from 0.18.0 in its comment lines (the SQL comments inside the strings of `sql.mjs` too), and the `[sha256:…]` on the first line of `db/framework/*.sql` changes (it is taken from the whole DDL text; the statements themselves are the same, `IF NOT EXISTS`). A Lambda app's `targets.json` (its descriptions are English), `build.mjs` and `shell.lambda.mjs` change with them, since they carry hashes of generated files (the input hash, and in the shell's statics table the hash of `style.css`). `client.mjs` has no comments and does not change. **What breaks:** anything that matches the generator's Japanese words — a test that checks the first line of `src/gen/**` for `— 手で編集しない`, a script that greps `_diagnostics.txt` for a Japanese class name or `第 N 条`, or `停止コード` / `書いた` in the output.

  | Exit | Class in 0.18 | Class in 0.19 |
  |---|---|---|
  | 0 | 警告 | `warning` |
  | 1 | 生成器の不足 | `cannot write yet` |
  | 1 | 値の出所 | `no value source` |
  | 2 | 構文が読めない | `cannot parse` |
  | 3 | 宣言の不足 | `missing declaration` |
  | 4 | 宣言の矛盾 | `contradiction` |
  | 5 | 語彙の不足 | `no word` |
  | 6 | 不可逆な差分 | `information lost` |

- **Unchanged:** a path no Page matches still skips the gate on a face without a failure page; redirects stay redirects; a request that does not want a page gets 0.18's plain text (`forbidden`, `not found`, `unavailable`, `root read failed`, a `Deny`'s body) with 0.18's status.

### Fixed

- **A Layout `Area` with `style: []` no longer breaks the face's build.** The generated `src/gen/load/<page>.gleam` called `plain_area` without defining it when the Layout's `page` Area (or another Layout Area, or the `page` Area of a Page with an explicit grid) had no style, and `gleam build` stopped on the unknown name. The definition is now written whenever it is called; faces that built before generate the same files.
- **The generator takes a face inside the app first.** When the app's directory holds a face (`gleam.toml` and `src/layout.gleam`), the generator no longer looks for faces in the parent directory, so an app made beside another project's `www/` writes its own face's files and leaves the neighbour alone. An app with no face inside finds its faces as before (beside it and inside it).
- **Two wakes whose Service names end in the same word no longer break the Worker's build.** With `server.wakes` naming `worktree_expire` and `session_expire` (the same query), both jobs were named `expireDue` and `src/gen/cron_runtime.mjs` declared it twice: the generator ended with exit 0 and Wrangler's build stopped on `The symbol "expireDue" has already been declared`. Jobs whose short names collide are now named after the whole Service name and the query (`worktreeExpireDue`, `sessionExpireDue`), in `cron_runtime.mjs` and both shells; an app without such a collision generates the same files. If two jobs would still get the same name, the generator stops with exit 4. Adding a wake whose short name collides renames the job that was already there too (an app with only `worktree_expire` has `expireDue`, which becomes `worktreeExpireDue` once `session_expire` is added): the export of `cron_runtime.mjs` that an app's test may import, and, on an app that declares `server.targets`, the `job` that goes into the seed and into the `cron.failed` log.
- **An Entity named `tag`, `page`, `text` or the like no longer breaks the Worker's build.** `src/gen/codec.mjs` exported the Entity's module as `tag` next to its own `tag`, so Wrangler's build stopped on `Multiple exports with the same name "tag"` and Node could not load the file. A module whose name is one `codec.mjs` already uses, or a word JavaScript reserves (`package`, `class`, …), is now imported and exported as `module_<name>` (`module_tag`), and `src/gen/runtime.mjs` reads `c.module_tag`; other apps generate the same files.
- **A cron hook named like its job, or a job named like a part of the shell, no longer breaks the Worker's build.** With `Hooked(service: "metrics_rollup", hook: "rollup_metrics")` the job and the hook were both `rollupMetrics` in `src/gen/cron_runtime.mjs`, and a job named like a name the shells import (`Hooked(service: "idempotency_purge", …)` gives `purgeIdempotency`) was declared twice in both shells. The hook is now imported as `hook_rollupMetrics`, and the shells import such a job as `job_purgeIdempotency`; the jobs' names do not change, and apps without such a collision generate the same files. A job named `byName`, which `cron_runtime.mjs` already imports, stops the generator with exit 4.
- **A new app builds without Gleam warnings.** Right after `yumemi new`, the generated `src/gen/query.gleam` imported `Key` with no Entity to use it, `src/gen/verb.gleam` imported `Context` and `Promise` and defined `stage` with no verb to use them, and the page loader's `block_hello_view(it: …)` did not read `it`. Now `query.gleam` imports `Key` only when the app has an Entity, the `verb.gleam` of an app without verbs holds one type (`NoVerbsYet`) instead, and a loader whose Block reads no data writes `_it`. Other apps' generated files differ only in those lines.

### Upgrading from 0.18

- **A face that should keep plain text, or needs its own words or another language**, writes `src/failure.gleam` (0.14.3, see "The failure page" in the README). Apart from comment lines and a page loader's unused `_it` (under Fixed), its generated files are the same as 0.18.0. The standard page is English only.
- **A face's own entry that rewrites HTML responses** (adds `<link>`s, fonts or meta to every `text/html`) now meets the standard page on failures too. Look at the status (or at `content-type` together with the status) before adding external resources, or the page loads them and its `content-security-policy` blocks them.
- **Tests that expect plain text from a page request** (an `accept: text/html` or `sec-fetch-dest: document` request to a missing path) now get the standard page with the same status. Requests without those headers get the same text as before.

## 0.18.0 (2026-12-02)

The removals announced in 0.16.0 are done, and a gear declares its Durable Objects in its own `gleam.toml`. **An app that declares no `InObject` and no `durable_objects` generates the same files as 0.17.1, byte for byte.** See "Gears" in the README.

### Removed

- **`server.InObject`** (the `Storage` constructor). 0.16.0 and 0.17.x stopped the generator on it (exit 4); the stop is gone with the constructor.
- **`server.DurableObject` and `pub const durable_objects`.** An app no longer declares Durable Objects in `src/server.gleam`, and the shell no longer exports an app's own ★ Durable Object.
- **Article 60** (a `Lambda` app's `durable_objects`). Its number stays unused; the articles are not renumbered.
- An app that still writes `InObject`, `DurableObject` or `durable_objects` no longer compiles: `gleam run -m yumemi/gen` stops on Gleam's type error before the generator runs, so the generator does not name the line.

### Added

- **A gear's Durable Objects in its `gleam.toml`.** `[yumemi.targets.workers]` takes `durable_objects = [{ class = "…", adapter = "…", methods = ["…"] }]`. `adapter` is a class the table's Workers `module` exports; the Workers shell of every app that uses the gear on Workers writes `import { <adapter> } from '../../<gear>/<module>.mjs';` and `export const <class>=durableObject(<adapter>,[<methods>]);` — the same text 0.17 wrote for a `DurableObject(module: "<gear>:<module>")`. The Lambda shell and the other generated files do not name it, and an app that declares only `Lambda` gets none.
- **Article 55 grows** (exit 4, `yumemi gear check` too): `durable_objects` outside `[yumemi.targets.workers]` (in the Lambda table, in `[yumemi]`, or as `[[…]]` tables), an entry with other keys than `class`, `adapter`, `methods` or without one of them, a `class` or `adapter` that is not a JS identifier or does not start with a capital letter (`[A-Z][A-Za-z0-9_$]*`, so it never meets a name the shell uses itself, such as `database` or `run`), empty, repeated or non-identifier `methods` or `constructor` among them, a `class` repeated in the gear or also used as an `adapter`, and an adapter the Workers module does not export by name (`export class`, `export const`, `export { … }`; `export *` is not followed — a text check, like article 56). The `[yumemi.targets.<target>]` tables are now read with the same TOML reader as `[yumemi]`, so inline tables and multi-line arrays are read.
- **Article 85 grows** (exit 4): a `class` repeated across the app's gears, an adapter name coming from two modules, a `class` equal to another gear's `adapter`, and a `class` or `adapter` named `YumemiLive`, `AppSystem` or the class of a `systems` entry. The old check of an app's `durable_objects` class against `YumemiLive` moved here; article 69's reserved names now take the gears' classes.

### Upgrading from 0.17

- **A gear's Durable Object** (`DurableObject(module: "<gear>:<path>")`): move the line to the gear's `gleam.toml` — `[yumemi.targets.workers]` with `module = "<path>"` and `durable_objects = [{ class, adapter, methods }]` — and delete it from `server.gleam` (with `DurableObject` in the import). Keep the class name, so the Wrangler binding and registration stay as they are. The generated `shell.mjs` loses nothing for it; only its first line's hash changes, because `server.gleam` changed.
- **An app's own Durable Object** (`module: "<path>"` in the app's `src/`): the framework no longer exports it. Export it from the app's ★ Workers entry (the module wrangler's `main` names), either wrapped with `durableObject(Adapter, ["method", …])` from `yumemi/server/worker.mjs` or as your own class extending `DurableObject`. Or move it into a gear as above. Removing a class that holds data is a Wrangler change (a `deleted_classes` migration, or `"state": "deleted"` in `exports`) that you deploy together with the code.
- **`InObject`** has stopped the generator since 0.16.0; an app that generates with 0.17 has none.
- **Bindings and Wrangler stay the app's.** The generator writes no Wrangler config; the binding name a gear's code reads is the gear's to document.

## 0.17.1 (2026-12-02)

What reaches the browser carries no comments. The generated `priv/static/_yumemi/client.mjs` loses the `// public/build/dev/javascript/…` path marks esbuild put before each bundled module, the comments of the sources (yumemi's runtime and your escapes), and the first line `// GENERATED from … [sha256:…]`.

- **`client.mjs` is bundled with `--minify-whitespace --legal-comments=none`.** Names are not minified (no `--minify-identifiers`), so the runtime, `Function.prototype.name` and the export names the escapes use behave as in 0.17.0. A `@license` comment in an escape is dropped too.
- **The bytes of a generated `client.mjs` change** (the fixtures' shrink by about a fifth), and so does its ETag. Nothing else is read from the first line: the generator overwrites `client.mjs` on every run and no check looks at its header.
- **Every other generated file is the same as 0.17.0, byte for byte.** The server-side `src/gen/*.mjs` keep their `// GENERATED` line and their comments (they are bundled into the Worker and never reach the browser), and so do `src/gen/*.gleam`, the SQL and `priv/static/_yumemi/style.css`.
- **The HTML has no comments to remove.** The renderer has no comment node, text and attribute values are escaped, and an escape's `<!--` is neutralised; the only inline script is the `<script type="module" src="/_yumemi/client.mjs">` tag. The inline `<style>` and `style.css` carry no CSS comments in a page; the `/* GENERATED … */` line of `style.css` stays.

## 0.17.0 (2026-12-02)

Services and Entities may live with their domain: `src/article.gleam` (the Entity) beside `src/article/publish.gleam` (a Service), the shape Gleam's own guides use. `src/service/**` and `src/entity/**` keep working exactly as before. See "Where Services and Entities live (0.17.0)" in the README.

- **The generator tells a Service and an Entity by what they contain**, outside `src/service/` and `src/entity/`: a module whose `pub const service` is typed `Service(…)` is a Service; a module whose `pub fn key` or `pub fn path_key` takes the module's own type first is an Entity. Inside `src/service/` and `src/entity/` the path decides, as in 0.16.0.
- **Names.** A Service at `src/article/publish.gleam` is named `article_publish` (the path with `/` as `_`), so its routes, MCP tool, `gen/root/article_publish` and registry key are the ones `src/service/article_publish.gleam` had. An Entity outside `src/entity/` sits directly under `src/` and its path is its name (`src/article.gleam` is `article`).
- **The generated code imports the real path** (`import article`, `'../article/publish.mjs'`). `server.gleam`'s `Read` / `ManualRead` `imports` may name either path (`"article"` or the old `"entity/article"`).
- **An app that keeps `src/service/` and `src/entity/` gets the same generated files as 0.16.0, byte for byte**, as long as no module outside them carries a mark or trips one of the stops below. A module elsewhere that does is read the new way on upgrading: `src/cache.gleam` with `pub type Cache` and `pub fn key(it: Cache)` becomes the Entity `cache`, and a nested one stops (article 88). `model.App` has a new field `moved` (the generator's own type).
- **A warning (exit 0)** names a module outside `src/service/` and `src/entity/` that has `pub const effect` but no `pub const service: Service(…)` annotation (none, or a type alias): it is read as an ordinary module, not a Service. In an app that keeps `src/service/` and `src/entity/`, the warning is the only change it brings, a line in `_diagnostics.txt`.
- **Stops and warnings name a moved module by its real path** (`article/publish: …`, `src/article.gleam`), on stdout/stderr and in `_diagnostics.txt`. Nothing changes for an app without moved modules.
- **`InObject` and `durable_objects` stay one more version.** Announced for removal in 0.17.0, they are removed in 0.18.0; 0.17.0 stops on them exactly as 0.16.0 does.
- **New stops (exit 4):** article 87 (one module has both marks, or a reserved path such as `types` or `pages/…` has one), article 88 (an Entity nested outside `src/entity/`), article 89 (two paths give one Service name or one Entity name, when one of them is outside `src/service/` / `src/entity/`), article 90 (a module with `collection`, `manual_verbs` or `handwritten_verbs` that is neither a Service nor an Entity, nested below `src/`).

## 0.16.0 (unreleased)

The same generated app runs on Cloudflare Workers, on AWS Lambda, or on both at once. Faces can use kits and apps can use gears — your own Gleam packages, checked like your own code — and `src/server.gleam` gains declarations for work that used to be ★ hooks. See "Targets", "Kits", "Gears" and "`yumemi/server` ── the 0.16.0 declarations" in the README.

### Upgrading from 0.15.0

These change an app that upgrades without declaring anything new. The first ones stop the generator or change answers; each has the step to take.

- **`InObject` stops the generator (exit 4).** An Entity's record of truth is Postgres. *Upgrade:* move the Entity's rows to a table and remove the `InObject` line before upgrading. The constructor is removed in 0.18.0.
- **The browser key must be at least 32 characters.** With a shorter (or missing) `key_binding`, a request that signs a browser mark or a declaration answers 503 and logs `browser.key_missing` (`absent` / `short`), and existing cookies are not read. *Upgrade:* put a key of 32 characters or more in place before deploying. Changing the key invalidates every existing browser cookie (marks and declarations), so plan the change. The key may now also be a plain secret.
- **Every package in a face's lock is checked (articles 46–52).** A package in a face's `manifest.toml` that is not yumemi's side, a kit or one of `gleam_stdlib`, `gleam_json`, `gleam_time`, or whose source cannot be read, stops the generator with exit 4. *Upgrade:* drop other packages from the face, or move what the face needs into a kit.
- **A `RAISE` business failure reads the status table.** A PostgreSQL `P0001` that reaches the entry (not taken by `db_error`) was always 422; it now goes through `failures`, then the ★ `failure_status` hook, then 422. *Upgrade:* if the app has a `failure_status` hook, check the codes your SQL raises — their status can change (a `not_found` raised in SQL can become 404).
- **Queue and cron business failures are not retried.** An outbox delivery that ends in the Logic's `Fail`, `step.reject` or a `P0001` is marked done and logged as `outbox.failed`, instead of going back to the queue and the hourly sweep; a cron `EachDue` row that fails that way is logged as `cron.failed` and the other rows still run. Database and connector failures are retried as before. *Upgrade:* if you relied on redelivery for a business failure, create the row again instead.
- **The pageview `ToService` Service has no route.** The receiver is its only caller: a direct call is 404 and it is not an MCP tool. Naming it in `routes` or `aliases` stops the generator (article 66), and so does a face that reads or calls it (article 67). *Upgrade:* remove those lines, and the `route_skip` hook that took the route out.
- **A `SECRET_HMAC` shorter than 32 characters** still works, but each isolate logs one warning line with the name and the length (never the value). Rotate to a longer key when you can re-issue the API keys, grants and claim codes it signs.
- **The pageview receiver drops** an event whose `path` contains `?` or `#`, and a `referrer_path` with them. The generated sender always sends a pathname; only a hand-written sender is affected.
- **Ids do not move on a queue retry.** An outbox delivery derives its seed from the outbox row's id instead of drawing one per attempt, so a redelivered message gets the same `new_<entity>()` ids.
- **Generated output.** Every app with `src/server.gleam` gets `src/gen/names.mjs`, imported by `src/gen/registry.mjs` (the runtime no longer relies on class names, so any bundler setting works). An app with `server.cron` gets three changed lines in `src/gen/shell.mjs` even without `targets` (the cron jobs get the Workers `Target`, so `x.after` is awaited on the cron path). Everything else an app without new declarations generates is unchanged.

### Targets

- **`pub const targets: List(server.Target)`** (`Workers`, `Lambda(faces:)`). Without it the app is `[Workers]`. A declared app gets `src/gen/build.mjs` (`{yumemi, input, targets}`) and `GET <prefix>/_yumemi/health` on each entry; articles 58, 59, 61 and 62 check the declaration, the cron expressions, the `_yumemi/` paths and the env names.
- **The target contract.** Each request carries a `Target` (`after`, `secret`, `vars`, `outbox`, `limit`, `signal`, `app`, `assets`); hooks and connectors get `x.after`, `x.secret` and `x.vars`. `x.env` and `x.state.execution.waitUntil` stay for 0.16.0.
- **Lambda.** With `Lambda` the generator writes `src/gen/shell.lambda.mjs` (one handler for the Function URL, SQS, EventBridge Scheduler and the live WebSocket) and `src/gen/targets.json` for your deploy script. The handler sits behind CloudFront (`YUMEMI_ORIGIN_SECRET`, `x-forwarded-host`), reads secrets from Secrets Manager, delivers the outbox through SQS, counts API key rate limits in Postgres (`framework.counter`), signals live readers through API Gateway (`framework.live_socket`, `YUMEMI_LIVE_ENDPOINT`) and serves the faces from the same function. `yumemi/server/aws/` signs the AWS calls with SigV4 on WebCrypto, without an SDK.
- **cron once on both targets.** With `Lambda` both targets wake and `framework.cron_lease` lets one of them run each scheduled time (at most once). `at` is the scheduled time, and cron jobs derive their ids from the expression and the time.
- **New DDL, generated, not applied:** `db/framework/cron_lease.sql` and `live_socket.sql` (with `Lambda`), `system_nonce.sql` (with `systems` or `Lambda`), `counter.sql` (with `quotas` or `Lambda`), `blob.sql` (with `blobs`), `seal_<name>.sql` (with `seals`). Apply them before deploying.

### Kits and gears

- **Kits.** A Gleam package with `[yumemi] kit = true`, added to a face by path or your own git, never Hex, checked like ★ (articles 46–52). `gleam run -m yumemi/gen -- --kit <dir>` checks a kit and writes its escapes module.
- **Gears.** A Gleam package with `[yumemi] gear = true` for the back: functions and types only, the target contract only, no app names, and one module per target when it needs Workers parts (articles 53–57, 85, 86).
- **The `yumemi` command** (`yumemi/kit`): `new`, `check`, `publish`, `add`, `update`, `remove` and `list` for kits and gears in your own place (`~/.yumemi`). `add <url>` builds the package with its own locked yumemi to check it, so its code runs before you read it.
- **Dependencies by git or path.** The generator no longer stops with `EACCES` on a face with a git dependency, builds a face with a relative or absolute path dependency from its temporary copy, and rebuilds when a path dependency's `gleam.toml` changes.

### Declarations

- **`Read`** in `server.reads`: the generator maps rows to an Entity, an app record, a value type or a tuple from the `returns` type (article 68). NULL in a non-`Option` field is 503 with `read.columns`, never a silent default.
- **`verbs`** (`ManualVerb`): typed mouths for hand-written SQL statements in the Service's transaction, with `lock`, `checks`, `Key(<Entity>)` and `List(…)` arguments (articles 63, 64).
- **`key.new_<entity>()`**: more than one new id in a request, from the request's series.
- **`wakes`** (`Wake`): call a Service once per due row, every minute (articles 79, 80).
- **`Windowed`** in `server.cron`: period bounds for a job's Args from the scheduled time (articles 81, 82).
- **`quotas`** (`Quota`): calls per person per calendar day, 429 `quota_exceeded` (article 71).
- **`before`** (`Before`): ★ steps before dispatch on both shells (articles 74, 75).
- **`challenge`** and the requirement **`Challenged(action)`**: a human check with Turnstile or reCAPTCHA v3, picked per target (article 70).
- **`systems`** (`System`) and the connector port **`SystemCall`**: reads offered to and called from other apps, as a Workers entrypoint or a signed HTTP door with its own key per door, a nonce and `framework.system_nonce` (article 69). `AppSystem` also answers the signed HTTP door with `YUMEMI_APP_SYSTEM_KEY`.
- **`ConsentDeclaration`** in `browser.declarations`: a signed-in browser's declaration follows the account's consent, is written onto the browser cookie, and reaches the browser through the face gate's `Set-Cookie`.
- **`blobs`** (`Blobs`, `BlobAccess`): the media store (R2 or S3), authorization by row, recorded uploads, orphan and reclaim sweeps, multipart uploads and presigned URLs (articles 73, 78).
- **`edge`** (`Edge`, `EdgeCache`): image variants and the edge cache with purge (article 83).
- **`seals`** (`Seal`, `PerOwner`), cron **`Rekey`** and **`secret.lookup`**: a DEK per owner row, KEK rotation and lookup values (articles 76, 77, 84).
- **`failures`** (`Status`, `ServiceStatus`, `Constraint`): business failure statuses and constraint codes (article 65).
- **`intake`** (`EmptyIsNone`, `Idempotent`, `Origins`): `''` as `None`, no idempotency record for a Service, and the origins an entry accepts.
- **Record Args** are read from a JSON object (and from one query key on `GET`).
- **Faces:** `attr.sandbox`, `css.Hide` (with a live module's `succeeded`), and `yumemi.upload(file)` for escapes.

### Removed in 0.18.0

- The `InObject` constructor of `server.Storage` (0.16.0 and 0.17.0 stop the generator when it is used).
- `durable_objects` and the `DurableObject` constructor as an app declaration. In 0.16.0 and 0.17.0 an app that declares `Lambda` and `durable_objects` stops with exit 4 (article 60), except a `DurableObject(module: "<gear>:<path>")` that points at a gear's Workers module; a Workers-only app keeps its Durable Objects. Use Durable Objects from a gear's Workers module.

## 0.15.0 (unreleased)

An HTTP entry can also be an MCP endpoint. **Apply `db/framework/audit_entry.sql` before deploying**: every app's writes now write the audit rows with three more columns.

- **`SessionMcp`.** `Credential` gains `SessionMcp`, and `entry.mcp(Entry) -> Bool`. Its HTTP side is `Session`; the same host gets `<prefix>/_yumemi/mcp`, where every Service the entry routes is a tool. Entries that do not use it are unchanged and need no edit. See "`yumemi/entry` ── The MCP endpoint of an entry" in the README.
- **One chain.** `http.mjs` splits the route candidates into `routesFor(entry)`, used by HTTP routing and by the MCP `tools/list` / `tools/call` (a route the app's `route_skip` hook drops is not a tool either). The MCP endpoint does checks 2, 3, 5 and 6 itself (by tool name; no Origin; Bearer only, no cookie; the grant) and calls the same check 7–10 functions. Failures are the HTTP bodies in `isError` / `structuredContent`; "nobody" is 401 with `resource_metadata` (HTTP: 403).
- **Grants.** `framework.grant` (DDL `db/framework/grant.sql`, generated with a `SessionMcp` entry): token digests, party, entry, subject, client, credential version, expiries, created / used / revoked. Check 6 is the app's ★ `framework/grant_resolve` (the generator stops with exit 4 without it); the runtime fails closed on revoked, expired, below-floor and other-entry grants, and on a row that lacks one of the columns it checks. `AppSystem` gains `grant_issue`, `grant_refresh` and `grant_revoke` for the IdP; the authorization server itself comes later. Every column the runtime checks is required (`suspended` and `subject_party` too: a row without them, or with NULL in them, is 401). A second ★, `framework/grant_subjects` (exit 4 without it), lists a party's subjects; `AppSystem.grant_subjects(party, entry)` answers those in the entry's subject set for the consent screen, and `grant_issue` refuses a subject the party does not have. A spent refresh token presented again revokes the grant (`framework.grant_refresh_used`, `framework/grant_refresh_reuse`).
- **Derived tools.** `src/gen/mcp-tools.json` and `src/gen/mcp_tools.mjs`: name, input schema from `Args` (plus `_idempotency_key` on writes), output schema from a local `Out` record, description from the first `////` paragraph (1,000 characters), annotations from the HTTP method and Connector calls. `upload_file` and `current_subject` map the blob upload and the session read. `_idempotency_key` is put in the call's `Idempotency-Key` header before checks 7–10 and the app's hooks, so a hook that takes the header off takes the MCP key off too.
- **Body limit.** The MCP `POST` is refused with 413 before it is parsed when it is larger than the `upload_file` limit (by `content-length`, or while it is read) or, for any other message, than 20 MiB.
- **Audit.** `framework/audit_entry` (generated for every app) writes `entry`, `medium` (`session`, `api_key`, `mcp`) and `client`. An app's bundle without that key keeps the 6-hole `framework/audit`. MCP reads log one line with the grant id and the tool name.
- **Generated output.** Every app with `src/server.gleam` gets `db/framework/audit_entry.sql` and the `framework/audit_entry` statement in `src/gen/sql.mjs`; nothing else changes for an app without a `SessionMcp` entry.

## 0.14.7 (2026-10-18)

Fixes the client navigation sending a GET twice when the link's target answers with a redirect.

- **A redirect is followed once.** The navigation fetch used `redirect: "manual"`, so a 302 became an opaque response and the page was then loaded again from the *same* URL, which ran a side-effecting GET twice. The fetch is now `redirect: "follow"` with `mode: "same-origin"`; a redirected response is not swapped in but its final URL is opened as a page load (`location.replace`), so the URL and the CSP header are the final page's. The original `#` is kept; `fetch` does not see a `#` in `Location`, so a redirect whose `Location` has one lands without it.
- **The final page is requested twice instead.** On a same-origin redirect the server now sees the original URL and each URL on the way once, and the final URL twice: by the fetch (with `x-yumemi-navigate: 1`) and by the page load. In 0.14.6 the original URL was requested twice and the final URL once.
- **Other origins.** `mode: "same-origin"` makes the fetch fail before a request leaves for another origin; the failure falls back to loading the original URL, as before.
- Responses that do not redirect (200, failure pages, a CSP that differs, not HTML) and network failures or aborts behave as in 0.14.6.

## 0.14.6 (2026-10-17)

Adds a `server.Storage` declaration, **`ReadFrom`**: an Entity's generated reads read another relation (a view) than its table, while the verbs and the foreign keys keep the table. An app that declares no `ReadFrom` generates what 0.14.5 generated, byte for byte.

- **`ReadFrom(entity:, relation:)`.** `relation` is a name in the Entity's schema (`app`, or its `InSchema` schema). The generated reads name `<schema>.<relation>` wherever they named the table: `FROM`, `JOIN`, the relation reads (`to_<property>`), the `has` `EXISTS`, the `allow` clauses' nested `EXISTS` and the `with` children. The verbs (create, update, put, delete, `RETURNING`, the statements that lock rows) still write and lock the table.
- **With `Derived`.** On an Entity with `ReadFrom`, the read-side stops of 0.14.5 are lifted: a generated read may hand the Entity's whole rows (`t.*`, `to_jsonb`, a `with` child, a relation read) and name a `Derived` Property (`where`, `order`, `group`, `Pick`, keyset, the `allow` owner's `party`, a `with` child's `order`), since the relation carries those columns. The write side is unchanged: `Derived` Properties stay out of the verbs, `Draft` and `Created`. An Entity with `Derived` and no `ReadFrom` stops as in 0.14.5. `ReadFrom` without `Derived` is allowed.
- **Stops (exit 4).** A relation that is not a plain SQL identifier (`[a-z_][a-z0-9_]*`, so no schema prefix), a second `ReadFrom` for the Entity, `ReadFrom` on an `InObject` Entity, or one naming no Entity.
- **The relation is the app's DDL.** Its columns must be the table's plus the `Derived` ones, under the Properties' column names; the row decoders read them as before. `FOR UPDATE` cannot lock a view over an outer join, which is why the verbs keep the table.

## 0.14.5 (2026-10-17)

Adds two `server.Storage` declarations: **`InSchema`** puts an Entity's table in another schema than `app`, and **`Derived`** declares a Property the table has no column for. An app that declares neither generates what 0.14.4 generated, byte for byte.

- **`InSchema(entity:, schema:)`.** The generated SQL names that Entity's table `<schema>.<table>` wherever it named `app.<table>`: verbs, reads, joins, `EXISTS`, `with` children, relation reads and `allow` clauses. A schema that is not a plain SQL identifier, `framework`, a second `InSchema` for the Entity, or `InSchema` on an `InObject` Entity stops the generator (exit 4).
- **`Derived(entity:, property:)`.** The read SQL hands the value in from another table (a `JOIN`) under the Property's name; the row decoders read it as before. The generator leaves the Property out of the create and update verbs (columns, values, `RETURNING`), `Draft`, `Created` and the runtime's verb table, and writes no `update_<entity>_<property>`. A generated read that would hand the Entity's whole rows (`t.*`, `to_jsonb`, a `with` child or a relation read) or name the Property is not written and stops the generator (exit 4); write it by hand (`ManualRead`, the root statement) or pick the other columns with `q.Pick`. `Derived` on a key, `auto_key`, `upsert_key`, the `ordered_by` columns, `version`, the phase, a relation, a field of `verbs.Update` or `verbs.DeleteWhere`, an `InObject` Entity, or together with `Column`, `Text`, `Split`, `Array` or another `Derived` on the same Property stops the generator (exit 4).
- **For apps that adopt `Derived`:** `Draft` and `Created` lose the field, so code that builds the Draft with it or reads it from `Created` stops compiling; `update_<entity>_<property>` is gone from `gen/verb`.

## 0.14.4 (2026-10-17)

Adds **`PaddingLeft`**, a `SpaceProperty` that sets only the left inner padding (`padding-left`).

- Pair it with `Border(edge: LeftEdge, ..)` to open the gap between a bar and the text beside it without touching the top, bottom or right padding. `Padding` still writes all four sides, as before.

## 0.14.3 (2026-10-17)

Adds **the failure page**: a face that declares one in `src/failure.gleam` answers a failing page request (403, 404, 5xx, an exception) with that page, with the original status code (inside its Layout once the gate has let the requester through), also within client navigation. Faces that do not declare one generate what 0.14.2 generated.

- **`src/failure.gleam`** holds `pub const page: Page(..)`. A new variable source, `Failure`, gives its Block `"forbidden"` (401, 403), `"not_found"` (other 4xx) or `"unavailable"` (5xx, exceptions). Article 45 keeps the page drawable from any URL without the API: `of: None`, `Fixed` placements whose Blocks read nothing, vars `Failure` and `CurrentRoute` (`""`), and no `Fixed` read in the Layout; `Failure` elsewhere stops the generator. The Layout's Widgets are read and left out when their read fails.
- **Only page requests** (`GET` / `HEAD`, no `x-yumemi-block`, and `sec-fetch-dest: document`, `accept` with `text/html`, or `x-yumemi-navigate`) get the page. The fragment answer, assets, island and test fetches, and a `Deny`'s body for non-page requests stay plain text as before.
- **Shell and gate.** The shell's failures, the gate's 403 / 404 / 503 and `Deny`, and exceptions (now caught and logged as a 500) become the page, with `x-yumemi-failure: <status>`, `cache-control: no-store` and the route's CSP (for an unmatched path, the CSP of the `Every` declarations). **The gate's own failures have no frame:** they show only the failure page's Blocks, without the Layout and without reading its Widgets, since the gate has not let the requester in. If the page itself cannot be drawn (a missing `Origin` env var, a throwing render), the plain text goes out; the page never wraps itself.
- **Unmatched paths meet the gate** on a face with a failure page: a page request for a path no Page matches goes through the checks of the gate's `Every` rules first, so the Layout around a 404 is shown only to whom the face admits; those it stops get the frameless page or a redirect.
- **Client navigation** (`navigate.mjs`) swaps in a response marked `x-yumemi-failure` like a 200, instead of reloading the page, so the failure shows in place and back works. This is the one change faces without a failure page carry: their bundled `client.mjs` gets the new check, and they never send the header, so nothing they do changes.
- **For entries:** `src/gen/shell.mjs` exports `failure(request, env, status)` (the page for a page request, plain text otherwise).

## 0.14.2 (2026-10-17)

A patch to the generated CSS: **an element with the `hidden` attribute is hidden whatever `display` its class gives it.**

- **`[hidden]` wins over the author's `display`.** The browser's own `[hidden] { display: none }` loses to any `display` a Style gives the element (`Flow` writes `display: flex` or `grid`), so an element a page or an escape marked `hidden` stayed on screen. The generated CSS now carries `[hidden]:not([hidden=until-found i]) { display: none !important; }`, once outside a layer and once inside `@layer yumemi-hidden` (as the closed `<dialog>` rule of 0.12.1 does; a `!important` inside a layer beats one outside it). It applies to every face, with or without `Live`, in `style.css` and in the page's `<style>`.
- **`hidden="until-found"` is left alone.** The browser hides that value with `content-visibility: hidden`, not `display: none`, so that find-in-page and URL fragments can open it; forcing `display: none` would stop that.
- **`el.fresh`'s own rule is folded in.** The `[data-yumemi-fresh][hidden] { display: none !important; }` line of `Live` faces is gone; the new rule covers the same element, so it stays hidden exactly as before.
- **What can change on screen.** An element that carries `hidden` and was shown anyway by its class's `display` (or by an inline `display`) is now hidden; remove the attribute to show it, as the `Live` refresh and the escapes already do. Regenerating a face rewrites `style.css`, the page's CSS in `src/gen/shell.mjs` and nothing else.

## 0.14.1 (2026-10-17)

Adds to 0.14.0 and narrows one thing it did: **reads that are not a `Live` Block's read no longer carry a token.** The token's form, the socket, the signal and `YumemiLive` are as they were.

- **Tokens only for `Live` Blocks' reads (changed from 0.14.0).** In 0.14.0 every read Service with a root Entity answered with an `x-yumemi-live` token. A public read (an `Anyone` clause in its `allow`) thereby handed a token to anyone, signed in or not, and that token heard every write under the same root as it committed, including writes the public may not see (one word, no body, but at any time). Now the `live` table in the api's `src/gen/registry.mjs` lists, besides every write with a root Entity, only the read Services of Blocks that some face's Page places as `Live`; the generator knows them because it writes the api and the faces in one run. Any other read answers without the header (not an empty one). A page holding a 0.14.0 token gets the new rule's token, or none, when it next reads. The socket checks the token, not the table, so a 0.14.0 token (one taken from a public read, say) still opens a socket and hears until it expires, at most one hour after the upgrade; changing `YUMEMI_LIVE_KEY` without `YUMEMI_LIVE_KEY_PREVIOUS` when upgrading refuses those tokens (`signature`) and the `Live` pages read again for new ones, while sockets already open end at their token's expiry at the latest. Apps whose reads were never `Live` see the read rows leave `registry.mjs` and nothing else.
- **`Live` on a public read stops the generator (exit 4).** A `Live` Block whose read Service has an `Anyone` clause is a contradiction (`… の allow に Anyone がある …`): its token would let anyone hear the root's writes. So does a `Party` × `NoOwner` clause, in any `at` (`… の allow の句 Party(owner: NoOwner)は session があれば誰でも root のどの行も通す …`): anyone with a session passes on any row of the root, so a signed-in third party, which in an app where anyone may sign up is anyone, could hear the root's writes. A clause the generator cannot read (a constant, a spread, an `allow` that is not a List literal) stops it too (`… の allow の句が読めない: …`), since it cannot tell. An Entity subject × `NoOwner` (`Staff`, `AsFan`, `allow.staff`) is named in a warning (exit 0). Make the Block's read one only the root's parties pass: every clause's `owner` `Self` or `Via<Entity>Party` (a chat read allowed as `AsMember` × `ViaMemberParty` and `AsGuest` × `ViaGuestParty` passes). This narrows who holds a token, not what it hears: a party of the root still hears the time of writes under that root it may not read itself, which is ★'s call.

- **The fragment answer serves `Fixed` Blocks too.** A GET of a page URL with `x-yumemi-block: <name>` answers for every `Fixed` Block of the Page's `sp` placements, on every face, not only for `Live` Blocks. Gate, Vars, session and reads are the same as for the page (the Block's read Service and the Page's and Layout's reads that are not `optional`); a Block that reads no Service is drawn from the Vars. The answer is `<style>` and `<yumemi-block name>` (`display: contents`, no token). Layout Blocks, `Widget` Blocks and names the Page does not place stay 404, before any read.
- **`yumemi.block` on every face with escapes.** `mount(element, yumemi)` gets `yumemi.block(name, { href })` whether or not the face has `Live`. For a `Fixed` Block it returns a detached `<yumemi-block href>` with its style rules added; calling it again with the same URL reads the placed element again and applies it in place (the morph of `Live`). It returns `null` when no fragment comes, and never reloads the page for a `<yumemi-block>`.
- **The client runtime is split.** `yumemi/front/block.mjs` holds the fragment fetch, the style rules and the morph; `yumemi/front/live_block.mjs` (tokens, socket, scroll, `el.fresh`) builds on it. A face without `Live` bundles `block.mjs` only, and only when it has escapes.
- **Generated output.** Faces whose Pages place `Fixed` Blocks get `block_<name>` functions in `src/gen/load/**`, a `blocks` table and the fragment answer in `src/gen/shell.mjs`, and the header check in `src/gen/gate.mjs`. The page HTML is unchanged.

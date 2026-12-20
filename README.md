# yumemi

**Have a sweet Gleam.** 設計を書けば、コードが生まれる。

A framework for [Gleam](https://gleam.run) on Cloudflare Workers and AWS Lambda. You describe an application in five words — Entity, Property, Type, Service, Authorization — and write each Service's logic; yumemi derives the Gleam code around that logic (types, codecs, reads, authorization checks, writes, the route table, SQL) and the HTTP entrance to it. The same description gives an entry an MCP endpoint (0.15.0, see "The MCP endpoint of an entry"); a CLI entrance is designed to come from it too but is not generated yet.

Open source, coming soon. https://yumemi.dev/

## Status

**Under development.** The API may change between 0.x releases.

Extracted from the `framework/` directory of a production application on 2026-09-16, history included. Since 0.12 the module namespace is `yumemi/*` (it was `framework/*` up to 0.11) and the generator is the module `yumemi/gen` of the same package, so the Hex package [`yumemi`](https://hex.pm/packages/yumemi) carries both: the generator that runs is the yumemi version your `manifest.toml` locks. The database schema the runtime reads is still named `framework` (`db/queries/framework/*.sql`, keys such as `framework/outbox_claim`).

## Getting started

`yumemi new` makes an app with one page that says "Hello, world!": an entry `www` and its frontend (a *face* in the API), with no backend and no database. Checked with Gleam 1.19.2, Node.js 24 and Wrangler 4.

**1. The `yumemi` command (once).** It lives in a small Gleam package in your home directory, `~/.yumemi`, whose locked yumemi decides the version of the command and of the apps it makes:

```sh
mkdir -p ~/.yumemi/kits ~/.yumemi/src && cd ~/.yumemi
printf 'name = "yumemi_home"\nversion = "0.1.0"\ntarget = "javascript"\n\n[dependencies]\nyumemi = ">= 0.21.0 and < 0.22.0"\n' > gleam.toml
gleam deps download
echo 'yumemi() { set -- "$PWD" "$@"; (cd "${YUMEMI_HOME:-$HOME/.yumemi}" && gleam run --no-print-progress -m yumemi/kit -- "$@"); }' >> ~/.bashrc
```

Open a new terminal (with zsh, add the same line to `~/.zshrc`).

**2. Create the app.** In the directory where you keep your projects:

```
$ yumemi new hello
Created hello (yumemi >= 0.21.0 and < 0.22.0)
Next:
  cd hello
  gleam run -m yumemi/gen -- . .
  cd www && gleam test
  npm install && npx wrangler dev
```

It creates `hello/` in the current directory, as `gleam new` does, and once every file is written runs `git init -q -b main` there, unless the current directory is already inside a git work tree. Other projects in the directory are left alone: the generator reads the faces inside `hello/` only (see "Faces: folder and entry"). The yumemi requirement of both packages is one minor of the version `~/.yumemi` locks. A name starts with a lower-case letter and uses lower-case letters, digits and `_`; `yumemi`, `gleam` and names starting with `gleam_` are refused. An existing `hello/` stops the command (exit 1); a missing or extra argument is exit 2.

**3. Generate, test, run.** Run the commands it printed. The generator goes first: the frontend's test imports generated modules; run it again after each change of the declarations or pages (from `hello/`, `gleam run -m yumemi/gen -- . .`). `gleam test` runs the frontend's one test (the hello block says "Hello, world!"), and `npx wrangler dev` builds the frontend with `gleam build` and serves it, by default on `http://localhost:8787`.

**What it made (14 files):**

| Path | What |
|---|---|
| `gleam.toml`, `src/entry.gleam`, `src/types.gleam` | The app package: the entry `www` (`Http(.., pages: AllPages)`) and the value types (none yet: `pub type NoValueTypesYet` keeps the module from being empty, which Gleam warns about; delete it with the first value type) |
| `www/gleam.toml` | The frontend package `hello_www`, named after the entry `www` |
| `www/src/shell.gleam`, `style.gleam`, `layout.gleam` | Language, title and colours of every page; shared styles; the frame (`pub const www`) |
| `www/src/pages/page.gleam`, `www/src/blocks/hello.gleam` | The page at `/` and the block it shows (`In = Nil`: it reads no data, so no backend is needed) |
| `www/test/hello_www_test.gleam` | One test with Gleam's `assert` (no gleeunit: a face's lock may hold only yumemi's side, kits and the allow table, article 46) |
| `www/package.json`, `www/wrangler.jsonc` | Wrangler, and the Worker: `main` is `build/dev/javascript/hello_www/gen/shell.mjs`, `assets` is `priv/static`, `build` runs `gleam build` |
| `.gitignore`, `README.md` | `build/`, `node_modules/` and `.wrangler/`; the commands above |

The generator writes `src/gen/`, `www/src/gen/` and `www/priv/static/_yumemi/`; they are not ignored, so a review shows what a change of declarations did. Neither `gleam.toml` has a `[yumemi]` table. The text of every file comes from `yumemi/new/template.files(name, requirement)`, a pure function the getting-started page and the demo call too; `yumemi/new/template.next_steps(name)` gives the commands, and `yumemi/new/template.package_name(name)` is the name rule (`yumemi kit new` and `yumemi gear new` use it too). Nothing else in the module is public. The next sections say how the pieces fit when you add more.

## Layout

| Module | What |
|---|---|
| `yumemi/spec` `yumemi/er` | Entity / Property / Type ── the model and its derivation |
| `yumemi/entry` `yumemi/verb` `yumemi/party` `yumemi/require` | Entrances and Authorization |
| `yumemi/step` `yumemi/effect` `yumemi/query` `yumemi/io` | Service logic: read / guard / apply / call / done |
| `yumemi/connector` `yumemi/page` `yumemi/blob` `yumemi/vector` | Connectors, SSR pages, R2, Vectorize |
| `yumemi/secret` `yumemi/sealed` `yumemi/time` | Secrets, sealed values, time |
| `yumemi/front` `yumemi/front/*` | Faces: Layout, Page, Frame, Style, the client runtime (`navigate.mjs`) |
| `yumemi/server` `yumemi/server/*.mjs` `yumemi/gate` | The back-end runtime the generated code imports, and a face's gate |
| `yumemi/server/target/*.mjs` `yumemi/server/aws/*.mjs` | The Workers and Lambda shells' runtime and the AWS calls (0.16.0) |
| `yumemi/kit` | The `yumemi kit` / `yumemi gear` command (0.16.0) |
| `yumemi/new` `yumemi/new/template` | The `yumemi new` command and the files of a new app (0.19.0) |
| `yumemi/gen` | The generator (reads the app's Gleam sources, writes the derived Gleam, SQL and JS) |

## The generator

Run it from any package that depends on `yumemi` (the app's `api/`, or a face):

```
gleam run -m yumemi/gen -- <app dir> <out dir>
```

For example, in a repository with `api/` and faces beside it, `cd api && gleam run -m yumemi/gen -- . ..` writes the back under `api/` and each face's files under the face's package. It exits non-zero when the output is incomplete; the exit code says who fixes it (`yumemi/gen/stop`).

**Exit codes (`yumemi/gen/stop`).** A stop names where (a file or a declaration) and why; a stop for an article also names the article. The messages are in English, one line each: `[exit <N> <class>] <where>: <why> (article <N>) — <how to fix>`, where the article and the fix appear only when there is one; the class names the row of the table below. Each article is explained in Japanese at `https://gleam.yumemi.dev/articles/<N>` (the list: [gleam.yumemi.dev/articles](https://gleam.yumemi.dev/articles)).

| Exit | Class | Meaning | Who fixes it |
|---|---|---|---|
| 0 | `warning` | Done (warnings, if any, are printed) | — |
| 1 | `cannot write yet`, `no value source` | The generator cannot write this yet, or a value a page loads has no source in this face | yumemi, or the declaration the value should come from |
| 2 | `cannot parse` | A source file cannot be parsed | yumemi |
| 3 | `missing declaration` | A declaration is missing (a `key`, a `collection`, a root statement, a face folder) | you |
| 4 | `contradiction` | Declarations contradict each other or break an article | you |
| 5 | `no word` | yumemi has no word for what you declared | yumemi |
| 6 | `information lost` | The change would throw information away | yumemi |

**One version (0.12, article 41).** The generator reads the `manifest.toml` of the app package and of every face it writes, and stops (exit 4) naming the package whose locked `yumemi` differs from the version that is running (`<dir>/manifest.toml: the locked yumemi <locked> differs from the running generator <running>`); run `gleam update yumemi` there. A package without a `manifest.toml` is not checked, and packages the generator does not read or write (another app's auth service, say) are outside the check.

A face's `priv/static/_yumemi/client.mjs` is bundled with the esbuild the face's lockfile installed (`<face>/node_modules/.bin/esbuild`). When it is missing the generator stops with exit 3 and names the path — add `esbuild` to the face's `devDependencies` and run `npm ci` in the face. It does not fall back to `npx`. Since 0.17.1 the bundle is built with `--minify-whitespace --legal-comments=none`: the generated `client.mjs` carries no comments, no `// <path>` marks and no `// GENERATED` line (names are kept).

## How an app fits together (0.19.0)

These rules hold since earlier versions; 0.19.0 writes them down.

### Entries (`src/entry.gleam`)

`pub const entries: List(Entry(Subject, Host))` lists the ways in. `Http` carries a session cookie; `HttpApi` takes one more field, `credential`: `Session` (the same as `Http`), `ApiKey(per_minute: n)` (a Bearer API key, at most `n` requests a minute per key) or `SessionMcp` (a session, plus an MCP endpoint at `<prefix>/_yumemi/mcp`, see "The MCP endpoint of an entry").

| Field | Meaning |
|---|---|
| `name` | The entry's name. The backend reads its host from the variable `<NAME>_HOST` (`www` → `WWW_HOST`), and a face folder with the same name belongs to it |
| `hosts` | The `Host` variants it answers on. One host belongs to one entry |
| `prefix` | Where the services' routes start on that host, written in full (`/api`, `/api/admin`); there is no implied `/api`. Any other path on the host is the face's. Routes under `/api/v1/` belong to `ApiKey` entries only, other routes to `Session` entries only |
| `admit` | `Anonymous` lets a request without a sign-in through; `Authenticated` does not |
| `subject` | Who a signed-in person may be: `AnySubject`, or `Subjects([..])` naming your `Subject` variants |
| `services` | `All`, or `ReadOnly`, which routes only read services |
| `pages` | `AllPages` when the entry has a face folder, `NoPages` for an API only |

### Faces: folder and entry

A face is a Gleam package in a folder named after its entry, with a `gleam.toml` and a `src/layout.gleam`. The generator looks for it directly inside the app package; only when the app holds no face does it also look next to the app (in the parent directory), and never deeper. `yumemi new` puts `www/` inside the app, so faces and Gleam projects beside `hello/` are not read; a repository with `api/` keeps the faces beside it. An `AllPages` entry without its folder stops with exit 3 (`an Http entry without its folder`), and a face folder without an entry stops with exit 3 (`a face folder without an entry`). The Layout constant is named after the face (`pub const www`), or the generator stops with exit 4. The package name may differ from the folder (`hello_www` in `www/`); the folder is what ties it to the entry.

### Pages: the path comes from the folder

Each `src/pages/**/page.gleam` is one route, made from the folders between `pages/` and `page.gleam`:

| File | Route |
|---|---|
| `pages/page.gleam` | `/` |
| `pages/about/page.gleam` | `/about` |
| `pages/article/arg_slug/page.gleam` | `/article/:slug` (a folder `arg_<name>` is a path parameter; the page declares a `Var` read from `Path("<name>")`, or the generator stops with exit 4) |

A folder that is a Gleam keyword with `_` after it drops the `_` (`type_` is `/type`).

### Services: name, route and writes

A service is named by its path, with `/` as `_` (`src/note/create.gleam` is `note_create`; in `src/service/` the file name, as before; see "Where Services and Entities live"). Its route comes from that name, the entity's `collection` and the service's arguments:

- **The target** is the entity whose name is the longest head of the service name (`note_create` → `note`). The rest is the verb (`create`).
- **The path** is the entry's `prefix`, then the entity's `collection`, then `/:<arg>` when an argument has the entity's key type (one row) and the verb is not `create`, `add` or `list`.
- **The method** comes from the verb and `effect`:

| Verb | Route (prefix `/api`, collection `notes`) |
|---|---|
| `create`, `add` (`Write`) | `POST /api/notes` |
| `list` (`Read`) | `GET /api/notes` |
| `read` (`Read`, one row) | `GET /api/notes/:id` |
| `put` (`Write`, one row) | `PUT /api/notes/:id` |
| `edit` (`Write`) | `PUT /api/notes/:id`, or `PUT /api/notes` without a key argument |
| `delete` (`Write`, one row) | `DELETE /api/notes/:id` |
| `remove` (`Write`) | `DELETE /api/notes/:id`, or `DELETE /api/notes` without a key argument |
| any other, or one of the above without its condition | `POST` (`Write`) or `GET` (`Read`), with the verb as the last segment: `note_publish` taking the key is `POST /api/notes/:id/publish` |

A service whose root is another entity's row starts the path at the root's collection (`/api/boards/:board/notes`). Two key arguments of the target, or three path parameters in all, stop the generator. `routes` in `src/server.gleam` overrides a route.

From each entity the generator writes the writes ("verbs") the services call: `verb.create_<entity>`, `verb.update_<entity>_<property>`, `verb.delete_<entity>` and others the entity's declarations ask for, with their SQL in `src/gen/sql.mjs`.

**The parts of a service module:**

| Part | Meaning |
|---|---|
| `////` comment | The first sentence says what it does; it is also the MCP tool's description |
| `pub const effect: Effect` | `Read` or `Write` |
| `pub const faces: List(Face)` | The entries that may route it (`gen/face` has a variant per entry: `Www`) |
| `pub type Args` | What the caller sends, in your value types |
| `Out` (the second type of `Service`) | What it answers: the JSON of the HTTP answer and the MCP tool's output schema. A write's `Out` may be a generated type such as `NoteCreated` |
| `pub type Error` | Its business failures; a type with no variants says it does not fail |
| `pub const service` | `Service(allow: [..], logic: logic)`. `allow` is the authorization: clauses of who (`who`), in which phase (`at`), on whose rows (`owner`) |
| `pub fn logic(by, it, args)` | Who calls, the root, the arguments; returns the steps (`step.apply` stages a write, `step.done` answers) |
| `pub const <name>: q.Select(..)` | A read; the generator writes its SQL and a typed function `gen/reads/<service>.<name>` |

A service that works on one row reads that row with your `db/queries/<service>/root.sql`; without it the generator stops with exit 3.

### The backend Worker and the `APP` binding

An app with `src/server.gleam` gets a backend: the generator writes `src/gen/shell.mjs`. The backend's Wrangler config sets `main` to `build/dev/javascript/<app package>/gen/shell.mjs` and `build.command` to `gleam build`, and its `package.json` lists `@neondatabase/serverless` (or `pg` when the app declares plain Postgres, see "The database: plain Postgres, Hyperdrive and Lambda (0.20.0)"). Without `src/server.gleam` there is no backend shell (the `yumemi new` app).

A face reaches the backend only through a Service binding named `APP` (`env.APP`): its Wrangler config has `"services": [{ "binding": "APP", "service": "<the backend Worker>" }]`. A face whose pages read no service and no `Session` var never calls `env.APP`, so it runs without the binding. yumemi writes no Wrangler `routes`: give the backend `<host><prefix>` and `<host><prefix>/*` for each entry (see "Faces on Lambda"), and the face the rest of the host.

## The database: what you create (0.19.0)

yumemi writes no `CREATE TABLE` for your entities or for the runtime's own tables. An entity `note` is read and written as `app.note`, with the statements in `src/gen/sql.mjs`; create the table to match them (the record's fields as columns, the key as the primary key). The runtime's tables live in the schema `framework`. When a version changes them the generator writes the DDL to `db/framework/*.sql`; apply it before you deploy that version.

The floor every backend needs is below: the function the generated writes call, the audit row each entry stage writes (with the columns of the generated `framework/audit_entry`), and the `Idempotency-Key` table (the same as the generated `db/framework/idempotency.sql`). It is safe to run more than once.

```sql
BEGIN;
CREATE SCHEMA IF NOT EXISTS app;
CREATE SCHEMA IF NOT EXISTS framework;

-- Called by every generated write: "this statement must change at least one row".
CREATE OR REPLACE FUNCTION framework.require_rows(n bigint, failure text) RETURNS bigint
LANGUAGE plpgsql AS $$ BEGIN IF n = 0 THEN RAISE EXCEPTION '%', failure; END IF; RETURN n; END $$;

-- One row per entry stage (framework/audit_entry).
CREATE TABLE IF NOT EXISTS framework.audit (
  id bigserial PRIMARY KEY,
  request_id text, stage text, service text, party text, result text, at timestamptz
);
ALTER TABLE framework.audit ADD COLUMN IF NOT EXISTS entry text;
ALTER TABLE framework.audit ADD COLUMN IF NOT EXISTS medium text;
ALTER TABLE framework.audit ADD COLUMN IF NOT EXISTS client text;

-- One row per Idempotency-Key of a write (db/framework/idempotency.sql).
CREATE TABLE IF NOT EXISTS framework.idempotency (
  party text NOT NULL,
  key text NOT NULL,
  request_hash text NOT NULL,
  result jsonb NOT NULL,
  created_at timestamptz NOT NULL,
  CONSTRAINT idempotency_pkey PRIMARY KEY (party, key)
);
CREATE INDEX IF NOT EXISTS idempotency_created_at ON framework.idempotency (created_at);
COMMIT;
```

Apply it with `psql "$DATABASE_URL" -X -v ON_ERROR_STOP=1 -f <file>`. Features beyond the floor read tables of their own whose statements you write in `db/queries/framework/<name>.sql` (sessions, API keys, the outbox of queues; the keys and their holes are in the SQL table of "what the app must provide") or whose DDL the generator writes to `db/framework/` (live sockets, counters, blobs, cron leases, nonces, page views, and the MCP grants, whose `grant_resolve` and `grant_subjects` statements are still yours). The generated `framework/outbox_claim` reads `framework.outbox(id, sent_at, done_at)`; the outbox's other columns follow your `outbox_*` statements. A file of your own in `db/queries/framework/` wins over a generated statement of the same key, so an existing table with other column names (`event`, `outcome`) is met by writing `audit_entry.sql` against it.

## The database: plain Postgres, Hyperdrive and Lambda (0.20.0)

By default the backend talks to the database over Neon's HTTP endpoint (`POST /sql`, `yumemi/server/driver.mjs`, env `DATABASE_URL`). A database without that endpoint — Supabase, RDS, Aurora, Cloud SQL, a Postgres of your own — is reached over the ordinary Postgres wire protocol instead. Choose it with one declaration in `src/server.gleam`:

```gleam
import yumemi/server

pub const database: server.Database = server.Postgres(env: "HYPERDRIVE")
```

- **`Postgres(env)`** — `env` names the env that holds the connection: on Workers a Hyperdrive binding (its `connectionString` is used) or a plain connection string (a secret), on Lambda a connection string in the function's environment. The declaration is the same whichever Postgres sits behind it and whichever targets the app declares (`[Workers]`, `[Lambda]` or both).
- **`NeonHttp`** — the Neon HTTP endpoint. Writing it is the same as not declaring `database`; an app without the declaration gets the same generated files as 0.19.0, byte for byte.
- **What changes.** Only the generated `src/gen/shell.mjs` and, with `Lambda`, `src/gen/shell.lambda.mjs` and the env table of `src/gen/targets.json`: the Workers shell imports `postgres` from `yumemi/server/postgres.mjs` and the Lambda shell `postgresPool`, and each builds `database` with it, instead of importing `database` from `driver.mjs`. The generated SQL, the app's code and the answers (rows, statuses, bodies) do not change. Rows come back in the same shape (a `date` stays text; `jsonb`, arrays and `timestamptz` are parsed; `bigint` and `numeric` stay text) and holes are sent the same way (arrays, `null`, JSON text, vector text), because both connectors use `pg`'s value preparation and `pg-types`' parsers.
- **Stops (article 91, exit 4).** The env name must be `[A-Z][A-Z0-9_]*`. It must not be a name the framework reads or reserves (`SECRET_HMAC`, `COOKIE_DOMAIN`, `OUTBOX`, `ASSETS`, `DATABASE_READ_TIMEOUT_MS`, `DLEAM_SQL_ENDPOINT` and the rest, or any name starting with `YUMEMI_`, `AWS_` or `LAMBDA_`), nor, in an app that declares `Lambda`, a name Lambda defines (`PATH`, `TZ`, `NODE_OPTIONS`, …), nor a name another declaration of the app reads or makes (`<ENTRY>_HOST`, a blob store, a KEK, a `systems` entry's keys, a `SystemCall`'s binding, URL and key). `DATABASE_URL` is allowed: an app that declares `Postgres` does not use the Neon connector that reads it otherwise.
- **Failures.** An error the database answers (a SQLSTATE such as `23505` or a `RAISE`'s `P0001`) is thrown as it is, with its `code` and `constraint`, as with Neon. A connection that cannot be made, is cut or times out, and a server that drops the connection (`57P01` from `pg_terminate_backend` or a shutdown, `57P02`, `57P03`, `57P05`, `25P03`, `53300`, class `08` except `08P01`), is a 503 with `connector: "postgres"` (Neon's is `"neon"`). A failure while connecting is a 503 even with a SQLSTATE (a wrong password is `28P01`). Hyperdrive accepts the Worker's connection first and answers the database's refusal to the first statement, so `28P01` (wrong password), `28000` (a user or host not allowed), `3D000` (no such database) and `58000` (Hyperdrive cannot reach the database, for example while it is paused) are a 503 with `connector: "postgres"` whenever they come; a read that meets one is tried once more like any other connection failure. `08P01` after connecting is the database refusing a statement whose holes do not match its SQL (`bind message supplies 1 parameters, but prepared statement requires 0`): it is a database error, thrown as it is and not retried. A read (`read_retry.readOnly`) is cut after `DATABASE_READ_TIMEOUT_MS` (default 10000) by closing its connection, and a read that failed outside the database is tried once more on a new connection. Writes and transactions are not retried. A transaction runs on one connection from `BEGIN` to `COMMIT`; when it fails or is cut, its connection is dropped, so the database rolls it back and no row of it stays.
- **Connections on Workers.** Each statement (each transaction) opens one connection and closes it when it is done; nothing is kept between statements or carried across requests, which Workers does not allow. The work after the response (`t.after`), queues, cron, `AppSystem` and health open their own connections the same way, and reads that run side by side in one request each get their own. Hyperdrive keeps the pool to the database, so a connection from the Worker to Hyperdrive is cheap. On Lambda the connection is kept within the execution environment instead (see "Lambda" below).

### Workers with Hyperdrive

1. Install `pg` 8.16.3 or later in the backend (`npm install pg`). The backend no longer needs `@neondatabase/serverless`, and its bundle does not contain it.
2. Turn on Node.js compatibility in the backend's Wrangler config: `"compatibility_flags": ["nodejs_compat"]` (with a `compatibility_date` before 2026-08-04; it is on by default from that date).
3. Create a Hyperdrive configuration for the database **with caching off** and a connection limit the database can give, and bind it under the name you declared:

   ```sh
   npx wrangler hyperdrive create <name> --connection-string="postgres://<user>:<password>@<host>:<port>/<database>" --caching-disabled --origin-connection-limit=<n>
   ```

   ```jsonc
   "hyperdrive": [{ "binding": "HYPERDRIVE", "id": "<the id wrangler printed>" }]
   ```

   For an existing configuration: `npx wrangler hyperdrive update <id> --caching-disabled`. Hyperdrive caches reads for 60 seconds by default and a write does not clear them, so with caching on a read right after a write returns the old value. Turning the cache off is the step to take. As a guard for a configuration where it was left on, `postgres.mjs` adds an unused common table expression that calls a volatile function to every statement that starts with `SELECT`, `WITH`, `VALUES` or `TABLE` when the env holds a Hyperdrive binding: `select …` goes out as `with _yumemi_fresh as (select random()) select …`, and a `WITH` statement gets `_yumemi_fresh as (select random()),` as its first entry. The name `_yumemi_fresh` is yumemi's: do not give it to a table you refer to without a schema or to a common table expression of your own. Hyperdrive does not cache a query that calls a volatile function. Postgres does not run a `SELECT` in `WITH` that nothing refers to, so the rows, columns and types are the same. Writes, `BEGIN` and `COMMIT` go out unchanged; reads inside a transaction get the guard too. A volatile function's name in a comment does not stop the cache (`/* random() */` was tried on a real Hyperdrive and returned the old value). A plain connection string (no Hyperdrive) and Lambda get no guard.

   **`--origin-connection-limit`** is the most connections Hyperdrive opens to the database (60 when not given). Keep it below the database's `max_connections` minus what other clients and your own tools need: a small database (Supabase's free plan allows 60) can be filled by Hyperdrive alone, and then nobody, the SQL editor included, gets in (on Supabase it stayed closed until the project was restarted). Count every Hyperdrive configuration that points at the same database. For an existing configuration: `npx wrangler hyperdrive update <id> --origin-connection-limit=<n>`.

   Creating (and updating) a configuration connects to the database, so a wrong password, user, host or database name stops `wrangler hyperdrive create` with the database's error, before anything is deployed.
4. Place the Worker near the database. Each request makes several round trips to it, so turn on Smart Placement (`"placement": { "mode": "smart" }` in the Wrangler config), which runs the Worker where its round trips to Hyperdrive and the database are shortest, or, where your account has them, a placement region hint for the database's region.
5. Apply the DDL of "The database: what you create" to the database as with Neon (`psql "<connection string>" -f <file>`).

Hyperdrive pools in transaction mode, so the app's SQL must not depend on session state: no SQL `PREPARE`, no session-level advisory locks (`pg_advisory_lock`; the transaction-level `pg_advisory_xact_lock` works), no `LISTEN` / `NOTIFY`, no `SET` outside a transaction. yumemi's own statements use none of these.

### Lambda

Lambda has no Hyperdrive, so the function connects to the database (or to its pooler) itself and keeps the connection between invocations. An execution environment is frozen between invocations and may sleep for minutes, so a kept connection can be dead when the next invocation starts: the server, the pooler or the network may have closed it meanwhile. `postgresPool(env)` (the Lambda shell's `database`) handles that:

- **One connection per execution environment.** An environment runs one invocation at a time, so one connection is enough, and the number of connections the database sees is the number of warm environments (Supabase recommends one connection per serverless instance). Statements that run side by side in one invocation (parallel reads, the work after the response) wait for that connection in turn, and a read's `DATABASE_READ_TIMEOUT_MS` runs while it waits: an app that runs heavy reads side by side should join them into one statement or raise the limit. Where one environment runs several invocations at once (Lambda Managed Instances, `AWS_LAMBDA_MAX_CONCURRENCY`), it keeps up to that many. The request, `t.after`, SQS, Scheduler, the WebSocket routes, the API key `limit` count, the live sockets table and health all share it.
- **A write never goes first on a connection that may be dead.** Before a write or a transaction runs on a connection kept from an earlier statement, the connector sends `SELECT 1`. If that fails or no answer comes within 2 seconds, the connection is dropped and the write runs on a new one; nothing of the write was sent on the dead one. A connection the server or the pooler closes while idle is dropped as soon as the function notices. Reads are not checked first: a read that fails on a dead connection is retried once on a new one, as on Workers. A connection that died silently while the environment was frozen (no reset reaches the function) does not fail; the first read on it waits for `DATABASE_READ_TIMEOUT_MS` and is then retried. What remains is the window between the answer to `SELECT 1` and the write itself: a connection cut exactly then fails the write with a 503 that cannot tell whether it was applied, as a cut does on any connection.
- **Failures.** A failed statement (a database error too), a timed-out read and a cut transaction drop their connection, and after a failure outside the database the idle connections go too; the next statement opens a new connection. The database rolls back a transaction whose connection was dropped. An error on an idle connection does not crash the process.
- **The handler returns.** An idle connection's socket does not hold the Node event loop open, and the handler (plain or `RESPONSE_STREAM`) returns as soon as its own work is done.

Steps:

1. Install `pg` 8.16.3 or later in the backend (`npm install pg`) and bundle `shell.lambda.mjs` with esbuild for Node (`--platform=node`) as in "The Lambda shell". The bundle contains `pg` and not `@neondatabase/serverless`; `pg-cloudflare`, `pg`'s Workers socket, resolves to its empty stub on Node.
2. Put the connection string in the function's environment under the name you declared, for example `DATABASE_URL`. `targets.json` lists it as a plain variable; it carries the password in the clear in the Lambda configuration, as `DATABASE_URL` does for Neon (reading it from Secrets Manager is later work). An app that declares `Postgres` has no `DATABASE_URL` (unless that is the declared name) or `DLEAM_SQL_ENDPOINT` row. The names in `secrets` of `targets.json` (`SECRET_HMAC`, `IDEMPOTENCY_HASH_KEY`, …) are still read from Secrets Manager ("The Lambda shell"), so a bundle started on your own machine without the execution role's credentials fails with `secret_unreadable` until it can read them.
3. **Use the pooler's transaction mode.** For Supabase that is Supavisor on port 6543 (`postgres://postgres.<project ref>:<password>@<pooler host>:6543/postgres`). Supabase's direct connection is IPv6 only by default, while the pooler is reachable over IPv4; use the pooler unless the function has IPv6 egress. Transaction mode does not support named prepared statements or session state; `postgres.mjs` sends only unnamed statements and keeps no session state, and the app's SQL must follow the rules below.
4. **TLS.** `pg` reads `sslmode` and `sslrootcert` from the connection string. With `pg` 8.16 `sslmode=require` checks the certificate and the host name like `verify-full` (and prints a warning saying so); write `sslmode=verify-full`. If the provider signs its certificate with its own CA (Supabase offers its CA certificate for download in the database settings), put the file in the function's bundle and name it: `?sslmode=verify-full&sslrootcert=/var/task/<file>.crt`.
5. **Count the connections.** Each warm execution environment holds one connection, so set the function's reserved concurrency (or watch its peak concurrency) below what the pooler accepts from clients. With `[Workers, Lambda]` add the connections Hyperdrive keeps.
6. Apply the DDL of "The database: what you create" as with Neon.

**Checked databases.** The tests run the connector against PostgreSQL 18 on Workers (workerd with a Hyperdrive binding), on Node, and through the Lambda shell on Node, with connections cut between invocations (reset, silent, closed by the other side, `pg_terminate_backend`). Checked on real services with a generated app (list, create, update, delete, writes of several statements, constraint violations, idempotency keys), which answered with the same statuses and bodies as on a local PostgreSQL 18:

- **Supabase (PostgreSQL 17, the Free plan) from Workers through Hyperdrive**, on the direct connection string (port 5432, IPv6), with the cache off and left on. A transaction stays on one database connection, nothing of a failed or cut one stays. `wakes` ran from a Cron Trigger, and a queue delivered through Cloudflare Queues.
- **Supabase from the Lambda shell through its transaction-mode pooler** (port 6543, `sslmode=verify-full` with Supabase's CA certificate). The shell ran on Node on a machine of ours, with Function URL and SQS events made by hand; it has not been run on AWS with this connector yet.

RDS, Aurora, Cloud SQL and other Postgres databases are expected to work and have not been checked.

## Where Services and Entities live (0.17.0)

A Service or an Entity may sit in `src/service/` and `src/entity/` (as before 0.17.0) or with its domain, as Gleam's guides put it: the Entity in `src/article.gleam` and its Services in `src/article/publish.gleam`, `src/article/list.gleam`. Both shapes may be mixed in one app.

**How the generator tells them.** In `src/service/**` every module is a Service and in `src/entity/**` every module is an Entity, decided by the path as before. Elsewhere it reads the module (its constants and functions, not its text):

| | Service | Entity |
|---|---|---|
| Mark | `pub const service` typed `Service(…)` (qualified or not) | `pub fn key` or `pub fn path_key` whose first argument is an unqualified type defined in the same module |
| Not a mark | `pub const service: String`, a private constant | `pub fn key(x: Int)`, a private `key` |

A module with neither mark is an ordinary module. This holds for an app that keeps `src/service/` and `src/entity/` too: a module outside them that carries a mark is a Service or an Entity from 0.17.0 on (or stops, below). The paths `types`, `server`, `entry`, `layout`, `style`, `failure`, `shell`, `gate` and everything under `gen/`, `pages/`, `blocks/`, `components/` are reserved and never a Service or an Entity.

A module outside `src/service/` and `src/entity/` (and the reserved paths) that has `pub const effect` but no Service mark — the `service` constant has no annotation, or names a type alias of `Service(…)` — is read as an ordinary module, and the generator names it in a warning (exit 0) with its path. Stops and warnings about a moved Service or Entity name its real path (`article/publish`, `src/article.gleam`).

**Names.** In `src/service/` and `src/entity/` the name is the last segment of the path, as before. Outside them a Service is named by its path with `/` as `_` (`src/article/publish.gleam` is `article_publish`, `src/ping.gleam` is `ping`), and an Entity sits directly under `src/` and is named by its path (`src/article.gleam` is `article`, its table and the prefix of its fields). Routes, MCP tools, `gen/root/<name>`, `gen/reads/<name>`, the registry and `ServiceStatusFailure(service: …)` all come from the name, so moving `src/service/article_publish.gleam` to `src/article/publish.gleam` changes none of them. The generated code imports the module where it is (`import article`, `'../article/publish.mjs'`). In `server.gleam`, a `Read` or `ManualRead`'s `imports` may write the Entity's real path (`"article"`) or the old one (`"entity/article"`).

**What stops (exit 4).**

- Article 87: one module has both a Service mark and an Entity mark, or a reserved path has a mark.
- Article 88: an Entity mark on a nested path outside `src/entity/` (`src/store/blog.gleam`). An Entity sits directly under `src/` or in `src/entity/`.
- Article 89: two paths give the same Service name (`src/article_publish.gleam` and `src/article/publish.gleam`, or `src/service/article_publish.gleam` and `src/article/publish.gleam`) or the same Entity name (`src/entity/article.gleam` and `src/article.gleam`). Two Service names that only share a path inside `src/service/` are left as in 0.16.0.
- Article 90: a module that is neither a Service nor an Entity has `pub const collection`, `manual_verbs` or `handwritten_verbs` on a nested path (`src/article/picture.gleam`). Such a module sits directly under `src/`.

Avoid naming a domain directory after a gear's module tree: two modules with one name stop `gleam build`.

## Developing yumemi

```
npm ci        # the esbuild the generator tests bundle with
gleam test    # the runtime checks and the generator tests (fixtures in gen/fixtures)
```

`gen/fixtures` (sample apps) and `gen/scripts` (one-off verification scripts from earlier releases; the ones that ran the old `yumemi_gen` package were removed in 0.12) are not part of the Hex package.

To generate a fixture in place, run the generator from the root (`gleam run -m yumemi/gen -- gen/fixtures/article gen/fixtures/article`). The fixture faces have no `package.json`, so first link the root's esbuild into each face that has a client (`public` in `article`: `mkdir -p gen/fixtures/article/public/node_modules/.bin && ln -s "$PWD/node_modules/.bin/esbuild" gen/fixtures/article/public/node_modules/.bin/esbuild`); without it the generator stops with exit 3. When yumemi's `[dependencies]` change, run `gleam update yumemi` in each fixture face, or its client build cannot see the new packages.

## Targets: Cloudflare Workers and AWS Lambda (0.16.0)

An app can run the same generated code on Cloudflare Workers, on AWS Lambda, or on both at once (for example one serving and one standing by). Declare the targets in `src/server.gleam`:

```gleam
pub const targets: List(server.Target) = [server.Workers, server.Lambda(faces: [])]
```

Without `targets` the app reads as `[Workers]`, and the generated output is that of 0.15.0 apart from the changes the CHANGELOG lists under "Upgrading from 0.15.0". yumemi does not deploy: the generator writes the shells and a table for your deploy script, and choosing and running the AWS and Cloudflare resources stays with the app.

**The contract.** The runtime no longer reads Workers bindings or `execution` directly. Each request carries a `Target` (`yumemi/server/target.mjs`): `after(promise)` for work after the response, `secret(name)` (a plain string or a Secret Store binding's `.get()`, `null` when absent), `vars(name)`, `outbox`, `limit`, `signal`, `app` and `assets`. On Workers the generated `shell.mjs` builds it with `workersTarget(env, execution)`. Hooks and connectors get `x.after`, `x.secret` and `x.vars`; prefer them over `x.env` and `x.state.execution.waitUntil`, which stay for 0.16.0. The runtime reads its own non-secret variables (`<ENTRY>_HOST`, `COOKIE_DOMAIN`, `MCP_AUTHORIZATION_SERVER`, the `Origins` variables) through `vars`. `SECRET_HMAC`, the `Sealed` key and the browser key may be plain secrets as well as Secret Store bindings.

**What a declared app gets.**

- `src/gen/build.mjs`, the release mark `{yumemi, input, targets}`. `input` hashes the yumemi release, `manifest.toml`, the declarations, every hand-written file under `src/` (any extension) and SQL, and the generated back.
- `GET <prefix>/_yumemi/health` on each entry. It runs `SELECT 1` with a 2-second limit and answers 200 (or 503 when the database did not answer) with `{"target","yumemi","input","db"}` only: no authentication, no secret, no row. A standby that still runs an older Service or hook shows a different `input` from your local `build.mjs`. On Lambda an app with `edge` also lists what Lambda drops in `dropped` (below).
- With `Lambda`: `src/gen/shell.lambda.mjs` (export `handler`) and `src/gen/targets.json`, the table a deploy script reads — the handler, every env name marked `vars` or `secret` (including the framework's own, `YUMEMI_OUTBOX_QUEUE_URL` and `YUMEMI_ORIGIN_SECRET`), each cron expression paired with its EventBridge Scheduler `cron(…)`, the SQS mapping, the static files, and the CloudFront path split with the viewer-request Function.

**What the generator stops** (only in an app that declares `targets`).

- Article 58 (exit 4): `targets` is empty, names a target twice, or has a `FaceEntry` whose face is not an entry. A `FaceEntry` module file that does not exist is exit 3.
- Article 59 (exit 4, only with `Lambda`): every `server.cron` expression must translate to Scheduler — five fields, not both day-of-month and day-of-week set, weekdays by name only (`SUN`–`SAT`, ranges such as `MON-FRI`, lists such as `TUE,THU`, and `FRI#2`). Weekday numbers (`0`–`7`) and a lone `L` are refused because the two targets may read them differently.
- Article 61 (exit 4): no route, alias or attached path may sit under an entry's `<prefix>/_yumemi/`; that space (`health`, `live`, `mcp`, `system/…` and the other framework paths) is yumemi's. 0.15.0 did not check this.
- Article 62 (exit 4): every env name a declaration reads is `[A-Z][A-Z0-9_]*`, and with `Lambda` none of them is a name Lambda reserves (`AWS_…`, `_HANDLER`, `LAMBDA_TASK_ROOT` and the rest of Lambda's defined variables).
- Article 91 (exit 4, 0.20.0): the env name of `database: Postgres(env)` is a name Lambda defines (only with `Lambda`). Its other halves — a name that is not `[A-Z][A-Z0-9_]*`, a framework name or one another declaration reads — stop with or without `targets` (see "The database: plain Postgres, Hyperdrive and Lambda (0.20.0)").
- Not stopped: when the app declares `Lambda` and its ★ JS touches Workers parts (`env.X.get(…)`, `caches.default`, `new HTMLRewriter`, `new WebSocketPair`, …), the generator prints one `exit 0` warning with the first place and the count. ★ is the app's code, so the generator only warns.

### The Lambda shell

`yumemi/server/target/lambda.mjs` exports `lambda(app, options)`, which the generated `shell.lambda.mjs` calls. The one handler answers a Function URL (payload 2.0; set the invoke mode to `RESPONSE_STREAM`), an SQS event source (outbox delivery), EventBridge Scheduler (cron, with the input `{"yumemi":"cron","cron":"<the Workers expression>","at":"<aws.scheduler.scheduled-time>"}`) and the API Gateway WebSocket routes of the live signal. Any other event throws.

- **Behind CloudFront.** The handler answers 403 unless the `x-yumemi-origin-secret` header equals the secret `YUMEMI_ORIGIN_SECRET`, and only then takes the host from `x-forwarded-host`. The viewer-request Function in `targets.json` overwrites `x-forwarded-host` from `Host` on every request. Never pass the viewer's own `x-forwarded-host` through: a viewer could then claim any `<NAME>_HOST`.
- **Work after the response.** Work passed to `x.after` starts when `x.after` is called and is awaited after the response stream is closed; the handler waits for it before it returns. Work that fails is dropped.
- **Secrets.** Names listed in the `secrets` of `targets.json` are read from Secrets Manager with the execution role's credentials and kept for five minutes. If a read fails, a value read earlier in the same execution environment is used, even after the five minutes, and one line naming the secret (never its value) is logged; without such a value the read throws. Any other name — a before-hook's or a ★ hook's `x.secret(name)` included — is read as a plain string from `process.env`.
- **`x.env` on Lambda** is a frozen copy of the string environment without `AWS_SECRET_ACCESS_KEY` and `AWS_SESSION_TOKEN`. Bindings (`.get()`, `.send()`, …) do not exist there.
- **Failures.** A failure inside SQS delivery returns every message of the batch for redelivery. A failed Scheduler run logs one line without values and returns normally; the next wake and the cron sweep pick the work up. A response with no body keeps its status and headers.
- **Body size.** A request body that goes through the function is cut at about 4.5 MB (413) and a response at about 6 MB. Upload large media with `x.blobs.upload` (below), whose parts do not go through the function.
- **Rate limits.** API key rate limits are counted in Postgres (`framework.counter`, one-minute windows) instead of Cloudflare's Rate Limiting binding. The Postgres count is exact where the binding is an approximate per-location count, and every API key request whose key resolves writes one statement — requests over the limit too, which on Workers are refused without touching the database. Unknown keys are refused with 401 without being counted. Apply `db/framework/counter.sql` before deploying a Lambda target.
- **AWS calls.** `yumemi/server/aws/` holds SigV4 and four calls (SQS `SendMessage`, Secrets Manager `GetSecretValue`, CloudFront `CreateInvalidation`, API Gateway `@connections`), written with WebCrypto and `fetch` only — no SDK, no `aws4fetch`. The signatures equal botocore's (a fixture test pins them). Credentials are the execution role's temporary keys (`AWS_ACCESS_KEY_ID`, `AWS_SECRET_ACCESS_KEY`, `AWS_SESSION_TOKEN`, `AWS_REGION`), and the session token is signed too.

### Faces on Lambda

The Lambda shell puts the app and every face in one function and routes by host and path: a path that starts with an entry's `<prefix>` or with `media.path` goes to the app, any other path to the face of the host's entry. A face's `env.APP.fetch` is a function call inside the same process, so it does not take a second concurrent execution.

- **Bundling.** Run `gleam build` in each face's directory and in the app's, then bundle `build/dev/javascript/<app>/gen/shell.lambda.mjs` with esbuild. The shell imports the faces' builds by relative path. Copy each face's `priv/static` from the `statics` entry's `from` in `targets.json` to its `to` (`static/<face>`) in the function's bundle; the shell answers only the paths in the table the generator wrote.
- **Any bundler setting.** The runtime tells the generated values apart by the export names of their modules, not by class names, so the back bundles with any setting — `esbuild --bundle --minify` without `--keep-names` included. The generator writes `src/gen/names.mjs` (the app modules that declare constructors, imported by `src/gen/registry.mjs`). A value of a class that is in none of those modules fails with `unnamed_type` and the class name in the log; regenerate the app if you see it.
- **A hand-written face entry.** `server.Lambda(faces: [server.FaceEntry(face: "www", module: "worker/entry")])` makes the entry of the face `www` the module `www/worker/entry.mjs`: a path from the face's directory, without extension, outside `src/`. Like a Workers main it exports a `default` with `fetch(request, env, ctx)` (or a named `fetch`). A face that is not an entry is exit 4, a missing file exit 3 (article 58).
- **Workers routes.** yumemi does not write the `routes` of your `wrangler` files. For the app's Worker, list both `<host><prefix>` and `<host><prefix>/*` for each entry (and both `<host><media.path>` and `<host><media.path>/*`). With `<host><prefix>/*` alone, a request for the bare `<prefix>` or `<media.path>` goes to the face's Worker on Workers, while the Lambda shell sends it to the app, so the two targets answer it differently.
- **What differs from Workers.** A face's env on Lambda holds only the strings of Lambda's environment: no bindings. Static files are answered only when the path equals a path in the table; the html extension rules (`/about` → `about.html`) and `_headers` / `_redirects` do not exist on Lambda.

### cron on both targets

- **One run per scheduled time.** In an app that declares `Lambda`, both targets wake on the same expression, and each wake first inserts `(expression, scheduled time)` into `framework.cron_lease`. Only the side that inserted the row runs the jobs; the other logs `{"yumemi":"cron.skipped","cron","at"}` and does nothing. Apply the generated `db/framework/cron_lease.sql` before deploying the shells. Lease rows are deleted after seven days.
- **At most once.** If the lease insert fails, that wake runs nothing (skipping once is better than running twice; `EachDue` rows come back on the next wake). A wake whose jobs fail after it took the lease is not run again by the other target. Watch `lambda.failed` lines with `"entry":"cron"` (and failed Workers cron runs); to run a lost wake again, delete its `framework.cron_lease` row and wake the job again. `purgeIdempotency` and the other per-wake sweeps run only on the wake that took the lease.
- **`at` is the scheduled time.** In an app that declares `targets`, a job's `at`, the idempotency purge and the windows read `controller.scheduledTime` (Workers) and the Scheduler's `at` (Lambda), so both targets see the same string.
- **Ids do not move on a retry.** An outbox delivery derives its seed from the outbox row's id, and a cron job in an app that declares `targets` from `(expression, scheduled time, job name[, row id])`. A retried delivery or wake therefore gets the same `new_<entity>()` ids, and the receiver can drop duplicates by id. The cron jobs of an app without `targets` still draw a new seed per run. These seeds are not secrets: a cron job's ids can be computed from the expression and the time, so never use them as capability keys in invitation tokens or URLs.
- **Workers Cron Triggers** still need every expression in `wrangler.toml`; `targets.json` lists the Scheduler side.

### The live signal on Lambda

On Lambda the live signal uses an API Gateway WebSocket API. Point its `$connect`, `$disconnect` and `$default` routes at the function (`function` in `targets.json`) and route only the path `<entry prefix>/_yumemi/live` to that API in CloudFront; the browser keeps the same URL as on Workers. CloudFront adds the secret header `x-yumemi-origin-secret` and `x-forwarded-host` as for the Function URL, and passes the query `token`, `Cookie` and `Origin` to the API.

- Put the `@connections` endpoint (`https://<api-id>.execute-api.<region>.amazonaws.com/<stage>`) in the function's env `YUMEMI_LIVE_ENDPOINT`, and give the execution role `execute-api:ManageConnections`. Without `YUMEMI_LIVE_ENDPOINT` Lambda issues no tokens and sends no signals.
- Connections are kept in `framework.live_socket` (generated `db/framework/live_socket.sql`; apply it before deploying) with their token's expiry. An expired connection gets no signal and is closed on each cron wake — every minute with `server.wakes`, otherwise at the interval of the app's own cron.

## Kits (0.16.0)

When yumemi has no word for what a face needs, look in this order: 1. a yumemi word (`yumemi/front`), 2. a kit this face or your kit home already has, 3. write a kit in Gleam, 4. an escape (`src/escapes/<name>.mjs`) only when JS is needed.

A kit is a Gleam package with `[yumemi] kit = true` in its `gleam.toml`, kept in your own place on your machine (`~/.yumemi/kits/<name>/`, each one its own git repo) and added to a face by path or by your own git — never Hex. Faces import it like any dependency, and yumemi checks it with the same rules as a face.

- **Every package in a face's lock is checked.** It must be yumemi's side (yumemi and the packages yumemi depends on), a kit, or on the allow table (`gleam_stdlib`, `gleam_json`, `gleam_time`); anything else, or a package whose source cannot be read, stops with exit 4 (article 46). A package with a `[yumemi]` table from Hex stops (article 47). ★ and kit modules import only their direct dependencies and, of yumemi's side, only yumemi (article 48).
- **A kit is written like ★.** Its modules pass the same surface articles (no lustre, no `@external`, no `el.element` / `el.raw_text`), live under `src/<kit>/`, write no `static_src`, `static_sheet` or `css.Token` literal and no face shapes such as `components` (article 49). A kit may hold escapes in `src/escapes/<name>.mjs` (DOM name `<kit>.<name>`) and helper JS in `src/escapes/lib/`; an escape's JS imports only yumemi's side, kits and the face's own build (article 52).
- **Generated escapes.** Run `gleam run -m yumemi/gen -- --kit <kit dir>` in the kit to check it and to write `src/<kit>/gen/escapes.gleam`. The face generator rebuilds that file and stops (exit 3) if it differs (article 50). A kit's yumemi requirement must fit in one minor (article 51).

**The `yumemi` command.** First time only, set up `~/.yumemi` as a small Gleam package that depends on yumemi, and the command:

```sh
mkdir -p ~/.yumemi/kits ~/.yumemi/src && cd ~/.yumemi
printf 'name = "yumemi_home"\nversion = "0.1.0"\ntarget = "javascript"\n\n[dependencies]\nyumemi = ">= 0.21.0 and < 0.22.0"\n' > gleam.toml
gleam deps download
echo 'yumemi() { set -- "$PWD" "$@"; (cd "${YUMEMI_HOME:-$HOME/.yumemi}" && gleam run --no-print-progress -m yumemi/kit -- "$@"); }' >> ~/.bashrc
```

Then:

```
yumemi kit new <name>            # scaffold a kit in your place
yumemi kit check <name>          # run yumemi's kit checks on it
yumemi kit publish <name>        # check, then push to your own git (origin)
yumemi kit add <name> [--git]    # in a face: add the kit (absolute path, or your origin pinned to a commit sha)
yumemi kit add <url>             # take someone's published kit into your place, check it, then add it
yumemi kit update <name>         # in a face: move a git kit to the kit's current commit
yumemi kit remove <name>         # in a face: drop the kit (your place keeps it)
yumemi kit list                  # your kits, their yumemi requirement, the last check
```

`kit add` writes an absolute path; commit faces that build elsewhere (CI) with `--git`. This `yumemi` command is separate from an app's generated CLI entrance.

**Taking someone else's kit runs its code.** `yumemi kit add <url>` (and `yumemi gear add <url>`) checks the package with the yumemi locked in *that package's own* lock, which means building it: its code runs on your machine before you have read it. Read a kit or gear before you add it from a URL you do not trust. When your app is generated, its own locked yumemi applies the articles again.

**Dependencies by git or path.** A face may depend on a Gleam package by git (`kit = { git = "file://…", ref = "<sha>" }`) or by an absolute or relative path (`kit = { path = "…" }`). The generator copies the face to a temporary build before bundling; local paths are made absolute from the face's own directory and the `.git` of a git dependency is not cached, so neither shape stops the generator. The dependency cache is keyed by the `gleam.toml` of every path dependency, and a build that re-resolves versions is not cached, so a kit edited in place is rebuilt.

## Gears (0.16.0)

A gear is the back's kit: a Gleam package with `[yumemi] gear = true`, kept in your place (`~/.yumemi/gears/<name>/`, each its own git repo) and added to an app by path or by your own git — never Hex (article 53). The commands are the kit's, with `gear` in place of `kit`:

```
yumemi gear new <name>            # scaffold a gear in your place (no targets: it must run on every target)
yumemi gear check <name>          # run yumemi's gear checks on it (articles 54–57, without an app)
yumemi gear publish <name>        # check, then push to your own git (origin)
yumemi gear add <name> [--git]    # in an app: add the gear (absolute path, or your origin pinned to a commit sha)
yumemi gear add <url>             # take someone's published gear into your place, check it, then add it
yumemi gear update <name>         # in an app: move a git gear to the gear's current commit
yumemi gear remove <name>         # in an app: drop the gear (your place keeps it)
yumemi gear list                  # your gears, their yumemi requirement, the last check
```

- **Functions and types only.** `pub const service`, `collection` and `allow` belong to the app (article 54).
- **The target contract only.** A gear's JS imports only files inside the gear, `yumemi/server/target.mjs` and the allow table (`gleam_stdlib`, `gleam_json`, `gleam_time`): no npm, no `node:*`, no `cloudflare:*`, and no `x.env` / `env` / `process.env` reads — read secrets and settings with `x.secret(name)` and `x.vars(name)` (article 56). Packages a gear imports, other than Hex packages and gears, get the same check.
- **No app names.** A gear takes names from the app as arguments: `x.secret(name)`, not `x.secret("API_KEY")` (article 57).
- **Targets.** A gear that needs Workers parts says so with `[yumemi] targets = ["workers"]`, and an app that declares `Lambda` cannot use it (article 55). Such a gear, and a gear's Workers module, may use bindings (`x.env.NAME.get(…)`, `keyFromBinding(x.env.KEK)`); write the binding in one expression from `x.env.NAME` and do not put the whole `x.env` in a variable.

A gear that needs Workers-only parts can still run on both targets with one module per target:

```toml
[yumemi.targets.workers]
module = "egress_do"        # may use bindings and cloudflare:*; holds the adapters of the gear's Durable Objects
[yumemi.targets.lambda]
module = "egress_direct"    # may use node:*
```

The generated Workers shell imports the Workers module and the Lambda shell the Lambda module; nothing else does. Each target module hands its implementation to a shared file of the gear at load time (for example `provide(f)` in `egress.mjs`), and the rest of the gear calls through that shared file. A target module must not import the other target's module, and a shared file must not import a target module; for a `.gleam` module the check covers its `@external` files too (article 86). A relative import that points inside the gear but cannot be traced to one of its files (with `?` or `#`, without an extension, or to a file that is not there) stops too (article 86), since it might reach the other target's module: write the file's path with its extension (`<path>.mjs` for a Gleam module).

From the app, point at a gear's module as `"<gear>:<path>"` (the path from the gear's `src/`, no extension) in `Hook`, `Fetch` and `Pure`. They are loaded by both shells, so they point at the gear's shared files. A path that cannot be read or a missing file is exit 3; a shared hook pointing at one target's module is exit 4 (article 85).

**Durable Objects (0.18.0).** A gear declares its Durable Objects in its own `gleam.toml`, in the Workers table; the app writes nothing in `src/server.gleam`:

```toml
[yumemi.targets.workers]
module = "egress_do"
durable_objects = [
  { class = "MusearchHeavenEgressDo", adapter = "HeavenEgressDoAdapter", methods = ["get"] },
]

[yumemi.targets.lambda]
module = "egress_direct"
```

- **What it means.** `adapter` is a class the Workers module (the table's `module`) exports by name; `class` is the name the shell exports; `methods` are the adapter's methods the Durable Object offers over RPC. The generated Workers shell of every app that uses the gear on Workers imports the adapter and exports `export const <class>=durableObject(<adapter>,[<methods>]);`, in the gears' name order and then the declaration order. The Lambda shell and the other generated files do not name it, and an app that declares only `Lambda` gets none.
- **Where and how (article 55, exit 4).** Only in `[yumemi.targets.workers]`: in `[yumemi.targets.lambda]` or `[yumemi]` it stops, and a gear with only `[yumemi] targets = ["workers"]` declares its module with `[yumemi.targets.workers] module = "…"` first. Each entry has exactly `class`, `adapter` and `methods`; `class` and `adapter` are JS identifiers that start with a capital letter (`[A-Z][A-Za-z0-9_$]*`; the shell's own names such as `handlers`, `database` and `run` all start with a lower-case letter, so the two never meet); `methods` lists one or more JS identifiers, without repeats and without `constructor`; a `class` appears once in the gear and is not also an `adapter`. The Workers module must export the adapter by name (`export class`, `export const` or `export { … }`; `export *` is not followed). `yumemi gear check` runs the same checks.
- **Names in the app (article 85, exit 4).** A `class` must not repeat across the app's gears or equal another gear's `adapter`, and neither `class` nor `adapter` may be `YumemiLive`, `AppSystem` or the class of a `systems` entry; an adapter name must come from one module only.
- **Bindings and Wrangler are the app's**, as for `YumemiLive`: the gear's code reads a fixed binding name (`x.env.HEAVEN_EGRESS_DO`) that the gear documents, and the app's Wrangler config holds the binding and the class registration (an `exports` entry `{"type": "durable-object", "storage": "sqlite"}`, or `new_sqlite_classes` in `migrations`). The generator writes no Wrangler config. The shell exports the class even in an app that does not bind it; Cloudflare creates no namespace for an unregistered class, so that costs nothing.

**Limits of the check.** The checks read the text of the JS. They catch slips, not deliberate detours: a binding reached through a destructured alias, `x['env']`, a spread and similar shapes is not found. Editing a path gear does not change the `input` of `targets.json` and `build.mjs`, and changing a gear's `gleam.toml` (its `durable_objects` included) does not change the hash in the shell's first line. An app's ★ that imports a gear's Workers module directly gets no warning.

## `yumemi/front` ── Elements and attributes (0.12)

A Block, a Layout's Block and the docs page are written with yumemi's own element tree; a ★ module imports `yumemi/front/el`, `yumemi/front/html`, `yumemi/front/attr` and `yumemi/front/css`, and never `lustre` or `sketch/lustre` (the generator stops on that import, exit 4, article 1; a face's `gleam.toml` listing `lustre` / `sketch_lustre` stops too, article 2). There is no exception: interactive Components are written with the same words (below). A `.gleam` file placed by hand under a face's `src/gen/` (one without the `//// GENERATED` first line) is read as ★ and checked the same way. A ★ module may not use `@external` (exit 4, article 4); JavaScript goes in a named escape (below).

```gleam
import yumemi/front/attr
import yumemi/front/css
import yumemi/front/el.{type Element}
import yumemi/front/html

const card = [css.Color(css.Token("ma-color-ink")), css.Space(css.Padding, css.Px(16.0))]

pub fn view(it: In) -> Element {
  html.section(css.class(card), [attr.data("slug", it.slug)], [
    html.h1_([], [el.text(it.title)]),
    html.a_([attr.href(it.link)], [el.text("more")]),
  ])
}
```

- `el.Element` and `el.Attribute` are opaque and take no type parameter. `el.text` / `el.each` / `el.none` / `el.fragment`, the framework words (`el.opener` / `el.closer` / `el.badge` / `el.each_modal` / `el.img` / `el.notice` / `el.dialog` / `el.dialog_opener` / `el.dialog_closer` / `el.stylesheet`) and `el.to_string` (for tests) are public; the rest of `el` is `@internal` and a ★ calling it stops the generator (article 3).
- `html` has 53 tags a business CMS uses, the 8 a document needs (0.13.1: `caption`, `del`, `em`, `h5`, `h6`, `i`, `kbd`, `sup`) plus `svg` / `path`, each as `tag(class, attributes, children)` and `tag_(attributes, children)`, with sketch_lustre's names and argument order. There is no `style`, `script` or `link`.
- `attr` has typed attributes with lustre's names, `data(name, value)`, `aria(name, value)` and `role(attr.Status | ..)`. There is no free-name attribute, no `class` (a class is the tag's first argument, `css.class(styles)`), no `style` and no event.
- Rendering never fails a page: a `data` / `aria` name that is not `[a-z][a-z0-9-]*` drops that attribute (a literal one stops the generator, article 7); `href` / `src` / `action` are dropped unless the scheme is `http`, `https`, `mailto`, `tel` or none (a relative URL); the same attribute written twice keeps the last one (written twice literally in one list stops the generator, article 8); `</` and `<!--` inside the generated `<style>` become `<\/` and `<\!--`. Fragments leave no comment markers, and a `textarea` / `pre` whose text starts with a newline keeps it.
- `el.img(class, src, alt, attributes)` (0.12). `src` is an `el.Src`, made only by the generated `media.src(blob, media.W800)` (`src/gen/media.gleam`, from the app's media table) or `el.static_src("logo.png")` (a file under `priv/static/`: the path must be a string literal, exit 4, and the file must exist, exit 3; article 43). An `attr.src` in `attributes` does not override it.
- `attr.data("yumemi-…", ..)` renders nothing and a literal one stops the generator (article 7): `data-yumemi-*` attributes are the framework's marks (where a button sends, a Component's state, an escape).
- `el.dialog(key, class, attributes, children)` renders `<dialog id="yumemi-dialog-<key>">`; `el.dialog_opener(key, class, children)` / `el.dialog_closer(..)` render buttons with `command="show-modal"` / `command="close"` and `commandfor`. Where the browser has no invoker commands (`HTMLButtonElement.prototype.commandForElement` missing), the client calls `showModal()` / `close()` on their click. A dialog may sit inside an interactive Component's form and hold a send button (a confirmation step). The generated CSS keeps a closed dialog hidden (`dialog:not([open]) { display: none !important }`, also inside an `@layer`), so a Style's `display` on the dialog does not show it closed. Likewise an element with the `hidden` attribute stays hidden whatever `display` its Style gives it (0.14.2: `[hidden]:not([hidden=until-found i]) { display: none !important }`, also inside an `@layer`); `hidden="until-found"` is left to the browser, which hides it with `content-visibility` so find-in-page can open it.
- `el.notice(class)` is the place a Component's After message shows after a reload or a `GoTo` (put it in a Layout Block; article 16 stops when a Component declares a message and the Layout has none).
- `attr.sandbox([attr.AllowScripts, attr.AllowPopups, ..])` (0.16.0) writes an iframe's `sandbox` from typed allow tokens (the 12 that Chromium supports); `attr.sandbox([])` forbids everything. There is no way to pass a raw string. Do not combine `AllowScripts` and `AllowSameOrigin` for a same-origin frame.

### The raw-CSS escape (0.12)

`shell.stylesheets` (below) and `el.stylesheet(el.static_sheet("fonts/mincho.css"))` in a Block load a `.css` file from the face's `priv/static/`. Both are an escape hatch that the generator checks and counts:

- the file must exist under `priv/static/` (exit 3, article 28) and the `static_sheet` path must be a string literal (exit 4, article 31) — a variable piped in or `static_sheet` passed as a function value is not one; `"a.css" |> el.static_sheet` is. At run time a path holding `//`, `\`, `:` or a `..` segment points nowhere (`/`);
- no selector may name generated output — `[data-yumemi-…]`, a generated class `.css-<8 hex>`, a `[class…]` selector whose value holds `css`, or an element whose name starts with `yumemi-` (exit 4, article 29). CSS escapes and spaces inside brackets are undone before the check, and at-rule preludes (`@scope (..)`) are checked too. An interactive Component's own tag (`like-button`) and its `:state()` are fine, and so is reading `var(--yumemi-theme-*)` in a declaration;
- no `@import` (exit 4, article 30);
- the rules are counted per face — each top-level block is one rule, an `@media` block is one, and a file read from two places counts once — in the face's escape line (below).

## `yumemi/front` ── Markdown (0.13.1)

`yumemi/front/markdown` reads Markdown held in the database at run time and draws it with yumemi's elements: a plain view-function Component a Block calls. A face can depend on nothing but yumemi and `el` takes no raw HTML, so the Markdown is read into a tree (`Block` / `Inline`) and built from `html` tags. HTML written in the Markdown stays text and is escaped; there is no raw-HTML path.

```gleam
import yumemi/front/css
import yumemi/front/el.{type Element}
import yumemi/front/html
import yumemi/front/markdown

fn look() -> markdown.Look {
  markdown.Look(
    ..markdown.bare(),
    paragraph: markdown.Part(css.class(style.para), []),
    code: markdown.Part(css.class([css.OverflowX(css.OverflowAuto), css.Spaces(css.Pre)]), []),
    link: markdown.Part(css.class(style.link), []),
  )
}

pub fn view(it: In) -> Element {
  html.article(css.class(style.page), [], [
    markdown.view(it.article.body, markdown.document(), look()),
  ])
}
```

- **What is read is chosen by `Options`.** Three are provided, and any field can be changed (`markdown.Options(..markdown.document(), tables: False)`):
  - `document()` — headings `#`–`######` (h1–h6), paragraphs (lines joined), fenced code with the language name, tables (`|` rows with a `|---|` separator line; `|` inside code and `\|` do not split), quotes (`>`, read as blocks), nested bullet (`-` `*` `+`) and numbered (`1.` `1)`) lists, rules (`---` `***` `___`); inside a line code (`` `x` ``, `<code>x</code>`), `**strong**`, `*emphasis*`, `[links](/relative/too)`, `<https://autolinks>`, `\` escapes and `&lt;` `&gt;` `&amp;` `&quot;` `&#n;`.
  - `post()` — what a user writes in a post: `#` and `##` are level 2, `###` is level 3, paragraphs keep their line breaks (`br`), blank lines are kept and counted (`Blanks(count)`, drawn as that many empty lines), `- ` / `* ` bullets and `1. ` numbers one line each (written at the start of the line), a line of exactly `---` (spaces around allowed) is a rule, and inside a line only `**strong**` and `http(s)` links. Anything else (tables, quotes, code, emphasis, nesting) stays text.
  - `outline()` — a terms-like document: front matter (`---` … `---`, read with `markdown.field(doc, "status")`), lines trimmed, `#`–`###` are levels 1–3, `- ` bullets and `1. ` numbers (the start is not kept), paragraph lines joined with nothing between them, no marks inside a line.
- **Links pass a fence or stay text.** `Links`: `WebLinks` takes only `http://` / `https://` URLs without spaces, `"`, `<` or `>`; `SafeLinks` takes what `attr.safe_url` takes (http, https, mailto, tel and relative URLs); `NoLinks` reads none. A `[text](url)` whose URL does not pass is left as text, so a `javascript:` link never becomes an `<a>`. A link's text may not hold `[` or `]`. `![alt](src)` is not read (no images).
- **The tree is public.** `markdown.parse(text, options)` gives a `Document(meta, blocks)`, `markdown.blocks` the blocks; an app that draws with its own Blocks walks `Heading` / `Paragraph(lines)` / `Code(lang, text)` / `Quote` / `Bullets(items)` / `Numbered(start, items)` / `Table(header, rows)` / `Rule` / `Blanks(count)` and `Plain` / `Strong` / `Emphasis` / `CodeSpan` / `Link(href, label)`. A list item is a list of blocks; a one-line item is one `Paragraph`. `markdown.render(blocks, look)` and `markdown.render_inlines(items, look)` draw a tree, `markdown.inline_text` and `markdown.plain(text, options)` give the text without marks (`plain` keeps the line count and order, drops rule lines and keeps a number's `1. `; for excerpts), `markdown.rule(line, options)` tells a rule line.
- **How it is drawn is chosen by `Look`.** Each kind of element takes a `Part(class, attributes)`; `bare()` gives none. `heading` is a function of the level, `code_frame` / `table_frame` wrap the `pre` / `table` in a `div` when `Some`, `link` carries e.g. `attr.rel("nofollow ugc noopener")`, and `spaces: KeepSpaces` keeps leading spaces and runs of two or more as U+00A0 (`CollapseSpaces` leaves the text as is). The heading tag follows the level (`h1`–`h6`); a numbered list that does not start at 1 puts the start on its first `li` as `value`; a code block's language goes to `data-lang` on the `pre`; header cells get `scope="col"`; emphasis is `em`; a list item whose first block is a paragraph has the paragraph's text directly in the `li`. There is no syntax highlighting.
- The code that reads and draws is the same in the Worker and in an interactive Component's client bundle. In node, a 29,000-character document (`gleam-for-php-users`) is read and drawn in about 48 ms.
- **Text from writers who are not trusted can be drawn on every request.** Reading takes time linear in the text: an opening mark that never closes (`[`, `` ` ``, `**`, `<code>`, `<http`) or a link whose URL fails the fence is not re-read up to the end of the line for every mark, and long runs of spaces inside a line do not slow it down. Quotes and list items nest at most 16 deep (`document()`; `post()` and `outline()` do not nest); a deeper `>` or list marker stays text. In node, 30,000 characters of such text (a line of 30,000 `[`, 7,500 code spans, 30,000 nested `>`, unclosed `<code>` / `<http`, a list nested 170 deep) are read and drawn with each of the three readings in at most 40 ms on the first call of a fresh process (2–15 ms once warm), with no stack overflow. A table whose output is ten times the text (one row of 15,000 cells) takes about 100 ms on a first call.

## `yumemi/front` ── Interactive Components (0.12)

An interactive Component is a `src/components/<name>.gleam` module with a few constants and a view that takes Args and returns elements. There is no `update`, no State, no Event and no lustre: the state lives in the form's controls and in the element's custom state (`:state()`), and the generated client runtime (`yumemi/front/interactive.mjs`) moves it.

```gleam
import gen/live/article_publish as publish
import gen/live/article_create as create
import gen/route
import gen/service
import gleam/option.{None, Some}
import yumemi/front/css
import yumemi/front/el.{type Element}
import yumemi/front/html
import yumemi/front/live

pub const calls: List(service.Service) = [service.ArticlePublish, service.ArticleCreate]

pub const after_send: List(#(service.Service, live.After(route.Route))) = [
  #(service.ArticlePublish,
    live.After(ok: live.GoTo(route.ArticleArgSlug, notice: Some("Published")), error: live.Stay)),
  #(service.ArticleCreate, live.After(ok: live.ReloadPage(notice: None), error: live.Stay)),
]

pub fn view(p: publish.Args, c: create.Args) -> Element {
  html.div_([], [
    html.input_([publish.bind(publish.Slug, p.slug)]),
    publish.send(css.class([]), [el.text("Publish")]),
    el.dialog_opener("copy", css.class([]), [el.text("Copy")]),
    el.dialog("copy", css.class([]), [], [
      html.input_([create.bind(create.Slug, c.slug)]),
      create.send(css.class([]), [el.text("Create")]),
    ]),
    publish.when(publish.Refused(publish.AlreadyPublished), [el.text("Already published")]),
    publish.when(publish.Succeeded, [el.text("Version "), publish.out(publish.OutVersion)]),
  ])
}
```

- **`calls`** lists one or more Services (constructor literals, no repeats; article 10). An attached upload route goes in the same list as `front.Entry(api.BlobCopy)` (the list's type is then `List(front.Target(service.Service, api.Attached))`); `pub const target` is gone.
- **`view`** takes each Service's `Args` in `calls` order, plus an optional last `with: With` (article 11). `With` is a record in the same module: display values the placing Block passes once at render time (labels, choices). It is not state, never reaches the browser as data, and may not hold a live type, an `el.Element`, an `el.Attribute` or a function (article 22) — nor through an unqualified import (`el.{type Element}`), a record of the same module held in a field (`List(Item)` with `Item(icon: el.Element)`) or a type alias (`pub type Icon = el.Element`).
- **`after_send`** has one `#(Service, live.After(ok:, error:))` per *write* Service in `calls` (missing: exit 3; for a read Service or twice: exit 4; article 12). `live.Then` is `Stay`, `ReloadPage(notice)` or `GoTo(route.<Page>, notice)`. `route` is the face's closed enum of Pages (`src/gen/route.gleam`). A `GoTo` path's holes are filled from the Service's Out fields of the same name (article 15); an `error:` `GoTo` must name a Page without holes, since a failure body is not an Out (exit 4, article 15). A `notice` shows once in the Layout's `el.notice`.
- **`reloads`** (optional): `live.Reloads(read: service.<Read>, on: [<read>.<Field>, ..])` calls the read Service again when one of those controls changes (article 17). If the read's Out has no `List`, the runtime calls it and fills its `out` spans (an earlier call is aborted). If it has one, the runtime moves to the same Page with the field in the query (`?<field>=…`), replacing the history entry, keeping the scroll and the focus; the placing Block renders the rows.
- **The generated live module** (`src/gen/live/<service>.gleam`) gives `Args`, `Field`, `Error`, `When` (`Idle`, `Waiting`, `Succeeded`, `Failed`, `Refused(Error)`; `Failed` shows for a failure the Component has no `Refused` branch for, so a refusal it branches on beside its `when(Failed, ..)` never also shows the generic failure branch, and one it does not branch on still shows `Failed`; a `Refused` branch nested inside the same Service's `when(Failed, ..)` is hidden with it, so it does not count — that refusal shows both texts, the generic one around the specific one; `Error` has the Service's `Error` constructors plus `DeclarationMissing` / `ConsentMissing` when its `requires` has `Declared` / `Consented` or `ConsentedFor` — the 403 `declaration_missing` / `consent_missing` — and `DeclarationMissing` for an attached route with `NeedsDeclared`), `Slot` (`Out<Field>` for each non-list Out field) and `bind(field, value)` (name `<service>.<field>`, plus `minlength` / `maxlength` / `required` / `pattern` from the value type's Spec; on a `textarea` with no children the value is rendered as its content, since a browser ignores a textarea's `value` attribute), `bind_check`, `bind_choice`, `bind_file` (a Blob field: the runtime uploads the chosen file to `/api/blobs` and puts its key in the Args), `when(state, children)` (a `<span>` with `display: contents`, so it may sit inside a `<p>`), `out(slot)` and `send(class, children)`.
- **Args are typed.** Each `Args` field has the Gleam type the Service's Args field has on the wire: `Bool`, `Int`, `Float`, `Option(..)` and `List(..)` as they are, and `String` for every other scalar (value types, ids, enums, dates — the back reads them as text). A Block writes initial values in that type — `create.Args(slug: it.slug, tags: ["news"], note: None)`, never `tags: "[\"news\"]"` or `"true"` — and the generated `args_json` writes the JSON. A Service whose Args field is a record, a tuple, a `Dict` or a `List` of non-scalars cannot be in `calls` (exit 4, article 11).
- **No chaining on the client.** One send button calls one Service; the runtime drops a submit without a send button and ignores Enter in a control of another Service. A Component may not import the live module of a Service outside `calls` (article 19), every Service in `calls` must be sendable (a write needs a `send`, a read a `send` or `reloads`; a list read may not have a `send`; article 20), and an `out` may not sit inside `textarea` / `select` / `option` (article 21; the generator follows pipes, `let` variables and functions of the same module, and the runtime never writes a read's result into an `out` inside those controls). Combine Services on the server, in one Service.
- **Placing it.** A Block calls the generated `src/gen/interactive.gleam`: `interactive.article_manage(publish.Args(slug: it.slug), create.Args(..))`. The Component renders on the server inside its tag (`<article-manage data-yumemi-island data-yumemi-args="…"><form method="dialog"><fieldset>…`), in light DOM, with the same generated class names and page `<style>` as a Block; JavaScript adds no style. There is no send without JavaScript: the form's `method="dialog"` makes a submit the runtime does not take (no JavaScript, still loading, or a script error) send nothing — a form without a method would put the body in the URL — and inside a dialog it only closes the dialog. A ★ form (`html.form`, e.g. a `GET` pager) keeps the method it is written with. A Component may not sit inside a ★ form (exit 4, article 44): HTML drops a form inside a form, so the Component's controls would belong to the ★ form and be sent with its method — through a `GET` form, in the URL. The generator follows pipes, `let` variables and functions, also those of other modules that place a Component; put the Component beside the form. The tag is the module name with `_` → `-` and must be a custom-element name not starting with `yumemi-` (that prefix belongs to the runtime's elements such as `yumemi-escape`; article 18); a Component may not place another one.
- **State.** The runtime sets `waiting` and `sent-<service>` while a call runs (the fieldset is disabled and `aria-busy="true"` for a send, not for a single-value reload), then `ok` or `error` (+ `refused-<code>` for a code the live module's `Error` names, and `failed` unless the Component holds a `when` branch for that refusal outside the Service's `failed` branch). Where `ElementInternals.states` is missing it writes the same names to `data-yumemi-state`; the generated CSS hides `when` branches both ways (`@supports selector(:state(x))` and its negation). A Block's or Component's Style can react with `css.State(css.Waiting | css.Succeeded | css.Failed, ..)`; `css.Failed` follows `error`, so unlike the live module's `Failed` it also matches a refusal the Component branches on.
- `pub fn app` in a Component stops the generator (exit 4, article 9). The 0.11 shape (`app()`, `view(it: State)`, `after_send: live.After` with two values, `reloads: List(#(Field, Service))`) no longer compiles.

## `yumemi/front` ── Named escapes (0.12)

JavaScript a page needs and yumemi has no word for goes in `src/escapes/<name>.mjs` (`[a-z][a-z0-9_]*`, article 6) and nowhere else under `src/` (exit 4, article 5). The file exports `mount(element)` (exit 3 when it does not), which may return a function to call when the element leaves.

```js
// src/escapes/chat_socket.mjs
export function mount(element) {
  const socket = new WebSocket(element.dataset.url);
  return () => socket.close();
}
```

The generator writes `src/gen/escapes.gleam` with one function per file, `escapes.chat_socket(attributes, fallback)`, which renders `<yumemi-escape name="chat_socket" …>fallback</yumemi-escape>`; the fallback shows without JavaScript. The client bundles the files and mounts each element when it connects (also after client navigation) and unmounts it when it leaves. An escape may sit inside an interactive Component and write its controls.

**The escape line.** Per face the generator prints one warning (exit 0, also in `_diagnostics.txt`) counting every escape hatch: `[exit 0 warning] <face>: escape hatches — <kinds> escape kinds at <calls> places (<n> inside interactive Components), raw CSS in <files> files with <rules> rules, <n> ToService counting sinks`.

**Uploading from an escape (0.16.0).** The second argument of `mount(element, yumemi)` also carries `yumemi.upload(file)`, which uploads a `File` or `Blob` to the runtime's blob route and resolves to its key. When the upload fails it rejects with an `Error` that carries the response `status` (for example `415` when the blob route refuses the content type). Escapes and kit escapes (`<kit>.<name>`) use it instead of writing the upload route themselves. Faces without escapes are generated as before.

## `yumemi/front` ── Shell: the home screen, the service worker and the stylesheets (0.11.12, 0.11.15)

A face's `src/shell.gleam` holds the constants the generator puts in every page's `<head>`. `lang`, `title` and `theme` are required (as before; from 0.12 `theme` is `pub const theme: theme.Defaults = theme.Defaults(background: "#FAF7F0", text: "#3D2419", accent: "#A93632", background_image: None)` — the three colours are `#rrggbb` literals, exit 4 otherwise, and `background_image` is `None` or `Some("<path under priv/static>")`, exit 3 when the file is missing; article 26). Five more are optional `String` constants; each one that is present adds one element after the `<title>`, in this order, and a shell without them generates exactly what 0.11.11 did:

| Constant | Goes out as |
|---|---|
| `manifest` | `<link rel="manifest" href="..">` |
| `theme_color` | `<meta name="theme-color" content="..">` |
| `icon` | `<link rel="icon" href="..">` (the favicon) |
| `apple_touch_icon` | `<link rel="apple-touch-icon" href="..">` |
| `service_worker` | the generated `priv/static/_yumemi/client.mjs` calls `navigator.serviceWorker.register("..")` once when it loads |

`stylesheets` (0.11.15) is an optional `List(String)` constant: one `<link rel="stylesheet" href="..">` per item, in list order, after the elements above. From 0.12 each file is checked and counted as the raw-CSS escape (above). Put the face's site-wide stylesheets here rather than in a Block: a `<link>` in `<head>` holds the first paint until it has loaded, and client navigation keeps it (see Client navigation below), where a `<link>` in `<body>` is rebuilt — and revalidated — on every navigation. An empty list adds nothing.

```gleam
pub const manifest: String = "/manifest.webmanifest"
pub const theme_color: String = "#A93632"
pub const icon: String = "/favicon.svg"
pub const apple_touch_icon: String = "/apple-touch-icon.png"
pub const service_worker: String = "/sw.js"
pub const stylesheets: List(String) = ["/brand/tokens.css", "/brand/site.css"]
```

- The files themselves (the manifest, the icons, `sw.js`) are the face's static assets under `priv/static/`; the generator only links them.
- The registration does nothing where `navigator.serviceWorker` is missing, and a failed registration is swallowed (the page keeps working). Client navigation does not reload `client.mjs`, so it registers once per page load. A face without interactive Components or escapes gets a `client.mjs` that only registers the worker (and the page loads it); a face with none of them gets no `client.mjs`, as before.
- Client navigation keeps the `<head>` elements the next page also has and swaps the rest, so each element stays exactly once after a navigation.
- A constant that is present but is not a non-empty `String` constant (another type, or `""`) stops the generator like a missing `title`: exit 3, `<face>/src/shell.gleam: <name>: write it as a non-empty String constant`. For `stylesheets` the same holds when it is not a list literal of non-empty strings: `<face>/src/shell.gleam: stylesheets: write it as a constant List of non-empty Strings`.

## `yumemi/front` ── Client navigation (0.11.4, 0.11.15, 0.12)

The generated client calls `yumemi/front/navigate.mjs`'s `start({routes, csp})`. `routes` lists every Page route of the face; `csp` maps each route of a gate `frame_src` Page to the `content-security-policy` value the gate sends with it (`frame-src https://<host> ..` from the entry's `frame_src` hosts). A face without such Pages gets no `csp` key, exactly as in 0.11.14.

Since 0.12 the browser's [Navigation API](https://developer.mozilla.org/en-US/docs/Web/API/Navigation_API) does the browser's part: it reports the navigation (`navigation`'s `navigate` event), keeps history, restores scroll, resets focus, aborts a superseded navigation and handles fragments. `navigate.mjs` takes a navigation with `event.intercept()` and does the rest: the fetch, the swap check, the head diff, the stylesheet wait, the body swap, and the pageview mark. Interactive Components and escapes in the new body start by themselves: their custom elements are defined once, and each connects when the body is inserted (0.12 has no `boot`).

- **Which navigations.** A push or replace the user started (a link, a GET form) and a back / forward within the document, from a routed Page to a routed Page, whose destination has the same CSP as the Page that loaded the current document (both none, or the same value). A CSP header only takes effect on a page load, so a link to a Page with another CSP — or from a Page without one to a Page with one — is a page load, and the destination's policy holds. The browser handles everything else as it would without `navigate.mjs`: modified clicks and `target` (another tab), `download`, POST forms, other origins, a fragment within the page, navigations a script starts (`location.assign`), a plain `location.reload()`, and links to unrouted paths. A back / forward within the document to an unrouted entry is taken and reloaded as a page load, so the URL and the page never disagree.
- **Without the Navigation API** (Baseline 2026: Chrome 102, Firefox 147, Safari 26.2) `start` does nothing: every link is a page load, and so is reload after a write.
- **Which responses.** One fetch with `x-yumemi-navigate: 1` (the gate, the adult declaration and the session go through the server as before), aborted with the navigation's `signal`. A same-origin redirect (a gate's 302, e.g. to `/enter`) is followed (`redirect: "follow"`, `mode: "same-origin"`, 0.14.7) and its final URL is opened as a page load instead of being swapped in, keeping the original `#` (a `#` in `Location` is not visible to `fetch`): the server sees the original URL once and the final URL twice. A redirect to another origin fails the fetch before the request leaves, and falls back like the cases below. It falls back to a page load of the destination on a non-200 (except a face's failure page, below), a non-HTML body, a `content-security-policy` header that differs from the route table's value for that Page (or is present where the table has none, or missing where it has one), or a page with scripts other than the client. The URL has already changed by then, so the fallback is `location.replace` (no extra history entry); the server sees the same GET twice.
- **The head.** Elements whose `outerHTML` is the same in the current and the next `<head>` stay where they are (a stylesheet is not re-requested); the others are removed or inserted at the next page's positions, so the order follows the next page. The client script stays.
- **Stylesheets load before the body changes.** A stylesheet new to `<head>`, and a copy (in `<head>`, marked `data-yumemi-hold`) of each stylesheet that only the next page's `<body>` links (an article's font CSS, say), is inserted with `media="not all"` and awaited (load or error, at most 3 seconds); then its `media` is restored, the old head elements leave and the body is swapped. A copy is removed once the body's own `<link>` has loaded. The old page stays on screen meanwhile, so no unstyled page shows; the swap waits for those downloads.
- **Scroll and focus** follow `intercept()`'s defaults once the new body is in: a push goes to the fragment or the top, back / forward return to the position the entry was left at; focus moves to the `autofocus` element or `<body>`. Reload after a write is taken with `scroll: "manual"` and keeps the current position (the reload default would go back to the top, since the entry's position is only saved when leaving it).
- **A same-document change during a fetch.** If a fragment link or `history.pushState` / `replaceState` aborts the fetch of the next page, and no newer navigation was taken, the current URL is reloaded (`location.reload()`), so the URL and the page never disagree.
- **History a script pushed.** Back / forward to an entry a script pushed on the current page (an escape's `history.pushState`) is left to the browser: the page is not refetched, a Component keeps its state, and no pageview is counted. 0.12's interactive Component runtime itself never pushes history (a list `reloads` replaces the entry).
- **Runtime navigations.** A Component's `GoTo` and a list `reloads` call `navigate.go(href, {replace, keep, count})`, which `navigate.mjs` takes like a user's push (a list `reloads` replaces the entry, keeps the scroll and puts focus back on the same control).
- **A list `reloads` is not a pageview.** It refetches the page because a field changed, not because the user navigated, so it passes `count: false`: the navigation's `info` carries `count: false` and the pageview sender skips it (and, if it falls back to a page load, skips that load once, by a mark kept for 10 seconds under the session key `yumemi:uncounted`). A `GoTo` is counted as `spa`.
- **Reload after a write.** A Component's After `ReloadPage` calls `navigate.reload()`: on a routed Page it calls `navigation.reload()` with a mark and takes that reload, refetching the current URL the same way (no history entry, scroll kept); otherwise, or without the Navigation API, it reloads the page.
- **Pageviews: the mark only.** For the navigation fetch the gate puts `<meta name="yumemi-pageview">` in `<head>`. `navigate.mjs` does not post pageviews (0.11.4 to 0.11.15 did); it replaces the mark on every swap, so when `navigation` fires `navigatesuccess` the document holds the next page's mark and never the previous page's. A pageview sender reads the mark there and the kind from `navigation.transition.navigationType` (`push`, `traverse`, `reload`). `navigatesuccess` also fires for a same-document navigation `navigate.mjs` does not take (a fragment within the page, `history.pushState` / `replaceState`); `navigation.transition` is then `null` and the current page's mark is still in the document, so a sender counts only when `navigation.transition` is not `null`. `start` no longer takes `pageview`.
- **No `yumemi-navigated` event.** Listen to `navigation`'s `navigatesuccess` instead (0.11.4 to 0.11.15 dispatched `yumemi-navigated` on `document`).

## `yumemi/front` ── The failure page (0.14.3)

A face may declare one **failure page**: a plain `Page` in `<face>/src/failure.gleam`.

```gleam
pub const page: Page(service.Service, blocks.Block) = Page(
  of: None,
  layout: layout.main,          // the face's Layout: frames the failures after the gate (not the gate's own)
  theme: None,
  vars: [Var("failure", Failure)],
  sp: Frame(areas: [..], placements: [Fixed(area: "page", block: blocks.FailureNote, cell: Flow)], ..),
  pc: None,
  tablet: None,
)
```

Then the generated shell and gate answer a request that wants a page, and fails, with that page, **keeping the original status code**. A face without `src/failure.gleam` gets yumemi's standard failure page instead (0.19.0, below).

- **`Failure`** is a new variable source, allowed only on the failure page. Its value is a String: `"forbidden"` (401, 403), `"not_found"` (404, 405, 410 and any other 4xx) or `"unavailable"` (5xx and exceptions). One Block reads it and words the page; the status stays on the response.
- **What the failure page may hold** (article 45; the generator stops with exit 4, or exit 3 when `src/failure.gleam` has no `pub const page: Page(..)`): `of: None`; `Fixed` placements only (no `Widget`, no `Live`), whose Blocks read no Service (`In = Nil`); Page vars `Failure` and `CurrentRoute` only (`CurrentRoute` is `""` there). `Origin` and `AuthOrigin` come from the Layout, as on any Page. `Failure` anywhere else (a Page, the Layout) stops the generator. On a face with a failure page the Layout's `Fixed` Blocks may not read a Service either (put a read in a `Widget`). So the page can be drawn from any URL's failure without the API.
- **The gate's failures have no frame.** A failure the gate returns (the session read's 503 / 404 / 403, `Admitted`, `Deny`, and an unmatched path stopped by an `Every` rule) is drawn without the Layout: only the failure page's own `Fixed` Blocks (wrapped in `<div data-yumemi-failure="bare">`), and the Layout's Widgets are not read. The gate has not yet let the requester in, so they do not see the face's bars and navigation. Failures after the gate (the shell's reads, exceptions, an unmatched path for someone the gate let through) keep the Layout.
- **The Layout's Widgets are read** (failures after the gate), and a Widget whose read fails (any non-2xx, an exception, a body the decoder refuses) is simply not drawn: when the API is down the page still shows, with the Layout's static parts and the page's own content.
- **Which requests get the page.** `GET` or `HEAD`, without `x-yumemi-block`, with `sec-fetch-dest: document`, or `text/html` in `accept`, or `x-yumemi-navigate` (the client navigation's fetch). Every other request (the fragment answer, assets, an island's or a test's `fetch`, a `POST`) gets the plain text as before (`forbidden`, `not found`, `unavailable`, a gate `Deny`'s body).
- **Which failures.** The shell's: the root read's 403 / 404 / other 4xx / 5xx, a session read's 5xx, a `Session` variable without a subject (401), a path no Page matches (404). The gate's: `Admitted` and unknown checks (403), the session read's 404 / 5xx / other, and `Deny(status, body)` (the page with `Deny`'s status; the body stays for requests that do not want a page). Redirects stay redirects.
- **Exceptions.** On a face with a failure page, `renderPage`, `renderBlock` and the reads' decoders run inside a `try`: an exception is logged (`yumemi shell: render error`) and becomes a 500 `unavailable` (the failure page for a page request, the plain text for the fragment answer) instead of the Worker's exception page.
- **No loops.** If the failure page itself cannot be drawn (an `Origin` env var is missing, the render throws), the plain text goes out. The failure page is never wrapped in another failure page, and a missing env var's name never reaches HTML.
- **Paths no Page matches meet the gate.** On a face with a failure page, a page request for an unmatched path goes through the checks of every gate `Rule` whose `pages` include `Every` (their `except`, `Exact` and `Prefix` are about routes and are not looked at). So a face that admits only its own users sends everyone else to sign-in (or its own refusal) rather than showing them its Layout around a 404. Faces without a failure page are not changed: an unmatched path still skips the gate.
- **The response.** `content-type: text/html`, `cache-control: no-store`, `x-yumemi-failure: <status>`, and the route's `content-security-policy` when the URL matches a Page with one (also when the gate refused). For a path no Page matches, the `content-security-policy` of the `Csp` declarations whose `pages` include `Every`. The pageview mark is not added (only 200s carry it).
- **Client navigation.** `navigate.mjs` swaps in an HTML response that carries `x-yumemi-failure` as it would a 200 (same CSP check, same `swappable` check), so a link to a missing page shows the failure page in place (with the Layout's bars and navigation after the gate, without them for the gate's refusal) with one request, and back / forward work as for any page. Faces without a failure page never send the header.
- **For the face's own entry.** The generated `src/gen/shell.mjs` exports `failure(request, env, status)`, which returns the failure page for a page request and the plain text otherwise; an entry that answers some paths itself can use it instead of its own plain text.
- **Generated output.** A face with a failure page gets `src/gen/load/failure.gleam` (no fragment functions), a `failureSpec` and the failure runtime in `src/gen/shell.mjs`, the gate's failure path in `src/gen/gate.mjs` (`serve(dispatch, failure)`, `plain`, `isPlain`, `wantsPage`, `cspUnmatched`), `render_bare` in the failure loader, and the page's grid in `style.css`. The route table, the gate's tables and the fragment answer are unchanged.

### The standard failure page (0.19.0)

A face **without** `src/failure.gleam` answers a request that wants a page, and fails, with yumemi's standard failure page, **keeping the original status code**. Before 0.19.0 it answered with plain text (`not found`, `forbidden`, `unavailable`), and an exception showed the Worker's exception page.

- **What it shows.** One dark page in English: the yumemi logo (the mark and the name, as inline SVG), the status code, its reason phrase (`404` / `Not Found`, `Client Error` / `Server Error` for codes without one) and one sentence by kind: "You do not have access to this page." (401, 403), "This page is not available right now. Please try again later." (5xx and exceptions), "This page could not be found." (every other 4xx). No path, no env var name, no `Deny` body, no link.
- **Nothing is loaded from outside.** The CSS is in a `<style>` element, the logo is SVG inside the HTML, the text uses the system font, and there is no script. The response says so too: `content-type: text/html; charset=utf-8`, `cache-control: no-store`, `content-security-policy: default-src 'none'; style-src 'unsafe-inline'`. For a failure after the gate on a URL whose Page has a `Csp`, the gate puts that route's policy instead, as on any page of that route (it allows the inline style and SVG as well); the gate's own failures keep the page's policy.
- **The same page before and after the gate.** It uses neither the face's Layout nor the API, so the gate's failures (the session read's 503 / 404 / 403, `Admitted`, `Deny(status, body)`) and the shell's (the root read's 403 / 404 / other 4xx / 5xx, a path no Page matches, exceptions) show the same page with their own status.
- **Which requests get it.** The same line as the failure page: `GET` or `HEAD`, without `x-yumemi-block`, with `sec-fetch-dest: document`, `text/html` in `accept`, or `x-yumemi-navigate`. Every other request (the fragment answer, assets, an island's or a test's `fetch`, a `POST`) gets the same plain text as 0.18, with the same status and body. Redirects stay redirects.
- **Exceptions.** `renderPage`, `renderBlock` and the reads' decoders run inside a `try` on every face now: an exception is logged (`yumemi shell: render error`) and becomes a 500 — the standard page for a page request, the plain `unavailable` for the fragment answer and other requests.
- **Paths no Page matches still skip the gate**, as in 0.18 (the failure page's `Every` rule exists to hide the face's Layout; the standard page has none).
- **Client navigation.** The standard page carries no `x-yumemi-failure` and no client script, so `navigate.mjs` does not swap it in: a link to a page that fails reloads that URL, and the browser shows the standard page with its status. Going back from it changes the URL to the previous page; since the standard page runs no script, the browser does not reload the previous page by itself (as with 0.18's plain text) until the page is reloaded.
- **For the face's own entry.** `src/gen/shell.mjs` exports `failure(request, env, status)` on every face: the standard page for a page request, the plain text (`forbidden`, `unavailable`, `not found`) otherwise.
- **Your own words, your own language.** The standard page is English only. A face that needs another language, its own Layout around failures, or its own wording writes `src/failure.gleam` (above); apart from comment lines, its generated files are the same as 0.18, byte for byte.
- **Generated output.** The generator's comments are English from 0.19.0, so every generated file that has comments changes in its comment lines (the SQL comments inside the strings of `src/gen/sql.mjs` too): the first line ends `— do not edit` instead of the Japanese words, and the first line of `db/framework/*.sql` changes with its `[sha256:…]` (taken from the whole DDL text). Apart from comment lines, only `src/gen/shell.mjs` and `src/gen/gate.mjs` of a face without `src/failure.gleam` change. The shell imports `yumemi/front/standard_failure.mjs` (on the server; it is not bundled into `client.mjs`), and the gate gets `serve(dispatch, failure)`, `plain`, `isPlain` and `wantsPage`. The first line's hash, the route table, the gate's tables, the fragment answer, `client.mjs`, `style.css` and the back are unchanged, apart from a Lambda app's `src/gen/targets.json` (its descriptions are English), `src/gen/build.mjs` and `src/gen/shell.lambda.mjs`, which carry hashes of generated files (the input hash, and in the shell's statics table the hash of `style.css`).

## `yumemi/front` ── Page theme: where the colours come from (0.11.13, 0.12)

`Page(.., theme: Some(name), ..)` paints the page with a `yumemi/front/theme.PageTheme` read on the server; `theme: None` paints the shell's `theme` defaults only.

```gleam
// yumemi/front/theme
pub type PageTheme {
  PageTheme(background: Option(color.Color), background_image: Option(blob.Blob),
            text: Option(color.Color), accent: Option(color.Color))
}
```

- **Colours are a type.** `yumemi/front/color.Color` is opaque: `color.parse` accepts `#` and six hex digits only (`"#fff;}</style>"` is an `Error`), and the output is rebuilt from the parsed digits (lower case). An Entity or a Service `Out` holds `theme.PageTheme` (or `color.Color`) directly; the face copies (`src/gen/out/*`) keep yumemi's types instead of `String`, and the back's codec reads a stored colour with `color.parse`.
- **Output:** four custom properties on `body` — `--yumemi-theme-bg`, `--yumemi-theme-bg-image` (`url("..")`, the URL built by the app's `media.url(blob, media.W1600)` as before), `--yumemi-theme-text`, `--yumemi-theme-accent` — and, on a page with a background image, `data-yumemi-theme-image` on `body`. A ★ reads them with `css.Theme(css.ThemeBackground | ThemeText | ThemeAccent)` and `css.State(css.ThemeImage, ..)`, never by name.
- **Which Service and where in its `Out`:** unchanged from 0.11.13 — the first source whose `Out` reaches a `PageTheme` through labelled record fields (through `Option`, records and aliases), `name` choosing the last field's label — except that the field must be yumemi's `theme.PageTheme` (an app type that is merely called `PageTheme` is not taken). When no source of a `theme: Some(name)` Page reaches one, the generator stops (exit 4, article 27).

## `yumemi/front` ── Style (0.11.10)

`yumemi/front/css`'s `Style` is the typed vocabulary a Page / Area / component carries; `yumemi/front/sketch_css` maps it to CSS (sketch classes; from 0.12 a class name is a hash of the rendered CSS, so the same Style gets the same name in node, the Worker and a minified bundle, and an interactive Component's Style lands in the page's `<style>` like a Block's). `css.class(styles)` makes the `Class` a tag takes. Every word also works inside `State(Hover / Focus / FocusVisible / HoverCapable / Disabled / Current / Waiting / Succeeded / Failed / ThemeImage, ..)` and `Responsive(SP / PC / Tablet, ..)`.

Colours are a closed type, `css.Paint` (0.12; before, a string passed straight through):

| Paint | CSS |
|---|---|
| `Hex("#a1b2c3")` | the hex, lower case — a string literal of `#` and six hex digits (exit 4 otherwise, article 23) |
| `Token("ma-color-ink")` | `var(--ma-color-ink)` — the name is `[a-z0-9-]+` (exit 4 otherwise, article 24) |
| `Theme(ThemeBackground / ThemeText / ThemeAccent)` | `var(--yumemi-theme-bg)` / `-text` / `-accent` (Page theme, above) |
| `Mix(a, b, percent)` | `color-mix(in oklab, a percent%, b)` — `percent` 0–100 (exit 4 otherwise, article 25) |
| `Transparent` / `CurrentColor` | `transparent` / `currentcolor` |

| Style | CSS |
|---|---|
| `Color(value)` | `color` |
| `Background(value)` | `background-color` |
| `Border(edge: AllEdges / TopEdge / BottomEdge / LeftEdge / RightEdge, width, style: Solid / Dashed / Dotted, color)` | `border` / `border-top` (0.12) / `border-bottom` (e.g. the 2px tab underline), and (0.13.1) `LeftEdge` / `RightEdge` — `border-left` / `border-right` (a heading's side band, a quote's rule) |
| `TextAlign(align: TextStart / TextCenter / TextEnd)` | (0.12) `text-align: start / center / end` |
| `Center` | (0.13.1) `margin-left: auto; margin-right: auto` — centres a box in its parent; pair it with `Space(MaxWidth, ..)` for a reading column. The vertical margins are left alone |
| `OverflowX(overflow: OverflowAuto / OverflowHidden / OverflowVisible / OverflowScroll)` | (0.13.1) `overflow-x` — `OverflowAuto` lets a wide table or code block scroll sideways inside the text column |
| `Spaces(white_space: SpaceNormal / Pre / PreWrap / PreLine / NoWrap)` | (0.13.1) `white-space` |
| `Slant(slant: Upright / Italic)` | (0.13.1) `font-style: normal` / `italic` |
| `Outline(width, offset, color)` | `outline-style: solid` / `outline-width` / `outline-offset` / `outline-color` — the focus ring, inside `State(FocusVisible, ..)` (0.11.14; `State(Focus, ..)` also keeps it after a tap) |
| `Space(property:, value:)` | `margin` / `padding` / `gap` / `width` / `height` / `border-radius`, and (0.11.7) `min-width` / `min-height` / `max-width` |
| `Text(family:, size:, weight:, line_height:)` | `font-family` (`System` / `SansSerif` / `Serif` / `Monospace`, or `Named("var(--ma-font-ui)")` / `Named("\"Noto Sans JP\", sans-serif")`; each comma-separated `Named` item must be `var(--<name>)`, a quoted family name or bare words of `[A-Za-z0-9_-]`, else the value is `unset`), `font-size`, `font-weight` (`Normal` 400 / `Medium` 500 / `SemiBold` 600 / `Bold` 700), `line-height` |
| `Crop(fit: Cover / Contain / Fill / ScaleDown / FitNone, ratio: Ratio(w, h))` | `object-fit` and `aspect-ratio` |
| `Sizing(box: BorderBox / ContentBox)` | (0.11.8) `box-sizing` — `BorderBox` counts padding and border inside `width` / `min-height`, so an input or an `<a>` button with `min-height: 48px` and padding stays 48px |
| `Marker(marker: NoMarker)` | (0.11.8) `list-style: none` — drops the `ul` / `li` bullet (clear the indent with `Space(Padding, Px(0.0))`) |
| `Decoration(line: NoDecoration / Underline)` | (0.11.8) `text-decoration: none` / `underline` — e.g. a row link without the underline, underlined again inside `State(Hover / Focus, ..)` |
| `Wrap(wrap: Anywhere / BreakWord / WrapNormal)` | (0.11.10) `overflow-wrap: anywhere` / `break-word` / `normal` — `Anywhere` breaks a long URL or an unbroken word at the line's width, so the row's `scrollWidth` stays its `clientWidth` (it also lowers the min-content width, so the word does not widen a flex / grid item); `BreakWord` breaks it too but keeps the min-content width |
| `State(FocusVisible, styles)` | (0.11.14) `:focus-visible` — the focus ring for keyboard focus only. `Focus` (`:focus`) also matches after a tap or a click, so a ring put there stays on a tapped button; put the ring here instead |
| `State(HoverCapable, styles)` | (0.11.14) `@media (hover: hover) { .class:hover { .. } }` — hover on devices that can hover (a mouse). On a touch screen `:hover` stays true after a tap, so a `Hover` background stays on the tapped button; this one is not applied there. Same specificity as `Hover` (the class plus `:hover`), so it beats the class's own background. Inside `Responsive(at, ..)` it becomes one media, `@media (<at>) and (hover: hover)` |
| `State(Current, styles)` | (0.11.9) `[aria-current]:not([aria-current="false"])` — the item that is where the user is (`aria-current="page"`, also `step` / `location` / `true`). Mark the nav item with `aria-current` (a Layout block learns the page from `CurrentRoute`, below) and give it e.g. the 2px underline with `Border(BottomEdge, ..)` |
| `State(Waiting / Succeeded / Failed, styles)` | (0.12) inside an interactive Component whose custom state is `waiting` / `ok` / `error`. Written twice: `@supports selector(:state(x)) { .class:is(:state(x) *) {..} }` and `@supports not selector(:state(x)) { .class:is([data-yumemi-state~="x"] *) {..} }` for browsers without `:state()`. Inside `Responsive(..)` the two selectors are written without `@supports` (sketch drops an at-rule inside a media) |
| `State(ThemeImage, styles)` | (0.12) `.class:is([data-yumemi-theme-image] *)` — on a page with a background image |
| `Hide` | (0.16.0) `display: none`. Inside `State(Succeeded, [Hide])` (or `Failed`) it hides the element while the enclosing interactive Component's last send succeeded (or failed), and it wins over the class's own `display` from `Flow`. To name one Service of a Component that sends more than one, use the generated live module's `succeeded`: `css.State(publish.succeeded, [css.Hide])` hides while that Service's last send succeeded and comes back when another Service is sent. `css.SentOk` itself is internal (article 3); write it only through the live module |
| `Flow(..)` `State(..)` `Responsive(..)` | layout, interaction states, breakpoints (unchanged). `Animation` was removed in 0.12 (no `@keyframes` was ever emitted) |

Lengths (`css.Length`) are `Px(n)` / `Rem(n)` and, from 0.11.9:

| Length | CSS |
|---|---|
| `Var(name)` | `var(--name)` — e.g. `Var("ma-space-2")`. The name passes only `[a-z0-9-]`; any other name (`;`, `}`, `)`, a space, upper case, empty) is written as `unset` by `sketch_css`, and the generator stops on it in an Area's `gap` |
| `Env(SafeTop / SafeRight / SafeBottom / SafeLeft)` | `env(safe-area-inset-top, 0px)` … (0px where the device has no safe area) |
| `Dvh(n)` | `n dvh` — e.g. `Space(MinHeight, Dvh(100.0))` for a short page that still fills the screen |

They work everywhere a Length does: `Space`, `Text`, `Border`, `Outline`, `Flow` gaps, and an Area's flow `gap` in the generated grid CSS (literal or a `style` constant).

## `yumemi/front` ── Grid style and the bottom bar (0.11.10)

- **`StyledFrame(areas:, placements:, cols:, rows:, template:, style:)`** — a `Frame` (sp, pc or tablet) whose `style: List(css.Style)` goes on the grid element itself (`data-yumemi-grid`, the Layout's or a Page's). The other fields are those of `Frame`, and a plain `Frame` (or `style: []`) generates exactly what 0.11.9 did. It is a second constructor rather than a new field, so every existing `Frame(..)` keeps compiling. Write the style like an Area's: a `style` constant (`style: style.shell`) or a list of them (`style: [style.shell]`); the generator stops on anything else. The sp Frame's style holds at every width; a pc / tablet Frame's style is wrapped in `Responsive(PC / Tablet, ..)` (the same widths as the grid's media rules). The style becomes a sketch class on the grid element, and every Area keeps its own class, so the two never share a rule. Columns, rows and `gap` stay with the Frame's fields (the generated grid CSS writes them); use the style for the rest. `front.frame_style(frame)` reads it (`[]` for `Frame`).
  - The screen-tall shell: `style.shell = [css.Space(css.MinHeight, css.Dvh(100.0))]` with `rows: [track.Auto, track.Fr(1), track.Auto]` — the grid is at least the screen tall and the body row takes what is left, so a short page still puts the last row at the bottom of the screen; a long page is laid out as before.
- **`pin: BottomFlush`** — a bar stuck to the very bottom of the screen: `position: sticky; bottom: 0; padding-bottom: env(safe-area-inset-bottom, 0px); z-index: 3`. Its background reaches the bottom edge, and its content sits above the iPhone home indicator. The bottom padding of the Area is the safe-area inset (it wins over an Area style's `padding`), so put any further space inside the bar's block. `Bottom` is unchanged (`bottom: env(safe-area-inset-bottom)`, floating above the inset).

## `yumemi/front` ── Layout vars and Overlay (0.11.9)

- **`Var(name, CurrentRoute)`** — the route spelling of the Page being drawn, as the generated route table writes it (`/rosters/:id`, `/`). It is a constant the generator knows per Page; the request's argument values and query never enter it. It can sit in a Layout (where `Path` / `Query` / `Session` cannot) or in a Page, and arrives as a `String` block arg of the same name — a header block compares it with its links' routes to set `aria-current="page"`.
- **`pin: AnchoredOverlay(side: Below / Above, align: AlignStart / AlignEnd)`** — an Overlay Area that opens next to the `el.opener` button that opened it, below or above it, lining up its start or end edge with the button's. It is an Overlay in every other respect (`el.opener` / `el.closer`, popover, not in the grid). The generated CSS uses CSS anchor positioning inside `@supports (anchor-name: ..)` (`position-area`, `position-try-fallbacks: flip-block`) and leaves the backdrop clear. A browser without anchor positioning opens it like `Overlay`: centred by the UA, with the darkened backdrop. With several openers for the same Area the anchor is the last one in document order. `Overlay` and `[popover]::backdrop` are unchanged.

## `yumemi/front` ── Area flow (0.11.8)

An Area's `flow` in a Layout or a Page's Frame now reaches the generated grid CSS (the `<style>` that `htmlWithGridCss` puts in SSR pages and `_yumemi/style.css`, which carry the same text): the Area's rule gets the flow's declarations after `grid-area`, so the blocks placed in the Area are laid out by it. Before 0.11.8 the Area stayed `display: block` and the flow was ignored.

| `flow` | declarations in the Area's rule |
|---|---|
| `Stack(gap:)` | `display: flex; flex-direction: column; align-items: stretch; gap` — blocks keep the Area's full width |
| `Row(gap:, wrap:)` | `display: flex; flex-direction: row; flex-wrap: wrap / nowrap; gap` |
| `Grid(cols:, gap:)` | `display: grid; grid-template-columns: repeat(cols, minmax(0, 1fr)); gap` |
| `GridTracks(cols:, gap:)` | unchanged (already written since 0.11.x: `display: grid`, the tracks, `gap`) |
| `Scroller` | `display: flex; flex-direction: row; overflow-x: auto` |

- `gap` is a literal (`css.Px(..)` / `css.Rem(..)`) or a constant of the app's `style` module (`style.s2`). A gap the generator cannot read leaves the Area's rule without flow lines (as before).
- Every variant writes its direction, so a `pc` / `tablet` Frame that gives the Area another flow overrides the `sp` one inside its media rule. An Area shown only at a breakpoint (hidden elsewhere) keeps `display: none` outside it; inside the media rule its flow's `display` shows it, and no `display: block` is added.
- An Area pinned `Overlay` gets no flow lines (its display stays with the overlay). `pin` and `style` output is unchanged.
- `yumemi/front.area_flow_css(flow)` returns the declarations for one `css.Flow`.

## `yumemi/entry` ── The MCP endpoint of an entry (0.15.0)

An entry whose `credential` is `SessionMcp` also answers MCP. Its HTTP side is exactly a `Session` entry (cookie, checks 1–10, the same routes), and the same host gets `<prefix>/_yumemi/mcp`. Every Service that entry can route becomes a tool, with no declaration on the Service and no list of tools. Only the entry that turns it on is rewritten; every other entry's declaration stays as it is:

```gleam
HttpApi(
  name: "admin",
  hosts: [AdminHost],
  prefix: "/api/admin",
  admit: Authenticated,
  subject: Subjects([Staff]),
  services: All,
  credential: SessionMcp,
  pages: AllPages,
)
```

`entry.mcp(Entry) -> Bool` tells whether an entry has the endpoint. A face folder belongs to an `HttpApi` entry whose credential is `Session` or `SessionMcp` (not `ApiKey`), as it does to an `Http` entry.

- **Same checks, same answers.** The tools are the HTTP route candidates of the entry (`routesFor(entry)` in `http.mjs`: no System Service, the entry's medium, `ReadOnly` drops writes), under the entry's prefix; a route the app's `route_skip` hook drops from HTTP is not a tool either. A `tools/call` is matched by name instead of method and path, then runs the same check 7 (subject), 8 (Args, from `arguments`), 9 (allow, suspension, requirements) and 10 (execute) functions as HTTP. The result is the HTTP response turned into a tool result: `isError` for a 4xx / 5xx, `structuredContent` the same JSON object as the HTTP body (a body that is not an object is wrapped as `{value}`), `content` the same JSON as text, `_meta["yumemi/status"]` the HTTP status. A tool name that is not a candidate is `isError` `not_found`, as HTTP's 404.
- **Who.** The endpoint reads only `Authorization: Bearer` (an access token of a `framework.grant` row); it never reads the session or browser cookie, so it has no Origin check. No token on an `Authenticated` entry, a malformed token, and a token whose grant is revoked, expired, below `credential_floor` or made for another entry are all **401** with `WWW-Authenticate: Bearer resource_metadata="https://<host><prefix>/_yumemi/mcp/metadata"` (HTTP answers "nobody" 403; this is the one difference in the answers). Because the browser cookie is not read, a Service that requires a browser declaration (`Declared`, `NeedsDeclared`) is always `declaration_missing` on the endpoint. The metadata (RFC 9728) names `MCP_AUTHORIZATION_SERVER`.
- **The grant.** Check 6 is one statement, the app's `db/queries/framework/grant_resolve.sql` (★, holes: the access token's HMAC digest, at). It returns the same projection as the session statement plus the grant's columns. Every one of these columns is required, and the runtime checks them again and fails closed — a row without one of them is refused (401), never read as a default:

  | column | what the runtime requires |
  |---|---|
  | `party` | text |
  | `subject_party` | text, equal to `party` (the party of the grant's subject row; NULL — the subject row is gone — is refused) |
  | `suspended` | a boolean (NULL is refused); `true` opens the endpoint and makes every write 403 `suspended`, as on HTTP |
  | `entry` | the entry's name |
  | `grant_id`, `client` | the grant and its client (audit, logs) |
  | `credential_version`, `credential_floor` | integers, version ≥ floor; a NULL `credential_floor` is "no floor row" |
  | `access_expires_at`, `expires_at` | after `at` |
  | `revoked_at` | NULL ("not revoked") |
  | `subject_kind`, `subject_id`, `handle`, `phase`, `consents`, `subjects` and the subject's columns | as in the session statement (checks 7 and 9) |

  A second statement, `db/queries/framework/grant_subjects.sql` (★, hole: the party), lists the party's subjects as rows `{party, kind, id, name?}`, under the same conditions as the session statement's `subjects` (for example only onboarded or retiring muses). The generator stops with exit 4 when a `SessionMcp` entry lacks either file. Tokens are random, kept as `SECRET_HMAC` digests only; an access token lives 1 hour, a grant until the `expires_at` its issuer passes (the IdP's `policy.session_seconds`), extended on refresh. A refresh token works once; a spent refresh token presented again revokes its grant (OAuth 2.1 reuse detection: the spent digests are kept in `framework.grant_refresh_used`, so two refreshes racing with the same token also end in a revoked grant). `AppSystem` gains `grant_subjects(party, entry) -> [{kind, id, name?}]` (the subjects the consent screen offers: the party's, whose kind is in the entry's subject set; rows of another party are dropped even if the ★ statement returns them), `grant_issue(party, entry, subject_kind, subject_id, client, credential_version, expires_at)`, `grant_refresh(refresh_token, expires_at)` and `grant_revoke(grant id or token)`. `grant_subjects` and `grant_issue` throw for a name that is not an MCP entry; `grant_issue` throws for a kind outside the entry's subject set and for a subject that `grant_subjects` does not list for the party (the app checks it, not only the IdP). The OAuth authorization server itself (registration, consent, token) is not part of 0.15.0.
- **Tools are derived.** `src/gen/mcp-tools.json` (per entry) and `src/gen/mcp_tools.mjs` hold, per Service: `name` (the module name), `inputSchema` (the `Args` fields with the HTTP decoder's vocabulary; writes also take an optional `_idempotency_key`, which the endpoint puts in the call's `Idempotency-Key` header before checks 7–10 and the app's hooks run, so a hook that takes the header off (an `early` that keeps a one-time secret out of the idempotency records) takes the MCP key off too: `null` is no key, a value that cannot be a header (not a string) is 400 `idempotency_key`, and an `Idempotency-Key` header on the MCP `POST` itself is ignored), `outputSchema` (a local `Out` record), `description` (the module's first `////` paragraph, cut at 1,000 characters) and `annotations` from the HTTP method: `GET` read-only; `POST` of `create` not destructive; `PUT`, `DELETE` and any other `POST` destructive; `openWorldHint` when the Logic calls a Connector. `tools/list` shows the Services with a clause the entry's subjects can pass (`anyone`, `party`, or one of its kinds); the others can still be called by name and are refused by check 9 as on HTTP. `upload_file` (base64, to a `POST <prefix>/blobs` attached route read as a raw body) and `current_subject` (the `ReadSession` route) are added when those routes are under the entry.
- **The wire.** Streamable HTTP, stateless: one JSON-RPC message per `POST`, a JSON answer, no `Mcp-Session-Id`, no SSE (`GET` is 405). `initialize`, `notifications/initialized` (202), `ping`, `tools/list` and `tools/call`. The body is limited before it is parsed: a `content-length` over the `upload_file` limit (20 MiB in base64 plus 64 KiB) is 413 before the body is read, a body without one is cut at that limit while it is read (413), and a message that is not an `upload_file` call is 413 above 20 MiB (the HTTP upload limit).
- **Audit and logs.** Each write's audit rows carry `entry`, `medium` (`session`, `api_key`, `mcp`) and `client` (`framework/audit_entry`, every app; apply `db/framework/audit_entry.sql` before deploying 0.15.0). A read through MCP logs one line `{"yumemi":"mcp.read","grant":..,"tool":..}`.

**Writing a Service for people and models (0.15.0).** The first sentence of a Service module's `////` is what the Service does, in the words of the person who uses it ("Publish a draft article."). Design notes, release names and file references go after the first paragraph. The MCP tool's description is that first paragraph, so it is what a model reads to choose the tool. This is a convention; the generator does not check it.

## `yumemi/server` ── what the app must provide (0.11.1)

The back-end runtime (`yumemi/server/*.mjs`) is JavaScript that the generated `src/gen/*.mjs` imports. It knows no application names: route names, cookie names, key bindings, declaration and consent kinds and the party a queue consumer reads its borrowed root as come from the app's `src/server.gleam` (`attached_roles`, `browser`, `consents`, `hooks`, `roots`' `QueueParty`). The generated face gate (`<face>/src/gen/gate.mjs`, declared in `<face>/src/gate.gleam` with `yumemi/gate`) reads the session through the `ReadSession` attached route. Gleam packages cannot declare npm dependencies, so the app supplies the following itself.

Generated live modules (0.11.2) send Args by their declared type: `Bool` as a JSON boolean (the live field's `"true"` / `"false"`), `Int` / `Float` as numbers. On a `GET` route the Args that are not path holes go on the query string (an empty `Option` is left out), and the runtime reads `bool` (`true` / `false`) and `float` spellings from the query of `GET` / `HEAD` requests. `POST` / `PUT` / `DELETE` bodies are read as JSON as before.

A live field for a `List(X)` Arg (X a scalar, value type, id or enum) holds a JSON array of strings (`["a","b"]`, an empty field is `[]`); each item is sent by X's rule. A field for a record, tuple, `Dict` or a `List` of those holds the JSON body itself (for example `{"background":"#112233"}`), which is sent as is and read by the back-end decoder. A field that does not parse is sent as a string, and the back end answers `invalid_argument`. Sum types with several constructors are sent as strings.

A Service whose logic runs `step.commit` and continues after it (and is not a queue consumer that only uses the commit as a boundary) ends in `Accepted` over HTTP: the runtime answers 202 with a one-field body (`{"<root>": id}`, a `respond` hook may rename the field). The generated live for such a Service (0.11.3) holds `Reply` instead of the Service's `Out`: `Accepted(id)` for the 202 body and `Replied(out)` for a 200 that ends before the commit. Both arrive as `Done(Ok(_))` and go on to `after_send` (for example `ReloadPage`). Lives of other Services are unchanged.

0.11.4 adds, without changing the existing public types:

- **Reads time out and retry once.** `driver.mjs` cuts a read-only statement (one `SELECT` / `WITH` / `VALUES` / `TABLE` with no write keyword — `INTO` and row locks count as writes — and no call to a function outside the built-in allow list, read after one pass that strips strings, quoted identifiers and comments; see `yumemi/server/read_retry.mjs`) after `DATABASE_READ_TIMEOUT_MS` (default 10000) and retries it once when the failure is outside the database (timeout, fetch failure, HTTP 5xx; not an SQLSTATE). Writes and transactions are never retried and get no timeout. Every failure outside the database, read or write, is logged as one JSON line (`{"yumemi":"driver.failed",kind,key,attempt,ms,code,status,name,body}`, `kind` is `read` / `write` / `transaction`) with the response body.
- **Attached routes with a framework role that reads a body** send it: the live for a `SwitchSubject` route has `Args(kind, id)` and sends `{kind, id}`. Other attached lives are unchanged (no Args, `null` body).
- **The `BlobCopy` live copies a URL.** Besides the file upload (`Send`), `copy_from(state, url)` sends `{from: url}` to the same route and reads `{key}` into `Done(Ok(key))`. (0.12: `blob_copy.Args(file, from)` — the runtime uploads the chosen file, or sends `{from}` when no file is chosen, and puts `key` in `OutKey`.)
- **Split records decode.** A record Property stored with `Split` is rebuilt from its columns in `src/gen/codec.mjs`.
- **Islands render sketch classes.** The generated client registers each island through `yumemi/front/island_style.mjs`'s `styled(app)`: the island gets its own sketch stylesheet while its view runs, and the CSS goes into a `<style>` inside the island (only when the island uses classes and does not render its own stylesheet). (0.12 removes this: a Component renders in light DOM with the page's `<style>`, see "Interactive Components".)
- **Client navigation between Pages.** The generated client calls `yumemi/front/navigate.mjs`'s `start({routes, boot, pageview})`. A plain left click on a same-origin link, from a Page to a Page that are both in the face's route table (minus the gate's `frame_src` Pages), fetches the next page with one request (the gate, the browser's declarations and the session go through the server as before), swaps `<head>` and `<body>`, re-runs the island registrations and pushes history; back / forward do the same. A redirect, a non-200, a `content-security-policy` header, a page with scripts other than the client, an already-registered given island, a modified click, `target` or `download` fall back to a page load. (0.12 replaces this with the Navigation API and drops `boot`, see "Client navigation".)
- **Pageviews count once per navigation.** The navigation fetch carries `x-yumemi-navigate: 1`; for it the gate puts `<meta name="yumemi-pageview">` in `<head>` instead of the pageview script (same conditions as the script, 200 HTML, a `pageview` Page) and adds `vary: x-yumemi-navigate`. The client posts the pageview (`kind` `spa`) only after it swapped that page in; a fallback to a page load gets the script as before. (0.12 replaces this: see "The gate and the CMS features" below.)
- **Reload after a write stays in the page.** An island's `yumemi-done` calls `navigate.reload()`: on a routed Page it refetches the current URL the same way (no history entry, scroll kept, pageview `kind` `reload`); otherwise it reloads the page. (0.12: a Component's After `ReloadPage`, see "Interactive Components".)

0.11.5 adds, without changing or removing the existing public types:

- **Gate: send back with a return path.** `Fail.RedirectBack(location, param)` answers 302 to the face path `location` and puts the request's path + search, URL-encoded, in the query `param` (joined with `&` when `location` already has a query). When the request's path + search is not a face path (the `SafeParam` check: it starts with `//`, or has a backslash or a control character) the param is left out, so the gate never sends anyone to another origin. `location` must start with `/`, not `//`, and carry no backslash, control character or `#`; `param` is `[A-Za-z0-9_.-]+` — the generator stops otherwise (exit 4). A client navigation fetch gets the same 302; the client falls back to a page load as for any redirect.
- **Gate: a fixed redirect that keeps the query.** `To.FixedKeep(location)` answers 302 to `location` plus the request's query. `Fixed(location)` is unchanged (drops the query). The hash never reaches the server; on a page load the browser carries the original hash across a redirect without one, and a client navigation falls back to that page load. `location` follows the same face-path rule as `RedirectBack` and has no `?` either.
- A gate that uses neither word gets the same `gate.mjs` as 0.11.4, character for character.
- **A missing root statement stops generation.** A Service with a root Entity reads its root with `db/queries/<service>/root.sql`. Without it the runtime answers 503, so the generator now stops with exit 3 naming the Service. Services that build their root another way are not stopped: a Service answered by a `service_<name>` hook (a Durable Object port), a queue consumer that borrows the root of a Service that has a root statement and calls it through the queue, `Rootless`, and roots with no Entity (`Carried` only).
- **Faces narrower than the entries are enforced at runtime.** A Service that declares two or more faces gets `entries: [..]` in `src/gen/registry.mjs` when an entry outside its faces could still route it (same credential kind; a `ReadOnly` entry only for a Read Service), and check 7 answers 403 on any other entry. A Service with one face keeps `entry: '<name>'` as before (the same face repeated counts as one); a Service whose faces hold every entry that could route it (all four session faces in our in-house service) gets neither.

0.11.6 changes when the outbox is swept, without changing the public types:

- **A request that wrote to the outbox sweeps it, whatever its status.** The fetch handler wraps the request's database handle and notes every statement or transaction that inserts into `framework.outbox` (`INSERT INTO framework.outbox`, also inside a `WITH`, in generated and hand-written SQL alike; comments and string literals do not count, quoted identifiers are not recognised) and resolves, that is, commits. After such a request — 200, 4xx, 5xx or a thrown error — `waitUntil` runs the sweep, as a 202 always did (202 still sweeps). A request that only reads, or whose outbox insert failed or rolled back, does not sweep. The cron sweep is unchanged.
- **Each row is sent once by overlapping sweeps.** The sweep claims a row with `framework/outbox_claim` (a conditional `UPDATE … SET sent_at=now() … RETURNING id`) before it sends it, and skips a row it could not claim. A second sweep that reaches the same row waits for the first one's row lock, re-reads the condition and gets no row. `framework/outbox_sent` is no longer called. A row whose send fails after the claim waits out the resend window (1 hour) like a lost message and is sent by the first sweep after it (a request that sweeps, a 202 or the cron); 0.11.5 resent it on the next sweep. Consumers stay idempotent.
- The generator adds a default `framework/outbox_claim` statement to `src/gen/sql.mjs` when the app has no `db/queries/framework/outbox_claim.sql`; the app's own file wins. Its resend window (1 hour) must match the app's `framework/outbox_sweep`.

0.11.7 adds, without changing the existing variants' meaning or output:

- **Style grows the look vocabulary** (see the Style section above): `Background`, `Border` (all edges or bottom only), `Outline` (the focus ring, always `outline-style: solid` with `outline-offset`), `min-width` / `min-height` / `max-width` in `Space`, `Named(..)` font families (a CSS variable or a family name), `SemiBold` (600), and `Crop` (`object-fit` + `aspect-ratio`). Color values stay strings (`var(--ma-*)`, `color-mix(..)` pass through). Generation from an unchanged app is byte-identical.

0.11.8 adds, without changing the existing variants' meaning or output:

- **Style:** `Sizing` (`box-sizing`), `Marker(NoMarker)` (`list-style: none`), `Decoration` (`text-decoration: none` / `underline`), all usable inside `State(..)` / `Responsive(..)`.
- **Area flow reaches the grid CSS** (see the Area flow section above). Regenerating an app changes only the Area rules of the grid CSS.

0.11.9 adds, without changing the existing variants' meaning or output:

- **Layout knows the page:** `front.From` gains `CurrentRoute` (see Layout vars above). The shell carries it as a constant per page; the shell's branch for it is written only for a face that uses it.
- **Style:** `State(Current, ..)` (`aria-current`), and the lengths `Var` / `Env` / `Dvh`, read by the generator in Area gaps and `style` constants too.
- **Overlay:** `pin: AnchoredOverlay(..)` opens next to its opener (CSS anchor positioning; centred as before without it).
- Regenerating an app that uses none of these is byte-identical.

0.11.10 adds, without changing the existing variants' meaning or output:

- **Grid style:** `front.StyledFrame(.., style:)` puts a Style on the grid element (see Grid style above).
- **Pin:** `BottomFlush` (bottom 0, safe area as inner padding); `Bottom` is unchanged.
- **Style:** `Wrap(Anywhere / BreakWord / WrapNormal)` (`overflow-wrap`).
- Regenerating an app that uses none of these is byte-identical.

0.11.11 changes documentation only (one README sentence and one source comment). No code, type or generated output changes.

0.11.12 adds, without changing the existing output:

- **Shell:** the optional constants `manifest`, `theme_color`, `icon`, `apple_touch_icon` (elements in `<head>`) and `service_worker` (registered by the generated `client.mjs`) (see Shell above). A wrong type or an empty string stops with exit 3.
- Regenerating an app that uses none of these is byte-identical.

0.11.13 fixes `Page(theme: Some(name))`, which always gave `None` at runtime (the shell looked up `name` at the top of the last source's `Out`):

- **Page theme:** the theme is taken from the Service the generator picked, along the field path to its `PageTheme` (see Page theme above). Only the generated `shell.mjs` of a face with a themed Page changes (the theme row and the `pageTheme` lookup).
- Regenerating a face with no `theme: Some(..)` Page is byte-identical.

0.11.14 adds, without changing the existing variants' meaning or output:

- **Style:** `State(FocusVisible, ..)` (`:focus-visible`, keyboard focus only) and `State(HoverCapable, ..)` (`:hover` inside `@media (hover: hover)`), so a tapped button keeps neither the focus ring nor the hover background (see Style above). `Hover`, `Focus`, `Disabled` and `Current` render exactly as in 0.11.13.
- Regenerating an app that uses none of these is byte-identical.

0.11.15 changes client navigation and adds a Shell constant:

- **Pages with a CSP navigate on the client.** The gate's `frame_src` Pages are now in the client's route table with their CSP (`csp` in `start`), and the client takes a navigation only between Pages with the same CSP as the one that loaded the document, checking the response's header against the table (see Client navigation above). A face whose Pages all carry the same `frame_src` navigates on the client everywhere. Only the generated `client.mjs` of a face with `frame_src` Pages changes (the routes line).
- **The head is diffed, and stylesheets are awaited.** Navigation keeps identical `<head>` elements in place, and swaps the body only after new head stylesheets and the next body's stylesheets have loaded (see Client navigation above).
- **Shell:** the optional constant `stylesheets: List(String)` (`<link rel="stylesheet">` in `<head>`) (see Shell above).
- Regenerating a face with no `frame_src` Page and no `stylesheets` is byte-identical (the framework code in the bundled `client.mjs` changes with the version, as with any version that changes `navigate.mjs`).

0.12.2 fixes five holes that an app shaped unlike our in-house service fell into (an entrance named apart from its Host variant, no queue kind, no subject Entity, no hand-written FFI, a page size chosen by the caller, an Entity whose id the app does not make), without changing the public types:

- **The entrance host is looked up by the entrance's name.** The generated `hosts` table maps each entrance name to its `<ENTRY>_HOST` variable, and the runtime now reads it by name, so `Http(name: "api", hosts: [ApiHost], ..)` answers on `API_HOST` (0.12.1 looked it up by the variant's name, `api_host`, and answered 404 to every request). An entrance whose `hosts` list is empty is reached on no host and is left out of the allowed Origins, as before.
- **`src/gen/verb.gleam` takes `stage` from the generated `src/gen/operations_ffi.mjs`** next to it. 0.12.1 pointed at `src/operations_ffi.mjs`, which only an app with a hand-written bridge had, so the Worker bundle stopped.
- **An app with no queue kind gets a `src/gen/queue_runtime.mjs`** (`sweep` resolves to 0 without reading anything, `consume` does nothing), because `shell.mjs` and `cron_runtime.mjs` import it; it imports neither the outbox runtime nor its SQL. The file of an app with queue kinds is unchanged. **`src/gen/runtime.mjs` imports `./subject.mjs` only when a subject Entity exists** (the only case `src/gen/subject.gleam` is written).
- **A page whose size is a hole (`Paged(size: Param(..), ..)`) is cut at the size of the request**, the value bound to the SQL's `LIMIT $n + 1` (the read's keyset carries `sizeArg`, the hole's place among the read's args). 0.12.1 cut every such page at 20, so a request for any other size got size + 1 items and no `next`. A constant size (`Paged(size: Num(n), ..)`) is cut at `n` as before. A size below 1 is answered 400 `invalid_argument` with `field` set to the hole's name (`sizeField` in the keyset, `limit` for `Param(Limit)`) before any SQL runs. There is no upper bound: the app caps the size itself.
- **`auto_key`: the runtime makes the key.** An Entity module may declare `pub const auto_key: List(String) = ["id"]`, naming its key Property, when the app does not make the key itself. The Property is left out of the Entity's `Draft` (the create Service passes no id), and the create verb's `INSERT` still writes the key column: the runtime fills it with a UUID derived from the request's seed (as it fills the key column of every created Entity), and the `Created` value the verb returns carries that key. 0.12.1 left the column to the database's `DEFAULT`, but the `Created` value is built before the commit, so every create answered 400 `invalid_argument` on the key and wrote nothing. The key must be a single Property (not part of a composite key) whose value type is `Uuid` in `src/types.gleam` (`pub const note_id: Spec = Uuid`); any other type (a serial number, a text) or a composite key stops the generator with exit 4. `CreateMany` (`verbs.CreateMany`) of an `auto_key` Entity still leaves the key column out and needs a database `DEFAULT` (for example `DEFAULT gen_random_uuid()`). An Entity without `auto_key` is unchanged: its key stays in the `Draft` and the create verb's SQL and runtime table are byte-identical.

0.13.0 adds idempotency keys for writes and a switch for the SQL endpoint. **It needs a new table in the app's database** (`framework.idempotency`, below), so an app moves from a 0.12 lock to 0.13 together with that DDL. The public Gleam types are unchanged and ★ sources need no edits; regenerating writes the new SQL, the DDL file and the purge into `shell.mjs`.

- **A retried write lands once.** A request to a write Service (effect `Write`, run by the runtime; not a `service_<name>` port, not an attached route) that carries an `Idempotency-Key` header is recorded in `framework.idempotency` under (party, key): the response's status, content type and body, written by `framework/idempotency_record` as the **first statement of the write's own transaction** (the business statements, the outbox and the audit rows follow in the same transaction, so the record and the write commit or roll back together). A second request with the same key and the same body gets the recorded response (with `idempotency-replayed: true`) and runs nothing; the same key with another body is answered 409 `{"code":"idempotency_conflict"}`. "The same body" is compared through `request_hash`, an HMAC-SHA256 under the Worker's `IDEMPOTENCY_HASH_KEY` of the Service name and the request's fields (query, JSON body and path holes, keys sorted), stored as `h1:` and 64 hex digits (0.13.2; 0.13.0–0.13.1 stored the plain SHA-256, which anyone who reads the table can reverse for a field with few possible values, such as a phone number — see below). A second request that arrives while the first is still running passes the first look-up, and its transaction then fails on the unique (party, key) and rolls back whole; the runtime reads the record again and answers the first one's response. Any failure of a keyed write (a business refusal without a write, a lost database response after `COMMIT`) also looks the record up once more before answering, so a write that did commit is answered with its response.
- **Who owns a record:** the session's or the API key's party; without one, the signed browser mark (`browser:<id>`); without either, one shared `anonymous` owner. A key is looked up only under its owner, so another party that sends the same key gets its own write and never sees someone else's recorded response. Only the response that was sent is stored.
- **What is recorded:** a write that commits (`step.done` after staged verbs, `step.commit`'s 202) and a refusal that writes its verb (`step.reject`, recorded in the refusal's own transaction). A business failure that wrote nothing (`step.fail`, a guard) is not recorded: retrying it runs the Service again. A field the database fills by `RETURNING` is not known when the record is staged. For a generated create of an ordered Entity the record's body carries a mark where `order` goes, and the generated `verb/create_<entity>_idempotency_order` (after the create, in the same transaction) replaces the mark with the created row's `order`, so the record matches the answer at commit and a retry after a response lost past the commit answers the database's `order` (0.13 r2; the mark is used only when the response shows the value as is — an `api_encode` or `respond` hook that reshapes it keeps the repair below). A ★ `returned` (a hand-written verb that copies `RETURNING` onto the value) is applied by the request that ran it: the runtime repairs the record with `framework/idempotency_repair` right after the transaction when the final response differs, and if that response is lost a replay answers the ★ fields as staged while the row itself is correct.
- **No key, no change.** A request without the header (older clients, hand-written calls, cron, the outbox consumer) behaves exactly as in 0.12.2 and never touches the table. A key that is not 1–255 printable ASCII characters is answered 400 `invalid_argument` with `field` `idempotency_key`. Read Services ignore the header.
- **The client keeps the key until it has an answer.** A Component's write send (not a read, not `GET`, not an upload) makes a UUID for the Args it sends and puts it in `Idempotency-Key`. When the answer is unknown — a 5xx (the database's 503 included) or a network failure — the key and the form's input are kept and the error After (`ReloadPage`, `GoTo`) is **not** followed, so sending the same input again reuses the key. Any 2xx or 4xx drops the key; changed Args get a new key. A file field of a write send is uploaded once per chosen File: the blob key is kept with the key, so the retry sends the same Args under the same key instead of uploading again (an upload that answers a new key on every call would change the Args). Choosing another File uploads it and gets a new key; once there is an answer the kept blob keys are dropped with the key.
- **Old rows are purged by the cron.** The generated `shell.mjs` runs `purgeIdempotency` (`yumemi/server/cron.mjs`) on every scheduled event, whatever the expression: it deletes rows older than `IDEMPOTENCY_RETENTION_HOURS` (Worker env, a positive number of hours, default 24) with `framework/idempotency_sweep`. A retry after that window is a new write. The Worker needs at least one cron trigger for the purge to run. In an app that declares `Lambda` (0.16.0) it runs only on the wake that took the cron lease (see "cron on both targets").
- **The DDL is generated, not applied.** Every app with `src/server.gleam` gets `db/framework/idempotency.sql`: the table `framework.idempotency (party text, key text, request_hash text, result jsonb, created_at timestamptz)` with the primary key `idempotency_pkey (party, key)` and the index `idempotency_created_at (created_at)`. Applying it is the app's DDL step. Until it is applied, a keyed write fails (503 `unavailable`) and requests without a key are unaffected.
- **The SQL endpoint comes from the env.** `driver.mjs` sets `neonConfig.fetchEndpoint` to `DLEAM_SQL_ENDPOINT` (a full URL such as `https://dleam.example/sql`) when the Worker env has it, and leaves the driver's own endpoint (derived from `DATABASE_URL`'s host) when it does not; removing the variable goes back. It is set in `database(env)`, so every database handle of the app's generated Worker (fetch, queue, cron, `AppSystem`) uses it. A Worker that calls `neon()` itself instead of `database(env)` calls `useSqlEndpoint(env)` (exported by `driver.mjs`) before `neon()`.
- The generator adds default `framework/idempotency_find`, `_record`, `_repair` and `_sweep` statements to `src/gen/sql.mjs`; an app's own `db/queries/framework/<name>.sql` wins (to change the purge condition, for example).

0.13.1 adds the runtime Markdown Component, the 8 document tags and the document Style words (all above), and closes three holes a document site fell into. Public types only gain variants and modules; an app that does not hit the holes gets byte-identical generated output:

- **A face no longer needs the back's static materials.** `src/external_hosts.mjs` and `<repo root>/docs/api-v1.md` are each optional: when one is missing its copy (`src/gen/external.gleam`, `src/gen/doc/api_v1.gleam`) is not written to the faces, instead of stopping with exit 3. A file that is there and cannot be read, or whose `EXTERNAL_HOSTS` has another shape, still stops. `gen/doc/api_v1.gleam` names the face's `style.body`, `style.ink` and `style.heading`; for a face whose `src/style.gleam` does not define all three as `pub`, it is written with no class (`css.class([])`). An app with both files and those names gets byte-identical output.
- **A `Paged` list ordered by an integer, boolean, floating or text column reads.** The keyset's first placeholder (`$n IS NULL`) of a list ordered in one direction gets the column's type (`::integer`, `::bigint`, `::boolean`, `::double precision`, `::text`), as the uuid / time ones already did; without it PostgreSQL could not determine the placeholder's type (the driver sends untyped placeholders and `$n IS NULL` says nothing about it) and every page answered 503. Lists ordered by a uuid or time column keep their SQL, and the key's placeholder keeps the cast it had.
- **An internal failure is logged before it becomes `503 unavailable`.** When a request's failure is folded into `{"code":"unavailable"}` (not a business failure, not a connector failure, not answered by the app's `db_error` hook), `console.error` gets one JSON line `{"yumemi":"request.unavailable","service":…,"code":<SQLSTATE>,"constraint":…,"table":…,"column":…,"name":…,"message":…}`: a unique violation names its constraint (`"code":"23505","constraint":"note_title_key"`). The `detail` (which holds the key's value) is not logged, and `message` is logged only for SQLSTATE classes whose text holds no value (08, 23, 25, 40, 42, 53, 54, 57); it is `null` for class 22 (`invalid input syntax for type uuid: "…"` quotes the input) and for JavaScript exceptions (a `JSON.parse` error quotes the input). The response is still 503 `unavailable`.

0.13.2 keys the idempotency records' `request_hash`. **An app that upgrades puts the secret in before it deploys**: without it every write that carries an `Idempotency-Key` is answered 503 `unavailable`. There is no DDL change (`request_hash text` as before), the public Gleam types and ★ sources are unchanged, and the generated output is byte-identical.

- **The hash is an HMAC under a Worker secret.** `request_hash` is `h1:` + the hex HMAC-SHA256, keyed by the Worker env `IDEMPOTENCY_HASH_KEY`, of the Service name and the canonical fields. The key is a Secret Store binding (its `.get()` returns the text) or a plain Worker secret (`wrangler secret put IDEMPOTENCY_HASH_KEY`); like `IDEMPOTENCY_RETENTION_HOURS` the app does not declare the name. It must be at least 32 characters (make one with `openssl rand -hex 32`). The key's value and the HMAC's input are never logged, answered or recorded; replay and 409 behave as in 0.13.1.
- **No key, no keyed write.** When `IDEMPOTENCY_HASH_KEY` is missing, empty, shorter than 32 characters or cannot be read, a write that carries an `Idempotency-Key` is answered 503 `{"code":"unavailable"}` before anything runs or is written, and `console.error` gets one line `{"yumemi":"idempotency.key_missing","binding":"IDEMPOTENCY_HASH_KEY","reason":"absent"|"short"|"unreadable","service":…}` (no value). It never falls back to an unkeyed hash and never runs the write without its record. Writes without the header, read Services, ports and attached routes are unaffected. The client keeps the key and the input on a 503, so the user's retry goes through once the secret is in.
- **Rotating the key.** A record is also compared under `IDEMPOTENCY_HASH_KEY_PREVIOUS` (optional, same forms), so a retry of a write recorded under the old key is still replayed (same body) or 409 (other body) after the switch; new records always use the current key. Rotate in three steps: (1) set `IDEMPOTENCY_HASH_KEY_PREVIOUS` to the current key's value (nothing changes yet); (2) set `IDEMPOTENCY_HASH_KEY` to the new value; (3) after the retention window plus the cron interval (by default 24 hours plus the time between two scheduled runs) remove `IDEMPOTENCY_HASH_KEY_PREVIOUS`. Setting the previous key first means no request ever sees the new key without the old one. A record whose key has already been removed from both bindings is answered 409, never written a second time. The comparison only works forward: while a deploy is still reaching every isolate, a retry of a record made under the new key that lands on an isolate holding only the old key is answered 409 (not a second write), and so is a 0.13.2 `h1:` record retried on a 0.13.1 isolate during the upgrade or after a rollback to 0.13.1.
- **Rows from 0.13.1 are compared, not rewritten.** A row whose `request_hash` is 64 hex digits without the `h1:` mark (written by 0.13.0–0.13.1) is compared with the plain SHA-256 of the request, so a retry that straddles the upgrade is replayed (same body) or 409 (other body) exactly as before; no new row is ever written that way, and the cron purges the old rows within the retention window. A value of any other form is answered 409. Copies of the table (point-in-time restore, backups) taken before the upgrade still hold the unkeyed hashes until they expire.

0.14 tells the pages that are reading an Entity when someone else's write to it commits. **The signal is one word (`1`) over a WebSocket: no body, no diff, no value of the Entity.** The page that gets it reads again through the normal read Service, so whatever the reader may see is decided by the read as before. Using it takes three things in the app's Wrangler config and none in the declarations: the Durable Object binding, its migration and a secret.

- **Where a signal goes.** The destination is a Service's root Entity and the id of its root row (`<entity>:<id>`, for example `note:…`). The generator writes the table in `src/gen/registry.mjs` (`export const live = { note_edit: ['note', 'id'], … }`) and ★ writes nothing: a read and a write whose root is the same Entity meet on the same destination. Its write rows are every write Service with a root Entity; **since 0.14.1 its read rows are only the read Services of Blocks that some face's Page places as `Live`** (in 0.14.0 they were every read with a root Entity). The generator reads the faces and the api in the same run, so the api's table knows the faces' `Live` Blocks without the api reading any face declaration at run time. A write that changes rows under another root (a list's order, an inbox count) does not signal that root's readers in 0.14.
- **A read carries a token.** A read Service in the `live` table (the read of a `Live` Block, 0.14.1) that answers 200 on a session entrance (not an API-key one) gets the header `x-yumemi-live: <payload>.<signature>` (both base64url). The payload is `{"to":"<entity>:<id>","party":<the session's party>,"exp":<seconds>}`, one hour out; a read without a session is bound to the browser instead, `{"to":…,"party":null,"browser":<mark>,"exp":…}`, where the mark is the first 16 bytes of the HMAC of the `browser` cookie's id under the same key (the id itself is not in the token), and a read without a session and without a `browser` cookie gets no token, so no token is good for whoever holds it. The signature is the HMAC-SHA256 under `YUMEMI_LIVE_KEY` of `yumemi-live/1\n<payload>`. A read that did not pass (403, 404, a business failure) gets none, so only someone who could read the Entity just now holds a token for it. A read answered by the app's `respond` hook with its own `Response` gets none either. **A read that is not in the table gets no token and no `x-yumemi-live` header at all (0.14.1)**, even with a root Entity and a session: a token says "this person may hear when this root is written", and only a `Live` Block's read needs that. A `Live` Block's read must keep to the root's parties: a clause whose `owner` is `Self` or `Via<Entity>Party` narrows the root's rows to the session's party and passes; an `Anyone` clause, a `Party` × `NoOwner` clause (anyone with a session passes on any row of the root) and a clause the generator cannot read stop it (exit 4, see what the generator stops); an Entity subject × `NoOwner` (`Staff`, `AsFan`) is let in with a warning (exit 0), since the generator cannot tell a trusted role from one anyone may sign up for. Narrowing by `owner` is not the whole answer: a party of the root still hears the time of every write under that root, including writes it may not read itself (a shop's private note under a cast member's root reaches that cast member as a signal); which writes go under a `Live` root is ★'s call. In 0.14.0 every read with a root Entity carried one, so a public read (`Anyone`) handed anyone a token that heard the same root's non-public writes (a ledger kept under the same root, say) as they committed; one word each, but at any time and for as long as the reader kept reading the public page. A page that holds a 0.14.0 token gets the new rule's token, or none, the next time it reads. The socket checks the token, not the table, so a 0.14.0 token is accepted until its `exp` (at most an hour after the upgrade); changing `YUMEMI_LIVE_KEY` without `YUMEMI_LIVE_KEY_PREVIOUS` at the upgrade refuses those tokens (`signature`, see rotating the key below), and sockets already open end at their token's expiry at the latest.
- **The socket.** `GET <entrance prefix>/_yumemi/live?token=<token>` with `Upgrade: websocket` goes through the entrance's session checks and then, in order: the binding and the key are there, `Origin` is `https://` + the entrance's host (or the app's `origin` hook), the signature, the expiry, and the token's party equals the request's session party (a token without a party only for a request without a session, whose `browser` cookie has the token's mark). Then the entrance hands the destination's `YumemiLive` an internal request that carries the token's expiry and party; the object keeps them on the socket and closes it at the expiry (close code `4001`, reason `expired`, through an alarm), and `publish()` never sends to a socket past its expiry, so a socket opened before a logout or before the reader lost access hears at most until its token expires (one hour). A page reads again and opens a new socket with the new token. Anything else is 403 `{"code":"forbidden"}` and one line `{"yumemi":"live.refused","reason":"upgrade"|"binding"|"key"|"origin"|"token"|"signature"|"expired"|"party"|"browser"|<the entrance's refusal>,"entry":…}`; the framework's lines never hold the token, the key or the destination. **The token travels in the URL** (a browser's WebSocket cannot send headers), so Cloudflare's request logs (Workers Logs, Logpush, `wrangler tail`) keep it with the URL; it holds the destination and the party, and it does not open a socket by itself: the session cookie and the `Origin` (or, without a session, the `browser` cookie) are needed too.
- **Rotating the key.** A token is also checked under `YUMEMI_LIVE_KEY_PREVIOUS` (optional, same forms; a short or unreadable one is not used and logs `live.key_missing` with its binding name); new tokens always use `YUMEMI_LIVE_KEY`. Rotate in three steps: (1) set `YUMEMI_LIVE_KEY_PREVIOUS` to the current key's value; (2) set `YUMEMI_LIVE_KEY` to the new value; (3) after an hour (the token's lifetime) remove `YUMEMI_LIVE_KEY_PREVIOUS`. Switching the key without the previous one refuses every token in use (`signature`) until the pages read again.
- **A write signals after it commits, without holding the answer.** When a write Service's transaction commits, the entrance hands `publish()` on the destination's `YumemiLive` to `waitUntil` and answers at once; the key is checked inside it too. A business failure, a refusal (`step.reject`, which commits only its own row), an idempotent replay and a write refused by its root (404) send nothing. A publish that fails (the object or the namespace throws) is one line `{"yumemi":"live.publish_failed","service":…,"name":…}` and the write's answer is unchanged. A write that commits and then fails while its answer is built (a 5xx) still signals. A write answered `Accepted` (`step.commit`) signals once, when the HTTP request's transaction (with the outbox's parent row) commits; the rows the queue consumer writes later send nothing, nor do writes run by the cron, in 0.14 (only the HTTP entrance has the `waitUntil`). Signals may be lost: a page reads again when it reconnects.
- **`YumemiLive`.** The generated `shell.mjs` exports the class (from `yumemi/server/worker.mjs`). It keeps no stored values (only an alarm for the next expiry), accepts sockets with the Hibernation WebSocket API, sends `1` to every socket within its expiry on `publish()` and answers `ping` with `pong` through the auto response (the object is not woken). A gear's Durable Object may not be named `YumemiLive` (exit 4, article 85).
- **No binding, nothing changes.** Without the `YUMEMI_LIVE` binding there are no tokens and no signals, and the socket is 403 (`binding`). With the binding but without `YUMEMI_LIVE_KEY` (missing, empty, shorter than 32 characters, unreadable; a Secret Store binding or a plain secret, as `IDEMPOTENCY_HASH_KEY`) reads answer without a token, writes send nothing, the socket is 403 (`key`), and each such read in the table or write logs `{"yumemi":"live.key_missing","binding":"YUMEMI_LIVE_KEY","reason":…,"service":…}`. Reads and writes themselves never fail for it.
- **The app's three steps** (Wrangler config of the api Worker, nothing in `src/`):

```toml
[[durable_objects.bindings]]
name = "YUMEMI_LIVE"
class_name = "YumemiLive"

[[migrations]]
tag = "yumemi-live"
new_sqlite_classes = ["YumemiLive"]
```

  and `wrangler secret put YUMEMI_LIVE_KEY` (`openssl rand -hex 32`). A config that registers its Durable Objects with `exports` instead of `migrations` adds `"YumemiLive": {"type": "durable-object", "storage": "sqlite"}` there (the two forms do not mix). The class stores no values (it sets only an alarm), but a Durable Object class still needs a migration; `new_sqlite_classes` is the kind every plan accepts.
- **Generated output (api).** `src/gen/registry.mjs` gains the `live` table, `src/gen/http_runtime.mjs` passes it to the entrance, and `src/gen/shell.mjs` exports `YumemiLive`. The api side adds no public Gleam type and no DDL.

On a face, **★ writes one word: `Live` in place of `Fixed`** in a Page's placements. The Block is read again and applied in place when a write to its read's root Entity commits; what the user is typing (an IME composition included), open `details` and the scroll position stay.

```gleam
import yumemi/front.{Bottom, Flow, Live}

placements: [
  Live(area: "page", block: blocks.ChatThread, cell: Flow, edge: Bottom),
],
```

```gleam
// in the Block: key the rows, and say where "new lines" are
html.ol(css.class(lines), [], [
  el.each_keyed(it.lines, fn(line) { message_id.to_string(line.message) }, fn(line) {
    line_view(line)
  }),
]),
el.fresh(css.class(link), [el.text("New messages")]),
```

- **`Live(area:, block:, cell:, edge:)`** is placed like `Fixed`. The destination is derived (the Block's read Service's root Entity and its id, as above); ★ writes no socket, no destination, no reconnect, no draft check and no scroll code. `edge` is where new things arrive: `Bottom` follows when the reader is at the bottom and otherwise stays and shows `el.fresh`; `Top` stays at the top when the reader is there and otherwise keeps the visible line where it was and shows `el.fresh`; `Anywhere` keeps the visible line and shows nothing. Without JavaScript nothing changes: there is no socket, `el.fresh` stays `hidden`, and a link that reloads the page (★'s own) works as before.
- **`el.each_keyed(items, key, view)`** puts `data-yumemi-key` on each row's root element (not on a text or fragment root). Keys must be unique in the list. Rows that hold an interactive Component or a `details` need keys: without them, a line inserted before an open `details` would move the open state and the draft to another row.
- **`el.fresh(class, children)`** is a `<button hidden data-yumemi-fresh>` the runtime shows when a refresh changed the Block while the reader was away from the edge; pressing it goes to the edge and hides it again, and so does scrolling to the edge.
- **What the generator stops (exit 4).** `Live` in the Layout (Page placements only in 0.14), in a `pc` or `tablet` Frame's placements (only `sp` placements are drawn), the same Block `Live` twice on one Page, an `edge` other than the three, a Block that does not take a read Service's `Out`, a Block whose Service is a write, a Block whose Service has no root Entity (no destination), and (0.14.1) a Block whose Service is public, with an `Anyone` clause in its `allow`: its token would let anyone, signed in or not, hear when the root is written by any write, including writes the public may not see (`… has Anyone — its token would let anyone, signed in or not, hear when the root is written, including writes the public may not see; make the read of a Live Block one only the root's parties pass`). Also (0.14.1) a `Party` × `NoOwner` clause, shorthand (`allow.Party`) or `Clause(who: Party, owner: NoOwner, ..)` with any `at`: anyone with a session passes on any row of the root, so a signed-in third party could hear the root's writes (`… has the clause Party(owner: NoOwner): anyone with a session passes on any row of the root, so a signed-in third party could hear the root's writes — make the owner Self or Via<Entity>Party`); and a clause the generator cannot read (a constant, a spread, an `allow` that is not a List literal), which it cannot judge, as when it writes the read's SQL (`… has a clause the generator cannot read: …`). An Entity subject × `NoOwner` (`Staff`, `AsFan`, the `gen/allow` shorthand `allow.staff`) is a warning (exit 0, `… has the clause Staff(owner: NoOwner): any Staff passes on any row of the root; …`): whether that role is trusted or open to anyone is ★'s to know. A clause whose `owner` is `Self` or `Via<Entity>Party` passes. A `Live` Block's read is one only the root's parties pass; a page that is public and must still follow writes is not served by `Live` in 0.14.1. **Warnings (exit 0):** a keyless list in the Block (`el.each`, `list.map`, `list.index_map`, `list.flat_map`) whose rows hold an interactive Component or a plain `details` (`html.details`, `el.element("details", …)`), directly or through functions of the same module, and `edge: Bottom` without `el.fresh` in the Block. The check reads the Block's text, so it does not see rows built by functions of another module, by recursion or `list.fold`, or a Component or `details` passed in as a value; rows like these need `el.each_keyed` by ★'s own judgement.
- **What the face does.** The shell wraps the placement in `<yumemi-live name edge token>` (`display: contents`, so the Area's flow is unchanged) and copies the read's `x-yumemi-live` into `token` (no attribute when the api gives none: then the page opens no socket). A GET of the same URL with the header `x-yumemi-block: <name>` (the Block's name in snake case) goes through the gate like the page (declarations, consents, session) and answers only `<style>` (the rules of the classes the Block used) and the `<yumemi-live>` element, `cache-control: no-store`: it reads the session if the Vars need it, the Block's read Service, and every other read of the Page and its Layout that is not `optional` (for their 403/404; their bodies are dropped). `optional` reads (the Layout's widgets, for example) are not read. The gate does not count it (no `<meta name="yumemi-pageview">`). A name that is not a Block of the Page (a Layout's Block, a `Widget`'s Block, any other name) is 404 before any read; a read that is 403 or 404 gives the same status. Since 0.14.1 the same answer serves the Page's `Fixed` Blocks too (below).
- **What the browser does** (`yumemi/front/live_block.mjs`, started by the generated `client.mjs`). It opens `wss://<host><entrance prefix>/_yumemi/live?token=…` with the token. On `1` it waits 0–500 ms (so a page many people watch does not refresh all at once), fetches the fragment and applies it; signals that arrive while a fetch is in flight fold into one more fetch. A gate redirect, 403 or 404 (and a 200 that is not the fragment) reloads the whole page (the client navigation's reload, or a page load); a 5xx, any other status and a network failure leave the page as it is and fetch again after 1 s, doubling up to 30 s, each wait jittered. The fragment's style rules that the document's current stylesheets do not have are added to one constructed stylesheet; the set of present rules is rebuilt from the document at every fetch, so a rule whose page `<style>` went away with a client navigation is added again. The element is applied by four rules: matched nodes never move (a forward-only match). The match does not skip over a node that holds focus, a Component with a draft or a control with a draft (and does not match such a node to a new node that cannot hold them) when a later new node can take it (the same key, holding the same Component or control); the new node in front is inserted instead. So a focused node or a draft leaves the document only when the new HTML has no node that can take it. Open `details` are not guarded this way: in keyless rows they may move to another row (the generator warns); an interactive Component whose tag and `data-yumemi-args` are the same is not touched inside, and one whose Args changed is replaced only if its controls still hold the values they had when it connected and nothing in it has focus, otherwise it stays and gets `:state(stale)` (`data-yumemi-state~="stale"` where custom states are missing); the user's attributes stay (`open` of `details` and `dialog`, the value of a focused control, `hidden` of `el.fresh`), and an escape whose server attributes are unchanged is not touched; the key is `data-yumemi-key`, then a Component's tag and Args, then the tag. The token that comes with a fragment is kept for the next socket; the socket itself lives until its token's expiry.
- **Reconnecting.** Every time the socket opens (the first time too) the Block is read once, after the same 0–500 ms jitter, so writes between the page's render (or the last close) and the open are not lost. A dropped socket is reopened after 1 s, doubling up to 30 s, each wait jittered (between half and all of it), so a deploy that drops everyone's socket does not bring everyone back at once; the wait goes back to 1 s only after a socket stayed open for 30 s, so a socket closed right after it opens is retried with doubling waits too. A socket closed for its expiry (`4001`) or refused before it opened waits the same way, reads the Block first and opens with the new token. Only the token drawn in the page has its `exp` looked at: under a minute left, the Block is read before the socket opens; otherwise the Block is read once a minute before the `exp` and the socket reopened with the new token. A token that came with a fragment is opened without looking at its `exp` (the server's `4001` ends it), so a client clock that is off does not loop. When the page becomes visible again (`visibilitychange`) a pending reconnect runs at once; with an open socket the Block is read once.
- **For escapes.** `mount(element, yumemi)` gets a second argument on a face with `Live`: `yumemi.block(name, { href })` reads the Block `name` of `href` (default: the current URL). On the current URL it refreshes and applies the `<yumemi-live>` in place, as a signal would, and returns it; on another URL it returns that Block's `<yumemi-live>` element, not in the document, with its style rules already added and the URL it came from in `href`, for the escape to place (for example with `replaceWith`). A placed element reads again from its `href` on a signal and on `visibilitychange`, and `yumemi.block(name, { href })` with that URL refreshes it in place. It returns `null` when the gate answers no fragment. Since 0.14.1 every face with escapes passes `yumemi.block`, and it also reads Blocks that are not `Live` (below).
- **Not in 0.14.** The writer's own `ReloadPage` still replaces the body (it is not a morph yet). Rows under another root (a list's order, an inbox count) do not move. Two `Live` Blocks with different destinations open two sockets.
- **Blocks that are not `Live` (0.14.1).** The fragment answer also serves every `Fixed` Block of the Page's `sp` placements, on every face, with the same gate, Vars, session and reads as a `Live` Block (the Block's read Service, and the Page's and Layout's reads that are not `optional`, for their 403/404). A Block that reads no Service (`In = Nil`) is drawn from the Vars alone; the Page's root read still runs for its status. The answer is `<style>` and `<yumemi-block name>` (`display: contents`, no token): the page itself does not wrap its `Fixed` Blocks, only the fragment does. When a Page places the same Block twice, the first placement (and its cell) answers; when a Block is `Live` on the Page, the `Live` one answers. Layout Blocks and `Widget` Blocks stay 404. `yumemi.block(name, { href })` returns that `<yumemi-block>` (not in the document, its style rules already added, with the URL it came from in `href`, also on the current URL), for the escape to place. It has no signal and never reads again by itself (not on `visibilitychange` either); `yumemi.block` with the same URL reads it again and applies it in place by the same four rules and returns it, or returns `null` (and leaves the page and the placed Block as they are) for a redirect, 403, 404, 5xx or a network failure. A face without `Live` loads `yumemi/front/block.mjs` only (the fragment, the style rules and the morph; no token, no socket), and only when it has escapes; `live_block.mjs` builds on it.
- **Generated output (face).** `src/gen/load/**` gains a `live_<name>` function per `Live` Block and (0.14.1) a `block_<name>` function per `Fixed` Block of the Page, `src/gen/shell.mjs` the Page's `lives` and (0.14.1) `blocks` tables and the fragment answer, `src/gen/gate.mjs` the header check (0.14.1: on every face that has a fragment answer), and `priv/static/_yumemi/client.mjs` the runtime (`live_block.mjs` on a face with `Live`; 0.14.1: `block.mjs` on a face with escapes and no `Live`). The page HTML of a face without `Live` is unchanged.


**Imports outside the package**

| Import | Imported by | Provided by |
|---|---|---|
| `@neondatabase/serverless` | `yumemi/server/driver.mjs` (Neon HTTP transport, `database(env, observe)`); only an app that does not declare `database: Postgres(..)` | the app's `package.json` |
| `pg` (8.16.3 or later, 0.20.0) | `yumemi/server/postgres.mjs` (the Postgres wire connector, `postgres(env name)`); only an app that declares `database: Postgres(..)` | the app's `package.json` |
| `cloudflare:sockets` | `pg-cloudflare` (through `pg`, on Workers) | the Workers runtime with `nodejs_compat` |
| `cloudflare:workers` | `yumemi/server/worker.mjs` (`DurableObject` / `WorkerEntrypoint`) | the Workers runtime (wrangler / workerd); not an npm package, so modules that import `worker.mjs` (the generated `shell.mjs`) do not load under plain node |

**SQL** — the runtime runs these keys through the app's SQL bundle (`src/gen/sql.mjs`, built from `db/queries/**`). The app writes them as `db/queries/framework/<name>.sql` against its own `framework` schema (DDL is the app's). Holes are positional, in the order below.

| Key | Holes | Used for |
|---|---|---|
| `framework/session_resolve_staff` | session id, at, first try | resolve a session cookie (a row with `retry` asks for a second pass) |
| `framework/api_key_resolve` | key digest, at | resolve an API key entrance |
| `framework/session_issue` | party, session id, credential version, expires at | issue a session (auth binding) |
| `framework/credential_floor` | party, floor | raise the credential version floor |
| `framework/session_revoke_party` | party, version | revoke a party's sessions below a version |
| `framework/session_revoke` | session id | revoke one session (auth binding) |
| `framework/session_onboard` | session id, party, subject id | bind a created subject to the session |
| `framework/session_subject_staff` | session id, party, kind, subject id | the `SwitchSubject` attached route |
| `framework/browser` | browser id, at, kind (0.12) | the `Declare(attached, kind)` attached route, once per declared kind |
| `framework/audit` | seed, stage, service, party, outcome, at | one row per entrance stage (used when `framework/audit_entry` is not in the bundle) |
| `framework/audit_entry` | seed, stage, service, party, outcome, at, entry, medium, client | one row per entrance stage with the entrance name, the medium (`session`, `api_key`, `mcp`) and the MCP client id (0.15.0; generated by default, needs `db/framework/audit_entry.sql`) |
| `framework/grant_resolve` | access token digest, at | **★, required with a `SessionMcp` entry** (0.15.0): check 6 of the MCP endpoint, see below |
| `framework/grant_subjects` | party | **★, required with a `SessionMcp` entry** (0.15.0): the party's subjects `{party, kind, id, name?}` for the consent screen and `grant_issue`'s check |
| `framework/grant_issue` | id, party, entry, subject kind, subject id, client, credential version, access digest, access expires at, refresh digest, expires at, at | issue a grant (0.15.0; generated with a `SessionMcp` entry) |
| `framework/grant_refresh` | old refresh digest, access digest, access expires at, refresh digest, expires at, at | rotate a grant's tokens and extend it, keeping the old refresh digest in `framework.grant_refresh_used` (0.15.0; generated with a `SessionMcp` entry) |
| `framework/grant_refresh_reuse` | spent refresh digest, at | revoke the grant of a spent refresh token presented again (0.15.0; generated with a `SessionMcp` entry) |
| `framework/grant_revoke` | grant id or token digest, at | revoke a grant (0.15.0; generated with a `SessionMcp` entry) |
| `framework/outbox_parent` | id, dedupe key, payload (json), event id, at, folded | outbox parent row of a write |
| `framework/outbox_child` | id, kind, payload (json), parent id, at | outbox child row (one queue message) |
| `framework/outbox_done` | event id | mark a consumed event done |
| `framework/outbox_get` | id | load a queued message |
| `framework/outbox_sent` | id | mark a swept message sent (not called since 0.11.6) |
| `framework/outbox_sweep` | kinds | list unsent messages to resend |
| `framework/outbox_claim` | id | claim one swept row before sending it (0.11.6; generated by default, see above) |
| `framework/pageview_record` | event id, mark, face, at, kind, path, prev, referrer path, referrer host, client at, party, extra (json), dims (json), excluded | one counted event into the `Store` (0.12; generated by default, calls `framework.pageview_record` from `db/framework/pageview.sql`) |
| `framework/pageview_rollup` | at | the daily rollup of the `Store` (0.12; generated by default) |
| `framework/idempotency_find` | party, key | look up a recorded response before a keyed write and after its failure (0.13; generated by default) |
| `framework/idempotency_record` | party, key, request hash, result (json), at | record a keyed write's response, first in the write's transaction (0.13; generated by default) |
| `framework/idempotency_repair` | party, key, result (json) | replace a record whose response changed by `RETURNING` (0.13; generated by default) |
| `verb/create_<entity>_idempotency_order` | party, key, mark, created key, fallback | put the created row's `order` into the record in the create's transaction (0.13 r2; generated for an ordered Entity's create) |
| `framework/idempotency_sweep` | before | delete records older than the retention window (0.13; generated by default) |

**Cron** — a face whose gate counts into the framework `Store` makes the generated `shell.mjs` run the rollup on the cron expression `0 1 * * *` (01:00 UTC, fixed by the framework). Add that expression to the Worker's `triggers.crons`.

**Worker env** — `MCP_AUTHORIZATION_SERVER` (0.15.0, the authorization server URL the MCP endpoint's metadata names; empty until the IdP has one), `SECRET_HMAC` (also the grant tokens' digests), `DATABASE_URL` (Neon HTTP) or, with `database: Postgres(env)` (0.20.0), the Hyperdrive binding or connection string secret named by `env`, optionally `DATABASE_READ_TIMEOUT_MS` (0.11.4, a read's limit in ms, default 10000), optionally `DLEAM_SQL_ENDPOINT` (0.13, the SQL endpoint; Neon HTTP only) and `IDEMPOTENCY_RETENTION_HOURS` (0.13, default 24), `IDEMPOTENCY_HASH_KEY` (0.13.2, required for keyed writes; a Secret Store binding or a secret, at least 32 characters) and optionally `IDEMPOTENCY_HASH_KEY_PREVIOUS` (0.13.2, while rotating), `COOKIE_DOMAIN` (omit when `auth.cookie` is `HostOnly` on a `SharedHost`), `OUTBOX` (queue binding), `<ENTRY>_HOST` per entrance, the `key_binding` of `browser` (a Secret Store binding or, since 0.16.0, a plain secret; at least 32 characters since 0.16.0), the KEK bindings of `Sealed` properties, optionally `YUMEMI_LIVE` (0.14, the `YumemiLive` Durable Object namespace) with `YUMEMI_LIVE_KEY` (0.14, a Secret Store binding or a secret, at least 32 characters) and optionally `YUMEMI_LIVE_KEY_PREVIOUS` (0.14, while rotating), and optionally `ISOLATE_MARKER=1` (test header). 0.16.0 adds the names its declarations read (see "Targets" and "the 0.16.0 declarations"); for a Lambda target `src/gen/targets.json` lists every name, marked `vars` or `secret`.

## `yumemi/server` ── Storage: where an Entity's table is and what it holds (0.14.5, 0.14.6)

`pub const storage: List(server.Storage)` in `src/server.gleam` overrides how the generator derives an Entity's table. `Column`, `Text`, `Split` and `Array` change how one Property sits in its columns. The holes stay one per Property; the SQL does the mapping. 0.14.5 adds two more. An app that declares neither generates the same files as with 0.14.4, byte for byte.

- **`InSchema(entity:, schema:)`** puts the Entity's table in another schema than `app`. Every generated statement names the table `<schema>.<table>`: the verbs, the reads (`FROM`, `JOIN`, `EXISTS`, the `with` children, the relation reads) and the `allow` clauses. Without it the table stays in `app`. The schema must be a plain SQL identifier (`[a-z_][a-z0-9_]*`) and not `framework`, at most one per Entity (exit 4). Creating the table there is the app's DDL, as before.
- **`Derived(entity:, property:)`** declares a Property the table has no column for: the SQL that reads the Entity hands its value in from another table (a `JOIN`), under the Property's name. The generator writes no column for it: it leaves the Property out of the create and update verbs' columns and values, `RETURNING`, the `Draft` and `Created` types and the runtime's verb table, and generates no `update_<entity>_<property>`. The row decoders (the generated one or a `decode_<name>` hook) still read it, so **every read that hands the Entity's rows must pass it**: the hand-written root and `ManualRead` statements, e.g. `JOIN … l ON …` with `l.<column> AS <property>` (or `to_jsonb(t) || jsonb_build_object('<property>', l.<column>)`). Without `ReadFrom` (below) a generated read cannot, so one that hands the Entity's whole rows (`t.*` of `from`, a `join`'s `to_jsonb`, a `with` child without `Pick`, a relation read) is not written and stops the generator (exit 4, `…: a generated read cannot hand its rows — …`), and so does a generated read naming the Property in `where`, `order`, `group` or `Pick`, filtering by it as the `party` of an `allow` owner (`Via<Entity>Party`) or ordering `with` children by it as `order`; pick the other columns with `q.Pick` or write the read by hand. `Derived` stops the generator (exit 4) on a Property the verbs write or the table needs: a key or `auto_key`, the `upsert_key`, the `ordered_by` field or its `within`, `version`, the Lifecycle phase, a relation Property, a field of a `verbs.Update` or `verbs.DeleteWhere`, or one that also has `Column`, `Text`, `Split`, `Array` or a second `Derived`.
- **`ReadFrom(entity:, relation:)`** (0.14.6) makes the generated reads of the Entity read another relation than its table, typically a view that joins in the `Derived` values: `ReadFrom(entity: "store", relation: "store_view")` with `CREATE VIEW app.store_view AS SELECT l.<column> AS <property>, s.* FROM app.store s LEFT JOIN … l ON …`. `relation` is a name in the Entity's schema (`app`, or the `InSchema` one). Every generated read names `<schema>.<relation>` where it named the table: the `from`, the `join`s, the relation reads (`to_<property>`), the `has` `EXISTS`, the `allow` clauses' path and the `with` children. The verbs (create, update, put, delete, their `RETURNING`, the statements that lock rows with `FOR UPDATE`) and the foreign keys still name the table, so the relation is never written. On an Entity with `ReadFrom`, the generated reads may hand its whole rows and name its `Derived` Properties (the relation has those columns), so the reads `Derived` alone stops are written; what `Derived` takes out of the verbs, `Draft` and `Created` stays out. `ReadFrom` without `Derived` is allowed. The relation must be a plain SQL identifier, at most one per Entity (exit 4). Creating the relation, and keeping its columns those of the table plus the `Derived` ones, is the app's DDL. An app that declares no `ReadFrom` generates the same files as with 0.14.5, byte for byte.

- **`InObject`, `durable_objects` and `DurableObject` were removed in 0.18.0** (closed since 0.16.0). An Entity's record of truth is Postgres, and a gear declares its Durable Objects in its `gleam.toml` (see "Gears"); see the CHANGELOG's "Upgrading" for 0.18.0.

## `yumemi/server` ── the 0.16.0 declarations

0.16.0 adds declarations to `src/server.gleam` (types in `yumemi/server`; the requirement `Challenged` in `yumemi/require`) for work an app used to write as ★ hooks. An app that declares none of them generates as before, except for the changes the CHANGELOG lists under "Upgrading from 0.15.0".

### Typed reads (`Read`)

`Read(service:, query:, args:, returns:, imports:)` in `server.reads` is a `ManualRead` without `hook`: the generator writes the row mapping from the `returns` type, so a read that cannot be mapped goes back to `ManualRead` by editing one line.

- **An Entity** (`List(e.E)`, `Option(e.E)`, `e.E`) is decoded with the codec's Entity decoder. A SELECT column that does not match the Entity's fields (their `storage` column names) stops the generator (article 68); `SELECT *` is checked at runtime.
- **An app record** (a one-constructor record under `src/`) is read by field name. Field types: value types, `Int`, `Float`, `Bool`, `String`, `yumemi.Datetime`, `Date`, `PartyId`, `Key(<Entity>)`, and `Option` / `List` of these (a `List` field is an array or the JSON text of one).
- **A value type** (`Option(v)`, `List(v)`, `v`) reads one column. `Option` is `None` when there is no row or the column is NULL; a bare type with no row is 404.
- **A tuple** `#(…)` (written out, or an alias `pub type X = #(…)`) is read by column position, with the same field types as a record.
- Types are resolved through `imports` and the record module's imports and type aliases. A nested record or sum field, a value-type read that selects two or more columns, a tuple whose size differs from the column count, repeated column names, column names made only of digits (JavaScript reorders such keys), nested tuples and Entity fields in a tuple stop the generator (article 68) with the one line that turns it back into a `ManualRead`.
- **NULL is never a value silently.** A NULL in a non-`Option` field, a bare value type, a tuple field or a `List` element — and, in an Entity read, in the column of a non-`Option` Property — fails the read with 503 and the log line `{"yumemi":"read.columns","read":…,"null":[…]}` naming the columns. Make such a field `Option`, or `COALESCE` in SQL (LEFT JOIN and aggregates produce NULL). An Entity read assumes the table's non-`Option` Property columns are `NOT NULL`: an app whose DDL allows NULL there gets 503 where the codec used to read a NULL `jsonb` list as `[]`.

### Hand-written SQL verbs (`verbs`)

Declare `pub const verbs: List(server.ManualVerb)`, `ManualVerb(service:, name:, query:, args:, lock: False, checks: [])`, and put the statement in `db/queries/<service>/<query>.sql` with `$1…` in the order of `args`. The generator writes a typed mouth `gen/verbs/<service>.<name>(…) -> Verb(Nil)` that the Service's Logic calls with `step.apply`; the runtime stages it in the same transaction as the generated verbs, in the order the Logic calls them.

- **Arguments** are `#(name, type)`: `String`, `Int`, `Float`, `Bool`, `yumemi.Datetime`, `yumemi.Date`, `yumemi.PartyId`, a value type of `src/types.gleam` (by its type name), `Key(<Entity>)` for an Entity with a generated key (pass `key.<entity>(id)`; the database gets the key's text), `Option(…)` of these, and `List(<type>)` of any of them (the database gets `jsonb`). A value type goes through its `encode_<name>` hook, alone and inside a `List`. `yumemi.At` (the request's `at`) and `yumemi.NewKey` (a new id from the same series as `key.new_<entity>()`) are filled by the runtime and are not arguments of the mouth.
- **`lock: True`** stages the statement at the head of the transaction — after the locks already staged, before every other statement — wherever the Logic calls it. A Service may declare one.
- **`checks: ["<name>"]`** stages `db/queries/<service>/<name>.sql` right after the verb's statement, with the verb's values from `$1` up to the highest `$n` the check uses. If the check returns no row, or a row whose first column is false or NULL, the transaction is rolled back and the request fails with the business failure `<name>` (its status from `failures`, else 422). Write a check whose first column is a boolean — `count(*) > 0` or `EXISTS (…)`: a bare `count(*)` returns one non-boolean row and never fails.
- **Sharing.** A mouth that several Services call is declared on one Service and imported from `gen/verbs/<service>` by the others.
- **Stops (article 63, exit 4).** An unknown Service; the same name twice in a Service; a type outside the list; a name that cannot be a Gleam name; two locks in a Service; a check name that is not lowercase snake case or is `conflict`; a check reaching past the verb's values; a `query` or check that points at `root.sql` or a generated SQL file; two imports of the same unqualified name in the generated module. A missing SQL file is exit 3. The names of the generated `src/gen/key.gleam` must not collide (an Entity `x` beside `new_x`, a module named `io` or `er`; article 64).

### More than one new id in a request (`key.new_<entity>()`)

A Service that needs more than one new id in one request (a customer row and its first reservation, say) calls `key.new_<entity>()` from the generated `gen/key` module: `use id <- step.read(key.new_reservation())`. Each call returns the next id of the same per-request series that the generated `create_<entity>` verbs draw from (derived from the request's seed), so ids never repeat inside a request. An idempotent replay returns the recorded response with the same ids; a new request draws new ids; a retried outbox delivery draws the same ids (see "cron on both targets"). The ids are not secrets — anyone who can read the audit rows can recompute them — so do not use them as capability keys in invitation tokens or URLs. `new_<entity>()` exists for Entities whose key is a `Uuid` value type.

### A Service per due row (`wakes`)

Work such as scheduled publishing ("call a Service once when the time written on a row has passed") is `pub const wakes: List(server.Wake) = [Wake(service: "article_release", query: "due")]`. The generator wakes every minute (`* * * * *`; you write no expression) and calls the Service for each row the read `<service>/<query>` returns, with the wake's scheduled time in `$1`.

- **The read must use `$1`.** The wake always sends it, and Postgres refuses a statement that is sent a hole its SQL does not use (`08P01`); write `$1::timestamptz IS NOT NULL` if the read has no time to compare.
- **Write the read as "due by `$1` and not done yet"**, returning every such row — not a window such as `publish_at > $1 - interval '1 minute'`: a wake that was lost is made up only by the next minute's read, and a window would leave its rows behind. The read is `db/queries/<service>/<query>.sql` or the Service module's `pub const <query>: q.Select`; a missing read is exit 3 (article 80), an unknown Service or the same `(service, query)` twice exit 4 (article 79).
- An app that declares `Lambda` gets the Scheduler `cron(* * * * ? *)` in `targets.json`, and the minute runs once even when both targets wake. On Workers add `"* * * * *"` to the Cron Triggers in `wrangler.toml`. A `server.cron` `EachDue` on the same read is redundant and gets a warning (article 79); remove it — on a differently spelled every-minute schedule such as `*/1 * * * *` it runs the read a second time each minute.
- A Service whose work takes more than 60 seconds overlaps the next minute's wake on the same rows. Whether the work then runs once depends on the Service's own compare-and-swap and phase; a Service that calls out before its commit can call twice.
- Declaring `wakes` also runs the per-wake sweeps (`purgeIdempotency`, leases, counters, blobs) every minute.
- A row that fails with a business failure is skipped and logged (below); a row that fails on the database or a connector ends that wake, and the remaining rows wait for the next one.

### Windows for cron Args (`Windowed`)

Work that calls a Service once with period bounds in its Args — yesterday's or last month's totals, purging rows past a retention period — needs no hook:

```gleam
server.Windowed(service: "metrics_rollup", windows: [
  server.PreviousDay(arg: "day", zone: "Asia/Tokyo"),
  server.PreviousMonth(arg: "month", zone: "Asia/Tokyo"),
  server.MonthsBefore(arg: "purge_before", months: 13, zone: "Asia/Tokyo"),
])
```

The windows are computed from the wake's scheduled time, so a late wake, a retry and either target give the same values. `PreviousDay` is the previous day's `Date`; `PreviousMonth` is the first of the previous month on the first of a month (`Some(Date)`) and `None` on other days; `MonthsBefore` is the same wall-clock time n months earlier (the end of a month clamps to the last day); `HoursBefore` is n hours earlier; `ScheduledAt` is the scheduled time (these three are `Datetime`). `zone` is an IANA time zone name (`Asia/Tokyo`, `America/New_York`) and follows daylight saving time. Every Args field is filled by exactly one window (article 81).

- **Limit:** a zone name is checked against the ICU of the Node that runs the generator, which prefers some older names. With current Node, 15 canonical names — `Asia/Kolkata`, `Europe/Kyiv`, `Asia/Ho_Chi_Minh`, `Asia/Kathmandu`, `Asia/Yangon`, `America/Nuuk`, `America/Argentina/Buenos_Aires` and others — stop with exit 4 and the message names the older alias (`Asia/Calcutta`) to write instead (article 82). Both spellings work at runtime.

### Daily caps per person (`quotas`)

`pub const quotas: List(server.Quota) = [Quota(name: "search", services: ["search"], party: 500, browser: 100, zone: "Asia/Tokyo")]` caps how many times a person may call a Service per calendar day.

- A request to one of `services` is counted against its session's party (limit `party`) or, without a party, against its signed browser mark (limit `browser`). The day turns over at midnight in `zone`, an IANA time zone name such as `Asia/Tokyo` or `UTC`, spelled with the exact case (offsets like `+09:00`, abbreviations like `JST` and `Asia/tokyo` stop with exit 4, article 71). A quota with `browser` above 0 needs a `browser` (BrowserCookie) declaration (article 71).
- Past the limit the request is refused with `429 {"code":"quota_exceeded","quota":<name>,"reason":"exhausted"}`. A limit of `0` keeps that kind of caller out. A request with neither a party nor a browser mark is refused with `"reason":"unidentified"` without being counted, so dropping cookies does not lift the cap.
- The count is one `INSERT … ON CONFLICT DO UPDATE` on `framework.counter` (generated `db/framework/counter.sql`; apply it before deploying), run after the idempotency lookup and the human check and outside the Service's transaction: read Services gain one write per request, and a replay of the same `Idempotency-Key` is not counted. A request whose Service fails with a 5xx (database or connector) is given its count back, so a transient failure followed by a retry is counted once; business failures (4xx) stay counted. Windows are deleted two days after they start, on the wake that purges idempotency keys.

### A step before the app (`before`)

`pub const before: List(server.Before) = [server.Before(hook: "guard")]` makes both generated shells call ★ functions, in the declared order, before they dispatch.

- Put the function in `hooks` as `Hook(name: "guard", module: "front")` and export it from `src/front.mjs` under its camelCase name (`guard`; `media_front` is `mediaFront`). Its shape is `async (request, x) => Request | Response`: a `Response` answers there; a `Request` goes to the next step (or, after the last, to the app).
- `x` has only `x.after(promise)`, `await x.secret(name)` and `x.vars(name)`: no env, no bindings. On Lambda a name that is not in the `secrets` of `targets.json` is read as a plain string from `process.env`.
- `/_yumemi/health` and `/_yumemi/system/…` do not go through the steps. A step cannot see the response, so it cannot add headers after the response or put a response in the edge cache.
- A step that throws is answered differently by each target: on Workers it is the platform's exception, on Lambda a 503 or 500 with a `lambda.failed` line.
- A name that is not in `hooks` or is listed twice (article 74), a missing file or a file that does not export the name (article 75) stop the generator.

### A human check (`challenge`, `Challenged`)

`Challenged(action)` in a Service's `requires` admits a request only after a human check. Declare the provider once: `pub const challenge: server.Challenge = Challenge(field:, secret:, provider:)`.

- `field` is the JSON body field that carries the widget's token, `secret` the secret holding the siteverify key, and `provider` the env var whose value picks the provider (`turnstile` for Cloudflare Turnstile, `recaptcha` for Google reCAPTCHA v3). Because the provider is an env value, each target can use its own: a Lambda target can run on `recaptcha` while Cloudflare is down.
- The runtime takes the token out of the body before the arguments are decoded, so it never reaches the Service, its arguments, the idempotency hash or the logs, and posts it to the provider after the idempotency lookup and before the Service runs (a retry with the same `Idempotency-Key` replays the stored response).
- A token that fails, was issued for another `action`, or was issued on a host that is not one of the app's entry hosts is `400 {"code":"invalid_argument","field":<field>}` (reCAPTCHA also needs a score of 0.5 or more). The entry hosts are the app's own; another host (such as an identity provider's) is not included. A token is single-use: resending it after a business failure gets the provider's duplicate answer, so 400.
- If the provider cannot be reached, times out, answers something unreadable or says the key is wrong, or the secret or the provider value is missing or unknown, the request is `503 {"code":"upstream_unavailable","connector":"challenge"}` with one log line without values.
- The providers' published test secrets are accepted only on a target whose `YUMEMI_CHALLENGE_TEST` var is `1`: there they skip the hostname check (and reCAPTCHA's score), accept an answer without `action`, and log one `challenge.test_key` line per pass; without the var a test secret gets the same 503. **Never put a test secret or `YUMEMI_CHALLENGE_TEST` on a production target: together they let any token through.**
- Exit 4 (article 70): `Challenged` without a `challenge`, an `action` that is not a literal of up to 32 letters, digits or `_` (what both providers accept), `Challenged` on a read Service, or a `field` that collides with the Service's arguments. A pageview `ToService` Service with `Challenged` is not stopped, and its events are dropped.

### Calls between apps (`systems`, `SystemCall`)

- **Offer a read to another app.** `pub const systems: List(server.System) = [System(name: "crm_read", methods: [SystemMethod(name: "ledger", service: "ledger_read", fields: ["id", "total"])])]` makes the generator write two doors: on Workers a `WorkerEntrypoint` (`export const CrmRead`; the caller's wrangler `services` uses `entrypoint: "CrmRead"`), and on both targets `POST <prefix>/_yumemi/system/<name>/<method>`. A method's Service is a read, allowed only by the `System` clause (the subject is the door itself, `SystemActor`); only the declared fields are returned. A business failure comes back as `{error, status}`; an infrastructure failure is thrown (503 `upstream_unavailable` on the caller's side). Names are `[a-z][a-z0-9_]*`, `app` is reserved, and the env names derived from a name must not collide with the app's other declarations (article 69).
- **Call another app.** `server.Connector(name: …, ports: [server.SystemCall(name: "remote_ledger", system: "crm_read", method: "ledger")])` is the service binding `CRM_READ`'s RPC when that binding exists and has `fetch` (a service binding), and otherwise a signed `POST` to the env `CRM_READ_URL` (the callee's URL up to its entry prefix, for example `https://api.example.com/api`). A Durable Object namespace, KV, R2 or Secret Store binding with the same name is never used as the door.
- **Keys.** Each door has its own key, at least 32 characters, the same value on both sides: `YUMEMI_APP_SYSTEM_KEY` for `AppSystem` (the session and grant methods the identity provider calls, `<prefix>/_yumemi/system/app/<method>`), and `<NAME>_SYSTEM_KEY` (`CRM_READ_SYSTEM_KEY`) for a door of `systems`. While rotating, put the old key in `<KEY>_PREVIOUS` on the receiving side. Give each app its own `YUMEMI_APP_SYSTEM_KEY` value: an app holding the value can issue sessions in every app that accepts it.
- **Signature.** A request carries the time, a per-request nonce and an HMAC-SHA256 over the method, the target host, the path and the body's hash (`x-yumemi-system-*` headers, signature `v2`). The receiver refuses with 401 (and a `system.refused` line without values) a request without a valid signature, more than five minutes off, or whose nonce it has seen: nonces go into `framework.system_nonce`. An app that declares `systems` or `Lambda` gets `db/framework/system_nonce.sql`; apply it before deploying, or signed requests answer 503. Workers' `AppSystem` RPC through a service binding needs no key.

### Declarations met by a consent (`ConsentDeclaration`)

`ConsentDeclaration(kind:, claim:, max_age_days:, consent:)` in `browser.declarations` reads a declaration from the account for a signed-in browser request.

- If the session's party holds the consent `consent` (a name in `consents`, else exit 4), the declaration is met; if it does not, the declaration is absent even when the browser cookie carries it. An anonymous request reads the cookie only; an API key or MCP request reads the cookie only (an MCP request has no cookie, so it stays `declaration_missing`). This is one rule for every Session entry, applied at the head of check 9 before the `judge` hook, so the hook can still override it per entry.
- When the `ReadSession` route answers a party that holds the consent and the cookie lacks the declaration, it writes the declaration onto the cookie (keeping the mark, or making one) with `Set-Cookie` and a `framework/browser` row, so the browser keeps it after signing out. If that fails (the database or the browser key), the response is unchanged and one line is logged without values. A declaration a hook met without the consent is never written. An app's `consent_bake(s, kinds)` hook, if present, is called with the kinds about to be written (after `judge`); when it returns false nothing is written for that request, so an app can keep a subject or an entry from writing the declaration.
- **A written declaration cannot be taken back.** After the consent is lost (its version goes up, or it is withdrawn), signed-in requests are refused, but after signing out the browser reads as declared for the cookie's `max_age_days`.
- The declaring attached route (`Declare`) still writes the cookie for a signed-in party without the consent, and answers `declared: true`, while the next session read answers `false`.
- Counting pageviews is outside this rule: its `only` and a `ToService` Service's `requires` read the cookie only, even for a signed-in request. The receiver always answers 202, so nothing is revealed.
- **The written declaration reaches the browser.** The generated face gate and shell pass the browser cookie's `Set-Cookie` lines (the `cookie` name of `browser` only — not the session cookie) from their own `/api/session` read onto the response: the page, the gate's sign-in and `Redirect` responses, its `Deny` and 404 responses, and the failure page, when the session read answered 2xx. A signed-in browser gets the declaration on its first page and later pages do not write it again. This is done in `gate.serve`; an entry that calls `before_route` / `after_response` itself does not get it. Faces of apps without a `ConsentDeclaration` generate as before. An app that already passes these lines from its own entry should drop that bridge when it adopts `ConsentDeclaration`, or a page can carry the line twice.

### Media storage (`blobs`)

`pub const blobs: server.Blobs = server.Blobs(store: "MEDIA", record_party: True, orphan_hours: 24, reclaim: False, access: [server.BlobAccess(kind: "post", service: "post_read", fields: ["images"])])` makes the framework read and write the store and serve media at `<entry prefix>/_yumemi/media/<kind>/<id>/<key>`.

- **Who may read.** A medium is served only when the viewer can read the row `<id>` with `service` (a read Service whose first Args field is the id) and the key is in one of `fields` of the answer (`Blob`, `List(Blob)` or `Option(Blob)`). The Service's gates (entry, phase, `requires`, allow) apply as on a direct call: 403 stays 403, everything else is 404.
- **The store.** On Workers the R2 binding `MEDIA`; on Lambda the S3 bucket named by env `MEDIA` (set `MEDIA_ENDPOINT` to point at R2's S3-compatible API instead). The DDL is the generated `db/framework/blob.sql`.
- **Uploading.** An Attached ★'s `x.blobs.put(bytes, {contentType, prefix})` records the uploading party and time in `framework.blob`. A medium that no write Service has attached through a `Blob` Arg within `orphan_hours` is deleted on a cron wake. With `record_party`, only a write by the same party can attach it.
- **Large uploads** (`x.blobs.upload`, same on both targets): 1. `x.blobs.upload({contentType, prefix, size})` returns `{key, upload, partBytes, parts: [{part, url, bytes}]}`; 2. the uploader PUTs exactly `bytes` to each `url` and collects the `ETag`s; 3. the ★ that finishes calls `x.blobs.complete({key, upload, parts: [{part, etag}]})` (or `x.blobs.abort({key, upload})`). On Lambda each `url` is a presigned S3 UploadPart URL, so the body does not go through the function; allow the face's origin to `PUT` in the bucket's CORS and add `ETag` to `ExposeHeaders`. On Workers `url` is the entry's `/_yumemi/blobs/part` and needs `SECRET_HMAC` to sign its ticket. Completing and aborting work only on the uploader's (`record_party`) own media that are not attached yet and within `orphan_hours`; anything else is 404. Unfinished parts are removed by the store: R2 after seven days; on S3 add a lifecycle rule with `AbortIncompleteMultipartUpload`.
- **One-shot uploads on Lambda.** `x.blobs.presign('PUT', {contentType, prefix, size})` makes and records the key and returns a URL for exactly that key, type and size (there is no form that takes a key). `x.blobs.presign('GET', key, {expires})` returns a timed read URL. A presigned PUT URL stays usable until it expires, even after the medium is attached.
- **Reclaiming.** With `reclaim: True` media taken off a row, and media of deleted rows, are found by looking up every `Blob` field of the Entities (inside records, `List`, `Option` and aliases too) and are deleted after `orphan_hours`. Declare it only when attached media are found in Entity `Blob` fields alone; an app whose own tables also hold keys keeps `reclaim: False`, and attached media are then never deleted. A field type that cannot become a lookup stops the generator (article 78). Other mistakes in `blobs` are article 73.
- **Write `Blob` itself in Entities a face reads.** A `Blob` field (`Blob`, `Option(Blob)`, `List(Blob)`) of an Entity that a face reads must name `Blob` directly, not an alias such as `pub type Banner = Blob`: the face's generated Out module cannot resolve the alias, and the generator stops with exit 1.
- **Lambda limits.** The `raw_body` upload route goes through the function and answers 413 above about 4.5 MB; use `x.blobs.upload`. `upload` returns every part's URL at once, so a very large number of parts can push its response past Lambda's 6 MB.

### Image variants and the edge cache (`edge`)

`pub const edge: server.Edge = server.Edge(images: Some("IMAGES"), cache: Some(server.EdgeCache(env: "MEDIA_CACHE", seconds: 86400)))` (needs `blobs` and `media`, article 83) makes `<entry prefix>/_yumemi/media/<kind>/<id>/<key>?v=<name>` serve the `media` variant `name`.

- **Variants.** On Workers the Images binding `IMAGES` converts once to WebP and stores `<key>/<name>`. Lambda does not convert: it serves a stored `<key>/<name>` if there is one, else the original (`x-yumemi-variant: original`).
- **The edge cache** holds only media a viewer with no session and no declaration mark could read. On Workers it is the Cache API, purged by tag with env `MEDIA_CACHE_ZONE` and secret `MEDIA_CACHE_TOKEN`; on Lambda it is the CloudFront in front, by the response's `s-maxage`, purged with `CreateInvalidation` on env `MEDIA_CACHE_DISTRIBUTION` (the execution role needs `cloudfront:CreateInvalidation`). A target without its purge settings does not cache.
- **Purging.** After hiding a row, call `x.blobs.purge([{kind: "post", id}])` from an Attached ★. That is the only purge: after a Gleam Service's write, a cron job, a queue consumer or the framework's sweeps, edge copies stay up to `seconds`.
- **CloudFront.** Put the query `v` in the cache key, keep cookies out of it, and set the minimum TTL to 0 (above 0 CloudFront may keep a `private` response).
- **With `judge`.** An edge hit is answered at check 2, before the `early`, `origin_always` and `judge` hooks, so a `judge` that tells requests apart by header does not work together with the edge cache.
- What Lambda drops (conversion, the in-function edge) is listed in `/_yumemi/health`'s `dropped` and in a generator warning.

### Per-owner sealing, key rotation and lookup values (`seals`, `Rekey`)

- **Sealing.** Declare `pub const seals: List(server.Seal)`, e.g. `Seal(name: "chat", kek: "KEK_A", previous: Some("KEK_A_PREV"), dek: PerOwner(entity: "chat"))`, and type a field `Sealed(String, OwnerKey)` on the owner Entity or on an Entity that holds it (`Held` / `Has`). Write it with `sealed.for_owner(value)`. Each owner row gets its own 32-byte DEK, wrapped by the KEK read through the target's `secret(kek)` and stored in `framework.<name>_key` (apply `db/framework/seal_<name>.sql` before deploying). The AAD binds the value to the Entity, the owner key and the row key. A read Service returns the plaintext only when its allow passed; elsewhere the field encodes as `null`. There is no function to open a sealed value in Gleam (articles 76 and 77).
- **Rotation.** Put the new key in `kek`, the old one in `previous`, and add `server.Rekey(seal: "<name>")` to a `cron` schedule. Each wake re-wraps up to 1,000 DEKs from `previous` to `kek` with a per-row compare-and-swap; every DEK opens with one of the two keys at every point, even if a wake stops half way, and the next wake continues. Each wake logs `{"yumemi":"cron.rekey",…,"rewrapped","failed","remaining"}`; once `remaining` is 0, remove the `previous` secret. A `Rekey` whose seal is not declared or has no `previous` stops the generator (article 84).
- **Rotation limit.** Each wake starts from the beginning of the table. Rows that open with neither key are skipped and counted in `failed`, but if more than 1,000 of them come first, no wake re-wraps anything and `remaining` never reaches 0. Watch `failed`.
- **Lookup values.** `secret.lookup(value, label)` makes an HMAC-SHA256 under the target's `SECRET_HMAC`, separated by `label` (dotted lowercase words such as `customer.phone`). Put it in a read's `Secret` argument to match stored values without storing the plaintext. A hand-written verb's ★ gets the same value from `x.lookup(label, value)` — note the reversed order — which does not check the label: a swapped call stores a value no read will match.

### Failure codes and statuses (`failures`)

`pub const failures: List(server.Failure)` gives a Service's business failures (the Logic's `Fail`) their HTTP status.

- `Status(code: "name_taken", status: 409)` applies to the code everywhere; `ServiceStatus(service: "store_read", code: "not_found", status: 404)` only to that Service, and comes first. A code in neither goes to the ★ hook `failure_status`, else 422. Statuses are 400–599 (article 65).
- `Constraint(name: "note_title_key", code: "title_taken")` turns a violation of the database constraint `note_title_key` (unique, foreign key, check, exclusion) into the business failure `title_taken` (`{"code":"title_taken"}`, status from the same table). A violation not in the table is still 503 `unavailable`. The ★ hook `db_error` runs before the table.
- A PostgreSQL `RAISE` business failure (SQLSTATE `P0001`), such as a failed `checks` statement of a hand-written verb, reads the same table: `ServiceStatus`, then `Status`, then `failure_status`, then 422.

### Intake (`intake`)

`pub const intake: List(server.Intake)` overrides what an entry does before the Service.

- **`EmptyIsNone(service:)`** reads an empty string `''` in an `Option(_)` of that Service's Args (inside records and lists too) as `None`, for forms whose empty field arrives as `''`. Without it `''` is `Some("")`.
- **`Idempotent(service:, enabled: False)`** turns the idempotency record off for that Service: a request with `Idempotency-Key` (or the MCP argument `_idempotency_key`) runs as if it had none — nothing is looked up or stored — so a response that must be shown once (a secret, a claim code) is never replayed. `True` is the default.
- **`Origins(entry:, env:)`** makes the Origin check of that entry's writes and live socket accept only the origins in the variable, separated by commas or spaces. An item without a scheme is a host (`admin.example.com` → `https://admin.example.com`), so a `<NAME>_HOST` variable can be named directly. Scheme and host are compared in lower case and without the default port (`:443` for `https`, `:80` for `http`); a refused write is 403 with one log line naming the request's origin and the entry. An empty or missing variable refuses every write and live socket of the entry. Without the declaration an entry accepts every host of the App, as before.
- Exit 4: a name that is not a Service, `Idempotent` on a read Service or both `True` and `False` for one Service, `Origins` for an unknown entry, twice for one entry, or for an API key entry.

**A record Arg is read from a JSON object.** An Args field whose type is a record (one constructor, every field labelled, no type parameters, in any module of the app) is read from a JSON object by the same rules as an Args field — `Option`, `List`, value types, enums and nested records. A field that cannot be read is `invalid_argument` with `field` set to its path (`"meta.inner.on"`). On a `GET` the record is the JSON text in one query key, and a live module sends an empty `List(record)` as `[]`. A record the decoder cannot derive (a tuple, a `Dict`, a record that contains itself) still needs the hook `arg_<service>_<field>`.

### Business failures in queues and cron

- **Not retried.** When an outbox delivery ends in a business failure (the Logic's `Fail`, `step.reject`, or a `P0001` `RAISE`), the row is marked done and one `{"yumemi":"outbox.failed",kind,id,reason,code}` line is logged; it is not retried by the queue or resent by the hourly sweep. A `step.reject`'s refusing verb is written in the same transaction as the done mark. A cron `EachDue` skips a row that fails that way, runs the rest, and logs `{"yumemi":"cron.failed",job,reason,code}`. Database and connector failures are retried as before. To run a failed piece of business again, create the row again (done rows are not sent).
- **`conflict` is retried, and counted.** A delivery that lost a verb's compare-and-swap (`conflict`) goes back to the queue. From the third delivery on it logs `{"yumemi":"outbox.conflict_repeated",kind,id,attempts}` (the count is the queue's `attempts`, SQS's `ApproximateReceiveCount`). With wrangler's `max_retries` or SQS's `maxReceiveCount` below 3 no line is ever logged, and a cron `EachDue` `conflict` is not counted.

## The gate and the CMS features (0.12)

0.12 moves the features every business CMS needs into the framework: declarations, consents, counting pageviews (with uniques and visits), the CSP and image variants. The app only names kinds and values in closed vocabularies; nothing application-specific is spelled in the framework, the runtime or the generator. This is a breaking change.

**The gate** (`<face>/src/gate.gleam`, `pub const gate: Gate`):

```gleam
Gate(
  sign_in: SignIn(path:, fallback_origin:),
  rules: List(Rule),            // Rule(pages, except, checks)
  redirects: List(Redirect),    // Redirect(pages, when, to)
  csp: List(Csp),               // was frame_src (the entry's frame_src is gone too)
  pageview: Pageview,           // NoPageview | Pageview(pages, only, fields, sink)
)
Check = SignedIn(fail) | Declared(kind, fail) | SubjectKind(kinds, fail) | Consented(kind, fail)
When  = WhenDeclared(kind) | WhenSignedIn
```

- **Failure texts.** These are every body the generated gate and shell answer on their own (a check's `Fail` answers with what the app wrote: `RedirectBack`, `ToSignIn`, or a `Deny` body):
  - `503 unavailable` — the session read (gate or shell) or a Page read (shell) answered 5xx, threw from the `APP` binding, or the session body was not JSON, and a gate without a session route. Never folded into `401`, `403` or an anonymous page; the original status and the cause go to `console.error`. When the gate cannot read the session on a page none of its rules or redirects cover, it hands the page on as not read, and the shell reads the session itself if the page needs it.
  - `401 unauthorized` (shell) — a non-`Option` session field (`FromSession`) and no subject: the session is anonymous or its read answered 4xx. An `Option` field gets `None` and the page renders.
  - `403 forbidden` — the gate refused a permission (a subject mismatch, or a session read that answered 4xx other than 404 on a check; a 401 or 403 on a `signed-in` check goes to its `Fail`), or a Page read answered 403.
  - `404 not found` — the gate's session read answered 404 on a check, the root Page read answered 404, or no page matches and there is no `SVELTE` binding (a widget read's 404 renders the widget as `None`).
  - `<status> root read failed` / `<status> widget read failed` (shell) — a Page read answered another 4xx; the status is the read's.
  - `500 PUBLIC_<NAME>_ORIGIN` / `500 PUBLIC_IDP_ORIGIN` (shell) — the origin variable a page reads is unset or empty; the body is the variable's name.
  - `500 invalid variable source` (shell) — a page variable with a source the shell does not know (a generator bug).

**Declarations** (`Declared(kind)`) are browser-level statements such as an age declaration. The app names the kinds in `src/server.gleam`:

```gleam
pub const browser: BrowserCookie = BrowserCookie(
  cookie: "_b", key_binding: "BROWSER_KEY", max_age_days: 400,
  declarations: [Declaration(kind: "<kind>", claim: "<kind>_declared_at", max_age_days: 395)],
)
```

- The same `Declared(kind)` shape is written in four places: the gate check, `When`, a Service's `requires`, and the attached roles `Declare(attached, kind)` (sets the declaration) / `NeedsDeclared(attached, kind)` (403 without it). A kind that is not in `browser.declarations`, or any declaration without `browser`, stops with exit 4 (rule 32); duplicated kinds or claims, a kind outside `[a-z][a-z0-9_]*` or a declaration longer than the cookie stop with exit 4 (rule 33).
- The signed cookie's payload is `{id, <claim>: time, ..}`. `id` (32 hex) is the browser mark; each declaration is a field on it. A declaration older than its own `max_age_days` reads as absent even while the cookie is valid. A 0.11 cookie (`{id, <claim>}`) reads as that declaration without being rewritten.
- **The key** (`key_binding`) is a Secret Store binding or a plain secret of at least 32 characters (0.16.0). A missing or shorter key is treated as missing: a request that would sign a mark or a declaration answers 503 and logs one `browser.key_missing` line (the env name and the reason, `absent` or `short`; never the value), and cookies are not read, so marks and declarations read as absent. Changing the key invalidates every existing browser cookie (marks and declarations).
- A missing declaration answers `403 {"code": "declaration_missing", "declaration": "<kind>"}`. The `ReadSession` route returns `declared: {<kind>: true}` (and no other declaration field).

**Consents** (`Consented(kind)`, `ConsentedFor(kind, subject: fn(args) -> String)`) are party-level. The app lists the kinds in `src/server.gleam` (`pub const consents: List(String)`); a kind outside it in a requirement or a gate check stops with exit 4 (rule 40). `ConsentedFor` matches the consent's subject against `subject(args)`. A missing consent answers `403 {"code": "consent_missing", "consent": "<kind>"}`. `ReadSession` returns every consent the party holds as `consents: {<kind>: true}`.

**The CSP** is `csp: [Csp(pages: List(Match), directives: [FrameSrc(hosts) | ImgSrc(hosts) | ConnectSrc(hosts) | MediaSrc(hosts)])]`. The gate sets `content-security-policy` on HTML responses of the matched Pages (directives of every matching `Csp` merged in order, hosts as `https://<host>`). Every declared directive starts with `'self'`, added by the generator, because the pageview receiver, the client navigation fetch and `/media/...` live on the same origin: `ConnectSrc(["api.example"])` becomes `connect-src 'self' https://api.example`. There is no way to drop `'self'` in 0.12. Hosts are `[a-z0-9.-]+` with one optional leading `*.`; a page outside the face's routes or a bad host stops with exit 4 (rule 38). There is no `script-src`. Client navigation still moves only between Pages whose CSP string equals the current document's.

**Counting pageviews** (`Pageview(pages, only, fields, sink)`):

- `only` uses the gate's `When`. The gate checks it when it marks a page, and the receiver checks it again when an event arrives; the app writes the condition once.
- `fields` is closed: `NavKind` (`kind`: `initial` / `reload` / `spa`, back and forward are `spa`), `ClientAt`, `Path`, `Previous` (`prev`, the tab's previous event id), `Referrer` (`referrer_path` on the same origin, else `referrer_host`, only without a previous event) and `FromQuery(name, param, Slug(max))` (`[a-z0-9_]{1,max}`, max 1–64). No regular expression strings are accepted. The framework always adds the event `id`; the previous-event key is `yumemi:pageview:<face>`; the visit window (30 minutes) and the per-browser limit (60 per minute) are fixed. Duplicate field names, a `FromQuery` name that is one of the receiver's event fields (`id`, `kind`, `client_at`, `path`, `prev`, `referrer_path`, `referrer_host`), a bad `param` or `max` stop with exit 4 (rule 35); a page outside the routes stops with exit 4 (rule 34).
- **One sender.** The gate only adds `<meta name="yumemi-pageview">` to a counted page (200 HTML, a `pages` Page, `only` holds), on a page load and on a client navigation fetch alike; it emits no inline script. The sender is `yumemi/front/pageview.mjs`, started by the generated `client.mjs` (a face with a `pageview` gets a `client.mjs` even without islands). It posts once after a page load (after `requestIdleCallback`; a prerendered page waits for activation; a bfcache restore is not counted) and once per client navigation at the Navigation API's `navigatesuccess`, reading the mark in the current document. Only a navigation that was intercepted (`navigation.transition` is not `null` at `navigatesuccess`) counts; a fragment-only move and a same-document `history.pushState` / `replaceState` (an island updating the query) fire `navigatesuccess` too but are not counted. `navigate.mjs` does not send.
- **The receiver** is `<entry prefix>/_yumemi/pageviews` on the face's entry and always answers `202` with no body. It drops bots and monitors (`cf.verifiedBotCategory`, user agent) and prefetches (`Sec-Purpose: prefetch`) without a row, keeps only the declared fields, and drops malformed events, all silently. An unexpected failure (an SQL error such as a missing table, an exception from the Service, a missing configuration) still answers `202` but is written to `console.error`, so lost events can be found. It also drops (0.16.0) an event whose `path` contains `?` or `#`, and drops such a `referrer_path` from the event: the generated sender always sends a pathname.
- **The browser mark** is set by the receiver: with `Store`, the first event that passes `only` from a browser without a valid cookie gets a mark-only cookie (`{id}`); with `ToService`, only such an event that also reaches a Service carrying the mark (`Carried(.., name: "browser", ..)`) gets one. The cookie has the `browser` cookie's attributes (`HttpOnly; Secure; SameSite=Lax; Max-Age=<max_age_days>`, `Domain=COOKIE_DOMAIN`). A later declaration adds its field to the same mark.
- `sink: Store(resolve: Option(String), rollup_by: List(String), exclude_when: List(String))` keeps events in framework tables (`framework.pageview_mark` / `_visit` / `_event` / `_rollup`); an event row keeps the mark and, when the request carries a signed-in session, its party (`party`). Same-id resends, the 61st event in a minute and two tabs at once are handled under the mark's row lock (`framework.pageview_record`). `resolve` names a Service with `Args(path: String)` whose `Out` carries the business dimensions; `rollup_by` names `Out` fields to roll up by, `exclude_when` names `Out` `Bool` fields whose true events are stored but not counted (the owner's and the operators' own views). The daily rollup (cron `0 1 * * *`) rebuilds the previous and the current UTC day and their months: page views, uniques (marks), visits and roaming visits (visits with 2+ views), per site, per path and per `rollup_by` field. A `Store` without `browser`, or whose `fields` lack `Path` (the store counts by path), stops with exit 3; an unknown `resolve` or field stops with exit 4 (rule 37).
- **The DDL is generated, not applied.** A `Store` makes the generator write `db/framework/pageview.sql` (tables, indexes and the three functions). Applying it to a database is the app's DDL step.
- `sink: ToService(service)` is a named escape hatch: the receiver runs its checks (fields, `only`, bots, prefetch) and calls the app's Service with Args built from the event fields (rule 36: `Args` must have `id`, else exit 3; every Args field must be one of the event's field names, fields that may be absent must be `Option`, and its type must decode from the event's value, a string, or one of `initial` / `reload` / `spa` for `kind`: `String`, a value type, an `arg_*` hook, `Datetime` for `client_at`, a bare enum with all three for `kind`, else exit 4; the Service's `allow` must have an `Anyone` or a `Party` clause, else exit 3, since the receiver passes events only through those two). The receiver evaluates the Service's `requires` (declarations and consents, as for any call) and the `anyone` / `party` clauses; an event that fails either never reaches the Service and sets no cookie. It does not apply `phaseGates`, `suspended`, or the `judge` / `write_gate` hooks. The mark is set only when the Service carries it (`Carried(.., name: "browser", ..)`); the mark, the party and the subject reach the root as usual. Resends, the per-minute limit and concurrent tabs are the Service's job. The generator counts it in the face's escape line (exit 0, also in `_diagnostics.txt`). Since 0.16.0 the receiver is the only caller of that Service: its route is taken out of HTTP routing and the MCP tools (a direct call is 404); naming it in `routes` (`Route` / `RouteVia`) or `aliases` stops the generator (article 66), and so does a face that reads or calls it — a Block, a Widget, a Component's `calls` or `reloads` (article 67). An app that took the route out with the `route_skip` hook can drop that line.
- **Who is responsible.** Pageview counting sets a signed, HttpOnly first-party cookie holding a random identifier, and sends only the fields you declare to your own API; nothing goes to third parties. Whether you must disclose this, ask for consent, or offer an opt-out depends on the laws that apply to your service (for example Japan's Telecommunications Business Act Art. 27-12 and the APPI, or the EU ePrivacy Directive Art. 5(3) and the GDPR). That responsibility lies with the operator of the application, not with yumemi; if your users need to opt in, count only after their action through `only`.

**Colours in Args.** A Service's `Args` field typed `color.Color` (or `Option(color.Color)`) is decoded with `color.parse`; a broken colour answers `400 invalid_argument` with its field and never reaches the Service.

**Image variants.** `pub const media: Media = Media(path:, variants: [ImageVariant(name:, width:, height: Option(Int), fit: ScaleDown | Cover | Contain)], theme_background:)` in `src/server.gleam` makes the generator write `<face>/src/gen/media.gleam` per face: a closed `Variant` type, `name(variant)`, `theme_background` and `url(blob, variant)` (`<path>/<key, each "/"-separated segment percent-encoded>?v=<name>`). Duplicate or badly spelled names, or a `theme_background` outside the table, stop with exit 4 (rule 39). Serving, caching and purging stay in the app.

## Built-in Authentication & IdP (0.21.0)

Declaring `pub const auth: server.Auth` in `src/server.gleam` generates a standalone identity provider (IdP) alongside the application, plus the App-side authentication defaults, OAuth 2.1 MCP authorization server, ES256 short-lived token issuance, and outbox-backed revocation tasks. **An app without `server.auth` gets the same generated files as 0.20.0, byte for byte** (apart from the version string).

### Separation of IdP and App

- **Separate databases/roles.** The IdP reads and writes only the `auth` schema (`db/auth/auth.sql`, plus `db/auth/oauth.sql` when `clients` is non-empty and `db/auth/short_tokens.sql` when `short_tokens` is declared). The generated shell wraps the database handle with a schema isolation guard refusing `USAGE` on `app` and `framework`.
- **Internal RPC / signed HTTP.** The App calls `AuthSystem` over Workers Service Binding (`env.AUTH`) or `yumemi-system-v2` signed POST (`AUTH_URL`, `YUMEMI_AUTH_SYSTEM_KEY`, distinct from `YUMEMI_APP_SYSTEM_KEY`). The IdP calls `AppSystem` (`env.APP` or `APP_URL`, `YUMEMI_APP_SYSTEM_KEY`) to flush revocations (`revoke_pending_version`) and resolve MCP grant subjects.
- **Host and `COOKIE_DOMAIN`.** With `OwnHost(env:)`, `CookieDomain(env:)` is required and `COOKIE_DOMAIN` must be a suffix domain covering the IdP host. With `SharedHost(entry:)`, `HostOnly` is allowed: omit `COOKIE_DOMAIN` so session cookies carry no `Domain` attribute.
- **Cron scheduling.** The IdP runs `0 * * * *` (guarded by `auth.cron_lease`) to sweep expired rows and rotate ES256 signing keys. On Lambda, any app declaring `server.auth` always receives a `* * * * *` schedule for retrying `framework.auth_task` (unless a `* * * * *` schedule is already present).

### Key environment variables and secrets

- **Core IdP secrets:** `PEPPER`, `EMAIL_HMAC`, `PROOF_HMAC` (32+ characters each), `KEK_IDP` (base64/base64url 32-byte AES-GCM key), plus `PHONE_HMAC` when `phone` is declared.
- **System keys:** `YUMEMI_APP_SYSTEM_KEY` and `YUMEMI_AUTH_SYSTEM_KEY` (32+ characters, must differ), with optional `*_PREVIOUS` keys for rotation.
- **App HTTP fallback (Lambda):** `AUTH_URL` and `YUMEMI_AUTH_SYSTEM_KEY`.
- **OAuth / short tokens:** optional `MCP_RESOURCES` (JSON override map from resource URL to `SessionMcp` entry name), env vars named by `Dcr` / `Cimd` / `Static` / `IdentityClient`, and `short_tokens.kek` / audience / viewer domain env vars.

### OAuth 2.1 MCP server, ES256 keys, Token Exchange, Viewer, and `IdentityClient`

- **OAuth 2.1 MCP (`/.well-known/oauth-authorization-server`, `/oauth/register`, `/oauth/authorize`, `/oauth/token`, `/oauth/revoke`).** Supports DCR (public clients only with IP sliding-window rate limit), CIMD (strict SSRF guard and 1-hour cache), and Static clients (loopback, fixed URIs, `FromEnv`, optional confidential secret). Authorization codes are single-use PKCE `S256`; code reuse or cross-client refresh forcibly revokes the grant and linked `auth.proof` rows. `/oauth/revoke` filters token shape (`yma_...` / `ymr_...`) and calls 2-arg `grant_revoke(token, client.id)`.
- **ES256 signing key rotation and JWKS (`/.well-known/jwks.json`).** Keys are WebCrypto ECDSA P-256 (`ES256`), sealed with AES-GCM (AAD = `kid`) under `short_tokens.kek`, and managed across `current`, `next`, `previous`, and `retired`. Signatures are emitted as raw 64-byte IEEE P1363 (`r || s`). Promotion happens after 30 days (with `next` published for at least 24 hours); `previous` retires after 15 minutes and a new `next` is generated. JWKS returns only public JWKs (`d` never exposed) with `Cache-Control: public, max-age=300` and CORS headers.
- **RFC 8693 Token Exchange and `AuthTask.ProofRevoke`.** The App extracts only the token matching `medium` (`mcp` Bearer `yma_...` or `session` App session id — never reading `__Host-auth`), verifies `sub` and `aud` on the returned JWT, and caches short-lived tokens per isolate. The IdP validates the audience pattern and live ledger row (`auth.proof` / `auth.browser.app_session_hash`), adds declared `names` claims, signs the JWT, and records `auth.mint`. `AuthSystem.proof_revoke` is idempotent and returns `{ revoked }` with HTTP 200.
- **Viewer Token (`/oauth/viewer`, `/oauth/viewer/token`).** Browser/server-only (no CORS headers, `OPTIONS` returns 404). Enforces single-label `host` (`plausibleViewerHost`), 60-second one-time `auth.viewer_code` with PKCE `S256` (burned on verifier mismatch), and issues ES256 JWTs with the declared `typ`, `aud`, and TTL (omitting `client_id` and `act`).
- **`IdentityClient` (`src/yumemi/auth/identity_client.mjs`).** Strictly isolated in one file (never imported by `oauth.mjs`, `exchange.mjs`, `viewer.mjs`, `upstream.mjs`, or `password_flow.mjs`). Exposes `GET <path>` and `POST <path>/token` with no CORS headers, stays closed when env vars are empty, verifies client secrets with constant-time SHA-256 comparison, uses 60-second one-time `auth.access_code`, and returns only verified email addresses (`{ email: null, email_verified: false }` otherwise).

### Articles 92–104 (static checks for `server.auth`)

- **Article 92** (exit 4): `auth.methods` is empty or repeats a method; `session_days` is outside `1..365`; `PasswordPolicy` fields are out of bounds; `auth.names` repeats an item.
- **Article 93** (exit 3): `auth.same_email` is missing (must be chosen explicitly: `Separate` or `Merge`).
- **Article 94** (exit 4): `OwnHost` is paired with `HostOnly`; `SharedHost` does not point to a `Session`/`SessionMcp` entry with `AllPages`; an entry/media/route/alias path overlaps `/auth`, `/oauth`, or reserved IdP `/.well-known/*` paths.
- **Article 95** (exit 4): `mail: None` with Password or `Invite`/`Reissue`/`SendMail` ports, or invalid `daily_budget` / empty `zone`.
- **Article 96** (exit 4): `human` declared without `pub const challenge`, or `human.on` is empty or has duplicates.
- **Article 97** (exit 4): phone ports declared while `auth.phone` is `None`, or `allowed_prefixes` is empty / not valid E.164 prefixes.
- **Article 98** (exit 4): mismatch between `SessionMcp` entries and MCP `auth.clients`; duplicate `Dcr`/`Cimd`/static id; invalid `Static` fields or entries; entry overlap between `Static` and third-party `Dcr`/`Cimd`; invalid or reserved `IdentityClient` path.
- **Article 99** (exit 3/4): invalid `brand` face or empty name; missing or unsafe (script/active-content) logo SVG; `no_subject: SendTo` pointing outside the brand face's routes; malformed `security_txt`.
- **Article 100** (exit 4): `ExchangeToken`/`ProofRevoke` without matching `auth.short_tokens`; neither `exchange` nor `viewer`; shared `typ`; `ttl_seconds` outside `1..86400`; `LowerAlnum` outside `1..63`; or `callback_path` not starting with `/`.
- **Article 101** (exit 4): subject Entity or `storage` schema conflicts with `"auth"`.
- **Article 102** (exit 4): invalid, reserved, or colliding env / secret / binding names across auth declarations.
- **Article 103** (exit 4): `AuthTask` used outside a Write Service, or destructive `AuthCall` (`EraseCall`/`DropCall`/`DisableCall`) used in a Service whose `allow` is not `[System]`.
- **Article 104** (exit 4): `pub const auth` declared outside `src/server.gleam`, or `src/entry.gleam` has no `Session` or `SessionMcp` entry.

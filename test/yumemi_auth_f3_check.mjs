// F3 verification script:
// - App framework DDL idempotency (credential_floor, session with uuid->text upgrade, grant)
// - Generated framework/* SQL execution on real PostgreSQL for 0 / 1 (with & without lifecycle/ReadFrom) / 2+ Subjects
// - Critical checks: multi-subject no auto-pick, credential_floor revokes both session and grant,
//   2-arg grant_revoke(token, client) vs 1-arg grant_revoke(uuid), guardedDatabase 503 on shared auth schema,
//   Lambda Postgres(env) string binding cache hit (F4 P1-1), MCP_AUTHORIZATION_SERVER auto-derivation
// Output format: one line per check (`ok <name>` or `NG <name> -- <reason>`).
import fs from "node:fs";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { spawn, spawnSync } from "node:child_process";
import { fileURLToPath, pathToFileURL } from "node:url";

const thisFile = fileURLToPath(import.meta.url);
const root = process.cwd();

export function run_check() {
  const result = spawnSync(process.execPath, [path.resolve(root, "test/yumemi_auth_f3_check.mjs")], {
    cwd: root,
    encoding: "utf8",
    maxBuffer: 64 * 1024 * 1024,
    timeout: 300000,
  });
  return `${result.stdout}${result.stderr ? `\nSTDERR ${result.stderr}` : ""}${result.error ? `\nERROR ${result.error.message}` : ""}`.trim();
}

export function write_file(dir, relPath, content) {
  const full = path.join(dir, relPath);
  fs.mkdirSync(path.dirname(full), { recursive: true });
  fs.writeFileSync(full, content, "utf8");
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === thisFile;
if (isMain) {
  const results = [];
  const check = (name, ok, detail = "") => {
    results.push(ok ? `ok ${name}` : `NG ${name} -- ${detail}`);
  };

  const pgMod = await import("pg");
  const pg = pgMod.default ?? pgMod;

  const gleamMod = (rel) => pathToFileURL(path.join(root, "build/dev/javascript/yumemi", rel)).href;
  const authApp = await import(gleamMod("yumemi/gen/emit/auth_app.mjs"));
  const mcpEmit = await import(gleamMod("yumemi/gen/emit/mcp.mjs"));
  const model = await import(gleamMod("yumemi/gen/model.mjs"));
  const authText = await import(gleamMod("yumemi/auth_text.mjs"));
  const { toList } = await import(pathToFileURL(path.join(root, "build/dev/javascript/yumemi/gleam.mjs")).href);
  const { Some, None } = await import(pathToFileURL(path.join(root, "build/dev/javascript/gleam_stdlib/gleam/option.mjs")).href);

  const { runtime } = await import(gleamMod("yumemi/server/runtime.mjs"));
  const { appMethods } = await import(gleamMod("yumemi/server/system.mjs"));
  const { guardedDatabase, APP_ISOLATION_SQL } = await import(gleamMod("yumemi/server/db_isolation.mjs"));
  const { http } = await import(gleamMod("yumemi/server/http.mjs"));

  const work = fs.mkdtempSync(path.join(os.tmpdir(), "yumemi-f3-pg-"));
  const children = [];
  let cleaned = false;
  const cleanup = () => {
    if (cleaned) return;
    cleaned = true;
    for (const child of children) {
      try {
        child.kill("SIGTERM");
      } catch {}
    }
    try {
      fs.rmSync(work, { recursive: true, force: true });
    } catch {}
  };
  process.on("exit", cleanup);
  for (const sig of ["SIGTERM", "SIGINT", "SIGHUP"]) {
    process.on(sig, () => process.exit(1));
  }

  const freePort = () =>
    new Promise((resolve) => {
      const s = net.createServer();
      s.listen(0, "127.0.0.1", () => {
        const { port } = s.address();
        s.close(() => resolve(port));
      });
    });

  const versions = fs
    .readdirSync("/usr/lib/postgresql")
    .map(Number)
    .filter(Number.isInteger)
    .sort((a, b) => a - b);
  const version = versions.includes(18) ? 18 : versions.at(-1);
  const bin = (name) => `/usr/lib/postgresql/${version}/bin/${name}`;
  const data = path.join(work, "data");
  const init = spawnSync(
    bin("initdb"),
    ["-D", data, "-U", "postgres", "--auth=trust", "--no-sync", "-E", "UTF8", "--locale=C"],
    { encoding: "utf8" },
  );
  if (init.status !== 0) {
    console.log(`NG initdb -- ${init.stderr}`);
    process.exit(1);
  }
  const pgPort = await freePort();
  const server = spawn(
    bin("postgres"),
    [
      "-D",
      data,
      "-p",
      String(pgPort),
      "-k",
      work,
      "-c",
      "listen_addresses=127.0.0.1",
      "-c",
      "fsync=off",
    ],
    { stdio: ["ignore", "pipe", "pipe"] },
  );
  children.push(server);
  await new Promise((resolve, reject) => {
    let log = "";
    const onData = (chunk) => {
      log += chunk;
      if (log.includes("ready to accept connections")) resolve();
    };
    server.stdout.on("data", onData);
    server.stderr.on("data", onData);
    server.on("exit", (code) => reject(new Error(`postgres exited ${code}: ${log}`)));
  });

  const baseConn = (db) => `postgresql://postgres@127.0.0.1:${pgPort}/${db}`;
  const admin = new pg.Client({ connectionString: baseConn("postgres") });
  await admin.connect();

  const makeAuth = () =>
    new model.Auth(
      new model.OwnHost("AUTH_HOST"),
      new model.HostOnly(),
      toList([]),
      new model.Separate(),
      false,
      new None(),
      new None(),
      new None(),
      30,
      toList([]),
      new model.RefuseNoSubject(),
      toList([]),
      new model.Brand("Demo", "public", new None()),
      authText.ja,
      new None(),
      new None(),
    );

  // Build minimal model.App values for 0 / 1 / 2 subjects
  const makeServer = (auth, storage = []) =>
    new model.Server(
      true,
      toList([]),
      toList([]),
      toList([]),
      toList([]),
      toList([]),
      toList(storage),
      toList([]),
      toList([]),
      toList([]),
      new None(),
      toList([]),
      toList([]),
      new None(),
      toList([]),
      toList([]),
      new None(),
      toList([]),
      toList([]),
      toList([]),
      toList([]),
      toList([]),
      new None(),
      toList([]),
      toList([]),
      new None(),
      toList([]),
      toList([]),
      toList([]),
      toList([]),
      toList([]),
      new None(),
      new Some(auth),
    );

  const mcpEntry = new model.Entry(
    "public",
    "/api",
    new model.AuthenticatedAdmit(),
    new model.AnyEntrySubject(),
    new model.AllServices(),
    new model.SessionMcpCredential(),
  );

  const makeProp = (name, modName, typeName) =>
    new model.Prop(
      name,
      false,
      false,
      new model.ValueProp(new model.TypeRef(modName ? new Some(modName) : new None(), typeName, toList([]))),
    );

  const makeField = (entityName, name, col = name) =>
    new model.FieldDef(
      entityName,
      name,
      col,
      "String",
      "text",
      false,
      false,
      false,
      false,
      new None(),
      new None(),
    );

  const makeEntity = ({ module, name, keyCol, props, phases = [], pathKeyProps = [] }) =>
    new model.Entity(
      module,
      name,
      name,
      module,
      "app",
      toList(props),
      toList(props.map((p) => makeField(name, p.name, p.name))),
      toList([]),
      toList(phases),
      keyCol,
      keyCol,
      toList([keyCol]),
      toList([keyCol]),
      new None(),
      new None(),
      toList(pathKeyProps),
      module,
      true,
      toList([]),
      toList([]),
      toList([]),
      toList([]),
      new None(),
      toList([]),
      toList([]),
    );

  const makeApp = (entities, storage = []) =>
    new model.App(
      toList([]),
      toList(entities),
      toList([]),
      toList([]),
      toList([]),
      toList([]),
      toList([]),
      toList([mcpEntry]),
      toList([]),
      makeServer(makeAuth(), storage),
      toList([]),
      toList([]),
      toList([]),
    );

  const queriesMap = (app) => {
    const out = {};
    for (const pair of mcpEmit.queries(app)) out[pair[0]] = pair[1];
    for (const pair of authApp.queries(app)) out[pair[0]] = pair[1];
    return out;
  };

  const wrapPg = (client) => ({
    async query(text, params = []) {
      const res = await client.query(text, params);
      return res.rows;
    },
    async transaction(ops) {
      await client.query("BEGIN");
      try {
        const results = [];
        for (const op of ops) {
          const res = await client.query(op.sql, op.params ?? []);
          results.push(res.rows);
        }
        await client.query("COMMIT");
        return results;
      } catch (e) {
        await client.query("ROLLBACK");
        throw e;
      }
    },
  });

  try {
    await admin.query("CREATE DATABASE f3_zero;");
    await admin.query("CREATE DATABASE f3_single;");
    await admin.query("CREATE DATABASE f3_single_plain;");
    await admin.query("CREATE DATABASE f3_multi;");
    await admin.query("CREATE DATABASE f3_shared;");
    await admin.query("CREATE DATABASE f3_upgrade;");

    const floorDdl = authApp.credential_floor_ddl();
    const sessionDdl = authApp.session_ddl();
    const grantDdl = mcpEmit.grant_ddl();
    const requireRowsDdl = `
      CREATE SCHEMA IF NOT EXISTS framework;
      CREATE OR REPLACE FUNCTION framework.require_rows(n bigint, code text) RETURNS boolean AS $$
      BEGIN
        IF n = 0 THEN RAISE EXCEPTION '%', code USING ERRCODE = 'P0001'; END IF;
        RETURN true;
      END;
      $$ LANGUAGE plpgsql;
    `;

    // 1. Upgrade existing uuid subject_id -> text idempotently
    {
      const db = new pg.Client({ connectionString: baseConn("f3_upgrade") });
      await db.connect();
      try {
        await db.query(`
          CREATE SCHEMA framework;
          CREATE TABLE framework.session (
            id text NOT NULL PRIMARY KEY,
            party text NOT NULL,
            subject_kind text,
            subject_id uuid,
            credential_version integer NOT NULL DEFAULT 0,
            created_at timestamptz NOT NULL,
            expires_at timestamptz NOT NULL,
            revoked_at timestamptz
          );
        `);
        await db.query(sessionDdl);
        await db.query(sessionDdl);
        await db.query(floorDdl);
        await db.query(floorDdl);
        await db.query(grantDdl);
        await db.query(grantDdl);
        const col = await db.query(`
          SELECT data_type FROM information_schema.columns
          WHERE table_schema='framework' AND table_name='session' AND column_name='subject_id';
        `);
        check(
          "session_ddl_upgrades_uuid_to_text_idempotently",
          col.rows[0]?.data_type === "text",
          JSON.stringify(col.rows),
        );
      } finally {
        await db.end();
      }
    }

    const now = new Date("2026-12-20T00:00:00.000Z");
    const expires = new Date("2027-01-19T00:00:00.000Z").toISOString();
    const secretEnv = { SECRET_HMAC: "s".repeat(32) };

    // 2. Zero subjects
    {
      const db = new pg.Client({ connectionString: baseConn("f3_zero") });
      await db.connect();
      try {
        await db.query(requireRowsDdl);
        await db.query(floorDdl);
        await db.query(sessionDdl);
        await db.query(grantDdl);
        const sql = queriesMap(makeApp([]));
        const sid = "0".repeat(32);
        await db.query(sql["framework/session_issue"], ["p1", sid, 1, expires]);
        const resolved = await db.query(sql["framework/session_resolve_staff"], [sid, now.toISOString(), true]);
        const onboard = await db.query(sql["framework/session_onboard"], [sid, "p1", "x"]);
        const switched = await db.query(sql["framework/session_subject_staff"], [sid, "p1", "x", "y"]);
        const gs = await db.query(sql["framework/grant_subjects"], ["p1"]);
        const gr = await db.query(sql["framework/grant_resolve"], ["nonexistent", now.toISOString()]);
        check(
          "zero_subject_all_sql_run",
          resolved.rows.length === 1 &&
            resolved.rows[0].party === "p1" &&
            resolved.rows[0].subject_kind === null &&
            onboard.rows.length === 0 &&
            switched.rows.length === 0 &&
            gs.rows.length === 0 &&
            gr.rows.length === 0,
          JSON.stringify({ resolved: resolved.rows }),
        );
      } finally {
        await db.end();
      }
    }

    // 3. Single subject WITH Lifecycle + ReadFrom + path_key
    {
      const db = new pg.Client({ connectionString: baseConn("f3_single") });
      await db.connect();
      try {
        await db.query(requireRowsDdl);
        await db.query(floorDdl);
        await db.query(sessionDdl);
        await db.query(grantDdl);
        await db.query(`
          CREATE SCHEMA app;
          CREATE TABLE app.store (id text PRIMARY KEY, party text NOT NULL, handle text NOT NULL, name text NOT NULL, phase text NOT NULL);
          CREATE VIEW app.store_view AS SELECT id, party, handle, name, phase FROM app.store;
          INSERT INTO app.store VALUES ('s1', 'p1', 'my-store', 'My Store', 'onboarded');
          INSERT INTO app.store VALUES ('s2', 'p1', 'old-store', 'Old Store', 'retired');
        `);
        const store = makeEntity({
          module: "store",
          name: "Store",
          keyCol: "id",
          props: [
            makeProp("id", null, "String"),
            makeProp("party", "yumemi/party", "PartyId"),
            makeProp("handle", null, "String"),
            makeProp("name", null, "String"),
            makeProp("phase", null, "String"),
          ],
          phases: ["Draft", "Onboarded", "Retired"],
          pathKeyProps: ["handle"],
        });
        const sql = queriesMap(makeApp([store], [new model.ReadFrom("store", "store_view")]));
        const sid = "1".repeat(32);
        await db.query(sql["framework/session_issue"], ["p1", sid, 1, expires]);
        const r1 = await db.query(sql["framework/session_resolve_staff"], [sid, now.toISOString(), true]);
        check(
          "single_subject_auto_picks_and_uses_read_from_and_handle",
          r1.rows.length === 1 &&
            r1.rows[0].subject_kind === "store" &&
            r1.rows[0].subject_id === "s1" &&
            r1.rows[0].handle === "my-store" &&
            r1.rows[0].phase === "onboarded" &&
            r1.rows[0].subjects.length === 1,
          JSON.stringify(r1.rows),
        );
        const gs = await db.query(sql["framework/grant_subjects"], ["p1"]);
        check(
          "single_subject_grant_subjects_filters_live_phase",
          gs.rows.length === 1 && gs.rows[0].id === "s1" && gs.rows[0].name === "My Store",
          JSON.stringify(gs.rows),
        );
      } finally {
        await db.end();
      }
    }

    // 4. Single subject WITHOUT Lifecycle or ReadFrom
    {
      const db = new pg.Client({ connectionString: baseConn("f3_single_plain") });
      await db.connect();
      try {
        await db.query(requireRowsDdl);
        await db.query(floorDdl);
        await db.query(sessionDdl);
        await db.query(grantDdl);
        await db.query(`
          CREATE SCHEMA app;
          CREATE TABLE app.staff (id text PRIMARY KEY, party text NOT NULL, name text NOT NULL);
          INSERT INTO app.staff VALUES ('st1', 'p1', 'Alice');
        `);
        const staff = makeEntity({
          module: "staff",
          name: "Staff",
          keyCol: "id",
          props: [
            makeProp("id", null, "String"),
            makeProp("party", "yumemi/party", "PartyId"),
            makeProp("name", null, "String"),
          ],
        });
        const sql = queriesMap(makeApp([staff]));
        const sid = "2".repeat(32);
        await db.query(sql["framework/session_issue"], ["p1", sid, 1, expires]);
        const r = await db.query(sql["framework/session_resolve_staff"], [sid, now.toISOString(), true]);
        check(
          "single_subject_without_lifecycle_resolves_with_null_handle",
          r.rows[0]?.subject_kind === "staff" &&
            r.rows[0]?.subject_id === "st1" &&
            r.rows[0]?.handle === null &&
            r.rows[0]?.phase === null,
          JSON.stringify(r.rows),
        );
      } finally {
        await db.end();
      }
    }

    // 5. Multi subjects: no auto-pick, credential_floor revokes session & grant, grant_revoke 2-arg vs 1-arg
    {
      const db = new pg.Client({ connectionString: baseConn("f3_multi") });
      await db.connect();
      try {
        await db.query(requireRowsDdl);
        await db.query(floorDdl);
        await db.query(sessionDdl);
        await db.query(grantDdl);
        await db.query(`
          CREATE SCHEMA app;
          CREATE TABLE app.muse (id text PRIMARY KEY, party text NOT NULL, handle text NOT NULL, name text NOT NULL, phase text NOT NULL);
          CREATE TABLE app.staff (id text PRIMARY KEY, party text NOT NULL, name text NOT NULL);
          INSERT INTO app.muse VALUES ('m1', 'p1', 'muse-one', 'Muse One', 'onboarded');
          INSERT INTO app.staff VALUES ('st1', 'p1', 'Staff One');
        `);
        const muse = makeEntity({
          module: "muse",
          name: "Muse",
          keyCol: "id",
          props: [
            makeProp("id", null, "String"),
            makeProp("party", "yumemi/party", "PartyId"),
            makeProp("handle", null, "String"),
            makeProp("name", null, "String"),
            makeProp("phase", null, "String"),
          ],
          phases: ["Draft", "Onboarded", "Retiring", "Retired"],
          pathKeyProps: ["handle"],
        });
        const staff = makeEntity({
          module: "staff",
          name: "Staff",
          keyCol: "id",
          props: [
            makeProp("id", null, "String"),
            makeProp("party", "yumemi/party", "PartyId"),
            makeProp("name", null, "String"),
          ],
        });
        const sql = queriesMap(makeApp([muse, staff]));
        const sid = "3".repeat(32);
        await db.query(sql["framework/session_issue"], ["p1", sid, 1, expires]);

        // Critical (1): multi-subject session_issue + session_resolve_staff keeps subject NULL
        const rNull = await db.query(sql["framework/session_resolve_staff"], [sid, now.toISOString(), true]);
        check(
          "multi_subject_does_not_auto_pick",
          rNull.rows.length === 1 &&
            rNull.rows[0].subject_kind === null &&
            rNull.rows[0].subject_id === null &&
            rNull.rows[0].subjects.length === 2,
          JSON.stringify(rNull.rows),
        );

        // Explicit switch works
        const sw = await db.query(sql["framework/session_subject_staff"], [sid, "p1", "muse", "m1"]);
        check(
          "multi_subject_switch_subject_works",
          sw.rows[0]?.subject_kind === "muse" && sw.rows[0]?.subject_id === "m1",
          JSON.stringify(sw.rows),
        );

        // Issue grants via runtime + appMethods
        const rt = runtime({ SQL: sql, c: {} });
        const wrappedDb = wrapPg(db);
        const appSys = appMethods({
          database: () => wrappedDb,
          observe: () => {},
          issueSession: rt.issueSession,
          revokeParty: rt.revokeParty,
          resolveSession: rt.resolveSession,
          run: rt.run,
          grantSubjects: rt.grantSubjects,
          issueGrant: rt.issueGrant,
          refreshGrant: rt.refreshGrant,
          revokeGrant: rt.revokeGrant,
          mcpEntries: { public: null },
        })(secretEnv);

        const futureExp = new Date(Date.now() + 24 * 3600 * 1000).toISOString();
        const grantA = await appSys.grant_issue("p1", "public", "muse", "m1", "client_a", 1, futureExp);
        const grantB = await appSys.grant_issue("p1", "public", "staff", "st1", "client_b", 1, futureExp);

        // Critical (3): 2-arg grant_revoke enforces client ownership and blocks UUID
        const wrongClient = await appSys.grant_revoke(grantA.access_token, "client_b");
        const uuidBlocked = await appSys.grant_revoke(grantA.grant, "client_a");
        const rightClient = await appSys.grant_revoke(grantA.access_token, "client_a");
        check(
          "grant_revoke_two_arg_blocks_wrong_client_and_uuid",
          wrongClient === null && uuidBlocked === null && rightClient === grantA.grant,
          JSON.stringify({ wrongClient, uuidBlocked, rightClient, grantA: grantA.grant }),
        );

        // 1-arg grant_revoke(uuid) stays backward-compatible
        const grantC = await appSys.grant_issue("p1", "public", "muse", "m1", "client_c", 1, futureExp);
        const oneArgRevoked = await appSys.grant_revoke(grantC.grant);
        check(
          "grant_revoke_one_arg_uuid_still_works",
          oneArgRevoked === grantC.grant,
          JSON.stringify({ oneArgRevoked, expected: grantC.grant }),
        );

        // Critical (2): raising credential_floor invalidates BOTH session and grant
        const grantD = await appSys.grant_issue("p1", "public", "muse", "m1", "client_d", 1, futureExp);
        const hashD = await rt.grantHmac(secretEnv, grantD.access_token);
        const liveBefore = await rt.resolveGrant(wrappedDb, hashD, new Date().toISOString());
        await db.query(sql["framework/credential_floor"], ["p1", 2]);
        const sessAfter = await db.query(sql["framework/session_resolve_staff"], [sid, now.toISOString(), true]);
        const grantAfter = await rt.resolveGrant(wrappedDb, hashD, new Date().toISOString());
        check(
          "credential_floor_invalidates_both_session_and_grant",
          liveBefore !== null && sessAfter.rows.length === 0 && grantAfter === null,
          JSON.stringify({ liveBefore: Boolean(liveBefore), sessRows: sessAfter.rows.length, grantAfter }),
        );

        // Confirm grantB is still alive in DB before floor, invalidated by floor check
        const rawB = await db.query('SELECT revoked_at FROM framework."grant" WHERE id = $1', [grantB.grant]);
        check(
          "grant_revoke_client_does_not_touch_other_grant",
          rawB.rows[0]?.revoked_at === null,
          JSON.stringify(rawB.rows),
        );

        // Confirm grant_revoke_client SQL omits id::text
        check(
          "grant_revoke_client_sql_omits_id_text",
          !sql["framework/grant_revoke_client"].includes("id::text"),
          sql["framework/grant_revoke_client"],
        );
      } finally {
        await db.end();
      }
    }

    // 6. Critical (4): guardedDatabase returns 503 when App DB has USAGE on auth schema
    {
      const db = new pg.Client({ connectionString: baseConn("f3_shared") });
      await db.connect();
      try {
        await db.query("CREATE SCHEMA auth;");
        const wrapped = guardedDatabase(() => wrapPg(db), {
          side: "app",
          sql: APP_ISOLATION_SQL,
          bindingName: "APP_DB_URL",
        })({ APP_DB_URL: baseConn("f3_shared") }, () => {});
        let caught = null;
        try {
          await wrapped.query("SELECT 1;", [], "probe");
        } catch (err) {
          caught = err;
        }
        check(
          "guarded_database_blocks_shared_auth_schema_with_503",
          caught?.status === 503 && caught?.isolationViolated === true,
          String(caught),
        );
      } finally {
        await db.end();
      }
    }

    // 7. F4 P1-1: guardedDatabase caches string bindingName across distinct env objects (Lambda Postgres(env))
    {
      let isolationChecks = 0;
      const makeFakeDb = () => ({
        async query(_sql, _params, key) {
          if (key === "app_db_isolation") {
            isolationChecks += 1;
            return [{ forbidden: false }];
          }
          return [{ ok: 1 }];
        },
        async transaction() {
          return [];
        },
      });
      const dbFactory = guardedDatabase(makeFakeDb, {
        side: "app",
        sql: APP_ISOLATION_SQL,
        bindingName: "APP_DB_URL",
      });
      const conn = "postgresql://cached-lambda-check.example/appdb";
      await dbFactory({ APP_DB_URL: conn }, () => {}).query("SELECT 1;", [], "q1");
      await dbFactory({ APP_DB_URL: conn }, () => {}).query("SELECT 1;", [], "q2");
      check(
        "guarded_database_caches_string_binding_env",
        isolationChecks === 1,
        `isolationChecks=${isolationChecks}`,
      );
    }

    // 8. MCP_AUTHORIZATION_SERVER auto-derivation & env override
    {
      const mcpHttp = await import(gleamMod("yumemi/server/mcp.mjs"));
      const resAuto = mcpHttp.metadata(
        {
          url: new URL("https://app.example/api/_yumemi/mcp/metadata"),
          entry: { name: "public", prefix: "/api" },
          request: new Request("https://app.example/api/_yumemi/mcp/metadata"),
          trace: [],
        },
        "https://id.example",
      );
      const autoBody = await resAuto.json();
      check(
        "mcp_metadata_auth_server_shape",
        Array.isArray(autoBody.authorization_servers) && autoBody.authorization_servers[0] === "https://id.example",
        JSON.stringify(autoBody),
      );
      // Verify server/http.mjs contains the authHostEnv fallback expression
      const httpSrc = fs.readFileSync(path.join(root, "src/yumemi/server/http.mjs"), "utf8");
      check(
        "http_mjs_derives_auth_server_with_env_precedence",
        httpSrc.includes("varsOf(s,mcp.authorizationServerEnv)||(spec.authHostEnv&&varsOf(s,spec.authHostEnv)?'https://'+varsOf(s,spec.authHostEnv):'')"),
        "missing authHostEnv fallback in server/http.mjs",
      );
    }

    // 9. Verify sessionCookie omits Domain when cookieDomainEnv is null (HostOnly)
    {
      const serverHttp = http({
        Ok: (v) => ({ isOk: () => true, 0: v }),
        Error: (v) => ({ isOk: () => false, 0: v }),
        registry: [],
        live: {},
        attached: [],
        c: {},
        runtime: {},
        hosts: {},
        args: {},
        modules: {},
        phaseGates: {},
        accepted: {},
        ports: {},
        hooks: {},
        subjects: [],
        roles: {},
        browserCookie: null,
        pageviews: {},
        subjectFree: [],
        apiKeyPattern: "[0-9a-f]{64}",
        sessionDays: 14,
        cookieDomainEnv: null,
        authHostEnv: "AUTH_HOST",
      });
      const cookie = serverHttp.sessionCookie("a".repeat(32), { COOKIE_DOMAIN: "ignored.example" }, false);
      check(
        "host_only_session_cookie_omits_domain_and_uses_session_days",
        !cookie.includes("Domain=") && cookie.includes("Max-Age=1209600"),
        cookie,
      );
    }
  } finally {
    await admin.end();
    cleanup();
  }

  console.log(results.join("\n"));
  process.exit(results.some((line) => line.startsWith("NG ")) ? 1 : 0);
}

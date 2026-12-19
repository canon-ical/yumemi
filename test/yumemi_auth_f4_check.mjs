// F4 検証スクリプト ── 母艦 PostgreSQL への全 19 表 DDL 冪等適用・列名/制約検証・
// guardedDatabase 双方向 DB 分離・config.mjs 秘密鍵/OwnHost/MCP/CSRF/戻り先/security.txt・
// shell_lambda.mjs Origin Secret 検証と x-forwarded-host 復元・相対 import 実在確認。
// 出力は 1 行 1 件の `ok <name>` / `NG <name> ── <reason>`。
import fs from "node:fs";
import net from "node:net";
import path from "node:path";
import { spawn, spawnSync } from "node:child_process";
import { fileURLToPath, pathToFileURL } from "node:url";

const thisFile = fileURLToPath(import.meta.url);
// gleam test はこの file を build/dev/javascript/yumemi/ へ写して読むため、repo の root は cwd から取る。
const root = process.cwd();

export function run_check() {
  const result = spawnSync(process.execPath, [path.resolve(root, "test/yumemi_auth_f4_check.mjs")], {
    cwd: root,
    encoding: "utf8",
    maxBuffer: 64 * 1024 * 1024,
    timeout: 300000,
  });
  return `${result.stdout}${result.stderr ? `\nSTDERR ${result.stderr}` : ""}${result.error ? `\nERROR ${result.error.message}` : ""}`.trim();
}

export function check_config_mjs(mjsText) {
  const tmp = fs.mkdtempSync(path.join(root, "build", "f4-cfg-"));
  const file = path.join(tmp, "config.mjs");
  try {
    fs.writeFileSync(file, mjsText, "utf8");
    const res = spawnSync(
      process.execPath,
      [
        "--input-type=module",
        "-e",
        `import { config } from ${JSON.stringify(pathToFileURL(file).href)};
         const out = {
           textsCount: Object.keys(config.texts ?? {}).length,
           code_mail_body: config.texts?.code_mail_body,
           sign_in_lead: config.texts?.sign_in_lead,
           footer_note: config.texts?.footer_note,
           entry_labels: config.texts?.entry_labels,
           reasons: config.texts?.reasons,
           hasOauth: Boolean(config.oauth),
           oauthEnabled: config.oauth?.enabled,
           staticClientsCount: config.oauth?.staticClients?.length ?? 0,
           identityClientsCount: config.identityClients?.length ?? 0,
           hasShortTokens: config.shortTokens !== null,
           hasHuman: config.human !== null,
           allEntryHostEnvs: config.allEntryHostEnvs,
           mcpEntries: config.mcpEntries,
         };
         console.log(JSON.stringify(out));`,
      ],
      { encoding: "utf8" },
    );
    if (res.status !== 0) return `ERR:${res.stderr}`;
    return res.stdout.trim();
  } finally {
    try {
      fs.rmSync(tmp, { recursive: true, force: true });
    } catch {}
  }
}

export function check_json_valid(text) {
  try {
    JSON.parse(text);
    return "";
  } catch (e) {
    return String(e);
  }
}

export function resolve_relative_exists(baseRel, importRel) {
  const target = path.resolve(root, baseRel, importRel);
  return fs.existsSync(target);
}

const VALID_SECRET_A = "a".repeat(32);
const VALID_SECRET_B = "b".repeat(32);
const VALID_SECRET_C = "c".repeat(32);
const VALID_SECRET_D = "d".repeat(32);
const VALID_SECRET_E = "e".repeat(32);
const VALID_KEK_32 = Buffer.alloc(32, 7).toString("base64");
const VALID_KEK_32_URL = Buffer.alloc(32, 9).toString("base64url");
const SHORT_SECRET_31 = "x".repeat(31);
const INVALID_KEK_31 = Buffer.alloc(31, 7).toString("base64");

function makeTarget(varsMap = {}, secretMap = {}) {
  return {
    vars(name) {
      return Object.hasOwn(varsMap, name) ? varsMap[name] : undefined;
    },
    async secret(name) {
      return Object.hasOwn(secretMap, name) ? secretMap[name] : null;
    },
  };
}

function baseSecrets(overrides = {}) {
  return {
    PEPPER: VALID_SECRET_A,
    EMAIL_HMAC: VALID_SECRET_B,
    PROOF_HMAC: VALID_SECRET_C,
    KEK_IDP: VALID_KEK_32,
    YUMEMI_APP_SYSTEM_KEY: VALID_SECRET_D,
    YUMEMI_AUTH_SYSTEM_KEY: VALID_SECRET_E,
    ...overrides,
  };
}

function baseConfig(overrides = {}) {
  return {
    host: { kind: "own", env: "AUTH_HOST" },
    isSharedHost: false,
    idpHostEnv: "AUTH_HOST",
    cookie: { kind: "domain", env: "COOKIE_DOMAIN" },
    cookieDomainEnv: "COOKIE_DOMAIN",
    phone: null,
    shortTokens: null,
    brandFaceHostEnv: "WEB_HOST",
    faceHostEnvs: ["WEB_HOST", "ADMIN_HOST"],
    hasViewer: true,
    identityClientPaths: ["/oauth/access"],
    mcpEntries: [{ entry: "mcp", hostEnv: "MCP_HOST", prefix: "/api" }],
    oauth: { enabled: true },
    securityTxt: {
      contact: "mailto:sec@example.com",
      expires: "2027-01-01T00:00:00.000Z",
      languages: "ja, en",
    },
    texts: {
      lang: "ja",
      error_unavailable_title: "Unavailable",
      error_unavailable: "Try again later.",
      error_forbidden: "Forbidden.",
    },
    ...overrides,
  };
}

async function runMain() {
  const load = (rel) => import(pathToFileURL(path.join(root, rel)).href);
  const pg = (await load("node_modules/pg/lib/index.js")).default;
  const { guardedDatabase, APP_ISOLATION_SQL, authIsolationSql } = await load(
    "src/yumemi/server/db_isolation.mjs",
  );
  const {
    validateAuthConfig,
    validOwnHostCookieDomain,
    resolveMcpResources,
    isSameOriginPost,
    resolveReturnTarget,
    handleSecurityTxt,
  } = await load("src/yumemi/auth/config.mjs");
  const { authHandlers } = await load("src/yumemi/auth/shell.mjs");
  const { authLambda } = await load("src/yumemi/auth/shell_lambda.mjs");
  const authIdp = await load("build/dev/javascript/yumemi/yumemi/gen/emit/auth_idp.mjs");
  const model = await load("build/dev/javascript/yumemi/yumemi/gen/model.mjs");
  const { toList } = await load("build/dev/javascript/prelude.mjs");
  const { None, Some } = await load("build/dev/javascript/gleam_stdlib/gleam/option.mjs");

  const lines = [];
  const check = (name, pass, why = "") =>
    lines.push(pass ? `ok ${name}` : `NG ${name} ── ${why}`);

  // ── 1. PostgreSQL 起動(空きポート + exit 時 pid 停止、pkill -f 禁止) ──
  const children = [];
  const work = fs.mkdtempSync(path.join(root, "build", "f4-pg-"));
  const cleanup = () => {
    for (const child of children) {
      try {
        process.kill(child.pid, "SIGKILL");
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
    console.log(`NG initdb ── ${init.stderr}`);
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
  try {
    await admin.query("CREATE DATABASE auth_db;");
    await admin.query("CREATE DATABASE app_db;");
    await admin.query("CREATE DATABASE shared_db;");
    await admin.query("CREATE DATABASE rolesep_db;");

    // ── 2. 全 19 表 DDL の 2 回連続冪等適用とスキーマ整合性検証 ──
    const authSql = authIdp.auth_sql_ddl();
    const clients = toList([
      new model.StaticClient(
        "cli_loop",
        "CLI's App",
        new model.LoopbackRedirects(),
        new None(),
        toList(["cli"]),
      ),
      new model.StaticClient(
        "web_fixed",
        "Web App",
        new model.FixedRedirectUris(toList(["https://client.example/cb"])),
        new None(),
        toList(["web"]),
      ),
      new model.StaticClient(
        "conf_env",
        "Conf App",
        new model.FromEnvRedirects("CONF_REDIRECTS"),
        new Some("CONF_SECRET"),
        toList(["web"]),
      ),
      new model.IdentityClient(
        "/oauth/access",
        "ACCESS_CLIENT_ID",
        "ACCESS_CLIENT_SECRET",
        "ACCESS_REDIRECT_URI",
      ),
    ]);
    const oauthSqlWithIdentity = authIdp.oauth_sql_ddl(clients);
    const oauthSqlWithoutIdentity = authIdp.oauth_sql_ddl(
      toList([
        new model.StaticClient(
          "cli_loop",
          "CLI App",
          new model.LoopbackRedirects(),
          new None(),
          toList(["cli"]),
        ),
      ]),
    );
    const shortTokensSql = authIdp.short_tokens_sql_ddl();

    check(
      "oauth_sql_omits_access_code_without_identity",
      !oauthSqlWithoutIdentity.includes("auth.access_code"),
      "unexpected auth.access_code",
    );
    check(
      "oauth_sql_includes_access_code_with_identity",
      oauthSqlWithIdentity.includes("auth.access_code"),
      "missing auth.access_code",
    );
    check(
      "oauth_sql_skips_from_env_or_secret_static_seed",
      oauthSqlWithIdentity.includes("'cli_loop'") &&
        oauthSqlWithIdentity.includes("'CLI''s App'") &&
        oauthSqlWithIdentity.includes("'web_fixed'") &&
        !oauthSqlWithIdentity.includes("'conf_env'"),
      "static seed mismatch",
    );

    const authDb = new pg.Client({ connectionString: baseConn("auth_db") });
    await authDb.connect();
    try {
      // 2 回連続適用(冪等性)
      for (let i = 0; i < 2; i += 1) {
        await authDb.query(authSql);
        await authDb.query(oauthSqlWithIdentity);
        await authDb.query(shortTokensSql);
      }

      const expectedTables = [
        "party",
        "email",
        "password",
        "identity",
        "phone",
        "ticket",
        "browser",
        "upstream_state",
        "hit",
        "day_budget",
        "system_nonce",
        "cron_lease",
        "oauth_client",
        "oauth_code",
        "access_code",
        "signing_key",
        "proof",
        "mint",
        "viewer_code",
      ].sort();
      const tblRes = await authDb.query(
        "SELECT table_name FROM information_schema.tables WHERE table_schema = 'auth' ORDER BY table_name;",
      );
      const actualTables = tblRes.rows.map((r) => r.table_name);
      check(
        "ddl_all_19_tables_idempotent",
        JSON.stringify(actualTables) === JSON.stringify(expectedTables),
        `actual=${actualTables.join(",")} expected=${expectedTables.join(",")}`,
      );

      // 初期 Static client 行数が 2 件で冪等(cli_loop と web_fixed)
      const seedRes = await authDb.query(
        "SELECT id, name, auth_method FROM auth.oauth_client ORDER BY id;",
      );
      check(
        "ddl_static_seeds_idempotent",
        seedRes.rows.length === 2 &&
          seedRes.rows[0].id === "cli_loop" &&
          seedRes.rows[0].name === "CLI's App" &&
          seedRes.rows[1].id === "web_fixed",
        JSON.stringify(seedRes.rows),
      );

      // 代表的な列名・型・NOT NULL を spec-01 と突合
      const colRes = await authDb.query(
        `SELECT table_name, column_name, data_type, is_nullable
         FROM information_schema.columns
         WHERE table_schema = 'auth'
         ORDER BY table_name, ordinal_position;`,
      );
      const colMap = new Map();
      for (const row of colRes.rows) {
        if (!colMap.has(row.table_name)) colMap.set(row.table_name, new Map());
        colMap.get(row.table_name).set(row.column_name, `${row.data_type}:${row.is_nullable}`);
      }
      const expectCol = (tbl, col, expected) => colMap.get(tbl)?.get(col) === expected;
      check(
        "ddl_columns_types_match_spec01",
        expectCol("party", "id", "text:NO") &&
          expectCol("party", "credential_version", "integer:NO") &&
          expectCol("party", "revoke_pending_version", "integer:YES") &&
          expectCol("email", "email_ciphertext", "bytea:YES") &&
          expectCol("email", "email_nonce", "bytea:YES") &&
          expectCol("password", "reset_required", "boolean:NO") &&
          expectCol("identity", "email_verified", "boolean:NO") &&
          expectCol("phone", "phone_hmac", "text:NO") &&
          expectCol("ticket", "attempts", "integer:NO") &&
          expectCol("ticket", "resends", "integer:NO") &&
          expectCol("browser", "app_session_hash", "text:YES") &&
          expectCol("upstream_state", "intent", "text:NO") &&
          expectCol("hit", "id", "bigint:NO") &&
          expectCol("day_budget", "day", "date:NO") &&
          expectCol("system_nonce", "nonce", "text:NO") &&
          expectCol("cron_lease", "cron", "text:NO") &&
          expectCol("oauth_client", "redirect_uris", "ARRAY:NO") &&
          expectCol("oauth_code", "grant_id", "uuid:YES") &&
          expectCol("access_code", "client_path", "text:NO") &&
          expectCol("signing_key", "public_jwk", "jsonb:NO") &&
          expectCol("proof", "grant_id", "uuid:NO") &&
          expectCol("mint", "jti", "uuid:NO") &&
          expectCol("viewer_code", "host", "text:NO"),
        "column type or nullability mismatch",
      );

      // PK / UNIQUE / CHECK 制約の存在確認
      const consRes = await authDb.query(
        `SELECT conname, contype FROM pg_constraint
         JOIN pg_namespace ON pg_namespace.oid = pg_constraint.connamespace
         WHERE nspname = 'auth';`,
      );
      const consNames = new Set(consRes.rows.map((r) => `${r.conname}:${r.contype}`));
      check(
        "ddl_constraints_present",
        consNames.has("auth_party_pkey:p") &&
          consNames.has("auth_email_hmac_key:u") &&
          consNames.has("auth_identity_party_provider_key:u") &&
          consNames.has("auth_phone_party_key:u") &&
          consNames.has("auth_ticket_attempts_check:c") &&
          consNames.has("oauth_client_cimd_url:c") &&
          consNames.has("oauth_code_challenge_shape:c") &&
          consNames.has("signing_key_state:c") &&
          consNames.has("proof_hash_hex:c"),
        "missing expected constraint",
      );
    } finally {
      await authDb.end();
    }

    // app_db 作成(app + framework のみ、auth スキーマ不在)
    const appDb = new pg.Client({ connectionString: baseConn("app_db") });
    await appDb.connect();
    try {
      await appDb.query("CREATE SCHEMA app; CREATE SCHEMA framework;");
    } finally {
      await appDb.end();
    }

    // shared_db 作成(app + framework + auth 同居)
    const sharedDb = new pg.Client({ connectionString: baseConn("shared_db") });
    await sharedDb.connect();
    try {
      await sharedDb.query("CREATE SCHEMA app; CREATE SCHEMA framework; CREATE SCHEMA auth;");
    } finally {
      await sharedDb.end();
    }

    // rolesep_db 作成(同一 DB 内別ロール、相手スキーマ USAGE 無し)
    const rolesepDb = new pg.Client({ connectionString: baseConn("rolesep_db") });
    await rolesepDb.connect();
    try {
      await rolesepDb.query(`
        CREATE ROLE auth_role LOGIN;
        CREATE ROLE app_role LOGIN;
        CREATE SCHEMA auth AUTHORIZATION auth_role;
        CREATE SCHEMA app AUTHORIZATION app_role;
        CREATE SCHEMA framework AUTHORIZATION app_role;
        REVOKE ALL ON SCHEMA auth FROM PUBLIC;
        REVOKE ALL ON SCHEMA app FROM PUBLIC;
        REVOKE ALL ON SCHEMA framework FROM PUBLIC;
      `);
    } finally {
      await rolesepDb.end();
    }

    // ── 3. guardedDatabase 双方向 DB 分離セルフチェック ──
    const makePgDb = () => {
      let queryCount = 0;
      const factory = (env) => {
        return {
          async query(text, params = []) {
            queryCount += 1;
            const c = new pg.Client({ connectionString: env.DATABASE_URL });
            await c.connect();
            try {
              const res = await c.query(text, params);
              return res.rows;
            } finally {
              await c.end();
            }
          },
          async transaction(ops) {
            return Promise.all(ops.map((o) => this.query(o.sql, o.params)));
          },
        };
      };
      return { factory, getCount: () => queryCount };
    };

    const appIso = makePgDb();
    const guardedApp = guardedDatabase(appIso.factory, {
      side: "app",
      sql: APP_ISOLATION_SQL,
    });
    const appRows = await guardedApp({ DATABASE_URL: baseConn("app_db") }).query("SELECT 1 AS ok;");
    const afterFirst = appIso.getCount();
    await guardedApp({ DATABASE_URL: baseConn("app_db") }).query("SELECT 2 AS ok;");
    check(
      "db_isolation_separate_app_db_no_3f000_and_caches",
      appRows[0]?.ok === 1 && afterFirst === 2 && appIso.getCount() === 3,
      `ok=${appRows[0]?.ok} first=${afterFirst} second=${appIso.getCount()}`,
    );

    const authIso = makePgDb();
    const guardedAuth = guardedDatabase(authIso.factory, {
      side: "auth",
      sql: authIsolationSql(["tenant"]),
    });
    const authRows = await guardedAuth({ DATABASE_URL: baseConn("auth_db") }).query("SELECT 1 AS ok;");
    check(
      "db_isolation_separate_auth_db_no_3f000",
      authRows[0]?.ok === 1,
      JSON.stringify(authRows),
    );

    // 同一 DB 同居(権限あり) -> 503 遮断 & 非キャッシュ
    const origError = console.error;
    const errorLogs = [];
    console.error = (line) => errorLogs.push(String(line));
    try {
      const sharedIso = makePgDb();
      const guardedSharedAuth = guardedDatabase(sharedIso.factory, {
        side: "auth",
        sql: authIsolationSql(),
      });
      let err1 = null;
      let err2 = null;
      try {
        await guardedSharedAuth({ DATABASE_URL: baseConn("shared_db") }).query("SELECT 1;");
      } catch (e) {
        err1 = e;
      }
      try {
        await guardedSharedAuth({ DATABASE_URL: baseConn("shared_db") }).query("SELECT 1;");
      } catch (e) {
        err2 = e;
      }
      check(
        "db_isolation_shared_auth_503_and_uncached",
        err1?.status === 503 &&
          err1?.isolationViolated === true &&
          err2?.status === 503 &&
          sharedIso.getCount() === 2 &&
          errorLogs.some((l) => l.includes('"yumemi":"db.isolation_violated"') && l.includes('"side":"auth"')),
        `err1=${err1?.status} err2=${err2?.status} count=${sharedIso.getCount()} logs=${errorLogs.join("|")}`,
      );

      const sharedAppIso = makePgDb();
      const guardedSharedApp = guardedDatabase(sharedAppIso.factory, {
        side: "app",
        sql: APP_ISOLATION_SQL,
      });
      let appErr = null;
      try {
        await guardedSharedApp({ DATABASE_URL: baseConn("shared_db") }).query("SELECT 1;");
      } catch (e) {
        appErr = e;
      }
      check(
        "db_isolation_shared_app_503",
        appErr?.status === 503 &&
          appErr?.isolationViolated === true &&
          errorLogs.some((l) => l.includes('"side":"app"')),
        `status=${appErr?.status}`,
      );
    } finally {
      console.error = origError;
    }

    // 同一 DB 別ロール(USAGE 権限無し) -> 通過
    const roleIso = makePgDb();
    const roleAuthDb = guardedDatabase(roleIso.factory, {
      side: "auth",
      sql: authIsolationSql(),
    });
    const roleRes = await roleAuthDb({
      DATABASE_URL: `postgresql://auth_role@127.0.0.1:${pgPort}/rolesep_db`,
    }).query("SELECT current_user AS u;");
    check(
      "db_isolation_role_separated_passes",
      roleRes[0]?.u === "auth_role",
      JSON.stringify(roleRes),
    );

    // ── 4. config.mjs 秘密鍵長・KEK・システム鍵・OwnHost/COOKIE_DOMAIN 検査 ──
    const okTarget = makeTarget(
      { AUTH_HOST: "id.musearch.jp", COOKIE_DOMAIN: "musearch.jp", WEB_HOST: "musearch.jp" },
      baseSecrets(),
    );
    const resolvedHost = await validateAuthConfig(okTarget, baseConfig());
    check("config_valid_passes", resolvedHost === "id.musearch.jp", `host=${resolvedHost}`);

    const expect503 = async (name, cfg, target) => {
      let err = null;
      try {
        await validateAuthConfig(target, cfg);
      } catch (e) {
        err = e;
      }
      check(name, err?.status === 503, `expected 503 got ${err?.status}`);
    };
    const origErr2 = console.error;
    console.error = () => {};
    try {
      await expect503(
        "config_short_pepper_503",
        baseConfig(),
        makeTarget(
          { AUTH_HOST: "id.musearch.jp", COOKIE_DOMAIN: "musearch.jp" },
          baseSecrets({ PEPPER: SHORT_SECRET_31 }),
        ),
      );
      await expect503(
        "config_short_phone_hmac_503",
        baseConfig({ phone: { kind: "firebase" } }),
        makeTarget(
          { AUTH_HOST: "id.musearch.jp", COOKIE_DOMAIN: "musearch.jp" },
          baseSecrets({ PHONE_HMAC: SHORT_SECRET_31 }),
        ),
      );
      await expect503(
        "config_invalid_kek_31bytes_503",
        baseConfig(),
        makeTarget(
          { AUTH_HOST: "id.musearch.jp", COOKIE_DOMAIN: "musearch.jp" },
          baseSecrets({ KEK_IDP: INVALID_KEK_31 }),
        ),
      );
      await expect503(
        "config_invalid_short_token_kek_503",
        baseConfig({ shortTokens: { kek: "TOKEN_KEK" } }),
        makeTarget(
          { AUTH_HOST: "id.musearch.jp", COOKIE_DOMAIN: "musearch.jp" },
          baseSecrets({ TOKEN_KEK: "not-valid-base64!!!" }),
        ),
      );
      await expect503(
        "config_same_system_key_503",
        baseConfig(),
        makeTarget(
          { AUTH_HOST: "id.musearch.jp", COOKIE_DOMAIN: "musearch.jp" },
          baseSecrets({
            YUMEMI_APP_SYSTEM_KEY: VALID_SECRET_D,
            YUMEMI_AUTH_SYSTEM_KEY: VALID_SECRET_D,
          }),
        ),
      );
      await expect503(
        "config_own_host_cookie_mismatch_503",
        baseConfig(),
        makeTarget(
          { AUTH_HOST: "auth.evilmusearch.jp", COOKIE_DOMAIN: "musearch.jp" },
          baseSecrets(),
        ),
      );
    } finally {
      console.error = origErr2;
    }

    // valid base64url KEK passes
    const urlKekOk = await validateAuthConfig(
      makeTarget(
        { AUTH_HOST: "id.musearch.jp", COOKIE_DOMAIN: "musearch.jp" },
        baseSecrets({ KEK_IDP: VALID_KEK_32_URL }),
      ),
      baseConfig(),
    );
    check("config_base64url_kek_32bytes_passes", urlKekOk === "id.musearch.jp", urlKekOk);

    check(
      "config_own_host_cookie_domain_matrix",
      validOwnHostCookieDomain("auth.musearch.jp", "musearch.jp") &&
        validOwnHostCookieDomain("id.test", "test") &&
        validOwnHostCookieDomain("musearch.jp", "musearch.jp") &&
        !validOwnHostCookieDomain("evilmusearch.jp", "musearch.jp") &&
        !validOwnHostCookieDomain("auth.musearch.jp", ".musearch.jp") &&
        !validOwnHostCookieDomain("127.0.0.1", "127.0.0.1") &&
        !validOwnHostCookieDomain("auth.other.jp", "musearch.jp"),
      "matrix mismatch",
    );

    // ── 5. resolveMcpResources ──
    const autoRes = resolveMcpResources(
      makeTarget({ MCP_HOST: "mcp.example.com" }),
      baseConfig(),
    );
    const jsonRes = resolveMcpResources(
      makeTarget({
        MCP_HOST: "mcp.example.com",
        MCP_RESOURCES: JSON.stringify({ "https://alt.example/mcp": "mcp", "https://bad/mcp": "other" }),
      }),
      baseConfig(),
    );
    check(
      "resolve_mcp_resources",
      autoRes.get("https://mcp.example.com/api/_yumemi/mcp") === "mcp" &&
        jsonRes.get("https://alt.example/mcp") === "mcp" &&
        !jsonRes.has("https://bad/mcp"),
      "mcp resource map mismatch",
    );

    // ── 6. isSameOriginPost & resolveReturnTarget ──
    check(
      "is_same_origin_post",
      isSameOriginPost(
        new Request("https://id.musearch.jp/auth/sign-in", {
          method: "POST",
          headers: { origin: "https://id.musearch.jp", "sec-fetch-site": "same-origin" },
        }),
        "id.musearch.jp",
      ) &&
        !isSameOriginPost(
          new Request("https://id.musearch.jp/auth/sign-in", {
            method: "POST",
            headers: { origin: "https://evil.example", "sec-fetch-site": "cross-site" },
          }),
          "id.musearch.jp",
        ) &&
        !isSameOriginPost(
          new Request("https://id.musearch.jp/auth/sign-in", { method: "POST" }),
          "id.musearch.jp",
        ),
      "same-origin check mismatch",
    );

    const retTarget = makeTarget({
      AUTH_HOST: "id.musearch.jp",
      WEB_HOST: "musearch.jp",
      ADMIN_HOST: "admin.musearch.jp",
    });
    const ownCfg = baseConfig();
    const sharedCfg = baseConfig({
      host: { kind: "shared", entry: "web", hostEnv: "WEB_HOST" },
      isSharedHost: true,
      idpHostEnv: "WEB_HOST",
    });
    check(
      "resolve_return_target_rejects_open_redirect_and_auth_loop",
      resolveReturnTarget({ returnPath: "//evil.com" }, retTarget, sharedCfg, "musearch.jp") === "/" &&
        resolveReturnTarget({ redirectUri: "https://evil.com/steal" }, retTarget, ownCfg, "id.musearch.jp") === "https://musearch.jp/" &&
        resolveReturnTarget({ returnPath: "/auth/sign-in" }, retTarget, sharedCfg, "musearch.jp") === "/" &&
        resolveReturnTarget({ returnPath: "/\\evil" }, retTarget, sharedCfg, "musearch.jp") === "/" &&
        resolveReturnTarget({ redirectUri: "https://admin.musearch.jp/panel" }, retTarget, ownCfg, "id.musearch.jp") === "https://admin.musearch.jp/panel" &&
        resolveReturnTarget({ redirectUri: "https://id.musearch.jp/oauth/authorize?x=1" }, retTarget, ownCfg, "id.musearch.jp") === "https://id.musearch.jp/oauth/authorize?x=1" &&
        resolveReturnTarget({ returnPath: "/dashboard?tab=1" }, retTarget, sharedCfg, "musearch.jp") === "/dashboard?tab=1",
      "return target validation mismatch",
    );

    // ── 7. security.txt (200 GET / 200 HEAD / 404 POST / 404 wrong host / 404 disabled) ──
    const secGet = handleSecurityTxt(
      new Request("https://id.musearch.jp/.well-known/security.txt"),
      new URL("https://id.musearch.jp/.well-known/security.txt"),
      "id.musearch.jp",
      ownCfg.securityTxt,
    );
    const secHead = handleSecurityTxt(
      new Request("https://id.musearch.jp/.well-known/security.txt", { method: "HEAD" }),
      new URL("https://id.musearch.jp/.well-known/security.txt"),
      "id.musearch.jp",
      ownCfg.securityTxt,
    );
    const secPost = handleSecurityTxt(
      new Request("https://id.musearch.jp/.well-known/security.txt", { method: "POST" }),
      new URL("https://id.musearch.jp/.well-known/security.txt"),
      "id.musearch.jp",
      ownCfg.securityTxt,
    );
    const secBody = await secGet.text();
    check(
      "security_txt_200_and_404",
      secGet.status === 200 &&
        secBody.includes("Contact: mailto:sec@example.com") &&
        secBody.includes("Canonical: https://id.musearch.jp/.well-known/security.txt") &&
        secHead.status === 200 &&
        (await secHead.text()) === "" &&
        secPost.status === 404 &&
        handleSecurityTxt(
          new Request("https://other.example/.well-known/security.txt"),
          new URL("https://other.example/.well-known/security.txt"),
          "id.musearch.jp",
          ownCfg.securityTxt,
        ) === null &&
        handleSecurityTxt(
          new Request("https://id.musearch.jp/.well-known/security.txt"),
          new URL("https://id.musearch.jp/.well-known/security.txt"),
          "id.musearch.jp",
          null,
        ) === null,
      "security.txt behavior mismatch",
    );

    // ── 8. authHandlers 拡張点と CSRF / 503 統合 ──
    const appHandler = authHandlers({
      config: sharedCfg,
      database: () => ({ query: async () => [], transaction: async () => [] }),
      routes: {
        password: (request, url) => {
          if (url.pathname === "/auth/whoami") {
            return Response.json({ anonymous: true });
          }
          if (url.pathname === "/auth/sign-in" && request.method === "POST") {
            return Response.json({ party: "p1" });
          }
          return null;
        },
      },
    });
    const envOk = {
      WEB_HOST: "musearch.jp",
      ...baseSecrets(),
    };
    const whoRes = await appHandler.fetch(
      new Request("https://musearch.jp/auth/whoami"),
      envOk,
    );
    const csrfBlock = await appHandler.fetch(
      new Request("https://musearch.jp/auth/sign-in", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          origin: "https://evil.example",
        },
        body: "{}",
      }),
      envOk,
    );
    const secViaShell = await appHandler.fetch(
      new Request("https://musearch.jp/.well-known/security.txt"),
      envOk,
    );
    check(
      "auth_handlers_extension_csrf_and_security_txt",
      whoRes.status === 200 &&
        csrfBlock.status === 403 &&
        secViaShell.status === 200,
      `who=${whoRes.status} csrf=${csrfBlock.status} sec=${secViaShell.status}`,
    );

    // ── 9. Lambda SharedHost: x-yumemi-origin-secret 検証と x-forwarded-host 復元 ──
    const originSecret = "origin-secret-value-for-f4-test-123456";
    let seenHost = null;
    const lambdaHandler = authLambda(
      {
        config: sharedCfg,
        database: () => ({ query: async () => [], transaction: async () => [] }),
        routes: {
          password: (_request, url) => {
            seenHost = url.host;
            return Response.json({ host: url.host });
          },
        },
      },
      {
        env: {
          ...envOk,
          AWS_REGION: "ap-northeast-1",
          AWS_ACCESS_KEY_ID: "test-key",
          AWS_SECRET_ACCESS_KEY: "test-secret",
        },
        secrets: ["YUMEMI_ORIGIN_SECRET"],
        fetch: async (_url, init) => {
          const body = JSON.parse(init?.body ?? "{}");
          if (body.SecretId === "YUMEMI_ORIGIN_SECRET") {
            return Response.json({ SecretString: originSecret });
          }
          return new Response(JSON.stringify({ __type: "ResourceNotFoundException" }), {
            status: 400,
            headers: { "content-type": "application/x-amz-json-1.1" },
          });
        },
        awslambda: null,
      },
    );
    const mkEvent = (headers) => ({
      version: "2.0",
      rawPath: "/auth/whoami",
      rawQueryString: "",
      headers,
      requestContext: { http: { method: "GET", path: "/auth/whoami" } },
    });
    const noSecret = await lambdaHandler(mkEvent({ "x-forwarded-host": "musearch.jp" }), {});
    const badSecret = await lambdaHandler(
      mkEvent({ "x-yumemi-origin-secret": "wrong", "x-forwarded-host": "musearch.jp" }),
      {},
    );
    const noHost = await lambdaHandler(
      mkEvent({ "x-yumemi-origin-secret": originSecret }),
      {},
    );
    const validLambda = await lambdaHandler(
      mkEvent({
        "x-yumemi-origin-secret": originSecret,
        "x-forwarded-host": "musearch.jp",
      }),
      {},
    );
    check(
      "shell_lambda_origin_secret_and_host_restore",
      noSecret.statusCode === 403 &&
        badSecret.statusCode === 403 &&
        noHost.statusCode === 403 &&
        validLambda.statusCode === 200 &&
        seenHost === "musearch.jp",
      `noSec=${noSecret.statusCode} bad=${badSecret.statusCode} noHost=${noHost.statusCode} ok=${validLambda.statusCode} host=${seenHost}`,
    );
  } finally {
    await admin.end();
    cleanup();
  }

  console.log(lines.join("\n"));
}

if (process.argv[1] === thisFile) {
  runMain().catch((error) => {
    console.log(`NG fatal ── ${error?.stack ?? error}`);
    process.exit(1);
  });
}

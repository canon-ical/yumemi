// test/yumemi_auth_f12a_check.mjs
// F12a verification: spec consistency / critical detection / functional completeness
// Uses real Postgres 18 on an ephemeral port, stopped in finally (no pkill -f).
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';

const thisFile = fileURLToPath(import.meta.url);
const root = process.cwd();

export function run_section(section) {
  const result = spawnSync(
    process.execPath,
    [path.resolve(root, 'test/yumemi_auth_f12a_check.mjs'), section],
    {
      cwd: root,
      encoding: 'utf8',
      maxBuffer: 64 * 1024 * 1024,
      timeout: 300000,
    },
  );
  if (result.status !== 0) {
    return `SECTION ${section} FAILED (exit ${result.status})\n${result.stdout}\n${result.stderr}\n${result.error?.message ?? ''}`.trim();
  }
  return '';
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === thisFile;
if (isMain) {
  await (async () => {
  const section = process.argv[2];
  const load = (rel) => import(pathToFileURL(path.join(root, rel)).href);

  const pgMod = await import('pg');
  const pg = pgMod.default ?? pgMod;

  const { authHandlers } = await load('src/yumemi/auth/shell.mjs');
  const {
    OAUTH_CORS_HEADERS,
    clearStaticClientCache,
    fetchCimd,
  } = await load('src/yumemi/auth/oauth.mjs');
  const { proofHash, randomBase64url, sha256Bytes, base64url } = await load('src/yumemi/auth/crypto.mjs');
  const { envTarget } = await load('build/dev/javascript/yumemi/yumemi/server/target/env.mjs');
  const authText = await load('build/dev/javascript/yumemi/yumemi/auth_text.mjs');
  const authIdp = await load('build/dev/javascript/yumemi/yumemi/gen/emit/auth_idp.mjs');
  const authSqlCore = await load('build/dev/javascript/yumemi/yumemi/gen/emit/auth_sql_core.mjs');
  const authSqlOauth = await load('build/dev/javascript/yumemi/yumemi/gen/emit/auth_sql_oauth.mjs');
  const modelMod = await load('build/dev/javascript/yumemi/yumemi/gen/model.mjs');
  const { toList } = await load('build/dev/javascript/prelude.mjs');
  const { Some, None } = await load('build/dev/javascript/gleam_stdlib/gleam/option.mjs');

  const IDP_HOST = 'auth.example.test';
  const ISSUER = `https://${IDP_HOST}`;
  const MCP_HOST = 'mcp.example.test';
  const ADMIN_HOST = 'admin.example.test';
  const WEB_HOST = 'app.example.test';
  const MCP_RESOURCE = `https://${MCP_HOST}/api/_yumemi/mcp`;
  const ADMIN_RESOURCE = `https://${ADMIN_HOST}/api/_yumemi/mcp`;
  const ALLOWED_REDIRECT_HTTPS = 'https://client.thirdparty.example/callback';
  const ALLOWED_REDIRECT_LOOPBACK = 'http://127.0.0.1/callback';
  const FROM_ENV_REDIRECT = 'https://console.partner.example/oauth/cb';
  const STATIC_SECRET = 'static-confidential-secret-0123456789abcdef';

  const BASE_SECRETS = {
    PEPPER: 'test-pepper-secret-0123456789abcdef',
    EMAIL_HMAC: 'test-email-hmac-secret-0123456789ab',
    PROOF_HMAC: 'test-proof-hmac-secret-0123456789ab',
    KEK_IDP: Buffer.alloc(32, 0x42).toString('base64'),
    STATIC_CONF_SECRET: STATIC_SECRET,
    YUMEMI_AUTH_SYSTEM_KEY: 'auth-system-key-0123456789abcdef0123456789',
    YUMEMI_APP_SYSTEM_KEY: 'app-system-key-fedcba9876543210fedcba9876',
  };

  function makeEnv(extra = {}) {
    return {
      AUTH_HOST: IDP_HOST,
      MCP_HOST,
      ADMIN_HOST,
      WEB_HOST,
      COOKIE_DOMAIN: 'example.test',
      TENANT_DOMAIN: 'tenant.example.net',
      VIEWER_DOMAIN: 'viewer.example.net',
      REFUSE_DOMAINS: 'blocked.example.org, internal.corp.example',
      OAUTH_REDIRECT_URIS: `${ALLOWED_REDIRECT_HTTPS},http://127.0.0.1/callback,http://localhost/callback`,
      FROM_ENV_REDIRECTS: FROM_ENV_REDIRECT,
      MAIL_FROM: 'noreply@example.test',
      ...BASE_SECRETS,
      ...extra,
    };
  }

  function makeTexts() {
    const t = authText.ja;
    return {
      lang: t.lang,
      consent_title: t.consent_title,
      consent_lead: t.consent_lead,
      consent_subject_label: t.consent_subject_label,
      consent_choose_below: t.consent_choose_below,
      consent_default_can: t.consent_default_can,
      consent_loopback_warning: t.consent_loopback_warning,
      consent_revoke_note: t.consent_revoke_note,
      consent_unfamiliar_note: t.consent_unfamiliar_note,
      consent_allow_one: t.consent_allow_one,
      consent_allow_as: t.consent_allow_as,
      consent_deny: t.consent_deny,
      consent_refused_title: t.consent_refused_title,
      consent_no_subject_message: t.consent_no_subject_message,
      consent_bad_client_message: t.consent_bad_client_message,
      consent_switch_account: t.consent_switch_account,
      error_unavailable_title: t.error_unavailable_title,
      error_unavailable: t.error_unavailable,
      error_forbidden: t.error_forbidden,
      sending_title: t.sending_title,
      sending_sms_note: t.sending_sms_note,
      entry_labels: { mcp: 'MCP', admin_mcp: 'Admin MCP' },
      entry_capabilities: {},
      subject_labels: { staff: 'Staff', member: 'Member' },
      reasons: [],
    };
  }

  function makeConfig(overrides = {}) {
    const oauthOverrides = overrides.oauth ?? {};
    return {
      host: { kind: 'own', env: 'AUTH_HOST' },
      isSharedHost: false,
      idpHostEnv: 'AUTH_HOST',
      cookie: { kind: 'domain', env: 'COOKIE_DOMAIN' },
      cookieDomainEnv: 'COOKIE_DOMAIN',
      methods: {
        password: {
          memoryKib: 4096,
          iterations: 1,
          parallelism: 1,
          lockFailures: 5,
          lockSeconds: 900,
          minLength: 6,
          maxLength: 256,
          requireLetterAndDigit: true,
        },
        google: false,
        github: false,
      },
      sameEmail: 'separate',
      phone: null,
      mail: { binding: 'MAIL', fromEnv: 'MAIL_FROM', dailyBudget: 200, zone: 'Asia/Tokyo' },
      human: null,
      sessionDays: 30,
      noSubject: { kind: 'refuse' },
      names: { login: true, name: false, email: false },
      brand: { name: 'Demo', face: 'public', logo: null },
      brandFaceHostEnv: 'WEB_HOST',
      faceHostEnvs: ['WEB_HOST'],
      sessionEntries: ['web', 'mcp', 'admin_mcp'],
      allEntryHostEnvs: ['WEB_HOST', 'MCP_HOST', 'ADMIN_HOST'],
      mcpEntries: [
        { entry: 'mcp', hostEnv: 'MCP_HOST', prefix: '/api' },
        { entry: 'admin_mcp', hostEnv: 'ADMIN_HOST', prefix: '/api' },
      ],
      oauth: {
        enabled: true,
        dcr: { entries: ['mcp'], redirectsEnv: 'OAUTH_REDIRECT_URIS' },
        cimd: {
          entries: ['mcp'],
          redirectsEnv: 'OAUTH_REDIRECT_URIS',
          refuseDomainEnvs: ['REFUSE_DOMAINS'],
        },
        staticClients: [
          {
            id: 'cli_loopback',
            name: 'Demo CLI',
            redirects: { kind: 'loopback' },
            secretEnv: null,
            entries: ['mcp', 'admin_mcp'],
          },
          {
            id: 'conf_static',
            name: 'Admin Console',
            redirects: { kind: 'from_env', env: 'FROM_ENV_REDIRECTS' },
            secretEnv: 'STATIC_CONF_SECRET',
            entries: ['admin_mcp'],
          },
        ],
        ...oauthOverrides,
      },
      identityClients: [],
      identityClientPaths: [],
      hasViewer: false,
      shortTokens: null,
      securityTxt: null,
      ui: {
        pageCss: 'body{margin:0}',
        styleSrc: "'unsafe-inline'",
        brandHeaderHtml: '<header>Demo</header>',
      },
      texts: makeTexts(),
      ...Object.fromEntries(Object.entries(overrides).filter(([k]) => k !== 'oauth')),
    };
  }

  function makeModelApp({ includeDcr = true, includeCimd = true, includeStatic = true } = {}) {
    const clients = [];
    if (includeDcr) {
      clients.push(new modelMod.DcrClient(toList(['mcp']), 'OAUTH_REDIRECT_URIS'));
    }
    if (includeCimd) {
      clients.push(new modelMod.CimdClient(toList(['mcp']), 'OAUTH_REDIRECT_URIS', toList(['REFUSE_DOMAINS'])));
    }
    if (includeStatic) {
      clients.push(
        new modelMod.StaticClient('cli_loopback', 'Demo CLI', new modelMod.LoopbackRedirects(), new None(), toList(['mcp', 'admin_mcp'])),
      );
      clients.push(
        new modelMod.StaticClient('conf_static', 'Admin Console', new modelMod.FromEnvRedirects('FROM_ENV_REDIRECTS'), new Some('STATIC_CONF_SECRET'), toList(['admin_mcp'])),
      );
    }
    const auth = new modelMod.Auth(
      new modelMod.OwnHost('AUTH_HOST'),
      new modelMod.CookieDomain('COOKIE_DOMAIN'),
      toList([
        new modelMod.PasswordMethod(
          new modelMod.PasswordPolicy(4096, 1, 1, 5, 900, 6, 256, true),
        ),
      ]),
      new modelMod.Separate(),
      false,
      new None(),
      new Some(new modelMod.Mail('MAIL', 'MAIL_FROM', 200, 'Asia/Tokyo')),
      new None(),
      30,
      toList(clients),
      new modelMod.RefuseNoSubject(),
      toList([new modelMod.ShowLogin()]),
      new modelMod.Brand('Demo', 'public', new None()),
      authText.ja,
      new None(),
      new None(),
    );
    const server = modelMod.empty_server().withFields({ auth: new Some(auth) });
    return new modelMod.App(
      toList([]), toList([]), toList([]), toList([]), toList([]), toList([]), toList([]),
      toList([]), toList([]), server, toList([]), toList([]), toList([]),
    );
  }

  function buildSqlMap(app) {
    const map = {};
    for (const entry of authSqlCore.entries(app).toArray()) {
      map[entry[0]] = entry[1];
    }
    for (const entry of authSqlOauth.entries(app).toArray()) {
      assert.equal(Object.hasOwn(map, entry[0]), false, `duplicate SQL key: ${entry[0]}`);
      map[entry[0]] = entry[1];
    }
    return map;
  }

  async function withPg(fn) {
    const work = fs.mkdtempSync(path.join(os.tmpdir(), 'yumemi-f12a-pg-'));
    const bin = (name) => `/usr/lib/postgresql/18/bin/${name}`;
    const data = path.join(work, 'data');
    const init = spawnSync(
      bin('initdb'),
      ['-D', data, '-U', 'postgres', '--auth=trust', '--no-sync', '-E', 'UTF8', '--locale=C'],
      { encoding: 'utf8' },
    );
    assert.equal(init.status, 0, `initdb failed: ${init.stderr}`);

    const port = await new Promise((resolve) => {
      const s = net.createServer();
      s.listen(0, '127.0.0.1', () => {
        const p = s.address().port;
        s.close(() => resolve(p));
      });
    });

    const start = spawnSync(
      bin('pg_ctl'),
      [
        '-D', data,
        '-l', path.join(work, 'pg.log'),
        '-o', `-p ${port} -k ${work} -h 127.0.0.1 -c listen_addresses=127.0.0.1`,
        'start',
      ],
      { encoding: 'utf8' },
    );
    assert.equal(start.status, 0, `pg_ctl start failed: ${start.stderr}`);

    const pool = new pg.Pool({
      host: '127.0.0.1',
      port,
      user: 'postgres',
      database: 'postgres',
    });

    const db = {
      async query(text, params = []) {
        const res = await pool.query(text, params);
        return res.rows;
      },
      async transaction(statements) {
        const client = await pool.connect();
        try {
          await client.query('BEGIN');
          const out = [];
          for (const stmt of statements) {
            const res = await client.query(stmt.sql, stmt.params ?? []);
            out.push(res.rows);
          }
          await client.query('COMMIT');
          return out;
        } catch (error) {
          await client.query('ROLLBACK');
          throw error;
        } finally {
          client.release();
        }
      },
    };

    try {
      await pool.query(authIdp.auth_sql_ddl());
      const modelApp = makeModelApp();
      await pool.query(authIdp.oauth_sql_ddl(modelApp.server.auth[0].clients));
      const sql = buildSqlMap(modelApp);
      await fn({ pool, db, sql });
    } finally {
      await pool.end().catch(() => {});
      spawnSync(bin('pg_ctl'), ['-D', data, '-m', 'fast', 'stop'], { encoding: 'utf8' });
      fs.rmSync(work, { recursive: true, force: true });
    }
  }

  async function pkcePair() {
    const verifier = randomBase64url(32);
    const challenge = base64url(await sha256Bytes(verifier));
    return { verifier, challenge };
  }

  function makeFakeApp() {
    const grants = new Map();
    const tokens = new Map();
    const refreshes = new Map();
    const state = {
      subjectsByParty: new Map(),
      down: false,
      revokedParties: [],
      revokeCalls: [],
      grantIssueCalls: 0,
      grantRefreshCalls: 0,
    };

    const app = {
      state,
      grants,
      tokens,
      refreshes,
      async grant_subjects(party, entry) {
        if (state.down) throw Object.assign(new Error('app down'), { status: 503, connector: 'app' });
        const fnOrList = state.subjectsByParty.get(party);
        if (typeof fnOrList === 'function') return fnOrList(entry);
        return fnOrList ?? [];
      },
      async revoke(party, version) {
        if (state.down) throw Object.assign(new Error('app down'), { status: 503, connector: 'app' });
        state.revokedParties.push({ party, version });
        for (const g of grants.values()) {
          if (g.party === party && g.version < version) g.revoked = true;
        }
      },
      async grant_issue(party, entry, subjectKind, subjectId, client, credentialVersion, expiresAt) {
        if (state.down) throw Object.assign(new Error('app down'), { status: 503, connector: 'app' });
        state.grantIssueCalls += 1;
        const grantId = crypto.randomUUID();
        const accessToken = 'yma_' + randomBase64url(32);
        const refreshToken = 'ymr_' + randomBase64url(32);
        const accessExpiresAt = new Date(Date.now() + 3600 * 1000).toISOString();
        const rec = {
          grant: grantId,
          party,
          entry,
          subjectKind,
          subjectId,
          client,
          version: credentialVersion,
          expiresAt,
          revoked: false,
          accessToken,
          refreshToken,
        };
        grants.set(grantId, rec);
        tokens.set(accessToken, grantId);
        refreshes.set(refreshToken, { grantId, used: false });
        return {
          grant: grantId,
          access_token: accessToken,
          access_expires_at: accessExpiresAt,
          refresh_token: refreshToken,
        };
      },
      async grant_refresh(refreshToken, expiresAt) {
        if (state.down) throw Object.assign(new Error('app down'), { status: 503, connector: 'app' });
        state.grantRefreshCalls += 1;
        const ref = refreshes.get(refreshToken);
        if (!ref) return null;
        const g = grants.get(ref.grantId);
        if (!g || g.revoked) return null;
        if (ref.used) {
          g.revoked = true;
          return null;
        }
        ref.used = true;
        const newAccess = 'yma_' + randomBase64url(32);
        const newRefresh = 'ymr_' + randomBase64url(32);
        const accessExpiresAt = new Date(Date.now() + 3600 * 1000).toISOString();
        g.accessToken = newAccess;
        g.refreshToken = newRefresh;
        g.expiresAt = expiresAt;
        tokens.set(newAccess, g.grant);
        refreshes.set(newRefresh, { grantId: g.grant, used: false });
        return {
          grant: g.grant,
          client: g.client,
          entry: g.entry,
          access_token: newAccess,
          access_expires_at: accessExpiresAt,
          refresh_token: newRefresh,
        };
      },
      async grant_revoke(value, client = null) {
        if (state.down) throw Object.assign(new Error('app down'), { status: 503, connector: 'app' });
        state.revokeCalls.push({ value, client, arity: client === null ? 1 : 2 });
        if (client === null) {
          const g = grants.get(value);
          if (g && !g.revoked) {
            g.revoked = true;
            return g.grant;
          }
          return null;
        }
        const grantId = tokens.get(value) ?? refreshes.get(value)?.grantId ?? null;
        if (!grantId) return null;
        const g = grants.get(grantId);
        if (!g || g.client !== client || g.revoked) return null;
        g.revoked = true;
        return g.grant;
      },
    };
    return app;
  }

  async function seedPartyAndBrowser(pool, env, { party = 'party_1', version = 0, pending = null, disabled = false, live = true } = {}) {
    const target = envTarget(env);
    await pool.query(
      `INSERT INTO auth.party (id, credential_version, revoke_pending_version, disabled_at, created_at)
       VALUES ($1, $2, $3, $4, now())`,
      [party, version, pending, disabled ? new Date().toISOString() : null],
    );
    const cookieVal = randomBase64url(32);
    const bHash = await proofHash(target, cookieVal);
    await pool.query(
      `INSERT INTO auth.browser (hash, party, provider, created_at, expires_at, revoked_at)
       VALUES ($1, $2, 'password', now(), now() + interval '1 day', $3)`,
      [bHash, party, live ? null : new Date().toISOString()],
    );
    return { party, cookie: `__Host-auth=${cookieVal}`, bHash };
  }

  function assertCorsPresent(res) {
    assert.equal(res.headers.get('access-control-allow-origin'), OAUTH_CORS_HEADERS['access-control-allow-origin']);
    assert.equal(res.headers.get('access-control-allow-headers'), OAUTH_CORS_HEADERS['access-control-allow-headers']);
    assert.equal(res.headers.get('access-control-allow-methods'), OAUTH_CORS_HEADERS['access-control-allow-methods']);
  }

  function assertCorsAbsent(res) {
    assert.equal(res.headers.get('access-control-allow-origin'), null);
  }

  function formPost(url, params, extraHeaders = {}) {
    return new Request(url, {
      method: 'POST',
      headers: {
        'content-type': 'application/x-www-form-urlencoded',
        ...extraHeaders,
      },
      body: new URLSearchParams(params).toString(),
    });
  }

  function jsonCimdResponse(doc, status = 200) {
    return new Response(JSON.stringify(doc), {
      status,
      headers: { 'content-type': 'application/json' },
    });
  }

  // ── 1. Spec consistency ───────────────────────────────────────────────────
  if (section === 'spec_consistency') {
    // Existing gen/fixtures count check (42 fixtures unchanged by F12a).
    const fixturesDir = path.join(root, 'gen/fixtures');
    const fixtureEntries = fs.readdirSync(fixturesDir, { withFileTypes: true }).filter((e) => e.isDirectory());
    assert.equal(fixtureEntries.length, 42, `expected 42 fixtures, got ${fixtureEntries.length}`);
    for (const entry of fixtureEntries) {
      assert.equal(fs.existsSync(path.join(fixturesDir, entry.name, 'db/auth')), false);
    }

    const env = makeEnv();
    const dummyDb = { async query() { return []; }, async transaction() { return []; } };
    const dummyApp = makeFakeApp();

    // Full config (DCR + CIMD + confidential Static + shortTokens)
    const fullConfig = makeConfig({
      shortTokens: {
        kek: 'KEK_IDP',
        exchange: {
          typ: 'at+jwt',
          ttlSeconds: 300,
          actor: 'demo',
          audience: { kind: 'https_subdomain', domainEnv: 'TENANT_DOMAIN', label: { kind: 'dns_label' } },
        },
        viewer: {
          domainEnv: 'VIEWER_DOMAIN',
          callbackPath: '/_cb',
          typ: 'viewer+jwt',
          ttlSeconds: 1800,
        },
      },
    });
    const fullHandler = authHandlers({
      config: fullConfig,
      sql: {},
      database: () => dummyDb,
      app: dummyApp,
    });
    const metaRes = await fullHandler.fetch(
      new Request(`${ISSUER}/.well-known/oauth-authorization-server`),
      env,
    );
    assert.equal(metaRes.status, 200);
    assertCorsPresent(metaRes);
    assert.equal(metaRes.headers.get('cache-control'), 'public, max-age=300');
    const meta = await metaRes.json();
    assert.equal(meta.issuer, ISSUER);
    assert.equal(meta.registration_endpoint, `${ISSUER}/oauth/register`);
    assert.equal(meta.jwks_uri, `${ISSUER}/.well-known/jwks.json`);
    assert.equal(meta.client_id_metadata_document_supported, true);
    assert.deepEqual(meta.code_challenge_methods_supported, ['S256']);
    assert.deepEqual(meta.token_endpoint_auth_methods_supported, ['none', 'client_secret_post', 'client_secret_basic']);
    assert.deepEqual(meta.revocation_endpoint_auth_methods_supported, ['none', 'client_secret_post', 'client_secret_basic']);
    assert.equal(meta.authorization_response_iss_parameter_supported, true);

    // Minimal config (no DCR, no CIMD, no shortTokens, public Static only)
    const minConfig = makeConfig({
      oauth: {
        enabled: true,
        dcr: null,
        cimd: null,
        staticClients: [
          { id: 'pub', name: 'Pub', redirects: { kind: 'loopback' }, secretEnv: null, entries: ['mcp'] },
        ],
      },
      shortTokens: null,
    });
    const minHandler = authHandlers({
      config: minConfig,
      sql: {},
      database: () => dummyDb,
      app: dummyApp,
    });
    const minMetaRes = await minHandler.fetch(
      new Request(`${ISSUER}/.well-known/oauth-authorization-server`),
      env,
    );
    assert.equal(minMetaRes.status, 200);
    const minMeta = await minMetaRes.json();
    assert.equal('registration_endpoint' in minMeta, false);
    assert.equal('jwks_uri' in minMeta, false);
    assert.equal('client_id_metadata_document_supported' in minMeta, false);
    assert.deepEqual(minMeta.token_endpoint_auth_methods_supported, ['none']);
    assert.deepEqual(minMeta.revocation_endpoint_auth_methods_supported, ['none']);

    // DCR disabled -> /oauth/register is 404 without CORS
    const noDcrReg = await minHandler.fetch(
      new Request(`${ISSUER}/oauth/register`, { method: 'OPTIONS' }),
      env,
    );
    assert.equal(noDcrReg.status, 404);
    assertCorsAbsent(noDcrReg);

    // CORS boundary across the 5 endpoints
    for (const p of ['/.well-known/oauth-authorization-server', '/oauth/register', '/oauth/token', '/oauth/revoke']) {
      const optRes = await fullHandler.fetch(new Request(`${ISSUER}${p}`, { method: 'OPTIONS' }), env);
      assert.equal(optRes.status, 204, `${p} OPTIONS should be 204`);
      assertCorsPresent(optRes);
    }
    const authOpt = await fullHandler.fetch(new Request(`${ISSUER}/oauth/authorize`, { method: 'OPTIONS' }), env);
    assert.equal(authOpt.status, 404);
    assertCorsAbsent(authOpt);

    // Empty MCP_RESOURCES disables all 5 OAuth endpoints
    const emptyEnv = makeEnv({ MCP_RESOURCES: '' });
    for (const p of ['/.well-known/oauth-authorization-server', '/oauth/register', '/oauth/authorize', '/oauth/token', '/oauth/revoke']) {
      const res = await fullHandler.fetch(new Request(`${ISSUER}${p}`, { method: 'GET' }), emptyEnv);
      assert.equal(res.status, 404, `${p} should be 404 when MCP_RESOURCES is empty`);
      assertCorsAbsent(res);
    }
    console.log('spec_consistency ok');
    return;
  }

  // ── 2. Critical detection ─────────────────────────────────────────────────
  if (section === 'critical_detection') {
    await withPg(async ({ pool, db, sql }) => {
      clearStaticClientCache();
      const env = makeEnv();
      const config = makeConfig({
        shortTokens: {
          kek: 'KEK_IDP',
          exchange: {
            typ: 'at+jwt',
            ttlSeconds: 300,
            actor: 'demo',
            audience: { kind: 'https_subdomain', domainEnv: 'TENANT_DOMAIN', label: { kind: 'dns_label' } },
          },
          viewer: {
            domainEnv: 'VIEWER_DOMAIN',
            callbackPath: '/_cb',
            typ: 'viewer+jwt',
            ttlSeconds: 1800,
          },
        },
      });
      const fakeApp = makeFakeApp();
      const target = envTarget(env);
      const ssrfUrls = [
        'http://ext.client.example/meta.json',
        'https://ext.client.example:8443/meta.json',
        'https://ext.client.example:443/meta.json',
        'https://user:pass@ext.client.example/meta.json',
        'https://ext.client.example/meta.json#frag',
        'https://ext.client.example./meta.json',
        'https://ext..client.example/meta.json',
        'https://singlelabel/meta.json',
        'https://127.0.0.1/meta.json',
        'https://169.254.169.254/latest/meta-data/',
        'https://10.0.0.1/meta.json',
        'https://127.1/meta.json',
        'https://[::1]/meta.json',
        'https://localhost/meta.json',
        'https://sub.localhost/meta.json',
        'https://svc.local/meta.json',
        'https://svc.internal/meta.json',
        `https://${IDP_HOST}/meta.json`,
        `https://${MCP_HOST}/meta.json`,
        `https://${ADMIN_HOST}/meta.json`,
        `https://${WEB_HOST}/meta.json`,
        'https://sub.example.test/meta.json',
        'https://abc.tenant.example.net/meta.json',
        'https://preview.viewer.example.net/meta.json',
        'https://blocked.example.org/meta.json',
        'https://deep.internal.corp.example/meta.json',
      ];
      let fetchCalls = 0;
      const ssrfGuardFetch = async () => {
        fetchCalls += 1;
        return jsonCimdResponse({});
      };
      for (const badUrl of ssrfUrls) {
        const res = await fetchCimd(badUrl, target, config, ssrfGuardFetch);
        assert.equal(res, null, `SSRF URL must be rejected: ${badUrl}`);
      }
      assert.equal(fetchCalls, 0, 'fetch must never fire for any SSRF vector');

      // Also verify via /oauth/authorize that SSRF URL returns 400 HTML (no redirect, no fetch)
      const handler = authHandlers({
        config,
        sql,
        database: () => db,
        app: fakeApp,
        fetcher: ssrfGuardFetch,
      });
      const pkce = await pkcePair();
      const ssrfAuthRes = await handler.fetch(
        new Request(
          `${ISSUER}/oauth/authorize?response_type=code&client_id=${encodeURIComponent('https://169.254.169.254/meta.json')}&redirect_uri=${encodeURIComponent(ALLOWED_REDIRECT_HTTPS)}&code_challenge=${pkce.challenge}&code_challenge_method=S256&resource=${encodeURIComponent(MCP_RESOURCE)}`,
        ),
        env,
      );
      assert.equal(ssrfAuthRes.status, 400);
      assertCorsAbsent(ssrfAuthRes);
      assert.equal(ssrfAuthRes.headers.get('location'), null);
      assert.match(await ssrfAuthRes.text(), /<!doctype html>/i);
      assert.equal(fetchCalls, 0);

      // Bad CIMD HTTP responses: 302 redirect, >16 KiB body, client_id mismatch, confidential method
      const cimdUrl = 'https://safe.client.example/oauth/metadata.json';
      assert.equal(
        await fetchCimd(cimdUrl, target, config, async () => new Response(null, { status: 302, headers: { location: 'https://other.example/x' } })),
        null,
      );
      const oversize = new ReadableStream({
        start(controller) {
          controller.enqueue(new Uint8Array(17000));
          controller.close();
        },
      });
      assert.equal(
        await fetchCimd(cimdUrl, target, config, async () => new Response(oversize, { status: 200 })),
        null,
      );
      assert.equal(
        await fetchCimd(cimdUrl, target, config, async () => jsonCimdResponse({
          client_id: 'https://other.client.example/oauth/metadata.json',
          redirect_uris: [ALLOWED_REDIRECT_HTTPS],
        })),
        null,
      );
      assert.equal(
        await fetchCimd(cimdUrl, target, config, async () => jsonCimdResponse({
          client_id: cimdUrl,
          redirect_uris: [ALLOWED_REDIRECT_HTTPS],
          token_endpoint_auth_method: 'client_secret_basic',
        })),
        null,
      );
      assert.equal(
        await fetchCimd(cimdUrl, target, config, async () => jsonCimdResponse({
          client_id: cimdUrl,
          redirect_uris: ['https://evil.attacker.example/cb'],
        })),
        null,
      );

      // Seed party & browser with subject
      const { party, cookie } = await seedPartyAndBrowser(pool, env, { party: 'crit_p1', version: 0 });
      fakeApp.state.subjectsByParty.set(party, [{ kind: 'staff', id: 's1', name: 'Alice' }]);

      // Register a DCR client (only allowed on 'mcp', NOT 'admin_mcp')
      const regRes = await handler.fetch(
        new Request(`${ISSUER}/oauth/register`, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({
            client_name: 'ThirdParty',
            redirect_uris: [ALLOWED_REDIRECT_HTTPS],
          }),
        }),
        env,
      );
      assert.equal(regRes.status, 201);
      const dcrClient = await regRes.json();

      // (6) Invalid redirect_uri -> 400 HTML without redirect
      const badRedirectRes = await handler.fetch(
        new Request(
          `${ISSUER}/oauth/authorize?response_type=code&client_id=${encodeURIComponent(dcrClient.client_id)}&redirect_uri=${encodeURIComponent('https://evil.example/cb')}&code_challenge=${pkce.challenge}&code_challenge_method=S256&resource=${encodeURIComponent(MCP_RESOURCE)}`,
          { headers: { cookie } },
        ),
        env,
      );
      assert.equal(badRedirectRes.status, 400);
      assert.equal(badRedirectRes.headers.get('location'), null);
      assert.match(await badRedirectRes.text(), /<!doctype html>/i);

      // (2) entryAllowed: DCR client requesting Static-only admin_mcp -> invalid_target at authorize & token
      const dcrAdminAuth = await handler.fetch(
        new Request(
          `${ISSUER}/oauth/authorize?response_type=code&client_id=${encodeURIComponent(dcrClient.client_id)}&redirect_uri=${encodeURIComponent(ALLOWED_REDIRECT_HTTPS)}&state=st1&code_challenge=${pkce.challenge}&code_challenge_method=S256&resource=${encodeURIComponent(ADMIN_RESOURCE)}`,
          { headers: { cookie } },
        ),
        env,
      );
      assert.equal(dcrAdminAuth.status, 303);
      assert.equal(new URL(dcrAdminAuth.headers.get('location')).searchParams.get('error'), 'invalid_target');

      const dcrAdminTok = await handler.fetch(
        formPost(`${ISSUER}/oauth/token`, {
          grant_type: 'authorization_code',
          client_id: dcrClient.client_id,
          code: 'dummy',
          redirect_uri: ALLOWED_REDIRECT_HTTPS,
          code_verifier: pkce.verifier,
          resource: ADMIN_RESOURCE,
        }),
        env,
      );
      assert.equal(dcrAdminTok.status, 400);
      assertCorsPresent(dcrAdminTok);
      assert.equal((await dcrAdminTok.json()).error, 'invalid_target');

      // CIMD requesting Static-only admin_mcp -> invalid_target
      const cimdHandler = authHandlers({
        config,
        sql,
        database: () => db,
        app: fakeApp,
        fetcher: async () => jsonCimdResponse({
          client_id: cimdUrl,
          client_name: 'Safe CIMD',
          redirect_uris: [ALLOWED_REDIRECT_HTTPS],
        }),
      });
      const cimdAdminAuth = await cimdHandler.fetch(
        new Request(
          `${ISSUER}/oauth/authorize?response_type=code&client_id=${encodeURIComponent(cimdUrl)}&redirect_uri=${encodeURIComponent(ALLOWED_REDIRECT_HTTPS)}&state=st2&code_challenge=${pkce.challenge}&code_challenge_method=S256&resource=${encodeURIComponent(ADMIN_RESOURCE)}`,
          { headers: { cookie } },
        ),
        env,
      );
      assert.equal(cimdAdminAuth.status, 303);
      assert.equal(new URL(cimdAdminAuth.headers.get('location')).searchParams.get('error'), 'invalid_target');

      // CIMD requesting Static-only admin_mcp at token -> invalid_target (client is cached by the call above)
      const cimdAdminTok = await cimdHandler.fetch(
        formPost(`${ISSUER}/oauth/token`, {
          grant_type: 'authorization_code',
          client_id: cimdUrl,
          code: 'dummy',
          redirect_uri: ALLOWED_REDIRECT_HTTPS,
          code_verifier: pkce.verifier,
          resource: ADMIN_RESOURCE,
        }),
        env,
      );
      assert.equal(cimdAdminTok.status, 400);
      assertCorsPresent(cimdAdminTok);
      assert.equal((await cimdAdminTok.json()).error, 'invalid_target');

      // Static (admin_mcp only) requesting the third-party mcp entry -> invalid_target at authorize & token
      const staticMcpAuth = await handler.fetch(
        new Request(
          `${ISSUER}/oauth/authorize?response_type=code&client_id=conf_static&redirect_uri=${encodeURIComponent(FROM_ENV_REDIRECT)}&state=st_s&code_challenge=${pkce.challenge}&code_challenge_method=S256&resource=${encodeURIComponent(MCP_RESOURCE)}`,
          { headers: { cookie } },
        ),
        env,
      );
      assert.equal(staticMcpAuth.status, 303);
      assert.equal(new URL(staticMcpAuth.headers.get('location')).searchParams.get('error'), 'invalid_target');
      const staticMcpTok = await handler.fetch(
        formPost(`${ISSUER}/oauth/token`, {
          grant_type: 'authorization_code',
          client_id: 'conf_static',
          client_secret: STATIC_SECRET,
          code: 'dummy',
          redirect_uri: FROM_ENV_REDIRECT,
          code_verifier: pkce.verifier,
          resource: MCP_RESOURCE,
        }),
        env,
      );
      assert.equal(staticMcpTok.status, 400);
      assertCorsPresent(staticMcpTok);
      assert.equal((await staticMcpTok.json()).error, 'invalid_target');

      // Cross-origin POST /oauth/authorize refused with 403 HTML
      const csrfRes = await handler.fetch(
        formPost(
          `${ISSUER}/oauth/authorize`,
          {
            response_type: 'code',
            client_id: dcrClient.client_id,
            redirect_uri: ALLOWED_REDIRECT_HTTPS,
            state: 'st3',
            code_challenge: pkce.challenge,
            code_challenge_method: 'S256',
            resource: MCP_RESOURCE,
            subject_kind: 'staff',
            subject_id: 's1',
          },
          { cookie, origin: 'https://evil.attacker.example' },
        ),
        env,
      );
      assert.equal(csrfRes.status, 403);
      assert.equal(csrfRes.headers.get('location'), null);

      // Issue valid code for DCR client
      const issueRes = await handler.fetch(
        formPost(
          `${ISSUER}/oauth/authorize`,
          {
            response_type: 'code',
            client_id: dcrClient.client_id,
            redirect_uri: ALLOWED_REDIRECT_HTTPS,
            state: 'st_ok',
            code_challenge: pkce.challenge,
            code_challenge_method: 'S256',
            resource: MCP_RESOURCE,
            subject_kind: 'staff',
            subject_id: 's1',
          },
          { cookie, origin: ISSUER, 'sec-fetch-site': 'same-origin' },
        ),
        env,
      );
      assert.equal(issueRes.status, 303);
      const code = new URL(issueRes.headers.get('location')).searchParams.get('code');
      assert.ok(code);

      // (3) Concurrent exchange: exactly 1 succeeds, 1 fails invalid_grant
      const [r1, r2] = await Promise.all([
        handler.fetch(formPost(`${ISSUER}/oauth/token`, {
          grant_type: 'authorization_code',
          client_id: dcrClient.client_id,
          code,
          redirect_uri: ALLOWED_REDIRECT_HTTPS,
          code_verifier: pkce.verifier,
          resource: MCP_RESOURCE,
        }), env),
        handler.fetch(formPost(`${ISSUER}/oauth/token`, {
          grant_type: 'authorization_code',
          client_id: dcrClient.client_id,
          code,
          redirect_uri: ALLOWED_REDIRECT_HTTPS,
          code_verifier: pkce.verifier,
          resource: MCP_RESOURCE,
        }), env),
      ]);
      const statuses = [r1.status, r2.status].sort((a, b) => a - b);
      assert.deepEqual(statuses, [200, 400]);
      const firstBody = await (r1.status === 200 ? r1 : r2).json();
      const firstGrantId = fakeApp.tokens.get(firstBody.access_token);
      assert.ok(firstGrantId);

      // Replay of the used code -> 400 invalid_grant AND 1-arg grant_revoke(firstGrantId)
      fakeApp.grants.get(firstGrantId).revoked = false;
      const replayRes = await handler.fetch(formPost(`${ISSUER}/oauth/token`, {
        grant_type: 'authorization_code',
        client_id: dcrClient.client_id,
        code,
        redirect_uri: ALLOWED_REDIRECT_HTTPS,
        code_verifier: pkce.verifier,
        resource: MCP_RESOURCE,
      }), env);
      assert.equal(replayRes.status, 400);
      assert.equal((await replayRes.json()).error, 'invalid_grant');
      assert.equal(fakeApp.grants.get(firstGrantId).revoked, true);
      assert.ok(fakeApp.state.revokeCalls.some((c) => c.value === firstGrantId && c.arity === 1));

      // (4) /oauth/revoke with UUID or other client token must NOT revoke
      const issue2 = await handler.fetch(
        formPost(
          `${ISSUER}/oauth/authorize`,
          {
            response_type: 'code',
            client_id: dcrClient.client_id,
            redirect_uri: ALLOWED_REDIRECT_HTTPS,
            state: 'st_rev',
            code_challenge: pkce.challenge,
            code_challenge_method: 'S256',
            resource: MCP_RESOURCE,
            subject_kind: 'staff',
            subject_id: 's1',
          },
          { cookie, origin: ISSUER, 'sec-fetch-site': 'same-origin' },
        ),
        env,
      );
      const code2 = new URL(issue2.headers.get('location')).searchParams.get('code');
      const tok2Res = await handler.fetch(formPost(`${ISSUER}/oauth/token`, {
        grant_type: 'authorization_code',
        client_id: dcrClient.client_id,
        code: code2,
        redirect_uri: ALLOWED_REDIRECT_HTTPS,
        code_verifier: pkce.verifier,
        resource: MCP_RESOURCE,
      }), env);
      const tok2 = await tok2Res.json();
      const grant2Id = fakeApp.tokens.get(tok2.access_token);

      const callsBefore = fakeApp.state.revokeCalls.length;
      const uuidRevRes = await handler.fetch(formPost(`${ISSUER}/oauth/revoke`, {
        client_id: dcrClient.client_id,
        token: grant2Id,
      }), env);
      assert.equal(uuidRevRes.status, 200);
      assertCorsPresent(uuidRevRes);
      assert.equal(fakeApp.state.revokeCalls.length, callsBefore);
      assert.equal(fakeApp.grants.get(grant2Id).revoked, false);

      // Other client attempts to revoke DCR client's token -> 2-arg call, grant stays alive
      const otherRevRes = await handler.fetch(formPost(`${ISSUER}/oauth/revoke`, {
        client_id: 'cli_loopback',
        token: tok2.access_token,
      }), env);
      assert.equal(otherRevRes.status, 200);
      assert.equal(fakeApp.grants.get(grant2Id).revoked, false);
      const lastRev = fakeApp.state.revokeCalls.at(-1);
      assert.equal(lastRev.arity, 2);
      assert.equal(lastRev.value, tok2.access_token);
      assert.equal(lastRev.client, 'cli_loopback');

      // Other client attempts to use DCR client's refresh_token -> 1-arg forced revoke + 400
      const crossRefRes = await handler.fetch(formPost(`${ISSUER}/oauth/token`, {
        grant_type: 'refresh_token',
        client_id: 'cli_loopback',
        refresh_token: tok2.refresh_token,
      }), env);
      assert.equal(crossRefRes.status, 400);
      assert.equal((await crossRefRes.json()).error, 'invalid_grant');
      assert.equal(fakeApp.grants.get(grant2Id).revoked, true);

      // (5) revoke_pending_version blocks authorize & token with 503 while App is down
      const issue3 = await handler.fetch(
        formPost(
          `${ISSUER}/oauth/authorize`,
          {
            response_type: 'code',
            client_id: dcrClient.client_id,
            redirect_uri: ALLOWED_REDIRECT_HTTPS,
            state: 'st_pend',
            code_challenge: pkce.challenge,
            code_challenge_method: 'S256',
            resource: MCP_RESOURCE,
            subject_kind: 'staff',
            subject_id: 's1',
          },
          { cookie, origin: ISSUER, 'sec-fetch-site': 'same-origin' },
        ),
        env,
      );
      const code3 = new URL(issue3.headers.get('location')).searchParams.get('code');
      await pool.query(
        `UPDATE auth.party SET credential_version = 1, revoke_pending_version = 1 WHERE id = $1`,
        [party],
      );
      fakeApp.state.down = true;

      const pendAuthRes = await handler.fetch(
        new Request(
          `${ISSUER}/oauth/authorize?response_type=code&client_id=${encodeURIComponent(dcrClient.client_id)}&redirect_uri=${encodeURIComponent(ALLOWED_REDIRECT_HTTPS)}&code_challenge=${pkce.challenge}&code_challenge_method=S256&resource=${encodeURIComponent(MCP_RESOURCE)}`,
          { headers: { cookie } },
        ),
        env,
      );
      assert.equal(pendAuthRes.status, 503);
      assert.match(await pendAuthRes.text(), /<!doctype html>/i);

      const pendCodeTokRes = await handler.fetch(formPost(`${ISSUER}/oauth/token`, {
        grant_type: 'authorization_code',
        client_id: dcrClient.client_id,
        code: code3,
        redirect_uri: ALLOWED_REDIRECT_HTTPS,
        code_verifier: pkce.verifier,
        resource: MCP_RESOURCE,
      }), env);
      assert.equal(pendCodeTokRes.status, 503);
      assertCorsPresent(pendCodeTokRes);
      assert.equal((await pendCodeTokRes.json()).error, 'temporarily_unavailable');

      const pendRefTokRes = await handler.fetch(formPost(`${ISSUER}/oauth/token`, {
        grant_type: 'refresh_token',
        client_id: dcrClient.client_id,
        refresh_token: 'ymr_' + randomBase64url(32),
      }), env);
      assert.equal(pendRefTokRes.status, 503);
      assertCorsPresent(pendRefTokRes);
      assert.equal((await pendRefTokRes.json()).error, 'temporarily_unavailable');

      // Recover App -> pendingRevoke flushes and clears revoke_pending_version
      fakeApp.state.down = false;
      const issue4 = await handler.fetch(
        formPost(
          `${ISSUER}/oauth/authorize`,
          {
            response_type: 'code',
            client_id: dcrClient.client_id,
            redirect_uri: ALLOWED_REDIRECT_HTTPS,
            state: 'st_flushed',
            code_challenge: pkce.challenge,
            code_challenge_method: 'S256',
            resource: MCP_RESOURCE,
            subject_kind: 'staff',
            subject_id: 's1',
          },
          { cookie, origin: ISSUER, 'sec-fetch-site': 'same-origin' },
        ),
        env,
      );
      assert.equal(issue4.status, 303);
      const pendingCheck = await pool.query(`SELECT revoke_pending_version FROM auth.party WHERE id = $1`, [party]);
      assert.equal(pendingCheck.rows[0].revoke_pending_version, null);
      assert.ok(fakeApp.state.revokedParties.some((r) => r.party === party && r.version === 1));

      // POST /oauth/authorize: a DB outage at code issue closes with 503 HTML (no JSON, no redirect)
      const flakyDb = {
        ...db,
        async query(text, params = [], key) {
          if (key === 'oauth_issue_code') {
            throw Object.assign(new Error('db down'), { status: 503, connector: 'postgres' });
          }
          return db.query(text, params, key);
        },
      };
      const flakyHandler = authHandlers({
        config,
        sql,
        database: () => flakyDb,
        app: fakeApp,
        fetcher: ssrfGuardFetch,
      });
      const flakyIssue = await flakyHandler.fetch(
        formPost(
          `${ISSUER}/oauth/authorize`,
          {
            response_type: 'code',
            client_id: dcrClient.client_id,
            redirect_uri: ALLOWED_REDIRECT_HTTPS,
            state: 'st_dbdown',
            code_challenge: pkce.challenge,
            code_challenge_method: 'S256',
            resource: MCP_RESOURCE,
            subject_kind: 'staff',
            subject_id: 's1',
          },
          { cookie, origin: ISSUER, 'sec-fetch-site': 'same-origin' },
        ),
        env,
      );
      assert.equal(flakyIssue.status, 503);
      assert.equal(flakyIssue.headers.get('location'), null);
      assertCorsAbsent(flakyIssue);
      assert.match(await flakyIssue.text(), /<!doctype html>/i);
    });
    console.log('critical_detection ok');
    return;
  }

  // ── 3. Functional completeness ────────────────────────────────────────────
  if (section === 'functional_completeness') {
    await withPg(async ({ pool, db, sql }) => {
      clearStaticClientCache();
      const env = makeEnv();
      const config = makeConfig();
      const fakeApp = makeFakeApp();
      const cimdUrl = 'https://docs.partner.example/oauth/client.json';
      let cimdFetchCount = 0;
      const cimdFetch = async () => {
        cimdFetchCount += 1;
        return jsonCimdResponse({
          client_id: cimdUrl,
          client_name: 'Partner CIMD',
          redirect_uris: [ALLOWED_REDIRECT_HTTPS],
        });
      };

      const handler = authHandlers({
        config,
        sql,
        database: () => db,
        app: fakeApp,
        fetcher: cimdFetch,
      });

      const { party, cookie } = await seedPartyAndBrowser(pool, env, { party: 'func_p1', version: 0 });
      const pkce = await pkcePair();

      // (a) no_subject: Refuse -> 403 HTML with switch-account link
      fakeApp.state.subjectsByParty.set(party, []);
      const refuseRes = await handler.fetch(
        new Request(
          `${ISSUER}/oauth/authorize?response_type=code&client_id=cli_loopback&redirect_uri=${encodeURIComponent('http://127.0.0.1:49152/callback')}&code_challenge=${pkce.challenge}&code_challenge_method=S256&resource=${encodeURIComponent(MCP_RESOURCE)}`,
          { headers: { cookie } },
        ),
        env,
      );
      assert.equal(refuseRes.status, 403);
      const refuseHtml = await refuseRes.text();
      assert.match(refuseHtml, /\/auth\/sign-out\?redirect_uri=/);

      // (b) no_subject: SendTo -> 303 redirect to brand face host /welcome?return=...
      const sendToHandler = authHandlers({
        config: makeConfig({ noSubject: { kind: 'send_to', path: '/welcome' } }),
        sql,
        database: () => db,
        app: fakeApp,
      });
      const sendToRes = await sendToHandler.fetch(
        new Request(
          `${ISSUER}/oauth/authorize?response_type=code&client_id=cli_loopback&redirect_uri=${encodeURIComponent('http://127.0.0.1:49152/callback')}&code_challenge=${pkce.challenge}&code_challenge_method=S256&resource=${encodeURIComponent(MCP_RESOURCE)}`,
          { headers: { cookie } },
        ),
        env,
      );
      assert.equal(sendToRes.status, 303);
      assert.match(sendToRes.headers.get('location'), new RegExp(`^https://${WEB_HOST}/welcome\\?return=`));

      // (c) Unauthenticated GET /oauth/authorize -> 303 /auth/sign-in
      const unauthRes = await handler.fetch(
        new Request(
          `${ISSUER}/oauth/authorize?response_type=code&client_id=cli_loopback&redirect_uri=${encodeURIComponent('http://127.0.0.1:49152/callback')}&code_challenge=${pkce.challenge}&code_challenge_method=S256&resource=${encodeURIComponent(MCP_RESOURCE)}`,
        ),
        env,
      );
      assert.equal(unauthRes.status, 303);
      assert.match(unauthRes.headers.get('location'), /^\/auth\/sign-in\?redirect_uri=/);

      // (d) Static Loopback consent (arbitrary port) + loopback warning + CSP form-action
      fakeApp.state.subjectsByParty.set(party, [
        { kind: 'staff', id: 's1', name: 'Bob' },
        { kind: 'member', id: 'm1', name: 'Carol' },
      ]);
      const loopbackRedirect = 'http://localhost:51234/callback';
      const consentRes = await handler.fetch(
        new Request(
          `${ISSUER}/oauth/authorize?response_type=code&client_id=cli_loopback&redirect_uri=${encodeURIComponent(loopbackRedirect)}&state=loop1&code_challenge=${pkce.challenge}&code_challenge_method=S256&resource=${encodeURIComponent(MCP_RESOURCE)}`,
          { headers: { cookie } },
        ),
        env,
      );
      assert.equal(consentRes.status, 200);
      assertCorsAbsent(consentRes);
      const csp = consentRes.headers.get('content-security-policy');
      assert.ok(csp.includes('form-action') && csp.includes('http://localhost:51234'));
      const consentHtml = await consentRes.text();
      assert.match(consentHtml, /Carol/);
      assert.match(consentHtml, /Bob/);

      // POST consent with second subject -> code -> token -> refresh -> revoke
      const loopAuthPost = await handler.fetch(
        formPost(
          `${ISSUER}/oauth/authorize`,
          {
            response_type: 'code',
            client_id: 'cli_loopback',
            redirect_uri: loopbackRedirect,
            state: 'loop1',
            code_challenge: pkce.challenge,
            code_challenge_method: 'S256',
            resource: MCP_RESOURCE,
            subject_kind: 'member',
            subject_id: 'm1',
          },
          { cookie, origin: ISSUER, 'sec-fetch-site': 'same-origin' },
        ),
        env,
      );
      assert.equal(loopAuthPost.status, 303);
      const loopBack = new URL(loopAuthPost.headers.get('location'));
      assert.equal(loopBack.searchParams.get('iss'), ISSUER);
      assert.equal(loopBack.searchParams.get('state'), 'loop1');
      const loopCode = loopBack.searchParams.get('code');

      const loopTokRes = await handler.fetch(formPost(`${ISSUER}/oauth/token`, {
        grant_type: 'authorization_code',
        client_id: 'cli_loopback',
        code: loopCode,
        redirect_uri: loopbackRedirect,
        code_verifier: pkce.verifier,
        resource: MCP_RESOURCE,
      }), env);
      assert.equal(loopTokRes.status, 200);
      assertCorsPresent(loopTokRes);
      const loopTok = await loopTokRes.json();
      assert.equal(loopTok.token_type, 'Bearer');
      assert.match(loopTok.access_token, /^yma_/);
      assert.match(loopTok.refresh_token, /^ymr_/);

      // Refresh rotation updates last_used_at
      await pool.query(`UPDATE auth.oauth_client SET last_used_at = NULL WHERE id = 'cli_loopback'`);
      const loopRefRes = await handler.fetch(formPost(`${ISSUER}/oauth/token`, {
        grant_type: 'refresh_token',
        client_id: 'cli_loopback',
        refresh_token: loopTok.refresh_token,
      }), env);
      assert.equal(loopRefRes.status, 200);
      const loopRef = await loopRefRes.json();
      assert.notEqual(loopRef.refresh_token, loopTok.refresh_token);
      const touched = await pool.query(`SELECT last_used_at FROM auth.oauth_client WHERE id = 'cli_loopback'`);
      assert.ok(touched.rows[0].last_used_at);

      // Revoke own token -> 200 empty -> subsequent refresh fails
      const revOkRes = await handler.fetch(formPost(`${ISSUER}/oauth/revoke`, {
        client_id: 'cli_loopback',
        token: loopRef.access_token,
      }), env);
      assert.equal(revOkRes.status, 200);
      assertCorsPresent(revOkRes);
      assert.equal(await revOkRes.text(), '');
      const afterRevRef = await handler.fetch(formPost(`${ISSUER}/oauth/token`, {
        grant_type: 'refresh_token',
        client_id: 'cli_loopback',
        refresh_token: loopRef.refresh_token,
      }), env);
      assert.equal(afterRevRef.status, 400);
      assert.equal((await afterRevRef.json()).error, 'invalid_grant');

      // (e) Static confidential (FromEnv + Basic & POST secret auth)
      const confAuthPost = await handler.fetch(
        formPost(
          `${ISSUER}/oauth/authorize`,
          {
            response_type: 'code',
            client_id: 'conf_static',
            redirect_uri: FROM_ENV_REDIRECT,
            state: 'conf1',
            code_challenge: pkce.challenge,
            code_challenge_method: 'S256',
            resource: ADMIN_RESOURCE,
            subject_kind: 'staff',
            subject_id: 's1',
          },
          { cookie, origin: ISSUER, 'sec-fetch-site': 'same-origin' },
        ),
        env,
      );
      assert.equal(confAuthPost.status, 303);
      const confCode = new URL(confAuthPost.headers.get('location')).searchParams.get('code');

      // Wrong secret -> 401 invalid_client
      const badSecretRes = await handler.fetch(formPost(`${ISSUER}/oauth/token`, {
        grant_type: 'authorization_code',
        client_id: 'conf_static',
        client_secret: 'wrong',
        code: confCode,
        redirect_uri: FROM_ENV_REDIRECT,
        code_verifier: pkce.verifier,
      }), env);
      assert.equal(badSecretRes.status, 401);
      assertCorsPresent(badSecretRes);
      assert.equal((await badSecretRes.json()).error, 'invalid_client');

      // Mismatched Basic header client_id vs body client_id -> 400 invalid_request
      const basicHeader = 'Basic ' + Buffer.from(`conf_static:${STATIC_SECRET}`).toString('base64');
      const mismatchRes = await handler.fetch(formPost(`${ISSUER}/oauth/token`, {
        grant_type: 'authorization_code',
        client_id: 'cli_loopback',
        code: confCode,
        redirect_uri: FROM_ENV_REDIRECT,
        code_verifier: pkce.verifier,
      }, { authorization: basicHeader }), env);
      assert.equal(mismatchRes.status, 400);
      assert.equal((await mismatchRes.json()).error, 'invalid_request');

      // Correct Basic auth -> 200
      const confTokRes = await handler.fetch(formPost(`${ISSUER}/oauth/token`, {
        grant_type: 'authorization_code',
        code: confCode,
        redirect_uri: FROM_ENV_REDIRECT,
        code_verifier: pkce.verifier,
      }, { authorization: basicHeader }), env);
      assert.equal(confTokRes.status, 200);
      const confTok = await confTokRes.json();

      // Correct POST body secret auth for revoke -> 200
      const confRevRes = await handler.fetch(formPost(`${ISSUER}/oauth/revoke`, {
        client_id: 'conf_static',
        client_secret: STATIC_SECRET,
        token: confTok.refresh_token,
      }), env);
      assert.equal(confRevRes.status, 200);

      // (f) CIMD fetch + 1-hour DB cache hit + refresh after expiry
      const cimdConsent1 = await handler.fetch(
        new Request(
          `${ISSUER}/oauth/authorize?response_type=code&client_id=${encodeURIComponent(cimdUrl)}&redirect_uri=${encodeURIComponent(ALLOWED_REDIRECT_HTTPS)}&code_challenge=${pkce.challenge}&code_challenge_method=S256&resource=${encodeURIComponent(MCP_RESOURCE)}`,
          { headers: { cookie } },
        ),
        env,
      );
      assert.equal(cimdConsent1.status, 200);
      assert.equal(cimdFetchCount, 1);

      const cimdConsent2 = await handler.fetch(
        new Request(
          `${ISSUER}/oauth/authorize?response_type=code&client_id=${encodeURIComponent(cimdUrl)}&redirect_uri=${encodeURIComponent(ALLOWED_REDIRECT_HTTPS)}&code_challenge=${pkce.challenge}&code_challenge_method=S256&resource=${encodeURIComponent(MCP_RESOURCE)}`,
          { headers: { cookie } },
        ),
        env,
      );
      assert.equal(cimdConsent2.status, 200);
      assert.equal(cimdFetchCount, 1, 'cached CIMD must not refetch within 1 hour');

      await pool.query(
        `UPDATE auth.oauth_client SET fetched_at = now() - interval '2 hours' WHERE id = $1`,
        [cimdUrl],
      );
      const cimdConsent3 = await handler.fetch(
        new Request(
          `${ISSUER}/oauth/authorize?response_type=code&client_id=${encodeURIComponent(cimdUrl)}&redirect_uri=${encodeURIComponent(ALLOWED_REDIRECT_HTTPS)}&code_challenge=${pkce.challenge}&code_challenge_method=S256&resource=${encodeURIComponent(MCP_RESOURCE)}`,
          { headers: { cookie } },
        ),
        env,
      );
      assert.equal(cimdConsent3.status, 200);
      assert.equal(cimdFetchCount, 2, 'expired CIMD cache must refetch');

      // (g) DCR public client registration + default name + confidential rejection + 60/hour IP rate limit
      const badConfDcr = await handler.fetch(
        new Request(`${ISSUER}/oauth/register`, {
          method: 'POST',
          headers: { 'content-type': 'application/json', 'cf-connecting-ip': '203.0.113.10' },
          body: JSON.stringify({
            redirect_uris: [ALLOWED_REDIRECT_HTTPS],
            token_endpoint_auth_method: 'client_secret_post',
          }),
        }),
        env,
      );
      assert.equal(badConfDcr.status, 400);
      assertCorsPresent(badConfDcr);

      // Unnamed DCR gets default name (spec-05)
      const unnamedRes = await handler.fetch(
        new Request(`${ISSUER}/oauth/register`, {
          method: 'POST',
          headers: { 'content-type': 'application/json', 'cf-connecting-ip': '203.0.113.10' },
          body: JSON.stringify({ redirect_uris: [ALLOWED_REDIRECT_HTTPS] }),
        }),
        env,
      );
      assert.equal(unnamedRes.status, 201);
      const unnamed = await unnamedRes.json();
      assert.equal(unnamed.client_name, '\u540d\u524d\u306e\u7121\u3044\u30a2\u30d7\u30ea');
      assert.equal(unnamed.token_endpoint_auth_method, 'none');

      // Remaining 59 registrations succeed, 61st is 429 temporarily_unavailable
      for (let i = 0; i < 59; i += 1) {
        const res = await handler.fetch(
          new Request(`${ISSUER}/oauth/register`, {
            method: 'POST',
            headers: { 'content-type': 'application/json', 'cf-connecting-ip': '203.0.113.10' },
            body: JSON.stringify({
              client_name: `App\n${i}`,
              redirect_uris: [ALLOWED_REDIRECT_HTTPS],
            }),
          }),
          env,
        );
        assert.equal(res.status, 201, `registration #${i + 2} should succeed`);
      }
      const rateLimitedRes = await handler.fetch(
        new Request(`${ISSUER}/oauth/register`, {
          method: 'POST',
          headers: { 'content-type': 'application/json', 'cf-connecting-ip': '203.0.113.10' },
          body: JSON.stringify({ redirect_uris: [ALLOWED_REDIRECT_HTTPS] }),
        }),
        env,
      );
      assert.equal(rateLimitedRes.status, 429);
      assertCorsPresent(rateLimitedRes);
      assert.equal(rateLimitedRes.headers.get('retry-after'), '60');
      assert.equal((await rateLimitedRes.json()).error, 'temporarily_unavailable');
    });
    console.log('functional_completeness ok');
    return;
  }

  throw new Error(`unknown section: ${section}`);
  })();
}

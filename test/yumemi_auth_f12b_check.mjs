// test/yumemi_auth_f12b_check.mjs
// F12b verification: spec consistency / critical detection / functional completeness
// Uses real Postgres 18 on an ephemeral port, stopped via pg_ctl in finally (no pkill -f).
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
    [path.resolve(root, 'test/yumemi_auth_f12b_check.mjs'), section],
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
      base64url,
      decodeBase64Any,
      encryptEmail,
      proofHash,
      randomBase64url,
      sha256Bytes,
      sha256Hex,
    } = await load('src/yumemi/auth/crypto.mjs');
    const { clearKeyCache, ensureSigningKeys, rotateSigningKeys } = await load('src/yumemi/auth/keys.mjs');
    const { systemProofRevoke, systemToken } = await load('src/yumemi/auth/exchange.mjs');
    const { plausibleViewerHost } = await load('src/yumemi/auth/viewer.mjs');
    const { OAUTH_CORS_HEADERS, clearStaticClientCache } = await load('src/yumemi/auth/oauth.mjs');
    const { sweepAuth } = await load('src/yumemi/auth/sweep.mjs');
    const { authCall } = await load('build/dev/javascript/yumemi/yumemi/server/auth_client.mjs');
    const { envTarget } = await load('build/dev/javascript/yumemi/yumemi/server/target/env.mjs');
    const authMod = await load('build/dev/javascript/yumemi/yumemi/auth.mjs');
    const authText = await load('build/dev/javascript/yumemi/yumemi/auth_text.mjs');
    const authIdp = await load('build/dev/javascript/yumemi/yumemi/gen/emit/auth_idp.mjs');
    const authSqlCore = await load('build/dev/javascript/yumemi/yumemi/gen/emit/auth_sql_core.mjs');
    const authSqlOauth = await load('build/dev/javascript/yumemi/yumemi/gen/emit/auth_sql_oauth.mjs');
    const authSqlTokens = await load('build/dev/javascript/yumemi/yumemi/gen/emit/auth_sql_tokens.mjs');
    const modelMod = await load('build/dev/javascript/yumemi/yumemi/gen/model.mjs');
    const { toList } = await load('build/dev/javascript/prelude.mjs');
    const { Some, None } = await load('build/dev/javascript/gleam_stdlib/gleam/option.mjs');

    const IDP_HOST = 'auth.example.test';
    const ISSUER = `https://${IDP_HOST}`;
    const MCP_HOST = 'mcp.example.test';
    const MCP_RESOURCE = `https://${MCP_HOST}/api/_yumemi/mcp`;
    const TENANT_DOMAIN = 'tenant.example.net';
    const VIEWER_DOMAIN = 'viewer.example.net';
    const VIEWER_CALLBACK = '/_demo/cb';
    const ACCESS_PATH = '/oauth/access';
    const ACCESS_CLIENT_ID = 'access-client-1';
    const ACCESS_CLIENT_SECRET = 'access-secret-0123456789abcdef0123456789';
    const ACCESS_REDIRECT_URI = 'https://access.example.net/cb';
    const ALLOWED_REDIRECT = 'https://client.thirdparty.example/callback';
    const KEK_B64 = Buffer.alloc(32, 0x55).toString('base64');

    const BASE_SECRETS = {
      PEPPER: 'test-pepper-secret-0123456789abcdef',
      EMAIL_HMAC: 'test-email-hmac-secret-0123456789ab',
      PROOF_HMAC: 'test-proof-hmac-secret-0123456789ab',
      KEK_IDP: Buffer.alloc(32, 0x42).toString('base64'),
      IDP_KEK: KEK_B64,
      ACCESS_CLIENT_SECRET,
      YUMEMI_AUTH_SYSTEM_KEY: 'auth-system-key-0123456789abcdef0123456789',
      YUMEMI_APP_SYSTEM_KEY: 'app-system-key-fedcba9876543210fedcba9876',
    };

    function makeEnv(extra = {}) {
      return {
        AUTH_HOST: IDP_HOST,
        MCP_HOST,
        WEB_HOST: 'app.example.test',
        COOKIE_DOMAIN: 'example.test',
        TENANT_DOMAIN,
        VIEWER_DOMAIN,
        ACCESS_CLIENT_ID,
        ACCESS_REDIRECT_URI,
        OAUTH_REDIRECT_URIS: `${ALLOWED_REDIRECT},http://127.0.0.1/callback`,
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
        access_refused_title: t.access_refused_title,
        access_bad_entry_message: t.access_bad_entry_message,
        viewer_bad_entry_message: t.viewer_bad_entry_message,
        error_unavailable_title: t.error_unavailable_title,
        error_unavailable: t.error_unavailable,
        error_forbidden: t.error_forbidden,
        sending_title: t.sending_title,
        sending_sms_note: t.sending_sms_note,
        recaptcha_legal_html: t.recaptcha_legal_html,
        entry_labels: {},
        entry_capabilities: {},
        subject_labels: {},
      };
    }

    function makeConfig({ withIdentity = true, withViewer = true, withExchange = true } = {}) {
      return {
        host: { kind: 'own', env: 'AUTH_HOST' },
        isSharedHost: false,
        idpHostEnv: 'AUTH_HOST',
        cookie: { kind: 'domain', env: 'COOKIE_DOMAIN' },
        cookieDomainEnv: 'COOKIE_DOMAIN',
        methods: { password: null, google: false, github: true },
        sameEmail: 'separate',
        phone: null,
        mail: { binding: 'MAIL', fromEnv: 'MAIL_FROM', dailyBudget: 200, zone: 'Asia/Tokyo' },
        human: null,
        sessionDays: 30,
        noSubject: { kind: 'refuse' },
        names: { login: true, name: true, email: true },
        nameOrder: ['show_login', 'show_name', 'show_email'],
        brand: { name: 'Demo', face: 'web', logo: null },
        brandFaceHostEnv: 'WEB_HOST',
        faceHostEnvs: ['WEB_HOST'],
        sessionEntries: ['web', 'mcp'],
        allEntryHostEnvs: ['WEB_HOST', 'MCP_HOST'],
        mcpEntries: [{ entry: 'mcp', hostEnv: 'MCP_HOST', prefix: '/api' }],
        oauth: {
          enabled: true,
          dcr: null,
          cimd: null,
          staticClients: [
            {
              id: 'cli',
              name: 'Demo CLI',
              redirects: { kind: 'uris', uris: [ALLOWED_REDIRECT] },
              secretEnv: null,
              entries: ['mcp'],
            },
          ],
        },
        identityClients: withIdentity
          ? [
              {
                path: ACCESS_PATH,
                clientIdEnv: 'ACCESS_CLIENT_ID',
                clientSecretEnv: 'ACCESS_CLIENT_SECRET',
                redirectUriEnv: 'ACCESS_REDIRECT_URI',
              },
            ]
          : [],
        identityClientPaths: withIdentity ? [ACCESS_PATH] : [],
        hasViewer: withViewer,
        shortTokens: {
          kek: 'IDP_KEK',
          exchange: withExchange
            ? {
                typ: 'demo-front+jwt',
                ttlSeconds: 300,
                actor: 'demo-console',
                audience: {
                  kind: 'https_subdomain',
                  domainEnv: 'TENANT_DOMAIN',
                  label: { kind: 'lower_alnum', length: 12 },
                },
              }
            : null,
          viewer: withViewer
            ? {
                domainEnv: 'VIEWER_DOMAIN',
                callbackPath: VIEWER_CALLBACK,
                typ: 'demo-app-viewer+jwt',
                ttlSeconds: 1800,
              }
            : null,
        },
        securityTxt: null,
        ui: { pageCss: 'body{}', styleSrc: "'unsafe-inline'", brandHeaderHtml: '' },
        texts: makeTexts(),
      };
    }

    function buildModelApp() {
      const auth = new modelMod.Auth(
        new modelMod.OwnHost('AUTH_HOST'),
        new modelMod.CookieDomain('COOKIE_DOMAIN'),
        toList([new modelMod.GitHubMethod()]),
        new modelMod.Separate(),
        false,
        new None(),
        new Some(new modelMod.Mail('MAIL', 'MAIL_FROM', 200, 'Asia/Tokyo')),
        new None(),
        30,
        toList([
          new modelMod.StaticClient(
            'cli',
            'Demo CLI',
            new modelMod.FixedRedirectUris(toList([ALLOWED_REDIRECT])),
            new None(),
            toList(['mcp']),
          ),
          new modelMod.IdentityClient(
            ACCESS_PATH,
            'ACCESS_CLIENT_ID',
            'ACCESS_CLIENT_SECRET',
            'ACCESS_REDIRECT_URI',
          ),
        ]),
        new modelMod.RefuseNoSubject(),
        toList([new modelMod.ShowLogin(), new modelMod.ShowName(), new modelMod.ShowEmail()]),
        new modelMod.Brand('Demo', 'web', new None()),
        authText.ja,
        new None(),
        new Some(
          new modelMod.ShortTokens(
            'IDP_KEK',
            new Some(
              new modelMod.TokenExchange(
                'demo-front+jwt',
                300,
                'demo-console',
                new modelMod.HttpsSubdomain('TENANT_DOMAIN', new modelMod.LowerAlnum(12)),
              ),
            ),
            new Some(
              new modelMod.ViewerToken(
                'VIEWER_DOMAIN',
                VIEWER_CALLBACK,
                'demo-app-viewer+jwt',
                1800,
              ),
            ),
          ),
        ),
      );
      const server = { ...modelMod.empty_server(), auth: new Some(auth) };
      return new modelMod.App(
        toList([]),
        toList([]),
        toList([]),
        toList([]),
        toList([]),
        toList([]),
        toList([]),
        toList([]),
        toList([]),
        server,
        toList([]),
        toList([]),
        toList([]),
      );
    }

    function buildSqlDict(modelApp) {
      const sql = {};
      for (const listFn of [authSqlCore.entries, authSqlOauth.entries, authSqlTokens.entries]) {
        for (const pair of listFn(modelApp)) {
          sql[pair[0]] = pair[1];
        }
      }
      return sql;
    }

    function findPgBin() {
      const candidates = ['/usr/lib/postgresql/18/bin', '/usr/lib/postgresql/17/bin', '/usr/bin'];
      for (const dir of candidates) {
        if (fs.existsSync(path.join(dir, 'initdb')) && fs.existsSync(path.join(dir, 'pg_ctl'))) {
          return dir;
        }
      }
      throw new Error('PostgreSQL initdb/pg_ctl not found');
    }

    function getFreePort() {
      return new Promise((resolve, reject) => {
        const srv = net.createServer();
        srv.listen(0, '127.0.0.1', () => {
          const addr = srv.address();
          srv.close(() => resolve(addr.port));
        });
        srv.on('error', reject);
      });
    }

    async function withPostgres(fn) {
      const pgBin = findPgBin();
      const bin = (name) => path.join(pgBin, name);
      const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'yumemi-f12b-'));
      const data = path.join(dir, 'data');
      const log = path.join(dir, 'pg.log');
      const port = await getFreePort();
      let pool = null;
      try {
        const init = spawnSync(
          bin('initdb'),
          ['-D', data, '-U', 'postgres', '--auth=trust', '--encoding=UTF8', '--no-locale'],
          { encoding: 'utf8' },
        );
        assert.equal(init.status, 0, `initdb failed: ${init.stderr}`);
        const start = spawnSync(
          bin('pg_ctl'),
          ['-D', data, '-l', log, '-o', `-p ${port} -h 127.0.0.1 -k ${dir}`, 'start'],
          { encoding: 'utf8' },
        );
        assert.equal(start.status, 0, `pg_ctl start failed: ${start.stderr}`);
        pool = new pg.Pool({ host: '127.0.0.1', port, user: 'postgres', database: 'postgres' });
        const db = {
          async query(text, params = []) {
            const res = await pool.query(text, params);
            return res.rows;
          },
          async transaction(ops) {
            const client = await pool.connect();
            try {
              await client.query('BEGIN');
              const out = [];
              for (const op of ops) {
                // Same operation shape as server/driver.mjs and server/postgres.mjs: { sql, params, key }.
                assert.equal(typeof op.sql, 'string', `transaction operation ${op.key ?? '?'} must carry .sql`);
                const res = await client.query(op.sql, op.params ?? []);
                out.push(res.rows);
              }
              await client.query('COMMIT');
              return out;
            } catch (err) {
              await client.query('ROLLBACK');
              throw err;
            } finally {
              client.release();
            }
          },
        };
        await fn(db);
      } finally {
        if (pool) await pool.end().catch(() => {});
        spawnSync(bin('pg_ctl'), ['-D', data, '-m', 'fast', 'stop'], { encoding: 'utf8' });
        fs.rmSync(dir, { recursive: true, force: true });
      }
    }

    async function applyDdls(db, modelApp) {
      const authDdl = authIdp.auth_sql_ddl();
      const oauthDdl = authIdp.oauth_sql_ddl(modelApp.server.auth[0].clients);
      const tokensDdl = authIdp.short_tokens_sql_ddl();
      // Apply twice to assert idempotency.
      for (const ddl of [authDdl, oauthDdl, tokensDdl, authDdl, oauthDdl, tokensDdl]) {
        await db.query(ddl);
      }
    }

    async function pkcePair() {
      const verifier = randomBase64url(32);
      const challenge = base64url(await sha256Bytes(verifier));
      return { verifier, challenge };
    }

    function decodeJwt(jwt) {
      const parts = String(jwt).split('.');
      assert.equal(parts.length, 3, 'JWT must have 3 dot-separated segments');
      const header = JSON.parse(Buffer.from(decodeBase64Any(parts[0])).toString('utf8'));
      const payload = JSON.parse(Buffer.from(decodeBase64Any(parts[1])).toString('utf8'));
      const sigBytes = decodeBase64Any(parts[2]);
      return { parts, header, payload, sigBytes, signingInput: `${parts[0]}.${parts[1]}` };
    }

    async function verifyEs256Jwt(jwt, jwks) {
      const decoded = decodeJwt(jwt);
      assert.equal(decoded.header.alg, 'ES256');
      assert.equal(decoded.sigBytes.length, 64, 'ES256 signature must be raw 64-byte IEEE P1363');
      const pubJwk = jwks.keys.find((k) => k.kid === decoded.header.kid);
      assert.ok(pubJwk, `JWKS must contain kid ${decoded.header.kid}`);
      assert.equal('d' in pubJwk, false, 'public JWK must not contain d');
      const key = await crypto.subtle.importKey(
        'jwk',
        pubJwk,
        { name: 'ECDSA', namedCurve: 'P-256' },
        false,
        ['verify'],
      );
      const ok = await crypto.subtle.verify(
        { name: 'ECDSA', hash: 'SHA-256' },
        key,
        decoded.sigBytes,
        new TextEncoder().encode(decoded.signingInput),
      );
      assert.equal(ok, true, 'WebCrypto ES256 P1363 verification failed');
      return decoded;
    }

    async function seedPartyAndBrowser(db, target, partyId, { provider = 'github', appSessionId = null, email = null, emailVerified = false, login = null, name = null, disabled = false, expiredBrowser = false, expiresAt = null } = {}) {
      await db.query(
        `INSERT INTO auth.party (id, credential_version, disabled_at, created_at) VALUES ($1, 0, $2, now())`,
        [partyId, disabled ? new Date().toISOString() : null],
      );
      const rawCookie = randomBase64url(32);
      const bHash = await proofHash(target, rawCookie);
      const sHash = appSessionId ? await proofHash(target, 'app-session:' + appSessionId) : null;
      await db.query(
        `INSERT INTO auth.browser (hash, party, app_session_hash, provider, created_at, expires_at)
         VALUES ($1, $2, $3, $4, now(), $5)`,
        [
          bHash,
          partyId,
          sHash,
          provider,
          expiresAt
            ? expiresAt.toISOString()
            : expiredBrowser
              ? new Date(Date.now() - 3600 * 1000).toISOString()
              : new Date(Date.now() + 86400 * 1000).toISOString(),
        ],
      );
      if (provider === 'github' || provider === 'google') {
        let ct = null;
        let nonce = null;
        let hmac = null;
        if (email) {
          const enc = await encryptEmail(email.toLowerCase(), target);
          ct = Buffer.from(enc.ciphertextHex, 'hex');
          nonce = Buffer.from(enc.nonceHex, 'hex');
          hmac = crypto.createHash('sha256').update(`${partyId}:${email}`).digest('hex');
        }
        await db.query(
          `INSERT INTO auth.identity (provider, provider_uid, party, login, name, email_hmac, email_ciphertext, email_nonce, email_verified, created_at, last_sign_in_at)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, now(), now())`,
          [provider, `uid-${partyId}`, partyId, login, name, hmac, ct, nonce, emailVerified],
        );
      }
      return { rawCookie, cookieHeader: `__Host-auth=${rawCookie}` };
    }

    function fakeApp() {
      const grants = new Map();
      return {
        grants,
        async grant_subjects() {
          return [{ kind: 'user', id: 'u1', name: 'User One' }];
        },
        async grant_issue(party, entry, subjectKind, subjectId, client, version, expiresAt) {
          const grant = crypto.randomUUID();
          const access_token = 'yma_' + randomBase64url(32);
          const refresh_token = 'ymr_' + randomBase64url(32);
          const access_expires_at = new Date(Date.now() + 3600 * 1000).toISOString();
          grants.set(grant, {
            grant,
            party,
            entry,
            subjectKind,
            subjectId,
            client,
            version,
            access_token,
            refresh_token,
            revoked: false,
          });
          return { grant, access_token, refresh_token, access_expires_at };
        },
        async grant_refresh(refreshToken) {
          for (const g of grants.values()) {
            if (g.refresh_token === refreshToken && !g.revoked) {
              g.access_token = 'yma_' + randomBase64url(32);
              g.refresh_token = 'ymr_' + randomBase64url(32);
              return {
                grant: g.grant,
                entry: g.entry,
                client: g.client,
                access_token: g.access_token,
                refresh_token: g.refresh_token,
                access_expires_at: new Date(Date.now() + 3600 * 1000).toISOString(),
              };
            }
          }
          return null;
        },
        async grant_revoke(tokenOrGrant, clientId = null) {
          for (const g of grants.values()) {
            const match =
              g.grant === tokenOrGrant ||
              g.access_token === tokenOrGrant ||
              g.refresh_token === tokenOrGrant;
            if (match && (!clientId || g.client === clientId)) {
              g.revoked = true;
              return g.grant;
            }
          }
          return null;
        },
        async revoke() {},
      };
    }

    async function assertThrowsStatus(promiseOrFn, expectedStatus, expectedCode) {
      let thrown = null;
      try {
        await (typeof promiseOrFn === 'function' ? promiseOrFn() : promiseOrFn);
      } catch (err) {
        thrown = err;
      }
      assert.ok(thrown instanceof Error, `expected thrown Error with status ${expectedStatus}`);
      assert.equal(thrown.status, expectedStatus, `expected status ${expectedStatus}, got ${thrown.status} (${thrown.message})`);
      if (expectedCode) {
        assert.equal(thrown.code, expectedCode);
      }
      return thrown;
    }

    if (section === 'spec_consistency') {
      // 1. Isolation check: no module outside identity_client.mjs imports identity_client.mjs.
      for (const rel of [
        'src/yumemi/auth/oauth.mjs',
        'src/yumemi/auth/exchange.mjs',
        'src/yumemi/auth/viewer.mjs',
        'src/yumemi/auth/upstream.mjs',
        'src/yumemi/auth/password_flow.mjs',
      ]) {
        const src = fs.readFileSync(path.join(root, rel), 'utf8');
        assert.equal(
          /^\s*import\b[\s\S]*?from\s+['"][^'"]*identity_client[^'"]*['"]/m.test(src),
          false,
          `${rel} must not import identity_client.mjs`,
        );
      }

      // 2. Check JWKS, public_jwk, and ES256 64-byte P1363 JWT verification against real PG 18.
      await withPostgres(async (db) => {
        clearKeyCache();
        clearStaticClientCache();
        const modelApp = buildModelApp();
        await applyDdls(db, modelApp);
        const sql = buildSqlDict(modelApp);
        const env = makeEnv();
        const target = envTarget(env);
        const config = makeConfig();
        const handlers = authHandlers({
          config,
          sql,
          database: () => db,
          app: fakeApp(),
        });

        // JWKS OPTIONS CORS
        const optRes = await handlers.fetch(
          new Request(`${ISSUER}/.well-known/jwks.json`, { method: 'OPTIONS' }),
          env,
        );
        assert.equal(optRes.status, 204);
        assert.equal(optRes.headers.get('access-control-allow-origin'), '*');

        // JWKS GET
        const jwksRes = await handlers.fetch(
          new Request(`${ISSUER}/.well-known/jwks.json`, { method: 'GET' }),
          env,
        );
        assert.equal(jwksRes.status, 200);
        assert.equal(jwksRes.headers.get('cache-control'), 'public, max-age=300');
        assert.equal(jwksRes.headers.get('access-control-allow-origin'), OAUTH_CORS_HEADERS['access-control-allow-origin']);
        const jwks = await jwksRes.json();
        assert.equal(jwks.keys.length, 2);
        for (const k of jwks.keys) {
          assert.equal(k.kty, 'EC');
          assert.equal(k.crv, 'P-256');
          assert.equal(k.alg, 'ES256');
          assert.equal(k.use, 'sig');
          assert.equal('d' in k, false);
        }

        // DB public_jwk column must not contain `d`
        const dbKeys = await db.query(`SELECT kid, state, public_jwk FROM auth.signing_key`);
        assert.equal(dbKeys.length, 2);
        for (const row of dbKeys) {
          assert.equal('d' in row.public_jwk, false);
        }

        // Sign & verify JWT via Token Exchange
        const appSessionId = crypto.randomBytes(16).toString('hex');
        await seedPartyAndBrowser(db, target, 'party-spec', {
          appSessionId,
          email: 'spec@example.test',
          emailVerified: true,
          login: 'octospec',
          name: 'Octo Spec',
        });
        const aud = `https://abcdefghijkl.${TENANT_DOMAIN}`;
        const exchanged = await systemToken(db, sql, target, config, [
          {
            subject_token: appSessionId,
            subject_token_type: 'urn:yumemi:params:oauth:token-type:app-session',
            resource: aud,
            entry: 'web',
          },
        ]);
        assert.equal(exchanged.issued_token_type, 'urn:ietf:params:oauth:token-type:jwt');
        assert.equal(exchanged.token_type, 'N_A');
        assert.equal(exchanged.expires_in, 300);

        const verified = await verifyEs256Jwt(exchanged.access_token, jwks);
        assert.equal(verified.header.typ, 'demo-front+jwt');
        assert.equal(verified.payload.iss, ISSUER);
        assert.equal(verified.payload.sub, 'party-spec');
        assert.equal(verified.payload.aud, aud);
        assert.equal(verified.payload.login, 'octospec');
        assert.equal(verified.payload.name, 'Octo Spec');
        assert.equal(verified.payload.email, 'spec@example.test');
        assert.equal(verified.payload.email_verified, true);
        assert.deepEqual(verified.payload.act, { sub: 'demo-console' });
        assert.equal(verified.payload.exp - verified.payload.iat, 300);
        assert.equal(verified.payload.nbf, verified.payload.iat);
      });
      return;
    }

    if (section === 'critical_detection') {
      await withPostgres(async (db) => {
        clearKeyCache();
        clearStaticClientCache();
        const modelApp = buildModelApp();
        await applyDdls(db, modelApp);
        const sql = buildSqlDict(modelApp);
        const env = makeEnv();
        const target = envTarget(env);
        const config = makeConfig();
        const app = fakeApp();
        const handlers = authHandlers({
          config,
          sql,
          database: () => db,
          app,
        });

        // 1. App-side auth_client.mjs strict medium isolation (Bearer + Cookie present together).
        const seenCalls = [];
        const aud = `https://tenant123456.${TENANT_DOMAIN}`;
        const bearerToken = 'yma_' + randomBase64url(32);
        const sessionHex = crypto.randomBytes(16).toString('hex');
        const mockBinding = {
          fetch: async () => new Response('ok'),
          async token(input) {
            seenCalls.push(input);
            const payload = {
              sub: 'party-med',
              aud: input.resource,
            };
            const jwt =
              base64url(Buffer.from('{"alg":"ES256"}')) +
              '.' +
              base64url(Buffer.from(JSON.stringify(payload))) +
              '.' +
              base64url(Buffer.alloc(64, 1));
            return { access_token: jwt, expires_in: 300 };
          },
        };
        const tokenCall = authCall('token', { now: () => 1766200000000 });
        const baseX = (medium, extraReqHeaders = {}) => ({
          vars: () => undefined,
          secret: async () => undefined,
          env: { AUTH: mockBinding },
          c: { text: (v) => v, checked: (v) => v, party: { parse: (v) => v } },
          state: {
            medium,
            resolved: { party: 'party-med', id: sessionHex },
            entry: { name: medium === 'mcp' ? 'mcp' : 'web' },
            request: new Request('https://mcp.example.test/api/test', {
              headers: {
                authorization: `Bearer ${bearerToken}`,
                cookie: '__Host-auth=SHOULD_NEVER_BE_READ; session=ignored',
                ...extraReqHeaders,
              },
            }),
          },
        });

        const mcpRes = await tokenCall(aud, baseX('mcp'));
        assert.ok(mcpRes instanceof authMod.TokenExchanged);
        assert.equal(seenCalls[0].subject_token, bearerToken);
        assert.equal(seenCalls[0].subject_token_type, 'urn:ietf:params:oauth:token-type:access_token');

        const sessRes = await tokenCall(aud, baseX('session'));
        assert.ok(sessRes instanceof authMod.TokenExchanged);
        assert.equal(seenCalls[1].subject_token, sessionHex);
        assert.equal(seenCalls[1].subject_token_type, 'urn:yumemi:params:oauth:token-type:app-session');

        // Medium `api_key` must never fall back to Bearer or Cookie.
        const apiKeyRes = await tokenCall(aud, baseX('api_key'));
        assert.ok(apiKeyRes instanceof authMod.TokenExchangeRefused);
        assert.equal(seenCalls.length, 2);

        // Missing Bearer in `mcp` must NOT fall back to Cookie or session id.
        const mcpMissing = await tokenCall(aud, {
          ...baseX('mcp'),
          state: {
            ...baseX('mcp').state,
            request: new Request('https://mcp.example.test/api/test', {
              headers: { cookie: '__Host-auth=SHOULD_NEVER_BE_READ' },
            }),
          },
        });
        assert.ok(mcpMissing instanceof authMod.TokenExchangeRefused);
        assert.equal(seenCalls.length, 2);

        // 2. Token Exchange rejects forged/revoked/signed-out/disabled/bad-aud by THROWING Error (F9 P1-4).
        await assertThrowsStatus(
          () => systemProofRevoke(db, sql, app, ['not-a-uuid']),
          400,
          'invalid_argument',
        );
        await assertThrowsStatus(
          () =>
            systemToken(db, sql, target, config, [
              {
                subject_token: 'yma_' + randomBase64url(32),
                subject_token_type: 'urn:ietf:params:oauth:token-type:access_token',
                resource: aud,
              },
            ]),
          400,
          'invalid_grant',
        );

        const activeParty = 'party-crit';
        const activeSession = crypto.randomBytes(16).toString('hex');
        await seedPartyAndBrowser(db, target, activeParty, { appSessionId: activeSession });
        await assertThrowsStatus(
          () =>
            systemToken(db, sql, target, config, [
              {
                subject_token: activeSession,
                subject_token_type: 'urn:yumemi:params:oauth:token-type:app-session',
                resource: `https://short.${TENANT_DOMAIN}`,
              },
            ]),
          400,
          'invalid_target',
        );

        // Revoked proof rejected
        const grantId = crypto.randomUUID();
        const revokedTok = 'yma_' + randomBase64url(32);
        await db.query(sql['auth/proof_insert'], [
          await proofHash(target, revokedTok),
          grantId,
          activeParty,
          'cli',
          'mcp',
          null,
          new Date(Date.now() + 3600 * 1000).toISOString(),
        ]);
        const revRes = await systemProofRevoke(db, sql, app, [grantId]);
        assert.equal(revRes.revoked, 1);
        await assertThrowsStatus(
          () =>
            systemToken(db, sql, target, config, [
              {
                subject_token: revokedTok,
                subject_token_type: 'urn:ietf:params:oauth:token-type:access_token',
                resource: aud,
              },
            ]),
          400,
          'invalid_grant',
        );

        // Signed-out browser session rejected
        const signedOutSession = crypto.randomBytes(16).toString('hex');
        await seedPartyAndBrowser(db, target, 'party-signedout', {
          appSessionId: signedOutSession,
          expiredBrowser: true,
        });
        await assertThrowsStatus(
          () =>
            systemToken(db, sql, target, config, [
              {
                subject_token: signedOutSession,
                subject_token_type: 'urn:yumemi:params:oauth:token-type:app-session',
                resource: aud,
              },
            ]),
          400,
          'invalid_grant',
        );

        // 3. ViewerToken & IdentityClient: no CORS, OPTIONS 404, bad host/redirect_uri 400 HTML, code burn on bad verifier.
        for (const p of ['/oauth/viewer', '/oauth/viewer/token', ACCESS_PATH, `${ACCESS_PATH}/token`]) {
          const opt = await handlers.fetch(new Request(`${ISSUER}${p}`, { method: 'OPTIONS' }), env);
          assert.equal(opt.status, 404, `${p} OPTIONS must be 404`);
          assert.equal(opt.headers.get('access-control-allow-origin'), null);
        }
        assert.equal(plausibleViewerHost('sc1-acme-stg'), true);
        for (const badHost of ['a--b', 'evil.com', 'UPPER', '-lead', 'trail-', 'a_b', '']) {
          assert.equal(plausibleViewerHost(badHost), false, `bad host accepted: ${badHost}`);
          const res = await handlers.fetch(
            new Request(`${ISSUER}/oauth/viewer?host=${encodeURIComponent(badHost)}&state=${'a'.repeat(24)}&challenge=${'b'.repeat(43)}`),
            env,
          );
          assert.equal(res.status, 400);
          assert.equal(res.headers.get('location'), null);
          assert.equal(res.headers.get('access-control-allow-origin'), null);
        }

        // Bad redirect_uri on IdentityClient returns 400 HTML without redirect
        const badIdRes = await handlers.fetch(
          new Request(`${ISSUER}${ACCESS_PATH}?client_id=${ACCESS_CLIENT_ID}&redirect_uri=https://evil.example/cb&code_challenge_method=S256&state=${'s'.repeat(24)}&code_challenge=${'c'.repeat(43)}`),
          env,
        );
        assert.equal(badIdRes.status, 400);
        assert.equal(badIdRes.headers.get('location'), null);
        assert.equal(badIdRes.headers.get('access-control-allow-origin'), null);

        // Empty env closes IdentityClient completely
        const closedEnv = makeEnv({ ACCESS_CLIENT_ID: '', ACCESS_REDIRECT_URI: '' });
        const closedGet = await handlers.fetch(
          new Request(`${ISSUER}${ACCESS_PATH}?client_id=&redirect_uri=&code_challenge_method=S256&state=${'s'.repeat(24)}&code_challenge=${'c'.repeat(43)}`),
          closedEnv,
        );
        assert.equal(closedGet.status, 400);
        assert.equal(closedGet.headers.get('location'), null);
        const closedPost = await handlers.fetch(
          new Request(`${ISSUER}${ACCESS_PATH}/token`, { method: 'POST', body: new URLSearchParams() }),
          closedEnv,
        );
        assert.equal(closedPost.status, 401);
        assert.equal((await closedPost.json()).error, 'invalid_client');

        // Viewer code burn on wrong verifier
        const ghUnverified = await seedPartyAndBrowser(db, target, 'party-gh-unverified', {
          provider: 'github',
          email: 'unverified@example.test',
          emailVerified: false,
          login: 'ghost',
        });
        const vPkce = await pkcePair();
        const vAuth = await handlers.fetch(
          new Request(`${ISSUER}/oauth/viewer?host=app-one&state=${'v'.repeat(24)}&challenge=${vPkce.challenge}`, {
            headers: { cookie: ghUnverified.cookieHeader },
          }),
          env,
        );
        assert.equal(vAuth.status, 303);
        const vCode = new URL(vAuth.headers.get('location')).searchParams.get('code');
        const vBad = await handlers.fetch(
          new Request(`${ISSUER}/oauth/viewer/token`, {
            method: 'POST',
            body: new URLSearchParams({ code: vCode, host: 'app-one', verifier: randomBase64url(32) }),
          }),
          env,
        );
        assert.equal(vBad.status, 400);
        assert.equal(vBad.headers.get('access-control-allow-origin'), null);
        // Correct verifier after failed attempt must still fail (burned)
        const vRetry = await handlers.fetch(
          new Request(`${ISSUER}/oauth/viewer/token`, {
            method: 'POST',
            body: new URLSearchParams({ code: vCode, host: 'app-one', verifier: vPkce.verifier }),
          }),
          env,
        );
        assert.equal(vRetry.status, 400);

        // 4. IdentityClient code burn + unverified public email returns { email: null, email_verified: false }
        const aPkce = await pkcePair();
        const aAuth = await handlers.fetch(
          new Request(
            `${ISSUER}${ACCESS_PATH}?client_id=${ACCESS_CLIENT_ID}&redirect_uri=${encodeURIComponent(ACCESS_REDIRECT_URI)}&code_challenge_method=S256&state=${'a'.repeat(24)}&code_challenge=${aPkce.challenge}`,
            { headers: { cookie: ghUnverified.cookieHeader } },
          ),
          env,
        );
        assert.equal(aAuth.status, 303);
        const aCode = new URL(aAuth.headers.get('location')).searchParams.get('code');
        const aOk = await handlers.fetch(
          new Request(`${ISSUER}${ACCESS_PATH}/token`, {
            method: 'POST',
            body: new URLSearchParams({
              client_id: ACCESS_CLIENT_ID,
              client_secret: ACCESS_CLIENT_SECRET,
              grant_type: 'authorization_code',
              redirect_uri: ACCESS_REDIRECT_URI,
              code: aCode,
              code_verifier: aPkce.verifier,
            }),
          }),
          env,
        );
        assert.equal(aOk.status, 200);
        assert.equal(aOk.headers.get('access-control-allow-origin'), null);
        const aBody = await aOk.json();
        assert.equal(aBody.sub, 'party-gh-unverified');
        assert.equal(aBody.provider, 'github');
        assert.equal(aBody.email, null);
        assert.equal(aBody.email_verified, false);

        // Verify code burn on IdentityClient too
        const aPkce2 = await pkcePair();
        const aAuth2 = await handlers.fetch(
          new Request(
            `${ISSUER}${ACCESS_PATH}?client_id=${ACCESS_CLIENT_ID}&redirect_uri=${encodeURIComponent(ACCESS_REDIRECT_URI)}&code_challenge_method=S256&state=${'b'.repeat(24)}&code_challenge=${aPkce2.challenge}`,
            { headers: { cookie: ghUnverified.cookieHeader } },
          ),
          env,
        );
        const aCode2 = new URL(aAuth2.headers.get('location')).searchParams.get('code');
        const aWrong = await handlers.fetch(
          new Request(`${ISSUER}${ACCESS_PATH}/token`, {
            method: 'POST',
            body: new URLSearchParams({
              client_id: ACCESS_CLIENT_ID,
              client_secret: ACCESS_CLIENT_SECRET,
              grant_type: 'authorization_code',
              redirect_uri: ACCESS_REDIRECT_URI,
              code: aCode2,
              code_verifier: randomBase64url(32),
            }),
          }),
          env,
        );
        assert.equal(aWrong.status, 400);
        const aAfterWrong = await handlers.fetch(
          new Request(`${ISSUER}${ACCESS_PATH}/token`, {
            method: 'POST',
            body: new URLSearchParams({
              client_id: ACCESS_CLIENT_ID,
              client_secret: ACCESS_CLIENT_SECRET,
              grant_type: 'authorization_code',
              redirect_uri: ACCESS_REDIRECT_URI,
              code: aCode2,
              code_verifier: aPkce2.verifier,
            }),
          }),
          env,
        );
        assert.equal(aAfterWrong.status, 400);
      });
      return;
    }

    if (section === 'functional_completeness') {
      await withPostgres(async (db) => {
        clearKeyCache();
        clearStaticClientCache();
        const modelApp = buildModelApp();
        await applyDdls(db, modelApp);
        const sql = buildSqlDict(modelApp);
        const env = makeEnv();
        const target = envTarget(env);
        const config = makeConfig();
        const app = fakeApp();

        // 1. Key rotation lifecycle via injected `at`: init -> +30d promote -> +15m retire & refill next.
        const t0 = new Date('2026-12-01T00:00:00.000Z');
        const initRows = await ensureSigningKeys(db, sql, target, config, t0);
        const kid1 = initRows.find((r) => r.state === 'current').kid;
        const kid2 = initRows.find((r) => r.state === 'next').kid;
        assert.ok(kid1 && kid2 && kid1 !== kid2);

        const sessionHex = crypto.randomBytes(16).toString('hex');
        const ghVerified = await seedPartyAndBrowser(db, target, 'party-func', {
          provider: 'github',
          appSessionId: sessionHex,
          email: 'Verified@Example.Test',
          emailVerified: true,
          login: 'octofunc',
          name: 'Octo Func',
          expiresAt: new Date(t0.getTime() + 60 * 86400 * 1000),
        });
        const aud = `https://func12345678.${TENANT_DOMAIN}`;
        const jwtOld = (
          await systemToken(
            db,
            sql,
            target,
            config,
            [
              {
                subject_token: sessionHex,
                subject_token_type: 'urn:yumemi:params:oauth:token-type:app-session',
                resource: aud,
              },
            ],
            { now: () => t0.getTime() },
          )
        ).access_token;

        // Before 30 days: kept
        const t10d = new Date(t0.getTime() + 10 * 86400 * 1000);
        assert.equal(await rotateSigningKeys(db, sql, target, config, t10d), 'kept');

        // At 30 days: promote kid2 -> current, kid1 -> previous
        const t30d = new Date(t0.getTime() + 30 * 86400 * 1000);
        const sweepPromoted = await sweepAuth({
          db,
          sql,
          target,
          config,
          cron: '0 * * * *',
          at: t30d,
        });
        assert.equal(sweepPromoted.skipped, false);
        const afterPromote = await db.query(sql['auth/signing_keys_live']);
        assert.equal(afterPromote.find((r) => r.kid === kid1).state, 'previous');
        assert.equal(afterPromote.find((r) => r.kid === kid2).state, 'current');

        // Both old and new JWTs verify against JWKS right after promotion
        const jwtNew = (
          await systemToken(
            db,
            sql,
            target,
            config,
            [
              {
                subject_token: sessionHex,
                subject_token_type: 'urn:yumemi:params:oauth:token-type:app-session',
                resource: aud,
              },
            ],
            { now: () => t30d.getTime() },
          )
        ).access_token;
        const handlers = authHandlers({ config, sql, database: () => db, app, now: () => t30d.getTime() });
        const jwksDuring = await (
          await handlers.fetch(new Request(`${ISSUER}/.well-known/jwks.json`), env)
        ).json();
        assert.equal((await verifyEs256Jwt(jwtOld, jwksDuring)).header.kid, kid1);
        assert.equal((await verifyEs256Jwt(jwtNew, jwksDuring)).header.kid, kid2);

        // At 30d + 16m: kid1 retires and a new `next` (kid3) is refilled
        const t30d16m = new Date(t30d.getTime() + 16 * 60 * 1000);
        assert.equal(await rotateSigningKeys(db, sql, target, config, t30d16m), 'next');
        const allKeys = await db.query(`SELECT kid, state, retired_at FROM auth.signing_key`);
        assert.equal(allKeys.find((r) => r.kid === kid1).state, 'retired');
        assert.ok(allKeys.find((r) => r.kid === kid1).retired_at !== null);
        assert.equal(allKeys.find((r) => r.kid === kid2).state, 'current');
        const kid3 = allKeys.find((r) => r.state === 'next')?.kid;
        assert.ok(kid3 && kid3 !== kid1 && kid3 !== kid2);

        const jwksAfter = await (
          await handlers.fetch(new Request(`${ISSUER}/.well-known/jwks.json`), env)
        ).json();
        assert.equal(jwksAfter.keys.some((k) => k.kid === kid1), false);
        assert.equal(jwksAfter.keys.some((k) => k.kid === kid2), true);
        assert.equal(jwksAfter.keys.some((k) => k.kid === kid3), true);

        // 2. OAuth -> auth.proof insert -> refresh rotation -> code reuse forced revoke -> ProofRevoke idempotent 200
        const oPkce = await pkcePair();
        const authForm = new URLSearchParams({
          response_type: 'code',
          client_id: 'cli',
          redirect_uri: ALLOWED_REDIRECT,
          state: 'st12345',
          code_challenge: oPkce.challenge,
          code_challenge_method: 'S256',
          resource: MCP_RESOURCE,
          subject_kind: 'user',
          subject_id: 'u1',
        });
        const oAuth = await handlers.fetch(
          new Request(`${ISSUER}/oauth/authorize`, {
            method: 'POST',
            headers: {
              cookie: ghVerified.cookieHeader,
              origin: ISSUER,
              'sec-fetch-site': 'same-origin',
            },
            body: authForm,
          }),
          env,
        );
        assert.equal(oAuth.status, 303);
        const oCode = new URL(oAuth.headers.get('location')).searchParams.get('code');
        const tokRes = await handlers.fetch(
          new Request(`${ISSUER}/oauth/token`, {
            method: 'POST',
            body: new URLSearchParams({
              grant_type: 'authorization_code',
              client_id: 'cli',
              redirect_uri: ALLOWED_REDIRECT,
              code: oCode,
              code_verifier: oPkce.verifier,
              resource: MCP_RESOURCE,
            }),
          }),
          env,
        );
        assert.equal(tokRes.status, 200);
        const tok1 = await tokRes.json();
        const pRows1 = await db.query(`SELECT hash, grant_id, revoked_at FROM auth.proof WHERE hash = $1`, [
          await proofHash(target, tok1.access_token),
        ]);
        assert.equal(pRows1.length, 1);
        assert.equal(pRows1[0].revoked_at, null);

        // Refresh rotates auth.proof
        const refRes = await handlers.fetch(
          new Request(`${ISSUER}/oauth/token`, {
            method: 'POST',
            body: new URLSearchParams({
              grant_type: 'refresh_token',
              client_id: 'cli',
              refresh_token: tok1.refresh_token,
            }),
          }),
          env,
        );
        assert.equal(refRes.status, 200);
        const tok2 = await refRes.json();
        const pRows1After = await db.query(`SELECT revoked_at FROM auth.proof WHERE hash = $1`, [
          await proofHash(target, tok1.access_token),
        ]);
        assert.ok(pRows1After[0].revoked_at !== null);
        const pRows2 = await db.query(`SELECT revoked_at FROM auth.proof WHERE hash = $1`, [
          await proofHash(target, tok2.access_token),
        ]);
        assert.equal(pRows2[0].revoked_at, null);

        // Code reuse forcibly revokes grant & linked proofs
        const reuseRes = await handlers.fetch(
          new Request(`${ISSUER}/oauth/token`, {
            method: 'POST',
            body: new URLSearchParams({
              grant_type: 'authorization_code',
              client_id: 'cli',
              redirect_uri: ALLOWED_REDIRECT,
              code: oCode,
              code_verifier: oPkce.verifier,
              resource: MCP_RESOURCE,
            }),
          }),
          env,
        );
        assert.equal(reuseRes.status, 400);
        const pRows2After = await db.query(`SELECT revoked_at FROM auth.proof WHERE hash = $1`, [
          await proofHash(target, tok2.access_token),
        ]);
        assert.ok(pRows2After[0].revoked_at !== null);

        // ProofRevoke is idempotent (already revoked -> 0, 200)
        const idemRev = await systemProofRevoke(db, sql, app, [pRows1[0].grant_id]);
        assert.equal(idemRev.revoked, 0);

        // 3. Viewer Token end-to-end
        const vPkce = await pkcePair();
        const vAuth = await handlers.fetch(
          new Request(`${ISSUER}/oauth/viewer?host=sc1-acme-stg&state=${'w'.repeat(24)}&challenge=${vPkce.challenge}`, {
            headers: { cookie: ghVerified.cookieHeader },
          }),
          env,
        );
        assert.equal(vAuth.status, 303);
        const vBack = new URL(vAuth.headers.get('location'));
        assert.equal(vBack.origin, `https://sc1-acme-stg.${VIEWER_DOMAIN}`);
        assert.equal(vBack.pathname, VIEWER_CALLBACK);
        const vTokRes = await handlers.fetch(
          new Request(`${ISSUER}/oauth/viewer/token`, {
            method: 'POST',
            body: new URLSearchParams({
              code: vBack.searchParams.get('code'),
              host: 'sc1-acme-stg',
              verifier: vPkce.verifier,
            }),
          }),
          env,
        );
        assert.equal(vTokRes.status, 200);
        assert.equal(vTokRes.headers.get('access-control-allow-origin'), null);
        const vBody = await vTokRes.json();
        assert.equal(vBody.expires_in, 1800);
        assert.equal(vBody.sub, 'party-func');
        const vJwt = await verifyEs256Jwt(vBody.token, jwksAfter);
        assert.equal(vJwt.header.typ, 'demo-app-viewer+jwt');
        assert.equal(vJwt.payload.aud, `https://sc1-acme-stg.${VIEWER_DOMAIN}`);
        assert.equal('client_id' in vJwt.payload, false);
        assert.equal('act' in vJwt.payload, false);
        assert.equal(vJwt.payload.name, 'octofunc');

        // 4. IdentityClient end-to-end (verified email decrypted & lowercased)
        const aPkce = await pkcePair();
        const aAuth = await handlers.fetch(
          new Request(
            `${ISSUER}${ACCESS_PATH}?client_id=${ACCESS_CLIENT_ID}&redirect_uri=${encodeURIComponent(ACCESS_REDIRECT_URI)}&code_challenge_method=S256&state=${'x'.repeat(24)}&code_challenge=${aPkce.challenge}`,
            { headers: { cookie: ghVerified.cookieHeader } },
          ),
          env,
        );
        assert.equal(aAuth.status, 303);
        const aTokRes = await handlers.fetch(
          new Request(`${ISSUER}${ACCESS_PATH}/token`, {
            method: 'POST',
            body: new URLSearchParams({
              client_id: ACCESS_CLIENT_ID,
              client_secret: ACCESS_CLIENT_SECRET,
              grant_type: 'authorization_code',
              redirect_uri: ACCESS_REDIRECT_URI,
              code: new URL(aAuth.headers.get('location')).searchParams.get('code'),
              code_verifier: aPkce.verifier,
            }),
          }),
          env,
        );
        assert.equal(aTokRes.status, 200);
        const aBody = await aTokRes.json();
        assert.deepEqual(aBody, {
          sub: 'party-func',
          provider: 'github',
          email: 'verified@example.test',
          email_verified: true,
        });

        // 5. Disabling IdentityClient leaves JWKS / Exchange / Viewer working unchanged.
        const noIdHandlers = authHandlers({
          config: makeConfig({ withIdentity: false }),
          sql,
          database: () => db,
          app,
          now: () => t30d16m.getTime(),
        });
        const idGone = await noIdHandlers.fetch(
          new Request(`${ISSUER}${ACCESS_PATH}`),
          env,
        );
        assert.equal(idGone.status, 404);
        const jwksStill = await noIdHandlers.fetch(
          new Request(`${ISSUER}/.well-known/jwks.json`),
          env,
        );
        assert.equal(jwksStill.status, 200);
      });
      return;
    }

    throw new Error(`unknown section: ${section}`);
  })();
}

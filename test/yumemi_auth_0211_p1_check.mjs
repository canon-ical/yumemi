// test/yumemi_auth_0211_p1_check.mjs
// 0.21.1 P1 fixes verification: spec consistency / critical detection / functional completeness.
// Uses real Postgres on an ephemeral port, stopped via pg_ctl in finally.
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
    [path.resolve(root, 'test/yumemi_auth_0211_p1_check.mjs'), section],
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

    const { resolveReturnTarget } = await load('src/yumemi/auth/config.mjs');
    const { sweepAuth } = await load('src/yumemi/auth/sweep.mjs');
    const { clearKeyCache, livePublicJwks } = await load('src/yumemi/auth/keys.mjs');
    const { issueBrowserAndAppSession } = await load('src/yumemi/auth/browser.mjs');
    const { createWorkersPasswordHasher } = await load('src/yumemi/auth/password_workers.mjs');
    const { authHandlers } = await load('src/yumemi/auth/shell.mjs');
    const { createAuthSystem } = await load('src/yumemi/auth/system.mjs');
    const { decryptEmail, emailHmac, encryptEmail, hex, sha256Hex, unhex } = await load('src/yumemi/auth/crypto.mjs');
    const { guardedDatabase, authIsolationSql } = await load('src/yumemi/server/db_isolation.mjs');
    const { envTarget } = await load('build/dev/javascript/yumemi/yumemi/server/target/env.mjs');
    const authMod = await load('build/dev/javascript/yumemi/yumemi/auth.mjs');
    const authText = await load('build/dev/javascript/yumemi/yumemi/auth_text.mjs');
    const authIdp = await load('build/dev/javascript/yumemi/yumemi/gen/emit/auth_idp.mjs');
    const authSqlCore = await load('build/dev/javascript/yumemi/yumemi/gen/emit/auth_sql_core.mjs');
    const authSqlUpstream = await load('build/dev/javascript/yumemi/yumemi/gen/emit/auth_sql_upstream.mjs');
    const authSqlTokens = await load('build/dev/javascript/yumemi/yumemi/gen/emit/auth_sql_tokens.mjs');
    const modelMod = await load('build/dev/javascript/yumemi/yumemi/gen/model.mjs');
    const { toList } = await load('build/dev/javascript/prelude.mjs');
    const { Some, None } = await load('build/dev/javascript/gleam_stdlib/gleam/option.mjs');

    const IDP_HOST = 'auth.example.test';
    const BRAND_HOST = 'www.example.test';
    const BASE_SECRETS = {
      PEPPER: 'test-pepper-secret-0123456789abcdef',
      EMAIL_HMAC: 'test-email-hmac-secret-0123456789ab',
      PROOF_HMAC: 'test-proof-hmac-secret-0123456789ab',
      KEK_IDP: Buffer.alloc(32, 0x42).toString('base64'),
      IDP_KEK: Buffer.alloc(32, 0x55).toString('base64'),
    };

    function makeEnv(extra = {}) {
      return {
        AUTH_HOST: IDP_HOST,
        COOKIE_DOMAIN: 'example.test',
        WWW_HOST: BRAND_HOST,
        ...BASE_SECRETS,
        ...extra,
      };
    }

    function makeConfig(overrides = {}) {
      return {
        idpHostEnv: 'AUTH_HOST',
        isSharedHost: false,
        host: { kind: 'own', env: 'AUTH_HOST' },
        cookie: { kind: 'domain', env: 'COOKIE_DOMAIN' },
        brandFaceHostEnv: 'WWW_HOST',
        faceHostEnvs: ['WWW_HOST'],
        sessionDays: 30,
        sameEmail: 'separate',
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
          github: true,
          google: true,
        },
        shortTokens: { kek: 'IDP_KEK' },
        identityClients: [
          {
            path: '/oauth/access',
            clientIdEnv: 'ACCESS_CLIENT_ID',
            clientSecretEnv: 'ACCESS_CLIENT_SECRET',
            redirectUriEnv: 'ACCESS_REDIRECT_URI',
          },
        ],
        identityClientPaths: ['/oauth/access'],
        hasViewer: false,
        texts: {},
        ...overrides,
      };
    }

    function buildModelApp() {
      const auth = new modelMod.Auth(
        new modelMod.OwnHost('AUTH_HOST'),
        new modelMod.CookieDomain('COOKIE_DOMAIN'),
        toList([
          new modelMod.PasswordMethod(
            new modelMod.PasswordPolicy(4096, 1, 1, 5, 900, 6, 256, true),
          ),
          new modelMod.GitHubMethod(),
          new modelMod.GoogleMethod(),
        ]),
        new modelMod.Separate(),
        false,
        new None(),
        new Some(new modelMod.Mail('MAIL', 'MAIL_FROM', 200, 'Asia/Tokyo')),
        new None(),
        30,
        toList([
          new modelMod.IdentityClient(
            '/oauth/access',
            'ACCESS_CLIENT_ID',
            'ACCESS_CLIENT_SECRET',
            'ACCESS_REDIRECT_URI',
          ),
        ]),
        new modelMod.RefuseNoSubject(),
        toList([new modelMod.ShowLogin(), new modelMod.ShowName(), new modelMod.ShowEmail()]),
        new modelMod.Brand('Demo', 'public', new None()),
        authText.ja,
        new None(),
        new Some(new modelMod.ShortTokens('IDP_KEK', new None(), new None())),
      );
      const server = { ...modelMod.empty_server(), auth: new Some(auth), cron: toList([]) };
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
      for (const pair of authSqlCore.entries(modelApp).toArray()) {
        sql[pair[0]] = pair[1];
      }
      for (const pair of authSqlUpstream.entries(modelApp).toArray()) {
        sql[pair[0]] = pair[1];
      }
      for (const pair of authSqlTokens.entries(modelApp).toArray()) {
        sql[pair[0]] = pair[1];
      }
      return sql;
    }

    async function applyDdls(db, modelApp) {
      await db.query(authIdp.auth_sql_ddl());
      await db.query(authIdp.oauth_sql_ddl(modelApp.server.auth[0].clients));
      await db.query(authIdp.short_tokens_sql_ddl());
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
      const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'yumemi-0211-'));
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
        await fn(db, { port, pool });
      } finally {
        if (pool) await pool.end().catch(() => {});
        spawnSync(bin('pg_ctl'), ['-D', data, '-m', 'fast', 'stop'], { encoding: 'utf8' });
        fs.rmSync(dir, { recursive: true, force: true });
      }
    }

    function fakeDb(keyRows = [], onQuery = null) {
      return {
        connector: 'postgres',
        async query(text, params = [], key = '') {
          if (onQuery) onQuery({ text, params, key });
          if (key === 'auth_db_isolation') return [{ forbidden: false }];
          if (key === 'signing_keys_live') return keyRows;
          return [];
        },
        async transaction(ops) {
          return ops.map(() => []);
        },
      };
    }

    function hasLiveSessionCookie(response) {
      const headers =
        typeof response.headers.getSetCookie === 'function'
          ? response.headers.getSetCookie()
          : [response.headers.get('set-cookie')].filter(Boolean);
      for (const h of headers) {
        if (/^(?:__Host-auth|session)=([^;]+)/.test(h)) {
          const val = /^(?:__Host-auth|session)=([^;]+)/.exec(h)[1];
          const cleared = /max-age=0/i.test(h);
          if (val && !cleared) return true;
        }
      }
      return false;
    }

    async function encryptLegacyEmptyAad(email, target) {
      const raw = await target.secret('KEK_IDP');
      const key = await crypto.subtle.importKey(
        'raw',
        Buffer.from(raw, 'base64'),
        'AES-GCM',
        false,
        ['encrypt'],
      );
      const nonce = crypto.getRandomValues(new Uint8Array(12));
      const ct = new Uint8Array(
        await crypto.subtle.encrypt(
          { name: 'AES-GCM', iv: nonce },
          key,
          new TextEncoder().encode(email),
        ),
      );
      return { ciphertextHex: hex(ct), nonceHex: hex(nonce) };
    }

    if (section === 'spec_consistency') {
      // Y1-r3 (0.21.3): AAD="email" decrypts with or without expectedEmailHmac;
      // legacy empty-AAD decrypts only when matching expectedEmailHmac is provided.
      {
        const target = envTarget(makeEnv());
        const mail = 'legacy-spec@example.test';
        const mac = await emailHmac(target, mail);
        const standardEnc = await encryptEmail(mail, target);
        assert.equal(await decryptEmail(standardEnc.ciphertextHex, standardEnc.nonceHex, target), mail);
        assert.equal(await decryptEmail(standardEnc.ciphertextHex, standardEnc.nonceHex, target, mac), mail);
        assert.equal(await decryptEmail(standardEnc.ciphertextHex, standardEnc.nonceHex, target, '0'.repeat(64)), mail);

        const legacyEnc = await encryptLegacyEmptyAad(mail, target);
        assert.equal(await decryptEmail(legacyEnc.ciphertextHex, legacyEnc.nonceHex, target, mac), mail);
        assert.equal(await decryptEmail(legacyEnc.ciphertextHex, legacyEnc.nonceHex, target, mac.toUpperCase()), mail);
      }

      // Y1-4: resolveReturnTarget allows https://<idpHost>/auth/link on OwnHost & SharedHost,
      // while continuing to reject relative /auth/*, foreign hosts, and other IdP paths.
      const ownTarget = envTarget(makeEnv());
      const ownCfg = makeConfig({ isSharedHost: false, host: { kind: 'own', env: 'AUTH_HOST' } });
      assert.equal(
        resolveReturnTarget({ redirectUri: `https://${IDP_HOST}/auth/link` }, ownTarget, ownCfg, IDP_HOST),
        `https://${IDP_HOST}/auth/link`,
      );
      assert.equal(
        resolveReturnTarget(
          { redirectUri: `https://${IDP_HOST}/auth/link?done=linked` },
          ownTarget,
          ownCfg,
          IDP_HOST,
        ),
        `https://${IDP_HOST}/auth/link?done=linked`,
      );
      assert.equal(
        resolveReturnTarget({ redirectUri: 'https://evil.example.test/auth/link' }, ownTarget, ownCfg, IDP_HOST),
        `https://${BRAND_HOST}/`,
      );
      assert.equal(
        resolveReturnTarget({ redirectUri: `https://${IDP_HOST}/auth/sign-in` }, ownTarget, ownCfg, IDP_HOST),
        `https://${BRAND_HOST}/`,
      );
      assert.equal(
        resolveReturnTarget({ returnPath: '/auth/link' }, ownTarget, ownCfg, IDP_HOST),
        `https://${BRAND_HOST}/`,
      );

      const sharedTarget = envTarget(makeEnv({ AUTH_HOST: BRAND_HOST }));
      const sharedCfg = makeConfig({
        isSharedHost: true,
        host: { kind: 'shared', hostEnv: 'WWW_HOST' },
        faceHostEnvs: [],
      });
      assert.equal(
        resolveReturnTarget({ redirectUri: `https://${BRAND_HOST}/auth/link` }, sharedTarget, sharedCfg, BRAND_HOST),
        `https://${BRAND_HOST}/auth/link`,
      );
      assert.equal(
        resolveReturnTarget({ redirectUri: `https://${BRAND_HOST}/auth/link?done=linked` }, sharedTarget, sharedCfg, BRAND_HOST),
        `https://${BRAND_HOST}/auth/link?done=linked`,
      );
      assert.equal(
        resolveReturnTarget({ redirectUri: 'https://evil.example.test/auth/link' }, sharedTarget, sharedCfg, BRAND_HOST),
        '/',
      );
      assert.equal(
        resolveReturnTarget({ redirectUri: `https://${BRAND_HOST}/auth/sign-in` }, sharedTarget, sharedCfg, BRAND_HOST),
        '/',
      );
      assert.equal(
        resolveReturnTarget({ returnPath: '/auth/link' }, sharedTarget, sharedCfg, BRAND_HOST),
        '/',
      );

      // Y1-3: auth/access_code_consume returns verified_emails deterministically (ord, ts DESC, provider ASC).
      await withPostgres(async (db) => {
        const modelApp = buildModelApp();
        await applyDdls(db, modelApp);
        const sql = buildSqlDict(modelApp);
        const target = envTarget(makeEnv());
        const mailGoogle = await encryptEmail('g@example.test', target);
        const mailGoogleHmac = await emailHmac(target, 'g@example.test');
        const mailGithub = await encryptEmail('h@example.test', target);
        const mailGithubHmac = await emailHmac(target, 'h@example.test');

        async function runCase(partyId, firstProvider, secondProvider, firstTs, secondTs) {
          await db.query(
            'INSERT INTO auth.party (id, credential_version, created_at) VALUES ($1, 1, now())',
            [partyId],
          );
          const rows = [
            {
              provider: firstProvider,
              ts: firstTs,
              mail: firstProvider === 'google' ? mailGoogle : mailGithub,
              hmac: firstProvider === 'google' ? mailGoogleHmac : mailGithubHmac,
            },
            {
              provider: secondProvider,
              ts: secondTs,
              mail: secondProvider === 'google' ? mailGoogle : mailGithub,
              hmac: secondProvider === 'google' ? mailGoogleHmac : mailGithubHmac,
            },
          ];
          for (const r of rows) {
            await db.query(
              `INSERT INTO auth.identity (provider, provider_uid, party, email_hmac, email_ciphertext, email_nonce, email_verified, created_at, last_sign_in_at)
               VALUES ($1, $2, $3, $4, decode($5, 'hex'), decode($6, 'hex'), true, $7::timestamptz, $7::timestamptz)`,
              [r.provider, `${partyId}-${r.provider}`, partyId, r.hmac, r.mail.ciphertextHex, r.mail.nonceHex, r.ts],
            );
          }
          const codeHash = await sha256Hex(`code-${partyId}`);
          const challenge = 'a'.repeat(43);
          await db.query(
            `INSERT INTO auth.access_code (hash, client_path, party, code_challenge, created_at, expires_at)
             VALUES ($1, '/oauth/access', $2, $3, now(), now() + interval '60 seconds')`,
            [codeHash, partyId, challenge],
          );
          const res = await db.query(sql['auth/access_code_consume'], [codeHash, '/oauth/access']);
          assert.equal(res.length, 1);
          return res[0].verified_emails.map((e) => e.provider);
        }

        const googleNewer = await runCase(
          'p-google-newer',
          'github',
          'google',
          '2026-12-01T00:00:00.000Z',
          '2026-12-02T00:00:00.000Z',
        );
        assert.deepEqual(googleNewer, ['google', 'github']);

        const githubNewer = await runCase(
          'p-github-newer',
          'google',
          'github',
          '2026-12-01T00:00:00.000Z',
          '2026-12-02T00:00:00.000Z',
        );
        assert.deepEqual(githubNewer, ['github', 'google']);

        const tieGoogleFirst = await runCase(
          'p-tie-g-first',
          'google',
          'github',
          '2026-12-01T00:00:00.000Z',
          '2026-12-01T00:00:00.000Z',
        );
        assert.deepEqual(tieGoogleFirst, ['github', 'google']);

        const tieGithubFirst = await runCase(
          'p-tie-h-first',
          'github',
          'google',
          '2026-12-01T00:00:00.000Z',
          '2026-12-01T00:00:00.000Z',
        );
        assert.deepEqual(tieGithubFirst, ['github', 'google']);
      });

      return;
    }

    if (section === 'critical_detection') {
      // Y1-r3 (0.21.3): Legacy empty-AAD ciphertext must be rejected without matching 64-hex expectedEmailHmac or when tampered.
      {
        const target = envTarget(makeEnv());
        const mail = 'legacy-crit@example.test';
        const mac = await emailHmac(target, mail);
        const otherMac = await emailHmac(target, 'other@example.test');
        const legacyEnc = await encryptLegacyEmptyAad(mail, target);

        await assert.rejects(() => decryptEmail(legacyEnc.ciphertextHex, legacyEnc.nonceHex, target));
        await assert.rejects(() => decryptEmail(legacyEnc.ciphertextHex, legacyEnc.nonceHex, target, null));
        await assert.rejects(() => decryptEmail(legacyEnc.ciphertextHex, legacyEnc.nonceHex, target, 'not-a-hex-hmac'));
        await assert.rejects(() => decryptEmail(legacyEnc.ciphertextHex, legacyEnc.nonceHex, target, otherMac));

        const ctBytes = unhex(legacyEnc.ciphertextHex);
        ctBytes[0] ^= 0x01;
        await assert.rejects(() => decryptEmail(hex(ctBytes), legacyEnc.nonceHex, target, mac));

        const nonceBytes = unhex(legacyEnc.nonceHex);
        nonceBytes[0] ^= 0x01;
        await assert.rejects(() => decryptEmail(legacyEnc.ciphertextHex, hex(nonceBytes), target, mac));
      }

      // Y1-6: Workers Argon2id uses outputType: 'binary' + constant-time comparison and never calls argon2Verify.
      const { argon2id } = await import('hash-wasm');
      let binaryCalls = 0;
      let verifyCalls = 0;
      const spyArgon2id = async (opts) => {
        if (opts.outputType === 'binary') binaryCalls += 1;
        return argon2id(opts);
      };
      const forbidVerify = async () => {
        verifyCalls += 1;
        throw new Error('argon2Verify must not be called');
      };
      const policy = { memoryKib: 4096, iterations: 1, parallelism: 1, minLength: 6, maxLength: 256, requireLetterAndDigit: true };
      const target = envTarget(makeEnv());
      const wrongPepperTarget = envTarget(makeEnv({ PEPPER: 'different-pepper-secret-0123456789ab' }));

      const hasherNoVerify = createWorkersPasswordHasher({ argon2id: spyArgon2id });
      const created = await hasherNoVerify.hashPassword('CorrectHorse1', target, policy);
      const hasherWithSpy = createWorkersPasswordHasher({ argon2id: spyArgon2id, argon2Verify: forbidVerify });
      const row = { password_hash: created.passwordHash, password_scheme: created.passwordScheme };

      assert.equal(await hasherWithSpy.verifyPassword('CorrectHorse1', row, target), true);
      assert.ok(binaryCalls > 0, 'argon2id must be called with outputType: binary');
      assert.equal(verifyCalls, 0, 'argon2Verify must never be called');

      // Wrong password, wrong pepper, malformed PHC, and 1-bit tampered digest must all return false.
      assert.equal(await hasherWithSpy.verifyPassword('WrongHorse1', row, target), false);
      assert.equal(await hasherWithSpy.verifyPassword('CorrectHorse1', row, wrongPepperTarget), false);
      assert.equal(
        await hasherWithSpy.verifyPassword('CorrectHorse1', { password_hash: 'not-a-phc', password_scheme: row.password_scheme }, target),
        false,
      );
      const parts = row.password_hash.split('$');
      const digest = Buffer.from(parts[5], 'base64');
      digest[0] ^= 0x01;
      parts[5] = digest.toString('base64').replace(/=+$/, '');
      assert.equal(
        await hasherWithSpy.verifyPassword('CorrectHorse1', { password_hash: parts.join('$'), password_scheme: row.password_scheme }, target),
        false,
      );

      // Y1-2: liveKeyCache isolation across different DATABASE_URL, AUTH_HOST, and shortTokens.kek.
      clearKeyCache();
      const makeKeyRow = async (kid) => {
        const pair = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify']);
        const pub = await crypto.subtle.exportKey('jwk', pair.publicKey);
        return [{
          kid,
          state: 'current',
          public_jwk: { kty: 'EC', crv: 'P-256', x: pub.x, y: pub.y, kid, alg: 'ES256', use: 'sig' },
          sealed: 'sealed-placeholder',
          created_at: '2026-12-01T00:00:00.000Z',
          promoted_at: '2026-12-01T00:00:00.000Z',
        }, {
          kid: `${kid}-next`,
          state: 'next',
          public_jwk: { kty: 'EC', crv: 'P-256', x: pub.x, y: pub.y, kid: `${kid}-next`, alg: 'ES256', use: 'sig' },
          sealed: 'sealed-next-placeholder',
          created_at: '2026-12-01T00:00:00.000Z',
          promoted_at: null,
        }];
      };
      const rowsA = await makeKeyRow('kid-db-a');
      const rowsB = await makeKeyRow('kid-db-b');
      const rowsHostB = await makeKeyRow('kid-host-b');
      const rowsKekB = await makeKeyRow('kid-kek-b');
      const envDbA = makeEnv({ DATABASE_URL: 'postgres://u:p1@db-a.example:5432/auth' });
      const envDbB = makeEnv({ DATABASE_URL: 'postgres://u:p1@db-b.example:5432/auth' });
      const envHostB = makeEnv({ AUTH_HOST: 'other.example.test', DATABASE_URL: envDbA.DATABASE_URL });
      const cfgA = makeConfig({ shortTokens: { kek: 'IDP_KEK' } });
      const cfgKekB = makeConfig({ shortTokens: { kek: 'KEK_IDP_ALT' } });
      const sqlStub = { 'auth/signing_keys_live': 'SELECT 1' };
      const sharedGuarded = guardedDatabase(
        (rawEnv) => {
          if (rawEnv.AUTH_HOST === 'other.example.test') return fakeDb(rowsHostB);
          if (rawEnv.DATABASE_URL === envDbB.DATABASE_URL) return fakeDb(rowsB);
          return fakeDb(rowsA);
        },
        { side: 'auth', sql: authIsolationSql([]) },
      );
      const handlersDb = authHandlers({ config: cfgA, sql: sqlStub, database: sharedGuarded });
      const jwksA1 = await (await handlersDb.fetch(new Request(`https://${IDP_HOST}/.well-known/jwks.json`), envDbA)).json();
      const jwksB1 = await (await handlersDb.fetch(new Request(`https://${IDP_HOST}/.well-known/jwks.json`), envDbB)).json();
      const jwksHostB = await (await handlersDb.fetch(new Request('https://other.example.test/.well-known/jwks.json'), envHostB)).json();
      assert.deepEqual(jwksA1.keys.map((k) => k.kid), ['kid-db-a', 'kid-db-a-next']);
      assert.deepEqual(jwksB1.keys.map((k) => k.kid), ['kid-db-b', 'kid-db-b-next']);
      assert.deepEqual(jwksHostB.keys.map((k) => k.kid), ['kid-host-b', 'kid-host-b-next']);

      const jwksKekB = await livePublicJwks(
        sharedGuarded(envDbA),
        sqlStub,
        envTarget(envDbA),
        cfgKekB,
        new Date('2026-12-01T00:00:00.000Z'),
      );
      // Same DB/host but different kek binding must not reuse cfgA's cached rows; query returns rowsA here unless overridden,
      // so test explicitly with a distinct row source on the same db object identity.
      const dbKekRef = fakeDb(rowsA);
      clearKeyCache();
      const firstKek = await livePublicJwks(dbKekRef, sqlStub, envTarget(envDbA), cfgA, new Date('2026-12-01T00:00:00.000Z'));
      let kekBQueried = 0;
      const dbKekRef2 = {
        ...dbKekRef,
        async query(text, params, key) {
          if (key === 'signing_keys_live') {
            kekBQueried += 1;
            return rowsKekB;
          }
          return [];
        },
      };
      // Use identical object identity via dbCacheKey symbol so only kekName differs
      const sym = Symbol.for('yumemi.db.cacheKey');
      dbKekRef[sym] = 'same-kek-test-db';
      dbKekRef2[sym] = 'same-kek-test-db';
      const secondKek = await livePublicJwks(dbKekRef2, sqlStub, envTarget(envDbA), cfgKekB, new Date('2026-12-01T00:00:00.000Z'));
      assert.ok(firstKek.keys.length === 2 && jwksKekB.keys.length === 2);
      assert.equal(kekBQueried, 1, 'different shortTokens.kek must miss cache and query DB');
      assert.deepEqual(secondKek.keys.map((k) => k.kid), ['kid-kek-b', 'kid-kek-b-next']);

      // Y1-5: auth/browser_issue CAS rejects stale credential_version and disabled parties (no INSERT, no live Set-Cookie).
      await withPostgres(async (db) => {
        const modelApp = buildModelApp();
        await applyDdls(db, modelApp);
        const sql = buildSqlDict(modelApp);
        const env = makeEnv();
        const target = envTarget(env);
        const cfg = makeConfig();
        const fakeApp = {
          async session() {
            return 'a'.repeat(32);
          },
          async revoke() {},
        };

        await db.query(
          'INSERT INTO auth.party (id, credential_version, created_at) VALUES ($1, 2, now())',
          ['p-cas-stale'],
        );
        await assert.rejects(
          () =>
            issueBrowserAndAppSession({
              db,
              sql,
              target,
              config: cfg,
              app: fakeApp,
              party: 'p-cas-stale',
              credentialVersion: 1,
              revokePendingVersion: null,
              provider: 'password',
            }),
          (err) => err?.status === 401 && err?.code === 'invalid_credentials',
        );
        const staleRows = await db.query('SELECT hash FROM auth.browser WHERE party = $1', ['p-cas-stale']);
        assert.equal(staleRows.length, 0);

        await db.query(
          'INSERT INTO auth.party (id, credential_version, disabled_at, created_at) VALUES ($1, 1, now(), now())',
          ['p-cas-disabled'],
        );
        await assert.rejects(
          () =>
            issueBrowserAndAppSession({
              db,
              sql,
              target,
              config: cfg,
              app: fakeApp,
              party: 'p-cas-disabled',
              credentialVersion: 1,
              revokePendingVersion: null,
              provider: 'password',
            }),
          (err) => err?.status === 401 && err?.code === 'invalid_credentials',
        );
        const disabledRows = await db.query('SELECT hash FROM auth.browser WHERE party = $1', ['p-cas-disabled']);
        assert.equal(disabledRows.length, 0);

        // Concurrent password change during handleSignIn returns 401 with no live cookies and 0 browser rows.
        const { argon2id } = await import('hash-wasm');
        const pwHasher = createWorkersPasswordHasher({ argon2id });
        const hashed = await pwHasher.hashPassword('CorrectHorse1', target, cfg.methods.password);
        const email = 'cas-race@example.test';
        const mailHmac = await emailHmac(target, email);
        const encEmail = await encryptEmail(email, target);
        await db.query(
          'INSERT INTO auth.party (id, credential_version, created_at) VALUES ($1, 1, now())',
          ['p-race-pw'],
        );
        await db.query(
          `INSERT INTO auth.email (email_hmac, party, email_ciphertext, email_nonce, verified_at, updated_at)
           VALUES ($1, $2, decode($3, 'hex'), decode($4, 'hex'), now(), now())`,
          [mailHmac, 'p-race-pw', encEmail.ciphertextHex, encEmail.nonceHex],
        );
        await db.query(
          `INSERT INTO auth.password (party, password_hash, password_scheme, failed_attempts, updated_at)
           VALUES ($1, $2, $3, 0, now())`,
          ['p-race-pw', hashed.passwordHash, hashed.passwordScheme],
        );
        let pwSessionCalled = false;
        const raceAppPw = {
          async session() {
            pwSessionCalled = true;
            await db.query(
              'UPDATE auth.party SET credential_version = credential_version + 1 WHERE id = $1',
              ['p-race-pw'],
            );
            return 'b'.repeat(32);
          },
          async revoke() {},
        };
        const pwHandlers = authHandlers({
          config: cfg,
          sql,
          database: () => db,
          app: raceAppPw,
          passwordHasher: pwHasher,
        });
        const signInRes = await pwHandlers.fetch(
          new Request(`https://${IDP_HOST}/auth/sign-in`, {
            method: 'POST',
            headers: {
              'content-type': 'application/json',
              origin: `https://${IDP_HOST}`,
              'sec-fetch-site': 'same-origin',
            },
            body: JSON.stringify({ email, password: 'CorrectHorse1' }),
          }),
          env,
        );
        assert.equal(pwSessionCalled, true, 'handleSignIn must reach app.session before CAS rejection');
        assert.equal(signInRes.status, 401);
        assert.equal(hasLiveSessionCookie(signInRes), false);
        const pwBrowserRows = await db.query('SELECT hash FROM auth.browser WHERE party = $1', ['p-race-pw']);
        assert.equal(pwBrowserRows.length, 0);

        // Concurrent credential_version bump during handleUpstreamCallback returns 502 with no live cookies and 0 browser rows.
        const stateVal = 's'.repeat(32);
        const bindVal = 'c'.repeat(32);
        const stateHash = await sha256Hex(stateVal);
        const bindHash = await sha256Hex(bindVal);
        await db.query(
          'INSERT INTO auth.party (id, credential_version, created_at) VALUES ($1, 1, now())',
          ['p-race-gh'],
        );
        await db.query(
          `INSERT INTO auth.identity (provider, provider_uid, party, login, name, email_verified, created_at, last_sign_in_at)
           VALUES ('github', '900123', 'p-race-gh', 'raceuser', 'Race User', false, now(), now())`,
        );
        await db.query(
          `INSERT INTO auth.upstream_state (hash, provider, intent, verifier, nonce, return_to, cookie_hash, created_at, expires_at)
           VALUES ($1, 'github', 'signin', $2, $3, $4, $5, now(), now() + interval '5 minutes')`,
          [stateHash, 'v'.repeat(43), 'n'.repeat(32), `https://${BRAND_HOST}/`, bindHash],
        );
        const mockFetcher = async (urlInput) => {
          const u = String(urlInput);
          if (u.includes('github.com/login/oauth/access_token')) {
            return Response.json({ access_token: 'gho_test_token' });
          }
          if (u.includes('api.github.com/user/emails')) {
            return Response.json([]);
          }
          if (u.includes('api.github.com/user')) {
            return Response.json({ id: 900123, login: 'raceuser', name: 'Race User' });
          }
          throw new Error(`unexpected fetch: ${u}`);
        };
        const ghEnv = makeEnv({
          GITHUB_CLIENT_ID: 'gh-client-id',
          GITHUB_CLIENT_SECRET: 'gh-client-secret-0123456789abcdef',
        });
        const ghCfg = makeConfig();
        let ghSessionCalled = false;
        const raceAppGh = {
          async session() {
            ghSessionCalled = true;
            await db.query(
              'UPDATE auth.party SET credential_version = credential_version + 1 WHERE id = $1',
              ['p-race-gh'],
            );
            return 'd'.repeat(32);
          },
          async revoke() {},
        };
        const ghHandlers = authHandlers({
          config: ghCfg,
          sql,
          database: () => db,
          app: raceAppGh,
          fetcher: mockFetcher,
        });
        const cbRes = await ghHandlers.fetch(
          new Request(`https://${IDP_HOST}/auth/upstream/github/callback?state=${stateVal}&code=testcode`, {
            headers: { cookie: `__Host-auth_up=${bindVal}`, accept: 'application/json' },
          }),
          ghEnv,
        );
        assert.equal(ghSessionCalled, true, 'handleUpstreamCallback must reach app.session before CAS rejection');
        assert.equal(cbRes.status, 502);
        assert.equal(hasLiveSessionCookie(cbRes), false);
        const ghBrowserRows = await db.query('SELECT hash FROM auth.browser WHERE party = $1', ['p-race-gh']);
        assert.equal(ghBrowserRows.length, 0);
      });

      return;
    }

    if (section === 'functional_completeness') {
      // Y1-1: sweepAuth completes DB cleanup even when key rotation throws, logging auth_cron.key_rotation_failed.
      await withPostgres(async (db) => {
        const modelApp = buildModelApp();
        await applyDdls(db, modelApp);
        const sql = buildSqlDict(modelApp);
        const env = makeEnv({ IDP_KEK: 'broken-kek' });
        const target = envTarget(env);
        const cfg = makeConfig();

        await db.query(
          'INSERT INTO auth.party (id, credential_version, created_at) VALUES ($1, 1, now())',
          ['p-sweep-1'],
        );
        const expiredTicketHash = await sha256Hex('expired-ticket');
        const expiredBrowserHash = await sha256Hex('expired-browser');
        const liveBrowserHash = await sha256Hex('live-browser');
        await db.query(
          `INSERT INTO auth.ticket (hash, party, channel, purpose, code, credential_version, sent_at, expires_at)
           VALUES ($1, 'p-sweep-1', 'email', 'verify', '123456', 1, '2026-11-01T00:00:00Z', '2026-11-02T00:00:00Z')`,
          [expiredTicketHash],
        );
        await db.query(
          `INSERT INTO auth.browser (hash, party, provider, created_at, expires_at)
           VALUES ($1, 'p-sweep-1', 'password', '2026-11-01T00:00:00Z', '2026-11-02T00:00:00Z'),
                  ($2, 'p-sweep-1', 'password', '2026-12-01T00:00:00Z', '2027-01-01T00:00:00Z')`,
          [expiredBrowserHash, liveBrowserHash],
        );

        const logs = [];
        const origErr = console.error;
        console.error = (...args) => logs.push(args.join(' '));
        let res;
        try {
          res = await sweepAuth({
            db,
            sql,
            target,
            config: cfg,
            cron: '0 * * * *',
            at: new Date('2026-12-10T00:00:00.000Z'),
            rotateKeys: async () => {
              throw Object.assign(new Error('kek failure'), { reason: 'invalid_short_tokens_kek' });
            },
          });
        } finally {
          console.error = origErr;
        }
        assert.equal(res.skipped, false);
        assert.ok(res.executed.includes('auth/sweep_tickets'));
        assert.ok(res.executed.includes('auth/sweep_browsers'));
        const leftTickets = await db.query('SELECT hash FROM auth.ticket');
        const leftBrowsers = await db.query('SELECT hash FROM auth.browser');
        assert.equal(leftTickets.length, 0);
        assert.deepEqual(leftBrowsers.map((r) => r.hash), [liveBrowserHash]);
        assert.ok(
          logs.some((line) => {
            try {
              const obj = JSON.parse(line);
              return obj.yumemi === 'auth_cron.key_rotation_failed' && obj.reason === 'invalid_short_tokens_kek';
            } catch {
              return false;
            }
          }),
          `expected auth_cron.key_rotation_failed log, got: ${logs.join('\n')}`,
        );
      });

      // Y1-2: guardedDatabase + Hyperdrive ephemeral password rotation hits liveKeyCache (1 DB query, 0 secret reads on cache hits).
      clearKeyCache();
      let liveKeyQueries = 0;
      let secretReads = 0;
      const pair = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify']);
      const pub = await crypto.subtle.exportKey('jwk', pair.publicKey);
      const cachedRows = [
        {
          kid: 'kid-hd-1',
          state: 'current',
          public_jwk: { kty: 'EC', crv: 'P-256', x: pub.x, y: pub.y, kid: 'kid-hd-1', alg: 'ES256', use: 'sig' },
          sealed: 'sealed-1',
          created_at: '2026-12-01T00:00:00.000Z',
          promoted_at: '2026-12-01T00:00:00.000Z',
        },
        {
          kid: 'kid-hd-2',
          state: 'next',
          public_jwk: { kty: 'EC', crv: 'P-256', x: pub.x, y: pub.y, kid: 'kid-hd-2', alg: 'ES256', use: 'sig' },
          sealed: 'sealed-2',
          created_at: '2026-12-01T00:00:00.000Z',
          promoted_at: null,
        },
      ];
      const hdGuarded = guardedDatabase(
        () =>
          fakeDb(cachedRows, ({ key }) => {
            if (key === 'signing_keys_live') liveKeyQueries += 1;
          }),
        { side: 'auth', sql: authIsolationSql([]), bindingName: 'HYPERDRIVE' },
      );
      const tNow = new Date('2026-12-10T00:00:00.000Z').getTime();
      const handlersHd = authHandlers({
        config: makeConfig(),
        sql: { 'auth/signing_keys_live': 'SELECT 1' },
        database: hdGuarded,
        now: () => tNow,
      });
      const makeCountingTarget = (pw) => {
        const base = envTarget(
          makeEnv({ HYPERDRIVE: { connectionString: `postgres://appuser:${pw}@hd.example:5432/authdb` } }),
        );
        return {
          ...base,
          async secret(name) {
            secretReads += 1;
            return base.secret(name);
          },
          vars(name) {
            return base.vars(name);
          },
        };
      };
      for (const pw of ['ephemeral-1', 'ephemeral-2', 'ephemeral-3']) {
        const res = await handlersHd.fetch(
          new Request(`https://${IDP_HOST}/.well-known/jwks.json`),
          makeEnv({ HYPERDRIVE: { connectionString: `postgres://appuser:${pw}@hd.example:5432/authdb` } }),
        );
        assert.equal(res.status, 200);
        const body = await res.json();
        assert.deepEqual(body.keys.map((k) => k.kid), ['kid-hd-1', 'kid-hd-2']);
      }
      assert.equal(liveKeyQueries, 1, `expected exactly 1 signing_keys_live query, got ${liveKeyQueries}`);
      // Direct livePublicJwks cache hit must make 0 target.secret calls.
      secretReads = 0;
      const countingTarget = makeCountingTarget('ephemeral-4');
      const directHit = await livePublicJwks(
        hdGuarded({ HYPERDRIVE: { connectionString: 'postgres://appuser:ephemeral-4@hd.example:5432/authdb' } }),
        { 'auth/signing_keys_live': 'SELECT 1' },
        countingTarget,
        makeConfig(),
        new Date(tNow + 5000),
      );
      assert.deepEqual(directHit.keys.map((k) => k.kid), ['kid-hd-1', 'kid-hd-2']);
      assert.equal(liveKeyQueries, 1, 'cached livePublicJwks must not hit DB');
      assert.equal(secretReads, 0, 'cached livePublicJwks must not call target.secret');

      // Y1-r2: AuthSystem.mail() reads config.mail.fromEnv (without legacy `from` key) emitted by the generator.
      await withPostgres(async (db) => {
        const modelApp = buildModelApp();
        await applyDdls(db, modelApp);
        const sql = buildSqlDict(modelApp);
        const mailFrom = 'no-reply@example.test';
        const env = makeEnv({ MAIL_FROM: mailFrom });
        const target = envTarget(env);
        const cfg = makeConfig({
          mail: { binding: 'EMAIL', fromEnv: 'MAIL_FROM', dailyBudget: 100, zone: 'UTC' },
        });
        const mailEmail = 'notify-fromenv@example.test';
        const mailHmac = await emailHmac(target, mailEmail);
        const encEmail = await encryptEmail(mailEmail, target);
        await db.query(
          'INSERT INTO auth.party (id, credential_version, created_at) VALUES ($1, 1, now())',
          ['p-mail-fromenv'],
        );
        await db.query(
          `INSERT INTO auth.email (email_hmac, party, email_ciphertext, email_nonce, verified_at, updated_at)
           VALUES ($1, $2, decode($3, 'hex'), decode($4, 'hex'), now(), now())`,
          [mailHmac, 'p-mail-fromenv', encEmail.ciphertextHex, encEmail.nonceHex],
        );
        const sent = [];
        const authSys = createAuthSystem({
          config: cfg,
          sql,
          mailer: async (msg) => {
            sent.push(msg);
          },
          now: () => new Date('2026-12-10T00:00:00.000Z').getTime(),
        });
        const mailRes = await authSys.invokeRpc({
          target,
          db,
          method: 'mail',
          args: ['p-mail-fromenv', 'transactional', 'Hello', 'Body text'],
        });
        assert.deepEqual(mailRes, { sent: true });
        assert.equal(sent.length, 1);
        assert.equal(sent[0].from, mailFrom);
        assert.equal(sent[0].to, mailEmail);
        assert.equal(sent[0].subject, 'Hello');
      });

      // Y1-r3 (0.21.3): Legacy empty-AAD auth.email row works end-to-end on real Postgres
      // for AuthSystem.mail(), POST /auth/reset/request, AuthSystem.party_info, and AuthSystem.names.
      await withPostgres(async (db) => {
        const modelApp = buildModelApp();
        await applyDdls(db, modelApp);
        const sql = buildSqlDict(modelApp);
        const mailFrom = 'no-reply@example.test';
        const env = makeEnv({ MAIL_FROM: mailFrom });
        const target = envTarget(env);
        const cfg = makeConfig({
          mail: { binding: 'EMAIL', fromEnv: 'MAIL_FROM', dailyBudget: 100, zone: 'UTC' },
          nameOrder: ['show_login', 'show_name', 'show_email'],
        });
        const legacyEmail = 'legacy-e2e@example.test';
        const legacyHmac = await emailHmac(target, legacyEmail);
        const legacyEnc = await encryptLegacyEmptyAad(legacyEmail, target);
        const { argon2id } = await import('hash-wasm');
        const pwHasher = createWorkersPasswordHasher({ argon2id });
        const hashed = await pwHasher.hashPassword('CorrectHorse1', target, cfg.methods.password);

        await db.query(
          'INSERT INTO auth.party (id, credential_version, created_at) VALUES ($1, 1, now())',
          ['p-legacy-aad'],
        );
        await db.query(
          `INSERT INTO auth.email (email_hmac, party, email_ciphertext, email_nonce, verified_at, updated_at)
           VALUES ($1, $2, decode($3, 'hex'), decode($4, 'hex'), now(), now())`,
          [legacyHmac, 'p-legacy-aad', legacyEnc.ciphertextHex, legacyEnc.nonceHex],
        );
        await db.query(
          `INSERT INTO auth.password (party, password_hash, password_scheme, failed_attempts, updated_at)
           VALUES ($1, $2, $3, 0, now())`,
          ['p-legacy-aad', hashed.passwordHash, hashed.passwordScheme],
        );

        const sentMail = [];
        const authSys = createAuthSystem({
          config: cfg,
          sql,
          mailer: async (msg) => {
            sentMail.push(msg);
          },
          now: () => new Date('2026-12-10T00:00:00.000Z').getTime(),
        });

        const mailRes = await authSys.invokeRpc({
          target,
          db,
          method: 'mail',
          args: ['p-legacy-aad', 'transactional', 'Legacy Subject', 'Legacy Body'],
        });
        assert.deepEqual(mailRes, { sent: true });
        assert.equal(sentMail.length, 1);
        assert.equal(sentMail[0].to, legacyEmail);
        assert.equal(sentMail[0].from, mailFrom);

        const info = await authSys.invokeRpc({
          target,
          db,
          method: 'party_info',
          args: ['p-legacy-aad'],
        });
        assert.equal(info.email, legacyEmail);
        assert.equal(info.email_verified, true);
        assert.equal(info.has_password, true);

        const names = await authSys.invokeRpc({
          target,
          db,
          method: 'names',
          args: [['p-legacy-aad']],
        });
        assert.deepEqual(names, { 'p-legacy-aad': legacyEmail });

        const resetMail = [];
        const handlers = authHandlers({
          config: cfg,
          sql,
          database: () => db,
          mailer: async (msg) => {
            resetMail.push(msg);
          },
          passwordHasher: pwHasher,
          now: () => new Date('2026-12-10T00:05:00.000Z').getTime(),
        });
        const resetRes = await handlers.fetch(
          new Request(`https://${IDP_HOST}/auth/reset/request`, {
            method: 'POST',
            headers: {
              'content-type': 'application/json',
              origin: `https://${IDP_HOST}`,
              'sec-fetch-site': 'same-origin',
            },
            body: JSON.stringify({ email: legacyEmail }),
          }),
          env,
        );
        assert.equal(resetRes.status, 200);
        assert.equal(resetMail.length, 1);
        assert.equal(resetMail[0].to, legacyEmail);
      });

      return;
    }

    throw new Error(`unknown section: ${section}`);
  })().catch((err) => {
    console.error(err?.stack ?? String(err));
    process.exit(1);
  });
}

// test/yumemi_auth_f10_check.mjs
// F10 verification: spec consistency / critical detection / functional completeness
// on real Postgres 18 (ephemeral port, stopped by pg_ctl on exit, no pkill -f).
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
  const result = spawnSync(process.execPath, [path.resolve(root, 'test/yumemi_auth_f10_check.mjs'), section], {
    cwd: root,
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
    timeout: 300000,
  });
  if (result.status !== 0) {
    return `SECTION ${section} FAILED (exit ${result.status})\n${result.stdout}\n${result.stderr}\n${result.error?.message ?? ''}`.trim();
  }
  return '';
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === thisFile;
if (isMain) {
  const section = process.argv[2];
  const load = (rel) => import(pathToFileURL(path.join(root, rel)).href);

  const pgMod = await import('pg');
  const pg = pgMod.default ?? pgMod;

  const { authHandlers, SYSTEM_HOOKS } = await load('src/yumemi/auth/shell.mjs');
  const { systemUnlink, UPSTREAM_COOKIE } = await load('src/yumemi/auth/upstream.mjs');
  const { AUTH_COOKIE, SESSION_COOKIE } = await load('src/yumemi/auth/browser.mjs');
  const { emailHmac, encryptEmail, decryptEmail, hmacBytesWithSecret, hex, base64url } = await load('src/yumemi/auth/crypto.mjs');
  const { sign } = await load('build/dev/javascript/yumemi/yumemi/server/system.mjs');
  const { envTarget } = await load('build/dev/javascript/yumemi/yumemi/server/target/env.mjs');
  const authText = await load('build/dev/javascript/yumemi/yumemi/auth_text.mjs');
  const authIdp = await load('build/dev/javascript/yumemi/yumemi/gen/emit/auth_idp.mjs');
  const authSqlCore = await load('build/dev/javascript/yumemi/yumemi/gen/emit/auth_sql_core.mjs');
  const authSqlUpstream = await load('build/dev/javascript/yumemi/yumemi/gen/emit/auth_sql_upstream.mjs');
  const modelMod = await load('build/dev/javascript/yumemi/yumemi/gen/model.mjs');
  const { toList } = await load('build/dev/javascript/prelude.mjs');
  const { Some, None } = await load('build/dev/javascript/gleam_stdlib/gleam/option.mjs');

  const IDP_HOST = 'auth.example.test';
  const APP_HOST = 'app.example.test';
  const AUTH_KEY = 'auth-system-key-0123456789abcdef0123456789';
  const APP_KEY = 'app-system-key-fedcba9876543210fedcba9876';
  const TEST_UPSTREAM_KEY = 'test-upstream-signing-key-0123456789abcdef';
  const GOOGLE_CLIENT_ID = 'google-client-id-123';
  const GOOGLE_CLIENT_SECRET = 'google-client-secret-456';
  const GITHUB_CLIENT_ID = 'github-client-id-789';
  const GITHUB_CLIENT_SECRET = 'github-client-secret-012';
  const UUID_V4_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

  const BASE_SECRETS = {
    PEPPER: 'test-pepper-secret-0123456789abcdef',
    EMAIL_HMAC: 'test-email-hmac-secret-0123456789ab',
    PHONE_HMAC: 'test-phone-hmac-secret-0123456789ab',
    PROOF_HMAC: 'test-proof-hmac-secret-0123456789ab',
    KEK_IDP: Buffer.alloc(32, 0x42).toString('base64'),
    YUMEMI_AUTH_SYSTEM_KEY: AUTH_KEY,
    YUMEMI_APP_SYSTEM_KEY: APP_KEY,
    GOOGLE_CLIENT_ID,
    GOOGLE_CLIENT_SECRET,
    GITHUB_CLIENT_ID,
    GITHUB_CLIENT_SECRET,
  };

  function makeEnv(extra = {}) {
    return {
      AUTH_HOST: IDP_HOST,
      PUBLIC_HOST: APP_HOST,
      COOKIE_DOMAIN: 'example.test',
      PHONE_REQUIRED: 'on',
      ...BASE_SECRETS,
      ...extra,
    };
  }

  function makeConfig(overrides = {}) {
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
        google: true,
        github: true,
      },
      sameEmail: 'separate',
      phone: null,
      mail: null,
      human: null,
      sessionDays: 14,
      noSubject: { kind: 'refuse' },
      names: { login: true, name: true, email: true },
      nameOrder: ['show_login', 'show_name', 'show_email'],
      brand: { name: 'Demo', face: 'public', logo: null },
      brandFaceHostEnv: 'PUBLIC_HOST',
      faceHostEnvs: ['PUBLIC_HOST'],
      sessionEntries: ['public'],
      allEntryHostEnvs: ['PUBLIC_HOST'],
      mcpEntries: [],
      oauth: { enabled: false, dcr: null, cimd: null, staticClients: [] },
      identityClients: [],
      identityClientPaths: [],
      hasViewer: false,
      shortTokens: null,
      securityTxt: null,
      ui: { pageCss: '', styleSrc: "'self'", brandHeaderHtml: '' },
      texts: {
        lang: 'ja',
        sign_in_title: 'Sign in',
        link_title: 'Link accounts',
        link_google_submit: 'Link Google',
        link_github_submit: 'Link GitHub',
        unlink_google_submit: 'Unlink Google',
        unlink_github_submit: 'Unlink GitHub',
        link_fresh_required_title: 'Re-auth required',
        link_fresh_required_message: 'Sign in again.',
        link_retry_title: 'Link retry',
        link_retry_message: 'Retry linking.',
        notice_linked: 'Linked.',
        notice_unlinked: 'Unlinked.',
        back_to_app: 'Back',
        back_to_sign_in: 'Sign in',
        error_upstream_retry: 'Retry upstream.',
        error_upstream_failed: 'Upstream failed.',
        error_identity_taken: 'Identity taken.',
        error_last_credential: 'Last credential.',
        error_account_disabled: 'Disabled.',
        error_unavailable_title: 'Error',
        error_unavailable: 'Unavailable',
        error_forbidden: 'Forbidden',
      },
      ...overrides,
    };
  }

  function makeDummyAppModel() {
    const authModel = new modelMod.Auth(
      new modelMod.OwnHost('AUTH_HOST'),
      new modelMod.CookieDomain('COOKIE_DOMAIN'),
      toList([
        new modelMod.PasswordMethod(
          new modelMod.PasswordPolicy(4096, 1, 1, 5, 900, 6, 256, true),
        ),
        new modelMod.GoogleMethod(),
        new modelMod.GitHubMethod(),
      ]),
      new modelMod.Merge(),
      false,
      new None(),
      new None(),
      new None(),
      14,
      toList([]),
      new modelMod.RefuseNoSubject(),
      toList([new modelMod.ShowLogin(), new modelMod.ShowName(), new modelMod.ShowEmail()]),
      new modelMod.Brand('Demo', 'public', new None()),
      authText.ja,
      new None(),
      new None(),
    );
    const serverWithAuth = modelMod.empty_server().withFields({ auth: new Some(authModel) });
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
      serverWithAuth,
      toList([]),
      toList([]),
      toList([]),
    );
  }

  function makeSql() {
    const dummy = makeDummyAppModel();
    const out = {};
    for (const pair of [...authSqlCore.entries(dummy), ...authSqlUpstream.entries(dummy)]) {
      out[pair[0]] = pair[1];
    }
    return out;
  }

  async function withPg(fn) {
    const work = fs.mkdtempSync(path.join(os.tmpdir(), 'yumemi-f10-pg-'));
    const versions = fs
      .readdirSync('/usr/lib/postgresql')
      .map((name) => Number(name))
      .filter((n) => Number.isInteger(n))
      .sort((a, b) => a - b);
    const version = versions.includes(18) ? 18 : versions.at(-1);
    const bin = (name) => `/usr/lib/postgresql/${version}/bin/${name}`;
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

    const pool = new pg.Pool({ host: '127.0.0.1', port, user: 'postgres', database: 'postgres' });
    const db = {
      async query(text, params = []) {
        const res = await pool.query(text, params);
        return res.rows;
      },
    };
    try {
      await pool.query(authIdp.auth_sql_ddl());
      await fn({ db, pool });
    } finally {
      await pool.end().catch(() => {});
      spawnSync(bin('pg_ctl'), ['-D', data, '-m', 'fast', 'stop'], { encoding: 'utf8' });
      fs.rmSync(work, { recursive: true, force: true });
    }
  }

  function makeAppRecorder() {
    const revokes = [];
    const sessions = [];
    return {
      revokes,
      sessions,
      app: {
        async revoke(party, version) {
          revokes.push({ party, version });
        },
        async session(party, expiresAt, version) {
          const id = crypto.randomBytes(16).toString('hex');
          sessions.push({ party, expiresAt, version, id });
          return id;
        },
      },
    };
  }

  function getSetCookies(response) {
    return typeof response.headers.getSetCookie === 'function'
      ? response.headers.getSetCookie()
      : [response.headers.get('set-cookie')].filter(Boolean);
  }

  function cookieValue(setCookies, name) {
    for (const c of setCookies) {
      const m = new RegExp(`^${name}=([^;]*)`).exec(c);
      if (m) return m[1];
    }
    return null;
  }

  async function makeRsaKeyPair(kid = 'google-k1') {
    const pair = await crypto.subtle.generateKey(
      {
        name: 'RSASSA-PKCS1-v1_5',
        modulusLength: 2048,
        publicExponent: new Uint8Array([1, 0, 1]),
        hash: 'SHA-256',
      },
      true,
      ['sign', 'verify'],
    );
    const publicJwk = { ...(await crypto.subtle.exportKey('jwk', pair.publicKey)), kid, alg: 'RS256', use: 'sig' };
    return {
      kid,
      privateKey: pair.privateKey,
      publicJwk,
      async signIdToken(claims, headerOverrides = {}) {
        const enc = new TextEncoder();
        const h = base64url(enc.encode(JSON.stringify({ alg: 'RS256', typ: 'JWT', kid, ...headerOverrides })));
        const p = base64url(enc.encode(JSON.stringify(claims)));
        const sig = new Uint8Array(await crypto.subtle.sign({ name: 'RSASSA-PKCS1-v1_5' }, pair.privateKey, enc.encode(`${h}.${p}`)));
        return `${h}.${p}.${base64url(sig)}`;
      },
    };
  }

  function makeGoogleFetcher(rsa, tokenFactory, calls = []) {
    return async (urlStr, init) => {
      calls.push({ url: String(urlStr), method: init?.method ?? 'GET' });
      if (String(urlStr) === 'https://www.googleapis.com/oauth2/v3/certs') {
        return Response.json({ keys: [rsa.publicJwk] }, { status: 200 });
      }
      if (String(urlStr) === 'https://oauth2.googleapis.com/token') {
        const idToken = await tokenFactory(new URLSearchParams(init?.body ?? ''));
        return Response.json({ id_token: idToken, token_type: 'Bearer' }, { status: 200 });
      }
      throw new Error(`unexpected fetch: ${urlStr}`);
    };
  }

  function makeGitHubFetcher({ user, emailsStatus = 200, emails = [], calls = [] }) {
    return async (urlStr, init) => {
      calls.push({ url: String(urlStr), method: init?.method ?? 'GET' });
      if (String(urlStr) === 'https://github.com/login/oauth/access_token') {
        return Response.json({ access_token: 'gho_test_token' }, { status: 200 });
      }
      if (String(urlStr) === 'https://api.github.com/user') {
        return Response.json(user, { status: 200 });
      }
      if (String(urlStr) === 'https://api.github.com/user/emails') {
        return Response.json(emails, { status: emailsStatus });
      }
      throw new Error(`unexpected fetch: ${urlStr}`);
    };
  }

  async function seedPasswordParty(db, target, party, email, { verified = true, resetRequired = false, disabled = false } = {}) {
    const hmac = await emailHmac(target, email.toLowerCase());
    const enc = await encryptEmail(email.toLowerCase(), target);
    await db.query(
      `INSERT INTO auth.party (id, created_at, disabled_at) VALUES ($1, now(), $2)`,
      [party, disabled ? new Date().toISOString() : null],
    );
    await db.query(
      `INSERT INTO auth.email (party, email_hmac, email_ciphertext, email_nonce, verified_at, updated_at)
       VALUES ($1, $2, decode($3, 'hex'), decode($4, 'hex'), $5, now())`,
      [party, hmac, enc.ciphertextHex, enc.nonceHex, verified ? new Date().toISOString() : null],
    );
    await db.query(
      `INSERT INTO auth.password (party, password_hash, password_scheme, reset_required, initial_code_expires_at, updated_at)
       VALUES ($1, 'argon2id-hash', 'argon2id', $2, $3, now())`,
      [party, resetRequired, resetRequired ? new Date(Date.now() + 86400000).toISOString() : null],
    );
  }

  async function seedErasedParty(db, target, party, email) {
    const hmac = await emailHmac(target, email.toLowerCase());
    await db.query(`INSERT INTO auth.party (id, created_at) VALUES ($1, now())`, [party]);
    await db.query(
      `INSERT INTO auth.email (party, email_hmac, email_ciphertext, email_nonce, verified_at, updated_at)
       VALUES ($1, $2, NULL, NULL, NULL, now())`,
      [party, hmac],
    );
  }

  async function seedIdentityParty(db, target, party, provider, uid, email, { verified = true, disabled = false, login = null, name = null } = {}) {
    await db.query(
      `INSERT INTO auth.party (id, created_at, disabled_at) VALUES ($1, now(), $2)`,
      [party, disabled ? new Date().toISOString() : null],
    );
    let hmac = null, ct = null, nonce = null;
    if (email) {
      hmac = await emailHmac(target, email.toLowerCase());
      const enc = await encryptEmail(email.toLowerCase(), target);
      ct = enc.ciphertextHex;
      nonce = enc.nonceHex;
    }
    await db.query(
      `INSERT INTO auth.identity (provider, provider_uid, party, login, name, email_hmac, email_ciphertext, email_nonce, email_verified, created_at, last_sign_in_at)
       VALUES ($1, $2, $3, $4, $5, $6, CASE WHEN $7::text IS NULL THEN NULL ELSE decode($7,'hex') END, CASE WHEN $8::text IS NULL THEN NULL ELSE decode($8,'hex') END, $9, now(), now())`,
      [provider, uid, party, login, name, hmac, ct, nonce, verified],
    );
  }

  function makeHandler({ sql, db, app, config, fetcher, now }) {
    return authHandlers({
      config,
      sql,
      database: () => db,
      app,
      fetcher,
      ...(now ? { now } : {}),
    });
  }

  async function startFlow(handler, env, pathname, { cookies = '', json = true, redirectUri = `https://${APP_HOST}/after` } = {}) {
    const req = new Request(`https://${IDP_HOST}${pathname}`, {
      method: 'POST',
      headers: {
        origin: `https://${IDP_HOST}`,
        'sec-fetch-site': 'same-origin',
        'content-type': json ? 'application/json' : 'application/x-www-form-urlencoded',
        ...(cookies ? { cookie: cookies } : {}),
      },
      body: json ? JSON.stringify({ redirect_uri: redirectUri }) : new URLSearchParams({ redirect_uri: redirectUri }).toString(),
    });
    const res = await handler.fetch(req, env, {});
    const setCookies = getSetCookies(res);
    const upBind = cookieValue(setCookies, UPSTREAM_COOKIE);
    const location = res.headers.get('location') ?? (res.status === 200 ? (await res.clone().json()).authorize_url : null);
    const authUrl = location ? new URL(location) : null;
    return {
      res,
      setCookies,
      upBind,
      authUrl,
      state: authUrl?.searchParams.get('state') ?? '',
      nonce: authUrl?.searchParams.get('nonce') ?? '',
    };
  }

  async function callbackFlow(handler, env, provider, { state, code, upBind, authCookie = null, acceptJson = true }) {
    const cookieParts = [];
    if (upBind !== null && upBind !== undefined) cookieParts.push(`${UPSTREAM_COOKIE}=${upBind}`);
    if (authCookie) cookieParts.push(`${AUTH_COOKIE}=${authCookie}`);
    const req = new Request(
      `https://${IDP_HOST}/auth/upstream/${provider}/callback?state=${encodeURIComponent(state)}&code=${encodeURIComponent(code)}`,
      {
        method: 'GET',
        headers: {
          ...(acceptJson ? { accept: 'application/json' } : { accept: 'text/html' }),
          ...(cookieParts.length ? { cookie: cookieParts.join('; ') } : {}),
        },
      },
    );
    return handler.fetch(req, env, {});
  }

  async function callAuthSystemHttp(handler, env, method, args) {
    const pathname = `/auth/_yumemi/system/auth/${method}`;
    const body = JSON.stringify(args);
    const signed = await sign(AUTH_KEY, IDP_HOST, pathname, body, Date.now());
    const req = new Request(`https://${IDP_HOST}${pathname}`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json; charset=utf-8',
        ...signed,
      },
      body,
    });
    return handler.fetch(req, env, {});
  }

  const sql = makeSql();

  // ── 1. Spec consistency ─────────────────────────────────────────────────────
  if (section === 'spec_consistency') {
    await withPg(async ({ db }) => {
      const env = makeEnv();
      const target = envTarget(env, {});
      const { app } = makeAppRecorder();
      const rsa = await makeRsaKeyPair();
      const nowMs = Date.now();
      const nowSec = Math.floor(nowMs / 1000);

      // Start params + cookie attributes + disabled provider 404 + CSRF 403
      {
        const h = makeHandler({ sql, db, app, config: makeConfig(), fetcher: makeGoogleFetcher(rsa, async () => '') });
        const gStart = await startFlow(h, env, '/auth/upstream/google/start', { json: false });
        assert.equal(gStart.res.status, 303);
        assert.equal(gStart.authUrl.origin, 'https://accounts.google.com');
        assert.equal(gStart.authUrl.searchParams.get('code_challenge_method'), 'S256');
        assert.equal(gStart.authUrl.searchParams.get('prompt'), 'select_account');
        assert.ok(gStart.authUrl.searchParams.get('nonce'));
        assert.ok(gStart.authUrl.searchParams.get('code_challenge'));
        assert.equal(gStart.authUrl.searchParams.get('redirect_uri'), `https://${IDP_HOST}/auth/upstream/google/callback`);
        const upCookieHeader = gStart.setCookies.find((c) => c.startsWith(`${UPSTREAM_COOKIE}=`));
        assert.ok(upCookieHeader.includes('HttpOnly'));
        assert.ok(upCookieHeader.includes('Secure'));
        assert.ok(upCookieHeader.includes('SameSite=Lax'));
        assert.ok(upCookieHeader.includes('Max-Age=600'));

        const ghStart = await startFlow(h, env, '/auth/upstream/github/start', { json: false });
        assert.equal(ghStart.res.status, 303);
        assert.equal(ghStart.authUrl.origin, 'https://github.com');
        assert.equal(ghStart.authUrl.searchParams.get('scope'), null);
        assert.equal(ghStart.authUrl.searchParams.get('code_challenge_method'), 'S256');
        assert.equal(ghStart.authUrl.searchParams.get('allow_signup'), 'true');

        const unknownProv = await h.fetch(
          new Request(`https://${IDP_HOST}/auth/upstream/twitter/start`, {
            method: 'POST',
            headers: { origin: `https://${IDP_HOST}`, 'sec-fetch-site': 'same-origin' },
          }),
          env,
          {},
        );
        assert.equal(unknownProv.status, 404);

        const disabledProvHandler = makeHandler({
          sql,
          db,
          app,
          config: makeConfig({ methods: { password: null, google: false, github: true } }),
        });
        const gDisabled = await startFlow(disabledProvHandler, env, '/auth/upstream/google/start');
        assert.equal(gDisabled.res.status, 404);

        const csrfRes = await h.fetch(
          new Request(`https://${IDP_HOST}/auth/upstream/google/start`, {
            method: 'POST',
            headers: { origin: 'https://evil.example', 'sec-fetch-site': 'cross-site' },
          }),
          env,
          {},
        );
        assert.equal(csrfRes.status, 403);
      }

      // Google JWKS signature & claim verification
      {
        const badClaimsCases = [
          { iss: 'https://evil.example' },
          { aud: 'wrong-client' },
          { nonce: 'wrong-nonce' },
          { exp: nowSec - 10 },
        ];
        for (const patch of badClaimsCases) {
          let currentNonce = '';
          const h = makeHandler({
            sql,
            db,
            app,
            config: makeConfig(),
            now: () => nowMs,
            fetcher: makeGoogleFetcher(rsa, async () =>
              rsa.signIdToken({
                iss: 'https://accounts.google.com',
                aud: GOOGLE_CLIENT_ID,
                sub: 'g-bad',
                email: 'bad@example.test',
                email_verified: true,
                nonce: currentNonce,
                exp: nowSec + 600,
                ...patch,
              }),
            ),
          });
          const s = await startFlow(h, env, '/auth/upstream/google/start');
          currentNonce = s.nonce;
          const cb = await callbackFlow(h, env, 'google', { state: s.state, code: 'ok', upBind: s.upBind });
          assert.equal(cb.status, 502);
        }

        // Tampered signature with different RSA key must fail with 502
        const otherRsa = await makeRsaKeyPair('google-k1');
        let currentNonce = '';
        const hSig = makeHandler({
          sql,
          db,
          app,
          config: makeConfig(),
          now: () => nowMs,
          fetcher: makeGoogleFetcher(rsa, async () =>
            otherRsa.signIdToken({
              iss: 'https://accounts.google.com',
              aud: GOOGLE_CLIENT_ID,
              sub: 'g-tamper',
              email: 'tamper@example.test',
              email_verified: true,
              nonce: currentNonce,
              exp: nowSec + 600,
            }),
          ),
        });
        const sSig = await startFlow(hSig, env, '/auth/upstream/google/start');
        currentNonce = sSig.nonce;
        const cbSig = await callbackFlow(hSig, env, 'google', { state: sSig.state, code: 'ok', upBind: sSig.upBind });
        assert.equal(cbSig.status, 502);
      }

      // GitHub /user + /user/emails (verified primary stored lowercase encrypted vs non-200 public unverified)
      {
        const hVerified = makeHandler({
          sql,
          db,
          app,
          config: makeConfig({ sameEmail: 'merge' }),
          fetcher: makeGitHubFetcher({
            user: { id: 1001, login: 'octo-v', name: 'Octo V', email: 'Public@Example.TEST' },
            emailsStatus: 200,
            emails: [
              { email: 'alt@example.test', primary: false, verified: true },
              { email: 'Primary@Example.TEST', primary: true, verified: true },
            ],
          }),
        });
        const s1 = await startFlow(hVerified, env, '/auth/upstream/github/start');
        const cb1 = await callbackFlow(hVerified, env, 'github', { state: s1.state, code: 'ok', upBind: s1.upBind });
        assert.equal(cb1.status, 200);
        const body1 = await cb1.json();
        assert.match(body1.party, UUID_V4_RE);
        const idRows1 = await db.query(
          `SELECT email_verified, encode(email_ciphertext, 'hex') AS ct, encode(email_nonce, 'hex') AS nonce FROM auth.identity WHERE provider='github' AND provider_uid='1001'`,
        );
        assert.equal(idRows1[0].email_verified, true);
        assert.equal(await decryptEmail(idRows1[0].ct, idRows1[0].nonce, target), 'primary@example.test');

        // Non-200 /user/emails continues sign-in with public email stored as email_verified = false
        const h403 = makeHandler({
          sql,
          db,
          app,
          config: makeConfig({ sameEmail: 'merge' }),
          fetcher: makeGitHubFetcher({
            user: { id: 1002, login: 'octo-u', name: 'Octo U', email: 'Unverified@Example.TEST' },
            emailsStatus: 403,
            emails: { message: 'Forbidden' },
          }),
        });
        const s2 = await startFlow(h403, env, '/auth/upstream/github/start');
        const cb2 = await callbackFlow(h403, env, 'github', { state: s2.state, code: 'ok', upBind: s2.upBind });
        assert.equal(cb2.status, 200);
        const idRows2 = await db.query(
          `SELECT email_verified, encode(email_ciphertext, 'hex') AS ct, encode(email_nonce, 'hex') AS nonce FROM auth.identity WHERE provider='github' AND provider_uid='1002'`,
        );
        assert.equal(idRows2[0].email_verified, false);
        assert.equal(await decryptEmail(idRows2[0].ct, idRows2[0].nonce, target), 'unverified@example.test');

        // AuthSystem.party_of excludes unverified upstream email for BOTH email_verified and email_any
        const poV = await callAuthSystemHttp(h403, env, 'party_of', [{ kind: 'email_verified', email: 'unverified@example.test' }]);
        assert.equal(await poV.json(), null);
        const poA = await callAuthSystemHttp(h403, env, 'party_of', [{ kind: 'email_any', email: 'unverified@example.test' }]);
        assert.equal(await poA.json(), null);
      }

      // Legacy non-UUID party id (<provider>:<uid>) resolves via auth.identity without rewriting
      {
        await seedIdentityParty(db, target, 'github:42', 'github', '42', 'legacy@example.test', { verified: true, login: 'legacy42' });
        const hLegacy = makeHandler({
          sql,
          db,
          app,
          config: makeConfig({ sameEmail: 'merge' }),
          fetcher: makeGitHubFetcher({
            user: { id: 42, login: 'legacy42-new', name: 'Legacy', email: null },
            emailsStatus: 200,
            emails: [{ email: 'legacy-new@example.test', primary: true, verified: true }],
          }),
        });
        const s = await startFlow(hLegacy, env, '/auth/upstream/github/start');
        const cb = await callbackFlow(hLegacy, env, 'github', { state: s.state, code: 'ok', upBind: s.upBind });
        assert.equal(cb.status, 200);
        assert.equal((await cb.json()).party, 'github:42');
      }

      // same_email truth table: U-1, U-2, U-3, U-4, U-5, U-6, U-7, U-8, U-9, U-10
      const runGoogleSignIn = async (sameEmail, sub, email, emailVerified) => {
        let currentNonce = '';
        const h = makeHandler({
          sql,
          db,
          app,
          config: makeConfig({ sameEmail }),
          now: () => nowMs,
          fetcher: makeGoogleFetcher(rsa, async () =>
            rsa.signIdToken({
              iss: 'https://accounts.google.com',
              aud: GOOGLE_CLIENT_ID,
              sub,
              ...(email ? { email, email_verified: emailVerified } : {}),
              nonce: currentNonce,
              exp: nowSec + 600,
            }),
          ),
        });
        const s = await startFlow(h, env, '/auth/upstream/google/start');
        currentNonce = s.nonce;
        const cb = await callbackFlow(h, env, 'google', { state: s.state, code: 'ok', upBind: s.upBind });
        return { status: cb.status, body: await cb.json() };
      };

      // U-1: Separate + existing verified auth.email -> new UUID party
      await seedPasswordParty(db, target, 'p-u1', 'u1@example.test', { verified: true });
      const u1 = await runGoogleSignIn('separate', 'g-u1', 'u1@example.test', true);
      assert.equal(u1.status, 200);
      assert.notEqual(u1.body.party, 'p-u1');
      assert.match(u1.body.party, UUID_V4_RE);

      // U-2: Merge + unverified upstream email -> new UUID party
      await seedPasswordParty(db, target, 'p-u2', 'u2@example.test', { verified: true });
      const u2 = await runGoogleSignIn('merge', 'g-u2', 'u2@example.test', false);
      assert.equal(u2.status, 200);
      assert.notEqual(u2.body.party, 'p-u2');

      // U-3: Merge + verified upstream email + no existing -> new UUID party
      const u3 = await runGoogleSignIn('merge', 'g-u3', 'u3@example.test', true);
      assert.equal(u3.status, 200);
      assert.match(u3.body.party, UUID_V4_RE);

      // U-4: Merge + verified upstream + existing verified auth.email -> merge into p-u4
      await seedPasswordParty(db, target, 'p-u4', 'u4@example.test', { verified: true });
      const u4 = await runGoogleSignIn('merge', 'g-u4', 'u4@example.test', true);
      assert.equal(u4.status, 200);
      assert.equal(u4.body.party, 'p-u4');

      // U-5: Merge + verified upstream + existing unverified auth.email -> new UUID party
      await seedPasswordParty(db, target, 'p-u5', 'u5@example.test', { verified: false });
      const u5 = await runGoogleSignIn('merge', 'g-u5', 'u5@example.test', true);
      assert.equal(u5.status, 200);
      assert.notEqual(u5.body.party, 'p-u5');

      // U-6: Merge + verified upstream + erased auth.email -> new UUID party
      await seedErasedParty(db, target, 'p-u6', 'u6@example.test');
      const u6 = await runGoogleSignIn('merge', 'g-u6', 'u6@example.test', true);
      assert.equal(u6.status, 200);
      assert.notEqual(u6.body.party, 'p-u6');

      // U-7: Merge + verified upstream + invited (reset_required=true) -> new UUID party
      await seedPasswordParty(db, target, 'p-u7', 'u7@example.test', { verified: true, resetRequired: true });
      const u7 = await runGoogleSignIn('merge', 'g-u7', 'u7@example.test', true);
      assert.equal(u7.status, 200);
      assert.notEqual(u7.body.party, 'p-u7');

      // U-8: Merge + verified upstream + existing verified other provider identity -> merge into p-u8
      await seedIdentityParty(db, target, 'p-u8', 'github', '808', 'u8@example.test', { verified: true });
      const u8 = await runGoogleSignIn('merge', 'g-u8', 'u8@example.test', true);
      assert.equal(u8.status, 200);
      assert.equal(u8.body.party, 'p-u8');

      // U-9: Merge + verified upstream + existing unverified other provider identity -> new UUID party
      await seedIdentityParty(db, target, 'p-u9', 'github', '909', 'u9@example.test', { verified: false });
      const u9 = await runGoogleSignIn('merge', 'g-u9', 'u9@example.test', true);
      assert.equal(u9.status, 200);
      assert.notEqual(u9.body.party, 'p-u9');

      // U-10a: Merge + 2 verified candidates -> new UUID party
      await seedIdentityParty(db, target, 'p-u10a1', 'github', '1011', 'u10a@example.test', { verified: true });
      await seedPasswordParty(db, target, 'p-u10a2', 'u10a@example.test', { verified: true });
      const u10a = await runGoogleSignIn('merge', 'g-u10a', 'u10a@example.test', true);
      assert.equal(u10a.status, 200);
      assert.notEqual(u10a.body.party, 'p-u10a1');
      assert.notEqual(u10a.body.party, 'p-u10a2');

      // U-10b: Merge + 1 verified candidate already holding same provider (different uid) -> new UUID party
      await seedIdentityParty(db, target, 'p-u10b', 'google', 'g-u10b-old', 'u10b@example.test', { verified: true });
      const u10b = await runGoogleSignIn('merge', 'g-u10b-new', 'u10b@example.test', true);
      assert.equal(u10b.status, 200);
      assert.notEqual(u10b.body.party, 'p-u10b');

      // after_email: true redirects new upstream user to /auth/phone, not existing user
      let phoneNonce = '';
      const hPhone = makeHandler({
        sql,
        db,
        app,
        config: makeConfig({ phone: { requiredEnv: 'PHONE_REQUIRED', afterEmail: true } }),
        now: () => nowMs,
        fetcher: makeGoogleFetcher(rsa, async () =>
          rsa.signIdToken({
            iss: 'https://accounts.google.com',
            aud: GOOGLE_CLIENT_ID,
            sub: 'g-phone-new',
            email: 'phone-new@example.test',
            email_verified: true,
            nonce: phoneNonce,
            exp: nowSec + 600,
          }),
        ),
      });
      const sp1 = await startFlow(hPhone, env, '/auth/upstream/google/start', { json: false });
      phoneNonce = sp1.nonce;
      const cbp1 = await callbackFlow(hPhone, env, 'google', { state: sp1.state, code: 'ok', upBind: sp1.upBind, acceptJson: false });
      assert.equal(cbp1.status, 303);
      assert.ok(cbp1.headers.get('location').startsWith('/auth/phone?redirect_uri='));
      const sp2 = await startFlow(hPhone, env, '/auth/upstream/google/start', { json: false });
      phoneNonce = sp2.nonce;
      const cbp2 = await callbackFlow(hPhone, env, 'google', { state: sp2.state, code: 'ok', upBind: sp2.upBind, acceptJson: false });
      assert.equal(cbp2.status, 303);
      assert.equal(cbp2.headers.get('location'), `https://${APP_HOST}/after`);
    });
  }

  // ── 2. Critical detection ───────────────────────────────────────────────────
  if (section === 'critical_detection') {
    await withPg(async ({ db }) => {
      const env = makeEnv();
      const target = envTarget(env, {});
      const { app } = makeAppRecorder();
      const rsa = await makeRsaKeyPair();
      const nowMs = Date.now();
      const nowSec = Math.floor(nowMs / 1000);

      // (1) GitHub unverified public email cannot Merge-hijack verified account
      await seedPasswordParty(db, target, 'victim-1', 'victim@example.test', { verified: true });
      const hGh = makeHandler({
        sql,
        db,
        app,
        config: makeConfig({ sameEmail: 'merge' }),
        fetcher: makeGitHubFetcher({
          user: { id: 2001, login: 'attacker', name: 'Attacker', email: 'victim@example.test' },
          emailsStatus: 403,
        }),
      });
      const sg = await startFlow(hGh, env, '/auth/upstream/github/start');
      const cbg = await callbackFlow(hGh, env, 'github', { state: sg.state, code: 'ok', upBind: sg.upBind });
      assert.equal(cbg.status, 200);
      assert.notEqual((await cbg.json()).party, 'victim-1');
      const victimIdent = await db.query(`SELECT 1 FROM auth.identity WHERE party = 'victim-1'`);
      assert.equal(victimIdent.length, 0);

      // (2) Disabled party returns 403 account_disabled without creating new party
      await seedPasswordParty(db, target, 'dis-email', 'dis-email@example.test', { verified: true, disabled: true });
      await seedIdentityParty(db, target, 'dis-existing', 'google', 'g-dis-existing', 'dis-existing@example.test', { verified: true, disabled: true });
      await seedIdentityParty(db, target, 'dis-merge-id', 'github', '9991', 'dis-merge-id@example.test', { verified: true, disabled: true });
      const partiesBefore = Number((await db.query(`SELECT count(*) AS c FROM auth.party`))[0].c);

      for (const [sub, email] of [
        ['g-dis-new-1', 'dis-email@example.test'],
        ['g-dis-existing', 'dis-existing@example.test'],
        ['g-dis-new-2', 'dis-merge-id@example.test'],
      ]) {
        let curNonce = '';
        const hDis = makeHandler({
          sql,
          db,
          app,
          config: makeConfig({ sameEmail: 'merge' }),
          now: () => nowMs,
          fetcher: makeGoogleFetcher(rsa, async () =>
            rsa.signIdToken({
              iss: 'https://accounts.google.com',
              aud: GOOGLE_CLIENT_ID,
              sub,
              email,
              email_verified: true,
              nonce: curNonce,
              exp: nowSec + 600,
            }),
          ),
        });
        const sd = await startFlow(hDis, env, '/auth/upstream/google/start');
        curNonce = sd.nonce;
        const cbd = await callbackFlow(hDis, env, 'google', { state: sd.state, code: 'ok', upBind: sd.upBind });
        assert.equal(cbd.status, 403);
        assert.equal((await cbd.json()).code, 'account_disabled');
      }
      const partiesAfter = Number((await db.query(`SELECT count(*) AS c FROM auth.party`))[0].c);
      assert.equal(partiesAfter, partiesBefore);

      // (3) Invited party (reset_required = true) rejects Merge
      await seedPasswordParty(db, target, 'invited-1', 'invited@example.test', { verified: true, resetRequired: true });
      let invNonce = '';
      const hInv = makeHandler({
        sql,
        db,
        app,
        config: makeConfig({ sameEmail: 'merge' }),
        now: () => nowMs,
        fetcher: makeGoogleFetcher(rsa, async () =>
          rsa.signIdToken({
            iss: 'https://accounts.google.com',
            aud: GOOGLE_CLIENT_ID,
            sub: 'g-inv',
            email: 'invited@example.test',
            email_verified: true,
            nonce: invNonce,
            exp: nowSec + 600,
          }),
        ),
      });
      const si = await startFlow(hInv, env, '/auth/upstream/google/start');
      invNonce = si.nonce;
      const cbi = await callbackFlow(hInv, env, 'google', { state: si.state, code: 'ok', upBind: si.upBind });
      assert.equal(cbi.status, 200);
      assert.notEqual((await cbi.json()).party, 'invited-1');
      assert.equal((await db.query(`SELECT 1 FROM auth.identity WHERE party = 'invited-1'`)).length, 0);

      // (4a) __Host-auth_up mismatch & state replay -> 400 upstream_state_invalid
      let fetchCalls = [];
      const hState = makeHandler({
        sql,
        db,
        app,
        config: makeConfig(),
        now: () => nowMs,
        fetcher: makeGoogleFetcher(rsa, async () => rsa.signIdToken({
          iss: 'https://accounts.google.com',
          aud: GOOGLE_CLIENT_ID,
          sub: 'g-ok-once',
          email: 'once@example.test',
          email_verified: true,
          nonce: stateNonce,
          exp: nowSec + 600,
        }), fetchCalls),
      });
      const ss = await startFlow(hState, env, '/auth/upstream/google/start');
      const stateNonce = ss.nonce;
      const mismatch = await callbackFlow(hState, env, 'google', { state: ss.state, code: 'ok', upBind: 'wrong-bind-cookie' });
      assert.equal(mismatch.status, 400);
      assert.equal((await mismatch.json()).code, 'upstream_state_invalid');
      assert.equal(fetchCalls.length, 0);
      const okOnce = await callbackFlow(hState, env, 'google', { state: ss.state, code: 'ok', upBind: ss.upBind });
      assert.equal(okOnce.status, 200);
      const authTok1 = cookieValue(getSetCookies(okOnce), AUTH_COOKIE);
      const replay = await callbackFlow(hState, env, 'google', { state: ss.state, code: 'ok', upBind: ss.upBind });
      assert.equal(replay.status, 400);
      assert.equal((await replay.json()).code, 'upstream_state_invalid');

      // (4b) link > 10 minutes stale browser -> 403 link_reauth_required
      await db.query(`UPDATE auth.browser SET created_at = now() - interval '11 minutes'`);
      const staleLink = await startFlow(hState, env, '/auth/link/github/start', { cookies: `${AUTH_COOKIE}=${authTok1}` });
      assert.equal(staleLink.res.status, 403);
      assert.equal((await staleLink.res.json()).code, 'link_reauth_required');

      // Refresh browser, start link, then call callback with a DIFFERENT browser -> 400 link_session_mismatch & zero upstream calls
      await db.query(`UPDATE auth.browser SET created_at = now()`);
      const freshLinkStart = await startFlow(hState, env, '/auth/link/github/start', { cookies: `${AUTH_COOKIE}=${authTok1}` });
      assert.equal(freshLinkStart.res.status, 200);
      const linkFetchCalls = [];
      const hLinkCb = makeHandler({
        sql,
        db,
        app,
        config: makeConfig(),
        fetcher: makeGitHubFetcher({ user: { id: 3001, login: 'gh3001' }, calls: linkFetchCalls }),
      });
      const mismatchLinkCb = await callbackFlow(hLinkCb, env, 'github', {
        state: freshLinkStart.state,
        code: 'ok',
        upBind: freshLinkStart.upBind,
        authCookie: 'A'.repeat(43),
      });
      assert.equal(mismatchLinkCb.status, 400);
      assert.equal((await mismatchLinkCb.json()).code, 'link_session_mismatch');
      assert.equal(linkFetchCalls.length, 0);

      // (4c) link already owned by another party -> 409 identity_taken
      await seedIdentityParty(db, target, 'other-owner', 'github', '4001', 'other@example.test', { verified: true });
      const takenStart = await startFlow(hState, env, '/auth/link/github/start', { cookies: `${AUTH_COOKIE}=${authTok1}` });
      const hTaken = makeHandler({
        sql,
        db,
        app,
        config: makeConfig(),
        fetcher: makeGitHubFetcher({ user: { id: 4001, login: 'gh4001' }, emailsStatus: 403 }),
      });
      const takenCb = await callbackFlow(hTaken, env, 'github', {
        state: takenStart.state,
        code: 'ok',
        upBind: takenStart.upBind,
        authCookie: authTok1,
      });
      assert.equal(takenCb.status, 409);
      assert.equal((await takenCb.json()).code, 'identity_taken');

      // Already has same provider on start -> 409 identity_taken
      const selfTaken = await startFlow(hState, env, '/auth/link/google/start', { cookies: `${AUTH_COOKIE}=${authTok1}` });
      assert.equal(selfTaken.res.status, 409);
      assert.equal((await selfTaken.res.json()).code, 'identity_taken');

      // (4d) unlink last credential (including unverified password & reset_required password) -> 409 last_credential
      // AND verify F9 P1-4: systemUnlink THROWS { status: 409, code: 'last_credential' }, HTTP returns 409 (never 200)
      const party1 = (await db.query(`SELECT party FROM auth.identity WHERE provider='google' AND provider_uid='g-ok-once'`))[0].party;
      // Add unverified password: must NOT count as valid remaining method
      const uEmail = 'unv-pw@example.test';
      const uEnc = await encryptEmail(uEmail, target);
      await db.query(
        `INSERT INTO auth.email (party, email_hmac, email_ciphertext, email_nonce, verified_at, updated_at)
         VALUES ($1, $2, decode($3,'hex'), decode($4,'hex'), NULL, now())`,
        [party1, await emailHmac(target, uEmail), uEnc.ciphertextHex, uEnc.nonceHex],
      );
      await db.query(
        `INSERT INTO auth.password (party, password_hash, password_scheme, reset_required, initial_code_expires_at, updated_at)
         VALUES ($1, 'hash', 'argon2id', false, NULL, now())`,
        [party1],
      );
      const httpUnlinkRes = await hState.fetch(
        new Request(`https://${IDP_HOST}/auth/unlink/google`, {
          method: 'POST',
          headers: {
            origin: `https://${IDP_HOST}`,
            'sec-fetch-site': 'same-origin',
            accept: 'application/json',
            cookie: `${AUTH_COOKIE}=${authTok1}`,
          },
        }),
        env,
        {},
      );
      assert.equal(httpUnlinkRes.status, 409);
      assert.equal((await httpUnlinkRes.json()).code, 'last_credential');

      // Make email verified but set reset_required = true: still MUST NOT count
      await db.query(`UPDATE auth.email SET verified_at = now() WHERE party = $1`, [party1]);
      await db.query(`UPDATE auth.password SET reset_required = true, initial_code_expires_at = now() + interval '1 day' WHERE party = $1`, [party1]);
      await assert.rejects(
        () => systemUnlink(db, sql, app, party1, 'google'),
        (err) => err?.status === 409 && err?.code === 'last_credential',
      );
      const sysUnlinkHttp = await callAuthSystemHttp(hState, env, 'unlink', [party1, 'google']);
      assert.equal(sysUnlinkHttp.status, 409);
      assert.equal((await sysUnlinkHttp.json()).code, 'last_credential');

      // (5) Double-gated test upstream (t24_ / t24g_): missing flag / missing key / short key -> 404 & zero external fetch
      const testCodeGh = `t24_7_${hex(await hmacBytesWithSecret(TEST_UPSTREAM_KEY, 't24-github:7'))}`;
      const gateCases = [
        { label: 'no flag', envExtra: { YUMEMI_AUTH_TEST_UPSTREAM_KEY: TEST_UPSTREAM_KEY } },
        { label: 'no key', envExtra: { YUMEMI_AUTH_TEST_UPSTREAM: '1' } },
        { label: 'short key', envExtra: { YUMEMI_AUTH_TEST_UPSTREAM: '1', YUMEMI_AUTH_TEST_UPSTREAM_KEY: 'a'.repeat(31) } },
      ];
      for (const gc of gateCases) {
        const gCalls = [];
        const gEnv = makeEnv(gc.envExtra);
        const hGate = makeHandler({
          sql,
          db,
          app,
          config: makeConfig(),
          fetcher: async (u) => { gCalls.push(String(u)); throw new Error('must not fetch'); },
        });
        const sg = await startFlow(hGate, gEnv, '/auth/upstream/github/start');
        const cbg = await callbackFlow(hGate, gEnv, 'github', { state: sg.state, code: testCodeGh, upBind: sg.upBind });
        assert.equal(cbg.status, 404, gc.label);
        assert.equal(gCalls.length, 0, gc.label);
      }

      // Invalid HMAC & cross-provider reuse with gate enabled -> 502 & zero external fetch
      const fullTestEnv = makeEnv({ YUMEMI_AUTH_TEST_UPSTREAM: '1', YUMEMI_AUTH_TEST_UPSTREAM_KEY: TEST_UPSTREAM_KEY });
      const badCalls = [];
      const hBad = makeHandler({
        sql,
        db,
        app,
        config: makeConfig(),
        fetcher: async (u) => { badCalls.push(String(u)); throw new Error('must not fetch'); },
      });
      const sb1 = await startFlow(hBad, fullTestEnv, '/auth/upstream/github/start');
      const cbBadSig = await callbackFlow(hBad, fullTestEnv, 'github', { state: sb1.state, code: `t24_7_${'0'.repeat(64)}`, upBind: sb1.upBind });
      assert.equal(cbBadSig.status, 502);
      const sb2 = await startFlow(hBad, fullTestEnv, '/auth/upstream/google/start');
      const cbCross = await callbackFlow(hBad, fullTestEnv, 'google', { state: sb2.state, code: testCodeGh, upBind: sb2.upBind });
      assert.equal(cbCross.status, 502);
      assert.equal(badCalls.length, 0);
    });
  }

  // ── 3. Functional completeness ──────────────────────────────────────────────
  if (section === 'functional_completeness') {
    await withPg(async ({ db }) => {
      const env = makeEnv({
        YUMEMI_AUTH_TEST_UPSTREAM: '1',
        YUMEMI_AUTH_TEST_UPSTREAM_KEY: TEST_UPSTREAM_KEY,
      });
      const target = envTarget(env, {});
      const { app, revokes, sessions } = makeAppRecorder();
      let realFetchCalls = 0;
      const h = makeHandler({
        sql,
        db,
        app,
        config: makeConfig({ sameEmail: 'merge' }),
        fetcher: async () => { realFetchCalls += 1; throw new Error('real fetch should not run for t24_ / t24g_'); },
      });

      // Step 1: Google sign-in via t24g_ (real RS256 JWKS verification path)
      const gStart = await startFlow(h, env, '/auth/upstream/google/start');
      const gSig = hex(await hmacBytesWithSecret(TEST_UPSTREAM_KEY, `t24-google:12:${gStart.nonce}`));
      const gCode = `t24g_12.${gStart.nonce}.${gSig}`;
      const gCb = await callbackFlow(h, env, 'google', { state: gStart.state, code: gCode, upBind: gStart.upBind });
      assert.equal(gCb.status, 200);
      const gBody = await gCb.json();
      const party = gBody.party;
      assert.match(party, UUID_V4_RE);
      const gAuthTok = cookieValue(getSetCookies(gCb), AUTH_COOKIE);
      assert.ok(gAuthTok);

      // Step 2: GET /auth/link shows GitHub link form, hides Google unlink form (last credential)
      const linkPage1 = await h.fetch(
        new Request(`https://${IDP_HOST}/auth/link`, {
          method: 'GET',
          headers: { cookie: `${AUTH_COOKIE}=${gAuthTok}` },
        }),
        env,
        {},
      );
      assert.equal(linkPage1.status, 200);
      const html1 = await linkPage1.text();
      assert.ok(html1.includes('action="/auth/link/github/start"'));
      assert.ok(!html1.includes('action="/auth/unlink/google"'));

      // Step 3: Link GitHub via t24_ (same party, existing browser preserved)
      const ghLinkStart = await startFlow(h, env, '/auth/link/github/start', { cookies: `${AUTH_COOKIE}=${gAuthTok}` });
      assert.equal(ghLinkStart.res.status, 200);
      const ghSig = hex(await hmacBytesWithSecret(TEST_UPSTREAM_KEY, 't24-github:12'));
      const ghCode = `t24_12_${ghSig}`;
      const ghLinkCb = await callbackFlow(h, env, 'github', {
        state: ghLinkStart.state,
        code: ghCode,
        upBind: ghLinkStart.upBind,
        authCookie: gAuthTok,
      });
      assert.equal(ghLinkCb.status, 200);
      assert.equal((await ghLinkCb.json()).linked, true);
      assert.equal(realFetchCalls, 0);

      // Sign in on a second browser via GitHub so we can unlink Google while keeping GitHub signed in
      const ghStart = await startFlow(h, env, '/auth/upstream/github/start');
      const ghCb = await callbackFlow(h, env, 'github', { state: ghStart.state, code: ghCode, upBind: ghStart.upBind });
      assert.equal(ghCb.status, 200);
      assert.equal((await ghCb.json()).party, party);
      const ghAuthTok = cookieValue(getSetCookies(ghCb), AUTH_COOKIE);

      const linkPage2 = await h.fetch(
        new Request(`https://${IDP_HOST}/auth/link`, {
          method: 'GET',
          headers: { cookie: `${AUTH_COOKIE}=${ghAuthTok}` },
        }),
        env,
        {},
      );
      const html2 = await linkPage2.text();
      assert.ok(html2.includes('action="/auth/unlink/google"'));
      assert.ok(html2.includes('action="/auth/unlink/github"'));

      // Step 4: Unlink Google from GitHub browser -> signed_out: false, version bumped, app.revoke & new app.session
      const sessionsBefore = sessions.length;
      const revokesBefore = revokes.length;
      const unlinkG = await h.fetch(
        new Request(`https://${IDP_HOST}/auth/unlink/google`, {
          method: 'POST',
          headers: {
            origin: `https://${IDP_HOST}`,
            'sec-fetch-site': 'same-origin',
            accept: 'application/json',
            cookie: `${AUTH_COOKIE}=${ghAuthTok}`,
          },
        }),
        env,
        {},
      );
      assert.equal(unlinkG.status, 200);
      const unlinkGBody = await unlinkG.json();
      assert.equal(unlinkGBody.unlinked, true);
      assert.equal(unlinkGBody.signed_out, false);
      assert.ok(cookieValue(getSetCookies(unlinkG), SESSION_COOKIE));
      assert.equal(revokes.length, revokesBefore + 1);
      assert.equal(sessions.length, sessionsBefore + 1);

      // Google's browser was revoked; GitHub's browser remains active
      const browsers = await db.query(`SELECT provider, revoked_at FROM auth.browser WHERE party = $1 ORDER BY provider`, [party]);
      assert.ok(browsers.find((b) => b.provider === 'google').revoked_at !== null);
      assert.equal(browsers.find((b) => b.provider === 'github').revoked_at, null);

      // Step 5: AuthSystem.unlink(party, 'github') refuses last credential (409)
      const refuseLast = await callAuthSystemHttp(h, env, 'unlink', [party, 'github']);
      assert.equal(refuseLast.status, 409);
      assert.equal((await refuseLast.json()).code, 'last_credential');

      // Add a valid verified password so GitHub can be unlinked via AuthSystem.unlink (simulating AuthTask.Unlink)
      await seedEmailAndValidPassword(db, target, party, 'verified-final@example.test');
      const taskUnlink1 = await callAuthSystemHttp(h, env, 'unlink', [party, 'github']);
      assert.equal(taskUnlink1.status, 200);
      assert.equal((await taskUnlink1.json()).unlinked, true);

      // Idempotent replay of AuthTask.Unlink -> 200 { unlinked: false }
      const taskUnlink2 = await callAuthSystemHttp(h, env, 'unlink', [party, 'github']);
      assert.equal(taskUnlink2.status, 200);
      assert.equal((await taskUnlink2.json()).unlinked, false);

      // Re-link GitHub, sign in via GitHub, unlink GitHub from its OWN browser -> signed_out: true + cleared cookies
      const freshGhTok = await seedFreshBrowser(db, target, party, 'password');
      const ghLink3 = await startFlow(h, env, '/auth/link/github/start', { cookies: `${AUTH_COOKIE}=${freshGhTok}` });
      const ghCb3 = await callbackFlow(h, env, 'github', {
        state: ghLink3.state,
        code: ghCode,
        upBind: ghLink3.upBind,
        authCookie: freshGhTok,
      });
      assert.equal(ghCb3.status, 200);
      const ghSelfStart = await startFlow(h, env, '/auth/upstream/github/start');
      const ghSelfCb = await callbackFlow(h, env, 'github', { state: ghSelfStart.state, code: ghCode, upBind: ghSelfStart.upBind });
      const ghSelfTok = cookieValue(getSetCookies(ghSelfCb), AUTH_COOKIE);
      const selfUnlink = await h.fetch(
        new Request(`https://${IDP_HOST}/auth/unlink/github`, {
          method: 'POST',
          headers: {
            origin: `https://${IDP_HOST}`,
            'sec-fetch-site': 'same-origin',
            accept: 'application/json',
            cookie: `${AUTH_COOKIE}=${ghSelfTok}`,
          },
        }),
        env,
        {},
      );
      assert.equal(selfUnlink.status, 200);
      assert.equal((await selfUnlink.json()).signed_out, true);
      const selfSetCookies = getSetCookies(selfUnlink);
      assert.ok(selfSetCookies.some((c) => c.startsWith(`${AUTH_COOKIE}=`) && c.includes('Max-Age=0')));
      assert.ok(selfSetCookies.some((c) => c.startsWith(`${SESSION_COOKIE}=`) && c.includes('Max-Age=0')));
      assert.ok(SYSTEM_HOOKS.unlink === systemUnlink);
    });
  }

  async function seedEmailAndValidPassword(db, target, party, email) {
    const hmac = await emailHmac(target, email);
    const enc = await encryptEmail(email, target);
    await db.query(
      `INSERT INTO auth.email (party, email_hmac, email_ciphertext, email_nonce, verified_at, updated_at)
       VALUES ($1, $2, decode($3,'hex'), decode($4,'hex'), now(), now())`,
      [party, hmac, enc.ciphertextHex, enc.nonceHex],
    );
    await db.query(
      `INSERT INTO auth.password (party, password_hash, password_scheme, reset_required, initial_code_expires_at, updated_at)
       VALUES ($1, 'valid-argon2id', 'argon2id', false, NULL, now())`,
      [party],
    );
  }

  async function seedFreshBrowser(db, target, party, provider) {
    const { randomBase64url, browserHmac } = await load('src/yumemi/auth/crypto.mjs');
    const raw = randomBase64url(32);
    const hash = await browserHmac(target, raw);
    await db.query(
      `INSERT INTO auth.browser (hash, party, app_session_hash, provider, created_at, expires_at)
       VALUES ($1, $2, NULL, $3, now(), now() + interval '1 day')`,
      [hash, party, provider],
    );
    return raw;
  }
}

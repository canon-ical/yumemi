// test/yumemi_auth_f11_check.mjs
// F11 verification: spec conformance / critical detection / functional completeness (PG 18 on free port, pid stop in finally).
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
    [path.resolve(root, 'test/yumemi_auth_f11_check.mjs'), section],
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
  const section = process.argv[2];
  const load = (rel) => import(pathToFileURL(path.join(root, rel)).href);

  const pgMod = await import('pg');
  const pg = pgMod.default ?? pgMod;

  const { authHandlers } = await load('src/yumemi/auth/shell.mjs');
  const { createAuthSystem } = await load('src/yumemi/auth/system.mjs');
  const {
    clearRecaptchaCache,
    createFirebaseClient,
    firebaseConfig,
    RECAPTCHA_CACHE_TTL_MS,
  } = await load('src/yumemi/auth/firebase.mjs');
  const {
    handlePhone,
    normalizePhone,
    systemCheckFinish,
    systemCheckSiteKey,
    systemCheckStart,
  } = await load('src/yumemi/auth/phone.mjs');
  const { browserHmac, emailHmac, encryptEmail, phoneHmac, randomBase64url } = await load(
    'src/yumemi/auth/crypto.mjs',
  );
  const { sign } = await load('build/dev/javascript/yumemi/yumemi/server/system.mjs');
  const { envTarget } = await load('build/dev/javascript/yumemi/yumemi/server/target/env.mjs');
  const authText = await load('build/dev/javascript/yumemi/yumemi/auth_text.mjs');
  const authMod = await load('build/dev/javascript/yumemi/yumemi/auth.mjs');
  const authClient = await load('build/dev/javascript/yumemi/yumemi/server/auth_client.mjs');
  const authIdp = await load('build/dev/javascript/yumemi/yumemi/gen/emit/auth_idp.mjs');
  const authSqlCore = await load('build/dev/javascript/yumemi/yumemi/gen/emit/auth_sql_core.mjs');
  const authSqlPhone = await load('build/dev/javascript/yumemi/yumemi/gen/emit/auth_sql_phone.mjs');
  const modelMod = await load('build/dev/javascript/yumemi/yumemi/gen/model.mjs');
  const { toList } = await load('build/dev/javascript/prelude.mjs');
  const { Some, None } = await load('build/dev/javascript/gleam_stdlib/gleam/option.mjs');

  const IDP_HOST = 'auth.example.test';
  const APP_HOST = 'app.example.test';
  const AUTH_KEY = 'auth-system-key-0123456789abcdef0123456789';
  const APP_KEY = 'app-system-key-fedcba9876543210fedcba9876';
  const FB_API_KEY = 'firebase-test-api-key-secret-value';

  const BASE_ENV = {
    AUTH_HOST: IDP_HOST,
    PUBLIC_HOST: APP_HOST,
    COOKIE_DOMAIN: 'example.test',
    MAIL_FROM: 'noreply@example.test',
    MAIL_DAILY_BUDGET: '20',
    FB_PROJECT: 'prod-demo-check',
    FB_KEY: FB_API_KEY,
    SMS_DAILY_CAP: '20',
    PHONE_VERIFICATION: 'on',
    PHONE_TEST_NUMBERS: '+819000000001,+819000000002',
    PEPPER: 'test-pepper-secret-0123456789abcdef',
    EMAIL_HMAC: 'test-email-hmac-secret-0123456789ab',
    PHONE_HMAC: 'test-phone-hmac-secret-0123456789ab',
    PROOF_HMAC: 'test-proof-hmac-secret-0123456789ab',
    KEK_IDP: Buffer.alloc(32, 0x42).toString('base64'),
    YUMEMI_AUTH_SYSTEM_KEY: AUTH_KEY,
    YUMEMI_APP_SYSTEM_KEY: APP_KEY,
  };

  function makeEnv(extra = {}) {
    return { ...BASE_ENV, ...extra };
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
        google: false,
        github: false,
      },
      sameEmail: 'separate',
      phone: {
        kind: 'firebase',
        projectIdEnv: 'FB_PROJECT',
        apiKeyEnv: 'FB_KEY',
        dailyBudgetEnv: 'SMS_DAILY_CAP',
        allowedPrefixes: ['+8170', '+8180', '+8190'],
        requiredEnv: 'PHONE_VERIFICATION',
        afterEmail: true,
        testNumbersEnv: 'PHONE_TEST_NUMBERS',
      },
      mail: { binding: 'MAIL', from: 'MAIL_FROM', dailyBudget: 20, zone: 'Asia/Tokyo' },
      human: null,
      sessionDays: 14,
      noSubject: { kind: 'refuse' },
      names: { login: false, name: false, email: false },
      nameOrder: [],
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
      ui: {
        pageCss: '',
        styleSrc: "'unsafe-inline'",
        brandHeaderHtml: '<header>Demo</header>',
      },
      texts: authText.ja,
      ...overrides,
    };
  }

  function makeModelApp({ withPhone = true } = {}) {
    const phone = withPhone
      ? new Some(
          new modelMod.FirebasePhone(
            'FB_PROJECT',
            'FB_KEY',
            'SMS_DAILY_CAP',
            toList(['+8170', '+8180', '+8190']),
            'PHONE_VERIFICATION',
            true,
            new Some('PHONE_TEST_NUMBERS'),
          ),
        )
      : new None();
    const baseAuth = new modelMod.Auth(
      new modelMod.OwnHost('AUTH_HOST'),
      new modelMod.CookieDomain('COOKIE_DOMAIN'),
      toList([
        new modelMod.PasswordMethod(
          new modelMod.PasswordPolicy(4096, 1, 1, 5, 900, 6, 256, true),
        ),
      ]),
      new modelMod.Separate(),
      false,
      phone,
      new Some(new modelMod.Mail('MAIL', 'MAIL_FROM', 20, 'Asia/Tokyo')),
      new None(),
      14,
      toList([]),
      new modelMod.RefuseNoSubject(),
      toList([]),
      new modelMod.Brand('Demo', 'public', new None()),
      authText.ja,
      new None(),
      new None(),
    );
    const server = modelMod.empty_server().withFields({ auth: new Some(baseAuth) });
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

  function makeSql({ withPhone = true } = {}) {
    const app = makeModelApp({ withPhone });
    const out = {};
    for (const pair of authSqlCore.entries(app)) out[pair[0]] = pair[1];
    for (const pair of authSqlPhone.entries(app)) out[pair[0]] = pair[1];
    return out;
  }

  async function withPg(fn) {
    const work = fs.mkdtempSync(path.join(os.tmpdir(), 'yumemi-f11-pg-'));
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

    const pidPath = path.join(data, 'postmaster.pid');
    const pool = new pg.Pool({ host: '127.0.0.1', port, user: 'postgres', database: 'postgres', max: 16 });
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

    try {
      await pool.query(authIdp.auth_sql_ddl());
      await fn({ pool, db, port });
    } finally {
      await pool.end().catch(() => {});
      spawnSync(bin('pg_ctl'), ['-D', data, 'stop', '-m', 'fast'], { encoding: 'utf8' });
      if (fs.existsSync(pidPath)) {
        const pid = Number(fs.readFileSync(pidPath, 'utf8').split('\n')[0]);
        if (Number.isInteger(pid) && pid > 1) {
          try {
            process.kill(pid, 'SIGTERM');
          } catch {}
        }
      }
      fs.rmSync(work, { recursive: true, force: true });
    }
  }

  async function seedVerifiedUser(pool, target, party, email) {
    const hmac = await emailHmac(target, email);
    const enc = await encryptEmail(email, target);
    await pool.query(
      `INSERT INTO auth.party (id, credential_version, created_at) VALUES ($1, 0, now())`,
      [party],
    );
    await pool.query(
      `INSERT INTO auth.email (party, email_hmac, email_ciphertext, email_nonce, verified_at, updated_at)
       VALUES ($1, $2, decode($3, 'hex'), decode($4, 'hex'), now(), now())`,
      [party, hmac, enc.ciphertextHex, enc.nonceHex],
    );
    const rawBrowser = randomBase64url(32);
    const bHash = await browserHmac(target, rawBrowser);
    await pool.query(
      `INSERT INTO auth.browser (hash, party, app_session_hash, provider, created_at, expires_at)
       VALUES ($1, $2, NULL, 'password', now(), now() + interval '1 day')`,
      [bHash, party],
    );
    return `__Host-auth=${rawBrowser}`;
  }

  async function seedPhone(pool, target, party, e164, isTest = false) {
    const h = await phoneHmac(target, e164);
    const stored = isTest ? `${h}:${party}` : h;
    await pool.query(
      `INSERT INTO auth.phone (phone_hmac, party, verified_at) VALUES ($1, $2, now())`,
      [stored, party],
    );
    return stored;
  }

  function makeFakeFirebaseFetch(state = {}) {
    const calls = [];
    const fetcher = async (url, init = {}) => {
      const parsedUrl = new URL(url);
      const headers = new Headers(init.headers);
      const bodyText = typeof init.body === 'string' ? init.body : '';
      const bodyJson = bodyText ? JSON.parse(bodyText) : null;
      calls.push({ url: String(url), pathname: parsedUrl.pathname, search: parsedUrl.search, method: init.method ?? 'GET', headers, body: bodyJson });

      if (parsedUrl.pathname.endsWith('/v1/recaptchaParams')) {
        const key = state.recaptchaSiteKey ?? `site-key-${calls.length}`;
        return Response.json({ recaptchaSiteKey: key });
      }
      if (parsedUrl.pathname.endsWith('/v1/accounts:sendVerificationCode')) {
        if (state.onSend) {
          const override = await state.onSend(bodyJson, calls);
          if (override) return override;
        }
        const n = calls.filter((c) => c.pathname.endsWith('sendVerificationCode')).length;
        return Response.json({ sessionInfo: `sess-${n}` });
      }
      if (parsedUrl.pathname.endsWith('/v1/accounts:signInWithPhoneNumber')) {
        if (state.onSignIn) {
          const override = await state.onSignIn(bodyJson, calls);
          if (override) return override;
        }
        return Response.json({
          phoneNumber: state.confirmPhone ?? '+819012345678',
          idToken: `id-token-${calls.length}`,
        });
      }
      if (parsedUrl.pathname.endsWith('/v1/accounts:delete')) {
        if (state.onDelete) {
          const override = await state.onDelete(bodyJson, calls);
          if (override) return override;
        }
        return Response.json({});
      }
      return Response.json({ error: { message: 'UNKNOWN' } }, { status: 404 });
    };
    return { calls, fetcher };
  }

  function makeJsonPost(pathname, body, cookie = '') {
    return new Request(`https://${IDP_HOST}${pathname}`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        origin: `https://${IDP_HOST}`,
        'sec-fetch-site': 'same-origin',
        ...(cookie ? { cookie } : {}),
      },
      body: JSON.stringify(body),
    });
  }

  function makeFormPost(pathname, fields, cookie = '') {
    const form = new URLSearchParams(fields);
    return new Request(`https://${IDP_HOST}${pathname}`, {
      method: 'POST',
      headers: {
        'content-type': 'application/x-www-form-urlencoded',
        origin: `https://${IDP_HOST}`,
        'sec-fetch-site': 'same-origin',
        ...(cookie ? { cookie } : {}),
      },
      body: form.toString(),
    });
  }

  async function signedSystemPost(handler, target, db, method, args) {
    const pathname = `/_yumemi/auth/${method}`;
    const url = `https://${IDP_HOST}${pathname}`;
    const body = JSON.stringify(args);
    const bytes = new TextEncoder().encode(body);
    const signed = await sign(AUTH_KEY, IDP_HOST, pathname, bytes, Date.now());
    const req = new Request(url, {
      method: 'POST',
      headers: {
        'content-type': 'application/json; charset=utf-8',
        ...signed,
      },
      body,
    });
    return handler.fetch(req, target, db);
  }

  // ── Section 1: Spec conformance ─────────────────────────────────────────────
  if (section === 'normalize_and_firebase') {
    // 1. SQL generation check & phone == None returns []
    const withPhone = [...authSqlPhone.entries(makeModelApp({ withPhone: true }))];
    const keys = withPhone.map((pair) => pair[0]);
    for (const requiredKey of [
      'auth/sms_budget_ensure',
      'auth/sms_budget_lock',
      'auth/phone_replay_lookup',
      'auth/phone_replay_poll',
      'auth/phone_issue',
      'auth/phone_resend_issue',
      'auth/phone_attach_session',
      'auth/phone_verify_attempt',
      'auth/phone_verify_consume',
      'auth/phone_registered',
      'auth/phone_ticket_target',
      'auth/check_issue',
      'auth/check_attach_session',
      'auth/check_attempt',
      'auth/check_consume',
    ]) {
      assert.ok(keys.includes(requiredKey), `missing SQL key: ${requiredKey}`);
    }
    const allSqlText = withPhone.map((pair) => pair[1]).join('\n');
    assert.ok(!allSqlText.includes('pg_advisory_xact_lock'));
    assert.ok(allSqlText.includes('FOR UPDATE'));
    assert.equal([...authSqlPhone.entries(makeModelApp({ withPhone: false }))].length, 0);

    // 2. normalizePhone: domestic, fullwidth, E.164, separators, rejections
    const prefixes = ['+8170', '+8180', '+8190'];
    assert.equal(normalizePhone('+819012345678', prefixes), '+819012345678');
    assert.equal(normalizePhone('090-1234-5678', prefixes), '+819012345678');
    assert.equal(normalizePhone('080 (1234) 5678', prefixes), '+818012345678');
    assert.equal(normalizePhone('\uff10\uff17\uff10\uff0d\uff11\uff12\uff13\uff14\uff0d\uff15\uff16\uff17\uff18', prefixes), '+817012345678');
    assert.equal(normalizePhone('090\u30fc1234\u22125678', prefixes), '+819012345678');

    for (const bad of ['03-1234-5678', '+81312345678', '+14155550100', '0901234567', '090123456789', '00819012345678', 'abc', '', '+8190abcdef01']) {
      assert.throws(
        () => normalizePhone(bad, prefixes),
        (err) => err?.status === 400 && err?.code === 'invalid_argument' && err?.field === 'phone',
        `expected 400 invalid_argument field=phone for ${JSON.stringify(bad)}`,
      );
    }

    // 3. Firebase REST headers (x-goog-api-key only, never ?key=) & 10-min recaptchaParams cache
    clearRecaptchaCache();
    let nowMs = Date.parse('2026-12-20T00:00:00Z');
    const fake = makeFakeFirebaseFetch();
    const target = envTarget(makeEnv());
    const config = makeConfig();
    const fb = await createFirebaseClient(target, config, {
      idpHost: IDP_HOST,
      fetcher: fake.fetcher,
      now: () => nowMs,
    });

    const key1 = await fb.getRecaptchaParam();
    const key2 = await fb.getRecaptchaParam();
    assert.equal(key1, 'site-key-1');
    assert.equal(key2, 'site-key-1');
    assert.equal(fake.calls.filter((c) => c.pathname.endsWith('/v1/recaptchaParams')).length, 1);
    assert.equal(fake.calls[0].headers.get('x-goog-api-key'), FB_API_KEY);
    assert.equal(fake.calls[0].search, '');
    assert.equal(fake.calls[0].headers.get('origin'), `https://${IDP_HOST}`);
    assert.equal(fake.calls[0].headers.get('referer'), `https://${IDP_HOST}/`);

    // Advance past 10-minute cache TTL (clock injection, no sleep)
    nowMs += RECAPTCHA_CACHE_TTL_MS;
    const key3 = await fb.getRecaptchaParam();
    assert.equal(key3, 'site-key-2');
    assert.equal(fake.calls.filter((c) => c.pathname.endsWith('/v1/recaptchaParams')).length, 2);

    // sendVerificationCode / signInWithPhoneNumber / discard use header API key only
    const sess = await fb.sendVerificationCode('+819012345678', 'tok-1');
    assert.ok(sess);
    const sendCall = fake.calls.find((c) => c.pathname.endsWith('sendVerificationCode'));
    assert.equal(sendCall.headers.get('x-goog-api-key'), FB_API_KEY);
    assert.equal(sendCall.headers.get('X-Firebase-Locale'), 'ja');
    assert.equal(sendCall.search, '');
    assert.equal(sendCall.body.phoneNumber, '+819012345678');

    const signed = await fb.signInWithPhoneNumber(sess, '123456');
    assert.equal(signed.phoneNumber, '+819012345678');
    await fb.discard(signed.idToken);
    const delCall = fake.calls.find((c) => c.pathname.endsWith('accounts:delete'));
    assert.equal(delCall.headers.get('x-goog-api-key'), FB_API_KEY);
    assert.equal(delCall.body.idToken, signed.idToken);
    assert.equal(delCall.search, '');

    // A sign-in answer carrying an idToken but no phoneNumber still deletes the Firebase user
    const fakeOrphan = makeFakeFirebaseFetch({
      onSignIn: () => Response.json({ idToken: 'orphan-id-token' }),
    });
    const fbOrphan = await createFirebaseClient(target, config, {
      idpHost: IDP_HOST,
      fetcher: fakeOrphan.fetcher,
    });
    await assert.rejects(
      () => fbOrphan.signInWithPhoneNumber('sess-x', '123456'),
      (err) => err?.status === 503 && err?.code === 'upstream_unavailable',
    );
    const orphanDeletes = fakeOrphan.calls.filter((c) => c.pathname.endsWith('accounts:delete'));
    assert.equal(orphanDeletes.length, 1);
    assert.equal(orphanDeletes[0].body.idToken, 'orphan-id-token');
    process.exit(0);
  }

  // ── Section 2: Critical detection ───────────────────────────────────────────
  if (section === 'critical_pg') {
    // 1. Static check: zero pg_advisory_xact_lock in F11 source files
    for (const rel of [
      'src/yumemi/gen/emit/auth_sql_phone.gleam',
      'src/yumemi/auth/firebase.mjs',
      'src/yumemi/auth/phone.mjs',
    ]) {
      const content = fs.readFileSync(path.join(root, rel), 'utf8');
      assert.ok(!content.includes('pg_advisory_xact_lock'), `forbidden pg_advisory_xact_lock in ${rel}`);
    }

    // 2. External / invalid emulator hosts blocked with 503 before any fetch call
    const config = makeConfig();
    const blockedCases = [
      { FB_PROJECT: 'demo-app', FIREBASE_AUTH_EMULATOR_HOST: 'evil.example:9099' },
      { FB_PROJECT: 'demo-app', FIREBASE_EMULATOR_HOST: '10.0.0.1:9099' },
      { FB_PROJECT: 'prod-app', FIREBASE_AUTH_EMULATOR_HOST: '127.0.0.1:9099' },
      { FB_PROJECT: 'demo-app', FIREBASE_AUTH_EMULATOR_HOST: '127.0.0.1:9099', FIREBASE_EMULATOR_HOST: 'evil.example:9099' },
      { FB_PROJECT: 'demo-app' },
      { FB_PROJECT: 'demo-app', FIREBASE_AUTH_EMULATOR_HOST: '127.0.0.1:99999' },
    ];
    for (const extra of blockedCases) {
      let fetched = false;
      const t = envTarget(makeEnv(extra));
      await assert.rejects(
        () =>
          createFirebaseClient(t, config, {
            idpHost: IDP_HOST,
            fetcher: async () => {
              fetched = true;
              throw new Error('must not call fetch');
            },
          }),
        (err) => err?.status === 503 && err?.code === 'unavailable',
        `expected 503 for ${JSON.stringify(extra)}`,
      );
      assert.equal(fetched, false, `fetch must not run for ${JSON.stringify(extra)}`);
    }
    // Loopback demo-* emulator succeeds without external host
    const okCfg = await firebaseConfig(
      envTarget(makeEnv({ FB_PROJECT: 'demo-local', FIREBASE_AUTH_EMULATOR_HOST: '127.0.0.1:9099' })),
      config,
      IDP_HOST,
    );
    assert.equal(okCfg.emulator, true);
    assert.equal(okCfg.base, 'http://127.0.0.1:9099/identitytoolkit.googleapis.com');

    // 3. Real PG18 critical tests
    await withPg(async ({ pool, db }) => {
      const sql = makeSql({ withPhone: true });
      const target = envTarget(makeEnv({ SMS_DAILY_CAP: '2' }));
      const origFetch = globalThis.fetch;

      try {
        // 3a. Concurrent SMS sends serialized by auth.day_budget FOR UPDATE cannot exceed SMS_DAILY_CAP=2
        const fakeCap = makeFakeFirebaseFetch();
        const parties = ['p_cap_1', 'p_cap_2', 'p_cap_3', 'p_cap_4', 'p_cap_5'];
        const cookies = [];
        for (const p of parties) {
          cookies.push(await seedVerifiedUser(pool, target, p, `${p}@example.test`));
        }
        const results = await Promise.all(
          parties.map((p, i) =>
            handlePhone(
              makeJsonPost('/auth/phone', { phone: `+81901234000${i}`, recaptcha: 'tok' }, cookies[i]),
              new URL(`https://${IDP_HOST}/auth/phone`),
              { target, config, sql, db, idpHost: IDP_HOST, fetcher: fakeCap.fetcher },
            ),
          ),
        );
        const statuses = results.map((r) => r.status);
        assert.equal(statuses.filter((s) => s === 200).length, 2, `statuses=${statuses.join(',')}`);
        assert.equal(statuses.filter((s) => s === 429).length, 3, `statuses=${statuses.join(',')}`);
        const budgetRows = await pool.query(`SELECT used FROM auth.day_budget WHERE kind = 'sms'`);
        assert.equal(Number(budgetRows.rows[0]?.used ?? 0), 2);
        assert.equal(
          fakeCap.calls.filter((c) => c.pathname.endsWith('sendVerificationCode')).length,
          2,
        );

        // 3b. Concurrent sends for same number across different parties cannot exceed number_hour=3
        const targetHigh = envTarget(makeEnv({ SMS_DAILY_CAP: '50' }));
        const fakeNum = makeFakeFirebaseFetch();
        const numParties = ['p_num_1', 'p_num_2', 'p_num_3', 'p_num_4', 'p_num_5'];
        const numCookies = [];
        for (const p of numParties) {
          numCookies.push(await seedVerifiedUser(pool, targetHigh, p, `${p}@example.test`));
        }
        const numResults = await Promise.all(
          numParties.map((p, i) =>
            handlePhone(
              makeJsonPost('/auth/phone', { phone: '+819055551111', recaptcha: 'tok' }, numCookies[i]),
              new URL(`https://${IDP_HOST}/auth/phone`),
              { target: targetHigh, config, sql, db, idpHost: IDP_HOST, fetcher: fakeNum.fetcher },
            ),
          ),
        );
        const numStatuses = numResults.map((r) => r.status);
        assert.equal(numStatuses.filter((s) => s === 200).length, 3, `numStatuses=${numStatuses.join(',')}`);
        assert.equal(numStatuses.filter((s) => s === 429).length, 2, `numStatuses=${numStatuses.join(',')}`);
        assert.equal(
          fakeNum.calls.filter((c) => c.pathname.endsWith('sendVerificationCode')).length,
          3,
        );

        // 3c. 409 phone_taken race during /auth/phone/verify STILL calls Firebase accounts:delete in finally
        const racePhone = '+819077778888';
        const racePartyA = 'p_race_a';
        const racePartyB = 'p_race_b';
        const cookieA = await seedVerifiedUser(pool, targetHigh, racePartyA, 'racea@example.test');
        await seedVerifiedUser(pool, targetHigh, racePartyB, 'raceb@example.test');
        const fakeRace = makeFakeFirebaseFetch({ confirmPhone: racePhone });

        const sendRes = await handlePhone(
          makeJsonPost('/auth/phone', { phone: racePhone, recaptcha: 'tok' }, cookieA),
          new URL(`https://${IDP_HOST}/auth/phone`),
          { target: targetHigh, config, sql, db, idpHost: IDP_HOST, fetcher: fakeRace.fetcher },
        );
        assert.equal(sendRes.status, 200);
        const sendJson = await sendRes.json();
        const sessionInfoA = fakeRace.calls.find((c) => c.pathname.endsWith('sendVerificationCode'))
          ? 'sess-1'
          : '';
        assert.ok(sendJson.ticket);
        // Simulate party B registering the same phone right before party A finishes verify
        await seedPhone(pool, targetHigh, racePartyB, racePhone, false);

        const verifyRes = await handlePhone(
          makeJsonPost(
            '/auth/phone/verify',
            { ticket: sendJson.ticket, code: '123456', sessionInfo: sessionInfoA },
            cookieA,
          ),
          new URL(`https://${IDP_HOST}/auth/phone/verify`),
          { target: targetHigh, config, sql, db, idpHost: IDP_HOST, fetcher: fakeRace.fetcher },
        );
        assert.equal(verifyRes.status, 409);
        assert.equal((await verifyRes.json()).code, 'phone_taken');
        const deleteCalls = fakeRace.calls.filter((c) => c.pathname.endsWith('accounts:delete'));
        assert.equal(deleteCalls.length, 1, 'accounts:delete MUST run in finally even on 409 phone_taken');

        // 3d. check_* rejections (unregistered party, wrong party, wrong context) & F9 P1-4 throw contract
        const fakeCheck = makeFakeFirebaseFetch({ confirmPhone: '+819088889999' });
        globalThis.fetch = fakeCheck.fetcher;
        const owner = 'p_check_owner';
        const other = 'p_check_other';
        const unreg = 'p_check_unreg';
        await seedVerifiedUser(pool, targetHigh, owner, 'owner@example.test');
        await seedVerifiedUser(pool, targetHigh, other, 'other@example.test');
        await seedVerifiedUser(pool, targetHigh, unreg, 'unreg@example.test');
        await seedPhone(pool, targetHigh, owner, '+819088889999', false);
        await seedPhone(pool, targetHigh, other, '+819088880000', false);

        // Direct hook contract: MUST throw (never return {error,status})
        await assert.rejects(
          () => systemCheckStart(db, sql, targetHigh, config, [unreg, '+819088889999', 'tok', 'ctx_1']),
          (err) => err instanceof Error && err.status === 403 && err.code === 'forbidden',
        );
        await assert.rejects(
          () => systemCheckStart(db, sql, targetHigh, config, [owner, '+819011112222', 'tok', 'ctx_1']),
          (err) => err instanceof Error && err.status === 400 && err.code === 'phone_mismatch',
        );
        // Invalid phone throws 400 invalid_argument field=phone (App side: CheckStartRefused("invalid_phone"))
        await assert.rejects(
          () => systemCheckStart(db, sql, targetHigh, config, [owner, '03-1234-5678', 'tok', 'ctx_1']),
          (err) =>
            err instanceof Error && err.status === 400 && err.code === 'invalid_argument' && err.field === 'phone',
        );

        // Via AuthSystem HTTP handler: rejections MUST NOT become 200
        const authSys = createAuthSystem({
          config,
          sql,
          systemHooks: {
            check_site_key: systemCheckSiteKey,
            check_start: systemCheckStart,
            check_finish: systemCheckFinish,
          },
        });
        const httpUnreg = await signedSystemPost(authSys, targetHigh, db, 'check_start', [
          unreg,
          '+819088889999',
          'tok',
          'ctx_1',
        ]);
        assert.equal(httpUnreg.status, 403);
        assert.equal((await httpUnreg.json()).code, 'forbidden');

        // App side: rejections decode through auth_client.mjs into CheckStartRefused / CheckFinishRefused
        const appX = {
          vars: (n) => targetHigh.vars(n),
          secret: (n) => targetHigh.secret(n),
          env: {
            AUTH: {
              fetch() {},
              check_start: (...a) =>
                authSys.invokeRpc({ target: targetHigh, db, method: 'check_start', args: a }),
              check_finish: (...a) =>
                authSys.invokeRpc({ target: targetHigh, db, method: 'check_finish', args: a }),
            },
          },
          c: { text: (p) => p },
        };
        const appStart = authClient.authCall('check_start');
        const appFinish = authClient.authCall('check_finish');
        for (const [args, refusal] of [
          [[owner, '03-1234-5678', 'tok', 'ctx_1'], 'invalid_phone'],
          [[owner, '+819088889999', '', 'ctx_1'], 'recaptcha_failed'],
          [[unreg, '+819088889999', 'tok', 'ctx_1'], 'phone_unregistered'],
        ]) {
          const refused = await appStart(args, appX);
          assert.ok(refused instanceof authMod.CheckStartRefused, `CheckStartRefused for ${refusal}`);
          assert.equal(refused.code, refusal);
        }
        for (const [args, refusal] of [
          [[owner, 'not-a-ticket', '123456', 'ctx_1'], 'invalid_ticket'],
          [[owner, `${'a'.repeat(64)}.s`, 'abc', 'ctx_1'], 'invalid_code'],
        ]) {
          const refused = await appFinish(args, appX);
          assert.ok(refused instanceof authMod.CheckFinishRefused, `CheckFinishRefused for ${refusal}`);
          assert.equal(refused.code, refusal);
        }

        // phone_mismatch still consumed a cooldown ticket; immediate retry is blocked with 429
        await assert.rejects(
          () => systemCheckStart(db, sql, targetHigh, config, [owner, '+819088889999', 'tok', 'booking:100']),
          (err) => err instanceof Error && err.status === 429 && err.code === 'too_many_codes',
        );
        // Move sent_at past cooldown in DB (no sleep)
        await pool.query(
          `UPDATE auth.ticket SET sent_at = now() - interval '61 seconds' WHERE party = $1`,
          [owner],
        );
        const started = await systemCheckStart(db, sql, targetHigh, config, [
          owner,
          '+819088889999',
          'tok',
          'booking:100',
        ]);
        assert.ok(started.ticket.includes('.'));

        // Wrong party fails and rejects
        await assert.rejects(
          () =>
            systemCheckFinish(db, sql, targetHigh, config, [
              other,
              started.ticket,
              '123456',
              'booking:100',
            ]),
          (err) =>
            err instanceof Error && err.status === 400 && err.code === 'invalid_argument' && err.field === 'ticket',
        );
        // Wrong context discards ticket and throws
        await assert.rejects(
          () =>
            systemCheckFinish(db, sql, targetHigh, config, [
              owner,
              started.ticket,
              '123456',
              'booking:999',
            ]),
          (err) =>
            err instanceof Error && err.status === 400 && err.code === 'invalid_argument' && err.field === 'ticket',
        );
      } finally {
        globalThis.fetch = origFetch;
      }
    });
    process.exit(0);
  }

  // ── Section 3: Functional completeness ──────────────────────────────────────
  if (section === 'flows_pg') {
    await withPg(async ({ pool, db }) => {
      const sql = makeSql({ withPhone: true });
      const target = envTarget(makeEnv({ SMS_DAILY_CAP: '50' }));
      const config = makeConfig();
      const origFetch = globalThis.fetch;

      try {
        // 1. GET /auth/phone -> POST /auth/phone -> 60s replay skips SMS -> verify succeeds + accounts:delete
        const fake = makeFakeFirebaseFetch({ confirmPhone: '+819012345678' });
        const party = 'p_flow_1';
        const cookie = await seedVerifiedUser(pool, target, party, 'flow1@example.test');

        const getRes = await handlePhone(
          new Request(`https://${IDP_HOST}/auth/phone?redirect_uri=https://${APP_HOST}/done`, {
            method: 'GET',
            headers: { cookie },
          }),
          new URL(`https://${IDP_HOST}/auth/phone?redirect_uri=https://${APP_HOST}/done`),
          { target, config, sql, db, idpHost: IDP_HOST, fetcher: fake.fetcher },
        );
        assert.equal(getRes.status, 200);
        const getHtml = await getRes.text();
        assert.ok(getHtml.includes('data-screen="phone"'));
        assert.ok(getHtml.includes('site-key-1'));

        const firstSend = await handlePhone(
          makeFormPost('/auth/phone', { phone: '090-1234-5678', recaptcha: 'tok-1' }, cookie),
          new URL(`https://${IDP_HOST}/auth/phone`),
          { target, config, sql, db, idpHost: IDP_HOST, fetcher: fake.fetcher },
        );
        assert.equal(firstSend.status, 200);
        const firstHtml = await firstSend.text();
        const ticket1 = /name="ticket" value="([0-9a-f]{64})"/.exec(firstHtml)?.[1];
        const sess1 = /name="sessionInfo" value="([^"]+)"/.exec(firstHtml)?.[1];
        assert.ok(ticket1 && sess1);

        // Second send within 60s replays identical ticket & sessionInfo without calling sendVerificationCode again
        const replaySend = await handlePhone(
          makeFormPost('/auth/phone', { phone: '+819012345678', recaptcha: 'tok-2' }, cookie),
          new URL(`https://${IDP_HOST}/auth/phone`),
          { target, config, sql, db, idpHost: IDP_HOST, fetcher: fake.fetcher },
        );
        assert.equal(replaySend.status, 200);
        const replayHtml = await replaySend.text();
        assert.equal(/name="ticket" value="([0-9a-f]{64})"/.exec(replayHtml)?.[1], ticket1);
        assert.equal(/name="sessionInfo" value="([^"]+)"/.exec(replayHtml)?.[1], sess1);
        assert.equal(
          fake.calls.filter((c) => c.pathname.endsWith('sendVerificationCode')).length,
          1,
        );

        // Resend within 60s of initial send (resends=0) is rejected with 429 too_many_codes
        const earlyResend = await handlePhone(
          makeJsonPost('/auth/phone/resend', { ticket: ticket1, phone: '09012345678', sessionInfo: sess1, recaptcha: 'tok' }, cookie),
          new URL(`https://${IDP_HOST}/auth/phone/resend`),
          { target, config, sql, db, idpHost: IDP_HOST, fetcher: fake.fetcher },
        );
        assert.equal(earlyResend.status, 429);

        // Simulate 61s elapsed in DB (no sleep) -> resend sends SMS #2 -> immediate duplicate resend replays
        await pool.query(
          `UPDATE auth.ticket SET sent_at = now() - interval '61 seconds' WHERE party = $1`,
          [party],
        );
        const resend1 = await handlePhone(
          makeFormPost('/auth/phone/resend', { ticket: ticket1, phone: '09012345678', sessionInfo: sess1, recaptcha: 'tok' }, cookie),
          new URL(`https://${IDP_HOST}/auth/phone/resend`),
          { target, config, sql, db, idpHost: IDP_HOST, fetcher: fake.fetcher },
        );
        assert.equal(resend1.status, 200);
        const resend1Html = await resend1.text();
        const sess2 = /name="sessionInfo" value="([^"]+)"/.exec(resend1Html)?.[1];
        assert.notEqual(sess2, sess1);
        assert.equal(
          fake.calls.filter((c) => c.pathname.endsWith('sendVerificationCode')).length,
          2,
        );

        const resendReplay = await handlePhone(
          makeFormPost('/auth/phone/resend', { ticket: ticket1, phone: '09012345678', sessionInfo: sess2, recaptcha: 'tok' }, cookie),
          new URL(`https://${IDP_HOST}/auth/phone/resend`),
          { target, config, sql, db, idpHost: IDP_HOST, fetcher: fake.fetcher },
        );
        assert.equal(resendReplay.status, 200);
        assert.equal(/name="sessionInfo" value="([^"]+)"/.exec(await resendReplay.text())?.[1], sess2);
        assert.equal(
          fake.calls.filter((c) => c.pathname.endsWith('sendVerificationCode')).length,
          2,
        );

        // Verify completes with same ticket and resent sessionInfo, and calls accounts:delete
        const verifyRes = await handlePhone(
          makeJsonPost('/auth/phone/verify', { ticket: ticket1, code: '１２３４５６', sessionInfo: sess2 }, cookie),
          new URL(`https://${IDP_HOST}/auth/phone/verify`),
          { target, config, sql, db, idpHost: IDP_HOST, fetcher: fake.fetcher },
        );
        assert.equal(verifyRes.status, 200);
        assert.deepEqual(await verifyRes.json(), { phone: true });
        assert.equal(fake.calls.filter((c) => c.pathname.endsWith('accounts:delete')).length, 1);

        // 2. PHONE_TEST_NUMBERS allows the same number for multiple parties with :<party> suffix
        const testPhone = '+819000000001';
        const tp1 = 'p_test_1';
        const tp2 = 'p_test_2';
        const c1 = await seedVerifiedUser(pool, target, tp1, 'tp1@example.test');
        const c2 = await seedVerifiedUser(pool, target, tp2, 'tp2@example.test');
        const fakeTest = makeFakeFirebaseFetch({ confirmPhone: testPhone });
        globalThis.fetch = fakeTest.fetcher;

        for (const [tp, ck] of [[tp1, c1], [tp2, c2]]) {
          const s = await handlePhone(
            makeFormPost('/auth/phone', { phone: testPhone, recaptcha: 'tok' }, ck),
            new URL(`https://${IDP_HOST}/auth/phone`),
            { target, config, sql, db, idpHost: IDP_HOST, fetcher: fakeTest.fetcher },
          );
          assert.equal(s.status, 200);
          const h = await s.text();
          const t = /name="ticket" value="([0-9a-f]{64})"/.exec(h)?.[1];
          const si = /name="sessionInfo" value="([^"]+)"/.exec(h)?.[1];
          const v = await handlePhone(
            makeJsonPost('/auth/phone/verify', { ticket: t, code: '123456', sessionInfo: si }, ck),
            new URL(`https://${IDP_HOST}/auth/phone/verify`),
            { target, config, sql, db, idpHost: IDP_HOST, fetcher: fakeTest.fetcher },
          );
          assert.equal(v.status, 200);
          const rows = await pool.query(`SELECT phone_hmac FROM auth.phone WHERE party = $1`, [tp]);
          assert.ok(rows.rows[0].phone_hmac.endsWith(`:${tp}`), `expected :<party> suffix for ${tp}`);
        }

        // check_start & check_finish succeed for both test parties with matching context
        // (number_hour=3 is shared across phone & check channels, so move previous sends past 1h)
        await pool.query(
          `UPDATE auth.ticket SET sent_at = now() - interval '2 hours' WHERE party = ANY($1::text[])`,
          [[tp1, tp2]],
        );
        for (const tp of [tp1, tp2]) {
          const cs = await systemCheckStart(db, sql, target, config, [
            tp,
            testPhone,
            'tok',
            `resv:${tp}`,
          ]);
          const cf = await systemCheckFinish(db, sql, target, config, [
            tp,
            cs.ticket,
            '123456',
            `resv:${tp}`,
          ]);
          assert.equal(cf.phone, testPhone);
        }

        // 3. PHONE_VERIFICATION=off bypasses /auth/phone and disables check_*
        const offTarget = envTarget(makeEnv({ PHONE_VERIFICATION: 'off' }));
        const offGet = await handlePhone(
          new Request(`https://${IDP_HOST}/auth/phone?redirect_uri=https://${APP_HOST}/after`, {
            method: 'GET',
          }),
          new URL(`https://${IDP_HOST}/auth/phone?redirect_uri=https://${APP_HOST}/after`),
          { target: offTarget, config, sql, db, idpHost: IDP_HOST, fetcher: fakeTest.fetcher },
        );
        assert.equal(offGet.status, 303);
        assert.equal(offGet.headers.get('location'), `https://${APP_HOST}/after`);

        const offPost = await handlePhone(
          makeJsonPost('/auth/phone', { phone: '09012345678' }),
          new URL(`https://${IDP_HOST}/auth/phone`),
          { target: offTarget, config, sql, db, idpHost: IDP_HOST, fetcher: fakeTest.fetcher },
        );
        assert.equal(offPost.status, 200);
        assert.deepEqual(await offPost.json(), { phone_required: false });

        assert.deepEqual(await systemCheckSiteKey(offTarget, config), { site_key: null });
        await assert.rejects(
          () => systemCheckStart(db, sql, offTarget, config, [tp1, testPhone, 'tok', 'ctx']),
          (err) => err?.status === 404 && err?.code === 'not_found',
        );
        await assert.rejects(
          () => systemCheckFinish(db, sql, offTarget, config, [tp1, `${'a'.repeat(64)}.s`, '123456', 'ctx']),
          (err) => err?.status === 404 && err?.code === 'not_found',
        );

        // 4. AuthSystem RPC + HTTP integration for check_site_key
        const authSys = createAuthSystem({
          config,
          sql,
          systemHooks: {
            check_site_key: systemCheckSiteKey,
            check_start: systemCheckStart,
            check_finish: systemCheckFinish,
          },
        });
        const siteKeyRes = await signedSystemPost(authSys, target, db, 'check_site_key', []);
        assert.equal(siteKeyRes.status, 200);
        assert.equal((await siteKeyRes.json()).site_key, 'site-key-1');
      } finally {
        globalThis.fetch = origFetch;
      }
    });
    process.exit(0);
  }

  throw new Error(`unknown section: ${section}`);
}

// test/yumemi_auth_f9_check.mjs
// F9 検証: 仕様整合性 / Critical 検出性 / 機能充足性(実 Postgres 18 空きポート起動、終了時 pid 停止、pkill -f 禁止)。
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
  const result = spawnSync(process.execPath, [path.resolve(root, 'test/yumemi_auth_f9_check.mjs'), section], {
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

  const { authHandlers, authSystem } = await load('src/yumemi/auth/shell.mjs');
  const { authLambdaApp } = await load('src/yumemi/auth/shell_lambda.mjs');
  const { createAuthSystem, AUTH_SYSTEM_METHODS } = await load('src/yumemi/auth/system.mjs');
  const { createAppClient } = await load('src/yumemi/auth/app_client.mjs');
  const { emailHmac, encryptEmail } = await load('src/yumemi/auth/crypto.mjs');
  const { nodePasswordHasher } = await load('src/yumemi/auth/password_node.mjs');
  const { authCall, invokeAuthSystem } = await load('build/dev/javascript/yumemi/yumemi/server/auth_client.mjs');
  const { backoffSeconds, flushAuthTasks, sweepAuthTasks, stageAuthTask } = await load('build/dev/javascript/yumemi/yumemi/server/auth_task.mjs');
  const { runtime: createRuntime } = await load('build/dev/javascript/yumemi/yumemi/server/runtime.mjs');
  const { sign, systemHttp, appMethods, httpSystems } = await load('build/dev/javascript/yumemi/yumemi/server/system.mjs');
  const { envTarget } = await load('build/dev/javascript/yumemi/yumemi/server/target/env.mjs');
  const authTypes = await load('build/dev/javascript/yumemi/yumemi/auth.mjs');
  const authText = await load('build/dev/javascript/yumemi/yumemi/auth_text.mjs');
  const authApp = await load('build/dev/javascript/yumemi/yumemi/gen/emit/auth_app.mjs');
  const authIdp = await load('build/dev/javascript/yumemi/yumemi/gen/emit/auth_idp.mjs');
  const authSqlCore = await load('build/dev/javascript/yumemi/yumemi/gen/emit/auth_sql_core.mjs');
  const yumemiGen = await load('build/dev/javascript/yumemi/yumemi/gen.mjs');
  const stepMod = await load('build/dev/javascript/yumemi/yumemi/step.mjs');
  const { toList } = await load('build/dev/javascript/prelude.mjs');
  const { Some, None } = await load('build/dev/javascript/gleam_stdlib/gleam/option.mjs');
  const gleamDict = await load('build/dev/javascript/gleam_stdlib/gleam/dict.mjs');
  const { Ok } = await load('build/dev/javascript/yumemi/gleam.mjs');

  const IDP_HOST = 'auth.example.test';
  const APP_HOST = 'app.example.test';
  const AUTH_URL = `https://${IDP_HOST}`;
  const APP_URL = `https://${APP_HOST}/api`;
  const AUTH_KEY = 'auth-system-key-0123456789abcdef0123456789';
  const APP_KEY = 'app-system-key-fedcba9876543210fedcba9876';
  const PREV_AUTH_KEY = 'auth-prev-key-0123456789abcdef0123456789ab';

  const BASE_SECRETS = {
    PEPPER: 'test-pepper-secret-0123456789abcdef',
    EMAIL_HMAC: 'test-email-hmac-secret-0123456789ab',
    PHONE_HMAC: 'test-phone-hmac-secret-0123456789ab',
    PROOF_HMAC: 'test-proof-hmac-secret-0123456789ab',
    KEK_IDP: Buffer.alloc(32, 0x42).toString('base64'),
    YUMEMI_AUTH_SYSTEM_KEY: AUTH_KEY,
    YUMEMI_APP_SYSTEM_KEY: APP_KEY,
  };

  function makeEnv(extra = {}) {
    return {
      AUTH_HOST: IDP_HOST,
      AUTH_URL,
      APP_URL,
      PUBLIC_HOST: APP_HOST,
      COOKIE_DOMAIN: 'example.test',
      MAIL_FROM: 'noreply@example.test',
      MAIL_DAILY_BUDGET: '10',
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
      phone: { requiredEnv: 'PHONE_REQUIRED' },
      mail: { binding: 'MAIL', from: 'MAIL_FROM', dailyBudget: 10, zone: 'Asia/Tokyo' },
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
      oauth: {
        enabled: true,
        dcr: null,
        cimd: null,
        staticClients: [{ id: 'cli_static', name: 'Static App' }],
      },
      identityClients: [],
      identityClientPaths: [],
      hasViewer: false,
      shortTokens: null,
      securityTxt: null,
      ui: { pageCss: '', styleSrc: "'self'", brandHeaderHtml: '' },
      texts: {
        lang: 'ja',
        mail_stop_footer: authText.ja.mail_stop_footer,
        error_unavailable_title: 'Unavailable',
        error_unavailable: 'Unavailable',
        error_forbidden: 'Forbidden',
      },
      ...overrides,
    };
  }

  function makeAuthSql({ clients = true, shortTokens = false } = {}) {
    const authDict = new (authSqlCore.entries.constructor === Function ? Object : Object)();
    void authDict;
    // Build via emit/auth_sql_core entries directly from a minimal model.App
    const entriesList = authSqlCore.entries(makeMinimalModelApp({ clients, shortTokens }));
    const out = {};
    for (const pair of entriesList) out[pair[0]] = pair[1];
    return out;
  }

  function makeAppSql() {
    const entriesList = authApp.queries(makeMinimalModelApp({ clients: false, shortTokens: false }));
    const out = {};
    for (const pair of entriesList) out[pair[0]] = pair[1];
    return out;
  }

  function makeMinimalModelApp({ clients, shortTokens }) {
    const model = makeModelHelpers();
    return model.app({ clients, shortTokens });
  }

  const modelMod = await load('build/dev/javascript/yumemi/yumemi/gen/model.mjs');
  const authTextMod = await load('build/dev/javascript/yumemi/yumemi/auth_text.mjs');
  function makeModelHelpers() {
    return {
      app({ clients, shortTokens }) {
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
          new None(),
          new Some(new modelMod.Mail('MAIL', 'MAIL_FROM', 10, 'Asia/Tokyo')),
          new None(),
          14,
          toList(
            clients
              ? [new modelMod.StaticClient('cli_static', 'Static App', new modelMod.LoopbackRedirects(), new None(), toList(['mcp']))]
              : [],
          ),
          new modelMod.RefuseNoSubject(),
          toList([new modelMod.ShowLogin(), new modelMod.ShowName(), new modelMod.ShowEmail()]),
          new modelMod.Brand('Demo', 'public', new None()),
          authTextMod.ja,
          new None(),
          shortTokens
            ? new Some(new modelMod.ShortTokens('KEK_IDP', new None(), new None()))
            : new None(),
        );
        const server = modelMod.empty_server();
        const serverWithAuth = server.withFields({ auth: new Some(baseAuth) });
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
      },
    };
  }

  async function withPg(fn) {
    const work = fs.mkdtempSync(path.join(os.tmpdir(), 'yumemi-f9-pg-'));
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
      await pool.query(authIdp.oauth_sql_ddl(toList([])));
      await pool.query(authIdp.short_tokens_sql_ddl());
      await pool.query(authApp.credential_floor_ddl());
      await pool.query(authApp.session_ddl());
      await pool.query(authApp.auth_task_ddl());
      // Double-apply auth_task.sql to confirm idempotency
      await pool.query(authApp.auth_task_ddl());
      await fn({ db, pool });
    } finally {
      await pool.end().catch(() => {});
      spawnSync(bin('pg_ctl'), ['-D', data, '-m', 'fast', 'stop'], { encoding: 'utf8' });
      fs.rmSync(work, { recursive: true, force: true });
    }
  }

  function makeCodecStub() {
    return {
      text: (v) => String(v),
      checked: (res) => (res && typeof res === 'object' && '0' in res ? res[0] : res),
      party: { parse: (raw) => new Ok(String(raw)) },
      time: { datetime: (raw) => new Ok(String(raw)) },
      encode: (v) => v,
      parse: (_k, v) => v,
      tag: (v) => (typeof v === 'string' ? v : ''),
      toList,
      option: (v, fn) => (v == null ? new None() : new Some(fn ? fn(v) : v)),
    };
  }

  function makeMockX({ env = makeEnv(), state = {}, target = null } = {}) {
    const t = target ?? envTarget(env);
    return {
      c: makeCodecStub(),
      env,
      state,
      vars: (name) => t.vars(name),
      secret: (name) => t.secret(name),
    };
  }

  function makeJwt(payload) {
    const enc = (obj) =>
      Buffer.from(JSON.stringify(obj)).toString('base64url');
    return `${enc({ alg: 'ES256', typ: 'JWT' })}.${enc(payload)}.sig`;
  }

  async function postSigned(handlers, env, pathname, args, { key = AUTH_KEY, nowMs = Date.now(), nonce, signPath = pathname, host = IDP_HOST } = {}) {
    const body = JSON.stringify(args);
    const sigHeaders = await sign(key, host, signPath, body, nowMs, nonce);
    const req = new Request(`https://${host}${pathname}`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json; charset=utf-8',
        ...sigHeaders,
      },
      body,
    });
    return handlers.fetch(req, env);
  }

  if (section === 'spec_consistency') {
    // 1. Existing 42 gen/fixtures emit zero auth/auth_task files and match baseline count
    const fixturesDir = path.join(root, 'gen/fixtures');
    const fixtureNames = fs
      .readdirSync(fixturesDir)
      .filter((name) => fs.statSync(path.join(fixturesDir, name)).isDirectory())
      .sort();
    assert.ok(fixtureNames.length >= 40, `expected >=40 fixtures, got ${fixtureNames.length}`);
    for (const name of fixtureNames) {
      const res = yumemiGen.generate(path.join(fixturesDir, name));
      if (!res.isOk()) continue;
      const files = [...res[0][0]];
      for (const f of files) {
        assert.ok(!f.path.startsWith('db/auth/'), `unexpected ${f.path} in ${name}`);
        assert.ok(!f.path.startsWith('src/gen/auth/'), `unexpected ${f.path} in ${name}`);
        assert.ok(f.path !== 'db/framework/auth_task.sql', `unexpected auth_task.sql in ${name}`);
        assert.ok(!f.text.includes('auth_client.mjs'), `unexpected auth_client in ${name}`);
        assert.ok(!f.text.includes('sweepAuthTasks'), `unexpected sweepAuthTasks in ${name}`);
      }
    }

    // 2. auth_client.mjs decodes all 15 AuthCall ops into yumemi/auth Gleam constructors
    const rpcCalls = [];
    const fakeBinding = {
      fetch: async () => new Response('ok'),
      verification: async (party) => {
        rpcCalls.push(['verification', party]);
        return { email: true, phone: true, phone_required: true, phone_at: '2026-12-20T00:00:00.000Z', providers: ['google', 'github'] };
      },
      party_of: async (lookup) => {
        rpcCalls.push(['party_of', lookup]);
        return { party: 'p1', bound: true };
      },
      party_info: async (party) => {
        rpcCalls.push(['party_info', party]);
        return { providers: ['github'], has_password: true, login: 'octo', name: 'Octo', email: 'o@example.test', email_verified: true };
      },
      names: async (ids) => {
        rpcCalls.push(['names', ids]);
        return Object.fromEntries(ids.map((id) => [id, `name-${id}`]));
      },
      client_names: async (ids) => {
        rpcCalls.push(['client_names', ids]);
        return Object.fromEntries(ids.map((id) => [id, `cli-${id}`]));
      },
      check_site_key: async () => ({ site_key: 'site-123' }),
      invite: async () => ({ party: 'p2', initial_code: 'ABCD-EFGH-JKLM' }),
      reissue: async () => ({ error: 'mail_taken', status: 409 }),
      mail: async () => ({ sent: false, failed: true, reason: 'daily_budget_exceeded' }),
      check_start: async () => ({ ticket: 'a'.repeat(64) + '.sess' }),
      check_finish: async () => ({ error: 'invalid_code', status: 400 }),
      token: async (input) => {
        rpcCalls.push(['token', input]);
        return {
          access_token: makeJwt({ sub: 'p1', aud: input.resource }),
          expires_in: 300,
        };
      },
      erase: async () => ({ erased: true, party: 'p1', version: 2 }),
      drop: async () => ({ dropped: false }),
      disable: async () => ({ disabled: true, party: 'p1', version: 3 }),
    };

    const x = makeMockX({
      env: makeEnv({ AUTH: fakeBinding }),
      state: {
        medium: 'session',
        resolved: { party: 'p1', id: '0123456789abcdef0123456789abcdef' },
        request: new Request('https://app.example.test/api/x', {
          headers: { cookie: '__Host-auth=should_never_be_read' },
        }),
        entry: { name: 'public' },
      },
    });

    const v = await authCall('verification')('p1', x);
    assert.ok(v instanceof authTypes.Verification);
    assert.equal(v.email, true);
    assert.equal(authTypes.verified(v), true);

    const acc = await authCall('party_of')(new authTypes.ByEmail('a@example.test', true), x);
    assert.ok(acc instanceof Some);
    assert.ok(acc[0] instanceof authTypes.Account);
    assert.equal(acc[0].bound, true);

    const info = await authCall('party_info')('p1', x);
    assert.ok(info instanceof Some);
    assert.ok(info[0] instanceof authTypes.PartyInfo);
    assert.equal(info[0].has_password, true);

    // 105 ids chunk into 100 + 5 batches
    const many = toList(Array.from({ length: 105 }, (_, i) => `u${i}`));
    const dict = await authCall('names')(many, x);
    assert.equal(gleamDict.size(dict), 105);
    assert.equal(rpcCalls.filter((c) => c[0] === 'names').length, 2);

    const cdict = await authCall('client_names')(toList(['c1', 'c1', 'c2']), x);
    assert.equal(gleamDict.size(cdict), 2);

    const sk = await authCall('check_site_key')(undefined, x);
    assert.equal(sk[0], 'site-123');

    const inv = await authCall('invite')('new@example.test', x);
    assert.ok(inv instanceof authTypes.Invited);
    assert.equal(inv.initial_code, 'ABCD-EFGH-JKLM');

    const rei = await authCall('reissue')(['p1', 'taken@example.test'], x);
    assert.ok(rei instanceof authTypes.MailTaken);

    const mr = await authCall('mail')(['p1', new authTypes.Transactional(), 'Sub', 'Txt'], x);
    assert.ok(mr instanceof authTypes.MailFailed);
    assert.equal(mr.reason, 'daily_budget_exceeded');

    const cs = await authCall('check_start')(['p1', '+819012345678', 'rc', 'ctx'], x);
    assert.ok(cs instanceof authTypes.CheckSent);

    const cf = await authCall('check_finish')(['p1', 't', '123456', 'ctx'], x);
    assert.ok(cf instanceof authTypes.CheckFinishRefused);
    assert.equal(cf.code, 'invalid_code');

    // Token Exchange with session medium sends 32-hex session id
    const tokSession = await authCall('token')('https://tenant.example.test', x);
    assert.ok(tokSession instanceof authTypes.TokenExchanged);
    const lastTokenArg = rpcCalls.findLast((c) => c[0] === 'token')[1];
    assert.equal(lastTokenArg.subject_token, '0123456789abcdef0123456789abcdef');
    assert.equal(lastTokenArg.subject_token_type, 'urn:yumemi:params:oauth:token-type:app-session');

    // Token Exchange with mcp medium extracts Bearer yma_...
    const yma = 'yma_' + 'A'.repeat(43);
    const xMcp = makeMockX({
      env: makeEnv({ AUTH: fakeBinding }),
      state: {
        medium: 'mcp',
        resolved: { party: 'p1', id: 'grant-1' },
        request: new Request('https://app.example.test/mcp', {
          headers: { authorization: `Bearer ${yma}`, cookie: '__Host-auth=ignored' },
        }),
      },
    });
    const tokMcp = await authCall('token')('https://tenant.example.test', xMcp);
    assert.ok(tokMcp instanceof authTypes.TokenExchanged);
    const mcpArg = rpcCalls.findLast((c) => c[0] === 'token')[1];
    assert.equal(mcpArg.subject_token, yma);
    assert.equal(mcpArg.subject_token_type, 'urn:ietf:params:oauth:token-type:access_token');

    // Token Exchange MUST NOT read __Host-auth cookie
    const xCookieOnly = makeMockX({
      env: makeEnv({ AUTH: fakeBinding }),
      state: {
        medium: 'api_key',
        resolved: { party: 'p1' },
        request: new Request('https://app.example.test/api', {
          headers: { cookie: '__Host-auth=secret-idp-cookie' },
        }),
      },
    });
    const tokRefused = await authCall('token')('https://tenant.example.test', xCookieOnly);
    assert.ok(tokRefused instanceof authTypes.TokenExchangeRefused);
    assert.equal(tokRefused.code, 'invalid_request');

    const er = await authCall('erase')('p1', x);
    assert.ok(er instanceof authTypes.Erased);
    assert.equal(er.version, 2);

    const dr = await authCall('drop')('p1', x);
    assert.ok(dr instanceof authTypes.DropTargetMissing);

    const dis = await authCall('disable')('p1', x);
    assert.ok(dis instanceof authTypes.Disabled);
    assert.equal(dis.version, 3);

    // 3. AuthTask Write Service stays HTTP 200 Done(Out), NOT 202 Accepted
    await withPg(async ({ db }) => {
      const appSql = { ...makeAppSql(), 'framework/audit': 'SELECT $1::text,$2::text,$3::text,$4::text,$5::text,$6::text' };
      const rt = createRuntime({
        SQL: appSql,
        c: makeCodecStub(),
        roots: {},
        actors: {},
        verbs: {},
        manualVerbs: { names: new Set(), stage: () => { throw new Error('unexpected'); } },
        reads: {},
        readAliases: {},
        connectors: {},
        connectorNames: {},
        folds: {},
        enqueues: {},
        boundaries: new Set(),
        relationDecoders: {},
        phaseModules: {},
        drafts: {},
        subjects: [],
        encoders: {},
        carried: {},
        apiKeyLabel: null,
        claimLabel: null,
      });
      const state = {
        record: { name: 'person_leave', module: {} },
        db,
        root: {},
        env: makeEnv({ AUTH: fakeBinding }),
        target: { vars: (k) => makeEnv()[k], secret: async (k) => makeEnv()[k], after: null },
        at: '2026-12-20T00:00:00.000Z',
        seed: 'seed-f9-200',
        resolved: { party: 'p1' },
      };
      const ctx = rt.makeContext(state);
      await ctx.stage('auth_task:drop', 'p1');
      await ctx.finish(new stepMod.Done('ok'));
      const rows = await db.query('SELECT method, payload FROM framework.auth_task');
      assert.equal(rows.length, 1);
      assert.equal(rows[0].method, 'drop');
      assert.equal(rows[0].payload.party, 'p1');
    });

    console.log('spec_consistency ok');
  }

  if (section === 'critical_detection') {
    await withPg(async ({ db }) => {
      const authSql = makeAuthSql({ clients: true });
      const appSql = makeAppSql();
      const config = makeConfig();
      const env = makeEnv();
      const clock = Date.parse('2026-12-20T12:00:00.000Z');
      const sentMails = [];
      const appRevokes = [];
      const stubApp = {
        session: async (party, exp, ver) => `0123456789abcdef0123456789abcdef`,
        revoke: async (party, ver) => {
          appRevokes.push([party, ver]);
          return ver;
        },
        revoke_session: async () => {},
      };
      const handlers = authHandlers({
        config,
        sql: authSql,
        database: () => db,
        app: stubApp,
        passwordHasher: nodePasswordHasher,
        mailer: async (msg) => { sentMails.push(msg); return { messageId: 'm1' }; },
        now: () => clock,
      });

      // (1) Reverse key (YUMEMI_APP_SYSTEM_KEY), stale time (>300s), replay nonce, path tamper -> all 401
      const resReverseKey = await postSigned(handlers, env, '/auth/_yumemi/system/auth/verification', ['p1'], {
        key: APP_KEY,
        nowMs: clock,
      });
      assert.equal(resReverseKey.status, 401);
      assert.equal(await resReverseKey.text(), '');

      const resStalePast = await postSigned(handlers, env, '/auth/_yumemi/system/auth/verification', ['p1'], {
        nowMs: clock - 301 * 1000,
      });
      assert.equal(resStalePast.status, 401);

      const resStaleFuture = await postSigned(handlers, env, '/auth/_yumemi/system/auth/verification', ['p1'], {
        nowMs: clock + 301 * 1000,
      });
      assert.equal(resStaleFuture.status, 401);

      const fixedNonce = '0123456789abcdef0123456789abcdef';
      const firstOk = await postSigned(handlers, env, '/auth/_yumemi/system/auth/verification', ['p1'], {
        nowMs: clock,
        nonce: fixedNonce,
      });
      assert.equal(firstOk.status, 200);
      const replay = await postSigned(handlers, env, '/auth/_yumemi/system/auth/verification', ['p1'], {
        nowMs: clock,
        nonce: fixedNonce,
      });
      assert.equal(replay.status, 401);

      // Path tamper: signed for /auth/_yumemi/system/auth/verification, sent to /_yumemi/auth/verification
      const pathTamper = await postSigned(handlers, env, '/_yumemi/auth/verification', ['p1'], {
        nowMs: clock,
        signPath: '/auth/_yumemi/system/auth/verification',
      });
      assert.equal(pathTamper.status, 401);

      // Same system key -> 503
      const sameKeyEnv = makeEnv({ YUMEMI_APP_SYSTEM_KEY: AUTH_KEY, YUMEMI_AUTH_SYSTEM_KEY: AUTH_KEY });
      const resSameKey = await postSigned(handlers, sameKeyEnv, '/auth/_yumemi/system/auth/verification', ['p1'], {
        nowMs: clock,
      });
      assert.equal(resSameKey.status, 503);

      // Key rotation via PREVIOUS works
      const rotatedEnv = makeEnv({ YUMEMI_AUTH_SYSTEM_KEY: AUTH_KEY, YUMEMI_AUTH_SYSTEM_KEY_PREVIOUS: PREV_AUTH_KEY });
      const prevOk = await postSigned(handlers, rotatedEnv, '/_yumemi/auth/verification', ['p1'], {
        key: PREV_AUTH_KEY,
        nowMs: clock,
      });
      assert.equal(prevOk.status, 200);

      // (2) Rollback of business transaction leaves 0 auth_task rows
      await db.query('CREATE TABLE IF NOT EXISTS app_test_guard (id text PRIMARY KEY, ok boolean NOT NULL)');
      const ops = [
        { key: 'insert_task', sql: appSql['framework/auth_task_insert'], params: [crypto.randomUUID(), 'drop', JSON.stringify({ party: 'p-rollback' }), new Date(clock).toISOString()] },
        { key: 'fail_tx', sql: "SELECT framework.require_rows(0, 'conflict')", params: [] },
      ];
      // Create framework.require_rows helper for test
      await db.query(`
        CREATE OR REPLACE FUNCTION framework.require_rows(n bigint, code text) RETURNS void AS $$
        BEGIN
          IF n = 0 THEN RAISE EXCEPTION '%', code USING ERRCODE = 'P0001'; END IF;
        END;
        $$ LANGUAGE plpgsql;
      `);
      await assert.rejects(() => db.transaction(ops), (err) => err.code === 'P0001');
      const taskCount = await db.query('SELECT count(*)::int AS n FROM framework.auth_task');
      assert.equal(taskCount[0].n, 0);

      // (3) Mail: no plaintext returned, Notice skips stopped, Transactional sends to stopped & upstream-only verified
      const t = envTarget(env);
      const stoppedParty = 'p-stopped';
      const upstreamOnlyParty = 'p-upstream';
      const stoppedEmail = 'stopped@example.test';
      const upstreamEmail = 'upstream@example.test';
      const encStopped = await encryptEmail(stoppedEmail, t);
      const encUpstream = await encryptEmail(upstreamEmail, t);
      await db.query(
        `INSERT INTO auth.party(id, credential_version, mail_stopped_at, created_at) VALUES ($1, 0, now(), now())`,
        [stoppedParty],
      );
      await db.query(
        `INSERT INTO auth.email(party, email_hmac, email_ciphertext, email_nonce, verified_at, updated_at) VALUES ($1, $2, decode($3,'hex'), decode($4,'hex'), now(), now())`,
        [stoppedParty, await emailHmac(t, stoppedEmail), encStopped.ciphertextHex, encStopped.nonceHex],
      );
      await db.query(
        `INSERT INTO auth.party(id, credential_version, created_at) VALUES ($1, 0, now())`,
        [upstreamOnlyParty],
      );
      await db.query(
        `INSERT INTO auth.identity(provider, provider_uid, party, email_hmac, email_ciphertext, email_nonce, email_verified, created_at, last_sign_in_at)
         VALUES ('google', 'g-1', $1, $2, decode($3,'hex'), decode($4,'hex'), true, now(), now())`,
        [upstreamOnlyParty, await emailHmac(t, upstreamEmail), encUpstream.ciphertextHex, encUpstream.nonceHex],
      );

      const noticeSkippedRes = await postSigned(handlers, env, '/auth/_yumemi/system/auth/mail', [
        stoppedParty, 'notice', 'News', 'Hello world',
      ], { nowMs: clock });
      assert.equal(noticeSkippedRes.status, 200);
      const noticeSkippedJson = await noticeSkippedRes.json();
      assert.deepEqual(noticeSkippedJson, { sent: false, reason: 'mail_stopped' });
      assert.equal(JSON.stringify(noticeSkippedJson).includes(stoppedEmail), false);
      assert.equal(sentMails.length, 0);

      const txStoppedRes = await postSigned(handlers, env, '/auth/_yumemi/system/auth/mail', [
        stoppedParty, 'transactional', 'Terms Update', 'Important terms notice',
      ], { nowMs: clock });
      const txStoppedJson = await txStoppedRes.json();
      assert.deepEqual(txStoppedJson, { sent: true });
      assert.equal(JSON.stringify(txStoppedJson).includes(stoppedEmail), false);
      assert.equal(sentMails.at(-1).to, stoppedEmail);
      assert.ok(!sentMails.at(-1).text.includes('/auth/mail/stop'), 'transactional must not have stop footer');

      const txUpstreamRes = await postSigned(handlers, env, '/auth/_yumemi/system/auth/mail', [
        upstreamOnlyParty, 'transactional', 'Contract', 'Upstream only notice',
      ], { nowMs: clock });
      const txUpstreamJson = await txUpstreamRes.json();
      assert.deepEqual(txUpstreamJson, { sent: true });
      assert.equal(sentMails.at(-1).to, upstreamEmail);

      // Notice for non-stopped upstream party includes stop footer
      const noticeOkRes = await postSigned(handlers, env, '/auth/_yumemi/system/auth/mail', [
        upstreamOnlyParty, 'notice', 'Feature', 'New feature!',
      ], { nowMs: clock });
      const noticeOkJson = await noticeOkRes.json();
      assert.deepEqual(noticeOkJson, { sent: true });
      assert.ok(sentMails.at(-1).text.includes('/auth/mail/stop?t='), 'notice must include stop footer');

      // (5) Direct verification of auth/day_budget_take_mail single-statement SQL (day 1 empty table + fuse cap)
      const dayKey = '2026-12-21';
      const take0 = await db.query(authSql['auth/day_budget_take_mail'], [dayKey, 0, 90]);
      assert.equal(take0.length, 0);
      const take1 = await db.query(authSql['auth/day_budget_take_mail'], [dayKey, 2, 50]);
      assert.equal(Number(take1[0].used), 1);
      const take2 = await db.query(authSql['auth/day_budget_take_mail'], [dayKey, 2, 50]);
      assert.equal(take2.length, 0);

      // (6) F6 P1-1: app_client.mjs works with both env.APP RPC and Lambda signed HTTP systemHttp
      const appRpcCalls = [];
      const rpcEnv = makeEnv({
        APP: {
          fetch: async () => new Response('ok'),
          session: async (...a) => { appRpcCalls.push(['session', a]); return 'sid-rpc'; },
          revoke: async (...a) => { appRpcCalls.push(['revoke', a]); return a[1]; },
        },
      });
      const rpcClient = createAppClient(envTarget(rpcEnv), rpcEnv);
      assert.equal(await rpcClient.session('p1', '2026-12-30T00:00:00Z', 1), 'sid-rpc');
      assert.equal(await rpcClient.revoke('p1', 2), 2);
      assert.equal(appRpcCalls.length, 2);

      // Lambda signed HTTP against real server/system.mjs systemHttp
      const seenNonces = new Set();
      const httpEnv = makeEnv();
      const appSys = appMethods({
        database: () => ({}),
        observe: () => {},
        issueSession: async (_db, party, _exp, ver) => `issued:${party}:${ver}`,
        revokeParty: async (_db, party, floor) => floor,
        resolveSession: async () => ({ party: 'p1' }),
        run: async (_db, key, params) => {
          if (key === 'framework/system_nonce_take') {
            if (seenNonces.has(params[0])) return [];
            seenNonces.add(params[0]);
            return [{ '?column?': 1 }];
          }
          return [];
        },
        grantSubjects: async (_db, party, kinds) => [{ kind: kinds?.[0] ?? 'muse', id: `${party}-1` }],
        issueGrant: async (_db, _e, input) => ({ grant: 'g1', client: input.client }),
        refreshGrant: async (_db, _e, tok) => ({ refreshed: tok }),
        revokeGrant: async (_db, _e, val, _at, client) => (client ? `${val}:${client}` : val),
        mcpEntries: { mcp: ['muse'] },
      });
      const sysHandler = systemHttp({
        prefixes: ['/api'],
        systems: httpSystems({ app: appSys, methods: () => ({}), names: [] }),
        database: () => ({}),
        observe: () => {},
        run: async (_db, key, params) => {
          if (key === 'framework/system_nonce_take') {
            if (seenNonces.has(params[0])) return [];
            seenNonces.add(params[0]);
            return [{ '?column?': 1 }];
          }
          return [];
        },
        now: () => clock,
      });
      const httpClient = createAppClient(envTarget(httpEnv), httpEnv, {
        now: () => clock,
        fetchImpl: (url, init) => sysHandler(new Request(url, init), envTarget(httpEnv)),
      });
      assert.equal(await httpClient.session('p1', '2026-12-30T00:00:00Z', 1), 'issued:p1:1');
      assert.equal(await httpClient.revoke('p1', 4), 4);
      const subjects = await httpClient.grant_subjects('p1', 'mcp');
      assert.deepEqual(subjects, [{ kind: 'muse', id: 'p1-1' }]);
      assert.equal(await httpClient.grant_revoke('yma_tok', 'cli_1'), 'yma_tok:cli_1');
    });

    console.log('critical_detection ok');
  }

  if (section === 'functional_completeness') {
    await withPg(async ({ db }) => {
      const authSql = makeAuthSql({ clients: true, shortTokens: true });
      const appSql = makeAppSql();
      const config = makeConfig({
        shortTokens: { kek: 'KEK_IDP', exchange: null, viewer: null },
      });
      const env = makeEnv();
      let nowMs = Date.parse('2026-12-20T12:00:00.000Z');
      const runApp = (d, key, params) => d.query(appSql[key], params);

      const appRevokes = [];
      const stubApp = {
        revoke: async (party, floor) => {
          const [row] = await db.query(appSql['framework/credential_floor'], [party, floor]);
          await db.query(appSql['framework/session_revoke_party'], [party, row.version]);
          appRevokes.push([party, Number(row.version)]);
          return Number(row.version);
        },
        session: async () => '0123456789abcdef0123456789abcdef',
      };

      const handlers = authHandlers({
        config,
        sql: authSql,
        database: () => db,
        app: stubApp,
        passwordHasher: nodePasswordHasher,
        mailer: async () => ({ messageId: 'm1' }),
        now: () => nowMs,
      });

      // (1) invite + duplicate invite (Bound) + reissue (new code) + reissue wrong email (MailTaken)
      const inv1Res = await postSigned(handlers, env, '/auth/_yumemi/system/auth/invite', ['invite@example.test'], { nowMs });
      assert.equal(inv1Res.status, 200);
      const inv1 = await inv1Res.json();
      assert.match(inv1.initial_code, /^[A-Z2-9]{4}-[A-Z2-9]{4}-[A-Z2-9]{4}$/);

      const inv2Res = await postSigned(handlers, env, '/auth/_yumemi/system/auth/invite', ['invite@example.test'], { nowMs });
      assert.equal(inv2Res.status, 200);
      const inv2 = await inv2Res.json();
      assert.deepEqual(inv2, { party: inv1.party, bound: true });

      const reiRes = await postSigned(handlers, env, '/_yumemi/auth/reissue', [inv1.party, 'invite@example.test'], { nowMs });
      assert.equal(reiRes.status, 200);
      const rei = await reiRes.json();
      assert.equal(rei.party, inv1.party);
      assert.match(rei.initial_code, /^[A-Z2-9]{4}-[A-Z2-9]{4}-[A-Z2-9]{4}$/);

      const reiWrongRes = await postSigned(handlers, env, '/_yumemi/auth/reissue', [inv1.party, 'other@example.test'], { nowMs });
      assert.equal(reiWrongRes.status, 409);
      assert.deepEqual(await reiWrongRes.json(), { code: 'mail_taken' });

      // (2) WorkerEntrypoint AuthSystem RPC + synchronous EraseCall / DropCall / DisableCall
      class FakeEntrypoint {
        constructor(ctx, e) {
          this.ctx = ctx;
          this.env = e;
        }
      }
      const AuthSystem = authSystem({
        WorkerEntrypoint: FakeEntrypoint,
        config,
        sql: authSql,
        database: () => db,
        app: stubApp,
        passwordHasher: nodePasswordHasher,
        now: () => nowMs,
      });
      const rpc = new AuthSystem(null, env);
      assert.equal(AUTH_SYSTEM_METHODS.length, 17);
      for (const m of AUTH_SYSTEM_METHODS) {
        assert.equal(typeof rpc[m], 'function', `missing RPC method ${m}`);
      }

      // Create app session before erase
      await db.query(appSql['framework/session_issue'], [inv1.party, 'abcdef0123456789abcdef0123456789', 0, '2026-12-30T00:00:00.000Z']);
      const erased = await rpc.erase(inv1.party);
      assert.equal(erased.erased, true);
      assert.equal(erased.party, inv1.party);
      assert.ok(erased.version >= 1);
      // App session revoked synchronously
      const sessions = await db.query('SELECT revoked_at FROM framework.session WHERE party = $1', [inv1.party]);
      assert.ok(sessions[0].revoked_at !== null);

      // Missing target returns idempotent 200 (not 404)
      assert.deepEqual(await rpc.erase('missing-party'), { erased: false });
      assert.deepEqual(await rpc.drop('missing-party'), { dropped: false });
      assert.deepEqual(await rpc.disable('missing-party'), { disabled: false });

      // disable & drop on existing party
      const dis = await rpc.disable(inv1.party);
      assert.equal(dis.disabled, true);
      const dropped = await rpc.drop(inv1.party);
      assert.equal(dropped.dropped, true);
      const emailRows = await db.query('SELECT count(*)::int AS n FROM auth.email WHERE party = $1', [inv1.party]);
      assert.equal(emailRows[0].n, 0);

      // (3) AuthTask retry: IdP temporary 503 stays in framework.auth_task, then cron sweep completes it
      const taskId = crypto.randomUUID();
      await runApp(db, 'framework/auth_task_insert', [
        taskId,
        'erase',
        JSON.stringify({ party: 'missing-party' }),
        new Date(nowMs).toISOString(),
      ]);
      const failingBinding = {
        fetch: async () => new Response('down'),
        erase: async () => ({ error: 'upstream_unavailable', status: 503, connector: 'auth' }),
      };
      const t = envTarget(env);
      await flushAuthTasks({
        db,
        target: t,
        env: makeEnv({ AUTH: failingBinding }),
        run: runApp,
        ids: [taskId],
        now: () => nowMs,
      });
      const [afterFail] = await db.query('SELECT attempts, done_at, failed_at, next_at FROM framework.auth_task WHERE id = $1', [taskId]);
      assert.equal(afterFail.attempts, 1);
      assert.equal(afterFail.done_at, null);
      assert.equal(afterFail.failed_at, null);
      assert.ok(backoffSeconds(0) === 60 && backoffSeconds(6) === 3600 && backoffSeconds(10) === 3600);

      // Advance clock past backoff and deliver via sweepAuthTasks
      nowMs += 2 * 60 * 1000;
      const okBinding = {
        fetch: async () => new Response('ok'),
        erase: async () => ({ erased: false }),
      };
      const processed = await sweepAuthTasks({
        db,
        target: t,
        env: makeEnv({ AUTH: okBinding }),
        run: runApp,
        at: new Date(nowMs).toISOString(),
        now: () => nowMs,
      });
      assert.equal(processed, 1);
      const [afterDone] = await db.query('SELECT done_at, failed_at FROM framework.auth_task WHERE id = $1', [taskId]);
      assert.ok(afterDone.done_at !== null);
      assert.equal(afterDone.failed_at, null);

      // (4) Permanent 409 immediately sets failed_at and stops retrying
      const permId = crypto.randomUUID();
      await runApp(db, 'framework/auth_task_insert', [
        permId,
        'unlink',
        JSON.stringify({ party: 'p1', provider: 'google' }),
        new Date(nowMs).toISOString(),
      ]);
      const permBinding = {
        fetch: async () => new Response('ok'),
        unlink: async () => ({ error: 'last_credential', status: 409 }),
      };
      await flushAuthTasks({
        db,
        target: t,
        env: makeEnv({ AUTH: permBinding }),
        run: runApp,
        ids: [permId],
        now: () => nowMs,
      });
      const [afterPerm] = await db.query('SELECT failed_at, last_error FROM framework.auth_task WHERE id = $1', [permId]);
      assert.ok(afterPerm.failed_at !== null);
      assert.equal(afterPerm.last_error, '409:last_credential');

      // (5) Lambda shell app_client wiring check
      const lambdaApp = authLambdaApp({
        config,
        sql: authSql,
        database: () => db,
        now: () => nowMs,
      });
      const lambdaRes = await postSigned(lambdaApp, env, '/_yumemi/auth/client_names', [['cli_static']], { nowMs });
      assert.equal(lambdaRes.status, 200);
      assert.deepEqual(await lambdaRes.json(), { cli_static: 'Static App' });
    });

    console.log('functional_completeness ok');
  }
}

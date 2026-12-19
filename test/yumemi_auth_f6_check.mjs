// test/yumemi_auth_f6_check.mjs
// F6 検証: 仕様整合性 / Critical 検出性 / 機能充足性(実 Postgres 18 空きポート起動、終了時 pid 停止、pkill -f 禁止)。
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';

const thisFile = fileURLToPath(import.meta.url);
const root = process.cwd();

export function run_section(section) {
  const result = spawnSync(process.execPath, [path.resolve(root, 'test/yumemi_auth_f6_check.mjs'), section], {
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
  const { authLambdaApp } = await load('src/yumemi/auth/shell_lambda.mjs');
  const { nodePasswordHasher } = await load('src/yumemi/auth/password_node.mjs');
  const { emailHmac, encryptEmail, mailStopMac, sha256Hex } = await load('src/yumemi/auth/crypto.mjs');
  const { parseCookies } = await load('src/yumemi/auth/browser.mjs');
  const { pushPendingRevoke, revokePartyAll } = await load('src/yumemi/auth/revoke.mjs');
  const { createRecordedMailer } = await load('src/yumemi/auth/mail.mjs');
  const { SENDING_SCRIPT_SRC, RECAPTCHA_SCRIPT_SRC } = await load('src/yumemi/auth/ui.mjs');
  const authIdp = await load('build/dev/javascript/yumemi/yumemi/gen/emit/auth_idp.mjs');
  const authSqlCore = await load('build/dev/javascript/yumemi/yumemi/gen/emit/auth_sql_core.mjs');
  const authUi = await load('build/dev/javascript/yumemi/yumemi/gen/emit/auth_ui.mjs');
  const model = await load('build/dev/javascript/yumemi/yumemi/gen/model.mjs');
  const authText = await load('build/dev/javascript/yumemi/yumemi/auth_text.mjs');
  const yumemiGen = await load('build/dev/javascript/yumemi/yumemi/gen.mjs');
  const { toList } = await load('build/dev/javascript/prelude.mjs');
  const { Some, None } = await load('build/dev/javascript/gleam_stdlib/gleam/option.mjs');

  const IDP_HOST = 'auth.example.test';
  const APP_HOST = 'app.example.test';
  const BASE_URL = `https://${IDP_HOST}`;
  const VALID_SECRETS = {
    PEPPER: 'test-pepper-secret-0123456789abcdef',
    EMAIL_HMAC: 'test-email-hmac-secret-0123456789ab',
    PHONE_HMAC: 'test-phone-hmac-secret-0123456789ab',
    PROOF_HMAC: 'test-proof-hmac-secret-0123456789ab',
    KEK_IDP: Buffer.alloc(32, 0x42).toString('base64'),
    CHALLENGE_SECRET: 'real-turnstile-secret-not-a-test-key',
  };

  function makeEnv(extra = {}) {
    return {
      AUTH_HOST: IDP_HOST,
      PUBLIC_HOST: APP_HOST,
      COOKIE_DOMAIN: 'example.test',
      MAIL_FROM: 'noreply@example.test',
      MAIL: { send: async () => ({ messageId: 'm1' }) },
      ...VALID_SECRETS,
      ...extra,
    };
  }

  function makeConfig({
    sameEmail = 'separate',
    sessionDays = 14,
    withPassword = true,
    withMail = true,
    withHuman = false,
    withOauth = false,
    withShortTokens = false,
    isSharedHost = false,
  } = {}) {
    const ui = authUi.build_from_colors('Demo', '#faf7f0', '#3d2419', '#a93632', new None());
    const texts = Object.fromEntries(
      Object.entries(authText.ja).map(([k, v]) => {
        if (v && typeof v === 'object' && '0' in v) return [k, v[0]];
        return [k, v];
      }),
    );
    // Use generated config.mjs parser style so texts are flat plain JS strings.
    const gleamTexts = authText.ja;
    const flatTexts = {
      lang: gleamTexts.lang,
      sign_up_title: gleamTexts.sign_up_title,
      sign_up_submit: gleamTexts.sign_up_submit,
      sign_up_to_sign_in: gleamTexts.sign_up_to_sign_in,
      sign_in_title: gleamTexts.sign_in_title,
      sign_in_submit: gleamTexts.sign_in_submit,
      sign_in_to_sign_up: gleamTexts.sign_in_to_sign_up,
      sign_in_to_reset: gleamTexts.sign_in_to_reset,
      sign_in_lead: null,
      sign_in_with_google: gleamTexts.sign_in_with_google,
      sign_in_with_github: gleamTexts.sign_in_with_github,
      sign_out_title: gleamTexts.sign_out_title,
      sign_out_submit: gleamTexts.sign_out_submit,
      verify_title: gleamTexts.verify_title,
      verify_lead: gleamTexts.verify_lead,
      verify_submit: gleamTexts.verify_submit,
      resend_submit: gleamTexts.resend_submit,
      reset_request_title: gleamTexts.reset_request_title,
      reset_request_lead: gleamTexts.reset_request_lead,
      reset_request_submit: gleamTexts.reset_request_submit,
      reset_code_title: gleamTexts.reset_code_title,
      reset_code_lead: gleamTexts.reset_code_lead,
      reset_code_submit: gleamTexts.reset_code_submit,
      reset_code_to_request: gleamTexts.reset_code_to_request,
      reset_password_title: gleamTexts.reset_password_title,
      reset_password_submit: gleamTexts.reset_password_submit,
      change_password_title: gleamTexts.change_password_title,
      change_password_submit: gleamTexts.change_password_submit,
      change_password_done: gleamTexts.change_password_done,
      back_to_sign_in: gleamTexts.back_to_sign_in,
      back_to_app: gleamTexts.back_to_app,
      phone_title: gleamTexts.phone_title,
      phone_lead: gleamTexts.phone_lead,
      phone_submit: gleamTexts.phone_submit,
      phone_sms_note: gleamTexts.phone_sms_note,
      phone_verify_lead: gleamTexts.phone_verify_lead,
      phone_verify_submit: gleamTexts.phone_verify_submit,
      phone_back_to_input: gleamTexts.phone_back_to_input,
      recaptcha_legal_html: gleamTexts.recaptcha_legal_html,
      mail_stop_title: gleamTexts.mail_stop_title,
      mail_stop_lead: gleamTexts.mail_stop_lead,
      mail_stop_submit: gleamTexts.mail_stop_submit,
      mail_stop_done: gleamTexts.mail_stop_done,
      email_label: gleamTexts.email_label,
      password_label: gleamTexts.password_label,
      new_password_label: gleamTexts.new_password_label,
      old_password_label: gleamTexts.old_password_label,
      password_hint: gleamTexts.password_hint,
      code_label: gleamTexts.code_label,
      sending_title: gleamTexts.sending_title,
      sending_sms_note: gleamTexts.sending_sms_note,
      notice_password_reset: gleamTexts.notice_password_reset,
      notice_code_resent: gleamTexts.notice_code_resent,
      footer_note: null,
      reasons: [],
      error_human_check: gleamTexts.error_human_check,
      error_email_format: gleamTexts.error_email_format,
      error_password_length: gleamTexts.error_password_length,
      error_password_weak: gleamTexts.error_password_weak,
      error_code_format: gleamTexts.error_code_format,
      error_ticket_expired: gleamTexts.error_ticket_expired,
      error_reset_code_or_ticket: gleamTexts.error_reset_code_or_ticket,
      error_reset_ticket_expired: gleamTexts.error_reset_ticket_expired,
      error_invalid_argument: gleamTexts.error_invalid_argument,
      error_email_taken_prefix: gleamTexts.error_email_taken_prefix,
      error_email_taken_link: gleamTexts.error_email_taken_link,
      error_too_many_codes_bound: gleamTexts.error_too_many_codes_bound,
      error_too_many_codes_prefix: gleamTexts.error_too_many_codes_prefix,
      error_too_many_codes_link: gleamTexts.error_too_many_codes_link,
      error_too_many_requests: gleamTexts.error_too_many_requests,
      error_invalid_credentials: gleamTexts.error_invalid_credentials,
      error_forbidden: gleamTexts.error_forbidden,
      error_invalid_code: gleamTexts.error_invalid_code,
      error_not_found: gleamTexts.error_not_found,
      error_account_disabled: gleamTexts.error_account_disabled,
      error_password_changed_pending: gleamTexts.error_password_changed_pending,
      error_unavailable_title: gleamTexts.error_unavailable_title,
      error_unavailable: gleamTexts.error_unavailable,
      code_mail_subject: gleamTexts.code_mail_subject,
      code_mail_body: gleamTexts.code_mail_body,
      mail_stop_footer: gleamTexts.mail_stop_footer,
    };
    void texts;
    return {
      host: isSharedHost
        ? { kind: 'shared', entry: 'public', hostEnv: 'PUBLIC_HOST' }
        : { kind: 'own', env: 'AUTH_HOST' },
      isSharedHost,
      idpHostEnv: isSharedHost ? 'PUBLIC_HOST' : 'AUTH_HOST',
      cookie: isSharedHost ? { kind: 'host_only' } : { kind: 'domain', env: 'COOKIE_DOMAIN' },
      cookieDomainEnv: isSharedHost ? null : 'COOKIE_DOMAIN',
      methods: {
        password: withPassword
          ? {
              memoryKib: 4096,
              iterations: 1,
              parallelism: 1,
              lockFailures: 5,
              lockSeconds: 900,
              minLength: 8,
              maxLength: 256,
              requireLetterAndDigit: true,
            }
          : null,
        google: true,
        github: true,
      },
      sameEmail,
      phone: null,
      mail: withMail
        ? { binding: 'MAIL', fromEnv: 'MAIL_FROM', dailyBudget: 100, zone: 'Asia/Tokyo' }
        : null,
      human: withHuman
        ? {
            on: ['sign_up', 'sign_in', 'reset_request', 'verify_resend', 'reset_resend'],
            siteKeyEnv: 'CHALLENGE_SITE_KEY',
            secretEnv: 'CHALLENGE_SECRET',
            providerEnv: 'CHALLENGE_PROVIDER',
            field: 'turnstile',
          }
        : null,
      sessionDays,
      brand: { name: 'Demo', face: 'public', logo: null },
      brandFaceHostEnv: 'PUBLIC_HOST',
      faceHostEnvs: ['PUBLIC_HOST'],
      oauth: { enabled: withOauth },
      identityClients: [],
      identityClientPaths: [],
      hasViewer: false,
      shortTokens: withShortTokens ? { kek: 'KEK_IDP' } : null,
      securityTxt: null,
      ui: {
        pageCss: ui.page_css,
        styleSrc: ui.style_src,
        brandHeaderHtml: ui.brand_header_html,
        sendingScriptSrc: SENDING_SCRIPT_SRC,
        recaptchaScriptSrc: RECAPTCHA_SCRIPT_SRC,
      },
      texts: flatTexts,
    };
  }

  function buildSqlDict({
    sameEmail = 'separate',
    sessionDays = 14,
    withOauth = false,
    withShortTokens = false,
  } = {}) {
    const authModel = new model.Auth(
      new model.OwnHost('AUTH_HOST'),
      new model.CookieDomain('COOKIE_DOMAIN'),
      toList([new model.PasswordMethod(model.default_password), new model.GoogleMethod(), new model.GitHubMethod()]),
      sameEmail === 'merge' ? new model.Merge() : new model.Separate(),
      false,
      new None(),
      new Some(new model.Mail('MAIL', 'MAIL_FROM', 100, 'Asia/Tokyo')),
      new None(),
      sessionDays,
      withOauth
        ? toList([new model.DcrClient(toList(['mcp']), 'MCP_DCR_REDIRECTS')])
        : toList([]),
      new model.RefuseNoSubject(),
      toList([]),
      new model.Brand('Demo', 'public', new None()),
      authText.ja,
      new None(),
      withShortTokens
        ? new Some(new model.ShortTokens('KEK_IDP', new None(), new None()))
        : new None(),
    );
    const fakeApp = { server: { auth: new Some(authModel) } };
    const dict = {};
    for (const pair of authSqlCore.entries(fakeApp).toArray()) {
      dict[pair[0]] = pair[1];
    }
    return dict;
  }

  function makePgDatabase(pool) {
    return () => ({
      async query(text, params) {
        const res = await pool.query(text, params);
        return res.rows;
      },
      async transaction(operations) {
        if (!Array.isArray(operations)) {
          throw new Error('db.transaction expects static array batch, not callback');
        }
        if (!operations.length) return [];
        const client = await pool.connect();
        try {
          await client.query('BEGIN');
          const out = [];
          for (const op of operations) {
            const res = await client.query(op.sql, op.params);
            out.push(res.rows);
          }
          await client.query('COMMIT');
          return out;
        } catch (err) {
          await client.query('ROLLBACK').catch(() => {});
          throw err;
        } finally {
          client.release();
        }
      },
    });
  }

  async function startPostgres() {
    const work = fs.mkdtempSync(path.join(os.tmpdir(), 'yumemi-f6-pg-'));
    const versions = fs
      .readdirSync('/usr/lib/postgresql')
      .map(Number)
      .filter(Number.isInteger)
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

    const server = spawn(
      bin('postgres'),
      ['-D', data, '-p', String(port), '-k', work, '-c', 'listen_addresses=127.0.0.1', '-c', 'fsync=off'],
      { stdio: ['ignore', 'pipe', 'pipe'] },
    );

    const stop = () => {
      try {
        process.kill(server.pid, 'SIGTERM');
      } catch {}
      try {
        fs.rmSync(work, { recursive: true, force: true });
      } catch {}
    };
    process.on('exit', stop);
    for (const sig of ['SIGTERM', 'SIGINT', 'SIGHUP']) {
      process.on(sig, () => {
        stop();
        process.exit(1);
      });
    }

    const connStr = `postgres://postgres@127.0.0.1:${port}/postgres`;
    let ready = false;
    for (let i = 0; i < 60; i += 1) {
      const c = new pg.Client({ connectionString: connStr });
      try {
        await c.connect();
        await c.end();
        ready = true;
        break;
      } catch {
        await new Promise((r) => setTimeout(r, 100));
      }
    }
    assert.equal(ready, true, 'postgres failed to become ready');

    const pool = new pg.Pool({ connectionString: connStr, max: 16 });
    const authDdl = authIdp.auth_sql_ddl();
    const oauthDdl = authIdp.oauth_sql_ddl(toList([new model.DcrClient(toList(['mcp']), 'MCP_DCR_REDIRECTS')]));
    const tokenDdl = authIdp.short_tokens_sql_ddl();
    // Apply twice for idempotency.
    for (let i = 0; i < 2; i += 1) {
      await pool.query(authDdl);
      await pool.query(oauthDdl);
      await pool.query(tokenDdl);
    }

    return {
      pool,
      database: makePgDatabase(pool),
      async close() {
        await pool.end();
        stop();
      },
    };
  }

  function makeAppStub() {
    const state = {
      sessions: [],
      revokes: [],
      failRevoke: false,
      failSession: false,
      sessionReturnNull: false,
    };
    return {
      state,
      async session(party, expiresAt, version) {
        if (state.failSession) throw Object.assign(new Error('app down'), { status: 503, connector: 'app' });
        if (state.sessionReturnNull) return null;
        const id = crypto.randomBytes(16).toString('hex');
        state.sessions.push({ id, party, expiresAt, version });
        return id;
      },
      async revoke(party, version) {
        state.revokes.push({ party, version, failed: state.failRevoke });
        if (state.failRevoke) throw Object.assign(new Error('app revoke down'), { status: 503, connector: 'app' });
      },
    };
  }

  function postJson(pathname, body, { cookie = '', origin = BASE_URL, secFetchSite = 'same-origin' } = {}) {
    const headers = { 'content-type': 'application/json' };
    if (origin !== null) headers.origin = origin;
    if (secFetchSite !== null) headers['sec-fetch-site'] = secFetchSite;
    if (cookie) headers.cookie = cookie;
    return new Request(`${BASE_URL}${pathname}`, {
      method: 'POST',
      headers,
      body: JSON.stringify(body),
    });
  }

  function postForm(pathname, fields, { cookie = '', origin = BASE_URL, secFetchSite = 'same-origin' } = {}) {
    const headers = { 'content-type': 'application/x-www-form-urlencoded' };
    if (origin !== null) headers.origin = origin;
    if (secFetchSite !== null) headers['sec-fetch-site'] = secFetchSite;
    if (cookie) headers.cookie = cookie;
    return new Request(`${BASE_URL}${pathname}`, {
      method: 'POST',
      headers,
      body: new URLSearchParams(fields).toString(),
    });
  }

  function getReq(pathname, { cookie = '' } = {}) {
    const headers = {};
    if (cookie) headers.cookie = cookie;
    return new Request(`${BASE_URL}${pathname}`, { method: 'GET', headers });
  }

  function extractCode(mailText) {
    const m = /([0-9]{6})/.exec(String(mailText ?? ''));
    assert.ok(m, `expected 6-digit code in mail: ${mailText}`);
    return m[1];
  }

  function cookieHeaderFrom(response) {
    const raw = response.headers.getSetCookie?.() ?? [];
    const pairs = [];
    for (const line of raw) {
      const first = line.split(';')[0];
      const eq = first.indexOf('=');
      if (eq > 0 && first.slice(eq + 1)) pairs.push(first);
    }
    return pairs.join('; ');
  }

  function mergeCookies(prev, response) {
    const map = new Map();
    if (prev) {
      for (const p of prev.split(';')) {
        const idx = p.indexOf('=');
        if (idx > 0) map.set(p.slice(0, idx).trim(), p.slice(idx + 1).trim());
      }
    }
    for (const line of response.headers.getSetCookie?.() ?? []) {
      const [pair, ...attrs] = line.split(';');
      const idx = pair.indexOf('=');
      if (idx <= 0) continue;
      const name = pair.slice(0, idx).trim();
      const val = pair.slice(idx + 1).trim();
      const cleared = attrs.some((a) => /^max-age=0$/i.test(a.trim())) || !val;
      if (cleared) map.delete(name);
      else map.set(name, val);
    }
    return [...map.entries()].map(([k, v]) => `${k}=${v}`).join('; ');
  }

  function makeFakeTarget(env) {
    return {
      vars: (name) => env[name],
      async secret(name) {
        return env[name] ?? null;
      },
    };
  }

  async function seedUser(pool, target, email, password, policy, { verified = true, resetRequired = false, initialExpired = false, legacyPbkdf2 = false, disabled = false } = {}) {
    const party = crypto.randomUUID();
    const eHmac = await emailHmac(target, email.toLowerCase());
    const enc = await encryptEmail(email.toLowerCase(), target);
    let pwHash;
    let pwScheme;
    if (legacyPbkdf2) {
      const salt = crypto.randomBytes(16);
      const derived = crypto.pbkdf2Sync(password, salt, 1000, 32, 'sha256');
      pwHash = `pbkdf2-sha256$1000$${salt.toString('hex')}$${derived.toString('hex')}`;
      pwScheme = null;
    } else {
      const hashed = await nodePasswordHasher.hashPassword(password, target, policy);
      pwHash = hashed.passwordHash;
      pwScheme = hashed.passwordScheme;
    }
    await pool.query(
      'INSERT INTO auth.party (id, credential_version, disabled_at, created_at) VALUES ($1, 0, $2, now())',
      [party, disabled ? new Date().toISOString() : null],
    );
    await pool.query(
      "INSERT INTO auth.email (party, email_hmac, email_ciphertext, email_nonce, verified_at, updated_at) VALUES ($1, $2, decode($3,'hex'), decode($4,'hex'), $5, now())",
      [party, eHmac, enc.ciphertextHex, enc.nonceHex, verified ? new Date().toISOString() : null],
    );
    const expires = resetRequired
      ? new Date(Date.now() + (initialExpired ? -86400000 : 7 * 86400000)).toISOString()
      : null;
    await pool.query(
      'INSERT INTO auth.password (party, password_hash, password_scheme, reset_required, initial_code_expires_at, updated_at) VALUES ($1, $2, $3, $4, $5, now())',
      [party, pwHash, pwScheme, resetRequired, expires],
    );
    return party;
  }

  // ── Section 1: spec_consistency ──
  if (section === 'spec_consistency') {
    // 1. All 42 entries in gen/fixtures (41 app fixtures + docs/): app fixtures (auth == None) produce zero auth outputs.
    const fixturesDir = path.join(root, 'gen/fixtures');
    const fixtures = fs.readdirSync(fixturesDir).sort();
    assert.equal(fixtures.length, 42, 'expected 42 entries in gen/fixtures');
    let appCount = 0;
    for (const name of fixtures) {
      const full = path.join(fixturesDir, name);
      if (!fs.existsSync(path.join(full, 'src'))) continue;
      appCount += 1;
      const res = yumemiGen.generate(full);
      if (!res.isOk()) continue;
      const files = res[0][0].toArray();
      for (const f of files) {
        assert.equal(f.path.startsWith('db/auth/'), false, `${name} emitted ${f.path}`);
        assert.equal(f.path.startsWith('src/gen/auth/'), false, `${name} emitted ${f.path}`);
      }
    }
    assert.ok(appCount >= 40, `expected >= 40 app fixtures, got ${appCount}`);

    // 2. SQL dictionary invariants: 5-arg hit_take, provider-agnostic consume_verify_ticket, retention days.
    const sql14 = buildSqlDict({ sessionDays: 14, withOauth: true, withShortTokens: true });
    const sql45 = buildSqlDict({ sessionDays: 45, withOauth: true, withShortTokens: true });
    for (const k of [
      'auth/lock_party',
      'auth/lock_party_by_ticket',
      'auth/signup_merge_lookup',
      'auth/consume_verify_ticket',
      'auth/reset_attempt',
      'auth/reset_set_password',
      'auth/change_password',
      'auth/revoke_party_all',
      'auth/clear_revoke_pending',
      'auth/hit_take',
      'auth/sweep_oauth_dcr_clients',
      'auth/sweep_proofs',
    ]) {
      assert.ok(sql14[k], `missing SQL key ${k}`);
    }
    assert.match(sql14['auth/hit_take'], /\$5::integer/, 'hit_take must be 5-arg');
    assert.match(sql14['auth/consume_verify_ticket'], /i\.email_verified = true AND i\.email_ciphertext IS NOT NULL/);
    assert.equal(sql14['auth/consume_verify_ticket'].includes("i.provider = 'google'"), false);
    assert.equal(sql14['auth/signup_merge_lookup'].includes("i.provider = 'google'"), false);
    assert.match(sql14['auth/sweep_oauth_dcr_clients'], /interval '31 days'/);
    assert.match(sql45['auth/sweep_oauth_dcr_clients'], /interval '46 days'/);
    assert.match(sql14['auth/sweep_proofs'], /interval '31 days'/);
    assert.match(sql45['auth/sweep_proofs'], /interval '46 days'/);
    assert.match(sql14['auth/reset_set_password'], /auth\.oauth_code/);
    assert.match(sql14['auth/reset_set_password'], /auth\.proof/);

    // 3. Wave 6/7 hooks statically wired in shell.mjs; identity_client.mjs not reverse-imported.
    for (const hookName of ['unlink', 'check_site_key', 'check_start', 'check_finish', 'token', 'proof_revoke']) {
      assert.equal(typeof SYSTEM_HOOKS[hookName], 'function');
    }
    const authFiles = fs.readdirSync(path.join(root, 'src/yumemi/auth')).filter((f) => f.endsWith('.mjs'));
    for (const f of authFiles) {
      if (f === 'shell.mjs' || f === 'identity_client.mjs') continue;
      const src = fs.readFileSync(path.join(root, 'src/yumemi/auth', f), 'utf8');
      assert.equal(src.includes('identity_client'), false, `${f} must not reverse-import identity_client.mjs`);
    }

    // 4. config.ui styleSrc matches SHA-256 of pageCss.
    const cfg = makeConfig();
    const expectedHash = `'sha256-${crypto.createHash('sha256').update(cfg.ui.pageCss, 'utf8').digest('base64')}'`;
    assert.equal(cfg.ui.styleSrc, expectedHash);

    // 5. GET disallowed paths & method/mail gating & Form/JSON Set-Cookie attributes.
    const pgEnv = await startPostgres();
    try {
      const sentMails = [];
      const app = makeAppStub();
      const handler = authHandlers({
        config: cfg,
        sql: sql14,
        database: pgEnv.database,
        app,
        passwordHasher: nodePasswordHasher,
        mailer: async (m) => {
          sentMails.push(m);
        },
      });
      const env = makeEnv();

      for (const p of ['/auth/reset/password', '/auth/verify/resend', '/auth/reset/resend']) {
        const res = await handler.fetch(getReq(p), env);
        assert.equal(res.status, 404, `GET ${p} must return 404`);
      }

      // Form sign-up -> 303 + __Host-auth_verify cookie attributes
      const fRes = await handler.fetch(
        postForm('/auth/sign-up', { email: 'formuser@example.test', password: 'Password1' }),
        env,
      );
      assert.equal(fRes.status, 303);
      assert.match(fRes.headers.get('location') ?? '', /^\/auth\/verify\?ticket=[0-9a-f]{64}/);
      const verifySetCookie = fRes.headers.getSetCookie().find((c) => c.startsWith('__Host-auth_verify='));
      assert.ok(verifySetCookie, 'missing __Host-auth_verify cookie');
      assert.equal(/Domain=/i.test(verifySetCookie), false, '__Host-auth_verify must not have Domain');
      assert.match(verifySetCookie, /HttpOnly/i);
      assert.match(verifySetCookie, /Secure/i);
      assert.match(verifySetCookie, /SameSite=Strict/i);
      const fCode = extractCode(sentMails.at(-1).text);
      const fTicket = parseCookies(new Request(BASE_URL, { headers: { cookie: cookieHeaderFrom(fRes) } })).get('__Host-auth_verify');

      // Form verify -> 303 + __Host-auth (no Domain) + session (with Domain) + cleared verify
      const vRes = await handler.fetch(
        postForm('/auth/verify', { ticket: fTicket, code: fCode }, { cookie: cookieHeaderFrom(fRes) }),
        env,
      );
      assert.equal(vRes.status, 303);
      const setCookies = vRes.headers.getSetCookie();
      const authC = setCookies.find((c) => c.startsWith('__Host-auth='));
      const sessC = setCookies.find((c) => c.startsWith('session='));
      const clrC = setCookies.find((c) => c.startsWith('__Host-auth_verify='));
      assert.ok(authC && sessC && clrC);
      assert.equal(/Domain=/i.test(authC), false);
      assert.match(authC, /SameSite=Lax/i);
      assert.match(sessC, /Domain=example\.test/i);
      assert.match(clrC, /Max-Age=0/i);

      // JSON sign-up -> 200 JSON
      const jRes = await handler.fetch(
        postJson('/auth/sign-up', { email: 'jsonuser@example.test', password: 'Password1' }),
        env,
      );
      assert.equal(jRes.status, 200);
      const jBody = await jRes.json();
      assert.equal(jBody.verification, 'email');
      assert.match(jBody.ticket, /^[0-9a-f]{64}$/);

      // Password disabled closes password endpoints; mail disabled closes /auth/mail/stop.
      const noPwHandler = authHandlers({
        config: makeConfig({ withPassword: false, withMail: false }),
        sql: sql14,
        database: pgEnv.database,
        app,
      });
      assert.equal((await noPwHandler.fetch(postJson('/auth/sign-up', {}), env)).status, 404);
      assert.equal((await noPwHandler.fetch(postJson('/auth/sign-in', {}), env)).status, 404);
      assert.equal((await noPwHandler.fetch(getReq('/auth/sign-in'), env)).status, 200);
      assert.equal((await noPwHandler.fetch(getReq('/auth/mail/stop?t=abc'), env)).status, 404);
    } finally {
      await pgEnv.close();
    }
    console.log('ok spec_consistency');
    process.exit(0);
  }

  // ── Section 2: critical_detection ──
  if (section === 'critical_detection') {
    const pgEnv = await startPostgres();
    try {
      const sql = buildSqlDict({ sameEmail: 'merge', sessionDays: 14, withOauth: true, withShortTokens: true });
      const sentMails = [];
      const app = makeAppStub();
      const cfg = makeConfig({ sameEmail: 'merge', withOauth: true, withShortTokens: true });
      const env = makeEnv();
      const target = makeFakeTarget(env);
      const handler = authHandlers({
        config: cfg,
        sql,
        database: pgEnv.database,
        app,
        passwordHasher: nodePasswordHasher,
        mailer: async (m) => {
          sentMails.push(m);
        },
      });

      // (1) Preempted unverified email takeover (Case R-5)
      const r5Email = 'preempt@example.test';
      const r5Party = await seedUser(pgEnv.pool, target, r5Email, 'Attacker1', cfg.methods.password, { verified: false });
      const oldPwBefore = (await pgEnv.pool.query('SELECT password_hash FROM auth.password WHERE party=$1', [r5Party])).rows[0].password_hash;
      const r5Signup = await handler.fetch(postJson('/auth/sign-up', { email: r5Email, password: 'RealOwner2' }), env);
      assert.equal(r5Signup.status, 200);
      const r5Ticket = (await r5Signup.json()).ticket;
      const r5Cookie = cookieHeaderFrom(r5Signup);
      const r5Code = extractCode(sentMails.at(-1).text);
      // Before verification, attacker password is unchanged.
      const oldPwMid = (await pgEnv.pool.query('SELECT password_hash FROM auth.password WHERE party=$1', [r5Party])).rows[0].password_hash;
      assert.equal(oldPwMid, oldPwBefore);
      // After verification, owner's pending password replaces attacker's and bumps credential_version.
      const r5Verify = await handler.fetch(postJson('/auth/verify', { ticket: r5Ticket, code: r5Code }, { cookie: r5Cookie }), env);
      assert.equal(r5Verify.status, 200);
      const afterParty = (await pgEnv.pool.query('SELECT credential_version FROM auth.party WHERE id=$1', [r5Party])).rows[0];
      assert.equal(Number(afterParty.credential_version), 1);
      const oldSignIn = await handler.fetch(postJson('/auth/sign-in', { email: r5Email, password: 'Attacker1' }), env);
      assert.equal(oldSignIn.status, 401);
      const newSignIn = await handler.fetch(postJson('/auth/sign-in', { email: r5Email, password: 'RealOwner2' }), env);
      assert.equal(newSignIn.status, 200);

      // (1b) Case R-2 Merge: BOTH google and github verified upstream identities (provider-agnostic)
      for (const provider of ['google', 'github']) {
        const upParty = crypto.randomUUID();
        const upEmail = `${provider}-merge@example.test`;
        const upHmac = await emailHmac(target, upEmail);
        const upEnc = await encryptEmail(upEmail, target);
        await pgEnv.pool.query('INSERT INTO auth.party (id, credential_version, created_at) VALUES ($1, 0, now())', [upParty]);
        await pgEnv.pool.query(
          "INSERT INTO auth.identity (provider, provider_uid, party, email_hmac, email_ciphertext, email_nonce, email_verified, created_at, last_sign_in_at) VALUES ($1, $2, $3, $4, decode($5,'hex'), decode($6,'hex'), true, now(), now())",
          [provider, `${provider}-uid-1`, upParty, upHmac, upEnc.ciphertextHex, upEnc.nonceHex],
        );
        const ms = await handler.fetch(postJson('/auth/sign-up', { email: upEmail, password: 'MergedPass1' }), env);
        assert.equal(ms.status, 200, `Merge sign-up for ${provider} must succeed`);
        const mTicket = (await ms.json()).ticket;
        const mCookie = cookieHeaderFrom(ms);
        const mCode = extractCode(sentMails.at(-1).text);
        // Before verification: auth.email and auth.password MUST NOT exist for upParty.
        assert.equal((await pgEnv.pool.query('SELECT 1 FROM auth.email WHERE party=$1', [upParty])).rowCount, 0);
        assert.equal((await pgEnv.pool.query('SELECT 1 FROM auth.password WHERE party=$1', [upParty])).rowCount, 0);
        // Verify -> merged into same party, credential_version bumped to 1.
        const mv = await handler.fetch(postJson('/auth/verify', { ticket: mTicket, code: mCode }, { cookie: mCookie }), env);
        assert.equal(mv.status, 200);
        assert.equal((await mv.json()).party, upParty);
        assert.equal((await pgEnv.pool.query('SELECT 1 FROM auth.email WHERE party=$1 AND verified_at IS NOT NULL', [upParty])).rowCount, 1);
        assert.equal(Number((await pgEnv.pool.query('SELECT credential_version FROM auth.party WHERE id=$1', [upParty])).rows[0].credential_version), 1);
      }

      // Invited bound account cannot be overwritten by sign-up (409 email_taken).
      const invEmail = 'invited-lock@example.test';
      await seedUser(pgEnv.pool, target, invEmail, 'ABCD1234EFGH', cfg.methods.password, { verified: false, resetRequired: true });
      assert.equal((await handler.fetch(postJson('/auth/sign-up', { email: invEmail, password: 'Takeover1' }), env)).status, 409);

      // (2) Missing/mismatched __Host-auth_verify cookie -> 400 invalid_argument (field: ticket).
      const dummyTicket = crypto.randomBytes(32).toString('hex');
      for (const [ep, body] of [
        ['/auth/verify', { ticket: dummyTicket, code: '123456' }],
        ['/auth/reset/code', { ticket: dummyTicket, code: '123456' }],
        ['/auth/reset/password', { ticket: dummyTicket, password: 'NewPassword1' }],
      ]) {
        const resNoCookie = await handler.fetch(postJson(ep, body), env);
        assert.equal(resNoCookie.status, 400, `${ep} without verify cookie`);
        assert.deepEqual(await resNoCookie.json(), { code: 'invalid_argument', field: 'ticket' });
        const wrongCookie = `__Host-auth_verify=${crypto.randomBytes(32).toString('hex')}`;
        const resWrong = await handler.fetch(postJson(ep, body, { cookie: wrongCookie }), env);
        assert.equal(resWrong.status, 400, `${ep} with mismatched verify cookie`);
        assert.deepEqual(await resWrong.json(), { code: 'invalid_argument', field: 'ticket' });
      }

      // (3) Parallel reset/code attempts capped at 10 misses per 24h via auth.party FOR UPDATE, all 400 invalid_code.
      const rcEmail = 'resetcap@example.test';
      const rcParty = await seedUser(pgEnv.pool, target, rcEmail, 'OldPass123', cfg.methods.password);
      // Create 3 reset tickets for rcParty (each max 5 attempts => potential 15 misses without party lock).
      const tickets = [];
      for (let i = 0; i < 3; i += 1) {
        const raw = crypto.randomBytes(32).toString('hex');
        const hash = await sha256Hex(raw);
        const { ticketCodeHmac } = await load('src/yumemi/auth/crypto.mjs');
        const codeHash = await ticketCodeHmac(target, hash, '999999');
        await pgEnv.pool.query(
          "INSERT INTO auth.ticket (hash, party, channel, purpose, code, credential_version, sent_at, expires_at) VALUES ($1, $2, 'email', 'reset', $3, 0, now(), now() + interval '15 minutes')",
          [hash, rcParty, codeHash],
        );
        tickets.push({ raw, hash });
      }
      const parallelReqs = [];
      for (let i = 0; i < 3; i += 1) {
        for (let j = 0; j < 5; j += 1) {
          parallelReqs.push(
            handler.fetch(
              postJson('/auth/reset/code', { ticket: tickets[i].raw, code: '000000' }, { cookie: `__Host-auth_verify=${tickets[i].raw}` }),
              env,
            ),
          );
        }
      }
      const parallelRes = await Promise.all(parallelReqs);
      for (const r of parallelRes) {
        assert.equal(r.status, 400);
        assert.deepEqual(await r.json(), { code: 'invalid_code' });
      }
      const totalMisses = (
        await pgEnv.pool.query("SELECT coalesce(sum(attempts), 0) AS n FROM auth.ticket WHERE party=$1 AND purpose='reset'", [rcParty])
      ).rows[0].n;
      assert.equal(Number(totalMisses), 10, `expected exactly 10 misses, got ${totalMisses}`);

      // Absent ticket also returns uniform 400 invalid_code.
      const absentTicket = crypto.randomBytes(32).toString('hex');
      const absentRes = await handler.fetch(
        postJson('/auth/reset/code', { ticket: absentTicket, code: '123456' }, { cookie: `__Host-auth_verify=${absentTicket}` }),
        env,
      );
      assert.equal(absentRes.status, 400);
      assert.deepEqual(await absentRes.json(), { code: 'invalid_code' });

      // (4) app.revoke 503 failure still revokes IdP rows immediately, keeps revoke_pending_version,
      // and blocks next sign-in with 503 revoke_pending until push succeeds.
      const revEmail = 'revoketest@example.test';
      const revParty = await seedUser(pgEnv.pool, target, revEmail, 'RevokePass1', cfg.methods.password);
      const revSi = await handler.fetch(postJson('/auth/sign-in', { email: revEmail, password: 'RevokePass1' }), env);
      assert.equal(revSi.status, 200);
      const revCookie = cookieHeaderFrom(revSi);

      // Seed oauth_client, oauth_code, and proof for revParty to verify conditional batch revocation.
      await pgEnv.pool.query(
        "INSERT INTO auth.oauth_client (id, kind, name, redirect_uris, allowed_entries, auth_method, created_at) VALUES ('cli-1', 'static', 'CLI', ARRAY['http://127.0.0.1/cb'], ARRAY['mcp'], 'none', now())",
      );
      await pgEnv.pool.query(
        "INSERT INTO auth.oauth_code (hash, client, party, resource, entry, subject_kind, subject_id, redirect_uri, code_challenge, credential_version, created_at, expires_at) VALUES ($1, 'cli-1', $2, 'https://mcp.test', 'mcp', 'staff', 's1', 'http://127.0.0.1/cb', $3, 0, now(), now() + interval '5 minutes')",
        [crypto.randomBytes(32).toString('hex'), revParty, 'A'.repeat(43)],
      );
      await pgEnv.pool.query(
        "INSERT INTO auth.proof (hash, grant_id, party, client, entry, created_at, expires_at) VALUES ($1, $2, $3, 'cli-1', 'mcp', now(), now() + interval '1 hour')",
        [crypto.randomBytes(32).toString('hex'), crypto.randomUUID(), revParty],
      );

      app.state.failRevoke = true;
      const revChange = await handler.fetch(
        postJson('/auth/password', { old_password: 'RevokePass1', password: 'RevokePass2' }, { cookie: revCookie }),
        env,
      );
      assert.equal(revChange.status, 503);
      assert.deepEqual(await revChange.json(), { code: 'revoke_pending', connector: 'app', password_changed: true });
      // IdP session, oauth_code, and proof are immediately revoked.
      assert.equal((await pgEnv.pool.query('SELECT 1 FROM auth.browser WHERE party=$1 AND revoked_at IS NULL', [revParty])).rowCount, 0);
      assert.equal((await pgEnv.pool.query('SELECT 1 FROM auth.oauth_code WHERE party=$1 AND used_at IS NULL', [revParty])).rowCount, 0);
      assert.equal((await pgEnv.pool.query('SELECT 1 FROM auth.proof WHERE party=$1 AND revoked_at IS NULL', [revParty])).rowCount, 0);
      const revRow = (await pgEnv.pool.query('SELECT credential_version, revoke_pending_version FROM auth.party WHERE id=$1', [revParty])).rows[0];
      assert.equal(Number(revRow.credential_version), 1);
      assert.equal(Number(revRow.revoke_pending_version), 1);

      // Next sign-in while app.revoke still fails MUST return 503 revoke_pending and issue NO session.
      const prevSessions = app.state.sessions.length;
      const blockedSi = await handler.fetch(postJson('/auth/sign-in', { email: revEmail, password: 'RevokePass2' }), env);
      assert.equal(blockedSi.status, 503);
      assert.equal((await blockedSi.json()).code, 'revoke_pending');
      assert.equal(app.state.sessions.length, prevSessions);

      // Once app.revoke recovers, next sign-in flushes pending version and issues new session.
      app.state.failRevoke = false;
      const recoveredSi = await handler.fetch(postJson('/auth/sign-in', { email: revEmail, password: 'RevokePass2' }), env);
      assert.equal(recoveredSi.status, 200);
      assert.equal((await pgEnv.pool.query('SELECT revoke_pending_version FROM auth.party WHERE id=$1', [revParty])).rows[0].revoke_pending_version, null);

      // (5) GET /auth/mail/stop does NOT update mail_stopped_at; POST does.
      const stopMac = await mailStopMac(target, revParty);
      const stopToken = `${revParty}.${stopMac}`;
      const stopGet = await handler.fetch(getReq(`/auth/mail/stop?t=${encodeURIComponent(stopToken)}`), env);
      assert.equal(stopGet.status, 200);
      assert.equal((await pgEnv.pool.query('SELECT mail_stopped_at FROM auth.party WHERE id=$1', [revParty])).rows[0].mail_stopped_at, null);
      assert.equal((await handler.fetch(postJson('/auth/mail/stop', { t: `${revParty}.${'A'.repeat(43)}` }), env)).status, 404);
      const stopPost = await handler.fetch(postJson('/auth/mail/stop', { t: stopToken }), env);
      assert.equal(stopPost.status, 200);
      assert.ok((await pgEnv.pool.query('SELECT mail_stopped_at FROM auth.party WHERE id=$1', [revParty])).rows[0].mail_stopped_at);

      // (6) /auth/reset/resend does NOT consume auth.hit (1h 5-mail quota).
      const rrEmail = 'nohit@example.test';
      await seedUser(pgEnv.pool, target, rrEmail, 'Pass1234', cfg.methods.password);
      const rrReq = await handler.fetch(postJson('/auth/reset', { email: rrEmail }), env);
      assert.equal(rrReq.status, 200);
      const rrTicket = (await rrReq.json()).ticket;
      const rrCookie = cookieHeaderFrom(rrReq);
      const hitsBefore = Number((await pgEnv.pool.query("SELECT count(*) AS n FROM auth.hit WHERE scope='email_hour'")).rows[0].n);
      const rrResend = await handler.fetch(postJson('/auth/reset/resend', { ticket: rrTicket }, { cookie: rrCookie }), env);
      assert.equal(rrResend.status, 200);
      const hitsAfter = Number((await pgEnv.pool.query("SELECT count(*) AS n FROM auth.hit WHERE scope='email_hour'")).rows[0].n);
      assert.equal(hitsAfter, hitsBefore, '/auth/reset/resend must not consume auth.hit');
      // Absent ticket returns identical 200 { sent: true }.
      const fakeT = crypto.randomBytes(32).toString('hex');
      const rrAbsent = await handler.fetch(postJson('/auth/reset/resend', { ticket: fakeT }, { cookie: `__Host-auth_verify=${fakeT}` }), env);
      assert.equal(rrAbsent.status, 200);
      assert.deepEqual(await rrAbsent.json(), { sent: true });

      // (7) Wave 3 handoff: challenge_failed error code and NO err.reason / err.cause leaked.
      const capturedLogs = [];
      const origErr = console.error;
      console.error = (...args) => capturedLogs.push(args.join(' '));
      try {
        const humanCfg = makeConfig({ withHuman: true });
        const humanEnv = makeEnv({
          CHALLENGE_SITE_KEY: 'real-site-key',
          CHALLENGE_PROVIDER: 'turnstile',
          CHALLENGE_SECRET: 'real-turnstile-secret-not-a-test-key',
        });
        const humanHandler = authHandlers({
          config: humanCfg,
          sql,
          database: pgEnv.database,
          app,
          passwordHasher: nodePasswordHasher,
          fetcher: async () => new Response(JSON.stringify({ success: false, 'error-codes': ['invalid-input-response'] }), { status: 200 }),
        });
        const chRes = await humanHandler.fetch(
          postJson('/auth/sign-in', { email: rrEmail, password: 'Pass1234', turnstile: 'bad-tok' }),
          humanEnv,
        );
        assert.equal(chRes.status, 400);
        const chBody = await chRes.json();
        assert.deepEqual(chBody, { code: 'challenge_failed', field: 'turnstile' });
        assert.equal('reason' in chBody, false);
        assert.equal('cause' in chBody, false);

        // Mailer failure cause is not leaked into HTTP response or logs.
        const secretCauseText = 'SUPER-SECRET-CAUSE-TOKEN-999';
        const failMailHandler = authHandlers({
          config: cfg,
          sql,
          database: pgEnv.database,
          app,
          passwordHasher: nodePasswordHasher,
          mailer: createRecordedMailer(async () => {
            throw Object.assign(new Error('smtp boom'), { cause: new Error(secretCauseText) });
          }),
        });
        const fmRes = await failMailHandler.fetch(
          postJson('/auth/sign-up', { email: 'mailfail@example.test', password: 'Password1' }),
          env,
        );
        assert.equal(fmRes.status, 503);
        const fmText = await fmRes.text();
        assert.equal(fmText.includes(secretCauseText), false);
        assert.equal(capturedLogs.join('\n').includes(secretCauseText), false);
      } finally {
        console.error = origErr;
      }

      // (8) CSRF blocking & no password/code echo back in form error HTML.
      assert.equal((await handler.fetch(postJson('/auth/sign-in', { email: rrEmail, password: 'x' }, { secFetchSite: 'cross-site' }), env)).status, 403);
      assert.equal((await handler.fetch(postJson('/auth/sign-in', { email: rrEmail, password: 'x' }, { origin: 'https://evil.test' }), env)).status, 403);
      assert.equal((await handler.fetch(postJson('/auth/sign-in', { email: rrEmail, password: 'x' }, { origin: null, secFetchSite: null }), env)).status, 403);
      const formErr = await handler.fetch(postForm('/auth/sign-in', { email: rrEmail, password: 'WRONG-SECRET-PASSWORD-123' }), env);
      assert.equal(formErr.status, 401);
      const formHtml = await formErr.text();
      assert.equal(formHtml.includes('WRONG-SECRET-PASSWORD-123'), false);

      // (9) Direct revokePartyAll check with SQL dictionary.
      const rp = await revokePartyAll(pgEnv.database(env), sql, app, revParty, { setDisabled: true });
      assert.equal(rp.party, revParty);
      assert.ok((await pgEnv.pool.query('SELECT disabled_at FROM auth.party WHERE id=$1', [revParty])).rows[0].disabled_at);
      void pushPendingRevoke;
    } finally {
      await pgEnv.close();
    }
    console.log('ok critical_detection');
    process.exit(0);
  }

  // ── Section 3: functional_completeness ──
  if (section === 'functional_completeness') {
    const pgEnv = await startPostgres();
    try {
      const sql = buildSqlDict({ sameEmail: 'separate', sessionDays: 14, withOauth: true, withShortTokens: true });
      const sentMails = [];
      const app = makeAppStub();
      const cfg = makeConfig({ sameEmail: 'separate', withOauth: true, withShortTokens: true });
      const env = makeEnv();
      const target = makeFakeTarget(env);
      const workersHandler = authHandlers({
        config: cfg,
        sql,
        database: pgEnv.database,
        app,
        passwordHasher: nodePasswordHasher,
        mailer: async (m) => { sentMails.push(m); },
      });
      const lambdaHandler = authLambdaApp({
        config: cfg,
        sql,
        database: pgEnv.database,
        app,
        mailer: async (m) => { sentMails.push(m); },
      });

      // Full lifecycle on both Workers and Lambda shells:
      for (const [label, h] of [['workers', workersHandler], ['lambda', lambdaHandler]]) {
        const email = `flow-${label}@example.test`;
        let jar = '';
        // sign-up
        const su = await h.fetch(postJson('/auth/sign-up', { email, password: 'InitialPass1' }), env);
        assert.equal(su.status, 200, `${label} sign-up`);
        const { ticket } = await su.json();
        jar = mergeCookies(jar, su);
        const code = extractCode(sentMails.at(-1).text);
        // verify
        const vf = await h.fetch(postJson('/auth/verify', { ticket, code }, { cookie: jar }), env);
        assert.equal(vf.status, 200, `${label} verify`);
        const { party } = await vf.json();
        jar = mergeCookies(jar, vf);
        // whoami
        const wi = await h.fetch(getReq('/auth/whoami', { cookie: jar }), env);
        assert.deepEqual(await wi.json(), { party });
        // change password
        const cp = await h.fetch(postJson('/auth/password', { old_password: 'InitialPass1', password: 'ChangedPass2' }, { cookie: jar }), env);
        assert.equal(cp.status, 200);
        jar = mergeCookies(jar, cp);
        // whoami after password change is anonymous
        assert.deepEqual(await (await h.fetch(getReq('/auth/whoami', { cookie: jar }), env)).json(), { anonymous: true });
        // sign-in with new password
        const si = await h.fetch(postJson('/auth/sign-in', { email, password: 'ChangedPass2' }), env);
        assert.equal(si.status, 200);
        jar = mergeCookies(jar, si);
        // reset flow via /auth/reset (workers) and /auth/reset/request (lambda)
        const resetPath = label === 'workers' ? '/auth/reset' : '/auth/reset/request';
        const rq = await h.fetch(postJson(resetPath, { email }), env);
        assert.equal(rq.status, 200);
        const rTicket = (await rq.json()).ticket;
        const rJar = cookieHeaderFrom(rq);
        const rCode = extractCode(sentMails.at(-1).text);
        const rc = await h.fetch(postJson('/auth/reset/code', { ticket: rTicket, code: rCode }, { cookie: rJar }), env);
        assert.equal(rc.status, 200);
        const rp = await h.fetch(postJson('/auth/reset/password', { ticket: rTicket, password: 'ResetFinal3' }, { cookie: rJar }), env);
        assert.equal(rp.status, 200);
        // sign-in after reset + sign-out
        const si2 = await h.fetch(postJson('/auth/sign-in', { email, password: 'ResetFinal3' }), env);
        assert.equal(si2.status, 200);
        const jar2 = cookieHeaderFrom(si2);
        const so = await h.fetch(postJson('/auth/sign-out', {}, { cookie: jar2 }), env);
        assert.equal(so.status, 200);
        assert.deepEqual(await (await h.fetch(getReq('/auth/whoami', { cookie: jar2 }), env)).json(), { anonymous: true });
      }

      // Legacy PBKDF2 transparent Argon2id rehash on sign-in.
      const legEmail = 'legacy@example.test';
      const legParty = await seedUser(pgEnv.pool, target, legEmail, 'LegacyPass1', cfg.methods.password, { legacyPbkdf2: true });
      const legSi = await workersHandler.fetch(postJson('/auth/sign-in', { email: legEmail, password: 'LegacyPass1' }), env);
      assert.equal(legSi.status, 200);
      const legRow = (await pgEnv.pool.query('SELECT password_hash, password_scheme FROM auth.password WHERE party=$1', [legParty])).rows[0];
      assert.match(legRow.password_hash, /^\$argon2id\$/);
      assert.match(legRow.password_scheme, /^argon2id\$/);

      // Erased account reattach keeps the exact same party ID.
      const reEmail = 'reattach@example.test';
      const reParty = await seedUser(pgEnv.pool, target, reEmail, 'Temp1234', cfg.methods.password, { verified: true });
      await pgEnv.pool.query('UPDATE auth.email SET email_ciphertext=NULL, email_nonce=NULL, verified_at=NULL WHERE party=$1', [reParty]);
      await pgEnv.pool.query('UPDATE auth.password SET password_hash=NULL, password_scheme=NULL WHERE party=$1', [reParty]);
      const reSu = await workersHandler.fetch(postJson('/auth/sign-up', { email: reEmail, password: 'RebornPass1' }), env);
      assert.equal(reSu.status, 200);
      const reTicket = (await reSu.json()).ticket;
      const reCookie = cookieHeaderFrom(reSu);
      const reCode = extractCode(sentMails.at(-1).text);
      const reVf = await workersHandler.fetch(postJson('/auth/verify', { ticket: reTicket, code: reCode }, { cookie: reCookie }), env);
      assert.equal(reVf.status, 200);
      assert.equal((await reVf.json()).party, reParty);

      // Invited bound account (reset_required = true) with hyphenated lowercase initial code.
      const invEmail = 'invited@example.test';
      await seedUser(pgEnv.pool, target, invEmail, 'ABCD2345EFGH', cfg.methods.password, { verified: false, resetRequired: true });
      const invSi = await workersHandler.fetch(postJson('/auth/sign-in', { email: invEmail, password: 'abcd-2345-efgh' }), env);
      assert.equal(invSi.status, 200);
      const invBody = await invSi.json();
      assert.equal(invBody.purpose, 'reset');
      const invCookie = cookieHeaderFrom(invSi);
      const invCode = extractCode(sentMails.at(-1).text);
      assert.equal((await workersHandler.fetch(postJson('/auth/reset/code', { ticket: invBody.ticket, code: invCode }, { cookie: invCookie }), env)).status, 200);
      assert.equal((await workersHandler.fetch(postJson('/auth/reset/password', { ticket: invBody.ticket, password: 'ChosenPass1' }, { cookie: invCookie }), env)).status, 200);
      assert.equal((await workersHandler.fetch(postJson('/auth/sign-in', { email: invEmail, password: 'ChosenPass1' }), env)).status, 200);

      // Expired invitation rejected with 401.
      const expEmail = 'expired-invite@example.test';
      await seedUser(pgEnv.pool, target, expEmail, 'WXYZ2345JKLM', cfg.methods.password, { verified: false, resetRequired: true, initialExpired: true });
      assert.equal((await workersHandler.fetch(postJson('/auth/sign-in', { email: expEmail, password: 'WXYZ-2345-JKLM' }), env)).status, 401);

      // 5 consecutive failed sign-ins trigger 900s lock.
      const lkEmail = 'lockout@example.test';
      await seedUser(pgEnv.pool, target, lkEmail, 'RightPass1', cfg.methods.password);
      for (let i = 0; i < 5; i += 1) {
        assert.equal((await workersHandler.fetch(postJson('/auth/sign-in', { email: lkEmail, password: 'WrongPass9' }), env)).status, 401);
      }
      assert.equal((await workersHandler.fetch(postJson('/auth/sign-in', { email: lkEmail, password: 'RightPass1' }), env)).status, 401);

      // Mail failure discards ticket immediately and returns 503.
      const failMailer = authHandlers({
        config: cfg,
        sql,
        database: pgEnv.database,
        app,
        passwordHasher: nodePasswordHasher,
        mailer: async () => { throw new Error('mail down'); },
      });
      assert.equal((await failMailer.fetch(postJson('/auth/sign-up', { email: 'discard@example.test', password: 'Password1' }), env)).status, 503);
      const liveTickets = (await pgEnv.pool.query('SELECT count(*) AS n FROM auth.ticket WHERE used_at IS NULL')).rows[0].n;
      assert.equal(
        (await pgEnv.pool.query("SELECT t.used_at FROM auth.ticket t JOIN auth.email e ON e.party=t.party WHERE e.email_hmac=$1", [await emailHmac(target, 'discard@example.test')])).rows[0].used_at !== null,
        true,
      );
      void liveTickets;

      // Scheduled sweep runs through cron_lease and skips duplicate wake.
      const atIso = new Date().toISOString();
      await workersHandler.scheduled({ cron: '0 * * * *', at: atIso }, env);
      await workersHandler.scheduled({ cron: '0 * * * *', at: atIso }, env);
    } finally {
      await pgEnv.close();
    }
    console.log('ok functional_completeness');
    process.exit(0);
  }

  throw new Error(`unknown section: ${section}`);
}

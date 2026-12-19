// test/yumemi_auth_f8_check.mjs
// F8 検証: 仕様整合性 / Critical 検出性 / 機能充足性
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = process.cwd();
let modsPromise = null;
function loadMods() {
  if (!modsPromise) {
    modsPromise = Promise.all([
      import(pathToFileURL(path.join(root, 'src/yumemi/auth/mail.mjs')).href),
      import(pathToFileURL(path.join(root, 'src/yumemi/server/aws/ses.mjs')).href),
      import(pathToFileURL(path.join(root, 'src/yumemi/auth/guard.mjs')).href),
      import(pathToFileURL(path.join(root, 'src/yumemi/auth/sweep.mjs')).href),
      import(pathToFileURL(path.join(root, 'src/yumemi/auth/crypto.mjs')).href),
    ]).then(([mail, ses, guard, sweep, crypto]) => ({
      ...mail,
      ...ses,
      ...guard,
      ...sweep,
      ...crypto,
    }));
  }
  return modsPromise;
}

function makeTarget(vars = {}, secrets = {}) {
  return {
    vars(name) {
      return Object.hasOwn(vars, name) ? vars[name] : undefined;
    },
    async secret(name) {
      if (!Object.hasOwn(secrets, name)) throw new Error(`missing secret: ${name}`);
      return secrets[name];
    },
  };
}

const VALID_SECRETS = {
  EMAIL_HMAC: 'test-email-hmac-secret-0123456789ab',
  PHONE_HMAC: 'test-phone-hmac-secret-0123456789ab',
  TURNSTILE_SECRET: '0x4AAAAAArealTurnstileSecretKey0000',
  RECAPTCHA_SECRET: '6LerealRecaptchaSecretKey000000000',
};

const TEST_SQL = {
  'auth/day_budget_ensure': 'day_budget_ensure',
  'auth/day_budget_lock': 'day_budget_lock',
  'auth/day_budget_peek': 'day_budget_peek',
  'auth/day_budget_take': 'day_budget_take',
  'auth/hit_take': 'hit_take',
  'auth/cron_lease_take': 'cron_lease_take',
  'auth/sweep_tickets': 'sweep_tickets',
  'auth/sweep_browsers': 'sweep_browsers',
  'auth/sweep_upstream_states': 'sweep_upstream_states',
  'auth/sweep_hits': 'sweep_hits',
  'auth/sweep_day_budgets': 'sweep_day_budgets',
  'auth/sweep_system_nonces': 'sweep_system_nonces',
  'auth/sweep_cron_leases': 'sweep_cron_leases',
  'auth/sweep_oauth_codes': 'sweep_oauth_codes',
  'auth/sweep_oauth_dcr_clients': 'sweep_oauth_dcr_clients',
  'auth/sweep_access_codes': 'sweep_access_codes',
  'auth/sweep_proofs': 'sweep_proofs',
  'auth/sweep_mints': 'sweep_mints',
  'auth/sweep_viewer_codes': 'sweep_viewer_codes',
};

// RFC 2047 Base64 encoded-word 復号ヘルパー
function decodeRfc2047(headerValue) {
  const unfolded = headerValue.replace(/\r\n[ \t]+/g, '');
  const parts = [];
  const re = /=\?UTF-8\?B\?([A-Za-z0-9+/=]+)\?=/g;
  let last = 0;
  let match;
  while ((match = re.exec(unfolded)) !== null) {
    if (match.index > last) {
      parts.push(Buffer.from(unfolded.slice(last, match.index), 'utf8'));
    }
    const chunk = Buffer.from(match[1], 'base64');
    // UTF-8 として厳密復号し、マルチバイト文字の途中分断を検出する
    new TextDecoder('utf-8', { fatal: true }).decode(chunk);
    parts.push(chunk);
    last = re.lastIndex;
  }
  if (last < unfolded.length) {
    parts.push(Buffer.from(unfolded.slice(last), 'utf8'));
  }
  return Buffer.concat(parts).toString('utf8');
}

// guard.mjs 用のインメモリ擬似 Auth DB
function createGuardDb() {
  const budgets = new Map(); // `${day}:${kind}` -> used
  const hits = []; // { id, scope, key_hmac, atMs }
  let nextHitId = 1;

  function exec(sql, params) {
    if (sql === 'day_budget_ensure') {
      const key = `${params[0]}:${params[1]}`;
      if (!budgets.has(key)) budgets.set(key, 0);
      return [];
    }
    if (sql === 'day_budget_lock') {
      const key = `${params[0]}:${params[1]}`;
      return budgets.has(key) ? [{ used: budgets.get(key) }] : [];
    }
    if (sql === 'day_budget_peek') {
      const key = `${params[0]}:${params[1]}`;
      return [{ used: budgets.get(key) ?? 0 }];
    }
    if (sql === 'day_budget_take') {
      const [day, kind, budget, ratio] = params;
      const key = `${day}:${kind}`;
      const used = budgets.get(key) ?? 0;
      if (used * 100 < budget * ratio) {
        budgets.set(key, used + 1);
        return [{ used: used + 1 }];
      }
      return [];
    }
    if (sql === 'hit_take') {
      assert.equal(params.length, 5, 'auth/hit_take must receive exactly 5 arguments');
      const [scope, keyHmac, nowIso, windowSeconds, limit] = params;
      const nowMs = Date.parse(nowIso);
      const cutoff = nowMs - windowSeconds * 1000;
      for (let i = hits.length - 1; i >= 0; i -= 1) {
        const h = hits[i];
        if (h.scope === scope && h.key_hmac === keyHmac && h.atMs <= cutoff) {
          hits.splice(i, 1);
        }
      }
      const active = hits.filter(
        (h) => h.scope === scope && h.key_hmac === keyHmac && h.atMs > cutoff,
      ).length;
      if (active < limit) {
        const id = nextHitId++;
        hits.push({ id, scope, key_hmac: keyHmac, atMs: nowMs });
        return [{ id }];
      }
      return [];
    }
    throw new Error(`unexpected sql: ${sql}`);
  }

  return {
    budgets,
    hits,
    async query(sql, params) {
      return exec(sql, params);
    },
    async transaction(statements) {
      return statements.map((st) => exec(st.sql, st.params));
    },
  };
}

// sweep.mjs 用のインメモリ擬似 Auth DB
function createSweepDb(retentionDays = 31) {
  const leases = new Set();
  const tables = {
    tickets: [],
    browsers: [],
    upstream_states: [],
    hits: [],
    day_budgets: [],
    system_nonces: [],
    cron_leases: [],
    oauth_codes: [],
    oauth_clients: [],
    access_codes: [],
    proofs: [],
    mints: [],
    viewer_codes: [],
  };
  const executedKeys = [];
  const DAY = 86400 * 1000;
  const HOUR = 3600 * 1000;
  const MIN = 60 * 1000;

  return {
    tables,
    leases,
    executedKeys,
    async query(sql, params, key) {
      const atMs = Date.parse(params[0]);
      if (sql === 'cron_lease_take') {
        const [cron, atIso] = params;
        const leaseKey = `${cron}|${atIso}`;
        if (leases.has(leaseKey)) return [];
        leases.add(leaseKey);
        tables.cron_leases.push({ cron, at: Date.parse(atIso) });
        return [{ '?column?': 1 }];
      }
      executedKeys.push(key);
      if (sql === 'sweep_tickets') {
        tables.tickets = tables.tickets.filter((r) => r.expires_at >= atMs - DAY);
      } else if (sql === 'sweep_browsers') {
        tables.browsers = tables.browsers.filter((r) => r.expires_at >= atMs - DAY);
      } else if (sql === 'sweep_upstream_states') {
        tables.upstream_states = tables.upstream_states.filter((r) => r.expires_at >= atMs - DAY);
      } else if (sql === 'sweep_hits') {
        tables.hits = tables.hits.filter((r) => r.at >= atMs - 2 * HOUR);
      } else if (sql === 'sweep_day_budgets') {
        const cutoff = new Date(atMs - 14 * DAY).toISOString().slice(0, 10);
        tables.day_budgets = tables.day_budgets.filter((r) => r.day >= cutoff);
      } else if (sql === 'sweep_system_nonces') {
        tables.system_nonces = tables.system_nonces.filter((r) => r.at >= atMs - 10 * MIN);
      } else if (sql === 'sweep_cron_leases') {
        tables.cron_leases = tables.cron_leases.filter((r) => r.at >= atMs - 7 * DAY);
      } else if (sql === 'sweep_oauth_codes') {
        tables.oauth_codes = tables.oauth_codes.filter((r) => r.expires_at >= atMs - DAY);
      } else if (sql === 'sweep_oauth_dcr_clients') {
        tables.oauth_clients = tables.oauth_clients.filter((r) => {
          if (r.kind !== 'dcr') return true;
          const oldEnough = r.created_at < atMs - 24 * HOUR;
          const stale = r.last_used_at === null || r.last_used_at < atMs - retentionDays * DAY;
          return !(oldEnough && stale);
        });
      } else if (sql === 'sweep_access_codes') {
        tables.access_codes = tables.access_codes.filter((r) => r.expires_at >= atMs - DAY);
      } else if (sql === 'sweep_proofs') {
        tables.proofs = tables.proofs.filter((r) => r.expires_at >= atMs - retentionDays * DAY);
      } else if (sql === 'sweep_mints') {
        tables.mints = tables.mints.filter((r) => r.at >= atMs - 90 * DAY);
      } else if (sql === 'sweep_viewer_codes') {
        tables.viewer_codes = tables.viewer_codes.filter((r) => r.expires_at >= atMs - DAY);
      } else {
        throw new Error(`unexpected sweep sql: ${sql}`);
      }
      return [];
    },
  };
}

async function runCase(fn) {
  try {
    await fn();
    return '';
  } catch (err) {
    return err instanceof Error ? err.stack || err.message : String(err);
  }
}

// ── 1. 仕様整合性 ───────────────────────────────────────────────────────────

export function check_spec_consistency() {
  return runCase(async () => {
    const {
      encodeRfc2047Text,
      formatRfc5322Address,
      extractEnvelopeAddress,
      buildMimeMessage,
      sendSesEmail,
      createLambdaSesSender,
      zoneDay,
    } = await loadMods();

    // mail.mjs にトップレベル静的 import 'cloudflare:email' が無いこと
    const mailSrc = fs.readFileSync(path.join(root, 'src/yumemi/auth/mail.mjs'), 'utf8');
    assert.equal(
      /^\s*import\b[^;\n]*['"]cloudflare:email['"]/m.test(mailSrc),
      false,
      'mail.mjs must not statically import cloudflare:email',
    );
    assert.match(mailSrc, /await\s+import\(['"]cloudflare:email['"]\)/);

    // 日本語長文 Subject(サロゲートペア絵文字含む)の RFC 2047 境界分割 & 完全一致復号
    const longJaSubject =
      '【重要なお知らせ】アカウントの確認コードをお送りします🔐ご本人様確認のために6桁の番号をご入力ください。有効期限は15分間です。';
    const encodedSubject = encodeRfc2047Text(longJaSubject);
    assert.ok(encodedSubject.includes('\r\n '), 'long Japanese subject must fold with CRLF + space');
    for (const word of encodedSubject.split('\r\n ')) {
      assert.ok(word.startsWith('=?UTF-8?B?') && word.endsWith('?='));
      assert.ok(word.length <= 75, `encoded-word exceeds RFC 2047 75-char limit: ${word.length}`);
    }
    assert.equal(decodeRfc2047(encodedSubject), longJaSubject);

    // 短い ASCII Subject はそのまま返す
    assert.equal(encodeRfc2047Text('Your verification code'), 'Your verification code');
    // '=?' を含む ASCII Subject は encoded-word 化する
    const trickyAscii = '=?fake?= test';
    assert.equal(decodeRfc2047(encodeRfc2047Text(trickyAscii)), trickyAscii);

    // 表示名付き From (日本語 / ASCII / 素アドレス)
    const jaFrom = 'ゆめみ認証サービス公式サポート窓口 <no-reply@example.test>';
    const formattedJaFrom = formatRfc5322Address(jaFrom);
    assert.match(formattedJaFrom, /^=\?UTF-8\?B\?[\s\S]+\?=\s+<no-reply@example\.test>$/);
    const jaFromNamePart = formattedJaFrom.replace(/\s+<no-reply@example\.test>$/, '');
    for (const word of jaFromNamePart.split('\r\n ')) {
      assert.ok(word.startsWith('=?UTF-8?B?') && word.endsWith('?='));
      assert.ok(word.length <= 75, `From encoded-word exceeds 75 chars: ${word.length}`);
    }
    assert.equal(decodeRfc2047(jaFromNamePart), 'ゆめみ認証サービス公式サポート窓口');
    assert.equal(extractEnvelopeAddress(jaFrom), 'no-reply@example.test');
    assert.equal(formatRfc5322Address('Dleam <contact@dleam.io>'), '"Dleam" <contact@dleam.io>');
    // atext 外の ASCII 表示名は quoted-string に包み、`,` で宛名が割れないこと
    assert.equal(formatRfc5322Address('Acme, Inc. <a@b.test>'), '"Acme, Inc." <a@b.test>');
    assert.equal(formatRfc5322Address('no-reply@musearch.jp'), 'no-reply@musearch.jp');

    // RFC 5322 MIME 生成と本文 Base64 復号
    const bodyText = '確認コード: 123456\n15 分のあいだ有効です。\n心当たりが無ければ破棄してください。';
    const mime = buildMimeMessage({
      from: jaFrom,
      to: 'alice@example.test',
      subject: longJaSubject,
      text: bodyText,
      date: new Date('2026-12-20T00:00:00Z'),
      id: 'msg-1',
    });
    assert.match(mime, /Message-ID: <msg-1@example\.test>\r\n/);
    assert.match(mime, /MIME-Version: 1\.0\r\n/);
    assert.match(mime, /Content-Type: text\/plain; charset=UTF-8\r\n/);
    assert.match(mime, /Content-Transfer-Encoding: base64\r\n/);
    const [, b64Body] = mime.split('\r\n\r\n');
    const decodedBody = Buffer.from(b64Body.replace(/\r\n/g, ''), 'base64').toString('utf8');
    assert.equal(decodedBody, bodyText.replace(/\n/g, '\r\n'));

    // Lambda SES v2: URL・SigV4 Authorization ヘッダ(service=ses)・JSON ボディ・SES_REGION 優先
    const captured = [];
    const fakeFetch = async (url, init) => {
      captured.push({ url, init });
      return new Response(JSON.stringify({ MessageId: 'ses-msg-001' }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      });
    };
    const creds = {
      keyId: 'AKIAIOSFODNN7EXAMPLE',
      secret: 'wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY',
      region: 'us-east-1',
      fetch: fakeFetch,
      now: () => new Date('2026-12-20T01:02:03Z'),
    };
    const sesResult = await sendSesEmail(
      {
        from: 'Dleam <contact@dleam.io>',
        to: 'bob@example.test',
        subject: '確認コード',
        text: 'コードは 999888 です。',
      },
      { creds, sesRegion: 'ap-northeast-1' },
    );
    assert.deepEqual(sesResult, { messageId: 'ses-msg-001' });
    assert.equal(captured.length, 1);
    assert.equal(
      captured[0].url,
      'https://email.ap-northeast-1.amazonaws.com/v2/email/outbound-emails',
    );
    assert.equal(captured[0].init.method, 'POST');
    assert.match(
      captured[0].init.headers.authorization,
      /^AWS4-HMAC-SHA256 Credential=AKIAIOSFODNN7EXAMPLE\/20261220\/ap-northeast-1\/ses\/aws4_request, SignedHeaders=/,
    );
    assert.equal(captured[0].init.headers['content-type'], 'application/json; charset=utf-8');
    assert.deepEqual(JSON.parse(captured[0].init.body), {
      FromEmailAddress: '"Dleam" <contact@dleam.io>',
      Destination: { ToAddresses: ['bob@example.test'] },
      Content: {
        Simple: {
          Subject: { Data: '確認コード', Charset: 'UTF-8' },
          Body: { Text: { Data: 'コードは 999888 です。', Charset: 'UTF-8' } },
        },
      },
    });

    // SES_REGION 未設定時は creds.region (AWS_REGION) へフォールバック
    await sendSesEmail(
      { from: 'a@b.test', to: 'c@d.test', subject: 'hi', text: 'hello' },
      { creds, sesRegion: '   ' },
    );
    assert.equal(
      captured[1].url,
      'https://email.us-east-1.amazonaws.com/v2/email/outbound-emails',
    );
    assert.match(captured[1].init.headers.authorization, /\/us-east-1\/ses\/aws4_request,/);

    // createLambdaSesSender の env 解決
    const origFetch = globalThis.fetch;
    globalThis.fetch = fakeFetch;
    try {
      const sender = createLambdaSesSender(
        {
          AWS_ACCESS_KEY_ID: 'AKIAEXAMPLE',
          AWS_SECRET_ACCESS_KEY: 'secret-example-key',
          AWS_REGION: 'ap-southeast-1',
        },
        makeTarget({ SES_REGION: 'eu-west-1' }),
      );
      await sender({ from: 'x@y.test', to: 'z@w.test', subject: 's', text: 't' });
      assert.equal(
        captured[2].url,
        'https://email.eu-west-1.amazonaws.com/v2/email/outbound-emails',
      );
    } finally {
      globalThis.fetch = origFetch;
    }

    // zoneDay: Asia/Tokyo と UTC の日付境界
    const boundary = Date.parse('2026-12-19T15:30:00Z');
    assert.equal(zoneDay(boundary, 'UTC'), '2026-12-19');
    assert.equal(zoneDay(boundary, 'Asia/Tokyo'), '2026-12-20');
  });
}

// ── 2. Critical 検出性 ──────────────────────────────────────────────────────

export function check_critical_detection() {
  return runCase(async () => {
    const {
      mailFuseOpen,
      countEmailHit,
      verifyHumanCheck,
      resolveHumanWidgetConfig,
      HUMAN_GATES,
      sanitizeMailFailure,
      createRecordedMailer,
      validateFromAddress,
      sendWorkersEmail,
      verifyMailStopToken,
      createMailStopUrl,
      zoneDay,
    } = await loadMods();

    const baseConfig = {
      mail: { binding: 'MAIL', fromEnv: 'MAIL_FROM', dailyBudget: 10, zone: 'Asia/Tokyo' },
      human: {
        on: [...HUMAN_GATES],
        siteKeyEnv: 'CHALLENGE_SITE_KEY',
        secretEnv: 'CHALLENGE_SECRET',
        providerEnv: 'CHALLENGE_PROVIDER',
        field: 'turnstile',
      },
    };
    const nowMs = Date.parse('2026-12-20T03:00:00Z');
    const day = zoneDay(nowMs, 'Asia/Tokyo');
    const target = makeTarget({}, VALID_SECRETS);

    // ① 日次使用率 50% / 90% / 100% 優先度別ヒューズ
    const db = createGuardDb();
    const origLog = console.log;
    console.log = () => {};
    try {
      db.budgets.set(`${day}:mail`, 5); // 50% (5/10)
      assert.equal(await mailFuseOpen(db, TEST_SQL, target, baseConfig, 'notice', true, nowMs), false);
      assert.equal(db.budgets.get(`${day}:mail`), 5, 'closed notice fuse must not increment used');
      assert.equal(await mailFuseOpen(db, TEST_SQL, target, baseConfig, 'reset', true, nowMs), true); // -> 6
      assert.equal(await mailFuseOpen(db, TEST_SQL, target, baseConfig, 'transactional', true, nowMs), true); // -> 7
      assert.equal(await mailFuseOpen(db, TEST_SQL, target, baseConfig, 'verify', true, nowMs), true); // -> 8

      db.budgets.set(`${day}:mail`, 9); // 90% (9/10)
      assert.equal(await mailFuseOpen(db, TEST_SQL, target, baseConfig, 'notice', true, nowMs), false);
      assert.equal(await mailFuseOpen(db, TEST_SQL, target, baseConfig, 'reset', true, nowMs), false);
      assert.equal(await mailFuseOpen(db, TEST_SQL, target, baseConfig, 'transactional', true, nowMs), false);
      assert.equal(await mailFuseOpen(db, TEST_SQL, target, baseConfig, 'verify', true, nowMs), true); // -> 10
      assert.equal(db.budgets.get(`${day}:mail`), 10);
      assert.equal(await mailFuseOpen(db, TEST_SQL, target, baseConfig, 'verify', true, nowMs), false); // 100% 閉鎖

      // ② peek (take=false) は day_budget.used を 1 も増やさないこと
      db.budgets.set(`${day}:mail`, 0);
      assert.equal(await mailFuseOpen(db, TEST_SQL, target, baseConfig, 'reset', false, nowMs), true);
      assert.equal(db.budgets.get(`${day}:mail`), 0);
      db.budgets.set(`${day}:mail`, 9);
      assert.equal(await mailFuseOpen(db, TEST_SQL, target, baseConfig, 'reset', false, nowMs), false);
      assert.equal(db.budgets.get(`${day}:mail`), 9);
      assert.equal(await mailFuseOpen(db, TEST_SQL, target, baseConfig, 'verify', false, nowMs), true);
      assert.equal(db.budgets.get(`${day}:mail`), 9);
    } finally {
      console.log = origLog;
    }

    // ③ 5 引数版 auth/hit_take 滑り窓(5 件許可、6 件目以降は記録せず 429)
    const hitDb = createGuardDb();
    for (let i = 0; i < 5; i += 1) {
      await countEmailHit(hitDb, TEST_SQL, target, baseConfig, 'user@example.test', nowMs + i * 1000);
    }
    assert.equal(hitDb.hits.length, 5);
    await assert.rejects(
      () => countEmailHit(hitDb, TEST_SQL, target, baseConfig, 'user@example.test', nowMs + 6000),
      (err) => err.status === 429 && err.code === 'too_many_requests',
    );
    assert.equal(hitDb.hits.length, 5, '6th hit must not be recorded in auth.hit');
    // 1 時間経過後(3600 秒超)は窓外が消えて再び通過する
    await countEmailHit(hitDb, TEST_SQL, target, baseConfig, 'user@example.test', nowMs + 3605 * 1000);

    // ④ HumanCheck 7 口検証
    const origError = console.error;
    const errorLogs = [];
    console.error = (line) => errorLogs.push(line);
    try {
      assert.equal(HUMAN_GATES.length, 7);
      const idpHost = 'auth.example.test';
      const okFetch = async () =>
        new Response(JSON.stringify({ success: true, hostname: idpHost }), { status: 200 });

      // 本番 Host で Turnstile テスト鍵は 503
      const turnstileTestTarget = makeTarget(
        { CHALLENGE_PROVIDER: 'turnstile', CHALLENGE_SITE_KEY: '1x00000000000000000000AA' },
        { CHALLENGE_SECRET: '1x0000000000000000000000000000000AA' },
      );
      await assert.rejects(
        () => verifyHumanCheck('sign_up', { turnstile: 'tok' }, turnstileTestTarget, baseConfig, idpHost, okFetch),
        (err) => err.status === 503 && err.code === 'upstream_unavailable' && err.connector === 'challenge',
      );

      // 本番 Host で reCAPTCHA 公式テスト鍵も 503
      const recaptchaTestTarget = makeTarget(
        { CHALLENGE_PROVIDER: 'recaptcha', CHALLENGE_SITE_KEY: '6LeIxAcTAAAAAJcZVRqyHh71UMIEGNQ_MXjiZKhI' },
        { CHALLENGE_SECRET: '6LeIxAcTAAAAAGG-vFI1TnRWxMZNFuojJ4WifJWe' },
      );
      await assert.rejects(
        () => verifyHumanCheck('sign_in', { 'g-recaptcha-response': 'tok' }, recaptchaTestTarget, baseConfig, idpHost, okFetch),
        (err) => err.status === 503 && err.code === 'upstream_unavailable',
      );

      // YUMEMI_CHALLENGE_TEST='1' ならテスト鍵が通る
      const flaggedTestTarget = makeTarget(
        {
          CHALLENGE_PROVIDER: 'turnstile',
          CHALLENGE_SITE_KEY: '1x00000000000000000000AA',
          YUMEMI_CHALLENGE_TEST: '1',
        },
        { CHALLENGE_SECRET: '1x0000000000000000000000000000000AA' },
      );
      await verifyHumanCheck('sign_up', { turnstile: 'tok' }, flaggedTestTarget, baseConfig, idpHost, okFetch);

      // 本番鍵: hostname 一致で 7 口すべて通過(cf-turnstile-response フォールバック含む)
      const prodTurnstile = makeTarget(
        { CHALLENGE_PROVIDER: 'turnstile', CHALLENGE_SITE_KEY: '0x4AAAAAArealSiteKey' },
        { CHALLENGE_SECRET: VALID_SECRETS.TURNSTILE_SECRET },
      );
      assert.deepEqual(resolveHumanWidgetConfig(prodTurnstile, baseConfig), {
        provider: 'turnstile',
        siteKey: '0x4AAAAAArealSiteKey',
        on: baseConfig.human.on,
        field: 'turnstile',
      });
      for (const gate of HUMAN_GATES) {
        await verifyHumanCheck(
          gate,
          { 'cf-turnstile-response': 'valid-tok' },
          prodTurnstile,
          baseConfig,
          idpHost,
          okFetch,
        );
      }

      // hostname 不一致は 400 challenge_failed
      const badHostFetch = async () =>
        new Response(JSON.stringify({ success: true, hostname: 'evil.example.net' }), { status: 200 });
      await assert.rejects(
        () => verifyHumanCheck('reset_request', { turnstile: 'tok' }, prodTurnstile, baseConfig, idpHost, badHostFetch),
        (err) => err.status === 400 && err.code === 'challenge_failed' && err.field === 'turnstile',
      );

      // broken_key は 503、token_invalid は 400 challenge_failed に分離
      const brokenFetch = async () =>
        new Response(
          JSON.stringify({ success: false, 'error-codes': ['invalid-input-secret'] }),
          { status: 200 },
        );
      await assert.rejects(
        () => verifyHumanCheck('verify_resend', { turnstile: 'tok' }, prodTurnstile, baseConfig, idpHost, brokenFetch),
        (err) => err.status === 503 && err.code === 'upstream_unavailable',
      );
      const invalidTokFetch = async () =>
        new Response(
          JSON.stringify({ success: false, 'error-codes': ['invalid-input-response'] }),
          { status: 200 },
        );
      await assert.rejects(
        () => verifyHumanCheck('reset_resend', { turnstile: 'tok' }, prodTurnstile, baseConfig, idpHost, invalidTokFetch),
        (err) => err.status === 400 && err.code === 'challenge_failed',
      );

      // reCAPTCHA v2 (score 無し) 通過 & v3 低 score は 400 challenge_failed
      const prodRecaptcha = makeTarget(
        { CHALLENGE_PROVIDER: 'recaptcha', CHALLENGE_SITE_KEY: '6LerealSiteKey' },
        { CHALLENGE_SECRET: VALID_SECRETS.RECAPTCHA_SECRET },
      );
      await verifyHumanCheck('phone_send', { 'g-recaptcha-response': 'tok' }, prodRecaptcha, baseConfig, idpHost, okFetch);
      const lowScoreFetch = async () =>
        new Response(JSON.stringify({ success: true, hostname: idpHost, score: 0.2 }), { status: 200 });
      await assert.rejects(
        () => verifyHumanCheck('phone_resend', { 'g-recaptcha-response': 'tok' }, prodRecaptcha, baseConfig, idpHost, lowScoreFetch),
        (err) => err.status === 400 && err.code === 'challenge_failed',
      );

      // ⑤ sanitizeMailFailure と createRecordedMailer の個人情報完全除去
      const rawErr = Object.assign(
        new Error(
          'failed sending to alice.secret@example.test code 482913 url https://idp.example.test/auth/verify?ticket=abcdef0123456789abcdef0123456789 phone +81-90-1234-5678 token 0123456789abcdef0123456789abcdef',
        ),
        { code: 'E_SMTP_FAIL' },
      );
      const sanitized = sanitizeMailFailure(rawErr);
      assert.equal(sanitized.error_code, 'E_SMTP_FAIL');
      assert.equal(sanitized.error_message.includes('alice.secret'), false);
      assert.equal(sanitized.error_message.includes('482913'), false);
      assert.equal(sanitized.error_message.includes('https://'), false);
      assert.equal(sanitized.error_message.includes('1234-5678'), false);
      assert.equal(sanitized.error_message.includes('0123456789abcdef0123456789abcdef'), false);
      assert.match(sanitized.error_message, /\[address@example\.test\]/);
      assert.match(sanitized.error_message, /\[code\]/);
      assert.match(sanitized.error_message, /\[url\]/);
      assert.match(sanitized.error_message, /\[number\]/);
      assert.match(sanitized.error_message, /\[opaque\]/);

      errorLogs.length = 0;
      const mailer = createRecordedMailer(async () => {
        throw rawErr;
      });
      await assert.rejects(
        () => mailer({ from: 'a@b.test', to: 'alice.secret@example.test', subject: 's', text: 't' }),
        (err) => err.status === 503 && err.code === 'upstream_unavailable' && err.connector === 'mail',
      );
      assert.equal(errorLogs.length, 1);
      const logged = errorLogs[0];
      assert.equal(logged.includes('alice.secret'), false);
      assert.equal(logged.includes('482913'), false);
      assert.equal(logged.includes('https://'), false);
      assert.equal(logged.includes('1234-5678'), false);
      assert.equal(logged.includes('0123456789abcdef0123456789abcdef'), false);
    } finally {
      console.error = origError;
    }

    // ⑥ from CRLF / 制御文字拒否
    assert.throws(
      () => validateFromAddress('evil@example.test\r\nBcc: victim@example.test'),
      (err) => err.status === 503 && err.code === 'unavailable',
    );
    assert.throws(
      () => validateFromAddress(''),
      (err) => err.status === 503 && err.code === 'unavailable',
    );

    // ⑦ verifyMailStopToken の署名検証
    const stopUrl = await createMailStopUrl(target, 'auth.example.test', 'party-42');
    const stopToken = new URL(stopUrl).searchParams.get('t');
    assert.equal(await verifyMailStopToken(target, stopToken), 'party-42');
    assert.equal(await verifyMailStopToken(target, stopToken.replace('party-42', 'party-99')), null);
    assert.equal(await verifyMailStopToken(target, `${stopToken.slice(0, -1)}X`), null);
    assert.equal(await verifyMailStopToken(target, 'malformed'), null);

    // ⑧ Workers sendWorkersEmail: MessageBuilder 先行送信・通常エラーは再スロー
    const sentMsgs = [];
    await sendWorkersEmail(
      { MAIL: { async send(msg) { sentMsgs.push(msg); return { messageId: 'w-1' }; } } },
      'MAIL',
      { from: 'noreply@example.test', to: 'u@example.test', subject: 'hi', text: 'body' },
    );
    assert.equal(sentMsgs.length, 1);
    assert.equal(sentMsgs[0].subject, 'hi');
    await assert.rejects(
      () =>
        sendWorkersEmail(
          { MAIL: { async send() { throw new Error('temporary network error'); } } },
          'MAIL',
          { from: 'noreply@example.test', to: 'u@example.test', subject: 'hi', text: 'body' },
        ),
      /temporary network error/,
    );
  });
}

// ── 3. 機能充足性 ───────────────────────────────────────────────────────────

export function check_functional_completeness() {
  return runCase(async () => {
    const {
      sweepAuth,
      sweepKeysForConfig,
      dcrRetentionDays,
      renderCodeMail,
      appendMailStopFooter,
      verifyMailStopToken,
    } = await loadMods();

    // 保持日数 Math.max(31, sessionDays + 1)
    assert.equal(dcrRetentionDays({ sessionDays: 14 }), 31);
    assert.equal(dcrRetentionDays({ sessionDays: 30 }), 31);
    assert.equal(dcrRetentionDays({ sessionDays: 60 }), 61);
    assert.equal(dcrRetentionDays({}), 31);

    // config による sweep キー出し分け
    const coreOnly = sweepKeysForConfig({ oauth: { enabled: false }, identityClients: [], shortTokens: null });
    assert.equal(coreOnly.length, 7);
    const fullKeys = sweepKeysForConfig({
      oauth: { enabled: true },
      identityClients: [{ path: '/oauth/access' }],
      shortTokens: { kek: 'IDP_KEK', viewer: { typ: 'v+jwt' } },
      hasViewer: true,
    });
    assert.ok(fullKeys.includes('auth/sweep_oauth_dcr_clients'));
    assert.ok(fullKeys.includes('auth/sweep_oauth_codes'));
    assert.ok(fullKeys.includes('auth/sweep_access_codes'));
    assert.ok(fullKeys.includes('auth/sweep_proofs'));
    assert.ok(fullKeys.includes('auth/sweep_mints'));
    assert.ok(fullKeys.includes('auth/sweep_viewer_codes'));

    // sweepAuth: 時刻 at 注入で期限切れ行のみ削除、有効行保護、cron_lease 重複保護
    const DAY = 86400 * 1000;
    const HOUR = 3600 * 1000;
    const MIN = 60 * 1000;
    const atIso = '2026-12-20T00:00:00.000Z';
    const atMs = Date.parse(atIso);
    const fullConfig = {
      sessionDays: 30,
      oauth: { enabled: true },
      identityClients: [{ path: '/oauth/access' }],
      shortTokens: { kek: 'IDP_KEK', viewer: { typ: 'v+jwt' } },
      hasViewer: true,
    };
    const db = createSweepDb(dcrRetentionDays(fullConfig));
    db.tables.tickets = [
      { id: 'expired', expires_at: atMs - 2 * DAY },
      { id: 'live', expires_at: atMs - 12 * HOUR },
    ];
    db.tables.browsers = [
      { id: 'expired', expires_at: atMs - 2 * DAY },
      { id: 'live', expires_at: atMs + 1 * DAY },
    ];
    db.tables.upstream_states = [
      { id: 'expired', expires_at: atMs - 2 * DAY },
      { id: 'live', expires_at: atMs - 1 * HOUR },
    ];
    db.tables.hits = [
      { id: 'expired', at: atMs - 3 * HOUR },
      { id: 'live', at: atMs - 1 * HOUR },
    ];
    db.tables.day_budgets = [
      { day: '2026-12-05' },
      { day: '2026-12-10' },
    ];
    db.tables.system_nonces = [
      { id: 'expired', at: atMs - 11 * MIN },
      { id: 'live', at: atMs - 5 * MIN },
    ];
    db.tables.cron_leases = [
      { cron: 'old', at: atMs - 8 * DAY },
      { cron: 'recent', at: atMs - 2 * DAY },
    ];
    db.tables.oauth_codes = [
      { id: 'expired', expires_at: atMs - 2 * DAY },
      { id: 'live', expires_at: atMs - 6 * HOUR },
    ];
    db.tables.oauth_clients = [
      { id: 'static-old', kind: 'static', created_at: atMs - 100 * DAY, last_used_at: null },
      { id: 'cimd-old', kind: 'cimd', created_at: atMs - 100 * DAY, last_used_at: null },
      { id: 'dcr-unused-old', kind: 'dcr', created_at: atMs - 2 * DAY, last_used_at: null },
      { id: 'dcr-unused-new', kind: 'dcr', created_at: atMs - 2 * HOUR, last_used_at: null },
      { id: 'dcr-stale', kind: 'dcr', created_at: atMs - 40 * DAY, last_used_at: atMs - 32 * DAY },
      { id: 'dcr-active', kind: 'dcr', created_at: atMs - 40 * DAY, last_used_at: atMs - 2 * DAY },
    ];
    db.tables.access_codes = [
      { id: 'expired', expires_at: atMs - 2 * DAY },
      { id: 'live', expires_at: atMs - 1 * HOUR },
    ];
    db.tables.proofs = [
      { id: 'expired', expires_at: atMs - 32 * DAY },
      { id: 'live', expires_at: atMs - 2 * DAY },
    ];
    db.tables.mints = [
      { id: 'expired', at: atMs - 91 * DAY },
      { id: 'live', at: atMs - 30 * DAY },
    ];
    db.tables.viewer_codes = [
      { id: 'expired', expires_at: atMs - 2 * DAY },
      { id: 'live', expires_at: atMs - 1 * HOUR },
    ];

    let rotated = 0;
    const origLog = console.log;
    console.log = () => {};
    try {
      const first = await sweepAuth({
        db,
        sql: TEST_SQL,
        target: makeTarget(),
        config: fullConfig,
        cron: '0 * * * *',
        at: atIso,
        rotateKeys: async () => { rotated += 1; },
      });
      assert.equal(first.skipped, false);
      assert.equal(rotated, 1);
      assert.equal(first.executed.length, 13);

      assert.deepEqual(db.tables.tickets.map((r) => r.id), ['live']);
      assert.deepEqual(db.tables.browsers.map((r) => r.id), ['live']);
      assert.deepEqual(db.tables.upstream_states.map((r) => r.id), ['live']);
      assert.deepEqual(db.tables.hits.map((r) => r.id), ['live']);
      assert.deepEqual(db.tables.day_budgets.map((r) => r.day), ['2026-12-10']);
      assert.deepEqual(db.tables.system_nonces.map((r) => r.id), ['live']);
      assert.deepEqual(db.tables.cron_leases.map((r) => r.cron), ['recent', '0 * * * *']);
      assert.deepEqual(db.tables.oauth_codes.map((r) => r.id), ['live']);
      assert.deepEqual(
        db.tables.oauth_clients.map((r) => r.id),
        ['static-old', 'cimd-old', 'dcr-unused-new', 'dcr-active'],
      );
      assert.deepEqual(db.tables.access_codes.map((r) => r.id), ['live']);
      assert.deepEqual(db.tables.proofs.map((r) => r.id), ['live']);
      assert.deepEqual(db.tables.mints.map((r) => r.id), ['live']);
      assert.deepEqual(db.tables.viewer_codes.map((r) => r.id), ['live']);

      // 同一 (cron, at) の 2 回目はリース重複でスキップされ、rotateKeys も削除 SQL も走らない
      const callsBefore = db.executedKeys.length;
      const second = await sweepAuth({
        db,
        sql: TEST_SQL,
        target: makeTarget(),
        config: fullConfig,
        cron: '0 * * * *',
        at: atIso,
        rotateKeys: async () => { rotated += 1; },
      });
      assert.equal(second.skipped, true);
      assert.equal(rotated, 1);
      assert.equal(db.executedKeys.length, callsBefore);
    } finally {
      console.log = origLog;
    }

    // flat snake_case config.texts 展開と配信停止フッター付与
    const textConfig = {
      brand: { name: 'MuseArch' },
      texts: {
        code_mail_subject: '{brand} の確認コード',
        code_mail_body: '確認コード:{code}',
        mail_stop_footer: 'このお知らせを止める:',
      },
    };
    assert.deepEqual(renderCodeMail(textConfig, '654321'), {
      subject: 'MuseArch の確認コード',
      text: '確認コード:654321',
    });
    const target = makeTarget({}, VALID_SECRETS);
    const withFooter = await appendMailStopFooter(
      'お知らせ本文',
      target,
      textConfig,
      'auth.example.test',
      'party-7',
    );
    assert.match(withFooter, /\n\nこのお知らせを止める:https:\/\/auth\.example\.test\/auth\/mail\/stop\?t=party-7\.[A-Za-z0-9_-]{43}$/);
    const token = withFooter.split('?t=')[1];
    assert.equal(await verifyMailStopToken(target, token), 'party-7');
  });
}

// 同期 FFI ラッパー
export function run_section(section) {
  const result = spawnSync(
    process.execPath,
    [path.resolve('test/yumemi_auth_f8_check.mjs'), section],
    { encoding: 'utf8', maxBuffer: 16 * 1024 * 1024, timeout: 120000 },
  );
  if (result.error) return result.error.message;
  if (result.status !== 0) {
    return `${result.stdout}${result.stderr}`.trim() || `exit ${result.status}`;
  }
  return (result.stdout || '').trim();
}

const SECTIONS = {
  spec_consistency: check_spec_consistency,
  critical_detection: check_critical_detection,
  functional_completeness: check_functional_completeness,
};

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const section = process.argv[2];
  if (section) {
    const fn = SECTIONS[section];
    if (!fn) {
      console.error(`unknown section: ${section}`);
      process.exit(2);
    }
    const err = await fn();
    if (err) {
      console.error(err);
      process.exit(1);
    }
  } else {
    let failed = 0;
    for (const [name, fn] of Object.entries(SECTIONS)) {
      const err = await fn();
      if (err) {
        console.log(`NG ${name}: ${err}`);
        failed += 1;
      } else {
        console.log(`ok ${name}`);
      }
    }
    if (failed > 0) process.exit(1);
  }
}

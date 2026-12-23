import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { sha256_base64 } from './yumemi/gen_ffi.mjs';
import {
  RECAPTCHA_INLINE_SCRIPT,
  RECAPTCHA_SCRIPT_SRC,
  SENDING_INLINE_SCRIPT,
  SENDING_SCRIPT_SRC,
  buildPageHeaders,
  handleDisallowedGet,
  isGetDisallowedPath,
  renderErrorPage,
  renderPage,
} from './yumemi/auth/ui.mjs';

function assert(cond, msg) {
  if (!cond) throw new Error(msg);
}

function sha256Token(text) {
  return `'sha256-${createHash('sha256').update(text, 'utf8').digest('base64')}'`;
}

function makeTexts(overrides = {}) {
  return {
    lang: 'ja',
    sign_up_title: 'Sign Up Title',
    sign_up_submit: 'Create Account',
    sign_up_to_sign_in: 'Go to sign in',
    sign_in_title: 'Sign In Title',
    sign_in_submit: 'Sign In',
    sign_in_to_sign_up: 'Go to sign up',
    sign_in_to_reset: 'Forgot password',
    sign_in_lead: 'Please sign in to continue.',
    sign_in_with_google: 'Sign in with Google',
    sign_in_with_github: 'Sign in with GitHub',
    sign_out_title: 'Sign Out Title',
    sign_out_submit: 'Sign Out',
    verify_title: 'Verify Email',
    verify_lead: 'Enter the 6-digit code.',
    verify_submit: 'Verify',
    resend_submit: 'Resend code',
    reset_request_title: 'Reset Request',
    reset_request_lead: 'Enter your email.',
    reset_request_submit: 'Send code',
    reset_code_title: 'Reset Code',
    reset_code_lead: 'Enter reset code.',
    reset_code_submit: 'Confirm code',
    reset_code_to_request: 'Request reset again',
    reset_password_title: 'New Password',
    reset_password_submit: 'Set password',
    change_password_title: 'Change Password',
    change_password_submit: 'Update password',
    change_password_done: 'Password updated.',
    back_to_sign_in: 'Back to sign in',
    back_to_app: 'Back to app',
    phone_title: 'Phone Verification',
    phone_lead: 'Enter phone number.',
    phone_submit: 'Send SMS',
    phone_sms_note: 'Carrier rates may apply.',
    phone_verify_lead: 'Enter SMS code.',
    phone_verify_submit: 'Verify phone',
    phone_back_to_input: 'Re-enter phone',
    recaptcha_legal_html: 'Protected by reCAPTCHA <a href="https://policies.google.com/privacy">Privacy</a>.',
    mail_stop_title: 'Stop notices',
    mail_stop_lead: 'Stop emails from {brand}.',
    mail_stop_submit: 'Stop',
    mail_stop_done: 'Notices stopped.',
    link_title: 'Manage sign-in methods',
    link_google_submit: 'Link Google',
    link_github_submit: 'Link GitHub',
    unlink_google_submit: 'Unlink Google',
    unlink_github_submit: 'Unlink GitHub',
    consent_title: 'Connect app to {brand}',
    consent_lead: '{client} ({host}) wants to access {entry} on {brand}.',
    consent_subject_label: 'Subject: ',
    consent_choose_below: 'Choose below',
    consent_default_can: 'Can act as you on {entry} of {brand}.',
    consent_loopback_warning: 'Loopback program warning.',
    consent_revoke_note: 'You can revoke anytime.',
    consent_unfamiliar_note: 'Close if unfamiliar.',
    consent_allow_one: 'Allow',
    consent_allow_as: 'Allow as {subject}',
    consent_deny: 'Deny',
    consent_refused_title: 'Refused',
    consent_no_subject_message: 'No subject available.',
    consent_bad_client_message: 'Invalid client.',
    consent_switch_account: 'Switch account',
    email_label: 'Email',
    password_label: 'Password',
    new_password_label: 'New password',
    old_password_label: 'Current password',
    password_hint: 'At least 8 chars with letter and digit.',
    code_label: 'Code',
    phone_label: 'Phone',
    sending_title: 'Sending...',
    sending_sms_note: 'Sending SMS...',
    notice_password_reset: 'NOTICE_PASSWORD_RESET_OK',
    notice_code_resent: 'NOTICE_CODE_RESENT_OK',
    notice_linked: 'NOTICE_LINKED_OK',
    notice_unlinked: 'NOTICE_UNLINKED_OK',
    footer_note: 'FOOTER_AGE_NOTICE_18_PLUS',
    entry_labels: { web: 'Web Console', mcp: 'MCP API' },
    entry_capabilities: { mcp: 'Can call tools on {entry} of {brand}.' },
    subject_labels: { staff: 'Staff' },
    reasons: [
      { key: 'locked', message: 'REASON_LOCKED_BANNER', hide_links: ['/auth/reset/request'] },
      { key: 'invite_only', message: 'REASON_INVITE_ONLY_BANNER', hide_links: ['/auth/sign-up', '/auth/reset'] },
    ],
    error_unavailable_title: 'Unavailable',
    error_not_found: 'Not found',
    ...overrides,
  };
}

function makeConfig(pageCss, styleSrc, brandHeaderHtml, configOverrides = {}) {
  const texts = makeTexts(configOverrides.texts);
  return {
    host: { kind: 'own', env: 'AUTH_HOST' },
    isSharedHost: false,
    idpHostEnv: 'AUTH_HOST',
    faceHostEnvs: ['WEB_HOST'],
    brandFaceHostEnv: 'WEB_HOST',
    methods: {
      password: {
        memoryKib: 19456,
        iterations: 2,
        parallelism: 1,
        lockFailures: 5,
        lockSeconds: 900,
        minLength: 8,
        maxLength: 72,
        requireLetterAndDigit: true,
      },
      google: true,
      github: true,
    },
    brand: { name: 'TestBrand', face: 'web', logo: null },
    ui: {
      pageCss,
      styleSrc,
      brandHeaderHtml,
    },
    ...configOverrides,
    texts,
  };
}

function extractCspDirective(csp, name) {
  for (const part of csp.split(';')) {
    const trimmed = part.trim();
    if (trimmed === name) return '';
    if (trimmed.startsWith(`${name} `)) return trimmed.slice(name.length + 1).trim();
  }
  return null;
}

function verifyDocumentHashesAndHeaders(label, res) {
  const headers = res.headers;
  assert(headers['cache-control'] === 'no-store', `${label}: cache-control must be no-store`);
  assert(headers['content-type'] === 'text/html; charset=utf-8', `${label}: content-type mismatch`);
  assert(headers['referrer-policy'] === 'same-origin', `${label}: referrer-policy must be same-origin`);
  assert(headers['x-frame-options'] === 'DENY', `${label}: x-frame-options must be DENY`);
  assert(headers['x-content-type-options'] === 'nosniff', `${label}: x-content-type-options must be nosniff`);

  const csp = headers['content-security-policy'];
  assert(typeof csp === 'string' && csp.length > 0, `${label}: missing CSP`);

  const styleSrc = extractCspDirective(csp, 'style-src');
  const scriptSrc = extractCspDirective(csp, 'script-src');
  assert(styleSrc !== null, `${label}: missing style-src`);
  assert(!styleSrc.includes("'unsafe-inline'"), `${label}: style-src must not contain unsafe-inline`);
  if (scriptSrc !== null) {
    assert(!scriptSrc.includes("'unsafe-inline'"), `${label}: script-src must not contain unsafe-inline`);
  }

  const styleMatches = [...res.html.matchAll(/<style>([\s\S]*?)<\/style>/g)];
  assert(styleMatches.length === 1, `${label}: expected exactly 1 <style> block, got ${styleMatches.length}`);
  const actualStyleHash = sha256Token(styleMatches[0][1]);
  assert(styleSrc.includes(actualStyleHash), `${label}: style-src ${styleSrc} does not match actual ${actualStyleHash}`);

  const inlineScripts = [...res.html.matchAll(/<script>([\s\S]*?)<\/script>/g)];
  for (const m of inlineScripts) {
    const actualScriptHash = sha256Token(m[1]);
    assert(scriptSrc !== null && scriptSrc.includes(actualScriptHash), `${label}: script-src ${scriptSrc} missing ${actualScriptHash}`);
  }
}

function assertHasFormAndInputs(label, html, action, inputNames) {
  const escapedAction = action.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const re = new RegExp(`<form\\s+method="post"\\s+action="${escapedAction}"[^>]*>([\\s\\S]*?)<\\/form>`);
  const match = re.exec(html);
  assert(match, `${label}: missing <form method="post" action="${action}">`);
  const formBody = match[1];
  for (const name of inputNames) {
    const inputRe = new RegExp(`<input\\b[^>]*\\bname="${name}"`);
    assert(inputRe.test(formBody), `${label}: form ${action} missing <input name="${name}">`);
  }
}

export function check_all(pageCss, styleSrc, brandHeaderHtml) {
  try {
    // 1. gen_ffi.sha256_base64 verification
    for (const sample of ['', 'hello', 'line1\nline2', 'utf8-check']) {
      const expected = createHash('sha256').update(sample, 'utf8').digest('base64');
      assert(sha256_base64(sample) === expected, `sha256_base64 mismatch for ${JSON.stringify(sample)}`);
    }
    assert(styleSrc === sha256Token(pageCss), `auth_ui styleSrc mismatch: ${styleSrc} vs ${sha256Token(pageCss)}`);
    assert(SENDING_SCRIPT_SRC === sha256Token(SENDING_INLINE_SCRIPT), 'SENDING_SCRIPT_SRC mismatch');
    assert(RECAPTCHA_SCRIPT_SRC === sha256Token(RECAPTCHA_INLINE_SCRIPT), 'RECAPTCHA_SCRIPT_SRC mismatch');
    assert(pageCss.includes('.error::before{content:"\uff01";'), 'pageCss must contain fullwidth ! in .error::before');

    const config = makeConfig(pageCss, styleSrc, brandHeaderHtml);
    const firstParty = ['https://app.example.test'];

    // 2. Spec consistency: all 13 screens
    const screens = [
      {
        name: 'sign-up',
        state: { redirectUri: 'https://app.example.test/after', formActionOrigins: firstParty },
        forms: [{ action: '/auth/sign-up', inputs: ['email', 'password', 'redirect_uri'] }],
        check: (html) => {
          assert(html.includes('minlength="8"'), 'sign-up missing minlength');
          assert(html.includes('maxlength="72"'), 'sign-up missing maxlength');
          assert(html.includes('pattern="(?=.*[A-Za-z])(?=.*[0-9]).{8,72}"'), 'sign-up missing pattern');
          assert(html.includes('FOOTER_AGE_NOTICE_18_PLUS'), 'sign-up should show footer_note');
          assert(html.includes('href="/auth/sign-in?redirect_uri='), 'sign-up missing sign-in link');
        },
      },
      {
        name: 'sign-in',
        state: { redirectUri: 'https://app.example.test/home', done: 'reset', formActionOrigins: firstParty },
        forms: [
          { action: '/auth/sign-in', inputs: ['email', 'password', 'redirect_uri'] },
          { action: '/auth/upstream/google/start', inputs: ['redirect_uri'] },
          { action: '/auth/upstream/github/start', inputs: ['redirect_uri'] },
        ],
        check: (html) => {
          assert(html.includes('NOTICE_PASSWORD_RESET_OK'), 'sign-in missing done=reset notice');
          assert(html.includes('FOOTER_AGE_NOTICE_18_PLUS'), 'sign-in should show footer_note');
          assert(html.includes('href="/auth/sign-up?redirect_uri='), 'sign-in missing sign-up link');
          assert(html.includes('href="/auth/reset?redirect_uri='), 'sign-in missing reset link');
        },
      },
      {
        name: 'sign-out',
        state: { redirectUri: 'https://app.example.test/', formActionOrigins: firstParty },
        forms: [{ action: '/auth/sign-out', inputs: ['redirect_uri'] }],
      },
      {
        name: 'verify',
        state: { ticket: 't_123', redirectUri: 'https://app.example.test/', done: 'resend', formActionOrigins: firstParty },
        forms: [
          { action: '/auth/verify', inputs: ['code', 'ticket', 'redirect_uri'] },
          { action: '/auth/verify/resend', inputs: ['ticket', 'redirect_uri'] },
        ],
        check: (html) => {
          assert(html.includes('NOTICE_CODE_RESENT_OK'), 'verify missing done=resend notice');
        },
      },
      {
        name: 'reset',
        state: { actionPath: '/auth/reset/request', redirectUri: 'https://app.example.test/', formActionOrigins: firstParty },
        forms: [{ action: '/auth/reset/request', inputs: ['email', 'redirect_uri'] }],
      },
      {
        name: 'reset-code',
        state: { ticket: 't_456', redirectUri: 'https://app.example.test/', done: 'resend', formActionOrigins: firstParty },
        forms: [
          { action: '/auth/reset/code', inputs: ['code', 'ticket', 'redirect_uri'] },
          { action: '/auth/reset/resend', inputs: ['ticket', 'redirect_uri'] },
        ],
        check: (html) => {
          assert(html.includes('NOTICE_CODE_RESENT_OK'), 'reset-code missing done=resend notice');
        },
      },
      {
        name: 'reset-password',
        state: { ticket: 't_789', redirectUri: 'https://app.example.test/', formActionOrigins: firstParty },
        forms: [{ action: '/auth/reset/password', inputs: ['password', 'ticket', 'redirect_uri'] }],
        check: (html) => {
          assert(html.includes('minlength="8" maxlength="72"'), 'reset-password missing length attrs');
        },
      },
      {
        name: 'password',
        state: { redirectUri: 'https://app.example.test/', formActionOrigins: firstParty },
        forms: [{ action: '/auth/password', inputs: ['old_password', 'password', 'redirect_uri'] }],
        check: (html) => {
          assert(html.includes('minlength="8" maxlength="72"'), 'password missing length attrs');
        },
      },
      {
        name: 'mail-stop',
        state: { t: 'party_1.mac_abc', formActionOrigins: firstParty },
        forms: [{ action: '/auth/mail/stop', inputs: ['t'] }],
        check: (html) => {
          assert(!html.includes('FOOTER_AGE_NOTICE_18_PLUS'), 'mail-stop MUST NOT show footer_note');
          assert(html.includes('Stop emails from TestBrand.'), 'mail-stop should substitute {brand}');
        },
      },
      {
        name: 'phone',
        state: {
          redirectUri: 'https://app.example.test/',
          firebaseSiteKey: 'fb-site-key',
          humanCheck: { provider: 'recaptcha', siteKey: 'hc-site-key', on: ['phone_send'] },
          formActionOrigins: firstParty,
        },
        forms: [{ action: '/auth/phone', inputs: ['phone', 'redirect_uri', 'recaptcha'] }],
        check: (html) => {
          const matches = html.match(/recaptcha\/api\.js/g) ?? [];
          assert(matches.length === 1, `phone: expected 1 recaptcha/api.js script tag, got ${matches.length}`);
          assert(html.includes('api.js?render=explicit'), 'phone: must use ?render=explicit');
          assert(html.includes('data-recaptcha="fb-site-key"'), 'phone: missing Firebase data-recaptcha');
          assert(html.includes('class="yumemi-human-recaptcha" data-sitekey="hc-site-key"'), 'phone: missing HumanCheck recaptcha widget');
        },
      },
      {
        name: 'phone-verify',
        state: {
          ticket: 'pt_1',
          phone: '+819012345678',
          sessionInfo: 'sess_xyz',
          redirectUri: 'https://app.example.test/',
          firebaseSiteKey: 'fb-site-key',
          humanCheck: { provider: 'recaptcha', siteKey: 'hc-site-key', on: ['phone_resend'] },
          formActionOrigins: firstParty,
        },
        forms: [
          { action: '/auth/phone/verify', inputs: ['code', 'ticket', 'phone', 'sessionInfo', 'redirect_uri'] },
          { action: '/auth/phone/resend', inputs: ['ticket', 'phone', 'sessionInfo', 'redirect_uri', 'recaptcha'] },
        ],
        check: (html) => {
          const matches = html.match(/recaptcha\/api\.js/g) ?? [];
          assert(matches.length === 1, `phone-verify: expected 1 recaptcha/api.js script tag, got ${matches.length}`);
          assert(html.includes('data-recaptcha="fb-site-key"'), 'phone-verify: missing Firebase data-recaptcha');
          assert(html.includes('class="yumemi-human-recaptcha" data-sitekey="hc-site-key"'), 'phone-verify: missing HumanCheck recaptcha widget');
        },
      },
      {
        name: 'link',
        state: {
          redirectUri: 'https://app.example.test/',
          linked: { google: true, github: false },
          hasPassword: true,
          done: 'linked',
          formActionOrigins: firstParty,
        },
        forms: [
          { action: '/auth/unlink/google', inputs: ['redirect_uri'] },
          { action: '/auth/link/github/start', inputs: ['redirect_uri'] },
        ],
        check: (html) => {
          assert(html.includes('NOTICE_LINKED_OK'), 'link missing done=linked notice');
        },
      },
      {
        name: 'oauth-consent',
        state: {
          issuer: 'https://auth.example.test',
          client: { id: 'c1', name: 'CLI Client', redirect_uris: ['http://127.0.0.1/callback'] },
          entry: 'mcp',
          redirectUri: 'http://127.0.0.1:8787/callback',
          oauthState: 'st_99',
          codeChallenge: 'a'.repeat(43),
          resource: 'https://mcp.example.test/api/_yumemi/mcp',
          subjects: [{ kind: 'staff', id: 's_1', name: 'Alice' }],
        },
        forms: [
          {
            action: '/oauth/authorize',
            inputs: [
              'response_type',
              'client_id',
              'redirect_uri',
              'state',
              'code_challenge',
              'code_challenge_method',
              'resource',
              'subject_kind',
              'subject_id',
            ],
          },
        ],
        check: (html, res) => {
          assert(html.includes('Loopback program warning.'), 'oauth-consent loopback warning missing');
          assert(html.includes(`Staff${String.fromCharCode(0x300c)}Alice${String.fromCharCode(0x300d)}`), 'oauth-consent subject label mismatch');
          assert(html.includes('<strong>CLI Client</strong>'), 'oauth-consent client should be strong');
          assert(html.includes('Can call tools on MCP API of TestBrand.'), 'oauth-consent capability text mismatch');
          assert(html.includes('error=access_denied'), 'oauth-consent deny link missing error=access_denied');
          assert(html.includes('state=st_99'), 'oauth-consent deny link missing state');
          assert(html.includes('iss=https%3A%2F%2Fauth.example.test'), 'oauth-consent deny link missing iss');
          const formAction = extractCspDirective(res.headers['content-security-policy'], 'form-action');
          assert(formAction === "'self' http://127.0.0.1:8787", `oauth-consent form-action mismatch: ${formAction}`);
        },
      },
    ];

    for (const spec of screens) {
      const res = renderPage(spec.name, config, spec.state);
      assert(res.status === 200, `${spec.name}: expected 200, got ${res.status}`);
      verifyDocumentHashesAndHeaders(spec.name, res);
      for (const f of spec.forms) {
        assertHasFormAndInputs(spec.name, res.html, f.action, f.inputs);
      }
      if (spec.check) spec.check(res.html, res);
    }

    // 3. Critical detection: XSS / unregistered ?reason= and ?done=
    const injectedReason = '<script>alert(1)</script>';
    const signInXss = renderPage('sign-in', config, {
      reason: injectedReason,
      done: 'sign_up_evil',
      formActionOrigins: firstParty,
    });
    assert(!signInXss.html.includes('alert(1)'), 'unregistered reason leaked into HTML');
    assert(!signInXss.html.includes('sign_up_evil'), 'unregistered done leaked into HTML');
    verifyDocumentHashesAndHeaders('sign-in-xss', signInXss);

    // ?reason= hide_links synonym check ("/auth/reset/request" hides "/auth/reset")
    const signInLocked = renderPage('sign-in', config, {
      reason: 'locked',
      formActionOrigins: firstParty,
    });
    assert(signInLocked.html.includes('REASON_LOCKED_BANNER'), 'registered reason banner missing');
    assert(!signInLocked.html.includes('href="/auth/reset'), 'hide_links /auth/reset/request must hide /auth/reset link');
    assert(signInLocked.html.includes('href="/auth/sign-up'), 'sign-up link should remain visible for locked reason');

    const signInInvite = renderPage('sign-in', config, {
      reason: 'invite_only',
      formActionOrigins: firstParty,
    });
    assert(!signInInvite.html.includes('href="/auth/sign-up'), 'sign-up link should be hidden');
    assert(!signInInvite.html.includes('href="/auth/reset'), 'reset link should be hidden');

    // 4. Critical detection: GET disallowed paths return 404 JSON
    const disallowed = [
      '/auth/reset/password',
      '/auth/phone/verify',
      '/auth/verify/resend',
      '/auth/reset/resend',
      '/auth/phone/resend',
    ];
    for (const p of disallowed) {
      assert(isGetDisallowedPath(p), `expected ${p} to be disallowed`);
      const resp = handleDisallowedGet(new Request(`https://auth.example.test${p}`, { method: 'GET' }), new URL(`https://auth.example.test${p}`));
      assert(resp && resp.status === 404, `GET ${p} must return 404`);
      assert(resp.headers.get('cache-control') === 'no-store', `GET ${p} must set no-store`);
      assert(handleDisallowedGet(new Request(`https://auth.example.test${p}`, { method: 'POST' }), new URL(`https://auth.example.test${p}`)) === null, `POST ${p} must pass through`);
    }

    // 5. Functional: Turnstile widget CSP + script tag
    const turnstilePage = renderPage('sign-up', config, {
      humanCheck: { provider: 'turnstile', siteKey: 'ts-key', on: ['sign_up'] },
      formActionOrigins: firstParty,
    });
    verifyDocumentHashesAndHeaders('turnstile', turnstilePage);
    assert(turnstilePage.html.includes('class="cf-turnstile" data-sitekey="ts-key"'), 'missing turnstile widget');
    assert(turnstilePage.headers['content-security-policy'].includes('https://challenges.cloudflare.com'), 'CSP missing turnstile host');

    // 6. Functional: oauth-consent multi-subject + non-loopback (no warning) + XSS escape
    const multiConsent = renderPage('oauth-consent', config, {
      issuer: 'https://auth.example.test',
      client: { id: 'c2', name: '<b>Bad</b>', redirect_uris: ['https://client.example.test/cb'] },
      entry: 'web',
      redirectUri: 'https://client.example.test/cb',
      oauthState: 'st_multi',
      codeChallenge: 'b'.repeat(43),
      resource: 'https://app.example.test/api/_yumemi/mcp',
      subjects: [
        { kind: 'staff', id: '1', name: 'One' },
        { kind: 'guest', id: '2', name: 'Two' },
      ],
      formActionOrigins: ['https://client.example.test'],
    });
    verifyDocumentHashesAndHeaders('multi-consent', multiConsent);
    assert(!multiConsent.html.includes('Loopback program warning.'), 'https client must not show loopback warning');
    assert(!multiConsent.html.includes('<b>Bad</b>'), 'client.name must be escaped');
    assert(multiConsent.html.includes('&lt;b&gt;Bad&lt;/b&gt;'), 'escaped client.name missing');
    assert(multiConsent.html.includes(`Allow as Staff${String.fromCharCode(0x300c)}One${String.fromCharCode(0x300d)}`), 'multi-subject button 1 mismatch');
    assert(multiConsent.html.includes('Allow as Two'), 'multi-subject button 2 mismatch');
    assert(
      extractCspDirective(multiConsent.headers['content-security-policy'], 'form-action') === "'self' https://client.example.test",
      'form-action must deduplicate redirect origin',
    );

    // 6b. Critical: entry / subject kind named like an Object.prototype member never resolves to it
    const protoConsent = renderPage('oauth-consent', config, {
      issuer: 'https://auth.example.test',
      client: { id: 'c3', name: 'Proto', redirect_uris: ['https://client.example.test/cb'] },
      entry: 'constructor',
      redirectUri: 'https://client.example.test/cb',
      oauthState: 'st_proto',
      subjects: [
        { kind: 'constructor', id: '1', name: 'One' },
        { kind: 'toString', id: '2' },
      ],
    });
    assert(!/native code|function Object/.test(protoConsent.html), 'prototype member leaked into consent HTML');

    // 6c. Critical: back links never echo the raw redirect_uri (only the caller-resolved target)
    const linkRaw = renderPage('link', config, { redirectUri: 'https://evil.test/x', linked: {} });
    assert(!linkRaw.html.includes('href="https://evil.test/x"'), 'link back href must not echo raw redirect_uri');
    const pwRaw = renderPage('password', config, { done: true, redirectUri: 'javascript:alert(1)' });
    assert(!pwRaw.html.includes('href="javascript:'), 'password done back href must not echo raw redirect_uri');

    // 7. Functional: renderErrorPage & mail-stop footer_note suppression & password done screen
    const errMailStop = renderErrorPage({
      config,
      status: 404,
      title: 'Stop',
      message: 'Bad token',
      screen: 'mail-stop',
    });
    assert(errMailStop.status === 404, 'error mail-stop status mismatch');
    assert(!errMailStop.html.includes('FOOTER_AGE_NOTICE_18_PLUS'), 'error mail-stop must hide footer_note');
    verifyDocumentHashesAndHeaders('err-mail-stop', errMailStop);

    const pwDone = renderPage('password', config, { done: true, backUrl: 'https://app.example.test/settings' });
    assert(pwDone.html.includes('Password updated.'), 'password done screen missing text');
    assert(!pwDone.html.includes('<form'), 'password done screen must not render form');
    verifyDocumentHashesAndHeaders('password-done', pwDone);

    // 8. Functional: buildPageHeaders never emits unsafe-inline
    const h = buildPageHeaders({ styleSrc, hasForm: false });
    assert(!h['content-security-policy'].includes("'unsafe-inline'"), 'buildPageHeaders must not emit unsafe-inline');
    assert(h['x-frame-options'] === 'DENY', 'buildPageHeaders must emit X-Frame-Options: DENY');

    // 9. Functional: passwordPolicy requireLetterAndDigit: false with minLength > 1
    const looseConfig = makeConfig(pageCss, styleSrc, brandHeaderHtml, {
      methods: {
        password: { minLength: 10, maxLength: 64, requireLetterAndDigit: false },
        google: false,
        github: false,
      },
    });
    const looseSignUp = renderPage('sign-up', looseConfig, { formActionOrigins: firstParty });
    assert(looseSignUp.html.includes('minlength="10" maxlength="64" pattern=".{10,64}"'), 'loose password pattern mismatch');
    assert(!looseSignUp.html.includes('class="hint"'), 'loose password should not show letter+digit hint');

    // 8. Upstream OAuth origins in CSP form-action (sign-in / link only)
    const G = 'https://accounts.google.com';
    const H = 'https://github.com';
    const withMethods = (google, github, password = true) => ({
      ...config,
      methods: { ...config.methods, google, github, password: password ? config.methods.password : null },
    });
    const fa = (screen, cfg, state = {}) =>
      extractCspDirective(renderPage(screen, cfg, state).headers['content-security-policy'], 'form-action');
    const signInCases = [
      [true, true, true, [G, H]],
      [true, false, true, [G]],
      [false, true, true, [H]],
      [false, false, true, []],
    ];
    for (const [g, h, pw, want] of signInCases) {
      const v = fa('sign-in', withMethods(g, h, pw), { formActionOrigins: ['https://app.example.test'] });
      const exp = ["'self'", 'https://app.example.test', ...want].sort().join(' ');
      assert(
        v.split(' ').sort().join(' ') === exp,
        `sign-in form-action google=${g} github=${h}: ${v}`,
      );
    }
    const dup = fa('sign-in', withMethods(true, true), { formActionOrigins: [G] });
    assert(dup.split(' ').filter((t) => t === G).length === 1, `sign-in form-action duplicate: ${dup}`);
    const linkCases = [
      [{ google: true }, [H]],
      [{ github: true }, [G]],
      [{}, [G, H]],
      [{ google: true, github: true }, []],
    ];
    for (const [linked, want] of linkCases) {
      const v = fa('link', config, { linked, canUnlink: true });
      const exp = ["'self'", ...want].sort().join(' ');
      assert(v.split(' ').sort().join(' ') === exp, `link form-action linked=${JSON.stringify(linked)}: ${v}`);
    }
    const linkDisabled = fa('link', withMethods(false, true), { linked: {} });
    assert(!linkDisabled.includes(G) && linkDisabled.includes(H), `link must skip disabled provider: ${linkDisabled}`);
    for (const name of ['sign-up', 'sign-out', 'reset', 'password', 'phone']) {
      const v = fa(name, config, {});
      assert(v && !v.includes(G) && !v.includes(H), `${name} form-action must not include upstream origins: ${v}`);
    }

    return '';
  } catch (err) {
    return err instanceof Error ? err.stack || err.message : String(err);
  }
}

export function check_fixtures_count() {
  const dir = path.join(process.cwd(), 'gen/fixtures');
  return fs.readdirSync(dir, { withFileTypes: true }).filter((d) => d.isDirectory()).length;
}

// test/yumemi_auth_y1_check.mjs
// Y1 verification: gate layout, viewer destination line on sign-in, upstream button icons.
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { renderErrorPage, renderPage } from './yumemi/auth/ui.mjs';

const thisFile = fileURLToPath(import.meta.url);

const XSS = '<script>alert(1)</script>';

function sha256Token(text) {
  return `'sha256-${createHash('sha256').update(text, 'utf8').digest('base64')}'`;
}

function makeTexts(overrides = {}) {
  return {
    lang: 'en',
    sign_in_title: 'Sign In',
    sign_in_submit: 'Sign In',
    sign_in_to_sign_up: 'Create account',
    sign_in_to_reset: 'Forgot password',
    sign_in_lead: 'Plain lead.',
    viewer_sign_in_lead: 'Viewer lead.',
    sign_in_with_google: 'Sign in with Google',
    sign_in_with_github: 'Sign in with GitHub',
    link_title: 'Linked accounts',
    link_google_submit: 'Link Google',
    link_github_submit: 'Link GitHub',
    unlink_google_submit: 'Unlink Google',
    unlink_github_submit: 'Unlink GitHub',
    back_to_app: 'Back',
    email_label: 'Email',
    password_label: 'Password',
    sending_title: 'Sending',
    sending_sms_note: 'SMS',
    error_invalid_email: 'Invalid email.',
    ...overrides,
  };
}

const GATE_CSS = '.content{max-width:400px;}\n.auth-host{font-weight:600;}\n';
const BAND_CSS = ':root{}\n.band{}\n';
const LOGO = '<svg class="wordmark" viewBox="0 0 10 10"><path d="M0 0h10v10H0z"/></svg>';

function makeConfig({ gate = false, texts = {}, ...rest } = {}) {
  const ui = gate
    ? {
        pageCss: GATE_CSS,
        styleSrc: sha256Token(GATE_CSS),
        brandHeaderHtml: '',
        layout: 'gate',
        brandLogoHtml: LOGO,
      }
    : {
        pageCss: BAND_CSS,
        styleSrc: sha256Token(BAND_CSS),
        brandHeaderHtml: '<header class="band"><span class="brand-title">Acme</span></header>',
      };
  return {
    brand: { name: 'Acme', face: 'public', logo: null },
    methods: { password: { minLength: 6, maxLength: 256 }, google: {}, github: {} },
    texts: makeTexts(texts),
    ui,
    ...rest,
  };
}

const HOST_LINE =
  '<p class="auth-host">acme-sales<span class="auth-host-domain">.example.app</span></p>';

function cspOf(rendered) {
  const headers = rendered.headers;
  if (headers instanceof Headers) return headers.get('content-security-policy') ?? '';
  if (Array.isArray(headers)) {
    const found = headers.find(([k]) => k.toLowerCase() === 'content-security-policy');
    return found ? found[1] : '';
  }
  for (const [k, v] of Object.entries(headers ?? {})) {
    if (k.toLowerCase() === 'content-security-policy') return v;
  }
  return '';
}

function svgBlocks(html) {
  return html.match(/<svg[\s\S]*?<\/svg>/g) ?? [];
}

function styleBodies(html) {
  return [...html.matchAll(/<style>([\s\S]*?)<\/style>/g)].map((m) => m[1]);
}

export function check_screens() {
  const errors = [];
  const ok = (cond, msg) => {
    if (!cond) errors.push(msg);
  };
  const viewerHost = { label: 'acme-sales', domain: 'example.app' };

  // Gate layout, viewer destination.
  {
    const r = renderPage('sign-in', makeConfig({ gate: true }), { viewerHost, redirectUri: '/oauth/viewer?host=acme-sales' });
    const html = r.html;
    ok(!html.includes('<header class="band">'), 'gate: band header must not be rendered');
    ok(
      html.includes(`<main class="content" data-screen="sign-in">${LOGO}${HOST_LINE}<h1>`),
      'gate: logo then host line then h1 at the top of main',
    );
    ok(html.includes('<title>Sign In - acme-sales.example.app</title>'), 'gate: title uses destination');
    ok(html.includes('<p>Viewer lead.</p>') && !html.includes('Plain lead.'), 'gate: viewer lead replaces sign_in_lead');
    const styles = styleBodies(html);
    ok(styles.length === 1 && styles[0] === GATE_CSS, 'gate: single <style> equals pageCss');
    ok(cspOf(r).includes(sha256Token(GATE_CSS)), 'gate: CSP style-src carries the hash of pageCss');
    ok(!cspOf(r).includes('unsafe-inline'), 'gate: no unsafe-inline');
  }

  // Gate layout, no viewer: logo but no host line; title and lead as before.
  {
    const html = renderPage('sign-in', makeConfig({ gate: true }), {}).html;
    ok(html.includes(`data-screen="sign-in">${LOGO}<h1>`), 'gate/no viewer: logo directly before h1');
    ok(!html.includes('class="auth-host"'), 'gate/no viewer: no host line');
    ok(html.includes('<title>Sign In - Acme</title>'), 'gate/no viewer: title uses brand name');
    ok(html.includes('<p>Plain lead.</p>'), 'gate/no viewer: sign_in_lead');
  }

  // Gate layout without brandLogoHtml falls back to the escaped brand title.
  {
    const cfg = makeConfig({ gate: true });
    delete cfg.ui.brandLogoHtml;
    cfg.brand.name = 'A & <B>';
    const html = renderPage('sign-in', cfg, {}).html;
    ok(html.includes('data-screen="sign-in"><p class="brand-title">A &amp; &lt;B&gt;</p><h1>'), 'gate: title fallback escaped');
  }

  // Gate layout applies to error pages too.
  {
    const html = renderErrorPage({ config: makeConfig({ gate: true }), title: 'Oops', message: 'Bad' }).html;
    ok(!html.includes('<header class="band">') && html.includes(`data-screen="error">${LOGO}<h1>`), 'gate: error page');
  }

  // Band layout with viewer: header kept, host line before h1.
  {
    const html = renderPage('sign-in', makeConfig(), { viewerHost }).html;
    ok(html.includes('<body><header class="band">'), 'band: header kept');
    ok(html.includes(`data-screen="sign-in">${HOST_LINE}<h1>`), 'band: host line before h1');
    ok(html.includes('<title>Sign In - acme-sales.example.app</title>'), 'band: title uses destination');
  }

  // viewer_sign_in_lead absent -> sign_in_lead.
  {
    const html = renderPage('sign-in', makeConfig({ texts: { viewer_sign_in_lead: null } }), { viewerHost }).html;
    ok(html.includes('<p>Plain lead.</p>'), 'viewer lead falls back to sign_in_lead');
  }

  // Band layout without viewer: unchanged structure.
  {
    const html = renderPage('sign-in', makeConfig(), {}).html;
    ok(html.includes('<body><header class="band"><span class="brand-title">Acme</span></header><main class="content" data-screen="sign-in"><h1>'), 'band: unchanged');
    ok(!html.includes('class="auth-host"'), 'band: no host line');
  }

  // Values are escaped even if a caller passed something odd.
  {
    const html = renderPage('sign-in', makeConfig(), { viewerHost: { label: XSS, domain: '"x"' } }).html;
    ok(!html.includes(XSS), 'ui escapes label');
    ok(html.includes('&lt;script&gt;'), 'ui escaped label present');
  }

  // Icons on sign-in and link screens.
  {
    const signIn = renderPage('sign-in', makeConfig(), {}).html;
    const link = renderPage('link', makeConfig(), { linked: {} }).html;
    for (const [name, html] of [['sign-in', signIn], ['link', link]]) {
      const svgs = svgBlocks(html);
      ok(svgs.length === 2, `${name}: two provider icons (got ${svgs.length})`);
      for (const svg of svgs) {
        ok(svg.startsWith('<svg aria-hidden="true"'), `${name}: icon is aria-hidden`);
        ok(svg.includes('width="18" height="18"'), `${name}: icon is 18x18`);
        ok(!/<style/i.test(svg), `${name}: no <style> in icon`);
        ok(!/\sstyle=/i.test(svg), `${name}: no style= in icon`);
      }
      const google = svgs.find((s) => s.includes('#4285F4'));
      ok(
        google && ['#4285F4', '#34A853', '#FBBC05', '#EA4335'].every((c) => google.includes(`fill="${c}"`)),
        `${name}: Google mark uses the four colors`,
      );
      ok(svgs.some((s) => s.includes('fill="currentColor"')), `${name}: GitHub mark uses currentColor`);
    }
    ok(/<button type="submit"><svg aria-hidden="true"[^]*?<\/svg>Sign in with Google<\/button>/.test(signIn), 'sign-in: icon before Google label');
    ok(/<button type="submit"><svg aria-hidden="true"[^]*?<\/svg>Link GitHub<\/button>/.test(link), 'link: icon before GitHub label');
    const csp = cspOf(renderPage('sign-in', makeConfig(), {}));
    ok(csp.includes('https://accounts.google.com') && csp.includes('https://github.com'), 'sign-in: form-action keeps upstream origins');
    const linkCsp = cspOf(renderPage('link', makeConfig(), { linked: {} }));
    ok(linkCsp.includes('https://accounts.google.com') && linkCsp.includes('https://github.com'), 'link: form-action keeps upstream origins');
  }

  return errors.join('\n');
}

export function config_ui_summary(mjsText) {
  const dir = fs.mkdtempSync(path.join(process.cwd(), 'build', 'y1-cfg-'));
  const file = path.join(dir, 'config.mjs');
  try {
    fs.writeFileSync(file, mjsText, 'utf8');
    const res = spawnSync(
      process.execPath,
      [
        '--input-type=module',
        '-e',
        `import { createHash } from 'node:crypto';
         import { config } from ${JSON.stringify(pathToFileURL(file).href)};
         const ui = config.ui ?? {};
         const hash = "'sha256-" + createHash('sha256').update(ui.pageCss ?? '', 'utf8').digest('base64') + "'";
         process.stdout.write([
           'layout=' + (ui.layout ?? '(none)'),
           'header=' + ui.brandHeaderHtml,
           'logo=' + (ui.brandLogoHtml ?? '(none)'),
           'styleOk=' + (hash === ui.styleSrc),
           'viewerLead=' + config.texts?.viewer_sign_in_lead,
         ].join(';'));`,
      ],
      { encoding: 'utf8' },
    );
    return res.status === 0 ? res.stdout : `FAILED ${res.stderr}`;
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

export function check_flow() {
  const res = spawnSync(process.execPath, [thisFile, 'flow'], {
    encoding: 'utf8',
    timeout: 120000,
  });
  if (res.status !== 0) {
    return `flow FAILED (exit ${res.status})\n${res.stdout}\n${res.stderr}`.trim();
  }
  return '';
}

async function runFlow() {
  const { handlePassword } = await import('./yumemi/auth/password_flow.mjs');
  const errors = [];
  const ok = (cond, msg) => {
    if (!cond) errors.push(msg);
  };
  const vars = { VIEWER_DOMAIN: 'Example.App', PUBLIC_HOST: 'www.example.app' };
  const target = { vars: (name) => vars[name] };
  const STATE = 'abcdefghijklmnopqrstuvwxyz012345';
  const viewerTokens = { viewer: { domainEnv: 'VIEWER_DOMAIN' } };

  const sharedConfig = makeConfig({
    isSharedHost: true,
    hasViewer: true,
    brandFaceHostEnv: 'PUBLIC_HOST',
    faceHostEnvs: ['PUBLIC_HOST'],
    shortTokens: viewerTokens,
    human: null,
  });
  const ownConfig = { ...sharedConfig, isSharedHost: false };
  const context = (config) => ({ target, config, idpHost: 'id.example.app' });

  async function getSignIn(config, query) {
    const url = new URL(`https://id.example.app/auth/sign-in${query}`);
    const res = await handlePassword(new Request(url, { method: 'GET' }), url, context(config));
    return res.text();
  }

  async function postSignIn(config, query, form) {
    const url = new URL(`https://id.example.app/auth/sign-in${query}`);
    const body = new URLSearchParams(form);
    const req = new Request(url, {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded', accept: 'text/html' },
      body,
    });
    const res = await handlePassword(req, url, context(config));
    return { status: res.status, html: await res.text() };
  }

  const viewerReturn = `/oauth/viewer?host=acme-sales&state=${STATE}`;

  // Shared host, relative return.
  {
    const html = await getSignIn(sharedConfig, `?return=${encodeURIComponent(viewerReturn)}`);
    ok(html.includes(HOST_LINE), 'shared GET: host line');
    ok(html.includes('<title>Sign In - acme-sales.example.app</title>'), 'shared GET: title');
    ok(html.includes('<p>Viewer lead.</p>'), 'shared GET: viewer lead');
  }

  // Own host, absolute redirect_uri at the IdP host.
  {
    const html = await getSignIn(
      ownConfig,
      `?redirect_uri=${encodeURIComponent(`https://id.example.app${viewerReturn}`)}`,
    );
    ok(html.includes(HOST_LINE), 'own GET: host line');
  }

  // Error re-render (POST with an invalid email) keeps the host line.
  {
    const { status, html } = await postSignIn(sharedConfig, '', {
      email: 'not-an-email',
      password: 'abc123x',
      return: viewerReturn,
    });
    ok(status === 400, `shared POST error: status 400 (got ${status})`);
    ok(html.includes('role="alert"'), 'shared POST error: error banner rendered');
    ok(html.includes(HOST_LINE), 'shared POST error: host line kept');
    ok(html.includes('<title>Sign In - acme-sales.example.app</title>'), 'shared POST error: title kept');
  }

  // Rejected hosts and ordinary returns: no host line, no raw input.
  const bad = [
    ['xss', `/oauth/viewer?host=${encodeURIComponent(XSS)}&state=${STATE}`],
    ['dot', `/oauth/viewer?host=a.b&state=${STATE}`],
    ['long', `/oauth/viewer?host=${'a'.repeat(64)}&state=${STATE}`],
    ['empty', `/oauth/viewer?host=&state=${STATE}`],
    ['missing', `/oauth/viewer?state=${STATE}`],
    ['upper', `/oauth/viewer?host=Acme&state=${STATE}`],
    ['root', '/'],
    ['other path', `/oauth/viewerx?host=acme-sales&state=${STATE}`],
  ];
  for (const [name, ret] of bad) {
    const html = await getSignIn(sharedConfig, `?return=${encodeURIComponent(ret)}`);
    ok(!html.includes('class="auth-host"'), `${name}: no host line`);
    ok(!html.includes('<script>alert(1)'), `${name}: raw XSS never in HTML`);
    ok(html.includes('<title>Sign In - Acme</title>'), `${name}: title uses brand name`);
    ok(html.includes('<p>Plain lead.</p>'), `${name}: plain lead`);
  }
  {
    const { html } = await postSignIn(sharedConfig, '', {
      email: 'x',
      password: 'abc123x',
      return: `/oauth/viewer?host=${encodeURIComponent(XSS)}&state=${STATE}`,
    });
    ok(!html.includes('class="auth-host"') && !html.includes('<script>alert(1)'), 'POST xss: no host line, no raw XSS');
  }

  // Absolute URL on a different host, or own host given a relative return: no host line.
  {
    const html = await getSignIn(
      ownConfig,
      `?redirect_uri=${encodeURIComponent(`https://www.example.app${viewerReturn}`)}`,
    );
    ok(!html.includes('class="auth-host"'), 'own GET other host: no host line');
  }

  // Viewer not configured, or the domain env is missing/invalid: no host line.
  {
    const noViewer = { ...sharedConfig, shortTokens: { viewer: null } };
    const html = await getSignIn(noViewer, `?return=${encodeURIComponent(viewerReturn)}`);
    ok(!html.includes('class="auth-host"'), 'no viewer config: no host line');
    const badDomain = {
      ...sharedConfig,
      shortTokens: { viewer: { domainEnv: 'NOPE' } },
    };
    const html2 = await getSignIn(badDomain, `?return=${encodeURIComponent(viewerReturn)}`);
    ok(!html2.includes('class="auth-host"'), 'missing domain env: no host line');
  }

  // Other screens never get the host line even with a viewer return.
  {
    const url = new URL(`https://id.example.app/auth/sign-up?return=${encodeURIComponent(viewerReturn)}`);
    const res = await handlePassword(new Request(url, { method: 'GET' }), url, context(sharedConfig));
    if (res) {
      const html = await res.text();
      ok(!html.includes('class="auth-host"'), 'sign-up: no host line');
    }
  }

  if (errors.length > 0) {
    console.error(errors.join('\n'));
    process.exit(1);
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === thisFile && process.argv[2] === 'flow') {
  await runFlow();
}

// yumemi yumemi/server — Shared helper to strip IdP `__Host-auth*` cookies in SharedHost app setups.
// Independent of `cloudflare:workers`, imported by both `worker.mjs` and `target/lambda.mjs`.
const AUTH_COOKIE_NAMES = new Set(['__Host-auth', '__Host-auth_up', '__Host-auth_verify']);

export function stripAuthCookies(request) {
  const raw = request.headers.get('cookie');
  if (!raw || !raw.includes('__Host-auth')) return request;
  const kept = [];
  let removed = false;
  for (const part of raw.split(';')) {
    const trimmed = part.trim();
    if (!trimmed) continue;
    const eq = trimmed.indexOf('=');
    const name = eq < 0 ? trimmed : trimmed.slice(0, eq).trim();
    if (AUTH_COOKIE_NAMES.has(name)) {
      removed = true;
    } else {
      kept.push(trimmed);
    }
  }
  if (!removed) return request;
  const headers = new Headers(request.headers);
  if (kept.length > 0) headers.set('cookie', kept.join('; '));
  else headers.delete('cookie');
  return new Request(request, { headers });
}

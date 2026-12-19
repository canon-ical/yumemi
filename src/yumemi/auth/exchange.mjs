// yumemi yumemi/auth ── 短命 ES256 JWT / JWKS / proof revoke 初期フック(F12b で本実装)。
export async function handleJwks(_request, _url, _context) {
  return null;
}

export async function systemToken(_db, _sql, _target, _config, _args) {
  return null;
}

export async function systemProofRevoke(_db, _sql, _app, _args) {
  return null;
}

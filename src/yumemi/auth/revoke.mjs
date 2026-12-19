// yumemi yumemi/auth ── IdP 1 取引一括失効 & App revoke_pending_version 押し切り(spec-03 / spec-04)。
// 失敗時は内部 cause を外部 HTTP 応答や console.error ログへ絶対に展開しない。

export function revokePendingError({ connector = 'app', flags = {} } = {}) {
  const err = new Error('revoke_pending');
  err.status = 503;
  err.code = 'revoke_pending';
  err.connector = connector;
  if (flags.passwordChanged) err.password_changed = true;
  if (flags.credentialsErased) err.credentials_erased = true;
  return err;
}

/**
 * commit 済みの credential_version を AppSystem.revoke へ押し切り、
 * 成功したら auth.party.revoke_pending_version を CAS で NULL に戻す。
 * App 呼び出し・クリアのどちらが失敗しても revoke_pending_version は DB に残したまま 503 revoke_pending を投げる。
 */
export async function pushPendingRevoke(db, sql, app, party, version, flags = {}) {
  const ver = Number(version);
  if (!Number.isInteger(ver) || ver < 0 || !app || typeof app.revoke !== 'function') {
    throw revokePendingError({ connector: 'app', flags });
  }
  let connector = 'app';
  try {
    await app.revoke(party, ver);
    await db.query(sql['auth/clear_revoke_pending'], [party, ver], 'clear_revoke_pending');
  } catch (cause) {
    if (typeof cause?.connector === 'string' && cause.connector) {
      connector = cause.connector;
    }
    throw revokePendingError({ connector, flags });
  }
}

/**
 * 新規 session / 認可コード / token 発行前に必ず呼ぶ押し切りゲート。
 * revoke_pending_version が非 null の場合、押し切りに成功するまで新しい資格を発行させない。
 */
export async function ensureRevokeFlushed(db, sql, app, party, revokePendingVersion) {
  if (revokePendingVersion !== null && revokePendingVersion !== undefined) {
    await pushPendingRevoke(db, sql, app, party, Number(revokePendingVersion));
  }
}

/**
 * IdP 1 取引で credential_version + 1 / revoke_pending_version 設定 /
 * browser・ticket・(条件付き)oauth_code・proof を一括失効し、直後に App へ押し切る。
 */
export async function revokePartyAll(
  db,
  sql,
  app,
  party,
  { setDisabled = false, flags = {} } = {},
) {
  const rows = await db.query(
    sql['auth/revoke_party_all'],
    [party, Boolean(setDisabled)],
    'revoke_party_all',
  );
  const row = rows?.[0];
  if (!row) return null;
  const version = Number(row.version);
  await pushPendingRevoke(db, sql, app, row.party, version, flags);
  return { party: row.party, version };
}

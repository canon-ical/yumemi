// yumemi yumemi/server — Bidirectional DB physical/role isolation self-check.
// In PostgreSQL, passing a nonexistent schema name directly to `has_schema_privilege(current_user, 'auth', 'USAGE')`
// raises SQLSTATE 3F000, so always look up `n.oid` via `pg_namespace` and check `has_schema_privilege(n.oid, 'USAGE')`.
// Failures (`forbidden === true` or transport errors) are never cached.

export const dbCacheKey = Symbol.for('yumemi.db.cacheKey');

const verifiedUrls = new Set();
const verifiedEnvs = new WeakMap();

export function normalizeConnectionIdentity(conn) {
  if (typeof conn !== 'string' || !conn) return '';
  try {
    const parsed = new URL(conn);
    return `${parsed.protocol}//${parsed.username}@${parsed.host}${parsed.pathname}${parsed.search}`;
  } catch {
    return conn;
  }
}

export const APP_ISOLATION_SQL =
  "SELECT EXISTS (SELECT 1 FROM pg_namespace n WHERE n.nspname = 'auth' AND has_schema_privilege(n.oid, 'USAGE')) AS forbidden;";

function sqlString(value) {
  return "'" + String(value).replace(/'/g, "''") + "'";
}

export function authIsolationSql(extraSchemas = []) {
  const seen = new Set(['app', 'framework']);
  for (const name of extraSchemas) {
    if (typeof name === 'string' && name && name !== 'auth') seen.add(name);
  }
  const list = [...seen].map(sqlString).join(', ');
  return `SELECT EXISTS (SELECT 1 FROM pg_namespace n WHERE n.nspname IN (${list}) AND has_schema_privilege(n.oid, 'USAGE')) AS forbidden;`;
}

function connectionStringOf(env, bindingName) {
  if (typeof env?.DATABASE_URL === 'string' && env.DATABASE_URL) return env.DATABASE_URL;
  const binding = bindingName ? env?.[bindingName] : null;
  if (typeof binding === 'string' && binding) return binding;
  if (typeof binding?.connectionString === 'string' && binding.connectionString) {
    return binding.connectionString;
  }
  return null;
}

export function guardedDatabase(makeDb, { side, sql, bindingName = null }) {
  return (env, observe) => {
    const db = makeDb(env, observe);
    const conn = connectionStringOf(env, bindingName);
    const urlKey = conn ? `${side}:${conn}` : null;
    const holder =
      !urlKey && env && typeof env === 'object'
        ? bindingName && typeof env[bindingName] === 'object' && env[bindingName]
          ? env[bindingName]
          : env
        : null;
    const cacheIdentity = conn
      ? `${side}:${normalizeConnectionIdentity(conn)}`
      : holder ?? makeDb;

    async function ensureIsolated() {
      if (urlKey && verifiedUrls.has(urlKey)) return;
      if (holder && verifiedEnvs.get(holder)?.has(side)) return;
      const rows = await db.query(sql, [], `${side}_db_isolation`);
      if (rows?.[0]?.forbidden === true) {
        try {
          console.error(JSON.stringify({ yumemi: 'db.isolation_violated', side }));
        } catch {}
        throw Object.assign(new Error('unavailable'), {
          status: 503,
          code: 'unavailable',
          isolationViolated: true,
        });
      }
      if (urlKey) {
        verifiedUrls.add(urlKey);
      } else if (holder) {
        let sides = verifiedEnvs.get(holder);
        if (!sides) {
          sides = new Set();
          verifiedEnvs.set(holder, sides);
        }
        sides.add(side);
      }
    }

    // Forward the wrapped DB's `connector` (e.g. 'postgres' from `postgres.mjs`) for runtime 503 diagnostics
    return {
      connector: db.connector,
      [dbCacheKey]: cacheIdentity,
      async query(text, params, key) {
        await ensureIsolated();
        return db.query(text, params, key);
      },
      async transaction(operations) {
        await ensureIsolated();
        return db.transaction(operations);
      },
    };
  };
}

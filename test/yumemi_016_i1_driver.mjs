// yumemi-016-i1 ── 両方の指し先が使う同じ偽の DB の driver。`yumemi/server/driver.mjs` の代わりに、Workers の束(esbuild の alias)と
// Lambda の殻(node の registerHooks)の両方へ差す。文の字は送らず、鍵(`<service>/<query>`・`framework/*`・`verb/*`)と穴の値だけを
// env `DATABASE_URL`(`yumemi_016_i1_check.mjs` の node の HTTP)へ POST する。表の中身と答えはその HTTP の側が持つ。
// DB の外の失敗は driver.mjs と同じ `connector:'neon', status:503`、DB の誤り(`code` が 5 桁)はそのまま投げる。
const send = async (env, body) => {
  let reply;
  try {
    reply = await fetch(String(env.DATABASE_URL), { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
  } catch (error) {
    throw Object.assign(new Error(String(error?.message ?? error)), { connector: 'neon', status: 503 });
  }
  const answer = await reply.json();
  if (answer.error) throw Object.assign(new Error(answer.error.message), { code: answer.error.code });
  return answer.result;
};
// `SELECT 1` ほか鍵の無い文(health)は字の頭を鍵にする
const keyOf = (text, key) => key ?? `text:${String(text).trim().slice(0, 40)}`;

export function useSqlEndpoint() {}
export function database(env, observe = () => {}) {
  if (!env.DATABASE_URL) throw new Error('DATABASE_URL is missing');
  return {
    async query(text, params, key) {
      const rows = await send(env, { op: 'query', key: keyOf(text, key), params: params ?? [] });
      observe({ kind: 'query', key: keyOf(text, key) });
      return rows;
    },
    async transaction(operations) {
      if (!operations.length) return [];
      const result = await send(env, { op: 'transaction', ops: operations.map((x) => ({ key: keyOf(x.sql, x.key), params: x.params ?? [] })) });
      observe({ kind: 'transaction', statements: operations.length });
      return result;
    },
  };
}

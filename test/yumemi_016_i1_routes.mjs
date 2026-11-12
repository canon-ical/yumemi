// yumemi-016-i1 ── wrangler の `routes` の pattern の当て方(縁の Worker と check の突き合わせが同じ関数を使う)。
// pattern は `<host>/<path>`。host の頭の `*` は任意の頭、path の尻の `*` は任意の残り(空も)。尻に `*` の無い path は完全一致。
// 当たる route が複数なら、より狭いものを取る:host に `*` の無いものを先に、次に path の `*` を除いた字の長いものを先に
// (Cloudflare の文書の「より specific な route が勝つ」の読み。同じ長さの 2 本は宣言の順)。返りは route の `worker` か null。
export function matches(pattern, host, pathname) {
  const slash = pattern.indexOf('/');
  const patternHost = slash < 0 ? pattern : pattern.slice(0, slash);
  const patternPath = slash < 0 ? '/*' : pattern.slice(slash);
  const hostOk = patternHost.startsWith('*') ? host.endsWith(patternHost.slice(1)) : host === patternHost;
  if (!hostOk) return false;
  return patternPath.endsWith('*') ? pathname.startsWith(patternPath.slice(0, -1)) : pathname === patternPath;
}

const narrowness = (pattern) => {
  const slash = pattern.indexOf('/');
  const host = slash < 0 ? pattern : pattern.slice(0, slash);
  const at = slash < 0 ? '' : pattern.slice(slash).replace(/\*$/, '');
  return [host.startsWith('*') ? 0 : 1, at.length];
};

export function pickRoute(routes, host, pathname) {
  let best = null;
  for (const route of routes) {
    if (!matches(route.pattern, host, pathname)) continue;
    if (best === null) { best = route; continue; }
    const [a1, a2] = narrowness(route.pattern), [b1, b2] = narrowness(best.pattern);
    if (a1 > b1 || (a1 === b1 && a2 > b2)) best = route;
  }
  return best?.worker ?? null;
}

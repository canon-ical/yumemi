// Wrangler route pattern matching shared by the edge worker and route checks.
// Patterns have the form `<host>/<path>`: a leading `*` in host matches any prefix; a trailing `*`
// in path matches any suffix (including empty); otherwise the path must match exactly.
// When multiple routes match, the most specific wins: exact host before wildcard host, then longer
// path prefix before shorter (ties keep declaration order). Returns the matching `worker` or null.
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

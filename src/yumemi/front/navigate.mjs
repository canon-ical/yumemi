// yumemi yumemi/front -- Client-side navigation between Pages using the Navigation API.
// The generated `priv/static/_yumemi/client.mjs` calls `start({routes, csp})`, where `routes` lists
// page route patterns on the same surface and `csp` maps route patterns with a gate CSP to their
// header values.
//
// Link interception, history, back/forward, scrolling, focus, aborting, and hash handling are
// delegated to the browser's Navigation API. Only user-initiated push/replace (link clicks, GET
// forms), same-document traverse, and marked `reload()` calls are intercepted via `intercept()`,
// and only when both current and destination paths match `routes` and share the CSP of the
// initially loaded document (CSP headers only take effect on full document loads). Scroll and focus
// keep the `after-transition` default (except `reload()`, which keeps scroll manual). In-page hash
// changes, modified clicks, targets, downloads, cross-origin URLs, and POST forms stay native.
// Browsers without the Navigation API fall back to full page loads.
//
// The framework handles seven responsibilities: fetching, swap eligibility, head diffing,
// stylesheet waiting, body swapping, interactive component reconnection (via already-defined custom
// elements connecting on swap, with no `boot()` call), and pageview markers. Any non-200 response,
// non-HTML body, mismatched CSP header, or page containing extra scripts falls back to a full load
// via `location.replace` (the URL has already updated). Redirects are fetched with `follow`, then
// opened via a full load at the final URL so reloading does not replay the original GET. Using
// `mode: "same-origin"` fails cross-origin redirects before sending a second request.
//
// Head diffing keeps identical elements (`outerHTML`) in place and patches only the difference in
// order so unchanged `<link rel="stylesheet">` tags are never recreated. Newly added head
// stylesheets and body-only stylesheets are preloaded with `media="not all"` before swapping body;
// body-only stylesheet copies stay in head until the body links finish loading.
//
// Failure pages: when a surface declares a failure page, the shell returns error responses (403,
// 404, 5xx) as HTML with the original status code and header `x-yumemi-failure: <status>`. Marked
// HTML responses swap like 200 (subject to CSP and `swappable` checks) without a second load;
// pageview markers are only added to 200 responses.
//
// Pageviews: fetches send `x-yumemi-navigate: 1` so the gate emits `<meta name="yumemi-pageview">`
// instead of the script tag. This module does not send beacons itself; it replaces the meta tag on
// every swap so only the incoming page's marker exists at `navigatesuccess`. The sender inspects
// `navigation.transition.navigationType` to classify the transition.
//
// `reload()` triggers `navigation.reload()` when the current page is in `routes`, refetching in
// place with manual scroll restoration and no new history entry.
//
// Aborted fetch race: if a same-document navigation (hash click, `pushState`/`replaceState`)
// aborts an in-flight fetch, the URL changes while the body does not. If no newer intercepted or
// document-leaving navigation followed, the page reloads to keep URL and DOM in sync.
//
// Same-document history entries pushed by escape-hatch JS via `pushState` keep the current DOM,
// so traversing back to them is left to the browser rather than refetching. Each entry key records
// its rendered content sequence number. The interactive component runtime never calls `pushState`
// (list reloads use `go` with `replace`).

const clientSrc = "/_yumemi/client.mjs";
/// Header marking a client-navigation fetch so the gate emits a pageview meta marker instead of a script.
export const navigateHeader = "x-yumemi-navigate";
const pageviewName = "yumemi-pageview";
/// Header attached by the shell to rendered failure pages (value is the original status code).
export const failureHeader = "x-yumemi-failure";

/// Returns true if the response status is swappable: 200 or a marked failure page.
export function swappableStatus(response) {
  return response.status === 200 || (response.status >= 400 && response.headers.has(failureHeader));
}

/// Returns true if `pathname` matches `route` (e.g. `/muse/:handle/reserve`), using the same rule
/// as the gate's `matchRoute`: equal segment count, non-empty `:param`, exact or `_`/`-` match.
export function matches(route, pathname) {
  const expected = route.split("/");
  const actual = pathname.split("/");
  if (expected.length !== actual.length) return false;
  return expected.every((segment, index) =>
    segment.startsWith(":")
      ? actual[index] !== ""
      : segment === actual[index] || segment.replaceAll("_", "-") === actual[index]);
}

/// Normalizes one route table entry to `{route, csp}` (bare strings have no CSP).
function row(entry) {
  return typeof entry === "string" ? { route: entry, csp: null } : { route: entry.route, csp: entry.csp ?? null };
}

/// Returns the CSP for `pathname` (`null` if none), or `undefined` if unmatched or matched rows disagree.
export function policy(routes, pathname) {
  let found;
  for (const entry of routes) {
    const { route, csp } = row(entry);
    if (!matches(route, pathname)) continue;
    if (found !== undefined && found !== csp) return undefined;
    found = csp;
  }
  return found;
}

export function routed(routes, pathname) {
  return policy(routes, pathname) !== undefined;
}

/// Returns true if the response CSP header matches the expected destination CSP (both absent also matches).
export function samePolicy(headers, csp) {
  return (headers.get("content-security-policy") ?? null) === csp;
}

/// Marker in `navigation.reload` info so plain `location.reload()` is not intercepted.
const refreshInfo = { yumemi: "reload" };
/// Marker for runtime-initiated navigations (`After` GoTo and list reloads).
const goInfo = "go";

/// Returns the destination URL if the navigate event should be intercepted, else `null`.
/// Intercepts user-initiated push/replace, traverse, and marked reloads that are interceptable and
/// not hash changes, downloads, or POST forms. `loaded` is the CSP of the initially loaded document;
/// destinations with a different CSP are not intercepted.
export function accept(event, routes, location, loaded = policy(routes, location.pathname)) {
  if (!event.canIntercept || event.defaultPrevented || event.hashChange) return null;
  if (event.downloadRequest != null || event.formData != null) return null;
  const type = event.navigationType;
  if (type === "reload" ? event.info?.yumemi !== refreshInfo.yumemi : type !== "traverse" && !event.userInitiated && event.info?.yumemi !== goInfo) return null;
  let url;
  try { url = new URL(event.destination.url); } catch (_error) { return null; }
  if (url.origin !== location.origin) return null;
  const here = policy(routes, location.pathname);
  const there = policy(routes, url.pathname);
  if (here === undefined || there === undefined || here !== loaded || there !== loaded) return null;
  return url;
}

/// Returns true for unintercepted same-document traversals (not hash-only) that must fall back to
/// a full reload so the URL and DOM do not drift out of sync.
export function stale(event) {
  return event.canIntercept && event.navigationType === "traverse" && event.destination?.sameDocument === true && !event.hashChange;
}

/// Returns true if the fetched document is safe to swap (exactly one client script in head, no other scripts).
export function swappable(doc) {
  const scripts = [...doc.querySelectorAll("script")];
  const client = scripts.filter((script) => script.getAttribute("src") === clientSrc && script.getAttribute("type") === "module");
  if (client.length !== 1 || scripts.length !== 1 || client[0].parentElement !== doc.head) return false;
  return Boolean(doc.body);
}

/// Computes the longest common subsequence between current and incoming head node keys. Returns,
/// for each incoming index, the matched current index or `-1`, keeping matched nodes in place.
export function common(current, incoming) {
  const rows = current.length;
  const columns = incoming.length;
  const table = Array.from({ length: rows + 1 }, () => new Array(columns + 1).fill(0));
  for (let i = rows - 1; i >= 0; i -= 1) {
    for (let j = columns - 1; j >= 0; j -= 1) {
      table[i][j] = current[i] === incoming[j] ? table[i + 1][j + 1] + 1 : Math.max(table[i + 1][j], table[i][j + 1]);
    }
  }
  const match = new Array(columns).fill(-1);
  let i = 0;
  let j = 0;
  while (i < rows && j < columns) {
    if (current[i] === incoming[j]) {
      match[j] = i;
      i += 1;
      j += 1;
    } else if (table[i + 1][j] >= table[i][j + 1]) i += 1;
    else j += 1;
  }
  return match;
}

// Marker for head copies of incoming body stylesheets held until the body links finish loading.
const holdMark = "data-yumemi-hold";
// Maximum wait for stylesheets so unreachable CSS cannot stall navigation.
const holdLimit = 3000;
// Media query keeping preloading stylesheets inactive until commit.
const quietMedia = "not all";

// Ensure `<meta name="yumemi-pageview">` is always replaced with the incoming page's marker.
let marks = 0;

function nodeKey(node) {
  if (node.nodeType === 1 && node.localName === "meta" && node.getAttribute("name") === pageviewName) return `#mark:${(marks += 1)}`;
  return node.nodeType === 1 ? node.outerHTML : `#${node.nodeType}:${node.nodeValue}`;
}

function isStylesheet(node) {
  return node.nodeType === 1 && node.localName === "link" && /(^|\s)stylesheet(\s|$)/i.test(node.getAttribute("rel") ?? "");
}

function stylesheets(root) {
  const found = [];
  const walk = (node) => {
    for (const child of node.childNodes) {
      if (isStylesheet(child)) found.push(child);
      else if (child.nodeType === 1) walk(child);
    }
  };
  walk(root);
  return found;
}

/// Waits for a stylesheet link to load, error, or time out. Call before inserting the link.
function settled(link, limit) {
  return new Promise((resolve) => {
    const done = () => {
      clearTimeout(timer);
      link.removeEventListener("load", done);
      link.removeEventListener("error", done);
      resolve();
    };
    const timer = setTimeout(done, limit);
    link.addEventListener("load", done);
    link.addEventListener("error", done);
  });
}

function setMedia(node, media) {
  if (media === null) node.removeAttribute("media");
  else node.setAttribute("media", media);
}

/// Stages swapping `doc` into `target`. `keep` identifies head children to preserve (the client
/// script). `ready` resolves once newly added head stylesheets and body-only stylesheet holds finish
/// loading under an inactive media query. `commit()` applies the head diff and swaps body;
/// `cancel()` removes staged nodes.
export function stage(target, doc, keep, limit = holdLimit) {
  const head = target.head;
  const current = [...head.childNodes].filter((node) => !keep(node) && !(node.nodeType === 1 && node.hasAttribute(holdMark)));
  const incoming = [...doc.head.childNodes].filter((node) => !keep(node));
  const match = common(current.map(nodeKey), incoming.map(nodeKey));
  const kept = new Set(match.filter((index) => index >= 0).map((index) => current[index]));
  const outgoing = current.filter((node) => !kept.has(node));
  const final = incoming.map((node, index) => (match[index] >= 0 ? current[match[index]] : target.adoptNode(node)));
  const placed = new Set(kept);
  const waits = [];
  const quiet = [];
  // Insert new nodes in reverse order before the next placed node so kept nodes never move.
  const place = (only) => {
    let next = null;
    for (let index = final.length - 1; index >= 0; index -= 1) {
      const node = final[index];
      if (!placed.has(node) && only(node)) {
        if (isStylesheet(node)) {
          quiet.push([node, node.getAttribute("media")]);
          waits.push(settled(node, limit));
          node.setAttribute("media", quietMedia);
        }
        head.insertBefore(node, next);
        placed.add(node);
      }
      if (placed.has(node)) next = node;
    }
  };
  place(isStylesheet);
  // Preload body-only stylesheets via temporary copies in head (skip hrefs already in incoming head).
  const headHrefs = new Set(final.filter(isStylesheet).map((node) => node.getAttribute("href")));
  const bodyLinks = doc.body ? stylesheets(doc.body).filter((link) => !headHrefs.has(link.getAttribute("href"))) : [];
  const holds = bodyLinks.map((link) => {
    const copy = target.createElement("link");
    for (const name of link.getAttributeNames()) copy.setAttribute(name, link.getAttribute(name));
    copy.setAttribute(holdMark, "");
    quiet.push([copy, link.getAttribute("media")]);
    waits.push(settled(copy, limit));
    copy.setAttribute("media", quietMedia);
    head.appendChild(copy);
    return copy;
  });
  const ready = Promise.all(waits).then(() => undefined);
  const commit = () => {
    place(() => true);
    for (const [node, media] of quiet) setMedia(node, media);
    for (const node of outgoing) node.remove();
    const lang = doc.documentElement?.getAttribute("lang") ?? null;
    if (lang !== null) target.documentElement.setAttribute("lang", lang);
    const body = target.adoptNode(doc.body);
    const done = bodyLinks.map((link) => settled(link, limit));
    target.body.replaceWith(body);
    // Remove temporary head copies once body stylesheets finish loading.
    return Promise.all(done).then(() => { for (const copy of holds) copy.remove(); });
  };
  const cancel = () => {
    for (const [node] of quiet) node.remove();
  };
  return { ready, commit, cancel };
}

// Reload hook registered by `start`; null if not started.
let refresh = null;

/// Runtime navigation (`After` GoTo and list reloads). Uses client navigation when in `routes`,
/// else a full page load. `replace` replaces the history entry; `keep` restores scroll and focus
/// on the matching `{tag, name}` control.
export function go(href, { replace = false, keep = null, count = true } = {}) {
  // Uncounted navigation (e.g. list reload): if it falls back to a full load, the sender skips it once.
  if (!count) markUncounted(href);
  if (going !== null) return going(href, replace, keep, count);
  if (replace) globalThis.location.replace(href);
  else globalThis.location.assign(href);
}

let going = null;

/// sessionStorage key for skipping one pageview (`{href, at}`, valid for 10 seconds).
export const uncountedKey = "yumemi:uncounted";

function markUncounted(href) {
  try {
    sessionStorage.setItem(uncountedKey, JSON.stringify({ href: new URL(href, globalThis.location.href).href, at: Date.now() }));
  } catch (_error) {}
}

/// Reloads after a write: uses client navigation when the current page is in `routes`, else a full load.
export function reload() {
  if (refresh !== null) return refresh();
  globalThis.location.assign(globalThis.location.href);
}

/// Builds a `{route, csp}` table from generated `routes` and `csp` map.
export function table(routes, csp = {}) {
  return routes.map((route) => ({ route, csp: Object.hasOwn(csp, route) ? csp[route] : null }));
}

/// Returns true if the browser supports Navigation API `navigate` events and `intercept()`.
export function supported(scope = globalThis) {
  return typeof scope.navigation?.addEventListener === "function" && typeof scope.NavigateEvent?.prototype?.intercept === "function";
}

export function start({ routes: paths, csp = {} }) {
  if (typeof window === "undefined" || !supported()) return;
  const navigation = globalThis.navigation;
  const routes = table(paths, csp);
  const keep = (node) => node.nodeName === "SCRIPT" && node.getAttribute("src") === clientSrc;
  // CSP of the initially loaded page (client navigation only moves between pages with the same CSP).
  const loaded = policy(routes, globalThis.location.pathname);
  // On failure, open the destination via a full load (non-user-initiated so it is not re-intercepted).
  const load = (url) => globalThis.location.replace(url.href);
  // Sequence number for intercepted and document-leaving navigations; aborted fetches only reload if latest.
  let latest = 0;
  // History entry key -> rendered content sequence number (0 is the initial document).
  let shown = 0;
  let shownSeq = 0;
  const contents = new Map();
  if (navigation.currentEntry) contents.set(navigation.currentEntry.key, shown);
  // Use `location.reload()` because `location.replace` to the same URL with a `#` only scrolls.
  const stopped = (id) => {
    setTimeout(() => {
      if (latest === id) globalThis.location.reload();
    }, 0);
  };
  // Final URL of a redirected same-origin response, preserving the original hash when the target omits one
  // (matching browser redirect behavior since `response.url` drops fragments).
  const landing = (url, response) => {
    try {
      const to = new URL(response.url);
      if (to.origin !== url.origin) return url;
      if (to.hash === "" && url.hash !== "") to.hash = url.hash;
      return to;
    } catch (_error) {
      return url;
    }
  };
  const swap = async (url, signal, id, focus) => {
    const csp = policy(routes, url.pathname);
    let response;
    try {
      response = await fetch(url.href, {
        credentials: "same-origin",
        redirect: "follow",
        mode: "same-origin",
        cache: "no-store",
        headers: { accept: "text/html", [navigateHeader]: "1" },
        signal,
      });
    } catch (_error) {
      if (signal.aborted) return stopped(id);
      return load(url);
    }
    if (response.redirected) return load(landing(url, response));
    const type = response.headers.get("content-type") ?? "";
    if (response.type === "opaqueredirect" || !swappableStatus(response) || !type.startsWith("text/html") || !samePolicy(response.headers, csp)) {
      return load(url);
    }
    let html;
    try { html = await response.text(); } catch (_error) { if (signal.aborted) return stopped(id); return load(url); }
    if (signal.aborted) return stopped(id);
    const doc = new DOMParser().parseFromString(html, "text/html");
    if (!swappable(doc)) return load(url);
    const staged = stage(document, doc, keep);
    await staged.ready;
    if (signal.aborted) { staged.cancel(); return stopped(id); }
    void staged.commit();
    shown = ++shownSeq;
    if (focus !== null) {
      const control = document.querySelector(`${focus.tag} [name="${CSS.escape(focus.name)}"]`);
      control?.focus({ preventScroll: true });
    }
  };
  refresh = () => {
    if (!routed(routes, globalThis.location.pathname)) return globalThis.location.assign(globalThis.location.href);
    navigation.reload({ info: refreshInfo });
  };
  going = (href, replace, keepFocus, count) => {
    const url = new URL(href, globalThis.location.href);
    if (!routed(routes, url.pathname)) return replace ? globalThis.location.replace(url.href) : globalThis.location.assign(url.href);
    const info = count ? { yumemi: goInfo, keep: keepFocus } : { yumemi: goInfo, keep: keepFocus, count: false };
    navigation.navigate(url.href, { history: replace ? "replace" : "push", info });
  };
  navigation.addEventListener("navigatesuccess", () => {
    if (navigation.currentEntry) contents.set(navigation.currentEntry.key, shown);
  });
  navigation.addEventListener("navigate", (event) => {
    // Let the browser handle traversals to history entries that still share the current DOM.
    if (event.navigationType === "traverse" && event.destination?.sameDocument && contents.get(event.destination.key) === shown) return;
    const url = accept(event, routes, globalThis.location, loaded);
    // Keep scroll manual for reloads (default would reset to top); push and traverse use browser defaults.
    if (url !== null) {
      const id = ++latest;
      const keepFocus = event.info?.yumemi === goInfo ? event.info.keep ?? null : null;
      const manual = event.navigationType === "reload" || keepFocus !== null;
      event.intercept({
        handler: () => swap(url, event.signal, id, keepFocus),
        scroll: manual ? "manual" : "after-transition",
        ...(keepFocus !== null ? { focusReset: "manual" } : {}),
      });
    } else if (stale(event)) {
      latest += 1;
      event.intercept({ handler: () => load(new URL(event.destination.url)) });
    } else if (!event.destination?.sameDocument) {
      // Document-leaving navigation; do not reload for any aborted fetch.
      latest += 1;
    }
  });
}

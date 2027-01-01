// yumemi yumemi/front -- Pageview beacon sender.
// The generated `priv/static/_yumemi/client.mjs` calls `start({endpoint, key, fields})` once.
// This is the sole sender; neither the gate's inline script nor `navigate.mjs` sends beacons.
//
// The gate only inserts `<meta name="yumemi-pageview">` on eligible 200 HTML responses. This module
// sends one beacon in two cases, whenever the current document carries that meta tag:
// - Initial load: in `requestIdleCallback` after `load` (waiting for `prerenderingchange` if
//   prerendering). Kind is `reload` for reload navigations, else `initial`. Skips bfcache restores.
// - Client navigation: on Navigation API `navigatesuccess` (after the incoming meta tag is in the
//   DOM). Kind is `reload` or `spa`. Only counts intercepted navigations (`navigation.transition != null`);
//   ignores hash changes and bare `history.pushState` / `replaceState`.
//
// Only declared `fields` are included in the payload, plus a generated event `id` (`crypto.randomUUID()`).
// On send failure, retries once with the same payload/id so the endpoint can deduplicate. The
// previous event id is kept in `sessionStorage` under `key`.

const mark = 'meta[name="yumemi-pageview"]';
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/// Returns true if the current document contains the gate's pageview meta marker.
export function marked(doc = globalThis.document) {
  return doc?.head?.querySelector(mark) != null || doc?.querySelector?.(mark) != null;
}

/// Builds the beacon payload. `fields` lists declared field specs (`query` has `{name, param, max}`),
/// `url` is the page URL, and `from` is the previous URL string or null (`document.referrer` on
/// initial load, prior location on client navigation).
export function pageviewPayload({ fields, id, at, kind, url, previous, from, origin }) {
  const payload = { id };
  for (const field of fields) {
    switch (field.type) {
      case "kind": payload.kind = kind; break;
      case "client_at": payload.client_at = at; break;
      case "path": payload.path = url.pathname; break;
      case "previous": if (previous) payload.prev = previous; break;
      case "referrer": {
        if (previous || !from) break;
        try {
          const referrer = new URL(from);
          if (referrer.origin === origin) payload.referrer_path = referrer.pathname;
          else payload.referrer_host = referrer.host;
        } catch (_) {}
        break;
      }
      case "query": {
        const value = url.searchParams.get(field.param);
        if (value && new RegExp("^[a-z0-9_]{1," + field.max + "}$").test(value)) payload[field.name] = value;
        break;
      }
    }
  }
  return payload;
}

function readPrevious(key) {
  try {
    const value = sessionStorage.getItem(key);
    return value && uuid.test(value) ? value : null;
  } catch (_) {
    return null;
  }
}

// Marker set by `navigate.mjs` `go(.., {count: false})` (`{href, at}`, valid 10s). Clears and returns true on match.
const uncountedKey = "yumemi:uncounted";

function uncounted(href) {
  try {
    const raw = sessionStorage.getItem(uncountedKey);
    if (raw === null) return false;
    const mark = JSON.parse(raw);
    if (mark?.href !== href) return false;
    sessionStorage.removeItem(uncountedKey);
    return typeof mark.at === "number" && Date.now() - mark.at < 10000;
  } catch (_error) {
    return false;
  }
}

function idle(run) {
  if ("requestIdleCallback" in globalThis) globalThis.requestIdleCallback(run, { timeout: 1000 });
  else globalThis.requestAnimationFrame?.(run) ?? setTimeout(run, 0);
}

export function start({ endpoint, key, fields }) {
  if (typeof window === "undefined" || typeof document === "undefined") return;
  const send = (kind, url, from) => {
    const previous = readPrevious(key);
    const id = crypto.randomUUID();
    const body = JSON.stringify(pageviewPayload({
      fields, id, at: new Date().toISOString(), kind, url, previous, from, origin: location.origin,
    }));
    try { sessionStorage.setItem(key, id); } catch (_) {}
    const post = () => fetch(endpoint, { method: "POST", headers: { "content-type": "application/json" }, body, keepalive: true });
    void post().catch(() => post().catch(() => {}));
  };

  // Page load: capture the loaded URL in case client navigation changes it before idle fires.
  const shown = new URL(location.href);
  const entry = performance.getEntriesByType?.("navigation")?.[0];
  // New tab (navigation with opener): do not inherit the opener tab's previous-event chain.
  try { if (window.opener && entry?.type === "navigate") sessionStorage.removeItem(key); } catch (_) {}
  if (marked() && !uncounted(location.href)) {
    const initial = () => idle(() => send(entry?.type === "reload" ? "reload" : "initial", shown, document.referrer || null));
    const afterLoad = () => {
      if (document.readyState === "complete") initial();
      else window.addEventListener("load", initial, { once: true });
    };
    if (document.prerendering) document.addEventListener("prerenderingchange", afterLoad, { once: true });
    else afterLoad();
  }

  // Client navigation: record the navigate type and check the document marker on navigatesuccess.
  const navigation = globalThis.navigation;
  if (!navigation?.addEventListener) return;
  let pending = null;
  let current = location.href;
  navigation.addEventListener("navigate", (event) => {
    // List reloads (`info.count === false`) are not user navigations, so skip counting them.
    pending = event.hashChange || event.downloadRequest != null || event.info?.count === false
      ? null
      : { type: event.navigationType, from: current };
  });
  navigation.addEventListener("navigatesuccess", () => {
    const navigated = pending;
    pending = null;
    current = location.href;
    uncounted(location.href);
    // Escape-hatch `pushState` / `replaceState` also emits `navigatesuccess`, with `transition == null`.
    if (navigated === null || navigation.transition == null || !marked()) return;
    const url = new URL(location.href);
    idle(() => send(navigated.type === "reload" ? "reload" : "spa", url, navigated.from));
  });
}

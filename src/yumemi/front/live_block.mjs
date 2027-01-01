// yumemi yumemi/front -- Runtime for `Live` blocks.
// The generated `priv/static/_yumemi/client.mjs` calls `start({socket, reload})`.
//
// - `<yumemi-live name edge token>` (`display: contents`) is rendered around a `Live` block. On
//   connect it opens `wss://<host><socket>?token=` using the token (`x-yumemi-live`); no socket is
//   opened if the token is missing.
// - Push signals carry only the single character `"1"` (no payload or diff). On signal, waits a
//   0-500ms jitter, refetches the current URL with `x-yumemi-block: <name>`, and morphs the returned
//   fragment into the live element. Signals received mid-fetch coalesce into a single follow-up
//   fetch. The client never builds HTML itself; it always morphs server-rendered HTML.
// - Redirects, 403, 404, or non-fragment 200 responses trigger a full reload (via `reload` hook or
//   `location.reload()`). 5xx, other statuses, and network failures leave the DOM untouched and retry
//   with jittered exponential backoff.
// - Fragment `<style>` rules missing from the document's current stylesheets are appended to a
//   constructed stylesheet. Known rules are recomputed on every fetch so rules removed by client
//   navigation are restored.
// - Four morph rules (implemented in `block.mjs`):
//   1. Matched nodes are never moved (forward-only matching preserves focus and active IME state).
//   2. Interactive components are left untouched when tag and `data-yumemi-args` match; otherwise
//      replaced only if clean and unfocused, else kept and marked `:state(stale)`.
//   3. User-owned attributes stay on the old node (`open` on `details`/`dialog`, focused control
//      values, `hidden` on `el.fresh`); escape hatches stay untouched when incoming attributes match.
//   4. Key is `data-yumemi-key`, else tag+Args for components (falling back to same tag), else tag.
//      Forward matching preserves guarded nodes when a later incoming node can receive them.
// - Scrolling: `bottom` follows the bottom edge when already there and shows `el.fresh` otherwise;
//   `top` follows the top edge similarly; `anywhere` stays put. When staying put, the top visible
//   anchor node is restored to its pre-morph viewport offset.
// - Reconnection: backs off exponentially from 1s to 30s with jitter. Every open (including the
//   first) triggers one jittered refetch to catch missed signals. Backoff resets only after a
//   connection stays open for 30s. Returning to visibility triggers an immediate reconnect or
//   refetch. Page-rendered tokens check `exp` (refreshing immediately if within 1 minute of expiry,
//   else scheduling renewal 1 minute prior); refetched tokens are trusted directly and rely on
//   server close code `4001` so clock skew cannot cause a loop. Code `4001` and failed opens back
//   off before refetching a new token.
// - A `<yumemi-live>` returned by `yumemi.block` from another URL carries that URL in `href` and
//   refetches from it on signals and `visibilitychange`.

// Fragment fetching, CSS adoption, morphing, and `yumemi.block` are shared with `block.mjs`.
import { fetchBlock, internals as blockInternals, morph, remember, start as startBlock } from "./block.mjs";

export { adopt, block, fetchBlock, morph, remember } from "./block.mjs";

const minDelay = 1000;
const maxDelay = 30000;
const jitterMs = 500;
const renewBeforeMs = 60000;
const stableMs = 30000;
const atEdgePx = 8;

let options = { socket: "/_yumemi/live", reload: null, jitter: jitterMs };

// ── Scrolling ────────────────────────────────────────────────────────────────

function scroller(element) {
  const document = globalThis.document;
  for (let node = element.parentElement; node && node !== document.body && node !== document.documentElement; node = node.parentElement) {
    const overflow = globalThis.getComputedStyle(node).overflowY;
    if ((overflow === "auto" || overflow === "scroll") && node.scrollHeight > node.clientHeight) return node;
  }
  return document.scrollingElement ?? document.documentElement;
}

function viewTop(box) {
  const document = globalThis.document;
  return box === document.scrollingElement || box === document.documentElement ? 0 : box.getBoundingClientRect().top;
}

function atBottom(box) {
  return box.scrollHeight - box.scrollTop - box.clientHeight <= atEdgePx;
}

function atTop(box) {
  return box.scrollTop <= atEdgePx;
}

/// Topmost visible node used as a scroll anchor after morphing.
function anchorOf(live, box) {
  const top = viewTop(box);
  const walker = globalThis.document.createTreeWalker(live, 1);
  let best = null;
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    const rect = node.getBoundingClientRect();
    if (rect.height === 0 && rect.width === 0) continue;
    if (rect.bottom > top) {
      best = { node, top: rect.top };
      if (node.hasAttribute("data-yumemi-key") || node.children.length === 0) break;
    }
  }
  return best;
}

function freshMarks(live) {
  return [...live.querySelectorAll("[data-yumemi-fresh]")];
}

function showFresh(live, shown) {
  for (const mark of freshMarks(live)) mark.hidden = !shown;
}

function toEdge(live, box) {
  if (live.getAttribute("edge") === "top") box.scrollTop = 0;
  else box.scrollTop = box.scrollHeight;
  showFresh(live, false);
}

// ── Custom element ───────────────────────────────────────────────────────────

function expiry(token) {
  try {
    const payload = token.split(".")[0].replaceAll("-", "+").replaceAll("_", "/");
    const json = JSON.parse(globalThis.atob(payload + "=".repeat((4 - (payload.length % 4)) % 4)));
    return typeof json.exp === "number" ? json.exp * 1000 : null;
  } catch (_error) {
    return null;
  }
}

/// Applies jitter (50%-100% of delay) to backoff so reconnections spread out after deploys.
function jittered(delay) {
  return delay / 2 + Math.random() * (delay / 2);
}

function reloadPage() {
  if (typeof options.reload === "function") options.reload();
  else globalThis.location.reload();
}

const ElementBase = globalThis.HTMLElement ?? class {};

class YumemiLive extends ElementBase {
  constructor() {
    super();
    this.yumemiSocket = null;
    this.yumemiDelay = minDelay;
    this.yumemiRetry = null;
    this.yumemiRetryRenew = false;
    this.yumemiRenew = null;
    this.yumemiFetching = null;
    this.yumemiFetchDelay = minDelay;
    this.yumemiRefetch = null;
    this.yumemiAgain = false;
    this.yumemiWaiting = null;
    this.yumemiOpened = false;
    this.yumemiOpenedAt = 0;
    this.yumemiCleanup = null;
  }

  connectedCallback() {
    if (this.yumemiCleanup) return;
    queueMicrotask(() => remember(this));
    const onVisible = () => {
      if (globalThis.document.visibilityState !== "visible") return;
      if (this.yumemiRetry !== null) {
        // Waiting to reconnect: retry immediately without resetting backoff.
        clearTimeout(this.yumemiRetry);
        this.yumemiRetry = null;
        void this.yumemiReconnect(this.yumemiRetryRenew);
      } else void this.refresh();
    };
    const onClick = (event) => {
      const mark = event.target?.closest?.("[data-yumemi-fresh]");
      if (!mark || !this.contains(mark)) return;
      toEdge(this, scroller(this));
    };
    const box = scroller(this);
    const target = box === globalThis.document.scrollingElement || box === globalThis.document.documentElement ? globalThis : box;
    const onScroll = () => {
      const edge = this.getAttribute("edge");
      if ((edge === "bottom" && atBottom(box)) || (edge === "top" && atTop(box))) showFresh(this, false);
    };
    globalThis.document.addEventListener("visibilitychange", onVisible);
    this.addEventListener("click", onClick);
    target.addEventListener("scroll", onScroll, { passive: true });
    this.yumemiCleanup = () => {
      globalThis.document.removeEventListener("visibilitychange", onVisible);
      this.removeEventListener("click", onClick);
      target.removeEventListener("scroll", onScroll);
    };
    this.yumemiConnect(true);
  }

  disconnectedCallback() {
    this.yumemiCleanup?.();
    this.yumemiCleanup = null;
    clearTimeout(this.yumemiRetry);
    clearTimeout(this.yumemiRenew);
    clearTimeout(this.yumemiWaiting);
    clearTimeout(this.yumemiRefetch);
    this.yumemiRetry = this.yumemiRenew = this.yumemiWaiting = this.yumemiRefetch = null;
    this.yumemiClose();
  }

  yumemiClose() {
    const socket = this.yumemiSocket;
    this.yumemiSocket = null;
    if (socket) {
      socket.onopen = socket.onmessage = socket.onclose = socket.onerror = null;
      try { socket.close(1000); } catch (_error) { /* Already closed. */ }
    }
  }

  /// Opens a WebSocket with the current token. Every open triggers one jittered refetch to catch
  /// signals missed before connecting. When `lookAhead` is true (page-rendered tokens only), checks
  /// `exp` and renews 1 minute early; refetched tokens ignore `exp` and rely on server close `4001`
  /// to avoid loops from client clock skew.
  yumemiConnect(lookAhead) {
    if (!this.isConnected) return;
    this.yumemiClose();
    clearTimeout(this.yumemiRenew);
    this.yumemiRenew = null;
    const token = this.getAttribute("token");
    if (!token) return;
    const exp = lookAhead ? expiry(token) : null;
    if (exp !== null) {
      if (exp - Date.now() <= renewBeforeMs) {
        // Do not connect with a nearly expired or expired token; refetch first.
        void this.yumemiReconnect(true);
        return;
      }
      // Refetch and reconnect 1 minute before expiry so the token rotates before the server closes.
      this.yumemiRenew = setTimeout(() => {
        this.yumemiRenew = null;
        void this.refresh().then(() => {
          if (this.isConnected && this.getAttribute("token") !== token) this.yumemiConnect(false);
        });
      }, exp - Date.now() - renewBeforeMs);
    }
    const location = globalThis.location;
    const scheme = location.protocol === "https:" ? "wss:" : "ws:";
    let socket;
    try {
      socket = new WebSocket(`${scheme}//${location.host}${options.socket}?token=${encodeURIComponent(token)}`);
    } catch (_error) {
      this.yumemiScheduleRetry(true);
      return;
    }
    this.yumemiSocket = socket;
    this.yumemiOpened = false;
    socket.onopen = () => {
      this.yumemiOpened = true;
      this.yumemiOpenedAt = globalThis.performance?.now?.() ?? Date.now();
      this.dispatchEvent(new CustomEvent("yumemi-live-open"));
      this.signal();
    };
    socket.onmessage = (event) => {
      if (event.data === "1") this.signal();
    };
    socket.onclose = (event) => {
      this.yumemiLastClose = event.code;
      if (this.yumemiSocket !== socket) return;
      this.yumemiSocket = null;
      // Reset backoff only if the connection stayed open for at least `stableMs`.
      const now = globalThis.performance?.now?.() ?? Date.now();
      if (this.yumemiOpened && now - this.yumemiOpenedAt >= stableMs) this.yumemiDelay = minDelay;
      // Refresh the token after expiry (4001) or when the socket closed before opening.
      this.yumemiScheduleRetry(event.code === 4001 || !this.yumemiOpened);
    };
  }

  /// Reconnects; when `renew` is true, refetches first and backs off if the token does not change.
  async yumemiReconnect(renew) {
    if (!this.isConnected || this.yumemiSocket) return;
    if (!renew) {
      this.yumemiConnect(false);
      return;
    }
    const before = this.getAttribute("token");
    await this.refresh();
    if (!this.isConnected || this.yumemiSocket || this.yumemiRetry !== null) return;
    const token = this.getAttribute("token");
    if (!token || token === before) {
      // Token did not rotate (missing fragment or API key); back off and retry.
      this.yumemiScheduleRetry(true);
      return;
    }
    this.yumemiConnect(false);
  }

  yumemiScheduleRetry(renew) {
    if (!this.isConnected) return;
    clearTimeout(this.yumemiRetry);
    const delay = jittered(this.yumemiDelay);
    this.yumemiDelay = Math.min(this.yumemiDelay * 2, maxDelay);
    this.yumemiRetryRenew = renew;
    this.yumemiRetry = setTimeout(() => {
      this.yumemiRetry = null;
      void this.yumemiReconnect(renew);
    }, delay);
  }

  /// Schedules a single jittered refetch on push signal, coalescing concurrent signals.
  signal() {
    if (this.yumemiWaiting !== null) return;
    if (this.yumemiFetching) {
      this.yumemiAgain = true;
      return;
    }
    const wait = Math.random() * (options.jitter ?? jitterMs);
    this.yumemiWaiting = setTimeout(() => {
      this.yumemiWaiting = null;
      void this.refresh();
    }, wait);
  }

  /// Returns the URL to refetch: `href` when placed by `yumemi.block` from another URL, else current location.
  yumemiHref() {
    return this.getAttribute("href") ?? globalThis.location.href;
  }

  /// Refetches and morphs this block; calls arriving mid-fetch coalesce into one follow-up fetch.
  refresh() {
    if (this.yumemiFetching) {
      this.yumemiAgain = true;
      return this.yumemiFetching;
    }
    clearTimeout(this.yumemiRefetch);
    this.yumemiRefetch = null;
    const run = async () => {
      do {
        this.yumemiAgain = false;
        await this.yumemiApply(this.yumemiHref());
      } while (this.yumemiAgain && this.isConnected);
    };
    this.yumemiFetching = run().finally(() => { this.yumemiFetching = null; });
    return this.yumemiFetching;
  }

  async yumemiApply(href) {
    const name = this.getAttribute("name") ?? "";
    const result = await fetchBlock(name, href);
    if (!this.isConnected) return null;
    if (result === null) {
      // Redirect, 403, 404, or non-fragment response: trigger a full page reload.
      this.yumemiClose();
      reloadPage();
      return null;
    }
    if (result.error) {
      // 5xx, other statuses, or network errors: leave DOM untouched and retry with jittered backoff.
      clearTimeout(this.yumemiRefetch);
      const delay = jittered(this.yumemiFetchDelay);
      this.yumemiFetchDelay = Math.min(this.yumemiFetchDelay * 2, maxDelay);
      this.yumemiRefetch = setTimeout(() => {
        this.yumemiRefetch = null;
        void this.refresh();
      }, delay);
      this.dispatchEvent(new CustomEvent("yumemi-live-failed", { detail: { status: result.status ?? null, delay } }));
      return null;
    }
    this.yumemiFetchDelay = minDelay;
    return this.yumemiPut(result.element);
  }

  /// Morphs an incoming `<yumemi-live>` and updates scroll position according to `edge`.
  /// Stores the new token for future reconnects without dropping the active socket.
  yumemiPut(incoming) {
    const box = scroller(this);
    const edge = this.getAttribute("edge") ?? "bottom";
    const following = edge === "bottom" ? atBottom(box) : edge === "top" ? atTop(box) : false;
    const anchor = following ? null : anchorOf(this, box);
    const log = morph(this, incoming);
    const token = incoming.getAttribute("token");
    if (token !== null) this.setAttribute("token", token);
    if (following) {
      if (edge === "bottom") box.scrollTop = box.scrollHeight;
      else box.scrollTop = 0;
      showFresh(this, false);
    } else {
      if (anchor && anchor.node.isConnected) {
        const delta = anchor.node.getBoundingClientRect().top - anchor.top;
        if (Math.abs(delta) >= 1) box.scrollTop += delta;
      }
      if (log.changed > 0 && edge !== "anywhere") showFresh(this, true);
    }
    this.dispatchEvent(new CustomEvent("yumemi-live-applied", { detail: log }));
    // Keep the new token for the next reconnect; renewal timer handles rotation before expiry.
    return log;
  }
}

// ── Public API ───────────────────────────────────────────────────────────────
// `block` is re-exported from `block.mjs` above.

export function start({ socket = "/_yumemi/live", reload = null, jitter = jitterMs } = {}) {
  if (typeof window === "undefined" || !globalThis.customElements) return;
  options = { socket, reload, jitter };
  startBlock();
  if (!globalThis.customElements.get("yumemi-live")) globalThis.customElements.define("yumemi-live", YumemiLive);
}

export const internals = { ...blockInternals, expiry };

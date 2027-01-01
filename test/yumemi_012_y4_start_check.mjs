// Exercises `start` and `reload` in `navigate.mjs` against a fake Navigation API, location, and fetch.
// Run in a child Node process by `yumemi_012_y4_test_ffi.mjs` to avoid mutating shared globals.
import { mock } from "node:test";
import { reload, start, supported } from "../src/yumemi/front/navigate.mjs";

// Timers are mocked: `tick` advances the mocked clock and lets one turn of the event loop run, so nothing waits on the wall clock.
mock.timers.enable({ apis: ["setTimeout"] });

const out = [];
const check = (name, ok) => out.push((ok ? "ok " : "NG ") + name);
const tick = () => {
  mock.timers.tick(5);
  return new Promise((resolve) => setImmediate(resolve));
};
const loads = [];
const at = (href) => {
  const url = new URL(href, "https://www.example/");
  globalThis.location = {
    href: url.href, pathname: url.pathname, origin: url.origin,
    assign: (to) => loads.push(["assign", to]),
    replace: (to) => loads.push(["replace", to]),
    reload: () => loads.push(["reload", url.href]),
  };
};
at("/a");
globalThis.window = globalThis;

// Browser without Navigation API: intercept nothing and reload via full navigation.
check("unsupported", !supported());
start({ routes: ["/a", "/b"] });
reload();
check("unsupported reload loads page", loads.length === 1 && loads[0][0] === "assign" && loads[0][1] === "https://www.example/a");
loads.length = 0;

// Fake Navigation API.
const listeners = [];
const reloads = [];
globalThis.NavigateEvent = class { intercept() {} };
globalThis.navigation = {
  addEventListener: (type, listener) => { if (type === "navigate") listeners.push(listener); },
  currentEntry: { key: "k0" },
  reload: (options) => reloads.push(options),
};
check("supported", supported());
start({ routes: ["/a", "/b"] });
check("listens navigate", listeners.length === 1);
const fire = (href, extra = {}) => {
  const controller = new AbortController();
  const event = {
    canIntercept: true, defaultPrevented: false, hashChange: false, downloadRequest: null, formData: null,
    navigationType: "push", userInitiated: true, info: undefined, signal: controller.signal,
    destination: { url: new URL(href, "https://www.example/").href, sameDocument: false }, handlers: [], ...extra,
  };
  event.intercept = (options) => { event.handlers.push(options.handler); event.options = options; };
  event.abort = () => controller.abort();
  listeners[0](event);
  return event;
};

check("user push taken", fire("/b").handlers.length === 1);
check("script push left to browser", fire("/b", { userInitiated: false }).handlers.length === 0);
check("unrouted push left to browser", fire("/c").handlers.length === 0);
check("plain reload left to browser", fire("/a", { navigationType: "reload", userInitiated: false }).handlers.length === 0);
// Post-write reload marks `navigation.reload` and intercepts that reload.
reload();
check("reload goes through navigation", reloads.length === 1 && reloads[0].info?.yumemi === "reload" && loads.length === 0);
const marked = fire("/a", { navigationType: "reload", userInitiated: false, info: reloads[0].info });
check("marked reload taken", marked.handlers.length === 1);
// Reload keeps scroll manual; push keeps the default (`after-transition`).
check("reload keeps scroll", marked.options?.scroll === "manual" && fire("/b").options?.scroll === "after-transition");
// Same-document traversal to an unrouted URL falls back to a full load.
const stale = fire("/c", { navigationType: "traverse", userInitiated: false, destination: { url: "https://www.example/c", sameDocument: true } });
stale.handlers[0]?.();
check("stale traverse reloads", loads.length === 1 && loads[0][0] === "replace" && loads[0][1] === "https://www.example/c");
loads.length = 0;
check("cross document traverse left to browser", fire("/c", { navigationType: "traverse", userInitiated: false, destination: { url: "https://www.example/c", sameDocument: false } }).handlers.length === 0);

// Unswappable responses fall back to `location.replace`; aborted fetches do nothing unless stale.
const fetched = [];
const respond = (response) => { globalThis.fetch = async (href, init) => { fetched.push([href, init]); return response; }; };
respond({ type: "opaqueredirect", status: 0, headers: new Headers() });
const redirected = fire("/b");
await redirected.handlers[0]();
check("fetch marks navigate header", fetched[0]?.[1]?.headers?.["x-yumemi-navigate"] === "1" && fetched[0][1].signal === redirected.signal);
check("redirect falls back to load", loads.length === 1 && loads[0][0] === "replace" && loads[0][1] === "https://www.example/b");
loads.length = 0;
// Redirects use `follow` and `same-origin`, then open the final URL via a full load.
check("fetch follows same-origin", fetched[0][1].redirect === "follow" && fetched[0][1].mode === "same-origin" && fetched[0][1].credentials === "same-origin" && fetched[0][1].cache === "no-store");
respond({ redirected: true, url: "https://www.example/a", type: "basic", status: 200, headers: new Headers({ "content-type": "text/html" }), text: async () => { throw new Error("not read"); } });
await fire("/b").handlers[0]();
check("redirected response opens the final url once", loads.length === 1 && loads[0][0] === "replace" && loads[0][1] === "https://www.example/a");
loads.length = 0;
await fire("/b#x").handlers[0]();
check("redirect keeps the original hash", loads.length === 1 && loads[0][1] === "https://www.example/a#x");
loads.length = 0;
respond({ redirected: true, url: "https://www.example/a#y", type: "basic", status: 200, headers: new Headers({ "content-type": "text/html" }) });
await fire("/b#x").handlers[0]();
check("redirect keeps the final hash", loads.length === 1 && loads[0][1] === "https://www.example/a#y");
loads.length = 0;
respond({ redirected: true, url: "https://other.example/a", type: "basic", status: 200, headers: new Headers({ "content-type": "text/html" }) });
await fire("/b").handlers[0]();
check("cross-origin redirect opens the original url", loads.length === 1 && loads[0][0] === "replace" && loads[0][1] === "https://www.example/b");
loads.length = 0;
respond({ redirected: true, url: "", type: "basic", status: 200, headers: new Headers() });
await fire("/b").handlers[0]();
check("redirect without a readable url opens the original url", loads.length === 1 && loads[0][1] === "https://www.example/b");
loads.length = 0;
globalThis.fetch = async () => { throw new TypeError("Failed to fetch"); };
await fire("/b").handlers[0]();
check("same-origin fetch failure opens the original url", loads.length === 1 && loads[0][0] === "replace" && loads[0][1] === "https://www.example/b");
loads.length = 0;
globalThis.fetch = async () => { throw new Error("offline"); };
await fire("/b").handlers[0]();
check("network error falls back to load", loads.length === 1 && loads[0][0] === "replace");
loads.length = 0;
const aborted = fire("/b");
globalThis.fetch = async () => { aborted.abort(); throw new DOMException("aborted", "AbortError"); };
await aborted.handlers[0]();
await tick();
// If a fetch aborts with no newer navigation taken, reload the current URL to keep URL and DOM in sync.
check("aborted without a newer navigation reloads", loads.length === 1 && loads[0][0] === "reload");
loads.length = 0;
const first = fire("/b");
globalThis.fetch = async () => { first.abort(); fire("/a"); throw new DOMException("aborted", "AbortError"); };
await first.handlers[0]();
await tick();
check("aborted by a newer taken navigation does nothing", loads.length === 0);
// Reloading an unrouted page falls back to a full page load.
at("/c");
reload();
check("unrouted reload loads page", reloads.length === 1 && loads.length === 1 && loads[0][0] === "assign");

await tick();
console.log(out.join("\n"));

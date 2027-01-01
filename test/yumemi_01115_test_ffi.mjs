import path from "node:path";
import { spawnSync } from "node:child_process";
// Tests CSP matching and head diffing helpers in `navigate.mjs`.
import { accept, common, policy, routed, samePolicy, table } from "./yumemi/front/navigate.mjs";

// Navigation API `navigate` event simulating a user-initiated push.
function click(href) {
  return { canIntercept: true, defaultPrevented: false, hashChange: false, downloadRequest: null, formData: null, navigationType: "push", userInitiated: true, destination: { url: new URL(href, "https://www.example/").href, sameDocument: false } };
}
const anchor = (href) => href;
const headers = (csp) => new Headers(csp === null ? { "content-type": "text/html" } : { "content-type": "text/html", "content-security-policy": csp });

export function navigation_csp() {
  const out = [];
  const check = (name, ok) => out.push((ok ? "ok " : "NG ") + name);
  const frame = "frame-src https://blogparts.cityheaven.net https://challenges.cloudflare.com";
  const mixed = ["/search", { route: "/", csp: frame }, { route: "/muse/:handle", csp: frame }, "/muse/:handle/article"];
  // Build route table from generated `routes` and `csp` (missing entries have null CSP).
  const built = table(["/search", "/", "/muse/:handle"], { "/": frame, "/muse/:handle": frame });
  check("table", JSON.stringify(built) === JSON.stringify([{ route: "/search", csp: null }, { route: "/", csp: frame }, { route: "/muse/:handle", csp: frame }]) && table(["/a"])[0].csp === null);
  check("policy plain", policy(mixed, "/search") === null);
  check("policy csp", policy(mixed, "/muse/aoi") === frame);
  check("policy miss", policy(mixed, "/nowhere") === undefined && !routed(mixed, "/nowhere"));
  check("policy disagree", policy(["/muse/:handle", { route: "/muse/:handle", csp: frame }], "/muse/aoi") === undefined);
  const top = new URL("https://www.example/");
  const search = new URL("https://www.example/search");
  // Intercept matching CSP; fall back to full load when crossing CSP / non-CSP pages.
  check("same csp taken", accept(click(anchor("/muse/aoi")), mixed, top)?.pathname === "/muse/aoi");
  check("csp to plain falls back", accept(click(anchor("/muse/aoi/article")), mixed, top) === null);
  check("plain to csp falls back", accept(click(anchor("/")), mixed, search) === null);
  check("plain to plain taken", accept(click(anchor("/muse/aoi/article")), mixed, search)?.pathname === "/muse/aoi/article");
  // Fall back if the loaded document's CSP differs from the route table entry.
  check("loaded differs falls back", accept(click(anchor("/muse/aoi")), mixed, top, null) === null);
  const other = "frame-src https://other.example";
  check("different csp falls back", accept(click(anchor("/b")), [{ route: "/a", csp: frame }, { route: "/b", csp: other }], new URL("https://www.example/a")) === null);
  // Response CSP header must match the expected table value exactly.
  check("header same", samePolicy(headers(frame), frame));
  check("header none both", samePolicy(headers(null), null));
  check("header differs", !samePolicy(headers(other), frame));
  check("header missing", !samePolicy(headers(null), frame));
  check("header unexpected", !samePolicy(headers(frame), null));
  // Head diffing preserves the longest common subsequence in order.
  check("common", JSON.stringify(common(["a", "x", "b"], ["a", "n", "b", "m"])) === JSON.stringify([0, -1, 2, -1]));
  check("common reorder", JSON.stringify(common(["a", "b"], ["b", "a"])).split("-1").length === 2);
  return out.join("\n");
}

/// Runs async head diffing and body stylesheet waiting checks in a child Node process.
export function navigation_stage() {
  const result = spawnSync(process.execPath, [path.resolve("test/yumemi_01115_stage_check.mjs")], { encoding: "utf8", timeout: 60000 });
  return `${result.stdout}${result.stderr ? `\nSTDERR ${result.stderr}` : ""}`.trim();
}

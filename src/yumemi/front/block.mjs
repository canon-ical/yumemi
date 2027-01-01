// yumemi yumemi/front -- Fetching and morphing a Block from a URL. Shared by the `Live`
// runtime (`live_block.mjs`) and the escape-hatch `yumemi.block` helper on pages without `Live`.
// The generated `priv/static/_yumemi/client.mjs` calls `start()` on pages with escape hatches
// (pages with `Live` call it via `live_block.mjs`). Holds no token or socket.
//
// - Fragment endpoint: fetching a page URL with header `x-yumemi-block: <name>` returns `<style>`
//   plus `<yumemi-live name edge token>` for `Live` blocks or `<yumemi-block name>` for `Fixed`
//   blocks (both styled with `display: contents`).
// - Any rules in the fragment's `<style>` missing from the document's current stylesheets are
//   appended to a single constructed stylesheet. The set of known rules is rebuilt on every fetch
//   so rules removed by a client navigation are re-added.
// - Four morph rules:
//   1. Matched nodes are never moved (forward-only matching, so focused nodes and active IME
//      composition are never detached from the document).
//   2. Interactive components are left untouched when tag and `data-yumemi-args` match. Otherwise
//      they are replaced only if their control values match the connection-time snapshot and they
//      do not hold focus; otherwise they are kept and marked `:state(stale)`.
//   3. User-owned attributes stay on the existing node (`open` on `details`/`dialog`, values on
//      focused controls, `hidden` on `el.fresh`). Escape hatches are left untouched when all
//      incoming attributes already match.
//   4. Match key is `data-yumemi-key`, else tag+Args for components (falling back to same-tag
//      component), else tag. Forward matching skips dropping nodes that hold focus or dirty
//      components/controls when a later incoming node can receive them (same key containing the
//      same component/control); in that case the current incoming node is inserted instead.
// - `<yumemi-block name href>` receives no push signals and does not auto-refresh. Calling
//   `yumemi.block(name, { href })` with the same URL refetches and morphs the mounted element.

export const blockHeader = "x-yumemi-block";

// ── Fragment fetching and CSS ──────────────────────────────────────────────────

let adopted = null;

function sheetRules(sheet) {
  try { return [...sheet.cssRules]; } catch (_error) { return []; }
}

/// Rules currently in the document's stylesheets (page `<style>`, `<link>`, and adopted sheets).
/// Rebuilt on every fetch so rules dropped during client navigation are added back.
function documentRules() {
  const rules = new Set();
  for (const sheet of [...globalThis.document.styleSheets, ...globalThis.document.adoptedStyleSheets]) {
    for (const rule of sheetRules(sheet)) rules.add(rule.cssText);
  }
  return rules;
}

/// Adds rules from a fragment's `<style>` that are missing from the document's current sheets.
/// Returns the number of rules added.
export function adopt(text) {
  const document = globalThis.document;
  if (!adopted) adopted = new CSSStyleSheet();
  if (!document.adoptedStyleSheets.includes(adopted)) document.adoptedStyleSheets = [...document.adoptedStyleSheets, adopted];
  const knownRules = documentRules();
  const incoming = new CSSStyleSheet();
  try { incoming.replaceSync(text); } catch (_error) { return 0; }
  let added = 0;
  for (const rule of incoming.cssRules) {
    if (knownRules.has(rule.cssText)) continue;
    try {
      adopted.insertRule(rule.cssText, adopted.cssRules.length);
      knownRules.add(rule.cssText);
      added += 1;
    } catch (_error) { /* Skip unparseable rules; existing page rules remain intact. */ }
  }
  return added;
}

/// Fetches the `name` Block from `href`. Returns `{element, adopted}` on success (where `element`
/// is a detached `<yumemi-live>` or `<yumemi-block>` and `<style>` rules have been adopted).
/// Returns `null` when the gate does not return a page (redirect, 403, 404) or a 200 response is not
/// a fragment (caller should do a full reload). Returns `{error}` on 5xx, other statuses, or network
/// failures (caller should retry after backoff).
export async function fetchBlock(name, href = globalThis.location.href) {
  let response;
  try {
    response = await globalThis.fetch(href, {
      headers: { [blockHeader]: name },
      redirect: "manual",
      credentials: "same-origin",
      cache: "no-store",
    });
  } catch (error) {
    return { error };
  }
  const type = response.headers.get("content-type") ?? "";
  const status = response.status;
  if (response.type === "opaqueredirect" || (status >= 300 && status < 400) || status === 403 || status === 404) return null;
  if (status !== 200) return { error: new Error(`fragment ${status}`), status };
  if (!type.startsWith("text/html")) return null;
  let text;
  try { text = await response.text(); } catch (error) { return { error }; }
  const template = globalThis.document.createElement("template");
  template.innerHTML = text;
  let added = 0;
  for (const style of template.content.querySelectorAll("style")) {
    added += adopt(style.textContent ?? "");
    style.remove();
  }
  const element = [...template.content.querySelectorAll("yumemi-live, yumemi-block")].find((item) => item.getAttribute("name") === name);
  if (!element) return null;
  return { element, adopted: added };
}

// ── Morphing ─────────────────────────────────────────────────────────────────

const snapshots = new WeakMap();
const owned = { details: ["open"], dialog: ["open"] };

function isComponent(node) {
  return node.nodeType === 1 && node.hasAttribute("data-yumemi-island");
}

function controlValue(control) {
  if (control.type === "checkbox" || control.type === "radio") return String(control.checked);
  if (control.type === "file") return String(control.files?.length ?? 0);
  if (control.localName === "select") return [...control.options].map((option) => option.selected ? "1" : "0").join("");
  return control.value;
}

function snapshot(component) {
  return [...component.querySelectorAll("input,textarea,select")].map(controlValue).join("\u0000");
}

/// Snapshot of control values at connection time. Comparing against a snapshot handles escape
/// hatches that mutate hidden controls (which can also update `defaultValue`).
export function remember(root) {
  const components = isComponent(root) ? [root] : [...root.querySelectorAll("[data-yumemi-island]")];
  for (const component of components) if (!snapshots.has(component)) snapshots.set(component, snapshot(component));
}

function keyOf(node) {
  if (node.nodeType !== 1) return "#" + node.nodeType;
  const key = node.getAttribute("data-yumemi-key");
  if (key !== null) return node.localName + "|k:" + key;
  if (isComponent(node)) return node.localName + "|c:" + (node.getAttribute("data-yumemi-args") ?? "");
  return node.localName;
}

function looseKey(node) {
  if (node.nodeType === 1 && isComponent(node) && node.getAttribute("data-yumemi-key") === null) return node.localName + "|c";
  return null;
}

function focused(node) {
  const active = globalThis.document.activeElement;
  return Boolean(active) && (node === active || node.contains(active));
}

function setStale(component) {
  const states = component.yumemiInternals?.states;
  if (states && typeof states.add === "function") {
    try { states.add("stale"); return; } catch (_error) { /* Fall back to data attribute. */ }
  }
  const names = (component.getAttribute("data-yumemi-state") ?? "").split(" ").filter(Boolean);
  if (!names.includes("stale")) component.setAttribute("data-yumemi-state", [...names, "stale"].join(" "));
}

function keptAttributes(node) {
  const keep = [...(owned[node.localName] ?? [])];
  if (node.hasAttribute("data-yumemi-fresh")) keep.push("hidden");
  if (focused(node) && /^(input|textarea|select|option)$/.test(node.localName)) keep.push("value", "checked", "selected");
  return keep;
}

function syncAttributes(from, to, log) {
  const keep = keptAttributes(from);
  for (const attribute of [...from.attributes]) {
    if (!keep.includes(attribute.name) && !to.hasAttribute(attribute.name)) {
      from.removeAttribute(attribute.name);
      log.changed += 1;
    }
  }
  for (const attribute of [...to.attributes]) {
    if (!keep.includes(attribute.name) && from.getAttribute(attribute.name) !== attribute.value) {
      from.setAttribute(attribute.name, attribute.value);
      log.changed += 1;
    }
  }
}

/// Returns true when every incoming attribute already has the same value on the existing node
/// (ignoring extra attributes that the escape hatch JS added to itself).
function sameAttributes(old, incoming) {
  return [...incoming.attributes].every((attribute) => old.getAttribute(attribute.name) === attribute.value);
}

function morphComponent(old, incoming, log) {
  if (old.localName === incoming.localName && old.getAttribute("data-yumemi-args") === incoming.getAttribute("data-yumemi-args")) {
    log.kept.push(old.localName);
    return;
  }
  const before = snapshots.get(old);
  const dirty = before !== undefined && before !== snapshot(old);
  if (dirty || focused(old)) {
    setStale(old);
    log.stale.push(old.localName);
    return;
  }
  old.replaceWith(incoming);
  remember(incoming);
  log.replaced.push(old.localName);
  log.changed += 1;
}

function morphNode(old, incoming, log, guards) {
  if (old.nodeType === 3 || old.nodeType === 8) {
    if (old.nodeValue !== incoming.nodeValue) {
      old.nodeValue = incoming.nodeValue;
      log.changed += 1;
    }
    return;
  }
  if (isComponent(old)) return morphComponent(old, incoming, log);
  if (old.localName === "yumemi-escape") {
    if (sameAttributes(old, incoming)) return;
    old.replaceWith(incoming);
    log.changed += 1;
    return;
  }
  syncAttributes(old, incoming, log);
  // Text inside a focused textarea belongs to the user.
  if (old.localName === "textarea" && focused(old)) return;
  morphChildren(old, incoming, log, guards);
}

// ── Guarded nodes (preserved during forward matching) ─────────────────────────

function isControl(node) {
  return /^(input|textarea|select)$/.test(node.localName);
}

function controlDirty(control) {
  if (control.localName === "select") return [...control.options].some((option) => option.selected !== option.defaultSelected);
  if (control.type === "checkbox" || control.type === "radio") return control.checked !== control.defaultChecked;
  if (control.type === "file") return (control.files?.length ?? 0) > 0;
  return control.value !== control.defaultValue;
}

function componentDirty(component) {
  const before = snapshots.get(component);
  return before !== undefined && before !== snapshot(component);
}

/// Nodes in the current Block holding user state: focused elements, dirty components, and dirty
/// controls outside components. Each stores a selector matching the corresponding incoming node.
function guardsOf(live) {
  const guards = [];
  const document = globalThis.document;
  const active = document.activeElement;
  for (const component of live.querySelectorAll("[data-yumemi-island]")) {
    if (componentDirty(component) || focused(component)) guards.push({ node: component, selector: guardSelector(component) });
  }
  for (const control of live.querySelectorAll("input,textarea,select")) {
    if (control.closest("[data-yumemi-island]")) continue;
    if (controlDirty(control) || control === active) guards.push({ node: control, selector: guardSelector(control) });
  }
  if (active && active !== document.body && live.contains(active) && !active.closest("[data-yumemi-island]") && !isControl(active)) {
    guards.push({ node: active, selector: guardSelector(active) });
  }
  return guards;
}

function guardSelector(node) {
  const escape = globalThis.CSS?.escape ?? ((value) => value.replace(/["\\]/g, "\\$&"));
  let selector = node.localName;
  const key = node.getAttribute("data-yumemi-key");
  if (key !== null) selector += `[data-yumemi-key="${escape(key)}"]`;
  if (isComponent(node)) selector += "[data-yumemi-island]";
  else if (node.hasAttribute("name")) selector += `[name="${escape(node.getAttribute("name"))}"]`;
  else if (node.id) selector += `#${escape(node.id)}`;
  return selector;
}

/// Returns true if `incoming` can receive every guarded node inside `old` (same key and contains
/// a node matching each guard's selector).
function receives(old, incoming, guards) {
  if (incoming.nodeType !== 1 || keyOf(old) !== keyOf(incoming)) return false;
  return guards.every((guard) => !old.contains(guard.node) || incoming.matches(guard.selector) || incoming.querySelector(guard.selector) !== null);
}

/// Returns true if matching `olds[at..found]` against `incoming` would drop a guarded node or match
/// it to an incompatible node while a later incoming node (`later`) can receive it. In that case
/// the current incoming node should be inserted instead.
function dropsGuarded(olds, at, found, incoming, later, guards) {
  if (guards.length === 0) return false;
  for (let index = at; index <= found; index += 1) {
    const old = olds[index];
    if (old.nodeType !== 1 || !guards.some((guard) => old.contains(guard.node))) continue;
    if (index === found && receives(old, incoming, guards)) continue;
    if (later.some((other) => receives(old, other, guards))) return true;
  }
  return false;
}

function findAhead(olds, from, key) {
  for (let index = from; index < olds.length; index += 1) if (keyOf(olds[index]) === key) return index;
  return -1;
}

function findLoose(olds, from, loose) {
  for (let index = from; index < olds.length; index += 1) if (looseKey(olds[index]) === loose) return index;
  return -1;
}

function morphChildren(oldParent, newParent, log, guards) {
  const olds = [...oldParent.childNodes];
  const news = [...newParent.childNodes];
  let at = 0;
  for (const [position, incoming] of news.entries()) {
    let found = findAhead(olds, at, keyOf(incoming));
    const loose = looseKey(incoming);
    if (found < 0 && loose !== null) {
      found = findLoose(olds, at, loose);
      // Skip loose match if that old component matches a later incoming node by exact key (tag+Args).
      if (found >= 0 && news.some((other) => other !== incoming && keyOf(other) === keyOf(olds[found]))) found = -1;
    }
    // Skip matches that would drop or mis-assign a guarded node when a later node can receive it.
    if (found >= 0 && dropsGuarded(olds, at, found, incoming, news.slice(position + 1), guards)) found = -1;
    if (found >= 0) {
      for (let index = at; index < found; index += 1) {
        olds[index].remove();
        log.changed += 1;
      }
      morphNode(olds[found], incoming, log, guards);
      at = found + 1;
    } else {
      oldParent.insertBefore(incoming, olds[at] ?? null);
      if (incoming.nodeType === 1) remember(incoming);
      log.inserted += 1;
      log.changed += 1;
    }
  }
  for (let index = at; index < olds.length; index += 1) {
    olds[index].remove();
    log.changed += 1;
  }
}

/// Morphs a detached `<yumemi-live>` / `<yumemi-block>` into the current element and returns a change log.
export function morph(current, incoming) {
  const log = { changed: 0, inserted: 0, kept: [], stale: [], replaced: [] };
  morphChildren(current, incoming, log, guardsOf(current));
  return log;
}

// ── `<yumemi-block>` (non-`Live` Block) ───────────────────────────────────────

const ElementBase = globalThis.HTMLElement ?? class {};

class YumemiBlock extends ElementBase {
  constructor() {
    super();
    this.yumemiFetching = null;
    this.yumemiAgain = false;
  }

  connectedCallback() {
    queueMicrotask(() => remember(this));
  }

  /// Refetches from `href` and morphs into place. Returns `true` if applied. Calls arriving during
  /// an in-flight fetch coalesce into one follow-up fetch. On non-fragment responses (redirect, 403,
  /// 404), 5xx, or network errors, leaves the DOM untouched and returns `false` (`yumemi-block-failed`).
  refresh() {
    if (this.yumemiFetching) {
      this.yumemiAgain = true;
      return this.yumemiFetching;
    }
    const run = async () => {
      let applied = false;
      do {
        this.yumemiAgain = false;
        applied = await this.yumemiApply();
      } while (this.yumemiAgain && this.isConnected);
      return applied;
    };
    this.yumemiFetching = run().finally(() => { this.yumemiFetching = null; });
    return this.yumemiFetching;
  }

  async yumemiApply() {
    const name = this.getAttribute("name") ?? "";
    const result = await fetchBlock(name, this.getAttribute("href") ?? globalThis.location.href);
    if (!this.isConnected) return false;
    if (result === null || result.error) {
      this.dispatchEvent(new CustomEvent("yumemi-block-failed", { detail: { status: result?.status ?? null } }));
      return false;
    }
    const log = morph(this, result.element);
    this.dispatchEvent(new CustomEvent("yumemi-block-applied", { detail: log }));
    return true;
  }
}

// ── Public API ───────────────────────────────────────────────────────────────

/// Escape-hatch helper (`yumemi.block` in `mount(element, yumemi)`). Fetches the `name` Block from
/// `href` (defaulting to the current URL). If a `<yumemi-live>` or `<yumemi-block>` for that URL is
/// already on the page, refreshes and returns it; otherwise returns the detached element with its
/// stylesheet rules adopted for the escape hatch to insert (e.g. via `replaceWith`).
/// `<yumemi-block>` always records `href`, and `<yumemi-live>` records it when fetched from another
/// URL. Returns `null` when unavailable or not a fragment (an existing `<yumemi-live>` still follows
/// its own reload/retry policy).
export async function block(name, { href = globalThis.location.href } = {}) {
  const here = globalThis.location.href;
  const target = new URL(href, here);
  const same = (element) => {
    const at = new URL(element.getAttribute("href") ?? here, here);
    return at.pathname === target.pathname && at.search === target.search;
  };
  const current = [...globalThis.document.querySelectorAll("yumemi-live, yumemi-block")].find((item) => item.getAttribute("name") === name && same(item));
  if (current && typeof current.refresh === "function") {
    if (current.localName === "yumemi-live") {
      await current.refresh();
      return current.isConnected ? current : null;
    }
    const applied = await current.refresh();
    return applied && current.isConnected ? current : null;
  }
  const result = await fetchBlock(name, target.href);
  if (result === null || result.error) return null;
  const element = globalThis.document.importNode(result.element, true);
  const local = new URL(here);
  if (element.localName === "yumemi-block" || target.pathname !== local.pathname || target.search !== local.search) element.setAttribute("href", target.href);
  return element;
}

/// Defines `<yumemi-block>` and adopts `display: contents` (omitted from page `<style>` when `Live` is absent).
export function start() {
  if (typeof window === "undefined" || !globalThis.customElements) return;
  if (globalThis.customElements.get("yumemi-block")) return;
  globalThis.customElements.define("yumemi-block", YumemiBlock);
  try {
    const sheet = new CSSStyleSheet();
    sheet.replaceSync("yumemi-block { display: contents; }");
    globalThis.document.adoptedStyleSheets = [...globalThis.document.adoptedStyleSheets, sheet];
  } catch (_error) { /* Browser lacks constructed stylesheets; block renders as a box. */ }
}

export const internals = { keyOf, morph, remember, adopt };

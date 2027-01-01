// yumemi yumemi/front -- Interactive component runtime.
// The generated `priv/static/_yumemi/client.mjs` calls `start({components, escapes, go, reload})`.
// Handles only forms, states, and value binding; performs no domain logic and does not depend on Lustre.
//
// - Each component is an autonomous custom element (an empty subclass of the shared base class per
//   tag). SSR renders light DOM children; each connection reads `data-yumemi-args` so elements
//   brought in by client navigation initialize automatically without a separate `boot()`.
// - Submit: picks the service from the submitter's `data-yumemi-send`, validates only controls
//   named `<service>.*`, builds Args (overlaying control values onto initial args), and sends one
//   request. While in flight, sets `waiting` and `sent-<service>`, disables the fieldset, and sets
//   `aria-busy`.
// - Done: sets `ok` or `error` (plus `refused-<code>`, and `failed` when no matching refusal branch
//   exists), writes Out fields into `[data-yumemi-out]` via `textContent`, and runs the `After` action.
// - `reloads`: single-value reads fetch and populate outputs (aborting any prior read); list reads
//   navigate to the URL with updated query parameters without pushing history.
// - States are set on `ElementInternals.states` (`:state()`), falling back to `data-yumemi-state`.
// - Escape hatch: mounting `<yumemi-escape name>` calls `mount(element, yumemi)` and calls the
//   returned cleanup on disconnect (`yumemi` provides `{ block, upload }`; `upload(file) -> Promise<key>`
//   hides the upload path and attaches response `status` to thrown errors).
// - Dialog: polyfills click-based `showModal()` / `close()` on browsers without invoker commands
//   (`command` / `commandfor`).
// - Notice: stores the `After` notice message in a single `sessionStorage` key and displays it once
//   in `[data-yumemi-notice]` on the next loaded/navigated page.
// - Idempotency key: write requests (not GET, read, or upload) attach a UUID in `Idempotency-Key`
//   tied to the serialized Args. On ambiguous failures (5xx or network error), the key and form
//   inputs are preserved and the error `After` action is skipped so retries send the same key. Once
//   a definite response arrives (2xx/4xx), the key is discarded; changing Args generates a new key.
//   Uploaded file keys are cached per `File` for the same lifetime so retries do not re-upload.

const noticeKey = "yumemi:notice";
const stateNames = ["waiting", "ok", "error"];

function setStates(element, names) {
  const internals = element.yumemiInternals;
  const states = internals?.states;
  if (states && typeof states.add === "function") {
    try {
      for (const name of [...states]) states.delete(name);
      for (const name of names) states.add(name);
      return;
    } catch (_error) {
      // Older browsers requiring `--`-prefixed states fall back to the data attribute.
    }
  }
  if (names.length === 0) element.removeAttribute("data-yumemi-state");
  else element.setAttribute("data-yumemi-state", names.join(" "));
}

function currentStates(element) {
  const states = element.yumemiInternals?.states;
  if (states && typeof states.has === "function" && element.getAttribute("data-yumemi-state") === null) return [...states];
  return (element.getAttribute("data-yumemi-state") ?? "").split(" ").filter(Boolean);
}

function kebab(code) {
  return String(code).replaceAll("_", "-").toLowerCase();
}

/// Returns true if a refusal branch for `code` exists outside the same service's `Failed` branch.
function refusalShown(element, service, code) {
  const branches = element.querySelectorAll?.(`[data-yumemi-when~="${service}.refused-${kebab(code)}"]`) ?? [];
  return [...branches].some((branch) => !branch.parentElement?.closest(`[data-yumemi-when~="${service}.failed"]`));
}

/// Converts a form field string to its typed JSON value; unparseable text stays a string so the backend returns `invalid_argument`.
function scalar(kind, value) {
  switch (kind) {
    case "bool":
      if (value === "true" || value === "True" || value === "on") return true;
      if (value === "false" || value === "False" || value === "") return false;
      return value;
    case "int": {
      const number = Number(value);
      return value !== "" && Number.isInteger(number) ? number : value;
    }
    case "float": {
      const number = Number(value);
      return value !== "" && Number.isFinite(number) ? number : value;
    }
    default:
      return value;
  }
}

function wireValue(wire, value) {
  if (typeof wire === "object" && wire !== null) {
    if ("option" in wire) return value === "" || value === null ? null : wireValue(wire.option, value);
    if ("list" in wire) {
      const items = Array.isArray(value) ? value : (() => {
        if (value === "" || value == null) return [];
        try { const parsed = JSON.parse(value); return Array.isArray(parsed) ? parsed : [value]; } catch (_error) { return [value]; }
      })();
      return items.map((item) => scalar(wire.list, String(item)));
    }
  }
  if (wire === "json") {
    if (typeof value !== "string") return value;
    try { return JSON.parse(value); } catch (_error) { return value; }
  }
  return scalar(wire, Array.isArray(value) ? value[0] ?? "" : value ?? "");
}

/// Returns true if a value should be serialized as a single JSON query parameter on GET:
/// objects/arrays when wire is `"json"` (including inside `Option`), or objects / arrays containing
/// objects when wire metadata is omitted.
function jsonQuery(wire, value) {
  if (typeof value !== "object" || value === null) return false;
  if (wire === "json" || (typeof wire === "object" && wire !== null && wire.option === "json")) return true;
  if (wire !== undefined) return false;
  return !Array.isArray(value) || value.some((item) => item !== null && typeof item === "object");
}

function fillPath(path, values) {
  return path.replace(/:([A-Za-z0-9_]+)/g, (_match, name) => encodeURIComponent(String(values?.[name] ?? "")));
}

function readPath(value, path) {
  let current = value;
  for (const part of path.split(".")) {
    if (current === null || typeof current !== "object") return undefined;
    current = current[part];
  }
  return current;
}

function textOf(value) {
  if (value === undefined || value === null) return "";
  if (typeof value === "object") {
    // Unwrap Option/Blob single-key `{value: ...}` wrappers when displaying text.
    if ("value" in value && Object.keys(value).length === 1) return textOf(value.value);
    return "";
  }
  return String(value);
}

function putNotice(text) {
  if (typeof text !== "string" || text === "") return;
  try { globalThis.sessionStorage?.setItem(noticeKey, text); } catch (_error) { /* Ignore storage errors. */ }
}

/// Displays the stored notice once in `el.notice` after reload or navigation, then clears it.
export function showNotice(root = globalThis.document) {
  let text = null;
  try { text = globalThis.sessionStorage?.getItem(noticeKey) ?? null; } catch (_error) { return; }
  if (text === null) return;
  const place = root?.querySelector?.("[data-yumemi-notice]");
  if (!place) return;
  try { globalThis.sessionStorage.removeItem(noticeKey); } catch (_error) { /* Display even if removal fails. */ }
  place.textContent = text;
  place.hidden = false;
}

/// Uploads a Blob via the single canonical upload endpoint. Also exposed to escape hatches as
/// `yumemi.upload` (only imported in generated `client.mjs` on pages that use escape hatches).
export async function upload(file) {
  const response = await fetch("/api/blobs", {
    method: "POST",
    headers: { "content-type": file.type || "application/octet-stream" },
    body: file,
  });
  if (!response.ok) throw Object.assign(new Error("blob upload failed"), { status: response.status });
  const result = await response.json();
  if (typeof result?.key !== "string" || result.key === "") throw new Error("blob response has no key");
  return result.key;
}

function controlsOf(form, service) {
  return [...form.elements].filter((control) => typeof control.name === "string" && control.name.startsWith(`${service}.`));
}

/// Collects control values per field (repeated names form a List): checkboxes use `checked`,
/// radios the selected value, multiple selects all selected options, and file inputs the raw `File`
/// (before uploading).
function collect(controls, service) {
  const values = new Map();
  const push = (name, value) => {
    const field = name.slice(service.length + 1);
    if (!values.has(field)) values.set(field, []);
    if (value !== undefined) values.get(field).push(value);
  };
  for (const control of controls) {
    if (control.disabled) continue;
    const type = (control.type ?? "").toLowerCase();
    if (type === "checkbox") {
      const group = controls.filter((other) => other.name === control.name);
      if (group.length > 1) push(control.name, control.checked ? control.value : undefined);
      else push(control.name, control.checked ? "true" : "false");
    } else if (type === "radio") push(control.name, control.checked ? control.value : undefined);
    else if (type === "file") push(control.name, control.files?.[0] ?? undefined);
    else if (control instanceof HTMLSelectElement && control.multiple) {
      for (const option of control.selectedOptions) push(control.name, option.value);
      if (control.selectedOptions.length === 0) push(control.name, undefined);
    } else if (type === "submit" || type === "button" || type === "reset") continue;
    else push(control.name, control.value);
  }
  return values;
}

/// Uploads a file field once and caches `File -> key` in `uploaded` so retries reuse the same key.
/// Otherwise a new key per upload would change Args and invalidate the idempotency key.
async function uploadOnce(file, uploaded) {
  const kept = uploaded?.get(file);
  if (kept !== undefined) return kept;
  const key = await upload(file);
  uploaded?.set(file, key);
  return key;
}

async function buildArgs(spec, initial, controls, serviceName, uploaded = null) {
  const collected = collect(controls, serviceName);
  const args = {};
  for (const arg of spec.args) {
    const isList = typeof arg.wire === "object" && arg.wire !== null && "list" in arg.wire;
    let raw = initial?.[arg.name] ?? "";
    if (collected.has(arg.name)) {
      const items = collected.get(arg.name);
      const files = items.filter((item) => typeof File !== "undefined" && item instanceof File);
      // Upload endpoints send the file as the request body, so do not pre-upload it here.
      if (files.length > 0) { if (!spec.upload) raw = await uploadOnce(files[0], uploaded); }
      else if (isList) raw = items;
      else if (items.length > 0) raw = items[items.length - 1];
      else if (!arg.blob) raw = "";
    }
    args[arg.name] = wireValue(arg.wire, raw);
  }
  return args;
}

/// Returns true for write requests that should carry an idempotency key (excludes read services, GET, and uploads).
function keyed(spec) {
  return !spec.read && !spec.upload && spec.method !== "GET";
}

/// Returns true for ambiguous failures where it is unknown whether the server applied the write; key and inputs are kept.
function unsettled(outcome) {
  return outcome.network === true || outcome.status >= 500;
}

function newKey() {
  if (typeof globalThis.crypto?.randomUUID === "function") return globalThis.crypto.randomUUID();
  const bytes = globalThis.crypto.getRandomValues(new Uint8Array(16));
  bytes[6] = (bytes[6] & 15) | 64;
  bytes[8] = (bytes[8] & 63) | 128;
  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

/// Returns the cached idempotency key if serialized Args match, otherwise creates and stores a new one.
function keyFor(pending, service, args) {
  const body = JSON.stringify(args);
  const kept = pending.get(service);
  if (kept && kept.body === body) return kept.key;
  const key = newKey();
  pending.set(service, { body, key });
  return key;
}

async function call(spec, args, signal, uploadFile, key = null) {
  if (spec.upload) {
    // Upload endpoint: send the file as body when present, otherwise JSON `{from}` to copy from a URL.
    if (uploadFile) {
      return fetch(spec.path, {
        method: spec.method,
        headers: { "content-type": uploadFile.type || "application/octet-stream" },
        body: uploadFile,
        signal,
      });
    }
    if (typeof args.from !== "string" || args.from === "") throw Object.assign(new Error("no file"), { code: "invalid_argument" });
    return fetch(spec.path, {
      method: spec.method,
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ from: args.from }),
      signal,
    });
  }
  let path = fillPath(spec.path, args);
  if (spec.method === "GET") {
    const holes = new Set([...spec.path.matchAll(/:([A-Za-z0-9_]+)/g)].map((match) => match[1]));
    const query = new URLSearchParams();
    for (const arg of spec.args) {
      if (holes.has(arg.name)) continue;
      const value = args[arg.name];
      if (value === null || value === undefined) continue;
      // JSON-encoded fields (records, tuples, dicts, lists of records -- wire `"json"`) are sent as
      // a single JSON query parameter (including empty lists `[]` so required fields remain present).
      // Specs without wire metadata fall back to inspecting the value shape.
      if (jsonQuery(arg.wire, value)) query.append(arg.name, JSON.stringify(value));
      else if (Array.isArray(value)) for (const item of value) query.append(arg.name, String(item));
      else query.append(arg.name, String(value));
    }
    const text = query.toString();
    if (text !== "") path = `${path}?${text}`;
  }
  const headers = { "content-type": "application/json", accept: "application/json" };
  if (key !== null) headers["idempotency-key"] = key;
  return fetch(path, {
    method: spec.method,
    credentials: "same-origin",
    headers,
    // Attached endpoints with no body fields send `null`.
    body: spec.method === "GET" ? undefined : spec.entry && spec.args.length === 0 ? "null" : JSON.stringify(args),
    signal,
  });
}

let hooks = { go: null, reload: null };

function follow(then, out) {
  if (!then || then.then === "stay") return;
  putNotice(then.notice);
  if (then.then === "reload") {
    if (hooks.reload) hooks.reload();
    else globalThis.location.assign(globalThis.location.href);
    return;
  }
  if (then.then === "goto") {
    const href = fillPath(then.path, out);
    if (hooks.go) hooks.go(href, {});
    else globalThis.location.assign(href);
  }
}

// Guard for importing in Node tests (the element definition only runs in browsers).
const ElementBase = globalThis.HTMLElement ?? class {};

class YumemiInteractive extends ElementBase {
  static yumemiSpec = null;

  constructor() {
    super();
    try { this.yumemiInternals = this.attachInternals(); } catch (_error) { this.yumemiInternals = null; }
    this.yumemiReading = null;
    this.yumemiSending = false;
    this.yumemiCleanup = null;
    // Pending idempotency keys for write requests (service name -> {body, key}), held during ambiguous failures.
    this.yumemiKeys = new Map();
    // Uploaded file keys for write requests (service name -> WeakMap(File -> key)), matching the idempotency key lifetime.
    this.yumemiUploads = new Map();
  }

  get yumemiInitial() {
    try { return JSON.parse(this.getAttribute("data-yumemi-args") ?? "{}"); } catch (_error) { return {}; }
  }

  connectedCallback() {
    const spec = this.constructor.yumemiSpec;
    const form = this.querySelector(":scope > form");
    if (!spec || !form || this.yumemiCleanup) return;
    const onSubmit = (event) => {
      event.preventDefault();
      void this.yumemiSubmit(event, form, spec);
    };
    const onChange = (event) => this.yumemiChange(event, form, spec);
    form.addEventListener("submit", onSubmit);
    form.addEventListener("change", onChange);
    this.yumemiCleanup = () => {
      form.removeEventListener("submit", onSubmit);
      form.removeEventListener("change", onChange);
      this.yumemiReading?.abort();
      this.yumemiReading = null;
    };
  }

  disconnectedCallback() {
    this.yumemiCleanup?.();
    this.yumemiCleanup = null;
  }

  yumemiBusy(form, busy) {
    const fieldset = form.querySelector(":scope > fieldset");
    if (fieldset) fieldset.disabled = busy;
    if (busy) this.setAttribute("aria-busy", "true");
    else this.removeAttribute("aria-busy");
  }

  async yumemiSubmit(event, form, spec) {
    const submitter = event.submitter;
    const service = submitter?.getAttribute?.("data-yumemi-send");
    if (!service || !Object.hasOwn(spec.services, service) || this.yumemiSending) return;
    // Implicit submit (Enter in a text input) uses the first submit button as submitter. Ignore it
    // if the focused control belongs to a different service.
    const active = globalThis.document.activeElement;
    if (active && active !== submitter && form.contains(active) && typeof active.name === "string" && active.name.includes(".")) {
      const focused = active.name.slice(0, active.name.indexOf("."));
      if (focused !== service) return;
    }
    const serviceSpec = spec.services[service];
    const controls = controlsOf(form, service);
    for (const control of controls) {
      if (typeof control.checkValidity === "function" && !control.checkValidity()) {
        control.reportValidity?.();
        return;
      }
    }
    this.yumemiReading?.abort();
    this.yumemiReading = null;
    this.yumemiSending = true;
    const initial = this.yumemiInitial[service] ?? {};
    const withKey = keyed(serviceSpec);
    let outcome;
    try {
      const fileControl = serviceSpec.upload ? controls.find((control) => control.type === "file") : null;
      let uploaded = null;
      if (withKey) {
        uploaded = this.yumemiUploads.get(service) ?? new WeakMap();
        this.yumemiUploads.set(service, uploaded);
      }
      const args = await buildArgs(serviceSpec, initial, controls, service, uploaded);
      const key = withKey ? keyFor(this.yumemiKeys, service, args) : null;
      setStates(this, ["waiting", `sent-${service}`]);
      this.yumemiBusy(form, true);
      outcome = await this.yumemiCall(serviceSpec, args, null, fileControl?.files?.[0], key);
    } catch (error) {
      // Errors thrown by `fetch` indicate network failures. Errors with a `code` (e.g. upload `no file`)
      // failed before sending and are definite. Pre-upload failures lack `code` and preserve inputs like network errors.
      outcome = { ok: false, network: error?.code === undefined, value: { code: error?.code ?? "network_error" } };
    } finally {
      this.yumemiSending = false;
      this.yumemiBusy(form, false);
    }
    // Clear the key on a definite outcome; keep key/inputs and skip error `After` actions on ambiguous failures.
    const kept = withKey && !outcome.ok && unsettled(outcome);
    if (withKey && !kept) {
      this.yumemiKeys.delete(service);
      this.yumemiUploads.delete(service);
    }
    this.yumemiDone(service, serviceSpec, outcome);
    // Error bodies are not `Out` values, so never fill error-side path placeholders.
    if (!serviceSpec.read && !kept) follow(outcome.ok ? serviceSpec.ok : serviceSpec.error, outcome.ok ? outcome.value : null);
  }

  async yumemiCall(serviceSpec, args, signal, file, key = null) {
    const response = await call(serviceSpec, args, signal, file, key);
    let value = null;
    try { value = await response.json(); } catch (_error) { value = response.ok ? null : { code: "request_failed" }; }
    return { ok: response.ok, status: response.status, value };
  }

  yumemiDone(service, serviceSpec, outcome) {
    if (outcome.ok) {
      setStates(this, ["ok", `sent-${service}`]);
      for (const place of this.querySelectorAll(`[data-yumemi-out^="${service}."]`)) {
        // Skip outputs inside form value containers so read results do not accidentally populate write Args.
        if (place.closest("option, select, textarea, datalist")) continue;
        const slot = place.getAttribute("data-yumemi-out").slice(service.length + 1);
        const path = serviceSpec.slots?.[slot] ?? slot;
        place.textContent = textOf(readPath(outcome.value, path));
      }
    } else {
      // Refusal codes (service `Error` and `requires` codes) add `refused-<code>`. Set `failed`
      // (`when(Failed)`) only when no top-level `when(Refused(..))` branch handles that code, so
      // generic failure messages are not duplicated alongside specific refusal messages. `error` is
      // always set. Refusal branches nested inside a `Failed` branch are excluded so they stay visible.
      const code = outcome.value?.code;
      const names = ["error", `sent-${service}`];
      const refused = typeof code === "string" && [...(serviceSpec.refused ?? []), ...(serviceSpec.requires ?? [])].includes(code);
      if (refused) names.push(`refused-${kebab(code)}`);
      if (!refused || !refusalShown(this, service, code)) names.push("failed");
      setStates(this, names);
    }
  }

  yumemiChange(event, form, spec) {
    const reloads = spec.reloads;
    const target = event.target;
    if (!reloads || typeof target?.name !== "string") return;
    const prefix = `${reloads.read}.`;
    if (!target.name.startsWith(prefix) || !reloads.on.includes(target.name.slice(prefix.length))) return;
    const serviceSpec = spec.services[reloads.read];
    if (reloads.list) {
      // List reload: replace the current URL with updated query parameters without pushing history.
      const url = new URL(globalThis.location.href);
      for (const field of reloads.on) {
        const control = form.elements.namedItem(`${prefix}${field}`);
        const value = control && "value" in control ? control.value : "";
        if (value === "") url.searchParams.delete(field);
        else url.searchParams.set(field, value);
      }
      const keep = { tag: this.localName, name: target.name };
      // Triggered by a filter change rather than user navigation, so skip pageview counting.
      if (hooks.go) hooks.go(url.href, { replace: true, keep, count: false });
      else {
        try { sessionStorage.setItem("yumemi:uncounted", JSON.stringify({ href: url.href, at: Date.now() })); } catch (_error) {}
        globalThis.location.replace(url.href);
      }
      return;
    }
    // Single-value reload: abort any previous read and fetch with current Args without disabling the fieldset.
    this.yumemiReading?.abort();
    const controller = new AbortController();
    this.yumemiReading = controller;
    const controls = controlsOf(form, reloads.read);
    const initial = this.yumemiInitial[reloads.read] ?? {};
    setStates(this, ["waiting", `sent-${reloads.read}`]);
    void (async () => {
      let outcome;
      try {
        const args = await buildArgs(serviceSpec, initial, controls, reloads.read);
        outcome = await this.yumemiCall(serviceSpec, args, controller.signal, null);
      } catch (error) {
        if (controller.signal.aborted) return;
        outcome = { ok: false, value: { code: error?.code ?? "network_error" } };
      }
      if (controller.signal.aborted) return;
      this.yumemiReading = null;
      this.yumemiDone(reloads.read, serviceSpec, outcome);
    })();
  }
}

class YumemiEscape extends ElementBase {
  static yumemiMounts = {};
  /// Second argument passed to escape hatch `mount` functions (e.g. `{ block, upload }`).
  static yumemiApi = {};

  connectedCallback() {
    if (this.yumemiUnmount !== undefined) return;
    const mount = YumemiEscape.yumemiMounts[this.getAttribute("name") ?? ""];
    if (typeof mount !== "function") return;
    try {
      const unmount = mount(this, YumemiEscape.yumemiApi);
      this.yumemiUnmount = typeof unmount === "function" ? unmount : null;
    } catch (_error) {
      this.yumemiUnmount = null;
    }
  }

  disconnectedCallback() {
    const unmount = this.yumemiUnmount;
    this.yumemiUnmount = undefined;
    if (typeof unmount === "function") {
      try { unmount(); } catch (_error) { /* Ignore cleanup errors so the page stays intact. */ }
    }
  }
}

/// Fallback for browsers without invoker commands (`show-modal` / `close` on dialog buttons).
function dialogFallback() {
  const prototype = globalThis.HTMLButtonElement?.prototype;
  if (!prototype || "commandForElement" in prototype) return;
  globalThis.document.addEventListener("click", (event) => {
    const button = event.target?.closest?.("button[command][commandfor]");
    if (!button) return;
    const dialog = globalThis.document.getElementById(button.getAttribute("commandfor"));
    if (!(dialog instanceof HTMLDialogElement)) return;
    const command = button.getAttribute("command");
    if (command === "show-modal" && !dialog.open) dialog.showModal();
    else if (command === "close" && dialog.open) dialog.close();
  });
}

/// `components` maps tag -> `{services, reloads}`, `escapes` maps name -> `mount`, and `yumemi` is passed as the second argument to `mount`.
export function start({ components = {}, escapes = {}, go = null, reload = null, yumemi = {} } = {}) {
  if (typeof window === "undefined" || !globalThis.customElements) return;
  hooks = { go, reload };
  for (const [tag, spec] of Object.entries(components)) {
    if (globalThis.customElements.get(tag)) continue;
    // A single constructor cannot be registered under multiple tag names, so create an empty subclass per tag.
    globalThis.customElements.define(tag, class extends YumemiInteractive {
      static yumemiSpec = spec;
    });
  }
  YumemiEscape.yumemiMounts = { ...YumemiEscape.yumemiMounts, ...escapes };
  YumemiEscape.yumemiApi = { ...YumemiEscape.yumemiApi, ...yumemi };
  if (!globalThis.customElements.get("yumemi-escape")) globalThis.customElements.define("yumemi-escape", YumemiEscape);
  dialogFallback();
  showNotice();
  globalThis.navigation?.addEventListener?.("navigatesuccess", () => showNotice());
}

export const internals = { setStates, currentStates, wireValue, fillPath, stateNames, keyed, unsettled, keyFor, call, uploadOnce };

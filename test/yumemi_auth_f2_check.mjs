// yumemi 認証 F2 ── Cookie HostOnly / validOwnHostCookieDomain / stripAuthCookies /
// worker.mjs & target/lambda.mjs での剥がし / 生成 gate.mjs の実実行チェック。
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { registerHooks } from "node:module";
import { pathToFileURL } from "node:url";

const thisFile = new URL(import.meta.url).pathname;

// Gleam test FFI: 子の node で --run モードを実行し、1 行 1 件の ok / NG を返す
export function f2_check() {
  const result = spawnSync(
    process.execPath,
    [path.resolve("test/yumemi_auth_f2_check.mjs"), "--run"],
    { encoding: "utf8", timeout: 120000 },
  );
  return `${result.stdout}${result.stderr ? `\nSTDERR ${result.stderr}` : ""}`.trim();
}

// Gleam test FFI: 生成した gate.mjs 文字列群を一時ディレクトリに置いて子の node で実実行する
export function run_gate_scenarios(ownHostGateJs, sharedHostGateJs, sharedOtherFaceGateJs) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "yumemi-f2-gate-"));
  try {
    fs.writeFileSync(path.join(dir, "own.mjs"), ownHostGateJs, "utf8");
    fs.writeFileSync(path.join(dir, "shared.mjs"), sharedHostGateJs, "utf8");
    fs.writeFileSync(path.join(dir, "shared_other.mjs"), sharedOtherFaceGateJs, "utf8");
    const result = spawnSync(
      process.execPath,
      [path.resolve("test/yumemi_auth_f2_check.mjs"), "--gate", dir],
      { encoding: "utf8", timeout: 120000 },
    );
    return `${result.stdout}${result.stderr ? `\nSTDERR ${result.stderr}` : ""}`.trim();
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

async function runRuntimeChecks() {
  const root = path.resolve(path.dirname(thisFile), "..");
  const serverDir = path.join(root, "build/dev/javascript/yumemi/yumemi/server");
  const out = [];
  const check = (name, ok, detail = "") =>
    out.push(
      `${ok ? "ok" : "NG"} ${name}${ok || detail === "" ? "" : ` -- ${typeof detail === "string" ? detail : JSON.stringify(detail)}`}`,
    );

  // cloudflare:workers をモックして worker.mjs を素の Node で読み込む
  registerHooks({
    resolve(specifier, context, next) {
      if (specifier === "cloudflare:workers") {
        return {
          url: "data:text/javascript,export class DurableObject {} export class WorkerEntrypoint {constructor(ctx,env){this.ctx=ctx;this.env=env;}}",
          shortCircuit: true,
        };
      }
      return next(specifier, context);
    },
  });

  const load = (rel) => import(pathToFileURL(path.join(serverDir, rel)).href);
  const { http, validOwnHostCookieDomain } = await load("http.mjs");
  const { stripAuthCookies } = await load("cookie_strip.mjs");
  const { handlers } = await load("worker.mjs");
  const { lambdaApp } = await load("target/lambda.mjs");
  const { target, envOf } = await load("target.mjs");

  // ── 1. http.mjs: sessionCookie / browserSetCookie の Domain 省略と sessionDays ──
  {
    const baseSpec = {
      c: { tag: () => "session", parse: (x) => x },
      registry: [],
      attached: [],
      roles: { declare_adult: ["declare:adult"] },
      runtime: { run: async () => [] },
      browserCookie: {
        cookie: "ym_browser",
        binding: "BROWSER_KEY",
        maxAgeDays: 365,
        declarations: [{ kind: "adult", claim: "adult_at", maxAgeDays: 30 }],
      },
    };
    const instance = http(baseSpec);
    const key = "b".repeat(32);

    const makeEnv = (vars) => ({ ...vars, BROWSER_KEY: key });

    // COOKIE_DOMAIN 設定あり: 従来どおり Domain=example.com; を付与
    const withDomain = instance.sessionCookie("0123456789abcdef0123456789abcdef", makeEnv({ COOKIE_DOMAIN: "example.com" }));
    check("sessionCookie with COOKIE_DOMAIN keeps Domain", withDomain === "session=0123456789abcdef0123456789abcdef; Path=/; Domain=example.com; HttpOnly; Secure; SameSite=Lax; Max-Age=2592000", withDomain);

    // clear=true でも Domain 維持 + Max-Age=0
    const cleared = instance.sessionCookie("", makeEnv({ COOKIE_DOMAIN: "example.com" }), true);
    check("sessionCookie clear with COOKIE_DOMAIN", cleared === "session=; Path=/; Domain=example.com; HttpOnly; Secure; SameSite=Lax; Max-Age=0", cleared);

    // COOKIE_DOMAIN 未設定: Domain 属性自体を省略
    const unsetDomain = instance.sessionCookie("0123456789abcdef0123456789abcdef", makeEnv({}));
    check("sessionCookie without COOKIE_DOMAIN omits Domain", unsetDomain === "session=0123456789abcdef0123456789abcdef; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=2592000" && !unsetDomain.includes("Domain="), unsetDomain);

    // COOKIE_DOMAIN 空文字: Domain 属性自体を省略
    const emptyDomain = instance.sessionCookie("0123456789abcdef0123456789abcdef", makeEnv({ COOKIE_DOMAIN: "" }));
    check("sessionCookie with empty COOKIE_DOMAIN omits Domain", !emptyDomain.includes("Domain="), emptyDomain);

    // HostOnly (cookieDomainEnv: null) + sessionDays: 7: COOKIE_DOMAIN があっても省略、Max-Age は 7*86400
    const hostOnly = http({ ...baseSpec, cookieDomainEnv: null, sessionDays: 7 });
    const hostOnlySession = hostOnly.sessionCookie("0123456789abcdef0123456789abcdef", makeEnv({ COOKIE_DOMAIN: "example.com" }));
    check("sessionCookie HostOnly omits Domain and uses sessionDays", hostOnlySession === "session=0123456789abcdef0123456789abcdef; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=604800", hostOnlySession);

    // browserSetCookie の Domain 維持・省略確認(execute の declare:<kind> 経路)
    const makeDeclareState = (vars) => ({
      request: new Request("https://app.example.com/api/declare"),
      env: makeEnv(vars),
      cookies: {},
      setCookies: [],
      trace: [],
      record: { name: "declare_adult" },
      at: "2026-12-20T00:00:00.000Z",
      db: {},
    });

    const sWithDomain = makeDeclareState({ COOKIE_DOMAIN: "example.com" });
    await instance.execute(sWithDomain);
    check("browserSetCookie with COOKIE_DOMAIN keeps Domain", sWithDomain.setCookies.length === 1 && sWithDomain.setCookies[0].includes("; Domain=example.com;"), sWithDomain.setCookies);

    const sNoDomain = makeDeclareState({});
    await instance.execute(sNoDomain);
    check("browserSetCookie without COOKIE_DOMAIN omits Domain", sNoDomain.setCookies.length === 1 && !sNoDomain.setCookies[0].includes("Domain="), sNoDomain.setCookies);

    const sEmptyDomain = makeDeclareState({ COOKIE_DOMAIN: "" });
    await instance.execute(sEmptyDomain);
    check("browserSetCookie with empty COOKIE_DOMAIN omits Domain", sEmptyDomain.setCookies.length === 1 && !sEmptyDomain.setCookies[0].includes("Domain="), sEmptyDomain.setCookies);

    const sHostOnly = makeDeclareState({ COOKIE_DOMAIN: "example.com" });
    await hostOnly.execute(sHostOnly);
    check("browserSetCookie HostOnly omits Domain", sHostOnly.setCookies.length === 1 && !sHostOnly.setCookies[0].includes("Domain="), sHostOnly.setCookies);
  }

  // ── 2. http.mjs: validOwnHostCookieDomain ──────────────────────────────────────
  {
    const allow = [
      ["id.test", "test"],
      ["auth.musearch.jp", "musearch.jp"],
      ["musearch.jp", "musearch.jp"],
      ["AUTH.MUSEARCH.JP", "MUSEARCH.JP"],
    ];
    for (const [host, domain] of allow) {
      check(`validOwnHostCookieDomain allow ${host}/${domain}`, validOwnHostCookieDomain(host, domain) === true);
    }
    const deny = [
      ["127.0.0.1", "127.0.0.1"],
      ["10.0.0.1", "0.1"],
      ["::1", "::1"],
      ["", "test"],
      ["id.test", ""],
      ["id.test.", "test"],
      ["id.test", "test."],
      [".id.test", "test"],
      ["id.test", ".test"],
      ["id.test:8787", "test"],
      ["id.test/auth", "test"],
      ["id .test", "test"],
      ["id.other", "test"],
      ["evilfoo.jp", "foo.jp"],
      [null, "test"],
      ["id.test", undefined],
    ];
    for (const [host, domain] of deny) {
      check(`validOwnHostCookieDomain deny ${String(host)}/${String(domain)}`, validOwnHostCookieDomain(host, domain) === false);
    }
  }

  // ── 3. cookie_strip.mjs: stripAuthCookies ──────────────────────────────────────
  {
    const original = new Request("https://app.example.com/api/me", {
      headers: { cookie: "__Host-auth=sec1; session=abc; __Host-auth_verify=sec2" },
    });
    const stripped = stripAuthCookies(original);
    check("stripAuthCookies keeps only session", stripped.headers.get("cookie") === "session=abc", stripped.headers.get("cookie"));
    check("stripAuthCookies does not mutate original", original.headers.get("cookie") === "__Host-auth=sec1; session=abc; __Host-auth_verify=sec2");

    const allThree = new Request("https://app.example.com/api/me", {
      headers: { cookie: "__Host-auth=s1; __Host-auth_up=s2; __Host-auth_verify=s3; other=ok" },
    });
    const strippedAllThree = stripAuthCookies(allThree);
    check("stripAuthCookies removes all three auth cookies", strippedAllThree.headers.get("cookie") === "other=ok", strippedAllThree.headers.get("cookie"));

    const solo = new Request("https://app.example.com/api/me", {
      headers: { cookie: "__Host-auth=sec1" },
    });
    const strippedSolo = stripAuthCookies(solo);
    check("stripAuthCookies deletes cookie header when empty", !strippedSolo.headers.has("cookie") && strippedSolo.headers.get("cookie") === null, strippedSolo.headers.get("cookie"));

    const unrelated = new Request("https://app.example.com/api/me", {
      headers: { cookie: "__Host-auth_other=keep; session=abc" },
    });
    const keptUnrelated = stripAuthCookies(unrelated);
    check("stripAuthCookies leaves non-target prefix cookie untouched", keptUnrelated === unrelated && keptUnrelated.headers.get("cookie") === "__Host-auth_other=keep; session=abc");

    const postReq = new Request("https://app.example.com/api/post", {
      method: "POST",
      headers: { "content-type": "application/json", cookie: "__Host-auth=s1; session=xyz" },
      body: JSON.stringify({ hello: "world" }),
    });
    const strippedPost = stripAuthCookies(postReq);
    check("stripAuthCookies preserves method and body", strippedPost.method === "POST" && strippedPost.headers.get("cookie") === "session=xyz" && (await strippedPost.text()) === '{"hello":"world"}');
  }

  // ── 4. worker.mjs handlers: SharedHost 時 before/dispatch/system より手前で剥がす ──
  {
    const seen = {};
    const worker = handlers({
      stripAuthCookies: true,
      database: () => ({}),
      observe: null,
      sweep: async () => 0,
      consume: async () => {},
      system: async (req) => {
        seen.systemCookie = req.headers.get("cookie");
        return null;
      },
      before: async (req) => {
        seen.beforeCookie = req.headers.get("cookie");
        seen.beforeHasCookie = req.headers.has("cookie");
        return { request: req };
      },
      dispatch: async ({ request }) => {
        seen.dispatchCookie = request.headers.get("cookie");
        seen.dispatchHasCookie = request.headers.has("cookie");
        return new Response("ok");
      },
    });
    const exec = { waitUntil: () => {} };

    await worker.fetch(
      new Request("https://app.example.com/api/me", {
        headers: { cookie: "__Host-auth=sec1; session=abc; __Host-auth_verify=sec2" },
      }),
      {},
      exec,
    );
    check("worker strips auth cookies before system/before/dispatch", seen.systemCookie === "session=abc" && seen.beforeCookie === "session=abc" && seen.dispatchCookie === "session=abc", seen);

    await worker.fetch(
      new Request("https://app.example.com/api/me", {
        headers: { cookie: "__Host-auth=sec1" },
      }),
      {},
      exec,
    );
    check("worker deletes cookie header on solo __Host-auth", seen.beforeHasCookie === false && seen.dispatchHasCookie === false, seen);

    // 既定(false): OwnHost / auth == None は無変更
    const seenDefault = {};
    const workerDefault = handlers({
      database: () => ({}),
      observe: null,
      sweep: async () => 0,
      consume: async () => {},
      before: async (req) => {
        seenDefault.beforeCookie = req.headers.get("cookie");
        return { request: req };
      },
      dispatch: async ({ request }) => {
        seenDefault.dispatchCookie = request.headers.get("cookie");
        return new Response("ok");
      },
    });
    await workerDefault.fetch(
      new Request("https://app.example.com/api/me", {
        headers: { cookie: "__Host-auth=sec1; session=abc" },
      }),
      {},
      exec,
    );
    check("worker default leaves cookies untouched", seenDefault.beforeCookie === "__Host-auth=sec1; session=abc" && seenDefault.dispatchCookie === "__Host-auth=sec1; session=abc", seenDefault);
  }

  // ── 5. target/lambda.mjs lambdaApp: SharedHost 時 before/dispatch/system より手前で剥がす ──
  {
    const seen = {};
    const app = lambdaApp({
      stripAuthCookies: true,
      database: () => ({}),
      observe: null,
      sweep: async () => 0,
      consume: async () => {},
      scheduled: async () => [],
      system: async (req) => {
        seen.systemCookie = req.headers.get("cookie");
        return null;
      },
      before: async (req) => {
        seen.beforeCookie = req.headers.get("cookie");
        seen.beforeHasCookie = req.headers.has("cookie");
        return { request: req };
      },
      dispatch: async ({ request }) => {
        seen.dispatchCookie = request.headers.get("cookie");
        seen.dispatchHasCookie = request.headers.has("cookie");
        return new Response("ok");
      },
    });
    const t = target({ after() {}, secret: async () => null, vars: () => undefined, limit: async () => true }, {});
    if (!t[envOf]) t[envOf] = {};

    await app.fetch(
      new Request("https://app.example.com/api/me", {
        headers: { cookie: "__Host-auth=sec1; session=abc; __Host-auth_verify=sec2" },
      }),
      t,
    );
    check("lambdaApp strips auth cookies before system/before/dispatch", seen.systemCookie === "session=abc" && seen.beforeCookie === "session=abc" && seen.dispatchCookie === "session=abc", seen);

    await app.fetch(
      new Request("https://app.example.com/api/me", {
        headers: { cookie: "__Host-auth=sec1" },
      }),
      t,
    );
    check("lambdaApp deletes cookie header on solo __Host-auth", seen.beforeHasCookie === false && seen.dispatchHasCookie === false, seen);

    const seenDefault = {};
    const appDefault = lambdaApp({
      database: () => ({}),
      observe: null,
      sweep: async () => 0,
      consume: async () => {},
      scheduled: async () => [],
      before: async (req) => {
        seenDefault.beforeCookie = req.headers.get("cookie");
        return { request: req };
      },
      dispatch: async ({ request }) => {
        seenDefault.dispatchCookie = request.headers.get("cookie");
        return new Response("ok");
      },
    });
    await appDefault.fetch(
      new Request("https://app.example.com/api/me", {
        headers: { cookie: "__Host-auth=sec1; session=abc" },
      }),
      t,
    );
    check("lambdaApp default leaves cookies untouched", seenDefault.beforeCookie === "__Host-auth=sec1; session=abc" && seenDefault.dispatchCookie === "__Host-auth=sec1; session=abc", seenDefault);
  }

  console.log(out.join("\n"));
}

async function runGateChecks(dir) {
  const out = [];
  const check = (name, ok, detail = "") =>
    out.push(
      `${ok ? "ok" : "NG"} ${name}${ok || detail === "" ? "" : ` -- ${typeof detail === "string" ? detail : JSON.stringify(detail)}`}`,
    );

  // route.mjs を一時ディレクトリに配置
  fs.writeFileSync(
    path.join(dir, "route.mjs"),
    `export const routes = [{ path: "/dashboard" }, { path: "/welcome" }];\n`,
    "utf8",
  );

  const own = await import(pathToFileURL(path.join(dir, "own.mjs")).href);
  const shared = await import(pathToFileURL(path.join(dir, "shared.mjs")).href);
  const sharedOther = await import(pathToFileURL(path.join(dir, "shared_other.mjs")).href);

  const makeEnv = (sessionResponse, extra = {}) => ({
    ...extra,
    APP: { fetch: async () => sessionResponse() },
  });
  const json = (status, body) =>
    new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

  // OwnHost: 未認証 (401) -> 302 https://auth.example.com/auth/sign-in?redirect_uri=...
  {
    const env = makeEnv(() => json(401, { code: "unauthorized" }), { AUTH_HOST: "auth.example.com" });
    const res = await own.before_route(new Request("https://app.example.com/dashboard?tab=1"), env);
    check(
      "OwnHost 401 redirects to AUTH_HOST with redirect_uri",
      res.response?.status === 302 &&
        res.response.headers.get("location") ===
          "https://auth.example.com/auth/sign-in?redirect_uri=" + encodeURIComponent("https://app.example.com/dashboard?tab=1"),
      res.response && { status: res.response.status, location: res.response.headers.get("location") },
    );
  }

  // OwnHost: 未認証 (anonymous) -> 302
  {
    const env = makeEnv(() => json(200, { anonymous: true }), { AUTH_HOST: "auth.example.com" });
    const res = await own.before_route(new Request("https://app.example.com/dashboard"), env);
    check(
      "OwnHost anonymous redirects to AUTH_HOST",
      res.response?.status === 302 &&
        res.response.headers.get("location") ===
          "https://auth.example.com/auth/sign-in?redirect_uri=" + encodeURIComponent("https://app.example.com/dashboard"),
      res.response && { status: res.response.status, location: res.response.headers.get("location") },
    );
  }

  // OwnHost: AUTH_HOST 未設定 -> 503 unavailable
  {
    const origErr = console.error;
    console.error = () => {};
    try {
      const env = makeEnv(() => json(401, { code: "unauthorized" }));
      const res = await own.before_route(new Request("https://app.example.com/dashboard"), env);
      check(
        "OwnHost missing AUTH_HOST returns 503",
        res.response?.status === 503 && (await res.response.text()) === "unavailable",
        res.response?.status,
      );
    } finally {
      console.error = origErr;
    }
  }

  // OwnHost: 認証済み・主体なし -> /dashboard は /welcome?return=... へ 302、/welcome は素通し
  {
    const env = makeEnv(() => json(200, { anonymous: false, subject: null }), { AUTH_HOST: "auth.example.com" });
    const dash = await own.before_route(new Request("https://app.example.com/dashboard"), env);
    check(
      "OwnHost no subject on /dashboard redirects to /welcome?return=/dashboard",
      dash.response?.status === 302 && dash.response.headers.get("location") === "/welcome?return=%2Fdashboard",
      dash.response && { status: dash.response.status, location: dash.response.headers.get("location") },
    );
    const welcome = await own.before_route(new Request("https://app.example.com/welcome"), env);
    check(
      "OwnHost no subject on /welcome passes through",
      welcome.response === undefined && welcome.route?.path === "/welcome",
      welcome,
    );
  }

  // OwnHost: 認証済み・主体あり -> /dashboard は素通し
  {
    const env = makeEnv(() => json(200, { anonymous: false, subject: { kind: "muse" } }), { AUTH_HOST: "auth.example.com" });
    const dash = await own.before_route(new Request("https://app.example.com/dashboard"), env);
    check(
      "OwnHost with subject passes /dashboard",
      dash.response === undefined && dash.route?.path === "/dashboard",
      dash,
    );
  }

  // SharedHost (同一面): 未認証 -> 302 /auth/sign-in?return=...
  {
    const env = makeEnv(() => json(200, { anonymous: true }));
    const res = await shared.before_route(new Request("https://web.example.com/dashboard?tab=1"), env);
    check(
      "SharedHost same face redirects to /auth/sign-in?return=...",
      res.response?.status === 302 && res.response.headers.get("location") === "/auth/sign-in?return=%2Fdashboard%3Ftab%3D1",
      res.response && { status: res.response.status, location: res.response.headers.get("location") },
    );
  }

  // SharedHost (同一面): 認証済み・主体なし -> /welcome 素通し、/dashboard は /welcome?return=...
  {
    const env = makeEnv(() => json(200, { anonymous: false, subject: null }));
    const welcome = await shared.before_route(new Request("https://web.example.com/welcome"), env);
    check(
      "SharedHost same face /welcome passes through",
      welcome.response === undefined && welcome.route?.path === "/welcome",
      welcome,
    );
    const dash = await shared.before_route(new Request("https://web.example.com/dashboard"), env);
    check(
      "SharedHost same face /dashboard redirects to /welcome?return=%2Fdashboard",
      dash.response?.status === 302 && dash.response.headers.get("location") === "/welcome?return=%2Fdashboard",
      dash.response && { status: dash.response.status, location: dash.response.headers.get("location") },
    );
  }

  // SharedHost (別面 pay): 未認証 -> 302 https://web.example.com/auth/sign-in?redirect_uri=...、別主体 -> 403
  {
    const envAnon = makeEnv(() => json(200, { anonymous: true }), { WEB_HOST: "web.example.com" });
    const res = await sharedOther.before_route(new Request("https://pay.example.com/dashboard"), envAnon);
    check(
      "SharedHost other face redirects to WEB_HOST with redirect_uri",
      res.response?.status === 302 &&
        res.response.headers.get("location") ===
          "https://web.example.com/auth/sign-in?redirect_uri=" + encodeURIComponent("https://pay.example.com/dashboard"),
      res.response && { status: res.response.status, location: res.response.headers.get("location") },
    );
    const envWrong = makeEnv(() => json(200, { anonymous: false, subject: { kind: "fan" } }), { WEB_HOST: "web.example.com" });
    const denied = await sharedOther.before_route(new Request("https://pay.example.com/dashboard"), envWrong);
    check(
      "SharedHost other face wrong subject returns 403 forbidden",
      denied.response?.status === 403 && (await denied.response.text()) === "forbidden",
      denied.response?.status,
    );
  }

  console.log(out.join("\n"));
}

if (process.argv[1] === thisFile) {
  const mode = process.argv[2];
  if (mode === "--run") await runRuntimeChecks();
  else if (mode === "--gate") await runGateChecks(process.argv[3]);
}

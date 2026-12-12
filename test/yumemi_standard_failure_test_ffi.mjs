// standard-failure(0.19.0)── 標準のページの runtime(`yumemi/front/standard_failure.mjs`)の見えと、fixture の生成し直し・
// 生成した面の配り(node と Chromium)を子の node で回す。どれも 1 行 1 件の ok / NG を返す。
import path from "node:path";
import { spawnSync } from "node:child_process";
import { standardFailurePage } from "./yumemi/front/standard_failure.mjs";

function child(file) {
  const result = spawnSync(process.execPath, [path.resolve(file)], { encoding: "utf8", timeout: 600000 });
  return `${result.stdout}`.trim() + (result.status === 0 ? "" : `\nNG exit ${result.status} ${`${result.stderr}`.slice(-600)}`);
}

/// `test/yumemi_standard_failure_check.mjs`(fixture の生成し直しと 0.18 との差、T4)。
export function regenerate_check() {
  return child("test/yumemi_standard_failure_check.mjs");
}

/// `test/yumemi_standard_failure_serve_check.mjs`(生成した面を node と Chromium で)。
export function serve_check() {
  return child("test/yumemi_standard_failure_serve_check.mjs");
}

const messages = {
  forbidden: "You do not have access to this page.",
  unavailable: "This page is not available right now. Please try again later.",
  not_found: "This page could not be found.",
};

/// status ごとの標準のページ:元の status・header・title・見出し・種類の文言・ロゴ、外の資源の口が無いこと。
/// `Response.text()` を待つので Promise を返し、NG の行(か件数の違い)があれば reject する(gleeunit が待って落とす)。
export async function page_check() {
  const out = [];
  const check = (name, ok, detail = "") => out.push(`${ok ? "ok" : "NG"} ${name}${ok || detail === "" ? "" : ` ── ${detail}`}`);
  const rows = [
    [401, "Unauthorized", "forbidden"],
    [403, "Forbidden", "forbidden"],
    [404, "Not Found", "not_found"],
    [405, "Method Not Allowed", "not_found"],
    [410, "Gone", "not_found"],
    [418, "Client Error", "not_found"],
    [500, "Internal Server Error", "unavailable"],
    [502, "Bad Gateway", "unavailable"],
    [503, "Service Unavailable", "unavailable"],
    [504, "Gateway Timeout", "unavailable"],
    [599, "Server Error", "unavailable"],
  ];
  for (const [status, reason, kind] of rows) {
    const response = standardFailurePage(status);
    const html = await response.text();
    const headers = Object.fromEntries(response.headers);
    const others = Object.entries(messages).filter(([other]) => other !== kind).map(([, text]) => text);
    check(
      `${status}: status, headers, title "${status} ${reason}", the ${kind} message, the yumemi logo`,
      response.status === status
        && headers["content-type"] === "text/html; charset=utf-8"
        && headers["cache-control"] === "no-store"
        && headers["content-security-policy"] === "default-src 'none'; style-src 'unsafe-inline'"
        && Object.keys(headers).length === 3
        && html.startsWith("<!doctype html><html lang=\"en\"><head><meta charset=\"utf-8\">")
        && html.includes(`<title>${status} ${reason}</title>`)
        && html.includes(`<h1>${status}</h1><p class="reason">${reason}</p>`)
        && html.includes(messages[kind])
        && others.every((text) => !html.includes(text))
        && html.includes('<meta name="robots" content="noindex">')
        && html.includes('role="img" aria-label="yumemi"'),
      `${response.status} ${JSON.stringify(headers)} ${html.slice(0, 200)}`,
    );
  }
  // SVG の名前空間の宣言(`xmlns="http://www.w3.org/2000/svg"`)は読みでないので除いて見る
  const html = (await standardFailurePage(404).text()).replaceAll('xmlns="http://www.w3.org/2000/svg"', "");
  const external = ["<link", "<script", "src=", "href=", "@import", "http:", "https:", "//"].filter((part) => html.includes(part));
  const urls = html.match(/url\([^)]*\)/g) ?? [];
  check("no external resource: no <link, <script, src=, href=, @import, http:, https:, //, and url( only for in-document #fragments", external.length === 0 && urls.every((url) => /^url\(#[A-Za-z]+\)$/.test(url)), JSON.stringify({ external, urls }));
  check("no yumemi.dev link, no path, no env name", !html.includes("yumemi.dev") && !html.includes("<a") && !html.includes("PUBLIC_"));
  const ng = out.filter((line) => !line.startsWith("ok "));
  if (ng.length > 0 || out.length !== 13) throw new Error(`standard page: ${out.length} lines\n${ng.join("\n")}`);
}

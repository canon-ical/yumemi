// F1:test の写しの face を `gleam build` する前に、path 依存(yumemi)の指紋 `build/packages/<名>.config_fingerprint` を
// gleam 自身に書かせる。gleam(1.19.2)は指紋が無いと manifest を古いと見て版を解き直し、Hex の API に問う。写しの build は
// 毎回まっさらなので、全体の `gleam test` の 1 回ごとに問い、並んで走る便があると rate limit で落ちる。
// 指紋は gleam が版を解く前に書くので、Hex に届かない proxy で `gleam deps download` を 1 回回す(解けずに落ちるのが正しい、
// 1 秒ほど)。その後の build は manifest のまま版を解かない。値は自分で算出しない(gleam の内部に依る、k3f)。
// requirements を書き換えた写し(kit add・依存の足し)は gleam が版を解き直すので、これでは問いは消えない。
// gleam は path 依存の gleam.toml が指紋より新しいときだけ照らすので、書かせた後の build は yumemi の依存が変わっても manifest を
// 信じる。yumemi の gleam.toml の依存を変える便は fixture の manifest も追いつかせる(さもないと写しの build が compile で落ちる)。
import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";

const dead = "http://127.0.0.1:9";
const deadEnv = { ...process.env, HTTPS_PROXY: dead, HTTP_PROXY: dead, https_proxy: dead, http_proxy: dead, ALL_PROXY: dead };

function hasFingerprint(face) {
  const packages = path.join(face, "build/packages");
  return fs.existsSync(packages) && fs.readdirSync(packages).some((name) => name.endsWith(".config_fingerprint"));
}

/** `face` に指紋が無ければ書かせる。`{ status, fingerprint, text }`(status は回さなかったとき null)。 */
export function primeFingerprint(face) {
  if (hasFingerprint(face)) return { status: null, fingerprint: true, text: "" };
  const result = spawnSync("gleam", ["deps", "download"], { cwd: face, env: deadEnv, encoding: "utf8", timeout: 60000 });
  return { status: result.status, fingerprint: hasFingerprint(face), text: `${result.stdout ?? ""}${result.stderr ?? ""}` };
}

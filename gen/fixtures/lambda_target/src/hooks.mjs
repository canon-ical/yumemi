// ★ src/hooks.mjs ── attached の口と cron の Args(lambda_target の fixture)。Workers の部品に触れる行を 2 か所持つ
// (Lambda を宣言した app の ★ の警告を見るため。test は呼ばない)。
export async function attached_fixture_browser(s) {
  return new Response("browser");
}
export async function attached_fixture_sync(s) {
  return new Response("sync");
}
export async function attached_blob_copy(s) {
  const object = await s.env.MEDIA.get("k");
  return new Response(object ? "copied" : "none");
}
// cron の Args(`Hooked(service: "article_list", hook: "list_args")`)。生成の cron_runtime.mjs が (at, module, codec) で呼ぶ
export function listArgs(at, module, c) {
  const hit = caches.default.match("https://example.com/" + at);
  return { args: [], report: hit ? null : module };
}

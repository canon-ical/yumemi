// ★ src/front.mjs ── 入口の前段(both_targets、yumemi-016-i1)。`/api/blocked` を dispatch の前に閉じる。他は素通し
export async function refuseBlocked(request) {
  if (new URL(request.url).pathname === "/api/blocked") return new Response("blocked before dispatch", { status: 403, headers: { "content-type": "text/plain; charset=utf-8" } });
  return request;
}

// yumemi-016-i1 ── workerd の前に置く縁の Worker(Cloudflare の縁の代わり)。fixture の wrangler.jsonc 2 本の `routes` を env `ROUTES`
// (JSON、`[{pattern, worker}]`)で受け、要求の host と path に当たる route の Worker(`APP` か `FACE`)へ渡す。面の Worker に当たった
// GET・HEAD は wrangler の `assets`(既定の worker より先に配る)と同じく、先に静的な file の置き場(`ASSETS`、disk の service)を引く。
// 当たる route の無い要求は 404 `no route`(Cloudflare の zone の外)。
// host `edge.test` の `/__i1/scheduled?cron=<式>&at=<ms>` は app の Worker の `scheduled`(service binding の `scheduled()`)を起こす。
import { pickRoute } from './yumemi_016_i1_routes.mjs';

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.host === 'edge.test' && url.pathname === '/__i1/scheduled') {
      const result = await env.APP.scheduled({ cron: url.searchParams.get('cron'), scheduledTime: new Date(Number(url.searchParams.get('at'))) });
      return Response.json(result);
    }
    const worker = pickRoute(JSON.parse(env.ROUTES), url.host, url.pathname);
    if (worker === 'app') return env.APP.fetch(request);
    if (worker === 'face') {
      if (request.method === 'GET' || request.method === 'HEAD') {
        const asset = await env.ASSETS.fetch(new Request(new URL(url.pathname, 'http://assets.test'), { method: request.method }));
        if (asset.status === 200) return asset;
        await asset.body?.cancel();
      }
      return env.FACE.fetch(request);
    }
    return new Response('no route', { status: 404 });
  },
};

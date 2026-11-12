// yumemi-016-i1 ── workerd の偽の R2 の binding(wrapped binding の内部 module)。`get`・`put`・`delete`・`list` を、Lambda の S3 の口と
// 同じ node の偽の置き場(`yumemi_016_i1_check.mjs`、path-style の `<URL>/<key>`)へ写す。Lambda の殻と同じ媒体を読み書きするため。
export default function (env) {
  const at = (key) => `${env.URL}/${key.split('/').map(encodeURIComponent).join('/')}`;
  return {
    async get(key) {
      const reply = await fetch(at(key));
      if (reply.status === 404) return null;
      if (!reply.ok) throw new Error(`r2 get ${reply.status}`);
      const bytes = new Uint8Array(await reply.arrayBuffer());
      const etag = reply.headers.get('etag')?.replaceAll('"', '') ?? null;
      return { key, size: bytes.byteLength, etag, httpEtag: etag ? `"${etag}"` : null, httpMetadata: { contentType: reply.headers.get('content-type') ?? undefined }, arrayBuffer: async () => bytes.buffer };
    },
    async put(key, body, options) {
      const reply = await fetch(at(key), { method: 'PUT', body, headers: options?.httpMetadata?.contentType ? { 'content-type': options.httpMetadata.contentType } : {} });
      if (!reply.ok) throw new Error(`r2 put ${reply.status}`);
      return { key };
    },
    async delete(key) { await fetch(at(key), { method: 'DELETE' }); },
    async list({ prefix } = {}) {
      const reply = await fetch(`${env.URL}?list-type=2&prefix=${encodeURIComponent(prefix ?? '')}&format=json`);
      const listed = await reply.json();
      return { objects: listed.keys.map((key) => ({ key, size: 0, uploaded: new Date(0) })), truncated: false };
    },
  };
}

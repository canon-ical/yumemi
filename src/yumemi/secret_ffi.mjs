const inputs=new WeakMap();
// 照合の値の label(0.16.0、yumemi-016-b12b)。`hmac` の値は持たない
const labels=new WeakMap();
const LABEL=/^[a-z][a-z0-9_]*(\.[a-z][a-z0-9_]*)*$/;
class SecretRequest { toJSON(){ throw new Error('Secret input cannot be serialized'); } }

// Keep the request opaque in Gleam.  The runtime consumes it at the storage
// boundary, where the application supplies the HMAC implementation/key.
export function hmac(value) {
 const request=Object.freeze(new SecretRequest());
 inputs.set(request,String(value));
 return request;
}

// `secret.lookup(value, label)`:runtime が label ごとの照合の値を穴へ渡す(`runtime.mjs` の `lookupHmac`)
export function lookup(value,label) {
 if(!LABEL.test(String(label))) throw new Error('Invalid lookup label');
 const request=Object.freeze(new SecretRequest());
 inputs.set(request,String(value));
 labels.set(request,String(label));
 return request;
}

// Internal storage adapters may consume the value; there is no Gleam-level
// decoder or encoder for it.
export function value(request) {
 if(!inputs.has(request)) throw new Error('Invalid secret input');
 return inputs.get(request);
}

// `lookup` の label。`hmac` の値は null
export function labelOf(request) {
 return labels.get(request)??null;
}

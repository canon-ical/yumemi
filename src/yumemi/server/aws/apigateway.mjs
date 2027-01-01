// yumemi yumemi/server/aws -- API Gateway (WebSocket) `@connections` (`PostToConnection` and `DeleteConnection`, service `execute-api`).
import { call, regionOf } from "./call.mjs";

// `endpoint` is `https://<api-id>.execute-api.<region>.amazonaws.com/<stage>` (optional trailing `/`).
const connectionUrl = (endpoint, connectionId) => `${endpoint.replace(/\/+$/, "")}/@connections/${encodeURIComponent(connectionId)}`;
const regionFor = (endpoint, creds) => regionOf(new URL(endpoint).host, "execute-api") ?? creds.region;

/**
 * Sends `data` (string or Uint8Array) to one connection. Returns `null` (empty body).
 * Throws `code: "invalid_body"` for other types, or `code: "GoneException"` / `status: 410` when the
 * connection is gone (regardless of response headers or body; see `call.mjs`).
 */
export async function postToConnection({ endpoint, connectionId, data }, creds) {
  return call(
    { method: "POST", url: connectionUrl(endpoint, connectionId), headers: {}, body: data },
    { creds, service: "execute-api", region: regionFor(endpoint, creds), label: "apigateway PostToConnection" },
  );
}

/** Closes one connection. Returns `null`, or throws `GoneException` (410) if already gone. */
export async function deleteConnection({ endpoint, connectionId }, creds) {
  return call(
    { method: "DELETE", url: connectionUrl(endpoint, connectionId), headers: {} },
    { creds, service: "execute-api", region: regionFor(endpoint, creds), label: "apigateway DeleteConnection" },
  );
}

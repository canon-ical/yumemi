// yumemi yumemi/server/aws ── API Gateway(WebSocket)の `@connections`(`PostToConnection`・`DeleteConnection`、service `execute-api`、0.16)。
import { call, regionOf } from "./call.mjs";

// endpoint は `https://<api-id>.execute-api.<region>.amazonaws.com/<stage>`(末尾の `/` はあってもよい)
const connectionUrl = (endpoint, connectionId) => `${endpoint.replace(/\/+$/, "")}/@connections/${encodeURIComponent(connectionId)}`;
const regionFor = (endpoint, creds) => regionOf(new URL(endpoint).host, "execute-api") ?? creds.region;

/**
 * 接続 1 つへ `data`(字か Uint8Array)を送る。返りは本文が空なので `null`。`data` がそれ以外なら `code: "invalid_body"`。
 * 接続が無ければ `code: "GoneException"`・`status: 410`(呼ぶ側が表の行を消す)。410 は header・本文に依らず `GoneException`(`call.mjs`)。
 */
export async function postToConnection({ endpoint, connectionId, data }, creds) {
  return call(
    { method: "POST", url: connectionUrl(endpoint, connectionId), headers: {}, body: data },
    { creds, service: "execute-api", region: regionFor(endpoint, creds), label: "apigateway PostToConnection" },
  );
}

/** 接続 1 つを閉じる。返りは `null`、接続が無ければ `GoneException`(410)。 */
export async function deleteConnection({ endpoint, connectionId }, creds) {
  return call(
    { method: "DELETE", url: connectionUrl(endpoint, connectionId), headers: {} },
    { creds, service: "execute-api", region: regionFor(endpoint, creds), label: "apigateway DeleteConnection" },
  );
}

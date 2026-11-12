// F1 の計測:Hex に届かない、記録だけする HTTP proxy。CONNECT を受けたら 1 行書いて 403 で閉じる(先へ繋がない)。
// 使い方:node proxy.mjs <port> <log>。誰の問いかは proxy の userinfo(shim が起動ごとの id を入れる)で分かる。
import fs from "node:fs";
import http from "node:http";

const [port, log] = process.argv.slice(2);
const server = http.createServer((request, response) => {
  record(request, request.url);
  response.writeHead(403).end();
});
function record(request, target) {
  const auth = request.headers["proxy-authorization"] ?? "";
  const id = auth.startsWith("Basic ") ? Buffer.from(auth.slice(6), "base64").toString().split(":")[0] : "-";
  fs.appendFileSync(log, `${new Date().toISOString()}\t${id}\t${request.method}\t${target}\n`);
}
server.on("connect", (request, socket) => {
  record(request, request.url);
  socket.end("HTTP/1.1 403 Forbidden\r\nContent-Length: 0\r\n\r\n");
});
server.listen(Number(port), "127.0.0.1");

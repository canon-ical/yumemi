// yumemi yumemi/server ── MCP の口の語彙(0.15.0、y-mcp-a)。JSON-RPC の写しと、HTTP の応答を tool の結果へ写す口だけを持つ。
// 検査は持たない ── 媒体の段(5・6)と tool の引き当ては `http.mjs` の `mcpEndpoint`、意味の段(7〜10)は HTTP と同じ関数。
//
// 形は Streamable HTTP の最小:状態を持たず(`Mcp-Session-Id` を出さない)、POST 1 つに JSON-RPC 1 つ、応答は JSON(SSE を
// 張らない)、GET は 405。受けるのは `initialize`・`notifications/initialized`・`ping`・`tools/list`・`tools/call` の 5 つ。
// 失敗の写しは 20 の 987 行の表のまま:HTTP の 4xx・5xx は `isError: true` と、`structuredContent` に HTTP の応答の
// body と同じ object(`{code, field?, …}`)。tool 名が候補に無いのも HTTP の 404 に揃えて `isError` の `not_found`。

/// 入口の prefix に足す口の path。`/metadata` は保護されたリソースのメタデータ(RFC 9728)
export const path='/_yumemi/mcp';
/// 受ける版(新しい順)。client が知らない版を言えば先頭を返す
export const protocolVersions=['2025-06-18','2025-03-26','2024-11-05'];
/// access token の形。`yma_` と 32 bytes の base64url(43 字)。refresh は `ymr_`
export const accessPattern=/^Bearer (yma_[A-Za-z0-9_-]{43})$/;
/// 認可サーバー(IdP)の URL を持つ env の名。値は y-mcp-b が埋める
export const authorizationServerEnv='MCP_AUTHORIZATION_SERVER';
/// 冪等の鍵の引数の名。生成器が書きの tool の inputSchema に足し、口が Args の decode の前に抜く
export const idempotencyArgument='_idempotency_key';

const base=(s,status,headers={})=>new Headers({'cache-control':'no-store','x-control-path':s.trace.join(','),...headers});

export function json(s,body,status=200,headers={}) {
 return new Response(JSON.stringify(body),{status,headers:base(s,status,{'content-type':'application/json; charset=utf-8',...headers})});
}
export const result=(s,id,value)=>json(s,{jsonrpc:'2.0',id,result:value});
export const error=(s,id,code,message,status=200)=>json(s,{jsonrpc:'2.0',id:id??null,error:{code,message}},status);
export const accepted=s=>new Response(null,{status:202,headers:base(s,202)});
export const notAllowed=(s,allow)=>new Response(null,{status:405,headers:base(s,405,{allow})});

/// 「誰でもない」は 401 と、OAuth を始める合図(`resource_metadata` は口の `/metadata`)
export function challenge(s) {
 const metadata='https://'+s.url.host+s.entry.prefix+path+'/metadata';
 return json(s,{code:'unauthorized'},401,{'www-authenticate':`Bearer resource_metadata="${metadata}"`});
}

/// 保護されたリソースのメタデータ(RFC 9728)。認可サーバーは `server`(入口が `t.vars` の `MCP_AUTHORIZATION_SERVER` を渡す、
/// 0.16.0 B15b。無ければ空 ── y-mcp-b が埋める)
export function metadata(s,server) {
 return json(s,{
  resource:'https://'+s.url.host+s.entry.prefix+path,
  authorization_servers:typeof server==='string'&&server?[server]:[],
  bearer_methods_supported:['header'],
 });
}

export function initialize(s,id,params,version) {
 const asked=params?.protocolVersion;
 return result(s,id,{
  protocolVersion:protocolVersions.includes(asked)?asked:protocolVersions[0],
  capabilities:{tools:{listChanged:false}},
  serverInfo:{name:'yumemi:'+s.entry.name,version},
 });
}

/// HTTP の応答(`execute` か検査の段の失敗)を tool の結果へ。body は HTTP と同じ値で、object でなければ `{value}` に包む
export async function toolResult(response) {
 const text=response.status===204?'':await response.text();
 let body=null;
 try { body=text?JSON.parse(text):null; } catch { body=text; }
 const structured=body&&typeof body==='object'&&!Array.isArray(body)?body:{value:body};
 // `_meta` の `yumemi/status` は HTTP の status(200 と 202 の受理を分ける)
 return {content:[{type:'text',text:JSON.stringify(body)}],structuredContent:structured,isError:response.status>=400,_meta:{'yumemi/status':response.status}};
}

/// HTTP の 404 と同じ body の tool の結果(tool 名が候補に無い)
export const missing=()=>({content:[{type:'text',text:JSON.stringify({code:'not_found'})}],structuredContent:{code:'not_found'},isError:true,_meta:{'yumemi/status':404}});

/// base64(標準・URL の両方の綴り)を bytes に。読めなければ null
export function bytesOf(raw) {
 if(typeof raw!=='string'||!/^[A-Za-z0-9+/_-]*={0,2}$/.test(raw)) return null;
 try { return Uint8Array.from(atob(raw.replaceAll('-','+').replaceAll('_','/')),x=>x.charCodeAt(0)); } catch { return null; }
}

/// framework の tool 2 本(付属の入口の操作の写し)。`upload_file` は `POST <prefix>/blobs`、`current_subject` は session の読み
export const frameworkTools={
 upload_file:{
  name:'upload_file',
  description:'Upload a file (an image) and get the blob key to pass to another tool. The content is base64.',
  inputSchema:{type:'object',properties:{content:{type:'string',description:'the file, base64'},content_type:{type:'string',description:'the media type, e.g. image/png'}},required:['content','content_type'],additionalProperties:false},
  annotations:{readOnlyHint:false,destructiveHint:false,idempotentHint:false,openWorldHint:false},
 },
 current_subject:{
  name:'current_subject',
  description:'Who this connection acts as: the party and the subject the grant was made for.',
  inputSchema:{type:'object',properties:{},additionalProperties:false},
  annotations:{readOnlyHint:true,destructiveHint:false,idempotentHint:true,openWorldHint:false},
 },
};

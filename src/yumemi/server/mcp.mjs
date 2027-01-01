// yumemi yumemi/server — MCP endpoint protocol helpers. Provides JSON-RPC framing and HTTP-to-tool
// response mapping only; transport checks and tool dispatch live in `http.mjs`'s `mcpEndpoint`.
//
// Uses minimal stateless Streamable HTTP (no `Mcp-Session-Id`, one JSON-RPC request per POST, JSON
// responses without SSE, 405 on GET). Supports `initialize`, `notifications/initialized`, `ping`,
// `tools/list`, and `tools/call`. HTTP 4xx/5xx responses map to `isError: true` with the HTTP body
// placed in `structuredContent` (`{code, field?, …}`). Unknown tool names return `isError` with `not_found`.

/// Endpoint path appended to the entry prefix. `/metadata` serves OAuth Protected Resource Metadata (RFC 9728).
export const path='/_yumemi/mcp';
/// Supported protocol versions, newest first. Falls back to the first entry when the client requests an unknown version.
export const protocolVersions=['2025-06-18','2025-03-26','2024-11-05'];
/// Access token format: `yma_` followed by 32 base64url-encoded bytes (43 chars). Refresh tokens use `ymr_`.
export const accessPattern=/^Bearer (yma_[A-Za-z0-9_-]{43})$/;
/// Env var holding the OAuth authorization server (IdP) URL.
export const authorizationServerEnv='MCP_AUTHORIZATION_SERVER';
/// Idempotency key argument name added by the generator to write tools and stripped before Args decoding.
export const idempotencyArgument='_idempotency_key';

const base=(s,status,headers={})=>new Headers({'cache-control':'no-store','x-control-path':s.trace.join(','),...headers});

export function json(s,body,status=200,headers={}) {
 return new Response(JSON.stringify(body),{status,headers:base(s,status,{'content-type':'application/json; charset=utf-8',...headers})});
}
export const result=(s,id,value)=>json(s,{jsonrpc:'2.0',id,result:value});
export const error=(s,id,code,message,status=200)=>json(s,{jsonrpc:'2.0',id:id??null,error:{code,message}},status);
export const accepted=s=>new Response(null,{status:202,headers:base(s,202)});
export const notAllowed=(s,allow)=>new Response(null,{status:405,headers:base(s,405,{allow})});

/// Unauthenticated requests return 401 with an OAuth challenge pointing to `/metadata`.
export function challenge(s) {
 const metadata='https://'+s.url.host+s.entry.prefix+path+'/metadata';
 return json(s,{code:'unauthorized'},401,{'www-authenticate':`Bearer resource_metadata="${metadata}"`});
}

/// Protected Resource Metadata (RFC 9728). `server` comes from `t.vars('MCP_AUTHORIZATION_SERVER')` (empty array if unset).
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

/// Converts an HTTP response into an MCP tool result, wrapping non-object bodies in `{value}`.
export async function toolResult(response) {
 const text=response.status===204?'':await response.text();
 let body=null;
 try { body=text?JSON.parse(text):null; } catch { body=text; }
 const structured=body&&typeof body==='object'&&!Array.isArray(body)?body:{value:body};
 // `_meta['yumemi/status']` preserves the HTTP status (distinguishing 200 vs 202 acceptance)
 return {content:[{type:'text',text:JSON.stringify(body)}],structuredContent:structured,isError:response.status>=400,_meta:{'yumemi/status':response.status}};
}

/// Tool result matching an HTTP 404 for unknown tool names.
export const missing=()=>({content:[{type:'text',text:JSON.stringify({code:'not_found'})}],structuredContent:{code:'not_found'},isError:true,_meta:{'yumemi/status':404}});

/// Decodes standard or URL-safe base64 to bytes, returning null on invalid input.
export function bytesOf(raw) {
 if(typeof raw!=='string'||!/^[A-Za-z0-9+/_-]*={0,2}$/.test(raw)) return null;
 try { return Uint8Array.from(atob(raw.replaceAll('-','+').replaceAll('_','/')),x=>x.charCodeAt(0)); } catch { return null; }
}

/// Built-in framework tools: `upload_file` (`POST <prefix>/blobs`) and `current_subject` (reads current session).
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

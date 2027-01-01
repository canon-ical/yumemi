// yumemi yumemi/server — Neon HTTP database transport. Generated app shells call `database(env, observe)`.
// `date` (oid 1082) values are returned as strings. Non-DB errors carry `connector = 'neon'` and `status = 503`.
// Read-only statements (`read_retry.readOnly`) time out after `DATABASE_READ_TIMEOUT_MS` (default 10000 ms)
// and retry once on non-DB errors. Non-DB errors are logged one line per attempt (including writes).
// Writes and transactions are neither retried nor given a timeout.
// If `env.DLEAM_SQL_ENDPOINT` is set, `neonConfig.fetchEndpoint` is pointed at it; otherwise it is left
// untouched (the driver derives the endpoint from the connection string). `neonConfig` is per-isolate
// and `env` is per-Worker. Custom shells calling `neon()` directly should call `useSqlEndpoint(env)` first.
import { neon, neonConfig, types as pgTypes } from '@neondatabase/serverless';
import { defaultReadTimeoutMs, failureLine, readOnly, readWithRetry, transient } from './read_retry.mjs';
const transport=error=>{if(!/^[0-9A-Z]{5}$/.test(error.code??''))Object.assign(error,{connector:'neon',status:503});throw error;};
// Also log one line for non-DB errors on writes (which are not retried)
const logged=(key,start,error,kind)=>{if(transient(error))console.error(failureLine(key,1,performance.now()-start,error,kind));return error;};
const types={getTypeParser(oid,format){if(Number(oid)===1082)return value=>value;return pgTypes.getTypeParser(oid,format);}};
export function useSqlEndpoint(env) {
 if(env?.DLEAM_SQL_ENDPOINT) neonConfig.fetchEndpoint=String(env.DLEAM_SQL_ENDPOINT);
}
export function database(env,observe=()=>{}) {
 if(!env.DATABASE_URL) throw new Error('DATABASE_URL is missing');
 useSqlEndpoint(env);
 const sql=neon(env.DATABASE_URL);
 const timeoutMs=Number(env.DATABASE_READ_TIMEOUT_MS)>0?Number(env.DATABASE_READ_TIMEOUT_MS):defaultReadTimeoutMs;
 const once=(text,params)=>sql.query(text,params,{types});
 const read=(text,params,key)=>readWithRetry(signal=>sql.query(text,params,{types,fetchOptions:{signal}}),{key,timeoutMs});
 return {
  async query(text,params,key) { const start=performance.now();const reading=readOnly(text);try{return await (reading?read(text,params,key):once(text,params));}catch(error){transport(reading?error:logged(key,start,error,'write'));}finally{observe({kind:'read',key,statements:1,ms:performance.now()-start});} },
  async transaction(operations) {
   if(!operations.length) return [];
   const start=performance.now();
   try {return await sql.transaction(operations.map(x=>sql.query(x.sql,x.params,{types})));}catch(error){transport(logged(operations.map(x=>x.key).filter(Boolean).join(',')||null,start,error,'transaction'));}
   finally {observe({kind:'transaction',statements:operations.length,ms:performance.now()-start});}
  }
 };
}

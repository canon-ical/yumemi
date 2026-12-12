//// GENERATED from entry.entries / server.gleam / framework Lambda adapter [sha256:b83eee1d76a6] — do not edit
import { lambda, lambdaApp } from '../../yumemi/yumemi/server/target/lambda.mjs';
import { health } from '../../yumemi/yumemi/server/health.mjs';
import { build } from './build.mjs';
import { purgeIdempotency, takeLease, sweepLeases, sweepCounters } from '../../yumemi/yumemi/server/cron.mjs';
import { database } from '../../yumemi/yumemi/server/driver.mjs';
import { dispatch } from './entry/http.mjs';
import { issueSession,resolveSession,revokeParty,run } from './runtime.mjs';
import { takeCount } from '../../yumemi/yumemi/server/counter.mjs';
import { listArticle } from './cron_runtime.mjs';
import { sweep,consume } from './queue_runtime.mjs';
import { systemHttp, httpSystems, appMethods } from '../../yumemi/yumemi/server/system.mjs';
const observe=event=>console.log(JSON.stringify({component:'database',...event}));
const system=systemHttp({prefixes:['/api','/api/admin'],systems:httpSystems({app:appMethods({database,observe,issueSession,revokeParty,resolveSession,run}),methods:null,names:[]}),database,observe,run});
const crons=[{workers:'0 16 * * *',scheduler:'cron(0 16 * * ? *)'},{workers:'*/15 * * * MON-FRI',scheduler:'cron(*/15 * ? * MON-FRI *)'}];
const secrets=['MEDIA_ACCESS_KEY_ID', 'MEDIA_SECRET_ACCESS_KEY', 'SECRET_HMAC', 'IDEMPOTENCY_HASH_KEY', 'IDEMPOTENCY_HASH_KEY_PREVIOUS', 'YUMEMI_LIVE_KEY', 'YUMEMI_LIVE_KEY_PREVIOUS', 'YUMEMI_ORIGIN_SECRET', 'YUMEMI_APP_SYSTEM_KEY', 'YUMEMI_APP_SYSTEM_KEY_PREVIOUS'];
const app=lambdaApp({dispatch,database,observe,sweep,consume,system,health:health({build,target:'lambda',prefixes:['/api','/api/admin']}),
 async scheduled(cron,db,t,at) {
  if(!await takeLease({db,run,cron,at})) return [];
  const work=[purgeIdempotency({db,env:t,run,at}),sweepLeases({db,run,at}),sweepCounters({db,run,at})];
  if(cron==='0 16 * * *') work.push(listArticle(db,t,at,undefined,cron));
  else  if(cron==='*/15 * * * MON-FRI') work.push(listArticle(db,t,at,undefined,cron));
  else work.push(sweep(db,t));
  return work;
 },
});
const count=(env,name,key,window)=>takeCount({db:database(env,observe),run,name,key,window});
const sockets=env=>({db:database(env,observe),run});
export const handler=lambda(app,{build,crons,secrets,count,sockets});

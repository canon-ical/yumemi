//// GENERATED from entry.entries / server.gleam / framework Lambda adapter [sha256:c10fcd05edb3] — do not edit
import { lambda, lambdaApp } from '../../yumemi/yumemi/server/target/lambda.mjs';
import { health } from '../../yumemi/yumemi/server/health.mjs';
import { build } from './build.mjs';
import { purgeIdempotency, takeLease, sweepLeases, sweepCounters } from '../../yumemi/yumemi/server/cron.mjs';
import { database } from '../../yumemi/yumemi/server/driver.mjs';
import { dispatch } from './entry/http.mjs';
import { issueSession,resolveSession,revokeParty,run } from './runtime.mjs';
import { takeCount } from '../../yumemi/yumemi/server/counter.mjs';
import { wakeDue } from './cron_runtime.mjs';
import { sweep,consume } from './queue_runtime.mjs';
import { systemHttp, httpSystems, appMethods } from '../../yumemi/yumemi/server/system.mjs';
import { front } from '../../yumemi/yumemi/server/before.mjs';
import { refuseBlocked as before0 } from '../front.mjs';
import * as face_public from '../../../../../public/build/dev/javascript/public/gen/shell.mjs';
const observe=event=>console.log(JSON.stringify({component:'database',...event}));
const system=systemHttp({prefixes:['/api'],systems:httpSystems({app:appMethods({database,observe,issueSession,revokeParty,resolveSession,run}),methods:null,names:[]}),database,observe,run});
const crons=[{workers:'* * * * *',scheduler:'cron(* * * * ? *)'}];
const secrets=['MEDIA_ACCESS_KEY_ID', 'MEDIA_SECRET_ACCESS_KEY', 'SECRET_HMAC', 'IDEMPOTENCY_HASH_KEY', 'IDEMPOTENCY_HASH_KEY_PREVIOUS', 'YUMEMI_LIVE_KEY', 'YUMEMI_LIVE_KEY_PREVIOUS', 'YUMEMI_ORIGIN_SECRET', 'YUMEMI_APP_SYSTEM_KEY', 'YUMEMI_APP_SYSTEM_KEY_PREVIOUS'];
const app=lambdaApp({dispatch,database,observe,sweep,consume,system,before:front([['refuse_blocked',before0]]),health:health({build,target:'lambda',prefixes:['/api']}),
 async scheduled(cron,db,t,at) {
  if(!await takeLease({db,run,cron,at})) return [];
  const work=[purgeIdempotency({db,env:t,run,at}),sweepLeases({db,run,at}),sweepCounters({db,run,at})];
  if(cron==='* * * * *') work.push(wakeDue(db,t,at,undefined,undefined,cron));
  else work.push(sweep(db,t));
  return work;
 },
});
const count=(env,name,key,window)=>takeCount({db:database(env,observe),run,name,key,window});
const sockets=env=>({db:database(env,observe),run});
const faces={routes:[{host:'PUBLIC_HOST',prefix:'/api',face:'public'},{host:'OPS_HOST',prefix:'/api',face:null}],media:'/media',modules:{'public':face_public}};
const statics={'public':[['/_yumemi/style.css','text/css; charset=utf-8','7ba9dcd5f209'],['/fixture.css','text/css; charset=utf-8','6cc780eb0d64']]};
export const handler=lambda(app,{build,crons,secrets,count,sockets,faces,statics});

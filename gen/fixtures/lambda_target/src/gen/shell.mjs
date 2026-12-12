//// GENERATED from entry.entries / server.gleam / framework Cloudflare adapter [sha256:9dbc32404a61] — do not edit
import { handlers, appSystem, durableObject, workersTarget } from '../../yumemi/yumemi/server/worker.mjs';
import { health } from '../../yumemi/yumemi/server/health.mjs';
import { build } from './build.mjs';
import { purgeIdempotency, takeLease, sweepLeases, sweepCounters } from '../../yumemi/yumemi/server/cron.mjs';
import { scheduledAt } from '../../yumemi/yumemi/server/seed.mjs';
import { database } from '../../yumemi/yumemi/server/driver.mjs';
import { dispatch } from './entry/http.mjs';
import { issueSession,resolveSession,revokeParty,run } from './runtime.mjs';
import { listArticle } from './cron_runtime.mjs';
import { sweep,consume } from './queue_runtime.mjs';
import { systemHttp, httpSystems, appMethods } from '../../yumemi/yumemi/server/system.mjs';
const observe=event=>console.log(JSON.stringify({component:'database',...event}));
const system=systemHttp({prefixes:['/api','/api/admin'],systems:httpSystems({app:appMethods({database,observe,issueSession,revokeParty,resolveSession,run}),methods:null,names:[]}),database,observe,run});
const worker=handlers({dispatch,database,observe,sweep,consume,health:health({build,target:'workers',prefixes:['/api','/api/admin']}),system});
export default {
 fetch: worker.fetch,
 queue: worker.queue,
 async scheduled(controller,env,execution) {
  const db=database(env,observe);
  const t=workersTarget(env,execution);
  const at=scheduledAt(controller.scheduledTime);
  if(!await takeLease({db,run,cron:controller.cron,at})) return;
  execution.waitUntil(purgeIdempotency({db,env,run,at}));
  execution.waitUntil(sweepLeases({db,run,at}));
  execution.waitUntil(sweepCounters({db,run,at}));
  if(controller.cron==='0 16 * * *') execution.waitUntil(Promise.all([listArticle(db,t,at,undefined,controller.cron)]));
  else  if(controller.cron==='*/15 * * * MON-FRI') execution.waitUntil(Promise.all([listArticle(db,t,at,undefined,controller.cron)]));
  else execution.waitUntil(sweep(db,env));
 }
};
export const AppSystem=appSystem({database,observe,issueSession,revokeParty,resolveSession,run});
export { YumemiLive } from '../../yumemi/yumemi/server/worker.mjs';

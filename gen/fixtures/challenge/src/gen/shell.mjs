//// GENERATED from entry.entries / server.gleam / framework Cloudflare adapter [sha256:7e538c4a30ae] — do not edit
import { handlers, appSystem, durableObject } from '../../yumemi/yumemi/server/worker.mjs';
import { health } from '../../yumemi/yumemi/server/health.mjs';
import { build } from './build.mjs';
import { purgeIdempotency, takeLease, sweepLeases, sweepCounters } from '../../yumemi/yumemi/server/cron.mjs';
import { scheduledAt } from '../../yumemi/yumemi/server/seed.mjs';
import { database } from '../../yumemi/yumemi/server/driver.mjs';
import { dispatch } from './entry/http.mjs';
import { issueSession,resolveSession,revokeParty,run } from './runtime.mjs';
import { sweep,consume } from './queue_runtime.mjs';
import { systemHttp, httpSystems, appMethods } from '../../yumemi/yumemi/server/system.mjs';
const observe=event=>console.log(JSON.stringify({component:'database',...event}));
const system=systemHttp({prefixes:['/api'],systems:httpSystems({app:appMethods({database,observe,issueSession,revokeParty,resolveSession,run}),methods:null,names:[]}),database,observe,run});
const worker=handlers({dispatch,database,observe,sweep,consume,health:health({build,target:'workers',prefixes:['/api']}),system});
export default {
 fetch: worker.fetch,
 queue: worker.queue,
 async scheduled(controller,env,execution) {
  const db=database(env,observe);
  const at=scheduledAt(controller.scheduledTime);
  if(!await takeLease({db,run,cron:controller.cron,at})) return;
  execution.waitUntil(purgeIdempotency({db,env,run,at}));
  execution.waitUntil(sweepLeases({db,run,at}));
  execution.waitUntil(sweepCounters({db,run,at}));
  execution.waitUntil(sweep(db,env));
 }
};
export const AppSystem=appSystem({database,observe,issueSession,revokeParty,resolveSession,run});
export { YumemiLive } from '../../yumemi/yumemi/server/worker.mjs';

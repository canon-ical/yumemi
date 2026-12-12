//// GENERATED from server.cron / framework cron [sha256:9dbc32404a61] — do not edit
import * as cron from '../../yumemi/yumemi/server/cron.mjs';
import { byName } from './registry.mjs';
import * as c from './codec.mjs';
import { run, invoke } from './runtime.mjs';
import { sweep } from './queue_runtime.mjs';
import { listArgs } from '../hooks.mjs';
export async function listArticle(db,env,at=new Date().toISOString(),invokeImpl=invoke,schedule=null) {
 const record=byName.article_list;
 const {args,report}=listArgs(at,record.module,c);
 await cron.hooked({record,args,db,env,at,invoke:invokeImpl,schedule,job:'listArticle'});
 return report;
}

//// GENERATED from server.cron / framework cron [sha256:c10fcd05edb3] — do not edit
import * as cron from '../../yumemi/yumemi/server/cron.mjs';
import { byName } from './registry.mjs';
import * as c from './codec.mjs';
import { run, invoke } from './runtime.mjs';
import { sweep } from './queue_runtime.mjs';
export async function wakeDue(db,env,at=new Date().toISOString(),invokeImpl=invoke,sweepImpl=sweep,schedule=null) {
 return cron.eachDue({record:byName.note_wake,query:'note_wake/due',idKey:'note_id',db,env,at,run,invoke:invokeImpl,sweep:sweepImpl,codec:c,schedule,job:'wakeDue'});
}

//// GENERATED from entry.entries / service declarations / framework dispatch [sha256:947a509f0f1c] — do not edit
import { Ok, Error } from '../gleam.mjs';
import { registry, live } from './registry.mjs';
import { attached } from './attached.mjs';
import * as c from './codec.mjs';
import * as runtime from './runtime.mjs';
import { http } from '../../yumemi/yumemi/server/http.mjs';
const hosts={api:'API_HOST'};
const args={
 note_create:[['title',['scalar','note_title']],['body',['scalar','note_body']]],
 note_delete:[['id',['scalar','note_id']]],
 note_edit:[['id',['scalar','note_id']],['title',['scalar','note_title']],['body',['scalar','note_body']]],
 note_list:[['limit',['integer']],['cursor',['option',['cursor']]]],
 note_read:[['id',['scalar','note_id']]],
};
const modules={};
const phaseGates={};
const accepted={note_delete:'note',note_edit:'note',note_read:'note'};
const ports={};
const hooks={};
const subjects=[];
const roles={};
const browserCookie={cookie:'_qb',binding:'QUOTA_BROWSER_KEY',maxAgeDays:400,declarations:[]};
const pageviews={};
const subjectFree=[];
const quotas=[{name:'search',services:['note_list','note_read'],party:3,browser:2,zone:'Asia/Tokyo'},{name:'post',services:['note_create'],party:1,browser:0,zone:'Asia/Tokyo'}];
const keyPattern='[0-9a-f]{64}';
export const {sessionCookie,cookies,signBrowser,verifyBrowser,host,route,origin,browser,admit,resolve,subject,decode,judge,execute,apiEncode,logicFailureStatus}=http({Ok,Error,registry,live,attached,c,runtime,hosts,args,modules,phaseGates,accepted,ports,hooks,subjects,roles,browserCookie,pageviews,subjectFree,apiKeyPattern:keyPattern,quotas});

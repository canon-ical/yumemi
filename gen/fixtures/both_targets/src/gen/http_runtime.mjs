//// GENERATED from entry.entries / service declarations / framework dispatch [sha256:c10fcd05edb3] — do not edit
import { Ok, Error } from '../gleam.mjs';
import { registry, live } from './registry.mjs';
import { attached } from './attached.mjs';
import * as c from './codec.mjs';
import * as runtime from './runtime.mjs';
import { http } from '../../yumemi/yumemi/server/http.mjs';
const hosts={public:'PUBLIC_HOST',ops:'OPS_HOST'};
const args={
 note_create:[['title',['scalar','note_title']],['body',['scalar','note_body']]],
 note_media:[['id',['scalar','note_id']]],
 note_read:[['id',['scalar','note_id']]],
 note_wake:[['id',['scalar','note_id']]],
};
const modules={};
const phaseGates={};
const accepted={note_media:'note',note_read:'note',note_wake:'note'};
const ports={};
const hooks={};
const subjects=[];
const roles={};
const browserCookie=null;
const pageviews={};
const subjectFree=[];
const blobs={store:'MEDIA',recordParty:false,orphanHours:24,edge:{images:'IMAGES',cache:{env:'EDGE',seconds:60},variants:{w800:{width:800,height:null,fit:'scale-down'}}},access:[{kind:'note',service:'note_media',fields:['images'],id:'uuid'}]};
const keyPattern='[0-9a-f]{64}';
export const {sessionCookie,cookies,signBrowser,verifyBrowser,host,route,origin,browser,admit,resolve,subject,decode,judge,execute,apiEncode,logicFailureStatus}=http({Ok,Error,registry,live,attached,c,runtime,hosts,args,modules,phaseGates,accepted,ports,hooks,subjects,roles,browserCookie,pageviews,subjectFree,apiKeyPattern:keyPattern,blobs});

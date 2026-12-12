//// GENERATED from entry.entries / service declarations / framework dispatch [sha256:b83eee1d76a6] — do not edit
import { Ok, Error } from '../gleam.mjs';
import { registry, live } from './registry.mjs';
import { attached } from './attached.mjs';
import * as c from './codec.mjs';
import * as runtime from './runtime.mjs';
import { http } from '../../yumemi/yumemi/server/http.mjs';
import { attachedFixtureBrowser as h_attachedFixtureBrowser } from '../hooks.mjs';
import { attachedFixtureSync as h_attachedFixtureSync } from '../hooks.mjs';
import { attachedBlobCopy as h_attachedBlobCopy } from '../hooks.mjs';
const hosts={public:'PUBLIC_HOST',admin:'ADMIN_HOST'};
const args={
 article_blob_save:[['slug',['scalar','slug']],['blob',['blob']],['existing',['option',['blob']]]],
 article_create:[['slug',['scalar','slug']],['title',['scalar','title']],['body',['scalar','body']],['category',['key']],['tags',['list',['key']]]],
 article_list:[['limit',['integer']],['cursor',['option',['cursor']]]],
 article_media:[['slug',['scalar','slug']]],
 article_publish:[['slug',['scalar','slug']]],
 article_read:[['slug',['scalar','slug']]],
 article_retract:[['slug',['scalar','slug']]],
 article_title:[['slug',['scalar','slug']]],
 widget_list:[['widget',['option',['text']]],['slug',['option',['text']]]],
};
const modules={};
const phaseGates={};
const accepted={article_create:'article',article_media:'article',article_publish:'article',article_read:'article',article_retract:'article',article_title:'article'};
const ports={fixture_browser:h_attachedFixtureBrowser,fixture_sync:h_attachedFixtureSync,blob_copy:h_attachedBlobCopy};
const hooks={};
const subjects=[];
const roles={fixture_session:['read_session']};
const browserCookie=null;
const pageviews={};
const subjectFree=[];
const blobs={store:'MEDIA',recordParty:true,orphanHours:24,detach:true,access:[{kind:'article',service:'article_media',fields:['images']}]};
const keyPattern='[0-9a-f]{64}';
export const {sessionCookie,cookies,signBrowser,verifyBrowser,host,route,origin,browser,admit,resolve,subject,decode,judge,execute,apiEncode,logicFailureStatus}=http({Ok,Error,registry,live,attached,c,runtime,hosts,args,modules,phaseGates,accepted,ports,hooks,subjects,roles,browserCookie,pageviews,subjectFree,apiKeyPattern:keyPattern,blobs});

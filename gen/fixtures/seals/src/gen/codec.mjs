//// GENERATED from entity / types declarations [sha256:e13f090ef0a2] — do not edit
// Decoders the declarations do not give (and no hook): article(tags is Multi), staff(cannot read the module of yumemi/idp.Name)
import { Some, None } from '../../gleam_stdlib/gleam/option.mjs';
import { toList, List } from '../gleam.mjs';
import * as party from '../../yumemi/yumemi/party.mjs';
import * as time from '../../yumemi/yumemi/time.mjs';
import * as blob from '../../yumemi/yumemi/blob.mjs';
import * as color from '../../yumemi/yumemi/front/color.mjs';
import * as er from '../../yumemi/yumemi/er.mjs';
import * as page from '../../yumemi/yumemi/page.mjs';
import * as secret from '../../yumemi/yumemi/secret_ffi.mjs';
import { codec } from '../../yumemi/yumemi/server/codec.mjs';
import { sealedOwner } from '../../yumemi/yumemi/server/seal.mjs';
import * as article from '../entity/article.mjs';
import * as category from '../entity/category.mjs';
import * as chat from '../entity/chat.mjs';
import * as message from '../entity/message.mjs';
import * as staff from '../entity/staff.mjs';
import * as module_tag from '../entity/tag.mjs';
import * as widget from '../widget.mjs';
import * as t_slug from './types/slug.mjs';
import * as t_title from './types/title.mjs';
import * as t_body from './types/body.mjs';
import * as t_category_name from './types/category_name.mjs';
import * as t_tag_name from './types/tag_name.mjs';
import * as t_chat_id from './types/chat_id.mjs';
import * as t_message_id from './types/message_id.mjs';
export { Some, None, toList, article, category, chat, message, staff, module_tag, widget, party, time, page, er, blob };
export const scalar = {slug:t_slug,title:t_title,body:t_body,category_name:t_category_name,tag_name:t_tag_name,chat_id:t_chat_id,message_id:t_message_id};
const integerKeys=new Set([]);
const base=codec({scalar,integerKeys,Some,None,List,time});
export const {checked,parse,option,unwrap,text,tag,encode,phase,timeText,dateText}=base;
const {cDate,cDatetime,cTime,list}=base;
export function decodeCategory(r) {
 return new category.Category(
  parse('category_name',String(r.name)),
 );
}
export function decodeChat(r) {
 return new chat.Chat(
  parse('chat_id',String(r.id)),
  parse('title',String(r.title)),
 );
}
export function decodeMessage(r) {
 return new message.Message(
  parse('message_id',String(r.id)),
  er.held_from_row({key:r.chat_id}),
  sealedOwner(r.body,'chat','message',r.chat_id,r.id),
 );
}
export function decodeTag(r) {
 return new module_tag.Tag(
  parse('tag_name',String(r.name)),
 );
}

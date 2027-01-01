// yumemi yumemi/server ── 行と値の間の写しの共通の口(WGy、0.11.1)。app の生成物 `gen/codec.mjs` が
// scalar の表(値型の module)と整数の値型の名を渡して作り、Entity ごとの decoder は生成物が書く。
//
// 型の名(0.16.0、yumemi-016-r0):`tag` は値の class を名の表で引き、`System` -> `system` の snake にする。
// `constructor.name` は束ね方(esbuild の `--minify`)で変わるので読まない。表は module の namespace の export の
// 名(束ねても変わらない)から作る ── framework の module は下の `framework`、app の module は生成物
// `gen/registry.mjs` が `gen/names.mjs` の `modules` を `named(...)` で足す。表に無い class は名の分かる字で投げる(黙って別の名にしない)。
import * as prelude from '../../gleam.mjs';
import * as gleam_option from '../../../gleam_stdlib/gleam/option.mjs';
import * as blob from '../blob.mjs';
import * as connector from '../connector.mjs';
import * as effect from '../effect.mjs';
import * as entry from '../entry.mjs';
import * as er from '../er.mjs';
import * as color from '../front/color.mjs';
import * as io from '../io.mjs';
import * as page from '../page.mjs';
import * as party from '../party.mjs';
import * as query from '../query.mjs';
import * as requirement from '../require.mjs';
import * as secret from '../secret.mjs';
import * as server from '../server.mjs';
import * as spec from '../spec.mjs';
import * as step from '../step.mjs';
import * as time_values from '../time.mjs';
import * as vector from '../vector.mjs';
import * as verb from '../verb.mjs';
import * as verbs from '../verbs.mjs';

const framework=[prelude,gleam_option,blob,connector,effect,entry,er,color,io,page,party,query,requirement,secret,server,spec,step,time_values,vector,verb,verbs];
const predicates=[];
// 速さのための控え。当たっても `is(value)` を必ず確かめるので、Gleam の内部表現が変わっても違う名は返さない
const remembered=new WeakMap();
const { List$Empty, List$NonEmpty, List$isEmpty, List$isNonEmpty, Result$isOk, Result$Ok$0 }=prelude;
const { Option$Some, Option$isSome, Option$Some$0, Option$None, Option$isNone }=gleam_option;
const isList=value=>List$isEmpty(value)||List$isNonEmpty(value);
const listOf=items=>items.reduceRight((rest,item)=>List$NonEmpty(item,rest),List$Empty());
// namespace は読み込みの循環の途中で欄が未だ無いことがあるので、足した時でなく最初に引く時に読む
const pending=[...framework];
const snake=name=>name.replace(/([a-z0-9])([A-Z])/g,'$1_$2').toLowerCase();

/** app の module の namespace を名の表に足す(生成物 `gen/registry.mjs` が `gen/names.mjs` の `modules` を渡して呼ぶ)。 */
export function named(...modules) { pending.push(...modules); }

/** 値の構成子の名(snake)。Gleam が型ごとに書き出す `<型>$is<構成子>` で見分け、名はその関数の名から取る。 */
export function typeName(value) {
 const shape=value!==null&&typeof value==='object'?Object.getPrototypeOf(value):null;
 const hit=shape&&remembered.get(shape);
 if(hit&&hit[0](value)) return hit[1];
 const find=()=>{const found=predicates.find(([is])=>is(value));if(found&&shape)remembered.set(shape,found);return found?.[1];};
 let name=find();
 while(name===undefined&&pending.length) {
  for(const [key,member] of Object.entries(pending[0])) {
   const found=/^[A-Z][A-Za-z0-9]*\$is([A-Z][A-Za-z0-9]*)$/.exec(key);
   if(found&&typeof member==='function') predicates.push([member,snake(found[1])]);
  }
  pending.shift();
  name=find();
 }
 if(name!==undefined) return name;
 const type=value==null?undefined:Object.getPrototypeOf(Object(value))?.constructor;
 // 欄の名は Gleam の値(prelude の CustomType の構成子)のときだけ書く。★ の素の object の key はデータのことがある
 // (0.16.0 B13 ── B15b のゲート 2 P1-4)
 const fields=value instanceof prelude.CustomType?Object.keys(value).join(','):value!=null&&typeof value==='object'?'not a Gleam value':'';
 throw Object.assign(new Error(`yumemi: the type of ${value===null?'null':typeof value==='object'?`a value of class '${type?.name??'?'}' (fields: ${fields||'none'})`:typeof value} is not in the codec's name table; regenerate the app (src/gen/names.mjs lists the app's modules) or pass a declared value`),{code:'unnamed_type'});
}

// Some・None・List は使わない。yumemi_gen 1.0.0 の生成物が渡すので受け口だけ残す
export function codec({ scalar, integerKeys, Some, None, List, time }) {
 function checked(result, field='value') {
  if (!Result$isOk(result)) throw Object.assign(new Error('invalid_argument'),{status:400,field});
  return Result$Ok$0(result);
 }
 function parse(key, raw) {
  if (integerKeys.has(key) ? !Number.isInteger(raw) : typeof raw!=='string') throw Object.assign(new Error('invalid_argument'),{status:400,field:key});
  return checked(scalar[key].parse(raw),key);
 }
 const option = (value, f=x=>x) => value==null ? Option$None() : Option$Some(f(value));
 const unwrap = value => Option$isNone(value) ? null : Option$isSome(value) ? unwrap(Option$Some$0(value)) : value;
 const text = value => value == null ? null : typeof value==='object' ? value.value ?? value.key ?? value : value;
 const tag = typeName;
 function encode(value) {
  if (value==null || typeof value!=='object') return value;
  if (Option$isNone(value)) return null;
  if (Option$isSome(value)) return encode(Option$Some$0(value));
  if (isList(value)) return [...value].map(encode);
  if (Array.isArray(value)) return value.map(encode);
  if ('value' in value && Object.keys(value).length===1) return encode(value.value);
  if ('key' in value && Object.keys(value).length===1) return encode(value.key);
  if (!Object.keys(value).length) return tag(value);
  return Object.fromEntries(Object.entries(value).map(([k,v])=>[k,encode(v)]));
 }
 function phase(module, raw) { const ctorName=String(raw).split('_').map(part=>part[0].toUpperCase()+part.slice(1)).join(''); const key=Object.keys(module).find(key=>key.endsWith('$'+ctorName)&&/^[A-Z][A-Za-z0-9]*\$[A-Z][A-Za-z0-9]*$/.test(key)); if(!key) throw new Error('invalid stored phase'); return module[key](); }
 const timeText = raw => raw instanceof Date ? raw.toISOString() : raw;
 const dateText = raw => raw instanceof Date ? [raw.getFullYear(),String(raw.getMonth()+1).padStart(2,'0'),String(raw.getDate()).padStart(2,'0')].join('-') : String(raw);
 const cDate = raw => checked(time.date(dateText(raw).slice(0,10)));
 const cDatetime = raw => checked(time.datetime(String(timeText(raw))));
 const cTime = raw => checked(time.time(String(raw)));
 const list = (raw, f) => listOf((typeof raw==='string'?JSON.parse(raw):(raw??[])).map(f));
 return { checked, parse, option, unwrap, text, tag, encode, phase, timeText, dateText, cDate, cDatetime, cTime, list };
}

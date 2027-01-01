// Shared row/value codec helpers for yumemi/server. Generated `gen/codec.mjs`
// supplies the scalar module map and integer scalar names, and writes per-entity decoders.
//
// `tag` resolves a value's constructor class through a module-export table and converts
// `System` to snake_case (`system`). It never reads `constructor.name` because bundlers
// (such as `esbuild --minify`) rename classes. Export names remain stable across bundling:
// framework modules are listed in `framework` below, and generated `gen/registry.mjs`
// registers app modules via `named(...)`. Unknown classes throw an error naming the value.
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
// Fast-path cache; hits still verify `is(value)` so Gleam representation changes never misidentify a value.
const remembered=new WeakMap();
const { List$Empty, List$NonEmpty, List$isEmpty, List$isNonEmpty, List$NonEmpty$first, List$NonEmpty$rest, Result$isOk, Result$Ok$0 }=prelude;
const { Option$Some, Option$isSome, Option$Some$0, Option$None, Option$isNone }=gleam_option;
const isList=value=>List$isEmpty(value)||List$isNonEmpty(value);

export function listOf(items) {
 let list=List$Empty();
 for(let i=items.length-1;i>=0;i--) list=List$NonEmpty(items[i],list);
 return list;
}

export function arrayOf(value) {
 if(Array.isArray(value)) return value;
 const out=[];
 for(let cur=value;List$isNonEmpty(cur);cur=List$NonEmpty$rest(cur)) out.push(List$NonEmpty$first(cur));
 return out;
}

const ctorCache=new WeakMap();
const upperCamel=/^[A-Z][A-Za-z0-9]*$/;

// Looks up the official constructor function `<Type>$<ctorName>` on a Gleam module namespace.
// Constructor names are unique across types within a Gleam module; only found functions are cached.
export function construct(module, ctorName) {
 if((module===null||(typeof module!=='object'&&typeof module!=='function'))||!upperCamel.test(ctorName)) return undefined;
 let table=ctorCache.get(module);
 const cached=table?.get(ctorName);
 if(cached) return cached;
 const same=module[ctorName+'$'+ctorName];
 if(typeof same==='function') {
  if(!table) { table=new Map(); ctorCache.set(module,table); }
  table.set(ctorName,same);
  return same;
 }
 const suffix='$'+ctorName;
 for(const key of Object.keys(module)) {
  if(!key.endsWith(suffix)) continue;
  const typePart=key.slice(0,-suffix.length);
  if(upperCamel.test(typePart)&&typeof module[key]==='function') {
   const fn=module[key];
   if(!table) { table=new Map(); ctorCache.set(module,table); }
   table.set(ctorName,fn);
   return fn;
  }
 }
 return undefined;
}

// Module namespaces may be incomplete during circular imports, so scan them lazily on first lookup.
const pending=[...framework];
const snake=name=>name.replace(/([a-z0-9])([A-Z])/g,'$1_$2').toLowerCase();

/** Registers app module namespaces into the constructor name table (called by generated `gen/registry.mjs` with `gen/names.mjs`). */
export function named(...modules) { pending.push(...modules); }

function entryOf(value) {
 const shape=value!==null&&typeof value==='object'?Object.getPrototypeOf(value):null;
 const hit=shape&&remembered.get(shape);
 if(hit&&hit[0](value)) return hit;
 const find=()=>{const found=predicates.find(([is])=>is(value));if(found&&shape)remembered.set(shape,found);return found;};
 let found=find();
 while(found===undefined&&pending.length) {
  const mod=pending[0];
  for(const [key,member] of Object.entries(mod)) {
   const match=/^([A-Z][A-Za-z0-9]*)\$is([A-Z][A-Za-z0-9]*)$/.exec(key);
   if(match&&typeof member==='function') {
    const get0=mod[`${match[1]}$${match[2]}$0`];
    predicates.push([member,snake(match[2]),typeof get0==='function'?get0:null]);
   }
  }
  pending.shift();
  found=find();
 }
 return found;
}

/** Returns a value's constructor name in snake_case, matched via Gleam's emitted `<Type>$is<Ctor>` predicate. */
export function typeName(value) {
 const found=entryOf(value);
 if(found!==undefined) return found[1];
 const type=value==null?undefined:Object.getPrototypeOf(Object(value))?.constructor;
 // Only include field names for Gleam CustomType values; plain objects may hold arbitrary user data.
 const fields=typeof prelude.CustomType==='function'&&value instanceof prelude.CustomType?Object.keys(value).join(','):value!=null&&typeof value==='object'?'not a Gleam value':'';
 throw Object.assign(new Error(`yumemi: the type of ${value===null?'null':typeof value==='object'?`a value of class '${type?.name??'?'}' (fields: ${fields||'none'})`:typeof value} is not in the codec's name table; regenerate the app (src/gen/names.mjs lists the app's modules) or pass a declared value`),{code:'unnamed_type'});
}

// Reads the first field of a constructor via its declaring module's official `<Type>$<Ctor>$0` accessor.
export function field0(value) {
 const found=entryOf(value);
 if(found?.[2]) return found[2](value);
 throw Object.assign(new Error('yumemi: value has no official $0 field accessor in the codec table'),{code:'unnamed_type'});
}

// `Some`, `None`, and `List` are unused here but kept in the signature for compatibility with generated code from yumemi_gen 1.0.0.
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
  if (isList(value)) return arrayOf(value).map(encode);
  if (Array.isArray(value)) return value.map(encode);
  if ('value' in value && Object.keys(value).length===1) return encode(value.value);
  if ('key' in value && Object.keys(value).length===1) return encode(value.key);
  if (!Object.keys(value).length) return tag(value);
  return Object.fromEntries(Object.entries(value).map(([k,v])=>[k,encode(v)]));
 }
 function phase(module, raw) {
  const ctorName=String(raw).split('_').filter(Boolean).map(part=>part[0].toUpperCase()+part.slice(1)).join('');
  const make=construct(module,ctorName);
  if(!make) throw new Error('invalid stored phase');
  return make();
 }
 const timeText = raw => raw instanceof Date ? raw.toISOString() : raw;
 const dateText = raw => raw instanceof Date ? [raw.getFullYear(),String(raw.getMonth()+1).padStart(2,'0'),String(raw.getDate()).padStart(2,'0')].join('-') : String(raw);
 const cDate = raw => checked(time.date(dateText(raw).slice(0,10)));
 const cDatetime = raw => checked(time.datetime(String(timeText(raw))));
 const cTime = raw => checked(time.time(String(raw)));
 const list = (raw, f) => listOf((typeof raw==='string'?JSON.parse(raw):(raw??[])).map(f));
 return { checked, parse, option, unwrap, text, tag, encode, phase, timeText, dateText, cDate, cDatetime, cTime, list, toList: listOf };
}

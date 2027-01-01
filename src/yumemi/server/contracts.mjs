// yumemi yumemi/server — Declaration constraints.
// `validateWho` checks a Service's `allow` clauses when loading the registry. `foldable` is called
// by the code generator at build time (never at runtime) to determine whether a Service can be folded,
// recording the result in the registry's `folded` field.
// Child payloads may only reference commit values, Args, or root fields (`it.<field>`, known before commit).
// `Who` names are looked up via the codec's type name table because `constructor.name` varies by bundler.
import { arrayOf, typeName } from './codec.mjs';

export function validateWho(clauses) {
 const names=arrayOf(clauses).map(c=>typeName(c.who));
 if(names.includes('system')&&names.some(x=>x!=='system'))throw new Error('System must not be mixed with human Who');
}
export function foldable(source,kinds) {
 if(/\bstep\.read\s*\(/m.test(source))return false;
 const commit=/use\s+(\w+)\s*<-\s*step\.commit\(/m.exec(source);
 if(!commit)return false;
 const functionStart=Math.max(source.lastIndexOf('\nfn ',commit.index),source.lastIndexOf('\npub fn ',commit.index))+1;
 const start=functionStart>0?functionStart:0;
 const open=source.indexOf('{',start);
 if(open<0)return false;
 let block=0,close=open;
 for(;close<source.length;close++){
  if(source[close]==='{')block++;
  if(source[close]==='}'&&!--block)break;
 }
 if(block)return false;
 const functionSource=source.slice(start,close+1);
 const found=/use\s+(\w+)\s*<-\s*step\.commit\(/m.exec(functionSource);
 if(!found)return false;
 let depth=1,end=found.index+found[0].length;
 for(;end<functionSource.length&&depth;end++){if(functionSource[end]==='(')depth++;if(functionSource[end]===')')depth--;}
 const tail=functionSource.slice(end),calls=[...tail.matchAll(/use\s+_\s*<-\s*step\.call_write\(queue\.(\w+)\(([\s\S]*?)\)\)/g)];
 if(!calls.length||new Set(calls.map(x=>x[1])).size!==calls.length)return false;
 if(calls.length!==kinds.length||calls.some(x=>!kinds.includes(x[1])))return false;
 if(calls.some(x=>x[2].split(',').map(x=>x.trim()).filter(Boolean).some(x=>!new RegExp('^(?:(?:'+found[1]+'|args)\\.[a-z_]+|it(?:\\.[a-z_]+)+)$').test(x))))return false;
 const remainder=tail.replace(/use\s+_\s*<-\s*step\.call_write\(queue\.(\w+)\(([\s\S]*?)\)\)/g,'').replace(/\s/g,'');
 return /^step\.done\([^)]*\)\}*$/.test(remainder);
}

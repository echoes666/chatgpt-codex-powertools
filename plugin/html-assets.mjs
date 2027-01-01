// Passive, bounded resources of a manually opened HTML document. No server or URL opener.
import fs from 'node:fs';
import path from 'node:path';
const blocked=/^(?:con|aux|prn|nul|com[1-9]|lpt[1-9])(?:\.|$)/i;
export function relativeFile(base,reference){
 if(!reference||!path.isAbsolute(base)||!reference.trim()||reference.length>420||/^(?:[a-z]+:|\/|\\)/i.test(reference.trim()))return null;
 try{
  const raw=decodeURIComponent(reference.split(/[?#]/)[0]);
  const parts=raw.split('/').filter(x=>x!=='.');
  if(!parts.length||parts.length>10||parts.some(x=>!x||x==='..'||/[:\\\u0000-\u001F|*<>?"\u007F]|[. ]$/.test(x)||blocked.test(x)))return null;
  const root=fs.realpathSync.native(base);
  let target=root;
  for(const part of parts){
   target=path.join(target,part);
   if(fs.lstatSync(target).isSymbolicLink())return null;
  }
  const actual=fs.realpathSync.native(target),within=path.relative(root,actual);
  if(!within||within.startsWith('..')||path.isAbsolute(within)||!fs.lstatSync(actual).isFile())return null;
  return actual;
 }catch{return null}
}
const staticType=bytes=>{
 if(bytes.length<12)return null;
 if(bytes.subarray(0,8).toString('hex')==='89504e470d0a1a0a')return 'image/png';
 if(bytes.readUInt16BE(0)===65496&&bytes[2]===255)return 'image/jpeg';
 if(/^GIF8[79]a/.test(bytes.toString('ascii',0,6)))return 'image/gif';
 if(bytes.toString('ascii',0,4)==='RIFF'&&bytes.toString('ascii',8,12)==='WEBP')return 'image/webp';
 return null;
};
// Discover only active, complete tags. A tag-like string in script text,
// commented markup or a quoted attribute must not grant a file read.
const rawElements=new Set(['script','style','textarea','title','noscript','iframe','noembed','noframes','xmp']);
const inertContainers=new Set(['template','svg','math','form','object','button','audio','video','canvas','select']);
function attributes(raw){
 const out=Object.create(null);
 const token=/[\t\n\f\r ]*([^\t\n\f\r "'<>=/]+)(?:[\t\n\f\r ]*=[\t\n\f\r ]*(?:"([^"]*)"|'([^']*)'|([^\t\n\f\r "'<>=]+)))?/y;
 for(let i=0;i<raw.length;){
  token.lastIndex=i;
  const match=token.exec(raw);
  if(!match)return /^\s*\/?\s*$/.test(raw.slice(i))?out:null;
  i=token.lastIndex;
  const key=match[1].toLowerCase();
  if(!Object.hasOwn(out,key))out[key]=(match[2]??match[3]??match[4]??'').trim().replaceAll('&amp;','&');
 }
 return out;
}
function* activeTags(source){
 const stack=[],head=/<(\/?)([a-z][^\t\n\f\r />]*)/iy;
 for(let cursor=0;cursor<source.length;){
  const begin=source.indexOf('<',cursor);
  if(begin<0)return;
  if(source.startsWith('<!--',begin)){
   const end=source.indexOf('-->',begin+4);if(end<0)return;
   cursor=end+3;continue;
  }
  if(source.startsWith('<![CDATA[',begin)){
   const end=source.indexOf(']]>',begin+9);if(end<0)return;
   cursor=end+3;continue;
  }
  head.lastIndex=begin;
  const match=head.exec(source);
  if(!match&&!['!','?'].includes(source[begin+1])){cursor=begin+1;continue}
  const start=match?head.lastIndex:begin+2;
  let end=start,quote='';
  for(;end<source.length;end++){
   const ch=source[end];
   if(quote){if(ch===quote)quote='';continue}
   if(ch==='>')break;
   if(ch==='"'||ch==="'")quote=ch;
  }
  if(end>=source.length)return;
  cursor=end+1;
  if(!match)continue;
  const name=match[2].toLowerCase();
  if(match[1]){if(stack.at(-1)===name)stack.pop();continue}
  if(name==='plaintext')return;
  if(rawElements.has(name)){
   const close=new RegExp('</'+name+'[\\t\\r\\n\\f ]*>','gi');close.lastIndex=cursor;
   if(!close.exec(source))return;
   cursor=close.lastIndex;continue;
  }
  if(inertContainers.has(name)){
   if((name==='svg'||name==='math')&&source[end-1]==='/')continue;
   if(stack.length>=40)return;
   stack.push(name);continue;
  }
  if(stack.length||!['img','link'].includes(name)||end-start>1800)continue;
  const attrs=attributes(source.slice(start,end));if(attrs)yield {name,attrs};
 }
}
export function passiveAssets(file,source){
 const root=path.dirname(file),images=[],styles=[];
 let available=1500000,seen=0,blockedCount=0;
 const used=new Set();
 for(const {name,attrs} of activeTags(source)){
  if(++seen>100){blockedCount++;break}
  const css=name==='link';
  if(css&&!/(?:^|\s)stylesheet(?:$|\s)/i.test(attrs.rel||''))continue;
  const key=css?attrs.href:attrs.src;
  if(!key||used.has(key))continue;
  used.add(key);
  const target=relativeFile(root,key);
  if(!target||!(css?/\.css$/i:/\.(?:jpeg|jpg|png|gif|webp)$/i).test(target)){blockedCount++;continue}
  try{
   const size=fs.statSync(target).size;
   if(size>available||size>(css?90000:1000000)){blockedCount++;continue}
   const bytes=fs.readFileSync(target);if(bytes.length!==size)throw Error('CHANGED');
   available-=size;
   if(css){
    const rules=bytes.toString('utf8');
    if(/@import|url\s*\(|javascript:|image-set\s*\(|\\|<\//i.test(rules))throw Error('INVALID_STYLE');
    styles.push(rules);continue;
   }
   const type=staticType(bytes);if(!type)throw Error('INVALID_IMAGE');
   images.push([key,'data:'+type+';base64,'+bytes.toString('base64')]);
  }catch{blockedCount++}
 }
 return {images,styles,blockedCount};
}

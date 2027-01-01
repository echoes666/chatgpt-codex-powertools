// Translation of explicitly visible text only. No HTTP fallback or model downloads.
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {spawn} from 'node:child_process';
import {maskTechnicalMarkdown,shouldSkipConversationTitle,sanitizeTranslatedTitle} from './language-rules.mjs';
const dir=path.dirname(fileURLToPath(import.meta.url));
const resources=()=>path.resolve(process.env.PT_LANGUAGE_ROOT||path.join(dir,'..','..','LanguageData','v1'));
const regular=f=>{try{return fs.lstatSync(f).isFile()}catch{return false}};
function runtime(){
 const root=resources();
 const python=fs.readFileSync(path.join(root,'python-runtime.txt'),'utf8').trim();
 if(!path.isAbsolute(python)||python.startsWith('\\\\')||!/^python(?:3(?:\.\d+)?)?\.exe$/i.test(path.basename(python))||!regular(python))throw Error('LOCAL_LANGUAGE');
 return {root,python};
}
export function languageReady(){
 try{
  const {root}=runtime();
  return ['en_zh','zh_en'].every(pair=>['model/config.json','model/model.bin','model/shared_vocabulary.json','sentencepiece.model'].every(f=>regular(path.join(root,pair,f))));
 }catch{return false}
}
function runLocal(pair,pieces,signal){
 if(signal?.aborted)throw Error('CANCELLED');
 let cfg;try{cfg=runtime()}catch{throw Error('LOCAL_LANGUAGE')}
 const {python,root}=cfg;
 const env={};
 for(const name of ['SystemRoot','WINDIR','USERPROFILE','APPDATA','LOCALAPPDATA','TEMP','TMP'])if(process.env[name])env[name]=process.env[name];
 return new Promise((resolve,reject)=>{
  let output='',finished=false;
  const processRef=spawn(python,['-I','-S','-B','-X','utf8',path.join(dir,'translate-local.py'),root],{windowsHide:true,cwd:dir,shell:false,stdio:['pipe','pipe','ignore'],env,signal});
  const fail=()=>{if(finished)return;finished=true;clearTimeout(deadline);if(processRef.exitCode===null&&!processRef.killed)processRef.kill();reject(Error(signal?.aborted?'CANCELLED':'LOCAL_LANGUAGE'))};
  const deadline=setTimeout(fail,28000);
  processRef.once('error',fail);processRef.stdin.once('error',fail);
  processRef.stdout.setEncoding('utf8');
  processRef.stdout.on('data',data=>{output+=data;if(output.length>350000)fail()});
  processRef.once('close',code=>{
   if(finished)return;
   clearTimeout(deadline);
   if(code!==0)return fail();
   try{
    const {text}=JSON.parse(output);
    if(!Array.isArray(text)||text.length!==pieces.length||!text.every(v=>typeof v==='string'&&v.length<8000))return fail();
    finished=true;resolve(text);
   }catch{fail()}
  });
  processRef.stdin.end(JSON.stringify({pair,pieces}));
 });
}
const supported=lang=>lang==='zh-CN'||lang==='en';
const accepts=(value,lang)=>lang==='en'?/\p{Script=Han}/u.test(value):/[a-z]{2}/i.test(value);
function shield(text,glossary){
 const {masked,tokens}=maskTechnicalMarkdown(text);
 const map=new Map(tokens.map(x=>[x.placeholder,x.value]));
 const rules=(Array.isArray(glossary)?glossary:[]).filter(v=>Array.isArray(v)&&v.length===2&&v.every(w=>typeof w==='string'&&w.length&&w.length<=96&&!/[\n\r{}]/.test(w))).slice(0,80).sort((a,b)=>b[0].length-a[0].length);
 const parts=masked.split(/(\{\{\d+\}\})/g).map(s=>map.has(s)?{text:map.get(s)}:{source:s});
 return parts.flatMap(p=>{
  if(!p.source||!rules.length)return [p];
  let remaining=p.source;
  const result=[];
  while(remaining.length){
   let at=Infinity,chosen;
   for(const rule of rules){const pos=remaining.indexOf(rule[0]);if(pos>=0&&pos<at){at=pos;chosen=rule}}
   if(!chosen){result.push({source:remaining});break}
   if(at)result.push({source:remaining.slice(0,at)});
   result.push({text:chosen[1]});remaining=remaining.slice(at+chosen[0].length);
   if(result.length>512)throw Error('TOO_LONG');
  }
  return result;
 });
}
function partsFor(value,lang,glossary,pieces){
 const out=[];
 for(const part of shield(value,glossary)){
  if(part.text!=null){out.push(part.text);continue}
  for(const item of part.source.split(/(\r?\n+)/)){
   const text=item.trim();
   if(!text||!accepts(text,lang)){out.push(item);continue}
   out.push(item.slice(0,item.indexOf(text)));
   let s=text;
   while(s.length){
    let take=Math.min(s.length,360);
    if(take<s.length){
     const part=s.slice(0,take);
     const pos=Math.max(...['. ','。','! ','? ','，',' '].map(c=>part.lastIndexOf(c)+1));
     if(pos>140)take=pos;
     if(/[\uD800-\uDBFF]/.test(s[take-1]))take--;
    }
    const chunk=s.slice(0,take);
    if(chunk.trim())out.push(pieces.push(chunk.trim())-1);
    s=s.slice(take);if(s&&lang==='en')out.push(' ');
   }
   out.push(item.slice(item.indexOf(text)+text.length));
  }
 }
 return out;
}
export async function translateVisible({texts,lang='zh-CN',glossary=[]},runner=runLocal,signal){
 if(!supported(lang))throw Error('LOCAL_LANG_PAIR');
 if(!Array.isArray(texts)||texts.length>64||!texts.length||!texts.every(x=>typeof x==='string')||texts.reduce((s,v)=>s+v.length,0)>16000)throw Error('TOO_LONG');
 const pieces=[],rows=texts.map(v=>partsFor(v,lang,glossary,pieces));
 if(pieces.length>128)throw Error('TOO_LONG');
 const rendered=pieces.length?await runner(lang==='en'?'zh_en':'en_zh',pieces,signal):[];
 return {texts:rows.map(row=>row.map(x=>typeof x==='number'?rendered[x]:x).join('')),local:true};
}
export function eligibleTitle(row,grant,now=Date.now()){
 if(!row||!grant||!Number.isSafeInteger(grant.since)||grant.since<=0||grant.since>now||!supported(grant.lang)||
    typeof grant.scope!=='string'||!grant.scope||typeof row.id!=='string'||!row.id||typeof row.title!=='string'||
    !Number.isSafeInteger(row.created_at_ms)||row.created_at_ms<grant.since||row.created_at_ms>now||now-row.created_at_ms>86400000||
    ![false,0].includes(row.archived)||!['appServer','vscode'].includes(row.source)||row.current!==true||
    (row.busy!==undefined&&row.busy!==false)||(row.name!==null&&row.name!==''))return false;
 const v=String(row.title||'').trim();
 if(v.length>96||/(?:[a-zA-Z0-9_=-]{32,}|(?:sk-|gh[pousr]_)[a-zA-Z0-9_-]{8,})/.test(v)||/[\r\n\0]|(?:https?:\/\/|@|\/|\\|(?:key|token|secret|password)\s*[:=])|\[隐藏\]/i.test(v)||!accepts(v,grant.lang))return false;
 if(grant.lang==='zh-CN'&&/[\p{Script=Cyrillic}\p{Script=Hangul}\p{Script=Katakana}\p{Script=Hiragana}]/u.test(v))return false;
 return !shouldSkipConversationTitle(v,grant.lang);
}
// One non-reusable approval for the dedicated desktop worker. Never retain an
// early reply for a later request. EOF, host cancellation and timeout all veto.
export function createTitleGate(notify,timeout=4000){
 const ctrl=new AbortController();
 let pending=null,asked=false;
 function cancel(){ctrl.abort();pending?.(false)}
 function take(line){
  if(line==='@title-cancel')cancel();
  else if(line==='@title-commit')pending?.(true);
  else return false;
  return true;
 }
 function request(){
  if(asked||ctrl.signal.aborted)return Promise.resolve(false);
  asked=true;
  return new Promise(resolve=>{
   const expires=Date.now()+timeout;
   const deadline=setTimeout(cancel,timeout);
   pending=ok=>{pending=null;clearTimeout(deadline);resolve(ok===true&&!ctrl.signal.aborted&&Date.now()<=expires)};
   try{notify('@title-ready')}catch{cancel()}
  });
 }
 return {signal:ctrl.signal,cancel,take,request};
}
// The app-server handshake is asynchronous. Get the final host check *after*
// initialization, then do a fresh local comparison and the send in one turn.
export async function commitTitle({gate,valid},send){
 try{
  if(!gate?.signal||gate.signal.aborted||valid()!==true)return false;
  if((await gate.request())!==true||gate.signal.aborted)return false;
  if(valid()!==true||gate.signal.aborted)return false;
 }catch{return false}
 send();
 return true;
}
export async function translateNewTitle(grant,{lookup,rename,translate=translateVisible,stillEnabled=()=>false,signal}){
 function read(){
  try{
   if(signal?.aborted||stillEnabled()!==true)return null;
   const row=lookup();
   if(!row||row.scope!==grant?.scope||!eligibleTitle(row,grant)||stillEnabled()!==true)return null;
   return {...row};
  }catch{return null}
 }
 const row=read();
 if(!row)return {state:'skipped'};
 const valid=()=>{
  const current=read();
  return !!current&&current.id===row.id&&current.title===row.title&&current.name===row.name&&
   current.scope===row.scope&&current.source===row.source&&current.created_at_ms===row.created_at_ms&&
   current.updated_at_ms===row.updated_at_ms&&!signal?.aborted;
 };
 const value=await translate({texts:[row.title],lang:grant.lang,glossary:grant.glossary},undefined,signal);
 const next=sanitizeTranslatedTitle(value.texts[0],row.title);
 if(!next||next.length>96||!accepts(next,grant.lang==='en'?'zh-CN':'en')||/[\x00-\x1F<>{}]|(?:https?:\/\/|@)/i.test(next))return {state:'skipped'};
 if(!valid()||(await rename(row.id,next,valid))!==true)return {state:'changed'};
 return {state:'renamed',original:row.title,translated:next};
}

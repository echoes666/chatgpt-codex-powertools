// Read-only bounded rollup index. Only numeric fields, model labels and opaque
// file fingerprints pass between the panel worker and the application. No disk files.
import fs from 'node:fs';
import {localLabels,projectOrigin} from './project-labels.mjs';
import {createHash} from 'node:crypto';
import {availableParallelism,freemem} from 'node:os';
import {currentScope} from './conversations.mjs';
import {isMainThread,Worker,workerData,parentPort} from 'node:worker_threads';
import {deflateRawSync,inflateRawSync} from 'node:zlib';
import {filesFor,period,src} from './board.mjs';
import {dbFor,approvedFile,readFileEvents,rowsFrom,getSamples,queryStarts} from './meter.mjs';
const MaxBytes=5*1024*1024,MaxRows=80000,MaxDecoded=24*1024*1024;
const sig=x=>createHash('sha256').update(x).digest('hex');
const model=x=>typeof x==='string'&&/^[a-zA-Z0-9._ -]{1,72}$/.test(x)?x:'';
let memo=new Map();
// Short-lived incremental parser states for files that are still being
// appended. These never enter freeze(), a browser message or a disk cache.
const cursors=new Map();
let cursorRows=0,owner='';
function checkOwner(expected){
 let id='';
 try{id=currentScope()}finally{
  if(id!==owner||!id){memo.clear();cursors.clear();cursorRows=0;owner=id}
 }
 if(expected&&expected!==id)throw Error('MULTI_SCOPE');
 return id;
}
function remember(job,state){
 const key=job.path,old=cursors.get(key);
 if(old){cursorRows-=old.weight;cursors.delete(key)}
 if(!state||state.broken||state.compressed)return;
 const weight=state.events.length+(state.issues?.length||0)+(state.stats?.tools?.length||0);
 if(weight>18000)return;
 cursors.set(key,{weight,state});cursorRows+=weight;
 while(cursors.size>36||cursorRows>44000){
  const first=cursors.keys().next().value;
  cursorRows-=cursors.get(first).weight;cursors.delete(first);
 }
}
const safeStat=(path,id,s)=>sig([id,path,s.dev,s.ino,s.size,s.birthtimeMs,s.mtimeMs,s.ctimeMs].join('\0'));
export function adopt(text){
 try{
  if(!text||text.length>MaxBytes)return false;
  const a=JSON.parse(inflateRawSync(Buffer.from(text,'base64'),{maxOutputLength:MaxDecoded}));
  if(a.scope!==checkOwner()||a.v!==2||!Number.isSafeInteger(a.when)||a.when>Date.now()+1000||a.when<Date.now()-3600000||!Array.isArray(a.files)||a.files.length>2000)return false;
  let count=0;
  for(const [k,v] of a.files){
   if(!/^[0-9a-f]{64}$/.test(k)||!Array.isArray(v)|| (count+=v.length)>MaxRows)return false;
   for(const r of v)if(!Array.isArray(r)||r.length!==15||!Number.isFinite(r[0])||!Number.isInteger(r[1])||r[1]<0||r[1]>2||!r.slice(4).every(n=>n==null||typeof n==='boolean'||Number.isFinite(n))||model(r[2])!==r[2]||model(r[3])!==r[3])return false;
  }
  memo=new Map(a.files);return true;
 }catch{return false}
}
export function freeze(){
 try{
  const files=[];let n=0;
  for(const [k,v] of memo){
   if(files.length>=2000||n+v.length>MaxRows)break;
   files.push([k,v]);n+=v.length;
  }
  if(!owner||checkOwner(owner)!==owner)return '';
  const b=JSON.stringify({v:2,scope:owner,when:Date.now(),files});
  if(b.length>MaxDecoded)return '';
  const text=deflateRawSync(b,{level:1}).toString('base64');
  return text.length<=MaxBytes?text:'';
 }catch{return ''}
}
function scan(jobs,now){
 let db;
 try{db=dbFor('logs_2')}catch{}
 try{
  return jobs.map(job=>{
   try{
    const {path,id,key}=job;
    const previous=cursors.get(path)?.state;
    const state=readFileEvents(path,id,previous?new Map([[path,previous]]):new Map());
    const rows=rowsFrom(state,now);
    const times=rows.length?queryStarts(db,id,rows[0].at-900000,rows.at(-1).at):[];
    const rates=new Map(getSamples(rows,times).map(s=>[s.at,s]));
    const entries=rows.map(r=>{
     const t=rates.get(r.at);
     return [r.at,0,model(r.model),model(r.requested),r.total,r.input,r.cached,r.output,r.reasoning,r.cacheWrite||0,t?.ms??null,t?.rate??null,!!t?.estimated,!!r.fast,r.ttft??null];
    });
    for(const e of state.issues||[])entries.push([e.at,e.kind==='retry'?2:1,model(e.model),'',null,null,null,null,null,0,null,null,false,false,null]);
    const after=fs.statSync(path);
    // Timing records can land slightly later than usage. Do not freeze a live request.
    const stable=key===safeStat(path,id,after)&&state.offset===after.size&&!state.broken&&
      !state.events.some(x=>x.at>now-30000)&&!state.issues?.some(x=>x.at>now);
    return {key,entries,stable,broken:state.broken,cursor:!stable&&!state.broken&&state.events.length<=18000?state:null};
   }catch{return {key:job.key,missing:true}}
  });
 }finally{db?.close()}
}
if(!isMainThread&&workerData?.task==='meter-index'){
 parentPort.postMessage(scan(workerData.jobs,workerData.now));
}
function pool(jobs,now){
 return new Promise((resolve,reject)=>{
  const w=new Worker(new URL(import.meta.url),{workerData:{task:'meter-index',jobs,now},execArgv:[],resourceLimits:{maxOldGenerationSizeMb:256}});
  let done=false;w.once('message',value=>{done=true;resolve(value)});w.once('error',reject);w.once('exit',()=>{if(!done)reject(Error('worker stopped'))});
 });
}
export async function fastSet(opt={},now=Date.now(),progress=()=>{}){
 const scope=checkOwner();
 const range=Number.isInteger(opt.range)&&opt.range>=0&&opt.range<=9?opt.range:1;
 const {from,to,resetAt}=period(range,now),key=range===0?opt.key:'';
 // Recheck scope and canonical paths on every open, even if an in-memory index exists.
 const files=filesFor(range,key,now,from,to),seen=new Set(),entries=new Map(),origins=new Map(),pending=[],next=new Map(),items=[];
 const labels=localLabels(files.map(f=>f.cwd),opt.mask);
 const ready=new Map(),active=[];let missing=0,empty=0,broken=0,totalBytes=0,hits=0,retained=0;
 for(let i=0;i<files.length;i++){
  const f=files[i];
  try{
   const path=approvedFile(f.rollout_path);
   if(!path){if(f.tokens_used===0)empty++;else missing++;continue}
   if(seen.has(path))continue;seen.add(path);
   const stat=fs.statSync(path),fingerprint=safeStat(path,f.id,stat);
   const slot=i+1;
   entries.set(fingerprint,{slot,label:model(f.model)||'未记录',source:src(f)});
   origins.set(slot,projectOrigin(f,labels));
   const old=memo.get(fingerprint);
   if(old){ready.set(fingerprint,{key:fingerprint,entries:old,stable:true});hits++}
   else{
    const job={path,id:f.id,key:fingerprint,bytes:stat.size};
    const previous=cursors.get(path)?.state;
    if(previous&&previous.id===f.id&&previous.ino===stat.ino&&previous.lastSize<=stat.size)active.push(job);
    else{pending.push(job);totalBytes+=stat.size}
   }
  }catch{missing++}
 }
 const free=freemem()/1073741824;
 const budget=free<2?1:free<4?2:free<6?4:totalBytes>1073741824&&pending.length>=64?8:4;
 const lanes=(totalBytes>104857600&&pending.length>=8)?Math.max(1,Math.min(budget,Math.floor(availableParallelism()/4))):1;
 const pools=Array.from({length:lanes},()=>({bytes:0,jobs:[]}));
 for(const job of pending.sort((a,b)=>b.bytes-a.bytes)){
  pools.sort((a,b)=>a.bytes-b.bytes);pools[0].jobs.push(job);pools[0].bytes+=job.bytes;
 }
 if(active.length)pools.push({local:true,jobs:active});
 let count=files.length-pending.length-active.length;
 if(pending.length||active.length)progress({progress:count,of:files.length});
 await Promise.all(pools.map(async group=>{
  const jobs=group.jobs;if(!jobs.length)return;
  let results;
  if(lanes===1||group.local)results=scan(jobs,now);
  else try{results=await pool(jobs,now)}catch{results=scan(jobs,now)}
  results.forEach((row,i)=>{remember(jobs[i],row.cursor);ready.set(row.key,row)});
  count+=jobs.length;progress({progress:count,of:files.length});
 }));
 for(const [fileKey,ctx] of entries){
  const result=ready.get(fileKey);
  if(!result||result.missing){missing++;continue}
  broken+=result.broken||0;
  if(result.stable&&next.size<2000&&retained+result.entries.length<=MaxRows){
   next.set(fileKey,result.entries);retained+=result.entries.length;
  }
  for(const row of result.entries){
   const [at,kind,m,requested,total,input,cached,output,think,write,ms,rate,estimate,fast,ttft]=row;
   if(at<from||at>to)continue;
   items.push({at,kind:kind===0?'usage':kind===1?'error':'retry',source:ctx.source,chat:ctx.slot,model:m||ctx.label,requested:requested||undefined,total,input,cached,output,think,write,ms,rate,estimate,fast,ttft:ttft??undefined});
  }
 }
 items.sort((a,b)=>b.at-a.at);
 if(range!==0){
  // Keep recently verified older rows when narrowing the window. They can only
  // be reused after another account, canonical-path and file-fingerprint check.
  for(const [hash,rows] of memo){
   if(next.size>=2000||retained>=MaxRows)break;
   if(next.has(hash)||retained+rows.length>MaxRows)continue;
   next.set(hash,rows);retained+=rows.length;
  }
  memo=next;
 }
 checkOwner(scope);
 return {range,key,now,from,to,scope,resetAt,missing,broken,empty,items,origins,hits,scanned:pending.length+active.length,continued:active.length,lanes};
}

// Read-only bounded rollup index. Only numeric fields, model labels and opaque
// file fingerprints pass between the panel worker and the application. No disk files.
import fs from 'node:fs';
import path from 'node:path';
import {localLabels,projectOrigin} from './project-labels.mjs';
import {createHash} from 'node:crypto';
import {availableParallelism,freemem} from 'node:os';
import {currentScope} from './conversations.mjs';
import {isMainThread,Worker,workerData,parentPort} from 'node:worker_threads';
import {deflateRawSync,inflateRawSync} from 'node:zlib';
import {dirForRange,src} from './board.mjs';
import {dbFor,approvedFile,readFileEvents,rowsFrom,getSamples,queryStarts} from './meter.mjs';
const MaxBytes=5*1024*1024,MaxRows=80000,MaxDecoded=24*1024*1024;
const sig=x=>createHash('sha256').update(x).digest('hex');
const model=x=>typeof x==='string'&&/^[a-zA-Z0-9._ -]{1,72}$/.test(x)?x:'';
let memo=new Map();
// Short-lived incremental parser states for files that are still being
// appended. These never enter freeze(), a browser message or a disk cache.
const cursors=new Map();
let cursorRows=0,owner='',generation=0;
function checkOwner(expected,epoch=generation){
 let id='';
 try{id=currentScope()}finally{
  if(id!==owner||!id){memo.clear();cursors.clear();cursorRows=0;owner=id;generation++}
 }
 if(expected&&(expected!==id||epoch!==generation))throw Error('MULTI_SCOPE');
 return id;
}
function remember(job,state){
 const key=job.path,old=cursors.get(key);
 if(old){cursorRows-=old.weight;cursors.delete(key)}
 if(!state||state.broken||state.compressed)return;
 const weight=state.events.length+(state.issues?.length||0)+(state.stats?.tools?.length||0);
 if(weight>18000)return;
 cursors.set(key,{weight,state,fingerprint:job.key,dev:job.dev,born:job.born,change:job.change});cursorRows+=weight;
 while(cursors.size>36||cursorRows>44000){
  const first=cursors.keys().next().value;
  cursorRows-=cursors.get(first).weight;cursors.delete(first);
 }
}
const safeStat=(path,id,s)=>sig([id,path,s.dev,s.ino,s.size,s.birthtimeMs,s.mtimeMs,s.ctimeMs].join('\0'));
// A cache hit reads no file contents. Verify its parent once per request and
// re-check the same directory identities after all pending work. A noncanonical
// name, alias, reparse point, multiply linked file, miss or changed file always
// returns to approvedFile(). This table never survives the current request.
const home=path.resolve(process.env.CODEX_HOME||path.join(process.env.USERPROFILE||process.env.HOME,'.codex'));
const roots=['sessions','archived_sessions'].map(folder=>path.join(home,folder)+path.sep);
const ordinary=s=>s?.isFile()&&!s.isSymbolicLink()&&s.nlink===1&&!!s.ino;
function sharedParents(files){
 const dirs=new Map();
 for(const {rollout_path:file} of files){
  if(typeof file!=='string'||!roots.some(root=>file.startsWith(root)))continue;
  const dir=path.dirname(file);
  dirs.set(dir,(dirs.get(dir)||0)+1);
 }
 // With just one or two logs the complete resolver is usually cheaper.
 for(const [dir,n] of dirs)if(n<3)dirs.delete(dir);else dirs.set(dir,undefined);
 return dirs.size?dirs:null;
}
function directoryStamp(dir){
 const s=fs.lstatSync(dir);
 if(!s.isDirectory()||s.isSymbolicLink()||!s.ino||fs.realpathSync.native(dir)!==dir)return null;
 return [s.dev,s.ino,s.birthtimeMs];
}
function hitFor(file,id,dirs,now){
 if(typeof file!=='string'||!path.isAbsolute(file)||!roots.some(root=>file.startsWith(root))||
    !/^rollout-[0-9a-fT-]+\.jsonl(?:\.zst)?$/i.test(path.basename(file))||path.normalize(file)!==file)return;
 const dir=path.dirname(file);
 try{
  if(!dirs.has(dir))return;
  if(dirs.get(dir)===undefined)dirs.set(dir,directoryStamp(dir));
  if(!dirs.get(dir))return;
  const stat=fs.lstatSync(file,{throwIfNoEntry:false});
  if(!ordinary(stat))return;
  const key=safeStat(file,id,stat),rows=memo.get(key);
  if(rows&&(!rows.liveUntil||rows.liveUntil-30000<=now))return {key,rows,file,id};
 }catch{/* Fall back to the shared resolver, including .zst alternatives. */}
}
function confirmed(dirs,entries){
 try{
  for(const [dir,stamp] of dirs){
   if(!stamp)continue;
   const current=directoryStamp(dir);
   if(!current||stamp.some((n,i)=>n!==current[i]))return false;
  }
  for(const {hit} of entries.values()){
   if(!hit)continue;
   const stat=fs.lstatSync(hit.file,{throwIfNoEntry:false});
   if(!ordinary(stat)||safeStat(hit.file,hit.id,stat)!==hit.key)return false;
  }
  return true;
 }catch{return false}
}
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
   if(v.liveUntil)continue;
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
function timings(db,id,rows,first=rows[0]?.at,last=rows.at(-1)?.at){
 const times=first==null?[]:queryStarts(db,id,first-900000,last),rates=new Map();
 for(const sample of getSamples(rows,times))rates.set(sample.at,sample);
 return rates;
}
function* numericRows(entries){
 for(const r of entries)if(r[1]===0)yield {at:r[0],output:r[7],begin:r[10],after:r[11],eligible:r[12]};
}
function currentTimings(db,id,entries,seal){
 // Usage is sorted by time; error and retry rows follow the usage records.
 let end=entries.length-1;
 while(end>=0&&entries[end][1]!==0)end--;
 const rates=end<0?new Map():timings(db,id,numericRows(entries),entries[0][0],entries[end][0]);
 if(!seal)return rates;
 for(const r of entries)if(r[1]===0){
  const t=rates.get(r[0]);
  r[10]=t?.ms??null;r[11]=t?.rate??null;r[12]=!!t?.estimated;
 }
 delete entries.liveUntil;
 return null;
}
function scan(jobs,now){
 let db;
 try{
  return jobs.map(job=>{
   try{
    const {path,id,key}=job;
    const previous=job.resume?cursors.get(path)?.state:null;
    const state=readFileEvents(path,id,previous?new Map([[path,previous]]):new Map());
    const rows=rowsFrom(state,now);
    const after=fs.statSync(path);
    const intact=key===safeStat(path,id,after)&&state.offset===after.size&&!state.broken&&
      !state.issues?.some(x=>x.at>now);
    let latest=0;
    for(const e of state.events)latest=Math.max(latest,e.at);
    const stable=intact&&latest<=now-30000;
    // Complete, recently written files can reuse their parsed numeric rows,
    // but not their timing. Keep the same 15 cells: positions 10..12 hold
    // the three inputs for getSamples until the late-start window closes.
    const liveUntil=intact&&!stable&&latest<=now?latest+30000:0;
    if(!liveUntil&&rows.length&&db===undefined)try{db=dbFor('logs_2')??null}catch{db=null}
    const rates=liveUntil?null:timings(db,id,rows);
    const entries=rows.map(r=>{
     const t=rates?.get(r.at);
     return [r.at,0,model(r.model),model(r.requested),r.total,r.input,r.cached,r.output,r.reasoning,r.cacheWrite||0,
      liveUntil?r.begin:t?.ms??null,liveUntil?r.after:t?.rate??null,liveUntil?!!r.eligible:!!t?.estimated,!!r.fast,r.ttft??null];
    });
    for(const e of state.issues||[])entries.push([e.at,e.kind==='retry'?2:1,model(e.model),'',null,null,null,null,null,0,null,null,false,false,null]);
    return {key,entries,stable,liveUntil,broken:state.broken,cursor:!stable&&!state.broken&&state.events.length<=18000?state:null};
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
 return buildSet(opt,now,progress,true);
}
async function buildSet(opt,now,progress,allowShortcut){
 const scope=checkOwner(),epoch=generation;
 const range=Number.isInteger(opt.range)&&opt.range>=0&&opt.range<=9?opt.range:1;
 const key=range===0?opt.key:'',warm=opt.warmOnly===true;
 const {from,to,resetAt,files}=dirForRange(range,key,now,opt);
 const seen=new Set(),entries=new Map(),origins=new Map(),pending=[],next=new Map(),items=[];
 // The formatter resolves each distinct project once, regardless of thread count.
 const labels=!warm&&opt.mask===false?localLabels(new Set(files.map(f=>f.cwd)),false):null;
 const dirs=allowShortcut&&memo.size&&files.length>=8?sharedParents(files):null;
 const ready=new Map(),active=[];let missing=0,empty=0,broken=0,totalBytes=0,hits=0,liveHits=0,promoted=0,retained=0,itemCount=0;
 for(let i=0;i<files.length;i++){
  const f=files[i];
  try{
   const hit=dirs&&hitFor(f.rollout_path,f.id,dirs,now);
   const file=hit?hit.file:approvedFile(f.rollout_path);
   if(!file){if(f.tokens_used===0)empty++;else missing++;continue}
   if(seen.has(file))continue;seen.add(file);
   const stat=hit?null:fs.statSync(file),fingerprint=hit?hit.key:safeStat(file,f.id,stat);
   const slot=i+1,cached=hit?hit.rows:memo.get(fingerprint);
   const old=cached?.liveUntil&&cached.liveUntil-30000>now?null:cached;
   entries.set(fingerprint,{slot,id:f.id,label:warm?'':model(f.model)||'未记录',source:warm?0:src(f),old,hit});
   if(!warm)origins.set(slot,projectOrigin(f,labels));
   if(old){if(old.liveUntil)liveHits++;else hits++;continue}
   const job={path:file,id:f.id,key:fingerprint,bytes:stat.size,dev:stat.dev,born:stat.birthtimeMs,change:stat.ctimeMs};
   const saved=cursors.get(file),previous=saved?.state;
   // A same-length rewrite with restored mtime is not an append. Even when
   // the inode is unchanged, require the complete original fingerprint.
   if(previous&&previous.id===f.id&&previous.ino===stat.ino&&saved.dev===stat.dev&&saved.born===stat.birthtimeMs&&
      (saved.fingerprint===fingerprint||previous.lastSize<stat.size&&
       (previous.mtime<stat.mtimeMs||previous.mtime===stat.mtimeMs&&saved.change===stat.ctimeMs))){
    job.resume=true;active.push(job);
   }else{pending.push(job);totalBytes+=stat.size}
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
  for(const row of results)ready.set(row.key,row);
  count+=jobs.length;progress({progress:count,of:files.length});
 }));
 if(dirs&&!confirmed(dirs,entries)){
  checkOwner(scope,epoch);
  return buildSet(opt,now,progress,false);
 }
 let timingDb;
 try{
  for(const [fileKey,ctx] of entries){
   const result=ctx.old?null:ready.get(fileKey);
   if(!ctx.old&&(!result||result.missing)){missing++;continue}
   broken+=result?.broken||0;
   const rows=ctx.old||result.entries;
   if(result?.liveUntil)rows.liveUntil=result.liveUntil;
   let rates=null;
   if(rows.liveUntil&&(!warm||now>=rows.liveUntil)){
    if(timingDb===undefined)try{timingDb=dbFor('logs_2')??null}catch{timingDb=null}
    const seal=now>=rows.liveUntil;
    rates=currentTimings(timingDb,ctx.id,rows,seal);
    if(seal)promoted++;
   }
   if((ctx.old||result.stable||result.liveUntil)&&next.size<2000&&retained+rows.length<=MaxRows){
    next.set(fileKey,rows);retained+=rows.length;
   }
   for(const row of rows){
    const at=row[0];
    if(at<from||at>to)continue;
    if(warm){itemCount++;continue}
    const kind=row[1],t=rates&&kind===0?rates.get(at):null;
    items.push({at,kind:kind===0?'usage':kind===1?'error':'retry',source:ctx.source,chat:ctx.slot,model:row[2]||ctx.label,requested:row[3]||undefined,total:row[4],input:row[5],cached:row[6],output:row[7],think:row[8],write:row[9],ms:rates?t?.ms??null:row[10],rate:rates?t?.rate??null:row[11],estimate:rates?!!t?.estimated:row[12],fast:row[13],ttft:row[14]??undefined});
   }
  }
 }finally{timingDb?.close()}
 if(!warm){items.sort((a,b)=>b.at-a.at);itemCount=items.length}
 // Do not publish cursors or a snapshot from an older owner after awaiting workers.
 checkOwner(scope,epoch);
 for(const {jobs} of pools)for(const job of jobs)remember(job,ready.get(job.key)?.cursor);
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
 return {range,key,now,from,to,scope,resetAt,missing,broken,empty,items,origins,itemCount,hits,liveHits,promoted,scanned:pending.length+active.length,continued:active.length+liveHits,lanes};
}

// Local PowerTools analytics. Design and time bins adapted from Agy Powertools 2.20.29
// lib/dashboard.mjs, lib/native-panels.js. MIT: see LICENSE.powertools.txt.
import {dbFor,approvedFile,catalog,queryStarts,readFileEvents,rowsFrom,getSamples} from './meter.mjs';
import {openDb,currentScope} from './conversations.mjs';
import {createInterface} from 'node:readline';
import {localLabels,projectOrigin,displayProject} from './project-labels.mjs';
import {openSync,closeSync,fstatSync,readSync} from 'node:fs';
import {pathToFileURL} from 'node:url';
import {summarizeSpeedSamples,resolveReqCacheHit} from './powertools.mjs';
const cache=new Map(), displayed=new Map();
const safe=x=>typeof x==='string'&&/^[a-zA-Z0-9_ .-]{1,72}$/.test(x)?x:'未记录';
const dt=(t,sec=true)=>{const d=new Date(t);return [d.getMonth()+1,d.getDate()].map(n=>String(n).padStart(2,'0')).join('-')+' '+d.toTimeString().slice(0,sec?8:5)};
const one=n=>Number.isFinite(n)?Math.round(n*10)/10:null;
const pct=(n,c)=>n>0&&Number.isFinite(c)&&n>=c&&c>=0?resolveReqCacheHit({inputTokens:n-c,cacheReadTokens:c}):null;
const bound=(x,max,def=0)=>Number.isInteger(x)&&x>=0&&x<=max?x:def;
const src=r=>r.source==='vscode'||r.source==='appServer'?1:r.source==='cli'||r.source==='exec'?2:/thread_spawn|subagent/.test(r.source||'')?3:4;
export {filesFor,src};
const WEEK=10080*60000;
let previous,cacheOwner='';
function resetCache(scope=''){
 cache.clear();previous=undefined;cacheOwner=scope;
}
function withIndex(read){
 let connection;
 try{connection=openDb(true)}catch(e){resetCache();throw e}
 const {db,scope}=connection;
 try{
  if(scope!==cacheOwner)resetCache(scope);
  return read(scope?db:null,scope);
 }finally{db.close()}
}
const inRange='creator_account_id IS NOT NULL AND creator_user_id IS NOT NULL AND (updated_at_ms>=? OR created_at_ms>=?) AND (created_at_ms<=? OR created_at_ms IS NULL)';
// Only the reset boundary is needed. Never expose a plan, balance or remaining percentage.
// Codex can place a weekly bucket in either slot. A calendar week is not a substitute.
export function currentWeek(now=Date.now()){
 return withIndex(db=>weekFromIndex(db,now));
}
function weekFromIndex(db,now){
 if(!db)throw Error('NO_WEEK');
 const candidates=db.prepare("SELECT rollout_path FROM threads WHERE "+inRange+" AND source COLLATE BINARY IN ('appServer','vscode','cli','exec') ORDER BY updated_at_ms DESC LIMIT 24").all(now-WEEK,now-WEEK,now);
 let at=-1,resetAt=0,chunk;
 for(const f of candidates){
  let fd;
  try{
   const file=approvedFile(f.rollout_path);
   if(!file||file.endsWith('.zst'))continue;
   fd=openSync(file,'r');
   const size=fstatSync(fd).size,base=Math.max(0,size-524288);
   if(!chunk||chunk.length<size-base)chunk=Buffer.allocUnsafe(size-base);
   const n=readSync(fd,chunk,0,size-base,base);
   if(!n)continue;
   const bytes=chunk.subarray(0,n);
   let end=bytes.lastIndexOf(10);
   while(end>=0){
    const prev=end>0?bytes.lastIndexOf(10,end-1):-1,begin=prev+1;
    if(prev<0&&base>0)break;
    const length=end-begin;
    end=prev;
    if(length<48||length>65536)continue;
    const buf=bytes.subarray(begin,begin+length);
    if(!buf.includes('"rate_limits"')||!buf.includes('"token_count"'))continue;
    let rec;try{rec=JSON.parse(buf.toString('utf8'))}catch{continue}
    const t=Date.parse(rec.timestamp),rl=rec.payload?.rate_limits;
    if(rec.type!=='event_msg'||rec.payload?.type!=='token_count'||rl?.limit_id!=='codex'||!Number.isFinite(t)||t>now||t<at)continue;
    let found=false;
    for(const bucket of [rl.primary,rl.secondary]){
     if(bucket?.window_minutes!==10080||!Number.isSafeInteger(bucket.resets_at))continue;
     const until=bucket.resets_at*1000;
     if(!Number.isSafeInteger(until)||until<=now||until-WEEK>t)continue;
     resetAt=t===at&&until!==resetAt?0:until;at=t;found=true;
    }
    if(found)break;
   }
  }catch{}finally{if(fd!=null)closeSync(fd)}
 }
 if(!resetAt)throw Error('NO_WEEK');
 return {from:resetAt-WEEK,to:now,resetAt};
}
function localDay(value){
 if(typeof value!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(value)||value.startsWith('0000-'))throw Error('INVALID_DATE');
 const [y,m,d]=value.split('-').map(Number);
 const date=new Date(value+'T00:00:00');
 if(date.getFullYear()!==y||date.getMonth()!==m-1||date.getDate()!==d)throw Error('INVALID_DATE');
 return date;
}
export function period(range,now,options={}){
 if(range===10){
  const first=localDay(options?.start),last=localDay(options?.end);
  if(last<first)throw Error('INVALID_DATE');
  // rowsFrom includes the end instant. Calendar midnights also cover 23/25-hour days.
  last.setDate(last.getDate()+1);last.setHours(0,0,0,0);
  return {from:+first,to:+last-1};
 }
 if(range===9)return currentWeek(now);
 const start=new Date(now);start.setHours(0,0,0,0);const today=+start;
 if(range===0||range===5)return {from:0,to:now};
 if(range===6){start.setDate(1);return {from:+start,to:now}}
 if(range===7)return {from:now-86400000,to:now};
 if(range===8){start.setDate(start.getDate()-(start.getDay()+6)%7);return {from:+start,to:now}}
 if(range===2){start.setDate(start.getDate()-1);return {from:+start,to:today-1}}
 if(range===3||range===4)start.setDate(start.getDate()-(range===3?6:29));
 return {from:+start,to:now};
}
function filesFor(range,key,now,from,to){
 return withIndex(db=>listFiles(db,range,key,now,from,to));
}
function listFiles(db,range,key,now,from,to){
 if(range===0){
  if(!db||!/^[a-f0-9]{64}$/.test(key||''))throw Error('NO_THREAD');
  const visible=catalog('view:'+key,now).files;
  const project=db.prepare("SELECT cwd FROM threads WHERE id=?");
  return visible.map(row=>({...row,cwd:project.get(row.id)?.cwd}));
 }
 return db?db.prepare("SELECT id,rollout_path,source,model,tokens_used,cwd FROM threads WHERE "+inRange+" ORDER BY updated_at_ms DESC").all(from,from,to):[];
}
function directory(range,key,now,options,reuse){
 const fixed=range===9?null:period(range,now,options);
 return withIndex((db,scope)=>{
  const span=fixed||weekFromIndex(db,now);
  if(reuse&&scope&&previous&&previous.range===range&&previous.key===key&&previous.from===span.from&&
     (range!==10||previous.to===span.to)&&now>=previous.now&&now-previous.now<60000)return {hit:previous};
  return {...span,files:listFiles(db,range,key,now,span.from,span.to)};
 });
}
export function dirForRange(range,key,now=Date.now(),options={}){
 return directory(range,key,now,options,false);
}
export function loadSet(opt,now=Date.now(),progress=()=>{}){
 const range=bound(opt.range,10,1),key=range===0?opt.key:'';
 const {from,to,resetAt,files,hit}=directory(range,key,now,opt,opt.mask!==false&&!opt.refresh);
 if(hit)return hit;
 const owner=cacheOwner,seen=new Set(),items=[],origins=new Map();
 const labels=localLabels(files.map(f=>f.cwd),opt.mask);
 let missing=0,empty=0,broken=0,scanned=0,log,latest=0;
 try{log=dbFor('logs_2')}catch{}
 try{
  for(const f of files){
   scanned++;const tick=Date.now();if(tick-latest>250){progress({progress:scanned,of:files.length});latest=tick}
   try{
    const file=approvedFile(f.rollout_path);if(!file){if(f.tokens_used===0)empty++;else missing++;continue}
    if(seen.has(file))continue;seen.add(file);
    const st=readFileEvents(file,f.id,cache);broken+=st.broken;
    const rows=rowsFrom(st,to,from);
    const times=rows.length?queryStarts(log,f.id,rows[0].at-900000,rows.at(-1).at):[];
    const rates=new Map(getSamples(rows,times).map(s=>[s.at,s]));
    let source=src(f);
    origins.set(scanned,projectOrigin(f,labels));
    for(const r of rows){
     const s=rates.get(r.at);
     items.push({at:r.at,kind:'usage',chat:scanned,source,model:safe(r.model||f.model),requested:r.requested,ttft:r.ttft,fast:r.fast,write:r.cacheWrite||0,total:r.total,input:r.input,cached:r.cached,output:r.output,think:r.reasoning,rate:s?.rate??null,ms:s?.ms??null,estimate:!!s?.estimated});
    }
    for(const e of st.issues||[])if(e.at>=from&&e.at<=to)items.push({at:e.at,kind:e.kind,chat:scanned,source,model:safe(e.model||f.model)});
   }catch{missing++}
  }
 }finally{log?.close()}
 if(owner){
  try{
   if(owner!==cacheOwner||currentScope()!==owner)throw Error('MULTI_SCOPE');
  }catch(e){resetCache();throw e}
 }
 items.sort((a,b)=>b.at-a.at);
 if(cache.size>700){for(const f of cache.keys()){if(cache.size<=500)break;cache.delete(f)}}
 const result={range,key,now,from,to,resetAt,missing,broken,empty,items,origins};
 if(owner&&opt.mask!==false)previous=result;
 return result;
}
const make=()=>({n:0,total:0,input:0,cached:0,output:0,reason:0,measured:0,estimates:0,ms:0,out:0,peak:null,errors:0,retries:0,unclassified:false});
function add(t,r,useEstimate){
 if(r.kind!=='usage'){if(r.kind==='retry')t.retries++;else t.errors++;return}
 t.n++;t.total+=r.total;
 if(r.input==null||r.output==null||r.cached==null||r.cached>r.input)t.unclassified=true;
 t.input+=r.input||0;t.cached+=r.cached||0;t.output+=r.output||0;t.reason+=r.think||0;
 if(r.ms>0&&(useEstimate||!r.estimate)){
  t.ms+=r.ms;t.out+=r.output;t.measured++;t.estimates+=+r.estimate;t.peak=Math.max(t.peak||0,r.rate)
 }
}
function finish(t){
 t.hit=t.unclassified?null:pct(t.input,t.cached);
 t.speed=t.ms?one(t.out*1000/t.ms):null;t.peak=one(t.peak);
 if(t.unclassified){t.input=null;t.cached=null;t.output=null}
 return t;
}
export function report(set,opt={}){
 const start=set.range===10?set.from:set.from||set.items.at(-1)?.at||set.to-1000,end=Math.max(set.to,start+1),span=end-start;
 const source=bound(opt.source,4),which=bound(opt.model,2000),useEstimate=opt.estimate!==false;
 const sourceItems=set.items.filter(r=>!source||r.source===source);
 const names=[...new Set(sourceItems.map(r=>r.model))].sort();
 const validModel=which<=names.length?which:0;
 const all=validModel?sourceItems.filter(r=>r.model===names[validModel-1]):sourceItems;
 const models=new Map(),chats=new Set(),sum=make(),spark=Array.from({length:32},make);
 const projects=new Map(),nameFor=r=>displayProject(set.origins?.get(r.chat),opt.mask);
 const heat=Array.from({length:7*42},()=>({n:0,tok:0}));
 const step=Math.max(1,span/heat.length);
 const allRates=[];
 for(const r of all){
  const project=nameFor(r);
  if(!projects.has(project))projects.set(project,{...make(),name:project});
  add(projects.get(project),r,useEstimate);
  if(!models.has(r.model))models.set(r.model,{...make(),name:r.model,index:names.indexOf(r.model)+1,health:Array(32).fill(0)});
  const model=models.get(r.model);const k=Math.min(31,Math.max(0,Math.floor((r.at-start)*32/span)));
  add(sum,r,useEstimate);add(model,r,useEstimate);add(spark[k],r,useEstimate);
  model.health[k]=Math.max(model.health[k],r.kind==='error'?3:r.kind==='retry'?2:1);
  if(r.kind==='usage'){
   chats.add(r.chat);let b=heat[Math.max(0,Math.min(heat.length-1,Math.floor((r.at-start)/step)))];b.n++;b.tok+=r.total;
   if(r.ms>0&&(useEstimate||!r.estimate))allRates.push({output:r.output,duration:r.ms,tps:r.output*1000/r.ms});
  }
 }
 const weighted=summarizeSpeedSamples(allRates);
 finish(sum);sum.speed=one(weighted.avgTps);sum.peak=one(weighted.peakTps);
 const startBucket=bound(opt.bucket,294),filter=bound(opt.filter,3);
 let events=all.filter(r=>!startBucket||Math.min(293,Math.floor((r.at-start)/step))===startBucket-1);
 if(opt.errors)events=events.filter(r=>r.kind!=='usage');
 else if(filter===1)events=events.filter(r=>r.kind==='usage'&&r.input>0&&r.cached!=null&&r.cached/r.input<.5);
 else if(filter===2)events=events.filter(r=>r.kind==='usage'&&r.ms>0&&(useEstimate||!r.estimate));
 else if(filter===3)events=events.filter(r=>r.kind==='usage'&&r.output>0&&r.think>0);
 if(opt.reverse)events=[...events].reverse();
 const per=bound(opt.take,25,10)||10,pages=Math.max(1,Math.ceil(events.length/per)),page=Math.min(pages-1,bound(opt.page,1000000));
 const lines=events.slice(page*per,(page+1)*per).map(r=>({time:dt(r.at),name:r.model,source:r.source,kind:r.kind,project:nameFor(r),
  total:r.total,input:r.input,cached:r.cached,output:r.output,think:r.think,hit:pct(r.input,r.cached),rate:useEstimate||!r.estimate?one(r.rate):null,
  ms:useEstimate||!r.estimate?r.ms:null,estimated:r.estimate}));
 const stamp=t=>span>172800000?dt(t,false):new Date(t).toTimeString().slice(0,5);
 heat.forEach((h,i)=>{h.caption=stamp(start+i*step)+' – '+stamp(Math.min(end,start+(i+1)*step))});
 const rank=[...models.values()].map(finish).sort((a,b)=>b.total-a.total);
 return {ok:true,range:set.range,source,model:validModel,from:dt(start,false),until:dt(end,false),asOf:dt(set.now).slice(-8),
  missing:set.missing,empty:set.empty,broken:set.broken,sessions:chats.size,sum,models:rank,names,series:spark.map(finish),
  projects:[...projects.values()].map(finish).sort((a,b)=>b.total-a.total),heat,ticks:[0,.25,.5,.75,1].map(x=>stamp(start+span*x)),rows:lines,page,pages,events:events.length};
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 const out=v=>process.stdout.write(JSON.stringify(v)+'\n');
 const rl=createInterface({input:process.stdin,crlfDelay:Infinity});
 for await(const text of rl){
  if(text==='quit')break;
  try{
   if(text.length>1200)throw Error('invalid');const opt=JSON.parse(text.replace(/^\ufeff/,''));
   const set=loadSet(opt,Date.now(),opt.progress?out:()=>{});out(report(set,opt))
  }catch(e){out({ok:false,error:['NO_INDEX','NO_THREAD','MULTI_SCOPE','NO_WEEK','INVALID_DATE'].includes(e?.message)?e.message:'READ_ERROR'})}
 }
}

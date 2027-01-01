// Local quota page. No startup scan, network client, credential store or persistent cache.
import fs from 'node:fs';
import path from 'node:path';
import {setImmediate as yieldTurn} from 'node:timers/promises';
import {approvedFile,dbFor,readFileEvents,rowsFrom} from './meter.mjs';
import {currentScope} from './conversations.mjs';
import {codexCost,rateFor} from './cost.mjs';
import {quotaSnapshot,observePlan,applicable,visitQuotaTail} from './indicators.mjs';

const WEEK=10080*60000,TAIL=512*1024,MAX_POINTS=120;
const MAX_FILES=1536,MAX_BYTES=4*1024**3;
const num=n=>Number.isSafeInteger(n)&&n>=0;
const empty=()=>({plan:null,asOf:null,groups:[{label:'Codex',weekly:null,short:null}]});
const homeDir=()=>path.resolve(process.env.CODEX_HOME||path.join(process.env.USERPROFILE||process.env.HOME,'.codex'));
const home=homeDir();

// Only use indexed local files in a single identified scope. The scope is rechecked
// after the asynchronous stages, never handed to the renderer.
function candidates(from,now,quick){
 const db=dbFor('state_5');
 if(!db)return [];
 try{
  db.exec('BEGIN');
  const scopes=db.prepare('SELECT 1 FROM threads WHERE creator_account_id IS NOT NULL AND creator_user_id IS NOT NULL GROUP BY creator_account_id,creator_user_id LIMIT 2').all();
  if(scopes.length!==1)return [];
  const current=process.env.CODEX_THREAD_ID;
  if(current&&!db.prepare('SELECT 1 FROM threads WHERE id=? AND length(trim(creator_account_id))>0 AND length(trim(creator_user_id))>0').get(current))return [];
  const source=quick?"AND source IN ('appServer','vscode','cli','exec')":'';
  const tokens=!quick&&db.prepare('PRAGMA table_info(threads)').all().some(c=>c.name==='tokens_used')?'tokens_used':'NULL AS tokens_used';
  return db.prepare('SELECT id,rollout_path,created_at_ms,updated_at_ms,'+tokens+' FROM threads WHERE creator_account_id IS NOT NULL AND creator_user_id IS NOT NULL '+
   "AND length(trim(creator_account_id))>0 AND length(trim(creator_user_id))>0 "+source+
   ' AND (updated_at_ms>=? OR created_at_ms>=?) AND (created_at_ms IS NULL OR created_at_ms<=?) ORDER BY updated_at_ms DESC LIMIT ?')
   .all(from,from,now,quick?24:MAX_FILES+1);
 }finally{db.close()}
}
function localFile(row,allowCompressed=false){
 const file=approvedFile(row.rollout_path);
 if(!file||!allowCompressed&&file.endsWith('.zst'))return null;
 const rel=path.relative(fs.realpathSync.native(home),file);
 if(!/^(?:sessions|archived_sessions)[\\/]/i.test(rel)||!fs.lstatSync(file).isFile())return null;
 return file;
}
function safeId(id){
 return typeof id==='string'&&/^[a-z][a-z0-9_.-]{0,62}$/i.test(id)&&
  !/(?:^sk-|^gh[pousr]_|^github[._-]|[a-f0-9]{18,}|[0-9]{10,}|password|secret|token|bearer)/i.test(id);
}
function collect(index,limits,at,now){
 const id=limits?.limit_id;
 if(!safeId(id))return;
 const sample=quotaSnapshot(limits,at,now);
 if(!sample)return;
 if(!index.has(id)){
  if(index.size>=16&&id!=='codex')return;
  index.set(id,{weekly:new Map(),short:new Map(),evidence:{}});
 }
 const history=index.get(id);
 observePlan(history.evidence,sample);
 for(const key of ['primary','secondary']){
  const value=sample[key];if(!value)continue;
  const {mins,reset,remaining}=value,used=limits[key].used_percent;
  const records=history[mins===300?'short':'weekly'],prior=records.get(at);
  if(prior===null||prior&&(prior.reset!==reset||prior.remaining!==remaining)){
   records.set(at,null);continue;
  }
  records.set(at,{reset,remaining,used});
 }
}
function windowData(history,mins,basis){
 if(!history.size)return null;
 const sorted=[...history.keys()].sort((a,b)=>a-b),at=sorted.at(-1),latest=history.get(at);
 if(!latest)return null;
 const points=sorted.filter(t=>history.get(t)?.reset===latest.reset)
  .map(t=>({at:t,remaining:history.get(t).remaining}));
 // Detect a >=15 percentage point recovery on consecutive raw observations.
 // Keep the full cycle intact below for the stricter estimate checks.
 let first=0;
 for(let i=1;i<points.length;i++){
  if(points[i].remaining-points[i-1].remaining>=15-1e-7)first=i;
 }
 const sampleCount=points.length-first;
 // Both endpoints and the real sample count survive the chart's vertex limit.
 const chart=sampleCount>MAX_POINTS?Array.from({length:MAX_POINTS},(_,i)=>
  points[first+Math.round(i*(sampleCount-1)/(MAX_POINTS-1))]):points.slice(first);
 const window={remaining:latest.remaining,reset:latest.reset,mins,tokens:null,costUsd:null,estimateTokens:null,estimateUsd:null,sampleCount,points:chart};
 // Match AGY's minimum of 1% spent. A moving reset or an increase in
 // remaining quota cannot safely be extrapolated as a continuous cycle.
 if(latest.used>=1&&latest.used<=100&&points.length===sorted.length&&
    points.every((p,i)=>!i||p.remaining<=points[i-1].remaining))basis.set(window,{at,fraction:latest.used/100});
 return window;
}
function summarize(index,basis){
 const result=empty(),main=index.get('codex')?.evidence;
 result.plan=main?.plan??null;
 for(const [id,history] of index){
  for(const key of ['weekly','short']){
   const mins=key==='weekly'?10080:300;
   // A separate limit ID can never override the main subscription or supply
   // a percentage for it. Only keep points from the applicable plan period.
   for(const at of history[key].keys()){
    if(!applicable(main,mins,at)||!applicable(history.evidence,mins,at))history[key].delete(at);
   }
  }
  const weekly=windowData(history.weekly,10080,basis),short=windowData(history.short,300,basis);
  if(!weekly&&!short)continue;
  if(id==='codex')Object.assign(result.groups[0],{weekly,short});
  else result.groups.push({label:id,weekly,short});
  result.asOf=Math.max(result.asOf||0,weekly?.points.at(-1).at||0,short?.points.at(-1).at||0);
 }
 return result;
}
function addUsage(target,row,rates){
 if(!num(row.total)||!num(target.total+row.total)){target.invalid=true;return}
 target.latest=Math.max(target.latest,row.at);
 target.total+=row.total;target.count++;
 if(target.cost===null)return;
 const {model,input,cached,output}=row,write=row.cacheWrite??row.write??0;
 if(!model||![input,cached,output,write].every(num)||input<cached||input+output!==row.total||write>input-cached){
  target.cost=null;return;
 }
 try{
  if(!rates.has(model))rates.set(model,rateFor(model));
  const cost=codexCost({model,inputTokens:input-cached,cacheReadTokens:cached,outputTokens:output,cacheWriteTokens:write},[rates.get(model)]);
  if(!Number.isFinite(cost)||cost<0)target.cost=null;
  else target.cost+=cost;
 }catch{target.cost=null}
}
async function enrich(result,now,scope,ready,basis){
 // General usage rows have no authoritative attribution to extra limit IDs.
 // Do not count the same requests against every group, or guess their owner.
 if(result.groups.length!==1)return;
 const group=result.groups[0],rates=new Map();
 const windows=[group.weekly,group.short].filter(Boolean).map(view=>({
  view,start:view.reset-view.mins*60000,total:0,count:0,cost:0,latest:0,invalid:false
 }));
 if(!windows.length)return;
 const start=Math.min(...windows.map(w=>w.start));
 function accept(row){
  if(!Number.isSafeInteger(row.at)||row.at>now||row.at<start)return;
  for(const w of windows)if(row.at>=w.start&&row.at<w.view.reset)addUsage(w,row,rates);
 }
 if(ready){
  if(ready.scope!==scope||!Array.isArray(ready.items)||ready.missing!==0||ready.broken!==0||
     !num(ready.from)||ready.from>start||!num(ready.to)||ready.to<result.asOf||ready.items.length>200000)return;
  for(const row of ready.items)if(row.kind==='usage')accept(row);
 }else{
  const files=candidates(start,now,false);
  if(!files.length||files.length>MAX_FILES)return;
  const seen=new Set(),jobs=[];let bytes=0,compressed=0;
  function incomplete(last){
   for(const w of windows)if(!num(last)||last>=w.start)w.invalid=true;
  }
  for(const row of files){
   const file=localFile(row,true);
   const last=num(row.updated_at_ms)?Math.max(row.updated_at_ms,row.created_at_ms??0):null;
   if(!file){if(row.tokens_used!==0)incomplete(last);continue}
   if(seen.has(file))return;
   seen.add(file);
   const size=fs.statSync(file).size;
   if(size>512*1024**2||(bytes+=size)>MAX_BYTES||file.endsWith('.zst')&&(compressed+=size)>64*1024**2){
    incomplete(last);continue;
   }
   jobs.push({file,id:row.id,size,last});
  }
  const deadline=Date.now()+10000;
  for(let i=0;i<jobs.length;i++){
   if(i%8===0)await yieldTurn();
   if(Date.now()>deadline||i%32===0&&currentScope()!==scope)return;
   const {file,id,size,last}=jobs[i];
   try{
    const state=readFileEvents(file,id,new Map());
    if(state.broken||state.lastSize<size){incomplete(last);continue}
    for(const row of rowsFrom(state,now,start))accept(row);
   }catch{incomplete(last)}
  }
 }
 for(const w of windows){
  if(!w.count||w.invalid)continue;
  w.view.tokens=w.total;w.view.costUsd=w.cost;
  const ref=basis.get(w.view);
  if(!ref||w.count<3||w.total<=0||w.latest>ref.at)continue;
  const projected=w.total/ref.fraction;
  if(projected<=Number.MAX_SAFE_INTEGER)w.view.estimateTokens=projected;
  if(w.cost>0&&Number.isFinite(w.cost/ref.fraction))w.view.estimateUsd=w.cost/ref.fraction;
 }
}
export async function quotaOverview(options={}){
 const now=Date.now(),thread=process.env.CODEX_THREAD_ID;
 try{
  if(home!==homeDir()||home.startsWith('\\\\')||!fs.lstatSync(path.join(home,'state_5.sqlite')).isFile())return empty();
  const scope=currentScope(),index=new Map(),seen=new Set();
  let tail;
  for(const row of candidates(now-WEEK,now,true)){
   try{
    const file=localFile(row);if(!file||seen.has(file))continue;
    seen.add(file);tail??=Buffer.allocUnsafe(TAIL);
    visitQuotaTail(file,row.id,(p,at)=>collect(index,p.rate_limits,at,now),tail);
   }catch{/* Other same-scope files may still contain usable observations. */}
  }
  const basis=new Map(),result=summarize(index,basis);
  if(currentScope()!==scope)return empty();
  if(options?.enrich===true&&result.asOf!=null){
   try{await enrich(result,now,scope,options.set,basis)}catch{/* Keep percentages even when the usage ledger is incomplete. */}
  }
  if(home!==homeDir()||thread!==process.env.CODEX_THREAD_ID||currentScope()!==scope)return empty();
  if(options?.enrich===true&&result.groups.some(g=>[g.weekly,g.short].some(w=>w&&w.reset<=Date.now())))return quotaOverview();
  return result;
 }catch{return empty()}
}

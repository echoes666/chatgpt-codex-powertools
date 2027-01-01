// Local quota page. No startup scan, network client, credential store or persistent cache.
import fs from 'node:fs';
import path from 'node:path';
import {setImmediate as yieldTurn} from 'node:timers/promises';
import {approvedFile,dbFor,fresh,lineEvent,rowsFrom} from './meter.mjs';
import {parseResponseUsage} from './usage-core.mjs';
import {createHmac,hash,randomBytes} from 'node:crypto';
import {createZstdDecompress} from 'node:zlib';
import {currentScope} from './conversations.mjs';
import {codexCost,rateFor} from './cost.mjs';
import {quotaSnapshot,observePlan,applicable,visitQuotaTail} from './indicators.mjs';

const WEEK=10080*60000,TAIL=512*1024,MAX_POINTS=120;
const MAX_FILES=1536,MAX_CANDIDATES=MAX_FILES*2,MAX_BYTES=4*1024**3;
const HISTORY_WEEKS=10,HISTORY_FILES=MAX_FILES*6,HISTORY_ROWS=240000;
const num=n=>Number.isSafeInteger(n)&&n>=0;
const empty=()=>({plan:null,asOf:null,groups:[{label:'Codex',weekly:null,short:null}]});
const homeDir=()=>path.resolve(process.env.CODEX_HOME||path.join(process.env.USERPROFILE||process.env.HOME,'.codex'));
const home=homeDir();

// Some indexes retain Unix seconds in legacy columns while their millisecond
// fields are empty. Treat the end of a coarse second as an inclusive upper
// bound for a possible gap. Actual observations still require event timestamps.
function timeColumn(db,columns,name){
 const ms=name+'_ms',value=columns.has(ms)?ms:'NULL';
 // Keep ordinary range scans and ordering on their native indexes. Only a
 // legacy row needs a conversion expression that would disable those indexes.
 if(columns.has(ms)&&!db.prepare('SELECT 1 FROM threads WHERE ('+ms+' IS NULL OR '+ms+' BETWEEN 0 AND 9999999999) '+
  'AND creator_account_id IS NOT NULL AND creator_user_id IS NOT NULL LIMIT 1').get())return ms;
 const raw=columns.has(name)?'coalesce(nullif('+value+',0),'+name+')':value;
 const tail=name==='updated_at'?'+999':'';
 return 'CASE WHEN '+raw+' BETWEEN 1000000000 AND 9999999999 THEN '+raw+'*1000'+tail+' ELSE '+raw+' END AS '+ms;
}
// Only use indexed local files in a single identified scope. The scope is rechecked
// after the asynchronous stages, never handed to the renderer.
function candidates(from,now,quick,history=false){
 const db=dbFor('state_5');
 if(!db)return [];
 try{
  db.exec('BEGIN');
  const scopes=db.prepare('SELECT 1 FROM threads WHERE creator_account_id IS NOT NULL AND creator_user_id IS NOT NULL GROUP BY creator_account_id,creator_user_id LIMIT 2').all();
  if(scopes.length!==1)return [];
  const current=process.env.CODEX_THREAD_ID;
  if(current&&!db.prepare('SELECT 1 FROM threads WHERE id=? AND length(trim(creator_account_id))>0 AND length(trim(creator_user_id))>0').get(current))return [];
  const source=quick?"AND source IN ('appServer','vscode','cli','exec')":'';
  const columns=new Set(db.prepare('PRAGMA table_info(threads)').all().map(c=>c.name));
  const tokens=!quick&&columns.has('tokens_used')?'tokens_used':'NULL AS tokens_used';
  const times=['created_at','updated_at'].map(name=>timeColumn(db,columns,name)).join(',');
  // History is scanned newest to oldest. A budget cut can then be limited to
  // the unvisited past, without invalidating a fully covered recent period.
  const order=history?'max(coalesce(created_at_ms,0),coalesce(updated_at_ms,0)) DESC,':
   tokens==='tokens_used'?'CASE WHEN tokens_used=0 THEN 1 ELSE 0 END,':'';
  const select='SELECT id,rollout_path,'+times+','+tokens+' FROM threads WHERE ';
  const owned='creator_account_id IS NOT NULL AND creator_user_id IS NOT NULL AND length(trim(creator_account_id))>0 AND length(trim(creator_user_id))>0 '+source;
  const dates='(updated_at_ms>=? OR created_at_ms>=?) AND (created_at_ms IS NULL OR created_at_ms<=?)';
  const sql=times==='created_at_ms,updated_at_ms'?select+dates+' AND '+owned:
   'SELECT id,rollout_path,created_at_ms,updated_at_ms,tokens_used FROM ('+select+owned+') WHERE '+dates;
  return db.prepare(sql+' ORDER BY '+order+'updated_at_ms DESC, id LIMIT ?')
   .all(from,from,now,history?2*HISTORY_FILES+1:quick?MAX_FILES+1:MAX_CANDIDATES+1);
 }finally{db.close()}
}
function localFile(row,allowCompressed=false){
 let file=approvedFile(row.rollout_path);
 if(!file||!allowCompressed&&file.endsWith('.zst'))return null;
 // An empty placeholder can coexist with its compressed sibling during
 // archival. Never merge two files or replace a non-empty active log.
 let before=fs.lstatSync(file);
 if(allowCompressed&&before.isFile()&&!before.size){
  const sibling=file.endsWith('.zst')?file.slice(0,-4):file+'.zst';
  if(approvedFile(sibling)===sibling){
   const alternate=fs.lstatSync(sibling);
   if(alternate.isFile()&&alternate.size){file=sibling;before=alternate}
  }
 }
 const rel=path.relative(fs.realpathSync.native(home),file);
 if(!/^(?:sessions|archived_sessions)[\\/]/i.test(rel)||!before.isFile())return null;
 return {file,before};
}
// NTFS file identifiers need not fit in a JavaScript Number. Distinct files
// with rounded IDs must not be mistaken for hard links to the same ledger.
function fileIdentity(file,s){
 if(!s.ino)return file;
 if(Number.isSafeInteger(s.ino)&&Number.isSafeInteger(s.dev))return s.dev+':'+s.ino;
 const exact=fs.statSync(file,{bigint:true});
 if(typeof exact.ino!=='bigint'||Number(exact.ino)!==s.ino||Number(exact.dev)!==s.dev||
    Number(exact.size)!==s.size)throw Error('FILE_CHANGED');
 return exact.dev+':'+exact.ino;
}
function stableRead(file,identity,before,after){
 if(fileIdentity(file,after)!==identity||after.birthtimeMs!==before.birthtimeMs||after.size<before.size)return false;
 // The read is bounded at the original length of a live, append-only log.
 // For an equal-length rewrite a restored mtime does not prove continuity.
 if(after.size>before.size)return !file.endsWith('.zst');
 return after.mtimeMs===before.mtimeMs&&after.ctimeMs===before.ctimeMs;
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
 const window={remaining:latest.remaining,reset:latest.reset,mins,...emptyLedger(),sampleCount,points:chart};
 // Match AGY's minimum of 1% spent. A moving reset or an increase in
 // remaining quota cannot safely be extrapolated as a continuous cycle.
 const consistent=latest.used>=1&&latest.used<=100&&points.length===sorted.length&&
  sorted.every(t=>history.get(t).used<=100);
 const stable=consistent&&points.every((p,i)=>!i||p.remaining<=points[i-1].remaining);
 basis.set(window,{at,fraction:latest.used/100,low:latest.used<1,stable,
  segment:consistent&&!stable?segmentFor(points):null});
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
// Bind two queries without sending account identifiers, thread IDs or a reusable
// identity token to the view. The process secret dies when the suite closes.
const ticketKey=randomBytes(32);
function snapshotId(scope,thread,index,result){
 const h=createHmac('sha256',ticketKey);
 h.update(JSON.stringify([scope,thread??null,result.plan,result.asOf]));
 for(const id of [...index.keys()].sort()){
  const info=index.get(id);
  h.update(JSON.stringify([id,info.evidence]));
  for(const key of ['weekly','short']){
   h.update(key);
   for(const at of [...info[key].keys()].sort((a,b)=>a-b)){
    const record=info[key].get(at);
    h.update(JSON.stringify([at,record?.reset,record?.used]));
   }
  }
 }
 return h.digest('hex').slice(0,24);
}
function emptyLedger(){
 return {tokens:null,costUsd:null,estimateTokens:null,estimateUsd:null,
  observedTokens:null,pricedUsd:null,requests:0,pricedRequests:0,
  partialUsage:false,partialPrice:false,estimateReason:'pending',
  segmentEstimateTokens:null,segmentEstimateUsd:null,segmentRequests:null,
  segmentUsedPercent:null,segmentStart:null,segmentEnd:null};
}
// Only consider recovery after the last small reversal. Drop the entire prefix,
// including the reading at which the previous consumption high was reached.
function segmentFor(points){
 let low=100,recovered=0,anchor=-1,spendingSteps=0;
 for(let i=0;i<points.length;i++){
  const {remaining:p}=points[i];
  if(i&&p>points[i-1].remaining){
   if(p-low>=15-1e-7)return null;
   recovered=low;anchor=-1;spendingSteps=0;
  }else if(anchor>=0&&p<points[i-1].remaining){
   if(points[i-1].remaining-p>=15-1e-7)return null;
   spendingSteps++;
  }
  if(i&&anchor<0&&recovered>0&&p<=recovered&&p<=points[i-1].remaining)anchor=i;
  low=Math.min(low,p);
 }
 if(anchor<0||spendingSteps<2)return null;
 const end=points.at(-1),begin=points[anchor],used=Number((begin.remaining-end.remaining).toFixed(6));
 if(used<1||used>100||end.at<=begin.at)return null;
 return {start:begin.at,end:end.at,used};
}
// Never rely on an absent or fallback timestamp key to merge different threads.
function rowId(row){
 const id=row.responseId??row.response_id;
 return typeof id==='string'&&id.length>0&&id.length<=256?id:null;
}
function price(row,rates){
 const {model,input,cached,output}=row,write=row.cacheWrite??row.write??0;
 if(!model||![input,cached,output,write].every(num)||input<cached||input+output!==row.total||write>input-cached)return null;
 try{
  if(!rates.has(model))rates.set(model,rateFor(model));
  const cost=codexCost({model,inputTokens:input-cached,cacheReadTokens:cached,outputTokens:output,cacheWriteTokens:write},[rates.get(model)]);
  return Number.isFinite(cost)&&cost>=0?cost:null;
 }catch{return null}
}
function tally(t,row,fee){
 if(!num(t.total+row.total)){t.invalid=true;return}
 t.latest=Math.max(t.latest,row.at);
 t.total+=row.total;t.count++;
 if(fee!==null&&Number.isFinite(t.cost+fee)){t.cost+=fee;t.priced++}
}
const totals=()=>({total:0,count:0,priced:0,cost:0,latest:0,invalid:false});
function finalize(w){
 const v=w.view,ref=w.ref;
 v.requests=w.count;v.pricedRequests=w.priced;
 v.partialUsage=w.invalid;v.partialPrice=w.priced<w.count;
 if(w.count)v.observedTokens=w.total;
 if(w.priced)v.pricedUsd=w.cost;
 if(w.invalid)return 'incomplete';
 if(!w.count)return 'no_usage';
 v.tokens=w.total;
 if(!v.partialPrice)v.costUsd=w.cost;
 if(ref?.low)return 'below_threshold';
 if(!ref?.stable){
  const seg=ref?.segment,s=w.segment;
  if(!seg||!s||v.partialPrice||s.invalid||s.count<3||s.priced!==s.count||
     !s.total||!s.cost||w.latest>ref.at)return 'unstable';
  const share=seg.used/100,capacity=s.total/share,usd=s.cost/share;
  // The separate segment estimate cannot contradict already observed billable usage.
  if(!Number.isFinite(capacity)||capacity>Number.MAX_SAFE_INTEGER||!Number.isFinite(usd)||
     capacity*ref.fraction<w.total*(1-1e-12)||usd*ref.fraction<w.cost*(1-1e-12))return 'unstable';
  Object.assign(v,{segmentEstimateTokens:capacity,segmentEstimateUsd:usd,segmentRequests:s.count,
   segmentStart:seg.start,segmentEnd:seg.end,segmentUsedPercent:seg.used});
  return 'stable_segment';
 }
 if(w.latest>ref.at)return 'after_snapshot';
 if(w.count<3)return 'too_few';
 const projected=w.total/ref.fraction;
 if(!Number.isFinite(projected)||projected>Number.MAX_SAFE_INTEGER)return 'unstable';
 v.estimateTokens=projected;
 if(v.partialPrice||!(w.cost>0)||!Number.isFinite(w.cost/ref.fraction))return 'unpriced';
 v.estimateUsd=w.cost/ref.fraction;
 return 'ok';
}
// Keep one bounded, process-only set of verified current-week file results.
// Never keep source text, paths, thread IDs, or direct response IDs. A new read
// still checks the scope, index, canonical paths, file stamps and all size caps.
const CACHE_UNITS=160000,CACHE_TTL=300000,nonce=ticketKey.toString('hex');
let weeklyFiles=null;
function stamp(file,id,s,identity){
 if(!s.ino||![s.dev,s.ino,s.birthtimeMs,s.ctimeMs,s.mtimeMs,s.size].every(Number.isFinite))return null;
 return hash('sha256',nonce+JSON.stringify([file,id,identity,s.birthtimeMs,s.ctimeMs,s.mtimeMs,s.size]));
}
function reuseLedger(scope,key,now,budget){
 if(!key||!scope||weeklyFiles?.scope!==scope)return null;
 const saved=weeklyFiles.files.get(key);
 if(!saved||now<saved.at||now-saved.at>=CACHE_TTL||saved.oldest<now-WEEK*HISTORY_WEEKS)return null;
 budget.bytes+=saved.bytes;
 return saved;
}
async function checkpoint(budget){
 if(budget.signal?.aborted)throw Error('CANCELLED');
 if(Date.now()-budget.lastYield>=6){
  await yieldTurn();budget.lastYield=Date.now();
  if(budget.signal?.aborted)throw Error('CANCELLED');
 }
}
// Parse only the event envelopes needed by the ledger. The shared parser
// reconciles record + token_count mirrors. Check the owner before feeding it
// task/snapshot events and retain explicit response IDs only for deduplication.
async function scanLedger(file,id,size,now,start,budget,history=false){
 const state=fresh(id),maxLine=65536;
 const from=Math.max(0,now-WEEK*HISTORY_WEEKS),before=budget.bytes;
 let foreign=false,otherGroup=false,cacheable=!history&&!!budget.cache;
 let oldest=now;
 const samples=[],unassigned=[];
 const ingest=bytes=>{
  const head=bytes.toString('latin1',0,Math.min(420,bytes.length));
  const kind=/"type"\s*:\s*"([^"]+)"/.exec(head)?.[1];
  if(kind!=='token_usage_record'&&!(kind==='event_msg'&&/"type"\s*:\s*"(?:token_count|task_started)"/.test(head)))return;
  if(bytes.length>maxLine){state.broken++;return}
  let entry;try{entry=JSON.parse(bytes)}catch{state.broken++;return}
  const p=entry?.payload;
  const record=entry?.type==='token_usage_record',task=p?.type==='task_started';
  if(!record&&(!p||entry.type!=='event_msg'||!task&&p.type!=='token_count'))return;
  const owner=p?.thread_id??p?.threadId;
  if(owner!=null&&owner!==id){foreign=true;return}
  if(owner===id)foreign=false;
  if(foreign){
   // A replay followed by an ownerless usage event cannot establish which
   // thread paid for that event. Keep it out of both ledgers. Also exclude
   // the affected historical drop so it cannot depress a capacity estimate.
   if(record||p?.info?.last_token_usage||p?.tokenUsage?.last){
    cacheable=false;
    if(history){
     const at=Date.parse(entry.timestamp);
     if(!num(at)){state.broken++;return}
     if(at>=from&&at<=now){
      if(state.events.length+samples.length+unassigned.length>=HISTORY_ROWS)throw Error('HISTORY_LIMIT');
      unassigned.push({from:at,to:at+1,uncertain:true});
     }
    }
   }
   return;
  }
  // Reuse the parsed envelope. Re-decoding dense response logs through
  // lineEvent would parse every JSON object and timestamp a second time.
  const response=record?parseResponseUsage(null,entry):null;
  const time=record?response?.timestamp:Date.parse(entry.timestamp);
  if(!Number.isSafeInteger(time)){state.broken++;return}
  if(time>now)cacheable=false;
  const count=state.events.length+samples.length+unassigned.length;
  if(history&&count>=HISTORY_ROWS)throw Error('HISTORY_LIMIT');
  if(cacheable&&count>=CACHE_UNITS)cacheable=false;
  const limits=p?.type==='token_count'?(p.rate_limits??p.rateLimits):null;
  if(!history&&limits&&limits.limit_id!=='codex'&&safeId(limits.limit_id)){
   cacheable=false;
   const q=quotaSnapshot(limits,time,now);
   if(q?.primary||q?.secondary)otherGroup=true;
  }
  if((history||cacheable)&&limits&&time>=from&&time<=now){
   // A reset in the past must be valid at the time of that observation, not
   // at the time the page is opened. Never attach today's plan to an old row.
   const sample=quotaSnapshot(limits,time,time);
   for(const bucket of [sample?.primary,sample?.secondary]){
    if(!bucket)continue;
    if(limits.limit_id==='codex'){
     if(bucket.mins===10080){
      oldest=Math.min(oldest,time);
      samples.push({at:time,reset:bucket.reset,remaining:bucket.remaining,plan:sample.plan});
     }
    }else if(safeId(limits.limit_id)){
     unassigned.push({from:bucket.reset-bucket.mins*60000,to:bucket.reset});
    }
   }
   if(!p.info?.last_token_usage&&!p.tokenUsage?.last)return;
  }
  if(!record){lineEvent(state,bytes);return}
  if(response.threadId&&response.threadId!==state.id){state.foreign=true;state.dropSnapshot=true;return}
  state.foreign=false;state.dropSnapshot=false;
  state.turn=response.turnId||state.turn;
  const u=p.usage,input=u.input_tokens??u.inputTokens,cached=u.cached_input_tokens??u.cachedInputTokens;
  const write=u.cache_write_input_tokens??u.cacheWriteInputTokens;
  const model=typeof p.model==='string'&&/^[a-zA-Z0-9._ -]{1,72}$/.test(p.model)?p.model:'';
  state.events.push({kind:'record',key:response.key,at:time,turn:state.turn,model,total:response.total,
   input:num(input)?input:null,cached:num(cached)?cached:null,output:response.outputTokens,
   reasoning:response.reasoningOutputTokens,cacheWrite:num(write)?write:0,responseId:rowId(p),
   speedTier:['standard','priority'].includes(p.service_tier)?p.service_tier:undefined});
  state.prev=time;state.start=0;state.pending=false;
 };
 let carry=Buffer.alloc(0);
 const consume=async chunk=>{
  let pos=0,lines=0;
  const join=part=>{
   if(!carry.length)return part;
   if(carry.length>maxLine)return carry;
   return Buffer.concat([carry,part.subarray(0,maxLine+1-carry.length)]);
  };
  while(pos<chunk.length){
   const end=chunk.indexOf(10,pos);
   if(end<0){carry=Buffer.from(join(chunk.subarray(pos,pos+maxLine+1)));break}
   ingest(join(chunk.subarray(pos,end)));
   if(carry.length)carry=Buffer.alloc(0);
   pos=end+1;
   if(++lines%256===0)await checkpoint(budget);
  }
 };
 try{await readLedgerFile(file,size,consume,budget,history)}catch(err){
  if(history||err.message!=='HISTORY_SHORT')throw err;
  state.broken++;
 }
 if(carry.length){if(file.endsWith('.zst'))ingest(carry);else state.broken++}
 await checkpoint(budget);
 // A conflicting mirror is not safe evidence for a full-cycle estimate.
 const identifiers=new Map(),cutoff=cacheable?from:start;
 let ordered=true;
 for(let i=0;i<state.events.length;i++){
  if(i%1024===0)await checkpoint(budget);
  const row=state.events[i];
  if(!row.responseId){ordered=false;continue}
  const earlier=identifiers.get(row.responseId);
  if(earlier||row.responseId!==row.key||row.at<cutoff||row.at>now||
     i&&row.at<=state.events[i-1].at)ordered=false;
  if(earlier&&!sameUsage(earlier,row))state.broken++;
  else identifiers.set(row.responseId,row);
 }
 await checkpoint(budget);
 // Only an already-ordered set of unique, in-range response records is
 // identical to its reconciled result. Mirrors always use the full reconciler.
 const rows=ordered?state.events:rowsFrom(state,now,cutoff);
 if(rows.length)oldest=Math.min(oldest,rows[0].at);
 for(let i=0;i<rows.length;i++){
  if(i%512===0)await checkpoint(budget);
  const r=rows[i],responseId=r.responseId?hash('sha256',nonce+r.responseId):null;
  rows[i]={responseId,at:r.at,model:r.model,total:r.total,input:r.input,cached:r.cached,
   output:r.output,cacheWrite:r.cacheWrite??r.write??0,speedTier:r.speedTier};
 }
 return {rows,broken:!!state.broken,otherGroup,samples,unassigned,cacheable,
  at:now,oldest,bytes:budget.bytes-before};
}
function sameUsage(a,b){
 return ['at','total','input','output','cached','model'].every(k=>a[k]===b[k])&&
  (a.cacheWrite??a.write??0)===(b.cacheWrite??b.write??0);
}
async function enrich(result,now,scope,ready,basis,signal){
 const views=result.groups.flatMap(group=>[group.weekly,group.short].filter(Boolean));
 const reject=reason=>{for(const view of views){
  view.estimateReason=reason;
  if(reason==='incomplete')view.partialUsage=true;
 }};
 if(result.groups.length!==1)return reject('multiple_groups');
 if(!views.length)return;
 const windows=views.map(view=>{
  const ref=basis.get(view);
  return {view,start:view.reset-view.mins*60000,...totals(),ref,segment:ref?.segment?totals():null};
 });
 const start=Math.min(...windows.map(w=>w.start));
 const budget={bytes:0,lastYield:Date.now(),signal,cache:result.historyScopeId};
 const rates=new Map(),seenRows=new Map();
 function incomplete(last){
  for(const w of windows)if(!num(last)||last>=w.start)w.invalid=true;
 }
 function accept(row){
  if(!num(row.at)){incomplete();return}
  if(row.at>now||row.at<start)return;
  if(!num(row.total)){incomplete(row.at);return}
  if(!row.total)return;
  const id=rowId(row);
  if(id){
   if(seenRows.has(id)){
    const earlier=seenRows.get(id);
    if(!sameUsage(earlier,row))incomplete(Math.max(earlier.at,row.at));
    return;
   }
   if(seenRows.size>=200000){incomplete();return}
   seenRows.set(id,row);
  }
  const fee=price(row,rates);
  for(const w of windows)if(row.at>=w.start&&row.at<w.view.reset){
   tally(w,row,fee);
   const seg=w.ref?.segment;
   if(seg&&row.at>seg.start&&row.at<=seg.end)tally(w.segment,row,fee);
  }
 }
 if(ready!=null){
  if(ready.scope!==scope||ready.range===0||!Array.isArray(ready.items)||!num(ready.missing)||!num(ready.broken)||
     !num(ready.from)||ready.from>start||!num(ready.to)||ready.to<result.asOf||ready.items.length>200000)return reject('incomplete');
  if(ready.missing||ready.broken)incomplete();
  for(let i=0;i<ready.items.length;i++){
   if(i%512===0)await checkpoint(budget);
   const row=ready.items[i];if(row?.kind==='usage')accept(row);
  }
 }else{
  const files=candidates(start,now,false);
  if(!files.length)return reject('incomplete');
  if(files.length>MAX_FILES)incomplete();
  const seen=new Set(),jobs=[],saved=new Map();let bytes=0,compressed=0,units=0;
  // Missing zero-use placeholders do not occupy a ledger read slot. Cap both
  // metadata and actual I/O independently and never project a capped period.
  for(const row of files.slice(0,MAX_CANDIDATES)){
   await checkpoint(budget);
   if(jobs.length>=MAX_FILES){incomplete();break}
   const last=num(row.updated_at_ms)?Math.max(row.updated_at_ms,row.created_at_ms??0):null;
   try{
    const local=localFile(row,true);
    if(!local){if(row.tokens_used!==0)incomplete(last);continue}
    const {file,before:stat}=local,size=stat.size;
    const key=fileIdentity(file,stat);
    if(seen.has(key)){incomplete(last);continue}
    seen.add(key);
    const archive=file.endsWith('.zst');
    if(size>512*1024**2||bytes+size>MAX_BYTES||archive&&compressed+size>64*1024**2){
     incomplete(last);continue;
    }
    if(size===0){if(row.tokens_used!==0)incomplete(last);continue}
    bytes+=size;if(archive)compressed+=size;
    jobs.push({file,id:row.id,size,last,stat,identity:key});
   }catch{incomplete(last)}
  }
  const deadline=Date.now()+10000;
  for(let i=0;i<jobs.length;i++){
   if(!i)await yieldTurn();
   await checkpoint(budget);
   if(i%32===0&&currentScope()!==scope)return reject('incomplete');
   if(Date.now()>deadline){incomplete();break}
   const {file,id,size,last,stat,identity}=jobs[i];
   try{
    const key=budget.cache&&stamp(file,id,stat,identity);
    const ledger=reuseLedger(budget.cache,key,now,budget)??await scanLedger(file,id,size,now,start,budget);
    if(ledger.otherGroup)return reject('multiple_groups');
    const after=fs.statSync(file);
    if(!stableRead(file,identity,stat,after)){incomplete(last);continue}
    if(ledger.broken)incomplete(last);
    else if(ledger.cacheable&&key&&stamp(file,id,after,identity)===key){
     const cost=ledger.rows.length*3+ledger.samples.length+1;
     if(units+cost<=CACHE_UNITS){units+=cost;saved.set(key,ledger)}
    }
    for(let j=0;j<ledger.rows.length;j++){
     if(j%512===0)await checkpoint(budget);
     accept(ledger.rows[j]);
    }
   }catch(err){if(signal?.aborted)throw err;incomplete(last)}
  }
  if(budget.cache)budget.next={scope:budget.cache,files:saved};
 }
 for(const w of windows)w.view.estimateReason=finalize(w);
 return budget.next;
}
// Both reads yield between chunks, including during archive decompression.
// The history pass additionally caps total expanded bytes and elapsed time.
async function readLedgerFile(file,size,consume,budget,history){
 async function check(){
  await checkpoint(budget);
  if(history&&(budget.bytes>16*1024**3||Date.now()>budget.deadline))throw Error('HISTORY_LIMIT');
 }
 const archive=file.endsWith('.zst');
 if(!archive){
  const fd=fs.openSync(file,'r');
  try{
   const chunk=budget.buffer??=Buffer.allocUnsafe(1024*1024);
   for(let pos=0;pos<size;){
    await check();
    const len=fs.readSync(fd,chunk,0,Math.min(chunk.length,size-pos),pos);
    if(!len)throw Error('HISTORY_SHORT');
    await consume(chunk.subarray(0,len));pos+=len;budget.bytes+=len;
   }
  }finally{fs.closeSync(fd)}
  return;
 }
 const input=fs.createReadStream(file,{start:0,end:size-1,highWaterMark:256*1024});
 const stream=createZstdDecompress({chunkSize:512*1024});
 const stop=()=>{input.destroy();stream.destroy()};
 budget.signal?.addEventListener('abort',stop,{once:true});
 input.on('error',error=>stream.destroy(error));input.pipe(stream);
 let bytes=0;
 try{
  for await(const chunk of stream){
   await check();
   bytes+=chunk.length;budget.bytes+=chunk.length;
   if(bytes>512*1024**2)throw Error('HISTORY_LIMIT');
   await consume(chunk);
  }
 }finally{
  budget.signal?.removeEventListener('abort',stop);
  stop();
 }
}
function mergeGaps(ranges){
 const sorted=ranges.sort((a,b)=>a.from-b.from||a.to-b.to),out=[];
 for(const range of sorted){
  const last=out.at(-1);
  if(last&&last.to>=range.from)last.to=Math.max(last.to,range.to);
  else out.push({...range});
 }
 return out;
}
// The quick view samples a small set of recent, uncompressed main threads.
// A full scan may find a later observation in an archive or a child thread.
// Preserve the authenticated quick ticket. Extend only its history, and only
// with evidence of the same plan and cycle. Clock drift cannot form a chain.
function historyHead(points,cutoff,plan,current,conflict){
 let observedThrough=cutoff,lo=current.reset,hi=lo,previous=current.remaining;
 let i=points.length-1;
 for(;i>=0&&points[i].at>cutoff;i--){
  const p=points[i];
  lo=Math.min(lo,p.reset);hi=Math.max(hi,p.reset);
  if(p.plan!==plan||hi-lo>=60000){conflict=true;break}
  observedThrough=Math.max(observedThrough,p.at);
 }
 if(!conflict&&hi!==lo){
  for(let j=i+1;j<points.length;j++){
   const p=points[j];
   // A replenishment next to a changed reset is not clock drift.
   if(p.remaining>previous+1){conflict=true;break}
   previous=p.remaining;
  }
 }
 if(conflict){
  while(points.length&&points.at(-1).at>cutoff)points.pop();
  return {observedThrough:points.at(-1)?.at??null,headStatus:'conflict'};
 }
 return {observedThrough,headStatus:observedThrough>cutoff?'newer_same_cycle':'aligned'};
}
async function loadHistory(result,scope,thread,now,signal){
 const {weeklyHistory}=await import('./indicators.mjs');
 const current=result.groups[0].weekly,from=Math.max(0,now-WEEK*HISTORY_WEEKS),to=now+1;
 const guard=()=>{
  if(signal?.aborted)throw Error('CANCELLED');
  if(home!==homeDir()||thread!==process.env.CODEX_THREAD_ID||currentScope()!==scope)throw Error('MULTI_SCOPE');
 };
 await yieldTurn();guard();
 const files=candidates(from,now,false,true);
 const samples=new Map(),entries=[],ids=new Map(),rates=new Map(),modelKeys=new Map(),filesSeen=new Set(),holes=[],unassigned=[];
 const budget={bytes:0,lastYield:Date.now(),signal,soft:now+10500,deadline:now+11500};
 const drift=new Map(),cutoff=current.points.at(-1).at;
 let sourceBytes=0,archives=0,opened=0,lastCheck=Date.now(),headConflict=false,anchorSeen=false;
 function gap(lo,hi,target=holes){
  const start=num(lo)?Math.max(from,lo):from,end=num(hi)?Math.min(to,hi):to;
  if(start<end)target.push({from:start,to:end});
 }
 function addSample(point){
  if(point.at===cutoff&&point.plan===result.plan&&point.reset===current.reset&&point.remaining===current.remaining)anchorSeen=true;
  const old=samples.get(point.at);
  if(old===null)return;
  if(old&&(old.remaining!==point.remaining||old.plan!==point.plan||Math.abs(old.reset-point.reset)>=60000)){
   if(point.at>=cutoff)headConflict=true;
   samples.set(point.at,null);gap(point.at,point.at+1);return;
  }
  if(old&&old.reset!==point.reset){
   drift.set(point.at+':'+point.reset,point);return;
  }
  samples.set(point.at,point);
 }
 function addRow(row){
  if(!num(row.at)||row.at<from||row.at>=to)return;
  if(!num(row.total)){gap(row.at,row.at+1);return}
  if(!row.total)return;
  const id=rowId(row),prev=id?ids.get(id):null;
  if(prev){
   if(!sameUsage(prev,row)){gap(prev.at,prev.at+1);gap(row.at,row.at+1)}
   return;
  }
  const costUsd=price(row,rates);
  // The comparison needs only equality, including between unpriced models.
  // Neither raw model names nor stable response IDs leave this function.
  const model=typeof row.model==='string'?row.model.trim().toLowerCase():'';
  if(model&&!modelKeys.has(model))modelKeys.set(model,'m'+modelKeys.size);
  const item={at:row.at,total:row.total,costUsd,input:num(row.input)?row.input:null,cached:num(row.cached)?row.cached:null,
   model:modelKeys.get(model)??null,speedTier:row.speedTier??null};
  entries.push(item);
  if(id)ids.set(id,{at:row.at,total:row.total,input:row.input,output:row.output,cached:row.cached,
   model:row.model,cacheWrite:row.cacheWrite??row.write??0});
 }
 for(let i=0;i<files.length;i++){
  const row=files[i],last=Math.max(num(row.updated_at_ms)?row.updated_at_ms:0,num(row.created_at_ms)?row.created_at_ms:0);
  const hi=last?last+1:to,lo=num(row.created_at_ms)&&row.created_at_ms<hi?row.created_at_ms:from;
  await checkpoint(budget);
  if(signal?.aborted||i%128===0||Date.now()-lastCheck>600){guard();lastCheck=Date.now()}
  if(opened>=HISTORY_FILES||i>=2*HISTORY_FILES||budget.bytes>16*1024**3||Date.now()>budget.deadline||
     (Date.now()>budget.soft&&hi<=now-2*WEEK)||entries.length>=HISTORY_ROWS||samples.size+drift.size>=HISTORY_ROWS){
   // ORDER BY puts later file end times first. Earlier omitted files cannot
   // contain records newer than this bound in the selected index snapshot.
   gap(from,hi);break;
  }
  try{
   const local=localFile(row,true);
   if(!local){if(row.tokens_used!==0)gap(lo,hi);continue}
   const {file,before}=local,size=before.size;
   if(!size){if(row.tokens_used!==0)gap(lo,hi);continue}
   const key=fileIdentity(file,before);
   if(filesSeen.has(key)){gap(lo,hi);continue}
   filesSeen.add(key);
   const compressed=file.endsWith('.zst');
   if(size>512*1024**2||sourceBytes+size>16*1024**3||compressed&&(size>128*1024**2||archives+size>1024**3)){
    gap(lo,hi);continue;
   }
   opened++;sourceBytes+=size;if(compressed)archives+=size;
   const ledger=reuseLedger(result.historyScopeId,stamp(file,row.id,before,key),now,budget)??
    await scanLedger(file,row.id,size,now,from,budget,true);
   if(budget.bytes>16*1024**3){gap(lo,hi);continue}
   const after=fs.statSync(file);
   if(!stableRead(file,key,before,after)){
    gap(lo,hi);continue;
   }
   if(ledger.broken)gap(lo,hi);
   if(ledger.rows.length+entries.length>HISTORY_ROWS||ledger.samples.length+samples.size+drift.size>HISTORY_ROWS||
      ledger.unassigned.length+unassigned.length>HISTORY_ROWS){
    gap(lo,hi);continue;
   }
   for(let j=0;j<ledger.samples.length;j++){
    if(j%1024===0)await checkpoint(budget);
    addSample(ledger.samples[j]);
   }
   for(let j=0;j<ledger.unassigned.length;j++){
    if(j%1024===0)await checkpoint(budget);
    const d=ledger.unassigned[j];gap(d.from,d.to,d.uncertain?holes:unassigned);
   }
   for(let j=0;j<ledger.rows.length;j++){
    if(j%512===0)await checkpoint(budget);
    addRow(ledger.rows[j]);
   }
  }catch(err){if(signal?.aborted)throw err;gap(lo,hi)}
 }
 await checkpoint(budget);
 guard();
 const points=[...samples.values(),...drift.values()].filter(p=>p&&samples.get(p.at)).sort((a,b)=>a.at-b.at);
 if(!anchorSeen)return null;
 const range={historyStart:from,historyEnd:now,...historyHead(points,cutoff,result.plan,current,headConflict)};
 const excluded=mergeGaps(unassigned),gaps=mergeGaps([...holes,...excluded]);
 let skip=0;
 const usage=entries.sort((a,b)=>a.at-b.at).filter(row=>{
  while(skip<excluded.length&&row.at>=excluded[skip].to)skip++;
  return skip===excluded.length||row.at<excluded[skip].from;
 });
 await checkpoint(budget);
 const summary=weeklyHistory({now,plan:result.plan,currentReset:current.reset,samples:points,usage,...range,
  incomplete:gaps.length>0,gaps});
 guard();
 return {...summary,...range};
}
export async function quotaOverview(options={}){
 const now=Date.now(),thread=process.env.CODEX_THREAD_ID;
 try{
  if(options?.signal?.aborted)return empty();
  if(home!==homeDir()||home.startsWith('\\\\')||!fs.lstatSync(path.join(home,'state_5.sqlite')).isFile())return empty();
  const scope=currentScope(),index=new Map(),seen=new Set();
  let tail;
  for(const row of candidates(now-WEEK,now,true)){
   if(seen.size>=24)break;
   try{
    const file=localFile(row)?.file;if(!file||seen.has(file))continue;
    seen.add(file);tail??=Buffer.allocUnsafe(TAIL);
    visitQuotaTail(file,row.id,(p,at)=>collect(index,p.rate_limits,at,now),tail);
   }catch{/* Other same-scope files may still contain usable observations. */}
  }
  const basis=new Map(),result=summarize(index,basis);
  if(currentScope()!==scope)return empty();
  if(result.asOf!=null)result.snapshotId=snapshotId(scope,thread,index,result);
  // A separate, coarser key lets a view keep its existing history while
  // fresh meter points arrive. It is never accepted as a read/write ticket.
  if(result.plan&&result.groups.length===1&&result.groups[0].weekly){
   result.historyScopeId=createHmac('sha256',ticketKey)
    .update(JSON.stringify(['period',scope,thread??null,result.plan,result.groups[0].weekly.reset])).digest('hex').slice(0,24);
  }
  const linkedHistory=options?.history===true&&options.enrich!==true&&
   Object.hasOwn(options,'snapshotId')&&typeof options.snapshotId==='string'&&
   options.snapshotId===result.snapshotId&&result.historyScopeId;
  if(linkedHistory){
   try{
    const history=await loadHistory(result,scope,thread,now,options.signal);
    if(options.signal?.aborted)return empty();
    // Freeze the originally requested readings. A newer point in this same
    // period may be refreshed separately, but never splice a new tier/reset.
    const check=await quotaOverview();
    if(home!==homeDir()||thread!==process.env.CODEX_THREAD_ID||currentScope()!==scope)return empty();
    if(!history||check.historyScopeId!==result.historyScopeId)return check;
    result.weeklyHistory=history;
   }catch{/* Preserve only the quick read when a scan cannot be verified. */}
  }
  let next;
  if(options?.history!==true&&options?.enrich===true&&result.asOf!=null&&
     (!Object.hasOwn(options,'snapshotId')||options.snapshotId===result.snapshotId)){
   try{next=await enrich(result,now,scope,options.set,basis,options.signal)}catch{
    for(const g of result.groups)for(const v of [g.weekly,g.short])if(v)Object.assign(v,emptyLedger(),{partialUsage:true,estimateReason:'incomplete'});
   }
  }
  if(options?.signal?.aborted||home!==homeDir()||thread!==process.env.CODEX_THREAD_ID||currentScope()!==scope)return empty();
  if((options?.enrich===true||options?.history===true)&&result.groups.some(g=>[g.weekly,g.short].some(w=>w&&w.reset<=Date.now())))return quotaOverview();
  if(next)weeklyFiles=next;
  return result;
 }catch{return empty()}
}

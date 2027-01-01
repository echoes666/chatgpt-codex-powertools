// Narrow optional numeric readings. No message bodies or global quota guesses.
import fs from 'node:fs';
import {createHash} from 'node:crypto';
const num=x=>Number.isSafeInteger(x)&&x>=0?x:0;
export function bucket(raw,now=Date.now()){
 if(!raw||!Number.isFinite(raw.used_percent)||raw.used_percent<0||!Number.isSafeInteger(raw.window_minutes)||raw.window_minutes<1||!Number.isSafeInteger(raw.resets_at))return null;
 const reset=raw.resets_at*1000;
 if(!Number.isSafeInteger(reset)||reset<=now)return null;
 return {mins:raw.window_minutes,reset,remaining:Number(Math.max(0,100-raw.used_percent).toFixed(6))};
}
const tailBytes=512*1024,WEEK=604800000;
let quotaCache=new Map();
// Only public plan names leave the parser. Do not infer a subscription from
// the number of reported windows, a title, or a billing/credit field.
const plans=new Map([
 ['free','Free'],['go','Go'],['plus','Plus'],['pro','Pro'],['prolite','Pro Lite'],
 ['team','Team'],['business','Business'],['enterprise','Enterprise'],['edu','Edu'],
 ['edu_plus','Edu Plus'],['edu_pro','Edu Pro'],['sci','Sci'],['sci_plus','Sci Plus']
]);
function publicPlan(value){
 if(typeof value!=='string')return null;
 const name=value.trim().toLowerCase();
 return /^pro[ _-]?max$/.test(name)?'Pro Max':plans.get(name)??null;
}
export function quotaSnapshot(limits,at,now=Date.now()){
 if(!limits||!Number.isSafeInteger(at)||at>now||at<=now-WEEK)return null;
 const plan=publicPlan(limits.plan_type);
 function active(raw){
  const b=bucket(raw,now);
  if(!b||b.mins!==300&&b.mins!==10080||at<b.reset-b.mins*60000||plan==='Pro Max'&&b.mins===300)return null;
  return b;
 }
 const primary=active(limits.primary),secondary=active(limits.secondary);
 // A weekly-only plan is still evidence against an older short reading when
 // the week is exhausted, unavailable, or has just reset.
 if(!primary&&!secondary&&plan!=='Pro Max')return null;
 return {at,plan,primary,secondary};
}
// Fold plan observations by event time, independently of file/index order.
// A newer known plan supersedes the old one. Simultaneous conflicting plans
// suppress the name and never lift a weekly-only restriction.
export function observePlan(target,sample){
 if(!sample.plan&&!sample.planAt)return;
 const at=sample.planAt??sample.at;
 if(!target.planAt||at>target.planAt){target.planAt=at;target.plan=sample.plan}
 else if(at===target.planAt&&target.plan!==sample.plan)target.plan=null;
 target.maxAt=Math.max(target.maxAt||0,sample.maxAt??(sample.plan==='Pro Max'?at:0));
 target.otherAt=Math.max(target.otherAt||0,sample.otherAt??(sample.plan&&sample.plan!=='Pro Max'?at:0));
}
export function applicable(evidence,mins,at){
 if(!evidence?.maxAt)return true;
 if(evidence.maxAt>=(evidence.otherAt||0))return mins===10080&&(!evidence.otherAt||at>evidence.otherAt||at===evidence.maxAt);
 return at>evidence.maxAt;
}
// Independent active windows remain valid for ordinary plans. Inconsistent
// figures for the same instant never fall back to an earlier measurement.
function mergeWindow(target,key,sample){
 const old=target[key];
 if(!old||sample.at>old.at)target[key]=sample;
 else if(sample.at===old.at&&(sample.reset!==old.reset||sample.remaining!==old.remaining)){
  target[key]={at:old.at,reset:Math.min(old.reset,sample.reset),remaining:null};
 }
}
export function visitQuotaTail(file,id,visit,buffer=Buffer.allocUnsafe(tailBytes),context=false){
 const fd=fs.openSync(file,'r');
 try{
  const size=fs.fstatSync(fd).size,base=Math.max(0,size-buffer.length);
  const data=buffer.subarray(0,fs.readSync(fd,buffer,0,size-base,base));
  let i=base?data.indexOf(10)+1:0,foreign=false;
  if(base&&i===0)return;
  while(i<data.length){
   const j=data.indexOf(10,i);if(j<0)break;
   const line=data.subarray(i,j);i=j+1;
   if(line.length<48||line.length>65536)continue;
   const head=line.subarray(0,420);
   if(!head.includes('"token_usage_record"')&&!head.includes('"task_started"')&&
      !(head.includes('"token_count"')&&(context||line.includes('"rate_limits"'))))continue;
   let entry;try{entry=JSON.parse(line.toString('utf8'))}catch{continue}
   const p=entry?.payload,owner=p?.thread_id??p?.threadId;
   if(entry?.type==='token_usage_record'||entry?.type==='event_msg'&&p?.type==='task_started'){
    foreign=!!id&&!!owner&&owner!==id;continue;
   }
   if(foreign||entry?.type!=='event_msg'||p?.type!=='token_count'||id&&owner&&owner!==id||
      typeof entry.timestamp!=='string')continue;
   visit(p,Date.parse(entry.timestamp));
  }
 }finally{fs.closeSync(fd)}
}
function quotaTail(file,id,now,buffer,onContext){
 const windows={},evidence={};
 visitQuotaTail(file,id,(p,at)=>{
  if(onContext)onContext(p,at);
  if(p.rate_limits?.limit_id!=='codex')return;
  const sample=quotaSnapshot(p.rate_limits,at,now);
  if(!sample)return;
  observePlan(evidence,sample);
  for(const slot of ['primary','secondary']){
   const b=sample[slot];
   if(b)mergeWindow(windows,b.mins===300?'short':'week',{at,slot,reset:b.reset,remaining:b.remaining});
  }
 },buffer,!!onContext);
 return {time:now,windows,evidence};
}
function reading(w,mins,evidence,now){
 if(!w||w.remaining==null||w.reset<=now||!applicable(evidence,mins,w.at))return null;
 return Object.defineProperty({mins,remaining:w.remaining,reset:w.reset},'at',{value:w.at});
}
// Only numeric snapshots, allowlisted plan evidence and opaque fingerprints
// are cached. The worker protocol has no account, title, plan or credit data.
export function latestQuota(rows,scope,now=Date.now()){
 const latest={},evidence={},next=new Map();
 let buffer;
 for(const {id,file} of rows.slice(0,24)){
  try{
   const st=fs.lstatSync(file);if(!st.isFile()||file.endsWith('.zst'))continue;
   const key=createHash('sha256').update(JSON.stringify([scope,id,file,st.dev,st.ino,st.size,st.mtimeMs,st.ctimeMs])).digest('hex');
   let entry=quotaCache.get(key);
   if(!entry||now<entry.time||now-entry.time>=1800||Object.values(entry.windows).some(w=>w.reset<=now)){
    buffer??=Buffer.allocUnsafe(tailBytes);
    entry=quotaTail(file,id,now,buffer);
   }
   next.set(key,entry);observePlan(evidence,entry.evidence);
   for(const [key,sample] of Object.entries(entry.windows))mergeWindow(latest,key,sample);
  }catch{/* A missing or unreadable file contributes no measurements. */}
 }
 quotaCache=next;
 const result={};
 for(const [key,w] of Object.entries(latest)){
  const b=reading(w,key==='week'?10080:300,evidence,now);
  if(b)result[key]=b;
 }
 return Object.defineProperty(result,'at',{value:Math.max(result.week?.at||0,result.short?.at||0)||null});
}
export function indicators(row,now=Date.now()){
 let context=null,rate=null;
 const file=row?.file;
 if(!file||file.endsWith('.zst'))return {context,rate};
 try{
  const {windows,evidence}=quotaTail(file,row.id,now,Buffer.allocUnsafe(Math.min(fs.statSync(file).size,1048576)),(p,at)=>{
   const u=p.info?.last_token_usage,w=p.info?.model_context_window;
   if(num(w)&&num(u?.total_tokens))context={at,used:u.total_tokens,window:w,input:num(u.input_tokens),output:num(u.output_tokens),cached:num(u.cached_input_tokens),reasoning:num(u.reasoning_output_tokens)};
  });
  const week=reading(windows.week,10080,evidence,now),short=reading(windows.short,300,evidence,now);
  if(week||short){
   const first=short?windows.short.slot==='primary':windows.week.slot!=='primary';
   rate={at:Math.max(week?.at||0,short?.at||0),primary:first?short:week,secondary:first?week:short};
  }
 }catch{}
 return {context,rate};
}
export function tailState(row,now,approvedFile){
 let fd;
 try{
  const file=approvedFile(row.rollout_path);
  if(!file||file.endsWith('.zst')||now-row.updated_at_ms>1200000)return 'idle';
  fd=fs.openSync(file,'r');
  const size=fs.fstatSync(fd).size,b=Buffer.allocUnsafe(Math.min(262144,size));
  const n=fs.readSync(fd,b,0,b.length,size-b.length);
  for(const line of b.subarray(0,n).toString('utf8').split('\n').reverse()){
   if(!line||line.length>32768)continue;
   let o;try{o=JSON.parse(line)}catch{continue}
   if(o.type==='token_usage_record'&&o.payload?.thread_id===row.id)return 'running';
   if(o.type!=='event_msg')continue;
   const type=o.payload?.type;
   if(type==='task_complete')return 'complete';
   if(type==='turn_aborted'||type==='error')return 'stopped';
   if(type==='task_started')return 'running';
   if(type==='request_user_input'||type==='exec_approval_request'||type==='apply_patch_approval_request')return 'waiting';
  }
 }catch{}finally{if(fd!=null)fs.closeSync(fd)}
 return 'idle';
}

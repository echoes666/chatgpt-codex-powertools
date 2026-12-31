// Codex adaptation of the session and context popovers in Agy Powertools 2.20.29.
// Includes MIT-licensed layout formulas. See LICENSE.powertools.txt.
import {summarizeSpeedSamples,resolveReqCacheHit} from './powertools.mjs';
const valid=v=>Number.isSafeInteger(v)&&v>=0;
const one=v=>Number.isFinite(v)?+v.toFixed(1):null;
const safeModel=n=>typeof n==='string'&&/^[a-zA-Z0-9._ -]{1,72}$/.test(n)?n:'';
const percent=(c,i)=>valid(i)&&i>0&&valid(c)&&c<=i?resolveReqCacheHit({inputTokens:i-c,cacheReadTokens:c}):null;
export function blank(){return {turns:0,calls:0,failures:0,retries:0,compactions:0,ttft:null,lastTurn:0,compactedAt:0,tools:[],model:''}}
export function observe(d,type,kind,at,bytes,part){
 if(type==='compacted'){d.compactions++;d.compactedAt=at;return}
 if(type==='response_item'){
  if(kind==='function_call'||kind==='custom_tool_call')d.calls++;return
 }
 if(type!=='event_msg')return;
 if(kind==='task_started'){d.turns++;return}
 if(kind==='error'){d.failures++;return}
 if(kind==='stream_error'){d.retries++;return}
 if(kind==='task_complete'){
  const end=bytes.subarray(-950).toString('utf8');
  const m=/"time_to_first_token_ms":\s*(\d+)/.exec(end);if(m)d.ttft=+m[1];
  const dur=/"duration_ms":\s*(\d+)/.exec(end);if(dur)d.lastTurn=+dur[1];return
 }
 if(kind==='item_completed'&&/"item":\s*\{\s*"type":\s*"(CommandExecution|FileChange|McpToolCall|ImageView|Extension)"/.test(part)){
  const end=bytes.subarray(-340).toString('utf8');
  const t=/"started_at_ms":\s*(\d+),\s*"completed_at_ms":\s*(\d+)/.exec(end);
  if(t&&+t[2]>=+t[1])d.tools.push([+t[1],+t[2]]);
 }
}
function clock(ms){return new Date(ms).toTimeString().slice(0,8)}
function elapsed(ranges){
 let end=-Infinity,total=0;
 for(const [a,b] of [...ranges].sort((a,b)=>a[0]-b[0])){if(b>end)total+=b-Math.max(a,end);end=Math.max(end,b)}
 return total;
}
export function childSummary(db,id){
 if(!db)return null;
 try{
  const row=db.prepare("WITH RECURSIVE subs(id) AS (SELECT child_thread_id FROM thread_spawn_edges WHERE parent_thread_id=? UNION SELECT s.child_thread_id FROM thread_spawn_edges s JOIN subs ON subs.id=s.parent_thread_id) SELECT count(*) AS count, coalesce(sum(b.tokens_used),0) AS tokens FROM subs JOIN threads b ON b.id=subs.id JOIN threads a ON a.id=? AND a.creator_account_id IS b.creator_account_id AND a.creator_user_id IS b.creator_user_id WHERE b.id<>a.id").get(id,id);
  return {count:row.count,tokens:row.tokens}
 }catch{return null}
}
export function details(d,rows,samples,children,now){
 const last=rows.at(-1);
 const mapped=new Map(rows.map((r,i)=>[r.at,{r,idx:i+1}]));
 const all=samples.map(s=>({output:s.tokens,duration:s.ms,tps:s.tokens*1000/s.ms}));
 const totals=summarizeSpeedSamples(all),recent=summarizeSpeedSamples(all.slice(-14));
 const points=samples.slice(-14).map(s=>{
  const {r,idx}=mapped.get(s.at);
  return {idx,at:clock(s.at),v:one(s.rate),hit:percent(r.cached,r.input),outTok:r.output,think:r.reasoning,ms:s.ms,approx:s.estimated}
 });
 const models=new Map();
 for(const row of rows){
  const name=safeModel(row.model);if(!name)continue;
  const m=models.get(name)||{name,count:0,total:0};m.count++;m.total+=row.total;models.set(name,m);
 }
 const turnRows=rows.filter(r=>r.turn===last?.turn);
 return {model:safeModel(last?.model)||safeModel(d.model),turns:d.turns,calls:d.calls,failures:d.failures,retries:d.retries,
   compactions:d.compactions,ttft:d.ttft,lastTurn:d.lastTurn,modelMs:totals.duration,toolMs:elapsed(d.tools),
   speedAvg:one(totals.avgTps),peak:one(totals.peakTps),recentAvg:one(recent.avgTps),latest:points.at(-1)?.v??null,
   measured:samples.length,estimatedCount:samples.filter(s=>s.estimated).length,points,
   lastIn:last?.input??null,lastOut:last?.output??null,lastCached:last?.cached??null,lastThink:last?.reasoning??null,
   newInput:valid(last?.input)&&valid(last?.cached)&&last.cached<=last.input?last.input-last.cached:null,lastHit:percent(last?.cached,last?.input),
   turnTotal:turnRows.reduce((t,r)=>t+r.total,0),turnRequests:turnRows.length,children,
   models:[...models.values()].sort((a,b)=>b.total-a.total).slice(0,4)};
}

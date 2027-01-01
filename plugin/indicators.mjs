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
 if(/^pro[ _-]?(?:lite|100)$/.test(name))return 'Pro Lite';
 if(/^pro[ _-]?200$/.test(name))return 'Pro';
 if(/^pro[ _-]?(?:max|500)$/.test(name))return 'Pro Max';
 return plans.get(name)??null;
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

// A weekly forecast uses only consumption between two observed balances.
// The plan factors are editable reference assumptions, not quota commitments.
const REFERENCE_FROM=Date.UTC(2026,9,30);
const WEEKLY_FACTORS=new Map([['Pro Lite',10],['Pro',20],['Pro Max',50]]);
const orderedSet=values=>[...new Set(values)].sort();
const positive=x=>Number.isFinite(x)&&x>0;
const validTime=t=>Number.isSafeInteger(t)&&t>=0;
const canonicalPlan=value=>publicPlan(value)??([...plans.values()].includes(value)?value:null);
function referenceFactor(plan,firstAt){
 if(plan==='Plus')return 1;
 return validTime(firstAt)&&firstAt>=REFERENCE_FROM?WEEKLY_FACTORS.get(plan)??null:null;
}
function manualFactor(n){
 return Number.isFinite(n)&&n>=.01&&n<=1000&&Number(n.toFixed(4))===n?n:null;
}
function normalizePeriod(period,settings){
 const {plan,reset,firstAt}=period,key=String(reset);
 const flags=new Set(period.flags??[]);
 flags.delete('unknown_multiplier');
 const referenceMultiplier=referenceFactor(plan,firstAt);
 let manual=null;
 if(plan&&plan!=='Plus'&&!flags.has('mixed_plans')&&!flags.has('conflict')){
  const weekly=Array.isArray(settings.weeks)?settings.weeks.find(w=>w?.plan===plan&&w.reset===reset):null;
  const local=settings[key];
  const direct=typeof local==='number'?local:local&&local.planKey===period.planKey?local.multiplier:null;
  manual=manualFactor(weekly?.multiplier)??manualFactor(direct)??manualFactor((settings.plans??settings)[plan]);
 }
 const multiplier=manual??referenceMultiplier;
 const multiplierSource=plan==='Plus'?'baseline':manual?'manual':referenceMultiplier?'reference':null;
 if(!multiplier)flags.add('unknown_multiplier');
 function equivalent(full){
  const value=positive(full)&&multiplier?full/multiplier:null;
  return positive(value)?value:null;
 }
 return {...period,key,multiplier,multiplierSource,referenceMultiplier,
  plusCostUsd:equivalent(period.fullCostUsd),plusTokens:equivalent(period.fullTokens),flags:orderedSet(flags)};
}

// Recompute from the original 100% projections, never from rounded values,
// the consumed amount or the latest remaining percentage.
export function compareWeeklyHistory(history,settings={}){
 const periods=(history?.periods??[]).map(p=>normalizePeriod(p,settings??{}));
 const current=periods.find(p=>p.isCurrent)??null;
 const older=current?periods.find(p=>p.reset<current.reset):null;
 const separation=older?current.reset-older.reset:null;
 // A late first request can move the next reset a little beyond seven days.
 // Only a complete intervening 10080-minute slot is a missing week.
 const skipped=!!older&&separation>2*WEEK-MINUTE;
 const previous=skipped?null:older??null;
 const relation=!previous?null:separation<=WEEK-60000?'early_reset':'weekly';
 const flags=new Set(history?.comparisonFlags??[]);
 if(skipped)flags.add('missing_week');
 if(relation==='early_reset')flags.add('early_reset');
 if(current&&previous&&current.plan!==previous.plan)flags.add('plan_change');
 for(const p of [current,previous])for(const flag of p?.flags??[])flags.add(flag);
 const summary=orderedSet(flags);
 function compare(metric){
  const field=metric==='costUsd'?'plusCostUsd':'plusTokens';
  const fail=reason=>({metric,changePct:null,direction:'unknown',reason,relation,confidence:'none',flags:summary});
  if(!current)return fail('no_current');
  if(!previous)return fail(skipped?'missing_week':'no_previous');
  for(const cause of ['mixed_plans','conflict','incomplete','insufficient_samples','unknown_multiplier']){
   if(flags.has(cause))return fail(cause);
  }
  if(metric==='tokens'&&flags.has('different_models'))return fail('different_models');
  const a=current[field],b=previous[field];
  if(!positive(a)||!positive(b))return fail(metric==='costUsd'?'missing_price':'no_common_metric');
  const delta=(a/b-1)*100;
  if(!Number.isFinite(delta))return fail('no_common_metric');
  // Include exactly +/-5%, allowing only IEEE-754 roundoff at the boundary.
  const direction=Math.abs(delta)<=5+1e-12?'stable':delta>0?'increase':'decrease';
  const confidence=[current.confidence,previous.confidence].includes('low')?'low':
   summary.length||current.confidence!=='high'||previous.confidence!=='high'?'medium':'high';
  return {metric,direction,changePct:Number(delta.toFixed(6)),reason:null,relation,confidence,flags:summary};
 }
 const costUsd=compare('costUsd'),tokens=compare('tokens');
 const comparison=!costUsd.reason?costUsd:!tokens.reason?tokens:{...costUsd,metric:null};
 return {...history,basis:'Plus',current,previous,periods,comparison,comparisons:{costUsd,tokens},
  flags:orderedSet([...summary,...periods.flatMap(p=>p.flags)])};
}

function mergedGaps(input){
 const ranges=[];
 for(const item of input){
  const from=item?.from??item?.[0],to=item?.to??item?.[1];
  if(validTime(from)&&validTime(to)&&to>from)ranges.push({from,to});
 }
 ranges.sort((a,b)=>a.from-b.from);
 const out=[];
 for(const range of ranges){
  const last=out.at(-1);
  if(last&&range.from<=last.to)last.to=Math.max(range.to,last.to);
  else out.push(range);
 }
 return out;
}
function makePeriod(group,evidence,usage,gaps,unknownCoverage){
 const {start,end,reset,points,flags,plans:observed}=group;
 const firstAt=points[0]?.at??null,lastAt=points.at(-1)?.at??null;
 const plan=observed.size===1?[...observed][0]:null;
 if(observed.size>1)flags.add('mixed_plans');
 if(!observed.size)flags.add('unknown_plan');
 if(unknownCoverage)flags.add('incomplete');
 const mixed=flags.has('mixed_plans')||flags.has('conflict');
 const models=new Set(),speeds=new Set();
 let amount=0,spent=0,segments=0,requests=0,input=0,cached=0;
 let cost=0,costSpent=0,pricedSegments=0,pricedRequests=0;
 let anchor=points[0],floor=anchor?.micro;
 // Advance a shared cursor in chronological order, so a usage event can
 // contribute to at most one period even if its nominal week overlaps.
 let i=evidence.offset,g=evidence.gap;
 while(i<usage.length&&usage[i].at<=firstAt)i++;
 if(!mixed)for(let n=1;n<points.length;n++){
  const sample=points[n];
  // Count only new lows. Rebounds and subsequent recovery to the old
  // minimum cannot create a second charge for the same quota points.
  const delta=floor-sample.micro;
  if(delta===0&&anchor.micro===floor)continue;
  // Concurrent reports can briefly arrive one rounded point out of order.
  // If the balance returns within the short overlap band, leave the cursor
  // at the original low: all plateau requests still belong to the next drop.
  if(delta<0&&anchor.micro===floor&&-delta<=1e6){
   let j=n+1;
   while(j<points.length&&points[j].at-sample.at<=2*MINUTE&&
     points[j].micro>floor&&points[j].micro-floor<=1e6)j++;
   if(j<points.length&&points[j].at-sample.at<=2*MINUTE&&points[j].micro<=floor){
    flags.add('jitter');n=j-1;continue;
   }
  }
  const begin=i;
  while(i<usage.length&&usage[i].at<=sample.at)i++;
  while(g<gaps.length&&gaps[g].to<=anchor.at+1)g++;
  const gap=g<gaps.length&&gaps[g].from<=sample.at;
  anchor=sample;
  if(delta<=0){flags.add('jump');continue}
  floor=sample.micro;
  if(gap||begin===i){flags.add('gap');continue}
  let tokens=0;
  for(let j=begin;j<i;j++)tokens+=usage[j].total;
  if(!Number.isSafeInteger(tokens)||tokens<=0){flags.add('gap');continue}
  segments++;spent+=delta;amount+=tokens;requests+=i-begin;
  let priced=true,segmentCost=0;
  for(let j=begin;j<i;j++){
   const u=usage[j];
   if(Number.isFinite(u.costUsd)&&u.costUsd>=0)segmentCost+=u.costUsd;
   else priced=false;
   if(typeof u.model==='string'&&u.model)models.add(u.model);
   if(u.speedTier==='priority'||u.speedTier==='standard')speeds.add(u.speedTier);
   if(num(u.input)>0&&Number.isSafeInteger(u.cached)&&u.cached>=0&&u.cached<=u.input){
    input+=u.input;cached+=u.cached;
   }
  }
  // Exclude a partially priced interval in its entirety from both sides
  // of the cost projection. Its token observations remain independent.
  if(priced&&Number.isFinite(segmentCost)){
   cost+=segmentCost;costSpent+=delta;pricedSegments++;pricedRequests+=i-begin;
  }
 }
 evidence.offset=i;evidence.gap=g;
 evidence.set(reset,{models,speeds});
 const spentPct=spent/1e6;
 if(spentPct<1||requests<3||!Number.isSafeInteger(amount)){
  flags.add('insufficient_samples');
  if(flags.has('point_conflict'))flags.add('conflict');
 }
 if(segments<2||spentPct<5||requests<3)flags.add('sparse');
 const costSpentPct=costSpent/1e6,costCoveragePct=spent>0?100*costSpent/spent:null;
 const missing=pricedSegments<segments;
 if(missing||segments&&cost<=0)flags.add('missing_price');
 if(models.size>1)flags.add('mixed_models');
 if(speeds.size>1)flags.add('mixed_speed');
 const measured=segments>0&&Number.isSafeInteger(amount)&&!mixed;
 const usable=measured&&!flags.has('insufficient_samples');
 const partialCost=usable&&missing&&positive(cost)&&pricedSegments>=2&&pricedRequests>=3&&
  costSpentPct>=5&&3*costSpent>=2*spent;
 if(partialCost)flags.add('partial_price');
 const usedTokens=measured?amount:null,usedCostUsd=usable&&(!missing||partialCost)&&positive(cost)?cost:null;
 function project(value,pct){
  const full=usable&&positive(value)&&pct>0?value*100/pct:null;
  return positive(full)?full:null;
 }
 const confidence=!usable?'none':partialCost||flags.has('sparse')||flags.has('gap')||flags.has('jump')||unknownCoverage?'low':
  flags.size||segments<3?'medium':'high';
 return {key:String(reset),start,end,reset,plan,planKey:plan?.toLowerCase().replace(/ /g,'')??null,
  isCurrent:group.isCurrent,firstAt,lastAt,samples:points.length,segments,requests,spentPct,
  usedTokens,usedCostUsd,fullTokens:project(usedTokens,spentPct),fullCostUsd:project(usedCostUsd,costSpentPct),
  costSpentPct,pricedSegments,pricedRequests,costCoveragePct,partialCost,
  cachePct:input>0?cached*100/input:null,modelCount:models.size,confidence,flags:orderedSet(flags)};
}


const MINUTE=60000;
// Distinct second-level timestamps do not by themselves prove a new cycle.
// Bound the entire cluster (not each pair), never merge different plans,
// and keep a genuine replenishment distinct even if resets are close.
function collectPeriods(samples,now,plan,currentReset,gaps){
 const byReset=new Map();
 for(const s of samples){
  if(!s||!validTime(now)||!validTime(s.at)||s.at>now||!validTime(s.reset)||
     s.reset<=s.at||s.reset-s.at>WEEK||!Number.isFinite(s.remaining)||s.remaining<0||s.remaining>100||
     (s.mins??s.window_minutes??10080)!==10080)continue;
  const group=byReset.get(s.reset)??{reset:s.reset,points:[],plans:new Set()};
  const name=canonicalPlan(s.plan);
  if(name)group.plans.add(name);
  const point={at:s.at,micro:Math.round(s.remaining*1e6)};
  if(!group.first||point.at<group.first.at)group.first=point;
  if(!group.last||point.at>group.last.at)group.last=point;
  group.points.push(point);byReset.set(s.reset,group);
 }
 const currentPlan=canonicalPlan(plan);
 if(currentReset===undefined){
  for(const g of byReset.values())if(g.reset>now&&(!currentReset||g.last.at>byReset.get(currentReset).last.at))currentReset=g.reset;
 }
 if(currentPlan&&byReset.has(currentReset))byReset.get(currentReset).plans.add(currentPlan);
 const result=[];
 for(const raw of [...byReset.values()].sort((a,b)=>a.reset-b.reset)){
  let g=result.at(-1);
  const same=g&&g.plans.size===1&&raw.plans.size===1&&g.plans.has([...raw.plans][0]);
  const renewed=same&&((g.last.at<raw.first.at&&raw.first.micro-g.last.micro>1e6)||
    (raw.last.at<g.first.at&&g.first.micro-raw.last.micro>1e6));
  if(!same||renewed||raw.reset-g.base>=MINUTE){
   g={base:raw.reset,reset:raw.reset,modeCount:0,plans:raw.plans,first:raw.first,last:raw.last,
    points:[],flags:new Set(),isCurrent:false};
   result.push(g);
  }else g.flags.add('clock_drift');
  if(raw.first.at<g.first.at)g.first=raw.first;
  if(raw.last.at>g.last.at)g.last=raw.last;
  const count=new Set(raw.points.map(p=>p.at)).size;
  if(raw.reset===currentReset&&raw.reset>now){g.reset=raw.reset;g.isCurrent=true}
  else if(!g.isCurrent&&count>g.modeCount){g.reset=raw.reset;g.modeCount=count}
  for(const p of raw.points)g.points.push(p);
 }
 for(const g of result){
  g.start=g.reset-WEEK;g.end=g.reset;
  const rows=g.points.sort((a,b)=>a.at-b.at),unique=[];
  for(let i=0;i<rows.length;){
   const s=rows[i++];let conflict=false;
   while(i<rows.length&&rows[i].at===s.at)if(rows[i++].micro!==s.micro)conflict=true;
   if(s.at<g.start||s.at>=g.end)continue;
   if(conflict){
    g.flags.add('point_conflict');gaps.push({from:s.at,to:s.at+1});
   }else unique.push(s);
  }
  g.points=unique;
  if(unique.length<2&&g.flags.has('point_conflict'))g.flags.add('conflict');
 }
 for(let i=1;i<result.length;i++){
  const older=result[i-1],newer=result[i];
  if(older.reset<=newer.start){
   if(newer.start-older.reset>WEEK-MINUTE)newer.flags.add('missing_week');
   continue;
  }
  // A few late reports can straddle a real early reset. Quarantine both
  // sides of the overlap; neither quota deltas nor usage can cross it.
  const first=newer.points[0]?.at??newer.first.at,last=older.points.at(-1)?.at??older.last.at;
  if(last>=first){
   const oldSide=older.points.filter(p=>p.at<first),newSide=newer.points.filter(p=>p.at>last);
   if(last-first<=2*MINUTE&&oldSide.length>=2&&newSide.length>=2){
    older.points=oldSide;newer.points=newSide;
    older.flags.add('boundary_gap');newer.flags.add('boundary_gap');
   }else{
    older.flags.add('conflict');newer.flags.add('conflict');
   }
  }
  const cut=last<newer.start?newer.start:Math.min(older.reset,first);
  older.end=cut;newer.start=cut;
  if(older.reset-newer.reset+WEEK>=MINUTE){
   older.flags.add('early_reset');newer.flags.add('early_reset');
  }
 }
 return result;
}
// Only pre-filtered, same-scope weekly snapshots belong here. No "now"
// fallback: a historical result must be reproducible at the supplied instant.
export function weeklyHistory({now,plan,currentReset,samples=[],usage=[],incomplete=false,gaps=[],multipliers={},overrides}={}){
 const seenEvents=new Map(),readings=[];
 const knownGaps=mergedGaps(gaps);
 const unknownCoverage=!!incomplete&&!knownGaps.length;
 const ordered=collectPeriods(samples,now,plan,currentReset,knownGaps);
 for(const u of usage){
  if(!u||!validTime(u.at)||u.at>now)continue;
  if(!Number.isSafeInteger(u.total)||u.total<0){
   knownGaps.push({from:u.at,to:u.at+1});continue;
  }
  if(!u.total)continue;
  if(u.eventId!=null){
   const prior=seenEvents.get(u.eventId);
   if(prior){
    if(prior.at!==u.at||prior.total!==u.total||prior.costUsd!==u.costUsd||prior.model!==u.model){
     for(const at of [prior.at,u.at])knownGaps.push({from:at,to:at+1});
    }
    continue;
   }
   seenEvents.set(u.eventId,u);
  }
  readings.push(u);
 }
 readings.sort((a,b)=>a.at-b.at);
 const evidence=new Map(),ranges=mergedGaps(knownGaps);
 evidence.offset=evidence.gap=0;
 const periods=ordered.map(g=>makePeriod(g,evidence,readings,ranges,unknownCoverage)).reverse();
 const live=periods.find(p=>p.isCurrent),prior=live&&periods.find(p=>p.reset<live.reset);
 const comparisonFlags=[];
 if(live&&prior&&live.reset-prior.reset<=2*WEEK-MINUTE){
  const a=evidence.get(live.reset),b=evidence.get(prior.reset);
  const differs=(x,y)=>x.size!==y.size||[...x].some(k=>!y.has(k));
  if(differs(a.models,b.models))comparisonFlags.push('different_models');
  if(differs(a.speeds,b.speeds))comparisonFlags.push('different_speed');
  if(live.cachePct!=null&&prior.cachePct!=null&&Math.abs(live.cachePct-prior.cachePct)>1e-6)comparisonFlags.push('cache_change');
 }
 return compareWeeklyHistory({periods,comparisonFlags,incomplete:!!incomplete||!!ranges.length},overrides??multipliers);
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

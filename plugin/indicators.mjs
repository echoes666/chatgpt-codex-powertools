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
 const referenceMultiplier=referenceFactor(plan,period.firstObservedInPeriod??firstAt);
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
function activityChanges(a,b){
 if(!a||!b)return [];
 const out=[];
 const differs=(x,y)=>x.size!==y.size||[...x].some(k=>!y.has(k));
 if(differs(new Set(a.models.keys()),new Set(b.models.keys())))out.push('different_models');
 else if(a.models.size>1&&a.tokens>0&&b.tokens>0){
  // Total variation distance is the share of token volume which would
  // have to move to a different model to obtain the other week's mix.
  let distance=0;
  for(const [id,v] of a.models)distance+=Math.abs(v/a.tokens-b.models.get(id)/b.tokens);
  if(distance/2>=.2-1e-12)out.push('different_models');
 }
 if(differs(a.speeds,b.speeds))out.push('different_speed');
 if(a.input>0&&b.input>0&&Math.abs(a.cached/a.input-b.cached/b.input)>1e-8)out.push('cache_change');
 return out;
}
function weekProfile(week){
 const t=tally();
 for(const p of week.parts)if(p.included){
  for(const [id,n] of p.profile.modelWeights)t.models.set(id,(t.models.get(id)??0)+n);
  for(const speed of p.profile.speeds)t.speeds.add(speed);
  t.input+=p.profile.input;t.cached+=p.profile.cached;t.tokens+=p.usedTokens;
 }
 return t;
}
function weekView(source,now){
 const anchor=source.anchor;
 const periods=[];
 if(anchor!=null){
  // Keep missing slots explicit; cap only empty stretches from malformed,
  // arbitrarily old samples. The worker normally scans ten weeks.
  const ends=[...source.slots.keys()].sort((a,b)=>b-a);
  let next=anchor;
  for(const reset of ends){
   while(next>reset&&periods.length<128){periods.push(baseWeek({reset:next,parts:[]},source,now));next-=WEEK}
   periods.push(baseWeek(source.slots.get(reset),source,now));
   next=reset-WEEK;
  }
 }
 return {mode:'weekly',basis:'Plus',anchor,periods};
}
export function compareWeeklyHistory(history,settings={}){
 if(history?.mode==='weekly')return compareView(history,settings,true);
 const raw=compareView(history,settings,false);
 if(history?.weekly)raw.weekly=compareView(history.weekly,settings,true);
 return raw;
}
function compareView(history,settings,weekly){
 const periods=(history?.periods??[]).map(p=>weekly?weekTotals(p,settings??{}):normalizePeriod(p,settings??{}));
 const current=periods.find(p=>p.isCurrent)??null;
 const older=current?periods.find(p=>p.reset<current.reset):null;
 const separation=older?current.reset-older.reset:null;
 // A late first request can move the next reset a little beyond seven days.
 // Only a complete intervening 10080-minute slot is a missing week.
 const skipped=!!older&&(separation>=2*WEEK-MINUTE||weekly&&(separation!==WEEK||!older.parts.length));
 const previous=skipped?null:older??null;
 const relation=!previous?null:separation<=WEEK-MINUTE?'early_reset':separation>=WEEK+MINUTE?'delayed_reset':'weekly';
 const flags=new Set(weekly?(current&&previous?activityChanges(weekProfile(current),weekProfile(previous)):[]):history?.comparisonFlags??[]);
 if(skipped)flags.add('missing_week');
 if(relation==='early_reset'||relation==='delayed_reset')flags.add(relation);
 if(current&&previous&&(current.plan!==previous.plan||weekly&&current.plans.join('|')!==previous.plans.join('|')))flags.add('plan_change');
 for(const p of [current,previous])for(const flag of p?.flags??[])flags.add(flag);
 if(history?.headStatus==='conflict')flags.add('conflict');
 const summary=orderedSet(flags);
 function compare(metric){
  const field=metric==='costUsd'?'plusCostUsd':'plusTokens';
  const fail=reason=>({metric,changePct:null,direction:'unknown',reason,relation,confidence:'none',flags:summary});
  if(!current)return fail('no_current');
  if(history?.headStatus==='conflict')return fail('conflict');
  if(!previous)return fail(skipped?'missing_week':'no_previous');
  for(const cause of ['mixed_plans','conflict','incomplete','insufficient_samples','unknown_multiplier']){
   if(flags.has(cause))return fail(cause);
  }
  // An estimate is still useful for inspection. A short sample is not
  // sufficient evidence for either metric's week-over-week direction.
  for(const cause of ['short_window','concentrated','late_sample'])if(flags.has(cause))return {...fail(cause),confidence:'low'};
  if(metric==='tokens'&&flags.has('different_models'))return fail('different_models');
  if(weekly&&[current,previous].some(p=>p.unmatchedSpentPct>0&&
   3*Math.round(p.unmatchedSpentPct*1e6)>Math.round(p.observedSpentPct*1e6)))return fail('incomplete');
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
const MINUTE=60000,SHORT_SPAN=30*MINUTE;
// These are display-quality checks, not quota rules. Count only complete
// paired intervals inside the rolling window. A long idle interval that
// ends next to a rapid drop must not be charged to the short burst.
function concentratedDrops(drops,total){
 if(drops.length<3)return false;
 let left=0,amount=0,rapid=0;
 for(let right=0;right<drops.length;right++){
  const drop=drops[right];
  amount+=drop.delta;
  if(drop.rapid)rapid++;
  while(left<=right&&drops[left].from<drop.to-SHORT_SPAN){
   const expired=drops[left++];
   amount-=expired.delta;
   if(expired.rapid)rapid--;
  }
  if(rapid&&amount*5>=total*4)return true;
 }
 return false;
}
// Keep only paired aggregates. Indices into the temporary request list and
// model names stay inside this invocation and never reach the renderer.
function tally(){
 return {tokens:0,spent:0,requests:0,cost:0,costSpent:0,pricedSegments:0,pricedRequests:0,
  input:0,cached:0,drops:[],models:new Map(),speeds:new Set()};
}
function addDrop(t,usage,begin,until,drop){
 let priced=true,fee=0;
 t.spent+=drop.delta;t.tokens+=drop.tokens;t.requests+=until-begin;t.drops.push(drop);
 for(let i=begin;i<until;i++){
  const u=usage[i];
  if(Number.isFinite(u.costUsd)&&u.costUsd>=0)fee+=u.costUsd;
  else priced=false;
  if(typeof u.model==='string'&&u.model)t.models.set(u.model,(t.models.get(u.model)??0)+u.total);
  if(u.speedTier==='priority'||u.speedTier==='standard')t.speeds.add(u.speedTier);
  if(num(u.input)>0&&Number.isSafeInteger(u.cached)&&u.cached>=0&&u.cached<=u.input){
   t.input+=u.input;t.cached+=u.cached;
  }
 }
 if(priced&&Number.isFinite(fee)){
  t.cost+=fee;t.costSpent+=drop.delta;t.pricedSegments++;t.pricedRequests+=until-begin;
 }
}
function tallyStats(t,observedMicro,elapsedSpanMs,flags){
 const {spent,tokens:amount,requests,cost,costSpent,pricedSegments,pricedRequests,models,speeds,drops,input,cached}=t;
 const segments=drops.length,spentPct=spent/1e6;
 const mixed=flags.has('mixed_plans')||flags.has('conflict'),unknownCoverage=flags.has('incomplete');
 const observedSpentPct=observedMicro==null?null:observedMicro/1e6;
 const unmatchedSpentPct=observedMicro==null?null:(observedMicro-spent)/1e6;
 if(unmatchedSpentPct>0)flags.add('unmatched_usage');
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
 // A later idle balance cannot lengthen the evidence used for a projection.
 // Keep snapshot bounds and the actual paired span separately for display.
 const pairedFirstAt=drops[0]?.from??null,pairedLastAt=drops.at(-1)?.to??null;
 const pairedSpanMs=segments?pairedLastAt-pairedFirstAt:null;
 if(usable&&elapsedSpanMs>=60*MINUTE){
  if(pairedSpanMs<SHORT_SPAN&&pairedSpanMs*4<=elapsedSpanMs)flags.add('short_window');
  else if(pairedSpanMs>=SHORT_SPAN&&concentratedDrops(drops,spent))flags.add('concentrated');
 }
 const partialCost=usable&&missing&&positive(cost)&&pricedSegments>=2&&pricedRequests>=3&&
  costSpentPct>=5&&3*costSpent>=2*spent;
 if(partialCost)flags.add('partial_price');
 const usedTokens=measured?amount:null,usedCostUsd=usable&&(!missing||partialCost)&&positive(cost)?cost:null;
 function project(value,pct){
  const full=usable&&positive(value)&&pct>0?value*100/pct:null;
  return positive(full)?full:null;
 }
 const fragile=flags.has('short_window')||flags.has('concentrated')||flags.has('late_sample')||
  flags.has('boundary_gap')||flags.has('limited_span');
 const confidence=!usable?'none':fragile||partialCost||flags.has('sparse')||flags.has('gap')||flags.has('jump')||unknownCoverage?'low':
  flags.size||segments<3?'medium':'high';
 return {segments,requests,spentPct,observedSpentPct,unmatchedSpentPct,pairedFirstAt,pairedLastAt,pairedSpanMs,
  usedTokens,usedCostUsd,fullTokens:project(usedTokens,spentPct),fullCostUsd:project(usedCostUsd,costSpentPct),
  costSpentPct,pricedSegments,pricedRequests,costCoveragePct,partialCost,
  cachePct:input>0?cached*100/input:null,modelCount:models.size,confidence,flags:orderedSet(flags)};
}
function intersectsGap(ranges,start,end){
 let lo=0,hi=ranges.length;
 while(lo<hi){
  const mid=(lo+hi)>>>1;
  if(ranges[mid].to<=start)lo=mid+1;else hi=mid;
 }
 return lo<ranges.length&&ranges[lo].from<end;
}
function bounds(start,end,now,first,last,source,flags,early=false){
 const periodSpanMs=Math.max(0,end-start),until=Math.min(end,now);
 const elapsedSpanMs=Math.max(0,until-start);
 const observedSpanMs=first&&last&&last.at>first.at?last.at-first.at:null;
 const startGapMs=first?Math.max(0,first.at-start):null;
 const endGapMs=last?Math.max(0,until-last.at):null;
 const knownGap=intersectsGap(source.ranges,start,Math.min(end,now+1));
 const clipped=source.historyStart>start||source.historyEnd+1<until;
 if(knownGap)flags.add('gap');
 if(clipped)flags.add('scan_boundary');
 if(observedSpanMs!=null&&elapsedSpanMs>=60*MINUTE&&observedSpanMs*4<elapsedSpanMs)flags.add('limited_span');
 const windowState=early?'early_reset':end<=now?'closed':start<=now?'active':'unknown';
 const complete=windowState==='closed'&&observedSpanMs!=null&&startGapMs<MINUTE&&endGapMs<MINUTE&&
  !clipped&&!knownGap&&!['conflict','incomplete','mixed_plans','gap','jump','point_conflict','boundary_gap'].some(k=>flags.has(k));
 const observationState=complete?'complete':first?'partial':'none';
 return {windowState,observationState,isComplete:complete,isClosed:end<=now,isEarlyReset:early,
  periodSpanMs,elapsedSpanMs,observedSpanMs,startGapMs,endGapMs,
  firstAt:first?.at??null,lastAt:last?.at??null,
  firstRemainingPct:first?first.micro/1e6:null,lastRemainingPct:last?last.micro/1e6:null,
  firstUsedPct:first?(100e6-first.micro)/1e6:null,lastUsedPct:last?(100e6-last.micro)/1e6:null,
  netDropPct:observedSpanMs==null?null:(first.micro-last.micro)/1e6};
}
function alignedReset(anchor,at){
 // A reading at an exact boundary belongs to the window that just opened.
 return anchor-Math.floor((anchor-1-at)/WEEK)*WEEK;
}
function fragmentSlots(group,anchor){
 const bins=new Map();
 if(anchor==null)return bins;
 for(const point of group.points){
  const stop=alignedReset(anchor,point.at);
  let f=bins.get(stop);
  if(!f){
   f={stop,first:point,last:point,samples:0,observed:0,unallocated:0,flags:new Set(),t:tally()};
   bins.set(stop,f);
  }
  f.last=point;f.samples++;
 }
 return bins;
}
function pairedSlot(bins,anchor,from,to,delta){
 if(!bins.size)return null;
 const head=bins.get(alignedReset(anchor,from)),tail=bins.get(alignedReset(anchor,to));
 if(head===tail){tail.observed+=delta;return tail}
 // Never prorate a decline, charge it twice, or pair a fraction with a
 // complete request. Count it separately, once, at the later observation.
 head.flags.add('boundary_gap');tail.flags.add('boundary_gap');
 tail.unallocated+=delta;
 return null;
}
function saveFragment(bin,p,source,now){
 const {stop,first,last,t}=bin;
 let slot=source.slots.get(stop);
 if(!slot){
  slot={reset:stop,parts:[]};
  source.slots.set(stop,slot);
 }
 const start=Math.max(stop-WEEK,p.start),end=Math.min(stop,p.end);
 const flags=bin.flags;
 for(const reason of ['mixed_plans','unknown_plan','conflict','incomplete','short_window','concentrated','late_sample',
  'early_reset','point_conflict','jitter','clock_drift','boundary_gap','jump']){
  if(p.flags.includes(reason))flags.add(reason);
 }
 const edge=bounds(start,end,now,first,last,source,flags,p.isEarlyReset);
 const age=Math.max(0,Math.min(stop,now)-(stop-WEEK));
 const stats=tallyStats(t,bin.samples>1?bin.observed:null,age,flags);
 // Only anonymous per-snapshot ordinals and numeric aggregates survive the
 // worker boundary. No event/model identifier or request timeline is stored.
 const modelWeights=[...t.models].map(([key,total])=>[source.modelIndex.get(key),total]).sort((a,b)=>a[0]-b[0]);
 slot.parts.push({key:p.key,reset:p.reset,plan:p.plan,planKey:p.planKey,nominalStart:p.nominalStart,
  nominalEnd:p.nominalEnd,start,end,firstObservedInPeriod:p.firstAt,samples:bin.samples,
  ...edge,...stats,boundarySpentPct:bin.unallocated/1e6,
  profile:{modelWeights,speeds:orderedSet(t.speeds),input:t.input,cached:t.cached}});
}
function baseWeek(slot,source,now){
 const {reset,parts}=slot,start=reset-WEEK;
 const sorted=parts.sort((a,b)=>a.firstAt-b.firstAt||a.reset-b.reset);
 const first=sorted[0],last=sorted.at(-1),flags=new Set();
 if(!parts.length)flags.add('missing_week');
 if(parts.some(p=>p.flags.includes('boundary_gap')))flags.add('boundary_gap');
 if(reset===source.anchor&&source.headStatus==='conflict')flags.add('conflict');
 const edge=bounds(start,reset,now,first&&{at:first.firstAt,micro:Math.round(first.firstRemainingPct*1e6)},
  last&&{at:last.lastAt,micro:Math.round(last.lastRemainingPct*1e6)},source,flags);
 // An observed beginning and end on different quota cycles must never
 // be subtracted from one another, even when the plan did not change.
 if(parts.length>1){
  edge.netDropPct=null;
  edge.firstRemainingPct=edge.firstUsedPct=edge.lastRemainingPct=edge.lastUsedPct=null;
  if(parts.some((p,i)=>i&&p.firstAt-parts[i-1].lastAt>=MINUTE))flags.add('boundary_gap');
 }
 return {key:String(reset),basis:'Plus',isCurrent:reset===source.anchor,reset,start,end:reset,
  nominalStart:start,nominalEnd:reset,...edge,observedBothEnds:edge.isComplete,baselineFlags:orderedSet(flags),parts};
}
const excludedCauses=['mixed_plans','conflict','incomplete','short_window','concentrated','late_sample','unknown_multiplier','insufficient_samples'];
function normalizePart(part,settings){
 const p=normalizePeriod(part,settings);
 let excludedReason=excludedCauses.find(reason=>p.flags.includes(reason))??null;
 if(p.flags.includes('boundary_gap')&&!positive(p.spentPct))excludedReason='boundary_gap';
 if(!positive(p.plusTokens)&&!excludedReason)excludedReason='insufficient_samples';
 const included=!excludedReason;
 return {...p,excludedReason,included,tokenIncluded:included,costIncluded:included&&positive(p.plusCostUsd)&&positive(p.costSpentPct)};
}
function weekTotals(base,settings){
 const parts=base.parts.map(p=>normalizePart(p,settings));
 const used=parts.filter(p=>p.included),priced=used.filter(p=>p.costIncluded);
 const sum=(list,key)=>list.reduce((n,p)=>n+(p[key]??0),0);
 const pct=(list,key)=>Math.round(sum(list,key)*1e6)/1e6;
 const spentPct=pct(used,'spentPct'),costSpentPct=pct(priced,'costSpentPct');
 const pricedSegments=sum(priced,'pricedSegments'),pricedRequests=sum(priced,'pricedRequests');
 const missing=spentPct>costSpentPct;
 const partialCost=missing&&pricedSegments>=2&&pricedRequests>=3&&costSpentPct>=5&&
  3*Math.round(costSpentPct*1e6)>=2*Math.round(spentPct*1e6);
 const covered=costSpentPct>0&&(!missing||partialCost);
 const flags=new Set(base.baselineFlags);
 const excluded=parts.filter(p=>!p.included),reasons=new Set(excluded.map(p=>p.excludedReason));
 if(flags.has('boundary_gap'))reasons.add('boundary_gap');
 if(excluded.length||flags.has('boundary_gap')||flags.has('scan_boundary'))flags.add('partial_week');
 if(missing)flags.add('missing_price');
 if(partialCost)flags.add('partial_price');
 if(!used.length)for(const reason of reasons)flags.add(reason);
 for(const p of used)for(const reason of p.flags)if(!['unknown_multiplier','partial_price'].includes(reason))flags.add(reason);
 const plans=orderedSet(parts.map(p=>p.plan).filter(Boolean));
 const common=used.length&&used.every(p=>p.plan===used[0].plan&&p.multiplier===used[0].multiplier)?used[0]:null;
 if(plans.length>1)flags.add('multiple_plans');
 const weighted=(list,key,weight,denominator)=>{
  if(!positive(denominator))return null;
  const value=list.reduce((a,p)=>a+p[key]*(p[weight]/denominator),0);
  return positive(value)?value:null;
 };
 const plusTokens=weighted(used,'plusTokens','spentPct',spentPct);
 const plusCostUsd=covered?weighted(priced,'plusCostUsd','costSpentPct',costSpentPct):null;
 const usedTokens=sum(used,'usedTokens'),usedCostUsd=sum(priced,'usedCostUsd');
 const allModels=new Set(used.flatMap(p=>p.profile.modelWeights.map(row=>row[0])));
 const input=used.reduce((s,p)=>s+p.profile.input,0),cached=used.reduce((s,p)=>s+p.profile.cached,0);
 const pairedFirstAt=used[0]?.pairedFirstAt??null,pairedLastAt=used.at(-1)?.pairedLastAt??null;
 // Derive from immutable evidence, not the last normalization result:
 // entering a missing multiplier can make a previously excluded part usable.
 const complete=base.observedBothEnds===true&&used.length===parts.length&&
  !['gap','jump','incomplete','conflict','point_conflict','boundary_gap','partial_week'].some(tag=>flags.has(tag));
 const confidence=!positive(plusTokens)?'none':
  flags.has('partial_week')||missing||used.some(p=>p.confidence==='low')?'low':
   !complete||flags.size||used.some(p=>p.confidence!=='high')?'medium':'high';
 return {...base,parts,plans,plan:common?.plan??null,planKey:common?.planKey??null,
  multiplier:common?.multiplier??null,multiplierSource:common?.multiplierSource??null,referenceMultiplier:common?.referenceMultiplier??null,
  excludedParts:excluded.length,excludedReasons:orderedSet(reasons),excludedSpentPct:pct(excluded,'spentPct'),
  boundarySpentPct:pct(parts,'boundarySpentPct'),samples:sum(parts,'samples'),requests:sum(used,'requests'),
  segments:sum(used,'segments'),spentPct,costSpentPct,pricedSegments,pricedRequests,partialCost,
  pairedFirstAt,pairedLastAt,pairedSpanMs:used.length?pairedLastAt-pairedFirstAt:null,
  // Match the comparison coverage numerator and denominator. Excluded
  // cycles must not inflate how much of an included cycle was measured.
  observedSpentPct:used.length?pct(used,'observedSpentPct'):null,
  unmatchedSpentPct:used.length?pct(used,'unmatchedSpentPct'):null,
  excludedObservedSpentPct:pct(excluded,'observedSpentPct'),
  costCoveragePct:spentPct?100*costSpentPct/spentPct:null,cachePct:input>0?100*cached/input:null,modelCount:allModels.size,
  usedTokens:Number.isSafeInteger(usedTokens)&&positive(usedTokens)?usedTokens:null,
  usedCostUsd:covered&&positive(usedCostUsd)?usedCostUsd:null,
  fullTokens:common&&positive(plusTokens)?plusTokens*common.multiplier:null,
  fullCostUsd:common&&positive(plusCostUsd)?plusCostUsd*common.multiplier:null,
  plusTokens,plusCostUsd,confidence,flags:orderedSet(flags),
  isComplete:complete,observationState:complete?'complete':base.firstAt!=null?'partial':'none'};
}
function makePeriod(group,evidence,usage,gaps,unknownCoverage,now){
 const {start,end,reset,points,flags,plans:observed}=group;
 const firstAt=points[0]?.at??null,lastAt=points.at(-1)?.at??null;
 const plan=observed.size===1?[...observed][0]:null;
 if(observed.size>1)flags.add('mixed_plans');
 if(!observed.size)flags.add('unknown_plan');
 if(unknownCoverage)flags.add('incomplete');
 const mixed=flags.has('mixed_plans')||flags.has('conflict');
 const totals=tally(),bins=fragmentSlots(group,evidence.anchor);
 let anchor=points[0],floor=anchor?.micro,lastLevelAt=anchor?.at;
 // Advance a shared cursor in chronological order, so a usage event can
 // contribute to at most one period even if its nominal week overlaps.
 let i=evidence.offset,g=evidence.gap;
 while(i<usage.length&&usage[i].at<=firstAt)i++;
 if(!mixed)for(let n=1;n<points.length;n++){
  const sample=points[n];
  // Count only new lows. Rebounds and subsequent recovery to the old
  // minimum cannot create a second charge for the same quota points.
  const delta=floor-sample.micro;
  if(delta===0&&anchor.micro===floor){lastLevelAt=sample.at;continue}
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
  const begin=i,from=anchor.at,rebound=anchor.micro>floor;
  while(i<usage.length&&usage[i].at<=sample.at)i++;
  // Preserve every request on the plateau but don't treat an idle leading
  // snapshot as evidence of sustained activity. Only the actual balance
  // anchor decides membership at calendar boundaries.
  const supportFrom=begin<i?Math.min(lastLevelAt,usage[begin].at):from;
  lastLevelAt=sample.at;
  while(g<gaps.length&&gaps[g].to<=anchor.at+1)g++;
  const gap=g<gaps.length&&gaps[g].from<=sample.at;
  anchor=sample;
  if(delta<=0){flags.add('jump');continue}
  floor=sample.micro;
  const part=pairedSlot(bins,evidence.anchor,from,sample.at,delta);
  if(gap||begin===i){flags.add('gap');part?.flags.add('gap');continue}
  let tokens=0;
  for(let j=begin;j<i;j++)tokens+=usage[j].total;
  if(!Number.isSafeInteger(tokens)||tokens<=0){flags.add('gap');part?.flags.add('gap');continue}
  const drop={from:supportFrom,to:sample.at,delta,tokens,rapid:i-begin===1&&sample.at-supportFrom<=MINUTE&&delta>=2e6};
  addDrop(totals,usage,begin,i,drop);
  // A descent from above an old low can contain consumption from before
  // and after the rebound. Keep the native history, but don't charge the
  // full numerator to only the smaller low-water decline in a 7-day view.
  if(part&&rebound){part.flags.add('jump');part.flags.add('gap')}
  else if(part)addDrop(part.t,usage,begin,i,drop);
 }
 evidence.offset=i;evidence.gap=g;
 evidence.set(reset,totals);
 const first=points[0],last=points.at(-1),early=end<=reset-MINUTE;
 const edge=bounds(start,end,now,first,last,evidence,flags,early);
 if(edge.windowState==='closed'&&!edge.isComplete)flags.add('partial_period');
 if(group.isCurrent&&evidence.headStatus==='conflict')flags.add('conflict');
 const measured=tallyStats(totals,points.length>1&&!mixed?first.micro-floor:null,edge.elapsedSpanMs,flags);
 // Test late starts once, on the real cycle. Splitting a healthy cycle
 // at a reporting boundary must not manufacture a missing initial balance.
 // Use integer micro-points so an exact one-fifth share remains eligible.
 const peakUsedMicro=first&&!mixed?100e6-floor:null;
 if(positive(measured.fullTokens)&&edge.elapsedSpanMs>=60*MINUTE&&
    edge.startGapMs*2>edge.elapsedSpanMs&&edge.observedSpanMs*4<edge.elapsedSpanMs&&
    totals.spent*5<peakUsedMicro&&!flags.has('short_window')&&!flags.has('concentrated')){
  flags.add('late_sample');measured.flags=orderedSet(flags);measured.confidence='low';
 }
 const period={key:String(reset),start,end,reset,nominalStart:reset-WEEK,nominalEnd:reset,
  plan,planKey:plan?.toLowerCase().replace(/ /g,'')??null,isCurrent:group.isCurrent,
  samples:points.length,peakUsedPct:peakUsedMicro==null?null:peakUsedMicro/1e6,...edge,...measured};
 for(const bin of bins.values())saveFragment(bin,period,evidence,now);
 return period;
}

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
export function weeklyHistory({now,plan,currentReset,samples=[],usage=[],incomplete=false,gaps=[],multipliers={},overrides,
 historyStart,historyEnd,observedThrough,headStatus}={}){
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
 const anchor=ordered.find(g=>g.isCurrent)?.reset??null;
 const context={};
 if(validTime(historyStart)&&historyStart<=now)context.historyStart=historyStart;
 if(validTime(historyEnd)&&historyEnd<=now)context.historyEnd=historyEnd;
 if(validTime(observedThrough)&&observedThrough<=now)context.observedThrough=observedThrough;
 if(['aligned','newer_same_cycle','conflict'].includes(headStatus))context.headStatus=headStatus;
 Object.assign(evidence,context,{offset:0,gap:0,anchor,ranges,slots:new Map()});
 const names=orderedSet(readings.map(u=>u.model).filter(n=>typeof n==='string'&&n));
 evidence.modelIndex=new Map(names.map((name,i)=>[name,i]));
 const periods=ordered.map(g=>makePeriod(g,evidence,readings,ranges,unknownCoverage,now)).reverse();
 const live=periods.find(p=>p.isCurrent),prior=live&&periods.find(p=>p.reset<live.reset);
 const comparisonFlags=live&&prior&&live.reset-prior.reset<=2*WEEK-MINUTE?
  activityChanges(evidence.get(live.reset),evidence.get(prior.reset)):[];
 const partial=!!incomplete||!!ranges.length;
 const weekly={...weekView(evidence,now),...context,incomplete:partial};
 return compareWeeklyHistory({periods,comparisonFlags,incomplete:partial,...context,weekly},overrides??multipliers);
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

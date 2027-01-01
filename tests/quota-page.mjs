// Synthetic fixtures only. The package path is the same argument as other UI tests.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {join,resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {DatabaseSync} from 'node:sqlite';
import {zstdCompressSync} from 'node:zlib';
import {runInNewContext} from 'node:vm';
const pkg=resolve(process.argv[2]);
const home=fs.mkdtempSync(join(process.cwd(),'quota-synthetic-'));
process.env.CODEX_HOME=home;
process.env.PT_LOCAL_DATA=join(home,'isolated-workspace');
process.env.PT_ISOLATED='1';
delete process.env.CODEX_THREAD_ID;
const {quotaOverview}=await import(pathToFileURL(join(pkg,'quota-page.mjs')));
const {weeklyHistory,compareWeeklyHistory}=await import(pathToFileURL(join(pkg,'indicators.mjs')));
const empty={plan:null,asOf:null,groups:[{label:'Codex',weekly:null,short:null}]};
assert.deepEqual(await quotaOverview(),empty);
const db=new DatabaseSync(join(home,'state_5.sqlite'));
db.exec('CREATE TABLE threads(id TEXT PRIMARY KEY, creator_account_id TEXT, creator_user_id TEXT, rollout_path TEXT, source TEXT, model TEXT, created_at_ms INTEGER, updated_at_ms INTEGER, tokens_used INTEGER, archived INTEGER, cwd TEXT)');
const now=Math.floor(Date.now()/1000)*1000-20000;
const week=10080*60000,start=now-7200000,reset=start+week,shortReset=now+4*3600000;
const sessions=join(home,'sessions');fs.mkdirSync(sessions);
function add(id,owner='one',user='local',path=join(sessions,'rollout-2000-01-01T00-00-00-'+id+'.jsonl')){
 db.prepare('INSERT INTO threads VALUES (?,?,?,?,?,?,?,?,?,?,?)').run(id,owner,user,path,'appServer','gpt-6.2-sol',start-10000,now,0,0,'SENSITIVE_FOLDER');
 return path;
}
const file=add('aa');
const quota=(at,limits,thread='aa')=>JSON.stringify({timestamp:new Date(at).toISOString(),type:'event_msg',payload:{
 type:'token_count',thread_id:thread,info:null,rate_limits:{limit_id:'codex',plan_type:'pro',limit_name:'PRIVATE_LABEL',credits:{label:'PRIVATE_BALANCE'},...limits}
}});
const bucket=(mins,end,amount)=>({window_minutes:mins,resets_at:end/1000,used_percent:amount});
const use=(at,id,model='gpt-6.2-sol')=>JSON.stringify({type:'token_usage_record',timestamp:new Date(at).toISOString(),
 payload:{thread_id:'aa',turn_id:'example',response_id:id,model,usage:{total_tokens:1100,input_tokens:1000,cached_input_tokens:500,output_tokens:100,reasoning_output_tokens:25}}});
const write=(path,lines)=>fs.writeFileSync(path,lines.join('\n')+'\n');
// Exercise the same quota functions shipped to the view, without a browser or account.
const workspace=fs.readFileSync(join(pkg,'PowerTools','workspace.js'),'utf8');
const money=runInNewContext(fs.readFileSync(join(pkg,'PowerTools','amounts.js'),'utf8')+'\n;globalThis.__ptMoney',{}, {timeout:1000});
const source=workspace.includes('// SUITE_MODULES')?fs.readFileSync(new URL('../scripts/quota-ui.js',import.meta.url),'utf8'):workspace;
const library=workspace.includes('// SUITE_MODULES')?fs.readFileSync(new URL('../scripts/library-ui.js',import.meta.url),'utf8'):workspace;
const lo=source.indexOf('function quotaDateLabel('),hi=source.indexOf('function QuotaDashboard()',lo);
assert.ok(lo>=0&&hi>lo,'quota UI not found');
const plotStart=library.indexOf('function quotaUnitPlot('),chartStart=library.indexOf('function QuotaUnitChart(',plotStart);
const chartEnd=library.indexOf('\n}',chartStart);
assert.ok(plotStart>=0&&chartStart>plotStart&&chartEnd>chartStart,'weekly plot not found');
function quotaUi(lang='zh-CN',tokenUnit='exact'){
 // Mount the original chart with the actual props built by the history card.
 // The mock supplies only initial hook state. No browser or layout is required.
 return runInNewContext('(()=>{'+library.slice(plotStart,chartEnd+2)+'\n'+source.slice(lo,hi)+
  ';return {quotaWeeklyPace,quotaSparkline,quotaSeries,QuotaBurnCard,QuotaPeriod,quotaWithEstimates,needsQuotaDetails,WeeklyHistoryContent,QuotaUnitChart,quotaUnitPlot}})()',{
  text:(zh,en)=>lang==='en'?en:zh,t:s=>s,language:()=>lang,ico:()=>null,rt:{icons:{}},
  R:{Fragment:'fragment',useRef:()=>({current:null}),useMemo:f=>f(),useId:()=>'test-axis',useLayoutEffect:()=>{},useState:v=>[v,()=>{}]},
  settings:{tokenUnit},extra:{},__ptMoney:money,
  h:(tag,props,...children)=>({tag,props,children})
 },{timeout:1000});
}
const ui=quotaUi();
const day=86400000;
const pace=(remaining,observed,clock=observed)=>ui.quotaWeeklyPace({remaining,mins:10080,reset},start+observed,start+clock);
const later=pace(70,day,3*day);
assert.equal(later.tick,57.14,'reference tick follows the current time');
assert.ok(later.lines.some(s=>s.includes('第 4 / 7 天')));
assert.ok(later.lines.some(s=>s.includes('18%/天')),'remaining daily allowance uses current time');
assert.ok(later.lines.some(s=>s.includes('观测')&&s.includes('2.3 天')),'projection uses the original observation');
assert.equal(pace(70,day,week),null);
assert.equal(pace(70,2*day,day),null);
assert.equal(pace(99.9,day),null);
assert.equal(pace(15,week-1000).tick,2);
assert.equal(pace(98,1).tick,98);
assert.match(pace(50,day/4-1).lines.join('|'),/前 6 小时/);
assert.doesNotMatch(pace(50,day/4).lines.join('|'),/前 6 小时/);
assert.match(pace(40,week/2).lines.join('|'),/超前 10%/);
assert.match(pace(55,week/2).lines.join('|'),/结余 \+5%/);
assert.match(pace(54.9,week/2).lines.join('|'),/节奏平稳/);
assert.doesNotMatch(pace(98.1,day).lines.join('|'),/预计可撑/);
assert.match(pace(98,day).lines.join('|'),/预计可撑至重置/);
assert.match(pace(50,day/8,day*2).tooltip,/末次观测/);
assert.doesNotMatch(later.lines.join('|'),/末次观测/,'timestamp belongs in the tooltip');
assert.doesNotMatch(pace(50,day/8,day*2).lines.join('|'),/预计可撑/);
const shown=(at,remaining=70)=>ui.QuotaPeriod({
 period:{reset,mins:10080,remaining,points:[{at:start+day,remaining}],estimateTokens:1000,estimateUsd:1},
 weekly:true,index:0,now:at,groupLabel:'demo',open:'',setOpen:()=>{},attributable:true
});
const lookup=(node,key)=>node?.props?.['data-testid']===key?node:
 node?.children?.map(c=>lookup(c,key)).find(Boolean);
const live=shown(start+3*day),expired=shown(reset);
assert.equal(lookup(live,'agy-quota-pace-tick').props.style.left,'57.14%');
assert.match(lookup(live,'agy-quota-panel-weekly-row-0').props['data-pt-tip'],/末次观测/);
assert.equal(lookup(expired,'agy-quota-pace-tick'),undefined);
assert.doesNotMatch(JSON.stringify(expired),/≈|70\.0%/);
assert.match(JSON.stringify(expired),/待更新/);
assert.equal(lookup(shown(start+3*day,99.9),'agy-quota-pace-tick'),undefined);
assert.match(pace(60,6.5*day).lines.join('|'),/最后一天剩余 60%/);
const closeTo=(actual,expected)=>{
 assert.ok(Number.isFinite(actual)&&Math.abs(actual-expected)<1e-10,'unexpected amount '+actual+' instead of '+expected);
};
function noSegment(period){
 for(const key of ['segmentEstimateTokens','segmentEstimateUsd','segmentStart','segmentEnd','segmentRequests','segmentUsedPercent'])
  assert.equal(period[key],null,key+' must not be inferred');
}
function noProjection(period){
 assert.equal(period.estimateTokens,null);assert.equal(period.estimateUsd,null);noSegment(period);
}
function noLedger(period){
 noProjection(period);
 for(const field of ['tokens','costUsd','observedTokens','pricedUsd'])assert.equal(period[field],null,field+' must be unknown');
}
function partialLedger(period,tokens,cost){
 assert.equal(period.estimateReason,'incomplete');assert.equal(period.partialUsage,true);
 assert.equal(period.tokens,null);assert.equal(period.costUsd,null);noProjection(period);
 assert.equal(period.observedTokens,tokens);closeTo(period.pricedUsd,cost);
}
async function usageCases(scope){
 const fee=.00205;
 const priced=[use(now-6000,'first'),use(now-5000,'second'),use(now-4000,'third')];
 const observation=(used=20,at=now)=>quota(at,{plan_type:'pro_max',primary:bucket(300,shortReset,77),secondary:bucket(10080,reset,used)});
 const read=async (lines,options={})=>{
  write(file,lines);
  const fast=await quotaOverview();
  assert.equal(fast.plan,'Pro Max');assert.equal(fast.groups.length,1);assert.equal(fast.groups[0].short,null);
  assert.equal(fast.groups[0].weekly.estimateReason,'pending');noLedger(fast.groups[0].weekly);
  assert.equal(typeof fast.snapshotId,'string');assert.equal(fast.snapshotId.length,24);
  const detail=await quotaOverview({...options,enrich:true,snapshotId:fast.snapshotId});
  assert.equal(detail.snapshotId,fast.snapshotId);assert.equal(detail.plan,'Pro Max');
  assert.equal(detail.groups.length,1);assert.equal(detail.groups[0].short,null);
  assert.doesNotMatch(JSON.stringify(detail),/PRIVATE|SENSITIVE|rollout|credit|thread_id|account_id|user_id|used_percent|unpriced-model/);
  return detail.groups[0].weekly;
 };
 // These two cases returned two dashes in the earlier component even though
 // the measured token count and its full known cost were already available.
 const fewer=await read([...priced.slice(0,2),observation()]);
 assert.equal(fewer.estimateReason,'too_few');noProjection(fewer);
 assert.equal(fewer.tokens,2200);assert.equal(fewer.observedTokens,2200);
 closeTo(fewer.costUsd,2*fee);closeTo(fewer.pricedUsd,2*fee);
 assert.equal(fewer.requests,2);assert.equal(fewer.pricedRequests,2);
 assert.equal(fewer.partialUsage,false);assert.equal(fewer.partialPrice,false);
 const late=await read([...priced,observation(),use(now+50,'late')]);
 assert.equal(late.estimateReason,'after_snapshot');noProjection(late);
 assert.equal(late.tokens,4400);assert.equal(late.observedTokens,4400);closeTo(late.costUsd,4*fee);
 const equal=await read([...priced,observation(20,now-4000)]);
 assert.equal(equal.estimateReason,'ok');assert.equal(equal.tokens,3300);
 assert.equal(equal.estimateTokens,16500);closeTo(equal.estimateUsd,15*fee);
 const full=await read([...priced,priced[1],observation()]);
 assert.equal(full.estimateReason,'ok');assert.equal(full.requests,3);assert.equal(full.pricedRequests,3);
 assert.equal(full.tokens,3300);assert.equal(full.observedTokens,3300);closeTo(full.costUsd,3*fee);
 assert.equal(full.estimateTokens,16500);closeTo(full.estimateUsd,15*fee);
 const foreign=use(now-8000,'foreign-request').replace('"thread_id":"aa"','"thread_id":"not-aa"');
 const scoped=await read([foreign,...priced,observation()]);
 assert.equal(scoped.requests,3);assert.equal(scoped.tokens,3300);closeTo(scoped.costUsd,3*fee);
 assert.equal(scoped.estimateTokens,16500,'foreign usage cannot enter either numerator');
 const conflict=await read([...priced,use(now-6000,'first','unpriced-model'),observation()]);
 assert.equal(conflict.estimateReason,'incomplete');assert.equal(conflict.partialUsage,true);
 assert.equal(conflict.observedTokens,3300);assert.equal(conflict.tokens,null);noProjection(conflict);
 const below=await read([...priced,observation(.9999)]);
 assert.equal(below.estimateReason,'below_threshold');noProjection(below);
 assert.equal(below.tokens,3300);closeTo(below.costUsd,3*fee);
 const threshold=await read([...priced,observation(1)]);
 assert.equal(threshold.estimateReason,'ok');assert.equal(threshold.estimateTokens,330000);
 closeTo(threshold.estimateUsd,300*fee);
 const unstable=await read([...priced,observation(22,now-1000),observation(20)]);
 assert.equal(unstable.estimateReason,'unstable');noProjection(unstable);
 assert.equal(unstable.tokens,3300);closeTo(unstable.costUsd,3*fee);
 // One unpriced row must not stop later priced requests from contributing.
 const missingPrice=use(now-7000,'unpriced','unpriced-model');
 const mixed=await read([missingPrice,...priced,observation()]);
 assert.equal(mixed.estimateReason,'unpriced');assert.equal(mixed.partialPrice,true);
 assert.equal(mixed.partialUsage,false);assert.equal(mixed.tokens,4400);assert.equal(mixed.observedTokens,4400);
 assert.equal(mixed.requests,4);assert.equal(mixed.pricedRequests,3);closeTo(mixed.pricedUsd,3*fee);
 assert.equal(mixed.costUsd,null);assert.equal(mixed.estimateUsd,null);assert.equal(mixed.estimateTokens,22000);
 const unpriced=await read([missingPrice,use(now-6000,'m2','unpriced-model'),use(now-5000,'m3','unpriced-model'),observation()]);
 assert.equal(unpriced.pricedRequests,0);assert.equal(unpriced.requests,3);assert.equal(unpriced.partialPrice,true);
 assert.equal(unpriced.pricedUsd,null);assert.equal(unpriced.costUsd,null);assert.equal(unpriced.estimateUsd,null);
 assert.equal(unpriced.tokens,3300);assert.equal(unpriced.estimateTokens,16500);
 const none=await read([observation()]);assert.equal(none.estimateReason,'no_usage');noLedger(none);
 write(file,[...priced,observation()]);
 fs.appendFileSync(file,use(now+1,'unfinished').slice(0,-10));
 const cut=(await quotaOverview({enrich:true})).groups[0].weekly;
 partialLedger(cut,3300,3*fee);
 // A restored complete line is included once; no stale partial state remains.
 const repaired=await read([...priced,observation(),use(now+1,'unfinished')]);
 assert.equal(repaired.tokens,4400);assert.equal(repaired.partialUsage,false);assert.equal(repaired.requests,4);
 const prepared={scope,from:start,to:now,missing:0,broken:0,
  items:priced.map((_,i)=>({kind:'usage',at:now-6000+1000*i,model:'gpt-6.2-sol',total:1100,input:1000,cached:500,output:100}))};
 const indexed=await read([observation()],{set:prepared});
 assert.equal(indexed.tokens,full.tokens);closeTo(indexed.costUsd,full.costUsd);
 for(const bad of [{scope:'another-account'},{range:0},{from:start+1},{to:now-1},{items:null},{missing:-1},{broken:null}]){
  const rejected=await read([observation()],{set:{...prepared,...bad}});
  noLedger(rejected);assert.equal(rejected.estimateReason,'incomplete');
 }
 for(const partial of [{missing:1},{broken:1}]){
  const partialResult=await read([observation()],{set:{...prepared,...partial}});
  partialLedger(partialResult,3300,3*fee);
 }
 const zeroUsage=await read([observation()],{set:{...prepared,items:[
  {kind:'usage',at:now-500,total:0,model:'gpt-6.2-sol',input:0,cached:0,output:0}
 ]}});
 assert.equal(zeroUsage.requests,0);assert.equal(zeroUsage.estimateReason,'no_usage');noLedger(zeroUsage);
 const duplicate={...prepared.items[0],responseId:'mirror-id'};
 const conflicting=await read([observation()],{set:{...prepared,items:[duplicate,{...duplicate,total:2200,input:2100}]}});
 partialLedger(conflicting,1100,fee);assert.equal(conflicting.requests,1);
 // Identical timestamps cannot authorize a reply from a different history.
 write(file,[...priced,observation(20)]);
 const prior=await quotaOverview();
 write(file,[...priced,observation(25)]);
 const changed=await quotaOverview({enrich:true,snapshotId:prior.snapshotId});
 assert.notEqual(changed.snapshotId,prior.snapshotId);assert.equal(changed.asOf,prior.asOf);
 assert.equal(changed.groups[0].weekly.remaining,75);noLedger(changed.groups[0].weekly);
 assert.equal(changed.groups[0].weekly.estimateReason,'pending');
 const fresh=await quotaOverview({enrich:true,snapshotId:changed.snapshotId});
 assert.equal(fresh.groups[0].weekly.estimateTokens,13200);
 assert.equal(ui.needsQuotaDetails(changed,now),true);
 const merged=ui.quotaWithEstimates(changed,fresh,now);
 assert.equal(merged.groups[0].weekly.tokens,3300);
 assert.equal(merged.groups[0].weekly.pricedUsd,fresh.groups[0].weekly.pricedUsd);
 assert.equal(ui.needsQuotaDetails(merged,now),false);
 assert.equal(ui.quotaWithEstimates(prior,fresh,now),prior,'different snapshot must not alter visible values');
 const wrongHistory=structuredClone(fresh);
 wrongHistory.groups[0].weekly.points[0].at--;
 assert.equal(ui.quotaWithEstimates(changed,wrongHistory,now),changed,'history change hidden by equal balance');
 assert.equal(ui.quotaWithEstimates(changed,{...fresh,plan:'Pro'},now),changed);
 assert.equal(ui.quotaWithEstimates(changed,fresh,reset),changed,'expired window must not accept delayed detail');
 write(file,[...priced,observation(8,now-2000),observation(25)]);
 const replacement=await quotaOverview({enrich:true,snapshotId:fresh.snapshotId});
 assert.notEqual(replacement.snapshotId,fresh.snapshotId,'old series changed without moving its last point');
 assert.equal(replacement.asOf,fresh.asOf);assert.equal(replacement.groups[0].weekly.remaining,75);
 noLedger(replacement.groups[0].weekly);
 // A small recovery cannot support a whole-cycle estimate. A subsequent
 // fully priced, uninterrupted segment may independently support one.
 const times=[now-12000,now-10500,now-9000,now-5000,now];
 const used=[12,11,12,13,15];
 const segmentRows=[use(times[2],'anchor'),use(now-8000,'segment-a'),use(now-3500,'segment-b'),use(now,'end-inclusive')];
 const sequence=(values=used,items=segmentRows)=>[
  ...values.map((n,i)=>observation(n,times[i])),...items
 ].sort((a,b)=>JSON.parse(a).timestamp.localeCompare(JSON.parse(b).timestamp));
 const segment=await read(sequence());
 assert.equal(segment.estimateReason,'stable_segment');
 assert.equal(segment.estimateTokens,null);assert.equal(segment.estimateUsd,null);
 assert.equal(segment.tokens,4400);assert.equal(segment.requests,4);closeTo(segment.costUsd,4*fee);
 assert.equal(segment.segmentStart,times[2]);assert.equal(segment.segmentEnd,times[4]);
 assert.equal(segment.segmentRequests,3,'anchor excluded; last timestamp included');
 closeTo(segment.segmentUsedPercent,3);closeTo(segment.segmentEstimateTokens,110000);
 closeTo(segment.segmentEstimateUsd,.205);
 for(const rows of [
  sequence([30,10,30,31,33]),                 // a reset-sized recovery
  sequence([18,10,11,14,16]),                 // has not yet recovered to 18
  sequence([12,11,12,12.3,12.9]),             // insufficient segment consumption
  sequence(used,segmentRows.slice(0,3)),        // only two post-anchor requests
  sequence(used,[...segmentRows,use(now+1,'after-end')]),
  sequence(used,[...segmentRows,missingPrice]),
  sequence(used,[...segmentRows,use(now-11000,'before-recovery','unpriced-model')])
 ]){
  const blocked=await read(rows);
  noProjection(blocked);
  assert.notEqual(blocked.estimateReason,'stable_segment');
  assert.ok(blocked.observedTokens>0);
 }
 write(file,sequence());
 fs.appendFileSync(file,use(now+1,'broken-segment').slice(0,-10));
 partialLedger((await quotaOverview({enrich:true})).groups[0].weekly,4400,4*fee);
 // Missing, unused subagent placeholders must not displace the one real
 // ledger from the read budget. A capped period still cannot be projected.
 write(file,[...priced,observation()]);
 db.prepare("WITH RECURSIVE seq(i) AS (VALUES(1) UNION ALL SELECT i+1 FROM seq WHERE i<1537) INSERT INTO threads SELECT 'pad-'||i,'one','local',?||i||'.jsonl','subagent','gpt-6.2-sol',?,?+i,0,0,'demo' FROM seq")
  .run(join(sessions,'rollout-2000-01-01T00-00-00-pad-'),start,now);
 try{
  partialLedger((await quotaOverview({enrich:true})).groups[0].weekly,3300,3*fee);
 }finally{db.prepare("DELETE FROM threads WHERE id LIKE 'pad-%'").run()}
 return {fewer,late,full,below,unstable,mixed,unpriced,none,cut,segment};
}
// Inspect the same quota period component used by the packaged dashboard.
// Flatten visible children only; tooltip text cannot substitute for a number.
const visibleText=node=>typeof node==='string'||typeof node==='number'?String(node):
 (Array.isArray(node)?node:node?.children||[]).map(visibleText).join('');
function checkBreakdown(cases){
 const inspect=(period,options={})=>{
  const view=ui.QuotaPeriod({period,weekly:true,index:0,now,groupLabel:'demo',open:'',setOpen(){},
   attributable:true,metrics:'ready',...options});
  const part=id=>lookup(view,'pt-quota-'+id+'-weekly-0');
  const panel=part('breakdown'),mode=part('mode');
  assert.ok(panel,'weekly metrics must be rendered');
  return {panel,mode,state:panel.props['data-state'],basis:panel.props['data-basis'],
   title:visibleText(mode),tokens:visibleText(part('estimate-tokens')),usd:visibleText(part('estimate-cost'))};
 };
 function amount(value,mode,tokens,usd){
  assert.equal(value.title,mode);
  assert.ok(value.tokens.replaceAll(',','').includes(String(tokens)),value.tokens+' missing '+tokens);
  assert.equal(value.usd,'≈'+money.formatCurrency(usd,'USD',{}));
 }
 for(const [period,tokens,usd] of [[cases.fewer,2200,.0041],[cases.late,4400,.0082],
       [cases.below,3300,.00615],[cases.unstable,3300,.00615]]){
  const result=inspect(period);
  assert.equal(result.state,'usage');assert.equal(result.basis,'usage');
  amount(result,'本周已用',tokens,usd);
  assert.doesNotMatch(result.tokens,/≈|满额估算/);
 }
 for(const [period,basis,tokens,usd,spent,cost] of [
  [cases.full,'full',16500,.03075,3300,.00615],
  [cases.segment,'segment',110000,cases.segment.segmentEstimateUsd,4400,.0082]
 ]){
  let showUsage;
  const render=()=>inspect(period,{showUsage,toggleUsage:next=>{showUsage=next}});
  const projected=render();
  assert.equal(projected.state,'estimate');assert.equal(projected.basis,basis);
  amount(projected,'满额估算',tokens,usd);
  assert.equal(projected.mode.tag,'button');
  if(basis==='segment')assert.match(JSON.stringify(projected.panel),/按稳定区间推算/);
  projected.mode.props.onClick({stopPropagation(){}});
  assert.equal(showUsage,true);
  const observed=render();assert.equal(observed.basis,'usage');assert.equal(observed.state,'usage');
  amount(observed,'本周已用',spent,cost);
  observed.mode.props.onClick({stopPropagation(){}});
  assert.equal(showUsage,false);assert.equal(render().basis,basis);
 }
 const mixed=inspect(cases.mixed);
 assert.equal(mixed.state,'usage');assert.equal(mixed.basis,'usage');
 assert.ok(mixed.tokens.replaceAll(',','').includes('4400'));assert.equal(mixed.usd,'部分 ≈$0.0062');
 assert.match(mixed.usd,/部分/);assert.match(JSON.stringify(mixed.panel),/已计价 3\/4/);
 const tokenOnly=inspect(cases.mixed,{showUsage:false});
 assert.equal(tokenOnly.basis,'full');assert.match(tokenOnly.tokens,/≈22,000/);
 assert.equal(tokenOnly.usd,'缺少报价','a known subtotal must not be rendered as a projected price');
 const incomplete=inspect(cases.cut);
 assert.equal(incomplete.state,'usage');assert.equal(incomplete.basis,'usage');
 assert.ok(incomplete.tokens.replaceAll(',','').includes('3300'));assert.equal(incomplete.usd,'部分 ≈$0.0062');
 assert.match(incomplete.usd,/部分/);assert.match(incomplete.tokens,/部分/);
 const unpriced=inspect(cases.unpriced);
 assert.equal(unpriced.usd,'缺少报价');assert.equal(unpriced.basis,'usage');
 assert.doesNotMatch(unpriced.usd,/\d/,'all missing prices are not $0');
 const none=inspect(cases.none);
 assert.equal(none.state,'empty');assert.doesNotMatch(none.tokens+none.usd,/\d/);
 const tiny=inspect({...cases.fewer,costUsd:.000001,pricedUsd:.000001});
 assert.equal(tiny.usd,'<$0.0001');
 const falseZero=inspect({...cases.none,observedTokens:0,pricedUsd:0,estimateTokens:0,estimateUsd:0});
 assert.equal(falseZero.state,'empty');assert.doesNotMatch(falseZero.usd+falseZero.tokens,/\d/);
 for(const metrics of ['loading','error','changed']){
  const guarded=inspect(cases.full,{metrics});
  assert.equal(guarded.state,metrics);assert.doesNotMatch(guarded.tokens+guarded.usd,/\d/);
 }
 const multi=inspect(cases.full,{attributable:false});
 assert.equal(multi.state,'unattributed');assert.doesNotMatch(multi.tokens+multi.usd,/\d/);
}
function limitedWeeklySamples(){
 // Three artificial cycles with the same low projected middle value.
 // Change only observation timing or the unobserved portion of consumption.
 const end=Date.UTC(2027,3,10,6),minute=60000;
 const spread=[0,60,120,180,240,300,360,420];
 const cycle=(reset,times,low=false,hoursLeft=96,initial=88)=>{
  const first=reset-hoursLeft*60*minute,spent=[0,1,3,5,7,9,11,12];
  const samples=times.map((m,i)=>({at:first+m*minute,reset,remaining:initial-spent[i],plan:'Plus'}));
  const usage=samples.slice(1).map((s,i)=>{
   const amount=(spent[i+1]-spent[i])*(low?50:250);
   return {at:s.at,total:amount,costUsd:amount/2000,model:'demo-model',eventId:reset+'-'+i};
  });
  return {samples,usage};
 };
 const all=(node,id)=>[...(node?.props?.['data-testid']===id?[node]:[]),...(node?.children||[]).flatMap(c=>all(c,id))];
 for(const [times,limited,hoursLeft,initial] of [
  [[0,2,4,6,8,10,12,16],'short_window'],
  [[0,200,201,202,203,204,205,420],'concentrated'],
  [spread,'late_sample',30,21],
  [[0,2,4,6,8,10,12,16],'short_window',30,21],
  [[0,200,201,202,203,204,205,420],'concentrated',30,21],
  // All three boundaries are strict: half elapsed, one quarter observed,
  // and one fifth of the greatest recorded use actually paired.
  [spread,null,84,21],
  [spread.map(m=>m*6),null,59,21],
  [spread,null,30,52],
  [spread,'late_sample',30,51.999999],
  [spread,null]
 ]){
  const cycles=[cycle(end-2*week,spread),cycle(end-week,times,true,hoursLeft,initial),cycle(end,spread)];
  const history=weeklyHistory({now:end-day,plan:'Plus',currentReset:end,
   samples:cycles.flatMap(c=>c.samples),usage:cycles.flatMap(c=>c.usage)});
  const middle=history.previous;
  assert.equal(middle.observedSpanMs,times.at(-1)*minute);
  closeTo(middle.peakUsedPct,100-(initial??88)+12);
  assert.equal(middle.flags.includes('late_sample'),limited==='late_sample');
  assert.equal(middle.spentPct,12);assert.equal(middle.usedTokens,600);
  assert.equal(middle.fullTokens,5000);closeTo(middle.fullCostUsd,2.5);closeTo(middle.plusCostUsd,2.5);
  const card=ui.WeeklyHistoryContent({history,selectedKey:middle.key,metric:'costUsd',basis:'reset'});
  const summary=lookup(card,'pt-weekly-comparison'),info=lookup(card,'pt-weekly-observation');
  const chart=card.children.find(n=>n?.tag===ui.QuotaUnitChart);
  const graph=chart.tag(chart.props),plot=ui.quotaUnitPlot(chart.props.points,480,'zh-CN',chart.props.formatValue,false);
  const marker=all(graph,'pt-unit-point').find(p=>p.props['data-key']===middle.key);
  assert.ok(marker,'the numeric observation must stay visible');
  assert.equal(plot.rows[1].value,2.5);assert.equal(plot.rows[1].valid,true);
  if(limited){
   assert.ok(middle.flags.includes(limited));assert.equal(middle.confidence,'low');
   for(const metric of ['costUsd','tokens']){
    const diff=history.comparisons[metric];
    assert.equal(diff.direction,'unknown');assert.equal(diff.changePct,null);assert.equal(diff.reason,limited);
   }
   assert.equal(summary.props['data-direction'],'unknown');
   assert.equal(summary.props['data-confidence'],'low');
   assert.match(visibleText(summary),limited==='short_window'?/短时样本.*不参与环比/:
    limited==='concentrated'?/样本集中.*不参与环比/:/缺少周期前段读数.*不参与环比/);
   assert.doesNotMatch(visibleText(summary),/多了|少了|基本不变|[+−]\d/);
   assert.equal(info.props['data-sample'],limited);
   assert.equal(info.props['data-confidence'],'low');
   assert.ok(lookup(card,'pt-weekly-observed-time'));assert.ok(lookup(card,'pt-weekly-measured'));
   assert.match(visibleText(lookup(card,'pt-weekly-projection')),/\$2\.50/);
   assert.equal(marker.props['data-sample'],limited);assert.match(marker.props.className,/is-short-sample/);
   assert.equal(marker.props.fill,'var(--card)','selected short sample is hollow');
   assert.match(all(graph,'pt-unit-hit').find(p=>p.props['data-key']===middle.key).props['aria-label'],/不参与环比/);
   assert.equal(plot.rows[1].continuous,false);assert.equal(plot.rows[2].continuous,false);
   assert.equal(all(graph,'pt-unit-path').length,0,'neither neighbor connects across the flagged observation');
  }else{
   assert.equal(history.comparison.direction,'increase');closeTo(history.comparison.changePct,400);
   assert.equal(summary.props['data-direction'],'increase');assert.match(visibleText(summary),/多了 400\.0%/);
   assert.doesNotMatch(marker.props.className,/is-short-sample/);
   assert.equal(plot.rows[1].continuous,true);assert.equal(plot.rows[2].continuous,true);
   assert.equal(all(graph,'pt-unit-path').length,1,'same low value with sufficient coverage stays connected');
  }
 }
 const fresh=cycle(end,[0,2,4,6,8,10,12,14],true,167.5,21);
 const firstHour=weeklyHistory({now:end-week+59*minute,currentReset:end,plan:'Plus',...fresh});
 assert.equal(firstHour.current.fullTokens,5000);
 assert.ok(!firstHour.current.flags.some(flag=>['short_window','concentrated','late_sample'].includes(flag)),
  'a newly opened cycle cannot be marked as late before the first hour has elapsed');
 const thin=cycle(end,spread,true,30,21);
 const noEstimate=weeklyHistory({now:end-day,currentReset:end,plan:'Plus',...thin,usage:thin.usage.slice(0,2)});
 assert.equal(noEstimate.current.fullTokens,null);
 assert.ok(noEstimate.current.flags.includes('insufficient_samples')&&!noEstimate.current.flags.includes('late_sample'));
 console.log('Late samples retain raw estimates, skip weekly totals, break the chart line and respect all three strict thresholds.');
 console.log('Sparse and concentrated observations retained as hollow points without comparisons; distributed control remains eligible.');
}
async function requestLifecycle(){
 const {invokeHost}=await import(pathToFileURL(join(pkg,'workspace.mjs')));
 const ask=body=>invokeHost({op:'quotaOverview',body:JSON.stringify(body)});
 const rows=[use(now-3000,'pending-a'),use(now-2000,'pending-b'),use(now-1000,'pending-c')];
 const snapshot=used=>quota(now,{plan_type:'pro_max',secondary:bucket(10080,reset,used)});
 write(file,[...rows,snapshot(20)]);
 const quick=await ask({}),ticket=quick.snapshotId;
 assert.match(ticket,/^[a-f0-9]{24}$/);
 const detail={snapshotId:ticket,enrich:true};
 const history={snapshotId:ticket,history:true,historyScopeId:quick.historyScopeId};
 for(const request of [detail,history]){
  const pre=new AbortController();pre.abort();
  assert.deepEqual(await quotaOverview({...request,signal:pre.signal}),empty);
  const controller=new AbortController();
  const inFlight=quotaOverview({...request,signal:controller.signal});
  controller.abort();
  assert.deepEqual(await inFlight,empty,'cancelled reads must never publish usage, a history or partial totals');
 }
 const original=await ask(detail);
 assert.equal(original.groups[0].weekly.tokens,3300);
 closeTo(original.groups[0].weekly.costUsd,.00615);
 for(const requestId of ['q-0','q-01','q-1234567890123456',false,'',null]){
  await assert.rejects(ask({...detail,requestId}),/INVALID_DATA/);
 }
 await assert.rejects(ask({enrich:true,requestId:'q-1'}),/INVALID_DATA/);
 await assert.rejects(ask({...detail,requestId:'q-1',cancel:true,items:[]}),/INVALID_DATA/);
 const a={...detail,requestId:'q-1'},b={...detail,requestId:'q-2'};
 // No sleep or timing race: request dispatch registers the job, then yields
 // while reading the observations. Cancel only that operation, not its peers.
 const stopped=assert.rejects(ask(a),/CANCELLED/);
 assert.equal((await ask({...b,cancel:true})).cancelled,false);
 assert.equal((await ask({...a,cancel:true})).cancelled,true);
 const next=ask(b);
 assert.equal((await ask({...a,cancel:true})).cancelled,false,'late cancellation must not abort a reopened view');
 const info=invokeHost({op:'info'});
 const refreshed=ask({});
 await stopped;
 assert.equal((await info).platform,process.platform);
 assert.equal((await refreshed).snapshotId,ticket);
 assert.deepEqual(await next,original,'re-entered view must produce the same aggregate as the uncancelled path');
 assert.equal((await ask({...b,cancel:true})).cancelled,false);
 const h={...history,requestId:'q-3',refresh:true};
 const historyStop=assert.rejects(ask(h),/CANCELLED/);
 const independentFees=ask({...detail,requestId:'q-4'});
 assert.equal((await ask({...history,requestId:h.requestId,cancel:true})).cancelled,true);
 await historyStop;
 assert.deepEqual(await independentFees,original,'cancelling history must leave cost enrichment intact');
 const resumed=await ask({...history,requestId:'q-5'});
 assert.ok(resumed.weeklyHistory?.current);
 write(file,[...rows,snapshot(25)]);
 const obsolete=await ask({...detail,requestId:'q-6'});
 assert.notEqual(obsolete.snapshotId,ticket);
 noLedger(obsolete.groups[0].weekly);
 const valid={...detail,snapshotId:obsolete.snapshotId,requestId:'q-7'};
 const current=ask(valid);
 assert.equal((await ask({...valid,snapshotId:ticket,cancel:true})).cancelled,false,'wrong ticket cannot cancel current operation');
 assert.equal((await current).groups[0].weekly.estimateTokens,13200);
 // Exercise the exact boundary, without a wall-clock wait for a weekly reset.
 const clock=Date.now;
 let instant=reset-1;
 try{
  Date.now=()=>instant;
  const last=await quotaOverview();assert.equal(last.groups[0].weekly.remaining,75);
  const pending=quotaOverview({enrich:true,snapshotId:last.snapshotId});
  instant=reset;
  const result=await pending;
  assert.equal(result.groups[0].weekly,null,'a reply crossing the reset instant must drop the expired balance');
  assert.equal((await quotaOverview()).groups[0].weekly,null);
 }finally{Date.now=clock}
 write(file,[...rows,snapshot(20)]);
 assert.deepEqual(await ask({...detail,requestId:'q-8'}),original,'valid re-entry after cancellation and expiry');
 console.log('Quota cancellation, independent operations, same-ticket re-entry, fresh snapshots and exact reset boundary passed.');
}
async function dormantOverride(){
 // All writes go to this invocation's synthetic CODEX_HOME/isolated-workspace.
 // The old plan's reset remains known but its conflicting histories no longer
 // give permission to change, copy or reactivate its saved override.
 const {invokeHost}=await import(pathToFileURL(join(pkg,'workspace.mjs')));
 const send=p=>invokeHost({op:'quotaOverview',body:JSON.stringify(p)});
 const hour=3600000,previous=now-29*hour,current=previous+week;
 const data=(plan,end,first,id)=>Array.from({length:4},(_,i)=>{
  const time=first+i*hour;
  const sample=quota(time,{plan_type:plan,primary:bucket(10080,end,7+4*i)});
  return i?[use(time-5000,id+'-'+i),sample]:[sample];
 }).flat();
 const past=data('pro',previous,previous-11*hour,'old');
 const recent=data('pro_max',current,previous+9*hour,'new');
 const put=lines=>write(file,lines.sort((a,b)=>JSON.parse(a).timestamp.localeCompare(JSON.parse(b).timestamp)));
 const stamp=db.prepare("UPDATE threads SET created_at_ms=? WHERE id='aa'");
 stamp.run(previous-15*hour);put([...past,...recent]);
 const quick=await send({});
 const base={history:true,snapshotId:quick.snapshotId,historyScopeId:quick.historyScopeId};
 const read=()=>send({...base,refresh:true}),save=values=>send({...base,save:values});
 const weekRule={plan:'Pro',reset:previous,multiplier:13.5};
 const initial={plans:{},weeks:[weekRule]};
 const adjusted={plans:{'Pro Max':27},weeks:[weekRule]};
 const none={plans:{},weeks:[]};
 try{
  assert.equal((await read()).weeklyHistory.previous.reset,previous);
  const applied=await save(initial);
  assert.deepEqual(applied.historySettings,initial);
  assert.equal(applied.weeklyHistory.previous.multiplier,13.5);
  put([...past,quota(previous-9*hour-500,{plan_type:'prolite',primary:bucket(10080,previous,14)}),...recent]);
  const refresh=await read();
  assert.deepEqual(refresh.historySettings,initial);
  const kept=await save(adjusted);
  assert.deepEqual(kept.historySettings,adjusted);
  assert.equal(kept.weeklyHistory.current.multiplier,27);
  for(const result of [refresh,kept]){
   const h=result.weeklyHistory;
   assert.ok(h.previous.flags.includes('mixed_plans'));
   assert.notEqual(h.previous.multiplierSource,'manual');assert.equal(h.previous.plusCostUsd,null);
   const pieces=h.weekly.periods.flatMap(w=>w.parts).filter(p=>p.reset===previous);
   assert.ok(pieces.length>0);
   for(const p of pieces){
    assert.notEqual(p.multiplierSource,'manual');assert.equal(p.excludedReason,'mixed_plans');
   }
  }
  for(const patch of [{multiplier:44},{plan:'Pro Lite'},{reset:previous+3600000}]){
   await assert.rejects(save({...adjusted,weeks:[{...weekRule,...patch}]}),/INVALID_DATA/);
   assert.deepEqual((await read()).historySettings,adjusted);
  }
  assert.deepEqual((await save(none)).historySettings,none);
  await assert.rejects(save(initial),/INVALID_DATA/);
  assert.deepEqual((await read()).historySettings,none);
 }finally{stamp.run(start-10000)}
}
async function historicalRead(){
 // Actual DB + plain and compressed synthetic rollouts. Only this explicitly
 // requested path may read expired observation windows.
 const previousFile=add('a8'),earlier=start-2*3600000;
 db.prepare('UPDATE threads SET created_at_ms=?,updated_at_ms=?,tokens_used=? WHERE id=?').run(earlier,start-1,3300,'a8');
 const record=(at,turn,owner)=>use(at,turn).replace('"thread_id":"aa"','"thread_id":"'+owner+'"');
 const mark=(at,end,used,owner,plan_type='plus')=>quota(at,{plan_type,secondary:bucket(10080,end,used)},owner);
 const last=[
  mark(earlier,start,10,'a8'),record(earlier+60000,'p1','a8'),record(earlier+90000,'p2','a8'),
  mark(earlier+120000,start,30,'a8'),record(earlier+180000,'p3','a8'),mark(start-1000,start,50,'a8')
 ];
 fs.writeFileSync(previousFile+'.zst',zstdCompressSync(Buffer.from(last.join('\n')+'\n')));
 const current=(plan='plus')=>[
  mark(start+1000,reset,10,'aa',plan),use(start+30000,'c1'),use(start+60000,'c2'),
  mark(start+120000,reset,20,'aa',plan),use(start+240000,'c3'),use(start+240000,'c3'),mark(now,reset,30,'aa',plan)
 ];
 const readHistory=snapshotId=>quotaOverview({history:true,snapshotId});
 const quickOnly=data=>assert.ok(!Object.hasOwn(data,'weeklyHistory'),'history must be opt-in and bound to the current snapshot');
 write(file,current());
 const quick=await quotaOverview();
 quickOnly(quick);quickOnly(await quotaOverview({enrich:true,snapshotId:quick.snapshotId}));
 quickOnly(await quotaOverview({history:true}));
 quickOnly(await readHistory('not-a-ticket'));
 quickOnly(await quotaOverview({history:true,enrich:true,snapshotId:quick.snapshotId}));
 const reply=await readHistory(quick.snapshotId),h=reply.weeklyHistory;
 assert.equal(reply.snapshotId,quick.snapshotId);
 assert.equal(h.current.reset,reset);assert.equal(h.previous.reset,start);
 assert.equal(h.current.usedTokens,3300);assert.equal(h.previous.usedTokens,3300);
 closeTo(h.current.usedCostUsd,.00615);closeTo(h.previous.usedCostUsd,.00615);
 assert.equal(h.current.fullTokens,16500);assert.equal(h.previous.fullTokens,8250);
 closeTo(h.current.fullCostUsd,.03075);closeTo(h.previous.fullCostUsd,.015375);
 assert.equal(h.comparison.direction,'increase');closeTo(h.comparison.changePct,100);
 assert.doesNotMatch(JSON.stringify(h),/PRIVATE|SENSITIVE|rollout|thread_id|account_id|user_id|response_id|\.jsonl|\.sqlite/);
 assert.equal(h.headStatus,'aligned');assert.equal(h.observedThrough,now);
 assert.equal(h.historyEnd-h.historyStart,10*week);
 // A later same-cycle observation can live beyond the fast pass. It may
 // extend the measured interval, but must not rewrite the quick card.
 const later=now+5000;
 const extra=(id,point)=>[
  record(now+1000,'after-1',id),record(now+2000,'after-2',id),record(now+3000,'after-3',id),point
 ];
 const update=db.prepare('UPDATE threads SET source=?,created_at_ms=?,updated_at_ms=? WHERE id=?');
 const remove=db.prepare('DELETE FROM threads WHERE id=?');
 async function expanded(){
  const head=await quotaOverview();
  assert.equal(head.asOf,now);assert.equal(head.snapshotId,quick.snapshotId);
  const result=await readHistory(head.snapshotId);
  assert.equal(result.snapshotId,head.snapshotId);assert.equal(result.asOf,now);
  assert.equal(result.groups[0].weekly.remaining,70);
  return result.weeklyHistory;
 }
 for(const [position,mode] of ['child','compressed','long-tail','outside-24'].entries()){
  const id='e'+position,source=add(id);
  const events=extra(id,mark(later,reset,50,id));
  if(mode==='child'){
   // An old index can contain Unix seconds in columns labelled milliseconds.
   update.run('subagent',Math.floor(now/1000),Math.floor(later/1000),id);
  }else update.run('appServer',now,later,id);
  if(mode==='compressed')fs.writeFileSync(source+'.zst',zstdCompressSync(Buffer.from(events.join('\n')+'\n')));
  else{
   if(mode==='long-tail')events.push(JSON.stringify({type:'event_msg',timestamp:new Date(later+1).toISOString(),
    payload:{type:'message',text:'z'.repeat(530000)}}));
   write(source,events);
  }
  const fillers=[];
  if(mode==='outside-24'){
   update.run('appServer',start-10000,later+1,'aa');
   for(let n=0;n<23;n++){
    const filler='fb'+n,path=add(filler);fillers.push(filler);
    update.run('appServer',now,later+2+n,filler);
    write(path,[JSON.stringify({type:'event_msg',timestamp:new Date(now).toISOString(),payload:{type:'task_complete'}})]);
   }
  }
  try{
   const extraHistory=await expanded();
   assert.equal(extraHistory.headStatus,'newer_same_cycle',mode);
   assert.equal(extraHistory.observedThrough,later,mode);
   assert.equal(extraHistory.current.usedTokens,6600,mode);
   assert.equal(extraHistory.current.spentPct,40,mode);
   closeTo(extraHistory.current.fullCostUsd,.03075);
   assert.equal(extraHistory.current.fullTokens,16500,mode);
  }finally{
   remove.run(id);for(const filler of fillers)remove.run(filler);
   update.run('appServer',start-10000,now,'aa');
  }
 }
 const id='e5',alternate=add(id);
 update.run('subagent',now,later,id);
 write(alternate,extra(id,mark(later,reset+59000,50,id)));
 const near=await expanded();
 assert.equal(near.headStatus,'newer_same_cycle');assert.equal(near.observedThrough,later);
 assert.equal(near.current.usedTokens,6600);
 for(const point of [mark(later,reset,50,id,'pro_max'),mark(later,reset+60000,50,id)]){
  write(alternate,extra(id,point));
  const conflict=await expanded();
  assert.equal(conflict.headStatus,'conflict');assert.equal(conflict.observedThrough,now);
  assert.equal(conflict.current.usedTokens,null,'do not attribute spend when observations disagree about the active plan or cycle');
  for(const basis of [conflict,conflict.weekly]){
   assert.equal(basis.current.fullTokens,null);assert.equal(basis.current.fullCostUsd,null);
   assert.equal(basis.current.plusTokens,null);assert.equal(basis.current.plusCostUsd,null);
   assert.equal(basis.comparison.direction,'unknown');assert.equal(basis.comparison.changePct,null);
   assert.equal(basis.comparison.reason,'conflict');
  }
 }
 write(alternate,[mark(now,reset,65,id)]);
 const simultaneous=await expanded();
 assert.equal(simultaneous.headStatus,'conflict');
 for(const basis of [simultaneous,simultaneous.weekly]){
  assert.equal(basis.comparison.direction,'unknown');assert.equal(basis.comparison.changePct,null);
 }
 write(alternate,extra(id,quota(later,{plan_type:'plus',primary:bucket(300,shortReset,80)},id)));
 const notWeekly=await expanded();
 assert.equal(notWeekly.observedThrough,now);assert.equal(notWeekly.current.usedTokens,3300);
 remove.run(id);
 // A replay is followed by an event without an owner, between two valid
 // requests. The next explicit local owner restores attribution. The
 // ambiguous drop must not depress the historical full-capacity estimate.
 const replay=current();
 const orphan=JSON.parse(use(start+55000,'ambiguous'));delete orphan.payload.thread_id;
 replay.splice(2,0,record(start+50000,'other-owner','elsewhere'),JSON.stringify(orphan));
 write(file,replay);
 const replayTicket=(await quotaOverview()).snapshotId;
 const local=await quotaOverview({enrich:true,snapshotId:replayTicket});
 assert.equal(local.groups[0].weekly.tokens,3300);
 const safe=(await readHistory(replayTicket)).weeklyHistory;
 assert.equal(safe.current.usedTokens,1100);assert.equal(safe.current.spentPct,10);
 assert.equal(safe.current.unmatchedSpentPct,10);assert.ok(safe.current.flags.includes('unmatched_usage'));
 assert.equal(safe.current.fullTokens,null);assert.equal(safe.comparison.direction,'unknown');
 write(file,current('pro_max'));
 const max=await quotaOverview();assert.equal(max.groups[0].short,null);
 quickOnly(await readHistory(quick.snapshotId));
 const changed=await readHistory(max.snapshotId);
 assert.equal(changed.weeklyHistory.current.plan,'Pro Max');
 assert.equal(changed.weeklyHistory.current.fullTokens,16500);
 assert.equal(changed.groups[0].short,null);
 write(file,[...current(),quota(now-30,{limit_id:'codex-extra',primary:bucket(10080,reset,5)})]);
 const multi=await quotaOverview();assert.equal(multi.groups.length,2);quickOnly(await readHistory(multi.snapshotId));
 write(file,current('unknown'));
 const unknown=await quotaOverview();assert.equal(unknown.plan,null);quickOnly(await readHistory(unknown.snapshotId));
 write(file,[quota(now,{primary:bucket(300,shortReset,12)})]);
 const short=await quotaOverview();assert.equal(short.groups[0].weekly,null);quickOnly(await readHistory(short.snapshotId));
 write(file,current());
 fs.appendFileSync(file,use(now+1,'unfinished-history').slice(0,-7));
 const partial=(await readHistory((await quotaOverview()).snapshotId)).weeklyHistory;
 assert.equal(partial.incomplete,true);
 assert.equal(partial.comparison.direction,'unknown');assert.equal(partial.comparison.changePct,null);
 db.prepare('DELETE FROM threads WHERE id=?').run('a8');
 write(file,current());
}
function normalizedWeeks(){
 // Keep plan-reference cases independent of the machine date. Both anchors
 // are well after the October 2026 reference date, with time still left.
 const end=Date.UTC(2027,2,18,12),clock=end-day;
 const segment=(reset,plan,mult,spent,unitTokens=1000,unitCost=10,model='demo-model')=>{
  const first=reset-3*day,last=first+day,tag='sample-'+reset+'-';
  const samples=[90,90-spent/2,90-spent].map((remaining,i)=>({at:first+i*day/2,reset,remaining,plan}));
  const amount=unitTokens*mult*spent/100,fee=unitCost==null?null:unitCost*mult*spent/100;
  const usage=[1,2,3,4].map(i=>({at:first+i*day/4,total:amount/4,costUsd:fee==null?null:fee/4,eventId:tag+i,model}));
  // Neither the left anchor nor requests after the last reading may alter capacity.
  usage.push(...[first,last+1].map((at,i)=>({at,total:20000,costUsd:500,eventId:tag+'outside-'+i,model})));
  return {reset,plan,samples,usage};
 };
 const together=(latest,older,extra={})=>weeklyHistory({now:clock,currentReset:end,plan:latest.plan,
  samples:[...latest.samples,...older.samples],usage:[...latest.usage,...older.usage],...extra});
 const unknown=history=>{
  assert.equal(history.comparison.direction,'unknown');
  assert.equal(history.comparison.changePct,null,'unavailable comparisons are never reported as zero change');
 };
 const old=segment(end-week,'Pro Lite',10,40),max=segment(end,'Pro Max',50,20);
 const equal=together(max,old);
 assert.equal(equal.basis,'Plus');
 assert.deepEqual(equal.periods.map(p=>p.reset),[end,end-week]);
 assert.equal(equal.current.key,String(end));assert.equal(equal.previous.key,String(end-week));
 assert.equal(equal.current.multiplier,50);assert.equal(equal.previous.multiplier,10);
 assert.equal(equal.current.spentPct,20);assert.equal(equal.previous.spentPct,40);
 assert.equal(equal.current.usedTokens,10000);assert.equal(equal.previous.usedTokens,4000);
 closeTo(equal.current.usedCostUsd,100);closeTo(equal.previous.usedCostUsd,40);
 assert.equal(equal.current.fullTokens,50000);assert.equal(equal.previous.fullTokens,10000);
 closeTo(equal.current.fullCostUsd,500);closeTo(equal.previous.fullCostUsd,100);
 for(const p of [equal.current,equal.previous]){
  closeTo(p.plusTokens,1000);closeTo(p.plusCostUsd,10);
 }
 assert.equal(equal.comparison.metric,'costUsd');assert.equal(equal.comparison.relation,'weekly');
 assert.equal(equal.comparison.direction,'stable');closeTo(equal.comparison.changePct,0);
 for(const [plan,multiplier] of [['Plus',1],['Pro Lite',10],['Pro',20],['Pro Max',50]]){
  const h=together(segment(end,plan,multiplier,20),old);
  assert.equal(h.current.multiplier,multiplier);
  for(const metric of ['costUsd','tokens']){
   assert.equal(h.comparisons[metric].direction,'stable');closeTo(h.comparisons[metric].changePct,0);
  }
 }
 for(const [pct,direction] of [[-10,'decrease'],[-5.2,'decrease'],[-5,'stable'],[5,'stable'],[5.2,'increase'],[10,'increase']]){
  const h=together(segment(end,'Pro Max',50,20,1000+10*pct,10+pct/10),old);
  assert.equal(h.comparison.direction,direction);
  for(const metric of ['costUsd','tokens']){
   assert.equal(h.comparisons[metric].direction,direction);closeTo(h.comparisons[metric].changePct,pct);
  }
 }
 const divergent=together(segment(end,'Pro Max',50,20,1200,8),old);
 assert.equal(divergent.comparison.metric,'costUsd');closeTo(divergent.comparison.changePct,-20);
 closeTo(divergent.comparisons.tokens.changePct,20);
 const noFee=together(segment(end,'Pro Max',50,20,1200,null),old);
 assert.equal(noFee.current.fullCostUsd,null);assert.equal(noFee.current.plusCostUsd,null);
 assert.equal(noFee.comparison.metric,'tokens');closeTo(noFee.comparison.changePct,20);
 const disjoint=together(segment(end,'Pro Max',50,20,1200,null,'other-model'),old);
 unknown(disjoint);assert.equal(disjoint.comparisons.tokens.changePct,null);
 const planOverride=compareWeeklyHistory(equal,{plans:{'Pro Max':25},weeks:[]});
 assert.equal(planOverride.current.multiplier,25);closeTo(planOverride.current.plusCostUsd,20);
 closeTo(planOverride.comparison.changePct,100);
 const oneWeek=compareWeeklyHistory(equal,{plans:{'Pro Max':25},weeks:[{plan:'Pro Max',reset:end,multiplier:100}]});
 assert.equal(oneWeek.current.multiplier,100);assert.equal(oneWeek.previous.multiplier,10);
 closeTo(oneWeek.current.plusTokens,500);closeTo(oneWeek.comparison.changePct,-50);
 assert.equal(equal.current.multiplier,50);closeTo(equal.comparison.changePct,0);
 const baseline=together(segment(end,'Plus',1,20),old);
 const protectedBase=compareWeeklyHistory(baseline,{plans:{Plus:40},weeks:[{plan:'Plus',reset:end,multiplier:60}]});
 assert.equal(protectedBase.current.multiplier,1);assert.equal(protectedBase.current.multiplierSource,'baseline');
 for(const multiplier of [0,-1,1001,.0005,1.12345,Infinity,'50']){
  const ignored=compareWeeklyHistory(equal,{plans:{'Pro Max':multiplier}});
  assert.equal(ignored.current.multiplier,50);assert.equal(ignored.current.multiplierSource,'reference');
 }
 const wrongWeek=compareWeeklyHistory(equal,{weeks:[{plan:'Pro Lite',reset:end,multiplier:33}]});
 assert.equal(wrongWeek.current.multiplier,50);assert.equal(wrongWeek.previous.multiplier,10);
 const before=Date.UTC(2026,9,28,12),legacy=segment(before,'Pro Max',50,20);
 const historic=weeklyHistory({now:before-day,currentReset:before,plan:legacy.plan,samples:legacy.samples,usage:legacy.usage});
 assert.equal(historic.current.multiplier,null);assert.equal(historic.current.plusTokens,null);
 assert.equal(historic.current.fullTokens,50000,'raw full estimate remains separate from unavailable reference factors');
 const early=together(max,segment(end-week+36*3600000,'Pro Lite',10,40));
 assert.equal(early.comparison.relation,'early_reset');assert.equal(early.comparison.direction,'stable');
 closeTo(early.comparison.changePct,0);
 const delayed=together(max,segment(end-week-2000,'Pro Lite',10,40));
 assert.equal(delayed.comparison.relation,'weekly');assert.equal(delayed.comparison.direction,'stable');
 const missed=together(max,segment(end-2*week,'Pro Lite',10,40));
 unknown(missed);assert.equal(missed.previous,null);assert.equal(missed.comparison.reason,'missing_week');
 assert.equal(missed.current.fullTokens,50000);
 const mixed=together({...max,samples:max.samples.map((p,i)=>i===1?{...p,plan:'Pro'}:p)},old);
 unknown(mixed);assert.equal(mixed.current?.fullCostUsd??null,null);assert.equal(mixed.current?.fullTokens??null,null);
 assert.equal(mixed.comparison.reason,'mixed_plans');
 const conflict=together({...max,samples:[...max.samples,{...max.samples[1],remaining:51}]},old);
 unknown(conflict);assert.equal(conflict.comparison.reason,'conflict');
 assert.equal(conflict.current.fullCostUsd,null);
 const unknownPlan=together(segment(end,'Team',1,20),old);
 unknown(unknownPlan);assert.equal(unknownPlan.current?.plusCostUsd??null,null);
 assert.equal(unknownPlan.current?.plusTokens??null,null);
 const insufficient=together({...max,samples:max.samples.slice(0,1)},old);
 unknown(insufficient);assert.equal(insufficient.current?.fullTokens??null,null);
 const flat=together({...max,samples:max.samples.map(p=>({...p,remaining:90}))},old);
 unknown(flat);assert.equal(flat.current?.fullCostUsd??null,null);
 const repeated=together({...max,samples:[...max.samples,max.samples[1]],usage:[...max.usage,max.usage[0]]},old);
 closeTo(repeated.current.fullCostUsd,500);assert.equal(repeated.current.fullTokens,50000);
 closeTo(repeated.comparison.changePct,0);
 const plateau=together({...max,samples:[
  max.samples[0],{...max.samples[1],remaining:90},max.samples[2],
  {...max.samples[2],at:max.samples[2].at+3600000}
 ]},old);
 assert.equal(plateau.current.usedTokens,10000,'flat internal samples roll forward; a flat suffix is not additional consumption');
 closeTo(plateau.current.fullCostUsd,500);
 const staircase=(values,adjust=x=>x)=>{
  const samples=values.map((remaining,i)=>({at:end-3*day+i*60000,reset:end,plan:'Pro Max',remaining}));
  const usage=samples.slice(1).map((p,i)=>({at:p.at,total:1100,costUsd:.00205,model:'demo-model',eventId:'signal-'+i}));
  return together({...max,samples,usage:adjust(usage)},old);
 };
 const minimum=staircase([99,99,99,98]);
 assert.equal(minimum.current.requests,3);assert.equal(minimum.current.spentPct,1);
 closeTo(minimum.current.fullTokens,330000);closeTo(minimum.current.fullCostUsd,.615);
 for(const weak of [
  staircase([99,99,99,98.0001]),staircase([99,99,95]),
  staircase([99,99,99,98],u=>[...u,{...u[0],total:2200}])
 ]){
  unknown(weak);assert.equal(weak.current.fullTokens,null);assert.equal(weak.current.fullCostUsd,null);
 }
 const recovery=staircase([100,80,82,78],u=>u.flatMap((a,i)=>[a,{...a,at:a.at-1,eventId:'extra-signal-'+i}]));
 assert.equal(recovery.current.spentPct,22,'do not charge the same two percentage points twice after recovery');
 const mixedModel=together(segment(end,'Pro Max',50,20,1000,10,'alternative-model'),old);
 assert.equal(mixedModel.comparison.metric,'costUsd');closeTo(mixedModel.comparison.changePct,0);
 assert.equal(mixedModel.comparisons.tokens.changePct,null);
 const firstOnly=together(max,{samples:[],usage:[]});
 unknown(firstOnly);assert.equal(firstOnly.previous,null);
 const gap=together(max,old,{incomplete:true,gaps:[{from:max.samples[0].at,to:max.samples.at(-1).at}]});
 unknown(gap);assert.equal(gap.current?.fullTokens??null,null);
 const unknownCoverage=together(max,old,{incomplete:true});
 unknown(unknownCoverage);assert.equal(unknownCoverage.comparison.reason,'incomplete');
 const gapUsage=max.usage.map((u,i)=>i===2?{...u,total:1250,costUsd:12.5}:u);
 gapUsage.push({...gapUsage[2],at:gapUsage[2].at+1,eventId:'extra-tail'});
 const oneGap=together({...max,usage:gapUsage},old,{incomplete:true,gaps:[{from:max.samples[0].at+1,to:max.samples[1].at+1}]});
 assert.equal(oneGap.current.usedTokens,5000);assert.equal(oneGap.current.spentPct,10);
 assert.equal(oneGap.current.confidence,'low');assert.ok(oneGap.current.flags.includes('gap'));
 const overlap=together(max,segment(end-12*3600000,'Pro Lite',10,40));
 unknown(overlap);assert.equal(overlap.comparison.reason,'conflict');
 const lower=together(segment(end,'Pro Max',50,20,976,9.76),old);
 const higher=together(segment(end,'Pro Max',50,20,1024,10.24),old);
 const large=together(segment(end,'Pro Max',50,20,200000000),segment(end-week,'Pro Lite',10,40,100000000));
 return {equal,divergent,oneWeek,early,missed,mixed,unknownPlan,insufficient,lower,higher,large};
}
function comparisonCopy({equal,divergent,early,lower,higher,large}){
 const english=quotaUi('en');
 for(const [history,metric,zh,en] of [
  [divergent,'costUsd','相比上周少了 20.0%','20.0% less than last week'],
  [divergent,'tokens','相比上周多了 20.0%','20.0% more than last week'],
  [lower,'costUsd','相比上周基本不变（−2.4%）','Steady vs. last week (−2.4%)'],
  [higher,'costUsd','相比上周基本不变（+2.4%）','Steady vs. last week (+2.4%)'],
  [equal,'costUsd','相比上周基本不变（0.0%）','Steady vs. last week (0.0%)'],
  [early,'costUsd','本期较上期基本不变（0.0%）（提前重置）','Steady vs. prior period (0.0%) (early reset)']
 ]){
  for(const [renderer,expected] of [[ui,zh],[english,en]]){
   // Keep the pre-aggregation contract for replies from older readers.
   const {weekly,...raw}=history;
   const card=renderer.WeeklyHistoryContent({history:raw,metric});
   assert.equal(visibleText(lookup(card,'pt-weekly-comparison')),expected);
  }
 }
 for(const [unit,oldAmount,newAmount] of [
  ['exact','100,000,000','200,000,000'],['zh','1亿','2亿'],['auto','100M','200M']
 ]){
  const renderer=quotaUi('zh-CN',unit);
  const card=renderer.WeeklyHistoryContent({history:large,metric:'tokens',basis:'reset'});
  const amount=id=>visibleText(lookup(card,id).children.find(n=>n?.tag==='strong'));
  assert.equal(amount('pt-weekly-previous'),oldAmount);
  assert.equal(amount('pt-weekly-current'),newAmount);
  const chart=card.children.find(n=>n?.tag===renderer.QuotaUnitChart);
  const body=chart.tag(chart.props);
  const axis=body.children.find(n=>n?.props?.className==='pt-unit-stage').children.find(n=>n?.props?.className==='pt-unit-y-axis');
  const labels=axis.children.filter(n=>n?.tag==='text'&&n.props?.className==='pt-unit-axis').map(visibleText);
  assert.ok(labels.includes(oldAmount)&&labels.includes(newAmount),'axis and cards disagree in '+unit+': '+labels.join(', '));
  assert.equal(new Set(labels).size,labels.length);
 }
}
function historicalCards({equal,divergent,oneWeek,early,missed,mixed,unknownPlan,insufficient}){
 const render=(history,options={})=>ui.WeeklyHistoryContent({history,basis:'reset',settings:{plans:{},weeks:[]},...options});
 const control=(v,key)=>lookup(v,'pt-weekly-'+key);
 const value=(v,key)=>visibleText(control(v,key).children.find(n=>n?.tag==='strong'));
 const state=(v,direction)=>{
  const summary=control(v,'comparison');
  assert.equal(summary.props['data-direction'],direction);
  assert.doesNotMatch(visibleText(summary),/已用|剩余|NaN|Infinity/);
  if(direction==='unknown')assert.doesNotMatch(visibleText(summary),/基本不变|多了|少了|\d+%/);
  return visibleText(summary);
 };
 let metric='costUsd',selectedKey;
 const show=()=>render(equal,{metric,selectedKey,onMetric:id=>{metric=id},onSelect:key=>{selectedKey=key}});
 const costs=show();
 assert.match(state(costs,'stable'),/基本不变/);
 assert.equal(control(costs,'comparison').props['data-confidence'],equal.comparisons.costUsd.confidence);
 // Observed costs were $100 and $40 here. Both completed, normalized
 // estimates must be $10.00, including the input to the history chart.
 assert.equal(value(costs,'current'),'$10.00');assert.equal(value(costs,'previous'),'$10.00');
 const chart=costs.children.find(item=>Array.isArray(item?.props?.points));
 assert.ok(chart?.props.points.length===2&&chart.props.points.every(p=>p.value===10&&p.estimated===true));
 assert.equal(value(costs,'pro-prolite'),'$100.00');assert.equal(value(costs,'pro-pro'),'$200.00');
 assert.equal(value(costs,'pro-promax'),'$500.00');
 control(costs,'tokens').props.onClick();assert.equal(metric,'tokens');
 const tokens=show();assert.equal(value(tokens,'current'),'1,000');assert.equal(value(tokens,'previous'),'1,000');
 assert.equal(value(tokens,'pro-promax'),'50,000');
 control(tokens,'row-1').props.onClick();
 assert.equal(selectedKey,equal.previous.key);assert.equal(control(show(),'selected').props['data-reset'],selectedKey);
 assert.match(state(render(divergent),'decrease'),/少了/);
 assert.match(state(render(divergent,{metric:'tokens'}),'increase'),/多了/);
 assert.equal(value(render(oneWeek),'current'),'$5.00');
 assert.match(state(render(early),'stable'),/本期较上期/);
 assert.match(state(render(missed),'unknown'),/缺少相邻周/);
 for(const unavailable of [mixed,unknownPlan,insufficient]){
  const card=render(unavailable);
  state(card,'unknown');assert.equal(value(card,'current'),'暂无估值');
 }
}
function anchoredWeeks(){
 // The four native periods below include three early resets in ONE
 // 10080-minute bin. All inputs are counts/prices, not computed estimates.
 const hour=3600000,end=Date.UTC(2027,5,28),base=end-week,clock=end-6*hour;
 const at=h=>base+h*hour;
 function block(id,plan,expires,first,last,drops,tokens,cost,missing=-1){
  const samples=[],usage=[];
  let remaining=92;
  for(let i=0;i<=drops.length;i++){
   const time=Math.round(at(first)+(at(last)-at(first))*i/drops.length);
   if(i){
    remaining-=drops[i-1];
    for(let n=0;n<2;n++)usage.push({at:time-n*1000,total:tokens,costUsd:i===missing?null:cost,model:'demo',eventId:id+'-'+i+'-'+n});
   }
   samples.push({at:time,reset:at(expires),plan,remaining,mins:10080});
  }
  return {samples,usage};
 }
 const baseline=block('previous','Plus',0,-64,-40,[5,5,5,5],25,.25);
 const a=block('a','Pro Lite',62,8,20,[4,4,4],240,2.4);
 const b=block('b','Pro',100,35,53,[2,2,2],600,1.2);
 const c=block('c','Plus',144,72,90,[4,4,4],12,.3,3);
 const d=block('d','Pro Max',168,126,150,[2,2,2,2,2],1000,10);
 const build=parts=>weeklyHistory({now:clock,plan:'Pro Max',currentReset:end,
  samples:parts.flatMap(p=>p.samples).reverse(),usage:parts.flatMap(p=>p.usage).reverse()});
 const raw=build([baseline,a,b,c,d]),w=raw.weekly;
 assert.equal(raw.periods.length,5);assert.equal(w.periods.length,2);
 assert.equal(w.current.start,base);assert.equal(w.current.end,end);
 assert.equal(w.previous.start,base-week);assert.equal(w.previous.end,base);
 assert.equal(w.current.parts.length,4);assert.equal(w.previous.parts.length,1);
 assert.equal(raw.current.windowState,'active');assert.equal(raw.current.isComplete,false);
 assert.equal(raw.current.observationState,'partial');assert.equal(raw.current.endGapMs,12*hour);
 assert.equal(raw.periods.filter(p=>p.isEarlyReset).length,3);
 const fullPrevious=block('whole','Plus',0,-168,-1/3600,[5,5,5,5],25,.25);
 const whole=build([fullPrevious,d]);
 assert.equal(whole.previous.windowState,'closed');
 assert.equal(whole.previous.startGapMs,0);assert.equal(whole.previous.endGapMs,1000);
 assert.equal(whole.previous.isComplete,true);assert.equal(whole.previous.observationState,'complete');
 assert.equal(whole.weekly.previous.isComplete,true);
 closeTo(whole.weekly.current.fullTokens,100000);
 closeTo(whole.weekly.current.plusTokens,2000);
 for(const group of [a,b,c]){
  const reset=group.samples[0].reset,p=raw.periods.find(r=>r.reset===reset);
  assert.equal(p.windowState,'early_reset');assert.ok(p.end<reset);
  assert.equal(p.nominalStart,reset-week);assert.equal(p.nominalEnd,reset);
  assert.equal(p.startGapMs,Math.max(0,p.firstAt-p.start));
  assert.equal(p.endGapMs,Math.max(0,Math.min(clock,p.end)-p.lastAt));
  assert.equal(p.firstRemainingPct,92);assert.equal(p.firstUsedPct,8);
  assert.equal(p.lastRemainingPct,group.samples.at(-1).remaining);
  assert.equal(p.lastUsedPct,100-p.lastRemainingPct);
 }
 // Plus capacities: 1200 / 3000 / 600 / 2000 tokens and $12 / 6 / 15 / 20.
 // Token weights are 12,6,12,10; C has only 8 fully priced points.
 const expected=[[62,10,12,12,1200,12],[100,20,6,6,3000,6],[144,1,12,8,600,15],[168,50,10,10,2000,20]];
 for(const [offset,factor,spent,priced,tokenAmount,apiAmount] of expected){
  const part=w.current.parts.find(p=>p.reset===at(offset));
  assert.equal(part.multiplier,factor);closeTo(part.spentPct,spent);closeTo(part.costSpentPct,priced);
  closeTo(part.plusTokens,tokenAmount);closeTo(part.plusCostUsd,apiAmount);
 }
 assert.equal(w.current.fullTokens,null);assert.equal(w.current.fullCostUsd,null);
 closeTo(w.current.plusTokens,59600/40);closeTo(w.current.plusCostUsd,500/36);
 closeTo(w.previous.plusTokens,1000);closeTo(w.previous.plusCostUsd,10);
 closeTo(w.comparisons.tokens.changePct,49);closeTo(w.comparisons.costUsd.changePct,38.888889);
 const edited=compareWeeklyHistory(raw,{plans:{'Pro Max':25},weeks:[{plan:'Pro Max',reset:end,multiplier:100}]});
 closeTo(edited.current.plusTokens,1000);closeTo(edited.weekly.current.plusTokens,49600/40);
 closeTo(edited.weekly.current.plusCostUsd,400/36);
 closeTo(edited.weekly.comparisons.tokens.changePct,24);
 closeTo(raw.weekly.current.plusTokens,1490);
 const short=block('brief','Pro',100,35,35.25,[2,2,2],600,1.2);
 const unknown=block('unknown','Team',100,35,53,[2,2,2],600,1.2);
 const late=block('late','Pro',100,68,69.5,[2,2,2],600,1.2);
 late.samples=late.samples.map(s=>({...s,remaining:s.remaining-63}));
 for(const [part,reason] of [[short,'short_window'],[unknown,'unknown_multiplier'],[late,'late_sample']]){
  const isolated=build([baseline,a,part,c,d]),point=isolated.weekly.current;
  assert.equal(point.excludedParts,1);closeTo(point.excludedSpentPct,6);
  assert.ok(point.excludedReasons.includes(reason));
  assert.equal(point.parts.find(p=>p.reset===at(100)).excludedReason,reason);
  closeTo(point.plusTokens,41600/34);closeTo(point.plusCostUsd,464/30);
  assert.equal(isolated.periods.find(p=>p.reset===at(100)).fullTokens,60000);
  const breakdown=ui.WeeklyHistoryContent({history:isolated});
  const skipped=point.parts.findIndex(p=>p.reset===at(100));
  const detail=lookup(breakdown,'pt-weekly-part-'+skipped);
  assert.equal(detail.props['data-included'],'false');assert.match(visibleText(detail),/不计入/);
  if(reason==='late_sample')assert.match(visibleText(detail),/保留记录，不计入.*缺少周期前段读数/);
 }
 // Extending only the clock range must not turn a 15-minute signal into a
 // representative period. Neither an idle prefix/suffix nor an unpaired
 // trailing drop may enter the comparison denominator through that shortcut.
 for(const [offset,remaining] of [[29,92],[42,86],[42,80]]){
  const padded={...short,samples:[...short.samples,{...short.samples[0],at:at(offset),remaining}]};
  const observed=build([baseline,padded,d]);
  const original=observed.periods.find(p=>p.reset===at(100));
  assert.ok(original.observedSpanMs>4*hour);assert.equal(original.pairedSpanMs,15*60000);
  assert.ok(original.flags.includes('short_window'));
  assert.equal(observed.weekly.current.excludedParts,1);
  assert.equal(observed.weekly.current.usedTokens,10000);
  closeTo(observed.weekly.current.plusTokens,2000);closeTo(observed.weekly.current.plusCostUsd,20);
 }
 const uncovered={...d,samples:[...d.samples,{...d.samples.at(-1),at:at(153),remaining:72}]};
 for(const list of [[baseline,uncovered],[baseline,short,uncovered]]){
  const row=build(list).weekly;
  assert.equal(row.current.spentPct,10);assert.equal(row.current.observedSpentPct,20);
  assert.equal(row.current.unmatchedSpentPct,10);assert.equal(row.comparison.reason,'incomplete');
  assert.equal(row.comparison.direction,'unknown');assert.equal(row.comparison.changePct,null);
 }
 // Exactly 8.2 of 12.3 points is two thirds. A binary rounding error must
 // neither suppress this case nor admit a genuinely larger unpaired drop.
 const fine=block('coverage','Pro Max',168,122,146,[2.05,2.05,2.05,2.05],205,.1025);
 for(const excess of [-.000001,0,.000001]){
  const last={...fine.samples.at(-1),at:at(153),remaining:79.7-excess};
  const covered=build([baseline,short,{...fine,samples:[...fine.samples,last]}]).weekly;
  closeTo(covered.current.spentPct,8.2);closeTo(covered.current.observedSpentPct,12.3+excess);
  closeTo(covered.current.unmatchedSpentPct,4.1+excess);
  for(const metric of ['tokens','costUsd']){
   const comparison=covered.comparisons[metric];
   assert.equal(comparison.reason,excess>0?'incomplete':null);
   assert.equal(comparison.direction,excess>0?'unknown':'decrease');
  }
 }
 const onlyBrief=block('brief-only','Pro Max',168,126,126.25,[2,2,2],600,1.2);
 const weak=build([baseline,onlyBrief]);
 assert.equal(weak.current.fullTokens,60000);
 assert.equal(weak.weekly.current.plusTokens,null);assert.equal(weak.weekly.current.plusCostUsd,null);
 assert.equal(weak.weekly.comparison.direction,'unknown');
 const noUsage=build([baseline,{...d,usage:[]}]);
 assert.equal(noUsage.weekly.current.plusTokens,null);assert.equal(noUsage.weekly.current.plusCostUsd,null);
 assert.equal(noUsage.weekly.comparison.changePct,null);
 const older=block('older','Plus',-168,-240,-210,[5,5,5,5],25,.25);
 const missing=build([older,d]).weekly;
 assert.equal(missing.comparison.direction,'unknown');assert.equal(missing.comparison.changePct,null);
 assert.notEqual(missing.previous?.reset,older.samples[0].reset,'a missing week cannot be skipped');
 // Neither half of a cross-boundary increment can be assigned. The event
 // exactly at the new week's first reading is not counted a second time.
 const split=block('split','Plus',48,-4,3,[2,2,2,2,2,2,2],10,.1);
 for(const row of split.usage)if(row.at===base){row.total=99999;row.costUsd=500}
 const crossed=build([split,d]).weekly;
 for(const bin of [crossed.previous,crossed.current]){
  const part=bin.parts.find(p=>p.reset===at(48));
  assert.ok(part&&!part.excludedReason&&!part.flags.includes('late_sample'),'an ordinary period crossing a week must retain both safe fragments');
 }
 closeTo(crossed.previous.plusTokens,1000);closeTo(crossed.previous.plusCostUsd,10);
 closeTo(crossed.current.plusTokens,26000/16);closeTo(crossed.current.plusCostUsd,260/16);
 assert.ok([crossed.current,crossed.previous].some(p=>p.flags.includes('boundary_gap')||p.excludedReasons.includes('boundary_gap')));
 const shortBucket={samples:d.samples.map(p=>({...p,mins:300,reset:p.at+60000,remaining:1})),usage:[]};
 const clean=build([baseline,a,b,c,d,shortBucket]);
 assert.equal(clean.periods.length,5);closeTo(clean.weekly.current.plusCostUsd,500/36);
 return raw;
}
function anchoredCards(history){
 let basis,selectedKey;
 const card=(metric='costUsd')=>ui.WeeklyHistoryContent({history,basis,metric,selectedKey,
  onBasis:(mode,key)=>{basis=mode;selectedKey=key}});
 const at=(node,name)=>lookup(node,'pt-weekly-'+name);
 const amount=(node,name)=>visibleText(at(node,name).children.find(n=>n?.tag==='strong'));
 const chart=node=>node.children.find(n=>n?.tag===ui.QuotaUnitChart).props.points;
 const first=card();
 assert.equal(at(first,'basis-week').props['aria-pressed'],true);
 assert.equal(at(first,'basis-reset').props['aria-pressed'],false);
 assert.equal(chart(first).length,2);assert.equal(chart(first).filter(p=>p.value!=null).length,2);
 assert.equal(amount(first,'current'),'$13.89');assert.equal(amount(first,'previous'),'$10.00');
 assert.equal(amount(card('tokens'),'current'),'1,490');
 assert.match(visibleText(at(first,'current')),/本周满额预测/);
 assert.match(visibleText(at(first,'comparison')),/相比上周多了 38\.9%/);
 assert.equal(at(first,'composition').tag,'details');
 for(let i=0;i<4;i++)assert.equal(at(first,'part-'+i).props['data-included'],'true');
 const partial=history.weekly.current.parts.findIndex(p=>p.plan==='Plus');
 assert.match(visibleText(at(first,'part-'+partial)),/8 \/ 12 个百分点/);
 const inspectIndex=history.weekly.current.parts.findIndex(p=>p.plan==='Pro Lite');
 at(first,'inspect-'+inspectIndex).props.onClick();
 assert.equal(basis,'reset');assert.equal(selectedKey,String(history.weekly.current.parts[inspectIndex].reset));
 const native=card();
 assert.equal(at(native,'basis-reset').props['aria-pressed'],true);
 assert.equal(chart(native).length,5);
 assert.match(visibleText(at(native,'current')),/本期/);
 assert.doesNotMatch(visibleText(at(native,'comparison')),/相比上周/);
 assert.equal(at(native,'selected').props['data-reset'],selectedKey);
 assert.match(visibleText(at(native,'official')),/已用 8% → 20%.*提前重置/);
 assert.equal(at(native,'composition'),undefined);
 at(native,'basis-week').props.onClick();
 assert.equal(basis,'weekly');assert.equal(amount(card(),'current'),'$13.89');
 at(card(),'basis-reset').props.onClick();assert.equal(basis,'reset');
 assert.match(visibleText(at(live,'raw-0')),/周限额.*7 天.*已用 30\.0%/);
 assert.match(visibleText(live),/剩余70\.0%/);
}
try{
 const invalid=[
  quota(start-1,{primary:bucket(10080,reset,5)}),
  quota(now,{primary:bucket(10080,now,3)}),
  quota(now+week*2,{primary:bucket(10080,now+week*3,8)}),
  quota(now,{primary:bucket(300,shortReset,null),secondary:bucket(60,shortReset,7)}),
  quota(now,{primary:bucket(300,shortReset,-1)}),
  quota(now,{primary:bucket(10080,reset,8)},'foreign'),
  JSON.stringify({type:'event_msg',timestamp:new Date(now).toISOString(),payload:{type:'message',rate_limits:{limit_id:'codex',primary:bucket(300,shortReset,99)}}}),
  quota(now,{limit_id:'private/sample',primary:bucket(10080,reset,35)})
 ];
 write(file,invalid);
 assert.deepEqual(await quotaOverview(),empty);
 const plans=[
  ['free','Free'],['go','Go'],['plus','Plus'],['pro','Pro'],['prolite','Pro Lite'],['promax','Pro Max'],
  ['Pro 100','Pro Lite'],['pro_200','Pro'],['pro-500','Pro Max'],['pro 999',null],
  ['team','Team'],['business','Business'],['enterprise','Enterprise'],['edu','Edu'],['edu_plus','Edu Plus'],['edu_pro','Edu Pro'],
  ['sci','Sci'],['sci_plus','Sci Plus'],['unknown',null],['ent26',null],['PRIVATE_LABEL',null],['pro PRIVATE',null],[null,null],['constructor',null]
 ];
 for(const [plan_type,display] of plans){
  write(file,[quota(now,{plan_type,primary:bucket(300,shortReset,11)})]);
  assert.equal((await quotaOverview()).plan,display);
 }
 const dual={primary:bucket(300,shortReset,40),secondary:bucket(10080,reset,20)};
 for(const plan_type of ['pro_max','pro-max','promax','Pro Max',' PRO_MAX ']){
  write(file,[quota(now,{plan_type,...dual}),quota(now-1500,dual),
   quota(now-500,{limit_id:'codex-extra',primary:bucket(300,shortReset,12)})]);
  const filtered=await quotaOverview({enrich:true});
  assert.equal(filtered.plan,'Pro Max');assert.equal(filtered.asOf,now);
  assert.equal(filtered.groups.length,1,'a separate short bucket must not escape the main plan');
  assert.equal(filtered.groups[0].short,null);
  assert.equal(filtered.groups[0].weekly.remaining,80);
  assert.equal(filtered.groups[0].weekly.sampleCount,1,'exclude earlier plan from the weekly history');
 }
 write(file,[quota(now-1,dual),quota(now,{plan_type:'pro_max',primary:bucket(300,shortReset,47),secondary:bucket(10080,now,12)})]);
 assert.deepEqual(await quotaOverview(),{...empty,plan:'Pro Max'},'expired week cannot borrow a short period or older plan');
 write(file,[quota(now,{plan_type:'Pro Max',primary:bucket(10080,reset,100),secondary:bucket(300,shortReset,47)}),
  quota(now+day,{plan_type:'plus',...dual}),quota(now,{limit_id:'codex-extra',plan_type:'pro',...dual})]);
 const zero=await quotaOverview();
 assert.equal(zero.plan,'Pro Max');assert.equal(zero.groups[0].weekly.remaining,0);
 assert.ok(zero.groups.every(g=>g.short===null));
 write(file,[quota(now-10,{plan_type:'pro-max',...dual}),quota(now,{plan_type:'pro',...dual})]);
 const restored=await quotaOverview();
 assert.equal(restored.plan,'Pro');
 assert.equal(restored.groups[0].short.remaining,60);
 assert.equal(restored.groups[0].weekly.remaining,80);
 write(file,[quota(now,{plan_type:'pro',...dual}),quota(now,{plan_type:'pro_max',...dual})]);
 const simultaneous=await quotaOverview();
 assert.equal(simultaneous.plan,null);assert.equal(simultaneous.groups[0].short,null);
 assert.equal(simultaneous.groups[0].weekly.remaining,80);
 write(file,[quota(now,{plan_type:'team',primary:bucket(300,shortReset,11)}),
  quota(now,{plan_type:'plus',secondary:bucket(10080,reset,18)})]);
 assert.equal((await quotaOverview()).plan,null);
 write(file,[quota(now,{primary:bucket(10080,reset,1)}),'x'.repeat(530000)]);
 assert.deepEqual(await quotaOverview(),empty);
 const readings=[
  use(start-1,'old'),use(start,'begin'),use(now-5000,'latest'),use(now-5000,'latest'),
  quota(now-4500,{primary:bucket(10080,reset,12.5)}),
  quota(now-3000,{secondary:bucket(300,shortReset,6.25)}),
  quota(now-500,{primary:bucket(300,shortReset,40),secondary:bucket(10080,reset,20)}),
  quota(now-500,{primary:bucket(300,shortReset,40),secondary:bucket(10080,reset,20)}),
  quota(now-1000,{secondary:bucket(10080,reset,18)}),
  ...invalid
 ];
 write(file,readings);
 fs.appendFileSync(file,quota(now,{primary:bucket(10080,reset,55)}));
 write(add('bb',null,null),[quota(now,{primary:bucket(10080,reset,89)},'bb')]);
 write(add('cc','one','local',join(home,'rollout-2000-01-01T00-00-00-cc.jsonl')),[quota(now,{primary:bucket(10080,reset,90)},'cc')]);
 const quick=await quotaOverview();
 process.env.CODEX_THREAD_ID='missing-fixture';
 assert.deepEqual(await quotaOverview(),empty);
 delete process.env.CODEX_THREAD_ID;
 assert.equal(quick.plan,'Pro');assert.equal(quick.asOf,now-500);assert.equal(quick.groups.length,1);
 const {weekly,short}=quick.groups[0];
 assert.equal(weekly.remaining,80);assert.equal(weekly.reset,reset);assert.equal(weekly.mins,10080);
 assert.deepEqual(weekly.points.map(x=>x.remaining),[87.5,82,80]);
 assert.deepEqual(short.points.map(x=>x.remaining),[93.75,60]);
 assert.equal(short.reset,shortReset);assert.equal(short.mins,300);
 assert.equal(weekly.tokens,null);assert.equal(short.costUsd,null);
 assert.equal(weekly.estimateTokens,null);assert.equal(short.estimateUsd,null);
 assert.doesNotMatch(JSON.stringify(quick),/PRIVATE|SENSITIVE|example|rollout|credit|thread|account|user_id|used_percent/);
 db.prepare('DELETE FROM threads WHERE id=?').run('cc');
 // The fast path ignored the uncommitted final line. Until it is complete
 // the preceding observations are useful but cannot certify a full ledger.
 const trailing=await quotaOverview({enrich:true});
 partialLedger(trailing.groups[0].weekly,2200,.0041);
 partialLedger(trailing.groups[0].short,1100,.00205);
 write(file,readings);
 const enriched=await quotaOverview({enrich:true});
 assert.equal(enriched.groups[0].weekly.tokens,2200);
 assert.equal(enriched.groups[0].short.tokens,1100);
 assert.ok(Math.abs(enriched.groups[0].weekly.costUsd-.0041)<1e-10);
 assert.ok(Math.abs(enriched.groups[0].short.costUsd-.00205)<1e-10);
 assert.equal(enriched.groups[0].weekly.estimateTokens,null); // Fewer than three observed requests.
 write(file,[...readings,use(now-4000,'third')]);
 const estimated=(await quotaOverview({enrich:true})).groups[0];
 assert.equal(estimated.weekly.estimateTokens,16500);
 assert.ok(Math.abs(estimated.weekly.estimateUsd-.03075)<1e-10);
 assert.equal(estimated.short.estimateTokens,null);
 const sample=[use(now-5000,'a'),use(now-4000,'b'),use(now-3000,'c')];
 for(const pct of [0,.9999,1,100,110]){
  write(file,[...sample,quota(now,{primary:bucket(300,shortReset,pct)})]);
  const window=(await quotaOverview({enrich:true})).groups[0].short;
  assert.equal(window.estimateTokens,pct===1?330000:pct===100?3300:null);
 }
 write(file,[...sample,quota(now,{primary:bucket(300,shortReset,5)}),use(now+1,'post-snapshot')]);
 assert.equal((await quotaOverview({enrich:true})).groups[0].short.estimateTokens,null);
 write(file,[...sample,quota(now-1000,{primary:bucket(300,shortReset,10)}),quota(now,{primary:bucket(300,shortReset,5)})]);
 assert.equal((await quotaOverview({enrich:true})).groups[0].short.estimateTokens,null);
 write(file,[...sample,use(now-2000,'extra','unknown-model'),quota(now,{primary:bucket(300,shortReset,10)})]);
 const noFee=(await quotaOverview({enrich:true})).groups[0].short;
 assert.equal(noFee.estimateTokens,44000);assert.equal(noFee.estimateUsd,null);
 write(file,readings);
 const emptyFile=add('a0');
 assert.equal((await quotaOverview({enrich:true})).groups[0].weekly.tokens,2200);
 db.prepare('UPDATE threads SET updated_at_ms=?, created_at_ms=?,tokens_used=? WHERE id=?').run(start+5,start,400,'a0');
 const incomplete=await quotaOverview({enrich:true});
 assert.equal(incomplete.groups[0].weekly.tokens,null);assert.equal(incomplete.groups[0].short.tokens,1100);
 partialLedger(incomplete.groups[0].weekly,2200,.0041);
 fs.writeFileSync(emptyFile+'.zst',zstdCompressSync(Buffer.from(use(start+5,'compressed').replace('"thread_id":"aa"','"thread_id":"a0"')+'\n')));
 assert.equal((await quotaOverview({enrich:true})).groups[0].weekly.tokens,3300);
 db.prepare('DELETE FROM threads WHERE id=?').run('a0');
 const {currentScope}=await import(pathToFileURL(join(pkg,'conversations.mjs')));
 const set={scope:currentScope(),missing:0,broken:0,from:start,to:now,items:[
  {kind:'usage',at:now,model:'gpt-6.2-sol',total:12,input:10,cached:4,output:2},
  {kind:'usage',at:start-1,model:'gpt-6.2-sol',total:500,input:500,cached:40,output:0}
 ]};
 assert.equal((await quotaOverview({enrich:true,set})).groups[0].weekly.tokens,12);
 assert.equal((await quotaOverview({enrich:true,set:{...set,scope:'wrong'}})).groups[0].weekly.tokens,null);
 write(file,[...readings,use(now-300,'unpriced','unknown-model')]);
 const unknown=await quotaOverview({enrich:true});
 assert.equal(unknown.groups[0].short.tokens,2200);
 assert.equal(unknown.groups[0].short.costUsd,null);
 write(file,[...readings,quota(now,{limit_id:'codex-extra',primary:bucket(300,shortReset,103)})]);
 const groups=(await quotaOverview({enrich:true})).groups;
 assert.equal(groups.length,2);assert.equal(groups[0].label,'Codex');
 assert.equal(groups[1].short.remaining,0);assert.equal(groups[1].weekly,null);
 assert.equal(groups[1].short.tokens,null);
 for(const period of [groups[0].weekly,groups[0].short,groups[1].short]){
  assert.equal(period.estimateReason,'multiple_groups');noLedger(period);
 }
 write(file,[quota(now,{plan_type:'unknown',primary:bucket(10080,reset,0)})]);
 const noPlan=await quotaOverview({enrich:true});
 assert.equal(noPlan.plan,null);assert.equal(noPlan.groups[0].weekly.remaining,100);
 assert.equal(noPlan.groups[0].weekly.tokens,null);
 write(file,Array.from({length:300},(_,n)=>quota(now-300000+n*1000,{primary:bucket(10080,reset,n/4)})));
 const points=(await quotaOverview()).groups[0].weekly.points;
 assert.ok(points.length>1&&points.length<=160);assert.equal(points[0].remaining,100);
 assert.equal(points.at(-1).at,now-1000);
 const dense=remaining=>Array.from({length:301},(_,i)=>quota(now-(300-i)*1000,{primary:bucket(10080,reset,100-remaining(i))}));
 const history=async remaining=>{
  write(file,[...sample,...dense(remaining)]);
  const period=(await quotaOverview({enrich:true})).groups[0].weekly;
  assert.ok(period.points.length<=120);
  const body=ui.QuotaPeriod({period,weekly:true,index:0,now,groupLabel:'demo',open:'weekly-0-'+reset+'-demo',setOpen:()=>{},attributable:true});
  const info=body.children.at(-1).props.info;
  const chart=ui.quotaSparkline(info.points,{sampleCount:info.sampleCount});
  const card=JSON.stringify(ui.QuotaBurnCard({info}));
  return {period,chart,card};
 };
 // The jump lands between two retained sample locations.
 const spike=await history(i=>i===1?55:40);
 assert.equal(spike.period.sampleCount,300);
 assert.equal(spike.period.points[0].remaining,55);
 assert.equal(spike.period.estimateTokens,null);assert.equal(spike.period.estimateUsd,null);
 assert.equal(spike.chart.firstAtMs,now-299000);assert.equal(spike.chart.sampleCount,300);
 assert.match(spike.card,/300 次采样/);
 // Several small recoveries can look like one large jump after thinning.
 const gradual=await history(i=>40+Math.min(3,i)*9);
 assert.equal(gradual.chart.firstAtMs,now-300000);assert.equal(gradual.chart.deltaPercent,27);
 assert.equal(gradual.period.sampleCount,301);assert.match(gradual.card,/301 次采样/);
 assert.equal(gradual.period.estimateTokens,null);assert.equal(gradual.period.estimateUsd,null);
 const restarted=await history(i=>i===300?60:45);
 assert.equal(restarted.period.sampleCount,1);assert.equal(restarted.chart.hasCurve,false);
 assert.match(restarted.card,/采样积累中/);
 const nearJump=await history(i=>i===300?59.99:45);
 assert.equal(nearJump.period.sampleCount,301);assert.equal(nearJump.chart.hasCurve,true);
 const descending=await history(i=>100-i/10);
 assert.equal(descending.period.sampleCount,301);assert.equal(descending.period.estimateTokens,11000);
 assert.ok(Math.abs(descending.period.estimateUsd-.0205)<1e-9);
 console.log('Current pace and observed projections, 301-sample segments and sparse recovery passed.');
 const cases=await usageCases(currentScope());
 checkBreakdown(cases);
 const histories=normalizedWeeks();
 historicalCards(histories);
 comparisonCopy(histories);
 await requestLifecycle();
 limitedWeeklySamples();
 anchoredCards(anchoredWeeks());
 console.log('Anchored seven-day bins, three early resets, separate usage/price weights, overrides and boundary exclusions passed.');
 console.log('Weekly direction strings, steady signed differences and Token axis/card units passed.');
 await historicalRead();
 await dormantOverride();
 console.log('Dormant mixed-plan overrides, unchanged balances, unmatched usage and precise two-thirds coverage boundaries passed.');
 console.log('Normalized 100% weekly capacity, plan/period multipliers, early resets, missing weeks and +/-5% boundaries passed.');
 console.log('Measured weekly usage, pricing coverage, excluded scope, truncated records and snapshot binding passed.');
 console.log('Weekly measured vs full/segment estimates, toggle, partial-price labels and no false zeros passed.');
 const historyTicket=(await quotaOverview()).snapshotId;
 const pendingHistory=quotaOverview({history:true,snapshotId:historyTicket});
 const pending=quotaOverview({enrich:true});
 write(add('dd','two','other'),[quota(now,{primary:bucket(10080,reset,1)},'dd')]);
 assert.deepEqual(await pending,empty);
 assert.deepEqual(await pendingHistory,empty);
 assert.deepEqual(await quotaOverview({history:true,snapshotId:historyTicket}),empty);
 assert.deepEqual(await quotaOverview({enrich:true}),empty);
 console.log('Quota windows, history, estimates (1% and 3 requests), missing data, pricing, privacy and scope checks passed.');
}finally{db.close()}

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
delete process.env.CODEX_THREAD_ID;
const {quotaOverview}=await import(pathToFileURL(join(pkg,'quota-page.mjs')));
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
const source=workspace.includes('// SUITE_MODULES')?fs.readFileSync(new URL('../scripts/quota-ui.js',import.meta.url),'utf8'):workspace;
const lo=source.indexOf('function quotaDateLabel('),hi=source.indexOf('function QuotaDashboard()',lo);
assert.ok(lo>=0&&hi>lo,'quota UI not found');
const ui=runInNewContext('(()=>{'+source.slice(lo,hi)+';return {quotaWeeklyPace,quotaSparkline,quotaSeries,QuotaBurnCard,QuotaPeriod}})()',{
 text:zh=>zh,t:s=>s,language:()=>'zh-CN',ico:()=>null,rt:{icons:{}},R:{Fragment:'fragment',useRef:()=>({current:null})},
 settings:{tokenUnit:'exact'},extra:{},__ptMoney:{formatCurrency:n=>String(n)},
 h:(tag,props,...children)=>({tag,props,children})
},{timeout:1000});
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
 const pending=quotaOverview({enrich:true});
 write(add('dd','two','other'),[quota(now,{primary:bucket(10080,reset,1)},'dd')]);
 assert.deepEqual(await pending,empty);
 assert.deepEqual(await quotaOverview({enrich:true}),empty);
 console.log('Quota windows, history, estimates (1% and 3 requests), missing data, pricing, privacy and scope checks passed.');
}finally{db.close()}

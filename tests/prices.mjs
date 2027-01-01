// Only the local build and synthetic requests are used. No WebView, account or network.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {runInNewContext} from 'node:vm';
const directory=join(resolve(process.argv[2]),'PowerTools');
const read=file=>readFileSync(join(directory,file),'utf8');
const management=read('management.js'),context={};
runInNewContext(read('amounts.js'),context,{timeout:2000});
const money=context.__ptMoney;
assert.equal(money.CURRENCIES.length,16);
assert.equal(money.formatCurrency(1,'CNY',{CNY:7.1}),'¥7.10');
assert.equal(money.formatCurrency(2,'JPY',{JPY:150}),'¥300');
assert.equal(money.formatCurrency(1,'EUR',{EUR:999}),'€0.92');
assert.equal(money.formatCurrency(0,'USD'),'$0.00');
const before=Date.UTC(2024,0,1),after=Date.UTC(2027,0,1);
assert.equal(money.reference('gemini-carbon',before,'promo').input,2);
assert.equal(money.reference('gemini-carbon',after,'promo').input,4);
assert.equal(money.reference('gemini-carbon',before,'standard').input,4);
assert.equal(money.reference('gemini-carbon',Date.UTC(2026,11,1)-1,'promo').input,2);
assert.equal(money.reference('gemini-carbon',Date.UTC(2026,11,1),'promo').input,4);
assert.equal(money.reference('gemini-carbon',NaN,'promo'),null);
assert.equal(money.referenceTable('claude-opus-5.5').cacheWriteTtl,'5m');
assert.equal(money.referenceTable('unlisted'),null);
// Evaluate the exact generated pure data adapters without mounting a desktop UI.
function slice(first,next){
 const from=management.indexOf(first),to=management.indexOf(next,from+first.length);
 assert.ok(from>=0&&to>from&&to-from<16000,'missing adapter '+first);
 return management.slice(from,to);
}
let mode='standard',ranges=[];
context.__ptSuite={options:()=>({pricingMode:mode}),setPricingMode:v=>{mode=v}};
context.Jv={};
context.wf=86400000;
context.a=(op,value)=>ranges.push([op,value]);
const funcs=[
 slice('function os(t)','function Xv('),
 slice('function pu(t,','function lm('),
 slice('function Nw(','function Wl('),
 slice('function projectRows(x,E)','function D({data:x,')
].join('\n');
runInNewContext(funcs,context,{timeout:2000});
// Exercise both the bundled format and the adapter used in the live table.
const tableMoney=runInNewContext('('+slice('function iv(t){',',u=d=>String(d).padStart(2')+';return c})',context);
for(const currency of money.CURRENCIES){
 const rate=money.CURRENCY_META[currency].fallback;
 const rates={[currency]:currency==='USD'?1:rate*1.01};
 const render=tableMoney({options:()=>({currency}),fxRates:()=>rates});
 for(const value of [null,0,.000001,.016,1,7.1,-2.345]){
  assert.equal(render(value),money.formatCurrency(value,currency,rates),currency+' '+value);
 }
}
const row=(ut,name,device='local')=>[ut,name,'Demo',1e6,0,0,0,0,'demo',1,0,false,'app',null,false,'',device,'Fixture'];
const sample={rows:[row(before,'gemini-carbon'),row(before,'gemini-carbon','peer'),
 row(after,'gemini-carbon','peer'),row(before,'gemini-4-neon','peer'),row(before,'unlisted','peer'),
 row(before,'example-code-model'),row(before,'example-code-model','peer')],catalog:[],errors:[]};
const project=()=>context.projectRows(sample,{'example-code-model':[3,.5,10,4]});
const first=project(),costs=x=>Array.from(x.requests,item=>item.costUsd);
assert.deepEqual(costs(first),[null,4,4,3,null,6,6]);
const carbon=first.pricing.rates.find(x=>x.model==='gemini-carbon');
assert.equal(carbon.input,2,'AGY peer pricing must also reach the price table');
assert.equal(carbon.next.input,4);assert.equal(carbon.until,'2026-12-01');
assert.equal(carbon.peerReference,true);
assert.ok(first.pricing.rates.some(r=>r.model==='gemini-4-neon'&&r.input===3));
assert.ok(!context.projectRows({...sample,rows:[sample.rows[0]]},{}).pricing.rates[0].input);
assert.equal(context.projectRows({...sample,rows:[]},{}).pricing.rates.length,0);
assert.equal(context.projectRows({...sample,rows:[row(before,'constructor','peer')]},{}).requests[0].costUsd,null);
const change=runInNewContext('('+slice('o.change=',',o.localCycle=').slice('o.change='.length)+')',context);
change({pricingMode:'promo'});assert.equal(mode,'promo');assert.equal(ranges.length,0);
assert.deepEqual(costs(project()),[null,2,4,3,null,6,6]);
change({overviewRange:'all'});assert.deepEqual(ranges,[['range','all']]);
change({pricingMode:'invalid'});assert.equal(mode,'promo');assert.equal(ranges.length,1);
const day=new Date(2025,4,10,12).getTime(),start=new Date(2025,4,8).getTime(),end=new Date(2025,4,9).getTime();
for(const [type,from,to=day] of [
 ['today',new Date(2025,4,10).getTime()],['yesterday',end,new Date(2025,4,10).getTime()],
 ['24h',day-86400000],['7d',new Date(2025,4,4).getTime()],['week',new Date(2025,4,5).getTime()],
 ['month',new Date(2025,4,1).getTime()],['30d',new Date(2025,3,11).getTime()],
 ['all',before],['current',before]
]){
 const range=context.Nw(type,day,{oldestTimestamp:before});
 assert.equal(range.start,from,type);assert.equal(range.end,to,type);
}
assert.equal(context.Nw('weeklyQuota',day,{localCycle:{start,resetAt:day+1}}).start,start);
assert.equal(context.Nw('weeklyQuota',day,{localCycle:{start,resetAt:day}}).status,'unavailable');
const selected=context.Nw('custom',day,{start:'2025-05-08',end:'2025-05-08'});
assert.equal(selected.start,start);assert.equal(selected.end,end);
const only=runInNewContext('('+slice('function drillDashboard(','function projectRows(x,E)')+')',context);
const items=[start-1,start,end-1,end].map(timestampMs=>({timestampMs}));
const all={requests:items,errors:items};
const result=only(all,{dateWindow:selected});
assert.deepEqual(Array.from(result.requests,r=>r.timestampMs),[start,end-1]);
assert.deepEqual(Array.from(result.errors,r=>r.timestampMs),[start,end-1]);
assert.equal(only(all,null),all);assert.equal(all.requests.length,4);
const reduced=only(all,{dateWindow:context.Nw('custom',day,{start:'2025-05-09',end:'2025-05-08'})});
assert.deepEqual(Array.from(reduced.requests,r=>r.timestampMs),[start,end-1,end]);
const defaultPage=management.slice(management.indexOf('globalThis.__ptLegacyOptions='),management.indexOf(';globalThis.__ptBasePrefs='));
assert.ok(defaultPage.includes('["yesterday",')&&defaultPage.includes('["all",'));
assert.ok(management.includes('dateWindow:F==="custom"')&&management.includes('t.customDates={start:N,end:P}'));
console.log('Reference rates, currency, source isolation, callbacks, presets and date drill-down passed.');

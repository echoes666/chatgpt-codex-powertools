// Exercise the generated adapter with synthetic snapshots, no host or persistent profile.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {runInNewContext} from 'node:vm';
const code=readFileSync(join(resolve(process.argv[2]),'PowerTools','management.js'),'utf8');
function section(start,end){
 const i=code.indexOf(start),j=code.indexOf(end,i+start.length);
 assert.ok(i>=0&&j>i&&j-i<12000,'missing generated '+start);
 return code.slice(i,j);
}
const normalize=x=>JSON.parse(JSON.stringify(x));
const saved={},changes=[];
const env={__ptSuite:{history:()=>({...saved}),remember:next=>{changes.push(normalize(next));Object.assign(saved,next)}}};
const ui=runInNewContext('('+section('function createViewMemory()', 'function iv(t)')+')()',env,{timeout:3000});
const defaults=JSON.parse(section('globalThis.__ptBasePrefs=', ';var Rf=').split('=')[1]);
assert.equal(defaults.icons,false);assert.equal(defaults.mono,false);assert.equal(defaults.speed,true);
assert.equal(defaults.defaultPage,'weeklyQuota');
assert.equal(defaults.mask,false);
const controls=JSON.parse(section('globalThis.__ptLegacyOptions=',';globalThis.__ptBasePrefs=').slice('globalThis.__ptLegacyOptions='.length));
assert.ok(!controls.some(x=>['speed','mono','icons'].includes(x[2])));
assert.ok(code.includes('["2","错误事件"],["3","额度"],["4","价格"]'));
assert.equal(code.split('w===3?globalThis.__ptSuite.quotaPage()').length-1,2);
assert.ok(!code.includes('w===3?lt.default.createElement(u,null)'));
assert.ok(!code.includes('key:"about"')&&!code.includes('agy-about-version')&&!code.includes('本地适配版'));
assert.deepEqual(normalize(ui.initial()),{sourceFilter:'all',deviceFilter:'all',modelFilter:[]});
Object.assign(saved,{source:'cli',device:'abcd012345678901',models:['model-a','model-b','model-a',3,null,'bad/name',''],start:'2025-01-11',end:'2025-01-13'});
assert.deepEqual(normalize(ui.initial()),{sourceFilter:'cli',deviceFilter:'abcd012345678901',modelFilter:['model-a','model-b'],start:'2025-01-11',end:'2025-01-13'});
assert.deepEqual(normalize(ui.models('model-a')),[]);
assert.deepEqual(normalize(ui.models([' Model A ','Model A',{},' a:b ','..','filtered/name','+test','Basic string'])),['Model A','+test']);
assert.equal(ui.models(Array.from({length:65},(_,i)=>'m'+i)).length,64);
assert.deepEqual(normalize(ui.toggle(['model-a'],'model-b')),['model-a','model-b']);
assert.deepEqual(normalize(ui.toggle(['model-a','model-b'],'model-a')),['model-b']);
assert.deepEqual(normalize(ui.toggle(['model-b'],'model-b')),[]);
const full={type:'data',preset:'today',eventPage:false,rows:[[1]],asOf:Date.now(),miss:0};
for(const partial of [{rows:[]},{type:'error'},{type:'progress'},{eventPage:true},{miss:1},{peerSkipped:1},{unknownThread:true},{preset:'yesterday'}]){
 assert.equal(ui.ready({...full,...partial},'today',0),false);
}
assert.equal(ui.ready(full,'today',1),false);
assert.equal(ui.ready(full,'today',0),true);
env.localRange='custom';assert.equal(ui.ready(full,'today',0),false);delete env.localRange;
assert.equal(ui.ready({...full,preset:'weeklyQuota'},'weeklyQuota',0),false);
assert.equal(ui.ready({...full,preset:'weeklyQuota',cycle:{start:full.asOf-10,resetAt:full.asOf+10}},'weeklyQuota',0),true);
assert.deepEqual(normalize(ui.matchingModels(ui.initial().modelFilter,new Set(['model-b']))),['model-b']);
assert.equal(changes.length,0,'reading and resolving never writes');
ui.remember({source:'unsupported',models:['invalid/path']});assert.equal(changes.length,0);
assert.equal(saved.source,'cli');assert.equal(saved.device,'abcd012345678901');assert.equal(saved.start,'2025-01-11');
ui.remember({start:'2024-02-29',end:'2024-03-01'});
ui.remember({preset:'custom',start:'2024-02-29',end:'2024-03-01'});
assert.deepEqual(changes.at(-1),{preset:'custom',start:'2024-02-29',end:'2024-03-01'});
ui.remember({source:'all',device:'local',models:[]});
assert.equal(ui.initial().start,'2024-02-29');assert.equal(ui.initial().deviceFilter,'local');
assert.deepEqual(normalize(ui.initial().modelFilter),[]);
Object.assign(saved,{start:'2025-02-29',end:'2025-03-01',source:'unsupported',models:'model-a',device:'private/path'});
assert.deepEqual(normalize(ui.initial()),{sourceFilter:'all',deviceFilter:'all',modelFilter:[]});
// Drive the generated overview's initialization, selection callbacks and
// effects directly. The harness substitutes only React hooks and numeric rows.
const effects=[];
let state,tab=0,raw;
const sum=(requests,range,models,{source})=>({requests:requests.filter(r=>source==='all'||source===r.source)});
Object.assign(env,{
 createViewMemory:()=>ui,
 t:{options:()=>({overviewRange:'today'}),historyReady:(d,f)=>ui.ready(raw,f,tab)},
 _a:fn=>fn(),B:{useState:lazy=>[lazy(),()=>{}],useEffect:cb=>effects.push(cb)},
 $o:r=>r.source,Bf:(d,devices)=>devices,Yf:()=>[],Zf:()=>[],v:[],f:[],
 Yr:r=>r.model,Lr:r=>r.project,Ht:{dateRange:()=>({start:0,end:1}),summarizeRequests:sum},
 __ptCache:{summary:(requests,r,m,source)=>sum(requests,r,m,{source})},
 __ptRuntime:{stats:{modelIdentity:model=>({id:model})}}
});
const init=section('Il=d=>{let h=new Date(d);return','Xf=d=>');
const head=section('function bv({dashboard:',',pn=kt?');
const render=runInNewContext('(()=>{let '+init+'endOfInit=true;'+head+';return {source:Vt,device:Lt,filter:Qe,chooseSource:ia,chooseDevice:ne,selectedModels,requests:Ot.requests,I}}return bv})()',env,{timeout:3000});
const rows=[{source:'app',deviceId:'local',model:'a'},{source:'app',deviceId:'local',model:'b'},{source:'app',deviceId:'local',model:'c'},{source:'cli',deviceId:'abcd012345678901',model:'d'}];
const show=(items,loaded)=>{
 raw=loaded?{...full,rows:items}:{};
 const current=render({dashboard:{requests:items},viewState:state,onViewStateChange:update=>{state=update(state)}});
 state=state||current.I;
 for(const effect of effects.splice(0))effect();
 return current;
};
Object.assign(saved,{source:'app',device:'local',models:['b','c'],start:'2025-01-01',end:'2025-01-03'});
changes.length=0;
show([],false);assert.equal(changes.length,0);
const restored=show(rows,true);
assert.deepEqual(normalize(restored.requests.map(r=>r.model)),['b','c']);
assert.equal(restored.I.start,'2025-01-01');
restored.filter('b');assert.deepEqual(changes.at(-1),{models:['c']});
const selected=show(rows,true);
selected.chooseDevice('all');selected.chooseSource('cli');
assert.deepEqual(changes.at(-2),{device:'all'});assert.deepEqual(changes.at(-1),{source:'cli'});
show([],false);assert.deepEqual(normalize(saved.models),['c']);
tab=1;show(rows,true);assert.deepEqual(normalize(saved.models),['c']);
tab=0;
const afterUserChange=changes.length;
const unavailable=show(rows,true);
assert.deepEqual(normalize(unavailable.selectedModels),[]);
assert.deepEqual(normalize(saved.models),['c']);
assert.deepEqual(normalize(unavailable.requests.map(r=>r.model)),['d']);
show(rows.filter(r=>r.source==='app'),true);
assert.equal(saved.source,'cli');
assert.deepEqual(normalize(saved.models),['c']);
const again=show([...rows,{source:'cli',deviceId:'local',model:'c'}],true);
assert.deepEqual(normalize(again.requests.map(r=>r.model)),['c']);
assert.equal(changes.length,afterUserChange,'availability changes never rewrite a user choice');
state=null;
const remounted=show(rows,true);assert.equal(remounted.source,'cli');assert.equal(remounted.device,'all');
assert.deepEqual(normalize(remounted.requests.map(r=>r.model)),['d']);
state=null;Object.assign(saved,{source:'app',device:'local',models:['b','c']});
const beforeMissing=normalize(saved);
const missing=show(rows.filter(r=>r.model!=='b'&&r.deviceId!=='local'),true);
assert.deepEqual(normalize(saved),beforeMissing);
assert.deepEqual(normalize(missing.selectedModels),[]);
assert.deepEqual(normalize(show(rows,true).requests.map(r=>r.model)),['b','c']);
assert.equal(changes.length,afterUserChange);
const only=runInNewContext('('+section('function drillDashboard(','function projectRows(x,E)')+')',env);
const drill=only({requests:rows,errors:rows},{modelIds:['a','c']});
assert.deepEqual(normalize(drill.requests.map(r=>r.model)),['a','c']);
assert.deepEqual(normalize(drill.errors.map(r=>r.model)),['a','c']);
console.log('View history, multiselect, calendar, filters, scoped drill, quota tabs and incomplete snapshots passed.');

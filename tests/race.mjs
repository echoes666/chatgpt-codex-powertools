// Exercise the shipped adapter against an in-memory port and synthetic records only.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import {runInNewContext} from 'node:vm';
const script=name=>readFileSync(join(process.argv[2],'PowerTools',name),'utf8');
const code=script('local.js'),workspace=script('workspace.js'),rules=script('setting-rules.js');
const defaults={defaultPage:'weeklyQuota',days:1,interval:0,mask:false,maskExplicit:false,devices:false,estimate:true,cli:true,includeChildren:true,
 peerAcp:true,peerOrca:false,peerT3:false,peerSafety:false};
const rows=n=>[[n,'mock','masked-project']];
async function fresh(options={},history={preset:'today'},quick='',control={}){
 const calls=[],draws=[],frames=[],hooks={},sends=[],store=new Map(),pauses=[];
 const tick=()=>control.now??Date.now();
 const listeners=[],events=[],timers=new Map();
 let nextTimer=0;
 const el=()=>({style:{},hidden:true,append(){},insertAdjacentElement(){},attachShadow:el,toggleAttribute(){},addEventListener(){},querySelector:()=>null,querySelectorAll:()=>[],adoptedStyleSheets:[]});
 const elements={'pt-page':{...el(),attachShadow:el},status:el(),notice:el(),back:el()};
 const globals={
  chrome:{webview:{
   addEventListener:(type,fn)=>{if(type==='message')listeners.push(fn)},
   postMessage:text=>{const m=JSON.parse(text);sends.push(m);if(m.action==='read')calls.push(m);
    if(m.ticket&&m.op!=='quotaOverview'&&!(control.manual&&m.action==='remember'))queueMicrotask(()=>reply({type:'suite',ticket:m.ticket,ok:true,result:true}))}
  }},
  document:{createElement:el,getElementById:id=>elements[id],querySelector:()=>({sheet:{cssRules:[]}}),documentElement:{style:{},classList:{toggle(){}}},
    addEventListener:(name,fn)=>{hooks[name]=fn},dispatchEvent:e=>hooks[e.type]?.(e)},
  Event:class {constructor(type){this.type=type}},
  CustomEvent:class {constructor(type,init){this.type=type;this.detail=init.detail}},
  CSSStyleSheet:class {replaceSync(){}},TextEncoder,
  setInterval(){},clearInterval(){},
  setTimeout(fn,ms){timers.set(++nextTimer,{fn,ms});return nextTimer},
  clearTimeout(id){timers.delete(id)},
  requestAnimationFrame:fn=>frames.push(fn),
  scheduler:{yield:()=>new Promise(resolve=>pauses.push(resolve))},
  localStorage:{getItem:k=>store.get(k),setItem:(k,v)=>store.set(k,v)},
  addEventListener:(name,fn)=>{hooks['window-'+name]=fn},dispatchEvent:e=>events.push(e.type),
  __ptRuntime:{React:{useEffect:fn=>{hooks.cleanup=fn()},createElement:(type,props,...children)=>({type,props,children})},createRoot:()=>({render(){}}),stats:{dateRange:()=>({start:0,end:1}),summarizeRequests:r=>({requests:r}),
    summarizeProjects:()=>[],summarizeModelVariants:()=>[],annotateModelRoutingSwitches:()=>[]}},
  __agyPanels:env=>{hooks.panels=env;return {DockedQuick:'DockedQuick'}},
  __ptKeys:{format:v=>v},__ptLegacyOptions:[['beams','','activityColor','流光配色','跟随主题']],__ptTranslate:s=>s,__agyLanguages:{'zh-CN':'中文'},
  __ptAppearance:{themeStyle:()=>'',userBubblePresets:{},bubbleFgFor:()=>''},__ptMoney:{CURRENCY_META:{USD:{label:'USD'}}},
  __ptReact:(_shadow,props)=>{
   const record=({page,preset,filter,data})=>draws.push({page,preset,filter,version:data.version,range:data.rangeId});
   record(props);return {update:record,project:d=>({requests:d.rows}),prepareEvents(){}};
  }
 };
 if(control.now!=null)globals.Date=class extends Date{
  constructor(...args){super(...(args.length?args:[tick()]))}
  static now(){return tick()}
 };
 if(control.stats)Object.assign(globals.__ptRuntime.stats,control.stats);
 globals.window=globals;
 runInNewContext(rules,globals,{filename:'PowerTools/setting-rules.js'});
 runInNewContext(workspace,globals,{filename:'PowerTools/workspace.js'});
 const suite=globals.__ptSuite,init=suite.init;
 suite.init=api=>{hooks.api=api;init(api)};
 runInNewContext(code,globals,{filename:'PowerTools/local.js'});
 const reply=async data=>{await Promise.all(listeners.map(fn=>fn({data})))};
 const result=(req,version,rangeId,extra={})=>({
  type:'data',version,preset:req.preset,eventPage:req.eventPage,rangeId,days:req.days,
  rows:rows(version),errors:[],catalog:[],from:0,asOf:tick(),sessions:1,
  ...(rangeId===9?{cycle:{start:0,resetAt:control.resetAt??tick()+100000}}:{}),...extra
 });
 const flush=()=>{while(frames.length)frames.shift()()};
 const release=async()=>{for(let i=0;i<10;i++){pauses.splice(0).forEach(fn=>fn());await Promise.resolve()}};
 await reply({type:'init',prefs:{...defaults,...options},history,quick,light:false,historyError:!!control.historyError});
 assert.equal(sends.some(m=>m.action==='remember'),false,'an empty dashboard cannot change filters');
 await reply(result(calls[0],1,({weeklyQuota:9,custom:5})[calls[0].preset]||1));flush();assert.equal(draws.at(-1).version,1);
 const ack=(n,ok=true)=>reply({type:'suite',ticket:sends.filter(m=>m.action==='remember')[n].ticket,ok,result:ok,error:ok?undefined:'SAVE_FAILED'});
 const timeout=()=>{for(const [id,{fn,ms}] of [...timers])if(ms>0&&ms<=500){timers.delete(id);fn()}};
 const controls=()=>hooks.panels.sections({Select:'select'}).flatMap(s=>s.items);
 const mountQuota=(key='composerQuotaHalo')=>{
  controls().find(i=>i.id===key).render()[0].children[2].type();
  return hooks.cleanup;
 };
 const queries=()=>sends.filter(m=>m.op==='quotaOverview');
 const quotaReply=async(result,n=0)=>{
  await reply({type:'suite',ticket:queries()[n].ticket,ok:!!result,result});await release();
 };
 return {calls,draws,frames,sends,pauses,api:hooks.api,suite,events,panels:hooks.panels,reply,result,release,flush,action:hooks.api.action,
  controls,mountQuota,queries,quotaReply,
  fire(ms){for(const [id,t] of timers)if(t.ms===ms){timers.delete(id);t.fn();return true}return false},
  ack,timeout,back:()=>elements.back.onclick(),escape:()=>hooks['window-keydown']({key:'Escape'}),notice:()=>elements.notice.hidden?'':elements.notice.textContent,
  last:()=>draws.at(-1),status:()=>elements.status.textContent,cache:globals.__ptCache,preferences:hooks['pt-preferences']};
}
const navigation=p=>p.sends.filter(m=>m.action==='remember').map(m=>JSON.parse(m.body));
const initial={preset:'weeklyQuota',source:'all',device:'all',models:[],start:'',end:''};
const exits=p=>p.sends.filter(m=>m.action==='close');
const weekly={mins:10080,remaining:41,reset:Date.now()+800000};
const short={mins:300,remaining:22,reset:Date.now()+600000};
const periods=(plan='Pro',week=weekly,brief=short)=>({plan,groups:[{label:'Codex',weekly:week,short:brief}]});
const noShort=p=>{
 const controls=p.controls();
 const matches=controls.filter(i=>['composerQuota','composerQuotaHalo','activityColor','quotaWindow'].includes(i.id));
 assert.ok(!controls.some(i=>i.id==='quotaWindow'));
 assert.doesNotMatch(JSON.stringify(matches.map(i=>[i.search,i.render()])),/5\s*小时|5-hour|five-hour|双环|pt-beam-quota-window|agy-composer-halo-window|composerQuotaHaloWindow/);
};
for(const data of [periods('Pro Max'),periods('Pro',weekly,null),periods('Pro',weekly,{...short,reset:1}),periods(null),null]){
 const p=await fresh({activityColor:'quota',haloWindow:'short',quotaWindow:'both'});
 p.action('page',5);noShort(p);
 assert.equal(p.queries().length,0,'neither startup nor building the search index reads quota');
 const end=p.mountQuota(),end2=p.mountQuota('composerQuota');
 assert.equal(p.queries().length,1);assert.deepEqual(JSON.parse(p.queries()[0].body),{});
 noShort(p);await p.quotaReply(data);noShort(p);
 assert.equal(p.suite.options().haloWindow,data?'week':'auto');
 assert.equal(p.suite.options().quotaWindow,data?'week':'auto');
 const panel=p.controls().find(i=>i.id==='composerQuotaHalo').render();
 assert.equal(panel[0].props['data-quota-windows'],data?'single':'none');
 assert.ok(JSON.stringify(panel).includes('agy-halo-tone-select'));
 await p.panels.change({composerQuotaHalo:false});
 noShort(p);
 const saved=p.sends.filter(m=>m.action==='preferences').at(-1).prefs;
 assert.equal(saved.haloWindow,'short');assert.equal(saved.quotaWindow,'both');
 end();end2();
}
{
 const p=await fresh({activityColor:'quota',composerQuotaHalo:false,composerQuotaHaloExplicit:true,haloWindow:'short',quotaWindow:'both'});
 const leave=p.mountQuota();leave();
 const leaveNext=p.mountQuota('activityColor');
 await p.quotaReply(periods());noShort(p);
 await p.quotaReply(periods(),1);
 assert.equal(p.suite.options().haloWindow,'short');assert.equal(p.suite.options().quotaWindow,'both');
 assert.ok(p.controls().some(i=>i.id==='quotaWindow'));
 assert.ok(JSON.stringify(p.controls().find(i=>i.id==='activityColor').render()).includes('pt-beam-quota-window'));
 leaveNext();noShort(p);
 await p.panels.change({enabled:false});p.mountQuota();
 assert.equal(p.queries().length,2,'paused settings do not trigger a quota read');
}
console.log('PASS lazy quota controls, stale replies, single and dual windows, retained preferences and search hints');
for(const via of ['header','back','escape','quick']){
 const p=await fresh({},initial,via==='quick'?'overview':'',{manual:true});
 p.action('range','7d');p.action('range','month');
 const close=()=>via==='header'?p.action('close'):via==='quick'?p.suite.requestClose():p[via]();
 close();close();
 assert.deepEqual(navigation(p).map(x=>x.preset),['7d','month'],'filter posts must be synchronous');
 assert.equal(exits(p).length,0,via+' waits for last ack');
 await p.reply({type:'suiteExit'});assert.equal(exits(p).length,0,'unrelated worker exit');
 await p.ack(0);assert.equal(exits(p).length,0,'stale ack');
 await p.ack(1);assert.equal(exits(p).length,1,'close once after ack');
 p.timeout();close();assert.equal(exits(p).length,1);
 assert.equal(navigation(p).length,2,'closing never rewrites old history');
}
{
 const p=await fresh({},initial,'',{manual:true});
 p.action('range','today');p.suite.remember({source:'cli'});p.back();
 await p.ack(1);assert.equal(exits(p).length,1,'latest full snapshot is enough');
 await p.ack(0,false);assert.equal(p.notice(),'','stale failure cannot invalidate last success');
 const q=await fresh({},initial,'',{manual:true});
 q.action('range','today');q.back();await q.ack(0,false);
 assert.equal(exits(q)[0].op,'historyFailed');assert.match(q.notice(),/保存/);
 const missing=await fresh({},initial,'',{manual:true});missing.action('range','month');missing.back();missing.timeout();
 assert.equal(exits(missing)[0].op,'historyPending');await missing.ack(0);assert.equal(exits(missing).length,1);
 const failed=await fresh({},initial,'',{historyError:true});
 assert.match(failed.notice(),/保存/,'native save error survives the first dashboard render');
 failed.action('refresh');await failed.reply({type:'error',reason:'no week'});
 assert.match(failed.notice(),/保存/);assert.match(failed.status(),/no week/);
 assert.equal(navigation(failed).length,0,'a missing cycle cannot reset the saved filters');
 const idle=await fresh();idle.action('refresh');idle.back();
 assert.equal(exits(idle).length,1,'no history write: never wait for a data fetch');
}
console.log('PASS explicit close after latest history write, bounded timeout and persistent error report');
for(const quick of ['','overview']){
 const p=await fresh({defaultPage:'today',mask:true,maskExplicit:false,composerQuotaHalo:false,suiteJson:'{"quotaTab":false}'},null,quick);
 assert.equal(p.calls[0].preset,'weeklyQuota');
 assert.equal(p.calls[0].mask,false);
 assert.equal(p.suite.options().quotaTab,true);
 assert.equal(p.suite.options().composerQuotaHalo,true,'obsolete opt-in default migrates to empty-input halo');
 assert.equal(p.suite.options().haloWindow,'auto');
 assert.equal(p.suite.options().haloTone,'semantic');
 assert.equal(p.suite.options().composerQuota,false);
 assert.equal(p.suite.options().contextRing,false);
 assert.equal(p.panels.about(),null);
 p.action('page',3);assert.equal(p.last().page,3);
 assert.equal(p.sends.some(m=>m.action==='tool'),false);
 p.action('refresh');assert.ok(p.events.includes('pt-quota-refresh'));
 if(quick){
  const body={quota:true};
  const dock=p.suite.quickView('quota',body,'').children[1].children[0].props;
  assert.equal(dock.body,body);
  dock.openFull();
  assert.equal(p.suite.isQuick(),false);assert.equal(p.last().page,3);
  assert.equal(p.sends.filter(m=>m.action==='expand').length,1);
 }
 p.action('page',0);p.action('range','weeklyQuota');p.action('close');
 assert.deepEqual(navigation(p),[]);
}
{
 const p=await fresh({mask:true,maskExplicit:true,composerQuotaHalo:false,composerQuotaHaloExplicit:true},null,'overview');
 assert.equal(p.suite.options().composerQuotaHalo,false);
 assert.equal(p.calls[0].mask,true);
 p.action('range','custom');
 const custom=navigation(p).at(-1);
 assert.equal(custom.preset,'custom');assert.match(custom.start,/^\d{4}-\d\d-\d\d$/);
 p.suite.remember({start:'2024-01-02',end:'2024-01-08',source:'app',title:'omit'});
 p.suite.remember({device:'local',models:['synthetic-model'],account:'omit'});
 const selected={preset:'custom',start:'2024-01-02',end:'2024-01-08',source:'app',device:'local',models:['synthetic-model']};
 assert.deepEqual(navigation(p).at(-1),selected);
 p.suite.history().models.push('discard');
 p.suite.remember({source:'app'});p.action('page',1);p.action('page',2);p.action('page',0);p.action('close');
 assert.equal(navigation(p).length,3);
 assert.deepEqual(navigation(p).at(-1),selected);
 const q=await fresh({},selected);
 assert.equal(q.calls[0].preset,'custom');
 assert.deepEqual(JSON.parse(JSON.stringify(q.suite.history())),selected);
 q.action('page',5);
 q.mountQuota();await q.quotaReply(periods());
 const items=q.panels.sections({Select:'select'}).flatMap(section=>section.items);
 for(const name of ['defaultPage','quotaTab','speed','icons','mono'])assert.ok(!items.some(i=>i.id===name));
 assert.ok(!items.some(i=>/功能对照|关于|Developer build/.test(i.search.join(' '))));
 assert.ok(items.find(i=>i.id==='composerQuotaHalo').search.join(' ').includes('百分比'));
 const motionSection=q.panels.sections({Select:'select'}).find(s=>s.id==='beams-effects');
 assert.ok(motionSection.resetKeys.includes('haloWindow')&&motionSection.resetKeys.includes('haloTone'));
 const haloControls=items.find(i=>i.id==='composerQuotaHalo').render()[1];
 assert.equal(haloControls.props['data-testid'],'agy-setting-row-composerQuotaHaloWindow');
 const [windowPicker,tonePicker]=haloControls.children.map(c=>c.children[1].props);
 assert.equal(windowPicker.testId,'agy-composer-halo-window');
 assert.equal(tonePicker.testId,'agy-halo-tone-select');
 await windowPicker.onChange('week');
 await tonePicker.onChange('monochrome');
 assert.equal(q.suite.options().quotaWindow,'auto');
 assert.equal(q.suite.options().haloWindow,'week');
 assert.equal(q.suite.options().haloTone,'monochrome');
 assert.equal(q.suite.options().mono,false);
 assert.ok(items.find(i=>i.id==='composerGitBar').search.join(' ').includes('Git'));
 assert.ok(items.some(i=>i.id==='updateChannel'));
 const reset=items.find(i=>i.id==='resetOverviewHistory').render()[0].children[1];
 assert.equal(reset.props['data-testid'],'pt-reset-overview-history');
 reset.props.onClick();
 assert.deepEqual(navigation(q),[initial]);
 assert.equal(q.suite.historyEpoch(),1);
 q.action('page',0);assert.equal(q.calls.at(-1).preset,'weeklyQuota');
 await q.panels.change({mask:true});
 assert.equal(q.sends.filter(m=>m.action==='preferences').at(-1).prefs.maskExplicit,true);
 await q.panels.change({mask:false});
 const preferences=q.sends.filter(m=>m.action==='preferences').at(-1).prefs;
 assert.equal(preferences.mask,false);assert.equal(preferences.maskExplicit,true);
 await q.panels.change({composerQuotaHalo:false});
 const halo=q.sends.filter(m=>m.action==='preferences').at(-1).prefs;
 assert.equal(halo.composerQuotaHalo,false);assert.equal(halo.composerQuotaHaloExplicit,true);
 assert.equal(halo.maskExplicit,true);
 assert.equal(halo.haloWindow,'week');assert.equal(halo.haloTone,'monochrome');
 const off=q.panels.sections({Select:'select'}).flatMap(x=>x.items).find(i=>i.id==='composerQuotaHalo');
 assert.equal(off.render().filter(Boolean).length,1);
 assert.ok(!JSON.stringify(preferences).includes('synthetic-model'));
}
console.log('PASS private history across quick/full views, quota, reset, about removal and explicit masking');
{
 const p=await fresh();
 p.action('range','weeklyQuota');p.action('page',1);
 const weekly=p.result(p.calls[1],2,9);
 await p.reply(weekly);
 assert.equal(p.calls.length,3,'a late weekly reply must leave an event query in flight');
 assert.equal(p.calls[2].eventPage,true);
 await p.reply(weekly); // Duplicate reply from the previous request.
 await p.reply(p.result(p.calls[2],3,1));
 assert.equal(p.last().page,1);assert.equal(p.last().version,3);
 assert.ok(!p.draws.some(x=>x.page===1&&x.range===9),'wrong totals for event page');
}
{
 const p=await fresh();
 p.action('range','7d');p.action('range','week');p.action('range','month');
 p.action('page',1);p.action('page',2);p.api.refresh();
 assert.equal(p.calls.length,2,'only one worker read in flight');
 await p.reply({type:'error',reason:'obsolete range'});
 assert.equal(p.calls.length,3);const last=p.calls.at(-1);
 assert.equal(last.preset,'month');assert.equal(last.eventPage,true);
 assert.equal(last.baseVersion,0);assert.equal(last.refresh,true);
 await p.reply(p.result(last,2,1));
 assert.equal(p.last().page,2);assert.equal(p.api.pending(),false);
 assert.ok(!p.status().includes('obsolete range'));
}
{
 const p=await fresh({mask:false,devices:true});
 p.action('page',5);p.api.save({...defaults,mask:true,devices:false});p.action('page',0);
 assert.equal(p.api.data().rows.length,0,'discard old labels immediately on privacy change');
 assert.equal(p.sends.filter(m=>m.action==='preferences').length,0,'commit must not be submitted twice');
 const latest=p.calls.at(-1);
 assert.equal(latest.mask,true);assert.equal(latest.devices,false);assert.equal(latest.baseVersion,0);
 await p.reply(p.result(latest,2,1));
 assert.equal(p.api.pending(),false);assert.equal(p.last().version,2);
 p.preferences({type:'pt-preferences'});assert.equal(p.sends.filter(m=>m.action==='preferences').length,1);
}
{
 const p=await fresh();p.action('range','weeklyQuota');
 p.action('drill',{tab:'requests',modelId:'synthetic-model'});
 assert.ok(!p.draws.some(x=>x.page===1&&x.version===1),'new filters must not apply to previous range');
 await p.reply(p.result(p.calls.at(-1),2,9));
 assert.equal(p.last().page,1);assert.equal(p.last().filter.modelId,'synthetic-model');
 assert.equal(p.last().version,2);assert.equal(p.last().range,9);
 p.action('page',1);assert.equal(p.calls.at(-1).eventPage,true);
 await p.reply(p.result(p.calls.at(-1),3,1));
 assert.equal(p.last().filter,null);assert.equal(p.last().version,3);
}
{
 const p=await fresh();p.action('refresh');
 const old=p.reply(p.result(p.calls[1],2,1,{rows:Array.from({length:1500},(_,i)=>[i])}));
 assert.ok(p.pauses.length>0);assert.equal(p.api.data().version,1,'do not publish a partially prepared view');
 p.action('range','yesterday');assert.equal(p.calls.at(-1).preset,'yesterday');
 await p.reply(p.result(p.calls.at(-1),3,2));
 await p.release();await old;p.flush();
 assert.equal(p.last().version,3);assert.ok(!p.draws.some(x=>x.version===2));
 assert.equal(p.api.pending(),false);assert.equal(typeof p.cache.reprice,'function');
}
{
 const p=await fresh();p.action('refresh');
 await p.reply(p.result(p.calls.at(-1),2,1,{rows:[],baseVersion:888,reused:1}));
 assert.equal(p.calls.at(-1).baseVersion,0);
 await p.reply(p.result(p.calls.at(-1),3,1));p.action('range','7d');
 p.flush();assert.equal(p.sends.filter(m=>m.action==='drawn').length,1,'do not acknowledge stale renders');
 await p.reply(p.result(p.calls.at(-1),4,3));
 p.flush();assert.equal(p.sends.at(-1).rows,1);
}
{
 const p=await fresh();p.action('page',1);
 assert.equal(p.calls.length,1,'same day can be reused without an outstanding read');
 p.action('refresh');p.action('page',0);
 await p.reply({type:'suite',ticket:'local'});await p.reply({type:'suiteExit'});
 assert.equal(p.api.pending(),true);
 await p.reply(p.result(p.calls[1],2,1));
 assert.equal(p.calls[2].eventPage,false);
 await p.reply(p.result(p.calls[2],3,1));
 assert.equal(p.last().version,3);assert.equal(p.last().page,0);
}
{
 const p=await fresh();p.action('range','7d');
 assert.equal(p.calls[1].baseVersion,1);
 await p.reply(p.result(p.calls[1],2,3,{baseVersion:1,segment:{start:0,offset:0,length:1}}));
 assert.deepEqual(Array.from(p.api.data().rows,r=>r[0]),[1,2]);
 p.action('refresh');
 await p.reply(p.result(p.calls[2],3,3,{baseVersion:2,reused:2}));
 assert.deepEqual(Array.from(p.api.data().rows,r=>r[0]),[3,1,2]);
}
{
 const p=await fresh();p.action('refresh');
 const next=p.result(p.calls[1],2,1,{rows:Array.from({length:1500},(_,n)=>[n])});
 const old=p.reply(next);assert.ok(p.pauses.length>0);
 p.cache.reprice();await p.release();await old;
 const result=p.cache.project(next,()=>({requests:[],newRate:true}));
 assert.ok(result.newRate,'a rate change during prepare cannot preserve obsolete costs');
}
console.log('Dashboard range races, tab reuse, filters, refresh, masks, preferences and async preparation passed.');
// A retained version is a candidate for a confirmed diff, not permission to
// display a stale snapshot. The fixture clock is local to this VM.
const calendar=()=>({now:+new Date(2026,4,6,12,0,0)});
async function pair(control=calendar()){
 const p=await fresh({},initial,'',control);
 const weekly=p.api.data();
 p.action('page',1);
 assert.equal(p.calls.length,2);assert.equal(p.calls[1].eventPage,true);
 await p.reply(p.result(p.calls[1],2,1,{retainedVersion:1}));
 assert.equal(p.last().page,1);
 return {p,weekly,events:p.api.data(),control};
}
{
 const {p,weekly,events,control}=await pair();
 const saved=p.cache.project(weekly,()=>({requests:[{token:17}]}));
 control.now+=50;
 p.action('page',0);
 assert.equal(p.calls.length,3);assert.equal(p.calls[2].baseVersion,1);
 assert.equal(p.api.pending(),true);
 assert.equal(p.api.data().rows.length,0,'return waits for the worker to revalidate scope');
 const before=p.draws.length;
 await p.reply(p.result(p.calls[1],2,1,{retainedVersion:1}));
 assert.equal(p.draws.length,before,'late duplicate cannot paint while revalidating');
 await p.reply(p.result(p.calls[2],3,9,{baseVersion:1,reused:1,rows:[],retainedVersion:2,cycle:weekly.cycle}));
 assert.equal(p.last().page,0);assert.equal(p.last().version,3);
 assert.equal(p.api.data().rows,weekly.rows,'identical acknowledged rows preserve their identity');
 assert.equal(p.api.data().asOf,control.now);
 const next=p.cache.project(p.api.data(),()=>{throw Error('duplicate projection')});
 assert.equal(next.requests,saved.requests);
 assert.equal(next.asOf,control.now+1,'new response time must not be taken from the prior projection');
 p.action('page',1);
 assert.equal(p.calls[3].baseVersion,2);
 const errors=[[control.now,'synthetic','retry']];
 await p.reply(p.result(p.calls[3],4,1,{baseVersion:2,reused:1,rows:[],retainedVersion:3,errors,catalog:[{model:'fresh'}]}));
 assert.equal(p.last().page,1);assert.equal(p.last().version,4);
 assert.deepEqual(Array.from(p.api.data().rows,r=>r[0]),[events.rows[0][0]]);
 assert.equal(p.api.data().errors[0][2],'retry');assert.equal(p.api.data().catalog[0].model,'fresh');
 assert.equal(p.cache.project(p.api.data(),()=>({changed:true})).changed,true);
 p.action('page',2);
 assert.equal(p.calls.length,4,'requests and errors still share the same event read');
 p.action('page',0);assert.equal(p.calls[4].baseVersion,3);
 await p.reply(p.result(p.calls[4],5,9,{rows:[],baseVersion:1,reused:1,retainedVersion:4}));
 assert.equal(p.calls.length,6,'wrong acknowledged base requires a full retry');
 assert.equal(p.calls[5].baseVersion,0);
 await p.reply(p.result(p.calls[5],6,9));
 assert.equal(p.last().version,6);assert.equal(p.api.pending(),false);
}
{
 const {p}=await pair();
 p.action('page',0);
 await p.reply({type:'error',reason:'synthetic scope denied'});
 assert.equal(p.api.data().rows.length,0);assert.equal(p.api.pending(),false);
 assert.match(p.status(),/synthetic scope denied/);
 p.action('page',1);assert.equal(p.calls.at(-1).baseVersion,0);
 await p.reply(p.result(p.calls.at(-1),4,1));
 assert.equal(p.last().page,1);assert.equal(p.last().version,4);
 assert.equal(p.api.pending(),false);
}
for(const delta of [{mask:true,maskExplicit:true},{devices:true},{peerAcp:false},{includeChildren:false},{cli:false},{estimate:false},{days:7}]){
 const {p}=await pair();
 p.api.save({...defaults,...delta});
 assert.equal(p.calls.at(-1).baseVersion,0);
 assert.equal(p.api.data().rows.length,0);
 await p.reply(p.result(p.calls.at(-1),3,1));
 p.action('page',0);
 assert.notEqual(p.calls.at(-1).baseVersion,1,'old overview cannot survive '+Object.keys(delta)[0]);
 await p.reply(p.result(p.calls.at(-1),4,9));
 assert.equal(p.last().version,4);assert.equal(p.api.pending(),false);
}
{
 const {p,control}=await pair();control.now+=31000;p.action('page',0);
 assert.equal(p.calls.at(-1).baseVersion,0,'both inactive slots expire');
 await p.reply(p.result(p.calls.at(-1),3,9));assert.equal(p.last().version,3);
 const q=(await pair()).p;
 q.api.refresh();assert.equal(q.calls.at(-1).baseVersion,0);
 await q.reply(q.result(q.calls.at(-1),3,1));
 q.action('page',0);assert.notEqual(q.calls.at(-1).baseVersion,1);
}
{
 const control={now:+new Date(2026,4,6,23,59,59,500)};
 const p=await fresh({}, {preset:'today'},'',control);
 p.action('page',1);assert.equal(p.calls.length,1);
 control.now+=1000;
 p.action('page',0);
 assert.equal(p.calls.length,2,'a local date boundary beats the 12-second fresh interval');
 assert.equal(p.api.pending(),true);
 await p.reply(p.result(p.calls[1],2,1,{from:+new Date(2026,4,7)}));
 assert.equal(p.last().version,2);
 assert.equal(p.api.data().from,+new Date(2026,4,7));
}
{
 const {p}=await pair();
 p.action('page',0);
 p.api.save({...defaults,enabled:false});
 assert.equal(p.api.pending(),false);
 await p.reply(p.result(p.calls[2],3,9,{rows:[],reused:1,baseVersion:1,retainedVersion:2}));
 assert.equal(p.api.data().rows.length,0,'disabling during a read invalidates both slots');
 p.api.save({...defaults,enabled:true});p.action('page',0);
 assert.equal(p.calls.at(-1).baseVersion,0);
 await p.reply(p.result(p.calls.at(-1),4,9));
 assert.equal(p.last().version,4);assert.equal(p.api.pending(),false);
}
console.log('PASS acknowledged overview/event revisions, metadata, invalid bases, midnight, expiry, privacy filters and pause/restart.');
for(const change of ['reprice','prices','errors','catalog','current','devices']){
 const {p,weekly}=await pair();
 p.cache.project(weekly,()=>({marker:'prior'}));
 const extra=change==='reprice'?{}:{[change]:change==='devices'?2:change==='current'?'new-current':['changed']};
 if(change==='reprice')p.cache.reprice();
 p.action('page',0);
 await p.reply(p.result(p.calls.at(-1),3,9,{baseVersion:1,reused:1,rows:[],cycle:weekly.cycle,...extra}));
 const projection=p.cache.project(p.api.data(),()=>({marker:'updated'}));
 assert.equal(projection.marker,'updated','old projection after '+change);
}
{
 const control=calendar();control.resetAt=control.now+200;
 const {p}=await pair(control);
 control.now+=300;p.action('page',0);
 assert.notEqual(p.calls.at(-1).baseVersion,1,'expired weekly revision cannot serve as an alternate');
 await p.reply(p.result(p.calls.at(-1),3,9,{cycle:{start:control.resetAt,resetAt:control.resetAt+604800000}}));
 assert.equal(p.last().version,3);
 assert.equal(p.api.data().cycle.start,control.resetAt);
}
for(const retainedVersion of [undefined,0,-1,2,99,1.5,'1']){
 const p=await fresh({},initial);
 p.action('page',1);
 await p.reply(p.result(p.calls.at(-1),2,1,{retainedVersion}));
 p.action('page',0);
 assert.notEqual(p.calls.at(-1).baseVersion,1,'never assume an unconfirmed alternate');
}
console.log('PASS immutable projection invalidation, cycle reset and untrusted acknowledgement hints.');
{
 const {p}=await pair();
 assert.equal(p.fire(30000),true,'alternate must be released even when there are no more reads');
 p.action('page',0);assert.notEqual(p.calls.at(-1).baseVersion,1);
 const q=(await pair()).p;
 q.api.refresh();
 assert.equal(q.fire(30000),false,'full invalidation also releases the alternate timer');
}
{
 let calls=0,derived=0;
 const stats={
  summarizeRequests(records,range,models,{source}){
   calls++;
   return {end:range.end,requests:records.filter(r=>r.at>=range.start&&r.at<=range.end&&
    (!range.match||range.match(r))&&(!models.length||models.includes(r.model))&&(source==='all'||r.source===source))};
  },
  summarizeProjects(records){derived++;return [records.length]}
 };
 const p=await fresh({},initial,'',{...calendar(),stats});
 const records=[{at:1,model:'a',source:'app'},{at:5,model:'b',source:'cli'}];
 const calc=(end,models=[],source='all',match)=>p.cache.summary(records,{start:0,end,match},models,source);
 const original=calc(6),projects=p.cache.projects(original.requests);
 assert.equal(calc(6),original);assert.equal(calls,1);
 const later=calc(7);
 assert.equal(later.end,7);assert.notEqual(later,original);
 assert.equal(later.requests,original.requests,'unchanged ordered members keep derived work');
 assert.equal(p.cache.projects(later.requests),projects);assert.equal(derived,1);
 assert.equal(calc(7,['b']).requests[0],records[1]);
 assert.equal(calc(7,[],'app').requests.length,1);
 assert.equal(calc(7,[],'all',row=>row.at===5).requests[0],records[1]);
 assert.equal(calc(7),later,'special filters cannot displace the unfiltered base');
 const shorter=calc(4);
 assert.notEqual(shorter.requests,later.requests);assert.equal(shorter.requests.length,1);
 assert.notEqual(p.cache.projects(shorter.requests),projects);assert.equal(derived,2);
}
console.log('PASS expiry scheduling, time rebucketing, model/source predicates and ordered member identity.');

// No user profile, application, storage or network required.
import assert from 'node:assert/strict';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';

const source=resolve(process.argv[2],'PowerTools','setting-rules.js');
await import(pathToFileURL(source));
const {normalize,portable,history}=globalThis.__ptRules;
const settings={
 enabled:true,systemFont:false,motion:true,speed:true,icons:false,mono:false,subagentTelemetry:true,
 tokenUnit:'zh',compact:false,theme:'dark',days:7,interval:0,estimate:true,cli:true,mask:true,
 diagnostics:false,sidebar:true,showActivity:false,activityColor:'aurora',beamSpeed:150,beamThickness:75,
 defaultPage:'weeklyQuota',includeChildren:true,preload:true,titlebarQuickPanel:true,pinOverview:false,
 composerGitBar:true,taskbarBadge:false,sidebarRunningBeam:true,sidebarRunningGroup:true,sidebarTitleContext:false,
 contextRing:false,composerQuota:false,composerQuotaHalo:false,quotaWindow:'both',devices:true,keepOverview:false
};
const extra={
 language:'pt-BR',currency:'CNY',weight:450,codeWeight:600,font:'Segoe UI',codeFont:'Consolas',skin:'iris',
 bubble:false,bubbleColor:'#1aB2CD',bubbleStrength:12,customCss:'.pt-card { padding: 4px }',cssEnabled:false,
 progress:true,progressOrb:false,timing:true,turnMeta:true,keepTurnOutline:true,archiveConfirm:true,
 sidebarEffect:'sweep',projectLimit:0,monitorAll:false,autoCollapse:false,stageUpdates:true,efficientIO:true,
 searchCommands:false,previewOffice:true,previewHtml:true,enableDrop:true,pasteThreshold:8000,longPaste:false,
 predict:false,promptAssist:false,enhanceKey:'Alt+Shift+E',targetLang:'zh-TW',pricingMode:'promo',
 rates:{CNY:7.1,USD:1,EUR:.96,JPY:150},rateAt:1700000000000,quotaTab:true,overviewQuota:true,
 contextTarget:'500000',updateChannel:'stable',phaseDetails:true
};
const combined={...settings,suiteJson:JSON.stringify(extra)};
const blank={preset:'weeklyQuota',start:'',end:'',source:'all',device:'all',models:[]};
assert.deepEqual(history(),blank);
const picked={preset:'custom',start:'2024-02-29',end:'2024-03-07',source:'cli',device:'0123456789abcdef',models:['test-model','test-model+2']};
assert.deepEqual(history({...picked,account:'omit',messages:['omit'],title:'omit',email:'omit'}),picked);
assert.deepEqual(history({source:'app'},picked),{...picked,source:'app'});
assert.deepEqual(history({source:'all',models:[]},picked),{...picked,source:'all',models:[]});
assert.deepEqual(history({preset:'weeklyQuota'},picked),{...picked,preset:'weeklyQuota'});
assert.deepEqual(history({device:'not local',source:'invalid',models:['x/y','...','x:y','x'.repeat(97)],preset:'unknown'}),blank);
assert.deepEqual(history({preset:'custom',start:'2023-02-29',end:'2024-03-01'}),blank);
assert.deepEqual(history({preset:'custom',start:'2024-12-29'}),blank);
assert.deepEqual(history({preset:'custom',start:'2024-03-02',end:'2024-03-01'}),blank);
assert.deepEqual(history({models:['a','b','a',' a ','unsafe/name','..']} ).models,['a','b']);
assert.deepEqual(history({models:['all','__other__','sample v2','sample+1']}).models,['sample v2','sample+1']);
assert.equal(history({models:Array.from({length:90},(_,i)=>'model-'+i)}).models.length,64);
assert.deepEqual(normalize({mask:false,maskExplicit:true}).settings,{mask:false,maskExplicit:true});
assert.deepEqual(normalize({composerQuotaHalo:false,composerQuotaHaloExplicit:true}).settings,{composerQuotaHalo:false,composerQuotaHaloExplicit:true});
assert.equal(Object.hasOwn(portable({composerQuotaHalo:false,composerQuotaHaloExplicit:true}),'composerQuotaHaloExplicit'),false);
const sidebarLocal={sidebarRunningBeamExplicit:true,sidebarPaletteExplicit:true};
assert.deepEqual(normalize(sidebarLocal).settings,sidebarLocal);
assert.deepEqual(normalize({sidebarRunningBeamExplicit:1,sidebarPaletteExplicit:'true'}).settings,{});
assert.deepEqual(portable({...sidebarLocal,sidebarRunningBeam:false,suiteJson:'{"sidebarPalette":"sync"}'}),
 {sidebarRunningBeam:false,suiteJson:'{"sidebarPalette":"sync"}'});
for(const sidebarPalette of ['chatgpt','gemini','sync','accent','aurora','neon','colorful','quota']){
 for(const sidebarEffect of ['sweep','pulse-inner','pulse-outside'])for(const sidebarSpeed of [25,100,200]){
  const values={sidebarEffect,sidebarSpeed,sidebarPalette};
  assert.deepEqual(normalize(portable({suiteJson:JSON.stringify(values)})).extra,values);
 }
}
assert.deepEqual(normalize({},{sidebarEffect:'pulse'}).extra,{sidebarEffect:'pulse-inner'});
assert.deepEqual(normalize({},{sidebarEffect:'pulse-other',sidebarPalette:'ChatGPT',sidebarSpeed:201}).extra,{});
assert.deepEqual(normalize({},{sidebarSpeed:24}).extra,{});
for(const haloWindow of ['auto','short','week'])for(const haloTone of ['semantic','monochrome']){
 const opts={composerQuotaHalo:false,haloWindow,haloTone,quotaWindow:'both'};
 assert.deepEqual(normalize(opts).settings,opts);
 assert.deepEqual(portable(opts),{...opts,suiteJson:'{}'});
}
assert.deepEqual(normalize({haloWindow:'both',haloTone:'flat',quotaWindow:'both'}).settings,{quotaWindow:'both'});
{
 const {quotaWindows}=globalThis.__ptRules,now=1700000000000;
 const weekly={mins:10080,remaining:0,reset:now+60000},short={mins:300,remaining:97,reset:now+50000};
 const sample=(plan,group={})=>quotaWindows({plan,groups:[{label:'Codex',weekly,short,...group}]},now);
 assert.deepEqual(sample('Pro'),{week:weekly.reset,short:short.reset});
 for(const plan of ['Pro Max','pro_max','PRO-MAX','promax',null,'']){
  assert.deepEqual(sample(plan),{week:weekly.reset,short:0});
  assert.deepEqual(sample(plan,{weekly:null}),{week:0,short:0});
 }
 for(const row of [null,{...short,reset:now},{...short,remaining:101},{...short,remaining:'0'},{...short,mins:10080}])
  assert.deepEqual(sample('Pro',{short:row}),{week:weekly.reset,short:0});
 assert.deepEqual(sample('Pro',{label:'Other'}),{week:0,short:0});
 assert.deepEqual(sample('Pro',{weekly:null}),{week:0,short:short.reset});
 assert.deepEqual(quotaWindows(null,now),{week:0,short:0});
 console.log('PASS applicable Codex quota periods, Pro Max aliases, missing plan, malformed and expired windows');
}
assert.deepEqual(normalize({mask:true,maskExplicit:1}).settings,{mask:true});
assert.deepEqual(normalize({defaultPage:'today'}).settings,{defaultPage:'weeklyQuota'});
assert.deepEqual(normalize({},{quotaTab:false}).extra,{quotaTab:true});
assert.deepEqual(portable({...picked,history:picked,maskExplicit:true,suiteJson:JSON.stringify({history:picked,maskExplicit:true})}),{suiteJson:'{}'});
console.log('PASS private history allowlist, first-run weekly window, custom dates and permanent quota tab');
Object.freeze(settings);Object.freeze(extra.rates);Object.freeze(extra);
assert.deepEqual(normalize(settings,extra),{settings,extra});
assert.deepEqual(normalize(combined),{settings,extra});
// A retired toolbar switch must not reactivate the old layout, including when
// importing just one legacy key. Detail widgets and animation stay independent.
const fixedBar={icons:false,speed:true,mono:false};
const keep={contextRing:true,composerQuota:true,composerGitBar:true,composerQuotaHalo:true,
 quotaWindow:'both',showActivity:true,activityColor:'aurora',beamSpeed:125,beamThickness:150};
for(const legacy of [{icons:true},{speed:false},{mono:true},{icons:true,speed:false,mono:true}]){
 const input=Object.freeze({...legacy,...keep,suiteJson:JSON.stringify({...legacy,overviewQuota:true})});
 const expected={...keep,...fixedBar};
 assert.deepEqual(normalize(input),{settings:expected,extra:{overviewQuota:true}});
 assert.deepEqual(portable(input),{...expected,suiteJson:'{"overviewQuota":true}'});
 assert.deepEqual(normalize(portable(input)),normalize(input));
}
assert.deepEqual(normalize({motion:false}).settings,{motion:false});
console.log('PASS fixed text toolbar, partial legacy preferences, detail switches and beam controls');
assert.notEqual(normalize(combined,extra).extra.rates,extra.rates);
assert.deepEqual(normalize({preload:false},{cssEnabled:false,customCss:extra.customCss,rateAt:0,rates:{CNY:7}}),
 {settings:{preload:false},extra:{cssEnabled:false,customCss:extra.customCss,rateAt:0,rates:{CNY:7}}});
assert.deepEqual(normalize({activityColor:'chatgpt',beamSpeed:25,beamThickness:200},{font:'示例字体',projectLimit:10}),
 {settings:{activityColor:'chatgpt',beamSpeed:25,beamThickness:200},extra:{font:'示例字体',projectLimit:10}});
for(const activityColor of ['chatgpt','gemini','blue','purple','aurora','rainbow','quota']){
 const prefs={enabled:false,activityColor,haloWindow:'week',composerQuotaHalo:false,showActivity:true,preload:true,interval:30};
 assert.deepEqual(normalize(prefs).settings,prefs);
 assert.deepEqual(normalize(portable(prefs)).settings,prefs);
}
for(const activityColor of ['Quota','quota ',null,{},'unknown']){
 assert.deepEqual(normalize({activityColor,enabled:false}).settings,{enabled:false});
}
for(const language of ['zh-CN','zh-TW','en','de','es','fr','ja','ko','ru','th','tr','vi','pt-BR'])
 assert.deepEqual(normalize({},{language,targetLang:language}).extra,{language,targetLang:language});
console.log('PASS native and suite settings, preload, legacy palettes and retained local resources');

const invalid={
 enabled:'true',showActivity:1,preload:null,devices:'false',days:5,interval:1,theme:'neon',
 tokenUnit:[],defaultPage:'unsafe',quotaWindow:'daily',activityColor:'unknown',beamSpeed:201,beamThickness:24
};
const broken={
 language:'invalid_locale!',targetLang:'invalid',currency:'ZZZ',skin:'unknown',weight:999,codeWeight:'600',
 bubbleColor:'rgb(1,2,3)',bubbleStrength:2.5,projectLimit:11,pasteThreshold:1500,contextTarget:256000,
 phaseDetails:'false',overviewQuota:'true',quotaTab:1,previewHtml:'yes',updateChannel:'test',pricingMode:'wrong',
 font:'private/path',codeFont:'url(invalid)',customCss:'x'.repeat(40001),rates:[],rateAt:Infinity,
 autoConnect:true,enableRemote:true,enhanceKey:'not a shortcut'
};
assert.deepEqual(normalize(invalid,broken),{settings:{},extra:{}});
assert.deepEqual(normalize(null,null),{settings:{},extra:{}});
assert.deepEqual(normalize([],[]),{settings:{},extra:{}});
assert.deepEqual(normalize({suiteJson:'oops',preload:true}),{settings:{preload:true},extra:{}});
assert.deepEqual(normalize({suiteJson:' '.repeat(65536)+'{"language":"en"}'}),{settings:{},extra:{}});
assert.deepEqual(normalize(Object.create({preload:true}),Object.create({language:'en'})),{settings:{},extra:{}});
assert.deepEqual(normalize(JSON.parse('{"__proto__":{"enabled":true},"constructor":{"name":"test"}}'),
 JSON.parse('{"language":"en","__proto__":{"currency":"USD"}}')),{settings:{},extra:{language:'en'}});
assert.deepEqual(normalize({},{rates:{CNY:3,USD:2,JPY:49,EUR:2.5,GBP:'0.7',HKD:NaN,TRY:Infinity,ZZZ:1}}).extra.rates,{CNY:3,EUR:2.5});
assert.deepEqual(normalize({},{rates:{CNY:0}}).extra,{});
assert.deepEqual(normalize({},{rates:{}}).extra,{rates:{}});
const currencies={USD:1,CNY:7,HKD:8,TWD:32,EUR:.9,GBP:.8,JPY:150,KRW:1380,THB:35,SGD:1.3,CAD:1.3,AUD:1.5,BRL:5,TRY:35,VND:25000,RUB:100};
assert.deepEqual(normalize({},{rates:currencies}).extra.rates,currencies);
for(const currency of Object.keys(currencies))assert.equal(normalize({},{currency}).extra.currency,currency);
assert.equal(normalize({},{customCss:'x'.repeat(40000)}).extra.customCss.length,40000);
console.log('PASS explicit types, enum/range limits, malformed data and inherited fields');

const secret='not-for-transfer';
const privateInput={...combined,connections:[secret],model:secret,account:secret,automaticSync:true,
 suiteJson:JSON.stringify({...extra,customCss:secret,cssEnabled:true,devicePath:secret,apiKey:secret,
  baseUrl:secret,proxy:secret,autoUpdate:true,codeFont:secret,monitorAll:true,archiveConfirm:false})};
const safe=portable(privateInput),unpacked=JSON.parse(safe.suiteJson);
assert.equal(safe.preload,true);
assert.equal(safe.defaultPage,'weeklyQuota');
assert.equal(safe.showActivity,false);
assert.equal(unpacked.quotaTab,true);
assert.equal(unpacked.overviewQuota,true);
assert.equal(unpacked.currency,'CNY');
assert.equal(unpacked.weight,450);
assert.equal(unpacked.font,'Segoe UI');
for(const key of ['devices','connections','model','account','automaticSync'])assert.ok(!Object.hasOwn(safe,key));
for(const key of ['apiKey','baseUrl','proxy','monitorAll','archiveConfirm','autoUpdate','devicePath','customCss','cssEnabled','rates','rateAt'])assert.ok(!Object.hasOwn(unpacked,key));
assert.ok(!JSON.stringify(safe).includes(secret));
assert.deepEqual(portable(safe),safe);
assert.deepEqual(portable(null),{suiteJson:'{}'});
assert.deepEqual(portable({suiteJson:'null'}),{suiteJson:'{}'});
assert.deepEqual(portable({...invalid,suiteJson:JSON.stringify(broken)}),{suiteJson:'{}'});
const isolated={};
runInNewContext(readFileSync(source,'utf8'),isolated,{timeout:1000});
assert.equal(JSON.stringify(isolated.__ptRules.portable(privateInput)),JSON.stringify(safe));
console.log('PASS portable quotas, sensitive-field isolation, idempotence and classic-script compatibility');

// Drive the real page adapter through its message port without mounting a UI.
// The paused recovery route must work even when a read was already in flight.
const localPage=readFileSync(resolve(process.argv[2],'PowerTools','local.js'),'utf8');
async function pauseSpec(quick){
 const reads=[],draws=[],timers=new Set(),events={},store=new Map();
 const element=()=>({style:{},attachShadow:element,adoptedStyleSheets:[],append(){},toggleAttribute(){},addEventListener(){}});
 let api,receive;
 const render=({page,data})=>draws.push({page,version:data.version});
 const env={
  chrome:{webview:{addEventListener:(_,fn)=>{receive=data=>fn({data})},postMessage:raw=>{
   const message=JSON.parse(raw);if(message.action==='read')reads.push(message);
  }}},
  document:{createElement:element,getElementById:element,documentElement:element(),
   addEventListener:(k,v)=>{events[k]=v},dispatchEvent:e=>events[e.type]?.(e)},
  CSSStyleSheet:class {replaceSync(){}},CustomEvent:class {constructor(type,{detail}){Object.assign(this,{type,detail})}},
  localStorage:{setItem:(k,v)=>store.set(k,v),getItem:k=>store.get(k)},
  setInterval:fn=>{timers.add(fn);return fn},clearInterval:fn=>timers.delete(fn),setTimeout(){},clearTimeout(){},
  requestAnimationFrame:fn=>fn(),addEventListener(){},__ptRuntime:{stats:{}},__ptRules:globalThis.__ptRules,
  __ptSuite:{init:v=>{api=v},isQuick:()=>!!quick,theme:(name,colors)=>{events.theme={name,colors}}},
  __ptReact:(_,props)=>{render(props);return {update:render}}
 };
 env.window=env;
 runInNewContext(localPage,env,{timeout:1000});
 const paused={...settings,enabled:false,interval:30,activityColor:'quota',keepOverview:true,
  sidebarRunningBeam:false,sidebarRunningBeamExplicit:!!quick,sidebarPaletteExplicit:!!quick};
 const active={...paused,enabled:true};
 const stops=Array.from({length:5},(_,i)=>[i/5,.4,.5,1]);
 await receive({type:'init',prefs:paused,history:picked,quick,chatgptColors:stops});
 assert.deepEqual(api.chatgptColors,stops);
 await receive({type:'theme',light:true,chatgptColors:stops});
 assert.deepEqual(events.theme,{name:'light',colors:stops});
 assert.equal(Object.hasOwn(JSON.parse(store.get('ptPreferences')),'chatgptColors'),false);
 assert.equal(api.prefs.sidebarRunningBeam,!quick);
 assert.equal(api.prefs.sidebarRunningBeamExplicit,!!quick);
 assert.equal(api.prefs.sidebarPaletteExplicit,!!quick);
 assert.equal(draws.at(-1).page,5);
 assert.equal(reads.length,0);assert.equal(timers.size,0);
 assert.deepEqual(JSON.parse(JSON.stringify(api.history)),picked);
 api.action('page',0);
 assert.equal(reads.length,1);assert.equal(reads[0].preset,'custom');
 const answer=version=>receive({type:'data',version,preset:'custom',eventPage:false,days:paused.days,
  asOf:Date.now(),rows:[],errors:[],sessions:1});
 await answer(1);
 assert.equal(draws.at(-1).version,1);
 api.save(active);
 assert.equal(timers.size,1);
 const tick=[...timers][0];tick();
 assert.equal(reads.length,2);
 api.save(paused);
 assert.equal(timers.size,0);
 assert.equal(draws.at(-1).page,5);
 api.action('page',0);tick();
 assert.equal(reads.length,2);
 await answer(2);
 assert.equal(reads.length,3);
 assert.equal(draws.some(frame=>frame.version===2),false);
 await answer(3);
 assert.equal(draws.at(-1).version,3);
 tick();assert.equal(reads.length,3);
 api.action('refresh');assert.equal(reads.length,4);
 await answer(4);
 api.action('page',5);api.save(active);
 assert.equal(timers.size,1);assert.equal(reads.length,4);
 const restored=JSON.parse(store.get('ptPreferences'));
 assert.equal(restored.activityColor,'quota');assert.equal(restored.keepOverview,true);
 assert.equal(restored.sidebarRunningBeam,false);assert.equal(restored.sidebarRunningBeamExplicit,true);
}
await pauseSpec('');await pauseSpec('overview');
console.log('PASS disabled recovery, manual data, stale reads, resuming auto-refresh, seven palettes');

// Use the real preference callbacks with a synthetic port, including a failed
// write. Reopening here always uses only the last acknowledged snapshot.
const workspace=readFileSync(resolve(process.argv[2],'PowerTools','workspace.js'),'utf8');
async function sidebarSpec(input,chatgptColors){
 let api,listen,stored=null,fail=false;
 const saved=[],warnings=[];
 const element=()=>({attachShadow:element,insertAdjacentElement(){},toggleAttribute(){},style:{}});
 const env={TextEncoder,setTimeout:()=>1,clearTimeout(){},addEventListener(){},
  chrome:{webview:{addEventListener:(_,fn)=>{listen=fn},postMessage:raw=>{
   const msg=JSON.parse(raw);
   assert.equal(msg.action,'preferences');
   if(!fail)stored=msg.prefs;
   listen({data:{type:'suite',ticket:msg.ticket,ok:!fail,result:!fail,error:fail?'SAVE_FAILED':undefined}});
  }}},
  document:{createElement:element,querySelector:()=>({sheet:{cssRules:[]}}),addEventListener(){},
   documentElement:{classList:{toggle(){}}}},
  CSSStyleSheet:class{replaceSync(){}},__ptRules:globalThis.__ptRules,__ptCache:{reprice(){}},__ptRuntime:{
   React:{createElement:(type,props,...children)=>({type,props,children})},createRoot:()=>({render(){}}),stats:{}},
  __ptBasePrefs:{enabled:true,activityColor:'chatgpt',motion:true,showActivity:true},
  __ptAppearance:{themeStyle:()=>'',userBubblePresets:{},bubbleFgFor:()=>''},
  __agyPanels:config=>{api=config;return {}},__ptLegacyOptions:[],__ptKeys:{format:v=>v},
  __ptTranslate:v=>v,__agyLanguages:{'zh-CN':'中文'},__ptMoney:{CURRENCY_META:{}}
 };
 env.window=env;
 runInNewContext(workspace,env,{timeout:3000});
 const suite=env.__ptSuite;
 suite.init({host:element(),shadow:element(),prefs:input,theme:'dark',chatgptColors,save:v=>saved.push(v),tip:v=>warnings.push(v),redraw(){}});
 assert.equal(stored,null,'opening a panel must not write migration defaults');
 const controls=()=>api.sections({Select:'select'}).find(p=>p.id==='beams-effects').items;
 const control=id=>controls().find(item=>item.id===id).render()[0].children[1].props;
 return {api,suite,options:suite.options,control,saved,warnings,stored:()=>stored,reject:()=>{fail=true}};
}
const oldSidebar={sidebarRunningBeam:false,suiteJson:JSON.stringify({sidebarPalette:'sync',sidebarSpeed:125,sidebarEffect:'pulse'})};
const current=await sidebarSpec({});
assert.equal(current.options().sidebarRunningBeam,true);
assert.equal(current.options().activityColor,'chatgpt');
assert.equal(current.options().sidebarEffect,'sweep');
assert.equal(current.options().sidebarPalette,'chatgpt');
assert.equal(current.control('sidebarPalette').items[0][0],'chatgpt');
assert.equal(current.control('sidebarPalette').items[0][1],'跟随 ChatGPT');
assert.equal(current.suite.sidebarColors(),null);
for(const sidebarPalette of ['gemini','sync','chatgpt','accent','aurora','colorful','neon','quota']){
 for(const explicit of [false,true]){
  const prior=await sidebarSpec({animationFps:45,sidebarRunningBeam:false,sidebarRunningBeamExplicit:true,
   sidebarPaletteExplicit:explicit,suiteJson:JSON.stringify({sidebarPalette,sidebarSpeed:150})});
  const expected=!explicit&&['sync','gemini'].includes(sidebarPalette)?'chatgpt':sidebarPalette;
  assert.equal(prior.options().sidebarPalette,expected);
  assert.equal(prior.options().sidebarSpeed,150);
  assert.equal(prior.options().animationFps,45);
  assert.equal(prior.options().sidebarRunningBeam,false);
  await prior.api.change({motion:false});
  assert.equal(JSON.parse(prior.stored().suiteJson).sidebarPalette,expected);
  assert.equal(prior.stored().sidebarPaletteExplicit,explicit);
 }
}
const darkStops=Array.from({length:5},(_,i)=>[.2,.6,.85,i/4]);
const lightStops=Array.from({length:5},(_,i)=>[.15,.3,.6,i/4]);
const preview=await sidebarSpec({theme:'system'},darkStops);
assert.equal(JSON.stringify(preview.suite.sidebarColors()),JSON.stringify(darkStops));
preview.suite.theme('light',lightStops);
assert.equal(JSON.stringify(preview.suite.sidebarColors()),JSON.stringify(lightStops));
await preview.api.change({theme:'dark'});
assert.equal(preview.suite.sidebarColors(),null,'ignore incompatible native colors');
assert.equal(Object.hasOwn(preview.stored(),'chatgptColors'),false);
preview.suite.theme('dark',darkStops);
assert.equal(JSON.stringify(preview.suite.sidebarColors()),JSON.stringify(darkStops));
for(const invalid of [null,{},[],darkStops.slice(1),...[-1,2,'1',NaN,Infinity].map(v=>[...darkStops.slice(1),[1,0,0,v]])]){
 preview.suite.theme('dark',invalid);
 assert.equal(preview.suite.sidebarColors(),null,'never retain stale or invalid host colors');
}
console.log('PASS ChatGPT sidebar default, explicit legacy palettes, frame cap, live theme and accent fallback');
assert.equal(current.options().sidebarSpeed,100);
const sidebar=await sidebarSpec(oldSidebar);
assert.equal(sidebar.control('sidebarRunningBeam')['aria-checked'],true);
assert.equal(sidebar.control('sidebarPalette').value,'chatgpt');
assert.equal(sidebar.control('sidebarSpeed').value,125);
assert.equal(sidebar.control('sidebarEffect').value,'pulse-inner');
assert.equal(sidebar.options().sidebarPaletteExplicit,false);
assert.equal(sidebar.options().sidebarRunningBeamExplicit,false);
await sidebar.api.change({enabled:false});
assert.equal(sidebar.api.options().motion,false);
assert.equal(sidebar.stored().sidebarRunningBeam,true);
assert.equal(sidebar.stored().sidebarRunningBeamExplicit,false);
assert.equal(sidebar.stored().sidebarPaletteExplicit,false);
await sidebar.api.change({enabled:true});
assert.equal(sidebar.api.options().motion,true);
await sidebar.control('sidebarPalette').onChange('sync');
await sidebar.control('sidebarRunningBeam').onClick();
assert.equal(sidebar.stored().sidebarRunningBeam,false);
assert.equal(sidebar.stored().sidebarRunningBeamExplicit,true);
assert.equal(sidebar.stored().sidebarPaletteExplicit,true);
const reopened=await sidebarSpec(sidebar.stored());
assert.equal(reopened.options().sidebarRunningBeam,false);
assert.equal(reopened.options().sidebarPalette,'sync');
const transfer=portable(sidebar.stored());
const applied=await current.api.change({...transfer,...JSON.parse(transfer.suiteJson)});
assert.equal(applied,true,current.warnings.join(','));
const restored=await sidebarSpec(current.stored());
assert.equal(restored.options().sidebarRunningBeam,false);
assert.equal(restored.options().sidebarPalette,'sync');
assert.equal(restored.options().sidebarSpeed,125);
assert.equal(restored.options().activityColor,'chatgpt');
assert.equal(restored.options().defaultPage,'weeklyQuota');
await restored.api.change({showActivity:false,motion:false});
await restored.api.change({showActivity:true,motion:true});
assert.equal(restored.options().sidebarRunningBeam,false);
assert.equal(restored.options().sidebarPalette,'sync');
await restored.api.change({...restored.api.defaults});
assert.equal(restored.options().sidebarRunningBeam,true);
assert.equal(restored.options().sidebarPalette,'chatgpt');
assert.equal(restored.options().sidebarSpeed,100);
assert.equal(restored.options().sidebarEffect,'sweep');
assert.equal(restored.options().activityColor,'chatgpt');
const custom=await sidebarSpec({suiteJson:'{"sidebarPalette":"aurora","sidebarSpeed":50}'});
assert.equal(custom.options().sidebarPalette,'aurora');
await custom.control('sidebarSpeed').onChange(175);
const previous=custom.stored();
custom.reject();
assert.equal(await custom.api.change({sidebarRunningBeam:false,sidebarPalette:'quota'}),false);
assert.equal(custom.stored(),previous);
assert.equal(custom.options().sidebarRunningBeam,true);
assert.equal(custom.options().sidebarSpeed,175);
assert.equal(custom.options().sidebarPalette,'aurora');
assert.equal(custom.saved.length,1);
assert.equal(custom.warnings.length,1);
console.log('PASS sidebar first launch, legacy upgrade, independent switches, import, reopen and failed-write rollback');

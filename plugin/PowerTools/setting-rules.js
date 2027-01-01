// Shared by the browser's classic script and the local Node worker. No I/O.
(()=>{
'use strict';
const bool=v=>typeof v==='boolean';
const integer=(lo,hi)=>v=>Number.isSafeInteger(v)&&v>=lo&&v<=hi;
const oneOf=(...choices)=>v=>choices.includes(v);
const object=v=>v!==null&&typeof v==='object'&&!Array.isArray(v);
const own=(obj,key)=>object(obj)?Object.getOwnPropertyDescriptor(obj,key)?.value:undefined;
const lang=oneOf('zh-CN','zh-TW','en','de','es','fr','ja','ko','ru','th','tr','vi','pt-BR');
const font=v=>typeof v==='string'&&v.length<=90&&(!v||/^[\p{L}\p{M}0-9 ._-]+$/u.test(v));
const weight=oneOf(300,400,450,500,550,600,650,700);
const threshold=oneOf(1000,2000,3000,4000,5000,6000,7000,8000);
const preset=oneOf('today','current','weeklyQuota','7d','24h','yesterday','week','month','30d','all','custom');
const sourceId=oneOf('all','app','cli','acp','t3','orca','safety');
function isoDay(value){
 if(typeof value!=='string'||!/^(?!0000)\d{4}-\d{2}-\d{2}$/.test(value))return false;
 const date=new Date(value+'T00:00:00Z');
 return Number.isFinite(+date)&&date.toISOString().slice(0,10)===value;
}
// Local navigation only. Never merge these keys into panel or portable preferences.
// Dates belong to the custom picker, never to the live weekly reset calculation.
function history(patch,previous){
 const value={preset:'weeklyQuota',start:'',end:'',source:'all',device:'all',models:[]};
 for(const record of [previous,patch]){
  if(!object(record))continue;
  const range=own(record,'preset'),source=own(record,'source'),device=own(record,'device');
  if(sourceId(source))value.source=source;
  if(typeof device==='string'&&/^(?:all|local|[0-9a-f]{16})$/.test(device))value.device=device;
  const start=own(record,'start')??value.start,end=own(record,'end')??value.end;
  if((isoDay(start)&&isoDay(end)&&start<=end)||(start===''&&end===''&&range!=='custom'&&(range||value.preset)!=='custom')){
   value.start=start;value.end=end;
  }
  if(preset(range)&&(range!=='custom'||value.start&&value.end))value.preset=range;
  const models=own(record,'models');
  if(Array.isArray(models)){
   const seen=new Set();
   for(const raw of models){
    if(typeof raw!=='string')continue;
    const id=raw.trim();
    if(id==='all'||id==='__other__'||!/^[a-zA-Z0-9_ .+-]{1,96}$/.test(id)||/^\.+$/.test(id)||/^(?:sk-|gh[pousr]_|github[_]pat[_]|xox[baprs]-|AIza|Bearer |Basic )/i.test(id))continue;
    seen.add(id);
    if(seen.size===64)break;
   }
   if(!models.length||seen.size)value.models=[...seen];
  }
 }
 return value;
}
// Same inclusive bounds as the pinned currency module. The validator also runs
// before that module is available, so validation does not depend on page state.
const bounds={
 USD:[1,1],CNY:[3,15],HKD:[4,16],TWD:[15,65],EUR:[.4,2.5],GBP:[.35,2],
 JPY:[50,400],KRW:[600,3500],THB:[15,70],SGD:[.6,3],CAD:[.6,3],AUD:[.7,3.5],
 BRL:[2,15],TRY:[5,200],VND:[10000,60000],RUB:[20,400]
};
const flags=names=>Object.fromEntries(names.map(key=>[key,bool]));
const main={
 ...flags(['peerT3','peerOrca','peerAcp','peerSafety','enabled','systemFont','motion','subagentTelemetry','compact',
  'estimate','cli','mask','diagnostics','sidebar','showActivity','includeChildren','pinOverview',
  'titlebarQuickPanel','composerGitBar','taskbarBadge','sidebarRunningBeam','sidebarRunningGroup',
  'contextRing','composerQuota','composerQuotaHalo','sidebarTitleContext','keepOverview','preload']),
 tokenUnit:oneOf('auto','exact','zh'),theme:oneOf('system','light','dark'),
 days:oneOf(1,2,7,30),interval:oneOf(0,15,30,60),
 defaultPage:preset,
 activityColor:oneOf('chatgpt','blue','purple','aurora','gemini','rainbow','quota'),
 haloWindow:oneOf('auto','short','week'),haloTone:oneOf('semantic','monochrome'),
 animationFps:oneOf(0,15,24,30,45,60),quotaWindow:oneOf('auto','short','week','both'),beamSpeed:integer(25,200),beamThickness:integer(25,200)
};
const suite={
 ...flags(['followLanguage','bubble','progress','progressOrb','timing','turnMeta','previewOffice','previewHtml',
  'stageUpdates','efficientIO','keepTurnOutline','autoCollapse','predict','longPaste','enableDrop',
  'searchCommands','promptAssist','phaseDetails','quotaTab','overviewQuota']),
 language:lang,targetLang:lang,currency:oneOf(...Object.keys(bounds)),font,codeFont:font,weight,codeWeight:weight,
 bubbleColor:v=>typeof v==='string'&&/^#[0-9a-f]{6}$/i.test(v),bubbleStrength:integer(2,100),bubblePreset:oneOf('accent','slate','ocean','sage','sand','plum','custom'),builtinTheme:oneOf('default','warm-paper','morandi','pixel-mascots'),
 skin:oneOf('system','forest','ocean','iris','graphite'),projectLimit:integer(0,10),
 pasteThreshold:threshold,
 sidebarEffect:oneOf('sweep','pulse','pulse-inner','pulse-outside'),sidebarPalette:oneOf('chatgpt','sync','gemini','aurora','neon','colorful','accent','quota'),sidebarSpeed:integer(25,200),pricingMode:oneOf('standard','promo'),
 contextTarget:oneOf('default','256000','500000','1000000'),
 enhanceKey:v=>typeof v==='string'&&v.length<=48&&(globalThis.__ptKeys?.valid(v)??v==='Alt+Shift+E'),updateChannel:oneOf('stable','beta')
};
const localMain={...main,devices:bool,maskExplicit:bool,composerQuotaHaloExplicit:bool,sidebarRunningBeamExplicit:bool,sidebarPaletteExplicit:bool,
 titleSince:integer(0,8640000000000000),titleScope:v=>typeof v==='string'&&/^(?:[0-9a-f]{28})?$/.test(v),titleLang:oneOf('zh-CN','en')};
const localSuite={...suite,pinNewProject:bool,resumeDrop:bool,personalRules:v=>typeof v==='string'&&v.length<=1000&&!v.includes('\0'),includeDraftContext:bool,customThemeId:v=>typeof v==='string'&&/^(?:[a-z0-9][a-z0-9_-]{0,47})?$/.test(v),phaseLanguage:oneOf('zh-CN','en'),phaseTranslation:bool,bilingual:bool,glossary:v=>typeof v==='string'&&v.length<=6000&&!v.includes('\0'),archiveConfirm:bool,monitorAll:bool,cssEnabled:bool,
 customCss:v=>typeof v==='string'&&v.length<=40000&&!v.includes('\0'),
 rateAt:integer(0,8640000000000000)
};
function select(source,rules){
 const result={};
 for(const [key,valid] of Object.entries(rules)){
  const value=own(source,key);
  if(valid(value))result[key]=value;
 }
 return result;
}
// These three legacy preferences represent one fixed layout. Preserve the
// desktop wire format without letting an old profile hide the speed column,
// restore icons or recolor the working beam. Unrelated partial patches stay sparse.
function selectSettings(source,rules){
 const result=select(source,rules);
 if(Object.hasOwn(result,'defaultPage'))result.defaultPage='weeklyQuota';
 if(object(source)&&['icons','speed','mono'].some(key=>Object.hasOwn(source,key))){
  Object.assign(result,{icons:false,speed:true,mono:false});
 }
 return result;
}
function unpack(settings){
 const raw=own(settings,'suiteJson');
 if(typeof raw!=='string'||raw.length>65536)return {};
 try{return JSON.parse(raw)}catch{return {}}
}
// Only run on a local snapshot. An imported or partial setting is a deliberate
// selection, so it must not inherit the old monitor-only defaults.
function sidebarFlags(prefs){
 const sidebarRunningBeamExplicit=own(prefs,'sidebarRunningBeamExplicit')===true;
 return {sidebarRunningBeamExplicit,sidebarPaletteExplicit:own(prefs,'sidebarPaletteExplicit')===true,
  sidebarRunningBeam:!sidebarRunningBeamExplicit||own(prefs,'sidebarRunningBeam')!==false};
}
// The settings panel needs only the applicable expiry times, never the plan,
// percentages, other limit groups or a copy of the event history.
function quotaWindows(snapshot,now=Date.now()){
 const primary=snapshot?.groups?.[0];
 const plan=typeof snapshot?.plan==='string'?snapshot.plan.trim():'';
 const mayUseShort=plan&&!/^pro[\s_-]*max$/i.test(plan)&&snapshot.weeklyOnly!==true;
 function valid(window,mins){
  return primary?.label==='Codex'&&window?.mins===mins&&Number.isFinite(window.remaining)&&
   window.remaining>=0&&window.remaining<=100&&Number.isSafeInteger(window.reset)&&
   window.reset>now&&window.reset<=now+mins*60000?window.reset:0;
 }
 return {week:valid(primary?.weekly,10080),short:mayUseShort?valid(primary?.short,300):0};
}
// Return only validated fields so an absent option cannot unset a prior value.
// An inactive feature still owns its local CSS, colors, font or conversion table.
function normalize(settings,extra=unpack(settings)){
 const clean=select(extra,localSuite),rates=own(extra,'rates');
 if(Object.hasOwn(clean,'quotaTab'))clean.quotaTab=true;
 if(clean.sidebarEffect==='pulse')clean.sidebarEffect='pulse-inner';
 const note=own(extra,'syncNote');
 if(typeof note==='string'&&note.length<=300&&!note.includes('\0'))clean.syncNote=note;
 const assigned=own(extra,'modelAssignments');
 if(object(assigned)){
  const rules={};
  for(const name of ['translate','intent','enhance','providerTask']){
   const row=own(assigned,name),id=own(row,'id'),model=own(row,'model');
   if(typeof id==='string'&&/^[a-f0-9]{32}$/.test(id)&&typeof model==='string'&&model.length<=150&&!/[\x00-\x1f?#\\]/.test(model)&&!model.includes('..'))rules[name]={id,model};
  }
  clean.modelAssignments=rules;
 }
 if(object(rates)){
  const table={};
  for(const [currency,[min,max]] of Object.entries(bounds)){
   const value=own(rates,currency);
   if(Number.isFinite(value)&&value>=min&&value<=max)table[currency]=value;
  }
  // Malformed input should not clear a previously valid local conversion table.
  if(Object.keys(table).length||!Object.keys(rates).length)clean.rates=table;
 }
 return {settings:selectSettings(settings,localMain),extra:clean};
}
// Only the built-in font choices have portable names. Leave machine-specific
// names, device bindings, CSS, rates, service credentials and permissions local.
const builtInFont=oneOf('','system-ui','Segoe UI','Microsoft YaHei UI','Consolas');
const portableSuite={...suite,font:builtInFont,codeFont:builtInFont};
function portable(prefs){
 const settings=selectSettings(prefs,main);
 const selected=select(unpack(prefs),portableSuite);
 if(Object.hasOwn(selected,'quotaTab'))selected.quotaTab=true;
 settings.suiteJson=JSON.stringify(selected);
 return settings;
}
globalThis.__ptRules=Object.freeze({portable,normalize,history,sidebarFlags,quotaWindows});
})();

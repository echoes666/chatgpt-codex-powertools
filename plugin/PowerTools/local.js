// Adapter for the packaged citizenll PowerTools React view. No access to host DOM, credentials or network.
(()=>{
'use strict';
const bridge=window.chrome?.webview;
const host=document.getElementById('pt-page'),info=document.getElementById('status'),notice=document.getElementById('notice');
const shadow=host.attachShadow({mode:'open'});const base=document.createElement('div');base.style.cssText='margin:32px 28px;font-size:14px';base.textContent='Powertools · 正在连接本地数据…';shadow.append(base);
let page=0,preset='weeklyQuota',theme='dark',filter=null,data=null,view=null,prefs={},timer=null,loading=false,drilled=false;
// The host serializes reads. Keep the one outstanding request separate from
// the latest intent and from the immutable base the view actually accepted.
let flight=null,latest=null,accepted=null,lastVersion=0,paint=0;
// An alternate version is only a candidate for a new read. It is never
// displayed until the host has checked the scope and acknowledged the rows.
const bindings=new WeakMap();
let alternate=null,alternateTimer=null;
const MAX_BASE_ROWS=100000,BASE_TTL=30000;
let periodTimer=null,freshUntil=0;
const empty=()=>({rows:[],errors:[],catalog:[],prices:{},asOf:Date.now(),sessions:0});
const isPeriod=()=>preset==='weeklyQuota'&&(page===0||drilled);
const periodReady=()=>data?.cycle&&data.cycle.start<=Date.now()&&Date.now()<data.cycle.resetAt;
// One immutable view per response. Weak keys let old ranges and their aggregates
// go away when the user switches dates, without any persistent data cache.
const projected=new WeakMap(),summaries=new WeakMap(),projects=new WeakMap(),variants=new WeakMap(),routes=new WeakMap();
const stats=globalThis.__ptRuntime.stats;
function memo(table,key,compute){
 if(!table.has(key))table.set(key,compute(key));
 return table.get(key);
}
// The packaged AGY summary uses the same 32 relative buckets for the usage
// chart and model health. An advancing clock may reuse it only if visibility
// and bucket assignment are unchanged for every immutable input record.
function sameBuckets(rows,old,range){
 if(rows.length<1500||old.start!==range.start||old.status!==range.status||old.value?.points?.length!==32)return false;
 const start=range.start,lo=Math.min(old.end,range.end),hi=Math.max(old.end,range.end);
 if(!Number.isSafeInteger(start)||!Number.isSafeInteger(lo)||!Number.isSafeInteger(hi)||lo<=start)return false;
 const narrow=lo-start,wide=hi-start,floor=Math.floor,finite=Number.isFinite;
 for(const row of rows){
  const time=row.timestampMs;
  if(!finite(time)||time<start||time>=hi)continue;
  if(time>=lo||floor((time-start)/narrow*32)!==floor((time-start)/wide*32))return false;
 }
 return true;
}
const cache=globalThis.__ptCache={
 reprice(){
  if(data)projected.delete(data);
  if(accepted)projected.delete(accepted);
  if(alternate)projected.delete(alternate);
  if(latest?.preparing)projected.delete(latest.preparing);
 },
 project:(x,convert)=>memo(projected,x,v=>({...convert(v,v.prices||{}),asOf:v.asOf+1})),
 summary(rows,range,models,source){
  if(source!=='all'||models?.length||typeof range.match==='function')return stats.summarizeRequests(rows,range,models,{source});
  const old=summaries.get(rows);
  if(old&&old.start===range.start&&(old.end===range.end||sameBuckets(rows,old,range)))return old.value;
  let value=stats.summarizeRequests(rows,range,[],{source:'all'});
  // Time changes affect bucket boundaries. Keep the newly computed summary,
  // but reuse project/variant results only for the identical ordered members.
  const selected=value.requests,prior=old?.value.requests;
  if(prior&&selected&&prior.length===selected.length&&selected.every((row,i)=>row===prior[i])){
   value={...value,requests:prior};
  }
  summaries.set(rows,{start:range.start,end:range.end,status:range.status,value});return value;
 },
 projects:rows=>memo(projects,rows,stats.summarizeProjects),
 routing:rows=>memo(routes,rows,r=>stats.annotateModelRoutingSwitches(r,{accountTimeline:[]})),
 variants:rows=>memo(variants,rows,stats.summarizeModelVariants)
};
const yieldPage=()=>globalThis.scheduler?.yield?.()||new Promise(r=>setTimeout(r,0));
let warmJob,warmDelay;
function cancelWarmup(){
 clearTimeout(warmDelay);
 if(warmJob!=null)window.cancelIdleCallback?.(warmJob);
 warmJob=warmDelay=null;
}
function warmRequests(snapshot){
 cancelWarmup();
 if(prefs.enabled===false||prefs.preload===false||!window.requestIdleCallback||page!==0||snapshot.rows.length<1500||snapshot.rows.length>50000||
    prefs.days!==1||snapshot.rangeId!==1)return;
 const stale=()=>prefs.enabled===false||prefs.preload===false||data!==snapshot||document.hidden||page!==0||loading;
 warmDelay=setTimeout(()=>{
  if(stale())return;
  warmJob=requestIdleCallback(async()=>{
   warmJob=null;
   if(stale())return;
   const records=cache.project(snapshot,view.project).requests;
   view.prepareEvents(records);
   await yieldPage();if(!stale())cache.routing(records);
  },{timeout:600});
 },205);
}
async function prepare(snapshot,which,range,request){
 if(!view||snapshot.rows.length<1500)return;
 const stale=()=>request!==latest||which!==page||range!==preset;
 const d=cache.project(snapshot,view.project);
 await yieldPage();if(stale())return;
 if(which===1){view.prepareEvents(d.requests);await yieldPage();if(!stale())cache.routing(d.requests);await yieldPage();return}
 if(which!==0||range==='custom')return;
 const dates=stats.dateRange(range,d.asOf,{localCycle:snapshot.cycle,oldestTimestamp:d.requests.at(-1)?.timestampMs});
 const summary=cache.summary(d.requests,dates,[],'all');
 await yieldPage();if(stale())return;
 cache.projects(summary.requests);
 await yieldPage();if(stale())return;
 cache.variants(summary.requests);
 await yieldPage();
}
function resetBoundary(){
 clearTimeout(periodTimer);
 if(!isPeriod()||!periodReady())return;
 periodTimer=setTimeout(()=>{
  if(!isPeriod())return;
  if(periodReady()){resetBoundary();return}
  if(prefs.enabled===false){clearData(true);draw();info.textContent='周期已结束，请手动刷新';return}
  clearData(true);load(true,true);draw();
 },Math.max(1,data.cycle.resetAt-Date.now()+20));
}
const send=(action,extra={})=>bridge?.postMessage(JSON.stringify({action,...extra}));
function tip(text){notice.textContent=text;notice.hidden=false}
const historyFailure='筛选未能保存在本机，下次打开时可能仍显示以前的选择。';
function historyNotice(failed){
 if(failed)tip(historyFailure);
 else if(notice.textContent===historyFailure)notice.hidden=true;
}
function requestClose(){
 const close=globalThis.__ptSuite?.requestClose;
 if(typeof close==='function')return close();
 send('close');
}
notice.onclick=()=>notice.hidden=true;
document.getElementById('back').onclick=requestClose;
window.addEventListener('error',()=>{info.textContent='页面载入失败';send('fault')});
window.addEventListener('keydown',e=>{if(e.key!=='Escape'||e.defaultPrevented||e.isComposing)return;
 if(!notice.hidden){notice.hidden=true;return}
 const element=shadow.activeElement;
 if(element?.matches('input,textarea')||shadow.querySelector(':popover-open')||
    Array.from(shadow.querySelectorAll('[role=menu],[role=dialog],[role=listbox]')).some(node=>node.getClientRects().length))return;
 requestClose();
});
function appearance(){
 document.documentElement.style.colorScheme=prefs.theme==='system'?theme:(prefs.theme||theme);
 host.toggleAttribute('data-compact',!!prefs.compact);
}
function save(){
 localStorage.setItem('ptPreferences',JSON.stringify(prefs));
 localStorage.setItem('ptDays',String(prefs.days));
 localStorage.setItem('ptInterval',String(prefs.interval));
}
function safePreferences(event){
 const next=JSON.parse(localStorage.getItem('ptPreferences')||'{}');
 if(typeof next.mask==='boolean'&&prefs.mask!==next.mask)next.maskExplicit=true;
 if(typeof next.composerQuotaHalo==='boolean'&&prefs.composerQuotaHalo!==next.composerQuotaHalo)next.composerQuotaHaloExplicit=true;
 if(typeof next.sidebarRunningBeam!=='boolean')next.sidebarRunningBeam=prefs.sidebarRunningBeam;
 next.sidebarRunningBeamExplicit=prefs.sidebarRunningBeamExplicit===true||next.sidebarRunningBeamExplicit===true||next.sidebarRunningBeam!==prefs.sidebarRunningBeam;
 next.sidebarPaletteExplicit=prefs.sidebarPaletteExplicit===true||next.sidebarPaletteExplicit===true;
 if(!event?.detail?.committed&&!next.sidebarPaletteExplicit&&next.suiteJson!==prefs.suiteJson){
  const color=globalThis.__ptRules.normalize(next).extra.sidebarPalette;
  if(color&&color!==globalThis.__ptRules.normalize(prefs).extra.sidebarPalette)next.sidebarPaletteExplicit=true;
 }
 const reload=['cli','includeChildren','estimate','mask','days','devices','peerT3','peerOrca','peerAcp','peerSafety'].some(k=>prefs[k]!==next[k]);
 const pausing=prefs.enabled!==false&&next.enabled===false;
 prefs=next;save();
 if(!event?.detail?.committed)send('preferences',{prefs});
 appearance();schedule();
 if(pausing||reload&&prefs.enabled===false){
  // Discard pending automatic results. Keep the host read slot until its reply
  // arrives, so an explicit refresh can still queue behind it without a race.
  latest=null;loading=false;clearData(true);
  if(pausing){page=5;drilled=false;filter=null}
  draw();return;
 }
 if(reload){
  // Do not display or reuse old labels/peer rows under new privacy preferences.
  clearData(true);load(true,true);draw();
 }else if(data)updateStatus();
}
document.addEventListener('pt-preferences',safePreferences);
function schedule(){
 clearInterval(timer);
 if(prefs.enabled===false||prefs.preload===false)cancelWarmup();
 if(prefs.enabled===false||globalThis.__ptSuite?.toolOnly?.())return;
 if([15,30,60].includes(prefs.interval))timer=setInterval(()=>{if(prefs.enabled!==false&&!document.hidden&&!loading&&[0,1,2].includes(page))load(true)},prefs.interval*1000);
}
function clearData(dropBase=false){
 cancelWarmup();
 data=empty();freshUntil=0;
 if(dropBase){accepted=null;keepAlternate(null)}
}
function query(){
 return {preset,days:prefs.days,devices:!!prefs.devices,peerT3:!!prefs.peerT3,peerOrca:!!prefs.peerOrca,peerAcp:prefs.peerAcp!==false,peerSafety:!!prefs.peerSafety,mask:prefs.mask===true,estimate:prefs.estimate!==false,
  cli:prefs.cli!==false,children:prefs.includeChildren!==false,eventPage:!drilled&&(page===1||page===2)};
}
function matches(request,q=query()){
 return request&&Object.keys(q).every(k=>q[k]===request.query[k]);
}
function keepAlternate(snapshot){
 clearTimeout(alternateTimer);
 alternate=snapshot;
 if(!snapshot)return;
 const {at,midnight}=bindings.get(snapshot);
 const until=Math.min(at+BASE_TTL,midnight,snapshot.cycle?.resetAt??Infinity);
 alternateTimer=setTimeout(()=>{if(alternate===snapshot)alternate=null},Math.max(1,until-Date.now()));
}
function usableBase(s,at){
 const binding=s&&bindings.get(s);
 return binding&&binding.at<=at&&at-binding.at<BASE_TTL&&at<binding.midnight&&s.rows.length<=MAX_BASE_ROWS&&
  Number.isSafeInteger(s.version)&&s.version>0&&(!s.cycle||s.cycle.start<=at&&at<s.cycle.resetAt);
}
function readBase(request){
 if(request.full)return null;
 const now=Date.now();
 if(alternate&&!usableBase(alternate,now))keepAlternate(null);
 if(alternate&&matches(bindings.get(alternate),request.query))return alternate;
 return usableBase(accepted,now)?accepted:null;
}
function acknowledge(msg,request){
 const at=Date.now(),midnight=new Date(at);
 midnight.setHours(24,0,0,0);
 const retained=msg.retainedVersion;
 keepAlternate(!request.full&&Number.isSafeInteger(retained)&&retained>0&&retained<msg.version?
  [accepted,alternate].find(s=>s?.version===retained&&s.eventPage!==msg.eventPage&&usableBase(s,at)&&
   s.rows.length+msg.rows.length<=MAX_BASE_ROWS)||null:null);
 bindings.set(msg,{query:request.query,at,midnight:+midnight});
 accepted=data=msg;
 freshUntil=Math.min(at+12000,+midnight);
}
function sameValue(a,b){return a===b||JSON.stringify(a)===JSON.stringify(b)}
function reuseProjection(old,msg){
 // A row acknowledgement covers request fields only. Prices, device names,
 // models and error rows arrive independently and must match before reuse.
 const prior=projected.get(old);
 if(!prior||old.current!==msg.current||old.devices!==msg.devices||old.unknownThread!==msg.unknownThread||
    !sameValue(old.errors,msg.errors)||!sameValue(old.catalog,msg.catalog)||!sameValue(old.prices,msg.prices))return false;
 msg.catalog=old.catalog;msg.prices=old.prices;msg.errors=old.errors;
 const same=old.eventPage===msg.eventPage&&old.preset===msg.preset&&old.rangeId===msg.rangeId&&
  old.days===msg.days&&old.from===msg.from&&old.asOf===msg.asOf&&sameValue(old.cycle,msg.cycle);
 // Row identity keeps event indices usable across tabs. The observation time
 // and range still belong to the NEW response, including on periodic refresh.
 projected.set(msg,same?prior:{...prior,asOf:msg.asOf+1});
 return same;
}
function dispatch(){
 if(flight||!latest)return;
 flight=latest;
 flight.base=readBase(flight);
 send('read',{...flight.query,baseVersion:flight.base?.version||0,refresh:flight.refresh,progress:true});
}
function load(refresh=false,full=false){
 if(globalThis.__ptSuite?.toolOnly?.())return;
 if(full)keepAlternate(null);
 latest={query:query(),refresh:refresh||!!latest?.refresh,full:full||!!latest?.full};
 loading=true;info.textContent='正在整理本机记录…';dispatch();
}
function showPage(reusable){
 if(!reusable)clearData();
 // A visible cached page can still have an incompatible result on its way.
 if(latest ? !matches(latest) : !reusable)load();
 draw();
}
const customCSS=':host{display:block;box-sizing:border-box;overflow:hidden} .pt-page{min-height:0!important;height:100%!important;color:var(--foreground);background:var(--background)}.pt-content{min-height:0;overflow:auto}.pt-body{min-height:0}.pt-page[data-motion=false] *{animation:none!important;transition:none!important}:host([data-compact]) .pt-card-head{padding-top:9px!important;padding-bottom:5px!important}:host([data-compact]) .pt-table td{padding-top:5px!important;padding-bottom:5px!important}:host([data-compact]) .pt-stack{gap:9px!important}:host([data-compact]) .pt-metric{padding:10px 14px!important} .pt-usage-info{white-space:normal}';
function draw(){
 if(globalThis.__ptSuite?.toolOnly?.())return;
 if(!data)return;
 globalThis.localRange=preset;
 host.toggleAttribute('data-await-cycle',page===0&&isPeriod()&&!periodReady());
 resetBoundary();
 const props={data,page,prices:data.prices||{},filter,preset};
 if(!view){
  view=globalThis.__ptReact(shadow,props,action);
  const extra=new CSSStyleSheet();extra.replaceSync(customCSS+String.raw`
   .pt-content,.pt-table-wrap{scrollbar-width:thin;scrollbar-color:var(--border) transparent}
   :host([data-await-cycle]) .pt-stack:has(>.pt-filter-bar)>:not(.pt-filter-bar){display:none!important}
   [data-testid="agy-range-summary"]{font-variant-numeric:tabular-nums;overflow-wrap:anywhere}
   @media(prefers-reduced-motion:no-preference){
    @keyframes local-content-in{from{opacity:.72;transform:translate3d(0,4px,0)}to{opacity:1;transform:none}}
    .pt-page[data-motion=true] .pt-content{animation:local-content-in 145ms cubic-bezier(.2,.8,.3,1)}
   }
   @media (max-width:980px){
    .pt-page .pt-table.pt-requests{min-width:690px!important;width:100%!important;font-size:12.5px}
    .pt-page .pt-table.pt-requests :is(th,td){padding:8px 5px!important}
    .pt-requests col:nth-child(1){width:138px!important}.pt-requests col:nth-child(3){width:63px!important}.pt-requests col:nth-child(4){width:84px!important}
    .pt-requests col:nth-child(5){width:62px!important}.pt-requests col:nth-child(6){width:72px!important}.pt-requests col:nth-child(7){width:81px!important}
    .pt-requests col:nth-child(8){width:63px!important}.pt-requests col:nth-child(9){width:68px!important}
    .pt-requests :is(td,th):first-child{white-space:normal!important}
   }
   @media (max-width:810px){
    .pt-page .pt-table.pt-requests{display:block;min-width:0!important;max-width:100%!important;width:100%!important;table-layout:auto}
    .pt-requests colgroup{display:none!important}.pt-requests thead{position:absolute!important;width:1px;height:1px;clip-path:inset(100%);overflow:hidden}
    .pt-requests tbody{display:block;width:100%;min-width:0}
    .pt-requests tbody tr{display:grid!important;height:auto!important;grid-auto-rows:max-content;row-gap:2px;grid-template-columns:repeat(6,minmax(0,1fr));min-width:0;padding:5px 6px 9px;align-items:start;background:var(--card);border-bottom:1px solid var(--border)}
    .pt-page .pt-table.pt-requests tbody td{height:auto!important;min-width:0!important;width:auto!important;max-width:none!important;display:flex!important;align-items:flex-start;flex-direction:column;white-space:normal!important;overflow-wrap:anywhere;text-align:left!important;padding:6px 6px!important;border:none!important;gap:2px}
    .pt-requests tbody td:nth-child(-n+3){grid-column:span 2}
    .pt-requests tbody td::before{content:attr(data-pt-label);font-size:11px;color:var(--muted-foreground);font-weight:450;line-height:1.4}
    .pt-requests tbody td>*{max-width:100%}.pt-requests .pt-model-cell{flex-wrap:wrap!important}
   }
   @media (max-width:620px){.pt-requests tbody td:nth-child(n+4){grid-column:span 2}.pt-body{padding-inline:12px!important}.pt-content{overscroll-behavior:contain}}
   @media (max-width:405px){.pt-requests tbody td:nth-child(n){grid-column:span 3}.pt-requests tbody td:nth-child(2){grid-column:span 6;grid-row:1}}
  `);shadow.adoptedStyleSheets=[...shadow.adoptedStyleSheets,extra];
 }else view.update(props);
 updateStatus();
}
// The table and header are built by React inside this page's own shadow root.
function labelRequests(){
 if(innerWidth>810||!shadow.querySelectorAll)return;
 for(const table of shadow.querySelectorAll('table.pt-requests')){
  const headers=Array.from(table.querySelectorAll('thead th'),th=>th.textContent.trim());
  if(!headers.length)continue;
  for(const row of table.querySelectorAll('tbody tr')){
   Array.from(row.cells).forEach((td,i)=>{if(headers[i]&&td.dataset.ptLabel!==headers[i])td.dataset.ptLabel=headers[i]});
  }
 }
}
if(typeof MutationObserver==='function'&&shadow.nodeType){
 let queued=false;
 const queue=()=>{
  if(queued||innerWidth>810||page!==1)return;
  queued=true;requestAnimationFrame(()=>{queued=false;labelRequests()});
 };
 new MutationObserver(queue).observe(shadow,{childList:true,subtree:true,characterData:true});
 window.addEventListener('resize',queue);
}
function updateStatus(){
 const rendered=++paint;
 if(loading){info.textContent='正在整理本机记录…';return}
 let suffix='';if(data.miss)suffix+='  ·  缺失 '+data.miss+' 项';
 if(data.unknownThread)suffix+='  ·  当前对话未能唯一匹配';
 if(data.unpriced)suffix+='  ·  '+data.unpriced+' 种模型未计价';
 if(data.devices)suffix+='  ·  另含 '+data.devices+' 台设备';
 if(data.peerSkipped)suffix+='  ·  跳过 '+data.peerSkipped+' 份不可读快照';
 if(prefs.diagnostics)suffix+='  ·  '+data.rows.length+' 条请求  ·  '+data.errors.length+' 条异常  ·  '+(data.estimated||0)+' 条估算  ·  '+(data.empty||0)+' 个空会话';
 if(page===1||page===2)suffix+=drilled?'  ·  沿用概览筛选':'  ·  最近 '+prefs.days+' 天';
 info.textContent='本机  ·  '+(data.sessions||0)+' 个会话  ·  '+new Date(data.asOf).toLocaleTimeString('zh-CN',{hour12:false})+suffix+'  ·  费用为 API 参考估算';
 if(prefs.enabled===false)info.textContent='自动增强已暂停  ·  可从设置恢复或手动查看数据';
 else if(!accepted&&page===5)info.textContent='打开概览或事件页即可读取本机记录';
 requestAnimationFrame(()=>requestAnimationFrame(()=>{
  if(rendered!==paint||loading)return;
  send('drawn',{page,rows:data.rows.length});
  warmRequests(data);
 }));
}
function action(kind,value){
 if(kind==='close')return requestClose();
 if(kind==='refresh'&&page===3)return window.dispatchEvent(new Event('pt-quota-refresh'));
 if(kind==='refresh')return load(true);
 if(kind==='pull'){tip('按随包价格表估算，美元 / 百万 Token。适用的长上下文费率会单独计算。外部快照可选 AGY 价格口径，未标价的模型跳过。此处为参考值，点击收起。');return Promise.resolve()}
 if(kind==='check')return Promise.resolve({error:'离线适配版不自动下载或安装更新。'});
 if(kind==='days'||kind==='interval')return;
 if(kind==='resetHistory'){
  preset='weeklyQuota';globalThis.localRange=preset;drilled=false;filter=null;notice.hidden=true;
  clearTimeout(periodTimer);clearData(true);
  if(page===0||latest)load(true,true);
  return
 }
 if(kind==='range'){
  if(value===preset)return;
  const suite=globalThis.__ptSuite,patch={preset:value};
  // Match the date picker’s initial local yesterday/today pair. Other periods
  // retain the last custom choice without storing any calculated reset time.
  if(value==='custom'&&!suite.history().start){
   const day=d=>[d.getFullYear(),String(d.getMonth()+1).padStart(2,'0'),String(d.getDate()).padStart(2,'0')].join('-');
   const today=new Date(),yesterday=new Date(today);yesterday.setDate(today.getDate()-1);
   patch.start=day(yesterday);patch.end=day(today);
  }
  const next=suite.remember(patch);
  if(next.preset!==value)return;
  preset=next.preset;globalThis.localRange=preset;drilled=false;filter=null;notice.hidden=true;
  host.toggleAttribute('data-await-cycle',isPeriod()&&!periodReady());
  clearTimeout(periodTimer);clearData();load();draw();return
 }
 if(kind==='drill'){
  drilled=true;filter={...value,seq:Date.now()};page=value.tab==='errors'?2:1;
  showPage(data.preset===preset&&!data.eventPage&&(!isPeriod()||periodReady()));return
 }
 if(kind==='page'){
  const next=Number(value);if(![0,1,2,3,4,5].includes(next))return;
  if(next===page&&!drilled)return;
  page=next;drilled=false;filter=null;notice.hidden=true;
  if(page===3||page===5&&prefs.enabled===false){draw();return}
  if(page===4&&!accepted&&!latest){load();draw();return}
  const reusable=Date.now()<freshUntil&&(
   page===0&&preset===data.preset&&!data.eventPage&&(!isPeriod()||periodReady())||
   (page===1||page===2)&&(data.eventPage&&prefs.days===data.days||prefs.days===1&&data.rangeId===1&&data.preset==='today'&&!data.onCurrent)
  );
  showPage(page>=3||reusable);return
 }
}
async function read(msg){
 if(msg.type==='suite'||msg.type==='suiteExit')return;
 if(msg.type==='init'){
  const history=globalThis.__ptRules.history(msg.history);
  const explicit=msg.prefs?.maskExplicit===true;
  const haloExplicit=msg.prefs?.composerQuotaHaloExplicit===true;
  prefs={haloWindow:'auto',haloTone:'semantic',...msg.prefs,...globalThis.__ptRules.sidebarFlags(msg.prefs),defaultPage:'weeklyQuota',mask:explicit&&msg.prefs?.mask===true,maskExplicit:explicit,
   composerQuotaHalo:!haloExplicit||msg.prefs?.composerQuotaHalo!==false,composerQuotaHaloExplicit:haloExplicit};
  theme=msg.light?'light':'dark';preset=history.preset;globalThis.localRange=preset;save();appearance();schedule();
  globalThis.__ptSuite.init({host,shadow,prefs,history,historyNotice,tip,action,theme,chatgptColors:msg.chatgptColors,data:()=>data,save:next=>{localStorage.setItem('ptPreferences',JSON.stringify(next));document.dispatchEvent(new CustomEvent('pt-preferences',{detail:{committed:true}}));},refresh:()=>load(true,true),redraw:()=>draw(),pending:()=>loading,quick:msg.quick,systemLanguage:msg.systemLanguage});
  if(msg.historyError)historyNotice(true);
  if(globalThis.__ptSuite?.toolOnly?.()){clearInterval(timer);host.hidden=true;document.querySelector('footer').hidden=true;info.textContent='';return}
  clearData(true);
  // An explicit tool request is handled above. A paused normal or Quick
  // launch opens Settings without reading usage or resetting prior filters.
  if(prefs.enabled===false)page=5;
  else load();
  draw();return
 }
 if(msg.type==='theme'){theme=msg.light?'light':'dark';appearance();globalThis.__ptSuite.theme(theme,msg.chatgptColors);return}
 if(msg.type==='progress'){if(flight&&flight===latest)info.textContent='正在读取本机记录   '+msg.progress+' / '+msg.of;return}
 if(!flight||!['data','error'].includes(msg.type))return;
 const request=flight;
 if(msg.type==='data'){
  if(Number.isSafeInteger(msg.version)&&msg.version<=lastVersion)return;
  if(msg.preset!==request.query.preset||msg.eventPage!==request.query.eventPage||msg.days!==request.query.days)return;
  if(Number.isSafeInteger(msg.version))lastVersion=msg.version;
 }
 flight=null;
 if(request!==latest){dispatch();return}
 if(!matches(request)){load(true,true);return}
 if(msg.type==='data'){
  const old=request.base;
  let same=false;
  if(msg.segment){
   const {start,offset,length}=msg.segment;
   if(!old||old.version!==msg.baseVersion||![start,offset,length].every(n=>Number.isSafeInteger(n)&&n>=0)||
      start+length>old.rows.length||offset>msg.rows.length||msg.reused){load(true,true);return}
   const rows=msg.rows.slice(0,offset),count=msg.rows.length+length;
   for(let i=0;i<length;i++){
    const prior=old.rows[start+i],number=count-offset-i;
    if(prior[9]===number)rows.push(prior);
    else{const row=prior.slice();row[9]=number;rows.push(row)}
   }
   msg.rows=rows.concat(msg.rows.slice(offset));
  }
  if(msg.reused){
   if(!old||old.version!==msg.baseVersion||!Number.isSafeInteger(msg.reused)||msg.reused>old.rows.length||msg.reused<1){load(true,true);return}
   if(!msg.rows.length&&msg.reused===old.rows.length){
    msg.rows=old.rows;
    same=reuseProjection(old,msg);
   }else msg.rows=msg.rows.concat(old.rows.slice(-msg.reused));
  }
  if(!same&&msg.rows.length>=1500){
   request.preparing=msg;
   try{await prepare(msg,page,preset,request)}catch{/* Rendering still has the synchronous path. */}
   finally{request.preparing=null}
  }
  if(request!==latest)return;
  if(!matches(request)){load(true,true);return}
  const alreadyShown=same&&data===old;
  loading=false;latest=null;acknowledge(msg,request);
  if(notice.textContent!==historyFailure)notice.hidden=true;
  if(isPeriod()&&!periodReady()){clearData(true);draw();info.textContent='等待新的周期记录';return}
  if(alreadyShown){
   if(globalThis.__ptSuite.isQuick())draw();else updateStatus();
   return
  }
  draw();
 }
 if(msg.type==='error'){loading=false;latest=null;clearData(true);draw();info.textContent=msg.reason;if(notice.hidden||notice.textContent!==historyFailure)tip(msg.reason)}
}
shadow.addEventListener('click',e=>{
 const el=e.composedPath().find(n=>n instanceof HTMLAnchorElement);
 if(!el)return;e.preventDefault();e.stopPropagation();tip('参考来源  '+el.href.replace(/^https:\/\//,'')+'  ·  外部链接已关闭。');
},true);
if(bridge)bridge.addEventListener('message',e=>read(e.data));
window.addEventListener('load',()=>send('ready'));
})();

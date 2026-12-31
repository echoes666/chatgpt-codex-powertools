// Adapter for the packaged citizenll PowerTools React view. No access to host DOM, credentials or network.
(()=>{
'use strict';
const bridge=window.chrome?.webview;
const host=document.getElementById('pt-page'),info=document.getElementById('status'),notice=document.getElementById('notice');
const shadow=host.attachShadow({mode:'open'});const base=document.createElement('div');base.style.cssText='margin:32px 28px;font-size:14px';base.textContent='Powertools · 正在连接本地数据…';shadow.append(base);
let page=0,preset='today',theme='dark',filter=null,data=null,view=null,prefs={},timer=null,loading=false,delayed=false,drilled=false;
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
const cache=globalThis.__ptCache={
 project:(x,convert)=>memo(projected,x,v=>({...convert(v,v.prices||{}),asOf:v.asOf+1})),
 summary(rows,range,models,source){
  if(source!=='all'||models?.length)return stats.summarizeRequests(rows,range,models,{source});
  const old=summaries.get(rows);
  if(old&&old.start===range.start&&old.end===range.end)return old.value;
  const value=stats.summarizeRequests(rows,range,[],{source:'all'});
  summaries.set(rows,{start:range.start,end:range.end,value});return value;
 },
 projects:rows=>memo(projects,rows,stats.summarizeProjects),
 routing:rows=>memo(routes,rows,r=>stats.annotateModelRoutingSwitches(r,{accountTimeline:[]})),
 variants:rows=>memo(variants,rows,stats.summarizeModelVariants)
};
const yieldPage=()=>globalThis.scheduler?.yield?.()||new Promise(r=>setTimeout(r,0));
let warmJob,warmDelay;
function warmRequests(snapshot){
 clearTimeout(warmDelay);
 if(warmJob)cancelIdleCallback(warmJob);
 if(!window.requestIdleCallback||page!==0||snapshot.rows.length<1500||snapshot.rows.length>50000||
    prefs.days!==1||snapshot.rangeId!==1)return;
 const stale=()=>data!==snapshot||document.hidden||page!==0||loading;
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
async function prepare(snapshot,which,range){
 if(!view||snapshot.rows.length<1500)return;
 const stale=()=>snapshot!==data||which!==page||range!==preset;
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
  data=empty();freshUntil=0;draw();load(true);
 },Math.max(1,data.cycle.resetAt-Date.now()+20));
}
const send=(action,extra={})=>bridge?.postMessage(JSON.stringify({action,...extra}));
function tip(text){notice.textContent=text;notice.hidden=false}
notice.onclick=()=>notice.hidden=true;
document.getElementById('back').onclick=()=>send('close');
window.addEventListener('error',()=>{info.textContent='页面载入失败';send('fault')});
window.addEventListener('keydown',e=>{if(e.key!=='Escape')return;
 if(!notice.hidden){notice.hidden=true;return}
 const element=shadow.activeElement;if(element?.matches('input,textarea')||shadow.querySelector('[role=menu],[role=dialog],[role=listbox]'))return;send('close');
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
function safePreferences(){
 const next=JSON.parse(localStorage.getItem('ptPreferences')||'{}');
 const reload=['cli','includeChildren','estimate','mask','days'].some(k=>prefs[k]!==next[k]);
 prefs=next;save();send('preferences',{prefs});appearance();schedule();if(reload)load(true);
}
document.addEventListener('pt-preferences',safePreferences);
function schedule(){
 clearInterval(timer);
 if([15,30,60].includes(prefs.interval))timer=setInterval(()=>{if(!document.hidden&&!loading&&[0,1,2].includes(page))load(true)},prefs.interval*1000);
}
function load(refresh=false,full=false){
 if(loading){delayed=true;return}
 loading=true; info.textContent='正在整理本机记录…';
 send('read',{preset,baseVersion:full?0:data?.version||0,days:prefs.days,mask:prefs.mask!==false,estimate:prefs.estimate!==false,cli:prefs.cli!==false,children:prefs.includeChildren!==false,refresh,eventPage:!drilled&&(page===1||page===2),progress:true})
}
const customCSS=':host{display:block;box-sizing:border-box;overflow:hidden} .pt-page{min-height:0!important;height:100%!important;color:var(--foreground);background:var(--background)}.pt-content{min-height:0;overflow:auto}.pt-body{min-height:0}.pt-page[data-motion=false] *{animation:none!important;transition:none!important}:host([data-compact]) .pt-card-head{padding-top:9px!important;padding-bottom:5px!important}:host([data-compact]) .pt-table td{padding-top:5px!important;padding-bottom:5px!important}:host([data-compact]) .pt-stack{gap:9px!important}:host([data-compact]) .pt-metric{padding:10px 14px!important} .pt-usage-info{white-space:normal}';
function draw(){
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
    .pt-page .pt-table.pt-requests{min-width:746px!important;width:100%!important;font-size:12.5px}
    .pt-page .pt-table.pt-requests :is(th,td){padding:8px 5px!important}
    .pt-requests col:nth-child(1){width:138px!important}.pt-requests col:nth-child(3){width:63px!important}.pt-requests col:nth-child(4){width:84px!important}
    .pt-requests col:nth-child(5){width:62px!important}.pt-requests col:nth-child(6){width:72px!important}.pt-requests col:nth-child(7){width:81px!important}
    .pt-requests col:nth-child(8){width:63px!important}.pt-requests col:nth-child(9){width:68px!important}
    .pt-requests :is(td,th):first-child{white-space:normal!important}
   }
   @media (max-width:690px){.pt-body{padding-inline:12px!important}.pt-content{overscroll-behavior:contain}}
  `);shadow.adoptedStyleSheets=[extra];
 }else view.update(props);
 updateStatus();
}
function updateStatus(){
 let suffix='';if(data.miss)suffix+='  ·  缺失 '+data.miss+' 项';
 if(data.unknownThread)suffix+='  ·  当前对话未能唯一匹配';
 if(data.unpriced)suffix+='  ·  '+data.unpriced+' 种模型未计价';
 if(page===1||page===2)suffix+=drilled?'  ·  沿用概览筛选':'  ·  最近 '+prefs.days+' 天';
 info.textContent='本机  ·  '+(data.sessions||0)+' 个会话  ·  '+new Date(data.asOf).toLocaleTimeString('zh-CN',{hour12:false})+suffix+'  ·  费用为 API 参考估算';
 requestAnimationFrame(()=>requestAnimationFrame(()=>{
  send('drawn',{page,rows:data.rows.length});
  warmRequests(data);
 }));
}
function action(kind,value){
 if(kind==='close')return send('close');
 if(kind==='refresh')return load(true);
 if(kind==='pull'){tip('按 OpenAI 公开标准 API 价格估算，美元 / 百万 Token。超过 272,000 个输入 Token 时应用适用的长上下文费率。未标价的模型跳过，不代表实际订阅或账单。点击收起。');return Promise.resolve()}
 if(kind==='check')return Promise.resolve({error:'离线适配版不自动下载或安装更新。'});
 if(kind==='days'||kind==='interval')return;
 if(kind==='range'){
  if(value===preset)return;
  preset=String(value);globalThis.localRange=preset;drilled=false;filter=null;notice.hidden=true;
  host.toggleAttribute('data-await-cycle',isPeriod()&&!periodReady());
  clearTimeout(periodTimer);load();return
 }
 if(kind==='drill'){drilled=true;filter={...value,seq:Date.now()};page=value.tab==='errors'?2:1;draw();return}
 if(kind==='page'){
  const next=Number(value);if(![0,1,2,4,5].includes(next))return;
  if(next===page&&!drilled)return;
  page=next;drilled=false;filter=null;notice.hidden=true;
  const reusable=Date.now()<freshUntil&&(
   page===0&&preset===data.preset&&!data.eventPage&&(!isPeriod()||periodReady())||
   page===0&&preset==='today'&&data.rangeId===1||
   (page===1||page===2)&&(data.eventPage&&prefs.days===data.days||prefs.days===1&&data.rangeId===1)
  );
  if(page<3&&!reusable){data=empty();freshUntil=0}
  draw();if(page<3&&!reusable)load();return
 }
}
async function read(msg){
 if(msg.type==='init'){
  prefs=msg.prefs;theme=msg.light?'light':'dark';preset=prefs.defaultPage||'today';globalThis.localRange=preset;save();appearance();schedule();
  data=empty();draw();load();return
 }
 if(msg.type==='theme'){theme=msg.light?'light':'dark';appearance();return}
 if(msg.type==='progress'){info.textContent='正在读取本机记录   '+msg.progress+' / '+msg.of;return}
 loading=false;
 if(delayed){delayed=false;load();return}
 if(msg.type==='data'){
  const old=data;
  let same=false;
  if(msg.segment){
   const {start,offset,length}=msg.segment;
   if(old?.version!==msg.baseVersion||![start,offset,length].every(n=>Number.isSafeInteger(n)&&n>=0)||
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
   if(old?.version!==msg.baseVersion||msg.reused>old.rows.length||msg.reused<1){load(true,true);return}
   same=!msg.rows.length&&msg.reused===old.rows.length&&old.preset===msg.preset&&old.current===msg.current&&old.rangeId===msg.rangeId&&old.eventPage===msg.eventPage&&old.from===msg.from&&old.days===msg.days&&JSON.stringify(old.errors)===JSON.stringify(msg.errors);
   msg.rows=same?old.rows:msg.rows.concat(old.rows.slice(-msg.reused));
  }
  data=msg;freshUntil=Date.now()+12000;notice.hidden=true;
  if(isPeriod()&&!periodReady()){data=empty();draw();info.textContent='等待新的周期记录';return}
  if(same){
   const saved=projected.get(old);
   if(saved)projected.set(msg,saved);
   updateStatus();return
  }
  const displayedPage=page,selectedRange=preset;
  try{await prepare(msg,displayedPage,selectedRange)}catch{/* Rendering still has the synchronous path. */}
  if(data!==msg||page!==displayedPage||preset!==selectedRange)return;
  draw();
 }
 if(msg.type==='error'){data=empty();freshUntil=0;draw();info.textContent=msg.reason;tip(msg.reason)}
}
shadow.addEventListener('click',e=>{
 const el=e.composedPath().find(n=>n instanceof HTMLAnchorElement);
 if(!el)return;e.preventDefault();e.stopPropagation();tip('参考来源  '+el.href.replace(/^https:\/\//,'')+'  ·  外部链接已关闭。');
},true);
if(bridge)bridge.addEventListener('message',e=>read(e.data));
window.addEventListener('load',()=>send('ready'));
})();

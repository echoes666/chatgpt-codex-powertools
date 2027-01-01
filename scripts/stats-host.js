const bridge=window.chrome?.webview, send=message=>bridge?.postMessage(JSON.stringify(message));
const host=document.querySelector('#stats'),shadow=host.attachShadow({mode:'open'});
const main=document.createElement('div');main.setAttribute('data-testid','agy-stats-popup');main.className='pt-popover-card agy-metrics-menu';
main.setAttribute('role','dialog');main.setAttribute('aria-label','会话统计');
const upstream=document.createElement('style');upstream.textContent=tokensCss+tooltipCss;
const rules=document.getElementById('utility').content.textContent;const utility=document.createElement('style');utility.textContent=rules;
const style=document.createElement('link');style.rel='stylesheet';style.href='stats.css';
const appearance=document.createElement('style');
shadow.append(upstream,style,utility,appearance,main);
const abort=new AbortController();tips(shadow,abort.signal);
const root=createRoot(main);
let height=0,activeKey='',seq=0,scale=0,lastData=null;
const packs=new Map();
function applyOptions(prefs,systemLanguage){
 let extra={};try{extra=JSON.parse(prefs.suiteJson||'{}')||{}}catch{}
 const lang=extra.followLanguage?globalThis.__ptSystemLang(systemLanguage||navigator.language):Object.hasOwn(globalThis.__agyLanguages||{},extra.language)?extra.language:'zh-CN';
 options={...prefs,language:lang,currency:extra.currency,rates:extra.rates,builtinTheme:extra.builtinTheme,font:extra.font,weight:extra.weight};
 const redraw=()=>{
  if(lang!==options.language)return;
  globalThis.__agyLocalePack=globalThis.__ptDictionaries?.[lang];
  document.documentElement.lang=lang;
  if(lastData)root.render(h(Session,{data:lastData,key:seq}));
 };
 if(['zh-CN','zh-TW','en'].includes(lang)){redraw();return}
 if(!packs.has(lang))packs.set(lang,new Promise(resolve=>{
  const tag=document.createElement('script');tag.src='languages/'+lang+'.js';tag.onload=resolve;tag.onerror=resolve;document.head.append(tag);
 }));
 packs.get(lang).then(redraw);
}
function measure(){
 const r=main.getBoundingClientRect();
 const next=Math.ceil(r.height);
 if(next>64&&(next!==height||scale!==devicePixelRatio)){height=next;scale=devicePixelRatio;send({action:'height',height:next,scale})}
}
const observe=new ResizeObserver(measure);observe.observe(main);
window.addEventListener('resize',measure);
function Indicators({data}){
 const context=options.contextRing&&data.context,quota=options.composerQuota&&data.quota;
 const choices=[];
 if(context){
  const pct=Math.min(100,Math.round(context.used/context.window*1000)/10);
  choices.push(h('div',{key:'context','data-testid':'pt-popup-context',className:'pt-indicator'},
   h(Ring,{percent:pct}),h('span',null,uiText('上下文','Context')),h('b',{title:context.used.toLocaleString()+' / '+context.window.toLocaleString()},pct+'%')));
 }
 if(quota){
  const short=quota.short?.reset>Date.now()?quota.short:null,week=quota.week?.reset>Date.now()?quota.week:null;
  const both=options.quotaWindow==='both'&&short&&week;
  const selected=week&&(!short||options.quotaWindow==='week'||options.quotaWindow==='auto'&&week.remaining<short.remaining)?week:short;
  const color=x=>options.mono?'currentColor':x<20?'#ef5350':x<50?'#da9222':'#17ac87';
  const fmt=x=>new Date(x.reset).toLocaleString(options.language,{month:'short',day:'numeric',hour:'2-digit',minute:'2-digit'});
  if(selected)choices.push(h('div',{key:'quota','data-testid':'pt-popup-quota',className:'pt-indicator',title:(both?[short,week]:[selected]).map(fmt).join(' / ')},
   both?h(DualQuotaRing,{outerPercent:short.remaining,innerPercent:week.remaining,outerColor:color(short.remaining),innerColor:color(week.remaining),muted:options.mono}):
    h('span',{style:{display:'flex',color:color(selected.remaining)}},h(QuotaRing,{percent:selected.remaining})),
   h('span',null,both?uiText('5 小时 / 每周','5h / Weekly'):selected===week?uiText('每周剩余','Weekly left'):uiText('5 小时剩余','5h left')),
   h('b',null,both?short.remaining+'% / '+week.remaining+'%':selected.remaining+'%')));
 }
 return choices.length?h('div',{className:'pt-indicators'},...choices):null;
}
function Session({data}){
 R.useLayoutEffect(()=>{
  measure();
  send({action:'statsPainted',page:0,rows:data.requests.length});
 },[data]);
 return h(R.Fragment,null,h(SessionStatsDetails,{data}),h(Indicators,{data}));
}
function display(msg){
 if(msg.type==='prefs'){applyOptions(msg.prefs||{},msg.systemLanguage);applyTheme(msg);return}
 if(msg.type==='theme'){applyTheme(msg);return}
 if(msg.type==='reset'){lastData=null;host.scrollTop=0;seq++;height=0;root.render(null);return;}
 if(msg.type!=='sample')return;
 const v=msg.data;
 if(!v)return;
 subagentList.length=0;subagentStats.clear();
 for(let i=0;i<(v.agents||[]).length;i++){const id='local-'+i;subagentList.push({id});subagentStats.set(id,v.agents[i]);}
 const data={...v,conversationId:'local'};
 lastData=data;
 if(msg.openId!==activeKey){activeKey=msg.openId;seq++;host.scrollTop=0;}
 root.render(h(Session,{data,key:seq}));
}
function applyTheme(msg){
 host.toggleAttribute('data-motion',options.motion!==false);
 document.documentElement.style.colorScheme=options.theme==='light'?'light':options.theme==='dark'?'dark':msg.light?'light':'dark';
 const family=/^[\p{L}\p{M}0-9 ._-]{1,90}$/u.test(options.font||'')?JSON.stringify(options.font):'';
 const weight=[300,400,450,500,550,600,650,700].includes(options.weight)?options.weight:null;
 appearance.textContent=globalThis.__ptAppearance.themeStyle(options.builtinTheme,document.documentElement.style.colorScheme==='dark','.pt-popover-card')+
  '.pt-popover-card{'+(family?'font-family:'+family+',system-ui!important;--font-sans:'+family+',system-ui!important;':'')+(weight&&weight!==400?'font-weight:'+weight+'!important;':'')+'}';
 host.toggleAttribute('data-native',!!options.systemFont);host.toggleAttribute('data-compact',!!options.compact);
}
bridge?.addEventListener('message',e=>display(e.data));
document.addEventListener('keydown',e=>{if(e.key==='Escape')send({action:'close'})});
window.addEventListener('error',()=>send({action:'fault'}));
window.addEventListener('load',()=>send({action:'ready'}));

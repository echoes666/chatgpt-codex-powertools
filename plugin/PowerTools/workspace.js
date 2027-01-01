// The upstream panels run inside the plugin's own shadow root. No native ChatGPT DOM access.
(()=>{
'use strict';
const rt=globalThis.__ptRuntime,R=rt.React,h=R.createElement,F=R.Fragment;
const bridge=window.chrome?.webview;
globalThis.React=R;globalThis.__agyDashboard=rt.stats;
let api,panels,settings={},extra={},rev=0,seed=0,dark=true,style,toolRoot,screen='',lastScreen='',payload={},snapshot=null;
const watchers=new Set(),requests=new Map(),loaded=new Map();
const allFonts=['system-ui','Segoe UI','Microsoft YaHei UI','Consolas'];
const extras={language:'zh-CN',followLanguage:false,currency:'USD',weight:400,codeWeight:400,font:'',codeFont:'',skin:'system',bubble:false,bubbleColor:'#367ce0',bubbleStrength:20,bubblePreset:'accent',builtinTheme:'default',customThemeId:'',phaseTranslation:false,bilingual:true,phaseLanguage:'zh-CN',glossary:'',customCss:'',cssEnabled:false,
 progress:true,progressOrb:true,timing:true,turnMeta:true,keepTurnOutline:true,archiveConfirm:true,sidebarEffect:'sweep',sidebarPalette:'chatgpt',sidebarSpeed:100,projectLimit:6,monitorAll:false,
 autoCollapse:true,stageUpdates:true,efficientIO:false,searchCommands:false,previewOffice:true,previewHtml:true,enableDrop:true,pinNewProject:false,resumeDrop:false,pasteThreshold:3000,longPaste:false,modelAssignments:{},personalRules:'',syncNote:'',includeDraftContext:false,predict:false,promptAssist:false,enhanceKey:'Alt+Shift+E',targetLang:'zh-CN',
 pricingMode:'standard',rates:{},rateAt:0,quotaTab:true,overviewQuota:false,contextTarget:'default',updateChannel:'stable',phaseDetails:true,
};
const defaults={...globalThis.__ptBasePrefs,icons:false,speed:true,mono:false,mask:false,maskExplicit:false,defaultPage:'weeklyQuota',peerT3:false,peerOrca:false,peerAcp:true,peerSafety:false,preload:true,animationFps:0,titleSince:0,titleScope:'',titleLang:'zh-CN',titlebarQuickPanel:false,pinOverview:false,composerGitBar:false,taskbarBadge:false,...globalThis.__ptRules.sidebarFlags(),sidebarRunningGroup:false,sidebarTitleContext:false,contextRing:false,composerQuota:false,composerQuotaHalo:true,composerQuotaHaloExplicit:false,haloWindow:'auto',haloTone:'semantic',quotaWindow:'auto',devices:false,keepOverview:false};
const parse=v=>{try{return JSON.parse(v||'{}')}catch{return {}}};
const language=()=>extra.followLanguage?globalThis.__ptSystemLang(api?.systemLanguage||navigator.language):(extra.language||'zh-CN');
const t=(v,alt)=>globalThis.__ptTranslate(v,language(),typeof alt==='string'?alt:null);
const text=(zh,en)=>globalThis.__agyI18n?.uiText?.(zh,en,language())||zh;
let lastView=globalThis.__ptRules.history(),historyEpoch=0;
let pendingHistory=null,historyFailed=false,closing=false,closeSent=false;
function requestClose(){
 if(closing||closeSent)return;
 closing=true;
 const finish=op=>{
  if(closeSent)return;
  closeSent=true;
  send(op?{action:'close',op}:{action:'close'});
 };
 // Every remember post carries the *complete* selection. Await only the
 // last one already posted; never wait for analytics, tools or future edits.
 if(!pendingHistory){finish(historyFailed?'historyFailed':'');return}
 const timeout=setTimeout(()=>finish('historyPending'),350);
 pendingHistory.then(ok=>{clearTimeout(timeout);finish(ok?'':'historyFailed')});
}
function options(){
 const result={...settings,...extra,language:language(),composerWorkingBeam:settings.showActivity,overviewRange:lastView.preset,animationFps:settings.animationFps,quotaTab:true};
 // Mask obsolete choices only for display. Keep the saved preferences intact
 // when an unrelated setting changes or the account later supports both.
 const period=applicablePeriod();
 if(period!=='dual')for(const key of ['haloWindow','quotaWindow']){
  if(result[key]==='both'||result[key]==='short'||period==='short'&&result[key]==='week')
   result[key]=period==='week'||period==='short'?period:'auto';
 }
 return result;
}
function history(){return {...lastView,models:[...lastView.models]}}
function remember(patch){
 if(closing)return history();
 const next=globalThis.__ptRules.history(patch,lastView);
 if(!historyFailed&&JSON.stringify(next)===JSON.stringify(lastView))return history();
 lastView=next;
 // Persist on an intentional filter change, never on empty data, a tab change or close.
 if(api&&bridge){
  const write=invoke('remember',next).then(result=>result===true,()=>false);
  pendingHistory=write;historyFailed=false;
  write.then(ok=>{
   if(write!==pendingHistory)return;
   pendingHistory=null;historyFailed=!ok;
   api.historyNotice?.(!ok);
  });
 }
 return history();
}
function resetOverviewHistory(){
 remember(globalThis.__ptRules.history());historyEpoch++;
 api.action('resetHistory');api.redraw();signal();
}
const errorText={THEME_CHANGED:'主题文件已更改，请重新载入后再保存。',THEME_MISSING:'未找到该主题。',INVALID_STYLE:'样式不支持网络、脚本或远程资源。',SAVE_FAILED:'设置写入失败，已保留原来的选项。',INVALID_MODE:'不支持的同步操作。',AMBIGUOUS_BACKUP:'无法确认最新的远端备份，未覆盖本机设置。',SFTP_CLEANUP_FAILED:'传输未完成，远端可能仍有临时文件。',INVALID_CURSOR:'会话列表发生变化，请重新检索。',CANCEL_UNCONFIRMED:'已请求停止，尚未确认任务是否已中断。',INTERRUPTED:'任务已中断。',NO_GIT:'本机未找到 Git。',NO_INDEX:'本机没有可用的会话索引',NO_THREAD:'无法唯一匹配当前对话。请在会话列表中选择。',NO_LOG:'这条会话没有本机记录',MULTI_SCOPE:'检测到多个独立档案，已停止读取',INVALID_FILE:'文件不适合此操作，或超过大小限制',INVALID_PROFILE:'配置文件无效',ISOLATED:'隔离测试已禁用外部操作',QUERY:'请输入关键词',TOO_LONG:'数据过多，请缩小范围',NO_PROJECT:'当前会话未关联项目',NO_REPOSITORY:'当前项目没有本地 Git 仓库',DIRTY:'请先处理工作区中未提交的变更',NO_SHARE:'请先选择受信任的共享目录',NO_RATE:'汇率不可用，已保留先前数据',INCOMPLETE_TURN:'只能从已完成的轮次创建分支',NO_CLI:'未找到随客户端安装的 Codex 命令行',NATIVE_FAILED:'客户端没有接受这项操作',TIMEOUT:'操作超时，请先检查是否已生效',ACTION_FAILED:'操作未完成，原始状态未自动重试',UNSUPPORTED:'当前客户端没有此接口',CANCELLED:'已取消',UNKNOWN_ACTION:'当前版本未接入此操作'};
const send=m=>bridge?.postMessage(JSON.stringify(m));
const signal=()=>{rev++;for(const f of watchers)f()};
const subscribe=f=>{watchers.add(f);return()=>watchers.delete(f)};
function invoke(op,params={},files=null){
 return new Promise((resolve,reject)=>{
  const ticket='r-'+(++seed);
  if(op==='peek'||op==='drop')params={...params,previewOffice:!!extra.previewOffice,previewHtml:!!extra.previewHtml};
  const msg=op==='writePrefs'?{action:'preferences',ticket,prefs:params}:op==='remember'?{action:'remember',ticket,body:JSON.stringify(params)}:{action:'suite',ticket,op,body:op==='copy'?String(params):JSON.stringify(params)};
  const timer=setTimeout(()=>{requests.delete(ticket);reject(Error(errorText.TIMEOUT))},180000);
  requests.set(ticket,{resolve,reject,timer,native:op==='remember'||op==='writePrefs'});
  if(files)bridge.postMessageWithAdditionalObjects(JSON.stringify(msg),files);else send(msg);
 });
}
bridge?.addEventListener('message',({data:m})=>{
 if(m?.type==='suiteExit'){for(const [ticket,q] of requests){if(q.native)continue;clearTimeout(q.timer);requests.delete(ticket);q.reject(Error(errorText.ACTION_FAILED))}return}
 if(m?.type!=='suite')return;
 const q=requests.get(m.ticket);if(!q)return;
 clearTimeout(q.timer);requests.delete(m.ticket);
 if(m.ok)q.resolve(m.result);else q.reject(Error(errorText[m.error]||errorText.ACTION_FAILED));
});
const glyphs={
 translate:'M3 5h12M9 3v2M6 9c2 3 4 5 7 6M12 5C11 11 7 15 3 17M13 21l4-11 4 11M14.5 17h5',
 apps:'M4 4h6v6H4z M14 4h6v6h-6z M4 14h6v6H4z M14 14h6v6h-6z',
 pin:'M8 3h8M9 3v6l-4 5v1h14v-1l-4-5V3M12 15v6',
 agent:'M12 3v3M11 3h2M4 8a2 2 0 012-2h12a2 2 0 012 2v9a2 2 0 01-2 2H6a2 2 0 01-2-2zM2 11v3m20-3v3M8.5 11v1m7-1v1M9 15.5h6',
 dashboard:'M3 4h18v16H3z M14 4v16 M3 10h11 M6 7h4 M6 14h5 M6 17h3',
 folder:'M3 6h6l2 2h10v11H3z M3 11h18',
 description:'M5 3h9l5 5v13H5z M14 3v6h5 M8 13h8 M8 17h6',
 devices:'M4 5h16v7 M12 16H4V5 M2 19h11 M15 11h6v10h-6z M18 18v.6',
 monitoring:'M3 17l6-6 4 3 8-9 M16 5h5v5 M3 21h18',
 palette:'M12 3a9 9 0 100 18c4 0-2-6 3-6h2c6 0 4-12-5-12z M7 11v.5 M10 7v.5 M15 7v.5 M18 11v.5',
 pie_chart:'M10 3a9 9 0 109.7 12H10z M14 3a8 8 0 017 8h-7z',
 payments:'M3 5h18v14H3z M3 10h18 M7 15h4',
 hub:'M10 5h4v4h-4z M10 16h4v4h-4z M3 11h4v4H3z M17 11h4v4h-4z M7 12l3-4 M14 8l3 4 M7 14l3 4 M14 18l3-4',
 check_circle:'M3 12a9 9 0 1018 0a9 9 0 00-18 0 M8 12l3 3 5-6',
 arrow_back:'M20 12H4 M11 5l-7 7 7 7'
};
const ico=(name,size=16)=>h('svg',{width:size,height:size,viewBox:glyphs[name]?'0 0 24 24':'0 -960 960 960',fill:glyphs[name]?'none':'currentColor','aria-hidden':true},h('path',{d:glyphs[name]||rt.icons[name]||rt.icons.tune,...(glyphs[name]?{stroke:'currentColor',strokeWidth:1.75,strokeLinejoin:'round',strokeLinecap:'round'}:{})}));
function cmd(name,click,icon='',props={}){
 return h('button',{type:'button',className:'pt-command',onClick:click,...props},icon&&ico(icon),name?t(name):null);
}
function iconButton(icon,label,click,id){
 return cmd('',click,icon,{title:t(label),'aria-label':t(label),'data-testid':id,className:'pt-command pt-plain-icon'});
}
function format(value){return Number.isFinite(value)?value.toLocaleString(): '—'}
const clock=x=>x?new Date(x).toLocaleString(language(),{month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hour12:false}):'—';
const duration=ms=>ms>0?(ms>=60000?Math.floor(ms/60000)+'分':'')+(ms%60000/1000).toFixed(ms>=60000?0:1)+'秒':'—';
function note(message){if(message&&message!==errorText.CANCELLED)api.tip(message)}
async function act(fn){
 try{await fn()}catch(e){note(e.message||errorText.ACTION_FAILED)}
}
function script(name){
 if(!loaded.has(name))loaded.set(name,new Promise((ok,fail)=>{
  const n=document.createElement('script');n.src=name;n.onload=ok;n.onerror=()=>fail(Error('无法读取本地资源'));document.head.append(n);
 }));
 return loaded.get(name);
}
async function locale(){
 const lang=language();
 if(!['zh-CN','zh-TW','en'].includes(lang)){
  if(!Object.hasOwn(globalThis.__agyLanguages,lang))return;
  await script('languages/'+lang+'.js');
 }
 if(lang!==language())return;
 globalThis.__agyLocalePack=globalThis.__ptDictionaries[lang];document.documentElement.lang=lang;
 document.getElementById('back').textContent=t('返回对话');
 signal();
}
const sheet=css=>{const s=new CSSStyleSheet();s.replaceSync(css);return s};
const safeFont=v=>typeof v==='string'&&/^[\p{L}\p{M}0-9 ._-]{1,90}$/u.test(v)?JSON.stringify(v):'';
function safeRules(source){
 if(typeof source!=='string'||!source.trim())return '';
 if(source.length>42000||/url\s*\(|@|expression\s*\(|javascript:|\\|:host|::slotted|behavior\s*:|image-set\s*\(/i.test(source))throw Error('自定义样式限本地外观规则，不支持导入、网址或脚本');
 const allowed=/^(?:(?:background-)?color|background|font(?:-size|-weight|-family|-style)?|line-height|letter-spacing|border(?:-(?:top|bottom)-(?:left|right)-radius|(?:-(?:top|bottom|left|right))?-(?:width|style|color)|-radius)?|box-shadow|padding(?:-(?:inline|block|left|right|top|bottom))?|margin(?:-(?:inline|block|left|right|top|bottom))?|gap|text-align|text-decoration|white-space)$/;
 const rules=[];
 for(const r of sheet(source).cssRules){
  if(!r.selectorText||!r.style)continue;
  const selectors=r.selectorText.split(',').map(k=>k.trim()).filter(k=>/^[\p{L}0-9.#_\u0020>:+*~-]+$/u.test(k)).map(k=>[':root','body','.pt-page'].includes(k)?'.pt-page,.pt-popover-card':'.pt-content '+k);
  if(!selectors.length)continue;
  const body=Array.from(r.style).filter(k=>allowed.test(k)||/^--(?:primary|background|foreground|muted-foreground|card|border|accent|secondary|card-foreground|ring)$/.test(k)).map(k=>k+':'+r.style.getPropertyValue(k)+'!important').join(';');
  if(body)rules.push(selectors.join(',')+'{'+body+'}');
 }
 if(!rules.length)throw Error('没有可用的外观规则');
 return rules.join('\n');
}
// The master switch pauses automatic effects without replacing stored preferences.
const motionOn=()=>settings.enabled!==false&&!!settings.motion;
// AGY's particle renderer owns an independent frame loop. Keep its switch
// intact in Settings and only mask the running component while paused.
function panelOptions(){
 const prefs=options();
 return prefs.enabled===false?{...prefs,motion:false,progressOrb:false}:prefs;
}
// Native color stops are transient. A manually selected opposite theme needs
// its own neutral fallback instead of colors sampled for the host background.
let hostStops=null;
function setHostTheme(name,colors){
 dark=name==='dark';hostStops=null;
 if(!Array.isArray(colors)||colors.length!==5)return;
 const stops=[];
 for(const row of colors){
  if(!Array.isArray(row)||row.length!==4)return;
  for(const v of row)if(!Number.isFinite(v)||v<0||v>1)return;
  stops.push(Object.freeze([...row]));
 }
 hostStops=Object.freeze(stops);
}
function sidebarColors(){
 if((settings.theme==='light'&&dark)||(settings.theme==='dark'&&!dark))return null;
 return hostStops;
}
function applyStyle(){
 if(!api||!style)return;
 globalThis.__ptMotion?.sync(motionOn(),settings.animationFps||0);
 const font=safeFont(extra.font),code=safeFont(extra.codeFont);
 const weights=v=>[300,400,450,500,550,600,650,700].includes(v)?v:400;
 const swatches={forest:['#0d9488','#4ade80'],ocean:['#0969da','#62b8ff'],iris:['#7950c8','#c4a2ff'],graphite:['#353b45','#c1c9d5']};
 const color=swatches[extra.skin];
 const palette=globalThis.__ptAppearance;
 const tint=palette.userBubblePresets[extra.bubblePreset]||(/^#[0-9a-f]{6}$/i.test(extra.bubbleColor)?extra.bubbleColor:'#2F75C3');
 const strength=Math.min(100,Math.max(2,Number(extra.bubbleStrength)||20));
 const bubbleFg=palette.bubbleFgFor(tint,strength)||'var(--foreground)';
 const shaded=settings.theme==='dark'||settings.theme==='system'&&dark;
 let custom='';if(extra.cssEnabled)try{custom=safeRules(extra.customCss)}catch{}
 style.replaceSync(palette.themeStyle(extra.builtinTheme,shaded,'.pt-page,.pt-popover-card,.pt-qp')+'.pt-page,.pt-workspace{'+(font?'font-family:'+font+',system-ui!important;--font-sans:'+font+',system-ui!important;':'')+
  (color?'--primary:light-dark('+color.join(',')+')!important;--pt-chart:light-dark('+color.join(',')+')!important;':'')+
  'font-weight:'+weights(extra.weight)+';--pt-bubble:'+tint+';--pt-bubble-fg:'+bubbleFg+';--pt-edge:'+Math.min(100,strength+16)+'%;--pt-mix:'+strength+'%}'+
  '.pt-drawer :is(pre,code,textarea){font-family:'+(code||'ui-monospace')+',monospace;font-weight:'+weights(extra.codeWeight)+'}'+custom);
 document.documentElement.classList.toggle('dark',settings.theme==='dark'||settings.theme==='system'&&dark);
}
function hydrate(prefs){
 const clean=globalThis.__ptRules.normalize(prefs);
 settings={...defaults,...clean.settings,...globalThis.__ptRules.sidebarFlags(clean.settings)};extra={...extras,...clean.extra};
 if(!settings.maskExplicit)settings.mask=false;
 if(!settings.composerQuotaHaloExplicit)settings.composerQuotaHalo=true;
 if(clean.extra.bubbleColor&&!('bubblePreset' in clean.extra))extra.bubblePreset='custom';
 if(!settings.sidebarPaletteExplicit&&['gemini','sync'].includes(extra.sidebarPalette))extra.sidebarPalette=extras.sidebarPalette;
 settings.suiteJson=JSON.stringify(extra);
}
let saves=Promise.resolve();
function change(obj){
 const commit=async()=>{
  const patch=globalThis.__ptRules.normalize(obj,obj);
  const nextExtra={...extra,...patch.extra};
  const next={...settings,...patch.settings,suiteJson:JSON.stringify(nextExtra)};
  if(Object.hasOwn(patch.settings,'mask')&&patch.settings.mask!==settings.mask)next.maskExplicit=true;
  if(Object.hasOwn(patch.settings,'composerQuotaHalo')&&patch.settings.composerQuotaHalo!==settings.composerQuotaHalo)next.composerQuotaHaloExplicit=true;
  if(Object.hasOwn(patch.settings,'sidebarRunningBeam'))next.sidebarRunningBeamExplicit=true;
  if(Object.hasOwn(patch.extra,'sidebarPalette'))next.sidebarPaletteExplicit=true;
  const size=JSON.stringify(next);
  if(next.suiteJson.length>65536||new TextEncoder().encode(size).length>=262144)throw Error('设置内容超过限制，已保留原设置');
  await invoke('writePrefs',next);
  const prevLang=language();
  settings=next;extra=nextExtra;
  if('pricingMode' in obj)globalThis.__ptCache.reprice();
  api.save({...settings});applyStyle();signal();
  if(language()!==prevLang)act(async()=>{await locale();api.redraw()});
  if('enabled' in obj||'motion' in obj||'currency' in obj||'rates' in obj||'tokenUnit' in obj||'defaultPage' in obj||'pricingMode' in obj)api.redraw();
  return true;
 };
 saves=saves.then(commit).catch(e=>{note(e.message||errorText.SAVE_FAILED);return false});
 return saves;
}
// Only a mounted quota-related setting may start the quick read. All visible
// controls share it, including search results. Drop late replies on unmount.
let quotaProbe=null;
function applicablePeriod(){
 const limits=settings.enabled!==false&&quotaProbe?.limits;
 if(!limits)return 'unknown';
 const now=Date.now(),week=limits.week>now,short=limits.short>now;
 return week&&short?'dual':week?'week':short?'short':'none';
}
function QuotaSettingsProbe(){
 R.useEffect(()=>{
  if(!bridge||settings.enabled===false)return;
  const probe=quotaProbe??={count:0,limits:null,timer:null};
  if(!probe.count++){
   const publish=()=>{
    if(probe!==quotaProbe)return;
    const now=Date.now(),ends=Object.values(probe.limits).filter(end=>end>now);
    if(ends.length)probe.timer=setTimeout(publish,Math.min(...ends)-now+1);
    signal();
   };
   invoke('quotaOverview').catch(()=>null).then(value=>{
    if(probe!==quotaProbe)return;
    probe.limits=globalThis.__ptRules.quotaWindows(value);publish();
   });
  }
  return ()=>{
   if(--probe.count===0&&probe===quotaProbe){clearTimeout(probe.timer);quotaProbe=null}
  };
 },[settings.enabled]);
 return null;
}
function row(label,desc,control,key){
 const probe=key==='composerQuotaHalo'||key==='composerQuota'||key==='activityColor'&&settings.activityColor==='quota';
 const period=probe?applicablePeriod():null;
 return h('div',{key,className:'pt-opt-row','data-testid':'agy-setting-row-'+key,'data-quota-windows':period==='week'||period==='short'?'single':period},
  h('div',{className:'pt-opt-label'},h('div',null,t(label)),desc&&h('p',{className:'pt-muted'},t(desc))),control,probe&&h(QuotaSettingsProbe));
}
function sections({Select}){
 const all=options(),g=globalThis.__ptLegacyOptions;
 const dual=applicablePeriod()==='dual';
 const index=Object.fromEntries(g.map(([group,header,id,label,desc,choices])=>[id,[id,label,desc,choices]]));
 if(index.enabled)index.enabled[2]=text(index.enabled[2],'Pauses composer stats, beams, halos, motion, unread alerts, automatic title translation, preloading, refresh and auto-open. Sidebar settings and manual tools stay available.');
 if(index.activityColor)index.activityColor[2]=all.activityColor==='quota'
  ?text('按光环的周期变色。剩余不足 20% 为红色，不足 50% 为橙色，其余为绿色。没有有效额度时跟随主题。','Uses the halo period. Below 20% is red, below 50% is orange, otherwise green. Falls back to the theme without valid data.')
  :text(index.activityColor[2],'Follows the composer and send button by default. Quota colors use remaining quota and fall back to the theme without valid data.');
 const c=key=>index[key];
 const flag=(k,name,desc)=>[k,name,desc];
 const pick=(k,name,desc,choices)=>[k,name,desc,choices];
 const go=(id,label,desc,button,action)=>[id,label,desc,null,()=>cmd(button,typeof action==='function'?action:()=>open(action))];
 // The halo's period and color are independent of the detail gauge and the text toolbar.
 const haloPanel=(beamOnly=false)=>{
  const control=(key,label,help,items,testId)=>h('div',{
   className:'pt-bubble-head pt-sub-toggle-row'+(key==='haloTone'&&dual?' pt-beam-subrow':''),
   'data-testid':key==='haloTone'?'agy-setting-row-composerQuotaHaloTone':undefined
  },h('div',{className:'pt-bubble-meta'},h('div',{className:'pt-bubble-title'},t(label)),h('div',{className:'pt-muted'},t(help))),
   h(Select,{value:all[key],onChange:value=>change({[key]:value}),label:t(label),testId,items}));
  // The working beam stays usable even if the independent idle halo is off.
  return h('div',{key:'haloOptions',className:'pt-bubble-panel','data-testid':beamOnly?'pt-beam-quota-period':dual?'agy-setting-row-composerQuotaHaloWindow':'pt-halo-color-options'},
   dual&&control('haloWindow',beamOnly?text('流光额度周期','Quota beam window'):all.activityColor==='quota'?text('光环与流光额度周期','Halo and beam quota window'):text('光环额度周期','Quota halo window'),
    text('自动模式显示 5 小时和周限额中剩余比例较低的一项。','Auto shows the lower remaining percentage of the five-hour and weekly limits.'),
    [['auto',text('自动（较低项）','Auto (lower)')],['week',text('周限额','Weekly limit')],['short',text('5 小时限额','5-hour limit')]],beamOnly?'pt-beam-quota-window':'agy-composer-halo-window'),
   !beamOnly&&control('haloTone',text('光环配色','Halo tone'),text('按剩余额度变色，或始终使用低干扰的单色。','Color the halo by remaining quota or use a quiet monochrome style.'),
    [['semantic',text('语义彩色','Semantic')],['monochrome',text('静谧单色','Monochrome')]],'agy-halo-tone-select'));
 };
 const keywords={
  activityColor:'额度状态 剩余额度 quota status'+(dual?' 周限额 5 小时 流光额度周期 period':''),
  sidebarRunningBeam:'原生 侧边栏 工作中 会话列表 扫光 脉冲 running sidebar conversations beam',
  sidebarPalette:'跟随 ChatGPT 明暗 强调色 自适应 多色 渐变 跟随输入框 sidebar palette accent gradient',
  resetOverviewHistory:'默认时间范围 日期 自定义 最近筛选 筛选记录 本次周期 weekly quota date range history reset',
  style:'主题 调色板 气泡 自定义样式 theme custom CSS',font:'字体 字重 界面 代码 font weight',
  showActivity:'工作 边框 环绕 流光 working composer beam',composerQuotaHalo:'空白 空闲 焦点 右上角 额度 边框 光环 百分比 光环配色 语义彩色 静谧单色 灰色 quota halo percentage tone semantic monochrome gray'+(dual?' 光环额度周期 5 小时限额 周限额 window weekly':''),
  composerQuota:'额度环 剩余 详情 composer quota indicator',quotaWindow:'额度 周期 周限额 quota window',
  composerGitBar:'Git worktree branch 工作树 分支',contextRing:'上下文 用量 context ring',
  mask:'本机 项目 文件夹 名称 脱敏 隐私 privacy mask',config:'配置 备份 迁移 导入 导出 恢复 JSON import export reset',
  sync:'共享目录 WebDAV SFTP SSH',devices:'多设备 统计 快照 导入 导出 sync',
  updateChannel:'更新渠道 稳定版 测试版 stable beta channel',update:'版本 更新 检查 releases updates'
 };
 const pane=(id,category,title,items,bareInTab=false)=>{
  const entries=items.filter(Boolean);
  return {id,category,title:t(title),bareInTab,resetKeys:entries.flatMap(([k])=>k==='composerQuotaHalo'?(dual?[k,'haloWindow','haloTone']:[k,'haloTone']):[k]).filter(k=>k in defaults||k in extras),
   items:entries.map(([key,name,desc,choices,render])=>({id:key,search:[key,name,desc,t(name),t(desc),keywords[key],...(choices||[]).flatMap(([,label])=>[label,t(label)])],render:()=>{
    const control=render?render():choices?h(Select,{label:t(name),value:all[key],items:choices.map(([k,text])=>[k,['targetLang','language'].includes(key)?text:t(text)]),onChange:v=>change(key==='language'?{language:v,followLanguage:false}:{[key]:v}),testId:'pt-option-'+key}):
      h('button',{type:'button',className:'pt-codex-switch',role:'switch','aria-label':t(name),'aria-checked':!!all[key],onClick:()=>change({[key]:!all[key]})});
    const result=[row(name,desc,control,key)];
    if(dual&&key==='activityColor'&&all.activityColor==='quota'&&!all.composerQuotaHalo)result.push(haloPanel(true));
    if(key==='composerQuotaHalo'&&all.composerQuotaHalo)result.push(haloPanel());
    return result;
   }}))};
 };
 const lang=Object.entries(globalThis.__agyLanguages);
 const currencies=Object.entries(globalThis.__ptMoney.CURRENCY_META).map(([k,v])=>[k,v.label]);
 return [
  pane('general-main','general','常规与外观',[
   c('enabled'),flag('followLanguage','跟随系统语言','按 Windows 界面语言选择。手动选择语言后取消跟随。'),pick('language','语言','插件面板及会话工具的界面语言。',lang),c('theme'),c('systemFont'),
   go('font','本地字体与字重','同步应用到插件面板、输入栏详情、代码块与预览。','选择字体','appearance'),c('compact'),
   flag('bubble','用户消息气泡着色','在会话阅读器里为提问添加底色。'),
   go('style','自定义样式 (CSS)','四套预设、气泡颜色与自定义面板样式。','管理主题','appearance'),
   flag('titlebarQuickPanel','标题栏快捷概览','在有空位的标题栏显示快捷入口。'),
   ['resetOverviewHistory',text('记住概览筛选','Remember overview filters'),text('自动保存上次的范围、来源、设备、模型和自定义日期。重置后显示本次周期和全部来源。','The last filters and custom dates are saved locally. Reset to the current weekly cycle and all sources.'),null,
    ()=>cmd(text('重置为本次周期','Reset to current cycle'),resetOverviewHistory,'',{'data-testid':'pt-reset-overview-history'})]],true),
  pane('beams-effects','beams',text('流光与动效','Beams & halos'),[
   c('motion'),pick('animationFps','动画帧率','可为流光与 3D 状态球设定上限。默认跟随屏幕。',[[0,'跟随屏幕'],...[15,24,30,45,60].map(n=>[n,n+' FPS'])]),c('showActivity'),c('activityColor'),c('beamSpeed'),c('beamThickness'),
   flag('composerQuotaHalo','输入框额度光环',text('空闲时在空白输入框边缘显示额度光环。空白框获得焦点且空间足够时，右上角显示剩余百分比。切换焦点或打字后收起数字。','Show the quota halo when the composer is empty and idle. With focus and enough room, the empty composer shows the remaining percentage at the top right. Typing or moving focus hides the number.')),
   flag('sidebarRunningBeam','侧栏运行中会话流光',text('在 Codex 侧栏和会话监控中标出所有正在工作的可见会话。','Highlight all visible working conversations in the Codex sidebar and session monitor.')),
   pick('sidebarEffect','运行中样式',text('选择扫过会话行的流光，或沿边缘脉冲。','Choose a sweep across each row or a pulse along its edge.'),[['sweep','扫光'],['pulse-inner','内侧脉冲'],['pulse-outside','外侧脉冲']]),
   pick('sidebarPalette','侧栏流光配色',text('默认跟随 ChatGPT 的明暗和强调色。','Match the ChatGPT light or dark theme and accent color by default.'),[['chatgpt','跟随 ChatGPT'],['sync','跟随输入栏'],['accent','主题强调色'],['gemini','原版渐变'],['aurora','极光'],['neon','霓虹'],['colorful','炫彩'],['quota','额度状态']]),
   pick('sidebarSpeed','侧栏流光速度',text('只调整侧栏和会话监控中的动画速度。','Adjust only the sidebar and session monitor animation speed.'),[25,50,75,100,125,150,175,200].map(n=>[n,n+'%']))]),
  pane('beams-sidebar','beams','侧栏与概览',[
   c('sidebar'),flag('sidebarTitleContext','侧栏标题显示创建日期','只影响插件中的会话列表。'),
   flag('sidebarRunningGroup','侧栏进行中会话监控分组','右键侧栏 Powertools，置顶显示活跃会话、子任务和等待确认的条目。'),
   pick('projectLimit','项目默认显示会话数','在插件的会话目录中按项目分组。',[[0,'全部展开'],...Array.from({length:10},(_,i)=>[i+1,String(i+1)])]),
   flag('taskbarBadge','后台完成提醒','在插件入口显示已完成但未读的会话数量。'),
   flag('keepTurnOutline','始终显示会话目录','在会话阅读器中保留轮次目录。'),
   flag('keepOverview','保持概览','打开插件时直接显示本轮会话概览。'),
   flag('pinOverview','窄窗口固定概览','将快捷概览停靠在右侧。'),
   flag('composerGitBar','工作树与分支提示',text('仅在会话概览中显示本地工作树与分支。','Show the local worktree and branch only in the conversation overview.'))]),
  pane('features-telemetry','features','统计',[
   c('cli'),c('includeChildren'),flag('peerT3','合并 T3 Code 用量','从选定的兼容快照读取 T3 记录。'),flag('peerOrca','合并 Orca 用量','读取兼容快照中的 Orca 请求。'),
   flag('peerAcp','合并外部 ACP','包含设备快照中的子任务与其他 ACP 记录。'),flag('peerSafety','合并安全预检模型','仅统计已有的安全预检记录，不发出新请求。'),c('tokenUnit'),pick('currency','显示币种',extra.rateAt?'汇率更新于 '+clock(extra.rateAt):'非美元默认使用参考汇率，支持导入或手动刷新。',currencies),
   pick('pricingMode','费用估算口径','对导入的 AGY 模型按请求当天的定价规则估算，Codex 保持标准参考价。',[['standard','正式标准价（推荐）'],['promo','含 API 首发优惠']]),
   go('fx','汇率与参考费用','检查 16 种币种的换算值。','查看','exchange'),
   flag('contextRing','上下文圆环',text('仅在详情中显示最近一次上下文用量估计。','Show the latest context estimate only in details.')),
   flag('composerQuota',text('详情额度指示器','Quota in details'),text('仅在输入栏详情中显示本机记录的额度环。','Show recorded quota only in the composer details.')),
   dual&&pick('quotaWindow',text('详情额度周期','Quota window in details'),text('仅影响详情中的额度指示器。','This period applies only to the quota indicator in details.'),[['auto','自动'],['short','5 小时'],['week','周限额'],['both','双环']]),
   flag('overviewQuota','概览显示额度','在会话进度页显示可用额度。'),
   flag('progress','任务进度','显示实际步骤和用时。'),flag('progressOrb','3D 状态球','跟随当前任务状态。'),c('subagentTelemetry'),
   flag('timing','每轮用时','在会话目录显示时长。'),flag('turnMeta','单轮底栏统计','会话阅读器显示 Token、缓存与工具次数。'),c('days')]),
  pane('features-chat','features','会话增强',[
   go('openConversation','会话分支、编辑和导出','按轮次阅读、派生新会话或导出 Markdown。','打开','conversation'),
   go('search','会话全文检索','在本机可读的提问和回复中搜索。','搜索','search'),
   flag('searchCommands','检索命令','同时匹配本机记录的命令文本，默认不读取命令参数。'),
   flag('stageUpdates','阶段汇报','在阅读器显示用户可见的阶段消息。'),
   flag('phaseDetails','展开阶段进展','控制已公开的阶段消息是否默认展开。'),
   flag('autoCollapse','MCP 工具卡片自动收起','收起已完成的操作，保留进行中的状态。'),
   flag('longPaste','长文本粘贴转附件','右键用量条打开草稿。粘贴超过阈值的纯文本时自动转为内存附件。'),
   pick('pasteThreshold','粘贴阈值','以字符数计算。',Array.from({length:8},(_,i)=>[(i+1)*1000,(i+1)+'K'])),
   flag('previewOffice','Office 文档预览','本地查看表格与 Word，支持工作表、分页和查找。'),
   flag('previewHtml','本地 HTML 预览','只读安全预览，禁用网页脚本和外部资源。'),
   flag('enableDrop','拖拽文件或文件夹','在插件面板内拖入文件预览，或打开本地项目。'),
   flag('pinNewProject','打开项目时置顶','仅影响插件的项目列表。只保存本机目录的不可读标识。'),
   flag('resumeDrop','拖入后直接打开','已存在的项目打开最近会话，其余项目创建只读会话。不会发送提示词。'),
   go('peek','文件预览与打开方式','选择本机文件，不上传。','选择文件','files')]),
  pane('accounts-switch','accounts','账号与网络',[
   c('mask'),go('accounts','账号与连接','查看当前数据范围与连接选项。','管理','accounts'),
   go('sync','多设备用量汇总','通过共享文件夹或已挂载的远端目录合并匿名统计。','配置','devices')]),
  pane('system-sync','system','系统与维护',[
   c('interval'),flag('preload','加快首次打开','前台进入对话后预读一次本机数字索引，仅保留在内存。不预读外部设备。'),
   go('context','上下文与模型信息','查看当前模型的实际上下文记录。','查看','quota'),
   pick('contextTarget','上下文目标（实验性）','仅在插件创建新项目会话时请求，实际窗口由模型和客户端决定。',[['default','默认'],['256000','256K'],['500000','500K'],['1000000','1M']]),
   go('devices','多设备用量同步','支持 AGY 兼容的脱敏快照格式。','同步','devices'),
   go('config','配置迁移与重置','导出或导入设置，不含连接凭据和用户目录。','管理','maintenance'),
   pick('updateChannel','更新渠道','查看两个上游项目的正式或测试发行版。',[['stable','稳定版 (Stable)'],['beta','测试版 (Beta)']]),
   go('update','检查上游版本','仅手动检查，不自动安装。','查看','maintenance')]),
  pane('beta-translate','beta','高级功能',[
   c('estimate'),c('diagnostics'),flag('predict','输入框意图预测','在草稿工具内根据会话状态提示下一步，可按 Tab 采纳。'),
   flag('promptAssist','提示词增强','在草稿工具按 '+globalThis.__ptKeys.format(extra.enhanceKey,'win32')+' 改写。支持自定义快捷键和还原。'),
   go('hotkeys','增强快捷键和指令','录制新的按键组合或恢复默认组合。','配置','draftOptions'),
   flag('efficientIO','并行检索与读取','在草稿增强时加入并行读取偏好。'),
   go('languageTools','离线翻译与自动译名','本地中英互译、阶段双语对照、术语表和新会话标题。','配置','languageTools'),
   pick('targetLang','模型翻译语言','仅用于手动选择外部模型处理的文本。',lang),
   go('assistant','翻译、草稿与子任务','对选中的可见文本进行处理。','打开','draft'),
   go('jobs','子智能体 (Powertools)','选择一个本地项目和一条明确任务，使用当前 Codex 的只读会话执行。','打开','jobs'),
   go('providers','自定义供应商与模型','默认关闭，未配置时不会调用外部服务。','配置','providers')])
 ];
}
function about(){return null}
function init({host,shadow,prefs,history:storedView,chatgptColors,...rest}){
 lastView=globalThis.__ptRules.history(storedView);historyEpoch=0;
 pendingHistory=null;historyFailed=closing=closeSent=false;
 api={host,shadow,prefs,...rest};setHostTheme(api.theme,chatgptColors);hydrate(prefs);
 const common=sheet(Array.from(document.querySelector('#suite-css').sheet.cssRules).map(x=>x.cssText).join('\n'));
 style=new CSSStyleSheet();
 const layers=[];
 panels=globalThis.__agyPanels({t,options:panelOptions,change,subscribe,revision:()=>rev,sections,about,
  defaults:{...defaults,...extras},settingsError:()=>'',capabilities:()=>({}),state:()=>snapshot||{},currentState:()=>snapshot||{},
  currentConversationId:()=>snapshot?.ref,platform:'win32',motion:globalThis.__ptMotion,fxRates:()=>extra.rates||{},adapter:{platform:'win32'},
  attachStyles:node=>layers.push(sheet(node.textContent)),navigateTurn:index=>open('conversation',{index})});
 shadow.adoptedStyleSheets=[...layers,common,style];
 toolRoot=document.createElement('div');toolRoot.className='pt-workspace';toolRoot.hidden=true;
 host.insertAdjacentElement('afterend',toolRoot);
 const inner=toolRoot.attachShadow({mode:'open'});inner.adoptedStyleSheets=[sheet(rt.tokensCss+rt.tooltipCss),...layers,common,style];
 toolRoot.renderRoot=rt.createRoot(inner);applyStyle();
 if(language()!=='zh-CN')act(async()=>{await locale();api.redraw()});
 installDrop();
 if(api.quick&&api.quick!=='overview'){toolRoot.classList.add('pt-direct');queueMicrotask(()=>open(api.quick))}
 else if(!api.quick&&settings.enabled!==false&&settings.keepOverview)queueMicrotask(()=>open('conversation'));
}
function Toolbar(){
 R.useSyncExternalStore(subscribe,()=>rev);
 return h(F,null,iconButton('search','全文搜索',()=>open('search'),'pt-find'),iconButton('dashboard','会话概览',()=>open('conversation'),'pt-progress'),iconButton('apps','全部工具',()=>open('library'),'pt-tools'));
}
function tools(){return h(Toolbar)}
function CalendarSlot(props){
 const [loaded,done]=R.useState(()=>typeof globalThis.__agyLoadCalendar==='function');
 R.useEffect(()=>{if(!loaded)act(async()=>{await script('calendar.js');done(true)})},[]);
 return loaded?h(panels.DateRangePicker,props):small(t('正在加载…'));
}
function settingsView(){return h(panels.Settings)}
function open(id,args={}){
 if(!toolRoot)return;
 if(id==='conversation'&&args.ref){const {ref,...others}=args;args={...others,conversationRef:ref}}
 lastScreen=screen;screen=id;payload=args;
 send({action:'tool',op:id});
 toolRoot.hidden=false;toolRoot.toggleAttribute('data-pinned',!!settings.pinOverview);
 toolRoot.renderRoot.render(h(Workspace,{key:id+':'+String(++seed),id,args}));
}
function close(){
 if(!toolRoot)return;
 screen='';toolRoot.hidden=true;toolRoot.renderRoot.render(null);send({action:'tool',op:''});
 if(api.quick)requestClose();
}
function installDrop(){
 document.addEventListener('keydown',e=>{
  if(e.defaultPrevented||e.isComposing||e.altKey||e.shiftKey||!(e.ctrlKey||e.metaKey)||!['f','k'].includes(e.key.toLowerCase()))return;
  if(screen==='files'&&e.key.toLowerCase()==='f'){const field=toolRoot.shadowRoot.querySelector('input[type=search]');if(field){e.preventDefault();field.focus();field.select();return}}
  e.preventDefault();open('search',{refId:screen==='conversation'?snapshot?.ref:null});
 },true);
 document.addEventListener('dragover',e=>{if(e.dataTransfer?.types.includes('Files'))e.preventDefault()});
 document.addEventListener('drop',e=>{
  e.preventDefault();if(!extra.enableDrop)return;
  const f=e.dataTransfer?.files?.[0];
  if(!f||!bridge?.postMessageWithAdditionalObjects)return note('请使用选择文件按钮');
  act(async()=>{const result=await invoke('drop',{},[f]);if(!result.kind&&extra.resumeDrop){await openSelectedProject(result,true);return}open(result.kind?'files':'project',{result})});
 });
}
function quickView(tab,body,css){
 const ids=['overview','requests','errors','quota','pricing','settings'];
 const expand=()=>{api.quick='';send({action:'expand'});api.redraw()};
 return h(F,null,h('style',null,css),h('div',{className:'pt-page pt-docked','data-motion':motionOn()},
  h(panels.DockedQuick,{tab,body,changePage:k=>api.action('page',ids.indexOf(k)),openFull:expand,doRefresh:tab==='quota'?()=>api.action('refresh'):api.refresh,refreshing:tab!=='quota'&&api.pending()})));
}
globalThis.__ptSuite={requestClose,history,remember,historyEpoch:()=>historyEpoch,quotaPage:()=>h(QuotaDashboard),settings:settingsView,setPricingMode:mode=>{if(mode==='standard'||mode==='promo')return change({pricingMode:mode})},calendar:props=>h(CalendarSlot,props),tools,init,options,tr:t,fx:()=>Object.fromEntries(Object.entries(globalThis.__ptMoney.CURRENCY_META).map(([k,v])=>[k,globalThis.__ptMoney.isValidFxRate(extra.rates?.[k],k)?extra.rates[k]:v.fallback])),sidebarColors,theme:(v,colors)=>{setHostTheme(v,colors);applyStyle();signal()},open,close,isQuick:()=>api?.quick==='overview',toolOnly:()=>!!api?.quick&&api.quick!=='overview',quickView};
window.addEventListener('keydown',e=>{if(e.key==='Escape'&&screen&&!toolRoot?.shadowRoot?.querySelector(':popover-open')){e.stopImmediatePropagation();close()}},true);
function Workspace({id,args}){
 R.useSyncExternalStore(subscribe,()=>rev);
 return h('div',{className:'pt-page pt-drawer','data-motion':motionOn()},h('header',{className:'pt-drawer-header'},
 iconButton('arrow_back','全部工具',()=>id==='library'?close():open('library'),'pt-return'),h('strong',null,t(titleFor(id))),h('div',{className:'pt-grow'}),
 ['monitor','conversation'].includes(id)&&h('button',{type:'button',className:'pt-plain-icon','data-testid':'pt-pin-overview','aria-pressed':!!settings.pinOverview,title:settings.pinOverview?'取消固定概览面板':'固定概览面板',onClick:async()=>{if(await change({pinOverview:!settings.pinOverview}))toolRoot.toggleAttribute('data-pinned',settings.pinOverview)}},ico('pin')),
 iconButton('close','关闭',close,'pt-dismiss')),
 h('div',{className:'pt-content pt-feature-body'},h(Feature,{id,args})));
}
const names={languageTools:'离线翻译与自动译名',library:'全部工具',conversation:'会话概览',monitor:'会话监控',search:'全文检索',quota:'上下文与额度',files:'文件预览',project:'项目与分支',draft:'草稿与增强',devices:'多设备用量',exchange:'汇率与币种',appearance:'字体与主题',maintenance:'配置迁移',accounts:'账号与网络',providers:'模型与供应商'};
function titleFor(id){return names[id]||'Powertools'}
function Feature({id,args}){
 const View=features[id]||Library;
 return h(View,args);
}
function Library(){
 return h('div',{className:'pt-tool-grid'},...Object.entries(names).filter(([id])=>id!=='library').map(([id,name])=>h('button',{key:id,type:'button',className:'pt-tool',onClick:()=>open(id),'data-testid':'pt-tool-'+id},
  ico(({languageTools:'translate',conversation:'dashboard',monitor:'monitoring',search:'search',files:'description',draft:'edit',project:'folder',devices:'devices',appearance:'palette',exchange:'payments',maintenance:'tune',quota:'pie_chart',accounts:'person',providers:'hub',draftOptions:'settings',jobs:'agent'})[id],19),h('span',null,t(name)),ico('chevron_right',15))));
}
const features={library:Library};
// SUITE_MODULES
})();

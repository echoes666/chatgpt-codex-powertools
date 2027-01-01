// Pinned integration of citizenll/codex-powertools v0.6.1 for a local, isolated WebView2.
import fs from 'node:fs';
import {join} from 'node:path';
import {createHash} from 'node:crypto';
const pkg=process.argv[3];
if(!pkg)throw Error('Specify the output directory.');
const upstream=process.argv[2];
const raw=fs.readFileSync(upstream);
const hash=createHash('sha256').update(raw).digest('hex');
if(hash!=='275fcf61e92bab647f5f1edb904e8f566ee4dcc7f015046a1d0dead79c8c542c'||raw.length!==2081255)throw Error('unexpected upstream');
let s=raw.toString('utf8');
function patch(find,value){
 const a=s.indexOf(find);if(a<0||s.indexOf(find,a+1)>=0)throw Error('expected one match for '+find);
 s=s.slice(0,a)+value+s.slice(a+find.length);
}
function replaceSection(start,end,value){
 const a=s.indexOf(start),b=s.indexOf(end,a+start.length);
 if(a<0||b<0||b-a>13000)throw Error('cannot find section '+start+' '+a+' '+b);
 s=s.slice(0,a)+value+s.slice(b);
}
const prefs={enabled:true,systemFont:false,motion:true,speed:true,icons:false,mono:false,subagentTelemetry:true,tokenUnit:"auto",compact:false,theme:"system",days:1,interval:30,estimate:true,cli:true,mask:false,diagnostics:false,sidebar:true,sidebarRunningBeam:true,sidebarRunningBeamExplicit:false,sidebarPaletteExplicit:false,showActivity:true,activityColor:"chatgpt",beamSpeed:100,beamThickness:100,defaultPage:"weeklyQuota",includeChildren:true};
const groups=[
 ["general","常规与外观","enabled","启用 Powertools","关闭后暂停输入栏指标、流光与光环、界面动效、未读提醒、自动译名、预热、自动刷新和概览自动打开。可从侧栏恢复设置或手动使用工具。"],
 ["general","常规与外观","theme","面板外观","跟随桌面应用，或选择浅色、深色。",[["system","跟随应用"],["light","浅色"],["dark","深色"]]],
 ["general","常规与外观","systemFont","本地字体","使用系统字体，关闭时使用原版 Google Sans Flex。"],
 ["general","常规与外观","compact","紧凑排版","缩短表格行高和卡片间距。"],
 ["general","常规与外观","defaultPage","默认时间范围","下次打开概览时生效。",[["current","当前对话"],["weeklyQuota","本次周期"],["today","今天"],["24h","最近 24 小时"],["yesterday","昨天"],["7d","近 7 天"],["week","本周"],["month","本月"],["30d","最近 30 天"],["all","全部时间"]]],
 ["beams","动效与侧栏","motion","界面动效","控制侧栏会话流光、标签切换、指示器和悬停反馈。"],
 ["beams","动效与侧栏","sidebar","显示侧栏入口名称","关闭后只显示调节图标。"],
 ["beams","动效与侧栏","showActivity","工作时输入框流光","生成回复时，流光沿输入框的圆角边缘移动。"],
 ["beams","动效与侧栏","activityColor","流光配色","默认跟随输入框明暗和发送按钮颜色。额度状态按剩余比例变色，缺少有效记录时跟随主题。",[["chatgpt","跟随 ChatGPT"],["gemini","原版渐变"],["blue","主题蓝"],["aurora","极光"],["purple","霓虹"],["rainbow","炫彩"],["quota","额度状态"]]],
 ["beams","动效与侧栏","beamSpeed","流光速度","输入框流光在 100% 时每 2.8 秒环绕一圈。",[25,50,75,100,125,150,175,200].map(n=>[n,n+"%"])],
 ["beams","动效与侧栏","beamThickness","流光粗细","同步调整边缘线条和光晕宽度。",[25,50,75,100,125,150,175,200].map(n=>[n,n+"%"])],
 ["features","统计与增强","cli","合并统计 Codex CLI 用量","在概览和事件中加入同一档案的命令行请求。"],
 ["features","统计与增强","includeChildren","合并统计子任务","按独立请求去重，在来源中可单独筛选。"],
 ["features","统计与增强","tokenUnit","Token 计数单位","概览和工具栏的计数单位。",[["auto","K / M / B"],["zh","万 / 亿"],["exact","面板精确数值"]]],
 ["features","统计与增强","subagentTelemetry","子任务用量明细","在会话明细内单列子任务及合计用量。"],
 ["features","统计与增强","days","事件读取范围","请求和错误事件的默认读取范围。",[[1,"今天"],[2,"近 2 天"],[7,"近 7 天"],[30,"近 30 天"]]],
 ["accounts","隐私与来源","mask","项目名称打码","使用稳定的项目代号。关闭时仅在本机显示文件夹短名。"],
 ["system","数据更新","interval","自动刷新","仅在数据页打开时读取本机变更。",[[15,"15 秒"],[30,"30 秒"],[60,"60 秒"],[0,"关闭"]]],
 ["beta","高级功能","estimate","计入估算速度","当请求起点过期时，用本地事件时间估算。关闭后统计页仅保留有完整时间的样本。"],
 ["beta","高级功能","diagnostics","本地日志诊断","显示面板读取的事件与缺失文件数。"]
];
replaceSection('let Nt=[["general"',',tt=(V,at)=>','let Nt='+JSON.stringify(groups));
replaceSection('var Rf={enabled:',';function $n()', 'var Rf='+JSON.stringify(prefs));
replaceSection('["accounts",m("\\u8D26','["system",m("\\u7CFB','["accounts",m("隐私与来源","Privacy")],');
patch('localStorage.ptInterval??15','localStorage.ptInterval??30');
patch('onClick:()=>K(Rf)','onClick:()=>K({...Rf})');
// Neither the full interface nor the fallback settings render a vendor/about
// card. Third-party notices continue to ship with the distribution unchanged.
replaceSection('let Ut=!1;pt("\\u5173\\u4E8E','let rt=l("div",{className:"pt-settings-nav"','');
patch('Tt.length?Tt:Ut?null:', 'Tt.length?Tt:');
replaceSection('function Av({action:d,auto:h,channel:b})','return{Extra:Cv,Refresh:Y,icon:g,','');

patch('items:dv(!1).filter(([N])=>!["all","weeklyQuota"].includes(N))','items:[["current","当前对话"],["weeklyQuota","本次周期"],["7d","近 7 天"],...dv(!0).slice(1)]');
patch('Ht.dateRange(F,ge,{start:ft,end:mt,oldestTimestamp:At','Ht.dateRange(F,ge,{localCycle:t.localCycle?.(),start:ft,end:mt,oldestTimestamp:At');
// Codex usage timestamps are completions. The AGY window matcher would add the
// duration to them a second time. Use a half-open interval on local completion times.
patch('if(t==="weeklyQuota")return jb({...a,now:e});',
 'if(t==="weeklyQuota"){const c=a.localCycle;return c&&c.start<=e&&e<c.resetAt?{start:c.start,end:Math.min(e+1,c.resetAt),resetTimeMs:c.resetAt,status:"active",activePools:[{label:"Codex",startMs:c.start,resetTimeMs:c.resetAt}]}:{start:e,end:e,status:"unavailable",activePools:[]}}');
patch('hn=F==="weeklyQuota"?Ve:', 'hn=F==="weeklyQuota"?(W.status==="active"?Ve:"等待本次周期记录"):');
patch('onChange:N=>{ha(N),','onChange:N=>{if(N===F)return;if(N==="custom")viewMemory.remember({preset:"custom",start:ft,end:mt});ha(N),');
patch('N!=="custom"&&t.change?.({overviewRange:N})','t.change?.({overviewRange:N})');
// The full and compact views use the same component, including its lazy
// state initializer. Never persist a transient fallback from a loading shell.
function createViewMemory(){
 const sources=new Set(['all','app','cli','acp','t3','orca','safety']);
 const device=v=>typeof v==='string'&&/^(?:all|local|[0-9a-f]{16})$/.test(v);
 const day=v=>typeof v==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(v)&&Number.isFinite(Date.parse(v))&&new Date(v).toISOString().slice(0,10)===v;
 const validModel=v=>v!=='all'&&v!=='__other__'&&/^[a-zA-Z0-9_ .+-]{1,96}$/.test(v)&&!/^\.{1,}$/.test(v)&&
  !/^(?:sk-|gh[pousr]_|github[_]pat[_]|xox[baprs]-|AIza|Bearer |Basic )/i.test(v);
 const models=values=>Array.isArray(values)?[...new Set(values.filter(v=>typeof v==='string').map(v=>v.trim()).filter(validModel))].slice(0,64):[];
 function initial(){
  const v=globalThis.__ptSuite?.history?.()||{};
  const result={sourceFilter:sources.has(v.source)?v.source:'all',deviceFilter:device(v.device)?v.device:'all',modelFilter:models(v.models)};
  if(day(v.start)&&day(v.end)&&v.start<=v.end)Object.assign(result,{start:v.start,end:v.end});
  return result;
 }
 function ready(data,preset,tab){
  if(tab!==0||data?.type!=='data'||data.eventPage!==false||data.preset!==preset||
     globalThis.localRange&&globalThis.localRange!==preset||!Array.isArray(data.rows)||!data.rows.length||
     data.unknownThread||data.miss||data.peerSkipped)return false;
  return preset!=='weeklyQuota'||Boolean(data.cycle&&data.cycle.start<=data.asOf&&data.asOf<data.cycle.resetAt);
 }
 // A narrow range or a temporary device disconnect may hide a saved choice.
 // Use the intersection for this render only; leave the selection intact.
 const matchingModels=(values,available)=>models(values).filter(id=>available.has(id));
 function toggle(values,id){
  const list=models(values);
  if(typeof id!=='string'||!validModel(id))return list;
  return list.includes(id)?list.filter(v=>v!==id):models([...list,id]);
 }
 function remember(changes){
  const patch={};
  if(sources.has(changes.source))patch.source=changes.source;
  if(device(changes.device))patch.device=changes.device;
  if(Array.isArray(changes.models)){
   const list=models(changes.models);
   if(!changes.models.length||list.length)patch.models=list;
  }
  if(day(changes.start)&&day(changes.end)&&changes.start<=changes.end){
   Object.assign(patch,{start:changes.start,end:changes.end});
   if(changes.preset==='custom')patch.preset='custom';
  }
  if(Object.keys(patch).length)globalThis.__ptSuite?.remember?.(patch);
 }
 return {initial,ready,matchingModels,toggle,models,remember};
}
patch('function iv(t){',createViewMemory.toString()+'function iv(t){');
patch('Qf=d=>({preset:d||"weeklyQuota"','viewMemory=createViewMemory(),Qf=d=>({preset:d||"weeklyQuota"');
patch('start:Il(Date.now()-864e5),end:Il(Date.now()),accountFilter:null',
 'start:Il(new Date().setDate(new Date().getDate()-1)),end:Il(Date.now()),accountFilter:null');
patch('deviceFilter:"all",sourceFilter:"all",projectFilter:null,modelFilter:null,heatmapMetric:',
 '...viewMemory.initial(),projectFilter:null,heatmapMetric:');
patch('onChange:(N,P)=>{nt(N),Ue(P)}','onChange:(N,P)=>{t.customDates={start:N,end:P};viewMemory.remember({preset:"custom",...t.customDates});nt(N),Ue(P)}');
patch('Lt=vt&&St.some(N=>N.deviceId===K)?K:"all",Vt=rt.some(([N])=>N===Nt)?Nt:"all"',
 'Lt=St.some(N=>N.deviceId===K)?K:"all",Vt=Ut.sources.has(Nt)?Nt:"all"');
patch('Qt=d&&J!=null&&he.some(N=>Yr(N)===J)?J:null,De=!!(d&&tt!=null&&Zt==null),Be=!!(d&&J!=null&&Qt==null)',
 'availableModels=_a(()=>new Set(J?.length?he.map(Yr):[]),[he,J]),selectedModels=_a(()=>viewMemory.matchingModels(J,availableModels),[J,availableModels]),modelSet=_a(()=>new Set(selectedModels),[selectedModels]),Qt=selectedModels[0]||null,De=!!(d&&tt!=null&&Zt==null),canPrune=t.historyReady?.(d,F)===true&&F===_');
patch('B.useEffect(()=>{!De&&!Be||G({...De?{projectFilter:null}:{},...Be?{modelFilter:null}:{}})},[De,Be])',
 'B.useEffect(()=>{if(!De||!canPrune||!t.historyReady?.(d,F))return;G({projectFilter:null})},[canPrune,d,F,De])');
patch('!Qt||Yr(Ge)===Qt','!Qt||modelSet.has(Yr(Ge))');
patch('Se.filter(Ge=>Yr(Ge)===Qt)','Se.filter(Ge=>modelSet.has(Yr(Ge)))');
patch('[oe,Ct,xt,Vt,Zt,Qt]','[oe,Ct,xt,Vt,Zt,modelSet]');
patch('ne=N=>G({deviceFilter:N}),ia=N=>G({sourceFilter:N})',
 'ne=N=>{G({deviceFilter:N});viewMemory.remember({device:N})},ia=N=>{G({sourceFilter:N});viewMemory.remember({source:N})}');
patch('Qe=N=>G(P=>({modelFilter:(P.modelFilter??null)===N?null:N}))',
 'saveModels=next=>{G({modelFilter:next});viewMemory.remember({models:next})},Qe=N=>saveModels(viewMemory.toggle(selectedModels,N))');
patch('L=Qt?Qt==="__unknown__"?dt("\\u672A\\u77E5\\u6A21\\u578B"):Qt:""',
 'L=selectedModels.map(id=>id==="__unknown__"?dt("\\u672A\\u77E5\\u6A21\\u578B"):id).join(", ")');
patch('modelId:Qt||void 0,...N','modelId:selectedModels.length===1?Qt:void 0,modelIds:!N.modelId&&selectedModels.length>1?selectedModels:void 0,...N');
patch('onClick:()=>G({modelFilter:null})','onClick:()=>saveModels([])');
patch('onClick:()=>G({deviceFilter:"all",projectFilter:null,modelFilter:null})',
 'onClick:()=>{G({deviceFilter:"all",sourceFilter:"all",projectFilter:null,modelFilter:[]});viewMemory.remember({source:"all",device:"all",models:[]})}');
patch('selectedModelId:Qt,onSelectModel:Qe','selectedModelId:selectedModels,onSelectModel:Qe');
patch('J=!!(tt&&h===Nt)','J=!!(tt&&Array.isArray(h)&&h.includes(Nt))');
patch('oa=Qt===P,Pe=Jt.get','oa=modelSet.has(P),Pe=Jt.get');
patch('ht=(N={})=>({account:kt?wt:void 0','ht=(N={})=>({dateWindow:F==="custom"&&W?{start:W.start,end:W.end}:void 0,account:kt?wt:void 0');
patch('if(t==="30d")i.setDate(i.getDate()-29);','if(t==="7d")i.setDate(i.getDate()-6);else if(t==="current")return{start:Number.isFinite(a.oldestTimestamp)?a.oldestTimestamp:0,end:e};else if(t==="30d")i.setDate(i.getDate()-29);');
patch('if(b.tokenUnit==="zh")','if(b.tokenUnit==="exact")return h.toLocaleString("en-US",{maximumFractionDigits:2});if(b.tokenUnit==="zh")');
const root=s.indexOf('globalThis.__ptReact=');
replaceSection('function j({start:d,end:h,onChange:b}){','function et({label:d,children:h}){','function j({start:d,end:h,onChange:b}){return globalThis.__ptSuite.calendar({start:d,end:h,onChange:b})}');
if(root<0)throw Error('no root in adapter');
replaceSection('items:["\\u6982\\u89C8"', '}),lt.default.createElement(s,{testId:"agy-refresh-dashboard"','items:[["0","概览"],["1","请求事件"],["2","错误事件"],["4","价格"],["5","设置"]]');
patch('o.options=()=>({language:"zh-CN",overviewRange:e.preset||"today"})','o.options=()=>({...$n(),...(globalThis.__ptSuite?.options()||{}),overviewRange:globalThis.localRange||globalThis.__ptSuite?.history?.()?.preset||e.preset||"weeklyQuota",multiAccount:false})');
const dispatchChange='change=>{if(change?.pricingMode==="standard"||change?.pricingMode==="promo")return globalThis.__ptSuite?.setPricingMode(change.pricingMode);if(typeof change?.overviewRange==="string")return a("range",change.overviewRange)}';
patch('fxRates:()=>({}),fxRate:()=>1,change:({overviewRange:x})=>a("range",x)','fxRates:()=>globalThis.__ptSuite?.fx()||{},fxRate:()=>1,change:'+dispatchChange);
patch('o.change=({overviewRange:Q})=>a("range",Q)','o.change='+dispatchChange);
// Even after the offer ends, changing the mode still affects historical
// imports. The table continues to show today's price as the upstream UI does.
patch('return!!(J?.until&&J?.next&&G<J.until)','return!!(J?.until&&J?.next)');
patch('...F.filter(tt=>_.has(tt)),..._.keys()','...F.filter(tt=>_.has(tt)||R.some(rate=>rate.model===tt&&rate.peerReference)),..._.keys()');
patch('className:"pt-price-model"},tt)','className:"pt-price-model"},tt,J?.peerReference&&l("small",{className:"pt-muted","data-testid":"agy-peer-price"}," · AGY"))');
patch('ov(o,x.quota,()=>a("refresh",0));let O=o.capabilities();','o.localCycle=()=>x.cycle;o.state=()=>({conversationId:x.current||""});let O={};');
// The bundled prices are fixed. Look up a model's rate once per data set, not on every frame.
patch('let a=os(t),n=e[a]||Jv[a];if(!n)return{model:a};',
 'let a=os(t),n=Object.hasOwn(e,a)?e[a]:Object.hasOwn(Jv,a)?Jv[a]:null;if(!Array.isArray(n))return{model:a};');
patch('let Q=x.rows.map(([ut,Ft,te,Te,_e,st,le,ee,Ze,Mn,ca=0,un=!1],Oo)=>{let H=pu(Ft,E);return{fast:un,',
 'const rates=new Map;let Q=x.rows.map(([ut,Ft,te,Te,_e,st,le,ee,Ze,Mn,ca=0,un=!1,src="app",latency=null,approx=false,configured="",deviceId="local",deviceName="本机"],Oo)=>{let H=rates.get(Ft);if(!H){H=pu(Ft,E);rates.set(Ft,H)}const rate=H.long&&Te+_e>272000?H.long:H;return{deviceId,deviceName,isRemotePeer:deviceId!=="local",fast:un,source:src,ttftMs:latency,estimated:false,speedEstimated:!!approx,responseModel:Ft,modelEnum:configured||Ft,');
patch('costUsd:lm({model:Ft,inputTokens:Te,cacheReadTokens:_e,outputTokens:st,cacheWriteTokens:ca},[H])',
 'costUsd:rate.input==null||ca>Te||ca<0?null:((Te-ca)*rate.input+_e*rate.cache+st*rate.output)/1e6+ca*(rate.cacheWrite??rate.input)/1e6');
patch('errors:x.errors.map(([ut,Ft,te,Te,_e],st)=>({timestampMs:ut','errors:x.errors.map(([ut,Ft,te,Te,_e,src],st)=>({source:src,timestampMs:ut');
patch('["t3","T3 Code"]','["t3","T3 Code / 其他"]');
patch('["acp",m("\\u5916\\u90E8 ACP","External ACP")]','["acp",m("子任务 / ACP","Subagents / ACP")]');
patch('["app","App"]','["app","桌面"]');
patch('["cli","CLI"]','["cli","命令行"]');
replaceSection('se==="cli"?m("Antigravity CLI','},se==="safety"?m("','se==="cli"?"Codex 命令行":se==="acp"?"子任务 / ACP":se==="app"?"桌面端":se==="t3"?"T3 Code / 其他":se==="orca"?"Orca":"其他来源"');
patch('se==="cli"?"CLI":se==="t3"?"T3 Code":se==="orca"?"Orca":se==="acp"?M.acpLabel||"ACP":"App"','se==="cli"?"CLI":se==="acp"?"子任务 / ACP":se==="app"?"App":se==="t3"?"T3":se==="orca"?"Orca":"其他"');
patch('ct("success",Ot.success,"\\u6210\\u529F"),bt,Ot.recorded','Ot.success>0&&ct("success",Ot.success,"成功"),Ot.errors>0&&bt,Ot.recorded');
patch('["recorded","\\u5DF2\\u8BB0\\u5F55"],["cache-drop"','["recorded","已记录"],["cache-drop"');
patch('["success","\\u6210\\u529F"],["error","\\u9519\\u8BEF"],["recorded","已记录"]','["recorded","已记录"]');
patch('l(Ma,{label:"\\u8D39\\u7528",value:c(Ot.cost)','l(Ma,{label:"API 参考费用",value:c(Ot.cost)');
patch('m(h?"\\u6B63\\u5728\\u62C9\\u53D6\\u2026":"\\u91CD\\u65B0\\u62C9\\u53D6\\u4EF7\\u683C",h?"Fetching\\u2026":"Fetch prices again")','"价格说明"');
// Separate preparation from React reconciliation. Reuse the original upstream
// functions for all statistics. The view can yield between expensive passes.
const component='function D({data:x,page:w,prices:E,filter:U}){let A=_a(()=>';
const begin=s.indexOf(component),finish=s.indexOf(',[x,E]);o.options=',begin);
if(begin<0||finish<begin||finish-begin>3000)throw Error('Unexpected row mapping');
const mapRows=s.slice(begin+component.length,finish);
// Only explicitly imported devices can contribute AGY rates. Never cache a
// dated peer price by model name or attach it to a local record of that name.
const pricedRows=mapRows
 .replace('const rates=new Map;','const pricingMode=globalThis.__ptSuite?.options().pricingMode==="promo"?"promo":"standard",rates=new Map,peerModels=new Set;')
 .replace('const rate=H.long&&Te+_e>272000?H.long:H;', 'let rate=H.long&&Te+_e>272000?H.long:H;if(rate.input==null&&typeof deviceId==="string"&&deviceId&&deviceId!=="local"){const quote=globalThis.__ptMoney.reference(Ft,ut,pricingMode);if(quote){rate=quote;peerModels.add(Ft)}}')
 .replace('.map(ut=>pu(ut,E))','.map(ut=>{const codex=pu(ut,E);if(codex.input!=null||!peerModels.has(ut))return codex;const row=globalThis.__ptMoney.referenceTable(ut);return row?{...row,model:codex.model,peerReference:true}:codex})')
 .replace('...Q.map(ut=>ut.model)','...rates.keys()');
if(!pricedRows.includes('__ptMoney.reference(')||!pricedRows.includes('__ptMoney.referenceTable('))throw Error('Missing peer rate adapter');
function drillDashboard(data,filter){
 const range=filter?.dateWindow;
 const byDate=range&&Number.isFinite(range.start)&&Number.isFinite(range.end)&&range.end>range.start;
 const models=Array.isArray(filter?.modelIds)&&filter.modelIds.length?new Set(filter.modelIds):null;
 if(!byDate&&!models)return data;
 const within=item=>(!byDate||item.timestampMs>=range.start&&item.timestampMs<range.end)&&
  (!models||models.has(globalThis.__ptRuntime.stats.modelIdentity(item.model).id||'__unknown__'));
 return {...data,requests:data.requests.filter(within),errors:data.errors.filter(within)};
}
patch(component+mapRows+',[x,E]);o.options=',
 'const historyMemory=createViewMemory();'+drillDashboard.toString()+'function projectRows(x,E)'+pricedRows+'function D({data:x,page:w,prices:E,filter:U}){let A=globalThis.__ptCache.project(x,projectRows),eventRows=_a(()=>drillDashboard(A,U),[A,U]);o.historyReady=(d,f)=>d===A&&historyMemory.ready(x,f,w);o.options=');
patch('return y(e),{update:y,close:', 'return y(e),{update:y,project:projectRows,prepareEvents:o.prepareEvents,close:');
patch('ge=Date.now(),Da=_a(', 'ge=d?.asOf??Date.now(),Da=_a(');
patch('Ct=W&&(Ht.overviewSummaryRangeKey?.(me,W)??JSON.stringify(W))','Ct=W&&(W.start+"|"+W.end+"|"+W.status)');
patch('Ht.summarizeRequests(me,W,xt,{source:Vt})','globalThis.__ptCache.summary(me,W,xt,Vt)');
patch('Ht.summarizeModelVariants(ua.requests)','globalThis.__ptCache.variants(ua.requests)');
patch('rt=Ht.summarizeProjects(d.requests||[])','rt=globalThis.__ptCache.projects(d.requests||[])');

// The snapshot is immutable. Keep the capability array stable across child
// renders so switching filters or expanding a row doesn't rebuild summaries.
patch('o.capabilities=()=>({...O,models:(x.catalog||[]).flatMap(Q=>Q.efforts.map(ut=>({modelId:Q.model+" ("+ut+")"})))});',
 'const catalogModels=_a(()=>(x.catalog||[]).flatMap(Q=>Q.efforts.map(ut=>({modelId:Q.model+" ("+ut+")"}))),[x.catalog]);o.capabilities=()=>({...O,models:catalogModels});');
patch('Zt=d&&tt!=null&&Se.some(N=>Lr(N)===tt)?tt:null,he=Zt?Se.filter(N=>Lr(N)===Zt):Se,',
 'Zt=_a(()=>d&&tt!=null&&Se.some(N=>Lr(N)===tt)?tt:null,[d,tt,Se]),he=_a(()=>Zt?Se.filter(N=>Lr(N)===Zt):Se,[Zt,Se]),');
patch('P=N?Se.filter(Ge=>(!Zt||Lr(Ge)===Zt)&&(!Qt||modelSet.has(Yr(Ge)))):Se,',
 'P=Qt?he.filter(Ge=>modelSet.has(Yr(Ge))):he,');
patch('Ht.summarizeRequests(Se.filter(Ge=>Lr(Ge)===Zt),W,xt,{source:Vt})',
 'Ht.summarizeRequests(he,W,xt,{source:Vt})');
patch('Ht.summarizeProjects(Se).find(N=>N.id===Zt)','globalThis.__ptCache.projects(Se).find(N=>N.id===Zt)');

// A raw model mapping one-to-one to its response and normalized ID cannot
// have a response variant or a routing switch. Hand any ambiguity (aliases,
// numeric IDs, unusual keys or mixed rows) to the original statistics code.
function directResponses(rows){
 if(!Array.isArray(rows)||rows.length<64)return false;
 const raw=new Set(),ids=new Set();
 for(const row of rows){
  const model=row?.model;
  if(typeof model!=='string'||!model||row.responseModel!==model||typeof row.modelEnum==='number')return false;
  if(raw.has(model))continue;
  const id=io(model).id;
  if(!id||id.includes(':')||ids.has(id))return false;
  raw.add(model);ids.add(id);
 }
 return true;
}
patch('function Yw(t=[]){let e=[],a=new Map;',directResponses.toString()+'function Yw(t=[]){if(directResponses(t))return new Map;let e=[],a=new Map;');
patch('function $w(t=[],{accountTimeline:e=[],switchToleranceMs:a=15e3}={}){let n=new Map;',
 'function $w(t=[],{accountTimeline:e=[],switchToleranceMs:a=15e3}={}){let n=new Map;if(directResponses(t))return n;');

// Whole-request samples already pass the upstream outlier test because
// their whole-response speed equals their measured speed. Keep the original
// sort and quartiles for streams and any other samples needing that test.
patch('if(s.length<o)return s;let c=s.map(k=>k.tps).sort((k,C)=>k-C)',
 'if(s.length<o||!t.length&&s.every(k=>k.wholeTps!=null&&k.wholeTps>=k.tps*.5))return s;let c=s.map(k=>k.tps).sort((k,C)=>k-C)');

// Resolve repeated local project paths once per aggregation, never across
// snapshots. Imported rows with distinct names keep the upstream behavior.
patch('function Uw(t=[]){let e=new Map;', 'function Uw(t=[]){let e=new Map;const identities=new Map,calendar=new Date(0);');
patch('let o=Lb(i),r=e.get(o.id);', 'const key=i.projectPath;let o;if(typeof key==="string"&&key===i.projectName){o=identities.get(key);if(!o){o=Lb(i);identities.set(key,o)}}else o=Lb(i);let r=e.get(o.id);');
// Only the Set size is displayed. A local calendar date is an exact unique
// key even over daylight-saving transitions, without formatting every row.
replaceSection('let g=new Date(i.timestampMs),f=', 'r._activeDays.add(f)',
 'calendar.setTime(i.timestampMs);let f=(calendar.getFullYear()*12+calendar.getMonth())*32+calendar.getDate();');

// Currency and token units are read once for each render. Keep only the
// locale-independent formatter instances, never a saved copy of preferences.
patch('function iv(t){let e=()=>Uf,',
 'function iv(t){let compactFormat,exactFormat;const tableFormats=opts=>({s:value=>s(value,opts),c:value=>c(value,opts)});let e=()=>Uf,');
patch('s=d=>{if(d==null||!Number.isFinite(Number(d)))return"-";let h=Number(d),b=t.options?.()||{};',
 's=(d,opts)=>{if(d==null||!Number.isFinite(Number(d)))return"-";let h=Number(d),b=opts||t.options?.()||{};');
patch('return h.toLocaleString("en-US",{maximumFractionDigits:2})',
 'return(exactFormat??=new Intl.NumberFormat("en-US",{maximumFractionDigits:2})).format(h)');
patch('return new Intl.NumberFormat("en-US",{notation:"compact",maximumFractionDigits:2}).format(h)',
 'return(compactFormat??=new Intl.NumberFormat("en-US",{notation:"compact",maximumFractionDigits:2})).format(h)');
patch('c=d=>{if(d==null||!Number.isFinite(Number(d)))return"-";let h=o(),b=i[h]',
 'c=(d,opts)=>{if(d==null||!Number.isFinite(Number(d)))return"-";let h=opts?(Object.hasOwn(i,opts.currency)?opts.currency:"USD"):o(),b=i[h]');
patch('pn=kt?$f():null,Fa=[','pn=kt?$f():null,{s,c}=tableFormats(T),Fa=[');
patch('return l(fv,{errors:h});let ua=', 'return l(fv,{errors:h});let {s,c}=tableFormats(he),ua=');

// Preserve catalog order, first price wins and all peer flags, even when
// two model aliases point to the same price row.
function priceIndex(rates,efforts){
 const byName=new Map(),peers=new Set();
 for(const row of rates){
  if(!byName.has(row.model))byName.set(row.model,row);
  if(row.peerReference)peers.add(row.model);
 }
 const names=new Set();
 for(const name of byName.keys())if(!efforts.size||efforts.has(name)||peers.has(name))names.add(name);
 for(const name of efforts.keys())names.add(name);
 return {byName,names:[...names]};
}
patch('function zv({dashboard:d}){',priceIndex.toString()+'function zv({dashboard:d}){');
patch('F=R.map(tt=>tt.model),ft=_.size>0?[...new Set([...F.filter(tt=>_.has(tt)||R.some(rate=>rate.model===tt&&rate.peerReference)),..._.keys()])]:[...new Set(F)]',
 '{byName:rateIndex,names:ft}=priceIndex(R,_)');
patch('R.find(pt=>pt.model===tt)','rateIndex.get(tt)');
patch('R.find(zt=>zt.model===tt)','rateIndex.get(tt)');
// Cache the event search/filter data by the same request array as the upstream table.
const eventStart=s.indexOf('if(!z){let M=new Set,Bt=new Map,Gt=typeof Ht.classifyModelRouting');
const eventEnd=s.indexOf('let{models:_,anomalies:Z}=z',eventStart);
if(eventStart<0||eventEnd<eventStart||eventEnd-eventStart>3000)throw Error('Unexpected event index');
const indexRows=s.slice(eventStart,eventEnd);
// Keep the compact source/account/device facts alongside the existing event
// index. In particular, the error picker must also list sources that appear
// only on successful rows, without copying every request into the error list.
function eventHelpers(source){
 const errorLists=new WeakMap(),sourceSets=new WeakMap();
 function projectId(row,ids,lookup){
  const value=row?.projectPath;
  if(typeof value!=='string'||value!==row.projectName)return lookup(row);
  if(!ids.has(value))ids.set(value,lookup(row));
  return ids.get(value);
 }
 function errorsFor(rows){
  let value=errorLists.get(rows);
  if(!value){
   value=rows.filter(row=>row?.error&&String(row.error).trim());
   for(let i=1;i<value.length;i++){
    if((value[i].timestampMs||0)>(value[i-1].timestampMs||0)){
     value.sort((a,b)=>(b.timestampMs||0)-(a.timestampMs||0));
     break;
    }
   }
   errorLists.set(rows,value);
  }
  return value;
 }
 function sources(rows){
  let result=sourceSets.get(rows);
  if(!result){
   result=new Set;
   for(const row of rows)result.add(source(row));
   sourceSets.set(rows,result);
  }
  return result;
 }
 // One hit per mounted table. Discard the previous query and result on the
 // next edit, snapshot replacement or unmount. No persisted query history.
 function createFilter(){
  let last,filtered;
  return (keys,run)=>{
   if(last&&keys.every((v,i)=>Object.is(v,last[i])))return filtered;
   filtered=run();last=keys;return filtered;
  };
 }
 return {errorsFor,sources,sourceSets,createFilter,projectId};
}
const extendedIndex=indexRows
 .replace('if(!z){let M=new Set','if(!z){const accounts=new Set,devices=new Map,sources=new Set;let unattributed=false;let M=new Set')
 .replace('se[Ya]={email:ai', 'if(ai)accounts.add(ai);else unattributed=true;sources.add(hn);if(Ve?.deviceId&&!devices.has(Ve.deviceId))devices.set(Ve.deviceId,Ve);se[Ya]={email:ai')
 .replace('z={models:[...M]', 'eventTools.sourceSets.set(T,sources);z={accounts,devices:[...devices.values()],unattributed,sources,projects:new Map,models:[...M]');
if(!extendedIndex.includes('accounts.add(ai)')||!extendedIndex.includes('sourceSets.set(T,sources)')||!extendedIndex.includes('const accounts=new Set'))throw Error('Unexpected event metadata');
patch('function vv({dashboard:d,errors:h=!1,initialFilter:b=null}){',
 'const eventTools=('+eventHelpers.toString()+')($o);t.prepareEvents=(T,h=false)=>{let z=Kf.get(T);'+extendedIndex+'return z};function vv({dashboard:d,errors:h=!1,initialFilter:b=null}){');
patch('z=Kf.get(T);'+indexRows+'let{models:_,anomalies:Z}=z','z=t.prepareEvents(T,h),filterEvents=_a(eventTools.createFilter,[T]);let{models:_,anomalies:Z}=z');
patch('T=_a(()=>h?[...(d?.errors||[]).filter(', 'T=_a(()=>h&&!q?.errors?.length?eventTools.errorsFor(d?.errors||f):h?[...(d?.errors||[]).filter(');
patch('Lt=Zf(d,T,qt),Vt=T.some(M=>!String(M?.accountEmail||"").trim())',
 'Lt=Zf(d,z.accounts,qt,!0),Vt=z.unattributed');
patch('ge=!!(qt&&T.some(M=>String(M?.accountEmail||"").trim().toLowerCase()===qt))','ge=!!(qt&&z.accounts.has(qt))');
patch('Ct=Bf(d,T),oe=!wt','Ct=Bf(d,z.devices),oe=!wt');
patch('Yf(h?[...T,...d?.requests||[]]:T)','Yf(h?new Set([...z.sources,...eventTools.sources(d?.requests||f)]):z.sources)');
patch('Ht.summarizeProjects(T).find(M=>M.id===J)','globalThis.__ptCache.projects(T).find(M=>M.id===J)');
patch('hn=!J||Lr(M)===J','hn=!J||eventTools.projectId(M,z.projects,Lr)===J');
patch('Ht.annotateModelRoutingSwitches(T,{accountTimeline:d?.accountSwitchTimestamps||[]})',
 'globalThis.__ptCache.routing(T)');
patch('let Qe=T.filter((M,Bt)=>{let{email:Gt,source:Ke,routing:se}=z.rows[Bt]',
 'let Qe=filterEvents([Jt,ha,nt,J,mt,F,Nt,h,at,rt,ba,q?.conversationId,Z,R],()=>Jt==="all"&&ha==="all"&&nt==="all"&&!J&&!mt&&F==="all"&&!Nt&&(h||at==="all")&&rt==="all"&&!ba?T:T.filter((M,Bt)=>{let{email:Gt,source:Ke,routing:se}=z.rows[Bt]');
patch('(!ba||z.searches[Bt].includes(ba))}),pn=',
 '(!ba||searchText(M,Bt).includes(ba))})),pn=');
// Allocate normalized search text only for rows that passed the other
// predicates. Leave the upstream concatenation and substring match intact.
patch('ba&&!z.searches&&(z.searches=T.map((M,Bt)=>{let{email:Gt,source:Ke,routing:se,compaction:Ya}=z.rows[Bt];return',
 'if(ba&&!z.searches)z.searches=new Array(T.length);const searchText=(M,Bt)=>{if(z.searches[Bt]!==undefined)return z.searches[Bt];let{email:Gt,source:Ke,routing:se,compaction:Ya}=z.rows[Bt];return z.searches[Bt]=');
patch('.toLowerCase()}));let Qe=filterEvents(','.toLowerCase()};let Qe=filterEvents(');
// Let the first viewport paint and then complete the 50-row page. A bounded
// fallback also covers suspended frames and hidden or reduced-motion hosts.
function finishViewport(finish){
 let raf,timer,done=false;
 function complete(){
  if(done)return;
  done=true;
  if(raf!=null)globalThis.cancelAnimationFrame?.(raf);
  finish(false);
 }
 timer=setTimeout(complete,80);
 raf=globalThis.requestAnimationFrame?.(()=>{
  if(done)return;
  clearTimeout(timer);
  timer=setTimeout(complete,0);
 });
 return ()=>{done=true;clearTimeout(timer);if(raf!=null)globalThis.cancelAnimationFrame?.(raf)};
}
patch('function vv({dashboard:d,errors:h=!1,initialFilter:b=null}){let q=t.state()',
 finishViewport.toString()+'function vv({dashboard:d,errors:h=!1,initialFilter:b=null}){const [pendingRows,finishRows]=B.useState(true);B.useEffect(()=>finishViewport(finishRows),[]);let q=t.state()');
patch('...Qe.slice(0,kt).map((M,Bt)=>{let Gt=h?null:Z.get(M.id)',
 '...Qe.slice(0,pendingRows&&kt===50?Math.min(kt,Math.max(14,Math.ceil(innerHeight/40))):kt).map((M,Bt)=>{let Gt=h?null:Z.get(M.id)');
// Keep only the latest overview mounted while its records and controls are unchanged.
// Returning to the tab then restores the graph, filters and scroll position directly.
function useOverview(B,rows,tab,options){
 const last=B.useRef(null),key=JSON.stringify(options);
 const prior=last.current;
 const reusable=prior&&prior.node&&prior.rows===rows&&prior.key===key;
 let visible;
 B.useLayoutEffect(()=>{
  if(tab===0)last.current={rows,key,node:visible};
  else if(!reusable)last.current=null;
 });
 return node=>{
  if(tab===0)visible=reusable?prior.node:node;
  else if(reusable)visible=B.cloneElement(prior.node,{hidden:true,'aria-hidden':true,style:{display:'none'}});
  return [visible,tab===0?null:node];
 };
}
patch('let et=$n(),Y=["overview"', 'let et=$n(),viewEpoch=globalThis.__ptSuite?.historyEpoch?.()||0,keepOverview=('+useOverview.toString()+')(B,A,w,{...et,viewEpoch}),Y=["overview"');
patch('lt.default.createElement(p,{dashboard:A,onDrillDown:', 'lt.default.createElement(p,{key:viewEpoch,dashboard:A,onDrillDown:');
patch('lt.default.createElement("div",{className:"pt-content",key:Y,','keepOverview(lt.default.createElement("div",{className:"pt-content",key:Y,');
patch('initialFilter:U})))))}let y=x=>i.render','initialFilter:U}))))))}let y=x=>i.render');
patch('globalThis.__ptReact=', 'globalThis.__ptRuntime=Object.freeze({React:B,createRoot:Fc.createRoot,tips:nm,tokensCss:uu,tooltipCss:ru,icons:fu,stats:Ht,price:pu,cost:lm,menu:[km,Tm,Sm,Nm]});globalThis.__ptReact=');
patch('w>2?lt.default.createElement(r,{data:x,dash:A,page:w,action:a,prices:E,Pricing:v,QuotaBurnCard:k,Select:C})',
 'w===5&&globalThis.__ptSuite?globalThis.__ptSuite.settings():w>2?lt.default.createElement(r,{data:x,dash:A,page:w,action:a,prices:E,Pricing:v,QuotaBurnCard:k,Select:C})');
patch('lt.default.createElement(s,{testId:"agy-refresh-dashboard"', 'globalThis.__ptSuite?.tools(),lt.default.createElement(s,{testId:"agy-refresh-dashboard"');
patch('"data-motion":et.motion','"data-motion":et.enabled!==false&&et.motion');
patch('var Rf='+JSON.stringify(prefs),'globalThis.__ptLegacyOptions='+JSON.stringify(groups)+';globalThis.__ptBasePrefs='+JSON.stringify(prefs)+';var Rf='+JSON.stringify(prefs));
patch('dt=t=>t,m=t=>t,fe=', 'dt=t=>globalThis.__ptSuite?.tr(t)??t,m=(t,a)=>globalThis.__ptSuite?.tr(t,a)??t,fe=');
patch('items:[["0","概览"],["1","请求事件"],["2","错误事件"],["4","价格"],["5","设置"]]', 'items:[["0","概览"],["1","请求事件"],["2","错误事件"],["3","额度"],["4","价格"],["5","设置"]].map(([k,v])=>[k,dt(v)])');
patch('items:[["current","当前对话"],["weeklyQuota","本次周期"],["7d","近 7 天"],...dv(!0).slice(1)]','items:[["current",dt("当前对话")],["weeklyQuota",dt("本次周期")],["7d",dt("近 7 天")],...dv(!0).slice(1)]');
// Counts are exact even when the duration comes from the local event timestamps.
patch('M.tps==null?"-":`${M.tps} tok/s`','M.tps==null?"-":`${M.speedEstimated?"≈":""}${M.tps} tok/s`');
patch('M.durationMs!=null?`${(M.durationMs/1e3).toFixed(1)}s`','M.durationMs>0?`${(M.durationMs/1e3).toFixed(1)}s`');
patch('w===3?lt.default.createElement(u,null):w===4?', 'w===3?globalThis.__ptSuite.quotaPage():w===4?');
const minified=s.indexOf('w===6?lt.default.createElement(Mm,null):w===3?');
const leaf='lt.default.createElement(g,{dashboard:eventRows,errors:w===2,initialFilter:U})';
patch('lt.default.createElement(g,{dashboard:A,errors:w===2,initialFilter:U})',leaf);
const leafEnd=s.indexOf(leaf,minified);
if(minified<0||leafEnd<minified||leafEnd-minified>1000)throw Error('Unexpected tab switch');
const body=s.slice(minified,leafEnd+leaf.length);
const switchPoint='[w];return lt.default.createElement(lt.default.Fragment,null,lt.default.createElement("style",null,Ef+ru+uu+wu+rv+lu+cu)';
patch(switchPoint,'[w];if(globalThis.__ptSuite?.isQuick())return globalThis.__ptSuite.quickView(Y,'+body+',Ef+ru+uu+wu+rv+lu+cu);return lt.default.createElement(lt.default.Fragment,null,lt.default.createElement("style",null,Ef+ru+uu+wu+rv+lu+cu)');
fs.writeFileSync(join(pkg,'management.js'),s);
fs.writeFileSync(join(pkg,'defaults.json'),JSON.stringify(prefs));
console.log('Verified renderer input',hash,'adapted bytes',Buffer.byteLength(s));

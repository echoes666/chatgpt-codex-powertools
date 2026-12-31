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
const prefs={enabled:true,systemFont:false,motion:true,speed:true,icons:false,mono:false,subagentTelemetry:true,tokenUnit:"auto",compact:false,theme:"system",days:1,interval:30,estimate:true,cli:true,mask:true,diagnostics:false,sidebar:true,showActivity:true,activityColor:"chatgpt",beamSpeed:100,beamThickness:100,defaultPage:"today",includeChildren:true};
const groups=[
 ["general","常规与外观","enabled","启用 Powertools","控制输入框指标，保留侧栏入口。"],
 ["general","常规与外观","theme","面板外观","跟随桌面应用，或选择浅色、深色。",[["system","跟随应用"],["light","浅色"],["dark","深色"]]],
 ["general","常规与外观","systemFont","本地字体","使用系统字体，关闭时使用原版 Google Sans Flex。"],
 ["general","常规与外观","compact","紧凑排版","缩短表格行高和卡片间距。"],
 ["general","常规与外观","defaultPage","默认时间范围","下次打开概览时生效。",[["current","当前对话"],["weeklyQuota","本次周期"],["today","今天"],["24h","最近 24 小时"],["7d","近 7 天"],["week","本周"],["month","本月"],["30d","最近 30 天"]]],
 ["beams","动效与侧栏","motion","界面动效","标签切换、指示器和悬停反馈。"],
 ["beams","动效与侧栏","sidebar","显示侧栏入口名称","关闭后只显示调节图标。"],
 ["beams","动效与侧栏","showActivity","工作时输入框流光","生成回复时，流光沿输入框的圆角边缘移动。"],
 ["beams","动效与侧栏","activityColor","流光配色","跟随输入框明暗和发送按钮颜色。中性主题使用银白或石墨灰。",[["chatgpt","跟随 ChatGPT"],["gemini","原版渐变"],["blue","主题蓝"],["aurora","极光"],["purple","霓虹"],["rainbow","炫彩"]]],
 ["beams","动效与侧栏","beamSpeed","流光速度","100% 时每 2.8 秒环绕一圈。",[25,50,75,100,125,150,175,200].map(n=>[n,n+"%"])],
 ["beams","动效与侧栏","beamThickness","流光粗细","同步调整边缘线条和光晕宽度。",[25,50,75,100,125,150,175,200].map(n=>[n,n+"%"])],
 ["features","统计与增强","cli","合并统计 Codex CLI 用量","在概览和事件中加入同一档案的命令行请求。"],
 ["features","统计与增强","includeChildren","合并统计子任务","按独立请求去重，在来源中可单独筛选。"],
 ["features","统计与增强","tokenUnit","Token 计数单位","概览和工具栏的计数单位。",[["auto","K / M / B"],["zh","万 / 亿"],["exact","面板精确数值"]]],
 ["features","统计与增强","speed","速度与统计","在输入框显示输出速度。"],
 ["features","统计与增强","mono","底栏指标样式","选择单色时，输入框流光也使用中性灰阶。",[[false,"语义彩色"],[true,"单色"]]],
 ["features","统计与增强","icons","仅显示图标","隐藏底栏内联数字，悬停查看详情。"],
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
replaceSection('let Ut=!1;pt("\\u5173\\u4E8E','let rt=l("div",{className:"pt-settings-nav"','let Ut=!1;pt("关于 版本 Powertools Codex")&&Tt.push(l("section",{key:"about",className:"pt-pref-group"},l("h3",null,"关于"),l("div",{className:"pt-codex-setting"},l("div",{className:"pt-row"},"Codex PowerTools 0.6.1 · citizenll / Agy Powertools","本地适配版"))));');

patch('items:dv(!1).filter(([N])=>!["all","weeklyQuota"].includes(N))','items:[["current","当前对话"],["weeklyQuota","本次周期"],["7d","近 7 天"],...dv(!0).slice(1)]');
patch('Ht.dateRange(F,ge,{start:ft,end:mt,oldestTimestamp:At','Ht.dateRange(F,ge,{localCycle:t.localCycle?.(),start:ft,end:mt,oldestTimestamp:At');
// Codex usage timestamps are completions. The AGY window matcher would add the
// duration to them a second time. Use a half-open interval on local completion times.
patch('if(t==="weeklyQuota")return jb({...a,now:e});',
 'if(t==="weeklyQuota"){const c=a.localCycle;return c&&c.start<=e&&e<c.resetAt?{start:c.start,end:Math.min(e+1,c.resetAt),resetTimeMs:c.resetAt,status:"active",activePools:[{label:"Codex",startMs:c.start,resetTimeMs:c.resetAt}]}:{start:e,end:e,status:"unavailable",activePools:[]}}');
patch('hn=F==="weeklyQuota"?Ve:', 'hn=F==="weeklyQuota"?(W.status==="active"?Ve:"等待本次周期记录"):');
patch('onChange:N=>{ha(N),','onChange:N=>{if(N===F)return;ha(N),');
patch('N!=="custom"&&t.change?.({overviewRange:N})','t.change?.({overviewRange:N})');
patch('if(t==="30d")i.setDate(i.getDate()-29);','if(t==="7d")i.setDate(i.getDate()-6);else if(t==="current")return{start:Number.isFinite(a.oldestTimestamp)?a.oldestTimestamp:0,end:e};else if(t==="30d")i.setDate(i.getDate()-29);');
patch('if(b.tokenUnit==="zh")','if(b.tokenUnit==="exact")return h.toLocaleString("en-US",{maximumFractionDigits:2});if(b.tokenUnit==="zh")');
const root=s.indexOf('globalThis.__ptReact=');
replaceSection('function j({start:d,end:h,onChange:b}){','function et({label:d,children:h}){','function j({start:d,end:h,onChange:b}){const end=new Date(),max=[end.getFullYear(),String(end.getMonth()+1).padStart(2,"0"),String(end.getDate()).padStart(2,"0")].join("-");return l("div",{className:"pt-toolbar","data-testid":"agy-date-range"},l("input",{type:"date",className:"pt-field","aria-label":"开始日期",value:d,max,onChange:q=>{if(q.target.value)b(q.target.value,h)}}),"–",l("input",{type:"date",className:"pt-field","aria-label":"结束日期",value:h,max,onChange:q=>{if(q.target.value)b(d,q.target.value)}}))}');
if(root<0)throw Error('no root in adapter');
replaceSection('items:["\\u6982\\u89C8"', '}),lt.default.createElement(s,{testId:"agy-refresh-dashboard"','items:[["0","概览"],["1","请求事件"],["2","错误事件"],["4","价格"],["5","设置"]]');
patch('o.options=()=>({language:"zh-CN",overviewRange:e.preset||"today"})','o.options=()=>({...$n(),language:"zh-CN",overviewRange:globalThis.localRange||e.preset||"today",multiAccount:false})');
patch('ov(o,x.quota,()=>a("refresh",0));let O=o.capabilities();','o.localCycle=()=>x.cycle;o.state=()=>({conversationId:x.current||""});let O={};');
// The bundled prices are fixed. Look up a model's rate once per data set, not on every frame.
patch('let Q=x.rows.map(([ut,Ft,te,Te,_e,st,le,ee,Ze,Mn,ca=0,un=!1],Oo)=>{let H=pu(Ft,E);return{fast:un,',
 'const rates=new Map;let Q=x.rows.map(([ut,Ft,te,Te,_e,st,le,ee,Ze,Mn,ca=0,un=!1,src="app",latency=null,approx=false,configured=""],Oo)=>{let H=rates.get(Ft);if(!H){H=pu(Ft,E);rates.set(Ft,H)}const rate=H.long&&Te+_e>272000?H.long:H;return{fast:un,source:src,ttftMs:latency,estimated:approx,responseModel:Ft,modelEnum:configured||Ft,');
patch('costUsd:lm({model:Ft,inputTokens:Te,cacheReadTokens:_e,outputTokens:st,cacheWriteTokens:ca},[H])',
 'costUsd:rate.input==null||ca>Te||ca<0?null:((Te-ca)*rate.input+_e*rate.cache+st*rate.output)/1e6+ca*(rate.cacheWrite??rate.input)/1e6');
patch('errors:x.errors.map(([ut,Ft,te,Te,_e],st)=>({timestampMs:ut','errors:x.errors.map(([ut,Ft,te,Te,_e,src],st)=>({source:src,timestampMs:ut');
patch('["t3","T3 Code"]','["t3","其他来源"]');
patch('["acp",m("\\u5916\\u90E8 ACP","External ACP")]','["acp",m("子任务","Subagents")]');
patch('["app","App"]','["app","桌面"]');
patch('["cli","CLI"]','["cli","命令行"]');
replaceSection('se==="cli"?m("Antigravity CLI','},se==="safety"?m("','se==="cli"?"Codex 命令行":se==="acp"?"Codex 子任务":se==="app"?"Codex 桌面端":"其他本机来源"');
patch('se==="cli"?"CLI":se==="t3"?"T3 Code":se==="orca"?"Orca":se==="acp"?M.acpLabel||"ACP":"App"','se==="cli"?"CLI":se==="acp"?"子任务":se==="app"?"App":"其他"');
patch('ct("success",Ot.success,"\\u6210\\u529F"),bt,Ot.recorded','Ot.success>0&&ct("success",Ot.success,"成功"),Ot.errors>0&&bt,Ot.recorded');
patch(',"本地适配版"))));',',"  ·  本地适配版"))));');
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
patch(component+mapRows+',[x,E]);o.options=',
 'function projectRows(x,E)'+mapRows+'function D({data:x,page:w,prices:E,filter:U}){let A=globalThis.__ptCache.project(x,projectRows);o.options=');
patch('return y(e),{update:y,close:', 'return y(e),{update:y,project:projectRows,prepareEvents:o.prepareEvents,close:');
patch('ge=Date.now(),Da=_a(', 'ge=d?.asOf??Date.now(),Da=_a(');
patch('Ct=W&&(Ht.overviewSummaryRangeKey?.(me,W)??JSON.stringify(W))','Ct=W&&(W.start+"|"+W.end+"|"+W.status)');
patch('Ht.summarizeRequests(me,W,xt,{source:Vt})','globalThis.__ptCache.summary(me,W,xt,Vt)');
patch('Ht.summarizeModelVariants(ua.requests)','globalThis.__ptCache.variants(ua.requests)');
patch('rt=Ht.summarizeProjects(d.requests||[])','rt=globalThis.__ptCache.projects(d.requests||[])');
// Cache the event search/filter data by the same request array as the upstream table.
const eventStart=s.indexOf('if(!z){let M=new Set,Bt=new Map,Gt=typeof Ht.classifyModelRouting');
const eventEnd=s.indexOf('let{models:_,anomalies:Z}=z',eventStart);
if(eventStart<0||eventEnd<eventStart||eventEnd-eventStart>3000)throw Error('Unexpected event index');
const indexRows=s.slice(eventStart,eventEnd);
patch('function vv({dashboard:d,errors:h=!1,initialFilter:b=null}){',
 't.prepareEvents=(T,h=false)=>{let z=Kf.get(T);'+indexRows+'return z};function vv({dashboard:d,errors:h=!1,initialFilter:b=null}){');
patch('z=Kf.get(T);'+indexRows+'let{models:_,anomalies:Z}=z','z=t.prepareEvents(T,h);let{models:_,anomalies:Z}=z');
patch('Ht.annotateModelRoutingSwitches(T,{accountTimeline:d?.accountSwitchTimestamps||[]})',
 'globalThis.__ptCache.routing(T)');
patch('let Qe=T.filter((M,Bt)=>{let{email:Gt,source:Ke,routing:se}=z.rows[Bt]',
 'let Qe=Jt==="all"&&ha==="all"&&nt==="all"&&!J&&!mt&&F==="all"&&!Nt&&(h||at==="all")&&rt==="all"&&!ba?T:T.filter((M,Bt)=>{let{email:Gt,source:Ke,routing:se}=z.rows[Bt]');
// Show the viewport first, then finish the original 50-row page after its entrance.
patch('function vv({dashboard:d,errors:h=!1,initialFilter:b=null}){let q=t.state()',
 'function vv({dashboard:d,errors:h=!1,initialFilter:b=null}){const [pendingRows,finishRows]=B.useState(true);B.useEffect(()=>{const id=setTimeout(()=>finishRows(false),185);return()=>clearTimeout(id)},[]);let q=t.state()');
patch('...Qe.slice(0,kt).map((M,Bt)=>{let Gt=h?null:Z.get(M.id)',
 '...Qe.slice(0,pendingRows&&kt===50?Math.min(kt,Math.max(14,Math.ceil(innerHeight/40))):kt).map((M,Bt)=>{let Gt=h?null:Z.get(M.id)');
// Keep only the latest overview mounted while its records and controls are unchanged.
// Returning to the tab then restores the graph, filters and scroll position directly.
function useOverview(B,rows,tab,options){
 const last=B.useRef(null),key=JSON.stringify(options);
 const prior=last.current;
 const reusable=prior&&prior.rows===rows&&prior.key===key;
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
patch('let et=$n(),Y=["overview"', 'let et=$n(),keepOverview=('+useOverview.toString()+')(B,A,w,et),Y=["overview"');
patch('lt.default.createElement("div",{className:"pt-content",key:Y,','keepOverview(lt.default.createElement("div",{className:"pt-content",key:Y,');
patch('initialFilter:U})))))}let y=x=>i.render','initialFilter:U}))))))}let y=x=>i.render');
patch('globalThis.__ptReact=', 'globalThis.__ptRuntime=Object.freeze({React:B,createRoot:Fc.createRoot,tips:nm,tokensCss:uu,tooltipCss:ru,icons:fu,stats:Ht,price:pu,cost:lm});globalThis.__ptReact=');
fs.writeFileSync(join(pkg,'management.js'),s);
fs.writeFileSync(join(pkg,'defaults.json'),JSON.stringify(prefs));
console.log('Verified renderer input',hash,'adapted bytes',Buffer.byteLength(s));

// Adapter for the packaged citizenll PowerTools React view. No access to host DOM, credentials or network.
(()=>{
'use strict';
const bridge=window.chrome?.webview;
const host=document.getElementById('pt-page'),info=document.getElementById('status'),notice=document.getElementById('notice');
const shadow=host.attachShadow({mode:'open'});const base=document.createElement('div');base.style.cssText='margin:32px 28px;font-size:14px';base.textContent='Powertools · 正在连接本地数据…';shadow.append(base);
let page=0,preset='today',theme='dark',filter=null,data=null,view=null,prefs={},timer=null,loading=false,delayed=false,drilled=false;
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
function load(refresh=false){
 if(loading){delayed=true;return}
 loading=true; info.textContent='正在整理本机记录…';
 send('read',{preset,days:prefs.days,mask:prefs.mask!==false,estimate:prefs.estimate!==false,cli:prefs.cli!==false,children:prefs.includeChildren!==false,refresh,eventPage:!drilled&&(page===1||page===2),progress:true})
}
const customCSS=':host{display:block;box-sizing:border-box;overflow:hidden} .pt-page{min-height:0!important;height:100%!important;color:var(--foreground);background:var(--background)}.pt-content{min-height:0;overflow:auto}.pt-body{min-height:0}.pt-page[data-motion=false] *{animation:none!important;transition:none!important}:host([data-compact]) .pt-card-head{padding-top:9px!important;padding-bottom:5px!important}:host([data-compact]) .pt-table td{padding-top:5px!important;padding-bottom:5px!important}:host([data-compact]) .pt-stack{gap:9px!important}:host([data-compact]) .pt-metric{padding:10px 14px!important} .pt-usage-info{white-space:normal}';
function draw(){
 if(!data)return;
 globalThis.localRange=preset;
 const props={data,page,prices:data.prices||{},filter,preset};
 if(!view){
  view=globalThis.__ptReact(shadow,props,action);
  const extra=new CSSStyleSheet();extra.replaceSync(customCSS+String.raw`
   .pt-content,.pt-table-wrap{scrollbar-width:thin;scrollbar-color:var(--border) transparent}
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
 let suffix='';if(data.miss)suffix+='  ·  缺失 '+data.miss+' 项';
 if(data.unknownThread)suffix+='  ·  当前对话未能唯一匹配';
 if(data.unpriced)suffix+='  ·  '+data.unpriced+' 种模型未计价';
 if(page===1||page===2)suffix+=drilled?'  ·  沿用概览筛选':'  ·  最近 '+prefs.days+' 天';
 info.textContent='本机  ·  '+(data.sessions||0)+' 个会话  ·  '+new Date(data.asOf).toLocaleTimeString('zh-CN',{hour12:false})+suffix+'  ·  费用为 API 参考估算';
 requestAnimationFrame(()=>requestAnimationFrame(()=>send('drawn',{page,rows:data.rows.length})));
}
function action(kind,value){
 if(kind==='close')return send('close');
 if(kind==='refresh')return load(true);
 if(kind==='pull'){tip('按 OpenAI 公开标准 API 价格估算，美元 / 百万 Token。超过 272,000 个输入 Token 时应用适用的长上下文费率。未标价的模型跳过，不代表实际订阅或账单。点击收起。');return Promise.resolve()}
 if(kind==='check')return Promise.resolve({error:'离线适配版不自动下载或安装更新。'});
 if(kind==='days'||kind==='interval')return;
 if(kind==='range'){preset=String(value);globalThis.localRange=preset;drilled=false;filter=null;load();return}
 if(kind==='drill'){drilled=true;filter={...value,seq:Date.now()};page=value.tab==='errors'?2:1;draw();return}
 if(kind==='page'){
  const next=Number(value);if(![0,1,2,4,5].includes(next))return;
  const was=page;page=next;drilled=false;filter=null;notice.hidden=true;draw();
  if([0,1,2].includes(page)&&was!==page)load();return
 }
}
function read(msg){
 if(msg.type==='init'){
  prefs=msg.prefs;theme=msg.light?'light':'dark';preset=prefs.defaultPage||'today';globalThis.localRange=preset;save();appearance();schedule();
  data={rows:[],errors:[],catalog:[],prices:{},asOf:Date.now(),sessions:0};draw();load();return
 }
 if(msg.type==='theme'){theme=msg.light?'light':'dark';appearance();return}
 if(msg.type==='progress'){info.textContent='正在读取本机记录   '+msg.progress+' / '+msg.of;return}
 loading=false;
 if(delayed){delayed=false;load();return}
 if(msg.type==='data'){data=msg;draw()}
 if(msg.type==='error'){info.textContent=msg.reason;tip(msg.reason)}
}
shadow.addEventListener('click',e=>{
 const el=e.composedPath().find(n=>n instanceof HTMLAnchorElement);
 if(!el)return;e.preventDefault();e.stopPropagation();tip('参考来源  '+el.href.replace(/^https:\/\//,'')+'  ·  外部链接已关闭。');
},true);
if(bridge)bridge.addEventListener('message',e=>read(e.data));
window.addEventListener('load',()=>send('ready'));
})();

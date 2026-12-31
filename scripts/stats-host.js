const bridge=window.chrome?.webview, send=message=>bridge?.postMessage(JSON.stringify(message));
const host=document.querySelector('#stats'),shadow=host.attachShadow({mode:'open'});
const main=document.createElement('div');main.setAttribute('data-testid','agy-stats-popup');main.className='pt-popover-card agy-metrics-menu';
main.setAttribute('role','dialog');main.setAttribute('aria-label','会话统计');
const upstream=document.createElement('style');upstream.textContent=tokensCss+tooltipCss;
const rules=document.getElementById('utility').content.textContent;const utility=document.createElement('style');utility.textContent=rules;
const style=document.createElement('link');style.rel='stylesheet';style.href='stats.css';
shadow.append(upstream,style,utility,main);
const abort=new AbortController();tips(shadow,abort.signal);
const root=createRoot(main);
let height=0,activeKey='',seq=0,scale=0;
function measure(){
 const r=main.getBoundingClientRect();
 const next=Math.ceil(r.height);
 if(next>64&&(next!==height||scale!==devicePixelRatio)){height=next;scale=devicePixelRatio;send({action:'height',height:next,scale})}
}
const observe=new ResizeObserver(measure);observe.observe(main);
window.addEventListener('resize',measure);
function Session({data}){
 R.useLayoutEffect(()=>{
  measure();
  send({action:'statsPainted',page:0,rows:data.requests.length});
 },[data]);
 return h(SessionStatsDetails,{data});
}
function display(msg){
 if(msg.type==='prefs'){options={...options,...msg.prefs,language:'zh-CN'};applyTheme(msg);return}
 if(msg.type==='theme'){applyTheme(msg);return}
 if(msg.type==='reset'){host.scrollTop=0;seq++;height=0;root.render(null);return;}
 if(msg.type!=='sample')return;
 const v=msg.data;
 if(!v)return;
 subagentList.length=0;subagentStats.clear();
 for(let i=0;i<(v.agents||[]).length;i++){const id='local-'+i;subagentList.push({id});subagentStats.set(id,v.agents[i]);}
 const data={...v,conversationId:'local'};
 if(msg.openId!==activeKey){activeKey=msg.openId;seq++;host.scrollTop=0;}
 root.render(h(Session,{data,key:seq}));
}
function applyTheme(msg){
 host.toggleAttribute('data-motion',options.motion!==false);
 document.documentElement.style.colorScheme=options.theme==='light'?'light':options.theme==='dark'?'dark':msg.light?'light':'dark';
 host.toggleAttribute('data-native',!!options.systemFont);host.toggleAttribute('data-compact',!!options.compact);
}
bridge?.addEventListener('message',e=>display(e.data));
document.addEventListener('keydown',e=>{if(e.key==='Escape')send({action:'close'})});
window.addEventListener('error',()=>send({action:'fault'}));
window.addEventListener('load',()=>send({action:'ready'}));

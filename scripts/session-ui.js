// Session tools are loaded only on user selection inside the local management view.
const stack=(...children)=>h('div',{className:'pt-vstack'},...children);
const line=(...children)=>h('div',{className:'pt-hstack'},...children);
const small=s=>h('span',{className:'pt-muted'},s);
const grow=()=>h('span',{className:'pt-grow'});
const box=(title,...children)=>h('section',{className:'pt-box'},title&&h('h3',null,t(title)),...children);
const field=(value,setValue,props={})=>h('input',{type:'text',value,spellCheck:false,autoComplete:'off',onChange:e=>setValue(e.target.value),...props});
const choice=(value,setValue,items,props={})=>h('select',{...props,value,onChange:e=>setValue(e.target.value)},...items.map(([k,label])=>h('option',{key:k,value:k},t(label))));
const alert=text=>h('div',{role:'alert',className:'pt-alert-text'},text);
const badge=(key,label)=>h('span',{className:'pt-date',key},label);
const option=(testId,label,handler)=>cmd(label,handler,'',{'data-testid':testId});
const exceedsCopyLimit=value=>value.length>250000||JSON.stringify(value).length>1048000;
const copy=value=>act(async()=>{
 if(typeof value!=='string'||!value.trim())throw Error(errorText.EMPTY_TEXT);
 if(exceedsCopyLimit(value))throw Error(errorText.TOO_LONG||'文本超过复制上限。');
 await invoke('copy',value);note('已复制到剪贴板');
});
function useData(op,body={},interval=0,exact=false){
 if(settings.enabled===false)interval=0;
 const [state,set]=R.useState({data:null,busy:true,error:''});
 const [nonce,renew]=R.useReducer(x=>x+1,0);
 const key=JSON.stringify(body);
 R.useEffect(()=>{
  let active=true,loading=false;
  const load=async()=>{
   if(!active||loading)return;
   loading=true;set(old=>({...old,busy:true,error:''}));
   try{
    const next=await invoke(op,body);
    if(active)set({key,data:next,busy:false,error:''});
   }catch(e){if(active)set({key,data:null,busy:false,error:e.message})}
   finally{loading=false}
  };
  load();
  const timer=interval?setInterval(()=>{if(!document.hidden)load()},interval):null;
  return()=>{active=false;clearInterval(timer)};
 },[op,key,interval,nonce]);
 return exact&&state.key!==key?{data:null,busy:true,error:'',refresh:renew}:{...state,refresh:renew};
}
function Guard({state,children,alternative=null}){
 if(state.error)return stack(alert(state.error),alternative,cmd('刷新',state.refresh,'refresh'));
 if(!state.data)return small('正在读取本机记录…');
 return children(state.data);
}
function Confirm({label,confirm,action,disabled=false,id,icon,scope}){
 const [armed,prepare]=R.useState(null);
 const [busy,working]=R.useState(false);
 const grant=R.useRef(null);
 // Keep the approved inputs only in this component. Never put source text into a DOM or React key.
 const inputs=[label,confirm,id,...(scope||[action])];
 const valid=armed&&!disabled&&!busy&&armed.length===inputs.length&&armed.every((value,i)=>Object.is(value,inputs[i]));
 R.useLayoutEffect(()=>{
  grant.current=valid?armed:null;
  if(armed&&!valid)prepare(null);
  return()=>{grant.current=null};
 });
 const run=()=>act(async()=>{
  if(!valid||grant.current!==armed)return;
  grant.current=null;prepare(null);working(true);
  try{await action()}finally{working(false)}
 });
 if(valid)return h('div',{className:'pt-alert-text'},stack(small(confirm),line(cmd('取消',()=>{grant.current=null;prepare(null)}),cmd('确认',run,'',{className:'pt-command pt-action',disabled:busy||disabled,'data-testid':id&&id+'-confirm'}))));
 return cmd(busy?'处理中…':label,()=>{if(!disabled&&!busy)prepare(inputs)},icon||'',{disabled:disabled||busy,'data-testid':id});
}
function metricRing(value,caption,detail,percentOfTotal=true){
 const known=Number.isFinite(value),pct=known?Math.max(0,Math.min(100,value)):0;
 const color=!known?'var(--border)':percentOfTotal?(pct>=95?'#e47169':pct>=80?'#dda33c':'var(--primary)'):(pct<20?'#e47169':pct<50?'#dda33c':'var(--success,#13b57d)');
 return line(h('div',{className:'pt-gauge'},h('svg',{viewBox:'0 0 68 68','aria-hidden':true},
  h('circle',{cx:34,cy:34,r:29,fill:'none',stroke:'var(--border)',strokeWidth:5}),
  h('circle',{cx:34,cy:34,r:29,fill:'none',stroke:color,strokeWidth:5,pathLength:100,strokeDasharray:pct+' 100',strokeLinecap:'round',transform:'rotate(-90 34 34)'})),known?Math.round(pct)+'%':'—'),
  h('div',{className:'pt-grow'},h('strong',null,caption),h('div',null,small(detail))));
}
function currentPeriods(rate){
 const now=Date.now();
 return [rate?.primary,rate?.secondary].filter(x=>x&&(x.mins===300||x.mins===10080)&&
  Number.isSafeInteger(x.reset)&&x.reset>now&&Number.isFinite(x.remaining)&&x.remaining>=0&&x.remaining<=100);
}
function UsageDetails({data,context=true,quota=true}){
 const c=data.context,q=data.rate;
 const periods=currentPeriods(q).sort((a,b)=>a.mins-b.mins);
 return stack(context&&box('上下文',c?stack(
  metricRing(100*c.used/c.window,'最近一次上下文估计',format(c.used)+' / '+format(c.window)+' Token'),
  line(small('输入 '+format(c.input)),small('缓存读取 '+format(c.cached)),small('输出 '+format(c.output)),small('推理 '+format(c.reasoning))),
  small('按最近一条模型窗口与请求用量估计，客户端压缩后可能有差异。')):small('此会话尚无可核实的上下文窗口记录。')),
  quota&&box('额度',periods.length?stack(...periods.map(r=>metricRing(r.remaining,r.mins===10080?'本周剩余':'5 小时剩余',clock(r.reset)+' 重置',false)),
   small((Number.isFinite(q.at)?'本机记录时间 '+clock(q.at)+'，':'')+'以客户端原生额度入口为准。')):small('尚未读取到有效周期，未显示推测值。')));
}
function Quota(){
 const data=useData('metrics',{context:true,quota:true});
 return stack(line(cmd('刷新',data.refresh,'refresh'),grow(),small('仅在本页查看')),h(Guard,{state:data},result=>h(UsageDetails,{data:result})));
}
const stateLabel=x=>t(({idle:'空闲',complete:'已完成',waiting:'等待确认',running:'进行中',error:'错误',stopped:'已停止'})[x]||'—');
function statusDot(status){
 return h('span',{className:'pt-signal '+status,title:t(stateLabel(status))});
}
function monthDay(time){
 const date=new Date(time);
 return Number.isFinite(date.getTime())?[date.getMonth()+1,date.getDate()].map(v=>String(v).padStart(2,'0')).join('-'):'';
}
// BEGIN SIDEBAR TONAL STOPS
// Shared with the transparent sidebar. Only colors and public display options
// enter this mapper. The original six CSS positions sample the five native stops.
function sidebarTones(palette,activityColor,colors,dark){
 const selected=palette==='sync'?activityColor:palette;
 const name=selected==='rainbow'?'colorful':selected==='purple'?'neon':selected==='blue'?'accent':
  ['gemini','aurora','neon','colorful','accent','quota'].includes(selected)?selected:'chatgpt';
 const native=name==='chatgpt';
 const vars={};
 if(native){
  const valid=Array.isArray(colors)&&colors.length===5&&colors.every(row=>Array.isArray(row)&&row.length===4&&row.every(v=>Number.isFinite(v)&&v>=0&&v<=1));
  if(!valid){
   // Mirror BeamPalette.Stops on its standard unaccented composer backgrounds.
   const bg=dark?54:255,ink=dark?255:13,peak=Math.round(bg+(ink-bg)*(dark?.84:.77));
   const opacity=dark?[.20,.39,.46,.41,.20]:[.22,.45,.54,.47,.22];
   colors=[.45,.79,1,.84,.52].map((amount,i)=>{
    const gray=Math.round(bg+(peak-bg)*amount)/255;
    return [gray,gray,gray,opacity[i]];
   });
  }
  for(let i=0;i<6;i++){
   const x=i*4/5,lo=Math.floor(x),hi=Math.min(4,lo+1);
   const rgba=colors[lo].map((v,j)=>v+(colors[hi][j]-v)*(x-lo));
   const rgb=rgba.slice(0,3).map(v=>Math.round(v*255)).join(',');
   vars['--agy-stop-'+i]='rgba('+rgb+','+Number(rgba[3].toFixed(4))+')';
   // A thin CSS rim needs more coverage than its blurred glow.
   vars['--pt-side-edge-'+i]='rgba('+rgb+',0.98)';
  }
 }
 return {name,cssPalette:native?'accent':name,vars};
}
const sidebarToneCss='[data-palette="chatgpt"][data-agy-sb-running="true"] .agy-sb-beam-border{'+
 Array.from({length:6},(_,i)=>'--agy-stop-'+i+':var(--pt-side-edge-'+i+')').join(';')+'}'+
 '[data-palette="chatgpt"][data-agy-sb-state="waiting"] .agy-sb-beam-glow{opacity:.68}'+
 '[data-palette="chatgpt"][data-agy-sb-running="true"] .agy-sb-slide{filter:none!important}'+
 '[data-palette="chatgpt"][data-effect^="pulse-"] .agy-sb-edge{filter:none!important}';
// END SIDEBAR TONAL STOPS
function Monitor(){
 const [archived,archive]=R.useState(false),[only,filter]=R.useState(false),[query,setQuery]=R.useState(''),[term,search]=R.useState('');
 const [onlyNew,setNew]=R.useState(false);
 const [fold,toggle]=R.useState({}),[expanded,more]=R.useState([]),[offset,page]=R.useState(0);
 const list=useData('threads',{monitor:true,mask:settings.mask,archived,onlyActive:only,query:term,limit:extra.projectLimit,expanded,offset},settings.interval?5200:0);
 const night=settings.theme==='dark'||settings.theme==='system'&&dark;
 const tones=sidebarTones(extra.sidebarPalette,settings.activityColor,globalThis.__ptSuite?.sidebarColors?.(),night);
 const quota=tones.name==='quota';
 const status=useData(quota?'metrics':'info',quota?{quota:true}:{},quota&&settings.interval?30000:0);
 const fraction=Math.min(...currentPeriods(status.data?.rate).map(x=>x.remaining));
 const tone=!Number.isFinite(fraction)?undefined:fraction<20?'critical':fraction<50?'warning':'ok';
 const active=row=>['running','waiting'].includes(row.status);
 const runningRow=(row)=>{
  const animate=settings.enabled!==false&&settings.motion&&settings.sidebarRunningBeam&&active(row);
  const openRow=()=>open('conversation',{ref:row.ref});
  return h('div',{key:row.ref,className:'pt-topic'},
    h('button',{type:'button','data-testid':'pt-chat-row','data-agy-sb-running':animate?'true':undefined,'data-agy-sb-state':animate?row.status:undefined,
     'data-palette':tones.name,'data-effect':extra.sidebarEffect,style:animate?tones.vars:undefined,
     className:'pt-line pt-thread-row '+(row.active?'selected':''),title:row.title+' · '+row.project+' · '+stateLabel(row.status),onClick:openRow},
     animate&&globalThis.__ptActivity.layer(h),row.unread?h('span',{className:'pt-signal pt-unread',title:'未读完成'}):statusDot(row.status),
     settings.sidebarTitleContext&&badge('date',monthDay(row.created)),h('span',{className:'pt-column-text'},row.title),
     row.agentCount>0&&h('span',{className:'pt-count',title:'运行中的子任务'},row.agentCount),
     h('span',{className:'pt-muted pt-thread-label'},row.archived?'已归档':stateLabel(row.status))),
    settings.sidebarRunningGroup&&active(row)&&row.agents?.length>0&&h('div',{className:'pt-agent-lines'},
      ...row.agents.map((child,i)=>h('button',{type:'button',className:'pt-line',key:i,title:stateLabel(child.status),onClick:openRow},
       statusDot(child.status),h('span',{className:'pt-column-text'},child.name+' · '+child.model),small(stateLabel(child.status))))));
 };
 function display(data){
  const groups=new Map();
  const items=data.rows.filter(r=>!onlyNew||r.unread).sort((a,b)=>Number(b.active)-Number(a.active));
  for(const row of items){
   const key=settings.sidebarRunningGroup&&active(row)?'live':row.folderKey;
   if(!groups.has(key))groups.set(key,[]);groups.get(key).push(row);
  }
  const sections=[...groups].sort(([a],[b])=>a==='live'?-1:b==='live'?1:Number(!!data.counts[b]?.pinned)-Number(!!data.counts[a]?.pinned));
  return h('div',{className:'pt-monitor pt-vstack'+(night?' is-dark':''),'data-palette':tones.name,'data-agy-sb-palette':tones.cssPalette,'data-agy-sb-style':extra.sidebarEffect,
    'data-agy-sb-quota-tone':quota?tone:undefined,style:{...tones.vars,'--agy-sb-beam-speed':extra.sidebarSpeed/100}},
   h('style',null,globalThis.__ptActivity.css+sidebarToneCss+
    '.pt-monitor[data-palette="chatgpt"] .pt-signal:is(.running,.waiting){background:var(--pt-side-edge-2)}'+
    '.pt-monitor[data-palette="chatgpt"] .pt-signal.waiting{background:transparent;box-shadow:inset 0 0 0 2px var(--pt-side-edge-2)}'),
   ...sections.map(([key,rows])=>{
    const digits=data.counts[key],expand=expanded.includes(key);
    return h('section',{key,className:'pt-box pt-section-group','data-testid':key==='live'?'pt-active-chats':'pt-folder-chats'},
      h('div',{className:'pt-folder-heading'},h('button',{type:'button',className:'pt-line pt-folder-title','aria-expanded':!fold[key],onClick:()=>toggle({...fold,[key]:!fold[key]})},
       ico(key==='live'?'monitoring':'folder'),h('strong',{className:'pt-column-text'},key==='live'?t('进行中'):rows[0].project),small(rows.length),ico(fold[key]?'chevron_right':'keyboard_arrow_down')),
      key!=='live'&&h('button',{className:'pt-plain-icon',title:digits?.pinned?'取消置顶':'置顶项目','aria-pressed':!!digits?.pinned,'data-testid':'pt-project-pin',type:'button',onClick:()=>act(async()=>{await invoke('projectPin',{ref:rows[0].ref,pinned:!digits?.pinned,confirmed:true});list.refresh()})},ico('pin',14))),
      !fold[key]&&h('div',{className:'pt-list'},...rows.map(runningRow),
       key!=='live'&&(expand||digits?.n>digits?.shown)&&cmd(expand?'收起':'再看 '+(digits.n-digits.shown)+' 个',()=>more(expand?expanded.filter(i=>i!==key):expanded.concat(key)),'',{'data-testid':'pt-more-chats'})));
   }),
   data.limited&&data.more<3000&&cmd('继续加载',()=>page(data.more)),
   !data.rows.length&&small(only?'当前没有进行中的任务。':'没有匹配的会话。'));
 }
 return stack(h('form',{className:'pt-hstack',onSubmit:e=>{e.preventDefault();search(query);page(0)}},
  field(query,setQuery,{className:'pt-grow',type:'search',placeholder:'搜索会话或项目…',onChange:e=>{setQuery(e.target.value);if(!e.target.value)search('')}}),
  cmd('',()=>{search(query);page(0)},'search',{'aria-label':'查找'})),
  line(cmd(only?'显示全部':'只看进行中',()=>{filter(!only);setNew(false)}),settings.taskbarBadge&&cmd(onlyNew?'全部':'未读',()=>{setNew(!onlyNew);filter(false)}),cmd(archived?'排除归档':'包含归档',()=>archive(!archived)),grow(),iconButton('refresh','刷新',list.refresh,'pt-monitor-refresh')),
  h(Guard,{state:list},display));
}
function prefsInterval(defaultSeconds=15){return settings.interval?Math.max(defaultSeconds,settings.interval)*1000:0}
Object.assign(errorText,{INVALID_CURSOR:'会话列表已变更，请重新搜索。',INVALID_INDEX:'轮次或工具步骤已变化，请刷新。',PREVIEW_CHANGED:'预览已过期或会话内容已变更，请重新预览。',EMPTY_TEXT:'没有可复制的文字。',COPY_FAILED:'未能写入剪贴板，请重试或另存文件。'});
function Search({refId}){return h(ScopedSearch,{key:refId||'all',refId})}
function ScopedSearch({refId}){
 const [query,setQuery]=R.useState(''),[archive,include]=R.useState(false),[commands,enable]=R.useState(!!extra.searchCommands),[current,within]=R.useState(!!refId);
 const empty={rows:[],busy:false,next:null,total:0,miss:0,error:'',term:'',scope:null};
 const [state,set]=R.useState(empty),revision=R.useRef(0),pending=R.useRef(false),input=R.useRef(null);
 R.useLayoutEffect(()=>()=>{revision.current++},[]);
 function reset(){revision.current++;pending.current=false;set(empty)}
 function clear(){reset();setQuery('');input.current?.focus()}
 async function search(more=false){
  const q=query.trim();
  if(!q||q.length>200||pending.current||(more&&(state.next==null||state.term!==q)))return;
  const prior=more?state:empty,token=++revision.current;
  pending.current=true;set({...prior,busy:true,error:''});
  try{
   const scope=current&&!refId?(await invoke('threads',{mask:true})).current:current?refId:null;
   if(token!==revision.current)return;
   if(current&&!scope)throw Error(errorText.NO_THREAD);
   if(more&&scope!==prior.scope){set({...empty,error:'当前对话已切换，请重新搜索。'});return}
   const r=await invoke('find',{query:q,archived:archive,commands,ref:scope,offset:prior.next??0});
   if(token!==revision.current)return;
   set({busy:false,error:'',term:q,scope,rows:[...prior.rows,...r.rows],next:r.next,total:prior.total+(r.scanned||0),miss:prior.miss+(r.miss||0)});
  }catch(e){
   if(token===revision.current)set({...empty,error:errorText[e.message]||e.message});
  }finally{if(token===revision.current)pending.current=false}
 }
 const check=(id,label,value,fn)=>h('label',{className:'pt-hstack'},h('input',{type:'checkbox',checked:value,'data-testid':'pt-search-'+id,onChange:e=>{reset();fn(e.target.checked)}}),label);
 function jump(r){
  const command=commands&&r.role==='命令';
  open('conversation',{ref:r.ref,index:r.index,searchHit:{ref:r.ref,index:r.index,role:r.role,excerpt:r.excerpt,term:state.term,command,
   stepAt:command?r.stepAt:null,stepIndex:command?r.stepIndex:null}});
 }
 return stack(h('form',{className:'pt-hstack',onSubmit:e=>{e.preventDefault();search()}},
  field(query,v=>{reset();setQuery(v)},{ref:input,placeholder:'检索消息、代码块或命令…',className:'pt-grow',type:'search','data-testid':'pt-fulltext-input',
   onKeyDown:e=>{if(e.key==='Escape'&&!e.isComposing){e.preventDefault();e.stopPropagation();clear()}}}),
  cmd(state.busy?'检索中…':'搜索',()=>search(),'search',{disabled:state.busy||!query.trim()||query.trim().length>200,'data-testid':'pt-fulltext-submit'}),
  cmd('清空',clear,'close',{'data-testid':'pt-fulltext-clear'})),
  line(check('current','当前对话',current,within),check('archived','包含已归档',archive,include),check('commands','包含命令',commands,enable)),
  small('仅按需读取本机当前账号的记录。搜索结果不会上传。'),
  query.trim().length>200&&alert('搜索词不能超过 200 个字符。'),
  state.error&&alert(state.error),state.term&&h('div',{className:'pt-muted',role:'status','data-testid':'pt-search-count'},
    '已检索 '+state.total+' 个会话，命中 '+state.rows.length+' 轮'+(state.miss?'，无法读取 '+state.miss+' 个会话':'')+(state.next!=null?'，还有未检索内容。':'。')),
  ...state.rows.map((r,i)=>h('button',{className:'pt-box pt-result',type:'button',key:i,'data-testid':'pt-search-result',onClick:()=>jump(r)},
   line(statusDot('complete'),h('strong',{className:'pt-column-text'},r.title),small('第 '+(r.index+1)+' 轮 · '+r.role+' · '+clock(r.at))),h('p',{className:'pt-article'},h(Marked,{value:r.excerpt,match:state.term})))),
  state.next!=null&&cmd('继续检索更早的会话',()=>search(true),'',{disabled:state.busy,'data-testid':'pt-search-next'}));
}
function Marked({value,match}){
 const loc=match?value.toLowerCase().indexOf(match.toLowerCase()):-1;
 if(loc<0)return value;
 return h(F,null,value.slice(0,loc),h('mark',null,value.slice(loc,loc+match.length)),value.slice(loc+match.length));
}
// Only public tool kinds and recorded timings enter either trail. Never forward
// command text, arguments, call IDs or private details to the upstream panel.
const publicToolKinds=new Set(['命令','MCP 工具','工具','文件修改','网页搜索','子任务','查看图像','图像生成','计划']);
const activityLabels=new Map([['update_plan','计划'],['update_steps','计划'],['exec_command','命令'],['write_stdin','命令'],
 ['apply_patch','文件修改'],['view_image','查看图像'],['web_search','网页搜索'],['spawn_agent','子任务'],['wait_agent','子任务']]);
function publicToolStep(step,index){
 const value=step?.type??step?.label,ms=step?.ms??step?.durationMs;
 const label=publicToolKinds.has(value)?value:activityLabels.get(value)||(/^mcp__/.test(String(value||''))?'MCP 工具':'工具');
 const status=['running','waiting','complete','error','stopped'].includes(step?.status)?step.status:'unknown';
 return {id:'step-'+index,label:t(label),status,durationMs:Number.isFinite(ms)&&ms>=0?ms:null};
}
const trailStatus=state=>state==='unknown'?t('状态未记录'):stateLabel(state);
function overviewProgress(data){
 const p=data.progress||{},s=data.selected;
 const latest=s&&Number.isSafeInteger(data.totalTurns)&&s.index===data.totalTurns-1;
 const fullTail=latest&&Array.isArray(s.steps)&&(s.stepOffset||0)+s.steps.length===s.tools;
 const recent=Array.isArray(p.recentActivity)?p.recentActivity:fullTail?s.steps:[];
 const recentActivity=recent.slice(-4).map(publicToolStep).map(step=>['unknown','error','waiting','stopped'].includes(step.status)?
  {...step,label:step.label+' · '+trailStatus(step.status)}:step);
 const count=Number.isSafeInteger(p.toolCount)?p.toolCount:latest&&Number.isSafeInteger(s.tools)?s.tools:recentActivity.length;
 const active=recentActivity.slice().reverse().find(x=>x.status==='running');
 const phase=p.status==='running'&&['tool','streaming','waiting','background','subagent'].includes(p.phase)&&!(p.phase==='tool'&&!active)?p.phase:'';
 return {tasks:p.tasks||[],stale:!!p.stale,status:p.status,startedAtMs:p.startedAtMs>0?p.startedAtMs:null,elapsedMs:p.elapsedMs,
  phase,phaseDetail:phase==='tool'?active?.label||'':'',recentActivity,toolCount:count,
  current:p.status==='waiting'?t('等待确认'):undefined};
}
function recordedDuration(ms){
 return !Number.isFinite(ms)||ms<0?'—':ms<1000?ms+' ms':duration(ms);
}
function ToolsForTurn({turn,hit}){
 const [override,set]=R.useState(null);
 const target=R.useRef(null);
 const index=hit?.command&&Number.isSafeInteger(hit.stepIndex)?hit.stepIndex-(turn.stepOffset||0):-1;
 const row=turn.steps[index];
 const found=!!(hit?.command&&hit.term&&row&&(hit.stepAt==null||row.at===hit.stepAt)&&row.text?.toLowerCase().includes(hit.term.toLowerCase()));
 const protect=status=>['running','waiting','stopped','error'].includes(status);
 const recent=Array.isArray(turn.recentActivity)?turn.recentActivity:[];
 const keep=protect(turn.status)||turn.steps.some(s=>protect(s.status))||recent.some(s=>protect(s.status));
 const show=keep||(override??(found||!extra.autoCollapse));
 R.useLayoutEffect(()=>{if(found&&show)target.current?.scrollIntoView?.({block:'center'})},[found,show,index,hit?.term]);
 const hasTools=turn.steps.length>0;
 const toggle=()=>{if(!keep&&hasTools)set(!show)};
 const label=turn.status==='running'||turn.status==='waiting'?t('已用'):t('用时');
 const elapsed=turn.status==='error'||!Number.isFinite(turn.ms)||turn.ms<0?t('用时未记录'):label+' '+recordedDuration(turn.ms);
 const attrs={type:'button',className:'pt-line',onClick:toggle,'aria-expanded':show,disabled:keep};
 if(!hasTools)return extra.timing?h('span',{className:'pt-muted','data-testid':'pt-turn-timing'},elapsed):null;
 const start=turn.stepOffset||0,total=turn.tools??turn.steps.length;
 return h('section',{className:'pt-tool-history','data-testid':'pt-turn-tools'},
  h('div',{className:'pt-turn-controls'},
   extra.timing&&h('button',{...attrs,'data-testid':'pt-turn-timing'},elapsed),
   h('button',{...attrs,'data-testid':'pt-tool-details'},
    ico(show?'keyboard_arrow_down':'chevron_right'),h('span',null,total+' 次工具调用')),
   keep&&small(t('保留展开')),total>turn.steps.length&&small('第 '+(start+1)+'–'+(start+turn.steps.length)+' 项')),
  show&&h('div',{className:'pt-selected-trace pt-trail','data-testid':'pt-turn-trace',role:'list','aria-label':'本轮工具轨迹'},
   ...turn.steps.map((x,i)=>{
    const position=start+i+1;
    const step=publicToolStep(recent.find(item=>item.id===position)||x,start+i),match=found&&index===i;
    return h('div',{key:step.id,className:'pt-trail-node','data-status':step.status,'data-testid':'pt-trace-item',role:'listitem',ref:match?target:null},
     h('span',{className:'pt-trail-dot-wrap','aria-hidden':'true'},h('span',{className:'pt-trail-dot'})),
     h('span',{className:'pt-trail-label'},(start+i+1)+' · '+step.label),
     match&&h('span',{'data-testid':'pt-tool-hit'},h('mark',null,hit.term)),
     small(trailStatus(step.status)),
     step.durationMs!=null&&h('span',{className:'pt-trail-dur'},recordedDuration(step.durationMs)));
   })));
}
function EditMessage({value,onCancel,refId,index,previousRef}){
 const [draft,type]=R.useState(value);
 return stack(h('textarea',{value:draft,rows:5,maxLength:180000,'data-testid':'pt-in-place-editor',onChange:e=>type(e.target.value)}),
  line(cmd('取消',onCancel,'',{'data-testid':'pt-cancel-edit'}),cmd('复制修改稿',()=>copy(draft),'content_copy'),
   cmd('在草稿中继续',()=>open('draft',{input:draft,refId,index,previousRef}),'edit',{'data-testid':'pt-edit-continue'})),
  small('原消息会保留。可以在提问前分支，再将新草稿粘贴到客户端。'));
}
function BodyText({text,sourceRef}){
 const parts=String(text||'').split(/(?:\x60){3}(?:[^\n\x60]*)\n([\s\S]*?)(?:\x60){3}/g);
 return h('div',{ref:sourceRef,className:'pt-article'},...parts.map((v,i)=>i%2?h('pre',{key:i,className:'pt-box pt-code'},h('code',null,v)):h('span',{key:i},v)));
}
function MarkdownExport({refId,onClose}){
 const [options,choose]=R.useState({progress:false,tools:false,stats:false});
 const [preview,put]=R.useState(null),[busy,working]=R.useState(''),[notice,show]=R.useState('');
 const version=R.useRef(0),locked=R.useRef(false);
 R.useLayoutEffect(()=>()=>{version.current++},[refId]);
 const reset=()=>{version.current++;locked.current=false;working('');put(null);show('')};
 const fixed=busy==='save'||busy==='copy';
 const toggle=(name,label)=>h('label',{className:'pt-hstack'},h('input',{type:'checkbox',checked:options[name],disabled:fixed,
  'data-testid':'pt-export-'+name,onChange:e=>{if(fixed)return;reset();choose({...options,[name]:e.target.checked})}}),label);
 async function run(mode){
  if(locked.current||!refId||mode!=='preview'&&(!preview||preview.version!==version.current))return;
  const token=mode==='preview'?++version.current:version.current;
  const request={ref:refId,...options};
  locked.current=true;working(mode);show('');
  if(mode!=='copy')put(null);
  try{
   if(mode==='preview'){
    const result=await invoke('markdownPreview',request);
    if(token!==version.current)return;
    if(!result?.previewId||typeof result.text!=='string'||!result.text.trim())throw Error('导出内容为空，请刷新会话。');
    put({text:result.text,previewId:result.previewId,version:token,tooLong:exceedsCopyLimit(result.text)});
   }else if(mode==='copy'){
    if(preview.tooLong)throw Error('内容超过复制上限，请另存 Markdown。');
    await invoke('copy',preview.text);
    if(token===version.current)show('已复制预览中的 Markdown。');
   }else if(mode==='save'){
    const result=await invoke('markdown',{...request,previewId:preview.previewId});
    if(token===version.current)show(result?.saved===true?'已保存 Markdown。':'未保存。请重新预览后再试。');
   }
  }catch(e){
   if(token===version.current)show((errorText[e.message]||e.message||'操作未完成')+(mode==='save'?' 请重新预览后再保存。':''));
  }finally{
   if(token===version.current){
    if(mode==='save')version.current++;
    locked.current=false;working('');
   }
  }
 }
 return h('section',{className:'pt-box','data-testid':'pt-export-panel'},stack(
  line(h('strong',null,'导出 Markdown'),grow(),cmd('关闭',()=>{reset();onClose()},'close',{disabled:fixed,'data-testid':'pt-export-close'})),
  small('导出整段对话。默认仅含提问与公开答复，工具摘要不含命令和输出正文。'),
  line(toggle('progress','公开进展'),toggle('tools','工具摘要'),toggle('stats','每轮统计')),
  line(cmd(busy==='preview'?'正在生成…':'预览 Markdown',()=>run('preview'),'visibility',{disabled:!!busy,'data-testid':'pt-export-preview'}),
   cmd('复制 Markdown',()=>run('copy'),'content_copy',{disabled:!!busy||!preview||preview.tooLong,'data-testid':'pt-export-copy'}),
   cmd('另存 Markdown',()=>run('save'),'description',{disabled:!!busy||!preview,'data-testid':'pt-export-save'})),
  notice&&h('div',{role:'status',className:'pt-muted'},notice),
  preview&&stack(small(preview.text.length+' 字符 · 会话或选项变化后请重新预览。'),
   preview.tooLong&&small('内容超过复制上限，仍可另存 Markdown。'),
   h('pre',{className:'pt-box pt-code','data-testid':'pt-export-text',tabIndex:0,style:{maxHeight:'42vh',overflow:'auto',whiteSpace:'pre-wrap',overflowWrap:'anywhere'}},preview.text))));
}
function ConversationView({data,refresh,select,hit,planOptions,updatePlan}){
 snapshot={...data,progress:overviewProgress(data)};
 const sel=data.selected,[showOutline,outline]=R.useState(extra.keepTurnOutline);
 const [rename,setRename]=R.useState(false),[title,edit]=R.useState(data.title);
 const [progress,updates]=R.useState(hit?.role==='进展'||extra.stageUpdates);
 const [editing,editUser]=R.useState(null);
 const [exporting,showExport]=R.useState(false);
 const selectedText=useTranslationSource(sel?.user||'');
 const previousRef=sel?.previousRef||'';
 const marker=R.useRef(null);
 R.useLayoutEffect(()=>{if(hit&&!hit.command)marker.current?.scrollIntoView?.({block:'center'})},[hit]);
 const list=showOutline&&h('details',{className:'pt-box pt-contents',open:true},h('summary',null,t('会话目录')+' · '+(data.totalTurns??data.outline.length)),
  h('div',{className:'pt-list pt-turns'},...data.outline.map(u=>h('button',{key:u.index,type:'button','data-testid':'pt-turn-'+u.index,className:'pt-line '+(u.index===sel?.index?'selected':''),onClick:()=>select(u.index)},
   badge('no',String(u.index+1).padStart(2,'0')),h('span',{className:'pt-column-text'},u.title),extra.timing&&small(duration(u.ms))))));
 const all=sel?.agent||[],messages=all.filter(m=>progress||m.phase==='answer');
 return h('div',{className:'pt-reader'+(list?' pt-reader-rail':'')},list,stack(line(cmd('会话监控',()=>open('monitor'),'monitoring'),cmd('搜索',()=>open('search',{refId:data.ref}),'search'),grow(),cmd('刷新',refresh,'refresh')),
  box(null,stack(line(h('h2',{className:'pt-column-text'},data.title),iconButton('edit','重命名',()=>setRename(!rename),'pt-rename'),iconButton('translate','翻译标题',()=>open('languageTools',{input:data.title,sourceRef:data.ref,titleInput:true}),'pt-title-translate')),
  line(small(data.project),small(data.model),small((data.totalTurns??data.outline.length)+' 轮')),
  rename&&stack(field(title,edit,{maxLength:96}),h(Confirm,{scope:[data.ref,title],disabled:!title.trim(),label:'保存新标题',confirm:'仅更改所选对话标题。',action:async()=>{await invoke('rename',{ref:data.ref,name:title,confirmed:true});setRename(false);refresh()}})))),
  extra.progress&&h('section',{className:'pt-box pt-progress-live','data-testid':'pt-agy-progress'},
   h('div',{'data-testid':'pt-latest-progress'},small(t('最近一轮')+(data.totalTurns?' · 第 '+data.totalTurns+' 轮':'')),h(panels.Progress))),
  settings.composerGitBar&&h(GitPanel,{refId:data.ref,brief:true}),
  extra.overviewQuota&&h(UsageDetails,{data,context:settings.contextRing,quota:true}),
  !extra.overviewQuota&&settings.contextRing&&h(UsageDetails,{data,context:true,quota:false}),
  data.agents.length>0&&settings.subagentTelemetry&&box('子智能体',...data.agents.map(a=>h('div',{key:a.name,className:'pt-line'},statusDot(a.status),h('span',{className:'pt-column-text'},a.name+' · '+a.model),small(format(a.tokens)+' Token'),small(stateLabel(a.status))))),
  line(cmd(showOutline?'隐藏目录':'显示目录',()=>outline(!showOutline)),cmd(progress?'隐藏阶段汇报':'显示阶段汇报',()=>updates(!progress)),grow(),
   cmd('导出 Markdown',()=>showExport(true),'description',{'data-testid':'pt-export-open','aria-expanded':exporting})),
  exporting&&h(MarkdownExport,{key:data.ref,refId:data.ref,onClose:()=>showExport(false)}),
  data.omitted>0&&line(data.hasEarlier&&cmd('更早的轮次',()=>select(data.firstIndex-1)),small('目录 '+(data.firstIndex+1)+'–'+(data.firstIndex+data.outline.length)),data.hasLater&&cmd('更新的轮次',()=>select(data.firstIndex+data.outline.length))),
  sel?.truncated&&small('本轮内容过长，已显示可预览的部分。'),
  sel?box(null,stack(line(cmd('上一轮',()=>select(sel.index-1),'',{disabled:sel.index===0,'data-testid':'pt-prev-turn'}),h('strong',null,'第 '+(sel.index+1)+' 轮'),cmd('下一轮',()=>select(sel.index+1),'',{disabled:sel.index+1>=(data.totalTurns??data.outline.length),'data-testid':'pt-next-turn'}),grow(),small(clock(sel.ts))),
   hit&&h('div',{ref:marker,'data-testid':'pt-search-hit'},small('搜索命中 · '+hit.role),h('p',{className:'pt-article'},h(Marked,{value:hit.command?hit.term:hit.excerpt,match:hit.term}))),
   editing===sel.index?h(EditMessage,{key:'edit-'+sel.index,value:sel.user,refId:data.ref,index:sel.index,previousRef,onCancel:()=>editUser(null)}):sel.user&&h('div',{className:extra.bubble?'pt-bubble':''},h(BodyText,{text:sel.user,sourceRef:selectedText.ref})),
   editing!==sel.index&&sel.user&&line(cmd('编辑副本',()=>editUser(sel.index),'edit',{'data-testid':'pt-edit-message'}),cmd('复制',()=>copy(sel.user),'content_copy'),selectedText.button('译文',input=>open('languageTools',{input}))),
   h(ToolsForTurn,{key:'tools-'+sel.index+'-'+(sel.turnRef||''),turn:sel,hit}),
   ...messages.map((m,i)=>h(VisibleAnswer,{key:sel.index+'-'+m.at+'-'+i,message:m,done:sel.status==='complete'})),
   Array.isArray(sel.tasks)&&sel.tasks.length>0&&h(VisiblePlan,{key:'plan-'+sel.index+'-'+(sel.turnRef||''),tasks:sel.tasks,options:planOptions,update:updatePlan}),
   extra.turnMeta&&line(small(format(sel.tokens)+' Token'),small('输入 '+format(sel.input)),small('输出 '+format(sel.output)),small('命中 '+(sel.input?(100*sel.cached/sel.input).toFixed(1)+'%':'—')),Number.isSafeInteger(sel.tools)&&small('工具调用 '+format(sel.tools)+' 次')),
   line(cmd('在客户端打开',()=>act(async()=>{await invoke('openThread',{ref:data.ref});close()}),'open_in_new'),
    h(Confirm,{scope:[data.ref,sel.index,sel.turnRef],id:'pt-fork-turn',label:'从本轮分支',disabled:!sel.canFork||!sel.turnRef,confirm:'从本轮已完成的回复创建本地分支，保留原会话，不发送消息。',action:async()=>{await invoke('branch',{ref:data.ref,index:sel.index,turnRef:sel.turnRef,confirmed:true,open:true});note('已创建分支')}}))
  )):small('此会话暂无可见消息。')));
}
function Conversation({index,conversationRef,searchHit}){
 const [at,select]=R.useState(index);
 const [plan,setPlan]=R.useState(null);
 const refId=conversationRef;
 const hit=searchHit?.ref===refId&&searchHit?.index===at&&searchHit?.term&&searchHit?.excerpt?searchHit:null;
 const command=!!hit?.command&&hit.role==='命令';
 const state=useData('turn',{ref:refId,index:at,mask:settings.mask,withContext:settings.contextRing,withQuota:extra.overviewQuota,
  commands:command,...(command&&Number.isSafeInteger(hit.stepIndex)?{stepIndex:hit.stepIndex}:{})},prefsInterval(15),true);
 return h(Guard,{state,alternative:cmd('选择会话',()=>open('monitor'))},data=>h(ConversationView,{key:data.ref,data,refresh:state.refresh,select,
  planOptions:plan?.owner===data.ref?plan:{auto:false,bilingual:true,target:'zh-CN'},updatePlan:next=>setPlan({...next,owner:data.ref}),
  hit:data.ref===refId&&data.selected?.index===at?hit:null}));
}
function GitPanel({refId,brief=false}){
 const [reveal,unmask]=R.useState(false);
 const state=useData('git',{ref:refId,mask:settings.mask,reveal});
 const [filter,set]=R.useState(''),[picked,choose]=R.useState('');
 if(brief&&state.error)return small(state.error);
 return h(Guard,{state},data=>box('工作树与分支',stack(line(ico('folder'),data.project,small(data.branch),grow(),settings.mask?null:cmd(reveal?'隐藏路径':'显示路径',()=>unmask(!reveal)),cmd('刷新',state.refresh,'refresh')),
  !settings.mask&&reveal&&data.path&&h('code',{className:'pt-visible-path'},data.path),
  field(filter,set,{placeholder:'搜索本地分支…'}),choice(picked||data.branch,choose,data.branches.filter(x=>x.toLowerCase().includes(filter.toLowerCase())).map(b=>[b,b])),
  h(Confirm,{scope:[refId,data.project,data.branch,picked],label:'切换分支',disabled:!picked||picked===data.branch||!data.branches.includes(picked),confirm:'仅切换到已有本地分支。工作区不干净时会拒绝。',action:async()=>{await invoke('switchBranch',{ref:refId,mask:settings.mask,branch:picked,confirmed:true});state.refresh()}}),
  ...data.worktrees.map((x,i)=>small(x)))));
}
async function openSelectedProject(item,resume){
 await invoke('openProject',{confirmed:true,reference:item.reference,contextTarget:extra.contextTarget,pin:extra.pinNewProject,resume});
 close();
}
function Project({result}){
 const [item,set]=R.useState(result||null);
 const openFolder=()=>act(async()=>set(await invoke('pickProject')));
 return stack(box('打开本机项目',stack(small('可将文件夹拖进这个面板。置顶项目将在插件的会话监控里优先显示。'),
  extra.contextTarget!=='default'&&small('新会话请求窗口 '+format(Number(extra.contextTarget))+' Token，不更改全局配置。'),
  line(cmd('选择文件夹',openFolder,'folder'),item&&h('strong',{className:'pt-column-text'},item.name)),
  item&&line(item.known&&cmd('继续最近会话',()=>act(()=>openSelectedProject(item,true)),'open_in_new'),
   cmd('新建项目会话',()=>act(()=>openSelectedProject(item,false)),'add'),
   cmd(item.pinned?'取消置顶':'置顶',()=>act(async()=>{const result=await invoke('projectPin',{confirmed:true,reference:item.reference,pinned:!item.pinned});set({...item,pinned:result.pinned})}),'pin')))),h(GitPanel,{}));
}
Object.assign(features,{monitor:Monitor,conversation:Conversation,search:Search,quota:Quota,project:Project});

// Adapted from Agy Powertools 2.20.30, Quotas and QuotaBurnCard.
// MIT, WhiteBr1ck and contributors. Measurements come only from this host.
function quotaDateLabel(ms,full=false){
 if(!Number.isFinite(ms)||ms<=0||!Number.isFinite(+new Date(ms)))return '—';
 const date=new Date(ms),n=x=>String(x).padStart(2,'0');
 return (full?date.getFullYear()+'/':'')+n(date.getMonth()+1)+'/'+n(date.getDate())+' '+n(date.getHours())+':'+n(date.getMinutes());
}
function quotaTokenLabel(x){
 if(!Number.isFinite(x)||x<0)return '—';
 if(settings.tokenUnit==='zh'){
  if(x>=1e8)return +(x/1e8).toFixed(2)+t('亿');
  if(x>=1e4)return +(x/1e4).toFixed(2)+t('万');
 }
 if(settings.tokenUnit==='exact'||x<1000)return x.toLocaleString(language());
 return new Intl.NumberFormat('en-US',{notation:'compact',maximumFractionDigits:2}).format(x);
}
function quotaSpanLabel(ms){
 const min=Math.max(1,Math.round(ms/60000));
 if(min<60)return min+text(' 分钟','m');
 const hours=min/60;
 return hours<24?+hours.toFixed(1)+text(' 小时','h'):+(hours/24).toFixed(1)+text(' 天','d');
}
// Calendar progress and the budget use the current clock. The spending rate
// is measured only up to the last observation, never across an unobserved gap.
function quotaWeeklyPace(period,observed,now){
 const day=86400000,pct=period?.remaining,end=period?.reset;
 if(period?.mins!==10080||!Number.isFinite(pct)||pct<0||pct>=99.9||
    !Number.isFinite(now)||!Number.isFinite(end)||end<=now||!Number.isFinite(observed)||observed>now||
    observed<end-7*day||observed>=end)return null;
 const start=end-7*day,left=(end-now)/day,elapsed=(now-start)/day,expected=left/7*100;
 const observedDays=(observed-start)/day,observedLeft=(end-observed)/day;
 const delta=pct-expected,dayIndex=Math.min(7,Math.max(1,Math.floor(elapsed)+1));
 const early=elapsed<.25;
 const status=early?text('前 6 小时样本不足','First 6 hours, too early to project'):
  delta<=-10+1e-7?text('超前 '+Math.round(-delta)+'%',Math.round(-delta)+'% over pace'):
  delta>=5-1e-7?text('结余 +'+Math.round(delta)+'%','+'+Math.round(delta)+'% surplus'):text('节奏平稳','Steady pace');
 const tickTip=text('7 天匀速参考剩余 '+Math.round(expected)+'%','7-day linear pace target '+Math.round(expected)+'%');
 const lines=[text('第 '+dayIndex+' / 7 天','Day '+dayIndex+' / 7')+' | '+status,tickTip];
 const observation=text('按末次观测余量计算','Based on last observed balance')+' · '+quotaDateLabel(observed)+' · '+pct.toFixed(1)+'%';
 if(!early){
  const daily=pct/Math.max(1,left);
  const amount=daily>0&&daily<1?'<1':String(Math.round(daily));
  const budget=left<1?text('最后一天剩余 '+Math.round(pct)+'%','Final day, '+Math.round(pct)+'% left'):
   text('后续日均 '+amount+'%/天','Avg '+amount+'%/day left');
  const projection=observedDays>=.25&&pct<=98+1e-7?Math.min(99,pct*observedDays/(100-pct)):null;
  const span=projection==null?'':projection>=observedLeft-1e-9
   ?text('观测时预计可撑至重置','At observation, expected to last until reset')
   :text('观测时预计可撑 '+projection.toFixed(1)+' 天','At observation, est. '+projection.toFixed(1)+' days left');
  lines.push(span?budget+' | '+span:budget);
 }
 return {lines,tooltip:[...lines,observation].join('\n'),tickTip,expected,tick:+Math.max(2,Math.min(98,expected)).toFixed(2)};
}
function quotaSeries(period,now=Date.now()){
 const samples=new Map();
 const reset=period?.reset,mins=period?.mins;
 for(const row of Array.isArray(period?.points)?period.points:[]){
  if(!Number.isFinite(row?.at)||row.at<=0||row.at>now||!Number.isFinite(row.remaining)||row.remaining<0||row.remaining>100)continue;
  if(reset>0&&mins>0&&(row.at<reset-mins*60000||row.at>=reset))continue;
  samples.set(row.at,row.remaining/100);
 }
 return [...samples].sort((a,b)=>a[0]-b[0]).map(([atMs,fraction])=>({atMs,fraction}));
}
function QuotaFloating({anchor,id,info,pace,setOpen}){
 const pop=R.useRef(null);
 R.useLayoutEffect(()=>{
  const button=anchor.current,el=pop.current;
  if(!button||!el)return;
  const root=button.getRootNode();
  // Render at the top of the WebView without changing the panel's scroll size.
  if(typeof el.showPopover==='function'&&!el.matches(':popover-open'))el.showPopover();
  const place=()=>{
   const b=button.getBoundingClientRect(),box=el.getBoundingClientRect();
   const vw=document.documentElement.clientWidth||innerWidth,vh=document.documentElement.clientHeight||innerHeight;
   const left=Math.max(8,Math.min(vw-8-box.width,b.right-box.width));
   const below=b.bottom+6,above=b.top-box.height-6;
   const preferred=below+box.height<=vh-8||above<8?below:above;
   el.style.left=Math.round(left)+'px';
   el.style.top=Math.round(Math.max(8,Math.min(vh-8-box.height,preferred)))+'px';
  };
  const dismiss=e=>{
   const route=e.composedPath();
   if(!route.includes(el)&&!route.includes(button)&&!route.includes(button.parentElement))setOpen('');
  };
  const escape=e=>{if(e.key==='Escape'){e.preventDefault();e.stopPropagation();setOpen('');button.focus({preventScroll:true})}};
  place();
  const observer=new ResizeObserver(place);
  observer.observe(button);observer.observe(el);
  root.addEventListener('scroll',place,true);
  window.addEventListener('resize',place);
  window.addEventListener('pointerdown',dismiss,true);
  window.addEventListener('click',dismiss,true);
  window.addEventListener('keydown',escape,true);
  return()=>{
   observer.disconnect();
   root.removeEventListener('scroll',place,true);
   window.removeEventListener('resize',place);
   window.removeEventListener('pointerdown',dismiss,true);
   window.removeEventListener('click',dismiss,true);
   window.removeEventListener('keydown',escape,true);
   if(typeof el.hidePopover==='function'&&el.matches(':popover-open'))el.hidePopover();
  };
 },[anchor,id,setOpen]);
 return h('div',{ref:pop,popover:'manual',className:'pt-burn-pop pt-popover-card pt-local-burn-pop',role:'dialog',
  'aria-label':text('查看额度消耗曲线','View quota burn curve'),'data-testid':'agy-quota-burn-popover'},
  h('div',{id,'data-testid':id},h(QuotaBurnCard,{info}),
   pace&&h('div',{className:'pt-local-pace','data-testid':'pt-quota-pace'},...pace.lines.map((line,i)=>h('div',{key:i},line)))));
}
const QuotaBurnIcon=({size=13})=>h('svg',{width:size,height:size,viewBox:'0 0 16 16',fill:'none',stroke:'currentColor',strokeWidth:'1.55',strokeLinecap:'round',strokeLinejoin:'round','aria-hidden':true},h('path',{d:'M2.25 11.5L5.75 8L8.75 10.25L13.75 4.75'}),h('path',{d:'M10.75 4.75H13.75V7.75'}));
function quotaSparkline(rawPoints,{width=200,height=56,padX=6,padY=6,sampleCount}={}){
  const plotW=Math.max(1,width-padX*2),plotH=Math.max(1,height-padY*2);
  const yFor=f=>Number((padY+(1-f)*plotH).toFixed(2));
  const refLines=[{pct:100,y:yFor(1)},{pct:50,y:yFor(0.5)},{pct:0,y:yFor(0)}];
  const valid=(Array.isArray(rawPoints)?rawPoints:[]).map(p=>({atMs:Number(p?.atMs),fraction:typeof p?.fraction==='number'?Math.max(0,Math.min(1,p.fraction)):NaN})).filter(p=>Number.isFinite(p.atMs)&&p.atMs>0&&Number.isFinite(p.fraction)).sort((a,b)=>a.atMs-b.atMs);
  // Only the worker sees all observations. Adjacent plotted vertices can span
  // several readings, so another reset check here would invent new segments.
  const series=valid;
  if(series.length<2)return {width,height,sampleCount:series.length,hasCurve:false,points:[],polylinePoints:'',linePath:'',areaPath:'',refLines,latestPoint:series[0]?{x:width-padX,y:yFor(series[0].fraction),...series[0]}:null,firstAtMs:series[0]?.atMs??null,lastAtMs:series.at(-1)?.atMs??null,startFraction:series[0]?.fraction??null,endFraction:series.at(-1)?.fraction??null,deltaPercent:0,consumedPercent:0,spanMs:0,tone:'ok'};
  const firstAtMs=series[0].atMs,lastAtMs=series.at(-1).atMs,spanMs=Math.max(0,lastAtMs-firstAtMs);
  const pts=series.map((p,i)=>({...p,x:Number((padX+(spanMs>0?(p.atMs-firstAtMs)/spanMs:i/(series.length-1))*plotW).toFixed(2)),y:yFor(p.fraction)}));
  let linePath=`M ${pts[0].x} ${pts[0].y}`;
  for(let i=1;i<pts.length;i++){const mx=Number(((pts[i-1].x+pts[i].x)/2).toFixed(2));linePath+=` C ${mx} ${pts[i-1].y}, ${mx} ${pts[i].y}, ${pts[i].x} ${pts[i].y}`;}
  const latestPoint=pts.at(-1),baseY=yFor(0),areaPath=`${linePath} L ${latestPoint.x} ${baseY} L ${pts[0].x} ${baseY} Z`;
  const endF=latestPoint.fraction,startF=pts[0].fraction;
  const count=Number.isSafeInteger(sampleCount)&&sampleCount>=pts.length?sampleCount:pts.length;
  return {width,height,sampleCount:count,hasCurve:true,points:pts,polylinePoints:pts.map(p=>`${p.x},${p.y}`).join(' '),linePath,areaPath,refLines,latestPoint,firstAtMs,lastAtMs,startFraction:startF,endFraction:endF,deltaPercent:Number(((endF-startF)*100).toFixed(1)),consumedPercent:Number(Math.max(0,(startF-endF)*100).toFixed(1)),spanMs,tone:endF<0.1?'critical':endF<0.25?'warning':'ok'};
}
function QuotaBurnCard({info}){
  if(!info)return null;
  const lang=language(),now=Date.now();
  const chart=quotaSparkline(info.points,{width:200,height:56,sampleCount:info.sampleCount});
  const tone=info.likelyReset?'muted':(info.tone||chart.tone||'ok');
  const strokeColor=tone==='critical'?'var(--error)':tone==='warning'?'var(--warning)':tone==='muted'?'var(--muted-foreground)':'var(--primary)';
  const fmtAxis=ms=>{
    if(!Number.isFinite(ms))return '';
    try{
      return info.window==='weekly'
        ?new Date(ms).toLocaleString(lang,{month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hour12:false})
        :new Date(ms).toLocaleTimeString(lang,{hour:'2-digit',minute:'2-digit',hour12:false});
    }catch{return '';}
  };
  const fmtReset=ms=>{
    if(!Number.isFinite(ms))return '';
    if(ms<=now)return text('预计已重置','Likely reset');
    return text('重置 ','Reset ')+fmtAxis(ms);
  };
  const observedLabel=Number.isFinite(info.observedAtMs)
    ?text('观测于 ','Observed ')+fmtAxis(info.observedAtMs)
    :'';
  const resetLabel=info.likelyReset?text('预计已重置','Likely reset'):fmtReset(info.resetTimeMs);
  const pctText=info.observedFraction==null?'—':`${(info.observedFraction*100).toFixed(1)}%`;
  const spanLabel=chart.hasCurve&&chart.spanMs>0?quotaSpanLabel(chart.spanMs):'';
  const deltaSummary=chart.hasCurve
    ?(chart.consumedPercent>=0.1
      ?`${text('净消耗 ','Net burn ')}${chart.consumedPercent.toFixed(1)}%`
      :chart.deltaPercent>=0.1
        ?`${text('回升 ','Recovered ')}+${chart.deltaPercent.toFixed(1)}%`
        :text('区间内无变化','No change'))
    :'';
  const cleanGradId=`pt-burn-g-${String(info.key||'curve').replace(/[^a-zA-Z0-9_-]/g,'')}`;
  return h('div',{className:'pt-burn-card','data-agy-powertools-root':'burn-popover'},
    h('div',{className:'pt-burn-pop-head'},
      h('div',{className:'pt-burn-pop-title'},
        h('span',null,info.groupLabel||'-'),
        h('span',{className:'pt-acct-win-tag'},info.window==='weekly'?text('周','7d'):'5H')),
      info.likelyReset
        ?h('span',{className:'pt-quota-reset-badge','data-testid':'agy-burn-likely-reset'},text('预计已重置','Likely reset'))
        :h('span',{className:'pt-burn-pop-pct',style:{color:strokeColor}},pctText)),
    (observedLabel||resetLabel)&&h('div',{className:'pt-burn-pop-meta'},
      observedLabel&&h('span',{'data-testid':'agy-burn-observed-at'},observedLabel),
      resetLabel&&!info.likelyReset&&h('span',{'data-testid':'agy-burn-reset-at'},resetLabel),
      info.likelyReset&&info.observedFraction!=null&&h('span',null,`${text('上次观测 ','Last observed ')}${pctText}`)),
    h('div',{className:'pt-burn-chart-box'},
      chart.hasCurve
        ?h(R.Fragment,null,
            h('svg',{className:'pt-burn-svg',width:chart.width,height:chart.height,viewBox:`0 0 ${chart.width} ${chart.height}`,role:'img','aria-label':text('额度消耗曲线','Quota burn curve'),'data-testid':'agy-quota-burn-svg'},
              h('title',null,fmtAxis(chart.firstAtMs)+' '+(chart.startFraction*100).toFixed(1)+'% → '+fmtAxis(chart.lastAtMs)+' '+(chart.endFraction*100).toFixed(1)+'%'),
              h('defs',null,
                h('linearGradient',{id:cleanGradId,x1:'0',y1:'0',x2:'0',y2:'1'},
                  h('stop',{offset:'0%',stopColor:strokeColor,stopOpacity:'0.26'}),
                  h('stop',{offset:'100%',stopColor:strokeColor,stopOpacity:'0.02'}))),
              ...chart.refLines.map(rl=>h('line',{key:rl.pct,x1:4,y1:rl.y,x2:chart.width-4,y2:rl.y,stroke:'var(--border)',strokeOpacity:'0.68',strokeWidth:'1',strokeDasharray:rl.pct===50?'2 3':undefined})),
              h('path',{d:chart.areaPath,fill:`url(#${cleanGradId})`,'data-testid':'agy-quota-burn-area'}),
              h('path',{d:chart.linePath,fill:'none',stroke:strokeColor,strokeWidth:'1.8',strokeLinecap:'round',strokeLinejoin:'round','data-testid':'agy-quota-burn-line'}),
              chart.latestPoint&&h('circle',{cx:chart.latestPoint.x,cy:chart.latestPoint.y,r:'4.8',fill:strokeColor,fillOpacity:'0.22'}),
              chart.latestPoint&&h('circle',{cx:chart.latestPoint.x,cy:chart.latestPoint.y,r:'2.5',fill:strokeColor,stroke:'var(--popover,var(--card))',strokeWidth:'1.2','data-testid':'agy-quota-burn-dot'})),
            h('div',{className:'pt-burn-axis'},
              h('span',null,fmtAxis(chart.firstAtMs)),
              h('span',null,fmtAxis(chart.lastAtMs))))
        :h('div',{className:'pt-burn-empty','data-testid':'agy-quota-burn-empty'},text('采样积累中，至少需要 2 次观测以绘制消耗曲线','Collecting samples. At least 2 observations are needed to draw a curve.'))),
    chart.hasCurve&&h('div',{className:'pt-burn-foot','data-testid':'agy-quota-burn-footer'},
      h('span',{className:'pt-burn-delta'},deltaSummary),
      h('span',null,spanLabel?`${chart.sampleCount} ${text('次采样','samples')} | ${spanLabel}`:`${chart.sampleCount} ${text('次采样','samples')}`)));
}
function validQuotaWindow(period,weekly,now){
 const minutes=weekly?10080:300;
 return period?.mins===minutes&&Number.isSafeInteger(period.reset)&&period.reset>now&&
  period.reset<=now+minutes*60000&&Number.isFinite(period.remaining)&&period.remaining>=0&&period.remaining<=100;
}
function quotaWindows(payload,now){
 const plan=typeof payload?.plan==='string'?payload.plan.trim():'';
 const allowShort=!!plan&&!/^pro[ _-]?max$/i.test(plan);
 const groups=Array.isArray(payload?.groups)?payload.groups:[];
 return groups.map(group=>{
  const windows=[];
  if(validQuotaWindow(group?.weekly,true,now))windows.push({weekly:true,period:group.weekly});
  if(allowShort&&validQuotaWindow(group?.short,false,now))windows.push({weekly:false,period:group.short});
  return {label:group?.label||'Codex',windows};
 }).filter(g=>g.windows.length>0);
}
// Enrichment is advisory. A delayed result may supply estimates, but may
// never add a period or override a newer plan, history or observed balance.
function quotaWithEstimates(base,reply,now){
 if(!base||!reply||!Number.isFinite(base.asOf)||base.asOf!==reply.asOf||base.plan!==reply.plan||
    base.groups?.length!==1||reply.groups?.length!==1)return base;
 const original=base.groups[0],next=reply.groups[0];
 if(!original||!next||original.label!==next.label)return base;
 const visible=quotaWindows(base,now)[0]?.windows||[];
 const merged={...original};
 for(const {weekly,period} of visible){
  const slot=weekly?'weekly':'short',candidate=next[slot];
  if(!validQuotaWindow(candidate,weekly,now)||candidate.reset!==period.reset||candidate.remaining!==period.remaining||
      candidate.sampleCount!==period.sampleCount||JSON.stringify(candidate.points)!==JSON.stringify(period.points))continue;
  merged[slot]={...period,estimateTokens:candidate.estimateTokens,estimateUsd:candidate.estimateUsd};
 }
 return {...base,groups:[merged]};
}
function QuotaPeriod({period,weekly,index,now,groupLabel,open,setOpen,attributable,pending=false}){
 const anchor=R.useRef(null);
 const slot=weekly?'weekly':'short',key=slot+'-'+index,id='pt-quota-chart-'+key;
 const reset=Number.isFinite(period?.reset)&&period.reset>0?period.reset:null;
 const expired=!!reset&&reset<=now;
 const valid=validQuotaWindow(period,weekly,now);
 if(!valid)return weekly?h('div',{className:'pt-quota pt-local-period','data-testid':'pt-quota-'+key},
  h('div',{className:'pt-row',role:'status'},h('span',null,text('周限额','Weekly limit')),
   h('span',{className:'pt-muted'},pending?text('读取中…','Loading…'):expired?text('待更新','Pending update'):text('暂无记录','No data')))):null;
 const label=weekly?text('周限额','Weekly limit'):text('5 小时限额','5-hour limit');
 const pct=period.remaining;
 const color=pct<10?'var(--error)':pct<25?'var(--warning)':'var(--primary)';
 const pctText=pct.toFixed(1)+'%';
 const points=quotaSeries(period,now),latest=points.at(-1),observed=latest?.atMs;
 const current=observed<=now&&Math.abs(latest.fraction*100-pct)<1e-6;
 const pace=current&&weekly?quotaWeeklyPace(period,observed,now):null;
 const showReset=reset&&!(pct===100&&!period?.description);
 const hint=showReset?text('重置时间','Reset time')+' '+quotaDateLabel(reset,true):label;
 // Only the backend can establish that the entire observation window and
 // request attribution match. The raw tokens and cost are not quota estimates.
 const eligible=attributable&&current&&pct<=99;
 const token=eligible&&Number.isFinite(period.estimateTokens)&&period.estimateTokens>=0?'≈'+quotaTokenLabel(period.estimateTokens):'—';
 const cost=eligible&&Number.isFinite(period.estimateUsd)&&period.estimateUsd>=0?'≈'+globalThis.__ptMoney.formatCurrency(period.estimateUsd,extra.currency||'USD',extra.rates||{}):'—';
 const estimateTip=text('按本周期消耗推算 100% 额度。消耗满 1% 且至少有 3 次可归属请求后显示估值。','Estimated full quota after at least 1% usage and 3 attributable requests in the current cycle.');
 const costTip=estimateTip+text(' 缺少价格时不估算金额。',' No cost estimate is shown without pricing.');
 const title=text('查看额度消耗曲线','View quota burn curve');
 const buttonKey=key+'-'+reset+'-'+groupLabel;
 const opened=open===buttonKey;
 const toggle=e=>{e.stopPropagation();setOpen(prev=>prev===buttonKey?'':buttonKey)};
 const info={key,groupLabel,window:weekly?'weekly':'5h',points,sampleCount:period?.sampleCount,observedAtMs:observed,resetTimeMs:showReset?reset:null,
  observedFraction:pct/100,likelyReset:false,tone:pct<10?'critical':pct<25?'warning':'ok'};
 return h('div',{className:'pt-quota pt-local-period','data-testid':'pt-quota-'+key},
  h('div',{className:'pt-row','data-pt-tip':pace?.tooltip||(current?text('观测于 ','Observed ')+quotaDateLabel(observed):hint),'data-testid':weekly?'agy-quota-panel-weekly-row-'+index:undefined},
   h('span',null,label),
   h('span',{className:'pt-local-quota-value'},h('span',null,pctText),
    h('span',{className:'pt-burn-anchor','data-testid':'pt-quota-history-'+key,'aria-expanded':opened,onClick:toggle},
     h('button',{ref:anchor,className:'pt-burn-trigger',type:'button','aria-expanded':opened,'aria-controls':opened?id:undefined,
       'data-pt-tip':opened?undefined:title,'aria-label':title,'data-testid':'agy-quota-burn-trigger-active-'+index+'-'+(weekly?0:1),onClick:toggle},
      h(QuotaBurnIcon,{size:13}))))),
  h('div',{className:'pt-bar-wrap','data-pt-tip':pace?.tickTip||hint,title:pace?.tickTip||hint},
   h('div',{className:'pt-bar',role:'meter','aria-label':label,'aria-valuemin':0,'aria-valuemax':100,'aria-valuenow':pct,'aria-valuetext':pctText},
    h('div',{className:'pt-fill',style:{width:pct+'%',background:color}})),
   pace&&h('span',{className:'pt-bar-tick','data-testid':'agy-quota-pace-tick','data-expected-percent':String(Math.round(pace.expected)),
    'data-pt-tip':pace.tickTip,'aria-hidden':true,style:{left:pace.tick+'%'}})),
  h('div',{className:'pt-row pt-local-quota-meta'},
   h('span',{className:'pt-estimate'},
    h('span',{title:estimateTip,'data-pt-tip':estimateTip,'data-testid':'pt-quota-estimate-tokens-'+key},ico(rt.icons.token?'token':'stacks',14),token),
    h('span',{title:costTip,'data-pt-tip':costTip,'data-testid':'pt-quota-estimate-cost-'+key},ico(rt.icons.payments?'payments':'receipt_long',14),cost)),
   h('span',{className:'pt-muted',title:hint,'data-pt-tip':hint},showReset?quotaDateLabel(reset):'')),
  opened&&h(QuotaFloating,{anchor,id,info,pace,setOpen}));
}
function QuotaDashboard(){
 const state=useData('quotaOverview',{},Number(settings.interval)>0?Math.max(15000,Number(settings.interval)*1000):0);
 const [now,advance]=R.useState(Date.now);
 const [open,setOpen]=R.useState('');
 const [full,storeFull]=R.useState(null);
 const [retired,retire]=R.useState(null);
 const payload=state.error||state.busy||state.data===retired?null:(state.data??null);
 const clock=Math.max(now,Date.now());
 R.useEffect(()=>{
  const update=()=>{setOpen('');retire(state.data);advance(Date.now());state.refresh()};
  const timer=setInterval(()=>advance(Date.now()),30000);
  window.addEventListener('pt-quota-refresh',update);
  return()=>{clearInterval(timer);window.removeEventListener('pt-quota-refresh',update)};
 },[state.refresh,state.data]);
 R.useEffect(()=>{
  let alive=true;
  storeFull(null);
  if(payload?.groups?.length===1&&quotaWindows(payload,Date.now()).some(g=>g.windows.some(({period})=>period.remaining<=99&&period.estimateTokens==null))){
   invoke('quotaOverview',{enrich:true}).then(value=>{
    if(!alive)return;
    const merged=quotaWithEstimates(payload,value,Date.now());
    if(merged!==payload)storeFull({forData:payload,value:merged});
   }).catch(()=>{});
  }
  return()=>{alive=false};
 },[payload]);
 const data=full&&full.forData===payload?full.value:payload;
 const available=quotaWindows(data,clock);
 const groups=available.length?available:[{label:'Codex',windows:[{weekly:true,period:data?.groups?.[0]?.weekly||null}]}];
 const firstReset=available.reduce((end,g)=>Math.min(end,...g.windows.map(w=>w.period.reset)),Infinity);
 R.useLayoutEffect(()=>{setOpen('');if(state.busy)retire(null)},[payload,firstReset,state.busy]);
 R.useEffect(()=>{
  // The regular refresh may be disabled. Invalidate expired readings on time
  // without invoking another read or presenting an old figure as a new one.
  if(!Number.isFinite(firstReset))return;
  const timer=setTimeout(()=>advance(Date.now()),Math.max(0,firstReset-Date.now())+10);
  return()=>clearTimeout(timer);
 },[firstReset,now]);
 const plan=typeof data?.plan==='string'&&data.plan.trim()?data.plan.trim():'';
 const family=/^pro\b/i.test(plan)?'pro':/^plus\b/i.test(plan)?'plus':/^(team|business|enterprise)\b/i.test(plan)?'team':'other';
 const timestamp=data?.asOf?text('本机记录时间','Local observation')+' '+quotaDateLabel(data.asOf,true):text('没有本机记录','No local observation');
 return h('div',{className:'pt-stack pt-local-quota'+(dark?' dark':''),'data-testid':'pt-quota-dashboard','aria-busy':!!state.busy},
  h('section',{className:'pt-local-subscription'},
   h('h2',{className:'pt-section-title'},text('订阅','Subscription')),
   h('div',{className:'pt-row pt-local-plan','data-testid':'agy-setting-row-current-plan'},
    h('span',null,text('订阅方案','Subscription plan')),
    h('span',{className:'pt-plan-badge','data-plan':family,'data-testid':'agy-subscription-badge',title:timestamp,'data-pt-tip':timestamp},
     plan&&h('span',{className:'pt-plan-symbol',style:{color:'inherit'}},ico('verified',20)),
     h('span',{'data-testid':'pt-quota-plan'},plan||(!payload&&state.busy?text('读取中…','Loading…'):text('暂无记录','No data')))))),
  state.error&&h('div',{className:'pt-alert-text',role:'alert'},state.error,' ',cmd('刷新',state.refresh,'refresh')),
  ...groups.map((group,index)=>h('section',{key:(group.label||'Codex')+index,className:'pt-card pt-local-quota-group','data-testid':'pt-quota-group-'+index},
   h('div',{className:'pt-card-head'},h('h3',null,group.label||'Codex')),
   h('div',{className:'pt-grid2 pt-local-quota-grid','data-windows':String(group.windows.length)},
    ...group.windows.map(({weekly,period})=>h(QuotaPeriod,{key:weekly?'weekly':'short',period,weekly,index,now:clock,groupLabel:group.label,
     open,setOpen,pending:!!state.busy,attributable:data?.groups?.length===1}))))));
}

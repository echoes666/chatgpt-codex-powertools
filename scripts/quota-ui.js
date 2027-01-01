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
// The ticket binds the ledger to the account, plan and observation. Unticketed
// payloads from earlier builds can match only another unticketed payload.
function quotaTicket(value){
 if(!value||!Object.hasOwn(value,'snapshotId'))return null;
 const id=value.snapshotId;
 return typeof id==='string'&&/^[a-f0-9]{24}$/.test(id)?id:'';
}
function needsQuotaDetails(payload,now){
 return payload?.groups?.length===1&&quotaWindows(payload,now).some(g=>g.windows.some(({period:p})=>
  p.estimateReason==='pending'||(!p.estimateReason&&p.observedTokens==null&&p.tokens==null&&p.estimateTokens==null)));
}
function quotaWithEstimates(base,reply,now){
 const ticket=quotaTicket(base);
 if(!base||!reply||ticket===''||ticket!==quotaTicket(reply)||!Number.isFinite(base.asOf)||base.asOf!==reply.asOf||base.plan!==reply.plan||
    !Array.isArray(base.groups)||!Array.isArray(reply.groups)||base.groups.length!==1||reply.groups.length!==1)return base;
 const original=base.groups[0],next=reply.groups[0];
 if(!original||!next||original.label!==next.label)return base;
 const visible=quotaWindows(base,now)[0]?.windows||[];
 if(!visible.length||visible.length!==quotaWindows(reply,now)[0]?.windows.length)return base;
 const merged={...original};
 for(const {weekly,period} of visible){
  const slot=weekly?'weekly':'short',candidate=next[slot];
  if(!validQuotaWindow(candidate,weekly,now)||candidate.reset!==period.reset||candidate.remaining!==period.remaining||
      candidate.sampleCount!==period.sampleCount||JSON.stringify(candidate.points)!==JSON.stringify(period.points))return base;
  // Never adopt a period, new history, percentage or reset from the slow read.
  const enriched={...period};
  for(const key of ['tokens','costUsd','observedTokens','pricedUsd','requests','pricedRequests','partialUsage','partialPrice',
   'estimateTokens','estimateUsd','estimateReason','segmentEstimateTokens','segmentEstimateUsd','segmentRequests',
   'segmentUsedPercent','segmentStart','segmentEnd'])enriched[key]=candidate[key];
  merged[slot]=enriched;
 }
 return {...base,groups:[merged]};
}
function quotaReason(reason){
 switch(reason){
  case 'incomplete':return text('部分本机记录缺失，只统计已读取的请求。','Some local records are missing. Only requests that were read are counted.');
  case 'below_threshold':return text('已消耗不足 1%，暂不推算满额。','Less than 1% has been used. No full estimate yet.');
  case 'too_few':return text('可归属请求不足 3 次，暂不推算满额。','A full estimate needs at least 3 attributable requests.');
  case 'after_snapshot':return text('最新请求晚于额度采样，等待下一次额度更新。','New usage arrived after the quota sample. Waiting for a new reading.');
  case 'unstable':return text('本期余量曾回升或重置，暂无可靠的满额估算。','The balance rose or reset during this cycle. A full estimate is unavailable.');
  case 'unpriced':return text('部分模型缺少有效报价，无法推算满额费用。','Some models lack valid pricing. Full cost cannot be estimated.');
  case 'no_usage':return text('本周期还没有可归属的本机请求。','No attributable local requests in this cycle.');
  default:return text('满额估算需要稳定消耗至少 1% 和至少 3 次可归属请求。','A full estimate requires at least 1% stable usage and 3 attributable requests.');
 }
}
function quotaBreakdown(p,key,weekly,current,attributable,metrics,showUsage,toggleUsage,retry){
 const timed=p.estimateReason;
 const paid=n=>Number.isFinite(n)&&n>0;
 // Keep the selected currency's own placement and precision. A positive API
 // equivalent smaller than one displayed unit is not a zero subscription fee.
 const price=n=>{
  const rendered=globalThis.__ptMoney.formatCurrency(n,extra.currency||'USD',extra.rates||{});
  return /0/.test(rendered)&&!/[1-9]/.test(rendered)?'<'+rendered.replace(/0(?=\D*$)/,'1'):'≈'+rendered;
 };
 const count=p.observedTokens??p.tokens,usd=p.pricedUsd??p.costUsd;
 const hasUsage=paid(count)&&p.requests!==0;
 const hasPrice=paid(usd)&&p.pricedRequests!==0;
 const partial=p.partialUsage===true||p.partialPrice===true||p.pricedRequests<p.requests;
 const fullToken=p.remaining<=99&&paid(p.estimateTokens)&&p.partialUsage!==true&&
  (p.requests==null||p.requests>=3)&&(!timed||timed==='ok'||timed==='unpriced');
 const segment=!fullToken&&timed==='stable_segment'&&!partial&&paid(p.segmentEstimateTokens)&&
  Number.isSafeInteger(p.segmentRequests)&&p.segmentRequests>=3&&Number.isFinite(p.segmentUsedPercent)&&p.segmentUsedPercent>=1&&p.segmentUsedPercent<=100;
 const projection=fullToken||segment;
 const projectedCost=segment?p.segmentEstimateUsd:p.estimateUsd;
 const canPrice=paid(projectedCost)&&(segment||(!partial&&timed!=='unpriced'));
 const mode=weekly?text('本周已用','Used this week'):text('本期已用','Used this cycle');
 const label=text('满额估算','Full estimate');
 const unavailable=text('缺少报价','No price');
 const why=quotaReason(timed);
 const pricing=text('按模型 API 参考价折算，仅供对照，不代表实际扣费。','Based on model API rates for reference. This is not a bill.');
 let state=metrics,basis='',title='',token='',cost='',tokenTip='',costTip='',switchTip='',action=null;
 if(!attributable||timed==='multiple_groups'){
  state='unattributed';token=text('无法归属','Unattributed');cost=text('暂不计价','Not priced');
  tokenTip=costTip=text('存在多个额度分组，无法将本机请求可靠分配到这个分组。','Local usage cannot be attributed to one of several quota groups.');
 }else if(metrics==='loading'||metrics==='ready'&&timed==='pending'){
  state='loading';
  token=text('统计中…','Counting…');cost=text('计价中…','Pricing…');
  tokenTip=costTip=text('正在核对本周期请求和模型报价。','Checking usage and model pricing for this cycle.');
 }else if(metrics==='error'||metrics==='changed'||!current){
  state=metrics==='error'?'error':'changed';
  token=state==='error'?text('读取失败','Read failed'):text('记录已更新','Data changed');
  cost=text('待统计','Pending');
  tokenTip=costTip=text('本次统计未完成，刷新后重新核对。','Usage is not ready. Refresh to check again.');
  title=text('重试','Retry');switchTip=tokenTip;action=retry;
 }else if(!projection&&!hasUsage){
  state='empty';
  token=timed==='incomplete'?text('记录不全','Incomplete'):text('暂无用量','No usage');
  cost=text('暂无计价','No cost data');
  tokenTip=costTip=timed?why:text('未找到可归属的本机用量记录。','No attributable local usage records were found.');
 }else{
  // Switch both metrics together. A partial price must never appear beside
  // a projected token count as though it also covered the full allowance.
  const actual=hasUsage&&(!projection||(showUsage??!canPrice));
  state=actual?'usage':'estimate';basis=actual?'usage':segment?'segment':'full';title=actual?mode:label;
  const segmentTip=segment?text('按稳定区间推算','Based on a stable interval')+
   (Number.isFinite(p.segmentStart)&&Number.isFinite(p.segmentEnd)?' · '+quotaDateLabel(p.segmentStart)+' – '+quotaDateLabel(p.segmentEnd):'')+
   ' · '+p.segmentRequests+text(' 次请求，消耗 ',' requests, ')+Number(p.segmentUsedPercent.toFixed(2))+'%':'';
  const estimateTip=segmentTip||text('按本期稳定消耗推算 100% 额度。','Projected at 100% quota from stable usage in this cycle.');
  const usageTip=text('本周期已统计的本机 Token 用量。','Local tokens observed in this cycle.');
  const coverage=(p.partialUsage?text('用量仅含可读取的部分。','Usage includes readable records only.'):'')+
   (Number.isSafeInteger(p.pricedRequests)&&Number.isSafeInteger(p.requests)?
    text('已计价 ','Priced ')+p.pricedRequests+'/'+p.requests+text(' 次请求。',' requests.'):'');
  if(actual){
   token=(p.partialUsage?text('部分 ','Partial '):'')+quotaTokenLabel(count);
   cost=hasPrice?(partial?text('部分 ','Partial '):'')+price(usd):unavailable;
   const note=projection&&canPrice?estimateTip:why;
   tokenTip=usageTip+' '+note;
   costTip=[pricing,coverage,(!hasPrice||p.partialPrice)&&timed!=='unpriced'?quotaReason('unpriced'):'',note].filter(Boolean).join(' ');
  }else{
   token='≈'+quotaTokenLabel(segment?p.segmentEstimateTokens:p.estimateTokens);
   cost=canPrice?price(projectedCost):unavailable;
   tokenTip=estimateTip;
   costTip=[estimateTip,pricing,!canPrice?quotaReason('unpriced'):''].filter(Boolean).join(' ');
  }
  switchTip=tokenTip;
  if(hasUsage&&projection&&toggleUsage){
   action=()=>toggleUsage(!actual);
   switchTip=text('切换到','Switch to ')+(actual?label:mode)+' · '+tokenTip;
  }
 }
 const metric=(field,icon,value,tip)=>h('span',{title:tip,'data-pt-tip':tip,'data-testid':'pt-quota-estimate-'+field+'-'+key},ico(icon,14),value);
 const trigger=action?h('button',{type:'button','data-testid':'pt-quota-mode-'+key,title:switchTip,'data-pt-tip':switchTip,'aria-label':switchTip,
  style:{display:'inline-flex',alignItems:'center',gap:3,padding:0,border:0,background:'none',color:'inherit',font:'inherit',cursor:'pointer'},
  onClick:e=>{e.stopPropagation();action()}},title,
  h('svg',{width:12,height:12,viewBox:'0 0 16 16',fill:'none',stroke:'currentColor',strokeWidth:1.5,strokeLinecap:'round',strokeLinejoin:'round','aria-hidden':true},
   h('path',{d:'M2 5h11l-3-3M14 11H3l3 3'}))):title?h('span',{'data-testid':'pt-quota-mode-'+key,'data-pt-tip':tokenTip,title:tokenTip},title):null;
 return h('span',{className:'pt-estimate','data-testid':'pt-quota-breakdown-'+key,'data-state':state,'data-basis':basis,'aria-busy':state==='loading'},
  trigger,metric('tokens',rt.icons.token?'token':'stacks',token,tokenTip),metric('cost',rt.icons.payments?'payments':'receipt_long',cost,costTip));
}
function QuotaPeriod({period,weekly,index,now,groupLabel,open,setOpen,attributable,pending=false,metrics='ready',showUsage,toggleUsage,retry}){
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
 const showReset=reset&&(weekly||!(pct===100&&!period?.description));
 const hint=showReset?text('重置时间','Reset time')+' '+quotaDateLabel(reset,true):label;
 const title=text('查看额度消耗曲线','View quota burn curve');
 const buttonKey=key+'-'+reset+'-'+groupLabel;
 const opened=open===buttonKey;
 const toggle=e=>{e.stopPropagation();setOpen(prev=>prev===buttonKey?'':buttonKey)};
 const info={key,groupLabel,window:weekly?'weekly':'5h',points,sampleCount:period?.sampleCount,observedAtMs:observed,resetTimeMs:showReset?reset:null,
  observedFraction:pct/100,likelyReset:false,tone:pct<10?'critical':pct<25?'warning':'ok'};
 return h('div',{className:'pt-quota pt-local-period','data-testid':'pt-quota-'+key},
  h('div',{className:'pt-row','data-pt-tip':pace?.tooltip||(current?text('观测于 ','Observed ')+quotaDateLabel(observed):hint),'data-testid':weekly?'agy-quota-panel-weekly-row-'+index:undefined},
   weekly?h('span',{className:'pt-weekly-raw','data-testid':'pt-weekly-raw-'+index},
    h('span',null,label+text(' · 7 天',' · 7 days')),
    h('span',null,text('已用 ','Used ')+(100-pct).toFixed(1)+'%')):h('span',null,label),
   h('span',{className:'pt-local-quota-value'},weekly&&h('span',{className:'pt-weekly-left'},text('剩余','Left')),h('span',null,pctText),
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
   quotaBreakdown(period,key,weekly,current,attributable,metrics,showUsage,toggleUsage,retry),
   h('span',{className:'pt-muted',title:hint,'data-pt-tip':hint},showReset?(weekly?text('重置 ','Resets '):'')+quotaDateLabel(reset):'')),
  opened&&h(QuotaFloating,{anchor,id,info,pace,setOpen}));
}
// Weekly history is a separate calculation. Only backend-normalized full
// capacity is charted. Raw spend and used tokens are never comparison inputs.
const weeklyPlans=[['Pro Lite','prolite',100,10],['Pro','pro',200,20],['Pro Max','promax',500,50]];
function weeklyFactor(n){return Number.isFinite(n)&&n>=.01&&n<=1000}
function weeklyTime(n){return Number.isSafeInteger(n)&&n>0&&n<=8640000000000000}
function weeklyFlags(o){return Array.isArray(o?.flags)?o.flags:[]}
function weeklyKey(p){return p?String(p.key??p.reset):''}
const weeklySpan=7*86400000;
function alignedWeek(p){return p?.basis==='Plus'&&Array.isArray(p.parts)}
function alignedHistory(h){return h?.weekly?.basis==='Plus'&&h.weekly.mode==='weekly'&&Array.isArray(h.weekly.periods)}
function weeklyDate(p,full=false){
 if(!p||!weeklyTime(p.start)||!weeklyTime(p.end)||p.end<=p.start)return text('日期未知','Unknown dates');
 const start=new Date(p.start),end=new Date(p.end),long=full||start.getFullYear()!==end.getFullYear();
 const label=t=>quotaDateLabel(t,long).split(' ')[0];
 return label(p.start)+' – '+label(p.end);
}
function weeklyPlanLabel(p){
 if(alignedWeek(p)){
  const plans=Array.isArray(p.plans)?p.plans.filter(v=>typeof v==='string'&&v):[];
  if(plans.length>1)return text('多档分段折算','Multiple tiers');
  if(!p.parts.length)return text('无有效采样','No readings');
  if(!p.plan||!weeklyFactor(p.multiplier))return text('按区间折算','By interval');
 }
 const tier=weeklyPlans.find(([plan])=>plan===p?.plan);
 const plan=tier?tier[0]+' ('+tier[2]+')':p?.plan||text('套餐未知','Unknown plan');
 return plan+(weeklyFactor(p?.multiplier)?' · '+p.multiplier+'×':' · '+text('倍率未知','Unknown factor'));
}
function weeklyUnit(p,metric){
 // An aligned week may join several already normalized tiers. An aggregate
 // does not have a meaningful single multiplier. Never divide it again.
 if(!alignedWeek(p)&&(!weeklyFactor(p?.multiplier)||weeklyFlags(p).includes('mixed_plans')))return null;
 const value=metric==='tokens'?p.plusTokens:p.plusCostUsd;
 return Number.isFinite(value)&&value>0?value:null;
}
function weeklyAmount(n,metric){
 if(!Number.isFinite(n)||n<0)return '—';
 if(metric==='tokens')return quotaTokenLabel(Math.round(n));
 const value=globalThis.__ptMoney.formatCurrency(n,extra.currency||'USD',extra.rates||{});
 return n>0&&/0/.test(value)&&!/[1-9]/.test(value)?'<'+value.replace(/0(?=\D*$)/,'1'):value;
}
function weeklyExplanation(key){
 switch(key){
  case 'partial_week':return text('仅部分区间计入','Partial intervals only');
  case 'boundary_gap':return text('跨越周界，无法可靠拆分','Crosses a week boundary and cannot be split reliably');
  case 'limited_span':return text('观测跨度较短','Limited coverage');
  case 'scan_boundary':return text('本机记录只覆盖部分周期','History covers only part of this cycle');
  case 'delayed_reset':return text('重置时间顺延','Delayed reset');
  case 'unknown_plan':return text('套餐无法确认','Plan unavailable');
  case 'no_current':return text('缺少本期记录','No current record');
  case 'no_previous':return text('没有上期记录','No previous record');
  case 'missing_week':return text('缺少相邻周记录，无法环比','Missing adjacent week');
  case 'unknown_multiplier':return text('缺少折算倍率，请在折算设置中补充','Missing multiplier. Check conversion settings');
  case 'incomplete':return text('本机记录不完整','Incomplete local records');
  case 'different_models':return text('模型构成有变化','Model mix changed');
  case 'different_speed':return text('速度档位不同','Different speed tiers');
  case 'cache_change':return text('缓存命中率变化','Cache hit rate changed');
  case 'conflict':return text('额度记录冲突','Conflicting quota readings');
  case 'missing_price':return text('缺少有效 API 参考价','Missing API reference prices');
  case 'partial_price':return text('仅按完整报价区间估算','Estimated only from fully priced intervals');
  case 'short_window':return text('短时样本','Short observation window');
  case 'concentrated':return text('样本集中','Concentrated sample');
  case 'late_sample':return text('缺少周期前段读数','Missing early readings');
  case 'unmatched_usage':return text('部分扣量未匹配到请求','Some usage could not be matched to requests');
  case 'mixed_models':return text('涉及多个模型','Multiple models used');
  case 'mixed_plans':return text('同一周期内更换了套餐','Plan changed within a cycle');
  case 'plan_change':return text('套餐有变动','Plan changed');
  case 'early_reset':return text('提前重置','Early reset');
  case 'gap':return text('采样间隔较长','Long gap between readings');
  case 'jump':return text('额度读数有跳变','Abrupt balance change');
  case 'no_common_metric':return text('两期没有可比较的同一指标','No common metric');
  default:return text('有效样本不足','Not enough reliable samples');
 }
}
function weeklyWarnings(p){
 const flags=[...new Set(weeklyFlags(p))].filter(flag=>['sparse','insufficient_samples','gap','mixed_models','different_models','different_speed','cache_change','conflict','jump','plan_change','early_reset',
  'missing_week','unknown_multiplier','missing_price','partial_price','mixed_plans','incomplete','short_window','concentrated','late_sample','unmatched_usage','partial_week','boundary_gap'].includes(flag));
 return flags.map(weeklyExplanation).join(text('，',', '));
}
const weakSamples=['short_window','concentrated','late_sample'];
function weeklySample(p){
 if(alignedWeek(p))return '';
 return weakSamples.find(key=>p?.reason===key||weeklyFlags(p).includes(key))||'';
}
function weeklyObservedTime(p){
 if(!weeklyTime(p?.firstAt))return '';
 if(p.samples===1||p.observedSpanMs===null||p.firstAt===p.lastAt)return quotaDateLabel(p.firstAt,true)+text(' · 单次读数',' · Single reading');
 if(!weeklyTime(p.lastAt)||p.lastAt<p.firstAt)return '';
 const span=Number.isFinite(p.observedSpanMs)&&p.observedSpanMs>=0?p.observedSpanMs:p.lastAt-p.firstAt;
 const start=quotaDateLabel(p.firstAt,true),end=quotaDateLabel(p.lastAt,true);
 const seconds=ms=>':'+String(new Date(ms).getSeconds()).padStart(2,'0');
 const range=start+seconds(p.firstAt)+' – '+(start.slice(0,10)===end.slice(0,10)?end.slice(11):end)+seconds(p.lastAt);
 const duration=ms=>ms<60000?+(ms/1000).toFixed(3)+text(' 秒',' s'):ms<3600000?+(ms/60000).toFixed(2)+text(' 分钟',' min'):
  +(ms/3600000).toFixed(2)+text(' 小时',' h');
 const paired=Number.isFinite(p.pairedSpanMs)&&p.pairedSpanMs>=0&&p.pairedSpanMs<span?
  ' · '+text('配对跨度 ','Matched span ')+duration(p.pairedSpanMs):'';
 return range+' · '+text('读数跨度 ','Reading span ')+duration(span)+paired;
}
function weeklyCoverageLabel(p){
 const v=p?.costCoveragePct;
 if(!Number.isFinite(v)||v<0||v>100||!(p.spentPct>0))return '';
 const pct=v>99.9&&v<100?'>99.9':v>0&&v<.1?'<0.1':String(+v.toFixed(1));
 return text('已配对扣量的计价覆盖率 ','Pricing coverage of matched usage ')+pct+'%';
}
function weeklyCoverage(p){
 if(!p?.partialCost||weeklyUnit(p,'costUsd')==null)return '';
 return [weeklyExplanation('partial_price'),weeklyCoverageLabel(p),text('低置信','Low confidence')].filter(Boolean).join(' · ');
}
function weeklyPeriodTip(p){
 if(!p)return '';
 const parts=[weeklyDate(p,true)+' · '+weeklyPlanLabel(p)];
 const span=weeklyObservedTime(p);
 if(span)parts.push(span);
 if(Number.isFinite(p.spentPct))parts.push(text('有效扣量 '+Number(p.spentPct.toFixed(6))+' 个百分点','Matched use '+Number(p.spentPct.toFixed(6))+' percentage points'));
 const factor=weeklyFactor(p.multiplier)?' ÷ '+p.multiplier:'';
 for(const [key,raw,name] of [['tokens',p.fullTokens,'Token'],['costUsd',p.fullCostUsd,text('API 参考费','API cost')]]){
  if(!Number.isFinite(raw)||raw<=0)continue;
  const unit=weeklyUnit(p,key);
  parts.push(text('原档满额 ','Full plan ')+name+' '+weeklyAmount(raw,key)+(unit==null?'':factor+' = '+weeklyAmount(unit,key)+' / Plus'));
 }
 const coverage=weeklyCoverage(p);
 if(coverage)parts.push(coverage);
 if(coverage&&Number.isFinite(p.costSpentPct))parts.push(text('完整报价区间消耗 ','Fully priced usage ')+Number(p.costSpentPct.toFixed(2))+text(' 个百分点',' percentage points'));
 const note=weeklyWarnings(p);
 if(note)parts.push(note);
 return parts.join(' · ');
}
// The two comparison cards sit immediately below the trend verdict. Keep
// their hover text short; per-interval formulas remain in the drill-down.
function weeklyCardTip(p,metric){
 if(!p)return '';
 const value=weeklyUnit(p,metric),flags=weeklyFlags(p);
 const priority=weeklySample(p)||['missing_week','conflict','unknown_multiplier','mixed_plans','insufficient_samples',
  'partial_week','partial_price','missing_price','boundary_gap','limited_span','gap','jump'].find(k=>flags.includes(k));
 const amount=value==null?text('暂无估值','No estimate'):'1× Plus · '+weeklyAmount(value,metric)+(metric==='tokens'?' Token':'');
 const more=alignedWeek(p)?text('展开周内构成查看详情','See weekly breakdown'):text('选中图表点查看详情','Select the chart point for details');
 return [weeklyDate(p,true),amount,priority&&weeklyExplanation(priority),more].filter(Boolean).join('\n');
}
function weeklyConfidence(p){
 const level=weeklySample(p)?'low':['high','medium','low'].includes(p?.confidence)?p.confidence:'none';
 const name={high:text('高置信','High'),medium:text('中置信','Medium'),low:text('低置信','Low'),none:text('待估算','Pending')}[level];
 const tip=weeklyWarnings(p)||text('按本机样本覆盖和稳定性评估。','Based on coverage and stability of local samples.');
 return h('span',{className:'pt-weekly-confidence','data-level':level,'data-pt-tip':tip,title:tip},name);
}
function weeklyDelta(history,metric){
 const raw=history.comparisons?.[metric]||(history.comparison?.metric===metric?history.comparison:null);
 const aligned=history.mode==='weekly',cycles=history.mode==='reset';
 const current=history.current,previous=history.previous,early=!aligned&&raw?.relation==='early_reset';
 const limited=!aligned&&(weeklySample(current)||weeklySample(previous)||weeklySample(raw));
 if(limited&&(!raw?.reason||weakSamples.includes(raw.reason))){
  const late=limited==='late_sample';
  const which=weeklySample(current)?text(late?'本期':'本期为','Current period · '):weeklySample(previous)?text(late?'上期':'上期为','Prior period · '):'';
  return {label:which+weeklyExplanation(limited)+text('，不参与环比',', excluded from comparison'),
   direction:'unknown',confidence:'low',early,flags:[limited]};
 }
 const pct=raw?.changePct;
 const a=weeklyUnit(current,metric),b=weeklyUnit(previous,metric);
 const separation=current?.reset-previous?.reset;
 const possible=a!=null&&b!=null&&Number.isFinite(pct)&&!raw?.reason&&['stable','increase','decrease'].includes(raw?.direction)&&
   (!raw?.metric||raw.metric===metric)&&separation>0&&separation<14*86400000&&(!aligned||separation===weeklySpan);
 if(!possible){
  const reason=raw?.reason||(!current?'no_current':!previous?'no_previous':separation>=14*86400000||aligned&&separation!==weeklySpan?'missing_week':!aligned&&(!weeklyFactor(current?.multiplier)||!weeklyFactor(previous?.multiplier))?'unknown_multiplier':'no_common_metric');
  const label=reason==='different_models'?text('模型构成不同，无法直接判断 Token 增减','Different model mixes prevent a direct Token comparison'):weeklyExplanation(reason);
  return {label,direction:'unknown',confidence:'none',early,flags:raw?.flags};
 }
 const direction=raw.direction;
 const precision=Math.abs(pct)>5&&Math.abs(pct)<5.05||pct!==0&&Math.abs(pct)<.05?6:1;
 const magnitude=(precision===1?Math.abs(pct).toFixed(1):String(Math.abs(pct)))+'%';
 const signed=(pct<0?'−':pct>0?'+':'')+magnitude;
 const zh=direction==='stable'?'基本不变（'+signed+'）':(direction==='increase'?'多了 ':'少了 ')+magnitude;
 const en=direction==='stable'?'Steady vs. '+(early||cycles?'prior period':'last week')+' ('+signed+')':
  magnitude+(direction==='increase'?' more than ':' less than ')+(early||cycles?'the prior period':'last week');
 const label=text((early||cycles?'本期较上期':'相比上周')+zh+(early?'（提前重置）':''),en+(early?' (early reset)':''));
 return {...raw,direction,label,early};
}
function weeklyIncluded(p,metric){
 if(p?.included===false||p?.excludedReason||weeklySample(p))return false;
 const eligible=metric==='tokens'?p?.tokenIncluded:p?.costIncluded;
 return eligible!==false&&weeklyUnit(p,metric)!=null;
}
function weeklySinglePart(p,metric){
 if(!alignedWeek(p)||p.plans?.length>1)return null;
 const active=p.parts.filter(part=>weeklyIncluded(part,metric));
 return active.length===1?active[0]:null;
}
function weeklyTarget(plan,reference,p,settings,metric){
 if(!p)return null;
 // Per-reset overrides are already reflected in the backend's normalized
 // parts. A synthetic seven-day endpoint is not an override key.
 const single=weeklySinglePart(p,metric);
 if(single?.plan===plan&&weeklyFactor(single.multiplier))return single.multiplier;
 if(!alignedWeek(p)&&p.plan===plan&&weeklyFactor(p.multiplier))return p.multiplier;
 const override=!alignedWeek(p)&&settings?.weeks?.find(w=>w.plan===plan&&w.reset===p.reset);
 if(weeklyFactor(override?.multiplier))return override.multiplier;
 if(weeklyFactor(settings?.plans?.[plan]))return settings.plans[plan];
 return weeklyTime(p.firstAt)&&p.firstAt>=Date.UTC(2026,9,30)?reference:null;
}
function weeklyOfficial(p){
 if(!p||alignedWeek(p))return '';
 const valid=n=>Number.isFinite(n)&&n>=0&&n<=100;
 const used=(value,left)=>valid(value)?value:valid(left)?100-left:null;
 const first=used(p.firstUsedPct,p.firstRemainingPct),last=used(p.lastUsedPct,p.lastRemainingPct);
 if(first==null||last==null)return '';
 const percent=n=>Number(n.toFixed(4))+'%';
 const reading=percent(first)+(p.samples===1||weeklyTime(p.firstAt)&&p.firstAt===p.lastAt?'':' → '+percent(last));
 const state=p.windowState==='early_reset'?text('提前重置','Early reset'):
  p.observationState==='partial'?text('仅部分观测','Partial coverage'):'';
 return [text('官方 7 天额度 · 已用 ','Reported 7-day quota · used ')+reading,state].filter(Boolean).join(' · ');
}
function weeklyObservation(p,metric){
 if(!p)return null;
 const limited=weeklySample(p),span=weeklyObservedTime(p);
 const positive=x=>Number.isFinite(x)&&x>0;
 const count=x=>Number.isSafeInteger(x)&&x>=0?x.toLocaleString(language()):'';
 const points=x=>+x.toFixed(6);
 const measure=[],coverage=weeklyCoverageLabel(p),pricing=[];
 if(count(p.requests))measure.push(text('计入 '+count(p.requests)+' 次请求',count(p.requests)+' matched requests'));
 if(Number.isFinite(p.spentPct)&&p.spentPct>=0)measure.push(text('有效扣量 '+points(p.spentPct)+' 个百分点',points(p.spentPct)+' percentage points matched'));
 if(positive(p.unmatchedSpentPct))measure.push(text('另有 '+points(p.unmatchedSpentPct)+' 个百分点未配对',points(p.unmatchedSpentPct)+' percentage points unmatched'));
 if(positive(p.usedTokens))measure.push(count(p.usedTokens)+' Token');
 // Preserve the precision of a small USD numerator before extrapolating it.
 const cost=positive(p.usedCostUsd)&&(!extra.currency||extra.currency==='USD')&&p.usedCostUsd>=.000001?
  '$'+p.usedCostUsd.toLocaleString('en-US',{minimumFractionDigits:2,maximumFractionDigits:6}):weeklyAmount(p.usedCostUsd,'costUsd');
 if(positive(p.usedCostUsd))measure.push(text('API 参考费 ','API equivalent ')+cost);
 if(coverage){
  const detail=Number.isFinite(p.costSpentPct)&&p.costSpentPct>=0?
   text('（',' (')+points(p.costSpentPct)+' / '+points(p.spentPct)+text(' 个百分点）',' percentage points)'):'';
  pricing.push(coverage+detail);
  if(p.pricedRequests<p.requests&&count(p.pricedRequests))pricing.push(text('完整计价 '+count(p.pricedRequests)+' 次请求',count(p.pricedRequests)+' fully priced requests'));
  pricing.push(text('不代表整周覆盖','Not a measure of weekly coverage'));
 }
 const tokens=metric==='tokens',used=tokens?p.usedTokens:p.usedCostUsd,denom=tokens?p.spentPct:p.costSpentPct;
 const full=tokens?p.fullTokens:p.fullCostUsd,unit=weeklyUnit(p,metric);
 const raw=tokens?count(used)+' Token':cost;
 const fullLabel=weeklyAmount(full,metric);
 const projection=positive(used)&&positive(denom)&&positive(full);
 const official=weeklyOfficial(p);
 if(!span&&!measure.length&&!projection&&!limited&&!official)return null;
 return h('div',{className:'pt-weekly-observation','data-testid':'pt-weekly-observation',
   'data-sample':limited||'standard','data-confidence':limited?'low':p.confidence||'none'},
  h('div',{className:'pt-weekly-observation-head'},
   h('span',{'data-testid':'pt-weekly-observed-time'},text('本机观测','Local readings')+(span?' · '+span:'')),weeklyConfidence(p)),
  official&&h('p',{'data-testid':'pt-weekly-official'},official),
  limited&&h('p',{className:'pt-weekly-caution'},weeklyExplanation(limited)+text('，不能代表整周，不参与环比和连线。',' reflects only part of the week. Excluded from comparisons and trend lines.')),
  !!measure.length&&h('p',{'data-testid':'pt-weekly-measured'},measure.join(' · ')),
  !!pricing.length&&h('p',{'data-testid':'pt-weekly-pricing'},pricing.join(' · ')),
  projection&&h('div',{className:'pt-weekly-math','data-testid':'pt-weekly-projection'},
   h('span',null,h('b',null,text('100% 满额','100% estimate')),raw+' × 100 ÷ '+points(denom)+' ≈ '+fullLabel),
   unit!=null&&h('span',null,h('b',null,'1× Plus'),fullLabel+' ÷ '+p.multiplier+' ≈ '+weeklyAmount(unit,metric))));
}
function weeklyComposition(p,original,metric,onBasis){
 if(!alignedWeek(p))return null;
 const parts=p.parts,excluded=parts.filter(part=>!weeklyIncluded(part,metric)).length;
 const boundary=p.excludedReasons?.includes('boundary_gap');
 const count=parts.length-excluded;
 const title=text('周内构成','Weekly breakdown')+' · '+text(count+' 段计入',count+' included')+
  (excluded?text('，'+excluded+' 段未计入',', '+excluded+' excluded'):'');
 return h('details',{className:'pt-weekly-composition','data-testid':'pt-weekly-composition'},
  h('summary',null,title),
  h('div',{className:'pt-weekly-parts'},
   h('p',{className:'pt-weekly-note'},text('按当前周重置点每 7 天分组。各段先折成 1 份 Plus，再按有效扣量加权。短时或过度集中的记录可以查看，不代表整周。',
    'Weeks run back seven days from the current reset. Each interval is normalized to one Plus unit and weighted by matched usage. Brief or concentrated samples remain available for inspection.')),
   boundary&&h('p',{className:'pt-weekly-note'},weeklyExplanation('boundary_gap')+text('，该段未计入。','. This interval is excluded.')),
   ...parts.map((part,i)=>{
    const history=original.find(r=>r.reset===part.reset&&(!part.plan||!r.plan||part.plan===r.plan));
    const included=weeklyIncluded(part,metric),unit=weeklyUnit(part,metric);
    const fees=metric==='costUsd',spent=fees?part.costSpentPct:part.spentPct;
    const ratio=fees&&Number.isFinite(part.spentPct)&&part.spentPct>spent?' / '+Number(part.spentPct.toFixed(4)):'';
    const amount=Number.isFinite(spent)&&spent>0?Number(spent.toFixed(4))+ratio:'';
    const weighted=amount?text((fees?'计价扣量 ':'有效扣量 ')+amount+' 个百分点',amount+(fees?' priced':' matched')+' percentage points'):'';
    const reason=part.excludedReason||weeklySample(part)||(fees&&weeklyIncluded(part,'tokens')?'missing_price':'insufficient_samples');
    const outcome=included?text('计入','Included')+' · 1× Plus '+weeklyAmount(unit,metric):
     text('保留记录，不计入','Retained, excluded')+' · '+weeklyExplanation(reason);
    const observed=weeklyObservedTime(part),stamp=weeklyTime(part.reset)?text('重置点 ','Reset ')+quotaDateLabel(part.reset,true):'';
    return h('div',{key:i,className:'pt-weekly-part','data-testid':'pt-weekly-part-'+i,'data-included':String(included),
     'data-reset':String(part.reset),'data-pt-tip':weeklyPeriodTip(part)},
     h('strong',null,[weeklyDate(part,true),weeklyPlanLabel(part)].join(' · ')),
     h('span',null,[outcome,weighted,weeklyOfficial(part)].filter(Boolean).join(' · ')),
     h('small',null,[observed,stamp].filter(Boolean).join(' · '),
      history&&h('button',{className:'pt-weekly-inspect',type:'button','data-testid':'pt-weekly-inspect-'+i,
       onClick:()=>onBasis?.('reset',weeklyKey(history))},text('查看原周期','Inspect cycle'))));
   }),
   !parts.length&&h('p',{className:'pt-weekly-note'},text('这一周没有可核对的区间。','No recorded intervals for this week.'))));
}
function WeeklyHistoryContent({history:source,settings={},metric='costUsd',selectedKey,onSelect,onMetric,basis='weekly',onBasis}){
 const modes=alignedHistory(source),weekly=modes&&basis!=='reset';
 const history=weekly?source.weekly:modes?{...source,mode:'reset'}:source;
 const switcher=modes&&h('div',{className:'pt-weekly-basis',role:'group','aria-label':text('统计方式','Group history by')},
  h('button',{type:'button','aria-pressed':weekly,'data-testid':'pt-weekly-basis-week',onClick:()=>onBasis?.('weekly')},text('按周','By week')),
  h('button',{type:'button','aria-pressed':!weekly,'data-testid':'pt-weekly-basis-reset',onClick:()=>onBasis?.('reset')},text('按重置周期','By reset cycle')));
 if(!history.periods.length)return h(R.Fragment,null,switcher,
  h('p',{className:'pt-weekly-note'},text('此视图暂无可用记录。','No records for this view.')));
 const periods=history.periods,selected=periods.find(p=>weeklyKey(p)===selectedKey)||history.current||periods[0];
 const pick=weeklyKey(selected),delta=weeklyDelta(history,metric);
 const selectedValue=weeklyUnit(selected,metric),unit=metric==='tokens'?'Token':text('API 参考费','API equivalent')+' ('+(extra.currency||'USD')+')';
 const formatValue=value=>weeklyAmount(value,metric);
 const points=periods.map(p=>({key:weeklyKey(p),start:p.start,end:p.end,value:weeklyUnit(p,metric),label:weeklyDate(p,true),plan:p.plan,
  estimated:true,flags:weekly?weeklyFlags(p).filter(f=>!weakSamples.includes(f)):weeklyFlags(p),
  confidence:weeklySample(p)?'low':p.confidence,gap:weeklyFlags(p).includes('missing_week')}));
 const tab=(name,label)=>h('button',{type:'button','data-testid':'pt-weekly-'+name,'aria-pressed':name===metric,onClick:()=>onMetric?.(name)},label);
 const periodCard=(p,primary)=>{
  const tag=weekly?(primary?text('本周满额预测','This week · forecast'):text('上周满额预测','Last week · forecast')):
   primary?(modes||delta.early?text('本期','This period'):text('本周','This week')):
    modes||delta.early?text('上期','Last period'):text('上周','Last week');
  const value=weeklyUnit(p,metric);
  const hint=weeklyCardTip(p,metric)||weeklyExplanation(primary?'no_current':'no_previous');
  const coverage=metric==='costUsd'?weeklyCoverage(p):'';
  return h('div',{className:'pt-weekly-period','data-current':String(primary),'data-testid':primary?'pt-weekly-current':'pt-weekly-previous',
   title:hint,'data-pt-tip':hint,'data-pt-tip-place':'bottom'},
   h('span',null,tag+' · 1× Plus'),h('strong',null,value==null?text('暂无估值','No estimate'):formatValue(value)),
   h('small',null,p?weeklyDate(p)+' · '+weeklyPlanLabel(p):weeklyExplanation(primary?'no_current':history.comparisons?.[metric]?.reason==='missing_week'?'missing_week':'no_previous')),
   weeklySample(p)&&h('small',{className:'pt-weekly-caution'},weeklyExplanation(weeklySample(p))+' · '+text('低置信','Low confidence')),
   coverage&&h('small',{'data-testid':primary?'pt-weekly-current-coverage':'pt-weekly-previous-coverage'},coverage));
 };
 const conversion=([plan,key,amount,standard])=>{
  const multiple=weeklyTarget(plan,standard,selected,settings,metric);
  const value=weeklyFactor(multiple)&&selectedValue!=null?multiple*selectedValue:null;
  const formula=value!=null?formatValue(selectedValue)+' × '+multiple:!multiple?text('未设倍率','No multiplier'):text('单位估值不足','No unit estimate');
  const tip=plan+' · '+formula+(value==null?'':' = '+formatValue(value));
  return h('div',{className:'pt-weekly-pro',key,'data-testid':'pt-weekly-pro-'+key,'data-pt-tip':tip,title:tip},
   h('span',null,plan+' ('+amount+')'),h('strong',null,formatValue(value)),h('small',null,formula));
 };
 const row=(p,i)=>{
  const k=weeklyKey(p),tip=weeklyPeriodTip(p);
  return h('button',{className:'pt-weekly-row',type:'button',key:k,'aria-pressed':k===pick,'data-testid':'pt-weekly-row-'+i,'data-reset':String(p.reset),
   'data-pt-tip':tip,title:tip,onClick:()=>onSelect?.(k)},
   h('span',null,h('strong',null,weeklyDate(p,true)),h('small',null,weeklyPlanLabel(p))),
   h('span',{'data-label':'Plus Token'},weeklyAmount(weeklyUnit(p,'tokens'),'tokens')),
   h('span',{'data-label':text('Plus 参考费','Plus cost')},weeklyAmount(weeklyUnit(p,'costUsd'),'costUsd')),weeklyConfidence(p));
 };
 const reason=selectedValue==null?(!weekly&&!weeklyFactor(selected?.multiplier)?weeklyExplanation('unknown_multiplier'):
  weeklyWarnings(selected)||weeklyExplanation(metric==='tokens'?'insufficient_samples':'missing_price')):metric==='costUsd'?weeklyCoverage(selected)||weeklyWarnings(selected):weeklyWarnings(selected);
 const risk=weeklyFlags(delta).filter(f=>['different_models','different_speed','cache_change'].includes(f)).map(weeklyExplanation).join(text('，',', '));
 const cause=['partial_week','boundary_gap','partial_price','missing_price','gap','limited_span','scan_boundary','jump','sparse'].find(f=>weeklyFlags(delta).includes(f));
 const low=weekly&&delta.confidence==='low'&&delta.direction!=='unknown'?
  text('低置信估算 · ','Low-confidence estimate · ')+weeklyExplanation(cause||'limited_span'):'';
 const split=weekly&&selectedValue!=null&&!weeklySinglePart(selected,metric)&&selected?.parts?.length>1;
 return h(R.Fragment,null,switcher,
  h('div',{className:'pt-weekly-summary'},
   h('div',{className:'pt-weekly-result'},
    h('strong',{className:'pt-weekly-change','data-direction':delta.direction,'data-confidence':delta.confidence,'data-testid':'pt-weekly-comparison',
     'aria-live':'polite'},delta.label),weeklyConfidence(delta)),
   h('div',{className:'pt-weekly-tabs',role:'group','aria-label':text('比较指标','Compare by')},tab('costUsd',text('API 参考费','API cost')),tab('tokens','Token'))),
  h('div',{className:'pt-weekly-pair'},periodCard(history.current,true),periodCard(history.previous,false)),
  (low||risk)&&h('p',{className:'pt-weekly-note'+(low?' pt-weekly-caution':''),'data-testid':'pt-weekly-confidence-note'},
   [low,risk&&risk+text('，可能影响估算。',' may affect estimates.')].filter(Boolean).join(' · ')),
  h('h4',{className:'pt-weekly-chart-title'},text('每 1 份 Plus · 满额预测','Estimated capacity per Plus unit')+' · '+unit,
   points.some(p=>p.value!=null&&weeklySample(p))&&h('span',{className:'pt-weekly-legend','data-testid':'pt-weekly-legend'},
    points.some(p=>p.value!=null&&weeklySample(p)==='late_sample')?
     text('短时、集中或缺少周期前段读数的样本，不连线、不参与环比','Brief, concentrated or late samples are excluded from trends and comparisons'):
     text('短时或集中样本，不连线、不参与环比','Short or concentrated samples excluded from trends and comparisons'))),
  h(QuotaUnitChart,{points,selectedKey:pick,onSelect,unit,formatValue}),
  h('div',{className:'pt-weekly-equivalents'},
   h('div',{className:'pt-weekly-selection','data-testid':'pt-weekly-selected','data-reset':String(selected?.reset??'')},
    h('span',null,(split?text('按通用倍率换算','Using plan multipliers'):weekly?text('按所选周换算','Selected week'):text('按所选周期换算','Selected cycle'))+' · '+weeklyDate(selected,true)),
    h('strong',null,'1× Plus = '+formatValue(selectedValue))),
   reason&&(!weeklySample(selected)||selectedValue==null||selected?.partialCost)&&h('p',{className:'pt-weekly-note'},reason),
   weekly?weeklyComposition(selected,source.periods,metric,onBasis):weeklyObservation(selected,metric),
   h('div',{className:'pt-weekly-pro-grid'},...weeklyPlans.map(conversion))),
  h('details',{className:'pt-weekly-ledger','data-testid':'pt-weekly-ledger'},
   h('summary',null,text('各期明细 · Plus 等效满额','Cycle details · Plus equivalents')+' ('+periods.length+')'),
   h('div',{className:'pt-weekly-rows'},
    h('div',{className:'pt-weekly-row pt-weekly-columns'},h('span',null,text('日期与套餐','Cycle and plan')),h('span',null,'Plus Token'),
     h('span',null,text('Plus 参考费','Plus cost')),h('span',null,text('置信度','Confidence'))),...periods.map(row))),
  h('p',{className:'pt-weekly-note'},weekly?text('按周重置点对齐，每 7 天比较一次满额预测。变化在 ±5% 内视为基本不变。API 参考费为本机估算，倍率可调。','Full-capacity forecasts use seven-day intervals aligned to the current reset. Changes within ±5% are steady. API costs are local estimates. Multipliers can be adjusted.'):
   text('本机估算。每期先推算 100% 满额，再除以该期倍率。变化在 ±5% 内视为基本不变。API 参考费不代表账单，倍率为可修改的参考假设。',
   'Local estimates divide each projected 100% capacity by its plan multiplier. Changes within ±5% are steady. API costs are estimates, not charges. Multipliers are adjustable assumptions.')));
}
function weeklyOverrides(settings){
 const plans={},weeks=[];
 for(const [name] of weeklyPlans)if(weeklyFactor(settings?.plans?.[name]))plans[name]=settings.plans[name];
 for(const w of Array.isArray(settings?.weeks)?settings.weeks:[]){
  if(weeklyPlans.some(([plan])=>plan===w?.plan)&&weeklyTime(w.reset)&&weeklyFactor(w.multiplier))weeks.push({plan:w.plan,reset:w.reset,multiplier:w.multiplier});
 }
 return {plans,weeks};
}
function weeklyDraft(settings,periods,pick){
 const saved=weeklyOverrides(settings),plans={},weeks={};
 for(const [plan] of weeklyPlans)plans[plan]=saved.plans[plan]!=null?String(saved.plans[plan]):'';
 for(const item of saved.weeks)weeks[item.plan+'@'+item.reset]=String(item.multiplier);
 const options=periods.filter(p=>weeklyPlans.some(([plan])=>plan===p.plan)&&weeklyTime(p.reset)&&!weeklyFlags(p).some(f=>f==='mixed_plans'||f==='conflict'));
 const key=weeklyKey(options.find(p=>weeklyKey(p)===pick)||options[0]);
 return {plans,weeks,options,key};
}
function weeklyOriginKey(history,selectedWeek,selectedReset){
 const week=history.weekly.periods.find(p=>weeklyKey(p)===selectedWeek)||history.weekly.current;
 const origins=history.periods.filter(p=>week?.parts?.some(part=>part.reset===p.reset&&part.plan===p.plan));
 const chosen=origins.find(p=>weeklyKey(p)===selectedReset)||origins[0]||history.current;
 return weeklyKey(chosen);
}
function weeklySavePayload(draft){
 function read(value){
  const s=String(value??'').trim().replace(',','.');
  if(s==='')return null;
  if(!/^(?:\d+|\d*\.\d{1,4})$/.test(s)||!weeklyFactor(Number(s)))throw Error('factor');
  return Number(s);
 }
 const result={plans:{},weeks:[]};
 for(const [plan] of weeklyPlans){
  const value=read(draft.plans[plan]);if(value!=null)result.plans[plan]=value;
 }
 for(const [key,s] of Object.entries(draft.weeks)){
  const [plan,id]=key.split('@'),reset=Number(id),multiplier=read(s);
  if(multiplier!=null&&weeklyTime(reset)&&weeklyPlans.some(([name])=>name===plan))result.weeks.push({plan,reset,multiplier});
 }
 if(result.weeks.length>64)throw Error('limit');
 return result;
}
function WeeklyHistorySettings({draft,edit,save,cancel,busy,error}){
 const current=draft.options.find(p=>weeklyKey(p)===draft.key),weekId=current&&current.plan+'@'+current.reset;
 function field(name,code,value,placeholder,update){
  return h('label',{className:'pt-weekly-field',key:code},h('span',null,name),
   h('input',{type:'text',inputMode:'decimal',autoComplete:'off',disabled:busy,value,placeholder,maxLength:12,'data-testid':'pt-weekly-'+code,
    onChange:e=>update(e.target.value)}));
 }
 const control=(role,name,action)=>h('button',{className:'pt-weekly-'+role,'data-testid':'pt-weekly-'+role,type:'button',disabled:busy,onClick:action},name);
 return h('div',{className:'pt-weekly-settings-panel','data-testid':'pt-weekly-settings-panel'},
  h('p',{className:'pt-weekly-note'},text('Plus 固定为 1。输入相对 Plus 的倍率，留空沿用参考值。单期设置优先。倍率范围 0.01–1000，最多四位小数。',
   'Plus is fixed at 1. Leave a plan blank for its reference factor. Cycle overrides take priority. Enter 0.01–1000, with up to four decimal places.')),
  h('div',{className:'pt-weekly-fields'},...weeklyPlans.map(([plan,code,amount,standard])=>
   field(plan+' ('+amount+')','factor-'+code,draft.plans[plan],text('参考 ','Reference ')+standard+'×',
    v=>edit({...draft,plans:{...draft.plans,[plan]:v}})))),
  current&&h('div',{className:'pt-weekly-override'},
   h('label',{className:'pt-weekly-field'},h('span',null,text('指定重置周期','Choose reset cycle')),
    h('select',{'data-testid':'pt-weekly-period-select',disabled:busy,value:draft.key,onChange:e=>edit({...draft,key:e.target.value})},
     ...draft.options.map(p=>h('option',{key:weeklyKey(p),value:weeklyKey(p)},weeklyDate(p,true)+' · '+p.plan)))),
   field(text('仅此期倍率','Only this cycle'),'period-factor',draft.weeks[weekId]??'',text('沿用套餐','Use plan'),
    v=>edit({...draft,weeks:{...draft.weeks,[weekId]:v}}))),
  error&&h('p',{className:'pt-weekly-message',role:'alert'},error),
  h('div',{className:'pt-weekly-actions'},
   control('reset',text('恢复参考值','Restore defaults'),()=>edit({...draft,plans:Object.fromEntries(weeklyPlans.map(([p])=>[p,''])),weeks:{}})),
   control('cancel',text('取消','Cancel'),cancel),control('apply',busy?text('保存中…','Saving…'):text('应用','Apply'),save)));
}
// Keep historical results separate from the live card. A stable process-local
// scope can outlive individual samples, never an account, plan or weekly reset.
function weeklyScope(base,now){
 const window=base?.groups?.[0]?.weekly,ticket=quotaTicket(base);
 if(!ticket||!validQuotaWindow(window,true,now)||!Array.isArray(base.groups)||base.groups.length!==1)return null;
 const stable=base.historyScopeId;
 if(stable!=null&&(typeof stable!=='string'||!/^[a-f0-9]{24}$/.test(stable)))return null;
 return JSON.stringify([stable||ticket,base.plan,base.groups[0].label,window.reset]);
}
function weeklyResponse(base,reply,now){
 const scope=weeklyScope(base,now);
 if(!scope||scope!==weeklyScope(reply,now)||!Number.isFinite(reply.asOf)||!quotaTicket(reply))return null;
 if(quotaTicket(base)===quotaTicket(reply)){
  if(quotaWithEstimates(base,reply,now)===base)return null;
 }else if(!base.historyScopeId)return null;
 const history=reply.weeklyHistory;
 if(!history)return null;
 if(history.basis!=='Plus'||!Array.isArray(history.periods)||history.periods.length>256)throw Error('history');
 const seen=new Set();
 for(const p of history.periods){
  if(!weeklyTime(p?.reset)||!weeklyTime(p.start)||!weeklyTime(p.end)||p.end<=p.start||p.start>=p.reset||
     (p.plan!=null&&typeof p.plan!=='string')||!weeklyKey(p)||seen.has(weeklyKey(p)))throw Error('history');
  seen.add(weeklyKey(p));
 }
 if(history.current&&history.current.reset!==base.groups[0].weekly.reset)return null;
 if(history.weekly!=null){
  const head=base.groups[0].weekly.reset;
  if(!alignedHistory(history)||history.weekly.periods.length>256)throw Error('history');
  if(history.weekly.current&&history.weekly.current.reset!==head)return null;
  const weeks=new Set();
  for(const p of history.weekly.periods){
   if(!alignedWeek(p)||!weeklyTime(p.reset)||p.reset!==p.end||p.end-p.start!==weeklySpan||
      p.reset>head||(head-p.reset)%weeklySpan!==0||weeks.has(p.reset)||
      p.parts.some(part=>!part||!weeklyTime(part.reset)))throw Error('history');
   weeks.add(p.reset);
  }
 }
 const observed=weeklyTime(history.observedThrough)&&history.observedThrough<=now?history.observedThrough:reply.asOf;
 return {history,settings:weeklyOverrides(reply.historySettings),asOf:observed,ticket:reply.snapshotId,scopeId:reply.historyScopeId};
}
// The same quota ticket may survive many page mounts and auto-refreshes.
let quotaReadSequence=Date.now()*100;
const quotaReadId=()=>'q-'+(++quotaReadSequence);
function WeeklyHistoryPanel({base,ready,manual,now,refresh}){
 const [state,update]=R.useState({status:'loading'}),[metric,choose]=R.useState('costUsd');
 const [basis,setBasis]=R.useState('weekly'),[weekKey,selectWeek]=R.useState(''),[resetKey,selectReset]=R.useState('');
 const [draft,setDraft]=R.useState(null),[error,setError]=R.useState(''),[busy,saving]=R.useState(false);
 const [retry,reload]=R.useReducer(n=>n+1,0);
 const sequence=R.useRef(0),last=R.useRef(null),lock=R.useRef(false),pendingRead=R.useRef(null);
 const history=state.snapshot?.history,settings=state.snapshot?.settings;
 const weekly=basis==='weekly'&&alignedHistory(history);
 const switchBasis=(next,inspect)=>{
  if(next==='reset'&&inspect&&history?.periods.some(p=>weeklyKey(p)===inspect))selectReset(inspect);
  setBasis(next);
 };
 const toggleSettings=()=>{
  if(draft)return edit(null);
  // Never pass synthetic week endpoints to the per-reset multiplier editor.
  const pick=weekly?weeklyOriginKey(history,weekKey,resetKey):resetKey||weeklyKey(history.current);
  edit(weeklyDraft(settings,history.periods,pick));
 };
 const fresh=manual+'-'+retry,turn=quotaTicket(base);
 R.useLayoutEffect(()=>()=>{
  sequence.current++;last.current=null;
  // A scope change unmounts this instance. Never cancel the write channel.
  const pending=pendingRead.current;pendingRead.current=null;
  if(pending){
   const cancel={history:true,snapshotId:pending.snapshotId,requestId:pending.requestId,cancel:true};
   if(pending.historyScopeId)cancel.historyScopeId=pending.historyScopeId;
   invoke('quotaOverview',cancel).catch(()=>{});
  }
 },[]);
 R.useEffect(()=>{
  if(!ready||busy||lock.current)return;
  const prior=last.current;
  if(pendingRead.current){if(prior)prior.fresh=fresh;return}
  if(prior&&prior.fresh===fresh&&(draft||now-prior.at<300000))return;
  const request={history:true,snapshotId:turn,requestId:quotaReadId()};
  if(base.historyScopeId)request.historyScopeId=base.historyScopeId;
  if(prior)request.refresh=true;
  const id=++sequence.current;
  last.current={at:Date.now(),fresh};
  pendingRead.current=request;
  update(old=>({...old,status:'loading'}));
  invoke('quotaOverview',request).then(reply=>{
   if(sequence.current!==id)return;
   const snapshot=weeklyResponse(base,reply,Date.now());
   if(!snapshot){update({status:'changed'});return}
   update({snapshot,status:snapshot.history.periods.length?'ready':'empty'});
  }).catch(()=>{if(sequence.current===id)update({status:'error'})})
    .finally(()=>{if(pendingRead.current===request)pendingRead.current=null});
 },[ready,turn,fresh,now,busy,!!draft]);
 const edit=value=>{setDraft(value);setError('')};
 const save=async()=>{
  if(!draft||lock.current||!state.snapshot||state.status==='loading'||!ready)return;
  let values;
  try{values=weeklySavePayload(draft)}catch(e){
   setError(e.message==='limit'?text('最多可单独设置 64 个周期。','Up to 64 cycle overrides are supported.'):
    text('请填写 0.01–1000 之间的倍率，最多四位小数。','Use a multiplier from 0.01 to 1000 with up to four decimal places.'));return;
  }
  const id=++sequence.current,request={history:true,snapshotId:state.snapshot.ticket,save:values};
  if(state.snapshot.scopeId)request.historyScopeId=state.snapshot.scopeId;
  lock.current=true;saving(true);setError('');
  try{
   const reply=await invoke('quotaOverview',request);
   if(sequence.current!==id)return;
   const snapshot=weeklyResponse(base,reply,Date.now());
   if(!snapshot)throw Error('PROFILE_CHANGED');
   update({snapshot,status:snapshot.history.periods.length?'ready':'empty'});
   last.current={at:Date.now(),fresh};edit(null);
  }catch{
   if(sequence.current===id)setError(text('未能确认保存。请刷新历史并核对后再应用。','Save could not be confirmed. Refresh history and check before applying again.'));
  }finally{if(sequence.current===id){lock.current=false;saving(false)}}
 };
 const status=state.status;
 const timestamp=state.snapshot?quotaDateLabel(state.snapshot.asOf,true):'';
 const refreshText=text('刷新历史估算','Refresh history');
 const label=status==='changed'?text('额度记录已变化，请刷新后查看。','The quota record changed. Refresh to review.'):
  status==='error'?text('暂时无法读取历史记录。','Could not read history.'):
  status==='empty'?text('暂无可比较的周记录。','No weekly records yet.'):
  history?text('正在更新历史估算…','Updating history…'):text('正在读取本机周记录…','Reading local weekly records…');
 return h('section',{className:'pt-card pt-weekly-history','data-testid':'pt-quota-weekly-history','data-state':status,
  'data-basis':weekly?'weekly':'reset','aria-busy':status==='loading'||busy},
  h('header',{className:'pt-weekly-head'},
   h('h3',null,text('历史周额度估算','Weekly quota estimates')),
   !!history&&h('div',{className:'pt-weekly-tools'},
    h('span',{className:'pt-weekly-asof',title:timestamp,'data-pt-tip':timestamp},text('观测于 ','As of ')+timestamp.slice(-5)),
    h('button',{className:'pt-weekly-refresh',type:'button','data-testid':'pt-weekly-refresh',title:refreshText,'aria-label':refreshText,
     'data-pt-tip':refreshText,disabled:busy||!ready||status==='loading'||!!draft,onClick:()=>reload()},ico('refresh',14)),
    h('button',{className:'pt-weekly-settings',type:'button','data-testid':'pt-weekly-settings','aria-expanded':!!draft,disabled:busy,
     onClick:toggleSettings},text('折算设置','Conversion settings')))),
  history?.headStatus==='conflict'&&h('p',{className:'pt-weekly-note','data-testid':'pt-weekly-head-warning'},
   text('新读数与已核实的周期冲突，历史估算仍采用上次确认的读数。','New readings conflict with the verified cycle. History uses the last confirmed reading.')),
  draft&&history&&h(WeeklyHistorySettings,{draft,edit,save,cancel:()=>edit(null),busy:busy||!ready||status==='loading',error}),
  status!=='ready'&&h('p',{className:'pt-weekly-message',role:'status'},label,
   (status==='error'||status==='changed')&&h('button',{type:'button',className:'pt-weekly-retry','data-testid':'pt-weekly-retry',
    onClick:()=>{edit(null);if(status==='changed')refresh();else reload()}},text('重试','Retry'))),
  !!history?.periods.length&&h(WeeklyHistoryContent,{history,settings,metric,basis:weekly?'weekly':'reset',onBasis:switchBasis,
   selectedKey:weekly?weekKey:resetKey,onSelect:weekly?selectWeek:selectReset,onMetric:choose}));
}
// Isolate rendering faults from the live quota card above the history section.
const WeeklyHistoryBoundary=typeof R.Component==='function'?class extends R.Component{
 constructor(props){super(props);this.state={failed:false}}
 static getDerivedStateFromError(){return {failed:true}}
 render(){
  if(!this.state.failed)return this.props.children;
  return h('section',{className:'pt-card pt-weekly-history','data-testid':'pt-quota-weekly-history','data-state':'error'},
   h('p',{className:'pt-weekly-message',role:'status'},text('暂时无法显示历史估算。','History is temporarily unavailable.'),
    h('button',{type:'button',className:'pt-weekly-retry','data-testid':'pt-weekly-retry',onClick:()=>this.setState({failed:false})},text('重试','Retry'))));
 }
}:R.Fragment;
function QuotaDashboard(){
 const state=useData('quotaOverview',{},Number(settings.interval)>0?Math.max(15000,Number(settings.interval)*1000):0);
 const [now,advance]=R.useState(Date.now);
 const [open,setOpen]=R.useState('');
 const [full,storeFull]=R.useState(null);
 const [retired,retire]=R.useState(null);
 const [choice,selectMode]=R.useState(null);
 const [manual,renewHistory]=R.useReducer(n=>n+1,0);
 const retried=R.useRef(false);
 const revision=R.useRef(0);
 const pendingFee=R.useRef(null);
 const payload=state.error||state.busy||state.data===retired?null:(state.data??null);
 const clock=Math.max(now,Date.now());
 const refresh=()=>{revision.current++;retried.current=false;setOpen('');retire(state.data);advance(Date.now());renewHistory();state.refresh()};
 R.useEffect(()=>{
  const timer=setInterval(()=>advance(Date.now()),30000);
  window.addEventListener('pt-quota-refresh',refresh);
  return()=>{clearInterval(timer);window.removeEventListener('pt-quota-refresh',refresh)};
 },[state.refresh,state.data]);
 R.useLayoutEffect(()=>{
  const current=++revision.current;
  return()=>{
   if(revision.current===current)revision.current++;
   const running=pendingFee.current;pendingFee.current=null;
   if(running)invoke('quotaOverview',{...running,cancel:true}).catch(()=>{});
  };
 },[payload]);
 R.useEffect(()=>{
  let alive=true;
  storeFull(null);
  selectMode(null);
  if(!payload)return;
  const second=retried.current;
  retried.current=false;
  if(!needsQuotaDetails(payload,Date.now()))return;
  const ticket=quotaTicket(payload),version=revision.current;
  const finish=(metrics,value=payload)=>storeFull({forData:payload,value,metrics});
  if(ticket===''){finish('error');return}
  const request=ticket?{enrich:true,snapshotId:ticket,requestId:quotaReadId()}:{enrich:true};
  if(ticket)pendingFee.current=request;
  invoke('quotaOverview',request).then(value=>{
   if(!alive||revision.current!==version)return;
   const merged=quotaWithEstimates(payload,value,Date.now());
   if(merged!==payload&&!quotaWindows(merged,Date.now()).some(g=>g.windows.some(w=>w.period.estimateReason==='pending'))){
    finish('ready',merged);return;
   }
   // A fresh reading can arrive while the ledger is scanned. Re-read the fast
   // snapshot once. Never transplant a result from another ticket or history.
   if(!second&&value&&quotaTicket(value)!==''){
    retried.current=true;setOpen('');retire(payload);state.refresh();
   }else finish(value?'changed':'error');
  }).catch(()=>{if(alive&&revision.current===version)finish('error')})
   .finally(()=>{if(pendingFee.current===request)pendingFee.current=null});
  return()=>{
   alive=false;
   if(pendingFee.current===request){
    pendingFee.current=null;
    invoke('quotaOverview',{...request,cancel:true}).catch(()=>{});
   }
  };
 },[payload,state.refresh]);
 const settled=full?.forData===payload?full:null;
 const data=settled?settled.value:payload;
 const metrics=settled?.metrics||(needsQuotaDetails(payload,clock)?'loading':'ready');
 const scope=!state.error&&weeklyScope(state.data,clock);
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
     open,setOpen,pending:!!state.busy,attributable:data?.groups?.length===1,metrics,retry:refresh,
     showUsage:choice?.period===period?choice.usage:undefined,toggleUsage:usage=>selectMode({period,usage})}))))),
  scope&&h(WeeklyHistoryBoundary,{key:scope},h(WeeklyHistoryPanel,{base:state.data,ready:!!payload&&metrics!=='loading',manual,now:clock,refresh})));
}

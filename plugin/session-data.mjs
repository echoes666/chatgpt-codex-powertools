// Translate Codex telemetry into the data shape of AGY SessionStatsDetails.
// No text, user identifiers, real thread IDs, file names or tool arguments are sent to the view.
import {rateFor,codexCost} from './cost.mjs';
const one=n=>Number.isFinite(n)?Math.round(n*10)/10:null;
const modelName=s=>/^[a-zA-Z0-9._ -]{1,72}$/.test(s||'')?s:'';
const priceBook=new Map();
function cost(r){
 const model=modelName(r.model);
 if(!model||r.cached==null||r.input==null||r.output==null)return null;
 if(!priceBook.has(model))priceBook.set(model,rateFor(model));
 const rate=priceBook.get(model);
 if(!rate?.input)return null;
 return codexCost({model,inputTokens:r.input-r.cached,cacheReadTokens:r.cached,outputTokens:r.output,cacheWriteTokens:r.cacheWrite||0},[rate]);
}
export function sessionView(detail,totals,rows,samples,agents=[]){
 const byModel=new Map(), delays=[];
 let totalCost=0,priced=0,savings=0;
 const points=[],byStamp=new Map(samples.map(s=>[s.at,s]));
 let last;
 for(let i=0;i<rows.length;i++){
  const r=rows[i],id=modelName(r.model)||'未知模型';
  const a=byModel.get(id)||{id,modelName:id,shortName:id,requestCount:0,totalTokens:0,price:0,priced:0,ms:0,out:0};
  a.requestCount++;a.totalTokens+=r.total;
  const price=cost(r);
  if(Number.isFinite(price)){
   totalCost+=price;priced++;a.price+=price;a.priced++;
   const p=priceBook.get(id),rate=r.input>272000?p.long:p;
   if(r.cached&&Number.isFinite(rate.cache))savings+=r.cached*(rate.input-rate.cache)/1000000;
  }
  if(r.ttft>0){delays.push(r.ttft);last=r.ttft}
  const sample=byStamp.get(r.at);
  if(sample){
   a.ms+=sample.ms;a.out+=sample.tokens;
   if(points.length===14)points.shift();
   points.push({requestIndex:i+1,model:id,timestampMs:r.at,tps:one(sample.rate),
    outputTokens:r.output,thinkingTokens:r.reasoning,durationMs:sample.ms,tpsMode:'whole',
    cacheHitPercent:r.input&&r.cached!=null?one(100*r.cached/r.input):null,
    inputTokens:r.input!=null&&r.cached!=null?r.input-r.cached:null,cacheReadTokens:r.cached,ttftMs:r.ttft||null,retries:r.retries||0});
  }
  byModel.set(id,a);
 }
 delays.sort((a,b)=>a-b);
 const percentile=q=>delays.length?delays[Math.max(0,Math.ceil(q*delays.length)-1)]:null;
 const avg=delays.length?Math.round(delays.reduce((a,b)=>a+b,0)/delays.length):null;
 const breakdown=[...byModel.values()].map(m=>({id:m.id,shortName:m.shortName,modelName:m.modelName,
  requestCount:m.requestCount,totalTokens:m.totalTokens,avgTps:m.ms?one(m.out*1000/m.ms):null,
  costUsd:m.priced===m.requestCount?m.price:null})).sort((a,b)=>b.totalTokens-a.totalTokens);
 const recent=rows.at(-1);
 return {requests:points,modelName:modelName(recent?.requested)||detail.model,latestResponseModel:detail.model,
  modelBreakdown:breakdown,sqlite:true,costUsd:priced&&priced===rows.length?totalCost:null,
  cacheSavingsUsd:priced===rows.length?savings:null,requestSummary:{retryTotal:detail.retries},
  telemetry:{turnCount:detail.turns,stepCount:totals.requests,totalTokens:totals.total,requestCount:totals.requests,
    inputTokens:totals.input!=null&&totals.cached!=null?totals.input-totals.cached:null,
    cacheReadTokens:totals.cached,outputTokens:totals.output,thinkingTokens:totals.reasoning,
    cacheHitPercent:one(totals.hit),errorCount:detail.failures,retryCount:detail.retries,toolCount:detail.calls,
    toolTimeMs:detail.toolMs,modelTimeMs:detail.modelMs,tps:detail.speedAvg,peakTps:detail.peak,latestTps:detail.latest,
    avgTtftMs:avg,lastTtftMs:last||null,p50TtftMs:percentile(.5),p90TtftMs:percentile(.9)},
  agents};
}
export function childView(rows,stats){
 let total=0,input=0,cached=0,priced=0,usd=0;
 for(const r of rows){total+=r.total;input+=r.input||0;cached+=r.cached||0;const amount=cost(r);if(amount!=null){usd+=amount;priced++}}
 return {telemetry:{totalTokens:total,inputTokens:Math.max(0,input-cached),cacheReadTokens:cached,requestCount:rows.length,toolCount:stats.calls},costUsd:priced&&priced===rows.length?usd:null}
}

// Offline data interface for citizenll/codex-powertools v0.6.1.
import {loadSet} from './board.mjs';
import {fastSet,freeze,adopt} from './fast-index.mjs';
import {catalog} from './meter.mjs';
import {createInterface} from 'node:readline';
import {createHash} from 'node:crypto';
import {pathToFileURL} from 'node:url';
import {mergeDevices} from './devices.mjs';
import {currentScope} from './conversations.mjs';
import {displayProject} from './project-labels.mjs';
import {freemem} from 'node:os';
const anon=id=>'chat-'+createHash('sha256').update(id||'').digest('hex').slice(0,12);
const knownModel=/^gpt-(6\.3-astra|6\.2-astra|6\.2-sol|6\.1-terra|6\.1-sol|6-astra|6-sol|6-luna|5\.6-luna)$/;
function span(preset,days){
 if(preset==='weeklyQuota')return 9;
 if(preset==='month')return 6;
 if(preset==='24h')return 7;
 if(preset==='week')return 8;
 if(preset==='yesterday')return 2;
 let n=({today:1,yesterday:2,'24h':2,week:7,'7d':7,'30d':30,month:31,custom:9999,all:9999,current:1})[preset]||1;
 n=Math.max(n,[1,2,7,30].includes(days)?days:1);
 return n>30?5:n>7?4:n>1?3:1;
}
export function packageData(o={},progress=()=>{},fromIndex=null,prior=null){
 const now=Date.now();let selected='';
 if(/^[a-f0-9]{64}$/.test(o.key||''))try{selected=catalog('view:'+o.key,now).files[0].id}catch{}
 const target=o.eventPage?span('today',o.days):o.preset==='current'&&selected?0:span(o.preset,1);
 const set=fromIndex||loadSet({range:target,key:o.key,refresh:o.refresh===true,mask:o.mask!==false},now,progress);
 const rows=[],errors=[],catalogue=new Set(),errorsSeen=new Set();
 let skip=0,estimated=0,sessionCount=0;
 const estimate=o.estimate!==false;
 const safeSources=['','app','cli','acp','t3'];
 const windowDays=[1,2,7,30].includes(o.days)?o.days:1;
 const limit=new Date(now);limit.setHours(0,0,0,0);limit.setDate(limit.getDate()-windowDays+1);
 const priority=!!o.eventPage,active=(!priority&&o.preset==='current')||o.active;
 const cutoff=+limit,aliases=new Map();
 // Reuse only verified local rows. Device merging sorts and renumbers its own
 // rows in place, so never pass it references held for an earlier response.
 const previous=o.devices===true?null:prior;
 let cursor=0;
 for(const r of set.items){
  if(priority&&r.at<cutoff||o.cli===false&&r.source===2||o.children===false&&r.source===3)continue;
  let entry=aliases.get(r.chat);
  if(!entry){
   const origin=set.origins.get(r.chat);if(!origin||active&&origin.thread!==selected)continue;
   entry={id:anon(origin.thread),label:displayProject(origin,o.mask),used:false};
   aliases.set(r.chat,entry);
  }
  const source=safeSources[r.source]||'app';
  if(r.kind!=='usage'){
   const key=r.chat+'-'+r.at+'-'+r.kind;
   if(!errorsSeen.has(key))errors.push([r.at,entry.label,r.kind==='retry'?'流式连接中断 · 重试':'请求错误',entry.id,r.model,source]);
   errorsSeen.add(key);continue
  }
  if(!Number.isSafeInteger(r.input)||!Number.isSafeInteger(r.cached)||!Number.isSafeInteger(r.output)||r.input<r.cached){skip++;continue}
  if(!entry.used){entry.used=true;sessionCount++}
  catalogue.add(r.model);
  if(r.estimate&&r.ms)estimated++;
  const ms=r.estimate&&!estimate?0:r.ms||0;
  const old=previous?.[cursor];
  if(old&&old[0]===r.at&&old.length===16&&old[1]===r.model&&old[2]===entry.label&&old[3]===r.input-r.cached&&old[4]===r.cached&&
     old[5]===r.output&&old[6]===(r.think||0)&&old[7]===ms&&old[8]===entry.id&&old[10]===(r.write||0)&&old[11]===!!r.fast&&
     old[12]===source&&old[13]===(r.ttft||null)&&old[14]===r.estimate&&old[15]===(r.requested||'')){
   rows.push(old);cursor++;
  }else rows.push([r.at,r.model,entry.label,r.input-r.cached,r.cached,r.output,r.think||0,ms,entry.id,0,r.write||0,!!r.fast,source,r.ttft||null,r.estimate,r.requested||'']);
 }
 const catalogRows=[...catalogue].sort().map(model=>({model,efforts:[]}));
 const unpriced=catalogRows.reduce((n,row)=>n+!knownModel.test(row.model),0);
 // Give changed positions a new array. The previous version is immutable.
 for(let i=0;i<rows.length;i++){
  if(rows[i][9]===rows.length-i)continue;
  if(rows[i][9])rows[i]=rows[i].slice();
  rows[i][9]=rows.length-i;
 }
 return {type:'data',rows,errors,catalog:catalogRows,prices:{},days:windowDays,miss:set.broken+set.missing+skip,empty:set.empty,
  rangeId:set.range,eventPage:!!o.eventPage,
  cycle:set.range===9?{start:set.from,resetAt:set.resetAt}:undefined,
  current:selected?anon(selected):null,estimated,sessions:sessionCount,unpriced,from:priority?Math.max(set.from,+limit):set.from,asOf:Math.min(set.now||now,set.to??Infinity),preset:o.preset||'today',
  onCurrent:!!active,unknownThread:!!active&&!selected};
}
// Only reuse the part that is bit-for-bit equal and was acknowledged by this view.
// A lost reply, new view or an unrelated filter always has a full-snapshot fallback.
export function diffRows(rows,base,baseVersion,version){
 if(!base||base.version!==baseVersion||!baseVersion)return {version,rows};
 let reused=0;
 outer:while(reused<Math.min(rows.length,base.rows.length)){
  const a=rows[rows.length-1-reused],b=base.rows[base.rows.length-1-reused];
  if(a===b){reused++;continue}
  if(a.length!==b.length)break;
  for(let i=0;i<a.length;i++)if(a[i]!==b[i])break outer;
  reused++;
 }
 if(reused)return {version,baseVersion,reused,rows:rows.slice(0,rows.length-reused)};
 // Both sides are ordered by completion time. A different lower bound shifts
 // row numbers. Verify every other field before reusing a contiguous range.
 const old=base.rows;
 let i=0,j=0,run=0,length=0,offset=0,start=0;
 while(i<rows.length&&j<old.length){
  const a=rows[i],b=old[j];
  if(a[0]>b[0]){i++;run=0;continue}
  if(b[0]>a[0]){j++;run=0;continue}
  let match=a.length===16&&b.length===16&&a[9]===rows.length-i&&b[9]===old.length-j;
  for(let k=0;match&&k<16;k++)if(k!==9&&a[k]!==b[k])match=false;
  if(match){
   run++;
   if(run>length){length=run;offset=i-run+1;start=j-run+1}
  }else run=0;
  i++;j++;
 }
 if(length>=64)return {version,baseVersion,segment:{start,offset,length},rows:rows.slice(0,offset).concat(rows.slice(offset+length))};
 return {version,rows};
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 const rl=createInterface({input:process.stdin,crlfDelay:Infinity});
 // An overview and its events can have very different date bounds. Keep
 // one short-lived version of each, never an unbounded per-range cache.
 const versions=[null,null],ttl=30000,maxRows=100000;
 let seq=0,lastSnapshot=0,lastSize=0,pending=null,compression=null;
 function drop(slot){
  if(versions[slot])clearTimeout(versions[slot].timer);
  versions[slot]=null;
 }
 function reset(){
  drop(0);drop(1);pending=null;
 }
 function expire(scope,mask){
  const now=Date.now();
  for(let i=0;i<2;i++){
   const entry=versions[i];
   if(entry&&(!scope||entry.scope!==scope||entry.mask!==mask||now<entry.at||now-entry.at>=ttl))drop(i);
  }
  if(pending&&pending.scope!==scope)pending=null;
 }
 function retain(slot,version,rows,scope,mask){
  drop(slot);
  if(!scope||rows.length>maxRows){drop(1-slot);return}
  if(rows.length+(versions[1-slot]?.rows.length||0)>maxRows)drop(1-slot);
  const timer=setTimeout(()=>drop(slot),ttl);timer.unref();
  versions[slot]={version,rows,scope,mask,at:Date.now(),timer};
 }
 // Compression is optional. Leave a quiet interval for the next tab request
 // and never take a snapshot in the middle of a fastSet owner check.
 function scheduleMemory(){
  if(!pending)return;
  compression=setTimeout(()=>{
   const job=pending;pending=null;
   try{
    const z=freeze();if(z)process.stdout.write('@memory:'+z+'\n');
    lastSnapshot=Date.now();lastSize=job.size;
   }catch{/* A failed optimization cannot invalidate the displayed data. */}
  },300);
  compression.unref();
 }
 for await(const line of rl){
  clearTimeout(compression);
  if(line==='quit')break;
  if(line.startsWith('@memory:')){reset();adopt(line.slice(8));continue}
  try{
   if(line.length>2500)throw Error('too long');
   const args=JSON.parse(line.replace(/^\uFEFF/,''));
   args.mask=args.mask!==false;
   const range=args.eventPage?span('today',args.days):args.preset==='current'?0:span(args.preset,1);
   if(args.warmOnly===true){
    // No labels or presentation rows are needed during preloading.
    reset();
    try{
     if(range!==0&&range!==5&&freemem()>=1536*1024*1024){
      const set=await fastSet({range,warmOnly:true});
      pending={scope:set.scope,size:set.itemCount??set.items.length};
     }
    }catch{}finally{process.stdout.write('@warm\n')}
    continue;
   }
   let data;
   try{
    data=await fastSet({range,key:args.key,mask:args.mask},Date.now(),progress=>{if(args.progress)process.stdout.write(JSON.stringify({type:'progress',...progress})+'\n')});
   }catch(err){
    if(range!==0||err.message!=='NO_THREAD')throw err;
    data={items:[],origins:new Map(),missing:0,broken:0,empty:0,from:0};
   }
   expire(data.scope,args.mask);
   const slot=args.eventPage?1:0;
   const base=args.incremental&&args.baseVersion?versions.find(v=>v?.version===args.baseVersion):null;
   const prior=base&&base===versions[slot]?base.rows:null;
   const reply=mergeDevices(packageData(args,undefined,data,prior),process.env.PT_LOCAL_DATA,args);
   if(args.devices===true&&data.scope&&currentScope()!==data.scope)throw Error('MULTI_SCOPE');
   if(args.incremental){
    const patch=diffRows(reply.rows,base,args.baseVersion,++seq);
    retain(slot,seq,reply.rows,data.scope,args.mask);
    Object.assign(reply,patch);
    // This is a future handshake hint, never approval to display an old page.
    if(versions[1-slot])reply.retainedVersion=versions[1-slot].version;
   }
   process.stdout.write(JSON.stringify(reply)+'\n');
   if(args.keepMemory&&range!==0&&data.scanned>0&&
     (Date.now()-lastSnapshot>20000||data.items.length>lastSize*1.25)){
    pending={scope:data.scope,size:data.items.length};
   }
  }catch(err){
   reset();
   process.stdout.write(JSON.stringify({type:'error',reason:err.message==='MULTI_SCOPE'?'检测到多个独立档案，已停止汇总。':err.message==='NO_WEEK'?'尚无有效的本次周期记录。有新的用量记录后请刷新。':'暂时未读到可用的本地记录。'})+'\n');
  }finally{scheduleMemory()}
 }
 clearTimeout(compression);reset();
}

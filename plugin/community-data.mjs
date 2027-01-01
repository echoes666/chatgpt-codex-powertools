// Offline data interface for citizenll/codex-powertools v0.6.1.
import {loadSet} from './board.mjs';
import {fastSet,freeze,adopt} from './fast-index.mjs';
import {catalog} from './meter.mjs';
import {createInterface} from 'node:readline';
import {createHash} from 'node:crypto';
import {pathToFileURL} from 'node:url';
import {mergeDevices} from './devices.mjs';
import {displayProject} from './project-labels.mjs';
import {freemem} from 'node:os';
const anon=id=>'chat-'+createHash('sha256').update(id||'').digest('hex').slice(0,12);
const pick=(o,k,def)=>typeof o[k]==='boolean'?o[k]:def;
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
export function packageData(o={},progress=()=>{},fromIndex=null){
 const now=Date.now();let selected='';
 if(/^[a-f0-9]{64}$/.test(o.key||''))try{selected=catalog('view:'+o.key,now).files[0].id}catch{}
 let target=o.eventPage?span('today',o.days):o.preset==='current'&&selected?0:span(o.preset,1);
 const set=fromIndex||loadSet({range:target,key:o.key,refresh:o.refresh===true,mask:o.mask!==false},now,progress);
 const rows=[],errors=[],catalogue=new Set(),errorsSeen=new Set();
 let skip=0,estimated=0,sessionCount=0;
 const touched=new Set(),unpriced=new Set();
 const safeSources=['','app','cli','acp','t3'];
 const windowDays=[1,2,7,30].includes(o.days)?o.days:1;
 const limit=new Date(now);limit.setHours(0,0,0,0);limit.setDate(limit.getDate()-windowDays+1);
 const priority=!!o.eventPage,active=(!priority&&o.preset==='current')||o.active;
 const aliases=new Map();
 for(const [index,origin] of set.origins){
  const label=displayProject(origin,o.mask);
  aliases.set(index,{id:anon(origin.thread),label,current:origin.thread===selected});
 }
 for(const r of set.items){
  const entry=aliases.get(r.chat);if(!entry)continue;
  if(active&&!entry.current||priority&&r.at<+limit||o.cli===false&&r.source===2||o.children===false&&r.source===3)continue;
  const source=safeSources[r.source]||'app';
  if(r.kind!=='usage'){
   const key=r.chat+'-'+r.at+'-'+r.kind;
   if(!errorsSeen.has(key))errors.push([r.at,entry.label,r.kind==='retry'?'流式连接中断 · 重试':'请求错误',entry.id,r.model,source]);
   errorsSeen.add(key);continue
  }
  if(![r.input,r.cached,r.output].every(Number.isSafeInteger)||r.input<r.cached){skip++;continue}
  touched.add(r.chat);catalogue.add(r.model);
  if(r.estimate&&r.ms)estimated++;
  const ms=r.estimate&&!pick(o,'estimate',true)?0:r.ms||0;
  const recognized=/^gpt-(6\.3-astra|6\.2-astra|6\.2-sol|6\.1-terra|6\.1-sol|6-astra|6-sol|6-luna|5\.6-luna)$/.test(r.model);
  if(!recognized)unpriced.add(r.model);
  rows.push([r.at,r.model,entry.label,r.input-r.cached,r.cached,r.output,r.think||0,ms,entry.id,rows.length+1,r.write||0,!!r.fast,source,r.ttft||null,r.estimate, r.requested||'']);
 }
 const catalogRows=[...catalogue].sort().map(model=>({model,efforts:[]}));
 // Number from oldest to newest, so prepending a new request does not change all existing keys.
 for(let i=0;i<rows.length;i++)rows[i][9]=rows.length-i;
 return {type:'data',rows,errors,catalog:catalogRows,prices:{},days:windowDays,miss:set.broken+set.missing+skip,empty:set.empty,
  rangeId:set.range,eventPage:!!o.eventPage,
  cycle:set.range===9?{start:set.from,resetAt:set.resetAt}:undefined,
  current:selected?anon(selected):null,estimated,sessions:touched.size,unpriced:unpriced.size,from:priority?Math.max(set.from,+limit):set.from,asOf:Math.min(set.now||now,set.to??Infinity),preset:o.preset||'today',
  onCurrent:!!active,unknownThread:!!active&&!selected};
}
// Only reuse the part that is bit-for-bit equal and was acknowledged by this view.
// A lost reply, new view or an unrelated filter always has a full-snapshot fallback.
export function diffRows(rows,base,baseVersion,version){
 if(!base||base.version!==baseVersion||!baseVersion)return {version,rows};
 let reused=0;
 outer:while(reused<Math.min(rows.length,base.rows.length)){
  const a=rows[rows.length-1-reused],b=base.rows[base.rows.length-1-reused];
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
 let base=null,seq=0,lastSnapshot=0,lastSize=0;
 for await(const line of rl){
  if(line==='quit')break;
  if(line.startsWith('@memory:')){adopt(line.slice(8));continue}
  try{
   if(line.length>2500)throw Error('too long');
   const args=JSON.parse(line.replace(/^\uFEFF/,''));
   args.mask=args.mask!==false;
   const range=args.eventPage?span('today',args.days):args.preset==='current'?0:span(args.preset,1);
   if(args.warmOnly===true){
    // Warm only the numeric index. No view payload, titles, network share or
    // provider is read. A real query will revalidate scope and every file.
    try{
     if(range!==0&&range!==5&&freemem()>=1536*1024*1024){
      const set=await fastSet({range});
      const z=freeze();if(z)process.stdout.write('@memory:'+z+'\n');
      lastSnapshot=Date.now();lastSize=set.items.length;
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
   if(base&&(base.scope!==data.scope||base.mask!==args.mask))base=null;
   const reply=mergeDevices(packageData(args,()=>{},data),process.env.PT_LOCAL_DATA,args);
   if(args.incremental){
    const patch=diffRows(reply.rows,base,args.baseVersion,++seq);
    base=reply.rows.length<=100000?{version:seq,rows:reply.rows,scope:data.scope,mask:args.mask}:null;
    Object.assign(reply,patch);
   }
   process.stdout.write(JSON.stringify(reply)+'\n');
   // A snapshot only accelerates reopening. Don't block a second selection
   // behind compression on every change to a currently active conversation.
   if(args.keepMemory&&range!==0&&data.scanned>0&&
     (Date.now()-lastSnapshot>20000||data.items.length>lastSize*1.25)){
    const z=freeze();if(z)process.stdout.write('@memory:'+z+'\n');
    lastSnapshot=Date.now();lastSize=data.items.length;
   }
  }catch(err){process.stdout.write(JSON.stringify({type:'error',reason:err.message==='MULTI_SCOPE'?'检测到多个独立档案，已停止汇总。':err.message==='NO_WEEK'?'尚无有效的本次周期记录。有新的用量记录后请刷新。':'暂时未读到可用的本地记录。'})+'\n')}
 }
}

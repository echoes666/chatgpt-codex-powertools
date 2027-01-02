// A private stdio worker for the interactive panels. No HTTP listener or host DOM.
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {spawn,execFile} from 'node:child_process';
import {createInterface} from 'node:readline';
import {promisify} from 'node:util';
import {createHash,randomUUID} from 'node:crypto';
import {threads,choose,currentScope,search,readConversation,markdown,privateMetrics,branchPoint,gitInfo,catalogRows,projectMark} from './conversations.mjs';
import {passiveAssets} from './html-assets.mjs';
import {themeStore} from './themes.mjs';
import {translateVisible,languageReady,translateNewTitle,createTitleGate,commitTitle} from './offline.mjs';
import './PowerTools/enhance-keys.js';
import {deviceAction,writeLocal} from './devices.mjs';
import {parseSpreadsheetFile,inspectDocxFile,readDocxChunkBase64} from './office.mjs';
import {parseExchangeRates} from './currency.mjs';
import {launchTask,taskStatus,cancelTask} from './assistant.mjs';
const base=path.dirname(fileURLToPath(import.meta.url));
const root=path.resolve(process.env.PT_LOCAL_DATA||path.join(process.env.LOCALAPPDATA||base,'CodexTokenMeter','Library'));
const isolated=process.env.PT_ISOLATED==='1';
let appearance=null,themeScope='';
const run=promisify(execFile);
let selection=null,project=null,projectTag='',projectScope='',pendingFile=null;
function bookmarks(scope){
 const file=path.join(root,'projects-'+scope+'.json');
 if(!fs.existsSync(file))return [];
 const data=readJson(file);
 return Array.isArray(data)?data.filter(s=>typeof s==='string'&&/^[a-f0-9]{64}$/.test(s)).slice(0,500):[];
}
function mark(scope,cwd,enabled){
 if(!cwd||!path.isAbsolute(cwd)||typeof enabled!=='boolean'||currentScope()!==scope)throw Error('NO_PROJECT');
 const before=new Set(bookmarks(scope)),id=projectMark(scope,cwd);
 if(enabled)before.add(id);else before.delete(id);
 if(before.size>500)throw Error('TOO_LONG');
 fs.mkdirSync(root,{recursive:true});writeLocal(path.join(root,'projects-'+scope+'.json'),[...before]);
 return {pinned:bookmarks(scope).includes(id)};
}
function matchingProject(scope,items,item){
 const key=projectMark(scope,item);return items.find(row=>row.cwd&&projectMark(scope,row.cwd)===key);
}
const actions=new Set(['branch','rename','openThread','openProject','switchBranch','devicePublish','deviceExport','fx','exportConfig','importConfig','markdown','draftFile','testConnection','task','enhance','translate','intent','syncSettings','providerTask','updates']);
const allowFile=(name,extensions,max=32*1024*1024)=>{
 if(!name||!path.isAbsolute(name)||/^[/\\]{2}/.test(name)||!extensions.includes(path.extname(name).toLowerCase()))throw Error('INVALID_FILE');
 const stat=fs.lstatSync(name);
 if(!stat.isFile()||stat.size>max||stat.isSymbolicLink())throw Error('INVALID_FILE');
 return fs.realpathSync.native(name);
};
function save(file,text,ext){
 if(!file||!path.isAbsolute(file)||path.extname(file).toLowerCase()!=='.'+ext||Buffer.byteLength(text)>25*1024*1024)throw Error('INVALID_FILE');
 if(fs.existsSync(file)&&!fs.lstatSync(file).isFile())throw Error('INVALID_FILE');
 const temp=file+'.'+randomUUID()+'.tmp';
 fs.writeFileSync(temp,text,{encoding:'utf8',flag:'wx',mode:0o600});fs.renameSync(temp,file);
 return {saved:true,bytes:Buffer.byteLength(text)};
}
// A session holds one short-lived receipt, never a copy of a conversation.
// The destination is passed separately by the native save dialog.
const MAX_MARKDOWN_PREVIEW=2*1024*1024;
export function createMarkdownExport({resolve,render,scope,write,clock=Date.now}){
 let receipt=null;
 const clear=()=>{receipt=null};
 const changed=()=>{throw Error('PREVIEW_CHANGED')};
 const digest=text=>createHash('sha256').update(text,'utf8').digest('hex');
 function options(p,saving){
  const toggles=['progress','tools','stats'];
  if(Object.keys(p).some(k=>k!=='ref'&&!toggles.includes(k)&&!(saving&&k==='previewId'))||
     toggles.some(k=>Object.hasOwn(p,k)&&typeof p[k]!=='boolean')||
     p.ref!=null&&(typeof p.ref!=='string'||p.ref.length>128))throw Error('INVALID_DATA');
  return {ref:p.ref??'',progress:p.progress===true,tools:p.tools===true,stats:p.stats===true};
 }
 function checkScope(expected){
  if(!expected||scope()!==expected){clear();throw Error('MULTI_SCOPE')}
 }
 function preview(key,p){
  const opts=options(p,false),owner=scope(),ref=resolve(key,opts.ref);
  if(!ref)throw Error('NO_THREAD');
  const text=render(key,{...opts,ref}),bytes=Buffer.byteLength(text);
  if(bytes>MAX_MARKDOWN_PREVIEW)throw Error('TOO_LONG');
  const previewId=randomUUID(),result={text,previewId,bytes};
  // Check escaping and the largest allowed request ticket as well as UTF-8 size.
  if(JSON.stringify({type:'suite',ticket:'0'.repeat(35),ok:true,result}).length>MAX_SUITE_REPLY)throw Error('TOO_LONG');
  checkScope(owner);
  receipt={previewId,key,owner,ref,options:JSON.stringify(opts),hash:digest(text),issued:clock()};
  return result;
 }
 function saveReview(key,p,target){
  const opts=options(p,true);
  if(!Object.hasOwn(p,'previewId')&&!receipt){
   // Older callers which never requested a preview retain direct export.
   const owner=scope(),text=render(key,opts);
   checkScope(owner);
   return write(target,text,'md');
  }
  const prior=receipt;
  if(!prior||prior.previewId!==p.previewId)changed();
  clear();
  const age=clock()-prior.issued;
  if(age<0||age>=600000||prior.key!==key||prior.options!==JSON.stringify(opts))changed();
  checkScope(prior.owner);
  let text;
  try{
   const ref=resolve(key,opts.ref);
   if(ref!==prior.ref)changed();
   text=render(key,{...opts,ref});
  }catch(err){
   if(err?.message==='MULTI_SCOPE')throw err;
   changed();
  }
  if(digest(text)!==prior.hash)changed();
  checkScope(prior.owner);
  return write(target,text,'md');
 }
 return {preview,save:saveReview,clear};
}
function readJson(file){return JSON.parse(fs.readFileSync(allowFile(file,['.json'],262144),'utf8').replace(/^\ufeff/,''))}
import './PowerTools/setting-rules.js';
export const portable=globalThis.__ptRules.portable;
export function preview(file,p={}){
 const name=path.basename(file),ext=path.extname(file).toLowerCase();
 const roots={allowedWorkspaceRoots:[path.dirname(file)]};
 if(['.xlsx','.csv','.tsv'].includes(ext)){
  const view=parseSpreadsheetFile(file,{...roots,sheetIndex:Math.max(0,Math.trunc(p.sheet||0)),rowOffset:Math.max(0,Math.trunc(p.offset||0)),rowLimit:70,query:String(p.query||'').slice(0,150)});
  const {path:privatePath,...rest}=view;
  return {...rest,kind:'sheet',name};
 }
 if(ext==='.docx'){
  const meta=inspectDocxFile(file,roots);
  return {kind:'word',name,size:meta.size,hash:meta.contentHash};
 }
 const html=['.html','.htm'].includes(ext),text=fs.readFileSync(allowFile(file,['.txt','.html','.htm','.md'],html?1400000:2097152),'utf8');
 return {kind:html?'html':'text',name,text,...(html?passiveAssets(file,text):{})};
}
export async function upstreamReleases(params,direct=fetch){
 if(params.confirmed!==true)throw Error('CANCELLED');
 const channel=params.channel==='beta'?'beta':'stable';
 const sources=[['WhiteBr1ck/agy-powertools','2.20.30'],['citizenll/codex-powertools','0.6.1']];
 const releases=await Promise.all(sources.map(async([repo,base])=>{
  try{
   const res=await direct('https://api.github.com/repos/'+repo+'/releases?per_page=40',{redirect:'error',credentials:'omit',referrerPolicy:'no-referrer',signal:AbortSignal.timeout(10000),headers:{Accept:'application/vnd.github+json','User-Agent':'Powertools-Desktop'}});
   if(!res.ok||Number(res.headers.get('content-length'))>3500000)throw Error();
   const items=await res.json();
   const available=items.find(x=>x&&!x.draft&&(channel==='beta'||!x.prerelease)&&/^v?\d{1,5}\.\d{1,5}\.\d{1,5}(?:[-.][a-zA-Z0-9.-]{1,38})?$/.test(x.tag_name));
   if(!available)throw Error();
   return {repo,base,tag:available.tag_name,beta:!!available.prerelease,match:available.tag_name.replace(/^v/,'')===base};
  }catch{return {repo,base,error:true}}
 }));
 return {channel,releases};
}
function exchangeTable(data){
 if(!data||typeof data!=='object'||Array.isArray(data))throw Error('NO_RATE');
 for(const key of ['base','base_code','baseCurrency','base_currency']){
  if(data[key]!=null&&String(data[key]).trim().toUpperCase()!=='USD')throw Error('NO_RATE');
 }
 const table=data.rates||data.conversion_rates||data;
 if(table.USD!=null&&Number(table.USD)!==1)throw Error('NO_RATE');
 const rates=parseExchangeRates(data);
 if(!rates||!Object.keys(rates).length)throw Error('NO_RATE');
 const at=Number(data.time_last_update_unix)*1000;
 return {rates,updated:Number.isSafeInteger(at)&&at>0&&at<Date.now()+86400000?at:Date.now()};
}
async function fx(){
 const r=await fetch('https://open.er-api.com/v6/latest/USD',{signal:AbortSignal.timeout(8000),redirect:'error',credentials:'omit',referrerPolicy:'no-referrer'});
 if(!r.ok)throw Error('NO_RATE');
 const raw=await r.text();if(raw.length>128000)throw Error('NO_RATE');
 return exchangeTable(JSON.parse(raw));
}
// One suite process owns one connection. Never silently switch the selected
// files, themes, project or service authorizations to a different account.
function lockWorkerScope(resolve){
 let owner=null;
 return ()=>{
  let scope;
  try{scope=resolve()}catch{throw Error('MULTI_SCOPE')}
  if(typeof scope!=='string'||!scope||owner!==null&&scope!==owner)throw Error('MULTI_SCOPE');
  owner=scope;
  return scope;
 };
}
const pinned=lockWorkerScope(currentScope);
const MAX_SUITE_REPLY=4500000;
let markdownSession=null;
function requireScope(){
 try{return pinned()}catch{
  markdownSession?.clear();
  historyReceipt=null;
  appearance=null;themeScope='';selection=null;pendingFile=null;
  project=null;projectScope='';projectTag='';
  throw Error('MULTI_SCOPE');
 }
}
const scopedActions=new Set([
 'threads','turn','find','git','switchBranch','branch','rename','openThread','openProject','projectPin','pickProject',
 'peek','enablePreview','sheet','word','readStyle','themeList','themeGet','themeSave','themeNew','themePoll','themeStop',
 'testConnection','models','providerTask','syncSettings','translate','enhance','intent','task','markdownPreview','markdown','draftFile',
 'exportConfig','importConfig','deviceConnect','devicePublish','deviceExport','deviceImport','deviceDetach','sftpPull','sftpPush',
 'titleGrant','newTitle'
]);
// Quota multipliers are display assumptions, local to one account scope.
// Only the explicit save branch may create a directory or update a file.
const multiplierPlans=['Pro Lite','Pro','Pro Max'];
const historyLimit=12288;
let historyReceipt=null,historyOperation=null,feeOperation=null;
function exactObject(value,allowed){
 return value&&typeof value==='object'&&!Array.isArray(value)&&Object.keys(value).every(k=>allowed.includes(k));
}
function multiplierSettings(data){
 const valid=n=>Number.isFinite(n)&&n>=.01&&n<=1000&&Number(n.toFixed(4))===n;
 if(!exactObject(data,['plans','weeks'])||!exactObject(data.plans,multiplierPlans)||
    !Array.isArray(data.weeks)||data.weeks.length>64)throw Error('INVALID_DATA');
 const plans={},weeks=[],seen=new Set();
 for(const plan of multiplierPlans)if(Object.hasOwn(data.plans,plan)){
  if(!valid(data.plans[plan]))throw Error('INVALID_DATA');
  plans[plan]=data.plans[plan];
 }
 for(const item of data.weeks){
  if(!exactObject(item,['plan','reset','multiplier']))throw Error('INVALID_DATA');
  const {plan,reset,multiplier}=item;
  if(!multiplierPlans.includes(plan)||!Number.isSafeInteger(reset)||reset<=0||reset>8640000000000000||
     !valid(multiplier)||seen.has(reset))throw Error('INVALID_DATA');
  seen.add(reset);weeks.push({plan,reset,multiplier});
 }
 return {plans,weeks:weeks.sort((a,b)=>b.reset-a.reset)};
}
function historyStore(scope,create=false){
 if(!/^[0-9a-f]{28}$/.test(scope))throw Error('MULTI_SCOPE');
 const drive=path.parse(root).root,empty={plans:{},weeks:[]};
 if(root===drive||/^[/\\]{2}/.test(root)||process.platform==='win32'&&!/^[A-Za-z]:\\$/.test(drive))throw Error('INVALID_FILE');
 try{
  let parent=drive;
  for(const part of path.relative(drive,root).split(path.sep)){
   parent=path.join(parent,part);
   let st=fs.lstatSync(parent,{throwIfNoEntry:false});
   if(!st){
    if(!create)return {values:empty};
    fs.mkdirSync(parent,{mode:0o700});
    st=fs.lstatSync(parent);
   }
   if(st.isSymbolicLink()||!st.isDirectory()||path.relative(parent,fs.realpathSync.native(parent)))throw Error();
  }
  const file=path.join(root,'quota-multipliers-'+scope+'.json');
  const st=fs.lstatSync(file,{throwIfNoEntry:false});
  if(!st)return {file,values:empty};
  if(st.isSymbolicLink()||!st.isFile()||st.nlink!==1||st.size>historyLimit||
     path.relative(file,fs.realpathSync.native(file)))throw Error();
  const fd=fs.openSync(file,'r');
  try{
   const checked=fs.fstatSync(fd);
   if(checked.dev!==st.dev||checked.ino!==st.ino||checked.nlink!==1||checked.size!==st.size)throw Error();
   const values=multiplierSettings(JSON.parse(fs.readFileSync(fd,'utf8')));
   return {file,values};
  }finally{fs.closeSync(fd)}
 }catch{throw Error('INVALID_FILE')}
}
function checkWeeks(values,receipt){
 for(const item of values.weeks){
  const period=receipt.history.periods.find(row=>row.reset===item.reset);
  const conflict=period?.flags?.some(flag=>flag==='mixed_plans'||flag==='conflict');
  // An existing override can remain dormant when its real period drops out
  // of the scan or becomes ambiguous. Only an exact, unchanged row may pass.
  if(!period||conflict){
   if(receipt.values.weeks.some(w=>w.reset===item.reset&&w.plan===item.plan&&w.multiplier===item.multiplier))continue;
   throw Error('INVALID_DATA');
  }
  if(period.key!==String(item.reset)||period.plan!==item.plan)throw Error('INVALID_DATA');
 }
}
// Remember only recent observation keys and one history result, never a
// serialized ledger. A newer balance can coexist with the old history cutoff.
const historyTTL=300000;
const historyKey=x=>typeof x==='string'&&/^[a-f0-9]{24}$/.test(x);
const observations=new Map();
function historyBinding(value){
 const reset=value?.groups?.[0]?.weekly?.reset;
 if(!historyKey(value?.historyScopeId)||!historyKey(value.snapshotId)||!value.plan||
    value.groups?.length!==1||!Number.isSafeInteger(reset)||reset<=Date.now())return null;
 return JSON.stringify([value.historyScopeId,value.plan,reset]);
}
function rememberObservation(value){
 const binding=historyBinding(value);
 if(!binding||historyReceipt&&historyReceipt.binding!==binding){
  observations.clear();historyReceipt=null;
 }
 if(binding){
  observations.set(value.snapshotId,binding);
  if(observations.size>24)observations.delete(observations.keys().next().value);
 }
 return value;
}
// One page can be closed and reopened on exactly the same observation. An old
// cancellation must match the specific read, not just the quota snapshot.
function cancelRead(operation,p){
 const cancelled=!!operation?.controller&&!operation.controller.signal.aborted&&
  operation.snapshotId===p.snapshotId&&operation.requestId===p.requestId&&
  (!p.historyScopeId||operation.historyScopeId===p.historyScopeId);
 if(cancelled)operation.controller.abort();
 return {snapshotId:p.snapshotId,cancelled};
}
async function quotaFees(p){
 if(p.cancel===true)return cancelRead(feeOperation,p);
 if(feeOperation&&!feeOperation.controller.signal.aborted)throw Error('BUSY');
 const controller=new AbortController(),operation={snapshotId:p.snapshotId,requestId:p.requestId,controller};
 feeOperation=operation;
 try{
  const {quotaOverview}=await import('./quota-page.mjs');
  if(controller.signal.aborted)throw Error('CANCELLED');
  const query={enrich:true,signal:controller.signal};
  if(p.snapshotId)query.snapshotId=p.snapshotId;
  const result=await quotaOverview(query);
  if(controller.signal.aborted)throw Error('CANCELLED');
  return rememberObservation(result);
 }finally{if(feeOperation===operation)feeOperation=null}
}
async function quotaHistory(p){
 const {snapshotId,historyScopeId}=p,saving=Object.hasOwn(p,'save'),values=saving?multiplierSettings(p.save):null;
 if(p.cancel===true)return cancelRead(historyOperation,p);
 if(historyOperation&&!historyOperation.controller?.signal.aborted)throw Error('BUSY');
 const controller=saving?null:new AbortController();
 const operation={snapshotId,historyScopeId,requestId:p.requestId,controller};
 historyOperation=operation;
 const active=()=>{if(controller?.signal.aborted)throw Error('CANCELLED')};
 try{
  const scope=requireScope(),receipt=historyReceipt;
  if(saving){
   if(!receipt||receipt.scope!==scope||receipt.snapshotId!==snapshotId||
      historyScopeId&&historyScopeId!==receipt.raw.historyScopeId)throw Error('PROFILE_CHANGED');
   checkWeeks(values,receipt);
  }
  const {quotaOverview}=await import('./quota-page.mjs');
  const {compareWeeklyHistory}=await import('./indicators.mjs');
  active();
  const current=await quotaOverview({});
  active();requireScope();
  const binding=historyBinding(current);
  const sameCycle=!!binding&&historyScopeId===current.historyScopeId;
  const known=sameCycle&&(observations.get(snapshotId)===binding||
   receipt?.binding===binding&&receipt.snapshotId===snapshotId);
  if(historyScopeId&&!sameCycle||current.snapshotId!==snapshotId&&!known||
     saving&&receipt.binding!==binding){
   historyReceipt=null;
   if(saving)throw Error('PROFILE_CHANGED');
   return current;
  }
  const age=receipt?Date.now()-receipt.loadedAt:Infinity;
  const reuse=saving||p.refresh!==true&&age>=0&&age<historyTTL&&receipt?.scope===scope&&
   receipt.binding===binding&&(receipt.snapshotId===snapshotId||sameCycle);
  // Only the server's fresh ticket may start an expensive historical scan.
  const raw=reuse?receipt.raw:await quotaOverview({history:true,snapshotId:current.snapshotId,signal:controller.signal});
  active();requireScope();
  if(!Array.isArray(raw?.weeklyHistory?.periods)||!reuse&&raw.snapshotId!==current.snapshotId||
     binding!==historyBinding(raw)){
   historyReceipt=null;
   if(saving)throw Error('PROFILE_CHANGED');
   const {weeklyHistory,...quick}=raw||{};
   return quick;
  }
  const prior=historyStore(scope),history=raw.weeklyHistory;
  if(reuse&&JSON.stringify(receipt.values)!==JSON.stringify(prior.values))throw Error('PROFILE_CHANGED');
  const next=saving?values:prior.values;
  const reply={...raw,historySettings:next,weeklyHistory:compareWeeklyHistory(history,next)};
  if(saving&&JSON.stringify(next)!==JSON.stringify(prior.values)){
   requireScope();
   const store=historyStore(scope,true);
   if(JSON.stringify(store.values)!==JSON.stringify(prior.values))throw Error('PROFILE_CHANGED');
   writeLocal(store.file,next);
   if(JSON.stringify(historyStore(scope).values)!==JSON.stringify(next))throw Error('SAVE_FAILED');
  }
  requireScope();
  historyReceipt={scope,snapshotId:raw.snapshotId,binding,raw,history,values:next,loadedAt:reuse?receipt.loadedAt:Date.now()};
  return reply;
 }catch(err){
  if(err.message!=='INVALID_DATA'&&!controller?.signal.aborted)historyReceipt=null;
  throw err;
 }finally{if(historyOperation===operation)historyOperation=null}
}
async function rpc(cli,method,params,titleGuard=null){
 if(!cli||!path.isAbsolute(cli)||path.basename(cli).toLowerCase()!=='codex.exe'||!['thread/fork','thread/name/set','thread/start'].includes(method))throw Error('NO_CLI');
 const signal=titleGuard?.gate?.signal;
 if(titleGuard&&(!signal||signal.aborted||method!=='thread/name/set'))throw Error('CANCELLED');
 const job=spawn(cli,['app-server','--listen','stdio://'],{cwd:method==='thread/start'?params.cwd:base,stdio:['pipe','pipe','ignore'],shell:false,windowsHide:true});
 const lines=createInterface({input:job.stdout,crlfDelay:Infinity});
 return await new Promise((resolve,reject)=>{
  let done=false,initialized=false,sent=false;
  const cancel=()=>{if(!sent)close(Error('CANCELLED'))};
  const close=(err,value)=>{
   if(done)return;
   done=true;clearTimeout(timer);signal?.removeEventListener('abort',cancel);job.stdin.end();lines.close();
   if(err)reject(err);else resolve(value);
   const stop=setTimeout(()=>{if(job.exitCode===null)job.kill()},3000);stop.unref();
  };
  const timer=setTimeout(()=>close(Error('TIMEOUT')),25000);
  const send=value=>job.stdin.write(JSON.stringify(value)+'\n');
  const submit=()=>{
   if(done||sent)return;
   // Automatic titles already check the pinned scope together with the row
   // and opt-in in their final synchronous guard. Do not insert another wait.
   if(!titleGuard)try{requireScope()}catch(err){close(err);return}
   sent=true;send({method,id:2,params});
  };
  job.on('error',()=>close(Error('NO_CLI')));job.stdin.on('error',()=>close(Error('NO_CLI')));
  job.on('exit',()=>close(Error('NO_CLI')));
  signal?.addEventListener('abort',cancel,{once:true});
  if(signal?.aborted){cancel();return}
  lines.on('line',line=>{
   let m;try{m=JSON.parse(line)}catch{return}
   if(done||m?.id==null)return;
   if(m.method){send({id:m.id,error:{code:-32601,message:'Interactive requests require the desktop'}});close(Error('NATIVE_FAILED'));return}
   if(m.error){close(Error('NATIVE_FAILED'));return}
   if(m.id===1){
    if(initialized||!m.result||typeof m.result!=='object'||Array.isArray(m.result)){close(Error('NATIVE_FAILED'));return}
    initialized=true;send({method:'initialized',params:{}});
    if(titleGuard)commitTitle(titleGuard,submit).then(ok=>{if(!ok)cancel()},()=>close(Error('NATIVE_FAILED')));
    else submit();
   }
   if(m.id===2){
    if(!sent||titleGuard&&(!m.result||typeof m.result!=='object'||Array.isArray(m.result)))return close(Error('NATIVE_FAILED'));
    close(null,m.result);
   }
  });
  send({id:1,method:'initialize',params:{clientInfo:{name:'powertools',title:'Powertools',version:'2.1.1'}}});
 });
}
async function launch(uri){
 if(!/^codex:\/\/threads\/[a-f0-9-]{20,48}$/i.test(uri))throw Error('UNSUPPORTED');
 const command=path.join(process.env.WINDIR,'explorer.exe');
 await new Promise((resolve,reject)=>{
  const p=spawn(command,[uri],{shell:false,windowsHide:true,cwd:base,stdio:'ignore'});
  p.once('spawn',()=>resolve());p.once('error',()=>reject(Error('NATIVE_FAILED')));
 });
 return {requested:true};
}
export async function invokeHost(input,titleGate=null){
 // Passive metrics, quota, offline reads and startup probes do not require a
 // workspace identity. Isolated tests retain their explicit action restrictions.
 if(isolated||!scopedActions.has(input.op))return dispatchHost(input,titleGate);
 requireScope();
 try{return await dispatchHost(input,titleGate)}finally{requireScope()}
}
async function dispatchHost({op,key='',selected=null,body='{}',cli=null,profile=null,ticket=null,unread=null},titleGate=null){
 if(typeof body!=='string'||body.length>850000)throw Error('TOO_LONG');
 const p=JSON.parse(body);
 if(!p||typeof p!=='object'||Array.isArray(p))throw Error('INVALID_DATA');
 if(isolated&&actions.has(op))throw Error('ISOLATED');
 switch(op){
  case 'info':return {version:'2.1.1',node:process.versions.node,platform:process.platform};
  case 'localStatus':return {ready:languageReady()};
  case 'localTranslate':return translateVisible(p);
  case 'quotaOverview':{
   // The view can bind enrichment to an observation, never supply usage or prices.
   // A malformed ticket must not degrade into an unbound legacy request.
   const linked=Object.hasOwn(p,'snapshotId'),enrich=p.enrich===true;
   const tagged=Object.hasOwn(p,'requestId');
   if(tagged&&(!linked||typeof p.requestId!=='string'||!/^q-[1-9][0-9]{0,14}$/.test(p.requestId)||Object.hasOwn(p,'save')))throw Error('INVALID_DATA');
   if(p.history===true){
    if(body.length>historyLimit||!exactObject(p,['history','snapshotId','historyScopeId','requestId','save','refresh','cancel'])||
       !historyKey(p.snapshotId)||Object.hasOwn(p,'historyScopeId')&&!historyKey(p.historyScopeId)||
       Object.hasOwn(p,'cancel')&&(p.cancel!==true||Object.hasOwn(p,'save')||Object.hasOwn(p,'refresh'))||
       Object.hasOwn(p,'refresh')&&(p.refresh!==true||Object.hasOwn(p,'save')))throw Error('INVALID_DATA');
    return quotaHistory(p);
   }
   if(!exactObject(p,['enrich','snapshotId','requestId','cancel'])||
      Object.hasOwn(p,'cancel')&&(!tagged||p.cancel!==true)||
      (Object.hasOwn(p,'enrich')&&typeof p.enrich!=='boolean')||
      (linked&&(!enrich||typeof p.snapshotId!=='string'||!/^[0-9a-f]{24}$/.test(p.snapshotId))))throw Error('INVALID_DATA');
   if(enrich)return quotaFees(p);
   const {quotaOverview}=await import('./quota-page.mjs');
   return rememberObservation(await quotaOverview());
  }
  case 'titleGrant':{
   if(isolated||p.confirmed!==true)throw Error('CANCELLED');
   if(!languageReady())throw Error('LOCAL_LANGUAGE');
   return {since:Date.now(),scope:currentScope()};
  }
  case 'newTitle':{
   // Internal trigger from the desktop reader only, never registered as a view command.
   if(isolated||!cli||!p.since||!p.scope||!titleGate?.signal||titleGate.signal.aborted||!languageReady())throw Error('CANCELLED');
   const live=()=>{
    try{
     const file=path.join(path.dirname(root),'community-display.json');
     const saved=readJson(file);
     return !titleGate.signal.aborted&&saved.enabled===true&&saved.titleSince===p.since&&saved.titleScope===p.scope&&saved.titleLang===p.lang;
    }catch{return false}
   };
   const lookup=()=>{
    const {items,scope}=catalogRows(key),matches=items.filter(row=>row.current===true);
    if(matches.length!==1||scope!==p.scope||!Number.isSafeInteger(matches[0].updated_at_ms)||requireScope()!==scope)return null;
    return {...matches[0],scope};
   };
   try{
    const result=await translateNewTitle(p,{lookup,signal:titleGate.signal,stillEnabled:live,rename:async(threadId,name,valid)=>{
     await rpc(cli,'thread/name/set',{threadId,name},{gate:titleGate,valid});
     return true;
    }});
    return {state:result.state};
   }catch(err){
    if(err.message==='CANCELLED')return {state:'changed'};
    throw err;
   }
  }
  case 'taskStatus':case 'cancelTask':{
   // Cancellation must still reach the running task after a profile change,
   // but its prior answer must not be returned across that boundary.
   const status=op==='cancelTask'?cancelTask():taskStatus();
   if(!isolated&&status.status!=='idle')requireScope();
   return status;
  }
  case 'task':{
   if(p.confirmed!==true||!project||p.reference!==projectTag||p.name!==path.basename(project))throw Error('NO_PROJECT');
   return launchTask(cli,project,p);
  }
  case 'threads':return threads(key,p,bookmarks(currentScope()),Array.isArray(unread)?unread:[]);
  case 'projectPin':{
   if(p.confirmed!==true)throw Error('CANCELLED');
   const {scope,items}=catalogRows(key);
   const folder=p.reference&&p.reference===projectTag&&scope===projectScope?project:items.find(r=>r.ref===p.ref)?.cwd;
   return mark(scope,folder,p.pinned);
  }
  case 'turn':return readConversation(key,p);
  case 'find':return search(key,p);
  case 'git':case 'switchBranch':return await gitInfo(key,p,op==='switchBranch');
  case 'metrics':return privateMetrics(choose(key,p.ref),{quota:p.quota===true,context:p.context===true});
  case 'openThread':return launch('codex://threads/'+choose(key,p.ref).id);
  case 'branch':{
   if(p.confirmed!==true)throw Error('CANCELLED');
   const {id,lastTurnId}=branchPoint(key,p);
   const result=await rpc(cli,'thread/fork',{threadId:id,lastTurnId,excludeTurns:true,ephemeral:false});
   const next=result?.thread?.id;if(!next||next===id||result.thread.ephemeral===true||result.thread.forkedFromId!=null&&result.thread.forkedFromId!==id)throw Error('NATIVE_FAILED');
   if(p.open===true)await launch('codex://threads/'+next);
   return {created:true};
  }
  case 'rename':{
   const n=String(p.name||'').trim();if(p.confirmed!==true||!n||n.length>96)throw Error('CANCELLED');
   const id=choose(key,p.ref).id;await rpc(cli,'thread/name/set',{threadId:id,name:n});return {renamed:true};
  }
  case 'markdownPreview':case 'markdown':{
   markdownSession??=createMarkdownExport({
    resolve:(digest,ref)=>choose(digest,ref).ref,render:markdown,scope:requireScope,write:save
   });
   return op==='markdownPreview'?markdownSession.preview(key,p):markdownSession.save(key,p,selected);
  }
  case 'draftFile':return save(selected,String(p.text||''),'txt');
  case 'deviceConnect':case 'deviceStatus':case 'devicePublish':case 'deviceDetach':case 'deviceExport':case 'deviceImport':case 'sftpPull':case 'sftpPush':
   if(isolated&&op!=='deviceStatus')throw Error('ISOLATED');
   return deviceAction(root,op,selected,p);
  case 'themeList':case 'themeNew':case 'themeSave':case 'themeGet':case 'themeStop':case 'themePoll':case 'readStyle':{
   if(isolated&&op==='readStyle')throw Error('ISOLATED');
   const scope=isolated?currentScope():requireScope();
   if(!appearance||scope!==themeScope){themeScope=scope;appearance=themeStore(path.join(root,'Themes-'+scope))}
   return appearance(op,p,selected);
  }
  case 'exportConfig':return save(selected,JSON.stringify({format:'powertools-portable',version:1,options:portable(p.options)},null,2),'json');
  case 'importConfig':{
   const data=readJson(selected);if(data.format!=='powertools-portable'||data.version!==1)throw Error('INVALID_PROFILE');
   return portable(data.options);
  }
  case 'rates':{
   return exchangeTable(readJson(selected));
  }
  case 'fx':if(p.confirmed!==true)throw Error('CANCELLED');return fx();
  case 'updates':return upstreamReleases(p);
  case 'peek':{
   const file=allowFile(selected,['.csv','.tsv','.xlsx','.docx','.html','.htm','.txt','.md']);
   pendingFile=null;selection=null;
   const lock=/\.(xlsx|csv|tsv|docx)$/i.test(file)?'previewOffice':/\.html?$/i.test(file)?'previewHtml':'';
   if(lock&&p[lock]===false){
    pendingFile={file,lock,ticket,stamp:fs.statSync(file).mtimeMs};
    return {kind:'disabled',reference:ticket,lock,name:path.basename(file)};
   }
   const view=preview(file,p);selection=file;return {...view,reference:ticket};
  }
  case 'enablePreview':{
   if(!pendingFile||pendingFile.ticket!==p.reference||p.confirmed!==true)throw Error('CANCELLED');
   const {file,stamp,ticket:reference}=pendingFile;
   if(allowFile(file,['.csv','.tsv','.xlsx','.docx','.html','.htm'])!==file||fs.statSync(file).mtimeMs!==stamp)throw Error('INVALID_FILE');
   const view=preview(file,p);selection=file;pendingFile=null;return {...view,reference};
  }
  case 'sheet':if(!selection||!/\.(xlsx|csv|tsv)$/i.test(selection))throw Error('INVALID_FILE');return preview(selection,p);
  case 'word':{
   if(!selection||!selection.toLowerCase().endsWith('.docx'))throw Error('INVALID_FILE');
   const chunk=readDocxChunkBase64(selection,{allowedWorkspaceRoots:[path.dirname(selection)],offset:Math.max(0,Math.trunc(p.offset||0)),contentHash:String(p.hash||''),length:524288});
   delete chunk.path;return chunk;
  }
  case 'pickProject':{
   if(!selected||!path.isAbsolute(selected)||selected.startsWith('\\\\')||!fs.lstatSync(selected).isDirectory())throw Error('INVALID_FILE');
   const {scope,items}=catalogRows(key);
   project=fs.realpathSync.native(selected);projectTag=randomUUID();projectScope=scope;
   return {name:path.basename(project),reference:projectTag,pinned:bookmarks(scope).includes(projectMark(scope,project)),known:!!matchingProject(scope,items,project)};
  }
  case 'openProject':{
   if(!project||p.reference!==projectTag||p.confirmed!==true||currentScope()!==projectScope)throw Error('CANCELLED');
   if(!fs.lstatSync(project).isDirectory()||fs.realpathSync.native(project)!==project)throw Error('NO_PROJECT');
   if(p.pin===true)mark(projectScope,project,true);
   if(p.resume===true){
    const row=matchingProject(projectScope,catalogRows(key).items,project);
    if(row)return launch('codex://threads/'+row.id);
   }
   const context=Number(p.contextTarget);
   const config=[256000,500000,1000000].includes(context)?{model_context_window:context}:undefined;
   const r=await rpc(cli,'thread/start',{cwd:project,ephemeral:false,approvalPolicy:'on-request',sandbox:'read-only',config});
   if(!r?.thread?.id||r.thread.ephemeral||!r.cwd||fs.realpathSync.native(r.cwd)!==project)throw Error('NATIVE_FAILED');
   return launch('codex://threads/'+r?.thread?.id);
  }
  case 'testConnection':case 'providerTask':case 'models':case 'syncSettings':case 'enhance':case 'intent':case 'translate':{
   if(isolated||p.confirmed!==true||!profile)throw Error('CANCELLED');
   const {requestService}=await import('./services.mjs');
   requireScope();
   return await requestService(op,profile,p,portable,undefined,requireScope);
  }
  default:throw Error('UNKNOWN_ACTION');
 }
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 // Opening an anonymous panel is allowed. Pin the first resolvable scope on a
 // real connection, or defer the initial lock to its first scoped request.
 if(!isolated)try{requireScope()}catch{}
 const rl=createInterface({input:process.stdin,crlfDelay:Infinity});
 let queue=Promise.resolve(),closing=false,depth=0,historyJob=null,feeJob=null;
 const write=x=>{if(!closing)process.stdout.write(JSON.stringify(x)+'\n')};
 const titleGate=createTitleGate(line=>{
  if(closing||process.stdin.destroyed||process.stdin.readableEnded)throw Error('CANCELLED');
  process.stdout.write(line+'\n');
 });
 const stop=()=>{if(closing)return;closing=true;feeOperation?.controller.abort();historyOperation?.controller?.abort();titleGate.cancel();cancelTask()};
 process.stdin.once('end',stop);
 process.stdin.once('close',stop);
 process.stdin.once('error',stop);
 // A quit or veto must not sit behind an in-progress translation in the queue.
 rl.on('line',line=>{if(line==='quit')titleGate.cancel();else titleGate.take(line)});
 function fail(ticket,err){
  const code=/^[A-Z_]{3,42}$/.test(err?.message||'')?err.message:'ACTION_FAILED';
  write({type:'suite',ticket,ok:false,error:code});
 }
 async function answer(input){
  if(closing)return;
  const ticket=input.ticket;
  try{
   const result=await invokeHost(input,titleGate);
   const response={type:'suite',ticket,ok:true,result};
   if(JSON.stringify(response).length>MAX_SUITE_REPLY)throw Error('TOO_LONG');
   write(response);
  }catch(err){fail(ticket,err)}
 }
 for await(const line of rl){
  if(line==='quit'){stop();break}
  if(line==='@title-commit'||line==='@title-cancel')continue;
  let ticket='';
  try{
   if(line.length>1750000)throw Error('TOO_LONG');
   const input=JSON.parse(Buffer.from(line.replace(/^\ufeff/,''),'base64').toString('utf8'));
   ticket=input.ticket;if(!/^[a-z0-9-]{1,35}$/i.test(ticket))continue;
   if(input.op==='taskStatus'||input.op==='cancelTask'){await answer(input);continue}
   // Both ledger passes yield. Never queue navigation, quick readings or
   // cancellation behind either pass. Keep one reader of each kind at most.
   const quota=input.op==='quotaOverview'&&typeof input.body==='string'&&input.body.length<=historyLimit?JSON.parse(input.body):null;
   if(quota?.history===true){
    if(quota.cancel===true){await answer(input);continue}
    if(historyJob&&historyOperation?.controller?.signal.aborted)await historyJob;
    if(historyJob)throw Error('BUSY');
    historyJob=answer(input).finally(()=>{historyJob=null});continue;
   }
   if(quota?.enrich===true){
    if(quota.cancel===true){await answer(input);continue}
    if(feeJob&&feeOperation?.controller.signal.aborted)await feeJob;
    if(feeJob)throw Error('BUSY');
    feeJob=answer(input).finally(()=>{feeJob=null});continue;
   }
   if(depth>=30)throw Error('BUSY');
   depth++;
   queue=queue.then(()=>answer(input)).finally(()=>{depth--});
  }catch(err){fail(ticket,err)}
 }
 await Promise.all([queue,historyJob,feeJob]);
}

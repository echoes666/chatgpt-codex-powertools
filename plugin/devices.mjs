// Mounted shares may be network paths. Inspecting local configuration must
// never enumerate them. A refresh and an ongoing overview opt-in are distinct.
import fs from 'node:fs';
import path from 'node:path';
import {createHash,randomUUID} from 'node:crypto';
import {fastSet} from './fast-index.mjs';
import {currentScope} from './conversations.mjs';
import {buildPeerSnapshot,sanitizePeerRequest,SYNC_FORMAT,SYNC_SCHEMA_VERSION,SYNC_MAX_REQUESTS,SYNC_MAX_FILE_BYTES,SYNC_MAX_PEER_FILES} from './sync-format.mjs';
const sha=x=>createHash('sha256').update(x).digest('hex');
// A deployment label can be a project name, host name or key. Share only
// recognizable public model families, never arbitrary model identifiers.
const publicModel=/^(?:gpt-[0-9](?:\.[0-9]{1,2}|o)?(?:-(?:mini|nano|pro|codex|max|chat|latest|preview|astra|sol|terra|luna|turbo|search|audio|realtime)){0,4}|o[1-9](?:-(?:mini|pro|preview)){0,2}|codex-(?:auto-review|mini|mini-latest|spark)|claude-(?:opus|sonnet|haiku)-[0-9](?:[.-][0-9]{1,2})?|gemini-[0-9](?:\.[0-9])?-(?:pro|flash|flash-lite|hydrogen|neon))(?:-20\d\d-\d\d-\d\d)?$/i;
const model=x=>{
 if(typeof x!=='string'||x.length>72)return 'unknown';
 const name=x.trim().toLowerCase().replace(/\s*\((?:low|medium|high|xhigh|auto|thinking)\)$/,'').replace(/\s+/g,'-');
 if(/^gemini-(?:4-)?(?:carbon|argon|neon|hydrogen|helium)$/.test(name))return name.replace(/^gemini-4-/,'gemini-');
 return publicModel.test(name)?name:'unknown';
};
const operations=new Set(['deviceStatus','devicePublish','deviceImport','deviceExport','deviceConnect','deviceDetach','sftpPull','sftpPush']);
const metric=(n,max=1e12)=>Number.isSafeInteger(n)&&n>=0&&n<=max?n:0;
const identity=/^pt-[a-z0-9]{20}$/;
const source=x=>['app','cli','acp','t3','orca','safety'].includes(x)?x:'app';
export function writeLocal(file,value){
 const tmp=file+'.'+randomUUID()+'.tmp';
 const p=JSON.stringify(value);
 if(Buffer.byteLength(p)>SYNC_MAX_FILE_BYTES)throw Error('TOO_LONG');
 if(fs.existsSync(file)&&!fs.lstatSync(file).isFile())throw Error('INVALID_FILE');
 let created=false;
 try{
  const fd=fs.openSync(tmp,'wx',0o600);created=true;
  try{fs.writeFileSync(fd,p,'utf8')}finally{fs.closeSync(fd)}
  fs.renameSync(tmp,file);created=false;
 }finally{if(created)try{fs.unlinkSync(tmp)}catch{}}
}
function readData(file,max){
 const st=fs.lstatSync(file);if(!st.isFile()||st.size>max)throw Error('INVALID_FILE');
 return JSON.parse(fs.readFileSync(file,'utf8').replace(/^\ufeff/,''));
}
function stateFile(root,scope){return path.join(root,'devices-'+scope+'.json')}
function state(root,scope,create=false){
 const file=stateFile(root,scope);
 if(fs.existsSync(file)){
  const data=readData(file,8192);
  if(identity.test(data.deviceId)&&(!data.folder||path.isAbsolute(data.folder)))return data;
  throw Error('INVALID_PROFILE');
 }
 if(!create)return null;
 fs.mkdirSync(root,{recursive:true});
 const result={deviceId:'pt-'+sha(randomUUID()).slice(0,20),folder:null};
 writeLocal(file,result);return result;
}
function cleanRow(r,id,name){
 const item=sanitizePeerRequest({id:sha(String(r.id)).slice(0,24),conversationId:'',
  timestampMs:r.timestampMs,model:model(r.model),source:source(r.source),
  inputTokens:metric(r.inputTokens),cacheReadTokens:metric(r.cacheReadTokens),outputTokens:metric(r.outputTokens),
  thinkingTokens:metric(r.thinkingTokens),cacheWriteTokens:metric(r.cacheWriteTokens),
  durationMs:metric(r.durationMs,86400000),ttftMs:metric(r.ttftMs,86400000),status:'recorded'},
  {deviceId:id,deviceName:name,privacyMode:true,maxTimestampMs:Date.now()+300000});
 if(!item||(!item.inputTokens&&!item.cacheReadTokens&&!item.outputTokens))return null;
 // Explicit projection also removes any account or retry text a peer might have supplied.
 return {id:item.id,model:item.model,source:item.source,timestampMs:item.timestampMs,
  inputTokens:item.inputTokens,cacheReadTokens:item.cacheReadTokens,outputTokens:item.outputTokens,
  thinkingTokens:item.thinkingTokens,cacheWriteTokens:metric(r.cacheWriteTokens),durationMs:metric(r.durationMs,86400000),ttftMs:metric(r.ttftMs,86400000),
  status:'recorded',estimated:r.estimated===true};
}
export function makeExport(set,deviceId){
 if(!identity.test(deviceId))throw Error('INVALID_PROFILE');
 const rows=[];
 for(const r of set.items){
  if(r.kind!=='usage'||r.input==null||r.cached==null||r.output==null||r.cached>r.input)continue;
  // The index has no global request identity. Ordinals only distinguish rows
  // inside this snapshot. Never collapse independent devices by matching totals.
  const row=cleanRow({id:deviceId+'|'+r.at+'|'+rows.length,source:['app','app','cli','acp','t3'][r.source],model:r.model,timestampMs:r.at,
   inputTokens:r.input-r.cached,cacheReadTokens:r.cached,outputTokens:r.output,thinkingTokens:r.think,
   cacheWriteTokens:r.write,durationMs:r.ms,ttftMs:r.ttft},deviceId,'Device');
  if(row){row.estimated=!!r.estimate;rows.push(row)}
 }
 const name='设备 '+deviceId.slice(-5).toUpperCase();
 const packet=buildPeerSnapshot({deviceId,deviceName:name,kind:'device',privacyMode:true,requests:rows.slice(0,SYNC_MAX_REQUESTS)});
 if(rows.length>SYNC_MAX_REQUESTS)packet.olderRequests=rows.slice(SYNC_MAX_REQUESTS);
 if(Buffer.byteLength(JSON.stringify(packet))>SYNC_MAX_FILE_BYTES)throw Error('TOO_LONG');
 return packet;
}
export function receiveSnapshot(p,exclude,now=Date.now()){
 if(p?.format!==SYNC_FORMAT||p.schemaVersion!==SYNC_SCHEMA_VERSION||typeof p.deviceId!=='string'||!/^[a-zA-Z0-9._-]{4,128}$/.test(p.deviceId)||
    !Array.isArray(p.requests)||p.requests.length>SYNC_MAX_REQUESTS||!Number.isFinite(p.updatedAtMs)||p.updatedAtMs>now+300000)throw Error('INVALID_SNAPSHOT');
 const identifier=identity.test(p.deviceId)?p.deviceId:'pt-'+sha(p.deviceId).slice(0,20);
 if(p.deviceId===exclude||identifier===exclude)return null;
 const id=sha(identifier).slice(0,16),name='设备 '+identifier.slice(-5).toUpperCase();
 if(p.olderRequests!=null&&!Array.isArray(p.olderRequests)||p.requests.length+(p.olderRequests?.length||0)>120000)throw Error('INVALID_SNAPSHOT');
 const list=p.requests.concat(p.olderRequests||[]);
 const seen=new Set(),rows=[];let tokens=0;
 for(const r of list){
  if(!r||!r.id||typeof r.id!=='string'||r.id.length>200||seen.has(r.id))continue;
  const item=cleanRow(r,id,name);if(!item)continue;
  seen.add(r.id);rows.push(item);tokens+=item.inputTokens+item.cacheReadTokens+item.outputTokens;
 }
 return {id,identifier,name,updated:p.updatedAtMs,rows,tokens};
}
const localPeers=(root,scope)=>path.join(root,'imports-'+scope);
function scan(root,config,scope){
 let skipped=0;
 const peers=new Map();
 let size=0,requests=0;
 for(const folder of [config?.imports&&localPeers(root,scope),config?.folder].filter(Boolean)){
  let files;
  try{files=fs.readdirSync(folder,{withFileTypes:true}).filter(f=>f.isFile()&&/^(?:device|ssh)-[A-Za-z0-9._-]{3,128}\.json$/.test(f.name))}catch{skipped++;continue}
  for(const f of files.slice(0,SYNC_MAX_PEER_FILES)){
   try{
    const name=path.join(folder,f.name);
    const stat=fs.lstatSync(name);if(stat.size+size>80*1024*1024){skipped++;continue}size+=stat.size;
    const parsed=receiveSnapshot(readData(name,SYNC_MAX_FILE_BYTES),config.deviceId);
    if(!parsed)continue;
    const prior=peers.get(parsed.identifier);
    if(prior&&prior.updated>=parsed.updated)continue;
    const total=requests+parsed.rows.length-(prior?.rows.length||0);
    if(total>160000){skipped++;continue}
    peers.set(parsed.identifier,parsed);requests=total;
   }catch{skipped++}
  }
  skipped+=Math.max(0,files.length-SYNC_MAX_PEER_FILES);
 }
 return {devices:[...peers.values()],skipped};
}
function importPeer(root,scope,info,packet){
 const peer=receiveSnapshot(packet,info.deviceId);
 if(!peer||peer.identifier===info.deviceId)throw Error('SAME_DEVICE');
 if(!peer.rows.length)throw Error('INVALID_SNAPSHOT');
 const folder=localPeers(root,scope);
 fs.mkdirSync(folder,{recursive:true});
 const file=path.join(folder,'device-'+peer.identifier+'.json');
 const previous=fs.existsSync(file)?readData(file,SYNC_MAX_FILE_BYTES):null;
 if(previous&&(previous.deviceId!==peer.identifier||previous.format!==SYNC_FORMAT))throw Error('INVALID_SNAPSHOT');
 if(!previous||previous.updatedAtMs<peer.updated){
  const cleaned={format:SYNC_FORMAT,schemaVersion:SYNC_SCHEMA_VERSION,deviceId:peer.identifier,privacyMode:true,updatedAtMs:peer.updated,requests:peer.rows.slice(0,SYNC_MAX_REQUESTS)};
  if(peer.rows.length>SYNC_MAX_REQUESTS)cleaned.olderRequests=peer.rows.slice(SYNC_MAX_REQUESTS);
  writeLocal(file,cleaned);
 }
 info.imports=true;writeLocal(stateFile(root,scope),info);
 return previous&&previous.updatedAtMs>=peer.updated?'unchanged':'imported';
}
export async function deviceAction(root,op,selected,params={}){
 if(!operations.has(op))throw Error('UNKNOWN_ACTION');
 const scanned=params?.scan===true&&op!=='deviceDetach';
 if((op!=='deviceStatus'||scanned)&&params?.confirmed!==true)throw Error('CANCELLED');
 const scope=currentScope();
 if(op==='deviceStatus'&&!fs.existsSync(stateFile(root,scope)))return {configured:false,scanned:false,devices:[],skipped:0};
 const info=state(root,scope,true);
 let result='',filename='';
 if(op==='deviceDetach'){info.folder=null;info.imports=false;writeLocal(stateFile(root,scope),info)}
 if(op==='deviceImport'||op==='sftpPull'){
  const packet=op==='deviceImport'?readData(selected,SYNC_MAX_FILE_BYTES):await (await import('./remote.mjs')).transfer(root,params);
  if(currentScope()!==scope)throw Error('MULTI_SCOPE');
  result=importPeer(root,scope,info,packet);
 }
 if(op==='deviceConnect'){
  if(!selected||!path.isAbsolute(selected)||!fs.lstatSync(selected).isDirectory())throw Error('INVALID_FILE');
  info.folder=fs.realpathSync.native(selected);writeLocal(stateFile(root,scope),info);
 }
 let published=0;
 if(op==='devicePublish'||op==='deviceExport'||op==='sftpPush'){
  const destination=op==='devicePublish'?info.folder:null;
  if(op==='devicePublish'&&!destination)throw Error('NO_SHARE');
  if(op==='deviceExport'&&!selected)throw Error('CANCELLED');
  const data=await fastSet({range:4});
  if(currentScope()!==scope)throw Error('MULTI_SCOPE');
  const payload=makeExport(data,info.deviceId);
  if(op==='sftpPush'){
   const sent=await (await import('./remote.mjs')).transfer(root,params,payload);
   if(!sent.verified)throw Error('MISMATCH');
   filename=sent.filename;result='verified';
  }else{
  const target=destination?path.join(destination,'device-'+info.deviceId+'.json'):selected;
  if(destination&&fs.existsSync(target)){
   const old=readData(target,SYNC_MAX_FILE_BYTES);
   if(old?.format!==SYNC_FORMAT||old.deviceId!==info.deviceId)throw Error('INVALID_SNAPSHOT');
  }
  writeLocal(target,payload);
  if(JSON.stringify(readData(target,SYNC_MAX_FILE_BYTES))!==JSON.stringify(payload))throw Error('MISMATCH');
  }
  published=payload.requests.length+(payload.olderRequests?.length||0);
 }
 const peers=scanned?scan(root,info,scope):{devices:[],skipped:0};
 return {configured:!!(info.folder||info.imports),shared:!!info.folder,scanned,result,filename,name:'设备 '+info.deviceId.slice(-5).toUpperCase(),published,skipped:peers.skipped,
  devices:peers.devices.map(({id,name,updated,tokens,rows})=>({id,name,updated,tokens,count:rows.length}))};
}
export function mergeDevices(data,root,args){
 if(args?.devices!==true||(!args.eventPage&&args.preset==='current')||!root)return data;
 const scope=currentScope(),info=state(root,scope);if(!info?.folder&&!info?.imports)return data;
 const {devices,skipped}=scan(root,info,scope);data.peerSkipped=skipped;
 if(!devices.length)return data;
 const models=new Set(data.catalog.map(m=>m.model));
 for(const device of devices)for(const r of device.rows){
  if(r.timestampMs<data.from||r.timestampMs>data.asOf||args.cli===false&&r.source==='cli')continue;
  if(r.source==='acp'&&(args.peerAcp===false||args.peerAcp===undefined&&args.children===false)||r.source==='t3'&&args.peerT3===false||r.source==='orca'&&args.peerOrca===false||r.source==='safety'&&args.peerSafety===false)continue;
  if(!models.has(r.model)){data.catalog.push({model:r.model,efforts:[]});models.add(r.model)}
  data.rows.push([r.timestampMs,r.model,device.name,r.inputTokens,r.cacheReadTokens,r.outputTokens,r.thinkingTokens,r.estimated&&args.estimate===false?0:r.durationMs,'device-'+device.id,0,r.cacheWriteTokens,false,r.source,r.ttftMs||null,r.estimated,'',device.id,device.name]);
 }
 if(data.rows.length>165000)throw Error('TOO_LONG');
 data.rows.sort((a,b)=>b[0]-a[0]);data.rows.forEach((r,i)=>{r[9]=data.rows.length-i});
 data.devices=devices.length;return data;
}

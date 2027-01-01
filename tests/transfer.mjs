// Synthetic records, local temporary files and in-memory transports only.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {pathToFileURL} from 'node:url';
import {DatabaseSync} from 'node:sqlite';
import {gzipSync} from 'node:zlib';
import {createHash} from 'node:crypto';
const pkg=path.resolve(process.argv[2]);
const scratch=fs.mkdtempSync(path.join(process.cwd(),'transfer-'));
process.env.CODEX_HOME=scratch;
delete process.env.CODEX_THREAD_ID;
process.env.PT_LOCAL_DATA=path.join(scratch,'library');
globalThis.fetch=()=>assert.fail('unexpected network request');
const load=name=>import(pathToFileURL(path.join(pkg,name+'.mjs')));
const {makeExport,receiveSnapshot,deviceAction,mergeDevices}=await load('devices');
const {requestService}=await load('services');
const {safeResources}=await load('services');
const demoResources={dictionary:[['Review','检查']],note:'Preview',themes:[{name:'Blue',css:'.pt-card {color:blue}'}]};
assert.deepEqual(safeResources({...demoResources,unknown:'hidden'},{}),demoResources);
for(const bad of [{note:'a'+'@'+'example.invalid'},{themes:[{name:'A',css:'@import url(bad)'}]},{dictionary:[['A','secret'+'=value']]}]){
 assert.throws(()=>safeResources(bad,{}),/CHECK_TEXT|INVALID_STYLE|INVALID_PROFILE/);
}
const {transfer,destination}=await load('remote');
const db=new DatabaseSync(path.join(scratch,'state_5.sqlite'));
db.exec("CREATE TABLE threads(creator_account_id TEXT,creator_user_id TEXT); INSERT INTO threads VALUES ('example','fixture')");
db.close();
const library=path.join(scratch,'local'),share=path.join(scratch,'share');
fs.mkdirSync(share);
const ok={confirmed:true},scan={confirmed:true,scan:true};
for(const op of ['deviceConnect','devicePublish','deviceImport','deviceExport','deviceDetach','sftpPush','sftpPull']){
 await assert.rejects(deviceAction(library,op,share,{confirmed:1}),/CANCELLED/);
}
assert.ok(!fs.existsSync(library));
await assert.rejects(deviceAction(library,'deviceStatus',null,{scan:true}),/CANCELLED/);
const row={kind:'usage',chat:1,at:Date.now()-6000,input:800,cached:400,output:100,ms:3000,source:1,model:'gpt-6.2-sol'};
const snapshot=n=>makeExport({items:[row,{...row,model:'private-label'}]},'pt-'+n.repeat(20));
for(const label of ['Gemini Carbon (High)','gemini-4-argon','gemini-neon','gemini-hydrogen','gemini-helium','claude-opus-5-5','claude-sonnet-5-5','private-label','gemini-carbon (private-label)']){
 const demo=makeExport({items:[{...row,model:label}]},'pt-'+'c'.repeat(20));
 const safe=receiveSnapshot(demo).rows[0].model;
 assert.equal(safe==='unknown',label.includes('private-label'));
 if(label.startsWith('Gemini Carbon'))assert.equal(safe,'gemini-carbon');
}
const packet=snapshot('a');
assert.equal(packet.requests[0].model,row.model);
assert.doesNotMatch(JSON.stringify(packet),/private-label/);
const copy=structuredClone(packet);
copy.requests.push({...copy.requests[0],accountEmail:'sensitive',text:'hidden'});
assert.equal(receiveSnapshot(copy).rows.length,2);
assert.doesNotMatch(JSON.stringify(receiveSnapshot(copy)),/sensitive|hidden|private-label/);
for(const [name,object] of [['device-one',packet],['ssh-duplicate',packet],['device-two',snapshot('b')]]){
 fs.writeFileSync(path.join(share,name+'.json'),JSON.stringify(object));
}
const base=()=>({rows:[],catalog:[],from:0,asOf:Date.now()});
const list=fs.readdirSync;
let scans=0;
fs.readdirSync=function(folder,...args){
 if(path.resolve(folder)===path.resolve(share))scans++;
 return list.call(fs,folder,...args);
};
try{
 await deviceAction(library,'deviceConnect',share,ok);
 assert.equal((await deviceAction(library,'deviceStatus')).scanned,false);
 assert.equal((await deviceAction(library,'deviceStatus',null,ok)).devices.length,0);
 for(const devices of [false,'true',1,null])assert.equal(mergeDevices(base(),library,{devices}).rows.length,0);
 assert.equal(scans,0);
 const result=await deviceAction(library,'deviceStatus',null,scan);
 assert.equal(result.scanned,true);assert.equal(scans,1);
 assert.equal(result.devices.length,2);
 const joined=mergeDevices(base(),library,{devices:true});
 assert.equal(joined.rows.length,4);
 assert.equal(joined.rows.filter(r=>r[1]===row.model).length,2);
 assert.equal(mergeDevices(base(),library,{devices:true,preset:'current'}).rows.length,0);
 assert.equal(mergeDevices(base(),library,{devices:true,preset:'current',eventPage:true}).rows.length,4);
 const other=snapshot('d');
 other.requests=['cli','acp','t3','orca','safety'].map((source,i)=>({...packet.requests[0],source,id:'remote-row-'+i}));
 fs.writeFileSync(path.join(share,'device-feedback.json'),JSON.stringify(other));
 const grouped=mergeDevices(base(),library,{devices:true,peerAcp:true,peerT3:true,peerOrca:true,peerSafety:true,cli:true});
 for(const source of ['cli','acp','t3','orca','safety'])assert.equal(grouped.rows.filter(r=>r[12]===source).length,1,source);
 assert.equal(mergeDevices(base(),library,{devices:true,peerAcp:false,peerT3:false,peerOrca:false,peerSafety:false,cli:false}).rows.length,4);
 await deviceAction(library,'deviceDetach',null,ok);
 assert.equal(mergeDevices(base(),library,{devices:true}).rows.length,0);
}finally{fs.readdirSync=list}
console.log('PASS opt-in, paused scanning, model privacy and per-source duplicate handling');

const remote={host:'fixture.invalid',port:22,folder:'usage',confirmed:true};
for(const port of [0,false,'22.0',-1,65536])assert.throws(()=>destination({...remote,port},'device-abc.json'),/INVALID_REMOTE/);
const files=new Map();
let ops=[],wrongStage=false,wrongFinal=false,failRename=false;
const submit=async({file},folder,actions)=>{
 for(const line of actions){
  const [action,src,dest]=line.split(' ');ops.push(action);
  if(action==='put'){assert.equal(src,'outgoing.json');assert.ok(dest.endsWith('.part'));files.set(dest,fs.readFileSync(path.join(folder,src)))}
  else if(action==='get'){
   assert.equal(dest,'readback.json');assert.ok(files.has(src));
   const bad=src===file?wrongFinal:wrongStage;
   fs.writeFileSync(path.join(folder,dest),bad?'{}':files.get(src));
  }else if(action==='rename'){
   assert.ok(src.endsWith('.part'));assert.equal(dest,file);
   if(failRename)throw Error('SFTP_FAILED');
   files.set(dest,files.get(src));files.delete(src);
  }else if(action==='rm'){
   assert.ok(src.startsWith(file+'.')&&src.endsWith('.part'));files.delete(src);
  }else assert.fail('unexpected SFTP instruction');
 }
};
await assert.rejects(transfer(library,{...remote,confirmed:false},packet,submit),/CANCELLED/);
assert.equal(ops.length,0);
const sent=await transfer(library,remote,packet,submit);
assert.equal(sent.verified,true);
assert.deepEqual(ops,['put','get','rename','get']);
const saved=files.get(remote.folder+'/'+sent.filename);
wrongStage=true;ops=[];
await assert.rejects(transfer(library,remote,packet,submit),/MISMATCH/);
assert.deepEqual(ops,['put','get','rm']);assert.equal(files.size,1);
wrongStage=false;failRename=true;
await assert.rejects(transfer(library,remote,packet,submit),/SFTP_FAILED/);
assert.equal(files.size,1);assert.equal(files.get(remote.folder+'/'+sent.filename),saved);
failRename=false;wrongFinal=true;ops=[];
await assert.rejects(transfer(library,remote,packet,submit),/MISMATCH/);
assert.deepEqual(ops,['put','get','rename','get']);assert.equal(files.size,1);
wrongFinal=false;
const pulled=await transfer(library,{...remote,filename:sent.filename},null,submit);
assert.equal(receiveSnapshot(pulled).tokens,1800);
const skipReadback=async(r,stage,steps)=>{
 if(steps.length===1&&steps[0]==='get '+r.file+' readback.json')return;
 return submit(r,stage,steps);
};
await assert.rejects(transfer(library,remote,packet,skipReadback),/MISMATCH/);
await assert.rejects(transfer(library,remote,packet,async(r,stage,steps)=>{
 if(steps[0].startsWith('rm '))throw Error('SFTP_FAILED');
 fs.writeFileSync(path.join(stage,'readback.json'),'{}');
}),/SFTP_CLEANUP_FAILED/);
assert.ok(!fs.readdirSync(library).some(n=>n.startsWith('sftp-')));
console.log('PASS SFTP final read-back and isolated staging cleanup');

const dav={protocol:'webdav',baseUrl:'https://fixture.invalid/base/'};
const portable=values=>({enabled:values.enabled===true});
const folder=new Map();
const webdav=async(url,init)=>{
 assert.equal(new URL(url).origin,'https://fixture.invalid');assert.equal(init.redirect,'manual');
 if(init.method==='MKCOL')return new Response(null,{status:201});
 if(init.method==='PUT'){folder.set(String(url),Buffer.from(init.body));return new Response(null,{status:201})}
 assert.equal(init.method,'GET');assert.ok(folder.has(String(url)));return new Response(folder.get(String(url)));
};
const publish={mode:'upload',confirmed:true,options:{enabled:true,label:'confidential'}};
assert.deepEqual(await requestService('syncSettings',dav,publish,portable,webdav),{verified:true});
assert.equal(folder.size,1);
await assert.rejects(requestService('syncSettings',dav,publish,portable,async(url,init)=>
 init.method==='GET'?new Response(gzipSync(Buffer.from('{}'))):webdav(url,init)),/MISMATCH/);
const backup=enabled=>{
 const raw=Buffer.from(JSON.stringify({format:'codex-powertools-settings',v:1,options:{enabled}}));
 return {file:'agy-v1-'+createHash('sha256').update(raw).digest('hex')+'-desktop.json.gz',body:gzipSync(raw)};
};
const newer=backup(true),older=backup(false);
assert.deepEqual([...folder.values()][0],newer.body);
const unrelated='agy-v1-'+'f'.repeat(64)+'-other-desktop.json.gz';
let hrefs=[],calls=0;
const mock=async(url,init)=>{
 calls++;assert.equal(init.redirect,'manual');assert.equal(new URL(url).origin,'https://fixture.invalid');
 if(init.method==='PROPFIND'){
  const directory=new URL(url).pathname.replace(/\/$/,'')+'/';
  const rows=hrefs.map(([file,stamp])=>'<d:response><d:href>'+directory+file+'</d:href><d:propstat><d:prop>'+
    (stamp?'<d:getlastmodified>'+new Date(stamp).toUTCString()+'</d:getlastmodified>':'')+
    '</d:prop><d:status>HTTP/1.1 200 OK</d:status></d:propstat></d:response>').join('');
  return new Response('<d:multistatus xmlns:d="DAV:">'+rows+'</d:multistatus>',{status:207});
 }
 assert.equal(init.method,'GET');assert.equal(path.posix.basename(new URL(url).pathname),newer.file);
 return new Response(newer.body);
};
const download=(mode='download')=>requestService('syncSettings',dav,{mode,confirmed:true},portable,mock);
await assert.rejects(download('other'),/INVALID_MODE/);assert.equal(calls,0);
hrefs=[[unrelated,30000]];await assert.rejects(download(),/NO_BACKUP/);assert.equal(calls,1);
hrefs=[[older.file,10000],[unrelated,30000],[newer.file,20000]];
assert.deepEqual((await download()).options,{enabled:true});
for(const ts of [0,20000]){
 hrefs=[[older.file,ts],[newer.file,20000]];
 const before=calls;await assert.rejects(download(),/AMBIGUOUS_BACKUP/);assert.equal(calls,before+1);
}
const service={protocol:'openai',baseUrl:'https://fixture.invalid/v1',model:'fixture',apiKey:'not-a-secret'};
const counter=calls;
for(const value of ['sample'+'@'+'example.invalid','/home'+'/fixture/sample','D'+':\\Users\\fixture\\sample','password'+'=example','Bearer'+' '+'x'.repeat(18),service.apiKey]){
 await assert.rejects(requestService('translate',service,{text:value,confirmed:true},portable,mock),/CHECK_TEXT/);
}
await assert.rejects(requestService('syncSettings',dav,{confirmed:true,mode:'upload',options:{}},()=>({label:'sample'+'@'+'example.invalid'}),mock),/CHECK_TEXT/);
assert.equal(calls,counter);
const result=await requestService('translate',service,{text:'Demo text',confirmed:true},portable,async(url,init)=>{
 assert.equal(new URL(url).origin,'https://fixture.invalid');
 assert.equal(init.redirect,'manual');assert.equal(init.credentials,'omit');
 assert.ok(String(init.body).includes('Demo text'));
 return Response.json({choices:[{message:{content:'Demo response'}}]});
});
assert.equal(result.text,'Demo response');
console.log('PASS strict WebDAV mode, backup selection and provider redaction before transport');

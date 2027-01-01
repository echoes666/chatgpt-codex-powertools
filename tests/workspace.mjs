// Isolated integration tests. Only fictional inputs, temporary files and
// in-memory provider/WebDAV responses. No requests leave this process.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {gunzipSync} from 'node:zlib';
import {zip} from './office-demo.mjs';
import {DatabaseSync} from 'node:sqlite';
const pkg=path.resolve(process.argv[2]),scratch=fs.mkdtempSync(path.join(process.cwd(),'suite-'));
const load=name=>import(pathToFileURL(path.join(pkg,name+'.mjs')));
const fixture=fileURLToPath(new URL('fixture.mjs',import.meta.url));
const demo=execFileSync(process.execPath,['--no-warnings',fixture,pkg,'--dashboard','--suite'],{windowsHide:true,cwd:scratch,encoding:'utf8'}).trim();
assert.equal(path.dirname(demo),scratch);
process.env.CODEX_HOME=demo;
delete process.env.CODEX_THREAD_ID;
process.env.PT_LOCAL_DATA=path.join(scratch,'library');
globalThis.fetch=()=>assert.fail('Unexpected network access');
const {invokeHost,portable,upstreamReleases,createMarkdownExport}=await load('workspace');
const {threads,choose,readConversation,search,markdown,branchPoint,gitInfo,gitProgram}=await load('conversations');
const {makeExport,receiveSnapshot,deviceAction:performDevice,mergeDevices}=await load('devices');
const deviceAction=(root,op,file)=>performDevice(root,op,file,{confirmed:true,scan:true});
const {requestService,checkedEndpoint}=await load('services');
const {AI_PROTOCOLS}=await load('ai-provider');
const {sessionProtocol}=await load('assistant');
{
 function simulated(override={},account='chatgpt'){
  const messages=[],finished=[];
  const agent=sessionProtocol({folder:scratch,task:'inspect the sample'},m=>messages.push(m),(reason,answer)=>finished.push({reason,answer}));
  const accept=agent.accept;
  assert.equal(messages[0].method,'initialize');accept({id:1,result:{}});
  assert.deepEqual(messages.at(-1),{id:2,method:'account/read',params:{refreshToken:false}});
  accept({id:2,result:{account:{type:account}}});
  const thread={id:'sample',modelProvider:'openai',ephemeral:true,cwd:scratch};
  if(account==='chatgpt'){
   assert.equal(messages.at(-1).params.ephemeral,true);
   assert.equal(messages.at(-1).params.sandbox,'read-only');
   accept({id:3,result:{modelProvider:'openai',approvalPolicy:'on-request',cwd:scratch,sandbox:{type:'readOnly',networkAccess:false},...override,thread:{...thread,...override.thread}}});
  }
  const start=()=>accept({id:4,result:{turn:{id:'one',status:'inProgress',items:[]}}});
  const notify=(method,fields)=>accept({method,params:{threadId:'sample',...fields}});
  const done=(status,items=[])=>notify('turn/completed',{turn:{id:'one',status,items}});
  const emit=(phase,text,turnId='one')=>notify('item/completed',{turnId,item:{type:'agentMessage',phase,text}});
  return {agent,accept,start,notify,done,emit,finished,messages};
 }
 const other=path.join(scratch,'other');
 for(const override of [{modelProvider:'test'},{thread:{modelProvider:'test'}},{thread:{ephemeral:false}},
  {thread:{ephemeral:undefined}},{cwd:other},{thread:{cwd:other}},{cwd:undefined},{thread:{cwd:undefined}},
  {sandbox:{type:'readOnly',networkAccess:true}},{sandbox:{type:'workspaceWrite',networkAccess:false}}]){
  const a=simulated(override);
  assert.equal(a.finished[0]?.reason,'SCOPE_UNAVAILABLE');
  assert.ok(!a.messages.some(m=>m.method==='turn/start'));
 }
 assert.equal(simulated({},'apiKey').finished[0].reason,'LOGIN_REQUIRED');
 const normal=simulated(),submit=normal.messages.at(-1);
 assert.equal(submit.method,'turn/start');assert.equal(submit.params.cwd,scratch);
 assert.deepEqual(submit.params.sandboxPolicy,{type:'readOnly',networkAccess:false});
 normal.start();normal.emit('final_answer','Sample complete');normal.emit('final_answer','ignored','other');normal.emit('commentary','ignored');
 normal.done('completed');normal.done('interrupted');
 assert.deepEqual(normal.finished,[{reason:'',answer:'Sample complete'}]);
 const legacy=simulated();legacy.start();legacy.emit(null,'legacy');legacy.emit('commentary','progress');legacy.done('completed');
 assert.equal(legacy.finished[0].answer,'legacy');
 const archived=simulated();archived.start();archived.done('completed',[{type:'agentMessage',text:'older'},{type:'agentMessage',phase:'final_answer',text:'terminal'}]);
 assert.equal(archived.finished[0].answer,'terminal');
 const noAnswer=simulated();noAnswer.start();noAnswer.emit('partial_answer','partial');noAnswer.emit('commentary','progress');noAnswer.done('completed');
 assert.equal(noAnswer.finished[0].reason,'NO_ANSWER');
 for(const when of ['before-id','early-start','after-id']){
  const a=simulated();
  if(when==='after-id')a.start();
  a.agent.cancel();a.agent.cancel();
  assert.equal(a.agent.status(),'cancelling');assert.equal(a.finished.length,0);
  if(when==='early-start')a.notify('turn/started',{turn:{id:'one',status:'inProgress',items:[]}});
  if(when!=='after-id')a.start();
  assert.deepEqual(a.messages.filter(m=>m.method==='turn/interrupt'),[{id:5,method:'turn/interrupt',params:{threadId:'sample',turnId:'one'}}]);
  a.accept({id:5,result:{}});a.notify('turn/completed',{turn:{id:'other',status:'interrupted'}});
  assert.equal(a.finished.length,0);
  a.done('interrupted');assert.deepEqual(a.finished,[{reason:'CANCELLED',answer:''}]);
 }
 const race=simulated();race.start();race.agent.cancel();race.emit('final_answer','completed first');race.done('completed');
 assert.equal(race.finished[0].answer,'completed first');
 const dropped=simulated();dropped.start();dropped.agent.cancel();dropped.agent.stop('NATIVE_FAILED');
 assert.equal(dropped.finished[0].reason,'CANCEL_UNCONFIRMED');
 const timeout=simulated();timeout.start();timeout.agent.cancel('TIMEOUT');
 assert.equal(timeout.messages.at(-1).method,'turn/interrupt');timeout.done('interrupted');
 assert.equal(timeout.finished[0].reason,'TIMEOUT');
 const queued=simulated();
 queued.emit('final_answer','out of order');queued.emit('commentary','skip');queued.done('completed');
 assert.equal(queued.finished.length,0);queued.start();
 assert.deepEqual(queued.finished,[{reason:'',answer:'out of order'}]);
 const mixed=simulated();
 mixed.emit('final_answer','ignore','other');
 mixed.accept({method:'turn/completed',params:{threadId:'unrelated',turn:{id:'one',status:'interrupted'}}});
 mixed.start();mixed.done('completed');
 assert.equal(mixed.finished[0].reason,'NO_ANSWER');
 const interrupted=simulated();interrupted.start();interrupted.done('interrupted');
 assert.equal(interrupted.finished[0].reason,'INTERRUPTED');
 const pending=simulated();pending.agent.cancel();pending.start();
 pending.accept({id:5,error:{code:-1}});assert.equal(pending.finished.length,0);
 pending.done('completed',[{type:'agentMessage',text:'finished'}]);
 assert.equal(pending.finished[0].answer,'finished');
 const approval=simulated();approval.start();approval.accept({id:55,method:'item/commandExecution/requestApproval',params:{}});
 assert.equal(approval.messages.find(m=>m.id===55).error.code,-32601);approval.done('interrupted');
 assert.equal(approval.finished[0].reason,'INTERACTIVE');
 console.log('PASS simulated Codex task, ephemeral scope, working directory, final answers, approval rejection and cancellation races');
}
const releases=async(url,init)=>{
 assert.match(url,/^https:\/\/api\.github\.com\/repos\/(WhiteBr1ck\/agy-powertools|citizenll\/codex-powertools)\/releases\?per_page=40$/);
 assert.equal(init.credentials,'omit');assert.equal(init.redirect,'error');
 return Response.json([{tag_name:'v99.0.0-beta.1',prerelease:true},{tag_name:'v99.0.0',draft:true},{tag_name:'v2.20.30'}]);
};
await assert.rejects(upstreamReleases({channel:'stable'},releases),/CANCELLED/);
assert.equal((await upstreamReleases({confirmed:true,channel:'stable'},releases)).releases[0].match,true);
assert.equal((await upstreamReleases({confirmed:true,channel:'beta'},releases)).releases[1].tag,'v99.0.0-beta.1');
const key=createHash('sha256').update('Demo').digest('hex');
const {snapshot}=await load('meter');
const perChat=flags=>snapshot('view:'+key,false,false,flags);
assert.equal(perChat().session.quota,undefined);
assert.equal(perChat().contextPct,undefined);
assert.equal(perChat('h').weekRemaining,55);
assert.equal(perChat('h').session.quota,undefined);
assert.equal(perChat('q').session.quota.short.remaining,76);
assert.equal(perChat('c').contextPct,28.5);
assert.equal(perChat('cqhb').badge,0);
assert.equal(perChat().shortRemaining,undefined);
const call=(op,args={},selected=null)=>invokeHost({op,key,body:JSON.stringify(args),selected});
const {rows,current}=threads(key);assert.equal(rows.length,1);assert.equal(rows[0].ref,current);
assert.equal(rows[0].status,'running');assert.ok(current!=='demo');
assert.throws(()=>choose('',null),/NO_THREAD/);
assert.throws(()=>choose(key,'anything'),/NO_THREAD/);
const named=choose(key,current),db=new DatabaseSync(path.join(demo,'state_5.sqlite'));
const extra=(type,payload)=>JSON.stringify({timestamp:new Date().toISOString(),type,payload})+'\n';
fs.appendFileSync(named.file,[
 extra('response_item',{type:'reasoning',text:'hidden-fake'}),
 extra('event_msg',{type:'item_completed',item:{type:'AgentMessage',phase:'analysis',content:[{type:'Text',text:'hidden-fake'}]}}),
 extra('event_msg',{type:'item_completed',item:{type:'UserMessage',content:[{type:'text',text:'再次核对'}]}}),
 extra('response_item',{type:'message',role:'system',content:[{text:'system-fake',type:'output_text'}]}),
 extra('response_item',{type:'function_call_output',output:'result-fake'}),
 extra('response_item',{type:'function_call',name:'exec_command',arguments:JSON.stringify({cmd:'echo check-draft password=redaction-test'})}),
 extra('event_msg',{type:'agent_message',message:'placeholder secret=redaction-test',phase:'commentary'}),
 extra('event_msg',{type:'user_message',message:'<environment_context>system-fake</environment_context>'})
].join(''));
const first=readConversation(key,{ref:current,index:0}),second=await call('turn',{ref:current,commands:true});
assert.equal(first.outline.length,2);assert.equal(first.selected.canFork,true);
assert.equal(second.selected.canFork,false);assert.equal(second.progress.tasks.length,3);
assert.equal(second.selected.user,'把结果按模型整理，再补一张对照表。\n\n再次核对');
assert.equal(second.selected.agent.filter(m=>m.text.includes('逐项核对')).length,1);
assert.equal(second.selected.tokens,1100);assert.equal(second.selected.cache,undefined);
assert.equal(second.selected.cached,750);assert.equal(second.selected.steps.at(-1).text,'echo check-draft [隐藏]');
assert.equal(second.context,undefined);assert.equal(second.rate,undefined);
assert.deepEqual(await call('metrics'),{context:null,rate:null});
const metrics=await call('metrics',{context:true,quota:true});
assert.equal(metrics.context.used,28470);assert.equal(metrics.rate.primary.remaining,76);assert.equal(metrics.rate.secondary.remaining,55);
assert.equal(search(key,{query:'按模型'}).rows[0].index,1);
assert.equal(search(key,{query:'check-draft'}).rows.length,0);
assert.equal(search(key,{query:'check-draft',commands:true}).rows[0].role,'命令');
assert.equal(search(key,{query:'hidden-fake'}).rows.length,0);
assert.equal(branchPoint(key,{ref:current,index:0}).lastTurnId,'round-one');
assert.throws(()=>branchPoint(key,{ref:current,index:1}),/INCOMPLETE_TURN/);
await assert.rejects(call('branch',{ref:current,index:0}),/CANCELLED/);
await assert.rejects(call('rename',{name:'Test'}),/CANCELLED/);
// Markdown authorization and snapshot tests use only in-memory fixtures.
function checkMarkdownSnapshots(createMarkdownExport){
 let view='first',account='scope-A',text='原文\n',time=10000,output=[];
 const api=createMarkdownExport({
  resolve:(_,ref)=>ref||view,
  render:(_,opts)=>text+Object.keys(opts).filter(k=>opts[k]===true).join(','),
  scope:()=>account,
  write:(target,value)=>{output.push([target,value]);return {saved:true}},
  clock:()=>time
 });
 const args={ref:'first',progress:true,tools:true,stats:true};
 const issue=(options=args)=>api.preview('display',options);
 const savePreview=(ticket,options=args,key='display')=>api.save(key,{...options,previewId:ticket},'native-target');
 api.save('display',{},'legacy-target');
 assert.deepEqual(output,[['legacy-target',text]]);
 const a=issue();
 assert.deepEqual(Object.keys(a).sort(),['bytes','previewId','text']);
 assert.equal(a.text,'原文\nprogress,tools,stats');
 assert.equal(a.bytes,Buffer.byteLength(a.text));
 assert.match(a.previewId,/^[a-f0-9-]{36}$/);
 assert.equal(savePreview(a.previewId).saved,true);
 assert.deepEqual(output.at(-1),['native-target',a.text]);
 assert.throws(()=>savePreview(a.previewId),/PREVIEW_CHANGED/);
 for(const flag of ['progress','tools','stats']){
  assert.throws(()=>issue({...args,[flag]:'false'}),/INVALID_DATA/);
  assert.throws(()=>savePreview(issue().previewId,{...args,[flag]:false}),/PREVIEW_CHANGED/);
 }
 for(const k of ['path','file','selected','text','commands','hash','unexpected']){
  assert.throws(()=>issue({...args,[k]:'forbidden'}),/INVALID_DATA/);
  assert.throws(()=>savePreview(issue().previewId,{...args,[k]:'forbidden'}),/INVALID_DATA/);
 }
 const old=issue(),fresh=issue();
 assert.notEqual(old.previewId,fresh.previewId);
 assert.throws(()=>savePreview(old.previewId),/PREVIEW_CHANGED/);
 assert.throws(()=>api.save('display',args,'native-target'),/PREVIEW_CHANGED/);
 assert.throws(()=>savePreview(fresh.previewId,{...args,ref:'other'}),/PREVIEW_CHANGED/);
 assert.throws(()=>savePreview(issue().previewId,args,'new-display'),/PREVIEW_CHANGED/);
 const implicit=issue({});view='second';
 assert.throws(()=>savePreview(implicit.previewId,{}),/PREVIEW_CHANGED/);
 const stale=issue();text='改后\n';
 assert.throws(()=>savePreview(stale.previewId),/PREVIEW_CHANGED/);
 const scoped=issue();account='scope-B';
 assert.throws(()=>savePreview(scoped.previewId),/MULTI_SCOPE/);
 const expired=issue();time+=600000;
 assert.throws(()=>savePreview(expired.previewId),/PREVIEW_CHANGED/);
 const cleared=issue();api.clear();
 assert.throws(()=>savePreview(cleared.previewId),/PREVIEW_CHANGED/);
 assert.throws(()=>savePreview(null),/PREVIEW_CHANGED/);
 assert.equal(output.length,2);
 text='x'.repeat(2*1024*1024);
 assert.equal(issue({}).bytes,2*1024*1024);
 text+='中';assert.throws(()=>issue({}),/TOO_LONG/);
 text='\u0001'.repeat(800000);assert.throws(()=>issue({}),/TOO_LONG/);
 console.log('PASS Markdown exact save, one-use expiry, stale text, flags, scope, identity, input allowlist and both size limits');
}
checkMarkdownSnapshots(createMarkdownExport);
const md=markdown(key,{progress:true}),out=path.join(scratch,'output.md');
assert.match(md,/逐项核对/);assert.doesNotMatch(markdown(key),/逐项核对/);
await call('markdown',{ref:current,progress:true},out);
assert.equal(fs.readFileSync(out,'utf8'),md);
const exportOpts={ref:current,progress:true,tools:true,stats:true};
const previewMD=await call('markdownPreview',exportOpts);
assert.equal(previewMD.text,markdown(key,exportOpts));
assert.equal(previewMD.bytes,Buffer.byteLength(previewMD.text));
assert.match(previewMD.text,/### 工具摘要/);assert.match(previewMD.text,/### 本轮统计/);
assert.doesNotMatch(md,/### 工具摘要|### 本轮统计/);
assert.doesNotMatch(previewMD.text,/hidden-fake|system-fake|result-fake|redaction-test|rollout-|creator_account_id|round-one|check-draft/);
const reviewed=path.join(scratch,'reviewed.md');
await call('markdown',{...exportOpts,previewId:previewMD.previewId},reviewed);
assert.equal(fs.readFileSync(reviewed,'utf8'),previewMD.text);
await assert.rejects(call('markdown',{...exportOpts,previewId:previewMD.previewId},reviewed),/PREVIEW_CHANGED/);
const staleMD=await call('markdownPreview',exportOpts);
await assert.rejects(call('markdown',{...exportOpts,stats:false,previewId:staleMD.previewId},reviewed),/PREVIEW_CHANGED/);
assert.equal(fs.readFileSync(reviewed,'utf8'),previewMD.text);
await assert.rejects(call('markdownPreview',{ref:current,selected:reviewed}),/INVALID_DATA/);
assert.doesNotMatch(md+JSON.stringify(second),/hidden-fake|system-fake|result-fake|redaction-test|rollout-|creator_account_id|round-one/);
assert.ok(!md.includes(scratch));
console.log('PASS conversation index, visible phases, command opt-in, redaction, export, valid fork boundaries');

const desktop=path.join(scratch,'desktop'),laptop=path.join(scratch,'laptop'),share=path.join(scratch,'shared');
fs.mkdirSync(share);
assert.equal((await performDevice(desktop,'deviceStatus')).configured,false);
await assert.rejects(performDevice(laptop,'devicePublish'),/CANCELLED/);
for(const root of [desktop,laptop])await deviceAction(root,'deviceConnect',share);
for(let i=0;i<2;i++)assert.equal((await deviceAction(laptop,'devicePublish')).published,2);
assert.equal(fs.readdirSync(share).length,1);
const filename=path.join(share,fs.readdirSync(share)[0]);
const serialized=fs.readFileSync(filename,'utf8'),snap=JSON.parse(serialized);
assert.doesNotMatch(serialized,/按模型|逐项核对|redaction-test|demo|fixture|round-one|creator_|output\.md|rollout-|check-draft|update_plan/i);
assert.ok(!serialized.includes(scratch));assert.equal(receiveSnapshot(snap,snap.deviceId),null);
assert.equal(receiveSnapshot(snap).tokens,2200);
fs.copyFileSync(filename,path.join(share,'device-copy.json'));
fs.writeFileSync(path.join(share,'device-corrupt.json'),'{');
const older=structuredClone(snap);older.updatedAtMs-=100;older.requests.pop();
fs.writeFileSync(path.join(share,'device-older.json'),JSON.stringify(older));
const bad=structuredClone(snap);bad.requests.push({...bad.requests[0],account:'redaction-test'});
assert.equal(receiveSnapshot(bad).tokens,2200);assert.ok(!JSON.stringify(receiveSnapshot(bad)).includes('redaction-test'));
const passive=await performDevice(desktop,'deviceStatus');assert.equal(passive.scanned,false);assert.equal(passive.devices.length,0);
const status=await deviceAction(desktop,'deviceStatus');
assert.equal(status.skipped,1);assert.equal(status.devices.length,1);assert.equal(status.devices[0].tokens,2200);
assert.equal((await deviceAction(laptop,'deviceStatus')).devices.length,0);
const base=()=>({rows:[],catalog:[],from:0,asOf:Date.now()+1000});
const merged=mergeDevices(base(),desktop,{devices:true});assert.equal(merged.rows.length,2);assert.equal(merged.devices,1);
assert.equal(merged.rows.reduce((s,r)=>s+r[3]+r[4]+r[5],0),2200);
assert.equal(mergeDevices(base(),desktop,{devices:false}).rows.length,0);
assert.equal(mergeDevices(base(),desktop,{devices:true,preset:'current'}).rows.length,0);
assert.equal(mergeDevices({...base(),from:Date.now()+86400000},desktop,{devices:true}).rows.length,0);
const manual=path.join(scratch,'manual');
assert.equal((await deviceAction(manual,'deviceImport',filename)).result,'imported');
assert.equal((await deviceAction(manual,'deviceImport',filename)).result,'unchanged');
assert.equal(mergeDevices(base(),manual,{devices:true}).rows.length,2);
await deviceAction(manual,'deviceConnect',share);
assert.equal(mergeDevices(base(),manual,{devices:true}).rows.length,2);
await assert.rejects(deviceAction(laptop,'deviceImport',filename),/SAME_DEVICE/);
const {destination,transfer}=await load('remote');
const params={confirmed:true,host:'host.invalid',folder:'usage',filename:path.basename(filename)};
for(const [k,v] of [['host','-other'],['folder','../other'],['folder','unexpected\nname'],['filename','unrelated.txt'],['port',70000]])assert.throws(()=>destination({...params,[k]:v},k==='filename'?v:params.filename),/INVALID_REMOTE/);
await assert.rejects(transfer(manual,{...params,confirmed:false}),/CANCELLED/);
let remoteValue,renamed=false;
async function protocol(remote,stage,actions){
 assert.equal(remote.host,'host.invalid');assert.equal(remote.port,'22');
 for(const line of actions){
  const [action,from,to]=line.split(' ');
  if(action==='put'){assert.equal(from,'outgoing.json');remoteValue=fs.readFileSync(path.join(stage,from));assert.ok(to.endsWith('.part'))}
  else if(action==='get'){assert.equal(to,'readback.json');fs.writeFileSync(path.join(stage,to),remoteValue)}
  else if(action==='rename'){assert.equal(to,remote.file);renamed=true}
  else assert.fail('unexpected operation');
 }
}
assert.equal((await transfer(manual,params,snap,protocol)).verified,true);
assert.equal(renamed,true);assert.equal(receiveSnapshot(await transfer(manual,params,null,protocol)).tokens,2200);
await assert.rejects(transfer(manual,params,snap,async(remote,stage)=>fs.writeFileSync(path.join(stage,'readback.json'),'{}')),/MISMATCH/);
assert.ok(!fs.readdirSync(manual).some(f=>f.startsWith('sftp-')));
console.log('PASS manual import, shared folder deduplication and isolated SFTP transfer simulation');
assert.equal((await deviceAction(desktop,'deviceDetach')).configured,false);
await assert.rejects(deviceAction(desktop,'devicePublish'),/NO_SHARE/);
assert.throws(()=>receiveSnapshot({...snap,schemaVersion:44}),/INVALID_SNAPSHOT/);
assert.throws(()=>receiveSnapshot({...snap,updatedAtMs:Date.now()+86400000}),/INVALID_SNAPSHOT/);
const long=makeExport({items:Array.from({length:20001},(_,i)=>({kind:'usage',at:Date.now()-i*10,model:'demo-model',input:100,cached:50,output:2,ms:50,source:1}))},snap.deviceId);
assert.equal(long.requests.length,20000);assert.equal(receiveSnapshot(long).tokens,20001*102);
console.log('PASS two devices, repeat publish, duplicate requests, stale and corrupt snapshots, isolated current session, 20001 records');

const peek=async(ext,data)=>{
 const file=path.join(scratch,'demo.'+ext);fs.writeFileSync(file,data);
 const view=await call('peek',{},file);assert.ok(!JSON.stringify(view).includes(scratch));return view;
};
for(const ext of ['csv','tsv']){
 const s=await peek(ext,['A','B'].join(ext==='tsv'?'\t':',')+'\n'+['unique-cell',5].join(ext==='tsv'?'\t':','));
 assert.equal(s.kind,'sheet');assert.match(JSON.stringify(s),/unique-cell/);
 const filtered=await call('sheet',{query:'unique-cell'});assert.match(JSON.stringify(filtered),/unique-cell/);
}
const sheet=await peek('xlsx',zip({
 'xl/workbook.xml':'<workbook><sheets><sheet name="Test" sheetId="1" r:id="rId1"/></sheets></workbook>',
 'xl/_rels/workbook.xml.rels':'<Relationships><Relationship Id="rId1" Target="worksheets/sheet1.xml" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet"/></Relationships>',
 'xl/worksheets/sheet1.xml':'<worksheet><sheetData><row r="1"><c r="A1" t="inlineStr"><is><t>sheet-validation</t></is></c></row></sheetData></worksheet>'}));
assert.match(JSON.stringify(sheet),/sheet-validation/);
const word=zip({'word/document.xml':'<w:document><w:body><w:p><w:r><w:t>Word demo</w:t></w:r></w:p></w:body></w:document>'});
const doc=await peek('docx',word);assert.equal(doc.kind,'word');
const chunk=await call('word',{hash:doc.hash});assert.deepEqual(Buffer.from(chunk.chunkBase64,'base64'),word);
await assert.rejects(call('word',{hash:'incorrect'}));
await assert.rejects(peek('xlsx','invalid'));await assert.rejects(peek('exe','text'),/INVALID_FILE/);
assert.equal((await peek('html','<p>example</p>')).kind,'html');
const {passiveAssets,relativeFile}=await load('html-assets');
const html=path.join(scratch,'demo.html');
fs.writeFileSync(path.join(scratch,'picture.png'),Buffer.from([137,80,78,71,13,10,26,10,0,0,0,13,1,2,3,4]));
fs.writeFileSync(path.join(scratch,'visual.css'),'h2 { color: #2f6fb8 }');
fs.writeFileSync(path.join(scratch,'external.css'),'@import url(bad)');
fs.writeFileSync(path.join(scratch,'fake.png'),'not a picture');
const view=passiveAssets(html,'<img src="./picture.png"><img src="fake.png"><img src="https://example.invalid/remote"><link rel="stylesheet" href="visual.css"><link rel="stylesheet" href="external.css">');
assert.equal(view.images.length,1);assert.equal(view.styles.length,1);assert.equal(view.blockedCount,3);
for(const x of ['..%2Fpicture.png','%2e%2e/picture.png','//example.invalid/abc','file:picture.png','CON','picture.png:other','../../README.md'])assert.equal(relativeFile(scratch,x),null);
console.log('PASS bounded local preview assets, blocked remote resources, path restrictions and MIME validation');
const disabledFile=path.join(scratch,'demo.html');
const disabled=await invokeHost({op:'peek',key,body:'{"previewHtml":false}',ticket:'document',selected:disabledFile});
assert.deepEqual(disabled,{kind:'disabled',name:'demo.html',reference:'document',lock:'previewHtml'});
await assert.rejects(call('enablePreview',{reference:'other',confirmed:true}),/CANCELLED/);
await assert.rejects(call('enablePreview',{reference:'document',confirmed:'false'}),/CANCELLED/);
assert.equal((await call('enablePreview',{reference:'document',confirmed:true})).text,'<p>example</p>');
const invalidSheet=path.join(scratch,'demo.xlsx');
assert.equal((await call('peek',{previewOffice:false},invalidSheet)).kind,'disabled');
await assert.rejects(call('sheet'),/INVALID_FILE/);
const fxFile=path.join(scratch,'rates.json');
fs.writeFileSync(fxFile,JSON.stringify({base:'EUR',rates:{CNY:7.5}}));
await assert.rejects(call('rates',{},fxFile),/NO_RATE/);
fs.writeFileSync(fxFile,JSON.stringify({base:'USD',rates:{CNY:7.5}}));
assert.equal((await call('rates',{},fxFile)).rates.CNY,7.5);
await assert.rejects(call('fx',{confirmed:'false'}),/CANCELLED/);
await assert.rejects(call('rename',{confirmed:'false',name:'sample'}),/CANCELLED/);
const picked=await call('pickProject',{},scratch);assert.equal(picked.name,path.basename(scratch));
await assert.rejects(call('projectPin',{reference:picked.reference,pinned:true}),/CANCELLED/);
assert.equal((await call('projectPin',{reference:picked.reference,pinned:true,confirmed:true})).pinned,true);
assert.equal((await call('pickProject',{},scratch)).pinned,true);
const stored=fs.readdirSync(process.env.PT_LOCAL_DATA).find(x=>x.startsWith('projects-'));
assert.ok(!fs.readFileSync(path.join(process.env.PT_LOCAL_DATA,stored),'utf8').includes(scratch));
await assert.rejects(call('openProject',{confirmed:true,reference:'old'}),/CANCELLED/);
await assert.rejects(call('task',{confirmed:true,reference:'old',name:picked.name}),/NO_PROJECT/);
console.log('PASS CSV, TSV, XLSX, DOCX chunks, invalid files, HTML source and change detection');

const options={customCss:'redaction-test',location:demo,connections:[{}],mask:true,contextRing:false,theme:'dark',suiteJson:JSON.stringify({currency:'EUR',font:'Test',weight:500,connections:[{apiKey:'redaction-test'}],codeFont:demo})};
const saved=path.join(scratch,'options.json');
await call('exportConfig',{options},saved);
const safe=await call('importConfig',{},saved);assert.deepEqual(safe,portable(options));
assert.doesNotMatch(JSON.stringify(safe),/redaction-test|connections|location|codeFont/);
assert.equal(JSON.parse(safe.suiteJson).currency,'EUR');
const profile={protocol:'webdav',baseUrl:'https://example.invalid/demo/',user:'',apiKey:''};
assert.throws(()=>checkedEndpoint({...profile,baseUrl:'http://example.invalid'}),/INVALID_ENDPOINT/);
await assert.rejects(requestService('syncSettings',profile,{mode:'upload',options},portable),/CANCELLED/);
let fileUrl,remote,ops=[];
const fake=async(url,init)=>{
 assert.equal(init.redirect,'manual');assert.equal(new URL(url).origin,'https://example.invalid');
 ops.push(init.method);
 if(init.method==='MKCOL')return new Response(null,{status:201});
 if(init.method==='PUT'){fileUrl=new URL(url);remote=Buffer.from(init.body);return new Response(null,{status:201})}
 if(init.method==='GET'){assert.equal(String(url),fileUrl.href);return new Response(remote)}
 if(init.method==='PROPFIND')return new Response('<d:multistatus xmlns:d="DAV:"><d:response><d:href>'+fileUrl.pathname+'</d:href><d:status>HTTP/1.1 200 OK</d:status></d:response></d:multistatus>',{status:207});
 assert.fail('unexpected action');
};
const sync=mode=>requestService('syncSettings',profile,{mode,confirmed:true,options},portable,fake);
assert.equal((await sync('upload')).verified,true);assert.ok(ops.includes('PUT')&&ops.includes('GET'));
assert.doesNotMatch(gunzipSync(remote).toString(),/redaction-test|connections|location|codeFont/);
await assert.rejects(sync('restore'),/INVALID_MODE/);
assert.deepEqual((await sync('download')).options,safe);
const extraResources={dictionary:[['Daily','今日']],themes:[{name:'Blue',css:'.pt-card { color: blue }'}],note:'Demo'};
const saveOptional=accept=>requestService('syncSettings',profile,{mode:'upload',confirmed:true,options,resourcesConfirmed:accept,resources:extraResources},portable,fake);
await saveOptional(false);assert.equal((await sync('download')).resources,undefined);
await saveOptional(true);assert.deepEqual((await sync('download')).resources,extraResources);
remote=Buffer.of(0,1);await assert.rejects(sync('download'));
for(const protocol of AI_PROTOCOLS){
 const spec={protocol,baseUrl:'https://example.invalid/v1',model:'test',apiKey:'dummy'};
 let calls=0;
 const reply=async(url,init)=>{
  calls++;assert.equal(new URL(url).origin,'https://example.invalid');
  const answer={openai:{choices:[{message:{content:'sample'}}]},'openai-responses':{output:[{type:'message',content:[{type:'output_text',text:'sample'}]}]},anthropic:{content:[{type:'text',text:'sample'}]},gemini:{candidates:[{content:{parts:[{text:'sample'}]}}]}}[protocol];
  return Response.json(answer);
 };
 await assert.rejects(requestService('translate',spec,{text:'test'},portable,reply),/CANCELLED/);
 assert.equal(calls,0);
 const result=await requestService('translate',spec,{confirmed:true,text:'test'},portable,reply);
 assert.equal(result.text,'sample',protocol);assert.equal(calls,1);
}
console.log('PASS portable settings, WebDAV read-back and corruption check, four provider adapters on mock transports only');
const tempProject=path.join(scratch,'sample-project');fs.mkdirSync(tempProject);
let git;try{git=gitProgram()}catch{}
if(git){
 db.prepare('UPDATE threads SET cwd=? WHERE id=?').run(tempProject,named.id);
 const local=args=>execFileSync(git,args,{windowsHide:true,cwd:tempProject,encoding:'utf8',stdio:['ignore','pipe','pipe']});
 local(['init','-b','initial']);
 local(['-c','user.name=Fixture','-c','user.email=fixture@example.invalid','-c','commit.gpgSign=false','commit','--allow-empty','-m','Sample']);
 local(['branch','second']);
 assert.equal(perChat('g').gitLabel,'initial');assert.equal(perChat().gitLabel,undefined);
 const detail=await gitInfo(key);assert.equal(detail.branch,'initial');assert.equal(detail.worktrees[0],'initial');
 const linked=await call('pickProject',{},tempProject);assert.ok(linked.known);
 await call('projectPin',{reference:linked.reference,confirmed:true,pinned:true});
 const pinView=await call('threads',{monitor:true});
 assert.equal(pinView.counts[pinView.rows[0].folderKey].pinned,true);
 assert.equal((await gitInfo(key,{reveal:true})).path,undefined);
 assert.equal(path.resolve((await gitInfo(key,{reveal:true,mask:false})).path),path.resolve(tempProject));
 assert.ok(!detail.project.includes(tempProject));
 await assert.rejects(gitInfo(key,{branch:'second'},true),/BAD_BRANCH/);
 await assert.rejects(gitInfo(key,{confirmed:true,branch:'--help'},true),/BAD_BRANCH/);
 assert.equal((await gitInfo(key,{confirmed:true,branch:'second'},true)).branch,'second');
 assert.equal(perChat('g').gitLabel,'second');
 fs.writeFileSync(path.join(tempProject,'untracked.txt'),'sample');
 await assert.rejects(gitInfo(key,{confirmed:true,branch:'initial'},true),/DIRTY/);
 assert.equal(local(['branch','--show-current']).trim(),'second');
 console.log('PASS isolated Git worktree, branch switch, confirmation, dirty/untracked file checks');
}else console.log('SKIP optional Git tests (no Git on PATH)');
db.prepare('insert into threads select ?,title,name,cwd,rollout_path,source,model,tokens_used,archived,?,creator_user_id,created_at_ms,updated_at_ms from threads limit 1').run('other','isolated');
assert.throws(()=>threads(key),/MULTI_SCOPE/);
await assert.rejects(call('turn',{ref:current}),/MULTI_SCOPE/);
await assert.rejects(deviceAction(laptop,'devicePublish'),/MULTI_SCOPE/);
db.close();
console.log('PASS mixed scopes fail closed');

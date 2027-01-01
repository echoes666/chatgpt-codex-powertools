import fs from 'node:fs';
import {join,resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {createHash} from 'node:crypto';
import {inflateRawSync} from 'node:zlib';
import {DatabaseSync} from 'node:sqlite';
import {spawnSync} from 'node:child_process';
import assert from 'node:assert/strict';
const dir=fs.mkdtempSync(join(process.cwd(),'events-'));
process.env.CODEX_HOME=dir;
delete process.env.CODEX_THREAD_ID;
const moduleFor=n=>import(pathToFileURL(join(process.argv[2],n+'.mjs')));
const {fastSet,adopt,freeze}=await moduleFor('fast-index');
const {packageData,diffRows}=await moduleFor('community-data');
const {loadSet,period}=await moduleFor('board');
const {snapshot}=await moduleFor('meter');
const db=new DatabaseSync(join(dir,'state_5.sqlite'));
db.exec('create table threads(id text,title text,name text,cwd text,rollout_path text,source text,model text,tokens_used integer,archived integer,creator_account_id text,creator_user_id text,created_at_ms integer,updated_at_ms integer)');
db.exec('create table thread_spawn_edges(parent_thread_id text,child_thread_id text)');
const root=join(dir,'sessions');fs.mkdirSync(root);
const now=Date.now(),start=now-500000;
const model='gpt-6.2-sol';
const usage=(id,number,time,outputTokens=50)=>JSON.stringify({timestamp:new Date(time).toISOString(),type:'token_usage_record',payload:{turn_id:'first',thread_id:id,response_id:id+'-'+number,model,usage:{input_tokens:900,output_tokens:outputTokens,total_tokens:900+outputTokens,cached_input_tokens:720,reasoning_output_tokens:10}}});
const record=(time,type,payload)=>JSON.stringify({timestamp:new Date(time).toISOString(),type,payload});
function thread(n,id,parent=false){
 const file=join(root,'rollout-2000-01-01T00-00-00-00'+n+'.jsonl');
 db.prepare('insert into threads values(?,?,?,?,?,?,?,?,?,?,?,?,?)').run(id,'Sample '+n,null,'REDACTED_FOLDER',file,parent?'appServer':'subagent',model,950,0,'test-scope','test-user',start,now);
 const contents=[record(start,'event_msg',{type:'task_started',turn_id:'first'}),
  record(start+5,'response_item',{type:'message',role:'user',content:'PRIVATE_MESSAGE'.repeat(100000)}),
  record(start+20,'event_msg',{type:'stream_error',message:'PRIVATE_ERROR'}),
  usage(id,1,start+2500),record(start+3000,'event_msg',{type:'task_complete',time_to_first_token_ms:450})];
 fs.writeFileSync(file,contents.join('\n')+'\n');return file;
}
const file=thread(1,'main-fixture',true);thread(2,'agent-fixture');
db.exec("insert into thread_spawn_edges values('main-fixture','agent-fixture')");
const key=createHash('sha256').update('Sample 1').digest('hex');
const cold=await fastSet({range:5},now);
assert.equal(cold.items.length,4);
assert.deepEqual(packageData({preset:'all'},undefined,cold).rows,packageData({preset:'all'},undefined,loadSet({range:5},now)).rows);
assert.equal(cold.missing,0);
const cache=freeze();
const plain=inflateRawSync(Buffer.from(cache,'base64')).toString();
assert.doesNotMatch(plain,/PRIVATE_|REDACTED_FOLDER|main-fixture|agent-fixture|Sample|rollout|test-scope/);
assert.equal(adopt('invalid format'),false);assert.equal(adopt(cache),true);
const preflight=await fastSet({range:5,warmOnly:true},now);
assert.equal(preflight.itemCount,cold.items.length,'warm count includes retries and errors');
assert.deepEqual(preflight.items,[]);assert.equal(preflight.origins.size,0,'no project metadata for numeric warmup');
assert.doesNotMatch(JSON.stringify(preflight),/PRIVATE_|REDACTED_FOLDER|main-fixture|agent-fixture|Sample|rollout|test-scope/);
const warm=await fastSet({range:5},now);assert.equal(warm.hits,2);assert.equal(warm.scanned,0);
const detail=snapshot('view:'+key,false,true).session;
assert.equal(detail.agents.length,1);assert.equal(detail.telemetry.cacheHitPercent,80);
assert.equal(detail.telemetry.totalTokens,950);assert.equal(detail.requests[0].retries,1);
assert.equal(detail.telemetry.avgTtftMs,450);assert.doesNotMatch(JSON.stringify(detail),/PRIVATE_|main-fixture|agent-fixture|Sample|rollout|test-scope/);
const tail=usage('main-fixture',2,now-60000);
fs.appendFileSync(file,tail.slice(0,44));
const partial=await fastSet({range:5},now);
assert.equal(partial.hits,1);assert.equal(partial.items.length,4);
fs.appendFileSync(file,tail.slice(44)+'\n');
const updated=await fastSet({range:5},now);
assert.equal(updated.items.length,5);assert.equal(updated.hits,1);
fs.appendFileSync(file,usage('main-fixture',3,now-500)+'\n');
assert.equal((await fastSet({range:5},now)).items.length,6);
assert.equal((await fastSet({range:5},now)).hits,1);
const continued=await fastSet({range:5},now);
assert.ok(continued.continued>=1);
assert.equal(continued.liveHits,1);assert.equal(continued.scanned,0);
assert.doesNotMatch(inflateRawSync(Buffer.from(freeze(),'base64')).toString(),/main-fixture|PRIVATE_MESSAGE|REDACTED_FOLDER/);
// A live row may be reused in this process, but its measured timing can
// arrive separately. Never serialize the provisional timing fields.
{
 const event=now-500,request=event-2000;
 const frozen=()=>JSON.parse(inflateRawSync(Buffer.from(freeze(),'base64'))).files.flatMap(([,entries])=>entries);
 assert.ok(!frozen().some(r=>r[0]===event));
 const log=new DatabaseSync(join(dir,'logs_2.sqlite'));
 try{
  log.exec('CREATE TABLE logs(thread_id TEXT,ts INTEGER,ts_nanos INTEGER,target TEXT,feedback_log_body TEXT)');
  log.prepare('INSERT INTO logs VALUES(?,?,?,?,?)').run('main-fixture',Math.floor(request/1000),request%1000*1000000,'feedback_tags','responses_websocket.stream_request');
  const warmed=await fastSet({range:5,warmOnly:true},now+1);
  assert.equal(warmed.itemCount,continued.items.length);assert.equal(warmed.items.length,0);
  const live=await fastSet({range:5},event+29999);
  assert.equal(live.liveHits,1);assert.equal(live.scanned,0);
  const timed=live.items.find(r=>r.at===event);
  assert.equal(timed.ms,2000);assert.equal(timed.rate,25);assert.equal(timed.estimate,false);
  assert.ok(!frozen().some(r=>r[0]===event));
  const stable=await fastSet({range:5},event+30000);
  assert.equal(stable.promoted,1);assert.equal(stable.scanned,0);
  assert.deepEqual(stable.items,live.items,'sealing a complete live row cannot change the totals');
  assert.ok(frozen().some(r=>r[0]===event&&r[10]===2000&&r[11]===25&&r[12]===false));
 }finally{log.close()}
 console.log('PASS provisional numeric rows, late request timing, exact 30-second freeze boundary.');
}
// A weekly reset can fall mid-day. Filter by the completion timestamp, never by midnight.
const week=7*86400000,reset=Math.floor((now-45000)/1000)*1000+week;
const from=reset-week;
const limit=(at,end,mins=10080,id='codex',bucket='primary')=>record(at,'event_msg',{type:'token_count',info:null,
 rate_limits:{limit_id:id,[bucket]:{window_minutes:mins,resets_at:end/1000,used_percent:12},plan_type:'PRIVATE_PLAN'}});
await assert.rejects(()=>fastSet({range:9},now),/NO_WEEK/);
fs.appendFileSync(file,[limit(now-6000,reset,300),limit(now-5000,reset,10080,'other')].join('\n')+'\n');
await assert.rejects(()=>fastSet({range:9},now),/NO_WEEK/);
const rowAtEdge=usage('main-fixture',4,from);
fs.appendFileSync(file,[limit(now-3500,reset),rowAtEdge,usage('main-fixture',5,from-1)].join('\n')+'\n');
const cycle=await fastSet({range:9},now);
assert.equal(cycle.from,from);assert.equal(cycle.resetAt,reset);
assert.equal(cycle.items.filter(r=>r.kind==='usage').length,2);
assert.ok(cycle.items.some(r=>r.at===from)&&cycle.items.every(r=>r.at>=from&&r.at<=now));
const weekView=packageData({preset:'weeklyQuota'},undefined,cycle);
assert.equal(weekView.cycle.start,from);assert.equal(weekView.cycle.resetAt,reset);
assert.equal(weekView.rows.length,2);
assert.doesNotMatch(JSON.stringify(weekView),/used_percent|PRIVATE_PLAN|rate_limits|remainingFraction|remaining_percent/);
assert.equal(loadSet({range:9},now).from,from);
// Exercise the real persistent worker, with a synthetic profile and no devices.
// A switch may acknowledge the other slot, but cannot publish that slot's rows.
{
 const query={preset:'weeklyQuota',days:7,mask:true,incremental:true,devices:false,baseVersion:0,eventPage:false};
 const commands=[
  query,{...query,eventPage:true,baseVersion:1},{...query,baseVersion:1},{...query,eventPage:true,baseVersion:2},
  {...query,mask:false,baseVersion:3},{...query,baseVersion:3},
  '{',{...query,baseVersion:6},{...query,baseVersion:98765},{...query,refresh:true}
 ];
 const input=commands.map(q=>typeof q==='string'?q:JSON.stringify(q)).concat('quit','').join('\n');
 const task=spawnSync(process.execPath,['--no-warnings',resolve(process.argv[2],'community-data.mjs')],{
  cwd:dir,windowsHide:true,shell:false,timeout:20000,encoding:'utf8',input,
  env:{SystemRoot:process.env.SystemRoot,CODEX_HOME:dir,PT_LOCAL_DATA:dir,HOME:dir,USERPROFILE:dir,TMP:dir,TEMP:dir}
 });
 assert.equal(task.status,0,'isolated dashboard worker did not shut down');
 const packets=task.stdout.trim().split(/\r?\n/).filter(line=>!line.startsWith('@')).map(s=>JSON.parse(s));
 assert.equal(packets.length,commands.length);
 const [overview,events,back,again,open,masked,error,retry,missing,forced]=packets;
 assert.equal(overview.rows.length,weekView.rows.length);assert.equal(overview.rangeId,9);
 assert.ok(events.rows.length>overview.rows.length&&events.eventPage);
 assert.equal(events.retainedVersion,overview.version);
 for(const [value,prior,retained] of [[back,overview,events],[again,events,back]]){
  assert.equal(value.retainedVersion,retained.version);
  assert.equal(value.baseVersion,prior.version);assert.equal(value.reused,prior.rows.length);
  assert.deepEqual(value.rows,[]);assert.deepEqual(value.errors,prior.errors);
  assert.equal(value.from,prior.from);assert.equal(value.rangeId,prior.rangeId);
 }
 assert.equal(error.type,'error');
 for(const value of [open,masked,retry,missing,forced]){
  assert.equal(value.type,'data');assert.equal(value.rows.length,overview.rows.length);
  assert.ok(!value.reused&&!value.segment,'rejected version must get a full result');
 }
 for(const value of [masked,retry,missing,forced])assert.deepEqual(value.rows,overview.rows);
 assert.doesNotMatch(JSON.stringify([overview,events,back,again,masked,error,retry]),/PRIVATE_|REDACTED_FOLDER|main-fixture|agent-fixture|Sample|rollout|test-scope/);
 console.log('PASS isolated worker, two exact revisions, page round trip, mask invalidation and malformed input recovery.');
}
await assert.rejects(()=>fastSet({range:9},reset),/NO_WEEK/);
fs.appendFileSync(file,limit(reset+10,reset+week,10080,'codex','secondary')+'\n');
db.prepare('update threads set updated_at_ms=? where id=?').run(reset+50,'main-fixture');
const renew=await fastSet({range:9},reset+60);
assert.equal(renew.from,reset);assert.equal(renew.items.length,0);
console.log('Weekly period, exact boundary, renewal, missing limits and redaction passed.');
const sample=[[3,2],[2,4],[1,8]],older={version:1,rows:sample};
assert.deepEqual(diffRows(sample,older,1,2),{version:2,baseVersion:1,reused:3,rows:[]});
const changed=[[4,6],[3,2],[2,9],[1,8]],patch=diffRows(changed,older,1,3);
assert.equal(patch.reused,1);assert.deepEqual(patch.rows.concat(sample.slice(-patch.reused)),changed);
assert.deepEqual(diffRows(changed,older,12,4),{version:4,rows:changed});
assert.deepEqual(diffRows([],older,1,5),{version:5,rows:[]});
console.log('Unchanged and partial reports, lost revision and empty result passed.');
// A time-range change usually shifts every display index but keeps the same requests.
const demoRows=(a,b)=>Array.from({length:a-b},(_,i)=>[a-i,'fixture','example',90,10,5,1,1000,'masked',a-b-i,0,false,'app',null,false,'']);
const fullRange=demoRows(500,0);
for(const currentRange of [demoRows(504,120),demoRows(490,-40),demoRows(501,-120)]){
 const delta=diffRows(currentRange,{version:6,rows:fullRange},6,7);
 assert.ok(delta.segment?.length>=350,'overlap not reused');
 const {start,offset,length}=delta.segment;
 const applied=[...delta.rows.slice(0,offset),...fullRange.slice(start,start+length),...delta.rows.slice(offset)]
  .map((r,i,all)=>r.map((v,j)=>j===9?all.length-i:v));
 assert.deepEqual(applied,currentRange);
}
const remasked=fullRange.map(r=>r.map((v,j)=>j===2?'masked-again':v));
assert.deepEqual(diffRows(remasked,{version:6,rows:fullRange},6,7).rows,remasked);
console.log('Overlapping time spans and changed masks verified.');
// Use local calendar construction rather than assuming UTC or fixed day lengths.
const dayOpt={range:10,start:'2024-02-29',end:'2024-02-29'};
const lo=+new Date(2024,1,29),hi=+new Date(2024,2,1);
assert.deepEqual(period(10,now,dayOpt),{from:lo,to:hi-1});
for(const [month,day] of [[2,10],[10,3]]){
 const date='2024-'+String(month+1).padStart(2,'0')+'-'+String(day).padStart(2,'0');
 assert.deepEqual(period(10,now,{start:date,end:date}),{from:+new Date(2024,month,day),to:+new Date(2024,month,day+1)-1});
}
for(const invalid of [{},{start:dayOpt.start},{end:dayOpt.end},{...dayOpt,start:0},{...dayOpt,end:null},
 {...dayOpt,start:'2024-2-29'},{...dayOpt,start:'2023-02-29'},{...dayOpt,end:'2024-02-30'},
 {...dayOpt,start:'2024-03-01'},{...dayOpt,end:'2024-02-29T00:00:00'},{...dayOpt,start:'0000-01-01'}]){
 assert.throws(()=>loadSet({...invalid,range:10},now),/INVALID_DATE/);
}
const synthetic=join(root,'rollout-2000-01-01T00-00-00-009.jsonl');
db.prepare('insert into threads values(?,?,?,?,?,?,?,?,?,?,?,?,?)').run('local-day','Synthetic day',null,'UNIT',synthetic,'vscode',model,3800,0,'test-scope','test-user',lo-1,hi);
fs.writeFileSync(synthetic,[lo-1,lo,hi-1,hi].map((t,i)=>usage('local-day',i,t)).join('\n')+'\n');
const oneDay=loadSet(dayOpt,now);
assert.deepEqual(oneDay.items.map(r=>r.at),[hi-1,lo]);
const twoDays=loadSet({...dayOpt,end:'2024-03-01'},now+1);
assert.deepEqual(twoDays.items.map(r=>r.at),[hi,hi-1,lo]);
assert.deepEqual(loadSet(dayOpt,now+2).items.map(r=>r.at),[hi-1,lo]);
db.prepare('delete from threads where id=?').run('local-day');
console.log('Custom local dates, invalid calendar inputs and different end boundaries passed.');
// A previously accepted file cannot authorize a different location or owner.
{
 // At least eight files exercise the directory revalidation fast path.
 for(let i=10;i<17;i++){
  const id='extra-'+i,local=join(root,'rollout-2000-01-01T00-00-00-00'+i+'.jsonl');
  db.prepare('insert into threads values(?,?,?,?,?,?,?,?,?,?,?,?,?)').run(id,'Synthetic',null,'UNIT',local,'vscode',model,950,0,'test-scope','test-user',start,now);
  fs.writeFileSync(local,usage(id,1,now-100000-i)+'\n');
 }
 await fastSet({range:5},now);
 assert.ok((await fastSet({range:5},now)).hits>=7);
 const outside=join(dir,'rollout-2000-01-01T00-00-00-008.jsonl');
 fs.writeFileSync(outside,usage('main-fixture',999,now-1000,7777)+'\n');
 const substitute=db.prepare("update threads set rollout_path=? where id='main-fixture'");
 substitute.run(outside);
 try{
  const denied=await fastSet({range:5},now);
  assert.equal(denied.missing,1);
  assert.ok(denied.items.every(r=>r.output!==7777));
  assert.ok([...denied.origins.values()].every(o=>o.thread!=='main-fixture'));
 }finally{substitute.run(file)}
 assert.equal((await fastSet({range:5},now)).missing,0);
 const change=db.prepare("update threads set creator_user_id=? where id='agent-fixture'");
 fs.appendFileSync(file,usage('main-fixture',999,now-1000,78)+'\n');
 let altered=false;
 try{
  await assert.rejects(()=>fastSet({range:5},now,()=>{
   if(!altered){altered=true;change.run('another-owner')}
  }),/MULTI_SCOPE/);
  assert.ok(altered);assert.equal(freeze(),'','a scope change while scanning cannot publish a cache');
 }finally{change.run('test-user')}
 const restored=await fastSet({range:5},now);
 assert.equal(restored.items.filter(r=>r.output===78).length,1);
 console.log('PASS canonical path rejection, mid-read identity change and recovery.');
}
db.exec("update threads set creator_user_id='different' where id='agent-fixture'");
await assert.rejects(()=>fastSet({range:5},now),/MULTI_SCOPE/);
await assert.rejects(()=>fastSet({range:9},now),/MULTI_SCOPE/);
assert.equal(freeze(),'','unresolved identity must drop the old in-memory index');
db.exec("update threads set creator_user_id='replacement'");
assert.equal(adopt(cache),false,'same files, different creator');
assert.equal((await fastSet({range:5},now)).hits,0,'do not reuse old profile data');
db.close();
console.log('Index accuracy, live writes, partial lines, child stats, identity isolation and redaction passed.');

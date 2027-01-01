import fs from 'node:fs';
import {join,resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {DatabaseSync} from 'node:sqlite';
import {createHash} from 'node:crypto';
import {spawnSync} from 'node:child_process';
import assert from 'node:assert/strict';
const file=resolve(process.argv[2]);
delete process.env.CODEX_THREAD_ID;
const dir=fs.mkdtempSync(join(process.cwd(),'view-case-'));
process.env.CODEX_HOME=dir;
const {snapshot,accountWindows}=await import(pathToFileURL(file));
const {indicators}=await import(new URL('./indicators.mjs',pathToFileURL(file)));
const root=join(dir,'sessions');fs.mkdirSync(root);
const db=new DatabaseSync(join(dir,'state_5.sqlite'),{readOnly:false});
db.exec('create table threads(id text, name text,title text,source text,archived integer,rollout_path text,creator_account_id text,creator_user_id text,updated_at_ms integer,created_at_ms integer,model text)');
const now=Date.now()-45000;
const labels=['','测试  一','Zoom • Query','No title','测试   一','Private fixture'];
function add(n,total,source='vscode',owner='one'){
 const path=join(root,'rollout-2000-01-01T00-00-00-'+n+'.jsonl');
 const id='e'+n;
 db.prepare('insert into threads values(?,?,?,?,?,?,?,?,?,?,?)').run(id,labels[n],labels[n],source,0,path,owner,owner,now+n,now+n,'model');
 const ev={timestamp:new Date(now+n).toISOString(),ordinal:3,type:'token_usage_record',payload:{thread_id:id,turn_id:'turn',response_id:'resp'+n,usage:{input_tokens:total-10,cached_input_tokens:50,output_tokens:10,total_tokens:total}}};
 fs.writeFileSync(path,JSON.stringify(ev)+'\n');
}
const mode=text=>'view:'+createHash('sha256').update(text.trim().replace(/\s+/gu,' ')).digest('hex');
const get=(text,flags='')=>snapshot(mode(text),false,false,flags);
add(1,1234);add(2,4321);add(3,9999,'exec');
assert.equal(get('测试 一').total,1234);
assert.equal(get('Zoom • Query').total,4321);
assert.equal(get('测试 一').total,1234);
assert.throws(()=>get('No title'),/NO_THREAD/);
assert.throws(()=>get('Unknown'),/NO_THREAD/);
assert.ok(!JSON.stringify(get('测试 一')).includes('测试'));
add(4,850);
assert.throws(()=>get('测试 一'),/NO_THREAD/);
const clock=Math.floor(Date.now()/1000)*1000,weekly=clock+3600000,short=clock+1200000;
const logfile=n=>join(root,'rollout-2000-01-01T00-00-00-'+n+'.jsonl');
const bucket=(mins,reset,used)=>({window_minutes:mins,resets_at:reset/1000,used_percent:used});
const rate=(at,primary,secondary,id='codex',thread,plan='PRIVATE_PLAN')=>JSON.stringify({type:'event_msg',timestamp:new Date(at).toISOString(),
 payload:{type:'token_count',thread_id:thread,info:null,rate_limits:{limit_id:id,primary,secondary,plan_type:plan,credits:{label:'PRIVATE_CREDITS'}}}});
const append=(n,...events)=>fs.appendFileSync(logfile(n),events.join('\n')+'\n');
const inline=(...commands)=>{
 const result=spawnSync(process.execPath,['--no-warnings',file,'--inline'],{cwd:dir,windowsHide:true,shell:false,
  env:{SystemRoot:process.env.SystemRoot,CODEX_HOME:dir},input:commands.join('\n')+'\nquit\n',encoding:'utf8',timeout:12000});
 assert.equal(result.status,0,'the isolated reader must start and exit without a circular import');
 return result.stdout.trim().split('\n').map(x=>JSON.parse(x));
};
const blank={ok:false,error:'NO_THREAD',weekRemaining:null,weekResetMs:null,shortRemaining:null,shortResetMs:null};
const current={...blank,weekRemaining:84.75,weekResetMs:weekly,shortRemaining:63,shortResetMs:short};
assert.deepEqual(inline('quota'),[blank]);
append(1,rate(clock-6000,bucket(10080,weekly,62)),rate(clock-4000,null,bucket(300,short,37)));
append(2,rate(clock-5000,bucket(300,short,20)),rate(clock-3000,bucket(10080,weekly,15.25)));
append(3,rate(clock-500,bucket(10080,weekly,1),null,'other'),rate(clock-500,bucket(10080,weekly,1),null,'codex','e1'),
 rate(clock-250,bucket(10080,clock,1),bucket(300,short,'1')),rate(short+1000,bucket(10080,weekly,2)),
 rate(clock-500,bucket(300,clock+6*3600000,2)),rate(clock-10,bucket(60,short,1),bucket(300,short,-1)));
fs.appendFileSync(logfile(4),rate(clock-10,bucket(10080,weekly,100)));
add(5,789,'appServer',null);append(5,rate(clock-1,bucket(10080,weekly,1)));
const unknown=mode('missing'),duplicate=mode('测试 一');
assert.deepEqual(inline('quota',duplicate+':h',unknown+':hb',unknown,'quota:other'),
 [current,current,current,{ok:false,error:'NO_THREAD'},{ok:false,error:'COMMAND'}]);
assert.deepEqual(get('测试 一','h'),current);
try{
 process.env.CODEX_THREAD_ID='missing-fixture';assert.deepEqual(snapshot('quota'),blank);
 process.env.CODEX_THREAD_ID='e5';assert.deepEqual(snapshot('quota'),blank);
 process.env.CODEX_THREAD_ID='e2';assert.deepEqual(snapshot('quota'),current);
}finally{delete process.env.CODEX_THREAD_ID}
const known=get('Zoom • Query','h');
assert.equal(known.total,4321);assert.equal(known.weekRemaining,84.75);assert.equal(known.shortRemaining,63);
assert.equal(known.session.quota,undefined);assert.equal(get('Zoom • Query').weekRemaining,undefined);
assert.equal(get('Zoom • Query','q').session.quota.short.reset,short);
append(2,rate(clock-500,bucket(300,short,101),bucket(10080,weekly,0)));
assert.deepEqual(get('missing','h'),{...current,weekRemaining:100,shortRemaining:0});
append(1,rate(clock-500,bucket(10080,weekly,43)));
assert.deepEqual(get('missing','h'),{...current,weekRemaining:null,weekResetMs:null,shortRemaining:0});
const realNow=Date.now;
try{
 Date.now=()=>short-1;
 assert.equal(get('missing','h').shortRemaining,0);
 Date.now=()=>short;
 assert.deepEqual(get('missing','h'),blank);
}finally{Date.now=realNow}
// An unrelated message, incomplete append or inherited foreign record must
// never be used to fill a display slot. A valid event before the tail is ignored.
append(3,rate(clock-180,bucket(10080,weekly,78)),'x'.repeat(530000),
 JSON.stringify({timestamp:new Date(clock).toISOString(),type:'event_msg',payload:{type:'message',rate_limits:{limit_id:'codex',primary:bucket(10080,weekly,28)}}}),
 JSON.stringify({timestamp:new Date(clock-130).toISOString(),type:'token_usage_record',payload:{thread_id:'foreign'}}),
 rate(clock-110,bucket(10080,weekly,21)));
assert.equal(snapshot('quota').weekRemaining,null);
append(3,JSON.stringify({timestamp:new Date(clock-100).toISOString(),type:'event_msg',payload:{type:'task_started'}}),rate(clock-50,bucket(10080,weekly,13)));
assert.equal(snapshot('quota').weekRemaining,87);
// More recent explicit plan evidence supersedes other threads, even when
// the weekly-only record contains a misleading short period and no live week.
const event=(at,plan,weekUsed,shortUsed=9)=>rate(at,bucket(300,short,shortUsed),
 weekUsed==null?null:bucket(10080,weekly,weekUsed),'codex',undefined,plan);
append(2,event(clock-42,'pro',45));
append(1,event(clock-39,'pro_max',null));
assert.deepEqual(inline('quota',unknown+':h'),[blank,blank]);
for(const [i,name] of ['pro_max','Pro-Max','promax','Pro Max'].entries()){
 const at=clock-35+i;
 append(2,event(at,name,100));
 const native=accountWindows(clock);
 assert.equal(native.at,at);assert.equal(native.week.at,at);
 assert.deepEqual(Object.keys(native),['week']);
 assert.deepEqual(snapshot('quota'),{...blank,weekRemaining:0,weekResetMs:weekly});
 const info=get('Zoom • Query','q').session.quota;
 assert.equal(info.short,undefined);assert.equal(info.week.remaining,0);
 assert.doesNotMatch(JSON.stringify(info),/plan|credit|Pro Max|"at"/i);
 const local=indicators({file:logfile(2),id:'e2'},clock);
 assert.equal(local.rate.primary,null);assert.equal(local.rate.secondary.remaining,0);
}
append(1,event(clock-24,undefined,null));
assert.equal(snapshot('quota').shortRemaining,null,'unknown plan must not bypass weekly restriction');
append(2,event(clock-20,'pro',12,100));
assert.deepEqual(snapshot('quota'),{...blank,weekRemaining:88,weekResetMs:weekly,shortRemaining:0,shortResetMs:short});
append(1,event(clock-19,'pro_max',14));
append(2,event(clock-19,'pro',14));
assert.deepEqual(snapshot('quota'),{...blank,weekRemaining:86,weekResetMs:weekly});
append(2,rate(clock-17,bucket(10080,weekly,10),bucket(300,short,14),'codex','e2','pro-max'));
const reversed=indicators({file:logfile(2),id:'e2'},clock);
assert.equal(reversed.rate.primary.remaining,90);assert.equal(reversed.rate.secondary,null);
assert.deepEqual(inline('quota'),[{...blank,weekRemaining:90,weekResetMs:weekly}]);
db.prepare("update threads set archived=1 where id='e4'").run();
assert.equal(get('测试 一').total,1234);
db.prepare("update threads set creator_user_id='two',creator_account_id='two' where id='e4'").run();
assert.throws(()=>get('测试 一'),/MULTI_SCOPE/);
assert.deepEqual(inline('quota',unknown+':h'),[{ok:false,error:'MULTI_SCOPE'},{ok:false,error:'MULTI_SCOPE'}]);
assert.throws(()=>get('missing','h'),/MULTI_SCOPE/);
console.log('Quota-only protocol, independent resets, cross-thread privacy, malformed samples, conflicts and scope guards passed.');
db.close();console.log('View tests passed: exact foreground, latest background ignored, switch and return, exclude jobs, unknown title, no title disclosure, duplicate titles, archived duplicates, separate profiles.');

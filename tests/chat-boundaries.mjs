// Synthetic offline tests. Launch from a scratch directory and pass the plugin path.
import fs from 'node:fs';
import path from 'node:path';
import {pathToFileURL} from 'node:url';
import {DatabaseSync} from 'node:sqlite';
import {zstdCompressSync} from 'node:zlib';
import {createHash} from 'node:crypto';
import assert from 'node:assert/strict';

const pkg=path.resolve(process.argv[2]);
const dir=fs.mkdtempSync(path.join(process.cwd(),'chat-check-'));
process.env.CODEX_HOME=dir;
delete process.env.CODEX_THREAD_ID;
globalThis.fetch=()=>assert.fail('No network in this test');
const db=new DatabaseSync(path.join(dir,'state_5.sqlite'));
db.exec('create table threads(id text, name text,title text,model text,source text,cwd text,rollout_path text,archived integer,created_at_ms integer,updated_at_ms integer,creator_account_id text,creator_user_id text)');
const root=path.join(dir,'sessions');
fs.mkdirSync(root);
const file=path.join(root,'rollout-2000-01-01T00-00-00-0001.jsonl');
const now=Date.now();
const insert=db.prepare('insert into threads values (?,?,?,?,?,?,?,?,?,?,?,?)');
insert.run('fixture','Example','Example','sample','appServer',dir,file,0,now-1800000,now,'first','profile');
const {threads,readConversation,markdown,search,branchPoint,choose,privateMetrics}=await import(pathToFileURL(path.join(pkg,'conversations.mjs')));
let seq=0;
const toLine=(type,payload)=>JSON.stringify({timestamp:new Date(now-1500000+seq++).toISOString(),type,payload})+'\n';
const ev=(type,values={})=>toLine('event_msg',{type,...values});
const response=(type,values={})=>toLine('response_item',{type,...values});
const begin=id=>ev('task_started',{turn_id:id});
const finish=(id,other={})=>ev('task_complete',{turn_id:id,...other});
const question=message=>ev('user_message',{message});
const raw=text=>response('message',{role:'user',content:[{type:'input_text',text}]});
const write=(...lines)=>fs.writeFileSync(file,lines.join(''));
write(begin('one'),raw('First'),raw('Second'),question('Second'),ev('item_completed',{item:{type:'UserMessage',content:[{type:'Text',text:'Second'}]}}),
 ev('item_completed',{item:{type:'userMessage',content:[{type:'text',text:'Follow up'}]}}),
 ev('item_completed',{item:{type:'agentMessage',phase:'commentary',text:'Progress'}}),
 ev('agent_message',{phase:'commentary',message:'Progress'}),
 response('message',{role:'assistant',phase:'final_answer',content:[{type:'output_text',text:'Done'}]}),
 ev('item_completed',{item:{type:'AgentMessage',phase:'final_answer',content:[{type:'Text',text:'Done'}]}}),finish('one',{last_agent_message:'Done'}));
const ref=threads('').rows[0].ref;
const turn=(options={})=>readConversation('',{ref,...options});
const md=(options={})=>markdown('',{ref,...options});
const find=(query,options={})=>search('',{ref,query,...options});
assert.equal(turn().selected.user,'First\n\nSecond\n\nFollow up');
assert.deepEqual(turn().selected.agent.map(x=>[x.phase,x.text]),[['progress','Progress'],['answer','Done']]);
assert.doesNotMatch(md(),/Progress/);assert.match(md({progress:true}),/Progress/);
write(begin('one'),question('again'),question('again'),ev('agent_message',{phase:'commentary',message:'identical'}),ev('agent_message',{phase:'final_answer',message:'identical'}),finish('one'));
assert.equal(turn().selected.user,'again\n\nagain');assert.equal(turn().selected.agent.length,1);assert.match(md(),/identical/);
write(begin('progress'),question('Keep public messages'),
 ev('agent_message',{message:'Mirrored progress'}),
 ev('item_completed',{item:{type:'AgentMessage',phase:'commentary',content:[{type:'Text',text:'Mirrored progress'}]}}),
 ev('agent_message',{phase:'commentary',message:'A new step'}),
 ev('agent_message',{phase:'commentary',message:'Mirrored progress'}),finish('progress',{last_agent_message:'Summary'}));
assert.equal(turn().selected.agent.filter(v=>v.text==='Mirrored progress').length,2);
assert.doesNotMatch(md(),/Mirrored progress/);assert.match(md(),/Summary/);
write(begin('shapes'),raw('function_call_output'),ev('agent_message',{phase:'final_answer',message:'Ready'}),finish('shapes'));
assert.equal(turn().selected.user,'function_call_output');
write(begin('rename'),question('No hidden text'),ev('item_completed',{item:{type:'AgentMessage',phase:'final_answer',role:'developer',text:'ROLE_PRIVATE'}}),finish('rename'));
assert.doesNotMatch(md(),/ROLE_PRIVATE/);
console.log('PASS raw-only follow-ups, mirrored records, repeated questions and final answer priority');

const hidden='NOT_FOR_EXPORT';
write(begin('two'),response('message',{role:'user',content:[{type:'input_text',text:'Visible'},{type:'input_text',text:'<environment_context>'+hidden+'</environment_context>'}]}),
 response('reasoning',{text:hidden}),response('function_call_output',{output:hidden}),
 response('message',{role:'developer',content:[{type:'input_text',text:hidden}]}),
 ev('item_completed',{item:{type:'AgentMessage',phase:'analysis',content:[{type:'Text',text:hidden}]}}),
 ev('agent_message',{phase:'analysis',message:hidden}),finish('two',{last_agent_message:hidden}));
assert.equal(turn().selected.user,'Visible');assert.equal(find(hidden).rows.length,0);
assert.ok(!JSON.stringify(turn()).includes(hidden));assert.ok(!md({progress:true}).includes(hidden));
write(begin('three'),question('{"password":"'+hidden+' with spaces"}\naccess_token='+hidden+'\napi-key: "'+hidden+'"'),
 response('function_call',{name:'exec_command',call_id:'pair',arguments:JSON.stringify({cmd:'echo example --password '+hidden})}),
 ev('item_completed',{item:{type:'CommandExecution',id:'pair',command:'echo example --password '+hidden,started_at_ms:100,completed_at_ms:200}}),
 response('function_call',{name:'update_plan',arguments:JSON.stringify({plan:[{step:'Build',status:'in_progress'}]})}),
 ev('item_completed',{item:{type:'FileChange',id:'change',changes:[{content:hidden}]}}),finish('three'));
const steps=turn({commands:true});
assert.equal(steps.selected.tools,3);assert.equal(turn().selected.tools,3);
assert.equal(steps.selected.steps[0].ms,100);assert.match(steps.selected.steps[0].text,/example/);
assert.equal(steps.progress.tasks[0].title,'Build');
assert.ok(!JSON.stringify(steps).includes(hidden));assert.ok(!md({progress:true}).includes(hidden));
assert.equal(find(hidden,{commands:true}).rows.length,0);assert.equal(find('example').rows.length,0);
assert.equal(find('example',{commands:true}).rows[0].role,'命令');
console.log('PASS hidden reasoning, completion fallback, redaction and visible tool counts');

write(begin('old-plan'),question('First round'),
 response('function_call',{name:'update_plan',arguments:JSON.stringify({explanation:hidden,plan:[
  {step:'Review inputs',status:'completed',arguments:hidden,output:hidden,command:hidden},
  {step:'Check <analysis>'+hidden+'</analysis>results',status:'in_progress'},
  {step:hidden,status:'pending',hidden:true},{title:hidden,channel:'analysis'},
  {title:hidden,role:'developer'},{step:'<thinking>'+hidden+'</thinking>'},{command:hidden}
 ]})}),
 response('function_call',{name:'exec_command',arguments:JSON.stringify({cmd:'echo '+hidden})}),
 response('function_call_output',{output:hidden}),finish('old-plan'),
 begin('no-plan'),question('Second round'),finish('no-plan'),
 begin('new-plan'),question('Third round'),
 ev('item_completed',{item:{type:'Plan',plan:[{title:'Next work',status:'pending',id:hidden},{step:hidden,visibility:'private'}]}}));
const oldPlan=turn({index:0,commands:true});
assert.deepEqual(oldPlan.selected.tasks,[{title:'Review inputs',status:'complete'},{title:'Check results',status:'running'}]);
assert.deepEqual(oldPlan.progress.tasks,[{title:'Next work',status:'pending'}]);
assert.equal(JSON.stringify(oldPlan.selected.tasks).includes(hidden),false);
assert.deepEqual(turn({index:1}).selected.tasks,[]);
assert.deepEqual(turn({index:2}).selected.tasks,oldPlan.progress.tasks);
assert.deepEqual(turn().selected.tasks,oldPlan.progress.tasks);
assert.doesNotMatch(md({tools:true,stats:true,progress:true}),/NOT_FOR_EXPORT/);
write(begin('bounded-plan'),question('Plan limits'),ev('item_completed',{item:{type:'Plan',
 plan:Array.from({length:42},(_,i)=>({step:String(i)+'x'.repeat(220),status:'inProgress',output:hidden}))}}));
const boundedPlan=turn().selected.tasks;
assert.equal(boundedPlan.length,40);assert.ok(boundedPlan.every(x=>x.title.length===180&&x.status==='running'));
console.log('PASS selected public plan stays local to its turn, latest progress and plan limits');

const observedTool=(type,id,details={})=>ev('item_completed',{item:{type,id,...details}});
write(begin('activity-old'),question('first activity'),
 observedTool('FileChange','old',{changes:[{content:hidden}],status:'completed'}),
 response('function_call',{name:'exec_command',call_id:'SECRET_JOB',arguments:JSON.stringify({cmd:'echo PRIVATE_CONTENT'})}),
 observedTool('CommandExecution','SECRET_JOB',{startedAtMs:100,completedAtMs:425,command:'echo PRIVATE_CONTENT',exitCode:3,aggregatedOutput:hidden}),
 observedTool('McpToolCall','PRIVATE_TOOL',{durationMs:0,status:'completed',server:hidden,tool:hidden,arguments:{private:hidden},result:{content:hidden}}),
 observedTool('ImageView','picture',{path:'PRIVATE_IMAGE_PATH',duration_ms:-15}),
 response('function_call',{name:'PRIVATE_FUNCTION',call_id:'unknown',arguments:'PRIVATE_ARGS'}),
 observedTool('CommandExecution','hidden-execution',{hidden:true,command:hidden,status:'completed'}),
 response('function_call_output',{call_id:'unknown',output:hidden}),finish('activity-old'),
 begin('activity-empty'),question('no activity'),finish('activity-empty'),
 begin('activity-new'),question('new activity'),
 ev('item_started',{item:{type:'DynamicToolCall',id:'new',arguments:{text:hidden}}}),
 observedTool('DynamicToolCall','new',{duration:{secs:1,nanos:345000000},success:false,contentItems:[{text:hidden}]}),
 observedTool('CollabAgentToolCall','child',{status:'interrupted',durationMs:77,prompt:hidden}),
 ev('item_started',{item:{type:'CommandExecution',id:'ask',command:'echo PRIVATE_JOB'}}),
 ev('exec_approval_request',{call_id:'ask',command:hidden}),
 ev('item_started',{item:{type:'WebSearch',id:'web',query:hidden}}),
 ev('item_completed',{item:{type:'McpToolCall',id:'hidden',channel:'analysis',arguments:hidden}}));
const activities=turn({index:0,commands:true});
assert.equal(activities.selected.toolCount,5);
assert.deepEqual(activities.selected.recentActivity,[
 {id:2,label:'命令',status:'error',durationMs:325},
 {id:3,label:'MCP 工具',status:'complete',durationMs:0},
 {id:4,label:'查看图像',status:'complete',durationMs:null},
 {id:5,label:'工具',status:'unknown',durationMs:null}
]);
assert.equal(activities.progress.toolCount,4);
assert.deepEqual(activities.progress.recentActivity,[
 {id:1,label:'工具',status:'error',durationMs:1345},
 {id:2,label:'子任务',status:'stopped',durationMs:77},
 {id:3,label:'命令',status:'waiting',durationMs:null},
 {id:4,label:'网页搜索',status:'running',durationMs:null}
]);
assert.deepEqual(turn({index:1}).selected.recentActivity,[]);
assert.equal(turn({index:1}).selected.toolCount,0);
assert.deepEqual(turn().selected.recentActivity,activities.progress.recentActivity);
assert.deepEqual(turn({index:0}).selected.recentActivity,activities.selected.recentActivity);
assert.doesNotMatch(JSON.stringify([activities.selected.recentActivity,activities.progress]),/NOT_FOR_EXPORT|SECRET_|PRIVATE_|echo|arguments|output|path|command/);
write(begin('activity-sparse'),question('check status provenance'),
 ev('item_started',{item:{type:'FileChange',id:'stale'}}),
 ev('error',{call_id:'unmatched',message:hidden}),
 observedTool('DynamicToolCall','timing',{status:'unfamiliar',started_at_ms:20,completed_at_ms:10}),
 observedTool('McpToolCall','mcp',{duration:{secs:-1,nanos:0},error:{message:hidden}}),
 response('function_call',{name:'mcp__PRIVATE_SERVER__PRIVATE_TOOL',call_id:'private-id',arguments:hidden}),finish('activity-sparse'));
const sparse=turn().progress;
assert.equal(sparse.phaseDetail,'MCP 工具');
assert.deepEqual(sparse.recentActivity.map(x=>x.status),['unknown','unknown','error','unknown']);
assert.ok(sparse.recentActivity.every(x=>x.durationMs===null));
assert.doesNotMatch(JSON.stringify(sparse),/NOT_FOR_EXPORT|PRIVATE_|private-id/);
console.log('PASS four latest public tool readings, selected vs live turns, exact status and duration provenance');

// The public summary is independent from command authorization. It must not
// contain paths, arguments, opaque tool keys, results or internal reasoning.
const usage=toLine('token_usage_record',{thread_id:'fixture',turn_id:'public',response_id:'sample',usage:{
 total_tokens:124,input_tokens:100,cached_input_tokens:49,output_tokens:24
}});
write(begin('public'),question('question for the export'),usage,usage,
 ev('agent_message',{phase:'commentary',message:'visible update'}),
 ev('agent_message',{phase:'final_answer',message:'visible answer'}),
 response('function_call',{name:'exec_command',call_id:'job',arguments:JSON.stringify({cmd:'echo COMMAND_CONTENT'})}),
 ev('item_completed',{item:{type:'CommandExecution',id:'job',command:'echo COMMAND_CONTENT',started_at_ms:100,completed_at_ms:500}}),
 response('function_call',{name:'NOT_FOR_EXPORT',call_id:'internal-key',arguments:'NEVER_PRINT_ARGUMENT'}),
 response('function_call_output',{call_id:'job',output:'NEVER_PRINT_OUTPUT'}),
 response('reasoning',{text:hidden}),finish('public'));
const plain=md(),summary=md({tools:true}),statistics=md({stats:true});
assert.match(plain,/visible answer/);assert.doesNotMatch(plain,/工具摘要|本轮统计|124|visible update/);
assert.equal(md({commands:true,progress:1,tools:'true',stats:1}),plain);
assert.match(summary,/工具摘要/);assert.match(summary,/命令/);assert.doesNotMatch(summary,/本轮统计|visible update/);
assert.match(statistics,/本轮统计/);assert.match(statistics,/124/);assert.match(statistics,/49/);assert.doesNotMatch(statistics,/工具摘要|visible update/);
const complete=md({progress:true,tools:true,stats:true,commands:true});
assert.match(complete,/visible update/);assert.match(complete,/工具摘要/);assert.match(complete,/本轮统计/);
assert.doesNotMatch(complete,/NOT_FOR_EXPORT|NEVER_PRINT|COMMAND_CONTENT|internal-key|rollout-/);
assert.equal(complete,md({progress:true,tools:true,stats:true}));
assert.equal(find('COMMAND_CONTENT',{commands:'true'}).rows.length,0);
assert.equal(find('COMMAND_CONTENT',{commands:true}).rows.length,1);
write(begin('hidden-only'),question('query'),ev('agent_message',{phase:'analysis',message:hidden}),
 ev('item_completed',{item:{type:'CommandExecution',channel:'analysis',command:hidden}}),finish('hidden-only',{last_agent_message:hidden}));
assert.doesNotMatch(md({tools:true,stats:true,progress:true,commands:true}),/NOT_FOR_EXPORT/);
assert.equal(find(hidden,{commands:true}).rows.length,0);
write(begin('private'),question('question'),response('message',{role:'analysis',content:[{type:'output_text',text:hidden}]}),
 finish('private',{last_agent_message:hidden}));
assert.doesNotMatch(md({tools:true,stats:true,progress:true}),/NOT_FOR_EXPORT/);
assert.match(md({stats:true}),/Token —/);
write(begin('thought'),question('question'),ev('agent_message',{phase:'final_answer',message:'<think>'+hidden+'</think>Public result'}),finish('thought'));
assert.match(md(),/Public result/);assert.doesNotMatch(md(),/NOT_FOR_EXPORT/);
assert.equal(find(hidden,{commands:true}).rows.length,0);
write(begin('many-steps'),question('match a tool step'),...Array.from({length:166},(_,n)=>
 ev('item_completed',{item:{type:'CommandExecution',id:'proc-'+n,command:'echo synthetic_step_'+n+' end'}})),finish('many-steps'));
const firstStep=find('synthetic_step_0 end',{commands:true}).rows[0];
assert.equal(firstStep.stepIndex,0);
const positioned=turn({index:firstStep.index,commands:true,stepIndex:firstStep.stepIndex}).selected;
assert.equal(positioned.steps.length,150);assert.equal(positioned.stepOffset,0);
assert.equal(positioned.toolCount,166);
assert.deepEqual(positioned.recentActivity.map(x=>x.id),[163,164,165,166]);
assert.equal(positioned.steps[firstStep.stepIndex-positioned.stepOffset].at,firstStep.stepAt);
assert.equal(positioned.steps[0].text,'echo synthetic_step_0 end');
assert.equal(turn({commands:true}).selected.stepOffset,16);
assert.equal(turn({stepIndex:0}).selected.steps.some(s=>s.text),false);
for(const stepIndex of [-1,166,1.5,'0'])assert.throws(()=>turn({commands:true,stepIndex}),/INVALID_INDEX/);
assert.doesNotMatch(md({tools:true,commands:true}),/synthetic_step/);
console.log('PASS explicit export sections, stable public summaries, command guards and targeted step slices');

const linesFor=i=>begin('turn-'+i)+question('needle '+i)+finish('turn-'+i);
write(...Array.from({length:83},(_,i)=>linesFor(i)));
let page=find('needle');
assert.equal(page.rows.length,80);assert.equal(page.next.turn,80);assert.equal(page.next.ref,ref);
assert.deepEqual(find('needle',{offset:0}),page);
assert.deepEqual(find('needle',{offset:null}),page);
assert.equal(page.scanned,1);assert.equal(page.miss,0);
assert.doesNotMatch(JSON.stringify(page.next),/needle|fixture|turn-/);
for(const changed of [{commands:true},{archived:true},{ref:null}]){
 assert.throws(()=>find('needle',{...changed,offset:page.next}),/INVALID_CURSOR/);
}
assert.throws(()=>find('different',{offset:page.next}),/INVALID_CURSOR/);
assert.throws(()=>find('NEEDLE',{offset:page.next}),/INVALID_CURSOR/);
for(const offset of [1,-1,'1',true,[],{}, {thread:0,turn:80,ref},
 {...page.next,thread:1},{...page.next,turn:20},{...page.next,turn:0},{...page.next,turn:-1}]){
 assert.throws(()=>find('needle',{offset}),/INVALID_CURSOR/);
}
const rest=find('needle',{offset:page.next});assert.equal(rest.rows.length,3);assert.equal(rest.next,null);
assert.equal(rest.scanned,0);assert.equal(rest.miss,0);
assert.deepEqual([...page.rows,...rest.rows].map(x=>x.index),Array.from({length:83},(_,i)=>i));
assert.throws(()=>find('needle',{offset:{...page.next,ref:'outdated'}}),/CURSOR/);
assert.throws(()=>search('different-context',{query:'needle',ref,offset:page.next}),/INVALID_CURSOR/);
write(linesFor(0));
assert.throws(()=>find('needle',{offset:page.next}),/INVALID_CURSOR/);
assert.throws(()=>find('x'.repeat(201)),/QUERY/);
const file2=path.join(root,'rollout-2000-01-01T00-00-00-0002.jsonl.zst');
fs.writeFileSync(file2,zstdCompressSync(Buffer.from(linesFor(999).trimEnd())));
insert.run('other','Second','Second','sample','cli',dir,file2,0,now-1800000,now-100,'first','profile');
write(...Array.from({length:80},(_,i)=>linesFor(i)));
page=search('',{query:'needle'});
assert.equal(page.rows.length,80);
assert.equal(search('',{query:'needle',offset:page.next}).rows[0].excerpt,'needle 999');
assert.throws(()=>search('',{query:'needle',offset:1}),/INVALID_CURSOR/);
assert.throws(()=>find('needle',{offset:page.next}),/INVALID_CURSOR/);
assert.throws(()=>search('',{query:'needle',offset:page.next,archived:true}),/INVALID_CURSOR/);
assert.throws(()=>search('',{query:'needle',offset:page.next,commands:true}),/INVALID_CURSOR/);
assert.equal(search('',{query:'needle',offset:page.next}).scanned,1);
console.log('PASS query-bound search cursor inside and between conversations, numeric cursor rejection and compressed file');

write(...Array.from({length:2501},(_,i)=>linesFor(i)));
const latest=turn(),old=turn({index:0});
assert.equal(latest.totalTurns,2501);assert.equal(latest.omitted,1);assert.equal(latest.firstIndex,1);
assert.equal(latest.selected.index,2500);assert.equal(old.selected.user,'needle 0');
assert.equal(old.selected.previousRef,'');
const endOfFirstPage=turn({index:2499}),startOfNextPage=turn({index:2500});
assert.equal(startOfNextPage.firstIndex,2500);assert.equal(startOfNextPage.outline.length,1);
assert.ok(startOfNextPage.selected.previousRef);
assert.equal(startOfNextPage.selected.previousRef,endOfFirstPage.selected.turnRef);
assert.equal(latest.selected.previousRef,endOfFirstPage.selected.turnRef);
assert.equal(branchPoint('',{ref,index:2499,turnRef:startOfNextPage.selected.previousRef}).lastTurnId,'turn-2499');
assert.throws(()=>branchPoint('',{ref,index:2498,turnRef:startOfNextPage.selected.previousRef}),/INCOMPLETE_TURN/);
for(const index of [-1,2501,'0',0.5])assert.throws(()=>turn({index}),/INVALID_INDEX/);
assert.equal(find('needle 0').rows[0].index,0);assert.match(md(),/needle 2500/);
fs.appendFileSync(file,linesFor(2501));
assert.equal(branchPoint('',{ref,index:0,turnRef:old.selected.turnRef}).lastTurnId,'turn-0');
assert.throws(()=>branchPoint('',{ref,index:1,turnRef:old.selected.turnRef}),/INCOMPLETE_TURN/);
assert.equal(turn({index:2500}).selected.user,'needle 2500');
assert.ok(!JSON.stringify(old).includes('turn-0'));
write(begin('one'),question('first'),begin('two'),question('second'),finish('one',{last_agent_message:'MISATTRIBUTED'}));
assert.equal(turn().selected.status,'running');assert.doesNotMatch(md(),/MISATTRIBUTED/);
assert.equal(turn().selected.previousRef,'');
write(begin('one'),question('first'),ev('turn_aborted',{turn_id:'one'}),begin('two'),question('second'),finish('two'));
assert.equal(turn().selected.previousRef,'');
write(begin('five'),question('first'),ev('item_completed',{item:{type:'agentMessage',phase:'final_answer',text:'reply'}}),finish('five'));
assert.equal(turn().selected.agent[0].text,'reply');
const repeat=toLine('token_usage_record',{thread_id:'fixture',turn_id:'first',response_id:'one',usage:{total_tokens:112,input_tokens:100,cached_input_tokens:50,output_tokens:12}});
write(begin('first'),question('hello'),repeat,repeat,finish('first'));
assert.equal(turn().selected.tokens,112);
write(begin('four'),question('A'.repeat(280000)+'UNIQUE_TAIL'),finish('four'));
assert.match(md(),/UNIQUE_TAIL/);assert.equal(find('UNIQUE_TAIL').rows.length,1);
assert.equal(turn().selected.truncated,true);
write(begin('five'),question('Ready'),finish('five').trimEnd());
assert.equal(turn().selected.status,'complete');
fs.appendFileSync(file,'\n{"type":"event_msg"');
assert.equal(turn().selected.status,'complete');
// Opening an older conversation must not reintroduce an old subscription's
// short window. The context and visible transcript still belong to this chat.
{
 const active=path.join(root,'rollout-2000-01-01T00-00-00-0003.jsonl');
 const {snapshot}=await import(pathToFileURL(path.join(pkg,'meter.mjs')));
 const mode='view:'+createHash('sha256').update('Example').digest('hex');
 insert.run('other-active','Current','Current','sample','appServer',dir,active,0,now-66000,now,'first','profile');
 const bucket=(mins,used_percent)=>({window_minutes:mins,used_percent,resets_at:Math.floor((now+mins*30000)/1000)});
 const reading=(ago,plan_type,primary,secondary,info=null)=>JSON.stringify({
  type:'event_msg',timestamp:new Date(now-ago).toISOString(),
  payload:{type:'token_count',info,rate_limits:{limit_id:'codex',plan_type,primary,secondary}}
 })+'\n';
 write(begin('older'),question('Visible old question'),reading(52000,'pro',bucket(300,96),bucket(10080,10),
  {model_context_window:10000,last_token_usage:{total_tokens:432}}),finish('older'));
 const before=fs.readFileSync(file),row=choose('',ref);
 const check=(short,week)=>{
  const detail=turn({withContext:true,withQuota:true}),live=privateMetrics(row,{context:true,quota:true});
  const popup=snapshot(mode,false,false,'q').session.quota;
  assert.equal(popup?.short?.remaining??null,short);
  assert.equal(popup?.week?.remaining??null,week);
  assert.equal(detail.selected.user,'Visible old question');
  assert.equal(detail.context.used,432);assert.equal(live.context.used,432);
  assert.deepEqual(live.rate,detail.rate);
  if(short===null&&week===null){assert.equal(detail.rate,null);return}
  assert.equal(detail.rate.primary?.remaining??null,short);
  assert.equal(detail.rate.secondary?.remaining??null,week);
  assert.ok(detail.rate.at<=now&&detail.rate.at>now-52000);
  assert.doesNotMatch(JSON.stringify(detail.rate),/plan|other-active|account|fixture/);
 };
 fs.writeFileSync(active,reading(30000,'pro_max',bucket(300,23),bucket(10080,32)));
 check(null,68);
 // A plan change with only an unsupported window cannot borrow an older week.
 fs.writeFileSync(active,reading(21000,'Pro Max',bucket(300,23),null));
 check(null,null);
 fs.writeFileSync(active,reading(15000,'pro',bucket(300,22),bucket(10080,40)));
 check(78,60);
 assert.equal(turn().rate,undefined);
 assert.equal(privateMetrics(row,{quota:false}).rate,null);
 assert.deepEqual(fs.readFileSync(file),before);
 console.log('PASS current quota across prior turns, live status and hover details, weekly-only plan and dual-window restoration');
}
db.close();
console.log('PASS 2500+ turns, absolute selection, fork identity, bounded previews and complete final lines');

// Local, request-driven reader. Never expose raw native IDs, role instructions,
// reasoning blocks, authentication files, tool results or exception payloads.
import fs from 'node:fs';
import path from 'node:path';
import {createHash,randomBytes} from 'node:crypto';
import {zstdDecompressSync} from 'node:zlib';
import {dbFor,approvedFile,catalog,accountWindows} from './meter.mjs';
import {indicators,tailState} from './indicators.mjs';
import {localLabels,maskedProject,projectLabel} from './project-labels.mjs';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
const exec=promisify(execFile);
const hash=x=>createHash('sha256').update(String(x)).digest('hex');
const localSalt=randomBytes(12).toString('hex');
const alias=id=>hash(localSalt+id).slice(0,22);
// Redact whole quoted values as well as unquoted environment/command values.
// Apply before clipping a preview or producing a search excerpt.
const privateKey=String.raw`(?:[\w-]{1,64}[_-])?(?:api[_-]?key|password|passwd|pwd|access[_-]?token|refresh[_-]?token|token|secret(?:[_-]?access[_-]?key)?|authorization|cookie|private[_-]?key)`;
const privateValue=String.raw`(?:"(?:\\.|[^"\\])*"?|'(?:\\.|[^'\\])*'?|[^\s,;]+)`;
const credentials=new RegExp(String.raw`(?<![\w-])(?:["']?${privateKey}["']?\s*[:=]\s*|--?${privateKey}(?:\s+|\s*=\s*))${privateValue}`,'gi');
const safeText=(value,limit=2400)=>String(value??'').replace(/[\x00-\x08\x0B\x0C\x0E-\x1F]/g,'')
 .replace(/(?:sk-[\w-]{12,}|gh[pousr]_[\w-]{12,}|github_pat_[\w-]+|(?:Bearer|Basic)\s+\S{8,})/gi,'[隐藏]')
 .replace(/(https?:\/\/)[^/\s@]+@/gi,'$1[隐藏]@')
 .replace(credentials,'[隐藏]').slice(0,limit);
const num=(x,n=0)=>Number.isSafeInteger(x)&&x>=0?x:n;
// One read snapshot for both the identity check and the caller's selection.
// Do not keep an open handle or reuse an identity across requests.
export function openDb(allowEmpty=false){
 const db=dbFor('state_5');if(!db)throw Error('NO_INDEX');
 try{
  // A bounded, connection-local read mapping. Unsupported builds use normal I/O.
  try{db.exec('PRAGMA mmap_size=33554432')}catch{}
  db.exec('BEGIN');
  const ids=db.prepare('SELECT DISTINCT creator_account_id COLLATE BINARY AS creator_account_id,creator_user_id COLLATE BINARY AS creator_user_id FROM threads WHERE creator_account_id IS NOT NULL AND creator_user_id IS NOT NULL LIMIT 2').all();
  if(ids.length>1)throw Error('MULTI_SCOPE');
  const id=ids[0];
  if(!id||!String(id.creator_account_id).trim()||!String(id.creator_user_id).trim()){
   if(allowEmpty)return {db,scope:''};
   throw Error('NO_INDEX');
  }
  return {db,scope:hash(JSON.stringify(id)).slice(0,28)};
 }catch(e){db.close();throw e}
}
export function currentScope(){const {db,scope}=openDb();db.close();return scope}
function selection(digest){
 if(!/^[a-f0-9]{64}$/.test(digest||''))return '';
 try{return catalog('view:'+digest,Date.now()).files[0]?.id||''}catch{return ''}
}
export function catalogRows(digest,includeArchived=false){
 const {db,scope}=openDb();try{
  const current=selection(digest);
  const items=db.prepare('SELECT id, name,title,model,source,cwd,rollout_path,archived,created_at_ms,updated_at_ms FROM threads WHERE creator_account_id IS NOT NULL AND creator_user_id IS NOT NULL AND source IN (?,?,?) '+(includeArchived?'':'AND archived=0 ')+'ORDER BY updated_at_ms DESC').all('vscode','appServer','cli');
  return {scope,items:items.map(x=>({...x,ref:alias(scope+x.id),current:x.id===current}))};
 }finally{db.close()}
}
export function choose(digest,ref,showProject=false){
 const {items}=catalogRows(digest,true);
 const row=items.find(x=>ref?x.ref===ref:x.current);
 if(!row)throw Error('NO_THREAD');
 const file=approvedFile(row.rollout_path);if(!file)throw Error('NO_LOG');
 const local=showProject===true?localLabels(items.map(x=>x.cwd),false):null;
 return {...row,file,...(local?{displayName:local.get(row.cwd)}:{})};
}
function project(row,mask=true,labels=null){
 if(!row.cwd)return '—';
 return mask!==false?maskedProject(row.cwd):labels?.get(row.cwd)||row.displayName||projectLabel(row.cwd);
}
function title(row){
 return safeText(userText(row.name||row.title)||'未命名会话',130).replace(/\s+/g,' ').trim();
}
// Snapshot visible task state without reading command output, prompts or reasoning.
function activeChildren(now){
 const groups=new Map();
 let db;
 try{
  db=dbFor('state_5');
  const entries=db.prepare("SELECT e.parent_thread_id parent, t.id, t.model, t.tokens_used, t.updated_at_ms, t.rollout_path FROM thread_spawn_edges e JOIN threads t ON t.id=e.child_thread_id JOIN threads p ON p.id=e.parent_thread_id AND p.creator_user_id=t.creator_user_id AND p.creator_account_id=t.creator_account_id WHERE t.archived=0 AND p.archived=0 AND t.creator_user_id IS NOT NULL AND t.creator_account_id IS NOT NULL ORDER BY t.updated_at_ms DESC LIMIT 1000").all();
  const origins=new Map(entries.map(x=>[x.id,x.parent]));
  for(const item of entries){
   if(now-item.updated_at_ms>1200000)continue;
   const status=tailState(item,now,approvedFile);
   if(status!=='running'&&status!=='waiting')continue;
   const seen=new Set([item.id]);let root=item.parent;
   while(origins.has(root)&&!seen.has(root)){seen.add(root);root=origins.get(root)}
   if(seen.has(root))continue;
   const list=groups.get(root)||[];
   list.push({name:'子任务 '+(list.length+1),model:safeText(item.model,64),tokens:num(item.tokens_used),status,updated:item.updated_at_ms});
   groups.set(root,list);
  }
 }catch{}finally{db?.close()}
 return groups;
}
export const projectMark=(scope,folder)=>hash(scope+'\0'+path.normalize(String(folder||'').replace(/^\\\\\?\\(?=[a-zA-Z]:)/,'')).toLowerCase());
export function threads(digest,p={},pinned=[],unread=[]){
 const {items,scope}=catalogRows(digest,Boolean(p.archived)),now=Date.now();
 const q=String(p.query||'').trim().toLowerCase();
 const limit=[1,2,3,4,5,6,7,8,9,10].includes(p.limit)?p.limit:0,counts=new Map();
 const active=items.find(x=>x.current);
 const labels=localLabels(items.map(x=>x.cwd),p.mask);
 const byParent=p.monitor?activeChildren(now):new Map();
 const rows=[];
 const expanded=new Set(Array.isArray(p.expanded)?p.expanded.slice(0,120):[]);
 const offset=num(p.offset),capacity=p.monitor?Math.min(3000,240+offset):240;
 let omitted=0;
 for(const row of items){
  const name=title(row),folder=project(row,p.mask,labels);
  if(q&&!(name+' '+folder).toLowerCase().includes(q))continue;
  const folderKey=alias(scope+'folder'+String(row.cwd||'').toLowerCase());
  const agents=byParent.get(row.id)||[];
  let status=now-row.updated_at_ms>1200000?'idle':tailState(row,now,approvedFile);
  if(agents.some(a=>a.status==='waiting'))status='waiting';
  else if(agents.length&&status!=='waiting')status='running';
  const activeNow=['running','waiting'].includes(status);
  if(p.onlyActive&&!activeNow)continue;
  let group=counts.get(folderKey);
  if(!group){group={project:folder,n:0,shown:0,pinned:!!row.cwd&&pinned.includes(projectMark(scope,row.cwd))};counts.set(folderKey,group)}
  group.n++;
  if(limit&&group.shown>=limit&&!row.current&&!activeNow&&!q&&!expanded.has(folderKey))continue;
  if(rows.length>=capacity&&!activeNow&&!row.current){omitted++;continue}
  rows.push({ref:row.ref,title:name,project:folder,folderKey,created:row.created_at_ms,updated:row.updated_at_ms,
   active:row.current,archived:!!row.archived,model:safeText(row.model,70),status,agents:agents.slice(0,32),agentCount:agents.length,
   unread:!row.current&&unread.length>0&&unread.includes(hash(row.id).slice(0,20))});
  group.shown++;
 }
 if(currentScope()!==scope)throw Error('MULTI_SCOPE');
 return {rows,total:items.length,current:active?.ref||'',limited:omitted>0,more:omitted?capacity:0,counts:Object.fromEntries(counts)};
}
const MAX_TEXT=24*1024*1024;
const MAX_OUTLINE=2500;
function* lines(file){
 if(file.endsWith('.zst')){
  const b=zstdDecompressSync(fs.readFileSync(file),{maxOutputLength:256*1024*1024});
  for(let pos=0;pos<b.length;){
   let end=b.indexOf(10,pos);if(end<0)end=b.length;
   if(end-pos<=MAX_TEXT)yield b.subarray(pos,end);
   pos=end+1;
  }
  return;
 }
 const fd=fs.openSync(file,'r');
 try{
  const b=Buffer.allocUnsafe(512*1024);
  let parts=[],held=0;
  for(;;){
   const n=fs.readSync(fd,b,0,b.length,null);if(!n)break;
   let pos=0;
   while(pos<n){
    const idx=b.subarray(pos,n).indexOf(10),end=idx<0?n:pos+idx,part=b.subarray(pos,end);
    held+=part.length;
    if(idx<0){if(held<=MAX_TEXT)parts.push(Buffer.from(part));break}
    if(held<=MAX_TEXT)yield parts.length?Buffer.concat([...parts,part],held):part;
    parts=[];held=0;pos=end+1;
   }
  }
  // Accept complete final JSON without a newline. A partially written record
  // fails JSON.parse and is retried from the source on the next request.
  if(held&&held<=MAX_TEXT)yield Buffer.concat(parts,held);
 }finally{fs.closeSync(fd)}
}
const kindOf=v=>typeof v==='string'?v.toLowerCase().replaceAll('_',''):'';
const hiddenTags=/<(analysis|reasoning|thinking|think|reasoning_content|chain_of_thought|system|developer|environment_context|instructions|permissions instructions|codex_delegation|app-context|system-reminder|turn_aborted|collaboration_mode|command_sessions|current_time_reminder)\b[^>]*>[\s\S]*?(?:<\/\1\s*>|$)/gi;
function visibleText(value){
 if(typeof value!=='string'||/^\s*# AGENTS\.md instructions/i.test(value))return '';
 return value.replace(hiddenTags,'').trim();
}
function userText(value){
 if(typeof value!=='string')return '';
 const reply=/^\s*<send_user_message_question_reply>\s*([\s\S]*?)\s*<\/send_user_message_question_reply>\s*$/.exec(value);
 if(reply){
  try{return JSON.parse(reply[1]).map(v=>visibleText(v.answer)).filter(Boolean).join('\n')}catch{return ''}
 }
 if(/^# Files mentioned by the user:/m.test(value)){
  const marker='## My request:',pos=value.indexOf(marker);
  if(pos<0)return '';
  value=value.slice(pos+marker.length);
 }
 return visibleText(value);
}
const isHidden=v=>v?.hidden===true||v?.is_hidden===true||v?.isHidden===true||
 ['system','developer','tool','analysis','reasoning'].includes(kindOf(v?.role))||
 [v?.phase,v?.channel,v?.visibility].some(x=>['analysis','reasoning','thinking','hidden','private','internal'].includes(kindOf(x)));
function messageText(item,user){
 const mapper=user?userText:visibleText;
 const blocks=item.content;
 if(!Array.isArray(blocks)||!blocks.length)return mapper(item.message??item.text??blocks);
 // A host-injected environment block and visible user input can be siblings.
 return blocks.filter(x=>!isHidden(x)&&['text',user?'inputtext':'outputtext'].includes(kindOf(x?.type)))
  .map(x=>mapper(x.text)).filter(Boolean).join('\n');
}
const taskList=list=>list.slice(0,40).filter(v=>v&&typeof v==='object'&&!isHidden(v)).map(v=>({
 title:safeText(visibleText(v.step||v.title),180),
 status:v.status==='completed'?'complete':['in_progress','inProgress'].includes(v.status)?'running':'pending'
})).filter(v=>v.title);
const visibleSteps=new Map([
 ['commandexecution','命令'],['mcptoolcall','MCP 工具'],['dynamictoolcall','工具'],
 ['filechange','文件修改'],['websearch','网页搜索'],['collabagenttoolcall','子任务'],
 ['imageview','查看图像'],['imagegeneration','图像生成']
]);
function makeTurn(id,ts){
 return {id,ts,done:0,user:'',agent:[],steps:[],tokens:0,cache:0,input:0,out:0,status:'running',
  questions:new Map(),toolIds:new Map(),answerIds:new Map(),usageIds:new Set(),unknown:0,hasUsage:false,hidden:false,tasks:[],size:0};
}
function addSize(t,text){
 t.size+=Buffer.byteLength(text);
 if(t.size>MAX_TEXT)throw Error('TOO_LONG');
}
function ask(t,text,source){
 if(!text)return;
 const clean=safeText(text,MAX_TEXT);
 // Count equivalent events per serialization channel. A repeated genuine
 // message in one channel is not the mirror from another channel.
 const key=hash(text.replaceAll('\r\n','\n'));
 const seen=t.questions.get(key)||{max:0};
 t.questions.set(key,seen);
 const n=seen[source]=(seen[source]||0)+1;
 if(n<=seen.max)return;
 seen.max=n;
 addSize(t,clean);
 t.user+= (t.user?'\n\n':'')+clean;
}
function answer(t,text,phase,at,source='summary'){
 if(!text)return;
 const clean=safeText(text,MAX_TEXT),progress=phase==='commentary';
 const key=hash(text.replaceAll('\r\n','\n'));
 const rank=phase==null?0:progress?1:2;
 const seen=t.answerIds.get(key)||{records:[]};
 t.answerIds.set(key,seen);
 const n=seen[source]||0;
 seen[source]=n+1;
 // Prefer a tagged record over an untagged mirror. A final answer can
 // promote matching commentary without deleting a later genuine repeat.
 const previous=seen.records.at(-1);
 const prior=seen.records[n]||(!progress&&previous?.rank===1?previous:null);
 if(prior){
  if(rank>prior.rank){
   prior.rank=rank;
   prior.message.phase=progress?'progress':'answer';prior.message.at=at;
  }
  return;
 }
 addSize(t,clean);
 const message={text:clean,phase:progress?'progress':'answer',at};
 seen.records.push({message,rank});t.agent.push(message);
}
const stepId=item=>item?.call_id??item?.callId??item?.item_id??item?.itemId??item?.id;
function recordedStatus(item,started){
 const status=kindOf(item.status),exit=item.exit_code??item.exitCode;
 if(['cancelled','canceled','interrupted','aborted','stopped'].includes(status))return 'stopped';
 if(['failed','error','declined','errored'].includes(status)||item.isError===true||item.is_error===true||
    item.success===false||item.error||item.failure||Number.isInteger(exit)&&exit!==0)return 'error';
 if(['waiting','waitingforapproval','pendingapproval','approvalrequested','awaitingapproval'].includes(status))return 'waiting';
 if(['inprogress','running','started'].includes(status))return 'running';
 if(['complete','completed','succeeded','success'].includes(status)||item.success===true||exit===0)return 'complete';
 // An item_completed envelope establishes completion, not success. A raw
 // function_call alone proves neither execution nor a terminal outcome.
 return status?'unknown':started?'running':'complete';
}
function recordedDuration(item){
 const done=item.completed_at_ms??item.completedAtMs,start=item.started_at_ms??item.startedAtMs;
 const valid=n=>Number.isFinite(n)&&n>=0&&n<=Number.MAX_SAFE_INTEGER;
 if(valid(done)&&valid(start)&&done>=start)return done-start;
 const direct=item.durationMs??item.duration_ms;
 if(valid(direct))return direct;
 const secs=item.duration?.secs,nanos=item.duration?.nanos??0;
 if(num(secs,-1)>=0&&num(nanos,-1)>=0&&nanos<1000000000){
  const ms=secs*1000+Math.floor(nanos/1000000);
  if(valid(ms))return ms;
 }
 return null;
}
function step(t,item,label,at,command,source){
 const id=stepId(item);
 let entry=id&&t.toolIds.get(id);
 if(!entry){
  entry={type:label,at,status:'unknown'};t.steps.push(entry);
  if(id)t.toolIds.set(id,entry);
 }
 if(command)entry.text=safeText(visibleText(command),2048);
 if(source==='completed'||source==='started'&&entry.status==='unknown'){
  entry.type=label;
  entry.status=recordedStatus(item,source==='started');
  const ms=recordedDuration(item);
  if(ms!=null)entry.ms=ms;
 }
}
const hasContent=t=>!!(t&&(t.user||t.agent.length||t.steps.length));
function* visibleTurns(file,threadId,options={},meta={}){
 let turn=null,foreign=false,index=0;
 for(const line of lines(file)){
  const head=line.toString('latin1',0,Math.min(512,line.length));
  if(!/"(?:event_msg|token_usage_record|response_item)"/.test(head))continue;
  if(head.includes('"response_item"')&&/"type"\s*:\s*"(?:function_call_output|custom_tool_call_output)"/.test(head))continue;
  let ob;try{ob=JSON.parse(line)}catch{continue}
  const at=Date.parse(ob.timestamp);if(!Number.isFinite(at))continue;
  const p=ob.payload||{},kind=kindOf(p.type),event=ob.type==='event_msg',response=ob.type==='response_item';
  const rawId=p.turn_id??p.turnId,tid=typeof rawId==='string'?rawId:'',owner=p.thread_id??p.threadId;
  if(owner&&owner!==threadId){if(ob.type==='token_usage_record')foreign=true;continue}
  const starting=event&&(kind==='taskstarted'||kind==='turnstarted');
  if(starting||ob.type==='token_usage_record')foreign=false;
  if(foreign)continue;
  const completed=event&&kind==='itemcompleted',started=event&&kind==='itemstarted',item=completed||started?p.item:p;
  const tag=kindOf(item?.type);
  const user=(event&&kind==='usermessage')||(completed&&tag==='usermessage')||(response&&kind==='message'&&p.role==='user');
  const agent=(event&&kind==='agentmessage')||(completed&&tag==='agentmessage')||(response&&kind==='message'&&p.role==='assistant');
  if(starting&&tid&&turn?.id===tid)continue;
  if(starting||(user&&turn?.done)){
   if(hasContent(turn)){turn.index=index++;yield turn}
   turn=makeTurn(tid||'',at);
   if(starting)continue;
  }
  if(tid&&turn?.id&&tid!==turn.id)continue;
  if(!turn)turn=makeTurn(tid||'',at);
  if(!turn.id&&tid)turn.id=tid;
  const reasoning=tag.includes('reasoning')||tag==='analysis'||tag==='thinking';
  if(isHidden(ob)||isHidden(p)||isHidden(item)||reasoning){
   if(agent||reasoning||tag==='message')turn.hidden=true;
   continue;
  }
  if(ob.type==='token_usage_record'){
   if(turn.status==='waiting'){turn.status='running';for(const s of turn.steps)if(s.status==='waiting')s.status='unknown'}
   const u=p.usage;if(!u)continue;
   const id=p.response_id||p.responseId;
   if(id&&turn.usageIds.has(id))continue;
   if(id)turn.usageIds.add(id);
   turn.hasUsage=true;
   const values=[u.total_tokens??u.totalTokens,u.input_tokens??u.inputTokens,u.cached_input_tokens??u.cachedInputTokens,u.output_tokens??u.outputTokens];
   for(let i=0;i<values.length;i++)if(num(values[i],-1)<0)turn.unknown|=1<<i;
   turn.tokens+=num(values[0]);turn.input+=num(values[1]);turn.cache+=num(values[2]);turn.out+=num(values[3]);
  }else if(event&&kind==='tokencount'){
   const info=p.info,u=info?.last_token_usage;
   if(num(info?.model_context_window)&&num(u?.total_tokens)){
    meta.context={at,used:u.total_tokens,window:info.model_context_window,input:num(u.input_tokens),output:num(u.output_tokens),cached:num(u.cached_input_tokens),reasoning:num(u.reasoning_output_tokens)};
   }
  }else if(user){
   ask(turn,messageText(item,true),response?'raw':completed?'completed':'message');
  }else if(agent){
   const phase=item.phase??p.phase??item.channel;
   if(!['commentary','final_answer','finalAnswer','final',null,undefined].includes(phase)){turn.hidden=true;continue}
   if(Array.isArray(item.content)&&item.content.some(c=>isHidden(c)||kindOf(c?.type).includes('reasoning')))turn.hidden=true;
   answer(turn,messageText(item,false),phase,at,response?'raw':completed?'completed':'message');
  }else if(event&&['taskcomplete','taskcompleted','turncomplete','turncompleted','turnaborted'].includes(kind)){
   turn.done=at;turn.status=kind==='turnaborted'?'stopped':'complete';
   // A turn ending does not imply that all requested tools succeeded.
   for(const s of turn.steps)if(s.status==='running'||s.status==='waiting')s.status='unknown';
   // A completion summary must not bring an excluded reasoning item back.
   if(!turn.hidden&&!turn.agent.some(m=>m.phase==='answer'))answer(turn,visibleText(p.last_agent_message??p.lastAgentMessage),'final_answer',at);
  }else if(event&&['requestuserinput','execapprovalrequest','applypatchapprovalrequest','requestpermissions','error'].includes(kind)){
   turn.status=kind==='error'?'error':'waiting';
   const target=turn.toolIds.get(stepId(p));
   if(target&&['unknown','running','waiting'].includes(target.status))target.status=turn.status;
  }else if(completed&&tag==='plan'&&Array.isArray(item.plan))turn.tasks=taskList(item.plan);
  else if((completed||started&&stepId(item))&&visibleSteps.has(tag)){
   const cmd=options.commands&&tag==='commandexecution'&&typeof item.command==='string'?item.command:'';
   step(turn,item,visibleSteps.get(tag),at,cmd,completed?'completed':'started');
  }else if(response&&(kind==='functioncall'||kind==='customtoolcall')){
   const label=/^[a-zA-Z0-9_.-]{1,100}$/.test(p.name||'')?safeText(p.name,100):'工具';
   let args=null;
   if(label.endsWith('update_plan')||options.commands&&label.endsWith('exec_command')){
    try{args=typeof p.arguments==='string'?JSON.parse(p.arguments):p.arguments}catch{}
   }
   if(label.endsWith('update_plan')&&Array.isArray(args?.plan))turn.tasks=taskList(args.plan);
   const cmd=options.commands&&label.endsWith('exec_command')&&typeof args?.cmd==='string'?args.cmd:'';
   step(turn,p,label,at,cmd,'request');
  }
 }
 if(hasContent(turn)){turn.index=index;yield turn}
}
// Account windows can change independently of the selected conversation.
// Never use a historical turn (including archived or compressed logs) as
// fallback evidence for the current plan. Keep context local to that chat.
function currentRate(row){
 const windows=accountWindows();
 if(!windows.short&&!windows.week)return null;
 if(!row?.id||alias(currentScope()+row.id)!==row.ref)throw Error('MULTI_SCOPE');
 const now=Date.now();
 const primary=windows.short?.reset>now?windows.short:null;
 const secondary=windows.week?.reset>now?windows.week:null;
 if(!primary&&!secondary)return null;
 const at=Math.max(primary?.at||0,secondary?.at||0)||windows.at||null;
 return {at,primary,secondary};
}
export function privateMetrics(row,{context=true,quota=true}={}){
 const meta={context:null};
 if(context){
  if(row?.file?.endsWith('.zst')){
   for(const unused of visibleTurns(row.file,row.id,{},meta)){}
  }else meta.context=indicators(row).context;
 }
 return {context:meta.context,rate:quota?currentRate(row):null};
}
function agents(row){
 let db;
 try{
  db=dbFor('state_5');
  return db.prepare('WITH RECURSIVE x(id) AS (SELECT child_thread_id FROM thread_spawn_edges WHERE parent_thread_id=? UNION SELECT n.child_thread_id FROM thread_spawn_edges n JOIN x ON n.parent_thread_id=x.id) SELECT t.id,t.model,t.tokens_used,t.updated_at_ms,t.rollout_path FROM x JOIN threads t ON x.id=t.id JOIN threads p ON p.id=? AND p.creator_user_id=t.creator_user_id AND p.creator_account_id=t.creator_account_id WHERE t.id<>p.id LIMIT 60').all(row.id,row.id)
   .map((s,i)=>({name:'子任务 '+(i+1),model:safeText(s.model,60),tokens:num(s.tokens_used),status:tailState(s,Date.now(),approvedFile),updated:s.updated_at_ms}));
 }catch{return []}finally{db?.close()}
}
const turnRef=(row,id)=>id?alias(row.ref+'\0'+id):'';
function brief(t,row){
 return {index:t.index,turnRef:turnRef(row,t.id),title:safeText(t.user||t.agent[0]?.text||'工具调用',85),
  ts:t.ts,status:t.status,ms:Math.max(0,(t.done||Date.now())-t.ts),tokens:t.tokens,cached:t.cache,input:t.input,output:t.out,tools:t.steps.length};
}
function detail(t,row,limit,previousId,stepIndex){
 const tail=t.agent.slice(-65);
 const maxOffset=Math.max(0,t.steps.length-150);
 if(stepIndex!=null&&(num(stepIndex,-1)<0||stepIndex>=t.steps.length))throw Error('INVALID_INDEX');
 const stepOffset=stepIndex==null?maxOffset:Math.min(maxOffset,Math.max(0,stepIndex-75));
 const previousRef=turnRef(row,previousId);
 return {...brief(t,row),user:t.user.slice(0,limit),agent:tail.map(m=>({...m,text:m.text.slice(0,limit)})),
  tasks:t.tasks.map(({title,status})=>({title,status})),
  toolCount:t.steps.length,recentActivity:recentActivity(t),
  steps:t.steps.slice(stepOffset,stepOffset+150),stepOffset,previousRef,canFork:!!t.id&&t.status==='complete',
  truncated:t.user.length>limit||tail.some(m=>m.text.length>limit)||t.agent.length>65||t.steps.length>150};
}
export function readConversation(digest,p={}){
 const row=choose(digest,p.ref,p.mask===false),meta={context:null};
 const limit=Math.max(6000,Math.min(80000,num(p.maxText,24000)||24000));
 const requested=p.index??null,stepIndex=p.commands===true?p.stepIndex:null;
 if(requested!=null&&num(requested,-1)<0)throw Error('INVALID_INDEX');
 const first=requested==null?null:Math.floor(requested/MAX_OUTLINE)*MAX_OUTLINE;
 // Only summaries and the chosen turn survive the stream. Indices never
 // change when the oldest summary rolls out of the latest window.
 let list=[],latest=null,selected=null,previousId='';
 for(const t of visibleTurns(row.file,row.id,{commands:p.commands===true},meta)){
  previousId=latest?.status==='complete'?latest.id:'';latest=t;
  if(first==null)list[t.index%MAX_OUTLINE]=brief(t,row);
  else if(t.index>=first&&t.index<first+MAX_OUTLINE)list.push(brief(t,row));
  if(t.index===requested)selected=detail(t,row,limit,previousId,stepIndex);
 }
 const totalTurns=latest?latest.index+1:0;
 if(requested==null&&latest){
  if(totalTurns>MAX_OUTLINE){const pivot=totalTurns%MAX_OUTLINE;list=list.slice(pivot).concat(list.slice(0,pivot))}
  selected=detail(latest,row,limit,previousId,stepIndex);
 }
 if(requested!=null&&!selected)throw Error('INVALID_INDEX');
 const firstIndex=list[0]?.index??0;
 const result={ref:row.ref,title:title(row),model:safeText(row.model,64),project:project(row,p.mask!==false),outline:list,selected,
  agents:agents(row),totalTurns,omitted:totalTurns-list.length,firstIndex,hasEarlier:firstIndex>0,hasLater:firstIndex+list.length<totalTurns,
  progress:{tasks:latest?.tasks||[],status:latest?.status||'idle',startedAtMs:latest?.ts||0,elapsedMs:latest?.done?Math.max(0,latest.done-latest.ts):0,
   toolCount:latest?.steps.length||0,recentActivity:recentActivity(latest),
   phase:latest?.steps.length?'tool':'streaming',phaseDetail:latest?.steps.length?publicToolLabel(latest.steps.at(-1)):''}};
 if(p.withContext)result.context=meta.context;
 if(p.withQuota===true)result.rate=currentRate(row);
 return result;
}
// Render fixed public categories only. Command text, arguments, raw names,
// operation IDs and tool results are intentionally outside the export format.
const toolLabels=new Map([...Array.from(visibleSteps.values(),v=>[v,v]),
 ['exec_command','命令'],['write_stdin','命令'],['apply_patch','文件修改'],['web_search','网页搜索'],
 ['update_plan','计划'],['view_image','查看图像'],['spawn_agent','子任务']]);
const publicToolLabel=s=>toolLabels.get(s.type)||(s.type.startsWith('mcp__')?'MCP 工具':'工具');
function recentActivity(turn){
 const steps=turn?.steps||[],offset=Math.max(0,steps.length-4);
 // This summary never uses the optional command preview or the native call ID.
 return steps.slice(offset).map((s,i)=>({id:offset+i+1,label:publicToolLabel(s),status:s.status,durationMs:s.ms??null}));
}
function toolSummary(steps){
 const groups=new Map();
 for(const s of steps){
  const label=publicToolLabel(s);
  const group=groups.get(label)||{count:0,failed:0,timed:0,ms:0};
  group.count++;if(s.status==='error')group.failed++;
  if(Number.isFinite(s.ms)&&s.ms>=0){group.ms+=s.ms;group.timed++}
  groups.set(label,group);
 }
 return Array.from(groups,([label,g])=>'- '+label+' '+g.count+' 次'+
  (g.failed?'，失败 '+g.failed+' 次':'')+(g.timed?'，已计时 '+g.timed+' 次，合计 '+Math.round(g.ms)+' 毫秒':''));
}
function statistics(t){
 const metric=(key,bit)=>t.hasUsage&&!(t.unknown&bit)&&Number.isSafeInteger(t[key])?String(t[key]):'—';
 return ['- Token '+metric('tokens',1),'输入 '+metric('input',2),'缓存读取 '+metric('cache',4),'输出 '+metric('out',8),
  ...(t.done>=t.ts&&t.done?['耗时 '+(t.done-t.ts)+' 毫秒']:[])].join('　');
}
export function markdown(digest,p={}){
 const row=choose(digest,p.ref);
 const out=['# '+title(row),''];
 let bytes=Buffer.byteLength(out[0])+2;
 for(const t of visibleTurns(row.file,row.id)){
  const block=['## '+(t.index+1),''];
  if(t.user)block.push('### 用户','',t.user,'');
  const answer=t.agent.filter(x=>p.progress===true||x.phase==='answer');
  if(answer.length)block.push('### 助手','',answer.map(x=>x.text).join('\n\n'),'');
  if(p.tools===true&&t.steps.length)block.push('### 工具摘要','',...toolSummary(t.steps),'');
  if(p.stats===true)block.push('### 本轮统计','',statistics(t),'');
  const section=block.join('\n');
  if((bytes+=Buffer.byteLength(section)+1)>MAX_TEXT)throw Error('TOO_LONG');
  out.push(section);
 }
 return out.join('\n');
}
function match(t,query){
 function excerpt(text,role){
  if(!text)return null;
  const n=text.toLowerCase().indexOf(query);if(n<0)return null;
  return {role,excerpt:text.slice(Math.max(0,n-64),n+query.length+100)};
 }
 let hit=excerpt(t.user,'提问');if(hit)return hit;
 for(const m of t.agent){hit=excerpt(m.text,m.phase==='answer'?'回复':'进展');if(hit)return hit}
 for(const [stepIndex,s] of t.steps.entries()){
  hit=excerpt(s.text,'命令');if(hit)return {...hit,stepIndex,stepAt:s.at};
 }
}
export function search(digest,p={}){
 const needle=typeof p.query==='string'?p.query.trim():'';
 if(!needle||needle.length>200)throw Error('QUERY');
 const query=needle.toLowerCase(),commands=p.commands===true,archived=p.archived===true;
 const cursor=p.offset??0;
 const seal=(thread,turn,ref)=>alias(JSON.stringify(['find',digest,needle,p.ref||'',archived,commands,thread,turn,ref]));
 if(cursor!==0&&(!cursor||typeof cursor!=='object'||Array.isArray(cursor)||num(cursor.thread,-1)<0||
   num(cursor.turn,-1)<0||typeof cursor.ref!=='string'||cursor.binding!==seal(cursor.thread,cursor.turn,cursor.ref)))throw Error('INVALID_CURSOR');
 const rows=p.ref?[choose(digest,p.ref)]:catalogRows(digest,archived).items;
 const results=[];let scanned=0,miss=0,bytes=0,visited=0;
 let offset=0,first=0;
 if(cursor!==0){
  offset=rows[cursor.thread]?.ref===cursor.ref?cursor.thread:rows.findIndex(r=>r.ref===cursor.ref);
  if(offset<0)throw Error('INVALID_CURSOR');
  first=cursor.turn;
 }
 const page=(thread,turn=0)=>{
  const ref=rows[thread]?.ref;
  return {rows:results,scanned,miss,next:ref?{thread,turn,ref,binding:seal(thread,turn,ref)}:null};
 };
 for(let i=offset;i<rows.length;i++){
  if(visited>=60||bytes>320*1024*1024||results.length>=80)return page(i);
  const item=rows[i];
  // Page counts are deltas. Reopening a partially scanned thread does not
  // increase the cumulative thread count, but still consumes an I/O slot.
  let resuming=i===offset&&first>0;
  visited++;if(!resuming)scanned++;
  try{
   const file=item.file||approvedFile(item.rollout_path);if(!file)throw Error('NO_LOG');
   bytes+=fs.statSync(file).size;
   for(const t of visibleTurns(file,item.id,{commands})){
    if(i===offset&&t.index<first)continue;
    resuming=false;
    if(results.length>=80)return page(i,t.index);
    const hit=match(t,query);
    if(hit)results.push({ref:item.ref,title:title(item),index:t.index,at:t.ts,...hit});
   }
  }catch{miss++}
  if(resuming)throw Error('INVALID_CURSOR');
 }
 return page(rows.length);
}
export function branchPoint(digest,p={}){
 const row=choose(digest,p.ref);
 if(Number.isSafeInteger(p.index)&&p.index>=0){
  for(const t of visibleTurns(row.file,row.id)){
   if(t.index!==p.index)continue;
   if(!t.id||t.status!=='complete'||p.turnRef!=null&&p.turnRef!==brief(t,row).turnRef)break;
   return {id:row.id,lastTurnId:t.id};
  }
 }
 throw Error('INCOMPLETE_TURN');
}
// Never resolve executable names relative to a chat's working directory.
export function gitProgram(){
 const dirs=(process.env.PATH||'').split(path.delimiter).map(p=>p.replace(/^"|"$/g,''));
 for(const dir of dirs){
  if(!path.isAbsolute(dir)||dir.startsWith('\\\\'))continue;
  try{
   const file=path.join(dir,'git.exe');
   if(fs.lstatSync(file).isFile())return fs.realpathSync.native(file);
  }catch{}
 }
 throw Error('NO_GIT');
}
export async function localRepository(cwd,p={},change=false){
 if(!cwd||!path.isAbsolute(cwd)||cwd.startsWith('\\\\')||!fs.lstatSync(cwd).isDirectory())throw Error('NO_PROJECT');
 const exe=gitProgram();
 const env={GIT_TERMINAL_PROMPT:'0',GIT_OPTIONAL_LOCKS:'0',GIT_NO_LAZY_FETCH:'1'};
 for(const name of ['PATH','SYSTEMROOT','WINDIR','TEMP','TMP','USERPROFILE','APPDATA','LOCALAPPDATA','PROGRAMFILES','HOME','LANG'])
  if(process.env[name])env[name]=process.env[name];
 const run=async args=>(await exec(exe,['--no-pager','-c','core.fsmonitor=false','-c','credential.interactive=false','--no-optional-locks',...args],{cwd,windowsHide:true,shell:false,timeout:8000,maxBuffer:524288,env})).stdout.trim();
 const top=await run(['rev-parse','--show-toplevel']).catch(()=>null);
 if(!top)throw Error('NO_REPOSITORY');
 const branches=(await run(['for-each-ref','--count=500','--format=%(refname:short)','refs/heads/'])).split(/\r?\n/).filter(Boolean);
 let name=await run(['symbolic-ref','--quiet','--short','HEAD']).catch(()=>'HEAD');
 if(change){
  if(p.confirmed!==true||!branches.includes(p.branch)||p.branch.startsWith('-')||/[\s\x00-\x1F]/.test(p.branch))throw Error('BAD_BRANCH');
  if(await run(['status','--porcelain','--untracked-files=normal']))throw Error('DIRTY');
  await run(['switch','--no-guess','--',p.branch]);
  name=await run(['branch','--show-current']);if(name!==p.branch)throw Error('SWITCH');
 }
 const labels=localLabels([top],p.mask);
 return {project:p.mask!==false?project({cwd}):project({cwd:top},false,labels),...(p.mask===false&&p.reveal===true?{path:top}:{}),branch:name,branches,worktrees:(await run(['worktree','list','--porcelain'])).split(/\r?\n/).filter(x=>x.startsWith('branch refs/heads/')).map(x=>x.slice(18))};
}
export async function gitInfo(digest,p={},change=false){
 const cwd=choose(digest,p.ref).cwd;
 return localRepository(cwd?.replace(/^\\\\\?\\(?=[a-zA-Z]:)/,''),p,change);
}

// An explicit, ephemeral Codex read-only task. No credential copying, no
// changes to the host configuration, no provider fallback or automatic approvals.
import {spawn} from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import {createInterface} from 'node:readline';
function sameFolder(value,folder){
 if(typeof value!=='string'||typeof folder!=='string'||!path.isAbsolute(folder))return false;
 // The server can return an extended-length drive path on Windows.
 const local=value.replace(/^\\\\\?\\(?=[a-z]:[\\/])/i,'');
 return path.isAbsolute(local)&&!/^[/\\]{2}/.test(local)&&path.relative(folder,local)==='';
}
export function sessionProtocol({task,folder},send,finish){
 let threadId='',turnId='',closed=false,stage='connecting',reply={};
 const early=new Map();
 let cancelReason='',interruptSent=false,deadline=null;
 const step=(id,method,params)=>send({id,method,params});
 const end=(reason,answer='')=>{
  if(closed)return;
  closed=true;clearTimeout(deadline);early.clear();reply={};finish(reason,answer);
 };
 const stop=reason=>end(cancelReason==='CANCELLED'?'CANCEL_UNCONFIRMED':cancelReason||reason);
 function interrupt(){
  if(!closed&&cancelReason&&turnId&&!interruptSent){
   interruptSent=true;
   step(5,'turn/interrupt',{threadId,turnId});
  }
 }
 function cancel(reason='CANCELLED'){
  if(closed||cancelReason)return;
  if(!threadId){end(reason);return}
  // A submitted turn may not yet have an ID. Keep listening until it is
  // known, then await its terminal notification, not just an empty RPC ack.
  cancelReason=reason;stage='cancelling';
  deadline=setTimeout(()=>stop('TIMEOUT'),1800);deadline.unref();
  interrupt();
 }
 function message(item,target=reply){
  if(item?.type!=='agentMessage'||typeof item.text!=='string'||!item.text.trim())return;
  if(item.phase==='final_answer')target.terminal=item.text.slice(0,130000);
  else if(item.phase==null)target.legacy=item.text.slice(0,130000);
 }
 function queue(method,p){
  const final=method==='turn/completed';
  if(!final&&method!=='item/completed')return;
  const id=final?p.turn?.id:p.turnId;
  if(typeof id!=='string'||!id)return;
  // Notifications can beat the start response. Retain only scoped answer
  // candidates and the terminal state, never a tool payload or a transcript.
  if(!early.has(id)&&early.size>=4)early.delete(early.keys().next().value);
  const pending=early.get(id)||{};
  if(final){
   pending.status=p.turn.status;
   if(Array.isArray(p.turn.items))for(const item of p.turn.items)message(item,pending);
  }else message(p.item,pending);
  early.set(id,pending);
 }
 function complete(turn){
  if(!turnId||turn?.id!==turnId)return;
  if(turn.status==='interrupted'){end(cancelReason||'INTERRUPTED');return}
  if(turn.status==='failed'){end(cancelReason==='CANCELLED'?'NATIVE_FAILED':cancelReason||'NATIVE_FAILED');return}
  if(turn.status!=='completed')return;
  if(cancelReason&&cancelReason!=='CANCELLED'){end(cancelReason);return}
  if(Array.isArray(turn.items))for(const item of turn.items)message(item);
  if(reply.terminal||reply.legacy)end('',reply.terminal||reply.legacy);else end('NO_ANSWER');
 }
 function bind(turn){
  if(typeof turn?.id!=='string'||!turn.id)return stop('NATIVE_FAILED');
  if(turnId&&turn.id!==turnId)return;
  if(!turnId){turnId=turn.id;reply=early.get(turnId)||{};early.clear()}
  if(!cancelReason)stage='running';
  complete(turn);
  if(!closed&&reply.status)complete({id:turnId,status:reply.status});
  interrupt();
 }
 function accept(msg){
  if(closed||!msg||typeof msg!=='object')return;
  if(msg.method&&msg.id!=null){
   // No approval can be delegated to the panel or a remote provider.
   send({id:msg.id,error:{code:-32601,message:'Interactive requests are unavailable here'}});
   cancel('INTERACTIVE');return;
  }
  if(msg.id===5&&interruptSent)return;
  if(msg.id!=null&&msg.error){stop('NATIVE_FAILED');return}
  if(msg.id===1&&stage==='connecting'){
   stage='account';send({method:'initialized',params:{}});
   step(2,'account/read',{refreshToken:false});return;
  }
  if(msg.id===2&&stage==='account'){
   if(msg.result?.account?.type!=='chatgpt'){stop('LOGIN_REQUIRED');return}
   stage='preparing';
   step(3,'thread/start',{cwd:folder,ephemeral:true,approvalPolicy:'on-request',sandbox:'read-only',
    developerInstructions:'Read-only local review. Inspect only the chosen project and answer the supplied task. Do not run external services or MCP tools, access secrets, write files, create subagents or contact third parties. Report any unavailable evidence.'});return;
  }
  if(msg.id===3&&stage==='preparing'){
   const res=msg.result;
   const thread=res?.thread;
   if(res?.modelProvider!=='openai'||thread?.modelProvider!=='openai'||thread.ephemeral!==true||
      typeof thread.id!=='string'||!thread.id||!sameFolder(res.cwd,folder)||!sameFolder(thread.cwd,folder)||
      res.sandbox?.type!=='readOnly'||res.sandbox.networkAccess!==false){
    end('SCOPE_UNAVAILABLE');return;
   }
   threadId=res.thread.id;stage='starting';
   step(4,'turn/start',{threadId,cwd:folder,input:[{type:'text',text:task,text_elements:[]}],approvalPolicy:'on-request',sandboxPolicy:{type:'readOnly',networkAccess:false}});return;
  }
  if(msg.id===4&&threadId){bind(msg.result?.turn);return}
  const p=msg.params;
  if(!p||!threadId||p.threadId!==threadId)return;
  if(msg.method==='turn/started'&&!turnId){bind(p.turn);return}
  if(!turnId){queue(msg.method,p);return}
  if(msg.method==='item/completed'&&p.turnId===turnId)message(p.item);
  if(msg.method==='turn/completed')complete(p.turn);
 }
 step(1,'initialize',{clientInfo:{name:'powertools',title:'Powertools',version:'2.1.1'}});
 return {accept,cancel,stop,status:()=>stage};
}
let active=null;
export function launchTask(cli,folder,p){
 if(p.confirmed!==true)throw Error('CANCELLED');
 if(!folder||!fs.lstatSync(folder).isDirectory()||fs.realpathSync.native(folder)!==folder||folder.startsWith('\\\\'))throw Error('NO_PROJECT');
 if(!cli||!path.isAbsolute(cli)||path.basename(cli).toLowerCase()!=='codex.exe')throw Error('NO_CLI');
 if(active?.busy)throw Error('ALREADY_RUNNING');
 const task=String(p.text||'').trim();
 if(!task||task.length>16000||/-----BEGIN [A-Z ]*PRIVATE KEY-----|(?:sk-|ghp_|github_pat_)[A-Za-z0-9_-]{12,}|Bearer\s+\S{12,}/i.test(task))throw Error('CHECK_TEXT');
 const job=spawn(cli,['app-server','--listen','stdio://'],{cwd:folder,windowsHide:true,shell:false,stdio:['pipe','pipe','ignore']});
 const lines=createInterface({input:job.stdout,crlfDelay:Infinity});
 const item=active={busy:true,started:Date.now(),reason:'',answer:''};
 const send=msg=>{if(job.stdin.writable)job.stdin.write(JSON.stringify(msg)+'\n')};
 const timer=setTimeout(()=>item.protocol.cancel('TIMEOUT'),600000);
 item.protocol=sessionProtocol({task,folder},send,(reason,answer)=>{
  clearTimeout(timer);item.busy=false;item.answer=answer;item.reason=reason;item.end=Date.now();
  lines.close();job.stdin.end();
  const close=setTimeout(()=>{if(job.exitCode===null&&job.signalCode===null)job.kill()},800);close.unref();
 });
 const stop=()=>item.protocol.stop('NATIVE_FAILED');
 // 'close' runs after stdout has drained. 'exit' could discard the last reply.
 job.on('error',stop);job.stdin.on('error',stop);lines.on('error',stop);job.on('close',stop);
 lines.on('line',text=>{let msg;try{msg=JSON.parse(text)}catch{return}item.protocol.accept(msg)});
 return taskStatus();
}
export function taskStatus(){
 if(!active)return {status:'idle',busy:false};
 const {started,busy,end,reason,answer,protocol}=active;
 return {busy,elapsed:(end||Date.now())-started,reason,answer,status:busy?protocol.status():reason?'stopped':'complete'};
}
export function cancelTask(){
 if(active?.busy)active.protocol.cancel();
 return taskStatus();
}

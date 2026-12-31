// Local, read-only worker for Codex 用量表. STDIN/STDOUT is private to the window.
import fs from 'node:fs';
import {createHash} from 'node:crypto';
import {blank,observe,childSummary,details} from './details.mjs';
import {sessionView,childView} from './session-data.mjs';
import path from 'node:path';
import {zstdDecompressSync} from 'node:zlib';
import {DatabaseSync} from 'node:sqlite';
import {createInterface} from 'node:readline';
import {pathToFileURL} from 'node:url';
import {cacheRate, parseLocalTokenUsageEvent, parseResponseUsage, reconcile, outputRate, localDateKey, MIN_SPEED_SAMPLE_MS} from './usage-core.mjs';

const home=path.resolve(process.env.CODEX_HOME || path.join(process.env.USERPROFILE||process.env.HOME,'.codex'));
const exact=process.env.CODEX_THREAD_ID || '';
const dayStart=now=>new Date(now).setHours(0,0,0,0);
const pad=n=>String(n).padStart(2,'0');
const hhmmss=t=>{const d=new Date(t);return [d.getHours(),d.getMinutes(),d.getSeconds()].map(pad).join(':')};
const stamp=t=>localDateKey(t).slice(5)+' '+hhmmss(t).slice(0,5);
const integer=n=>Number.isSafeInteger(n)&&n>=0?n:null;
const field=(obj,a,b)=>integer(obj?.[a]??obj?.[b]);
const round=n=>Number.isFinite(n)?Math.round(n*100)/100:null;
const fail=code=>{throw new Error(code)};
const stores=new Map(), roots=new Map(), ids=new Map();
export {dbFor,approvedFile,catalog,queryStarts};
let idNext=0;
const tokenFor=id=>{if(!ids.has(id))ids.set(id,'t'+(++idNext));return ids.get(id)};
function dbFor(name){
  const p=path.join(home,name+'.sqlite');
  if(!fs.existsSync(p)) return null;
  const db=new DatabaseSync(p,{readOnly:true,allowExtension:false,timeout:250});
  db.exec('PRAGMA query_only=ON; PRAGMA trusted_schema=OFF;');
  return db;
}
function approvedFile(file) {
  if(!file||!path.isAbsolute(file))return null;
  const cleaned=path.normalize(file.replace(/^\\\\\?\\/,''));
  if(!/^rollout-[0-9a-fT-]+\.jsonl(?:\.zst)?$/i.test(path.basename(cleaned)))return null;
  for(const folder of ['sessions','archived_sessions']){
    const dir=path.join(home,folder);
    const rel=path.relative(dir,cleaned);
    if(!rel||rel.startsWith('..')||path.isAbsolute(rel))continue;
    if(!roots.has(dir))roots.set(dir,fs.realpathSync.native(dir));
    for(const choice of [cleaned,cleaned.endsWith('.zst')?cleaned.slice(0,-4):cleaned+'.zst']){
      if(!fs.existsSync(choice))continue;
      const real=fs.realpathSync.native(choice), under=path.relative(roots.get(dir),real);
      if(!under.startsWith('..')&&!path.isAbsolute(under))return real;
    }
  }
  return null;
}
function catalog(mode,now){
  const db=dbFor('state_5'); if(!db) fail('NO_INDEX');
  let th;
  try{
    // Keep account-specific fields inside the database. Never return them to the client.
    if(mode==='current'&&!exact)fail('NO_THREAD');
    // Older unscoped records must neither block nor join an identified desktop profile.
    const anchor=exact||db.prepare("SELECT id FROM threads WHERE creator_account_id IS NOT NULL AND creator_user_id IS NOT NULL AND archived=0 AND source IN ('vscode','cli','appServer') ORDER BY updated_at_ms DESC LIMIT 1").get()?.id;
    if(!anchor)fail('NO_THREAD');
    if(!exact&&db.prepare('SELECT 1 FROM threads WHERE creator_account_id IS NOT NULL AND creator_user_id IS NOT NULL GROUP BY creator_account_id,creator_user_id LIMIT 1 OFFSET 1').get())fail('MULTI_SCOPE');
    const sql='SELECT t.id,t.rollout_path,t.updated_at_ms,t.created_at_ms,t.model,t.source FROM threads t JOIN threads a ON a.id=? AND t.creator_account_id IS a.creator_account_id AND t.creator_user_id IS a.creator_user_id WHERE ';
    if(mode.startsWith('view:')){
      const digest=mode.substring(5);
      if(!/^[0-9a-f]{64}$/.test(digest))fail('NO_THREAD');
      // The title never leaves this process. A digest is compared against the
      // accessibility document name. Do not guess based on usage or recency.
      const visible=db.prepare("SELECT t.id,t.name,t.title FROM threads t JOIN threads a ON a.id=? AND t.creator_account_id IS a.creator_account_id AND t.creator_user_id IS a.creator_user_id WHERE t.archived=0 AND t.source IN ('vscode','cli','appServer')").all(anchor);
      const matches=visible.filter(r=>[r.name,r.title].some(n=>n&&createHash('sha256').update(n.trim().replace(/\s+/gu,' ')).digest('hex')===digest));
      if(matches.length!==1)fail('NO_THREAD');
      const chosen=db.prepare(sql+'t.id=?').get(anchor,matches[0].id);
      if(!chosen)fail('NO_THREAD');
      return {files:[chosen],scope:'displayed',children:childSummary(db,chosen.id)};
    }
    const byId=id=>db.prepare(sql+'t.id=?').get(anchor,id);
    const selected=mode==='current'?exact:mode.startsWith('t')&&mode!=='today'?[...ids].find(x=>x[1]===mode)?.[0]:null;
    const explicit=selected?byId(selected):null;
    if(mode!=='auto'&&mode!=='today'&&!explicit)fail('NO_THREAD');
    const rows=db.prepare(sql+"t.archived=0 AND t.source IN ('vscode','cli','appServer') ORDER BY t.updated_at_ms DESC LIMIT 32").all(anchor);
    if(explicit&&!rows.some(r=>r.id===selected))rows.push(explicit);
    try{
      th=dbFor('thread_history_1');
      const start=th?.prepare('SELECT max(started_at) AS ts FROM thread_turns WHERE thread_id=?');
      for(const row of rows){const s=start?.get(row.id)?.ts;row.started=s?s*1000:row.created_at_ms}
    }catch{}finally{th?.close()}
    rows.sort((a,b)=>(b.started||b.created_at_ms)-(a.started||a.created_at_ms));
    const list=rows.map(r=>({key:tokenFor(r.id),label:stamp(r.started||r.created_at_ms)+'   '+String(r.model||'Codex').replace(/[^a-zA-Z0-9 ._-]/g,'').slice(0,26)+'   · '+r.id.slice(-4)}));
    const picked=explicit||rows[0];
    const daily=mode==='today';
    const files=daily?db.prepare(sql+'(t.updated_at_ms>=? OR t.created_at_ms>=?)').all(anchor,dayStart(now),dayStart(now)):picked?[picked]:[];
    if(!daily&&!files.length)fail('NO_THREAD');
    return {list,files,key:daily?'today':tokenFor(picked.id),children:daily?null:childSummary(db,picked.id),scope:daily?'today':mode==='current'?'current':mode==='auto'?'auto':'selected'};
  }finally{db.close()}
}
export function fresh(id){return {id,stats:blank(),offset:0,turn:'legacy',start:0,prev:0,lastCumulative:null,events:[],pending:false,broken:0,foreign:false,anchor:0,dropSnapshot:false}}
function tag(s){return /"type"\s*:\s*"([^"]+)"/.exec(s)?.[1]}
export function lineEvent(state,bytes){
  // Only the prefix of non-usage lines is decoded. No message or tool text is kept.
  // The envelope keys and item types are ASCII. Do not decode arbitrary message bodies.
  const head=bytes.toString('latin1',0,Math.min(bytes.length,360));
  const type=tag(head);
  if(type!=='event_msg'&&type!=='response_item'&&type!=='token_usage_record'&&type!=='compacted')return;
  const part=head.slice(head.indexOf('"payload"')+9);
  const kind=tag(part);
  if(type==='response_item'&&kind!=='function_call'&&kind!=='custom_tool_call'&&kind!=='message'&&!kind?.endsWith('_output'))return;
  if(type==='event_msg'&&kind==='item_completed'&&!/CommandExecution|FileChange|McpToolCall|ImageView|Extension/.test(part))return;
  const at=Date.parse(/"timestamp"\s*:\s*"([^"]+)"/.exec(head)?.[1]);
  if(!Number.isFinite(at))return;
  if(type==='event_msg'&&kind==='thread_settings_applied'){
    try{
      const s=JSON.parse(bytes).payload.thread_settings;
      if(/^[a-zA-Z0-9_. -]{2,68}$/.test(s?.model||''))state.requested=s.model;
      state.fast=s?.service_tier==='priority';
    }catch{}
  }
  if(type==='event_msg'&&kind==='task_complete'&&!state.foreign){
    const endText=bytes.subarray(-1200).toString('utf8');
    const t=/"time_to_first_token_ms"\s*:\s*(\d+)/.exec(endText);
    const first=state.turnFirst;
    if(first&&t&&first.turn===state.turn)first.ttft=+t[1];
    state.turnFirst=null;
  }
  if(type==='event_msg'&&!state.foreign&&(kind==='error'||kind==='stream_error')){
    (state.issues??=[]).push({at,model:state.stats.model,kind:kind==='stream_error'?'retry':'error'});
    if(kind==='stream_error')state.pendingRetries=(state.pendingRetries||0)+1;
  }
  if(!state.foreign||kind==='task_started')observe(state.stats,type,kind,at,bytes,part);
  if(type==='response_item'){
    if((kind==='message'&&/"role"\s*:\s*"(user|developer)"/.test(part.slice(0,125)))||kind?.endsWith('_output'))state.start=at;
    if(kind==='function_call'||kind==='custom_tool_call')state.pending=true;
    return;
  }
  if(type==='event_msg'&&['task_complete','turn_aborted'].includes(kind)){state.start=0;state.pending=false;state.busy=false;return}
  if(type==='event_msg'&&kind==='task_started'){
    let q;try{q=JSON.parse(bytes).payload}catch{state.broken++;return}
    state.turn=q.turn_id||q.turnId||String(at);state.turnFirst=null;state.pendingRetries=0;state.start=at;state.anchor=at;state.pending=false;state.foreign=false;state.dropSnapshot=false;state.busy=true;return;
  }
  if(type!=='token_usage_record'&&!(type==='event_msg'&&kind==='token_count'))return;
  const line=bytes.toString('utf8');
  if(type==='token_usage_record'){
    let parsed;try{parsed=JSON.parse(line)}catch{state.broken++;return}
    const r=parseResponseUsage(line,parsed);
    if(!r){state.broken++;return}
    if(r.threadId&&r.threadId!==state.id){state.foreign=true;state.dropSnapshot=true;return}
    state.foreign=false;
    const p=parsed.payload;
    const u=p.usage;
    const t=r.turnId||state.turn;
    state.turn=t;
    const model=typeof p.model==='string'&&/^[a-zA-Z0-9._ -]{1,72}$/.test(p.model)?p.model:'';
    state.stats.model=model;
    const event={kind:'record',key:r.key,at,turn:t,model,total:r.total,input:field(u,'input_tokens','inputTokens'),cached:field(u,'cached_input_tokens','cachedInputTokens'),output:r.outputTokens,reasoning:r.reasoningOutputTokens,
      begin:state.start,after:Math.max(state.prev,state.anchor),eligible:true};
    event.requested=state.requested||'';event.fast=p.service_tier!=null?p.service_tier==='priority':!!state.fast;
    event.cacheWrite=field(u,'cache_write_input_tokens','cacheWriteInputTokens')||0;
    event.retries=state.pendingRetries||0;state.pendingRetries=0;
    if(!state.turnFirst)state.turnFirst=event;
    state.events.push(event);state.prev=at;state.start=0;state.pending=false;state.dropSnapshot=false;
    return;
  }
  const v=parseLocalTokenUsageEvent(line);
  if(!v){if(!line.includes('"info":null')){try{JSON.parse(line)}catch{state.broken++}}return}
  if(v.totalTokens!==null&&v.totalTokens===state.lastCumulative)return;
  state.lastCumulative=v.totalTokens;
  if(state.foreign||state.dropSnapshot)return;
  const match=state.events.at(-1);
  const paired=match?.kind==='record'&&match.total===v.tokens;
  state.events.push({kind:'snapshot',at,turn:state.turn,key:v.identity,total:v.tokens,input:v.inputTokens,cached:v.cachedInputTokens,
    output:v.outputTokens,reasoning:v.reasoningOutputTokens,cumulative:v.totalTokens,begin:state.start,after:Math.max(state.prev,state.anchor),eligible:!state.pending&&!paired,retries:state.pendingRetries||0});
  if(!paired)state.pendingRetries=0;
  if(!paired){state.start=0;state.pending=false;state.prev=at}
}
// Very large lines usually contain an image or the output of a tool. Keep the envelope
// and timing suffix only. Carrying the entire prefix across each block is quadratic.
function carry(left,right){
  if(left.length+right.length<=65536)return Buffer.concat([left,right]);
  let prefix=left.length>=1024?left.subarray(0,1024):Buffer.concat([left,right.subarray(0,1024-left.length)]);
  const begin=prefix.toString('latin1');
  if(!/"type"\s*:\s*"(?:response_item|session_meta|turn_context|compacted|event_msg)"/.test(begin)||
     /"type"\s*:\s*"(?:thread_settings_applied|token_count|task_started)"/.test(begin))return Buffer.concat([left,right]);
  const suffix=right.length>=1536?right.subarray(-1536):Buffer.concat([left.subarray(-(1536-right.length)),right]);
  return Buffer.concat([prefix,suffix]);
}
function consume(state,chunk,tail){
  let pos=0,end;
  while((end=chunk.indexOf(10,pos))!==-1){
    let line=chunk.subarray(pos,end);
    const hasTail=tail.length>0;
    if(hasTail){line=carry(tail,line);tail=Buffer.alloc(0)}
    // Oversize non-statistical items (images, tool results) can be discarded once classified.
    if(line.length)lineEvent(state,line);
    state.offset+=end-pos+1;
    pos=end+1;
  }
  const rest=chunk.subarray(pos);
  return rest.length||tail.length?carry(tail,rest):Buffer.alloc(0);
}
export function readFileEvents(file,id,cache=stores){
  const stat=fs.statSync(file);
  let s=cache.get(file);
  if(!s||s.id!==id||s.ino!==stat.ino||s.lastSize>stat.size||s.compressed&&s.lastSize!==stat.size||(s.lastSize===stat.size&&s.mtime!==stat.mtimeMs&&s.offset===stat.size)){
    s=fresh(id);s.ino=stat.ino;cache.set(file,s);
  }
  if(s.offset===stat.size){s.lastSize=stat.size;s.mtime=stat.mtimeMs;return s}
  const initial=s.offset;
  let split=initial;
  if(file.endsWith('.zst')){
    const data=zstdDecompressSync(fs.readFileSync(file),{maxOutputLength:536870912});
    const tail=consume(s,data,Buffer.alloc(0));if(tail.length)lineEvent(s,tail);
    s.offset=stat.size;s.compressed=true;
  }else{
    const fd=fs.openSync(file,'r');
    try{
      let tail=Buffer.alloc(0),cursor=initial;
      const chunk=Buffer.allocUnsafe(Math.min(1048576,stat.size-initial));
      while(cursor<stat.size){
        const n=fs.readSync(fd,chunk,0,Math.min(chunk.length,stat.size-cursor),cursor);
        if(!n)break;
        const block=chunk.subarray(0,n);
        const end=block.lastIndexOf(10);
        if(end>=0)split=cursor+end+1;
        tail=consume(s,block,tail);
        cursor+=n;
      }
      // An in-progress last line is retried on the next pass, including a split UTF-8 sequence.
      s.offset=split;
    }catch(err){cache.delete(file);throw err}finally{fs.closeSync(fd)}
  }
  s.lastSize=stat.size;s.mtime=stat.mtimeMs;return s;
}
export function rowsFrom(state,now,cutoff=0){
  const {turns}=reconcile([state],0,now,()=>{});
  return [...turns.values()].flat().filter(e=>e.at>=cutoff).sort((a,b)=>a.at-b.at);
}
function queryStarts(db,id,lower,upper){
  if(!db)return [];
  try{
    return db.prepare("SELECT round(ts*1000+ts_nanos/1000000.0) AS t FROM logs WHERE thread_id=? AND ts>=? AND ts<=? AND target='feedback_tags' AND instr(feedback_log_body,'responses_websocket.stream_request')>0 ORDER BY ts,ts_nanos").all(id,Math.floor(lower/1000),Math.ceil(upper/1000)).map(r=>r.t);
  }catch{return []}
}
export function getSamples(rows,starts){
  const samples=[];
  let idx=0,previous=0;
  for(const e of rows){
    const lower=Math.max(e.after||0,previous);
    previous=e.at;
    if(!e.output||!e.eligible)continue;
    const earliest=Math.max(lower,e.begin||0,e.at-15*60*1000);
    while(idx<starts.length&&starts[idx]<earliest)idx++;
    let start=0,count=0;
    while(idx<starts.length&&starts[idx]<=e.at){start=starts[idx++];count++}
    // Avoid guessing which retry or overlapping call paid for this response.
    if(count>1)continue;
    if(!count)start=e.begin;
    if(!start||start<earliest||start>=e.at||e.at-start<MIN_SPEED_SAMPLE_MS)continue;
    const duration=e.at-start;
    samples.push({at:e.at,start,tokens:e.output,ms:duration,estimated:!count,rate:round(e.output*1000/duration)});
  }
  return samples;
}
export function summarize(groups,clock){
  let total=0,input=0,cached=0,output=0,reasoning=0,requests=0,complete=true,cacheKnown=true,calls=0,latest=0;
  const candidates=[];
  for(const g of groups){
    const {id,rows}=g;
    if(!rows.length)continue;
    calls++;
    for(const r of rows){
      total+=r.total; input+=r.input??0;cached+=r.cached??0;output+=r.output??0;reasoning+=r.reasoning??0; requests++;
      if(r.input==null||r.output==null)complete=false;
      if(r.input==null||r.cached==null||r.cached>r.input)cacheKnown=false;
      latest=Math.max(latest,r.at);
    }
    const recent=rows.slice(-36);
    const starts=clock(id,recent[0].at-900000,recent.at(-1).at);
    candidates.push(...getSamples(recent,starts).slice(-18));
  }
  const sorted=candidates.sort((a,b)=>a.at-b.at).slice(-18),samples=sorted.slice(-8);
  // Concatenating request durations gives a weighted mean even for concurrent chats.
  let elapsed=0;
  const speed=outputRate(samples.map(s=>({tokens:s.tokens,ranges:[[elapsed,elapsed+=s.ms]]})));
  const rate=cacheKnown?cacheRate({inputTokens:input,cachedInputTokens:cached}):null;
  return {total,input:complete?input:null,cached:cacheKnown?cached:null,output:complete?output:null,reasoning,
    hit:round(rate),speed:round(speed.rate),samples:samples.length,sampleTokens:speed.tokens,durationMs:speed.durationMs,
    mode:!samples.length?'none':samples.some(s=>s.estimated)?'estimated':'request',history:sorted.map(s=>s.rate),
    requests,chats:calls,updated:latest?hhmmss(latest):null,speedAt:samples.length?hhmmss(samples.at(-1).at):null};
}
const agentRows=new Map();
function childVolumes(id,now){
  let db;const views=[];
  try{
    db=dbFor('state_5'); if(!db)return [];
    const subs=db.prepare("WITH RECURSIVE subs(id) AS (SELECT child_thread_id FROM thread_spawn_edges WHERE parent_thread_id=? UNION SELECT s.child_thread_id FROM thread_spawn_edges s JOIN subs ON subs.id=s.parent_thread_id) SELECT c.id,c.rollout_path FROM subs JOIN threads c ON c.id=subs.id JOIN threads p ON p.id=? AND p.creator_account_id IS c.creator_account_id AND p.creator_user_id IS c.creator_user_id WHERE c.id<>p.id").all(id,id);
    for(const child of subs)try{
      const file=approvedFile(child.rollout_path);if(!file)continue;
      const stat=fs.statSync(file);
      const key=child.id+":"+stat.ino+":"+stat.size+":"+stat.mtimeMs;
      let data=agentRows.get(key);
      if(!data){
        const st=readFileEvents(file,child.id,new Map());
        data=childView(rowsFrom(st,now),st.stats);
        if(agentRows.size>=512)agentRows.delete(agentRows.keys().next().value);
        if(st.offset===stat.size)agentRows.set(key,data);
      }
      views.push(data);
    }catch{}
  }catch{}finally{db?.close()}
  return views;
}
export function snapshot(mode='auto',ui=false,includeAgents=false){
  const now=Date.now();
  const {list,files,key,scope,children}=catalog(mode,now);
  const groups=[],seenPaths=new Set();let missing=0,damaged=0;
  for(const row of files){
    try{
      const file=approvedFile(row.rollout_path);
      if(!file){missing++;continue}
      if(seenPaths.has(file))continue;
      seenPaths.add(file);
      const s=readFileEvents(file,row.id);
      const rows=rowsFrom(s,now,mode==='today'?dayStart(now):0);
      damaged+=s.broken;groups.push({id:row.id,rows,stats:s.stats,busy:!!s.busy&&now-Math.max(s.anchor,s.prev||0)<900000});
    }catch{missing++}
  }
  if(!groups.length&&missing)fail('UNREADABLE');
  let db=null,summary;
  try{db=dbFor('logs_2')}catch{}
  try{
    const single=mode!=='today'&&groups.length===1?groups[0]:null;
    const times=single?.rows.length?queryStarts(db,single.id,single.rows[0].at-900000,single.rows.at(-1).at):null;
    summary=summarize(groups,(id,lower,upper)=>times||queryStarts(db,id,lower,upper));
    if(mode!=='today'&&groups.length===1){
      const g=groups[0],rows=g.rows;
      const samples=getSamples(rows,times||[]);
      summary.detail=details(g.stats,rows,samples,children,now);summary.busy=g.busy;
      if(mode.startsWith('view:')){
        const agents=includeAgents&&children?.count?childVolumes(g.id,now):[];
        summary.session=sessionView(summary.detail,summary,rows,samples,agents);
      }
    }
  }finally{db?.close()}
  const out={ok:true,scope,asOf:hhmmss(now),date:localDateKey(now),...summary,missing,damaged};
  if(ui)Object.assign(out,{list,key});
  else delete out.history;
  return out;
}
function report(mode,ui=false,agents=false){
  try{return snapshot(mode,ui,agents)}
  catch(err){const code=['NO_INDEX','NO_THREAD','MULTI_SCOPE','UNREADABLE'].includes(err?.message)?err.message:'READ_ERROR';return {ok:false,error:code}}
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
  if(process.argv.includes('--inline')){
    const input=createInterface({input:process.stdin,crlfDelay:Infinity});
    for await(const raw of input){
      const cmd=raw.replace(/^\uFEFF/,'').trim();
      if(cmd==='quit')break;
      if(!/^(?:view|detail):[a-f0-9]{64}$/.test(cmd)){console.log('{"ok":false,"error":"COMMAND"}');continue}
      const data=report(cmd.replace(/^detail:/,'view:'),false,cmd.startsWith('detail:'));
      // Return only numerical session metrics. Keep the live working set small.
      if(stores.size>6)stores.delete(stores.keys().next().value);
      console.log(JSON.stringify(data));
    }
  }else{
    const data=report(process.argv.includes('--today')?'today':process.argv.includes('--current')?'current':'auto');
    console.log(JSON.stringify(data));if(!data.ok)process.exitCode=2;
  }
}

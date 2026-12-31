// Fictional input for the official component. Nothing is read from a user profile.
import {pathToFileURL} from 'node:url';
import {join} from 'node:path';
import {mkdtempSync,mkdirSync,writeFileSync} from 'node:fs';
import {DatabaseSync} from 'node:sqlite';
if(process.argv.includes('--dashboard')){
 const folder=mkdtempSync(join(process.cwd(),'demo-'));
 mkdirSync(join(folder,'sessions'));
 const db=new DatabaseSync(join(folder,'state_5.sqlite')),now=Date.now();
 const file=join(folder,'sessions','rollout-2000-01-01T00-00-00-0001.jsonl');
 db.exec('create table threads(id text, title text, name text, cwd text, rollout_path text, source text, model text, tokens_used integer, archived integer,creator_account_id text,creator_user_id text,created_at_ms integer,updated_at_ms integer)');
 db.prepare('insert into threads values (?,?,?,?,?,?,?,?,?,?,?,?,?)').run('demo','Demo',null,'demo',file,'appServer','gpt-6.2-sol',3300,0,'fixture','fixture',now-9000000,now);
 db.close();
 const entry=(time,type,payload)=>JSON.stringify({timestamp:new Date(time).toISOString(),type,payload});
 const usage=(id,time)=>entry(time,'token_usage_record',{thread_id:'demo',turn_id:'turn',model:'gpt-6.2-sol',response_id:id,usage:{input_tokens:1000,cached_input_tokens:750,output_tokens:100,total_tokens:1100}});
 const start=1000*Math.floor((now-3600000)/1000);
 writeFileSync(file,[usage('first',start-1),usage('second',start),usage('third',now)].join('\n')+'\n');
 const rate=entry(now,'event_msg',{type:'token_count',info:null,rate_limits:{limit_id:'codex',secondary:{window_minutes:10080,resets_at:start/1000+7*86400}}});
 writeFileSync(join(folder,'boundary.txt'),rate+'\n');
 writeFileSync(join(folder,'more.txt'),usage('fourth',now+1)+'\n');
 console.log(folder);
 process.exit(0);
}
const {sessionView}=await import(pathToFileURL(join(process.argv[2],'session-data.mjs')));
const rows=Array.from({length:14},(_,i)=>({at:Date.UTC(2024,0,1,4,4,0)+i*17000,model:i<5?'gpt-6.2-sol':'gpt-6.3-astra',input:10000+i*900,output:140+i*19,reasoning:22+i*3,cached:[7800,10000,9100,11700,12400,1200,13700,15500,14200,15320,16800,17000,18500,19900][i],ttft:i%3===1?1890+50*i:null,total:10140+919*i}));
const rates=[36,48,43,46,33,13,41,35,44,46,32,55,48,50];
const samples=rows.map((row,i)=>({tokens:row.output,ms:Math.round(1000*row.output/rates[i]),rate:rates[i],at:row.at}));
const sum=key=>rows.reduce((s,r)=>s+r[key],0);
const input=sum('input'),cached=sum('cached'),out=sum('output');
const sample=sessionView({turns:5,calls:12,failures:0,retries:1,model:'gpt-6.3-astra',speedAvg:39.4,peak:55,latest:50,modelMs:samples.reduce((s,r)=>s+r.ms,0),toolMs:32000},{total:input+out,input,cached,output:out,reasoning:sum('reasoning'),requests:14,hit:cached*100/input},rows,samples,[{telemetry:{totalTokens:12457,inputTokens:1870,cacheReadTokens:9230,requestCount:3,toolCount:1},costUsd:.07}]);
console.log(JSON.stringify(sample));

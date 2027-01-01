// Fictional input for the official component. Nothing is read from a user profile.
import {pathToFileURL} from 'node:url';
import {join} from 'node:path';
import {mkdtempSync,mkdirSync,writeFileSync} from 'node:fs';
import {DatabaseSync} from 'node:sqlite';
// A tiny local document with the same body text as the flat preview fixture.
// Named paragraph styles let the real DOCX renderer build a two-level outline.
function outlineDocument(zip){
 const w='http://schemas.openxmlformats.org/wordprocessingml/2006/main';
 const rel='http://schemas.openxmlformats.org/officeDocument/2006/relationships/';
 const link=(type,target)=>'<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="'+rel+type+'" Target="'+target+'"/></Relationships>';
 const para=(text,depth)=>'<w:p>'+(depth?'<w:pPr><w:pStyle w:val="Heading'+depth+'"/><w:outlineLvl w:val="'+(depth-1)+'"/></w:pPr>':'')+'<w:r><w:t>'+text+'</w:t></w:r></w:p>';
 const style=n=>'<w:style w:type="paragraph" w:styleId="Heading'+n+'"><w:name w:val="Heading '+n+'"/><w:basedOn w:val="Normal"/><w:pPr><w:outlineLvl w:val="'+(n-1)+'"/></w:pPr><w:rPr><w:b/><w:sz w:val="'+(n===1?32:26)+'"/></w:rPr></w:style>';
 return zip({
  '[Content_Types].xml':'<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/><Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/></Types>',
  '_rels/.rels':link('officeDocument','word/document.xml'),
  'word/_rels/document.xml.rels':link('styles','styles.xml'),
  'word/styles.xml':'<w:styles xmlns:w="'+w+'"><w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/></w:style>'+style(1)+style(2)+'</w:styles>',
  'word/document.xml':'<w:document xmlns:w="'+w+'"><w:body>'+para('Preview overview',1)+para('Document preview test')+para('Sample details',2)+para('Only fictional content.')+'<w:sectPr><w:pgSz w:w="11906" w:h="16838"/></w:sectPr></w:body></w:document>'
 });
}
if(process.argv.includes('--dashboard')){
 const folder=mkdtempSync(join(process.cwd(),'demo-'));
 mkdirSync(join(folder,'sessions'));
 const db=new DatabaseSync(join(folder,'state_5.sqlite')),now=Date.now();
 const file=join(folder,'sessions','rollout-2000-01-01T00-00-00-0001.jsonl');
 const project=process.argv.includes('--suite')?join('fixture-workspaces','星图实验室'):'demo';
 const schema='create table threads(id text, title text, name text, cwd text, rollout_path text, source text, model text, tokens_used integer, archived integer,creator_account_id text,creator_user_id text,created_at_ms integer,updated_at_ms integer)';
 db.exec(schema);
 db.prepare('insert into threads values (?,?,?,?,?,?,?,?,?,?,?,?,?)').run('demo','Demo',null,project,file,'appServer','gpt-6.2-sol',3300,0,'fixture','fixture',now-9000000,now);
 db.close();
 const entry=(time,type,payload)=>JSON.stringify({timestamp:new Date(time).toISOString(),type,payload});
 const usage=(id,time,turnId='turn')=>entry(time,'token_usage_record',{thread_id:'demo',turn_id:turnId,model:'gpt-6.2-sol',response_id:id,usage:{input_tokens:1000,cached_input_tokens:750,output_tokens:100,total_tokens:1100}});
 const start=1000*Math.floor((now-3600000)/1000);
 writeFileSync(file,[usage('first',start-1),usage('second',start),usage('third',now)].join('\n')+'\n');
 const rate=entry(now,'event_msg',{type:'token_count',info:null,rate_limits:{limit_id:'codex',secondary:{window_minutes:10080,resets_at:start/1000+7*86400}}});
 writeFileSync(join(folder,'boundary.txt'),rate+'\n');
 writeFileSync(join(folder,'more.txt'),usage('fourth',now+1)+'\n');
 if(process.argv.includes('--suite')){
  const {zip}=await import('./office-demo.mjs');
  writeFileSync(join(folder,'sample.docx'),outlineDocument(zip));
  writeFileSync(join(folder,'sample.csv'),'Key,Value\n'+Array.from({length:75},(_,i)=>'Sample-'+(i+1)+','+i).join('\n'));
  const event=(offset,type,details={})=>entry(now+offset,'event_msg',{type,...details});
  // Both samples refer to the same two *active* periods. The earlier reading
  // has no token delta and must not add another model request.
  const limits=(short,week)=>({
   limit_id:'codex',plan_type:'pro',
   primary:{used_percent:short,window_minutes:300,resets_at:Math.floor(now/1000)+12000},
   secondary:{used_percent:week,window_minutes:10080,resets_at:start/1000+604800},
   email:'fixture-only@example.invalid',account_id:'TEST-ACCOUNT-NOT-FOR-DISPLAY'
  });
  const demo=[
   event(-900000,'token_count',{info:null,rate_limits:limits(16,38)}),
   event(-18000,'task_started',{turn_id:'round-one'}),
   event(-17900,'user_message',{message:'比较两种实现的运行时间'}),
   entry(now-17500,'response_item',{type:'function_call',call_id:'first-plan',name:'update_plan',arguments:JSON.stringify({plan:[{step:'Review the input files',status:'completed'},{step:'Compare both results',status:'in_progress'}]})}),
   // A request alone does not establish execution or completion. Pair both
   // receipts with the original call so it remains one step in the trace.
   event(-17400,'item_started',{turn_id:'round-one',item:{id:'first-plan',type:'DynamicToolCall',status:'in_progress'}}),
   event(-17000,'item_completed',{turn_id:'round-one',item:{id:'first-plan',type:'DynamicToolCall',status:'completed',started_at_ms:now-17400,completed_at_ms:now-17000}}),
   // A historical command string, never executed. Only command-enabled
   // searches should be able to return this unique match.
   event(-16600,'item_started',{turn_id:'round-one',item:{id:'example-action',type:'CommandExecution',status:'in_progress'}}),
   event(-16300,'item_completed',{turn_id:'round-one',item:{id:'example-action',type:'CommandExecution',command:'Write-Output SAMPLE-ACTION-204',status:'completed',exit_code:0,started_at_ms:now-16600,completed_at_ms:now-16300}}),
   usage('one',now-15200,'round-one'),event(-15100,'agent_message',{message:'已核对两组输入，范围一致。',phase:'commentary'}),
   event(-12000,'agent_message',{message:'两组数据可以直接比较。下面按相同样本统计。',phase:'final_answer'}),
   event(-11700,'task_complete'),event(-11000,'task_started',{turn_id:'round-two'}),
   entry(now-10900,'response_item',{type:'message',role:'user',content:[{type:'input_text',text:'把结果按模型整理，再补一张对照表。'}]}),
   event(-10700,'item_completed',{item:{type:'UserMessage',content:[{type:'text',text:'把结果按模型整理，再补一张对照表。'}]}}),
   // Keep one unacknowledged request beside one genuinely running tool.
   entry(now-8400,'response_item',{type:'function_call',call_id:'unconfirmed-plan',name:'update_plan',arguments:JSON.stringify({plan:[{step:'提取用量记录',status:'completed'},{step:'按模型汇总',status:'completed'},{step:'复核对照表',status:'in_progress'}]})}),
   event(-8200,'item_started',{turn_id:'round-two',item:{id:'second-running',type:'CommandExecution',status:'in_progress'}}),
   usage('two',now-910,'round-two'),event(-846,'item_completed',{item:{type:'AgentMessage',content:[{type:'Text',text:'已完成分组，正在逐项核对。'}],phase:'commentary'}}),
   entry(now-840,'response_item',{type:'message',role:'assistant',phase:'commentary',content:[{type:'output_text',text:'已完成分组，正在逐项核对。'}]}),
   event(-720,'token_count',{info:{model_context_window:100000,last_token_usage:{total_tokens:28470,input_tokens:27470,output_tokens:1000,cached_input_tokens:26000}},rate_limits:limits(24,45)})
  ];
  writeFileSync(file,demo.join('\n')+'\n');
  // Each case has its own synthetic index and rollout. Switch the isolated
  // test process between them so no live state or mocked renderer is needed.
  function quotaCase(name,readings){
   const home=join(folder,name),dir=join(home,'sessions');
   mkdirSync(dir,{recursive:true});
   const path=join(dir,'rollout-2000-01-01T00-00-00-0900.jsonl');
   const index=new DatabaseSync(join(home,'state_5.sqlite'));
   try{
    index.exec(schema);
    index.prepare('insert into threads values (?,?,?,?,?,?,?,?,?,?,?,?,?)').run('demo','Demo',null,project,path,'appServer','gpt-6.2-sol',2200,0,'fictional-'+name,'fixture',now-1800000,now);
   }finally{index.close()}
   const lines=[event(-1680000,'task_started',{turn_id:'turn'}),
    usage('sample-a',now-1320000),usage('sample-b',now-640000),
    ...readings.map(([offset,rate_limits])=>event(offset,'token_count',{info:null,rate_limits}))];
   lines.sort((a,b)=>JSON.parse(a).timestamp.localeCompare(JSON.parse(b).timestamp));
   writeFileSync(path,lines.join('\n')+'\n');
  }
  const maximum=(weekly,short)=>({...limits(short,weekly),plan_type:'pro_max'});
  const weekOnly=weekly=>({...maximum(weekly,0),primary:null});
  // The older Pro reading and the other pool have a live short period. Even
  // the latest Max reading includes one. Only the real weekly 62.5% belongs.
  quotaCase('weekly-residual',[
   [-1500000,limits(16,19)],
   [-1200000,maximum(26,77)],
   [-180000,{...limits(92,0),limit_id:'codex-extra',secondary:null}],
   [-800,maximum(37.5,91)]
  ]);
  quotaCase('weekly-only',[[-1200000,weekOnly(26)],[-800,weekOnly(37.5)]]);
  quotaCase('weekly-expired',[[-90000,{...maximum(37.5,91),
   secondary:{window_minutes:10080,used_percent:37.5,resets_at:Math.floor(now/1000)-60}}]]);
  quotaCase('weekly-unobserved',[]);
  if(process.argv.includes('--peer')){
   const more=new DatabaseSync(join(folder,'state_5.sqlite'));
   writeFileSync(join(folder,'theme.css'),'h2 { color: rgb(31, 107, 210); }');
   writeFileSync(join(folder,'marker.png'),Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=','base64'));
   writeFileSync(join(folder,'preview.html'),'<link rel="stylesheet" href="theme.css"><h2>Sample heading</h2><p style="padding: 11px">Local resource example</p><img src="marker.png" alt="one pixel"><img src="https://example.invalid/remote.png"><script>window.exposed=1</script>');
   more.exec('create table thread_spawn_edges(parent_thread_id text,child_thread_id text)');
   const add=more.prepare('insert into threads values (?,?,?,?,?,?,?,?,?,?,?,?,?)');
   for(const [index,title,status] of [[1,'绘制趋势图','task_started'],[2,'检查筛选范围','exec_approval_request'],[3,'对比读取性能','task_started'],[4,'确认输入格式','exec_approval_request'],[5,'整理使用手册','task_complete'],[6,'归档回归记录','task_complete']]){
    const id='example-'+index,local=join(folder,'sessions','rollout-2000-01-01T00-00-00-100'+index+'.jsonl');
    writeFileSync(local,[event(-60000,'task_started',{turn_id:'example'}),event(-58000,'user_message',{message:title}),event(-500,status)].join('\n')+'\n');
    add.run(id,title,null,index>4?'preview':project,local,index<3?'subagent':'appServer','gpt-6.2-sol',0,0,'fixture','fixture',now-index*70000000,now-1000*index);
    if(index<3)more.prepare('INSERT INTO thread_spawn_edges VALUES (?,?)').run('demo',id);
   }
   more.close();
   process.env.CODEX_HOME=folder;delete process.env.CODEX_THREAD_ID;
   const {makeExport,deviceAction}=await import(pathToFileURL(join(process.argv[2],'devices.mjs')));
   const peer=makeExport({items:[{kind:'usage',at:now-2000,model:'Gemini Carbon (High)',source:1,input:1420,cached:710,output:160,ms:5100}]},'pt-'+('b'.repeat(20)));
   const target=join(folder,'device-import.json');
   writeFileSync(target,JSON.stringify(peer));
   await deviceAction(join(process.cwd(),'qa-local'),'deviceImport',target,{confirmed:true});
  }
 }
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

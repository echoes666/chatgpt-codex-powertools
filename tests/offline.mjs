// Fictional source text. The test never contacts a translation provider or renames a real thread.
import assert from 'node:assert/strict';
import {pathToFileURL} from 'node:url';
import path from 'node:path';
const pkg=path.resolve(process.argv[2]);
const {languageReady,eligibleTitle,translateVisible,translateNewTitle,createTitleGate,commitTitle}=await import(pathToFileURL(path.join(pkg,'offline.mjs')));
const now=Date.now(),grant={lang:'zh-CN',since:now-5000,scope:'demo'};
let row={current:true,source:'appServer',created_at_ms:now-2000,updated_at_ms:now-1000,id:'one',title:'Fix the broken document preview',scope:'demo',archived:false,name:null};
for(const change of [{current:false},{archived:true},{source:'cli'},{created_at_ms:now-9000},{title:'New Chat'},{title:'新对话'},{title:'Fix README.md',name:'Manually edited'},{title:'sample.txt'},{title:'已经是中文标题'},{title:'A'.repeat(110)}]){
 assert.equal(eligibleTitle({...row,...change},grant),false,JSON.stringify(change));
}
assert.equal(eligibleTitle(row,grant),true);
for(const change of [{id:''},{busy:true},{name:row.title},{archived:null},{current:'unknown'}]){
 assert.equal(eligibleTitle({...row,...change},grant),false);
}
let updates=[];
const fake={lookup:()=>({...row}),stillEnabled:()=>true,rename:async(id,value,valid)=>{if(!valid())return false;updates.push([id,value]);return true},translate:async()=>({texts:['“修复文档预览”']})};
assert.equal((await translateNewTitle(grant,fake)).state,'renamed');
assert.deepEqual(updates,[['one','修复文档预览']]);
assert.equal((await translateNewTitle({...grant,scope:'other'},fake)).state,'skipped');
assert.equal((await translateNewTitle(grant,{...fake,translate:async()=>{row={...row,name:'User edit'};return {texts:['修复预览']}}})).state,'changed');
row.name=null;
let on=true;
assert.equal((await translateNewTitle(grant,{...fake,stillEnabled:()=>on,translate:async()=>{on=false;return {texts:['不应应用']}}})).state,'changed');
assert.equal(updates.length,1);
// Model the gap between the second lookup and the start of the actual write.
// No real subprocess, app-server or persistence API is used.
async function trial(scenario){
 let current={...row},enabled=true,sends=0,asks=0;
 const gate=createTitleGate(()=>{
  asks++;
  if(scenario==='unknown')return;
  if(scenario==='decline')return gate.take('@title-cancel');
  if(scenario==='revoke-at-confirm')enabled=false;
  if(scenario==='rename-at-confirm')current.name='A better name';
  gate.take('@title-commit');
  if(scenario==='stop-at-confirm')gate.cancel();
 },scenario==='unknown'?10:1000);
 if(scenario==='unknown')gate.take('@title-commit'); // a stale approval is not authorization
 const result=await translateNewTitle(grant,{
  lookup:()=>current,stillEnabled:()=>enabled,signal:gate.signal,
  translate:async()=>{
   if(scenario==='quit')gate.cancel();
   return {texts:['修复文档预览']};
  },
  rename:async(id,name,valid)=>{
   await Promise.resolve();
   if(scenario==='lateRename')current.name='Manual replacement';
   if(scenario==='lateRevoke')enabled=false;
   if(scenario==='lateScope')current.scope='other';
   if(scenario==='lateBusy')current.busy=true;
   if(scenario==='lateSwitch')current.current=false;
   if(scenario==='lateVersion')current.updated_at_ms++;
   if(scenario==='lateDelete')current=null;
   if(scenario==='lateStop')gate.cancel();
   return commitTitle({gate,valid},()=>{sends++});
  }
 });
 assert.equal(sends,scenario==='normal'?1:0,scenario);
 assert.equal(result.state==='renamed',sends===1,scenario);
 if(scenario==='normal')assert.equal(asks,1);
}
for(const scenario of ['normal','unknown','decline','quit','lateRename','lateRevoke','lateScope','lateBusy','lateSwitch','lateVersion','lateDelete','lateStop','revoke-at-confirm','rename-at-confirm','stop-at-confirm'])await trial(scenario);
assert.equal((await translateNewTitle(grant,{...fake,stillEnabled:undefined})).state,'skipped');
assert.equal((await translateNewTitle(grant,{...fake,lookup:()=>{throw Error('NO_INDEX')}})).state,'skipped');
assert.equal(updates.length,1);
console.log('PASS final title handoff, cancellation, late manual edits, scope changes and unknown state');
const formatted='Read '+String.fromCharCode(96)+'runTests()'+String.fromCharCode(96)+' and inspect demo.js';
const out=await translateVisible({texts:[formatted],lang:'zh-CN',glossary:[['Read','读取']]},async(pair,parts)=>{
 assert.equal(pair,'en_zh');assert.ok(!parts.join('').includes('runTests'));assert.ok(!parts.join('').includes('demo.js'));return parts.map(()=>'和检查');
});
assert.match(out.texts[0],/读取.*runTests\(\).*和检查.*demo\.js/);
await assert.rejects(translateVisible({texts:['text'],lang:'ru'}),/LOCAL_LANG_PAIR/);
await assert.rejects(translateVisible({texts:['a'.repeat(16001)]}),/TOO_LONG/);
console.log('PASS new title eligibility, stale/manual rename, disabling, dictionary and code protection');
if(process.env.PT_LANGUAGE_ROOT){
 assert.equal(languageReady(),true);
 const zh=await translateVisible({texts:['Fix the broken document preview','Check the status of an active task',formatted],lang:'zh-CN'});
 assert.match(zh.texts[0],/\p{Script=Han}/u);assert.ok(zh.texts[2].includes('runTests()')&&zh.texts[2].includes('demo.js'));
 const en=await translateVisible({texts:['检查项目进度','修复文件预览错误'],lang:'en'});
 assert.ok(en.texts.every(s=>/[a-z]{3}/i.test(s)&&!s.includes('\u2581')));
 const {translate,...live}=fake;
 assert.equal((await translateNewTitle(grant,live)).state,'renamed');
 assert.equal(updates.length,2);
 console.log('PASS local CPU EN -> ZH and ZH -> EN, title inference, simulated rename');
}else console.log('SKIP optional OPUS language packs, not part of this build');

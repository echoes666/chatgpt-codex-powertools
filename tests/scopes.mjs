import fs from 'node:fs';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {DatabaseSync} from 'node:sqlite';
import assert from 'node:assert/strict';
const actual=process.argv[2];
delete process.env.CODEX_THREAD_ID;
const home=fs.mkdtempSync(join(process.cwd(),'test-profile-'));
process.env.CODEX_HOME=home;
const {snapshot}=await import(pathToFileURL(actual));
const data=join(home,'sessions');fs.mkdirSync(data);
const now=Date.now()-20000;
const db=new DatabaseSync(join(home,'state_5.sqlite'));
db.exec('create table threads(id text,rollout_path text,creator_account_id text,creator_user_id text,updated_at_ms integer,created_at_ms integer,source text,archived integer,model text)');
function one(n,owner,user,input){
 const id='a'+n, file=join(data,'rollout-2000-01-01T00-00-00-'+id+'.jsonl');
 db.prepare('insert into threads values(?,?,?,?,?,?,?,?,?)').run(id,file,owner,user,now+n,now+n,'vscode',0,'test');
 const e={timestamp:new Date(now+n).toISOString(),ordinal:3,type:'token_usage_record',payload:{thread_id:id,turn_id:'abc',response_id:'response'+n,usage:{input_tokens:input,cached_input_tokens:60,output_tokens:20,total_tokens:input+20}}};
 fs.writeFileSync(file,JSON.stringify(e)+'\n');
}
one(1,'account-a','user-a',100);one(2,null,null,9999);one(3,null,'user-a',8888);
assert.equal(snapshot('auto').total,120);assert.equal(snapshot('today').total,120);assert.throws(()=>snapshot('current'),/NO_THREAD/);
console.log('legacy not included, auto and today correct, no current thread fallback');
one(4,'account-b','user-b',2222);
assert.throws(()=>snapshot('auto'),/MULTI_SCOPE/);assert.throws(()=>snapshot('today'),/MULTI_SCOPE/);
console.log('multiple identified profiles stay separate');
db.close();

import {spawn} from 'node:child_process';
import {once} from 'node:events';
import {createInterface} from 'node:readline';
import {join} from 'node:path';
import assert from 'node:assert/strict';
const packageRoot=process.argv[2];
const child=spawn(join(packageRoot,'MeterHost.exe'),[],{windowsHide:true,cwd:packageRoot,shell:false,stdio:['pipe','pipe','pipe']});
const closed=once(child,'exit'),lines=createInterface({input:child.stdout,crlfDelay:Infinity})[Symbol.asyncIterator]();
const deadline=setTimeout(()=>{child.kill();process.exitCode=1},9000);
let sequence=0;
async function rpc(method,params={}){
 const id='test-'+(++sequence);
 child.stdin.write(JSON.stringify({jsonrpc:'2.0',id,method,params})+'\n');
 const response=JSON.parse((await lines.next()).value);
 assert.equal(response.id,id);
 return response;
}
try{
 child.stdin.write('{invalid}\n');
 const v=await rpc('initialize',{protocolVersion:'2025-11-25',capabilities:{}});
 assert.equal(v.result.protocolVersion,'2025-11-25');
 assert.deepEqual((await rpc('tools/list')).result.tools,[]);
 const {resources}= (await rpc('resources/list')).result;
 assert.equal(resources.length,1);assert.equal(resources[0].uri,'meter://local/status');
 const reply=await rpc('resources/read',{uri:resources[0].uri});
 const data=JSON.parse(reply.result.contents[0].text);
 assert.deepEqual(Object.keys(data),['running']);assert.equal(typeof data.running,'boolean');
 assert.equal((await rpc('unsupported')).error.code,-32601);
 child.stdin.end();
 assert.equal((await closed)[0],0);
 console.log('Broker handshake and minimal read-only status passed.');
}finally{clearTimeout(deadline);child.stdin.end()}

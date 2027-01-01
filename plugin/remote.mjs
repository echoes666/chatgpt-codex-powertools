// Manual, single-object SFTP. No remote shell, scans, credentials or host
// settings are stored by this plugin. The remote folder must already exist.
import fs from 'node:fs';
import path from 'node:path';
import {spawn} from 'node:child_process';
import {randomUUID} from 'node:crypto';
import {SYNC_MAX_FILE_BYTES} from './sync-format.mjs';
const validName=/^(?:device|ssh)-[A-Za-z0-9._-]{3,128}\.json$/;
export function destination(p,filename){
 if(!p||typeof p.host!=='string'||typeof p.folder!=='string'||typeof filename!=='string'||/[\r\n\0]/.test(p.host+p.folder+filename))throw Error('INVALID_REMOTE');
 if(p.port!=null&&!/^[0-9]{1,5}$/.test(String(p.port)))throw Error('INVALID_REMOTE');
 const host=p.host.trim(),port=Number(p.port??22),folder=p.folder.trim().replace(/\/$/,'');
 if(host.length>274||!/^(?:[a-zA-Z0-9_][a-zA-Z0-9_.-]{0,61}@)?[a-zA-Z0-9][a-zA-Z0-9.-]{0,210}$/.test(host)||host.includes('..')||!Number.isInteger(port)||port<1||port>65535)throw Error('INVALID_REMOTE');
 if(!/^\/?[A-Za-z0-9_.][A-Za-z0-9._/-]{0,238}$/.test(folder)||folder.split('/').includes('..')||!validName.test(filename)||filename.includes('..'))throw Error('INVALID_REMOTE');
 return {host,port:String(port),file:folder+'/'+filename};
}
function batch(remote,stage,instructions){
 const program=path.join(process.env.SystemRoot,'System32','OpenSSH','sftp.exe');
 if(!fs.existsSync(program))throw Error('NO_SFTP');
 const args=['-b','-','-F','none','-P',remote.port,'-l','16384','-oBatchMode=yes','-oStrictHostKeyChecking=yes','-oUpdateHostKeys=no','-oClearAllForwardings=yes','-oForwardAgent=no','-oConnectTimeout=12',remote.host];
 return new Promise((resolve,reject)=>{
  const child=spawn(program,args,{shell:false,windowsHide:true,cwd:stage,stdio:['pipe','ignore','ignore']});
  let done=false,failed=false;
  const finish=ok=>{if(done)return;done=true;clearTimeout(timer);clearInterval(guard);if(ok)resolve();else reject(Error('SFTP_FAILED'))};
  const abort=()=>{if(done||failed)return;failed=true;child.kill()};
  const timer=setTimeout(abort,60000);
  const guard=setInterval(()=>{
   try{const p=path.join(stage,'readback.json');if(fs.existsSync(p)&&fs.lstatSync(p).size>SYNC_MAX_FILE_BYTES)abort()}catch{abort()}
  },150);
  child.once('error',()=>finish(false));child.once('close',code=>finish(!failed&&code===0));
  child.stdin.once('error',abort);child.stdin.end(instructions.join('\n')+'\nbye\n');
 });
}
export async function transfer(root,params,packet=null,submit=batch){
 if(params?.confirmed!==true)throw Error('CANCELLED');
 const remote=destination(params,packet?'device-'+packet.deviceId+'.json':params.filename);
 fs.mkdirSync(root,{recursive:true});
 const stage=fs.mkdtempSync(path.join(root,'sftp-'));
 const input=path.join(stage,'readback.json'),output=path.join(stage,'outgoing.json');
 const readback=()=>{
  const st=fs.lstatSync(input);if(!st.isFile()||st.size>SYNC_MAX_FILE_BYTES)throw Error('INVALID_SNAPSHOT');
  return fs.readFileSync(input);
 };
 try{
  const sent=packet?Buffer.from(JSON.stringify(packet)):null;
  if(sent&&sent.length>SYNC_MAX_FILE_BYTES)throw Error('TOO_LONG');
  if(sent){
   const staged=remote.file+'.'+randomUUID()+'.part';
   fs.writeFileSync(output,sent,{mode:0o600,flag:'wx'});
   try{
    await submit(remote,stage,['put outgoing.json '+staged,'get '+staged+' readback.json']);
    if(!sent.equals(readback()))throw Error('MISMATCH');
    // Never let a missing final GET pass by reusing the staged copy.
    fs.unlinkSync(input);
    await submit(remote,stage,['rename '+staged+' '+remote.file]);
   }catch(error){
    if(error?.message==='NO_SFTP')throw error;
    // This operation owns only its unpredictable temporary upload, never the
    // destination or other remote files. A failed cleanup must not go unnoticed.
    try{await submit(remote,stage,['rm '+staged])}catch{throw Error('SFTP_CLEANUP_FAILED')}
    throw error;
   }
   await submit(remote,stage,['get '+remote.file+' readback.json']);
   if(!fs.existsSync(input)||!sent.equals(readback()))throw Error('MISMATCH');
   return {verified:true,filename:path.posix.basename(remote.file)};
  }
  await submit(remote,stage,['get '+remote.file+' readback.json']);
  const bytes=readback();
  try{return JSON.parse(bytes.toString('utf8').replace(/^\ufeff/,''))}catch{throw Error('INVALID_SNAPSHOT')}
 }finally{
  for(const p of [input,output])try{if(fs.lstatSync(p).isFile())fs.unlinkSync(p)}catch{}
  try{fs.rmdirSync(stage)}catch{}
 }
}

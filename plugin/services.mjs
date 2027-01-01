// On-demand operations, isolated from the Codex login. A native user-selected
// profile is the sole source of connection information. No implicit provider.
import {createHash} from 'node:crypto';
import {gzipSync,gunzipSync} from 'node:zlib';
import {completeText,listModels,AI_PROTOCOLS} from './ai-provider.mjs';
import {createProxyFetcher,isValidProxyUrl} from './proxy.mjs';
import {createWebdavClient,webdavEndpoint} from './webdav-client.mjs';
import {predicted,enhanced} from './assist-rules.mjs';
const MAX_TEXT=32768;
const backupName=/^agy-v1-[0-9a-f]{64}-desktop\.json\.gz$/;
// Reject likely disclosures rather than silently changing a user's request.
// This is a last check after the user has reviewed the text and endpoint.
function sensitive(value,profile){
 const text=value.normalize('NFKC').replace(/[\u200b-\u200f\u2060\ufeff]/gu,'');
 const key=typeof profile.apiKey==='string'?profile.apiKey:'';
 return Boolean(key&&(key.length>=8?text.includes(key):text===key))||
  /-----BEGIN [A-Z ]*PRIVATE KEY-----|(?:sk-|gh[pousr]_|github[_]pat[_]|xox[baprs]-|AIza)[a-z0-9_-]{12,}|Bearer\s+\S{8,}|eyJ[\w-]{8,}\.[\w-]+\.[\w-]+/i.test(text)||
  /(?:api[_ -]?key|pass(?:word|wd)|authorization|access[_ -]?token|refresh[_ -]?token|client[_ -]?secret|secret|cookie)["']?\s*[:=]\s*["']?[^\s,;"']+/i.test(text)||
  /[a-z0-9._%+-]{1,128}@[a-z0-9.-]{1,192}\.[a-z]{2,}\b/i.test(text)||
  /(?:\b[a-z]:[\\/]|\/(?:home|users)\/|%USERPROFILE%[\\/]|[~][\\/]|\\\\[^\\\s]+\\|https?:\/\/[^/\s]*@)/i.test(text);
}
// No raw preferences, account records, connection details or paths in an
// optional resource bundle. Each collection requires a separate selection.
export function safeResources(value,profile){
 const safe={};
 if(value==null)return safe;
 if(typeof value!=='object'||Array.isArray(value))throw Error('INVALID_PROFILE');
 const text=(s,limit)=>{
  if(typeof s!=='string'||s.length>limit||sensitive(s,profile)||/[\x00-\x08\x0b\x0c\x0e-\x1F]|(?:file|https?|data|javascript):|[a-z]:\\|\b\d{3,4}[-. ]\d{3,4}[-. ]\d{4}\b/i.test(s))throw Error('CHECK_TEXT');
  return s;
 };
 if(value.dictionary!=null){
  if(!Array.isArray(value.dictionary)||value.dictionary.length>80)throw Error('INVALID_PROFILE');
  safe.dictionary=value.dictionary.map(pair=>{
   if(!Array.isArray(pair)||pair.length!==2)throw Error('INVALID_PROFILE');
   return pair.map(v=>{const term=text(v,96).trim();if(!term||/[{}=\r\n]/.test(term))throw Error('INVALID_PROFILE');return term});
  });
 }
 if(value.note!=null)safe.note=text(value.note,300);
 if(value.themes!=null){
  if(!Array.isArray(value.themes)||value.themes.length>50)throw Error('INVALID_STYLE');
  safe.themes=value.themes.map(item=>{
   const css=text(item?.css,40000),name=text(item?.name,40).trim();
   if(!name||/[<>\\/:*?"|\r\n]/.test(name)||/url\s*\(|@|\\|:host|expression\s*\(|image-set\s*\(|[<>]/i.test(css))throw Error('INVALID_STYLE');
   return {name,css};
  });
 }
 if(Buffer.byteLength(JSON.stringify(safe))>225280)throw Error('TOO_LONG');
 return safe;
}
export function checkedEndpoint(profile){
 let url;try{url=new URL(profile?.baseUrl)}catch{throw Error('INVALID_ENDPOINT')}
 if(url.protocol!=='https:'||url.username||url.password||url.hash||url.search||url.href.length>600)throw Error('INVALID_ENDPOINT');
 if(profile.proxy&&!isValidProxyUrl(profile.proxy))throw Error('INVALID_PROXY');
 if(![...AI_PROTOCOLS,'webdav'].includes(profile.protocol))throw Error('INVALID_ENDPOINT');
 return url;
}
function fetcherFor(profile,direct,checkScope){
 const origin=checkedEndpoint(profile).origin;
 const through=profile.proxy?createProxyFetcher({proxyUrl:profile.proxy,strictProxy:true,fallback:direct,env:{},bypass:''}):direct;
 return (url,init={})=>{
  const resolved=new URL(url);
  if(resolved.origin!==origin||resolved.username||resolved.password)throw Error('INVALID_ENDPOINT');
  // WebDAV and model helpers can make several requests for one user action.
  // Check the caller's original account immediately before each transport.
  checkScope?.();
  return through(url,{...init,redirect:'manual',credentials:'omit',referrerPolicy:'no-referrer'});
 };
}
export async function requestService(op,profile,p,portable,direct=fetch,checkScope){
 if(p?.confirmed!==true)throw Error('CANCELLED');
 if(op==='syncSettings'&&p.mode!=='upload'&&p.mode!=='download')throw Error('INVALID_MODE');
 const fetcher=fetcherFor(profile,direct,checkScope);
 if(profile.protocol==='webdav'){
  const client=createWebdavClient(webdavEndpoint(profile.baseUrl,'powertools-codex'),{username:profile.user||'',password:profile.apiKey||'',fetchImpl:fetcher});
  if(op==='testConnection'){await client.test();return {ok:true}}
  if(op!=='syncSettings')throw Error('INVALID_ENDPOINT');
  if(p.mode==='upload'){
   const values={format:'codex-powertools-settings',v:1,options:portable(p.options)};
   if(p.resourcesConfirmed===true)values.resources=safeResources(p.resources,profile);
   const body=Buffer.from(JSON.stringify(values)),key=createHash('sha256').update(body).digest('hex');
   if(body.length>262144)throw Error('TOO_LONG');
   if(sensitive(body.toString('utf8'),profile))throw Error('CHECK_TEXT');
   const file='agy-v1-'+key+'-desktop.json.gz';
   await client.ensureFolder();
   await client.upload(file,gzipSync(body));
   const received=gunzipSync(await client.download(file),{maxOutputLength:262144});
   if(!body.equals(received))throw Error('MISMATCH');
   return {verified:true};
  }
  const catalog=(await client.list()).filter(row=>typeof row.file==='string'&&backupName.test(row.file))
   .sort((a,b)=>(b.timestamp??0)-(a.timestamp??0));
  if(!catalog.length)throw Error('NO_BACKUP');
  if(catalog.length>1&&(catalog.some(row=>!Number.isFinite(row.timestamp))||catalog[0].timestamp===catalog[1].timestamp))throw Error('AMBIGUOUS_BACKUP');
  const item=catalog[0],raw=gunzipSync(await client.download(item.file),{maxOutputLength:262144});
  if(item.file!=='agy-v1-'+createHash('sha256').update(raw).digest('hex')+'-desktop.json.gz')throw Error('MISMATCH');
  const parsed=JSON.parse(raw);
  if(parsed?.format!=='codex-powertools-settings'||parsed.v!==1||!parsed.options||typeof parsed.options!=='object'||Array.isArray(parsed.options))throw Error('INVALID_PROFILE');
  const resources=safeResources(parsed.resources,profile);
  return {options:portable(parsed.options),...(Object.keys(resources).length?{resources}:{})};
 }
 const selected=typeof p.model==='string'&&p.model.trim()&&['translate','intent','enhance','providerTask'].includes(op)?p.model.trim():profile.model;
 if(selected&&(typeof selected!=='string'||selected.length>150||/[\r\n?#\\]/.test(selected)||selected.includes('..')||sensitive(selected,profile)))throw Error('CHECK_TEXT');
 const spec={protocol:profile.protocol,apiKey:profile.apiKey,baseUrl:profile.baseUrl,model:selected,fetcher,env:{},timeoutMs:45000};
 if(op==='models'||op==='testConnection'){
  const r=await listModels(spec);
  if(!r.ok)throw Error('SERVICE_FAILED');
  return {ok:true,models:r.models.filter(x=>typeof x==='string'&&x.length<130&&!sensitive(x,profile)).slice(0,200)};
 }
 if(!selected)throw Error('NO_MODEL');
 const prompt=typeof p.text==='string'?p.text.trim():'';
 if(!prompt||prompt.length>MAX_TEXT||sensitive(prompt,profile))throw Error('CHECK_TEXT');
 const lang=/^[a-z]{2}(?:-[A-Z]{2})?$/.test(p.lang||'')?p.lang:'zh-CN';
 const rules={
  translate:'Translate the supplied visible text into '+lang+'. Preserve code, links, names and formatting. Return only the translation.',
  enhance:'Improve the user draft for clarity in its original language. Preserve intent, scope, facts and constraints. Do not answer it or add instructions. Return only the revised prompt.',
  intent:'Suggest only one concise next sentence that continues the draft. No extra information or commands.',
  providerTask:'Work on the selected task and supplied text. You have no tools and no filesystem access. Return a standalone result, identifying assumptions.'
 };
 if(!Object.hasOwn(rules,op))throw Error('UNKNOWN_ACTION');
 const answer=await completeText({...spec,system:rules[op],prompt,maxTokens:4096,includeResponseMetadata:false});
 if(typeof answer!=='string'||!answer.trim())throw Error('SERVICE_FAILED');
 const text=op==='intent'?predicted(answer):op==='enhance'?enhanced(answer,prompt):answer;
 if(!text)throw Error('NO_ANSWER');
 return {text:text.slice(0,100000)};
}

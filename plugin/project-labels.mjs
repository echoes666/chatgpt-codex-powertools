// Pure projectLabel(s) formatters. Only localLabels() reads metadata, and only
// when a local view has explicitly requested readable project names.
import {lstatSync,readFileSync} from 'node:fs';
import {isAbsolute,join} from 'node:path';
import {createHash} from 'node:crypto';
const generic = /^(?:\.{1,2}|~|users?|home|profiles?|documents(?: and settings)?|desktop|downloads|appdata|local|roaming|onedrive(?:\s*[-–].*)?|\.?codex|\.?chatgpt|\.?git|\.?worktrees?|workspaces?|projects?|repos|tmp|temp|scratch|工作区|桌面|文档|下载|[a-z-]*项目区|未命名|未归属项目)$/iu;
const privateRoot = /^(?:users?|home|profiles?|documents and settings)$/iu;
const machineName = /^(?:codex[-_ ]?\d+|(?:project|workspace|项目)[-_ ]?[a-f0-9]{6,}|[a-f0-9]{12,}|[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}|(?:[a-z]+-)?(?=[a-z0-9]{20,}$)(?=[a-z0-9]*[a-z])(?=[a-z0-9]*\d)[a-z0-9]+)$/iu;
const dateName = /^(?:19|20)\d{2}[-_.年]?(?:0?[1-9]|1[0-2])[-_.月]?(?:0?[1-9]|[12]\d|3[01])日?$/u;
const sensitive = /[\\/:@<>|*?"\p{Cc}\p{Cf}]|%(?:2f|5c|3a|40)|(?:^|\D)(?:\d[ -]?){9,}|(?:^|\s)(?:sk-|gh[pousr]_|github[_]pat[_]|bearer\s|[^\s]*password[=]|[^\s]*token[=])/iu;
const stateKeys = ['electron-workspace-root-labels','workspace-root-labels','workspaceRootLabels',
  'electron-workspace-root-names','project-labels','project-aliases','projectAliases','customProjectAliases'];
const aliasKeys = [...stateKeys,'labels','aliases'];

function pathInfo(raw) {
  if (typeof raw !== 'string' || !raw.trim() || /[\p{Cc}\p{Cf}]/u.test(raw)) return null;
  let p = raw.trim().replaceAll('\\','/').normalize('NFC').replace(/^\/\/\?\/UNC\//i,'//').replace(/^\/\/\?\/(?=[a-z]:\/)/i,'');
  if (/^[a-z][\w+.-]+:|^\/\/[.?]\//i.test(p)) return null;
  const windows = /^([a-z]:|\/\/)/i.test(p) || raw.includes('\\');
  let prefix = '', parts;
  if (p.startsWith('//')) {
    const list = p.slice(2).split('/').filter(Boolean);
    if (list.length < 2) return null;
    prefix = '//' + list.splice(0,2).join('/') + '/'; // do not display server/share names
    parts = list;
  } else {
    prefix = p.match(/^(?:[a-z]:\/?|\/)/i)?.[0] ?? '';
    parts = p.slice(prefix.length).split('/');
  }
  const stack = [];
  for (const piece of parts) {
    if (!piece || piece === '.') continue;
    if (piece === '..') {
      if (!stack.length) return null;
      stack.pop();
    } else stack.push(piece);
  }
  const norm = x => windows ? x.toLowerCase() : x;
  const chain = stack.map((_,i) => norm(prefix + stack.slice(0,i+1).join('/')));
  const protectedNames = new Set();
  for (let i=1;i<stack.length;i++) if (privateRoot.test(stack[i-1])) protectedNames.add(stack[i].toLowerCase());
  return {key:chain.at(-1) || norm(prefix), chain, parts:stack, protectedNames};
}

function clean(name, info) {
  if (typeof name !== 'string') return '';
  const label = name.normalize('NFC').trim();
  const check = label.normalize('NFKC');
  if (!label || generic.test(check) || dateName.test(check) || machineName.test(check) ||
      sensitive.test(check) || info.protectedNames.has(label.toLowerCase())) return '';
  const chars = [...label];
  return chars.length > 30 ? chars.slice(0,29).join('')+'…' : label;
}

function prepare(options) {
  const labels = new Map(), roots = new Set();
  function add(raw, supplied) {
    const p = pathInfo(raw);
    if (!p?.parts.length) return;
    roots.add(p.key);
    const label = clean(typeof supplied === 'string' ? supplied : supplied?.label ?? supplied?.displayName ?? supplied?.alias, p);
    if (label) labels.set(p.key,label);
  }
  const read = (collection,rootList=false) => {
    if (Array.isArray(collection) || collection instanceof Set) {
      for (const item of collection) {
        if (typeof item==='string' && rootList) add(item);
        else if (Array.isArray(item)) add(item[0],item[1]);
        else if (item && typeof item==='object') add(item.path ?? item.root ?? item.cwd,item);
      }
    } else if (collection instanceof Map || (collection && typeof collection==='object')) {
      for (const [path,label] of collection instanceof Map ? collection : Object.entries(collection)) add(path,label);
    }
  };
  if (options instanceof Map) read(options);
  else {
    for (const key of ['roots','workspaceRoots','electron-saved-workspace-roots']) read(options?.[key],true);
    for (const key of aliasKeys) read(options?.[key]);
  }
  return {labels,roots};
}

function describe(raw, config) {
  const p = pathInfo(raw);
  if (!p || !p.parts.length) return {id:'',label:'未归属项目'};
  let top = p.parts.length-1;
  for (let i=top;i>=0;i--) {
    if (!config.roots.has(p.chain[i])) continue;
    top=i;
    break;
  }
  const id=p.chain[top];
  const alias = clean(config.labels.get(id),p);
  if (alias) return {id,label:alias};
  for (let i=top;i>=0;i--) {
    if (privateRoot.test(p.parts[i]) || (i>0 && privateRoot.test(p.parts[i-1]))) break;
    const name=clean(p.parts[i],p);
    if (name) return {id,label:name};
  }
  const number = /^codex[-_ ]?(\d{1,4})$/i.exec(p.parts[top])?.[1];
  return {id,label:number ? '临时项目 '+number : '未命名项目'};
}

export function projectLabel(cwd, options={}) {
  return describe(cwd,prepare(options)).label;
}

export function projectLabels(paths, options={}) {
  const config=prepare(options), rows=new Map(), unique=new Map();
  for (const cwd of paths) {
    const item=describe(cwd,config);
    rows.set(cwd,item.id);
    if (!unique.has(item.id) || item.label<unique.get(item.id)) unique.set(item.id,item.label);
  }
  const key=s=>s.normalize('NFKC').toLowerCase(), taken=new Set([...unique.values()].map(key));
  const nextOrdinal=new Map();
  // Canonical order makes the disambiguators independent of log discovery order.
  for (const id of [...unique.keys()].sort()) {
    const name=unique.get(id), k=key(name);
    if (!nextOrdinal.has(k)) {nextOrdinal.set(k,2);continue;}
    let n=nextOrdinal.get(k), next;
    do { next=name+'（'+n+++'）'; } while (taken.has(key(next)));
    unique.set(id,next);
    nextOrdinal.set(k,n);
    taken.add(key(next));
  }
  return new Map([...rows].map(([raw,id])=>[raw,unique.get(id)]));
}

export function maskedProject(cwd) {
  if (typeof cwd!=='string'||!cwd.trim()) return '未归属项目';
  return '项目 '+createHash('sha256').update(cwd.toLowerCase()).digest('hex').slice(0,6).toUpperCase();
}

// No alternate profile lookup or project scans. Unavailable, linked or malformed
// state simply falls back to the cwd-only formatter. Never retain the state.
export function localLabels(paths, mask=true) {
  if (mask!==false) return null;
  const options=Object.create(null);
  try {
    const base=process.env.USERPROFILE||process.env.HOME;
    const home=process.env.CODEX_HOME||(base&&join(base,'.codex'));
    if (home&&isAbsolute(home)&&!/^[/\\]{2}/.test(home)) {
      const filename=join(home,'.codex-global-state.json'),stat=lstatSync(filename);
      if (stat.isFile()&&!stat.isSymbolicLink()&&stat.size<=8*1024*1024) {
        const state=JSON.parse(readFileSync(filename,'utf8').replace(/^\uFEFF/,''));
        for (const k of stateKeys) if (state&&Object.hasOwn(state,k)) options[k]=state[k];
      }
    }
  } catch {}
  return projectLabels(paths,options);
}

export function projectOrigin(row,labels) {
  return {thread:row.id,project:maskedProject(row.cwd),folder:labels?.get(row.cwd)||''};
}
export function displayProject(origin,mask=true) {
  return (mask===false&&origin?.folder)||origin?.project||'未归属项目';
}

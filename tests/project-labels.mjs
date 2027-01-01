// Synthetic fixtures only. No user state, directory enumeration, or environment required.
import assert from 'node:assert/strict';
import test from 'node:test';
import {resolve,join} from 'node:path';
import {pathToFileURL,fileURLToPath} from 'node:url';
const root=resolve(process.argv[2]||fileURLToPath(new URL('../plugin/',import.meta.url)));
const moduleAt=name=>pathToFileURL(join(root,name+'.mjs')).href;
const {projectLabels,projectLabel,projectOrigin,displayProject,localLabels}=await import(moduleAt('project-labels'));
const at=(...segments)=>segments.join('/');
const win=(...segments)=>segments.join('\\');
const drive=(tail,volume='D:')=>at(volume,tail);
const unixHome=(...parts)=>at('','home',...parts);
const userRoot=drive('Users/HiddenLogin','C:');
const scratch=at(userRoot,'Documents','Codex');

test('plain names, trailing slash, Windows namespace path and POSIX',()=>{
  assert.equal(projectLabel(win('D:','Repo','记账演示','')),'记账演示');
  assert.equal(projectLabel(win('','','?','C:','Dev','SampleApp','.','')),'SampleApp');
  assert.equal(projectLabel('/srv/one/../图表工具/'),'图表工具');
  assert.equal(projectLabel(win('','','example-host','share','Lab','项目甲')),'项目甲');
  assert.equal(projectLabel(win('','','example-host','private-share')),'未归属项目');
  assert.equal(projectLabel(' '),'未归属项目');
  assert.equal(projectLabel(win('C:','')),'未归属项目');
});
test('explicit labels, nested roots, path boundaries and original keys',()=>{
  const paths=[win('D:','Lab','Alpha','src'),drive('lab/Alpha/test'),drive('lab/Alpha-copy'),drive('lab/Alpha/Inner/src')];
  const labels={[drive('lab/ALPHA/','d:')]:'前端演示',[drive('Lab/Alpha/Inner')]:'内层项目'};
  const before=JSON.stringify(labels);
  for(const opt of [{labels},{aliases:new Map(Object.entries(labels))},{workspaceRootLabels:labels},{'electron-workspace-root-labels':labels},{projectAliases:labels}]){
    const map=projectLabels(paths,opt);
    assert.equal(map.size,4);
    assert.deepEqual([...map.values()],['前端演示','前端演示','Alpha-copy','内层项目']);
    assert.deepEqual([...map.keys()],paths);
    assert.equal(projectLabel(paths[0],opt),'前端演示');
  }
  assert.equal(JSON.stringify(labels),before);
  assert.equal(projectLabel('/work/case/src',{roots:['/work/case']}),'case');
  assert.equal(projectLabel('/work/item/lib',{roots:[{path:'/work/item',label:'多语言'}]}),'多语言');
  assert.equal(projectLabel(drive('lab/Alpha'),{labels,aliases:{[drive('lab/Alpha')]:'手动别名'}}),'手动别名');
});
test('ignore generated identifiers and date leaves',()=>{
  for(const name of ['2000-01-02','20000102','codex-2','00000000-0000-4000-8000-000000000000','0123456789abcdef0123','项目 9AB0FF']){
    assert.equal(projectLabel(drive('Lab/绘图实验/'+name)),'绘图实验');
  }
  const temp=at(scratch,'2000-01-02','codex-2');
  assert.equal(projectLabel(temp),'临时项目 2');
  assert.equal(projectLabel(unixHome('HiddenLogin','Documents','Codex','2025-01-03')),'未命名项目');
  assert.equal(projectLabel(temp,{aliases:{[temp.toLowerCase()]:'明确项目'}}),'明确项目');
  assert.equal(projectLabel(drive('Lab/My-Project-2042')),'My-Project-2042');
  assert.equal(projectLabel(drive('Lab/my-open-source-project-2042')),'my-open-source-project-2042');
});
test('no prompt, identity, path, email, credentials or controls',()=>{
  const cwd=at(scratch,'2025-01-02','codex-3');
  for(const label of ['HiddenLogin','demo@example.invalid','12345678901',win('D:','Secret','Private'),'https://example.invalid','x\u202eexe','x\nnote','sk-abcdef','项目 9AB0FF']){
    assert.equal(projectLabel(cwd,{labels:{[cwd]:label}}),'临时项目 3');
  }
  assert.equal(projectLabel(cwd,{roots:[{path:cwd,title:'Message text',prompt:'Message text'}]}),'临时项目 3');
  assert.equal(projectLabel(userRoot),'未命名项目');
  assert.equal(projectLabel(unixHome('PrivateLogin','Projects','PrivateLogin')),'未命名项目');
  assert.equal(projectLabel('file://'+unixHome('HiddenLogin')),'未归属项目');
  assert.equal(projectLabel(drive('Lab/工具\u0000示例')),'未归属项目');
});
test('deterministic duplicate names; duplicate routes are coalesced',()=>{
  const sample=[drive('one/Example','C:'),drive('two/Example'),drive('two/Example（2）'),drive('TWO/example/')];
  const a=projectLabels(sample), b=projectLabels(sample.slice().reverse());
  assert.equal(a.get(sample[0]),'Example');
  assert.equal(a.get(sample[1]),'Example（3）');
  assert.equal(a.get(sample[1]),a.get(sample[3]));
  for(const p of sample)assert.equal(a.get(p),b.get(p));
  assert.equal(new Set(a.values()).size,3);
  assert.ok([...a.values()].every(n=>!/[\\/:]/.test(n)));
});
test('long human-readable labels truncate by Unicode code point',()=>{
  const name='仓库设计分组'.repeat(6)+'🚀';
  const output=projectLabel('/test/'+name);
  assert.ok([...output].length<=30&&output.endsWith('…'));
});

test('project metadata is local, mask is strict opt-in and titles never form labels',()=>{
  const cwd=drive('Sandbox/图表工具','C:'),record={cwd,id:'test-id',name:'NO_SESSION_NAME',title:'NO_CHAT_BODY'};
  const labels=projectLabels([cwd],{labels:{[cwd]:'图表管理'}});
  const visible=projectOrigin(record,labels);
  assert.equal(displayProject(visible,false),'图表管理');
  assert.match(displayProject(visible),/^项目 [0-9A-F]{6}$/);
  assert.equal(projectOrigin(record,localLabels([cwd])).folder,'');
  for(const mask of [true,null,undefined,0,'false']){
    assert.equal(localLabels([cwd],mask),null);
    assert.equal(displayProject(visible,mask),visible.project);
  }
  assert.equal(JSON.stringify(visible).includes('NO_'),false);
  assert.equal(JSON.stringify(visible).includes('Sandbox'),false);
  assert.equal(displayProject(projectOrigin({cwd:null},null)),'未归属项目');
});

test('overview, event rows and error lists use the same label without leaking it by default',async()=>{
  // Stand in only for I/O providers. This also lets a source checkout run
  // without the separately packaged third-party modules or a Codex profile.
  const {registerHooks}=await import('node:module');
  const stubs={
    './meter.mjs':'export const dbFor=()=>null,approvedFile=()=>null,catalog=()=>null,accountWindows=()=>({}),queryStarts=()=>[],readFileEvents=()=>null,rowsFrom=()=>[],getSamples=()=>[];',
    './devices.mjs':'export const mergeDevices=x=>x;',
    './indicators.mjs':'export const indicators=()=>null,bucket=()=>null,tailState=()=>"idle";'
  };
  const hook=registerHooks({resolve(name,context,next){
    return Object.hasOwn(stubs,name)&&context.parentURL?.startsWith(pathToFileURL(root).href+'/')
      ? {shortCircuit:true,url:'data:text/javascript,'+encodeURIComponent(stubs[name])}:next(name,context);
  }});
  try{
    const {report}=await import(moduleAt('board'));
    const {packageData}=await import(moduleAt('community-data'));
    const paths=[drive('Private/例子','C:'),drive('Private/例子')];
    const labels=projectLabels(paths),now=Date.now();
    const origins=new Map(paths.map((cwd,i)=>[i,projectOrigin({id:'t'+i,cwd,title:'NO_PROMPT'},labels)]));
    const items=paths.map((_,i)=>({at:now-i,model:'test',source:1,chat:i,kind:'usage',input:100,cached:80,output:40,total:140,ms:2000,rate:20}));
    items.push({...items[0],kind:'error'});
    const index={origins,items,from:now-5000,to:now,now,range:1,missing:0,broken:0,empty:0};
    const open=packageData({mask:false},()=>{},index);
    assert.deepEqual(open.rows.map(r=>r[2]),['例子','例子（2）']);
    assert.equal(open.errors[0][1],'例子');
    const details=report(index,{mask:false});
    assert.equal(details.projects.length,2);
    assert.equal(details.projects.reduce((sum,item)=>sum+item.total,0),280);
    assert.equal(details.rows[0].project,'例子');
    for(const opts of [{},{mask:true},{mask:null},{mask:'false'}]){
      const safe=JSON.stringify([report(index,opts),packageData(opts,()=>{},index)]);
      assert.doesNotMatch(safe,/例子|Private|NO_PROMPT/);
      assert.match(safe,/项目 [0-9A-F]{6}/);
    }
  }finally{hook.deregister()}
});

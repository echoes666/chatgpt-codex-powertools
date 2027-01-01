// All local translation actions go to the offline CPU helper; never silently
// fall back to a provider. Code and links stay outside the model input.
Object.assign(errorText,{LOCAL_LANGUAGE:'离线语言包不可用，请检查本机语言组件。未调用外部服务。',LOCAL_LANG_PAIR:'本机语言包支持英语与简体中文互译。'});
function termList(raw){
 const terms=[];
 for(const line of String(raw||'').split(/\r?\n/)){
  if(!line.trim())continue;
  const match=/^([^=\r\n{}]{1,96})=([^=\r\n{}]{1,96})$/.exec(line);
  if(!match||!match[1].trim()||!match[2].trim()||terms.length===80)throw Error('每行填写 原文=译文，最多 80 行，每一侧最多 96 个字符。');
  terms.push([match[1].trim(),match[2].trim()]);
 }
 return terms;
}
const localOptions=[['zh-CN','简体中文'],['en','English']];
// Resolve only the selected text belonging to this source. A cross-message
// selection must never be silently replaced by the full message.
function translationRange(node,text){
 const all={text,part:false};
 if(!node)return null;
 if(node.tagName==='TEXTAREA'){
  const a=node.selectionStart,b=node.selectionEnd;
  if(node.value!==text)return null;
  return b>a?{text:text.slice(a,b),part:true}:all;
 }
 const sel=node.getRootNode?.()?.getSelection?.()||node.ownerDocument?.getSelection?.();
 if(!sel||sel.isCollapsed||!sel.rangeCount)return all;
 if(sel.rangeCount!==1||!node.contains(sel.anchorNode)||!node.contains(sel.focusNode))return null;
 return {text:sel.toString(),part:true};
}
function useTranslationSource(text){
 const ref=R.useRef(null),held=R.useRef(null);
 const button=(label,action,props={},limit=0)=>cmd(label,()=>{
  const before=held.current;held.current=null;
  if(before&&(before.source!==text||before.node!==ref.current))return;
  const picked=before?before.picked:translationRange(ref.current,text);
  if(!picked){note('请只选择当前消息中的文字。');return}
  if(!picked.text.trim()){note('请选择需要翻译的文字。');return}
  if(limit&&picked.text.length>limit){note('原文已保留。请选中不超过 '+limit+' 个字符的段落。');return}
  return action(picked.text,picked.part);
 },'translate',{...props,onPointerDown:e=>{
  if(e.button===0)held.current={source:text,node:ref.current,picked:translationRange(ref.current,text)};
 },onPointerCancel:()=>{held.current=null},onKeyDown:()=>{held.current=null},onMouseDown:e=>{
  if(e.button===0&&held.current?.picked?.part)e.preventDefault();
 }});
 return {ref,button};
}
// Coalesce simultaneous progress translations into a single short CPU job.
let localBatch=[],batchTurn=null;
function localText(text,lang=extra.phaseLanguage){
 return new Promise((resolve,reject)=>{
  const terms=extra.glossary;
  localBatch.push({text,lang,terms,resolve,reject});
  if(!batchTurn)batchTurn=setTimeout(processBatch,25);
 });
}
async function processBatch(){
 batchTurn=null;
 const pending=localBatch;localBatch=[];
 while(pending.length){
  const {lang,terms}=pending[0],entries=[];let size=0;
  while(pending.length&&entries.length<48&&pending[0].lang===lang&&pending[0].terms===terms&&size+pending[0].text.length<=16000){
   const entry=pending.shift();entries.push(entry);size+=entry.text.length;
  }
  if(!entries.length){pending.shift().reject(Error(errorText.TOO_LONG));continue}
  try{
   const out=await invoke('localTranslate',{texts:entries.map(e=>e.text),lang,glossary:termList(terms)});
   entries.forEach((e,i)=>e.resolve(out.texts[i]));
  }catch(e){entries.forEach(item=>item.reject(e))}
 }
}
function TranslateTool({input='',sourceRef=null,titleInput=false}){
 const [text,edit]=R.useState(input),[target,choose]=R.useState(extra.phaseLanguage),[preview,render]=R.useState(''),[busy,wait]=R.useState(false),[message,show]=R.useState('');
 const [dictionary,write]=R.useState(extra.glossary||''),[titleLang,setTitle]=R.useState(settings.titleLang||'zh-CN');
 const status=useData('localStatus');
 const ready=!!status.data?.ready;
 const source=useTranslationSource(text);
 const [partial,portion]=R.useState(false);
 const translate=async(value,part)=>{
  if(busy||!ready||!value.trim()||value.length>16000)return;
  portion(part);
  wait(true);show('');render('');
  try{render(await localText(value,target))}catch(e){show(e.message)}finally{wait(false)}
 };
 const enable=async()=>{
  const consent=await invoke('titleGrant',{confirmed:true});
  if(await change({titleSince:consent.since,titleScope:consent.scope,titleLang}))note('已开启新会话标题翻译。');
 };
 const save=()=>act(async()=>{termList(dictionary);if(await change({glossary:dictionary}))note('术语表已保存到本机。')});
 return stack(
  box('中英离线翻译',stack(line(statusDot(ready?'complete':'idle'),small(ready?'本机语言包已就绪，文本不会发到第三方。':status.busy?'检查本机语言包…':errorText.LOCAL_LANGUAGE),grow(),
   choice(target,v=>{choose(v);render('')},localOptions,{disabled:busy,'aria-label':'本次译文语言'})),
   h('textarea',{ref:source.ref,value:text,rows:5,disabled:busy,placeholder:'输入英文或中文，保留代码、文件名和链接。','data-testid':'pt-translator-input',onChange:e=>{edit(e.target.value);render('');show('')}}),
   line(source.button(busy?'翻译中…':'离线翻译',translate,{disabled:busy||!ready||!text.trim(),'data-testid':'pt-translator-run'},16000),small(text.length+' 字符'),grow(),cmd('清空',()=>{render('');edit('');show('')},'',{disabled:busy})),
   small(text.length>16000?'原文已保留。请先选中不超过 16000 个字符的段落。':'有选区时只翻译选中文字。'),
   partial&&preview&&small('选段译文'),
   message&&alert(message),preview&&stack(h('div',{className:'pt-translated','data-testid':'pt-translator-result'},h(BodyText,{text:preview})),
    line(cmd('复制译文',()=>copy(preview),'content_copy'),cmd('在草稿中打开',()=>open('draft',{input:preview,draftKey:'translation-'+String(++seed)}),'edit'),
     titleInput&&sourceRef&&!partial&&h(Confirm,{scope:[sourceRef,text,target,preview],label:'应用到此会话',disabled:busy||preview.length>96||!preview.trim(),confirm:'将把此会话的标题改成上方译文。',action:async()=>{await invoke('rename',{ref:sourceRef,confirmed:true,name:preview});open('conversation',{ref:sourceRef})}}))))),
  box('阶段双语对照',stack(
    line(small('译文语言'),choice(extra.phaseLanguage,phaseLanguage=>change({phaseLanguage}),localOptions),grow(),
      cmd(extra.phaseTranslation?'停止自动翻译':'自动翻译公开进展',()=>change({phaseTranslation:!extra.phaseTranslation}),'',{disabled:!ready&&!extra.phaseTranslation,'aria-pressed':!!extra.phaseTranslation})),
    line(cmd(extra.bilingual?'只显示译文':'保留原文对照',()=>change({bilingual:!extra.bilingual})),small('只处理当前阅读器里已公开的阶段进展。')))),
  box('新会话标题自动翻译',stack(
   small('只处理开启后新建、已完成一轮且当前可见的对话。跳过已有自定义名称、网址、文件名和目标语言标题。重命名沿用 Codex 客户端，标题可能随客户端同步。'),
   settings.titleSince>0?line(statusDot('running'),small('已开启 · '+(settings.titleLang==='en'?'English':'简体中文')),grow(),
    cmd('关闭自动译名',()=>change({titleSince:0,titleScope:''}))):
    line(choice(titleLang,setTitle,localOptions),h(Confirm,{key:titleLang,scope:[titleLang],label:'开启自动译名',disabled:!ready,id:'pt-enable-titles',
      confirm:'从现在起，符合条件的新会话将由本机翻译，并自动更新客户端标题。已有会话保持不变。',action:enable})))),
  box('本地术语表',stack(small('每行一组，使用等号分隔。只替换普通文本，代码和链接保持原样。默认不参与设置同步。'),
    h('textarea',{value:dictionary,rows:4,placeholder:'cache hit rate=缓存命中率',maxLength:6000,onChange:e=>write(e.target.value)}),line(cmd('保存术语表',save),cmd('放弃修改',()=>write(extra.glossary))))));
}
// The reader supplies public plan titles only. Never inspect tool arguments,
// command events, raw output or any other part of the turn for this feature.
function localPlanTitle(text){
 if(typeof text!=='string'||!text.trim()||text.length>180)return false;
 if(/[\x00-\x1f\x7f\`$<>|;&\\/@={}[\]]|(?:^|\s)-{1,2}[\w-]+|(?:\b\w+\.)+(?:exe|bat|cmd|ps1|sh|dll|com|net|org)\b/i.test(text))return false;
 if(/(?:\b(?:token|password|secret|authorization|api[-_ ]?key)\s*:|\b(?:sk-|gh[pousr]_)[\w-]{8,}|[a-z0-9_-]{32,})/i.test(text))return false;
 return !/(?:^|[\s:：])(?:cmd|pwsh|powershell|bash|zsh|sh|sudo|curl|wget|npm|npx|pnpm|yarn|pip\d*|python[\d.]*|node|deno|cargo|docker|ssh|rm|mv|cp|echo|cat|grep|rg|ls|dir|cd|make|pytest|git|Get-\w+|Set-\w+|Remove-\w+)(?=\s|$)/i.test(text);
}
function VisiblePlan({tasks,options,update}){
 const [expanded,toggle]=R.useState(false),[manual,request]=R.useState(null),[reply,put]=R.useState(null);
 const {target,bilingual,auto}=options;
 const rows=tasks.slice(0,40).filter(x=>x&&typeof x.title==='string'&&x.title.trim());
 const source=JSON.stringify(rows.map(x=>x.title));
 const batch=R.useMemo(()=>({titles:[...new Set(JSON.parse(source).filter(localPlanTitle))]}),[source,target,extra.glossary]);
 const wanted=expanded&&(auto||manual?.batch===batch)&&batch.titles.length>0;
 const current=reply?.batch===batch&&reply.request===manual?reply:null;
 R.useEffect(()=>{
  if(!wanted||current)return;
  let live=true;
  Promise.all(batch.titles.map(title=>localText(title,target))).then(values=>{
   if(!live)return;
   if(values.some(x=>typeof x!=='string'||!x.trim())){put({batch,request:manual,error:true});return}
   put({batch,request:manual,text:new Map(batch.titles.map((title,i)=>[title,values[i]]))});
  },()=>{if(live)put({batch,request:manual,error:true})});
  return()=>{live=false};
 },[wanted,batch,manual,current,target]);
 const checkbox=(name,label)=>h('label',{className:'pt-hstack'},h('input',{type:'checkbox',checked:options[name],
  'data-testid':'pt-plan-'+name,onChange:e=>{if(name==='auto')request(null);update({...options,[name]:e.target.checked})}}),label);
 const count=rows.filter(x=>x.status==='complete').length;
 if(!rows.length)return null;
 return h('details',{className:'pt-box','data-testid':'pt-turn-plan',onToggle:e=>toggle(e.currentTarget.open)},
  h('summary',{'data-testid':'pt-turn-plan-toggle'},t('本轮公开计划')+' · '+count+' / '+rows.length),
  stack(line(choice(target,next=>{request(null);update({...options,target:next})},localOptions,{'aria-label':'步骤译文语言','data-testid':'pt-plan-target'}),
   cmd(wanted&&!current?'翻译中…':'翻译步骤',()=>request({batch}),'translate',{disabled:!batch.titles.length||wanted&&!current,'data-testid':'pt-plan-translate'}),
   checkbox('bilingual','双语对照'),checkbox('auto','展开时自动翻译')),
   small('仅在本次阅读器中使用本机语言包。只翻译公开计划文字，疑似命令和路径保留原样。'),
   current?.error&&h('div',{role:'alert',className:'pt-alert-text','data-testid':'pt-plan-error'},'本机翻译未完成，已保留原文。可检查离线语言包并重试。'),
   ...rows.map((item,i)=>{
    const translated=current?.text?.get(item.title);
    const changed=translated&&translated!==item.title;
    const status=item.status==='complete'?'已完成':item.status==='running'?'进行中':'待处理';
    return h('div',{key:i,className:'pt-tool-row','data-testid':'pt-plan-item'},
     line(statusDot(item.status==='pending'?'idle':item.status),small((i+1)+' · '+t(status))),
     (!changed||bilingual)&&h('div',{className:'pt-article','data-testid':'pt-plan-original'},item.title),
     changed&&h('div',{className:'pt-translated','data-testid':'pt-plan-translation'},translated));
   })));
}
function VisibleAnswer({message,done=false}){
 const progress=message.phase==='progress';
 const source=useTranslationSource(message.text);
 const [request,setManual]=R.useState(null),[reply,put]=R.useState(null);
 const manual=request?.source===message.text&&request.at===message.at?request:null;
 const enabled=!!manual||progress&&extra.phaseTranslation;
 const value=manual?manual.text:message.text;
 const lang=extra.phaseLanguage;
 const ticket=R.useMemo(()=>({}),[message.at,message.text,enabled,manual,lang,extra.glossary]);
 const result=reply?.ticket===ticket?reply.text:null,error=reply?.ticket===ticket?reply.error:'';
 R.useEffect(()=>{
  let current=true;
  if(enabled&&value&&value.length<=16000){
   localText(value,lang).then(text=>{if(current)put({ticket,text})},e=>{if(current)put({ticket,error:e.message})});
  }
  return()=>{current=false};
 },[enabled,value,ticket,lang]);
 const showBoth=!result||extra.bilingual||manual?.part||result===message.text;
 return h(progress?'details':'div',{className:'pt-reply',open:progress?extra.phaseDetails&&!done:undefined},
  progress&&h('summary',null,small('阶段进展 · '+clock(message.at))),
  showBoth&&h(BodyText,{text:message.text,sourceRef:source.ref}),
  manual?.part&&result&&small('选段译文'),
  result&&result!==message.text&&h('div',{className:'pt-translated','data-testid':'pt-inline-translation'},h(BodyText,{text:result,sourceRef:showBoth?undefined:source.ref})),
  error&&small(error),value.length>16000&&small('消息过长，请选取需要翻译的段落。'),
  line(cmd('复制',()=>copy(message.text)),result&&cmd('复制译文',()=>copy(result)),
   (!progress||!extra.phaseTranslation||message.text.length>16000)&&(manual?cmd('收起译文',()=>setManual(null),'translate',{'data-testid':'pt-inline-translate'}):
    source.button('离线翻译',(text,part)=>setManual({text,part,source:message.text,at:message.at}),{'data-testid':'pt-inline-translate'},16000)),
   source.button('更多翻译',input=>open('languageTools',{input})),source.button('模型翻译',input=>open('draft',{input,translate:true,draftKey:'translation-'+String(++seed)}),{},32768)));
}
features.languageTools=TranslateTool;

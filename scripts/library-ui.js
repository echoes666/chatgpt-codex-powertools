// Native file selection is the only file capability. The embedded page gets
// content for the chosen document, not a file-system or browser bridge.
function SafePage({html,images=[],styles=[],surface}){
 const root=R.useRef();
 R.useLayoutEffect(()=>{
  const source=document.createElement('template');
  source.innerHTML=String(html).slice(0,1400000);
  const host=root.current,shadow=host.shadowRoot||host.attachShadow({mode:'open'});
  const allowed=new Set('h1 h2 h3 h4 h5 h6 ol ul li dt dd dl p pre code div span b br i strong em u s small blockquote hr article main section aside table caption colgroup col tbody tr th td thead tfoot summary details sup sub mark header footer figure figcaption'.split(' '));
  const ignore=new Set('script style noscript iframe frame svg object embed template canvas form audio video link meta base math input button'.split(' '));
  const localImages=new Map(images);
  const frag=document.createDocumentFragment();let count=0;
  const safeCss=prop=>/^(?:color|background(?:-color)?|font(?:-size|-weight|-family|-style)?|line-height|letter-spacing|white-space|text-align|text-decoration|padding(?:-(?:left|right|top|bottom))?|margin(?:-(?:left|right|top|bottom))?|border(?:-(?:left|right|top|bottom))?(?:-radius|-style|-color|-width|-collapse)?|border-(?:top|bottom)-(?:left|right)-radius|display|gap|flex-direction|flex-wrap|justify-content|align-items|grid-template-columns|column-gap|row-gap|list-style-type|vertical-align|max-width|width|box-sizing|box-shadow)$/.test(prop);
  const declarations=rule=>Array.from(rule).filter(prop=>safeCss(prop)&&!/url\s*\(|image|expression|javascript:|@|\\|var\(|attr\(|[<>]/i.test(rule.getPropertyValue(prop)))
   .map(prop=>prop+':'+rule.getPropertyValue(prop)).join(';');
  function transfer(parent,n,depth=0){
   if(depth>40||++count>18000)return;
   if(n.nodeType===3){parent.append(document.createTextNode(n.data));return}
   if(n.nodeType!==1||ignore.has(n.localName))return;
   if(n.localName==='img'){
    const value=localImages.get(n.getAttribute('src')?.trim());
    if(typeof value==='string'&&/^data:image\/(?:png|gif|jpeg|webp);base64,[A-Za-z0-9+/]+=*$/.test(value)){
     const image=document.createElement('img');image.src=value;image.alt=n.alt||'';image.decoding='async';parent.append(image);
    }else if(n.alt)parent.append(document.createTextNode('['+n.alt+']'));
    return;
   }
   const child=allowed.has(n.localName)?document.createElement(n.localName):document.createDocumentFragment();
   if(child.nodeType===1){
    for(const attr of ['colspan','rowspan'])if(n.hasAttribute(attr)&&/^\d{1,2}$/.test(n.getAttribute(attr)))child.setAttribute(attr,n.getAttribute(attr));
    if(n.className&&typeof n.className==='string'&&/^[\p{L}\p{N} _-]{1,192}$/u.test(n.className))child.className=n.className;
    if(n.id&&/^[\p{L}\p{N}_-]{1,70}$/u.test(n.id))child.id=n.id;
    if(n.style)child.style.cssText=declarations(n.style);
   }
   for(const el of n.childNodes)transfer(child,el,depth+1);
   parent.append(child);
  }
  let css=':host{display:block;overflow:auto;contain:content;max-height:68vh;isolation:isolate;user-select:text}*{max-width:100%;box-sizing:border-box}img{height:auto}table{border-collapse:collapse}td,th{border:1px solid var(--border);padding:5px}pre{white-space:pre-wrap}';
  const embedded=Array.from(source.content.querySelectorAll('style'))
   .filter(s=>!s.parentElement?.closest('script,noscript,iframe,frame,svg,object,embed,template,canvas,form,audio,video,math,button,select,textarea'))
   .map(s=>s.textContent);
  const text=styles.concat(embedded).join('\n').slice(0,110000);
  if(text&&!/@import|url\s*\(|:host|::slotted|\\/i.test(text)){
   for(const r of sheet(text).cssRules){
    if(!r.style||!r.selectorText||r.selectorText.length>260||!/^[-\p{L}\p{N}_,\s.*#>:+~]+$/u.test(r.selectorText))continue;
    const key=r.selectorText.replace(/\b(?:html|body)\b/g,'.pt-preview-body');
    css+=key+'{'+declarations(r.style)+'}';
   }
  }
  for(const el of source.content.childNodes)transfer(frag,el);
  const body=document.createElement('article');body.className='pt-preview-body';body.append(frag);
  shadow.adoptedStyleSheets=[sheet(css)];shadow.replaceChildren(body);
  if(surface)surface.current=body;
  return ()=>{if(surface?.current===body)surface.current=null};
 },[html,images,styles,surface]);
 return h('article',{className:'pt-clean-html pt-box',ref:root});
}
function previewZoom(zoom,direction){
 if(!direction)return 100;
 return Math.max(60,Math.min(180,zoom+direction*15));
}
function PreviewZoom({zoom,resize}){
 return h('div',{className:'pt-hstack',role:'group','aria-label':'预览缩放',style:{gap:3}},
  cmd('−',()=>resize(z=>previewZoom(z,-1)),'',{disabled:zoom===60,title:'缩小','aria-label':'缩小','data-testid':'pt-preview-zoom-out'}),
  h('button',{type:'button',className:'pt-command',style:{width:62,justifyContent:'center',fontVariantNumeric:'tabular-nums'},
   title:'重置缩放 100%','aria-label':'重置缩放 100%','data-testid':'pt-preview-zoom-reset',onClick:()=>resize(100)},
   h('span',{'data-testid':'pt-preview-zoom-value'},zoom+'%')),
  cmd('+',()=>resize(z=>previewZoom(z,1)),'',{disabled:zoom===180,title:'放大','aria-label':'放大','data-testid':'pt-preview-zoom-in'}));
}
function documentOutline(target){
 const entries=[];
 for(const el of target.querySelectorAll('h1,h2,h3,h4,h5,h6,p[class],p[data-style-id],p[data-style-name],[aria-level],[data-outline-level]')){
  const tag=/^H([1-6])$/i.exec(el.tagName);
  const marker=[el.className,el.getAttribute('data-style-id'),el.getAttribute('data-style-name')].filter(x=>typeof x==='string').join(' ');
  const style=/(?:heading|标题|title)[^0-9]*([1-6])?/i.exec(marker);
  const aria=el.getAttribute('aria-level'),raw=el.getAttribute('data-outline-level');
  const rank=tag?+tag[1]:/^[1-6]$/.test(aria)?+aria:/^[0-5]$/.test(raw)?+raw+1:style?+(style[1]||1):0;
  if(!rank)continue;
  const text=(el.textContent||'').trim();
  if(text&&text.length<=140)entries.push({el,text,level:Math.min(rank,4)});
  if(entries.length===80)break;
 }
 return entries;
}
function previewSelection(target,cell){
 if(!target||target.isConnected===false)return '';
 const scope=target.getRootNode();
 const selection=scope.getSelection?.()||document.getSelection?.();
 if(selection&&!selection.isCollapsed&&selection.rangeCount){
  if(selection.rangeCount!==1)return '';
  const inside=r=>r&&target.contains(r.startContainer)&&target.contains(r.endContainer);
  if(!inside(selection.getRangeAt(0))){
   if(scope.nodeType!==11||typeof selection.getComposedRanges!=='function')return '';
   try{if(!inside(selection.getComposedRanges({shadowRoots:[scope]})[0]))return ''}catch{return ''}
  }
  return selection.toString().trim();
 }
 return cell?.node&&target.contains(cell.node)?cell.text.trim():'';
}
async function readWord(file,active,progress){
 if(!Number.isSafeInteger(file.size)||file.size<=0||file.size>32*1024*1024)throw Error('文档大小不适合预览');
 const bytes=new Uint8Array(file.size);let offset=0;
 while(active()&&offset<file.size){
  const part=await invoke('word',{reference:file.reference,offset,hash:file.hash});
  if(!active())return null;
  if(!part||part.offset!==offset||!Number.isSafeInteger(part.nextOffset)||part.nextOffset<=offset||
    part.nextOffset>file.size||part.totalBytes!==file.size||typeof part.chunkBase64!=='string'||part.chunkBase64.length>700000)
   throw Error('文档发生变化，请刷新预览');
  const raw=atob(part.chunkBase64);
  if(raw.length>524288||raw.length!==part.nextOffset-offset||part.byteLength!=null&&part.byteLength!==raw.length)
   throw Error('文档分块不完整，请刷新预览');
  for(let i=0;i<raw.length;i++)bytes[offset+i]=raw.charCodeAt(i);
  offset=part.nextOffset;progress(Math.round(offset/file.size*100));
 }
 return active()&&offset===file.size?bytes:null;
}
function DocumentPreview({file,zoom,surface}){
 const [query,ask]=R.useState(''),[status,set]=R.useState('正在载入文档…'),[sections,list]=R.useState([]),[pos,go]=R.useState(0);
 const [outline,toggle]=R.useState(false),[loading,wait]=R.useState(true),[problem,fail]=R.useState('');
 const generation=R.useRef(0);
 R.useLayoutEffect(()=>{
  const id=++generation.current,target=surface.current;
  const active=()=>generation.current===id&&surface.current===target&&!!target?.isConnected;
  let cleanup;
  const run=async()=>{
   await script('docx-vendor.js');if(!active())return;
   const bytes=await readWord(file,active,n=>set('正在载入 '+n+'%'));
   if(!bytes||!active())return;
   const rendered=await globalThis.__agyLoadOfficeVendor().renderDocx(bytes,target,null,{shouldMount:active});
   if(!active()){rendered?.dispose?.();return}
   if(!rendered)throw Error('文档未能完成排版');
   cleanup=()=>rendered.dispose?.();
   target.querySelectorAll('a').forEach(x=>x.removeAttribute('href'));
   list(documentOutline(target));set('');wait(false);
  };
  run().catch(e=>{if(active()){fail(e.message||'加载文档失败，请刷新预览');set('');wait(false)}});
  return()=>{generation.current++;cleanup?.()};
 },[file.hash,file.reference]);
 const seek=el=>{if(el&&surface.current?.contains(el))el.scrollIntoView({block:'center',inline:'nearest'})};
 const find=()=>{
  const q=query.trim().toLowerCase();if(!q||loading||!surface.current)return;
  const matches=[...surface.current.querySelectorAll('p,li,h1,h2,h3,h4,h5,h6')].filter(el=>el.textContent.toLowerCase().includes(q));
  if(matches.length===0){set('未找到');return}
  const at=pos%matches.length;
  seek(matches[at]);set((at+1)+' / '+matches.length);go(at+1);
 };
 return stack(line(cmd('目录大纲',()=>toggle(v=>!v),'',{'data-testid':'pt-doc-outline-toggle','aria-expanded':outline,disabled:loading||!!problem}),
   field(query,q=>{ask(q);go(0);if(!loading)set('')},{type:'search',placeholder:'查找文档中的文字','data-testid':'pt-doc-find',onKeyDown:e=>{if(e.key==='Enter'&&!e.nativeEvent?.isComposing){e.preventDefault();find()}}}),
   cmd('下一个',find,'',{'data-testid':'pt-doc-find-next',disabled:loading||!!problem||!query.trim()}),small(status)),
   problem&&alert(problem),
   h('div',{style:{display:'flex',flexWrap:'wrap',gap:10,minWidth:0,alignItems:'flex-start'}},
    outline&&h('nav',{'data-testid':'pt-doc-outline','aria-label':'目录大纲',className:'pt-box',style:{flex:'1 1 165px',maxHeight:'55vh',overflow:'auto',minWidth:0,padding:6}},
     sections.length?sections.map(({el,text,level},i)=>h('button',{type:'button',key:i,className:'pt-line',title:text,
      style:{paddingLeft:8+12*(level-1),wordBreak:'break-word'},onClick:()=>seek(el)},text)):small('未检测到标题')),
    h('div',{className:'pt-office-page',style:{minWidth:0,flex:'5 1 320px'},onClick:e=>{if(e.target.closest('a'))e.preventDefault()}},
     h('div',{style:{zoom:zoom/100,userSelect:'text'}},h('div',{ref:surface,'data-testid':'pt-doc-content'})))));
}
function Spreadsheet({file,zoom,surface,selected,onSelect,sheetState}){
 const [view,set]=R.useState(file),[query,enter]=R.useState(sheetState.current.query),[searchTerm,term]=R.useState(sheetState.current.query);
 const [selectedSheet,selectSheet]=R.useState(file.activeSheetIndex);
 const [busy,load]=R.useState(false),[problem,fail]=R.useState(''),seq=R.useRef(0);
 R.useLayoutEffect(()=>()=>{seq.current++},[]);
 const move=async(offset=0,sheet=view.activeSheetIndex,q=searchTerm)=>{
  const id=++seq.current;onSelect(null);selectSheet(sheet);load(true);fail('');
  try{
   const next=await invoke('sheet',{reference:file.reference,sheet,offset,query:q});
   if(id!==seq.current)return;
   if(next?.kind!=='sheet'||!Array.isArray(next.rows))throw Error('工作表未能正常返回');
   set(next);selectSheet(next.activeSheetIndex);term(q);sheetState.current={sheet:next.activeSheetIndex,query:q};
  }catch(e){if(id===seq.current){fail(e.message||'表格读取失败');enter(searchTerm);selectSheet(view.activeSheetIndex)}}
  finally{if(id===seq.current)load(false)}
 };
 const label=n=>{let name='';for(let i=n+1;i;i=Math.floor((i-1)/26))name=String.fromCharCode(65+(i-1)%26)+name;return name};
 const columns=Math.min(160,view.previewCols||view.totalCols||1);
 const search=()=>move(0,selectedSheet,query);
 const chooseCell=(e,address,text)=>{if(!busy)onSelect({address,text,node:e.currentTarget})};
 return stack(line(choice(selectedSheet,s=>{enter('');move(0,Number(s),'')},view.sheets.map(s=>[s.index,s.name]),{'data-testid':'pt-sheet-picker','aria-label':'工作表'}),
  field(query,enter,{placeholder:'搜索当前工作表',type:'search','data-testid':'pt-sheet-query',maxLength:150,onKeyDown:e=>{if(e.key==='Enter'&&!e.nativeEvent?.isComposing){e.preventDefault();search()}}}),
  cmd('查找',search,'search',{'data-testid':'pt-sheet-search'}),
  (query||searchTerm)&&cmd('清空',()=>{enter('');move(0,selectedSheet,'')},'',{'data-testid':'pt-sheet-clear'})),
  problem&&alert(problem),
  small((busy?'正在加载…  ':'')+format(view.matchedRows)+' 行 · '+format(view.totalCols)+' 列'+(view.totalCols>columns?' · 预览前 '+columns+' 列':'')+(selected?' · 已选择 '+selected.address:'')),
  h('div',{className:'pt-grid-scroll','aria-busy':busy},h('table',{className:'pt-sheet',style:{zoom:zoom/100,userSelect:'text'},ref:surface},h('thead',null,h('tr',null,h('th',null,'#'),...Array.from({length:columns},(_,i)=>h('th',{key:i},label(i))))),
   h('tbody',null,...view.rows.map(r=>h('tr',{key:r.index},h('th',null,r.index+1),...Array.from({length:columns},(_,i)=>{
    const text=String(r.cells[i]?.v??''),address=label(i)+(r.index+1);
    return h('td',{key:i,'data-testid':'pt-sheet-cell','data-cell':address,onClick:e=>chooseCell(e,address,text),
     style:{cursor:'text',userSelect:'text',background:selected?.address===address?'color-mix(in srgb,var(--primary) 14%,var(--card))':undefined}},text);
   })))))),
  line(cmd('上一页',()=>move(Math.max(0,view.rowOffset-view.rowLimit)),'',{'data-testid':'pt-sheet-prev',disabled:busy||view.rowOffset===0}),grow(),small('第 '+(Math.floor(view.rowOffset/view.rowLimit)+1)+' 页'),grow(),
   cmd('下一页',()=>move(view.rowOffset+view.rowLimit),'',{'data-testid':'pt-sheet-next',disabled:busy||view.rowOffset+view.rowLimit>=view.matchedRows})));
}
function FileActions({file}){
 const menu=R.useRef();
 const system=()=>{menu.current?.hidePopover();act(()=>invoke('openWith',{reference:file.reference}))};
 const show=e=>{
  e.preventDefault();const box=menu.current;if(!box)return;
  box.showPopover();
  box.style.left=Math.max(6,Math.min(innerWidth-box.offsetWidth-8,e.clientX||e.currentTarget.getBoundingClientRect().left))+'px';
  box.style.top=Math.max(6,Math.min(innerHeight-box.offsetHeight-8,e.clientY||e.currentTarget.getBoundingClientRect().bottom))+'px';
 };
 return h(F,null,h('strong',{className:'pt-column-text',tabIndex:0,'data-testid':'pt-file-title',onContextMenu:show,onKeyDown:e=>{if(e.key==='ContextMenu'||e.key==='F10'&&e.shiftKey)show(e)}},file.name),
  file.reference&&cmd('打开方式…',system,'open_in_new'),
  h('div',{className:'pt-file-menu',ref:menu,popover:'auto',role:'menu','data-testid':'pt-file-menu'},
   file.reference&&cmd('打开方式…',system,'open_in_new',{role:'menuitem'}),
   cmd('复制文件名',()=>{menu.current.hidePopover();copy(file.name)},'content_copy',{role:'menuitem'}),
   file.text&&cmd('复制正文',()=>{menu.current.hidePopover();copy(file.text)},'description',{role:'menuitem'})));
}
function Files({result}){
 const [file,set]=R.useState(result),[asText,toggle]=R.useState(false),[index,setIndex]=R.useState(0);
 const [zoom,resize]=R.useState(100),[selected,onSelect]=R.useState(null),[busy,load]=R.useState(false),[problem,fail]=R.useState('');
 const generation=R.useRef(0),surface=R.useRef(null),sheetState=R.useRef({sheet:result?.activeSheetIndex||0,query:''});
 R.useLayoutEffect(()=>()=>{generation.current++},[]);
 const disabled=file&&(file.kind==='disabled'||file.kind==='html'&&!extra.previewHtml||['word','sheet'].includes(file.kind)&&!extra.previewOffice);
 const loadFile=async op=>{
  const seq=++generation.current,active=()=>seq===generation.current;
  load(true);fail('');onSelect(null);
  try{
   let next;
   if(op==='peek')next=await invoke('peek');
   else if(op==='enablePreview'){
    const lock=file.lock||(file.kind==='html'?'previewHtml':'previewOffice');
    if(!['previewHtml','previewOffice'].includes(lock)||!await change({[lock]:true})||!active())return;
    if(file.kind!=='disabled')return;
    next=await invoke('enablePreview',{reference:file.reference,confirmed:true});
   }else if(op==='refreshPreview'&&file?.reference&&!disabled){
    next=await invoke('refreshPreview',{reference:file.reference,previewHtml:!!extra.previewHtml,previewOffice:!!extra.previewOffice,
     sheet:sheetState.current.sheet,query:sheetState.current.query});
   }else return;
   if(!active())return;
   if(!next?.kind||!next.reference)throw Error('请重新选择文件');
   sheetState.current={sheet:next.activeSheetIndex||0,query:op==='refreshPreview'&&next.kind==='sheet'?sheetState.current.query:''};
   if(op!=='refreshPreview'){resize(100);toggle(false)}
   set(next);setIndex(i=>i+1);
  }catch(e){if(active()&&e.message!==errorText.CANCELLED)fail(e.message||'刷新预览失败，请重新选择文件')}
  finally{if(active())load(false)}
 };
 const quote=()=>{
  if(busy||disabled)return;
  const snippet=previewSelection(surface.current,selected);
  if(!snippet){note('请选中预览中的文字或单击表格单元格');return}
  if(snippet.length>180000){note('所选文字过长，请缩小选区');return}
  // Local draft only. No filename, path, clipboard or automatic submission.
  open('draft',{input:snippet,draftKey:'selection-'+String(++seed)});
 };
 return stack(line(cmd('选择文件',()=>loadFile('peek'),'description',{disabled:busy}),grow(),small('在本机打开，不上传')),
  problem&&alert(problem),busy&&small('正在读取预览…'),!busy&&file?stack(
   line(h(FileActions,{file}),
    !disabled&&file.kind==='html'&&cmd(asText?'排版预览':'查看源码',()=>toggle(v=>!v)),
    !disabled&&file.text&&cmd('复制文本',()=>copy(file.text),'content_copy')),
   !disabled&&line(h(PreviewZoom,{zoom,resize}),grow(),
    cmd('引用到草稿',quote,'edit',{'data-testid':'pt-preview-quote',onMouseDown:e=>e.preventDefault(),title:'仅引用所选文字或已选单元格，保留原草稿'}),
    file.reference&&cmd('刷新预览',()=>loadFile('refreshPreview'),'refresh',{'data-testid':'pt-preview-refresh'})),
   disabled?stack(small('此格式预览已关闭。启用后可在「统计与增强」中再次关闭。'),cmd('启用并预览',()=>loadFile('enablePreview'),'visibility')):
    file.kind==='sheet'?h(Spreadsheet,{key:index,file,zoom,surface,selected,onSelect,sheetState}):file.kind==='word'?h(DocumentPreview,{key:index,file,zoom,surface}):
     file.kind==='html'&&!asText?stack(small('只显示正文、受限样式及同目录图片。脚本、表单与网络资源已禁用。'+(file.blockedCount?' 已忽略 '+file.blockedCount+' 个资源。':'')),h('div',{style:{zoom:zoom/100}},h(SafePage,{html:file.text,images:file.images,styles:file.styles,surface}))):
     h('pre',{className:'pt-box',ref:surface,style:{zoom:zoom/100,userSelect:'text'},'data-testid':'pt-preview-text'},file.text)):
   !busy&&box('可用格式',stack(h('p',null,'XLSX、CSV、TSV、DOCX、HTML、Markdown 和纯文本。'),small('可将文件直接拖进面板。表格支持分页检索、单元格引用和工作表切换。Word 支持目录、查找和分块加载。文档大小上限为 32 MB。'))));
}
Object.assign(errorText,{INVALID_REMOTE:'请检查主机、端口、远端目录和快照文件名',NO_SFTP:'系统没有可用的 OpenSSH SFTP 客户端',SFTP_FAILED:'SFTP 未完成。请检查主机是否已受信任、密钥登录和目录权限。',INVALID_SNAPSHOT:'该文件不是兼容的用量快照',SAME_DEVICE:'已跳过本机自己的用量快照'});
function SftpPanel({exec,busy}){
 const [remote,set]=R.useState({host:'',port:'22',folder:'',filename:''});
 const parseSsh=e=>{
  const destination=globalThis.__ptKeys.ssh(e.clipboardData.getData('text/plain'));
  if(destination===null)return;
  e.preventDefault();
  if(!destination)return note('无法识别 SSH 地址，请检查主机和端口。');
  const found=/^([^:]+?)(?::(\d+))?$/.exec(destination);
  if(!found)return note('请使用本机可识别的主机名。');
  set({...remote,host:found[1],port:found[2]||'22'});
 };
 const edit=(name,label)=>field(remote[name],v=>set({...remote,[name]:v}),{placeholder:label,'aria-label':label,maxLength:275,autoComplete:'off',spellCheck:false,onPaste:name==='host'?parseSsh:undefined});
 const valid=remote.host.trim()&&remote.folder.trim();
 return h('details',{className:'pt-box'},h('summary',null,'通过 SSH 同步'),stack(
  small('可粘贴 SSH 命令，只提取主机名和端口。使用 Windows OpenSSH 和已有的受信任主机，不保存地址或密码。'),
  line(edit('host','用户名@主机'),edit('port','SSH 端口')),edit('folder','已存在的远端目录'),
  h(Confirm,{label:'发布至 SSH 目录',disabled:busy||!valid,confirm:'向 '+remote.host+' 发布匿名统计，回读比对后更新本机对应的文件。',action:()=>exec('sftpPush',remote)}),
  edit('filename','另一台设备发布的 device-*.json 文件名'),
  h(Confirm,{label:'读取远端快照',disabled:busy||!valid||!remote.filename,confirm:'从 '+remote.host+' 读取这一份快照，在本机保留可识别的用量数据。',action:()=>exec('sftpPull',remote)})));
}
function Devices(){
 const [info,set]=R.useState(null),[busy,loading]=R.useState(false),[error,fail]=R.useState('');
 const exec=(op,params={})=>act(async()=>{
  loading(true);fail('');
  try{
   const setting=['deviceConnect','deviceDetach','deviceImport','sftpPull'].includes(op);
   const automatic=op==='deviceStatus'&&params.scan!==true;
   const scan=!automatic&&(params.scan===true||op!=='deviceDetach'&&(setting||settings.devices));
   const v=await invoke(op,{...params,confirmed:!automatic,scan});set(v);
   const previously=settings.devices;
   if(setting&&previously!==v.configured){if(!await change({devices:v.configured}))return}
   else if(!automatic&&settings.devices)api.refresh();
  }catch(e){fail(e.message)}finally{loading(false)}
 });
 R.useEffect(()=>{exec('deviceStatus')},[]);
 return stack(box('多设备用量汇总',stack(h('p',null,'使用两台电脑都能访问的文件夹。也支持已挂载的 SSH 或 WebDAV 目录。每台电脑各自选择同一目录，再手动发布本机快照。'),
  small('快照包含时间、模型、用量和耗时，不含对话内容、账户、文件路径或实际设备名。选择可信目录，其他有权限的人能够读取这些统计。'),
  line(cmd('选择共享目录',()=>exec('deviceConnect'),'folder',{disabled:busy}),cmd('导入快照',()=>exec('deviceImport'),'description',{disabled:busy}),cmd('导出脱敏快照',()=>exec('deviceExport'),'description',{disabled:busy})))),
  h(SftpPanel,{busy,exec}),
  info?.result==='unchanged'&&small('该设备已有相同或更新的统计，未重复合并。'),
  info?.result==='imported'&&small('已导入匿名统计。'),
  info?.filename&&line(small('已校验 '+info.filename),cmd('复制文件名',()=>copy(info.filename))),
  error&&alert(error),busy&&small('正在更新设备列表…'),
  info&&box('本机',stack(line(statusDot(info.configured?'running':'idle'),h('strong',null,info.name||'未绑定'),small(info.shared?'已选择共享目录':info.configured?'已导入本地快照':'未接入共享目录')),
    info.configured&&line(cmd(settings.devices?'暂停合并':'合并至概览',()=>change({devices:!settings.devices})),
      cmd('刷新设备',()=>exec('deviceStatus',{scan:true}),'refresh',{disabled:busy,'data-testid':'pt-refresh-devices'}),cmd('断开设备',()=>exec('deviceDetach'),'',
       {disabled:busy})),
    info.shared&&h(Confirm,{label:'发布本机统计',disabled:busy,confirm:'把最近 30 天的本机匿名统计写入所选共享目录。将替换这个设备自己的上一份统计。',action:()=>exec('devicePublish')}),
    info.configured&&!info.scanned&&small('点击「刷新设备」读取已接入的快照。'),
    info.published>0&&small('已写入 '+format(info.published)+' 条用量记录'),
    info.skipped>0&&small('已跳过 '+info.skipped+' 份无法验证的快照'))),
  info?.devices.length>0&&box('已连接的设备',...info.devices.map(d=>h('div',{className:'pt-line',key:d.id},ico('devices'),h('strong',null,d.name),small(clock(d.updated)),grow(),format(d.tokens)+' Token'))));
}
function Exchange(){
 const {CURRENCIES,CURRENCY_META,DEFAULT_FX_RATES}=globalThis.__ptMoney;
 const update=op=>act(async()=>{
  const r=await invoke(op,{confirmed:true});if(await change({rates:{...extra.rates,...r.rates},rateAt:r.updated}))note('换算表已更新');
 });
 return stack(box('显示币种',stack(choice(extra.currency,currency=>change({currency}),CURRENCIES.map(k=>[k,CURRENCY_META[k].label])),
  small(extra.rateAt?'最近一次读取 '+clock(extra.rateAt):'当前使用社区发布包中的参考值。联网更新和导入均由你手动发起。'),
  line(cmd('导入汇率 JSON',()=>update('rates')),h(Confirm,{label:'联网更新汇率',confirm:'向 open.er-api.com 查询公开美元汇率。只发送公开汇率请求，不发送任何用量或账号。',action:()=>update('fx')})))),
  box('1 美元可换算',h('div',{className:'pt-fx-list'},...CURRENCIES.map(k=>h('div',{key:k,className:'pt-line'},
    h('span',null,CURRENCY_META[k].label),h('strong',null,String(k==='USD'?1:extra.rates?.[k]||CURRENCY_META[k].fallback)),small(k==='USD'?'基础':extra.rates?.[k]?'已加载':'参考'))))));
}
const builtinOptions=[['default','默认'],['warm-paper','暖纸书卷'],['morandi','莫兰迪矿物'],['pixel-mascots','像素三玩偶']];
const bubbleOptions=[['accent','跟随强调色'],['slate','灰蓝'],['ocean','海蓝'],['sage','鼠尾草'],['sand','砂岩'],['plum','梅紫']];
let themeTimer=0,themeEpoch=0,themeBound=false;
const themeVisible=()=>screen==='appearance'&&toolRoot&&!toolRoot.hidden;
function stopThemeWatch(){
 ++themeEpoch;clearTimeout(themeTimer);themeTimer=0;
}
async function detachStyle(){
 const bound=themeBound;
 stopThemeWatch();themeBound=false;
 if(bound)await invoke('themeStop');
}
function watchStyle(onStop){
 stopThemeWatch();themeBound=true;const epoch=themeEpoch;
 async function poll(){
  if(epoch!==themeEpoch)return;
  if(!themeVisible()){await detachStyle().catch(()=>{});return}
  try{
   if(!document.hidden){
    const info=await invoke('themePoll');
    if(epoch!==themeEpoch)return;
    if(!themeVisible()){await detachStyle().catch(()=>{});return}
    if(!info.watch){themeBound=false;stopThemeWatch();onStop?.();return}
    if(typeof info.css==='string'){
     safeRules(info.css);
     await change({cssEnabled:!!info.css.trim(),customCss:info.css,customThemeId:''});
    }
   }
  }catch(e){if(epoch===themeEpoch)note(e.message)}
  if(epoch!==themeEpoch)return;
  if(!themeVisible()){await detachStyle().catch(()=>{});return}
  themeTimer=setTimeout(poll,1600);
 }
 themeTimer=setTimeout(poll,1600);
}
function Appearance(){
 const [fonts,list]=R.useState(allFonts),[keyword,find]=R.useState(''),[css,write]=R.useState(extra.customCss),[problem,fail]=R.useState('');
 const [name,label]=R.useState(''),[current,loadCurrent]=R.useState(null),[dirty,touch]=R.useState(false);
 const shelf=useData('themeList');
 const [linked,watch]=R.useState(!!themeTimer);
 const mounted=R.useRef(false);
 R.useLayoutEffect(()=>{
  mounted.current=true;
  return ()=>{mounted.current=false;detachStyle().catch(()=>{})};
 },[]);
 const active=()=>mounted.current&&themeVisible();
 R.useEffect(()=>{act(async()=>list([...new Set([...allFonts,...await invoke('fonts')])]))},[]);
 R.useEffect(()=>{if(!dirty)write(extra.customCss)},[extra.customCss,dirty]);
 const choices=[['','跟随应用'],...fonts.filter(f=>f.toLowerCase().includes(keyword.toLowerCase())||[extra.font,extra.codeFont].includes(f)).map(f=>[f,f])];
 const weights=[300,400,450,500,550,600,650,700].map(n=>[n,String(n)]);
 const go=async(fn)=>{try{fail('');await fn()}catch(e){fail(e.message)}};
 const stop=async()=>{await detachStyle();if(active())watch(false)};
 const use=async(text,item=null,live=false,token=themeEpoch)=>{
  if(!active()||token!==themeEpoch)return;
  safeRules(text);
  if(!live){const pending=stop();token=themeEpoch;await pending}
  if(!active()||token!==themeEpoch)return;
  if(!await change({customCss:text,cssEnabled:!!text.trim(),customThemeId:item?.id||''}))return;
  if(!active()||token!==themeEpoch)return;
  loadCurrent(item);write(text);touch(false);if(live){watchStyle(()=>watch(false));watch(true)}
 };
 const pick=live=>go(async()=>{
  const pending=stop(),token=themeEpoch;
  await pending;if(!active()||token!==themeEpoch)return;
  // Include pending pickers. Closing the tool revokes a file binding even
  // before there is a timer or a successful preference write.
  themeBound=live;
  try{
   const file=await invoke('readStyle',{confirmed:true,watch:live});
   await use(file.css,null,live&&file.watch,token);
  }finally{
   if(live&&token===themeEpoch&&!themeTimer)await detachStyle();
  }
 });
 const save=async(update=false)=>go(async()=>{
  safeRules(css);
  const item=await invoke(update?'themeSave':'themeNew',{confirmed:true,css,name,id:current?.id,revision:current?.revision});
  await use(item.css,item);label('');shelf.refresh();
 });
 const setPreset=async id=>go(async()=>{
  await stop();if(!active())return;loadCurrent(null);
  await change({builtinTheme:id,skin:'system',cssEnabled:false,customThemeId:''});
 });
 const palette=globalThis.__ptAppearance.userBubblePresets;
 return stack(
  box('字体与字重',stack(field(keyword,find,{type:'search',placeholder:'搜索已安装字体…'}),
   row('界面字体','',line(choice(extra.font,font=>change({font}),choices),choice(extra.weight,n=>change({weight:+n}),weights)),'fontFamily'),
   row('代码字体','',line(choice(extra.codeFont,codeFont=>change({codeFont}),choices),choice(extra.codeWeight,n=>change({codeWeight:+n}),weights)),'codeFamily'),
   h('p',null,'本地预览 · Powertools 0123456789'),h('code',null,'const speed = 36.4;'))),
  box('主题与气泡',stack(
   h('div',{className:'pt-theme-options'},...builtinOptions.map(([id,title])=>
    cmd(title,()=>setPreset(id),'',{key:id,'data-testid':'pt-theme-'+id,'aria-pressed':extra.builtinTheme===id}))),
   line(small('强调色'),choice(extra.skin,skin=>change({skin}),[['system','跟随主题'],['forest','松绿'],['ocean','海蓝'],['iris','鸢尾'],['graphite','石墨']]),grow(),
    cmd(extra.bubble?'关闭气泡':'启用气泡',()=>change({bubble:!extra.bubble}),'',{'data-testid':'pt-bubble-toggle'})),
   line(...bubbleOptions.map(([preset,title])=>h('button',{key:preset,type:'button',className:'pt-swatch','data-testid':'pt-bubble-'+preset,'aria-label':title,'aria-pressed':extra.bubblePreset===preset,
    style:{backgroundColor:palette[preset]},title,onClick:()=>change({bubblePreset:preset,bubble:true})})),
    h('input',{type:'color',value:extra.bubbleColor,'aria-label':'自定义气泡色',onChange:e=>change({bubbleColor:e.target.value,bubblePreset:'custom',bubble:true})}),small(bubbleOptions.find(([k])=>k===extra.bubblePreset)?.[1]||extra.bubbleColor)),
   line(small('混合强度'),h('input',{type:'range',min:10,max:100,value:Math.max(10,extra.bubbleStrength),'aria-label':'混合强度',className:'pt-grow',onChange:e=>change({bubbleStrength:+e.target.value})}),small(extra.bubbleStrength+'%')),
   h('div',{className:extra.builtinTheme==='pixel-mascots'?'pt-pixel-sample':''},h('div',{'data-testid':'pt-bubble-example',className:'surface-composer-card '+(extra.bubble?'pt-bubble':'')},'这是用户消息的预览。')))),
  box('自定义样式 (CSS)',stack(small('可保存多套主题。热重载仅在当前面板打开时读取你选中的本地文件。'),
    h(Guard,{state:shelf},data=>line(choice(current?.id||'',id=>go(async()=>{
     if(!id){loadCurrent(null);return}
     const next=await invoke('themeGet',{id});await use(next.css,next);
    }),[['','选择已存主题'],...data.entries.map(item=>[item.id,item.name])],{'aria-label':'已存主题','data-testid':'pt-theme-select'}),
    field(name,label,{placeholder:'新主题名称',maxLength:40,'data-testid':'pt-theme-name'}),cmd('另存为',()=>save(false),'',{disabled:!name.trim()||!css.trim(),'data-testid':'pt-theme-create'}))),
    h('textarea',{spellCheck:false,value:css,placeholder:'.pt-card { border-radius: 12px; }',onChange:e=>{write(e.target.value);touch(true)},maxLength:40000,'data-testid':'pt-style-code'}),
    linked&&line(statusDot('running'),small('已连接本地 CSS'),grow(),cmd('停止重载',()=>go(stop))),
    problem&&alert(problem),line(cmd('载入 CSS',()=>pick(false)),cmd('热重载文件',()=>pick(true)),grow(),
     current&&h(Confirm,{label:'保存主题',confirm:'将更新当前主题，若文件已被改动则停止。',action:()=>save(true)}),
     cmd('应用',()=>go(()=>use(css,current)),'',{'data-testid':'pt-style-apply'}),cmd('停用',()=>go(async()=>{await stop();await change({cssEnabled:false})}))))));
}
function Updates(){
 const [result,show]=R.useState(null),[busy,working]=R.useState(false);
 const releases=result?.releases||[];
 const failed=releases.filter(x=>x.error).length;
 const changed=releases.filter(x=>!x.error&&!x.match).length;
 return box('检查更新',stack(
  small('手动查询 GitHub 公开发布信息。不会自动下载或覆盖当前安装。'),
  line(choice(extra.updateChannel,v=>{change({updateChannel:v});show(null)},[['stable','稳定版 (Stable)'],['beta','包含测试版 (Beta)']]),
   h(Confirm,{label:'检查版本',disabled:busy,confirm:'访问两份公开的 GitHub 发布列表，不提交本机数据。',action:async()=>{
    working(true);try{show(await invoke('updates',{confirmed:true,channel:extra.updateChannel}))}finally{working(false)}
   }})),busy&&small('正在检查…'),result&&small([
    changed?'检测到依赖版本变动。':failed===releases.length?'':'已检查的依赖版本没有变化。',
    failed?failed+' 个来源未能读取，请稍后重试。':''
   ].join(''))));
}
function Maintenance(){
 const [candidate,set]=R.useState(null);
 return stack(box('配置迁移',stack(small('便携配置不含 CSS 源码、连接地址、供应商凭据、设备路径、会话内容或账号。导入前可以取消。'),
  line(cmd('导出 JSON',()=>act(async()=>{await invoke('exportConfig',{options:settings});note('便携设置已保存')})),
   cmd('选择配置',()=>act(async()=>set(await invoke('importConfig'))))),
  candidate&&line(cmd('取消',()=>set(null)),h(Confirm,{label:'应用配置',confirm:'用选中的可移植字段替换当前显示选项，目录和连接设置保留。',action:async()=>{
    const e=parse(candidate.suiteJson);if(await change({...candidate,...e})){set(null);note('配置已更新')}
   }})))),
  h(Updates),
  box('本地维护',stack(small('清空显示选项不会删除 Codex 历史和设备快照。'),
   h(Confirm,{label:'恢复默认设置',confirm:'重置显示设置，保留样式源码、已导入汇率和设备合并状态。',action:async()=>{
    if(await change({...defaults,...extras,devices:settings.devices,customCss:extra.customCss,rates:extra.rates,rateAt:extra.rateAt}))note('显示设置已重置')
   }}))));
}
Object.assign(features,{files:Files,devices:Devices,exchange:Exchange,appearance:Appearance,maintenance:Maintenance});

// Periods are discrete observations. Never connect values across an invalid
// estimate, an explicitly missing week, or a long interval without samples.
function quotaUnitPlot(points,width,lang,formatAxis,isToken=false,measuredAxis=0){
 const day=86400000,rows=[],seen=new Set();
 for(const p of points||[]){
  if(!p||p.key==null||seen.has(String(p.key)))continue;
  const at=Number.isFinite(p.start)?p.start:p.end;
  if(!Number.isFinite(at)||!Number.isFinite(+new Date(at)))continue;
  const key=String(p.key),valid=Number.isFinite(p.value)&&p.value>=0;
  const flags=Array.isArray(p.flags)?p.flags:[];
  // Only the displayed period's flags matter. An aligned week can include
  // an excluded late reading in its breakdown and still have a valid total.
  const sample=valid?['short_window','concentrated','late_sample'].find(flag=>flags.includes(flag)):undefined;
  seen.add(key);
  rows.push({key,at,valid,value:valid?p.value:null,label:p.label,sample,gap:!!p.gap||flags.includes('missing_week')});
 }
 rows.sort((a,b)=>a.at-b.at);
 const values=rows.filter(p=>p.valid).map(p=>p.value);
 if(!values.length)return null;
 const min=Math.min(...values),max=Math.max(...values);
 // A nonzero minimum span keeps tiny fluctuations from filling the plot.
 const raw=Math.max((max-min)/4,(max||1)/20),power=10**Math.floor(Math.log10(raw));
 const interval=power*([1,2,2.5,5,10].find(n=>n*power>=raw)||10);
 const step=isToken?Math.max(1,Math.ceil(interval)):Math.max(Number.MIN_VALUE,interval);
 let first=Math.max(0,Math.floor(min/step+1e-9)),last=Math.ceil(max/step-1e-9);
 if(last-first<3){first=Math.max(0,first-1);last=Math.max(last+1,first+3)}
 const height=width<420?202:226,top=14,base=height-29;
 const y=n=>base-(n-first)*(base-top)/(last-first);
 const ticks=[],numbers=new Intl.NumberFormat(lang,{notation:'compact',maximumSignificantDigits:4,useGrouping:false});
 for(let i=first;i<=last;i++){
  const value=i*step;
  if(!Number.isFinite(value))continue;
  // Use the cards' formatter for both the chosen Token unit and exchange rate.
  const label=formatAxis?String(formatAxis(value)):
   value>0&&(value<.0001||value>=1e15)?value.toExponential(2):numbers.format(value);
  if(!ticks.length||ticks[ticks.length-1].label!==label)ticks.push({label,value,y:y(i)});
 }
 // Leave room for tabular digits, wide Latin capitals and currency glyphs
 // before the SVG is mounted. Measure the actual font in the layout pass.
 const measure=label=>20+[...label].reduce((n,c)=>n+(/[,.\s]/.test(c)?5:/[MW]/.test(c)?12:c.charCodeAt(0)>255?14:8),0);
 // Keep exact labels whenever they fit. If a narrow viewport needs shorter
 // ticks, shorten the entire scale together and keep the original values
 // available on the points and in the selected-period readout.
 const budget=Math.max(62,Math.floor(width*.45));
 if(isToken&&ticks.some(t=>measure(t.label)>budget)){
  const compact=new Intl.NumberFormat('en-US',{notation:'compact',maximumFractionDigits:2});
  for(const tick of ticks){
   const label=compact.format(tick.value);
   tick.label=measure(label)<=budget?label:tick.value.toExponential(2).replace('e+','e');
  }
 }
 const axis=Math.max(measuredAxis,...ticks.map(t=>measure(t.label)));
 const showYear=new Date(rows[0].at).getFullYear()!==new Date(rows[rows.length-1].at).getFullYear();
 const pad=showYear?32:22,minimum=showYear?68:50;
 const two=n=>String(n).padStart(2,'0');
 let slot=0;
 rows.forEach((p,i)=>{
  const prev=rows[i-1],d=new Date(p.at);
  const gap=!!prev&&(p.gap||p.at-prev.at>1.45*7*day);
  // Keep the original estimate and spacing. Evidence flags alone isolate a
  // point from its neighbours and suppress both adjacent comparisons.
  p.gap=gap;
  p.continuous=!!prev&&prev.valid&&p.valid&&!gap&&!prev.sample&&!p.sample;
  if(prev)slot+=gap?2:1;
  p.slot=slot;
  p.date=(showYear?two(d.getFullYear()%100)+'/':'')+two(d.getMonth()+1)+'/'+two(d.getDate());
 });
 const plot=Math.max(width-axis,2*pad+slot*24),segments=[];
 let segment,xTick=-Infinity;
 rows.forEach((p,i)=>{
  p.x=slot?pad+(plot-2*pad)*p.slot/slot:plot/2;
  p.y=p.valid?y(p.value/step):base;
  if(p.valid){
   if(!p.continuous){segment=[];segments.push(segment)}
   segment.push(p);
  }
  p.tick=i===rows.length-1||(p.x-xTick>=minimum&&plot-pad-p.x>=minimum);
  if(p.tick)xTick=p.x;
 });
 return {rows,axis,plot,height,top,base,ticks,segments:segments.filter(s=>s.length>1)};
}
function QuotaUnitChart({points,selectedKey,onSelect,unit,formatValue}){
 const host=R.useRef(null),scroll=R.useRef(null),lang=language();
 const [width,resize]=R.useState(480),[peek,inspect]=R.useState(null);
 const gradient='pt-unit-'+R.useId().replace(/[^a-z0-9_-]/gi,'');
 R.useLayoutEffect(()=>{
  const el=host.current;
  const measure=()=>{if(el.clientWidth>0)resize(el.clientWidth)};
  measure();
  const observer=new ResizeObserver(measure);observer.observe(el);
  return ()=>observer.disconnect();
 },[]);
 const [measuredAxis,reserveAxis]=R.useState(0);
 const chart=R.useMemo(()=>quotaUnitPlot(points,width,lang,formatValue,unit==='Token',measuredAxis),[points,width,lang,unit,formatValue,measuredAxis]);
 const labels=chart?.ticks.map(t=>t.label).join('\n');
 R.useLayoutEffect(()=>{
  const axis=host.current?.querySelector?.('.pt-unit-y-axis');
  if(!axis)return;
  // SVG units match the label coordinates even under WebView zoom. Include
  // the glyph overhang, the 9px end inset and 6px of leading clearance.
  const measure=()=>{
   let span=0;
   for(const el of axis.children){
    const bounds=el.getBBox();
    if(bounds.width>0)span=Math.max(span,el.getComputedTextLength(),Number(el.getAttribute('x'))-bounds.x);
   }
   if(Number.isFinite(span)&&span>0)reserveAxis(Math.ceil(span)+15);
  };
  measure();
  const observer=new ResizeObserver(measure);
  for(const el of axis.children)observer.observe(el);
  return ()=>observer.disconnect();
 },[labels]);
 const rows=chart?.rows||[],selected=rows.find(p=>p.key===String(selectedKey))||rows[rows.length-1];
 const amounts=R.useMemo(()=>new Map(rows.filter(p=>p.valid).map(p=>[p.key,formatValue(p.value)])),[chart,formatValue]);
 const ensure=x=>{
  const el=scroll.current;
  if(!el||!Number.isFinite(x))return;
  const edge=Math.min(34,el.clientWidth/3);
  if(x-edge<el.scrollLeft)el.scrollLeft=Math.max(0,x-edge);
  else if(x+edge>el.scrollLeft+el.clientWidth)el.scrollLeft=x+edge-el.clientWidth;
 };
 R.useLayoutEffect(()=>{ensure(selected?.x)},[width,chart?.plot,selected?.key,selected?.x]);
 const title=text('每 1 份 Plus 预计满额','Estimated full allowance per Plus unit');
 const props={className:'pt-unit-chart','data-testid':'pt-unit-chart',ref:host,role:'group','aria-label':title+' · '+unit};
 if(!chart)return h('div',props,h('div',{className:'pt-unit-empty','data-testid':'pt-unit-empty'},
  text('暂无可估算的周期','No period estimates available')));
 const {axis,plot,height,top,base,ticks,segments}=chart;
 const hover=rows.find(p=>p.key===peek?.key),active=hover||selected;
 const color='var(--pt-unit-color,var(--primary))';
 const missing=text('数据不足','Insufficient data');
 const showName=p=>p.label||p.date;
 const showValue=p=>p.valid?amounts.get(p.key):missing;
 const sampleNote=p=>p.sample==='short_window'?text('短时样本 · 不参与环比','Short sample · comparison excluded'):
  p.sample==='concentrated'?text('样本集中 · 不参与环比','Concentrated sample · comparison excluded'):
  p.sample==='late_sample'?text('缺少周期前段读数 · 不参与环比','Missing early readings · comparison excluded'):'';
 const show=p=>inspect({key:p.key,offset:scroll.current?.scrollLeft||0});
 const clear=()=>inspect(null);
 const pick=p=>{ensure(p.x);onSelect(p.key)};
 function navigate(e,i){
  if(e.altKey||e.ctrlKey||e.metaKey||e.isComposing)return;
  if(e.key==='Escape'){if(peek){e.preventDefault();e.stopPropagation();clear()}return}
  let next=i;
  if(e.key==='ArrowLeft')next=Math.max(0,i-1);
  else if(e.key==='ArrowRight')next=Math.min(rows.length-1,i+1);
  else if(e.key==='Home')next=0;
  else if(e.key==='End')next=rows.length-1;
  else if(e.key!=='Enter'&&e.key!==' ')return;
  e.preventDefault();e.stopPropagation();
  const p=rows[next];
  ensure(p.x);
  if(next!==i)e.currentTarget.parentNode.children[next]?.focus({preventScroll:true});
  show(p);onSelect(p.key);
 }
 function tip(p){
  const prev=rows[rows.indexOf(p)-1];
  const delta=p.continuous&&prev.value>0?(p.value/prev.value-1)*100:null;
  const change=Number.isFinite(delta)?(Math.abs(delta)<.05?0:delta).toFixed(1):null;
  const caution=sampleNote(p)||(prev?.sample&&!p.gap?text('上期样本有限 · 不参与环比','Limited prior sample · comparison excluded'):'');
  const trend=caution?'unknown':change>0?'up':change<0?'down':'flat';
  const size=Math.max(1,Math.min(216,width-12)),x=axis+p.x-peek.offset;
  const left=Math.max(6,Math.min(width-size-6,x-size/2));
  const style={width:size,left,...(p.y>height/2?{bottom:height-p.y+12}:{top:p.y+12})};
  const detail=caution?caution:change!==null?text('较上一周期 ','vs. prior period ')+(change>0?'+':'')+change+'%':
   text('暂无相邻周期对比','No prior-period comparison');
  return h('div',{className:'pt-unit-tooltip','data-testid':'pt-unit-tooltip',role:'tooltip',style},
   h('div',{className:'pt-unit-tip-date'},showName(p)),
   h('div',{className:'pt-unit-tip-value'},showValue(p)),
   p.valid&&h('div',{className:'pt-unit-tip-delta','data-trend':trend},detail));
 }
 const curves=segments.map(line=>{
  const d=line.map(({x,y},i)=>(i?'L':'M')+x.toFixed(2)+' '+y.toFixed(2)).join(' ');
  const area=d+' V'+base+' H'+line[0].x.toFixed(2)+' Z';
  return h('g',{key:'segment-'+line[0].key},
   h('path',{className:'pt-unit-fill',d:area,fill:'url(#'+gradient+')',stroke:'none'}),
   h('path',{className:'pt-unit-line','data-testid':'pt-unit-path',d,fill:'none',stroke:color,strokeWidth:2.25,strokeLinejoin:'round',strokeLinecap:'round'}));
 });
 const marks=rows.map(p=>{
  const marked=p===selected||p===hover;
  const sampleClass=p.sample?' is-short-sample':'';
  return h('g',{key:'mark-'+p.key},
   p.tick&&h('text',{className:'pt-unit-axis',x:p.x,y:height-7,textAnchor:'middle'},p.date),
   marked&&h('circle',{className:'pt-unit-halo'+sampleClass,cx:p.x,cy:p.y,r:p.sample?11:9}),
   p.valid?h('circle',{className:'pt-unit-dot'+sampleClass+(p===selected?' is-selected':'')+(p===hover?' is-hovered':''),
    'data-testid':'pt-unit-point','data-key':p.key,'data-sample':p.sample,cx:p.x,cy:p.y,
    r:p.sample?(marked?6.3:5.3):marked?5:3.6,fill:p.sample?'var(--card)':color,strokeWidth:p.sample?2.3:1.6}):
    h('line',{className:'pt-unit-gap',x1:p.x-4,x2:p.x+4,y1:base,y2:base,strokeWidth:2.5,strokeLinecap:'round'}));
 });
 const hits=rows.map((p,i)=>{
  const left=i?(rows[i-1].x+p.x)/2:0,right=i+1<rows.length?(p.x+rows[i+1].x)/2:plot;
  return h('rect',{key:'hit-'+p.key,role:'button',tabIndex:p===selected?0:-1,'aria-pressed':p===selected,
   'aria-label':showName(p)+' · '+showValue(p)+(p.sample?' · '+sampleNote(p):''),'data-testid':'pt-unit-hit',
   'data-key':p.key,'data-valid':String(p.valid),'data-sample':p.sample,
   className:'pt-unit-hit',x:left,y:1,width:right-left,height:height-2,fill:'transparent',
   onPointerEnter:e=>{if(e.pointerType!=='touch')show(p)},onPointerLeave:clear,
   onFocus:()=>show(p),onBlur:clear,onClick:()=>pick(p),onKeyDown:e=>navigate(e,i)});
 });
 return h('div',props,
  h('div',{className:'pt-unit-note'},text('按周期起始日','Period start')+
   (rows.length===1?' · '+text('仅 1 个周期','One period'):rows.some(p=>!p.valid||p.gap)?' · '+text('缺少数据的周期不连线','Gaps indicate missing data'):'')),
  h('div',{className:'pt-unit-stage'},
   h('svg',{className:'pt-unit-y-axis',width:axis,height,'aria-hidden':true},
    ...ticks.map((t,i)=>h('text',{className:'pt-unit-axis',key:'axis-'+i,x:axis-9,y:t.y+4,textAnchor:'end'},t.label))),
   h('div',{className:'pt-unit-scroll',ref:scroll,onScroll:e=>{if(peek&&Math.abs(peek.offset-e.currentTarget.scrollLeft)>1)clear()}},
    h('svg',{width:plot,height,viewBox:'0 0 '+plot+' '+height,style:{width:plot,maxWidth:'none'},className:'pt-unit-plot',
     'data-testid':'pt-unit-plot',role:'group','aria-label':title},
     h('defs',null,h('linearGradient',{id:gradient,x1:'0%',x2:'0%',y1:'0%',y2:'100%'},
      h('stop',{offset:'0%',stopColor:color,stopOpacity:.2}),h('stop',{offset:'100%',stopColor:color,stopOpacity:.015}))),
     // A segment and its first mark share a period. Isolate the lists so
     // changing the grid cannot leave stale paths after a metric switch.
     h('g',{'aria-hidden':true},
      h('g',{key:'grid'},...ticks.map((t,i)=>h('line',{key:'grid-'+i,className:'pt-unit-grid',x1:0,y1:t.y,x2:plot,y2:t.y}))),
      h('g',{key:'segments'},...curves),
      h('line',{key:'guide',className:'pt-unit-guide',x1:active.x,x2:active.x,y1:top,y2:base}),
      h('g',{key:'marks'},...marks)),
     h('g',null,...hits))),
   hover&&tip(hover)));
}

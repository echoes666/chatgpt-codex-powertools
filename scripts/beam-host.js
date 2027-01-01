// Bind the upstream animation to the application-owned, non-interactive surface.
// The composer host supplies geometry, style and (only if eligible) a remaining percentage.
// A separate view receives only anonymous sidebar rectangles and display parameters.
const bridge=window.chrome?.webview;
const send=value=>bridge?.postMessage(JSON.stringify(value));
const frame=document.getElementById('frame');
// React owns only the animated scene. The readout is its static sibling, so
// mounting a new arc, fallback or canvas cannot unmount the percentage.
const scene=document.createElement('div');
scene.className='pt-beam-scene';frame.append(scene);
const root=createRoot(scene);
let state=null,lastKind='';
// As in AGY on Windows, use the browser's own animation frame clock.
// The native host already suspends the surface when it is covered or inactive.
const motion=globalThis.__ptMotion||null;
let sidebar=null;
function createSidebar(){
 const api=sidebarRenderer(document),html=document.documentElement;
 const stage=document.createElement('div'),css=document.createElement('style');
 stage.id='pt-sidebar-beams';stage.setAttribute('aria-hidden','true');
 css.textContent=api.css+sidebarToneCss+
  '#pt-sidebar-beams{position:absolute;left:0;top:0;overflow:hidden;transform-origin:0 0;pointer-events:none;user-select:none}'+
  '#pt-sidebar-beams .pt-sidebar-beam-row{position:absolute;isolation:isolate;overflow:hidden!important;contain:layout paint style;pointer-events:none;background:transparent}'+
  '#pt-sidebar-beams [data-selected="true"]::before{content:"";position:absolute;inset:0;border-radius:inherit;box-shadow:inset 0 0 0 1px rgb(0 0 0/.08);pointer-events:none}'+
  'html.dark #pt-sidebar-beams [data-selected="true"]::before{box-shadow:inset 0 0 0 1px rgb(255 255 255/.10)}'+
  '#pt-sidebar-beams [data-effect="sweep"] .agy-sb-beam-glow{mask-image:linear-gradient(to top,#000 0%,#000 10%,transparent 43%)}'+
  '#pt-sidebar-beams [data-effect="pulse-outside"] .agy-sb-beam-layer{inset:4px 3px;border-radius:max(0px,calc(var(--pt-side-radius) - 3px))}'+
  '#pt-sidebar-beams [data-effect="pulse-inner"] .agy-sb-beam-glow{mask-image:linear-gradient(to bottom,#000,transparent 45%,transparent 55%,#000),linear-gradient(to right,#000,transparent 16px,transparent calc(100% - 16px),#000);mask-composite:add}';
 document.head.append(css);document.body.append(stage);
 const rows=[],shifts=new WeakMap();
 let scale=1,epoch=performance.now(),elapsed=0,speed=1,rate=0,animations=[],cancel=null,ack=0,generation=0;
 const attr=(el,name,val)=>{if(el.getAttribute(name)!==String(val))el.setAttribute(name,String(val))};
 const style=(el,name,value)=>{if(el.style.getPropertyValue(name)!==value)el.style.setProperty(name,value)};
 function resize(){
  const ratio=scale/(devicePixelRatio||1);
  stage.style.transform=Math.abs(ratio-1)<.0001?'none':'scale('+ratio+')';
 }
 function stopClock(){
  if(cancel)cancel();
  cancel=null;
 }
 function tick(now){
  cancel=null;
  if(!rate||!motion?.active||!animations.length)return;
  const ms=elapsed+(now-epoch)*speed;
  for(const entry of animations){
   const a=entry.animation;
   if(a.pending)continue;
   if(a.playState==='running'){a.pause();continue}
   if(a.playState==='paused')a.currentTime=(ms+entry.shift)/speed;
  }
  cancel=motion.requestFrame(tick);
 }
 function clocks(){
  stopClock();animations=[];
  const ms=elapsed+(performance.now()-epoch)*speed;
  for(const a of stage.getAnimations?.({subtree:true})||[]){
   if(!a.animationName?.startsWith('agy-sb-'))continue;
   const row=a.effect?.target?.closest('.pt-sidebar-beam-row');
   const shift=shifts.get(row)||0;
   a.currentTime=(ms+shift)/speed;
   if(rate&&motion?.active){a.pause();animations.push({animation:a,shift})}
   else if(a.playState==='paused')a.play();
  }
  if(animations.length)cancel=motion.requestFrame(tick);
 }
 function makeRow(index){
  const row=document.createElement('div'),layer=document.createElement('span');
  row.className='pt-sidebar-beam-row';row.dataset.testid='pt-sidebar-beam-row';
  row.dataset.agySbRunning='true';
  layer.className='agy-sb-beam-layer';layer.dataset.agyPowertoolsRoot='sidebar-beam';
  layer.setAttribute('aria-hidden','true');api.mountBeam(layer);row.append(layer);
  // Phase is time-based and intentionally staggered, independent of refresh frequency.
  shifts.set(row,(215+index*437)%2800);
  stage.append(row);rows.push(row);return row;
 }
 function paint(p){
  const version=Number.isSafeInteger(p.generation)&&p.generation>0?p.generation:0;
  if(version&&version<generation)return;
  generation=version;
  const enabled=p.motion!==false&&p.enabled!==false&&p.sidebarRunningBeam!==false;
  const nextRate=enabled&&[15,24,30,45,60].includes(p.fps)?p.fps:0;
  const nextSpeed=Number.isFinite(p.speed)?Math.min(2,Math.max(.25,p.speed)):1;
  const nextEffect=api.resolveEffectiveStyle({sidebarRunningBeamStyle:p.effect==='pulse'?'pulse-inner':p.effect==='pulse-outer'?'pulse-outside':p.effect});
  const tones=sidebarTones(p.palette,p.activityColor,p.colors,!!p.dark);
  const palette=tones.name;
  const tone=palette==='quota'&&['critical','warning','ok'].includes(p.quotaTone)?p.quotaTone:'';
  let dirty=rate!==nextRate||speed!==nextSpeed||html.dataset.agySbStyle!==nextEffect||html.dataset.agySbPalette!==tones.cssPalette;
  const now=performance.now();elapsed+=(now-epoch)*speed;epoch=now;speed=nextSpeed;rate=nextRate;
  motion?.sync(enabled,rate);
  scale=Number.isFinite(p.scale)&&p.scale>=.5&&p.scale<=5?p.scale:1;
  html.classList.toggle('dark',!!p.dark);
  attr(html,'data-agy-sb-style',nextEffect);attr(html,'data-agy-sb-palette',tones.cssPalette);
  attr(html,'data-sidebar-fps',rate);style(html,'--agy-sb-beam-speed',String(speed));
  if(tone)attr(html,'data-agy-sb-quota-tone',tone);else html.removeAttribute('data-agy-sb-quota-tone');
  const custom=palette==='accent'&&Array.isArray(p.colors)&&p.colors.length===5&&
   p.colors.every(c=>Array.isArray(c)&&c.length===4&&c.every(v=>Number.isFinite(v)&&v>=0&&v<=1));
  const stops=custom?api.expandPaletteStops(p.colors.map(c=>'rgba('+c.slice(0,3).map(v=>Math.round(v*255)).join(',')+','+c[3]+')')):null;
  style(html,'--primary',palette==='chatgpt'?tones.vars['--pt-side-edge-2']:p.dark?'#78afff':'#2563c9');
  const valid=[p.width,p.height].every(n=>Number.isFinite(n)&&n>0&&n<=32768);
  stage.style.width=(valid?p.width/scale:0)+'px';stage.style.height=(valid?p.height/scale:0)+'px';resize();
  const input=valid&&enabled&&Array.isArray(p.rows)?p.rows.slice(0,64):[];
  let count=0;
  for(const item of input){
   if(!item||![item.x,item.y,item.w,item.h].every(Number.isFinite))continue;
   const {x,y,w,h}=item;
   if(w<=0||h<=0||x<0||y<0||x+w>p.width+1||y+h>p.height+1)continue;
   const status=item.state??item.status;
   const waiting=status==='approval'||status==='waiting';
   if(!waiting&&status!=='running'&&status!=='stopping')continue;
   const row=rows[count]||makeRow(count);
   const radius=Math.max(0,Math.min(Number.isFinite(item.corner)?item.corner:10*scale,w/2,h/2))/scale+'px';
   const kind=waiting?'approval':'running';
   if(row.dataset.state!==kind)dirty=true;
   attr(row,'data-state',kind);attr(row,'data-agy-sb-state',waiting?'waiting':'running');
   attr(row,'data-selected',item.selected===true);attr(row,'data-effect',nextEffect);attr(row,'data-palette',palette);
   style(row,'left',x/scale+'px');style(row,'top',y/scale+'px');
   style(row,'width',w/scale+'px');style(row,'height',h/scale+'px');
   style(row,'--pt-side-radius',radius);style(row,'border-radius',radius);
   for(let i=0;i<6;i++){
    const key='--agy-stop-'+i,edge='--pt-side-edge-'+i;
    if(palette==='chatgpt'){
     style(row,key,tones.vars[key]);style(row,edge,tones.vars[edge]);
    }else{
     row.style.removeProperty(edge);
     if(stops&&!waiting)style(row,key,stops[i]);else row.style.removeProperty(key);
    }
   }
   count++;
  }
  if(rows.length!==count)dirty=true;
  while(rows.length>count)rows.pop().remove();
  if(dirty)clocks();
  if(ack)cancelAnimationFrame(ack);
  ack=0;
  if(version)ack=requestAnimationFrame(()=>{
   if(version!==generation)return;
   ack=requestAnimationFrame(()=>{
    ack=0;
    if(version===generation)send({action:'sidebarPainted',page:version});
   });
  });
 }
 function dispose(){
  generation=0;if(ack)cancelAnimationFrame(ack);
  stopClock();animations=[];motion?.sync(false);stage.remove();css.remove();
  for(const name of ['data-agy-sb-style','data-agy-sb-palette','data-agy-sb-quota-tone','data-sidebar-fps'])html.removeAttribute(name);
  html.style.removeProperty('--agy-sb-beam-speed');html.style.removeProperty('--primary');
  frame.hidden=false;
 }
 return {paint,dispose,resize};
}
function draw(){
 if(sidebar){sidebar.resize();return}
 const p=state;
 if(!p)return;
 // The transparent window can grow above the composer without moving the
 // actual border or resizing a working canvas. All host coordinates are pixels.
 const clear=()=>{setQuotaLabel(null);root.render(null)};
 if(innerWidth<20||innerHeight<20)return clear();
 motion?.sync(p.motion!==false,Number(p.fps)||0);
 const physical=Number(p.scale)||1,ratio=physical/(devicePixelRatio||1);
 const pad=Math.max(6,Math.ceil(4.4*p.thickness+1.6));
 const rectangle=[p.frameX,p.frameY,p.frameW,p.frameH];
 // An all-zero tuple is the host's legacy padding-only layout.
 const local=rectangle.some(v=>v!=null&&v!==0);
 if(physical<.5||physical>5||!Number.isFinite(p.width)||!Number.isFinite(p.height)||
    local&&(!rectangle.every(Number.isFinite)||p.frameX<0||p.frameY<0||
      p.frameX+p.frameW>p.width+1||p.frameY+p.frameH>p.height+1))return clear();
 const left=local?p.frameX/physical:pad,top=local?p.frameY/physical:pad;
 const box={w:local?p.frameW/physical:p.width/physical-2*pad,
  h:local?p.frameH/physical:p.height/physical-2*pad,r:p.radius};
 if(!Number.isFinite(box.w)||!Number.isFinite(box.h)||box.w<20||box.h<20)return clear();
 const valid=p.empty===true&&Number.isFinite(p.halo)&&p.halo>=0&&p.halo<=100&&typeof p.weekly==='boolean';
 const quota=valid&&!p.running;
 const compact=box.h<60;
 const room=valid&&local&&p.focused===true&&p.quotaRoom===true&&box.w>=220&&box.h>=35&&
  top+.5/physical>=(compact?14:8);
 if(!room)setQuotaLabel(null);
 document.documentElement.classList.toggle('dark',p.dark);
 frame.style.inset=top+'px auto auto '+left+'px';
 frame.style.width=box.w+'px';frame.style.height=box.h+'px';
 frame.style.transformOrigin=(-left)+'px '+(-top)+'px';
 frame.style.transform=Math.abs(ratio-1)<.001?'none':'scale('+ratio+')';
 const paletteKey=p.mono?'mono':({gemini:'gemini',blue:'blue',aurora:'aurora',purple:'neon',rainbow:'colorful',quota:'quota'})[p.palette]||'chatgpt';
 const quotaTone=paletteKey==='quota'&&['critical','warning','ok'].includes(p.quotaTone)?p.quotaTone:'';
 // A missing or expired window follows the same native accent as the host.
 // Supply the fallback RGB directly, so no recurring CSS or quota probe is needed.
 p.quotaAccent=paletteKey==='quota'&&!quotaTone&&Array.isArray(p.quotaAccent)&&p.quotaAccent.length===3&&
  p.quotaAccent.every(x=>Number.isFinite(x)&&x>=0&&x<=1)?p.quotaAccent:null;
 const workingLayer=!quota&&p.activity!==false&&p.motion!==false;
 if(workingLayer&&['chatgpt','mono','blue'].includes(paletteKey)){
  if(!Array.isArray(p.colors)||p.colors.length!==5||!p.colors.every(c=>Array.isArray(c)&&c.length===4&&c.every(v=>Number.isFinite(v)&&v>=0&&v<=1))){
   clear();send({action:'fault'});return;
  }
  BEAM_PALETTES[paletteKey]=p.colors;
 }
 // Keep one canvas and the same animation phase through host theme changes.
 p.colorKey=JSON.stringify([paletteKey,quotaTone,p.quotaAccent,p.dark,p.colors,p.scale,p.speed,p.thickness]);
 frame.toggleAttribute('data-static',p.motion===false);
 if(room)setQuotaLabel(p,compact);
 // The afterglow and the idle arc are independent of the numeric overlay.
 root.render(h(R.Fragment,null,
  workingLayer&&h(ComposerWorkingBeam,{frame,box,active:p.running,paletteKey,quotaTone,speedScale:p.speed,thicknessScale:p.thickness}),
  quota&&h(Halo,{box,pct:p.halo,beamActive:false,weekly:p.weekly,haloTone:p.haloTone})));
}
const quotaLabel=document.createElement('span');
quotaLabel.className='pt-quota-label';
quotaLabel.setAttribute('data-testid','pt-quota-label');
quotaLabel.setAttribute('aria-hidden','true');
quotaLabel.setAttribute('translate','no');
const quotaText=document.createTextNode('');
quotaLabel.append(quotaText);
function setQuotaLabel(p,compact){
 if(!p){
  frame.removeAttribute('data-quota-visible');
  if(quotaLabel.parentNode)quotaLabel.remove();
  if(quotaText.data)quotaText.data='';
  return;
 }
 const label=(p.weekly?'周 ':'5h ')+p.halo.toFixed(1)+'%';
 if(quotaText.data!==label)quotaText.data=label;
 const set=(name,value)=>{if(quotaLabel.dataset[name]!==value)quotaLabel.dataset[name]=value};
 set('compact',String(compact));
 set('window',p.weekly?'weekly':'5h');
 set('haloTone',p.haloTone==='monochrome'?'monochrome':'semantic');
 set('tone',p.halo<20?'critical':p.halo<50?'warning':'ok');
 if(quotaLabel.parentNode!==frame){
  frame.append(quotaLabel);
  frame.setAttribute('data-quota-visible','');
 }
}
const changes=new MutationObserver(()=>{
 const beam=scene.querySelector('[data-testid="agy-composer-working-beam"]');
 const kind=beam?.localName;
 if(!kind){lastKind='';return}
 if(kind===lastKind)return;
 lastKind=kind;
 send({action:kind==='canvas'?'canvas':'vector'});
});
changes.observe(scene,{childList:true});
bridge?.addEventListener('message',e=>{
 const data=e.data;
 if(data?.type==='sidebar'){
  if(!sidebar){
   if(state){state=null;setQuotaLabel(null);root.render(null);lastKind=''}
   frame.hidden=true;sidebar=createSidebar();
  }
  sidebar.paint(data);return;
 }
 if(data?.type==='beam'){if(sidebar){sidebar.dispose();sidebar=null}state=data;draw()}
 if(data?.type==='suspend'){
  if(sidebar){sidebar.dispose();sidebar=null}
  state=null;setQuotaLabel(null);root.render(null);lastKind='';motion?.sync(false);
 }
});
window.matchMedia?.('(prefers-color-scheme: dark)').addEventListener('change',()=>send({action:'themeHint'}));
window.addEventListener('resize',draw);
window.addEventListener('error',()=>send({action:'fault'}));
window.addEventListener('load',()=>send({action:'ready'}));

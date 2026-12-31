// Bind the upstream animation to the application-owned, non-interactive surface.
// Geometry, palette and animation preferences are the only messages sent here.
const bridge=window.chrome?.webview;
const send=value=>bridge?.postMessage(JSON.stringify(value));
const frame=document.getElementById('frame');
const root=createRoot(frame);
let previous=0,state=null,lastKind='';
const motion={
 active:true,
 requestFrame(callback){
  let id;
  const tick=t=>{
   if(t-previous<1000/144-.55){id=requestAnimationFrame(tick);return}
   previous=t;callback(t);
  };
  id=requestAnimationFrame(tick);
  return ()=>cancelAnimationFrame(id);
 }
};
function draw(){
 const p=state;
 if(!p||innerWidth<20||innerHeight<20)return;
 const physical=Number(p.scale)||1,ratio=physical/(devicePixelRatio||1);
 const pad=Math.max(6,Math.ceil(4.4*p.thickness+1.6));
 const box={w:p.width/physical-2*pad,h:p.height/physical-2*pad,r:p.radius};
 if(box.w<20||box.h<20)return;
 document.documentElement.classList.toggle('dark',p.dark);
 frame.style.inset=pad+'px auto auto '+pad+'px';
 frame.style.width=box.w+'px';frame.style.height=box.h+'px';
 frame.style.transformOrigin=(-pad)+'px '+(-pad)+'px';
 frame.style.transform=Math.abs(ratio-1)<.001?'none':'scale('+ratio+')';
 const paletteKey=p.mono?'mono':({gemini:'gemini',blue:'blue',aurora:'aurora',purple:'neon',rainbow:'colorful'})[p.palette]||'chatgpt';
 if(['chatgpt','mono','blue'].includes(paletteKey)){
  if(!Array.isArray(p.colors)||p.colors.length!==5||!p.colors.every(c=>Array.isArray(c)&&c.length===4&&c.every(v=>Number.isFinite(v)&&v>=0&&v<=1))){
   send({action:'fault'});return;
  }
  BEAM_PALETTES[paletteKey]=p.colors;
 }
 // Keep one canvas and the same animation phase through host theme changes.
 p.colorKey=JSON.stringify([p.dark,p.colors,p.scale,p.speed,p.thickness]);
 root.render(h(ComposerWorkingBeam,{frame,box,active:p.running,paletteKey,quotaTone:'',speedScale:p.speed,thicknessScale:p.thickness}));
}
const changes=new MutationObserver(()=>{
 const beam=frame.firstElementChild;
 const kind=beam?.localName;
 if(!kind||kind===lastKind)return;
 lastKind=kind;
 send({action:kind==='canvas'?'canvas':'vector'});
});
changes.observe(frame,{childList:true});
bridge?.addEventListener('message',e=>{
 const data=e.data;
 if(data?.type==='beam'){state=data;draw()}
 if(data?.type==='suspend'){state=null;root.render(null);lastKind='';previous=0}
});
window.addEventListener('resize',draw);
window.addEventListener('error',()=>send({action:'fault'}));
window.addEventListener('load',()=>send({action:'ready'}));

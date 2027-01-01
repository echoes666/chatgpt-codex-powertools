// UI controls that the upstream panels normally obtain from the AGY host.
const {React,icons:paths,menu}=globalThis.__ptRuntime;
const create=React.createElement;
const [kT,lT,mT,nT]=menu;
function dq({name,size=16,style,...props}){
 const p=paths[name]||paths.tune;
 return create('svg',{...props,width:size,height:size,viewBox:'0 -960 960 960',fill:'currentColor','aria-hidden':true,style:{flexShrink:0,...style}},create('path',{d:p}));
}
function Uy({variant,size,tooltip,children,className='',asChild,...props}){
 return create('button',{type:'button','data-pt-tip':typeof tooltip==='string'?tooltip:null,...props,className:'pt-command '+className},children);
}
function UP({label,description,descriptionId,rightElement,children,...props}){
 return create('div',{...props,className:'pt-opt-row '+(props.className||'')},create('div',{className:'pt-opt-label'},create('div',null,label),description&&create('p',{className:'pt-muted',id:descriptionId},description)),rightElement,children);
}
function TP({children,...props}){return create('div',{...props,className:'pt-pref-list'},children)}
function VP({title,headerRight,children,...props}){
 return create('section',{...props,className:'pt-pref-group '+(props.className||'')},create('h3',{className:'pt-group-head'},title,headerRight),children);
}
function XP({checked,onCheckedChange,disabled,...props}){
 return create('button',{...props,className:'pt-codex-switch',type:'button',role:'switch',disabled,'aria-checked':Boolean(checked),onClick:()=>onCheckedChange?.(!checked)});
}
function k0({trigger,defaultExpanded,children}){return create('details',{open:defaultExpanded||undefined},create('summary',null,trigger),children)}
function Sy({children}){return create('span',{hidden:true},children)}
function HC({children,open,onOpenChange}){
 const [head,body]=React.Children.toArray(children);
 const anchor=React.useRef(null),popup=React.useRef(null);
 React.useLayoutEffect(()=>{
  const floating=popup.current,target=anchor.current;
  if(!floating||!target)return;
  if(!open){if(floating.matches(':popover-open'))floating.hidePopover();return}
  if(!floating.matches(':popover-open'))floating.showPopover();
  const place=()=>{
   const b=target.getBoundingClientRect(),w=floating.offsetWidth,h=floating.offsetHeight;
   floating.style.left=Math.max(8,Math.min(innerWidth-w-8,b.left))+'px';
   floating.style.top=Math.max(8,Math.min(innerHeight-h-8,b.bottom+h+8<=innerHeight?b.bottom+5:b.top-h-5))+'px';
  };
  const update=e=>{if(e.newState==='closed')onOpenChange?.(false)};
  place();const obs=new ResizeObserver(place);obs.observe(floating);
  window.addEventListener('resize',place);
  floating.addEventListener('toggle',update);
  return()=>{obs.disconnect();window.removeEventListener('resize',place);floating.removeEventListener('toggle',update)};
 },[open]);
 const trigger=head?.props?.children;
 if(!React.isValidElement(trigger)||!body)return null;
 const {children:contents,...props}=body.props;
 return create(React.Fragment,null,React.cloneElement(trigger,{ref:anchor,'aria-expanded':open,onClick:()=>onOpenChange(!open)}),
  create('div',{...props,ref:popup,popover:'auto',className:'pt-popover-card pt-date-picker'},open&&contents));
}
function IC({children}){return children}
function JC({children}){return create('div',{className:'pt-popover-card'},children)}
const Wz=({children})=>children;

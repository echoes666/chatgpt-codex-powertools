// Host services used by the upstream component. The view is isolated from both clients.
let options={language:'zh-CN',tokenUnit:'auto',subagentTelemetry:true},sparklineIdSeq=0;
const t=v=>globalThis.__ptTranslate(v,options.language);
const uiText=(zh,en)=>globalThis.__agyI18n?.uiText(zh,en,options.language)||zh;
const useRevision=()=>{},currentId=()=>'local',stateForConversation=()=>null;
const currencyMeta=globalThis.__agyCurrencyMeta||{USD:{symbol:'$',decimals:2}};
const activeCurrencyCode=()=>Object.hasOwn(currencyMeta,options.currency)?options.currency:'USD';
const activeFxRateFor=c=>c==='USD'?1:globalThis.__ptMoney?.isValidFxRate(options.rates?.[c],c)?options.rates[c]:currencyMeta[c].fallback;
const subagentList=[],subagentStats=new Map();
globalThis.__agyDashboard=dashboard;
function dq({name,size}){
 return icons[name]?h('svg',{width:size,height:size,viewBox:'0 -960 960 960',fill:'currentColor','aria-hidden':'true'},h('path',{d:icons[name]})):null;
}
function k0({trigger,defaultExpanded,children}){
 const [open,setOpen]=R.useState(!!defaultExpanded);
 return h('div',{className:'pt-fold'},
  h('button',{type:'button','aria-expanded':open,'data-testid':'pt-more-stats',onClick:()=>setOpen(!open)},trigger,h('span',{className:'agy-ctx-chevron'},ChevronIcon())),
  open&&h('div',{className:'pt-fold-body'},children));
}

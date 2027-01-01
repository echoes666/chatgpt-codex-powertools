// Use the pinned MIT distribution, never an installed account's files.
import fs from 'node:fs';
import {join,dirname} from 'node:path';
import {pathToFileURL} from 'node:url';
import {createHash} from 'node:crypto';
import {languageTable,localizedControls} from './locales.mjs';
import {extendedComponents} from './port-features.mjs';
const [directory,out]=process.argv.slice(2),ui=join(out,'PowerTools');
const read=name=>fs.readFileSync(join(directory,name),'utf8').replace(/\r\n?/g,'\n');
const header='/* Adapted from Agy Powertools 2.20.30. MIT, WhiteBr1ck and contributors. See LICENSE.powertools.txt and licenses. */\n';
const write=(file,data)=>{const filePath=join(out,file);fs.mkdirSync(dirname(filePath),{recursive:true});fs.writeFileSync(filePath,header+data+'\n')};
function section(raw,a,b){const i=raw.indexOf(a),j=raw.indexOf(b,i+a.length);if(i<0||j<=i)throw Error('Incompatible module '+a);return raw.slice(i,j)}
const sha=s=>createHash('sha256').update(s).digest('hex');
for(const file of ['custom-css-themes.mjs','atomic-fs.mjs','ai-provider.mjs','external-compaction.mjs','model-context.mjs','proxy.mjs','webdav-client.mjs']){
 const source=read(file);
 if(!source||source.includes('child_process'))throw Error('Unexpected connector module');
 write(file,source);
}
extendedComponents({read,write});
const locale=await import(pathToFileURL(join(directory,'locales','index.mjs')));
if(Object.keys(locale.LANGUAGE_LABELS).length!==13)throw Error('language list');
for(const id of locale.SUPPORTED_LANGUAGES){
 if(!/^[a-z]{2}(-[A-Z]{2})?$/.test(id))throw Error('language id');
 const pack=locale.getLocalePack(id);
 if(pack)write('PowerTools/languages/'+id+'.js','globalThis.__ptDictionaries['+JSON.stringify(id)+']='+JSON.stringify(pack)+';');
}
const i18n=read('native-i18n.js');
const translator=read('zh-tw.mjs').replace('export function toZhTw','function toZhTw');
const mapping=JSON.stringify(locale.LANGUAGE_LABELS);
write('PowerTools/dictionaries.js','(()=>{'+translator+'\nglobalThis.__agyToZhTw=toZhTw;globalThis.__agyLanguages='+mapping+';globalThis.__ptDictionaries=Object.create(null);})();\n'+i18n.slice(0,i18n.indexOf('  globalThis.__agyLocalization=localizer();'))+'})();');
const pricing=read('pricing.mjs');
const currency=section(pricing,'export const DEFAULT_CNY_RATE','export function createExchangeRateStore');
const peerRates=section(pricing,'const SOURCE =','export function estimateCost').replace(/^export /gm,'');
write('currency.mjs',currency);
write('PowerTools/amounts.js','(()=>{\n'+currency.replace(/^export /gm,'')+'\nglobalThis.__agyCurrencyMeta=CURRENCY_META;globalThis.__ptMoney={CURRENCIES,CURRENCY_META,formatCurrency,isValidFxRate,parseExchangeRates};})();');
// A current quotation and a historical request need different views of the
// same tariff. Keep the full schedule (including model, source, until and next)
// for the price table. Never derive it from one arbitrary request's date.
function attachPeerRates(money){
 const rates=[...baseline,...partnerBaseline];
 money.referenceTable=model=>findRateByKey(canonicalRateModel(pricingKey({model})),rates);
 money.reference=(model,timestampMs,pricingMode)=>{
  if(!Number.isFinite(timestampMs)||!Number.isFinite(new Date(timestampMs).getTime()))return null;
  return resolveActiveRate({model,timestampMs},rates,{pricingMode});
 };
}
fs.appendFileSync(join(ui,'amounts.js'),'\n(()=>{\n'+peerRates+'\n('+attachPeerRates.toString()+')(globalThis.__ptMoney);})();');
const panels=read('native-panels.js');
fs.appendFileSync(join(ui,'dictionaries.js'),languageTable(panels)+localizedControls());
const range=(a,b)=>panels.split('\n').slice(a-1,b).join('\n');
if(!range(10251,10251).includes('function Settings')||!range(11739,11739).includes('function Page')||!range(1627,1627).includes('function ProgressOrb'))throw Error('Unexpected Powertools UI definitions');
const ids=[...range(10692,11625).matchAll(/^\s*id:\s*['"]([a-zA-Z0-9-]+)['"]/gm)].map(m=>m[1]);
if(ids.length<60)throw Error('Missing upstream settings inventory');
const settings=[
 '    function Settings(){useData();const options=env.options();',
 range(10271,10271),range(10287,10302),range(10684,10691),
 'const sections=env.sections({h,Select,icon,text,t,options});',
 range(11626,11711),
 range(11724,11735).replace('aboutMatchesSearch?null:h(', 'h('),
 'null));}',
].join('\n');
const adapters=fs.readFileSync(new URL('panel-primitives.js',import.meta.url),'utf8');
let panelText=panels.slice(0,panels.indexOf('    function Settings(){'))+settings+'\n'+panels.slice(panels.indexOf('    function Page(){'));
// Keep AGY's compact brand, keyboard navigation, moving tab indicator and
// scroll container. The owner provides native bounds and a data-specific body.
const quick=[
 "function DockedQuick({tab,body,changePage,openFull,doRefresh,refreshing}){",
 "useData();const opts=env.options(),triggerLabel=text('Powertools 快捷概览','Powertools quick overview');",
 "const quickIndicator=useTabIndicator(tab),quickBody=R.useRef(null),[responsivePane,setResponsivePane]=R.useState(null);",
 "R.useLayoutEffect(()=>observeResponsiveMotion(responsivePane,QUICK_LAYOUT_BREAKPOINTS),[responsivePane]);",
 "const setTab=next=>{if(next!==tab){if(quickBody.current)quickBody.current.scrollTop=0;changePage(next)}};",
 range(12178,12185),
 "if(!opts.quotaTab)tabItems.splice(3,1);",
 range(12194,12208),
 "icon('open_in_new',14)),",
 "h(Uy,{variant:'ghost',size:'icon',type:'button',className:'h-7 w-7 rounded-md',tooltip:text('关闭','Close'),'aria-label':text('关闭','Close'),'data-testid':'agy-quick-close',onClick:event=>{event.stopPropagation();const close=globalThis.__ptSuite?.requestClose;if(typeof close==='function')return close();globalThis.chrome?.webview?.postMessage(JSON.stringify({action:'close'}));}},icon('close',16)))),",
 range(12210,12210),
 "}"
].join('\n');
if(!quick.includes('agy-quick-body')||!quick.includes('agy-quick-open-full'))throw Error('Missing compact tabs');
panelText=panelText.replace('    function QuickPopover(){',quick+'\n    function QuickPopover(){').replace('return{Page,Overview,EventTable,Sidebar,','return{DateRangePicker,DockedQuick,Page,Overview,EventTable,Sidebar,');
panelText=panelText.replace('document.head.append(style);','env.attachStyles(style);');
if(!panelText.includes('env.attachStyles(style);'))throw Error('Unexpected style host');
write('PowerTools/agy-panels.js',"(()=>{'use strict';\n"+adapters+'\n'+panelText+'\nglobalThis.__ptOriginalKeys='+JSON.stringify(ids)+';\n})();');
const office=read('office-preview.mjs');
write('office.mjs',office.replace("import { resolveVerifiedLocalFilePath } from './launcher.mjs';","const resolveVerifiedLocalFilePath=uri=>fileURLToPath(uri);"));
write('PowerTools/docx-vendor.js',read('office-preview-vendor.js'));
write('PowerTools/calendar.js',read('calendar-vendor.js'));
const sync=read('usage-sync.mjs');
write('sync-format.mjs',[
 "import {createHash} from 'node:crypto';",
 "const normalizeUsageSource=s=>['app','cli','acp','t3','orca','safety'].includes(s)?s:'app';",
 "const isExternalAcpSource=s=>['acp','t3','orca'].includes(s);",
 section(sync,'export const SYNC_FORMAT','function safeLstat('),
 section(sync,'export function sanitizeDeviceName(','export function ensureDeviceIdentity('),
 section(sync,'export function sanitizePeerRequest(','export function preparePeerRequests('),
 section(sync,'export function buildPeerSnapshot(','export function writePeerSnapshot(')
].join('\n'));
console.log('AGY panels',sha(panels),'settings keys',ids.length,'languages',locale.SUPPORTED_LANGUAGES.length);
const template=fs.readFileSync(new URL('../plugin/PowerTools/workspace.js',import.meta.url),'utf8');
const parts=['session-ui.js','library-ui.js','services-ui.js','language-ui.js','quota-ui.js'].map(name=>fs.readFileSync(new URL(name,import.meta.url),'utf8'));
if(!template.includes('// SUITE_MODULES'))throw Error('Missing suite mount');
write('PowerTools/workspace.js',template.replace('// SUITE_MODULES',()=>parts.join('\n')));

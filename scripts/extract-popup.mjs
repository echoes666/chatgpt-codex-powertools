// AGY markup and styles are taken only from the verified, published MIT source.
import {readFileSync,writeFileSync,mkdirSync,existsSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {join,dirname} from 'node:path';
const [source,target]=process.argv.slice(2);
const bytes=readFileSync(source);
const sha=v=>createHash('sha256').update(v).digest('hex');
if(sha(bytes)!=='6f344374d4118a5536c889f8d7b3b92c9e426b431d04df4fdb5273e05530469c')throw Error('Expected the 2.20.30 release of native-ui.js');
// Only the published palette/style builder and the two-layer DOM factory.
// No native sidebar scanner, client selectors, titles or account adapters.
const sideName='native-sidebar-monitor.js';
const staged=join(dirname(source),'agy',sideName);
const sideBytes=readFileSync(existsSync(staged)?staged:join(dirname(source),sideName));
if(sha(sideBytes)!=='c21e6d1fe4b5d97b6e92a2397afc6def784a7a57abf023a45819632042e1a417')throw Error('Expected the 2.20.30 release of native-sidebar-monitor.js');
const sideLines=sideBytes.toString('utf8').split(/\r?\n/);
const sideBuilder=sideLines.slice(1,368).join('\n');
const sideMount=sideLines.slice(2418,2442).join('\n');
if(!sideBuilder.includes('function buildStylesheet()')||!sideBuilder.includes('@keyframes agy-sb-sweep')||
   !sideBuilder.includes('animation:agy-sb-p3')||!sideMount.includes('function mountBeam(layer)')||
   !sideMount.includes("'agy-sb-beam-border', 'agy-sb-edge'"))throw Error('Unexpected sidebar animation source');
const sidebar='function sidebarRenderer(doc){\n'+sideBuilder+'\n\x60;\n  }\n'+sideMount+
 '\nreturn {css:buildStylesheet(),mountBeam,resolveEffectivePalette,resolveEffectiveStyle,expandPaletteStops};\n}\n';
const panelSource=readFileSync(new URL('session-ui.js',import.meta.url),'utf8');
const shared=panelSource.match(/\/\/ BEGIN SIDEBAR TONAL STOPS\s*([\s\S]*?)\/\/ END SIDEBAR TONAL STOPS/);
if(!shared||!shared[1].includes('function sidebarTones(')||!shared[1].includes('const sidebarToneCss='))throw Error('Missing sidebar color mapper');
const src=bytes.toString('utf8').split(/\r?\n/);
const lines=(a,b)=>src.slice(a-1,b).join('\n');
const component=lines(8401,8932);
if(!component.includes('function SessionStatsDetails(')||!component.includes('agy-spark-cache-line')||!component.includes('更多统计'))throw Error('Stats component not found');
const notice='/* Agy Powertools 2.20.30, Copyright (c) 2026 WhiteBr1ck and contributors. MIT, see LICENSE.powertools.txt. */\n';
const helpers=[lines(7239,7239),lines(7247,7290),lines(7292,7294),lines(7341,7367),lines(7376,7382),lines(7383,7407),lines(8947,8988),lines(10069,10076)];
const wrap="(()=>{'use strict'; const {React:R,createRoot,tips,tokensCss,tooltipCss,icons,stats:dashboard}=globalThis.__ptRuntime;const h=R.createElement;"+'\n';
const glue=readFileSync(new URL('stats-bindings.js',import.meta.url),'utf8');
const end=readFileSync(new URL('stats-host.js',import.meta.url),'utf8');
mkdirSync(target,{recursive:true});
writeFileSync(join(target,'stats.js'),notice+wrap+glue+'\n'+helpers.join('\n')+'\n'+component+'\n'+end+'\n})();\n');
writeFileSync(join(target,'stats.css'),notice+lines(1059,1068)+'\n'+lines(1077,1077)+'\n'+lines(1105,1127)+'\n');
console.log('AGY SessionStatsDetails sha256',sha(component));

// Keep the verified WebGL fragment and vertex shaders, easing, palettes and SVG
// fallback. A click-through child cannot acquire keyboard focus. Its owner sends
// visibility changes and the renderer uses its own document visibility.
const beam=lines(10235,10860);
if(!beam.includes('function ComposerWorkingBeam(')||!beam.includes('function initBeamGl(')||
   !beam.includes('const BEAM_FRAG_SRC')||!beam.includes('const isFocused = () => document.hasFocus?.() !== false;'))throw Error('Unsupported beam source');
const host=readFileSync(new URL('beam-host.js',import.meta.url),'utf8');
const adapted=beam.replace('const isFocused = () => document.hasFocus?.() !== false;','const isFocused = () => !document.hidden;')
 // Keep the pinned quota stops and accent formula. Desktop accent changes come
 // from native messages, so neither polling the DOM nor restarting the loop is needed.
 .replace('const [r, g, b] = resolveAccentRgb();','const [r, g, b] = state?.quotaAccent ?? resolveAccentRgb();')
 .replace("const followsAccent = st.paletteKey === 'accent' || (st.paletteKey === 'quota' && !st.quotaTone);","const followsAccent = st.paletteKey === 'accent';")
 .replace('[frame, active, box.w, box.h, box.r, paletteKey, quotaTone]','[frame, active, box.w, box.h, box.r]')
 // The bridge may receive a new color before React updates the animation ref.
 // An intervening frame must not acknowledge the new key with the old tone.
 .replace("animRef.current.quotaTone = quotaTone || '';","animRef.current.quotaTone = quotaTone || '';\n      animRef.current.renderedColorKey = state?.colorKey;")
 .replace('let paletteChanged = false;', 'if (st.currentColorKey !== st.renderedColorKey || st.currentPaletteKey !== st.paletteKey || st.currentQuotaTone !== st.quotaTone) count = 0;\n          let paletteChanged = false;')
 .replace('paletteAt = now;', 'paletteAt = now;\n            st.currentColorKey = st.renderedColorKey;\n            st.currentPaletteKey = st.paletteKey;\n            st.currentQuotaTone = st.quotaTone;')
 .replace(/stopColor: toHex\((cols\[[^\]]+\])\)/g,'stopColor: toHex($1), stopOpacity: Math.min(1, ($1[3] ?? 1) * 1.9)')
 .replace('Math.min(2, Math.max(1, globalThis.devicePixelRatio || 1))','Math.min(4, Math.max(.5, state?.scale || globalThis.devicePixelRatio || 1))');
if(!adapted.includes('animRef.current.renderedColorKey = state?.colorKey;')||!adapted.includes('st.currentPaletteKey !== st.paletteKey')||
   !adapted.includes('st.currentQuotaTone = st.quotaTone;')||(adapted.match(/stopOpacity: Math.min/g)||[]).length!==3)throw Error('Theme binding failed');
if(!adapted.includes('state?.quotaAccent')||!adapted.includes("const followsAccent = st.paletteKey === 'accent';")||
   !adapted.includes('[frame, active, box.w, box.h, box.r]')||!adapted.includes('BEAM_QUOTA_PALETTES[quotaTone]'))throw Error('Quota binding failed');
const halo=lines(10862,10978);
const path=halo.slice(halo.indexOf('      let quotaSvg'),halo.indexOf('      const beamSpeed'));
if(!path.includes('agy-composer-quota-halo'))throw Error('Unexpected quota layer');
if(!path.includes("const inset = 0.5;")||!path.includes("-(100 - pct)")||!path.includes("pct.toFixed(2)")||
   !path.includes("['#DC2626', '#EF4444', '#F87171']"))throw Error('Unexpected quota geometry or tones');
const quota="function Halo({box,pct,beamActive,weekly,haloTone}){const valid=Number.isFinite(pct)&&pct>=0&&pct<=100,showQuota=valid&&!beamActive,quotaInfo={window:weekly?'weekly':'5h'},options={composerQuotaHaloTone:haloTone==='monochrome'?'monochrome':'semantic'},tone=pct<20?'critical':pct<50?'warning':'ok',gradId='agy-halo-grad';\n"+path+
 "\nreturn quotaSvg;}\n";
const quotaStyle=String.raw`
:root{--foreground:#111}.dark{--foreground:#eee}[data-static] *{transition:none!important;animation:none!important}
.pt-beam-scene{position:absolute;inset:0;isolation:isolate;z-index:0;pointer-events:none}
.pt-quota-label{isolation:isolate;contain:paint;opacity:1;mix-blend-mode:normal;filter:none;animation:none!important;transition:none!important}
.pt-quota-label{position:absolute;top:-8px;right:22px;width:80px;height:16px;box-sizing:border-box;display:inline-flex;align-items:center;justify-content:center;border-radius:999px;border:1px solid rgb(0 0 0/.17);background:#fff;color:#046846;font:600 11px/14px "Segoe UI","Microsoft YaHei UI",sans-serif;font-variant-numeric:tabular-nums;white-space:nowrap;overflow:hidden;pointer-events:none;user-select:none;z-index:4}
.pt-quota-label[data-compact="true"]{top:-14px}
#frame:not([data-quota-visible]) .pt-quota-label{display:none}
.dark .pt-quota-label{background:#252525;border-color:rgb(255 255 255/.24);color:#88E4BC}
.pt-quota-label[data-tone=warning]{color:#884400}.dark .pt-quota-label[data-tone=warning]{color:#F3C75D}
.pt-quota-label[data-tone=critical]{color:#B91C1C}.dark .pt-quota-label[data-tone=critical]{color:#FC8C8C}
.pt-quota-label[data-halo-tone=monochrome],.dark .pt-quota-label[data-halo-tone=monochrome]{color:var(--foreground)}
`;
writeFileSync(join(target,'beam.css'),notice+lines(947,965)+'\n'+quotaStyle);
writeFileSync(join(target,'beam.js'),notice+wrap+'\n'+adapted+'\n'+quota+shared[0]+'\n'+sidebar+host+'\n})();\n');
console.log('AGY sidebar colors and keyframes sha256',sha(sideBuilder),'row factory sha256',sha(sideMount));
console.log('AGY perimeter shader sha256',sha(lines(10269,10419)));

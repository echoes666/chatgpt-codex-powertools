// AGY markup and styles are taken only from the verified, published MIT source.
import {readFileSync,writeFileSync,mkdirSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {join} from 'node:path';
const [source,target]=process.argv.slice(2);
const bytes=readFileSync(source);
const sha=v=>createHash('sha256').update(v).digest('hex');
if(sha(bytes)!=='e1744a1f0b3fd0e7c591b90980f771a632274f847051f68027d404b6cbef4408')throw Error('Expected the 2.20.29 release of native-ui.js');
const src=bytes.toString('utf8').split(/\r?\n/);
const lines=(a,b)=>src.slice(a-1,b).join('\n');
const component=lines(8401,8932);
if(!component.includes('function SessionStatsDetails(')||!component.includes('agy-spark-cache-line')||!component.includes('更多统计'))throw Error('Stats component not found');
const notice='/* Agy Powertools 2.20.29, Copyright (c) 2026 WhiteBr1ck and contributors. MIT, see LICENSE.powertools.txt. */\n';
const helpers=[lines(7239,7239),lines(7247,7290),lines(7292,7294),lines(7341,7367),lines(7383,7407),lines(10069,10076)];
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
 // Upload new palette values on the next draw, without restarting the upstream
 // animation effect (which would reset its clock for the first tinted frame).
 .replace('let paletteChanged = false;', 'if (st.currentColorKey !== state?.colorKey) { count = 0; st.currentColorKey = state?.colorKey; }\n          let paletteChanged = false;')
 .replace(/stopColor: toHex\((cols\[[^\]]+\])\)/g,'stopColor: toHex($1), stopOpacity: Math.min(1, ($1[3] ?? 1) * 1.9)')
 .replace('Math.min(2, Math.max(1, globalThis.devicePixelRatio || 1))','Math.min(4, Math.max(.5, state?.scale || globalThis.devicePixelRatio || 1))');
if(!adapted.includes('state?.colorKey')||(adapted.match(/stopOpacity: Math.min/g)||[]).length!==3)throw Error('Theme binding failed');
writeFileSync(join(target,'beam.css'),notice+lines(960,965)+'\n');
writeFileSync(join(target,'beam.js'),notice+wrap+'\n'+adapted+'\n'+host+'\n})();\n');
console.log('AGY perimeter shader sha256',sha(lines(10269,10419)));

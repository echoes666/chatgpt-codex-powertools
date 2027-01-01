// Additional views use the verified public AGY library. No installation metadata.
export function extendedComponents({read,write}){
 const plain=s=>s.replace(/^export /gm,'');
 const between=(source,a,b)=>{
  const start=source.indexOf(a),end=source.indexOf(b,start+a.length);
  if(start<0||end<=start)throw Error('Missing upstream component '+a);
  return source.slice(start,end);
 };
 const motion=read('native-motion.mjs').replace("platform !== 'darwin' || ","");
 if(!motion.includes('function createMotionController(')||motion.includes('platform !=='))throw Error('Motion controller changed');
 write('PowerTools/motion.js',"(()=>{'use strict';\n"+plain(motion)+'\nglobalThis.__ptMotion=createMotionController(document,window,"win32");})();');
 const keys=plain(read('prompt-enhance-hotkey.mjs'))+'\n'+plain(between(read('native-ssh-paste.mjs'),'export function sshCommandDestination','export function installSshCommandPaste'));
 write('PowerTools/enhance-keys.js',"(()=>{'use strict';\n"+keys+
  '\nglobalThis.__ptKeys=Object.freeze({ssh:sshCommandDestination,valid:isValidPromptEnhanceHotkey,capture:capturePromptEnhanceHotkeyEvent,format:formatPromptEnhanceHotkey,match:matchPromptEnhanceHotkey,normalize:normalizePromptEnhanceHotkey});})();');
 const native=read('native-ui.js'),styles=read('custom-css-themes.mjs');
 const sidebar=read('native-sidebar-monitor.js').split('\n');
 const sideSheet=sidebar.slice(1,815).join('\n');
 const rowLayer=sidebar.slice(3168,3171).join('\n').trim().replace(/^showItemBeam && /,'').replace(/,$/,'');
 if(!sideSheet.includes('function buildStylesheet()')||!rowLayer.includes('agy-sb-beam-border'))throw Error('Unexpected activity layer');
 const bubble=between(native,'    const userBubblePresets =','    let options = { ...defaults');
 const themes=plain(between(styles,'const LIGHT_SCOPE_SELECTOR','export function normalizeCustomCss'));
 if(/url\s*\(\s*["']?(?!data:)(?:https?:|file:|\/\/)|@import\b/i.test(themes))throw Error('Non-local built-in theme');
 write('PowerTools/appearance.js',[
  "(()=>{'use strict';",bubble,themes,
  themeStyle.toString(),sideSheet,
  'globalThis.__ptActivity=Object.freeze({layer:h=>'+rowLayer+',css:buildStylesheet().replaceAll("html[data-agy-sb-",".pt-monitor[data-agy-sb-").replaceAll(".dark ",".pt-monitor.is-dark "),resolveEffectivePalette});',
  'globalThis.__ptAppearance=Object.freeze({userBubblePresets,bubbleFgFor,themes:BUILTIN_CSS_THEMES,themeStyle});})();'
 ].join('\n'));
 const i18n=read('translator.mjs'),title=read('conversation-title-translator.mjs');
 const helpers=[
  "const mapTargetLang=lang=>({lang:lang==='en'?'en':lang==='zh-TW'?'zh-TW':'zh-CN'});",
  between(i18n,'const HR_LINE_RE','export async function translateGoogleHtml'),
  between(title,'const PLACEHOLDER_TITLE_RE','const LOOPBACK_HOSTS'),
  between(title,'const QUOTE_PAIRS','const MAX_PROCESSED'),
  between(title,'export function isConversationTitlePlaceholder','function isAutoCommitConversation'),
  between(title,'export function shouldSkipConversationTitle','export function resolveConversationServiceConfig')
 ].join('\n');
 if(/fetch\(|process\.env|require\(|\bimport\s+/.test(helpers))throw Error('Unexpected translation runtime');
 write('language-rules.mjs',helpers);
 const intent=between(read('intent-predictor.mjs'),'const PREFIX_LABEL_RE','function buildIntentSystemPrompt');
 const prompt=between(read('prompt-enhancer.mjs'),'const REASONING_BLOCK_RE','export function createPromptEnhancer');
 write('assist-rules.mjs',[
  'export const predicted=(()=>{',plain(intent),'return parsePredictedIntent;})();',
  'export const enhanced=(()=>{',plain(prompt),'return parseEnhancedPrompt;})();'
 ].join('\n'));
}
function themeStyle(id,dark,selector){
 const entry=Object.hasOwn(BUILTIN_CSS_THEMES,id)?BUILTIN_CSS_THEMES[id]:null;
 if(!entry||!entry.css)return '';
 if(id==='pixel-mascots')return selector.includes('.pt-page')?entry.css:'';
 const start=dark?DARK_SCOPE_SELECTOR:LIGHT_SCOPE_SELECTOR;
 const index=entry.css.indexOf(start);if(index<0)return '';
 const body=entry.css.substring(index+start.length).split('}')[0];
 return selector+'{'+body+'}';
}

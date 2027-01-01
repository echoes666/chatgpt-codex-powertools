// Only load the four package presets or local CSS picked by the file dialog.
import path from 'node:path';
import fs from 'node:fs';
import {createHash,randomBytes} from 'node:crypto';
import {listCustomCssThemes,loadThemeCss,createCustomCssTheme,saveThemeCss,isValidUserCustomCssThemeId} from './custom-css-themes.mjs';
const digest=v=>createHash('sha256').update(v).digest('hex');
const clean=bytes=>{
 const value=bytes.toString('utf8').replace(/^\ufeff/,'');
 if(Buffer.byteLength(value)>40000||value.includes('\u0000'))throw Error('TOO_LONG');
 if(/url\s*\(|@import|expression\s*\(|javascript:|behavior\s*:|image-set\s*\(/i.test(value))throw Error('INVALID_STYLE');
 return value;
};
const snapshot=(s,css)=>({kind:'theme',id:s.themeId,name:s.theme.name,css,revision:digest(css)});
const fileOk=file=>{
 if(!file||!path.isAbsolute(file)||/^[/\\]{2}/.test(file)||path.extname(file).toLowerCase()!=='.css')throw Error('INVALID_FILE');
 const s=fs.lstatSync(file);if(!s.isFile()||s.size>40000||s.isSymbolicLink())throw Error('INVALID_FILE');
 return fs.realpathSync.native(file);
};
export function themeStore(root){
 let watch=null;
 const load=id=>{
  if(!isValidUserCustomCssThemeId(id))throw Error('THEME_MISSING');
  const found=loadThemeCss(root,id);
  if(found.themeId!==id||found.fallback||found.builtin)throw Error('THEME_MISSING');
  return snapshot(found,clean(found.css));
 };
 return function action(op,p={},selected=null){
  if(op==='themeList')return {entries:listCustomCssThemes(root).filter(row=>!row.builtin).map(({id,name})=>({id,name})),watch:!!watch};
  if(op==='themeGet')return load(p.id);
  if(op==='themeStop'){watch=null;return {watch:false}}
  if(op==='themeNew'||op==='themeSave'){
   if(p.confirmed!==true)throw Error('CANCELLED');
   if(typeof p.css!=='string')throw Error('INVALID_STYLE');
   const css=clean(p.css);
   if(op==='themeNew'){
    if(!p.name?.trim()||p.name.length>40||/[<>\\/:*?"|]/.test(p.name))throw Error('INVALID_STYLE');
    fs.mkdirSync(root,{recursive:true});
    const result=createCustomCssTheme(root,{name:p.name.trim(),id:'custom-'+randomBytes(8).toString('hex'),css});
    return load(result.themeId);
   }
   const old=load(p.id);
   if(!p.revision||p.revision!==old.revision)throw Error('THEME_CHANGED');
   saveThemeCss(root,p.id,css);
   const result=load(p.id);if(result.css!==css.replaceAll('\r\n','\n'))throw Error('MISMATCH');return result;
  }
  if(op==='readStyle'){
   const file=fileOk(selected);
   const css=clean(fs.readFileSync(file));
   if(p.watch===true&&p.confirmed===true)watch={file,revision:digest(css)};
   else watch=null;
   return {css,watch:!!watch};
  }
  if(op==='themePoll'){
   if(!watch)return {watch:false};
   let file;
   try{file=fileOk(watch.file)}catch{return {watch:true,pending:true}}
   if(file!==watch.file){watch=null;throw Error('INVALID_FILE')}
   const css=clean(fs.readFileSync(file)),revision=digest(css);
   if(watch.revision===revision)return {watch:true};
   watch.revision=revision;
   return {watch:true,css};
  }
  throw Error('UNKNOWN_ACTION');
 };
}

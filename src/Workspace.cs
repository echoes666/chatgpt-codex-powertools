using System;
using System.IO;
using System.Text;
using System.Linq;
using System.Drawing.Text;
using System.Diagnostics;
using System.Text.RegularExpressions;
using System.Windows.Forms;
using System.Collections.Generic;
using System.Security.Cryptography;
using System.Runtime.InteropServices;
using Microsoft.Web.WebView2.Core;

// All file capabilities originate in a picker or a drop on our own local page.
// Browser strings never become file-system paths or executable names.
internal sealed partial class CommunityPage {
 PageWorker suiteWorker;
 public string quickStart="";
 public string ActiveTool{get;private set;}
 public static volatile string[] Unread;
 public bool ToolOnly{get{return quickStart!=""&&quickStart!="overview";}}
 public bool Expanded{get;private set;}
 string previewFile,previewTicket,styleSource,projectDirectory;
 long previewStamp,previewBytes;
 [StructLayout(LayoutKind.Sequential,CharSet=CharSet.Unicode)]
 struct OpenAsInfo {public string path,app;public uint flags;}
 [DllImport("shell32.dll",CharSet=CharSet.Unicode,ExactSpelling=true)]
 static extern int SHOpenWithDialog(IntPtr parent,ref OpenAsInfo info);
 static bool ValidPreview(string path){
  return LocalFile(path)&&new[]{".txt",".md",".htm",".html",".csv",".tsv",".xlsx",".docx"}.Contains(Path.GetExtension(path).ToLowerInvariant());
 }
 // Single user-requested registry read. Never probe ports, retrieve PAC files,
 // or transmit credentials or local settings to a service.
 public static string ProxyHint(string raw){
  var entries=(raw??"").Split(';');
  foreach(var proto in new[]{"https","http","socks",""}){
   foreach(var item in entries){
    var kv=item.Trim().Split(new[]{'='},2);
    string name=kv.Length==2?kv[0].Trim().ToLowerInvariant():"";
    if(name!=proto)continue;
    string input=kv[kv.Length-1].Trim();
    if(input==""||input.Length>260||input.Contains("@")||input.Contains("*"))continue;
    if(!input.Contains("://"))input=(proto=="socks"?"socks5":"http")+"://"+input;
    Uri u;
    if(!Uri.TryCreate(input,UriKind.Absolute,out u)||!new[]{"socks5","https","http"}.Contains(u.Scheme)||u.UserInfo!=""||u.Query!=""||u.Fragment!=""||u.AbsolutePath!="/"&&u.AbsolutePath!=""||u.Port<1||u.Port>65535)continue;
    return u.GetLeftPart(UriPartial.Authority);
   }
  }
  return "";
 }
 internal class Attachment { public string text{get;set;} public bool confirmed{get;set;} }
 internal class Connection {
  public string id{get;set;} public string label{get;set;} public string protocol{get;set;}
  public string baseUrl{get;set;} public string model{get;set;} public string user{get;set;}
  public string apiKey{get;set;} public string proxy{get;set;}
  public Connection WithDisplay(string display,string modelId){
   var copy=(Connection)MemberwiseClone();
   copy.label=display;
   if(protocol!="webdav")copy.model=modelId;
   return copy;
  }
  public bool Valid(){
   Uri u;
   if(String.IsNullOrWhiteSpace(label)||label.Length>56||!new[]{"openai","openai-responses","gemini","anthropic","webdav"}.Contains(protocol))return false;
   if(!Uri.TryCreate(baseUrl,UriKind.Absolute,out u)||u.Scheme!="https"||u.UserInfo!=""||u.Query!=""||u.Fragment!=""||baseUrl.Length>512)return false;
   if((model??"").Length>153||(user??"").Length>160||(apiKey??"").Length>4096)return false;
   if(!String.IsNullOrWhiteSpace(proxy)){
    Uri server;if(!Uri.TryCreate(proxy,UriKind.Absolute,out server)||!new[]{"https","http","socks5"}.Contains(server.Scheme)||server.Query!=""||server.UserInfo!=""||server.Fragment!="")return false;
   }
   return true;
  }
 }
 sealed class ProfileFailure:Exception { public ProfileFailure(string code):base(code){} }
 const int MaxProfileBytes=420000;
 static readonly object profileLock=new object();
 static void CheckProfileSize(long length){
  if(length>MaxProfileBytes)throw new ProfileFailure("TOO_LONG");
  if(length<1)throw new ProfileFailure("INVALID_PROFILE");
 }
 // Hash the already encrypted snapshot. A change to *any* field invalidates
 // open editors without disclosing the original credentials to the view.
 static string ProfileRevision(byte[] blob){
  if(blob==null)return "";
  CheckProfileSize(blob.Length);
  using(var hash=SHA256.Create())return BitConverter.ToString(hash.ComputeHash(blob)).Replace("-","").ToLowerInvariant();
 }
 static readonly Regex editField=new Regex(@"\G\s*""(?<key>id|label|model|expectedLabel|expectedModel|expectedRevision|confirmed)""\s*:\s*(?:""(?:[^""\\\x00-\x1f]|\\(?:[""\\/bfnrt]|u[0-9a-fA-F]{4}))*""|true|false)\s*(?<end>[,}])",RegexOptions.CultureInvariant,TimeSpan.FromMilliseconds(150));
 static bool IsPrivateField(Connection original,string value){
  if(String.IsNullOrEmpty(value))return false;
  return !String.IsNullOrEmpty(original.apiKey)&&value.Contains(original.apiKey)||
   !String.IsNullOrEmpty(original.user)&&value==original.user||
   !String.IsNullOrEmpty(original.proxy)&&value.Contains(original.proxy)||
   !String.IsNullOrEmpty(original.baseUrl)&&value.Contains(original.baseUrl);
 }
 static string PublicField(Connection profile,string value){return IsPrivateField(profile,value)?"[隐藏]":value;}
 static bool ValidModelId(string value){
  return value==""||value.Length<=150&&!value.Contains("..")&&
   Regex.IsMatch(value,@"\A[A-Za-z0-9][A-Za-z0-9._:+-]*(?:/[A-Za-z0-9][A-Za-z0-9._:+-]*)*\z",RegexOptions.CultureInvariant)&&
   !Regex.IsMatch(value,@"\A(?:sk-|gh[pousr]_|github[_]pat[_]|xox[baprs]-|AIza)",RegexOptions.IgnoreCase|RegexOptions.CultureInvariant);
 }
 static Connection EditProfile(List<Connection> all,string revision,string body){
  if(String.IsNullOrEmpty(body)||body.Length>4096)throw new ProfileFailure("INVALID_PROFILE");
  body=body.Trim();
  if(body.Length<2||body[0]!='{')throw new ProfileFailure("INVALID_PROFILE");
  var keys=new HashSet<string>(StringComparer.Ordinal);
  int pos=1;
  // Reject duplicate keys and non-flat data before the serializer can coerce them.
  for(;;){
   var token=editField.Match(body,pos);
   if(!token.Success||!keys.Add(token.Groups["key"].Value))throw new ProfileFailure("INVALID_PROFILE");
   pos+=token.Length;
   if(token.Groups["end"].Value=="}")break;
  }
  if(pos!=body.Length)throw new ProfileFailure("INVALID_PROFILE");
  var input=new System.Web.Script.Serialization.JavaScriptSerializer().Deserialize<Dictionary<string,object>>(body);
  object yes;
  if(input==null||!input.TryGetValue("confirmed",out yes)||!(yes is bool)||!(bool)yes)throw new ProfileFailure("CANCELLED");
  foreach(var field in new[]{"id","label","expectedLabel","expectedModel","expectedRevision"})
   if(!input.ContainsKey(field)||!(input[field] is string))throw new ProfileFailure("INVALID_PROFILE");
  string id=(string)input["id"];
  Guid parsed;
  if(!Guid.TryParseExact(id,"N",out parsed)||parsed==Guid.Empty)throw new ProfileFailure("INVALID_PROFILE");
  if(String.IsNullOrEmpty(revision)||revision!=(string)input["expectedRevision"])throw new ProfileFailure("PROFILE_CHANGED");
  var found=all.Where(c=>c!=null&&c.id==id).ToArray();
  if(found.Length!=1)throw new ProfileFailure("PROFILE_CHANGED");
  var original=found[0];
  if(PublicField(original,original.label)!=(string)input["expectedLabel"]||
     (PublicField(original,original.model)??"")!=(string)input["expectedModel"])throw new ProfileFailure("PROFILE_CHANGED");
  bool dav=original.protocol=="webdav";
  if(dav?input.ContainsKey("model"):!input.ContainsKey("model")||!(input["model"] is string))throw new ProfileFailure("INVALID_PROFILE");
  string label=(string)input["label"],model=dav?"":(string)input["model"];
  if(Regex.IsMatch(label+model,@"[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]"))throw new ProfileFailure("INVALID_PROFILE");
  label=label.Trim();model=model.Trim();
  if(label.Length<1||label.Length>56||!ValidModelId(model)||IsPrivateField(original,label)||IsPrivateField(original,model))
   throw new ProfileFailure("INVALID_PROFILE");
  var replacement=original.WithDisplay(label,model);
  if(!replacement.Valid())throw new ProfileFailure("INVALID_PROFILE");
  return replacement;
 }
 string ConnectionFile{get{return Path.Combine(PanelPrefs.Root,"connections.protected");}}
 byte[] ReadProfilesBlob(){
  if(!File.Exists(ConnectionFile))return null;
  if(!LocalFile(ConnectionFile))throw new ProfileFailure("INVALID_PROFILE");
  CheckProfileSize(new FileInfo(ConnectionFile).Length);
  var data=File.ReadAllBytes(ConnectionFile);CheckProfileSize(data.Length);return data;
 }
 List<Connection> LoadProfiles(out string revision){
  revision="";
  var blob=test?null:ReadProfilesBlob();
  if(blob==null)return new List<Connection>();
  revision=ProfileRevision(blob);
  var bytes=ProtectedData.Unprotect(blob,null,DataProtectionScope.CurrentUser);
  try{return serializer.Deserialize<List<Connection>>(Encoding.UTF8.GetString(bytes));}
  finally{Array.Clear(bytes,0,bytes.Length);}
 }
 string WriteProfiles(List<Connection> profiles,string expectedRevision){
  if(test)throw new ProfileFailure("ISOLATED");
  if(profiles.Count>32)throw new ProfileFailure("TOO_LONG");
  var bytes=new UTF8Encoding(false,true).GetBytes(serializer.Serialize(profiles));
  try{
   CheckProfileSize(bytes.Length);
   var sealedData=ProtectedData.Protect(bytes,null,DataProtectionScope.CurrentUser);
   CheckProfileSize(sealedData.Length);
   string revision=ProfileRevision(sealedData);
   lock(profileLock){
    Directory.CreateDirectory(PanelPrefs.Root);
    if(!LocalPath(ConnectionFile,false,true))throw new ProfileFailure("INVALID_PROFILE");
    var tmp=ConnectionFile+"."+Guid.NewGuid().ToString("N")+".tmp";
    bool staged=false;
    try{
     using(var file=new FileStream(tmp,FileMode.CreateNew,FileAccess.Write,FileShare.None)){
      staged=true;file.Write(sealedData,0,sealedData.Length);file.Flush(true);
     }
     if(ProfileRevision(ReadProfilesBlob())!=expectedRevision)throw new ProfileFailure("PROFILE_CHANGED");
     if(expectedRevision.Length==0)File.Move(tmp,ConnectionFile);else File.Replace(tmp,ConnectionFile,null);
     staged=false;
    }finally{if(staged)try{File.Delete(tmp);}catch(IOException){}}
   }
   return revision;
  }finally{Array.Clear(bytes,0,bytes.Length);}
 }
 static bool SuiteFile(string file){
  return new[]{"motion.js","enhance-keys.js","appearance.js","workspace.js","workspace.css","setting-rules.js","amounts.js","dictionaries.js","agy-panels.js","calendar.js","docx-vendor.js"}.Contains(file)
   || Regex.IsMatch(file,@"^languages/(?:de|es|fr|ja|ko|ru|th|tr|vi|pt-BR)\.js$");
 }
 static readonly HashSet<string> suiteOps=new HashSet<string>(StringComparer.Ordinal){
  "threads","turn","find","git","switchBranch","branch","rename","markdown","markdownPreview","draftFile","exportConfig","importConfig",
  "deviceConnect","devicePublish","deviceStatus","deviceExport","deviceDetach","peek","sheet","word","info","metrics","quotaOverview",
  "fx","rates","readStyle","pickProject","openProject","models","deviceImport","sftpPull","sftpPush","updates","enablePreview",
  "translate","enhance","intent","openThread","testConnection","providerTask",
  "saveProfile","editProfile","listProfiles","removeProfile","syncSettings","task","cancelTask","taskStatus"
  ,"localTranslate","localStatus","titleGrant","themeList","themeGet","themeNew","themeSave","themePoll","themeStop","projectPin"
 };
 // Check the drive before querying the selected path. Walk from the root so a
 // local-looking file cannot silently cross a junction or directory symlink.
 static bool LocalPath(string path,bool directory,bool allowNew=false){
  if(String.IsNullOrEmpty(path)||!Regex.IsMatch(path,@"^[a-zA-Z]:[\\/]")||path.IndexOf(':',2)>=0)return false;
  try{
   var full=Path.GetFullPath(path);var root=Path.GetPathRoot(full);
   if(String.IsNullOrEmpty(root)||!Regex.IsMatch(root,@"^[a-zA-Z]:\\$"))return false;
   var drive=new DriveInfo(root).DriveType;
   if(drive!=DriveType.Fixed&&drive!=DriveType.Removable&&drive!=DriveType.Ram&&drive!=DriveType.CDRom)return false;
   var parts=full.Substring(root.Length).Split(new[]{'\\','/'},StringSplitOptions.RemoveEmptyEntries);
   var current=root;
   for(int i=-1;i<parts.Length;i++){
    if(i>=0)current=Path.Combine(current,parts[i]);
    bool last=i==parts.Length-1;
    FileAttributes flags;
    try{flags=File.GetAttributes(current);}
    catch(FileNotFoundException){return allowNew&&!directory&&last&&i>=0;}
    if((flags&FileAttributes.ReparsePoint)!=0)return false;
    if(((flags&FileAttributes.Directory)!=0)!=(!last||directory))return false;
   }
   return true;
  }catch{return false;}
 }
 static bool LocalFile(string path){return LocalPath(path,false);}
 static bool LocalDirectory(string path){return LocalPath(path,true);}
 bool CurrentFileTicket(string reference,bool allowChanged=false){
  if(suiteWorker==null||String.IsNullOrEmpty(reference)||reference!=previewTicket||!ValidPreview(previewFile))return false;
  var info=new FileInfo(previewFile);
  return allowChanged||(info.LastWriteTimeUtc.Ticks==previewStamp&&info.Length==previewBytes);
 }
 bool MarkdownOptions(string body,bool save){
  if(String.IsNullOrEmpty(body)||body.Length>4096)return false;
  var request=serializer.Deserialize<Dictionary<string,object>>(body);
  if(request==null)return false;
  foreach(var item in request){
   if(item.Key=="ref"){if(item.Value!=null&&!(item.Value is string))return false;}
   else if(item.Key=="progress"||item.Key=="tools"||item.Key=="stats"){if(!(item.Value is bool))return false;}
   else if(item.Key!="previewId"||!save)return false;
  }
  if(!save)return true;
  object id;Guid parsed;
  return suiteWorker!=null&&request.TryGetValue("previewId",out id)&&Guid.TryParseExact(id as string,"D",out parsed)&&parsed!=Guid.Empty;
 }
 internal static string Cli(){
  foreach(var p in Process.GetProcessesByName("codex"))using(p)try{
   string file=p.MainModule.FileName;
   if(Regex.IsMatch(file,@"\\WindowsApps\\OpenAI\.Codex_[^\\]+__2p2nqsd0c76g0\\app\\resources\\codex\.exe$",RegexOptions.IgnoreCase))return file;
  }catch{}
  return null;
 }
 void SuiteReply(string ticket,bool ok,object result,string error=null){
  if(!disposed)Send(new{type="suite",ticket,ok,result,error});
 }
 static string SelectFile(string op){
  using(var dlg=new OpenFileDialog()){
   dlg.CheckFileExists=true;dlg.Multiselect=false;dlg.RestoreDirectory=true;dlg.DereferenceLinks=false;
   dlg.Title="Powertools · 选择本机文件";
   dlg.Filter=op=="deviceImport"?"用量快照|*.json":op=="importConfig"?"设置文件|*.json":op=="readStyle"?"样式表|*.css":op=="rates"?"汇率数据|*.json":
    "可预览文件|*.xlsx;*.csv;*.tsv;*.docx;*.html;*.htm;*.md;*.txt|表格|*.xlsx;*.csv;*.tsv|Word|*.docx|网页|*.html;*.htm|文本|*.md;*.txt";
   return dlg.ShowDialog()==DialogResult.OK?dlg.FileName:null;
  }
 }
 static string SaveTarget(string op){
  using(var dlg=new SaveFileDialog()){
   dlg.AddExtension=true;dlg.RestoreDirectory=true;dlg.OverwritePrompt=true;dlg.CheckPathExists=true;dlg.DereferenceLinks=false;
   dlg.DefaultExt=op=="markdown"?"md":op=="draftFile"?"txt":"json";
   dlg.Filter=op=="markdown"?"Markdown|*.md":op=="draftFile"?"文本附件|*.txt":"JSON|*.json";
   dlg.FileName=(op=="markdown"?"Conversation":op=="draftFile"?"Attachment":op=="deviceExport"?"device-usage":"Powertools-settings")+"-"+DateTime.Now.ToString("yyyyMMdd-HHmmss")+"."+dlg.DefaultExt;
   return dlg.ShowDialog()==DialogResult.OK?dlg.FileName:null;
  }
 }
 static string PickDirectory(string op){
  using(var dlg=new FolderBrowserDialog()){
   dlg.Description=op=="deviceConnect"?"选择多设备共用的统计目录，仅手动发布数值快照":"选择本地项目目录";
   dlg.ShowNewFolderButton=op=="deviceConnect";return dlg.ShowDialog()==DialogResult.OK?dlg.SelectedPath:null;
  }
 }
 void HandleSuite(WebCommand c,CoreWebView2WebMessageReceivedEventArgs args){
  if(beam||stats||String.IsNullOrEmpty(c.ticket)||!Regex.IsMatch(c.ticket,"^[A-Za-z0-9-]{1,35}$"))return;
  string path=null;
  if(c.op=="drop"){
   try{
    var extra=args.AdditionalObjects;
    if(extra==null||extra.Count!=1)throw new Exception();
    var file=extra[0] as CoreWebView2File;if(file==null)throw new Exception();
    path=file.Path;
    if(!Regex.IsMatch(path,@"^[A-Za-z]:[\\/]"))throw new Exception();
    if(LocalDirectory(path)){c.op="pickProject";}
    else if(LocalFile(path)){c.op="peek";}else throw new Exception();
   }catch{SuiteReply(c.ticket,false,null,"INVALID_FILE");return;}
  }
  dispatch.BeginInvoke(new Action(()=>ProcessSuite(c,path)));
 }
 void ProcessSuite(WebCommand c,string path){
  if(disposed)return;
  try{
   if(c.op=="proxyHint"){
    if(test){SuiteReply(c.ticket,false,null,"ISOLATED");return;}
    string value="";
    using(var registryKey=Microsoft.Win32.Registry.CurrentUser.OpenSubKey(@"Software\Microsoft\Windows\CurrentVersion\Internet Settings",false)){
     if(registryKey!=null&&Convert.ToInt32(registryKey.GetValue("ProxyEnable",0))==1)value=ProxyHint(registryKey.GetValue("ProxyServer","") as string);
    }
    SuiteReply(c.ticket,true,new{url=value});return;
   }
   if(c.op=="saveAttachment"){
    var msg=serializer.Deserialize<Attachment>(c.body);
    if(test||msg==null||!msg.confirmed||String.IsNullOrEmpty(msg.text)||msg.text.Length>180000){SuiteReply(c.ticket,false,null,"CANCELLED");return;}
    string file=SaveTarget("draftFile");
    if(String.IsNullOrEmpty(file)){SuiteReply(c.ticket,false,null,"CANCELLED");return;}
    if(!file.EndsWith(".txt",StringComparison.OrdinalIgnoreCase)||!LocalPath(file,false,true)){
     SuiteReply(c.ticket,false,null,"INVALID_FILE");return;
    }
    File.WriteAllText(file,msg.text,new UTF8Encoding(false));
    if(File.ReadAllText(file)!=msg.text)throw new IOException();
    var files=new System.Collections.Specialized.StringCollection();files.Add(file);
    Clipboard.SetFileDropList(files);SuiteReply(c.ticket,true,new{saved=true});return;
   }
   if(c.op=="openWith"){
    var confirm=serializer.Deserialize<Dictionary<string,string>>(c.body);
    if(test||confirm==null||!confirm.ContainsKey("reference")||!CurrentFileTicket(confirm["reference"])){
     SuiteReply(c.ticket,false,null,"INVALID_FILE");return;
    }
    var shellChoice=new OpenAsInfo{path=previewFile,app=null,flags=4};
    var status=SHOpenWithDialog(surface.Handle,ref shellChoice);
    SuiteReply(c.ticket,status>=0,new{opened=status>=0},status>=0?null:"CANCELLED");return;
   }
   Connection profile=null;
   if(new[]{"listProfiles","saveProfile","editProfile","removeProfile","testConnection","providerTask","models","syncSettings","translate","enhance","intent"}.Contains(c.op)){
    if(test&&c.op!="listProfiles"){SuiteReply(c.ticket,false,null,"ISOLATED");return;}
    string revision;
    var all=LoadProfiles(out revision);
    if(c.op=="editProfile"){
     var replacement=EditProfile(all,revision,c.body);
     all[all.FindIndex(x=>x.id==replacement.id)]=replacement;
     WriteProfiles(all,revision);
     SuiteReply(c.ticket,true,new{ok=true});return;
    }
    var input=serializer.Deserialize<Connection>(c.body);
    profile=all.FirstOrDefault(x=>x.id==input.id);
    if(c.op=="saveProfile"){
     if(!input.Valid()){SuiteReply(c.ticket,false,null,"INVALID_ENDPOINT");return;}
     input.id=Guid.NewGuid().ToString("N");all.Add(input);revision=WriteProfiles(all,revision);
    }
    if(c.op=="removeProfile"&&profile!=null){all.Remove(profile);revision=WriteProfiles(all,revision);}
    if(c.op=="listProfiles"||c.op=="saveProfile"||c.op=="removeProfile"){
     SuiteReply(c.ticket,true,all.Select(x=>new{x.id,label=PublicField(x,x.label),model=PublicField(x,x.model),x.protocol,host=PublicField(x,new Uri(x.baseUrl).Host),hasProxy=!String.IsNullOrEmpty(x.proxy),revision}).ToArray());return;
    }
    if(profile==null||!profile.Valid()){SuiteReply(c.ticket,false,null,"NO_PROVIDER");return;}
   }
   if(c.op=="fonts"){
    using(var collection=new InstalledFontCollection())
     SuiteReply(c.ticket,true,collection.Families.Select(f=>f.Name).Distinct().OrderBy(f=>f).Take(900).ToArray());
    return;
   }
   if(c.op=="copy"){
    if(test){SuiteReply(c.ticket,false,null,"ISOLATED");return;}
    if(String.IsNullOrWhiteSpace(c.body)){SuiteReply(c.ticket,false,null,"EMPTY_TEXT");return;}
    if(c.body.Length>250000){SuiteReply(c.ticket,false,null,"TOO_LONG");return;}
    if(c.body.IndexOf('\0')>=0){SuiteReply(c.ticket,false,null,"COPY_FAILED");return;}
    try{Clipboard.SetText(c.body);}catch{SuiteReply(c.ticket,false,null,"COPY_FAILED");return;}
    SuiteReply(c.ticket,true,true);return;
   }
   if((c.op=="markdown"||c.op=="markdownPreview")&&!MarkdownOptions(c.body,c.op=="markdown")){
    SuiteReply(c.ticket,false,null,"PREVIEW_CHANGED");return;
   }
   if(c.op=="refreshPreview"||(!test&&(c.op=="enablePreview"||c.op=="sheet"||c.op=="word"))){
    if(test){SuiteReply(c.ticket,false,null,"ISOLATED");return;}
    var request=serializer.Deserialize<Dictionary<string,object>>(c.body);
    object ticket;
    bool refresh=c.op=="refreshPreview";
    if(request==null||!request.TryGetValue("reference",out ticket)||!CurrentFileTicket(ticket as string,refresh)){
     SuiteReply(c.ticket,false,null,"PREVIEW_CHANGED");return;
    }
    if(refresh){
     // Reuse only the path already chosen by the native picker/drop. A new
     // peek issues a fresh ticket and starts a new content-hash generation.
     object allowHtml,allowOffice,sheetValue,queryValue;
     int sheet=(request.TryGetValue("sheet",out sheetValue)&&sheetValue is int)?(int)sheetValue:0;
     string query=request.TryGetValue("query",out queryValue)?queryValue as string:null;
     if(sheet<0||sheet>65535||(query??"").Length>150){SuiteReply(c.ticket,false,null,"INVALID_FILE");return;}
     c.body=serializer.Serialize(new{
      sheet=sheet,query=query??"",offset=0,
      previewHtml=request.TryGetValue("previewHtml",out allowHtml)&&Object.Equals(allowHtml,true),
      previewOffice=request.TryGetValue("previewOffice",out allowOffice)&&Object.Equals(allowOffice,true)
     });
     path=previewFile;c.op="peek";
    }
   }
   if(!suiteOps.Contains(c.op)){SuiteReply(c.ticket,false,null,"UNKNOWN_ACTION");return;}
   if(test&&new[]{"fx","switchBranch","branch","rename","providerTask","testConnection","openThread","openProject","syncSettings","translate","enhance","intent","saveProfile","removeProfile"}.Contains(c.op)){
    SuiteReply(c.ticket,false,null,"ISOLATED");return;
   }
   if(new[]{"peek","readStyle","importConfig","rates","markdown","draftFile","exportConfig","deviceExport","deviceImport","deviceConnect","pickProject"}.Contains(c.op)){
    if(test){SuiteReply(c.ticket,false,null,"ISOLATED");return;}
    if(path==null){
     if(c.op=="deviceConnect"||c.op=="pickProject")path=PickDirectory(c.op);
     else if(new[]{"peek","readStyle","importConfig","deviceImport","rates"}.Contains(c.op))path=SelectFile(c.op);
     else path=SaveTarget(c.op);
    }
    if(String.IsNullOrEmpty(path)){SuiteReply(c.ticket,false,null,"CANCELLED");return;}
    if(new[]{"peek","readStyle","importConfig","deviceImport","rates"}.Contains(c.op)&&!LocalFile(path)){SuiteReply(c.ticket,false,null,"INVALID_FILE");return;}
    if(new[]{"markdown","draftFile","exportConfig","deviceExport"}.Contains(c.op)&&!LocalPath(path,false,true)){SuiteReply(c.ticket,false,null,"INVALID_FILE");return;}
    // Only the explicitly picked deviceConnect directory may be a mounted share.
    if(c.op=="pickProject"){
     if(!LocalDirectory(path)){SuiteReply(c.ticket,false,null,"INVALID_FILE");return;}
     projectDirectory=path;
    }
    if(c.op=="readStyle")styleSource=path;
    if(c.op=="peek"){
     if(!ValidPreview(path)){SuiteReply(c.ticket,false,null,"INVALID_FILE");return;}
     var info=new FileInfo(path);
     previewFile=path;previewTicket=c.ticket;previewStamp=info.LastWriteTimeUtc.Ticks;previewBytes=info.Length;
    }
   }
   if(c.op=="themeStop")styleSource=null;
   if(c.op=="themePoll"&&!LocalPath(styleSource,false,true)){
    styleSource=null;SuiteReply(c.ticket,true,new{watch=false});return;
   }
   if(!test&&(c.op=="openProject"||c.op=="task")&&!LocalDirectory(projectDirectory)){SuiteReply(c.ticket,false,null,"INVALID_FILE");return;}
   if(disposed)return;
   if(suiteWorker==null){
    suiteWorker=new PageWorker(line=>{
     if(disposed||!dispatch.IsHandleCreated)return;
     try{dispatch.BeginInvoke(new Action(()=>{
      if(disposed)return;
      if(line==null){var old=suiteWorker;suiteWorker=null;previewFile=previewTicket=styleSource=projectDirectory=null;if(old!=null)old.Dispose();Send(new{type="suiteExit"});return;}
      if(line.StartsWith("{\"type\":\"suite\"",StringComparison.Ordinal))web.PostWebMessageAsJson(line);
     }));}catch{}
    },true,test);
   }
   bool needsCli=c.op=="branch"||c.op=="rename"||c.op=="task"||c.op=="openProject";
   var payload=serializer.Serialize(new{ticket=c.ticket,op=c.op,body=c.body??"{}",key,selected=path,cli=needsCli?Cli():null,profile,unread=c.op=="threads"&&!test?Unread:null});
   suiteWorker.Query(Convert.ToBase64String(Encoding.UTF8.GetBytes(payload)));
  }catch(ProfileFailure e){SuiteReply(c.ticket,false,null,e.Message);}
   catch{SuiteReply(c.ticket,false,null,"ACTION_FAILED");}
 }
}

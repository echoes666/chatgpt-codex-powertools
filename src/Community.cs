// Runs the audited citizenll view on a local WebView2 virtual origin in our own child HWND.
// No CDP, browser profile reuse, access to the enclosing application's DOM, or TCP listener.
using System;
using System.Linq;
using System.IO;
using System.Text;
using System.Drawing;
using System.Diagnostics;
using System.Windows.Forms;
using System.Web.Script.Serialization;
using System.Threading;
using System.Threading.Tasks;
using System.Runtime.InteropServices;
using System.Collections.Generic;
using System.Globalization;
using System.Security.Cryptography;
using System.Text.RegularExpressions;
using Microsoft.Web.WebView2.Core;
using Path=System.IO.Path;
internal class PanelPrefs {
 public bool peerT3{get;set;}public bool peerOrca{get;set;}public bool peerAcp{get;set;}public bool peerSafety{get;set;}
 public bool enabled{get;set;} public bool systemFont{get;set;} public bool motion{get;set;} public bool speed{get;set;}
 public bool icons{get;set;} public bool mono{get;set;} public bool subagentTelemetry{get;set;}
 public string tokenUnit{get;set;} public bool compact{get;set;} public string theme{get;set;} public int days{get;set;} public int interval{get;set;}
 public bool estimate{get;set;} public bool cli{get;set;} public bool mask{get;set;} public bool maskExplicit{get;set;} public bool diagnostics{get;set;}
 public bool sidebar{get;set;} public bool showActivity{get;set;} public string activityColor{get;set;}
 public int beamSpeed{get;set;} public int beamThickness{get;set;}
 public string defaultPage{get;set;} public bool includeChildren{get;set;}
 public string suiteJson{get;set;}
 public bool titlebarQuickPanel{get;set;} public bool pinOverview{get;set;}
 public bool composerGitBar{get;set;} public bool taskbarBadge{get;set;}
 public bool sidebarRunningBeam{get;set;} public bool sidebarRunningGroup{get;set;}
 public bool sidebarRunningBeamExplicit{get;set;} public bool sidebarPaletteExplicit{get;set;}
 public bool contextRing{get;set;} public bool composerQuota{get;set;}
 public bool composerQuotaHalo{get;set;} public bool composerQuotaHaloExplicit{get;set;} public bool devices{get;set;}
 public bool sidebarTitleContext{get;set;} public bool keepOverview{get;set;}
 public bool preload{get;set;}
 public string quotaWindow{get;set;}
 public string haloWindow{get;set;} public string haloTone{get;set;}
 public long titleSince{get;set;}
 public string titleScope{get;set;}
 public string titleLang{get;set;}
 public int animationFps{get;set;}
 public PanelPrefs(){
  enabled=motion=speed=subagentTelemetry=estimate=cli=sidebar=showActivity=includeChildren=true;
  tokenUnit="auto";activityColor="chatgpt";beamSpeed=beamThickness=100;theme="system";days=1;interval=30;defaultPage="weeklyQuota";
  peerAcp=composerQuotaHalo=sidebarRunningBeam=true;
  suiteJson="{}";quotaWindow=haloWindow="auto";haloTone="semantic";preload=true;titleScope="";titleLang="zh-CN";
 }
 public static readonly string Root=ViewMemory.IsTestHost()?Path.Combine(Directory.GetCurrentDirectory(),"qa-local"):
  Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),"Programs","CodexTokenMeter");
 public static readonly string Target=Path.Combine(Root,"community-display.json");
 public static int Version;
 public static readonly string[] Presets=new[]{"current","weeklyQuota","today","24h","7d","yesterday","week","month","30d","all","custom"};
 // Validate only after the preset list is available, including on a cold start.
 public static PanelPrefs Live=Load();
 // A separate test executable can inject synthetic preferences through Live.
 // The installed process must never expose its preferences to an isolated view.
 public static PanelPrefs ForPage(bool isolated){
  return !isolated||ViewMemory.IsTestHost()?Live:new PanelPrefs();
 }
 public bool Valid(){
  if(!new[]{0,15,24,30,45,60}.Contains(animationFps)||!new[]{"zh-CN","en"}.Contains(titleLang))return false;
  if(titleSince<0||titleSince>0&&!(titleScope!=null&&System.Text.RegularExpressions.Regex.IsMatch(titleScope,"^[a-f0-9]{28}$")))return false;
  if(suiteJson==null||suiteJson.Length>65536||!suiteJson.TrimStart().StartsWith("{",StringComparison.Ordinal))return false;
  try{if(new JavaScriptSerializer().Deserialize<Dictionary<string,object>>(suiteJson)==null)return false;}catch{return false;}
  return new[]{1,2,7,30}.Contains(days)&&new[]{0,15,30,60}.Contains(interval)&&Presets.Contains(defaultPage)&&
   new[]{"auto","exact","zh"}.Contains(tokenUnit)&&new[]{"system","dark","light"}.Contains(theme)&&
   new[]{"chatgpt","gemini","blue","purple","aurora","rainbow","quota"}.Contains(activityColor)&&
   beamSpeed>=25&&beamSpeed<=200&&beamThickness>=25&&beamThickness<=200&&
   new[]{"auto","short","week","both"}.Contains(quotaWindow)&&new[]{"auto","short","week"}.Contains(haloWindow)&&
   new[]{"semantic","monochrome"}.Contains(haloTone);
 }
 void NormalizeToolbar(){speed=true;icons=false;mono=false;}
 internal void NormalizeSidebar(){
  if(!sidebarRunningBeamExplicit)sidebarRunningBeam=true;
 }
 // Keep the complete preferences on the host. Send only these three allowed
 // style values to the transparent surface. Older defaults were sync and
 // gemini. Preserve both when explicitly chosen, without rewriting the file.
 internal void SidebarStyle(out string effect,out string palette,out int rate){
  effect="sweep";palette="chatgpt";rate=100;
  if(String.IsNullOrEmpty(suiteJson)||suiteJson.Length>65536)return;
  try{
   var values=new JavaScriptSerializer{MaxJsonLength=65536}.DeserializeObject(suiteJson) as Dictionary<string,object>;
   if(values==null)return;
   object value;
   if(values.TryGetValue("sidebarEffect",out value)){
    var name=value as string;
    if(name=="pulse"||name=="pulse-inner")effect="pulse-inner";
    else if(name=="pulse-outside")effect=name;
   }
   if(values.TryGetValue("sidebarPalette",out value)){
    var name=value as string;
    if(new[]{"chatgpt","aurora","neon","colorful","accent","quota"}.Contains(name)||
       sidebarPaletteExplicit&&(name=="sync"||name=="gemini"))palette=name;
   }
   if(values.TryGetValue("sidebarSpeed",out value)&&value is int&&(int)value>=25&&(int)value<=200)rate=(int)value;
  }catch{}
 }
 public static PanelPrefs Load(){
  try{if(File.Exists(Target)&&new FileInfo(Target).Length<262144){
   var cfg=new JavaScriptSerializer().Deserialize<PanelPrefs>(File.ReadAllText(Target));
   if(cfg!=null&&cfg.Valid()){
    cfg.NormalizeToolbar();
    cfg.NormalizeSidebar();
    // The old default was true with no marker for an explicit user choice.
    if(!cfg.maskExplicit)cfg.mask=false;
    if(!cfg.composerQuotaHaloExplicit)cfg.composerQuotaHalo=true;
    return cfg;
   }
  }}catch{}
  return new PanelPrefs();
 }
 public static void Save(PanelPrefs p){
  if(p==null||!p.Valid())throw new ArgumentException("invalid preferences");
  p.NormalizeToolbar();
  p.maskExplicit=p.maskExplicit||Live.maskExplicit||p.mask!=Live.mask;
  p.composerQuotaHaloExplicit=p.composerQuotaHaloExplicit||Live.composerQuotaHaloExplicit||p.composerQuotaHalo!=Live.composerQuotaHalo;
  p.sidebarRunningBeamExplicit=p.sidebarRunningBeamExplicit||Live.sidebarRunningBeamExplicit||p.sidebarRunningBeam!=Live.sidebarRunningBeam;
  p.sidebarPaletteExplicit=p.sidebarPaletteExplicit||Live.sidebarPaletteExplicit;
  Directory.CreateDirectory(Root);
  string tmp=Path.Combine(Root,".display-"+Guid.NewGuid().ToString("N")+".tmp");
  var bytes=new UTF8Encoding(false).GetBytes(new JavaScriptSerializer().Serialize(p));
  if(bytes.Length>=262144)throw new ArgumentException("display preferences too long");
  try{
   File.WriteAllBytes(tmp,bytes);
   if(File.Exists(Target))File.Replace(tmp,Target,null);else File.Move(tmp,Target);
  }finally{if(File.Exists(tmp))try{File.Delete(tmp);}catch{}}
  Live=p;Version++;
 }
}
// Only the six display filters belong here. This file is separate from portable
// preferences, and neither raw profile paths nor account data enter the payload.
internal sealed class ViewMemory {
 public string preset{get;set;}
 public string start{get;set;}
 public string end{get;set;}
 public string source{get;set;}
 public string device{get;set;}
 public string[] models{get;set;}
 [ScriptIgnore] public static string TestInitialPreset=null;
 const int MaxBytes=16384;
 static readonly string[] Sources={"all","app","cli","acp","t3","orca","safety"};
 static readonly string[] Names={"preset","start","end","source","device","models"};
 static readonly UTF8Encoding Utf8=new UTF8Encoding(false,true);
 static readonly object sync=new object();
 static long version,applied;
 static string failedOwner;
 internal sealed class Writer {
  readonly string file;
  readonly long id;
  readonly bool isolated;
  internal Writer(bool test){
   isolated=test;
   lock(sync){
    id=++version;
    byte[] entropy;file=Location(test,out entropy);
   }
  }
  bool Valid(){
   byte[] entropy;
   return id>=applied&&String.Equals(file,Location(isolated,out entropy),StringComparison.OrdinalIgnoreCase);
  }
  internal bool Save(string body){
   lock(sync)try{
    if(!Valid())return false;
    applied=id;
    bool ok=Store(isolated,body);
    if(!ok)failedOwner=file;
    else if(failedOwner==file)failedOwner=null;
    return ok;
   }catch{return false;}
  }
  internal ViewMemory Open(out bool error){
   error=false;
   lock(sync){
    if(!Valid())throw new InvalidOperationException("View owner changed");
    applied=id;
    error=failedOwner==file;
    if(error)failedOwner=null;
    return Load(isolated);
   }
  }
  internal void Failed(){lock(sync)if(Valid())failedOwner=file;}
 }
 public ViewMemory(){
  preset="weeklyQuota";start=end="";source=device="all";models=new string[0];
 }
 internal static bool IsTestHost(){
  return System.Reflection.Assembly.GetEntryAssembly()!=typeof(ViewMemory).Assembly||
   Environment.GetEnvironmentVariable("PT_ISOLATED")=="1";
 }
 static string Location(bool isolated,out byte[] entropy){
  var qa=isolated||IsTestHost();
  var dir=qa?Path.Combine(Directory.GetCurrentDirectory(),"qa-local"):Path.Combine(PanelPrefs.Root,"Library");
  var home=Environment.GetEnvironmentVariable("CODEX_HOME");
  if(String.IsNullOrWhiteSpace(home))home=qa?Directory.GetCurrentDirectory():Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.UserProfile),".codex");
  string key=(qa?"test|"+AppDomain.CurrentDomain.FriendlyName+"|":"local|")+Path.GetFullPath(home).TrimEnd('\\','/').ToUpperInvariant();
  using(var sha=SHA256.Create())entropy=sha.ComputeHash(Utf8.GetBytes("powertools-view-v1|"+key));
  return Path.Combine(dir,"view-"+BitConverter.ToString(entropy,0,12).Replace("-","")+".protected");
 }
 static bool ValidDates(string a,string b){
  if(a==""&&b=="")return true;
  DateTime from,to;
  return a.Length==10&&b.Length==10&&DateTime.TryParseExact(a,"yyyy-MM-dd",CultureInfo.InvariantCulture,DateTimeStyles.None,out from)
   &&DateTime.TryParseExact(b,"yyyy-MM-dd",CultureInfo.InvariantCulture,DateTimeStyles.None,out to)&&from<=to;
 }
 static ViewMemory Validate(string body){
  if(String.IsNullOrWhiteSpace(body)||body.Length>MaxBytes||Utf8.GetByteCount(body)>MaxBytes)return null;
  var json=new JavaScriptSerializer{MaxJsonLength=MaxBytes,RecursionLimit=5};
  var dict=json.DeserializeObject(body) as Dictionary<string,object>;
  if(dict==null||dict.Count!=Names.Length||Names.Any(k=>!dict.ContainsKey(k)))return null;
  var info=new ViewMemory{preset=dict["preset"] as string,start=dict["start"] as string,end=dict["end"] as string,
   source=dict["source"] as string,device=dict["device"] as string};
  if(!PanelPrefs.Presets.Contains(info.preset)||!Sources.Contains(info.source)||info.device==null||
   !Regex.IsMatch(info.device,@"\A(?:all|local|[a-f0-9]{16})\z")||info.start==null||info.end==null||
   !ValidDates(info.start,info.end)||info.preset=="custom"&&info.start=="")return null;
  var list=dict["models"] as object[];
  if(list==null||list.Length>64)return null;
  var models=new List<string>();
  foreach(var item in list){
   var model=item as string;if(model==null)return null;
   model=model.Trim();
   if(!Regex.IsMatch(model,@"\A[a-zA-Z0-9_ .+-]{1,96}\z")||model.All(ch=>ch=='.')||
      Regex.IsMatch(model,@"\A(?:sk-|gh[pousr]_|github_pat_|xox[baprs]-|AIza|Bearer |Basic )",RegexOptions.IgnoreCase|RegexOptions.CultureInvariant))return null;
   if(!models.Contains(model))models.Add(model);
  }
  info.models=models.ToArray();
  return info;
 }
 static bool Linked(string path){return (File.GetAttributes(path)&FileAttributes.ReparsePoint)!=0;}
 public static ViewMemory Load(bool isolated){
  var fallback=new ViewMemory();
  if(isolated&&PanelPrefs.Presets.Contains(TestInitialPreset))fallback.preset=TestInitialPreset;
  lock(sync)try{
   byte[] entropy;string file=Location(isolated,out entropy);
   if(!File.Exists(file)||Linked(file)||Linked(Path.GetDirectoryName(file))||new FileInfo(file).Length>MaxBytes*2)return fallback;
   var plain=ProtectedData.Unprotect(File.ReadAllBytes(file),entropy,DataProtectionScope.CurrentUser);
   try{return plain.Length>MaxBytes?fallback:Validate(Utf8.GetString(plain))??fallback;}
   finally{Array.Clear(plain,0,plain.Length);}
  }catch{return fallback;}
 }
 public static bool Remember(bool isolated,string body){
  lock(sync)try{return new Writer(isolated).Save(body);}catch{return false;}
 }
 internal static bool RememberPreset(bool isolated,string preset){
  lock(sync)try{
   if(!PanelPrefs.Presets.Contains(preset))return false;
   var current=Load(isolated);current.preset=preset;
   return Remember(isolated,new JavaScriptSerializer().Serialize(current));
  }catch{return false;}
 }
 static bool Store(bool isolated,string body){
  lock(sync)try{
   var info=Validate(body);if(info==null)return false;
   byte[] entropy;string file=Location(isolated,out entropy),dir=Path.GetDirectoryName(file);
   byte[] plain=Utf8.GetBytes(new JavaScriptSerializer().Serialize(info)),cipher;
   try{cipher=ProtectedData.Protect(plain,entropy,DataProtectionScope.CurrentUser);}
   finally{Array.Clear(plain,0,plain.Length);}
   Directory.CreateDirectory(dir);
   if(Linked(dir)||File.Exists(file)&&Linked(file))return false;
   string temp=Path.Combine(dir,".view-"+Guid.NewGuid().ToString("N")+".tmp");
   bool created=false;
   try{
    using(var s=new FileStream(temp,FileMode.CreateNew,FileAccess.Write,FileShare.None)){
     created=true;s.Write(cipher,0,cipher.Length);s.Flush(true);
    }
    if(File.Exists(file))File.Replace(temp,file,null);else File.Move(temp,file);
    return true;
   }finally{if(created&&File.Exists(temp))try{File.Delete(temp);}catch{}}
  }catch{return false;}
 }
}
internal sealed class WebCommand {
 public bool peerT3{get;set;}public bool peerOrca{get;set;}public bool peerAcp{get;set;}public bool peerSafety{get;set;}
 public string action{get;set;}public PanelPrefs prefs{get;set;}public string preset{get;set;}
 public int days{get;set;}public bool mask{get;set;}public bool estimate{get;set;}public bool cli{get;set;}public bool children{get;set;}
 public bool refresh{get;set;}public bool eventPage{get;set;} public int page{get;set;} public int rows{get;set;}
 public int height{get;set;} public double scale{get;set;}
 public int baseVersion{get;set;}
 public string op{get;set;}public string ticket{get;set;}public string body{get;set;}
 public bool devices{get;set;}
}
internal sealed class PageWorker:IDisposable{
 static string Library(bool test){
  return Path.GetFullPath(test?Path.Combine(Directory.GetCurrentDirectory(),"qa-local"):Path.Combine(PanelPrefs.Root,"Library"));
 }
 static string ReaderIdentity(bool test){
  var home=Environment.GetEnvironmentVariable("CODEX_HOME");
  if(String.IsNullOrWhiteSpace(home))home=Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.UserProfile),".codex");
  return (test?"isolated|":"local|")+Path.GetFullPath(home)+"|"+Library(test);
 }
 readonly string identity;
 readonly bool service;
 static readonly object snapshotLock=new object();
 static string savedOwner;
 static PageWorker preload;
 static bool requested;
 static long expires;
 volatile Action<string> response;
 public static void Prime(string preset,bool isolated=false){
  if(requested)return;
  var cfg=PanelPrefs.ForPage(isolated);
  if(!cfg.enabled||!cfg.preload)return;
  requested=true;
  preset=ViewMemory.Load(isolated).preset;
  if(preset=="current"||preset=="all"||preset=="custom"||!PanelPrefs.Presets.Contains(preset))return;
  try{
   preload=new PageWorker(null,false,isolated);
   expires=DateTime.UtcNow.AddSeconds(32).Ticks;
   preload.Query(new JavaScriptSerializer().Serialize(new{warmOnly=true,preset}));
  }catch{ReleasePrime();}
 }
 public static void ReleasePrime(){
  if(!PanelPrefs.Live.enabled)requested=false;
  var held=preload;preload=null;if(held!=null)held.Dispose();
 }
 public static void ExpirePrime(){
  if(preload!=null&&(DateTime.UtcNow.Ticks>expires||!PanelPrefs.Live.enabled||!PanelPrefs.Live.preload))ReleasePrime();
 }
 public static PageWorker Acquire(Action<string> handler,bool isolated){
  requested=true;
  var held=preload;preload=null;
  if(held!=null){
   try{
    if(!held.process.HasExited&&isolated==held.testMode&&DateTime.UtcNow.Ticks<=expires&&
       PanelPrefs.Live.enabled&&PanelPrefs.Live.preload&&String.Equals(held.identity,ReaderIdentity(isolated),StringComparison.OrdinalIgnoreCase)){
     held.response=handler;return held;
    }
   }catch{}
   held.Dispose();
  }
  return new PageWorker(handler,false,isolated);
 }
 readonly bool testMode;
 Process process;
 volatile bool closed;
 const string marker="@memory:";
 const int maxSize=5*1024*1024;
 static string saved;
 static long savedAt;
 Task input=Task.FromResult(0);
 public int Id{get{return process.Id;}}
 public PageWorker(Action<string> receive,bool suite=false,bool isolated=false){
  response=receive;testMode=isolated;identity=ReaderIdentity(isolated);service=suite;
  var exe=RuntimePath.Node;
  var psi=new ProcessStartInfo(exe,suite?"--no-warnings \"workspace.mjs\"":"--no-warnings \"community-data.mjs\""){
   WorkingDirectory=AppDomain.CurrentDomain.BaseDirectory,UseShellExecute=false,WindowStyle=ProcessWindowStyle.Hidden,CreateNoWindow=true,
   RedirectStandardInput=true,RedirectStandardOutput=true,RedirectStandardError=true,StandardOutputEncoding=new UTF8Encoding(false)
  };
  foreach(var k in new[]{"NODE_OPTIONS","NODE_PATH","NODE_DEBUG","NODE_COMPILE_CACHE","NODE_V8_COVERAGE","CODEX_THREAD_ID"})psi.EnvironmentVariables.Remove(k);
  psi.EnvironmentVariables["PT_LOCAL_DATA"]=Library(isolated);
  if(!isolated)psi.EnvironmentVariables["PT_LANGUAGE_ROOT"]=Path.Combine(PanelPrefs.Root,"LanguageData","v1");
  if(isolated)psi.EnvironmentVariables["PT_ISOLATED"]="1";
  process=new Process{StartInfo=psi};
  process.OutputDataReceived+=(s,e)=>{
   if(closed)return;
   var data=e.Data;
   if(!service&&data!=null&&data.StartsWith(marker,StringComparison.Ordinal)){
    if(data.Length<=maxSize+marker.Length){
     lock(snapshotLock){if(!closed){saved=data;savedAt=DateTime.UtcNow.Ticks;savedOwner=identity;}}
    }
    return;
   }
   if(data=="@warm")return;
   var handler=response;if(handler!=null)handler(data);
  };
  process.ErrorDataReceived+=(s,e)=>{};process.Start();process.StandardInput.AutoFlush=true;process.BeginOutputReadLine();process.BeginErrorReadLine();
  if(suite)return;
  lock(snapshotLock){
   if(saved!=null&&String.Equals(savedOwner,identity,StringComparison.OrdinalIgnoreCase)&&DateTime.UtcNow.Ticks-savedAt<TimeSpan.TicksPerHour)Query(saved);
   else{saved=null;savedOwner=null;savedAt=0;}
  }
 }
 public void Query(string message){
  // Never write a large compressed index to a pipe on the UI thread.
  input=input.ContinueWith(delegate(Task prev){
   if(closed)return;
   try{process.StandardInput.WriteLine(message);}catch{try{process.StandardInput.Close();}catch{}}
  },TaskScheduler.Default);
 }
 public void Dispose(){
  if(closed)return;closed=true;
  ThreadPool.QueueUserWorkItem(delegate{
   try{input.Wait(800);if(!process.HasExited){process.StandardInput.WriteLine("quit");process.StandardInput.Close();}}catch{}
   try{if(!process.WaitForExit(service?4600:2200)&&!process.HasExited)process.Kill();}catch{}finally{process.Dispose();}
  });
 }
}
internal sealed partial class CommunityPage:IDisposable {
 const string origin="https://powertools.local.invalid/";
 readonly string start;
 readonly bool stats;
 readonly bool beam;
 readonly bool sidebarBeam;
 int sidebarExpected;
 public int SidebarFrame{get;private set;}
 BeamSurface composited;
 public string BeamKind{get;private set;}
 public Action ThemeHint;
 public int StatsHeight{get;private set;}
 public double StatsScale{get;private set;}
 public bool SessionPainted{get;private set;}
 public Action StatsChanged;
 bool pendingLayout;
 void QueueStatsLayout(){
  if(pendingLayout||StatsChanged==null||disposed)return;
  pendingLayout=true;
  dispatch.BeginInvoke(new Action(()=>{
   pendingLayout=false;
   if(!disposed&&StatsChanged!=null)StatsChanged();
  }));
 }
 readonly JavaScriptSerializer serializer=new JavaScriptSerializer();
 readonly Control dispatch=new Control();
 readonly IntPtr owner;
 readonly bool test;
 readonly string folder=Path.Combine(AppDomain.CurrentDomain.BaseDirectory,"PowerTools");
 public Strip surface;
 public CoreWebView2Controller controller;
 CoreWebView2Environment env;
 CoreWebView2 web;
 PageWorker worker;
 Spot area;
 Point lastOrigin;
 uint lastDpi;
 public static bool NeedsPositionUpdate(Point was,uint oldDpi,Point now,uint dpi,bool hostRectMoved){
  return hostRectMoved||was!=now||oldDpi!=dpi;
 }
 string key;
 string firstQuery,earlyResult;
 ViewMemory history;
 readonly ViewMemory.Writer historyWriter;
 [ThreadStatic] static Task closingOverview;
 const int HistoryDrainMs=180;
 int drainStarted;
 bool disposed,ready,draining,destroyed,historyPending,historyError;
 public bool Failed,CloseRequested;
 public int Displayed=-1,RecordCount=-1,Denied=0;
 public string Problem="";
 public int ChildPid{get{return worker==null?0:worker.Id;}}
 public CoreWebView2 View{get{return web;}}
 public bool IsReady{get{return ready;}}
 readonly long born=DateTime.UtcNow.Ticks;
 public CommunityPage(IntPtr parent,Spot bounds,string titleKey,bool isolated=false):this(parent,bounds,titleKey,isolated,false){}
 public CommunityPage(IntPtr parent,Spot bounds,string titleKey,bool isolated,bool isStats):this(parent,bounds,titleKey,isolated,isStats,false){}
 public CommunityPage(IntPtr parent,Spot bounds,string titleKey,bool isolated,bool isStats,bool isBeam):this(parent,bounds,titleKey,isolated,isStats,isBeam,""){}
 public CommunityPage(IntPtr parent,Spot bounds,string titleKey,bool isolated,bool isStats,bool isBeam,string destination):this(parent,bounds,titleKey,isolated,isStats,isBeam,destination,false){}
 public CommunityPage(IntPtr parent,Spot bounds,string titleKey,bool isolated,bool isStats,bool isBeam,string destination,bool isSidebarBeam){
  if(isSidebarBeam&&(!isBeam||isStats))throw new ArgumentException("Sidebar requires a beam surface.");
  sidebarBeam=isSidebarBeam;
  if(sidebarBeam){titleKey="";destination="";}
  quickStart=destination;ActiveTool=destination=="overview"?"":destination;
  beam=isBeam;stats=isStats;start=origin+(beam?"beam.html":stats?"stats.html":"index.html");
  owner=parent;area=bounds;key=titleKey??"";test=isolated;
  try{
   var tid=dispatch.Handle;
   if(SynchronizationContext.Current==null)SynchronizationContext.SetSynchronizationContext(new WindowsFormsSynchronizationContext());
   if(!stats&&!beam)reserved=TakeShell(owner,area,test,!ToolOnly);
   surface=reserved!=null?reserved.parent:new Strip(owner,sidebarBeam?"Powertools · 侧栏流光":beam?"Powertools · 输入框流光":stats?"Powertools · 会话统计":"Powertools · 社区面板",true,beam);
   if(test||stats||beam){
    bool showInitially=test&&!sidebarBeam;
    Sys.SetWindowPos(surface.Handle,IntPtr.Zero,showInitially?0:area.x,showInitially?0:area.y,area.w,area.h,0x10|(showInitially?0x40u:0u)|0x200);
   }else{
    bool shown=surface.DisplaySolid(area,area.light?Color.White:Color.FromArgb(12,12,15),g=>
     Rich.Text(g,"Powertools   ·   正在打开本机统计…",40,30,area.w-80,60,(float)area.scale*14,area.light?Color.DimGray:Color.Gainsboro));
    if(!shown)throw new InvalidOperationException("panel rectangle");
   }
   if(!stats&&!beam)historyWriter=new ViewMemory.Writer(test);
   Begin();
  }catch{Dispose();throw;}
 }
 void BeginOverview(){
  history=ToolOnly?ViewMemory.Load(test):historyWriter.Open(out historyError);
  if(ActiveTool==""&&PanelPrefs.ForPage(test).enabled){
   var cfg=PanelPrefs.ForPage(test);
   firstQuery=QueryText(new WebCommand{preset=history.preset,days=cfg.days,mask=cfg.mask,estimate=cfg.estimate,cli=cfg.cli,children=cfg.includeChildren,devices=cfg.devices,peerT3=cfg.peerT3,peerOrca=cfg.peerOrca,peerAcp=cfg.peerAcp,peerSafety=cfg.peerSafety});
   try{Read(firstQuery);}catch{firstQuery=null;}
  }
 }
 void Fault(Exception e,string stage){
  if(disposed)return;
  Problem=stage+" "+(e==null?"not available":e.GetType().Name+" "+e.HResult.ToString("X"));
  if(test&&e!=null)Problem+=" "+e.Message;
  Failed=true;
 }
 // The three surfaces share a Chromium environment on the UI thread. Each
 // controller still has an isolated in-private document and its own allowlist.
 static Task<CoreWebView2Environment> creating;
 static string cacheFolder;
 static CoreWebView2Environment recent;
 static long heldUntil;
 static async Task<CoreWebView2Environment> Runtime(bool isolated){
  string cache=isolated?Path.Combine(Directory.GetCurrentDirectory(),"qa-webview"):Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),"CodexTokenMeter","PanelRuntime");
  if(cacheFolder==cache&&recent!=null){heldUntil=DateTime.UtcNow.AddSeconds(35).Ticks;return recent;}
  if(creating==null||cacheFolder!=cache){
   var options=new CoreWebView2EnvironmentOptions();
   options.AdditionalBrowserArguments="--disable-background-networking --disable-component-update --disable-sync --no-first-run --disable-features=msEdgeSidebarV2";
   options.Language="zh-CN";options.AllowSingleSignOnUsingOSPrimaryAccount=false;options.AreBrowserExtensionsEnabled=false;
   cacheFolder=cache;recent=null;creating=CoreWebView2Environment.CreateAsync(null,cache,options);
  }
  var pending=creating;
  try{
   var ready=await pending;
   if(cacheFolder==cache){recent=ready;heldUntil=DateTime.UtcNow.AddSeconds(35).Ticks;}
   return ready;
  }finally{if(creating==pending)creating=null;}
 }
 // One private about:blank controller for a verified entry hover. No page,
 // history writer, query, worker, document URL, context key, or message sink.
 sealed class BlankShell:IDisposable{
  const int LifeMs=2500;
  readonly int ui=Thread.CurrentThread.ManagedThreadId;
  readonly uint process,thread,dpi;
  readonly int width,height;
  readonly bool light;
  readonly long until=Stopwatch.GetTimestamp()+Stopwatch.Frequency*LifeMs/1000;
  readonly System.Windows.Forms.Timer expiry=new System.Windows.Forms.Timer{Interval=LifeMs};
  readonly IntPtr host;
  readonly bool isolated;
  internal readonly Strip parent;
  internal CoreWebView2Environment runtime;
  CoreWebView2Controller blank;
  internal Task<bool> preparing;
  internal bool ready,claimed;
  bool closed,timerClosed;
  internal BlankShell(IntPtr h,Spot bounds,bool test){
   host=h;isolated=test;light=bounds.light;
   thread=Sys.GetWindowThreadProcessId(h,out process);dpi=Sys.GetDpiForWindow(h);
   Sys.Box client;
   if(process==0||thread==0||dpi==0||!Sys.GetClientRect(h,out client))throw new InvalidOperationException("no client");
   width=client.Width;height=client.Height;
   if(!Eligible()||!Fits(bounds))throw new InvalidOperationException("unconfirmed intent");
   parent=new Strip(h,"Powertools · 社区面板",true,false);
  }
  bool Fits(Spot b){
   return b!=null&&b.w>0&&b.h>0&&b.x>=0&&b.y>=0&&b.x<=width-b.w&&b.y<=height-b.h&&
    (isolated||b.cw==width&&b.ch==height);
  }
  internal bool Eligible(){
   if(closed||ui!=Thread.CurrentThread.ManagedThreadId||(!claimed&&Stopwatch.GetTimestamp()>=until)||
      !Sys.IsWindow(host)||!isolated&&(!Sys.Visible(host)||Sys.GetForegroundWindow()!=host))return false;
   var cfg=PanelPrefs.ForPage(isolated);if(!cfg.enabled||!cfg.preload)return false;
   uint pid;Sys.Box rect;
   return Sys.GetWindowThreadProcessId(host,out pid)==thread&&pid==process&&Sys.GetDpiForWindow(host)==dpi&&
    Sys.GetClientRect(host,out rect)&&rect.Width==width&&rect.Height==height&&
    (parent==null||parent.Handle!=IntPtr.Zero&&Sys.IsWindow(parent.Handle)&&Sys.GetParent(parent.Handle)==host&&
     (claimed||(Sys.GetWindowLong(parent.Handle,-16)&0x10000000)==0));
  }
  internal bool Matches(IntPtr owner,Spot b,bool test){
   return host==owner&&isolated==test&&Eligible()&&Fits(b)&&light==b.light&&(!ready||blank!=null&&Fresh(blank));
  }
  void StopTimer(){
   if(timerClosed)return;timerClosed=true;expiry.Stop();expiry.Dispose();
  }
  internal void Claim(){claimed=true;StopTimer();}
  static bool Fresh(CoreWebView2Controller ctrl){
   string url=ctrl.CoreWebView2.Source;
   return !ctrl.IsVisible&&(url==""||String.Equals(url,"about:blank",StringComparison.Ordinal));
  }
  void RefuseNavigation(object sender,CoreWebView2NavigationStartingEventArgs e){e.Cancel=true;}
  void RefuseResource(object sender,CoreWebView2WebResourceRequestedEventArgs e){
   e.Response=runtime.CreateWebResourceResponse(new MemoryStream(new byte[0]),403,"Blank only","Content-Type: text/plain");
  }
  internal async Task<bool> Prepare(){
   CoreWebView2Controller creatingCtrl=null;
   try{
    expiry.Tick+=(s,e)=>{if(pendingShell==this)CancelShell();};
    expiry.Start();
    runtime=await Runtime(isolated);
    if(!Eligible())return false;
    var opts=runtime.CreateCoreWebView2ControllerOptions();
    opts.ProfileName="Powertools";opts.IsInPrivateModeEnabled=true;
    opts.DefaultBackgroundColor=light?Color.White:Color.FromArgb(10,10,12);
    creatingCtrl=await runtime.CreateCoreWebView2ControllerAsync(parent.Handle,opts);
    if(!Eligible())return false;
    creatingCtrl.IsVisible=false;creatingCtrl.AllowExternalDrop=false;
    var local=creatingCtrl.CoreWebView2;
    var settings=local.Settings;
    settings.IsWebMessageEnabled=false;settings.IsScriptEnabled=false;settings.AreHostObjectsAllowed=false;
    settings.AreDevToolsEnabled=false;settings.IsGeneralAutofillEnabled=false;settings.IsPasswordAutosaveEnabled=false;
    settings.AreDefaultScriptDialogsEnabled=false;settings.AreDefaultContextMenusEnabled=false;
    local.NavigationStarting+=RefuseNavigation;local.FrameNavigationStarting+=RefuseNavigation;
    local.AddWebResourceRequestedFilter("*",CoreWebView2WebResourceContext.All);
    local.WebResourceRequested+=RefuseResource;
    if(!Fresh(creatingCtrl)||!Eligible())return false;
    blank=creatingCtrl;creatingCtrl=null;ready=true;return true;
   }catch{return false;}
   finally{
    if(creatingCtrl!=null)try{creatingCtrl.Close();}catch{}
    shellStarting=false;
    if(!ready){if(pendingShell==this)CancelShell();else Dispose();}
   }
  }
  internal CoreWebView2Controller Take(){
   if(!claimed||!ready||blank==null||!Eligible()||!Fresh(blank))return null;
   var local=blank.CoreWebView2;
   local.NavigationStarting-=RefuseNavigation;local.FrameNavigationStarting-=RefuseNavigation;
   local.WebResourceRequested-=RefuseResource;
   local.RemoveWebResourceRequestedFilter("*",CoreWebView2WebResourceContext.All);
   var result=blank;blank=null;return result;
  }
  public void Dispose(){
   if(closed)return;closed=true;ready=false;StopTimer();
   if(blank!=null){try{blank.Close();}catch{}blank=null;}
   if(!claimed&&parent!=null)try{parent.Dispose();}catch{}
  }
 }
 static BlankShell pendingShell;
 static bool shellStarting;
 static long shellCooldown;
 BlankShell reserved;
 public bool AdoptedShell{get;private set;}
 public static bool ShellPending{get{return pendingShell!=null;}}
 public static bool ShellReady{get{return pendingShell!=null&&pendingShell.ready;}}
 public static void CancelShell(){
  var shell=pendingShell;if(shell==null)return;
  pendingShell=null;shellCooldown=Stopwatch.GetTimestamp()+Stopwatch.Frequency*2;
  shell.Dispose();
 }
 public static Task<bool> WarmShell(IntPtr owner,Spot bounds,bool isolated){
  if(Thread.CurrentThread.GetApartmentState()!=ApartmentState.STA||
     !(SynchronizationContext.Current is WindowsFormsSynchronizationContext))
   return Task.FromResult(false);
  try{
   if(owner==IntPtr.Zero||bounds==null||isolated&&!ViewMemory.IsTestHost()){CancelShell();return Task.FromResult(false);}
   var existing=pendingShell;
   if(existing!=null){
    if(existing.Matches(owner,bounds,isolated))return existing.preparing??Task.FromResult(false);
    CancelShell();
   }
   if(shellStarting||Stopwatch.GetTimestamp()<shellCooldown)return Task.FromResult(false);
   var prefs=PanelPrefs.ForPage(isolated);
   if(!prefs.enabled||!prefs.preload||!isolated&&(!Sys.Visible(owner)||Sys.GetForegroundWindow()!=owner))return Task.FromResult(false);
   var next=new BlankShell(owner,bounds,isolated);
   pendingShell=next;shellStarting=true;next.preparing=next.Prepare();
   return next.preparing;
  }catch{CancelShell();return Task.FromResult(false);}
 }
 static BlankShell TakeShell(IntPtr owner,Spot bounds,bool isolated,bool overview){
  var item=pendingShell;
  if(item==null)return null;
  try{
   if(overview&&item.Matches(owner,bounds,isolated)){
    item.Claim();pendingShell=null;return item;
   }
  }catch{}
  CancelShell();return null;
 }
 public static async void Warm(){
  if(creating!=null||recent!=null)return;
  try{await Runtime(false);}catch{}
 }
 public static void Trim(){
  if(pendingShell!=null&&!pendingShell.Eligible())CancelShell();
  if(recent!=null&&DateTime.UtcNow.Ticks>heldUntil)recent=null;
 }
 // Controller startup can overlap the previous view's bounded history drain.
 // The first data request and navigation both wait for the committed filters.
 async Task ResumeOverview(Task prior){
  try{
   await prior;
   if(!disposed&&!Failed&&!CloseRequested)BeginOverview();
  }catch(Exception e){Fault(e,"history");}
 }
 async void Begin(){
  Task filters=null;
  try{
   if(!stats&&!beam){
    var prior=closingOverview;
    if(!ToolOnly&&prior!=null&&!prior.IsCompleted)filters=ResumeOverview(prior);
    else BeginOverview();
   }
   CoreWebView2Controller ctrl=null;
   var waiting=reserved;
   if(waiting!=null){
    try{
     if(await waiting.preparing&&!disposed&&!Failed){
      ctrl=waiting.Take();
      if(ctrl!=null){env=waiting.runtime;AdoptedShell=true;}
     }
    }catch{ctrl=null;}
    finally{reserved=null;waiting.Dispose();}
   }
   if(disposed||Failed){if(ctrl!=null)ctrl.Close();return;}
   if(ctrl==null){
    env=await Runtime(test);if(disposed||Failed)return;
    var opts=env.CreateCoreWebView2ControllerOptions();opts.ProfileName="Powertools";opts.IsInPrivateModeEnabled=true;
    opts.DefaultBackgroundColor=beam?Color.FromArgb(0,0,0,0):area.light?Color.White:Color.FromArgb(10,10,12);
    if(beam)ctrl=await env.CreateCoreWebView2CompositionControllerAsync(surface.Handle,opts);
    else ctrl=await env.CreateCoreWebView2ControllerAsync(surface.Handle,opts);
   }
   if(disposed||Failed){ctrl.Close();return;}
   controller=ctrl;
   if(filters!=null){
    if(!filters.IsCompleted)ctrl.IsVisible=false;
    await filters;
    if(disposed)return;
    if(Failed||CloseRequested){Dispose();return;}
   }
   web=ctrl.CoreWebView2;
   ctrl.AllowExternalDrop=!beam&&!stats;
   // Child bounds are UIA device pixels. Leave rasterization to the browser compositor.
   ctrl.BoundsMode=CoreWebView2BoundsMode.UseRawPixels;
   ctrl.ShouldDetectMonitorScaleChanges=true;
   lastOrigin=Sys.Origin(owner);lastDpi=Sys.GetDpiForWindow(owner);
   ctrl.Bounds=new Rectangle(0,0,area.w,area.h);
   if(beam){
    ctrl.DefaultBackgroundColor=Color.FromArgb(0,0,0,0);
    composited=new BeamSurface();composited.Attach(surface.Handle,(CoreWebView2CompositionController)ctrl);
   }
   var settings=web.Settings;
   settings.AreDevToolsEnabled=false;settings.AreHostObjectsAllowed=false;settings.IsGeneralAutofillEnabled=false;
   settings.AreBrowserAcceleratorKeysEnabled=false;settings.IsStatusBarEnabled=false;settings.AreDefaultContextMenusEnabled=false;
   settings.IsPasswordAutosaveEnabled=false;settings.AreDefaultScriptDialogsEnabled=false;settings.IsWebMessageEnabled=true;
   settings.IsZoomControlEnabled=false;settings.IsSwipeNavigationEnabled=false;settings.IsPinchZoomEnabled=false;
   web.PermissionRequested+=(s,e)=>{e.State=CoreWebView2PermissionState.Deny;e.Handled=true;};
   web.NewWindowRequested+=(s,e)=>{e.Handled=true;Denied++;};
   web.DownloadStarting+=(s,e)=>{e.Cancel=true;Denied++;};
   web.NavigationStarting+=(s,e)=>{if(e.Uri!=start){e.Cancel=true;Denied++;}};
   web.FrameNavigationStarting+=(s,e)=>{e.Cancel=true;Denied++;};
   web.WebMessageReceived+=Receive;
   web.ProcessFailed+=(s,e)=>{if(e.ProcessFailedKind==CoreWebView2ProcessFailedKind.RenderProcessExited||e.ProcessFailedKind==CoreWebView2ProcessFailedKind.BrowserProcessExited)Fault(null,"engine");};
   web.AddWebResourceRequestedFilter("*",CoreWebView2WebResourceContext.All);
   web.WebResourceRequested+=(s,e)=>{
    string uri=e.Request.Uri;
    string file=uri.StartsWith(origin,StringComparison.Ordinal)?uri.Substring(origin.Length):"";
     if(e.Request.Method=="GET"&&(file=="management.js"||(beam?(file=="beam.html"||file=="beam.css"||file=="beam.js"||file=="motion.js"):stats?(file=="stats.html"||file=="stats.js"||file=="stats.css"||file=="appearance.js"||file=="amounts.js"||file=="dictionaries.js"||(file.StartsWith("languages/")&&SuiteFile(file))):(file=="index.html"||file=="local.js"||SuiteFile(file))))){
     string ct=file.EndsWith(".html")?"text/html":file.EndsWith(".css")?"text/css":"application/javascript";
     e.Response=env.CreateWebResourceResponse(new MemoryStream(File.ReadAllBytes(Path.Combine(folder,file)),false),200,"OK","Content-Type: "+ct+"; charset=utf-8\r\nCache-Control: no-store\r\nX-Content-Type-Options: nosniff\r\n");
    }else{
     Denied++;e.Response=env.CreateWebResourceResponse(new MemoryStream(new byte[0]),403,"Local only","Content-Type: text/plain\r\n");
    }
   };
   if(AdoptedShell)settings.IsScriptEnabled=true;
   ctrl.IsVisible=true;web.Navigate(start);
  }catch(Exception e){if(env==recent)recent=null;Fault(e,"startup");}
 }
 void Receive(object sender,CoreWebView2WebMessageReceivedEventArgs args){
  if(disposed){
   if(draining&&unchecked((uint)(Environment.TickCount-drainStarted))<=HistoryDrainMs)ReceiveFinalHistory(sender,args);
   return;
  }
  if(CloseRequested&&!stats&&!beam){
   if(historyPending&&!ToolOnly)ReceiveFinalHistory(sender,args);
   return;
  }
  if(args.Source!=start||web.Source!=start)return;
  try{
   string raw=args.TryGetWebMessageAsString();if(raw==null||raw.Length>(beam||stats?4096:1048576))return;
   var c=serializer.Deserialize<WebCommand>(raw);
   if(c==null)return;
   if(beam){
    if(c.action=="ready")ready=true;
    if(sidebarBeam){
     if(ready&&c.action=="sidebarPainted"&&c.page>0&&c.page==sidebarExpected){SidebarFrame=c.page;BeamKind="sidebar";}
    }else{
     if(c.action=="themeHint"&&ThemeHint!=null)ThemeHint();
     if(c.action=="canvas"||c.action=="vector")BeamKind=c.action;
    }
    if(c.action=="fault")Fault(null,"beam");
    return;
   }
   if(c.action=="ready"){
    ready=true;Send(new{type=stats?"prefs":"init",prefs=PanelPrefs.ForPage(test),history,historyError,light=area.light,
     chatgptColors=stats?null:ChatGptColors(area),quick=quickStart,systemLanguage=CultureInfoName()});return;
   }
   if(!ready)return;
   if(c.action=="drawn"){Displayed=c.page;RecordCount=c.rows;return;}
   if(c.action=="close"){
    historyPending=c.op=="historyPending";
    if(c.op=="historyFailed"&&historyWriter!=null)historyWriter.Failed();
    CloseRequested=true;return;
   }
   if(c.action=="fault"){Fault(null,"display");return;}
   if(stats){
    if(c.action=="height"&&c.height>=60&&c.height<=4000&&c.scale>=.5&&c.scale<=5){StatsHeight=c.height;StatsScale=c.scale;QueueStatsLayout();}
    if(c.action=="statsPainted"){SessionPainted=true;RecordCount=c.rows;QueueStatsLayout();}
    return;
   }
   if(c.action=="remember"){
    bool saved=!ToolOnly&&historyWriter!=null&&historyWriter.Save(c.body);
    if(!String.IsNullOrEmpty(c.ticket))SuiteReply(c.ticket,saved,saved,saved?null:"SAVE_FAILED");
    return;
   }
   if(c.action=="suite"){HandleSuite(c,args);return;}
   if(c.action=="tool"&&new[]{"","library","draft","monitor","conversation","project","appearance","devices","files","exchange","maintenance","search","languageTools","providers","accounts","jobs","quota","compat"}.Contains(c.op)){
    ActiveTool=c.op;return;
   }
   if(c.action=="expand"&&quickStart!=""){quickStart="";Expanded=true;return;}
   if(c.action=="preferences"){
    bool ok=false;
    try{
     if(c.prefs!=null&&c.prefs.Valid()){
      if(!test)PanelPrefs.Save(c.prefs);
      ok=true;
     }
    }catch{ok=false;}
    if(!String.IsNullOrEmpty(c.ticket))SuiteReply(c.ticket,ok,ok,ok?null:"SAVE_FAILED");
    return;
   }
   if(c.action!="read"||!PanelPrefs.Presets.Contains(c.preset)||!new[]{1,2,7,30}.Contains(c.days))return;
   var query=QueryText(c);
   if(firstQuery!=null){
    var before=firstQuery;firstQuery=null;
    if(before==query){if(earlyResult!=null){web.PostWebMessageAsJson(earlyResult);earlyResult=null;}return;}
    if(worker!=null)worker.Dispose();worker=null;earlyResult=null;
   }
   Read(query);
  }catch(Exception e){Fault(e,"dispatch");}
 }
 string QueryText(WebCommand c){
  return serializer.Serialize(new{key,preset=c.preset,days=c.days,mask=c.mask,estimate=c.estimate,children=c.children,cli=c.cli,eventPage=c.eventPage,devices=c.devices,peerT3=c.peerT3,peerOrca=c.peerOrca,peerAcp=c.peerAcp,peerSafety=c.peerSafety,refresh=c.refresh,progress=true,keepMemory=true,incremental=true,baseVersion=c.baseVersion});
 }
 void Read(string message){
  if(worker==null){
   PageWorker current=null;
   current=PageWorker.Acquire(line=>{
    if(disposed||!dispatch.IsHandleCreated)return;
    try{dispatch.BeginInvoke(new Action(()=>{
     if(disposed||current!=worker)return;
     if(line==null){Fault(null,"worker");return;}
     if(firstQuery!=null){
      if(!line.StartsWith("{\"type\":\"progress\"",StringComparison.Ordinal))earlyResult=line;
      return;
     }
     try{web.PostWebMessageAsJson(line);}catch(Exception ex){Fault(ex,"transfer");}
    }));}catch{}
   },test);
   worker=current;
  }
  worker.Query(message);
 }
 static string CultureInfoName(){return System.Globalization.CultureInfo.CurrentUICulture.Name;}
 void Send(object obj){if(!disposed&&web!=null)web.PostWebMessageAsJson(serializer.Serialize(obj));}
 public void ShowBeam(Spot s,PanelPrefs prefs,bool running){
  if(!beam||sidebarBeam||!ready||disposed)return;
  if(!controller.IsVisible)controller.IsVisible=true;
  Send(ComposerMessage(s,prefs,running));
 }
 internal static object ComposerMessage(Spot s,PanelPrefs prefs,bool running){
  // BeamHost supplies the editor frame relative to the transparent surface.
  // Never forward the host origin, editor text or focus/sample identifiers.
  bool local=s.frameW>0&&s.frameH>0&&s.w>=s.frameW&&s.h>=s.frameH&&
   s.frameX>=0&&s.frameY>=0&&s.frameX<=s.w-s.frameW&&s.frameY<=s.h-s.frameH;
  bool focused=s.emptyComposer&&s.composerFocused;
  bool quotaRoom=focused&&s.quotaRoom&&local;
  // A blurred empty composer may keep its idle arc. While working, a
  // percentage is needed only for the focused, unobstructed upper edge.
  bool quota=prefs.enabled&&prefs.composerQuotaHalo&&s.emptyComposer&&(!running||quotaRoom)&&
   s.halo.HasValue&&s.halo.Value>=0&&s.halo.Value<=100;
  var tone=BeamPalette.QuotaTone(s,prefs);
  return new{type="beam",width=s.w,height=s.h,scale=s.scale,radius=s.corner,dark=!s.light,
   frameX=local?s.frameX:0,frameY=local?s.frameY:0,frameW=local?s.frameW:0,frameH=local?s.frameH:0,
   halo=quota?s.halo:null,empty=s.emptyComposer,focused,quotaRoom,weekly=s.weekly,
   haloTone=prefs.haloTone,motion=prefs.motion,activity=prefs.showActivity,fps=prefs.animationFps,
   palette=prefs.activityColor,colors=BeamPalette.Stops(s,prefs),quotaTone=tone,quotaAccent=BeamPalette.QuotaAccent(s,prefs,tone),
   speed=prefs.beamSpeed/100.0,thickness=prefs.beamThickness/100.0,mono=prefs.mono,running};
 }
 // Follow the host's light/dark appearance and accent independently of any
 // optional palette chosen for the composer. Only normalized RGBA is exposed.
 static double[][] ChatGptColors(Spot s){return BeamPalette.Stops(s,new PanelPrefs());}
 // Coordinates below are relative to the overlay. Generate fresh row ordinals
 // instead of sending any host window, conversation or accessibility identity.
 internal static object SidebarMessage(Spot box,PanelPrefs prefs,ActivityRow[] items,int generation){
  if(box==null||prefs==null||!prefs.enabled||!prefs.motion||!prefs.sidebarRunningBeam||
     items==null||items.Length==0||items.Length>64||generation<=0||box.w<=0||box.h<=0||
     box.w>32768||box.h>32768||Double.IsNaN(box.scale)||box.scale<.5||box.scale>4)return null;
  var safe=new List<object>(items.Length);
  foreach(var row in items){
   if(row==null||row.w<=0||row.h<=0||row.x<0||row.y<0||row.x>box.w-row.w||row.y>box.h-row.h||
      (row.state!="running"&&row.state!="approval"))return null;
   double corner=Math.Min(10*box.scale,Math.Min(row.w,row.h)*.5);
   safe.Add(new{id=safe.Count,row.x,row.y,row.w,row.h,corner,row.selected,row.state});
  }
  string effect,palette;int rate;
  prefs.SidebarStyle(out effect,out palette,out rate);
  int fps=new[]{0,15,24,30,45,60}.Contains(prefs.animationFps)?prefs.animationFps:0;
  string activityColor=palette=="sync"&&new[]{"chatgpt","gemini","blue","purple","aurora","rainbow","quota"}.Contains(prefs.activityColor)?prefs.activityColor:"chatgpt";
  string quotaTone=(palette=="quota"||palette=="sync"&&activityColor=="quota")&&
    new[]{"ok","warning","critical"}.Contains(box.beamQuotaTone)?box.beamQuotaTone:"";
  var colors=palette=="chatgpt"||palette=="accent"?ChatGptColors(box):palette=="sync"?BeamPalette.Stops(box,prefs):null;
  return new{type="sidebar",generation,width=box.w,height=box.h,box.scale,dark=!box.light,rows=safe,
   effect,palette,speed=rate/100.0,fps,motion=true,activityColor,colors,quotaTone};
 }
 public void ShowSidebarBeam(Spot box,PanelPrefs prefs,ActivityRow[] rows,int generation){
  if(!sidebarBeam||!ready||disposed||Failed)return;
  var payload=SidebarMessage(box,prefs,rows,generation);
  if(payload==null){SuspendBeam();return;}
  SidebarFrame=0;sidebarExpected=generation;
  if(!controller.IsVisible)controller.IsVisible=true;
  Send(payload);
 }
 public void SuspendBeam(){
  if(!beam||disposed)return;
  if(sidebarBeam){sidebarExpected=0;SidebarFrame=0;}
  surface.Hide();
  try{if(ready){Send(new{type="suspend"});controller.IsVisible=false;}}catch{Failed=true;}
 }
 public void Sample(object data,int openId){
  if(stats&&ready&&data!=null)Send(new{type="sample",data=data,openId});
 }
 public void DismissStats(){
  if(disposed||!stats)return;
  surface.Hide();SessionPainted=false;StatsHeight=0;CloseRequested=false;
  if(ready){Send(new{type="reset"});controller.IsVisible=false;}
 }
 public void PrepareStats(bool light){
  if(!stats||!ready||disposed)return;
  if(!controller.IsVisible)controller.IsVisible=true;
  Send(new{type="prefs",prefs=PanelPrefs.ForPage(test),light,systemLanguage=CultureInfoName()});
 }
 public bool Layout(Spot s){
  if(disposed||Failed)return false;
  if(!ready&&DateTime.UtcNow.Ticks-born>TimeSpan.FromSeconds(18).Ticks){Fault(null,"timed-out");return false;}
  if(surface!=null&&!Sys.IsWindow(surface.Handle))return false;
  if(!beam&&ready&&(area.light!=s.light||!stats&&(area.accent!=s.accent||area.fill!=s.fill)))
   Send(new{type="theme",light=s.light,chatgptColors=stats?null:ChatGptColors(s)});
  bool resized=area.w!=s.w||area.h!=s.h;
  bool moved=area.x!=s.x||area.y!=s.y||resized;
  if(moved){
   if(surface!=null&&!Sys.SetWindowPos(surface.Handle,IntPtr.Zero,s.x,s.y,s.w,s.h,0x10|(beam?4u:stats?0u:0x40u)|0x200))return false;
   if(controller!=null&&resized)controller.Bounds=new Rectangle(0,0,s.w,s.h);
  }
  if(controller!=null){
   var position=Sys.Origin(owner);var dpi=Sys.GetDpiForWindow(owner);
   if(NeedsPositionUpdate(lastOrigin,lastDpi,position,dpi,moved)){
    controller.NotifyParentWindowPositionChanged();
    lastOrigin=position;lastDpi=dpi;
   }
  }
  area=s;return true;
 }
 // Navigation may beat a postMessage which the renderer has already queued.
 // After hiding, accept only the bounded filter envelope. No replies, JS,
 // preferences, suite requests, data queries or account operations are allowed.
 void ReceiveFinalHistory(object sender,CoreWebView2WebMessageReceivedEventArgs args){
  try{
   if(web==null||historyWriter==null||args.Source!=start||web.Source!=start)return;
   var raw=args.TryGetWebMessageAsString();
   if(raw==null||raw.Length>100000||!raw.StartsWith("{\"action\":\"remember\",",StringComparison.Ordinal))return;
   var message=serializer.DeserializeObject(raw) as Dictionary<string,object>;
   if(message==null||message.Count!=3||!message.ContainsKey("ticket")||!message.ContainsKey("body")||
      (message["action"] as string)!="remember"||!Regex.IsMatch(message["ticket"] as string??"",@"\Ar-\d{1,16}\z"))return;
   historyWriter.Save(message["body"] as string);
  }catch{}
 }
 void ReleaseReaders(){
  if(worker!=null){worker.Dispose();worker=null;}
  if(suiteWorker!=null){suiteWorker.Dispose();suiteWorker=null;}
 }
 public void CloseForNavigation(){
  if(disposed)return;
  if(ToolOnly||historyWriter==null||!ready||Failed||web==null||controller==null||CloseRequested&&!historyPending){Dispose();return;}
  disposed=true;drainStarted=Environment.TickCount;
  try{
   if(surface!=null&&surface.Handle!=IntPtr.Zero)Sys.ShowWindow(surface.Handle,0);
   controller.IsVisible=false;
   ReleaseReaders();
   draining=true;
   closingOverview=FinishClosing();
  }catch{Dispose();}
 }
 async Task FinishClosing(){
  try{await Task.Delay(HistoryDrainMs);}finally{Dispose();}
 }
 public void Dispose(){
  if(destroyed)return;destroyed=true;disposed=true;draining=false;
  if(reserved!=null){reserved.Dispose();reserved=null;}
  ReleaseReaders();
  if(composited!=null){composited.Dispose();composited=null;}
  try{if(controller!=null)controller.Close();}catch{}
  web=null;controller=null;env=null;
  if(surface!=null)surface.Dispose();dispatch.Dispose();
 }
}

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
using Microsoft.Web.WebView2.Core;
using Path=System.IO.Path;
internal class PanelPrefs {
 public bool enabled{get;set;} public bool systemFont{get;set;} public bool motion{get;set;} public bool speed{get;set;}
 public bool icons{get;set;} public bool mono{get;set;} public bool subagentTelemetry{get;set;}
 public string tokenUnit{get;set;} public bool compact{get;set;} public string theme{get;set;} public int days{get;set;} public int interval{get;set;}
 public bool estimate{get;set;} public bool cli{get;set;} public bool mask{get;set;} public bool diagnostics{get;set;}
 public bool sidebar{get;set;} public bool showActivity{get;set;} public string activityColor{get;set;}
 public int beamSpeed{get;set;} public int beamThickness{get;set;}
 public string defaultPage{get;set;} public bool includeChildren{get;set;}
 public PanelPrefs(){
  enabled=motion=speed=subagentTelemetry=estimate=cli=mask=sidebar=showActivity=includeChildren=true;
  tokenUnit="auto";activityColor="chatgpt";beamSpeed=beamThickness=100;theme="system";days=1;interval=30;defaultPage="today";
 }
 public static readonly string Root=Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),"Programs","CodexTokenMeter");
 public static readonly string Target=Path.Combine(Root,"community-display.json");
 public static int Version;
 public static readonly string[] Presets=new[]{"current","weeklyQuota","today","24h","7d","yesterday","week","month","30d","all","custom"};
 // Validate only after the preset list is available, including on a cold start.
 public static PanelPrefs Live=Load();
 public bool Valid(){
  return new[]{1,2,7,30}.Contains(days)&&new[]{0,15,30,60}.Contains(interval)&&Presets.Contains(defaultPage)&&
   new[]{"auto","exact","zh"}.Contains(tokenUnit)&&new[]{"system","dark","light"}.Contains(theme)&&
   new[]{"chatgpt","gemini","blue","purple","aurora","rainbow"}.Contains(activityColor)&&
   beamSpeed>=25&&beamSpeed<=200&&beamThickness>=25&&beamThickness<=200;
 }
 public static PanelPrefs Load(){
  try{if(File.Exists(Target)&&new FileInfo(Target).Length<8192){var cfg=new JavaScriptSerializer().Deserialize<PanelPrefs>(File.ReadAllText(Target));if(cfg!=null&&cfg.Valid())return cfg;}}catch{}
  return new PanelPrefs();
 }
 public static void Save(PanelPrefs p){
  if(!p.Valid())throw new ArgumentException("invalid preferences");
  Directory.CreateDirectory(Root);
  string tmp=Path.Combine(Root,".display-"+Guid.NewGuid().ToString("N")+".tmp");
  File.WriteAllText(tmp,new JavaScriptSerializer().Serialize(p),new UTF8Encoding(false));
  if(File.Exists(Target))File.Replace(tmp,Target,null);else File.Move(tmp,Target);
  Live=p;Version++;
 }
}
internal sealed class WebCommand {
 public string action{get;set;}public PanelPrefs prefs{get;set;}public string preset{get;set;}
 public int days{get;set;}public bool mask{get;set;}public bool estimate{get;set;}public bool cli{get;set;}public bool children{get;set;}
 public bool refresh{get;set;}public bool eventPage{get;set;} public int page{get;set;} public int rows{get;set;}
 public int height{get;set;} public double scale{get;set;}
 public int baseVersion{get;set;}
}
internal sealed class PageWorker:IDisposable{
 Process process;
 volatile bool closed;
 const string marker="@memory:";
 const int maxSize=5*1024*1024;
 static string saved;
 static long savedAt;
 Task input=Task.FromResult(0);
 public int Id{get{return process.Id;}}
 public PageWorker(Action<string> receive){
  var exe=RuntimePath.Node;
  var psi=new ProcessStartInfo(exe,"--no-warnings \"community-data.mjs\""){
   WorkingDirectory=AppDomain.CurrentDomain.BaseDirectory,UseShellExecute=false,WindowStyle=ProcessWindowStyle.Hidden,CreateNoWindow=true,
   RedirectStandardInput=true,RedirectStandardOutput=true,RedirectStandardError=true,StandardOutputEncoding=new UTF8Encoding(false)
  };
  foreach(var k in new[]{"NODE_OPTIONS","NODE_PATH","NODE_DEBUG","NODE_COMPILE_CACHE","NODE_V8_COVERAGE","CODEX_THREAD_ID"})psi.EnvironmentVariables.Remove(k);
  process=new Process{StartInfo=psi};
  process.OutputDataReceived+=(s,e)=>{
   if(closed)return;
   var data=e.Data;
   if(data!=null&&data.StartsWith(marker,StringComparison.Ordinal)){
    if(data.Length<=maxSize+marker.Length){
     Interlocked.Exchange(ref saved,data);Interlocked.Exchange(ref savedAt,DateTime.UtcNow.Ticks);
    }
    return;
   }
   receive(data);
  };
  process.ErrorDataReceived+=(s,e)=>{};process.Start();process.StandardInput.AutoFlush=true;process.BeginOutputReadLine();process.BeginErrorReadLine();
  var snapshot=Interlocked.CompareExchange(ref saved,null,null);
  if(snapshot!=null&&DateTime.UtcNow.Ticks-Interlocked.Read(ref savedAt)<TimeSpan.TicksPerHour)Query(snapshot);
  else if(snapshot!=null)Interlocked.CompareExchange(ref saved,null,snapshot);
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
   try{if(!process.WaitForExit(2200)&&!process.HasExited)process.Kill();}catch{}finally{process.Dispose();}
  });
 }
}
internal sealed class CommunityPage:IDisposable {
 const string origin="https://powertools.local.invalid/";
 readonly string start;
 readonly bool stats;
 readonly bool beam;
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
 bool disposed,ready;
 public bool Failed,CloseRequested;
 public int Displayed=-1,RecordCount=-1,Denied=0;
 public string Problem="";
 public int ChildPid{get{return worker==null?0:worker.Id;}}
 public CoreWebView2 View{get{return web;}}
 public bool IsReady{get{return ready;}}
 readonly long born=DateTime.UtcNow.Ticks;
 public CommunityPage(IntPtr parent,Spot bounds,string titleKey,bool isolated=false):this(parent,bounds,titleKey,isolated,false){}
 public CommunityPage(IntPtr parent,Spot bounds,string titleKey,bool isolated,bool isStats):this(parent,bounds,titleKey,isolated,isStats,false){}
 public CommunityPage(IntPtr parent,Spot bounds,string titleKey,bool isolated,bool isStats,bool isBeam){
  beam=isBeam;stats=isStats;start=origin+(beam?"beam.html":stats?"stats.html":"index.html");
  owner=parent;area=bounds;key=titleKey??"";test=isolated;
  var tid=dispatch.Handle;
  if(SynchronizationContext.Current==null)SynchronizationContext.SetSynchronizationContext(new WindowsFormsSynchronizationContext());
  surface=new Strip(owner,beam?"Powertools · 输入框流光":stats?"Powertools · 会话统计":"Powertools · 社区面板",true,beam);
  if(test||stats||beam){
   Sys.SetWindowPos(surface.Handle,IntPtr.Zero,test?0:area.x,test?0:area.y,area.w,area.h,0x10|(test?0x40u:0u)|0x200);
  }else{
   using(var b=new Bitmap(area.w,area.h))using(var g=Graphics.FromImage(b)){
    g.Clear(area.light?Color.White:Color.FromArgb(12,12,15));
    Rich.Text(g,"Powertools   ·   正在打开本机统计…",40,30,area.w-80,60,(float)area.scale*14,area.light?Color.DimGray:Color.Gainsboro);
    if(!surface.Display(area,b))throw new InvalidOperationException("panel rectangle");
   }
  }
  if(!stats&&!beam){
   var cfg=test?new PanelPrefs():PanelPrefs.Live;
   firstQuery=QueryText(new WebCommand{preset=cfg.defaultPage,days=cfg.days,mask=cfg.mask,estimate=cfg.estimate,cli=cfg.cli,children=cfg.includeChildren});
   try{Read(firstQuery);}catch{firstQuery=null;}
  }
  Begin();
 }
 void Fault(Exception e,string stage){
  if(disposed)return;
  Problem=stage+" "+(e==null?"not available":e.GetType().Name+" "+e.HResult.ToString("X"));
  if(test&&e!=null)Problem+=" "+e.Message;
  Failed=true;
 }
 async void Begin(){
  try{
   var options=new CoreWebView2EnvironmentOptions();
   options.AdditionalBrowserArguments="--disable-background-networking --disable-component-update --disable-sync --no-first-run --disable-features=msEdgeSidebarV2";
   options.Language="zh-CN";options.AllowSingleSignOnUsingOSPrimaryAccount=false;options.AreBrowserExtensionsEnabled=false;
   var cache=test?Path.Combine(Directory.GetCurrentDirectory(),"qa-webview"):Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),"CodexTokenMeter","PanelRuntime");
   env=await CoreWebView2Environment.CreateAsync(null,cache,options);if(disposed)return;
   var opts=env.CreateCoreWebView2ControllerOptions();opts.ProfileName="Powertools";opts.IsInPrivateModeEnabled=true;
   opts.DefaultBackgroundColor=beam?Color.FromArgb(0,0,0,0):area.light?Color.White:Color.FromArgb(10,10,12);
   CoreWebView2Controller ctrl;
   if(beam)ctrl=await env.CreateCoreWebView2CompositionControllerAsync(surface.Handle,opts);
   else ctrl=await env.CreateCoreWebView2ControllerAsync(surface.Handle,opts);
   if(disposed){ctrl.Close();return;}
   controller=ctrl;web=ctrl.CoreWebView2;
   ctrl.AllowExternalDrop=false;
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
    if(e.Request.Method=="GET"&&(file=="management.js"||(beam?(file=="beam.html"||file=="beam.css"||file=="beam.js"):stats?(file=="stats.html"||file=="stats.js"||file=="stats.css"):(file=="index.html"||file=="local.js")))){
     string ct=file.EndsWith(".html")?"text/html":file.EndsWith(".css")?"text/css":"application/javascript";
     e.Response=env.CreateWebResourceResponse(new MemoryStream(File.ReadAllBytes(Path.Combine(folder,file)),false),200,"OK","Content-Type: "+ct+"; charset=utf-8\r\nCache-Control: no-store\r\nX-Content-Type-Options: nosniff\r\n");
    }else{
     Denied++;e.Response=env.CreateWebResourceResponse(new MemoryStream(new byte[0]),403,"Local only","Content-Type: text/plain\r\n");
    }
   };
   ctrl.IsVisible=true;web.Navigate(start);
  }catch(Exception e){Fault(e,"startup");}
 }
 void Receive(object sender,CoreWebView2WebMessageReceivedEventArgs args){
  if(disposed||args.Source!=start||web.Source!=start)return;
  try{
   string raw=args.TryGetWebMessageAsString();if(raw==null||raw.Length>4096)return;
   var c=serializer.Deserialize<WebCommand>(raw);
   if(c==null)return;
   if(beam){
    if(c.action=="ready")ready=true;
    if(c.action=="themeHint"&&ThemeHint!=null)ThemeHint();
    if(c.action=="canvas"||c.action=="vector")BeamKind=c.action;
    if(c.action=="fault")Fault(null,"beam");
    return;
   }
   if(c.action=="ready"){
    ready=true;Send(new{type=stats?"prefs":"init",prefs=test?new PanelPrefs():PanelPrefs.Live,light=area.light});return;
   }
   if(!ready)return;
   if(c.action=="drawn"){Displayed=c.page;RecordCount=c.rows;return;}
   if(c.action=="close"){CloseRequested=true;return;}
   if(c.action=="fault"){Fault(null,"display");return;}
   if(stats){
    if(c.action=="height"&&c.height>=60&&c.height<=4000&&c.scale>=.5&&c.scale<=5){StatsHeight=c.height;StatsScale=c.scale;QueueStatsLayout();}
    if(c.action=="statsPainted"){SessionPainted=true;RecordCount=c.rows;QueueStatsLayout();}
    return;
   }
   if(c.action=="preferences"){if(c.prefs!=null&&c.prefs.Valid()&&!test)PanelPrefs.Save(c.prefs);return;}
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
  return serializer.Serialize(new{key,preset=c.preset,days=c.days,mask=c.mask,estimate=c.estimate,children=c.children,cli=c.cli,eventPage=c.eventPage,refresh=c.refresh,progress=true,keepMemory=true,incremental=true,baseVersion=c.baseVersion});
 }
 void Read(string message){
  if(worker==null){
   PageWorker current=null;
   current=new PageWorker(line=>{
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
   });
   worker=current;
  }
  worker.Query(message);
 }
 void Send(object obj){if(!disposed&&web!=null)web.PostWebMessageAsJson(serializer.Serialize(obj));}
 public void ShowBeam(Spot s,PanelPrefs prefs,bool running){
  if(!beam||!ready||disposed)return;
  if(!controller.IsVisible)controller.IsVisible=true;
  Send(new{type="beam",width=s.w,height=s.h,scale=s.scale,radius=s.corner,dark=!s.light,
   palette=prefs.activityColor,colors=BeamPalette.Stops(s,prefs),speed=prefs.beamSpeed/100.0,thickness=prefs.beamThickness/100.0,mono=prefs.mono,running});
 }
 public void SuspendBeam(){
  if(!beam||disposed)return;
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
  Send(new{type="prefs",prefs=test?new PanelPrefs():PanelPrefs.Live,light});
 }
 public bool Layout(Spot s){
  if(disposed||Failed)return false;
  if(!ready&&DateTime.UtcNow.Ticks-born>TimeSpan.FromSeconds(18).Ticks){Fault(null,"timed-out");return false;}
  if(surface!=null&&!Sys.IsWindow(surface.Handle))return false;
  if(!beam&&area.light!=s.light&&ready)Send(new{type="theme",light=s.light});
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
 public void Dispose(){
  if(disposed)return;disposed=true;
  if(worker!=null)worker.Dispose();
  if(composited!=null){composited.Dispose();composited=null;}
  try{if(controller!=null)controller.Close();}catch{}
  web=null;controller=null;env=null;
  if(surface!=null)surface.Dispose();dispatch.Dispose();
 }
}

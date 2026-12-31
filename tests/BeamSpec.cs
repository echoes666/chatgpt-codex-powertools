using System;
using System.Drawing;
using System.IO;
using System.Reflection;
using System.Runtime.InteropServices;
using System.Diagnostics;
using System.Threading.Tasks;
using System.Windows.Forms;
using Microsoft.Web.WebView2.Core;

internal static class BeamSpec {
 static readonly BindingFlags all=BindingFlags.Public|BindingFlags.NonPublic|BindingFlags.Instance|BindingFlags.Static;
 static Assembly code;
 static Type TypeOf(string name){return code.GetType(name,true);}
 static object New(string name,params object[] args){return Activator.CreateInstance(TypeOf(name),all&~BindingFlags.Static,null,args,null);}
 static object Get(object o,string n){
  var f=o.GetType().GetField(n,all);
  return f==null?o.GetType().GetProperty(n,all).GetValue(o,null):f.GetValue(o);
 }
 static void Set(object o,string n,object v){
  var f=o.GetType().GetField(n,all);
  if(f!=null)f.SetValue(o,v);else o.GetType().GetProperty(n,all).SetValue(o,v,null);
 }
 static object Call(object o,string n,params object[] args){return o.GetType().GetMethod(n,all).Invoke(o,args);}
 [DllImport("user32.dll")]static extern IntPtr GetParent(IntPtr hwnd);
 [DllImport("user32.dll")]static extern int GetWindowLong(IntPtr hwnd,int index);
 [DllImport("user32.dll")]static extern int GetWindowRgn(IntPtr hwnd,IntPtr rgn);
 [DllImport("gdi32.dll")]static extern bool PtInRegion(IntPtr rgn,int x,int y);
 [DllImport("gdi32.dll")]static extern IntPtr CreateRectRgn(int l,int t,int r,int b);
 [DllImport("gdi32.dll")]static extern bool DeleteObject(IntPtr rgn);
 [DllImport("user32.dll")]static extern IntPtr GetForegroundWindow();
 static void Log(string s){File.AppendAllText("beam-test.txt",s+Environment.NewLine);}
 static void Require(bool ok,string message){if(!ok)throw new Exception(message);}
 static IDisposable owner;
 static object page;
 static int rc=11;
 static CoreWebView2 web{get{return (CoreWebView2)Get(page,"View");}}
 static CoreWebView2Controller ctrl{get{return (CoreWebView2Controller)Get(page,"controller");}}
 static async Task<string> Js(string expr){
  return await web.ExecuteScriptAsync("(()=>{const c=document.querySelector('canvas,svg');return ("+expr+");})()");
 }
 static object Box(double scale,int width=730,int height=100){
  var s=New("Spot");
  Set(s,"frameX",(int)(40*scale));Set(s,"frameY",(int)(55*scale));
  Set(s,"frameW",(int)Math.Round(width*scale));Set(s,"frameH",(int)Math.Round(height*scale));
  Set(s,"cw",(int)(900*scale));Set(s,"ch",(int)(500*scale));Set(s,"scale",scale);Set(s,"light",false);Set(s,"corner",21.5d);
  Set(s,"x",(int)(240*scale));Set(s,"y",(int)((55+height-34)*scale));
  Set(s,"w",(int)(205*scale));Set(s,"h",(int)(24*scale));Set(s,"titleKey","synthetic");
  return s;
 }
 static bool Tick(object s,bool running=true,bool allowed=true){
  return (bool)Call(owner,"Tick",s,running,allowed,IntPtr.Zero);
 }
 static async Task Capture(string name){
  using(var f=File.Create(name+".png"))await web.CapturePreviewAsync(CoreWebView2CapturePreviewImageFormat.Png,f);
 }
 static void CheckFrames(){
  var visible=new bool[4];double first=-1;bool moved=false;
  foreach(string id in new[]{"a","b","c","d"}){
   using(var frame=new Bitmap("beam-"+id+".png")){
    Require(frame.GetPixel(frame.Width/2,frame.Height/2).A<4,"opaque composer");
    int count=0;double center=0;
    for(int x=42;x<frame.Width-42;x+=4){
     if(frame.GetPixel(x,9).A>45){visible[0]=true;center+=x;count++;}
     if(frame.GetPixel(x,frame.Height-10).A>45){visible[1]=true;center+=frame.Width+x;count++;}
    }
    for(int y=42;y<frame.Height-42;y+=4){
     visible[2]|=frame.GetPixel(9,y).A>45;
     visible[3]|=frame.GetPixel(frame.Width-10,y).A>45;
    }
    Require(count>0,"empty perimeter");
    if(first<0)first=center/count;
    moved|=Math.Abs(first-center/count)>25;
   }
  }
  Require(moved,"no motion");
  Log("Transparent center, moving pixels, illuminated edges="+Array.FindAll(visible,x=>x).Length);
 }
 static void CheckRegion(IntPtr h,int w,int height,double scale){
  var r=CreateRectRgn(0,0,0,0);
  try{
   Require(GetWindowRgn(h,r)>1,"missing edge region");
   Require(!PtInRegion(r,w/2,height/2),"input covered");
   Require(PtInRegion(r,w/2,(int)(6*scale))&&PtInRegion(r,w-(int)(6*scale),height/2),"missing top or side edge");
  }finally{DeleteObject(r);}
 }
 static async Task Run(){
  var began=GetForegroundWindow();
  using(var form=new Form{ShowInTaskbar=false,ClientSize=new Size(2200,1400),Location=new Point(-7400,-4600),StartPosition=FormStartPosition.Manual}){
   try{
    var prefs=New("PanelPrefs");
    TypeOf("PanelPrefs").GetField("Live",all).SetValue(null,prefs);
    owner=(IDisposable)New("BeamHost",form.Handle,true);
    var box=Box(1.5);
    var timer=Stopwatch.StartNew();
    Require(!Tick(box,false)&&(Get(owner,"Page")==null),"idle renderer should not exist");
    Require(!Tick(box,true,false)&&Get(owner,"Page")==null,"native menu not respected");
    Require(!Tick(box),"failed initial attach");
    page=Get(owner,"Page");
    Require(page!=null,"no surface");
    for(int j=0;j<550;j++){
     if((bool)Get(page,"Failed"))throw new Exception("setup "+Get(page,"Problem"));
     if((bool)Get(page,"IsReady"))break;
     await Task.Delay(25);
    }
    Require((bool)Get(page,"IsReady"),"no web readiness");
    Require(!Tick(box)&&(bool)Get(owner,"Visible"),"not shown");
    Log("startup ms "+timer.ElapsedMilliseconds);
    var h=((NativeWindow)Get(page,"surface")).Handle;
    Require(GetParent(h)==form.Handle&&ctrl.ParentWindow==h,"unexpected parent");
    Require(ctrl is CoreWebView2CompositionController,"must be windowless WebView");
    Require(ctrl.DefaultBackgroundColor.A==0,"non-transparent browser");
    Require((GetWindowLong(h,-16)&0x48000000)==0x48000000,"child must be disabled");
    Require((GetWindowLong(h,-20)&0x08000020)==0x08000020,"must ignore pointer and activation");
    Require((int)Get(page,"ChildPid")==0,"animation started a telemetry worker");
    CheckRegion(h,ctrl.Bounds.Width,ctrl.Bounds.Height,1.5);
    await Task.Delay(690);
    if((bool)Get(page,"Failed"))throw new Exception("paint "+Get(page,"Problem"));
    Log("engine "+Get(page,"BeamKind")+" "+await Js("({ready:document.readyState,visible:!document.hidden,scale:devicePixelRatio,name:c?.localName,width:c?.width?.baseVal?.value||c?.width,height:c?.height?.baseVal?.value||c?.height,palette:c?.dataset.palette})"));
    Require(await Js("c?.dataset.active==='true'&&!!c.getBoundingClientRect().width")=="true","no working beam");
    await Js("(()=>{window.checkTimes=[];if(c.localName==='canvas'){const gl=c.getContext('webgl'),draw=gl.drawArrays.bind(gl);gl.drawArrays=(...args)=>{if(checkTimes.length<1200)checkTimes.push(performance.now());return draw(...args)}}return true})()");
    await Capture("beam-a");await Task.Delay(720);await Capture("beam-b");await Task.Delay(710);await Capture("beam-c");await Task.Delay(670);await Capture("beam-d");
    if(await Js("c.localName==='canvas'")=="true"){
     Log("WebGL draws "+await Js("({frames:checkTimes.length,spanMs:Math.round(checkTimes.at(-1)-checkTimes[0]),drawsPerSecond:Math.round((checkTimes.length-1)*1000/(checkTimes.at(-1)-checkTimes[0]))})"));
     Require(await Js("checkTimes.length>=3")=="true","stalled renderer");
     CheckFrames();
    }
    foreach(var z in new[]{1d,1.25d,1.5d,1.75d,2d,2.5d}){
     var next=Box(z,620,155);
     ctrl.ShouldDetectMonitorScaleChanges=false;ctrl.RasterizationScale=z;
     Require(!Tick(next),"DPI fallback");
     await Task.Delay(230);
     if((bool)Get(page,"Failed"))throw new Exception("DPI engine");
     CheckRegion(h,ctrl.Bounds.Width,ctrl.Bounds.Height,z);
     Require(await Js("Math.abs(c.getBoundingClientRect().width*devicePixelRatio-"+ctrl.Bounds.Width+")<3 && Math.abs(c.getBoundingClientRect().height*devicePixelRatio-"+ctrl.Bounds.Height+")<3")=="true","reflow "+z);
     Log("scale "+z+" correct "+ctrl.Bounds.Width+"x"+ctrl.Bounds.Height);
    }
    ctrl.ShouldDetectMonitorScaleChanges=true;
    Set(prefs,"beamSpeed",150);Set(prefs,"beamThickness",150);Set(prefs,"activityColor","aurora");
    TypeOf("PanelPrefs").GetField("Version",all).SetValue(null,1);
    Set(box,"light",true);Require(!Tick(box),"preferences");
    await Task.Delay(360);
    Require(await Js("c.dataset.speed==='150'&&c.dataset.thickness==='150'&&c.dataset.palette==='aurora'")=="true","changed palette");
    await Capture("beam-light");
    Require(!Tick(box,false),"end");await Task.Delay(810);Tick(box,false);
    Require(!(bool)Get(owner,"Visible")&&!ctrl.IsVisible,"idle after fade");
    Require(!Tick(box),"reopen");await Task.Delay(350);
    Require((bool)Get(owner,"Visible")&&ctrl.IsVisible,"no resume");
    if(await Js("c.localName==='canvas'")=="true"){
     await Js("c.getContext('webgl').getExtension('WEBGL_lose_context')?.loseContext()");
     await Task.Delay(320);
     Require(await Js("c.localName==='svg'&&!!c.querySelector('path')")=="true","SVG fallback");
     await Capture("beam-svg");
    }
    Tick(box,true,false);
    Require(!(bool)Get(owner,"Visible")&&!ctrl.IsVisible,"native popup priority");
    Set(prefs,"motion",false);Tick(box);
    Require(!(bool)Get(owner,"Visible"),"reduced motion");
    Require(!form.Visible,"revealed hidden form");
    Log("PASS embedded, hollow, no input interception, fade, preferences and fallback. Foreground unchanged="+(began==GetForegroundWindow()));
    rc=0;
   }catch(Exception e){Log("FAIL "+e.GetBaseException().Message);}
   finally{if(owner!=null)owner.Dispose();Application.ExitThread();}
  }
 }
 [STAThread]static int Main(){
  code=Assembly.LoadFrom(Path.Combine(Directory.GetCurrentDirectory(),"CodexMeterBar.exe"));
  bool started=false;Application.Idle+=async(s,e)=>{if(started)return;started=true;await Run();};
  var stop=new Timer{Interval=41000};stop.Tick+=(s,e)=>{Log("timeout");Application.ExitThread();};stop.Start();Application.Run();stop.Dispose();return rc;
 }
}

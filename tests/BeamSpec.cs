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
 static void SampleChecks(){
  var palette=TypeOf("BeamPalette");
  var inside=palette.GetMethod("Inside",all);
  foreach(double scale in new[]{1d,1.25,1.5,1.75,2d,2.5,3d,4d}){
   var s=Box(scale);
   int right=(int)Get(s,"frameX")+(int)Get(s,"frameW"),bottom=(int)Get(s,"frameY")+(int)Get(s,"frameH");
   Set(s,"swatchX",right-(int)Math.Round(30.4*scale));Set(s,"swatchY",bottom-(int)Math.Round(27*scale));
   Require((bool)inside.Invoke(null,new[]{s}),"missed native action button");
   Set(s,"swatchX",right-(int)Math.Round(10*scale));
   Require(!(bool)inside.Invoke(null,new[]{s}),"recursive glow sampling");
  }
  var swatch=palette.GetMethod("Swatch",all);
  Color c=Color.FromArgb(30,160,121),bg=Color.FromArgb(54,54,54);
  Require(((Color)swatch.Invoke(null,new object[]{c,c,c,bg})).ToArgb()==c.ToArgb(),"flat accent");
  foreach(var invalid in new[]{Color.Empty,bg,Color.White})
   Require(((Color)swatch.Invoke(null,new object[]{c,invalid,c,bg})).IsEmpty,"rejected mixed pixels");
  Require(((Color)swatch.Invoke(null,new object[]{bg,bg,bg,bg})).IsEmpty,"empty button area");
  Log("Native accent, occlusion, icon edges and eight sampling scales passed.");
 }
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
 static async Task WaitForFade(){
  // Shader compilation can finish after the controller is ready. Check the
  // actual fade uniform instead of treating a partly faded frame as empty.
  for(int i=0;i<160;i++){
   if(await Js("(()=>{if(c?.localName==='svg')return true;const g=c?.getContext('webgl'),p=g?.getParameter(g.CURRENT_PROGRAM);return !!p&&g.getUniform(p,g.getUniformLocation(p,'u_fade'))>=.999})()")=="true"){
    await Task.Delay(65);return;
   }
   await Task.Delay(25);
  }
  throw new Exception("the beam never reached full visibility");
 }
 static async Task ThemeChecks(object prefs,object box){
  bool gpu=await Js("c.localName==='canvas'")=="true";
  await Js("(()=>{window.originalBeam=c;window.sampleColor=()=>{if(c.localName==='svg')return c.querySelectorAll('stop')[1].getAttribute('stop-color').match(/[0-9]+/g).map(Number);const gl=c.getContext('webgl'),p=gl.getParameter(gl.CURRENT_PROGRAM);return Array.from(gl.getUniform(p,gl.getUniformLocation(p,'u_colors[2]'))).slice(0,3).map(x=>Math.round(255*x))};return true})()");
  Require(await Js("c.dataset.palette==='chatgpt'&&Math.min(...sampleColor())>=185&&Math.max(...sampleColor())-Math.min(...sampleColor())<12")=="true","dark silver");
  Set(box,"light",true);Set(box,"fill",Color.White);Set(box,"accent",Color.FromArgb(13,13,13));
  Require(!Tick(box),"light theme");await Task.Delay(210);
  Require(await Js("c===originalBeam&&Math.max(...sampleColor())<106")=="true","light graphite without rebuilding");
  await Capture("beam-paper");
  Set(box,"light",false);Set(box,"fill",Color.FromArgb(54,54,54));Set(box,"accent",Color.FromArgb(16,163,127));
  Tick(box);await Task.Delay(220);
  Require(await Js("c===originalBeam&&sampleColor()[1]>sampleColor()[0]+35&&sampleColor()[1]>sampleColor()[2]")=="true","custom green");
  await Capture("beam-green");
  Set(box,"accent",Color.FromArgb(103,76,207));Tick(box);await Task.Delay(180);
  Require(await Js("c===originalBeam&&sampleColor()[2]>sampleColor()[1]+30")=="true","accent-only change");
  Set(prefs,"mono",true);TypeOf("PanelPrefs").GetField("Version",all).SetValue(null,12);
  Tick(box);await Task.Delay(180);
  Require(await Js("c===originalBeam&&Math.max(...sampleColor())-Math.min(...sampleColor())<2")=="true","monochrome");
  Set(prefs,"mono",false);Set(prefs,"activityColor","chatgpt");TypeOf("PanelPrefs").GetField("Version",all).SetValue(null,13);
  Set(box,"accent",Color.White);Tick(box);await Task.Delay(150);
  Log("Automatic silver, graphite, color-only update and monochrome passed on "+(gpu?"WebGL":"SVG")+".");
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
    SampleChecks();
    Require((string)Get(prefs,"activityColor")=="chatgpt","expected adaptive default");
    foreach(var name in new[]{"gemini","blue","rainbow","purple","aurora","chatgpt"}){
     Set(prefs,"activityColor",name);Require((bool)Call(prefs,"Valid"),"unrecognized saved color "+name);
    }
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
    await WaitForFade();
    if((bool)Get(page,"Failed"))throw new Exception("paint "+Get(page,"Problem"));
    Log("engine "+Get(page,"BeamKind")+" "+await Js("({ready:document.readyState,visible:!document.hidden,scale:devicePixelRatio,name:c?.localName,width:c?.width?.baseVal?.value||c?.width,height:c?.height?.baseVal?.value||c?.height,palette:c?.dataset.palette})"));
    Require(await Js("c?.dataset.active==='true'&&!!c.getBoundingClientRect().width")=="true","no working beam");
    await Js("(()=>{window.checkTimes=[];window.vsyncs=0;window.tracking=true;if(c.localName==='canvas'){const gl=c.getContext('webgl'),draw=gl.drawArrays.bind(gl);gl.drawArrays=(...args)=>{if(tracking)checkTimes.push(performance.now());return draw(...args)};const sample=()=>{if(tracking){vsyncs++;requestAnimationFrame(sample)}};requestAnimationFrame(sample)}return true})()");
    await Capture("beam-a");await Task.Delay(720);await Capture("beam-b");await Task.Delay(710);await Capture("beam-c");await Task.Delay(670);await Capture("beam-d");
    if(await Js("c.localName==='canvas'")=="true"){
     await Js("window.tracking=false");
     Log("WebGL draws "+await Js("({frames:checkTimes.length,animationFrames:vsyncs,spanMs:Math.round(checkTimes.at(-1)-checkTimes[0]),drawsPerSecond:Math.round((checkTimes.length-1)*1000/(checkTimes.at(-1)-checkTimes[0]))})"));
     Require(await Js("checkTimes.length>=3")=="true","stalled renderer");
     Require(await Js("vsyncs>=3&&Math.abs(checkTimes.length-vsyncs)<=2")=="true","skipped browser animation frames");
     CheckFrames();
    }
    await ThemeChecks(prefs,box);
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
     Set(box,"light",false);Set(box,"fill",Color.FromArgb(54,54,54));Set(box,"accent",Color.White);
     Set(prefs,"activityColor","chatgpt");TypeOf("PanelPrefs").GetField("Version",all).SetValue(null,2);
     Tick(box);await Task.Delay(230);
     Require(await Js("c.dataset.palette==='chatgpt' && Math.min(...c.querySelectorAll('stop')[1].getAttribute('stop-color').match(/[0-9]+/g).map(Number))>=185")=="true","SVG theme binding");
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

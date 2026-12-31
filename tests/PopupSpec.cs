using System;
using System.Reflection;
using System.Windows.Forms;
using System.IO;
using System.Drawing;
using System.Linq;
using System.Diagnostics;
using System.Threading.Tasks;
using System.Web.Script.Serialization;
using Microsoft.Web.WebView2.Core;
internal static class PopupTest {
 static Assembly a;
 static string dir=Directory.GetCurrentDirectory();
 static BindingFlags flags=BindingFlags.Public|BindingFlags.NonPublic|BindingFlags.Instance|BindingFlags.Static;
 static object Get(object o,string n){var f=o.GetType().GetField(n,flags);if(f!=null)return f.GetValue(o);return o.GetType().GetProperty(n,flags).GetValue(o,null);}
 static void Set(object o,string n,object v){var f=o.GetType().GetField(n,flags);if(f!=null)f.SetValue(o,v);else o.GetType().GetProperty(n,flags).SetValue(o,v,null);}
 static Type T(string n){return a.GetType(n,true);}
 static object Call(string t,string n,params object[] args){return T(t).GetMethod(n,flags).Invoke(null,args);}
 static object New(string t,params object[] args){return Activator.CreateInstance(T(t),flags&~BindingFlags.Static,null,args,null);}
 static IDisposable panel;
 static bool ReadyToDraw {get{return (bool)Get(panel,"IsReady");}}
 static int Height {get{return (int)Get(panel,"StatsHeight");}}
 static double Scale {get{return (double)Get(panel,"StatsScale");}}
 static bool Painted {get{return (bool)Get(panel,"SessionPainted");}}
 static object Invoke(string n,params object[] args){return panel.GetType().GetMethod(n,flags).Invoke(panel,args);}
 static bool Layout(object area){return (bool)Invoke("Layout",area);}
 static object Area(int cw,int ch,int x,int y,int w,int h,double scale){
  var g=New("Spot");Set(g,"cw",cw);Set(g,"ch",ch);Set(g,"x",x);Set(g,"y",y);Set(g,"w",w);Set(g,"h",h);Set(g,"scale",scale);Set(g,"light",false);return g;
 }
 static CoreWebView2 View {get{return (CoreWebView2)Get(panel,"View");}}
 static int rc=4;
 static void Log(string s){File.AppendAllText(Path.Combine(dir,"check.txt"),s+Environment.NewLine);}
 static async Task<string> Js(string e){
  return await View.ExecuteScriptAsync("(()=>{const root=document.getElementById('stats').shadowRoot;const el=s=>root.querySelector('[data-testid=\"'+s+'\"]');return ("+e+");})()");
 }
 static async Task<string> Browser(string e){
  return await View.ExecuteScriptAsync("(()=>{const host=document.getElementById('pt-page'),root=host.shadowRoot,el=s=>root.querySelector('[data-testid=\"agy-'+s+'\"]');return ("+e+");})()");
 }
 static async Task Expect(string expression,string name){
  for(int i=0;i<160;i++){
   if((bool)Get(panel,"Failed"))throw new Exception("dashboard "+name);
   if(await Browser(expression)=="true")return;
   await Task.Delay(35);
  }
  throw new Exception("timed out "+name);
 }
 static async Task SelectPeriod(string id){
  await Browser("el('range').click()");
  await Expect("!!el('range-"+id+"')","menu");
  await Browser("el('range-"+id+"').click()");
 }
 static async Task Preference(string label,string choice,string property,string expected){
  var selector="root.querySelector('[aria-label=\""+label+"\"]')";
  await Expect("!root.querySelector(':popover-open')",label+" previous menu dismissed");
  await Expect("!!"+selector,label);
  await Browser(selector+".click()");
  string item="Array.from(root.querySelectorAll(':popover-open button[role=option]')).find(n=>n.textContent.trim()==='"+choice+"')";
  await Expect("!!"+item,label+" option");
  await Browser(item+".click()");
  await Expect("String(JSON.parse(localStorage.ptPreferences)."+property+")==='"+expected+"'",label+" persisted locally");
  await Expect("!root.querySelector(':popover-open')",label+" menu dismissed");
 }
 static async Task Dashboard(Form form){
  string demo=Environment.GetEnvironmentVariable("CODEX_HOME");
  if(String.IsNullOrEmpty(demo)||Path.GetDirectoryName(demo)!=dir||!Path.GetFileName(demo).StartsWith("demo-"))throw new Exception("isolated test directory required");
  string log=Directory.GetFiles(Path.Combine(demo,"sessions"),"*.jsonl").Single();
  panel=(IDisposable)New("CommunityPage",form.Handle,Area(1464,1080,0,0,1464,1080,1.5),"",true);
  await Ready(()=>ReadyToDraw&&(int)Get(panel,"RecordCount")>0,"dashboard");
  await SelectPeriod("weeklyQuota");
  await Expect("el('range').textContent.includes('本次周期')&&document.getElementById('status').textContent.includes('尚无有效')&&host.hasAttribute('data-await-cycle')","no weekly data");
  File.AppendAllText(log,File.ReadAllText(Path.Combine(demo,"boundary.txt")));
  await Browser("el('refresh-dashboard').click()");
  await Expect("el('range-summary')?.textContent.includes('重置')&&!host.hasAttribute('data-await-cycle')&&!!el('overview-cache-hit')","cycle label");
  await Ready(()=>(int)Get(panel,"RecordCount")==2,"two requests within cycle");
  if(await Browser("el('overview-cache-hit').textContent.includes('75.0%')&&!/(剩余额度|上下文占比|剩余百分比)/.test(root.querySelector('.pt-page').innerText)")!="true")throw new Exception("cycle output");
  await Browser("el('range').click()");
  await Expect("!!el('range-weeklyQuota')","visible option");await Task.Delay(290);
  using(var fs=File.Create("cycle.png"))await View.CapturePreviewAsync(CoreWebView2CapturePreviewImageFormat.Png,fs);
  await Browser("el('range-weeklyQuota').click()");
  File.AppendAllText(log,File.ReadAllText(Path.Combine(demo,"more.txt")));
  await Browser("el('refresh-dashboard').click()");
  await Ready(()=>(int)Get(panel,"RecordCount")==3,"incremental data");
  await SelectPeriod("7d");await Ready(()=>(int)Get(panel,"RecordCount")==4,"distinct seven days");
  await SelectPeriod("weeklyQuota");await Ready(()=>(int)Get(panel,"RecordCount")==3,"cycle after return");
  await Browser("el('tab-5').click()");await Expect("!!el('settings-cat-general')","settings");
  await Browser("el('settings-cat-beams').click()");
  await Preference("流光配色","极光","activityColor","aurora");
  await Preference("流光速度","150%","beamSpeed","150");
  await Preference("流光粗细","75%","beamThickness","75");
  await Expect("JSON.parse(localStorage.ptPreferences).beamSpeed===150 && JSON.parse(localStorage.ptPreferences).beamThickness===75 && JSON.parse(localStorage.ptPreferences).activityColor==='aurora'","independent beam preferences");
  await Preference("流光配色","跟随 ChatGPT","activityColor","chatgpt");
  await Expect("JSON.parse(localStorage.ptPreferences).beamSpeed===150 && JSON.parse(localStorage.ptPreferences).beamThickness===75","theme preserves speed and thickness");
  Log("Beam controls passed in the isolated settings view.");
  await Browser("el('tab-0').click()");await Expect("el('range-summary')?.textContent.includes('重置')&&el('range').getBoundingClientRect().width>0","restored overview");
  Log("Menu, renewal, new data, seven days, cache and tab restore passed.");
 }
 static async Task Motion(Form form){
  int frames=0;
  var area=Area(1400,1080,0,0,351,36,1.5);
  using(var line=(IDisposable)New("ActivityLine",area,new Action<Bitmap,int,int>((tile,x,y)=>{
   if(y<31||tile.Height>5||tile.Width<351)throw new Exception("band too large");
   using(var g=Graphics.FromHwnd(form.Handle))g.DrawImageUnscaled(tile,x,y);
   frames++;
  }))){
   var watch=Stopwatch.StartNew();line.GetType().GetMethod("Start").Invoke(line,null);await Task.Delay(1250);
   line.GetType().GetMethod("Stop").Invoke(line,null);watch.Stop();
   int atStop=frames;await Task.Delay(90);
   if(atStop!=frames||frames<15)throw new Exception("activity start/stop");
   Log("Activity updates/sec "+Math.Round(1000d*frames/watch.Elapsed.TotalMilliseconds,1)+" (hidden surface).");
  }
 }
 static async Task Ready(Func<bool> test,string message,int limit=240){
  for(int i=0;i<limit;i++){if((bool)Get(panel,"Failed"))throw new Exception("WebView failed "+message);if(test())return;await Task.Delay(25);}
  throw new Exception("timeout "+message);
 }
 static async Task Shot(string id){
  await Task.Delay(120);
  var s=Call("PanelHost","Place",Area(1800,1900,300,1770,336,36,1.5),Height,Scale);
  if(!Layout(s))throw new Exception("layout failure");
  await Task.Delay(180);
  using(var fs=File.Create(Path.Combine(dir,id+".png")))await View.CapturePreviewAsync(CoreWebView2CapturePreviewImageFormat.Png,fs);
  Log(id+" "+Get(s,"w")+"x"+Get(s,"h")+" "+await Js("JSON.stringify({rows:root.querySelectorAll('.text-compact').length,curve:!!el('agy-spark-svg'),svg:root.querySelectorAll('svg').length,width:el('agy-stats-popup').scrollWidth,visible:el('agy-stats-popup').clientWidth})"));
 }
 static async Task Hover(){
  await Js("(()=>{const s=el('agy-spark-svg'),b=s.getBoundingClientRect();s.dispatchEvent(new MouseEvent('mousemove',{bubbles:true,clientX:b.left+b.width*.24,clientY:b.top+3}));return true})()");
  await Task.Delay(110);
  if(await Js("!!el('agy-spark-crosshair') && !!el('agy-spark-cache-readout') && !!el('agy-spark-readout') && !!el('agy-spark-req')")!="true")throw new Exception("missing hover values");
  await Shot("hover");
  await Js("el('agy-spark-svg').dispatchEvent(new MouseEvent('mouseout',{bubbles:true}))");await Task.Delay(110);
  if(await Js("!el('agy-spark-crosshair')")!="true")throw new Exception("hover stayed active");
 }
 static async Task Scales(){
  var ctrl=(CoreWebView2Controller)Get(panel,"controller");
  bool auto=ctrl.ShouldDetectMonitorScaleChanges;
  ctrl.ShouldDetectMonitorScaleChanges=false;
  foreach(var z in new[]{1d,1.25,1.5,1.75,2d,2.5,1.5}){
   ctrl.RasterizationScale=z;
   var spot=Area((int)(950*z),(int)(740*z),(int)(510*z),(int)(630*z),(int)(234*z),(int)(24*z),z);
   var next=Call("PanelHost","Place",spot,Height,z);
   if(next==null||(int)Get(next,"y")+(int)Get(next,"h")>(int)Get(spot,"y")||!Layout(next))throw new Exception("scale height");
   ctrl.NotifyParentWindowPositionChanged();await Task.Delay(125);
   if(await Js("!!el('agy-spark-cache-line') && root.querySelectorAll('canvas,img').length===0 && el('agy-stats-popup').scrollWidth<=el('agy-stats-popup').clientWidth+1 && Math.abs(innerWidth-288)<2")!="true")throw new Exception("vector or clipping "+z);
   if(Math.Abs(Scale-z)>.01)throw new Exception("dpi change "+z);
   if(await Js("(()=>{const h=document.getElementById('stats');h.scrollTop=h.scrollHeight;return h.scrollTop>0&&el('agy-stats-popup').getBoundingClientRect().bottom<=innerHeight+2})()")!="true")throw new Exception("vertical scrolling "+z);
   await Js("document.getElementById('stats').scrollTop=0");
   Log("dpi="+z+" width="+Get(next,"w")+" height="+Get(next,"h")+" SVG, scroll, bounds pass");
  }
  ctrl.ShouldDetectMonitorScaleChanges=auto;
 }
 static async Task Test(){
  using(var form=new Form{ShowInTaskbar=false,ClientSize=new Size(1500,1600),StartPosition=FormStartPosition.Manual,Location=new Point(-7300,-4900)}){
   try{
    var data=new JavaScriptSerializer().DeserializeObject(File.ReadAllText(Path.Combine(dir,"fixture.json")));
    var st=Stopwatch.StartNew();
    panel=(IDisposable)New("CommunityPage",form.Handle,Area(1500,1600,0,0,432,650,1.5),"",true,true);
    await Ready(()=>ReadyToDraw,"ready");
    Log("renderer ready "+st.ElapsedMilliseconds);
    Invoke("PrepareStats",false);Invoke("Sample",data,1);
    await Ready(()=>Height>0&&Painted,"draw");
    Log("painted "+st.ElapsedMilliseconds+" scale="+Scale);
    if(await Js("!!el('agy-session-stats') && !!el('agy-spark-svg') && !!el('agy-spark-cache-line') && !!el('pt-more-stats')")!="true")throw new Exception("missing original nodes");
    await Shot("collapsed");
    await Hover();
    int before=Height;
    await Js("el('pt-more-stats').click()");
    await Ready(()=>Height>before+30,"expand");
    await Shot("expanded");
    if(await Js("!!el('agy-stats-models-toggle')")=="true"){
     await Js("el('agy-stats-models-toggle').click()");await Shot("breakdown");
     if(await Js("!!el('agy-stats-models-list')")!="true")throw new Exception("models");
     Invoke("Sample",data,1);await Task.Delay(100);
     if(await Js("!!el('agy-stats-models-list')")!="true")throw new Exception("update lost expansion");
     await Scales();
    }
    await Js("el('pt-more-stats').click()");await Ready(()=>Height<=before+2,"collapse");
    Invoke("DismissStats");await Task.Delay(120);st.Restart();Invoke("PrepareStats",true);Invoke("Sample",data,2);
    await Ready(()=>Height>0&&Painted,"reopen");
    Log("reopen "+st.ElapsedMilliseconds);await Shot("light");
    if(await Js("document.documentElement.style.colorScheme==='light'&&!el('agy-stats-models-list')")!="true")throw new Exception("reset or theme");
    await Js("document.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape'}))");await Ready(()=>(bool)Get(panel,"CloseRequested"),"escape");
    Log("pass private child="+(!form.Visible)+" network-blocks="+Get(panel,"Denied"));
    panel.Dispose();panel=null;
    await Motion(form);await Dashboard(form);rc=0;
   }catch(Exception e){Log("failure "+e.GetBaseException().GetType().Name+" "+e.GetBaseException().Message);}
   finally{if(panel!=null)panel.Dispose();Application.ExitThread();}
  }
 }
 [STAThread]public static int Main(){
  a=Assembly.LoadFrom(Path.Combine(AppDomain.CurrentDomain.BaseDirectory,"CodexMeterBar.exe"));
  bool started=false;Application.Idle+=async(s,e)=>{if(started)return;started=true;await Test();};
  var timer=new Timer{Interval=35000};timer.Tick+=(s,e)=>{Log("timeout");Application.ExitThread();};timer.Start();Application.Run();timer.Dispose();return rc;
 }
}

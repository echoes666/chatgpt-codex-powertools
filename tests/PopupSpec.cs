using System;
using System.Reflection;
using System.Windows.Forms;
using System.IO;
using System.Drawing;
using System.Linq;
using System.Diagnostics;
using System.Threading.Tasks;
using System.Web.Script.Serialization;
using System.Runtime.InteropServices;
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
 static object Header(Rectangle[] controls,double z=1.25,int split=393){
  return Call("SideGeo","PositionHeader",1472,1021,split,45,controls,74d,z,false,Color.Black,"synthetic");
 }
 static Rectangle HeaderBounds(object geo,Rectangle[] controls,double z){
  if(geo==null)throw new Exception("missing available header slot at "+z);
  var b=Get(geo,"button");
  var bounds=new Rectangle((int)Get(b,"x"),(int)Get(b,"y"),(int)Get(b,"w"),(int)Get(b,"h"));
  if(bounds.Left<0||bounds.Right>=(int)Get(Get(geo,"body"),"x")||bounds.Height!=(int)Math.Round(27*z)||
     Math.Abs(bounds.Top+bounds.Height/2d-74)>.51||(double)Get(b,"scale")!=z)
   throw new Exception("header outside the verified sidebar at "+z);
  foreach(var control in controls){
   if(control.Top>=bounds.Bottom||control.Bottom<=bounds.Top)continue;
   if(bounds.Left-control.Right<4*z&&control.Left-bounds.Right<4*z)
    throw new Exception("header intersects a measured control or its safety margin at "+z);
  }
  return bounds;
 }
 static bool CanShowHeader(object geo,int width,int height,uint dpi,long now){
  return (bool)GeoInvoke(geo,"CanShowEntry",width,height,dpi,now);
 }
 static void EntryRecoveryChecks(){
  var state=New("EntryRecovery");
  Func<bool,int,int,uint,bool> observe=(visible,w,h,dpi)=>(bool)GeoInvoke(state,"Observe",visible,w,h,dpi);
  Func<int,bool> current=version=>(bool)GeoInvoke(state,"Current",version);
  Func<long,bool,int> delay=(now,busy)=>(int)GeoInvoke(state,"Delay",now,busy);
  Action<int,bool,long> sample=(version,valid,at)=>GeoInvoke(state,"Sample",version,valid,at,at);
  if(observe(true,1472,1021,120u)||observe(true,1472,1021,120u))throw new Exception("unchanged host requested layout work");
  int first=(int)Get(state,"Version");
  sample(first,true,10);
  if(!current(first)||delay(10,false)!=-1||delay(10,true)<=0||delay(10,true)>1600)
   throw new Exception("healthy entry must refresh during slow reads without idle polling");
  // A short UIA gap gets exactly two prompt retries. A persistently closed
  // sidebar falls back to ordinary polling rather than spinning.
  sample(first,false,100);
  if(delay(100,false)!=90||delay(189,false)!=1||delay(190,false)!=0)throw new Exception("first geometry retry deadline");
  sample(first,false,190);
  if(delay(190,false)!=240||delay(430,false)!=0)throw new Exception("second geometry retry deadline");
  sample(first,false,430);
  if(delay(430,false)!=-1)throw new Exception("unbounded retry after persistent sidebar collapse");
  sample(first,true,470);
  if(delay(470,false)!=-1)throw new Exception("successful header recovery kept a retry armed");
  sample(first,false,480);
  if(delay(480,false)!=90)throw new Exception("fresh loss did not reset the retry budget");
  if(observe(false,0,0,0u)||current(first)||(int)Get(state,"Version")==first)
   throw new Exception("minimization retained the old geometry generation");
  int hidden=(int)Get(state,"Version");
  if(current(hidden)||delay(500,false)!=-1||delay(500,true)!=-1||!observe(true,1472,1021,120u))
   throw new Exception("minimized host was polled or restore at identical dimensions did not wake the reader");
  int restored=(int)Get(state,"Version");
  if(restored==hidden||current(first)||!current(restored)||delay(590,false)!=0)
   throw new Exception("restore reused a minimized header instead of measuring immediately");
  sample(restored,false,600);
  sample(first,true,605);
  if(delay(605,false)!=85)throw new Exception("late pre-minimize packet cancelled the retry");
  if(!observe(true,1430,1021,120u)||current(restored))throw new Exception("resize accepted old coordinates");
  int resized=(int)Get(state,"Version");
  if(!observe(true,1430,1021,144u)||current(resized))throw new Exception("monitor change reused the old scale");
  int moved=(int)Get(state,"Version");
  sample(moved,true,725);sample(resized,false,730);
  if(!current(moved)||delay(730,false)!=-1||observe(true,1430,1021,144u))
   throw new Exception("fresh header damaged by a delayed packet or redundant wake");
  GeoInvoke(state,"Sample",moved,true,800L,2800L);
  if(delay(2800,true)<=0||delay(3000,true)!=0)throw new Exception("slow lookup either stalled recovery or entered a tight loop");
  Log("Entry recovery bounded retries, independent slow read, minimize/restore, resize and DPI generations PASS");
 }
 static void MergedHeader(){
  // In the combined layout the launcher strip and two navigation rows
  // share a parent. Its 116 DIP height exceeds the legacy 72 DIP row cap.
  const string cls="flex flex-col sidebar-navigation";
  var group=new Rectangle(1,54,471,174);
  var controls=new[]{new Rectangle(16,64,132,49),new Rectangle(352,67,42,43),new Rectangle(403,67,42,43),
                     new Rectangle(13,135,432,45),new Rectangle(13,181,432,46)};
  var qualifies=T("SideGeo").GetMethod("IsMergedHeader",flags);
  var rectType=qualifies.GetParameters()[0].ParameterType;
  Func<Rectangle,object> native=r=>Activator.CreateInstance(rectType,new object[]{(double)r.X,(double)r.Y,(double)r.Width,(double)r.Height});
  Func<Rectangle,string,bool> valid=(anchor,name)=>(bool)qualifies.Invoke(null,new[]{native(group),native(anchor),(object)1.5d,name});
  foreach(int index in new[]{1,2}){
   var anchor=controls[index];
   double scale=(double)Call("Locate","ScaleFor",(double)Math.Min(anchor.Width,anchor.Height),144u);
   if(scale!=1.5||!valid(anchor,cls))throw new Exception("combined navigation header rejected a measured search/activity anchor");
   var geo=Call("SideGeo","PositionHeader",1705,1350,group.Right,group.Top,controls,anchor.Top+anchor.Height/2d,scale,false,Color.Black,"synthetic");
   if(geo==null)throw new Exception("combined navigation header lost first-row slot");
   var b=Get(geo,"button");
   var entry=new Rectangle((int)Get(b,"x"),(int)Get(b,"y"),(int)Get(b,"w"),(int)Get(b,"h"));
   if(entry!=new Rectangle(163,68,174,40)||controls.Any(r=>r.IntersectsWith(entry))||
      (int)Get(Get(geo,"body"),"x")!=472||!CanShowHeader(geo,1705,1350,144u,Stopwatch.GetTimestamp()))
    throw new Exception("combined header chose a lower row or covered a native action");
  }
  if(valid(controls[3],cls)||valid(controls[4],cls)||valid(new Rectangle(403,135,42,43),cls)||
     valid(new Rectangle(403,181,42,43),cls)||valid(controls[1],"flex flex-col"))
   throw new Exception("ordinary buttons or a non-sidebar group passed as a navigation header");
  Log("Merged 471x174 sidebar at 150%: both anchors, exact 163/68/174/40 slot and lower-row rejection PASS");
 }
 static void HeaderSlots(){
  MergedHeader();
  var controls=new[]{new Rectangle(12,56,97,36),new Rectangle(112,56,36,36),
                     new Rectangle(292,56,36,36),new Rectangle(342,56,36,36)};
  // The first pair has only a three-pixel gap. The real available slot
  // starts after the extra control, not after the leftmost control.
  var geo=Header(controls);var rect=HeaderBounds(geo,controls,1.25);
  if(rect.Left<153||rect.Right>287||rect.Width<90)throw new Exception("125% header chose the wrong adjacent pair");
  var unordered=new[]{controls[3],controls[1],controls[0],controls[2],controls[1],
                     new Rectangle(120,58,18,33),new Rectangle(150,126,132,34)};
  if(HeaderBounds(Header(unordered),unordered,1.25)!=rect)throw new Exception("duplicate, nested or reordered controls changed the entry position");
  var extra=controls.Concat(new[]{new Rectangle(166,55,35,38)}).ToArray();
  var shifted=HeaderBounds(Header(extra),extra,1.25);
  if(!rect.IntersectsWith(extra[4])||shifted.Width!=30||shifted.Left<206||shifted.Right>287)
   throw new Exception("new control did not displace the old full-width entry");
  extra[4]=new Rectangle(166,52,35,10);
  if(!rect.IntersectsWith(extra[4])||HeaderBounds(Header(extra),extra,1.25)!=shifted)
   throw new Exception("vertically offset action overlapped the entry above its centerline");
  if(Header(new[]{controls[0]})!=null||Header(new[]{controls[2],controls[3]})!=null||
     Header(new[]{controls[0],controls[1],new Rectangle(177,56,35,36)},1.25,220)!=null||
     Header(controls,1.25,0)!=null)throw new Exception("an unanchored, collapsed or crowded header invented a slot");
  foreach(double z in new[]{1d,1.25d,1.5d,1.75d,2d}){
   Func<double,int> px=value=>(int)Math.Round(value*z);
   var a=new Rectangle(px(8),74-px(14),px(76),px(28));
   var b=new Rectangle(px(88),a.Top,px(28),a.Height);
   var c=new Rectangle(px(232),a.Top,px(28),a.Height);
   var wide=new[]{a,b,c};var slot=HeaderBounds(Header(wide,z,px(290)),wide,z);
   if(slot.Width<72*z)throw new Exception("full name lost at "+z);
   var narrow=new[]{a,b,new Rectangle(px(164),a.Top,px(28),a.Height)};
   var icon=HeaderBounds(Header(narrow,z,px(202)),narrow,z);
   if(icon.Width!=px(24))throw new Exception("icon-only header not centered at "+z);
  }
  long now=Stopwatch.GetTimestamp();
  Set(geo,"readStarted",now);Set(geo,"measuredDpi",120u);
  if(!CanShowHeader(geo,1472,1021,120u,now)||CanShowHeader(geo,1471,1021,120u,now)||
     CanShowHeader(geo,1472,1020,120u,now)||CanShowHeader(geo,1472,1021,144u,now)||
     CanShowHeader(geo,1472,1021,120u,now+10*Stopwatch.Frequency))
   throw new Exception("stale dimensions, monitor DPI or header age accepted");
  // A 125% app zoom on a 150% monitor is a valid fresh measurement.
  var fresh=Header(controls);Set(fresh,"readStarted",now);Set(fresh,"measuredDpi",144u);
  var composer=Call("Locate","Layout",606d,1075d,973d,35d,1.25,1472,1021);
  if(!CanShowHeader(fresh,1472,1021,144u,now)||composer==null)throw new Exception("fresh mixed DPI header or composer missing");
  GeoInvoke(fresh,"AddOverlay",(double)rect.Right-1,(double)rect.Top,90d,60d,false);
  if(CanShowHeader(fresh,1472,1021,144u,now)||(bool)GeoInvoke(fresh,"CoversComposer",composer))
   throw new Exception("one-pixel header menu overlap failed or hid an unrelated three-column bar");
  var cleared=Header(controls);Set(cleared,"readStarted",now);Set(cleared,"measuredDpi",144u);
  if(!CanShowHeader(cleared,1472,1021,144u,now)||HeaderBounds(cleared,controls,1.25)!=rect)
   throw new Exception("entry did not return after closing the native header menu");
  Set(cleared,"overlayReadFailed",true);
  if(CanShowHeader(cleared,1472,1021,144u,now))throw new Exception("unreadable native popup allowed an entry");
  Log("Measured header slots, additional controls, five scale factors, mixed display/app DPI and menu recovery PASS");
 }
 static void VisibilityGeometry(){
  HeaderSlots();
  EntryRecoveryChecks();
  if((string)Call("CommunityPage","ProxyHint","https=proxy.invalid:3128;http=second.invalid:8080")!="http://proxy.invalid:3128"||
     (string)Call("CommunityPage","ProxyHint","http://untrusted@proxy.invalid:3128")!="")throw new Exception("proxy endpoint normalization");
  var dockGeo=Call("SideGeo","Positions",1472,1021,393,45,122d,292d,74d,1.25,false,Color.Black,"sample");
  Set(dockGeo,"footerTop",964);
  var monitor=Call("Sidebar","ToolBounds",dockGeo,"monitor",false);
  var draft=Call("Sidebar","ToolBounds",dockGeo,"draft",false);
  var pinned=Call("Sidebar","ToolBounds",dockGeo,"conversation",true);
  if((int)Get(monitor,"y")+(int)Get(monitor,"h")>=964||(int)Get(monitor,"x")+(int)Get(monitor,"w")>393||
     (int)Get(draft,"x")<=393||(int)Get(draft,"x")+(int)Get(draft,"w")>1472||(int)Get(draft,"w")<=(int)Get(pinned,"w"))throw new Exception("dock geometry");
  Log("left monitor clears footer, dock / pin bounds and simulated proxy parsing PASS");
  var nav=Call("SideGeo","Positions",1472,1021,393,45,122d,292d,74d,1.25,false,Color.Black,"sample");
  Set(nav,"footerTop",964);
  if((bool)Call("SideGeo","CanCoverApp",45,7d,38d,false)||(bool)Call("SideGeo","CanCoverApp",45,20d,55d,true)||
     !(bool)Call("SideGeo","CanCoverApp",45,45d,300d,false))throw new Exception("native menu bounds");
  if((bool)Call("SideGeo","ReserveForHost",nav,250,963,true)||(bool)Call("SideGeo","ReserveForHost",nav,393,988,true)||
     !(bool)Call("SideGeo","ReserveForHost",nav,250,964,true))throw new Exception("account footer bounds");
  InputBarGeometry(nav);
  DisabledEntry(nav);
  ActivityQuota();
  SidebarActivity();
  var bar=Call("Locate","Layout",606d,1075d,973d,35d,1.25,1472,1021);
  if(bar==null)throw new Exception("missing toolbar in the 125% reference layout");
  int left=(int)Get(bar,"x"),right=left+(int)Get(bar,"w");
  var add=nav.GetType().GetMethod("AddOverlay",flags);
  var covers=nav.GetType().GetMethod("CoversComposer",flags);
  add.Invoke(nav,new object[]{(double)right,950d,80d,44d,false});
  add.Invoke(nav,new object[]{140d,810d,left-140d,180d,true});
  if((bool)covers.Invoke(nav,new[]{bar}))throw new Exception("disjoint account card or edge contact hid the bar");
  add.Invoke(nav,new object[]{140d,810d,left-139d,180d,true});
  if(!(bool)covers.Invoke(nav,new[]{bar})||(bool)Get(nav,"buttonCovered"))throw new Exception("one pixel account card overlap");
  var clear=Area(1472,1021,640,450,220,30,1.25);
  if((bool)covers.Invoke(nav,new[]{clear}))throw new Exception("account card obscured unrelated row");
  add.Invoke(nav,new object[]{0d,0d,0d,0d,true});
  if(!(bool)covers.Invoke(nav,new[]{clear}))throw new Exception("unmeasurable account popup");
  Log("Native account card: exact contact, 1 px overlap, remote row and missing bounds PASS");
 }
 static int PixelDifference(Bitmap a,Bitmap b){
  if(a.Size!=b.Size)throw new Exception("sidebar changed physical size");
  int changed=0;
  for(int x=0;x<a.Width;x++)for(int y=0;y<a.Height;y++){
   if(a.GetPixel(x,y).ToArgb()!=b.GetPixel(x,y).ToArgb())changed++;
  }
  return changed;
 }
 static void DisabledEntry(object geo){
  // All state belongs to this hidden test process. Restore it before starting
  // the renderer; a status badge must not survive disabling the extension.
  var live=T("PanelPrefs").GetField("Live",flags);
  var prior=live.GetValue(null);var prefs=New("PanelPrefs");var button=Get(geo,"button");
  object previousBadge=Get(button,"badge");
  try{
   live.SetValue(null,prefs);Set(prefs,"taskbarBadge",true);Set(prefs,"titlebarQuickPanel",true);
   Set(button,"badge",0);
   using(var plain=(Bitmap)Call("Dash","Button",button,false,false)){
    Set(button,"badge",6);
    using(var marked=(Bitmap)Call("Dash","Button",button,false,false)){
     if(PixelDifference(plain,marked)==0)throw new Exception("enabled badge positive control");
    }
   }
   Set(prefs,"enabled",false);Set(prefs,"sidebar",false);
   if(!(bool)Call("Dash","HasQuick",button))throw new Exception("disabled quick entry disappeared");
   int edge=(int)Call("Dash","QuickLeft",button);
   if((bool)Call("Dash","QuickHit",button,edge-1)||!(bool)Call("Dash","QuickHit",button,edge))
    throw new Exception("disabled quick target boundary");
   using(var disabled=(Bitmap)Call("Dash","Button",button,false,false)){
    Set(button,"badge",0);
    using(var clean=(Bitmap)Call("Dash","Button",button,false,false)){
     if(PixelDifference(disabled,clean)!=0)throw new Exception("disabled sidebar kept a stale badge");
     // Exclude the left icon and the secondary target. This part of the
     // image must contain the recovery wordmark, not just an empty hitbox.
     int ink=0,bg=((Color)Get(button,"fill")).ToArgb();
     for(int x=(int)Math.Ceiling(23*(double)Get(button,"scale"));x<edge-2;x++)
      for(int y=0;y<clean.Height;y++)if(clean.GetPixel(x,y).ToArgb()!=bg)ink++;
     if(ink<45)throw new Exception("disabled sidebar recovery label missing");
     Set(prefs,"sidebar",true);
     using(var named=(Bitmap)Call("Dash","Button",button,false,false))
      if(PixelDifference(clean,named)!=0)throw new Exception("old hidden label preference obscures recovery");
    }
   }
  }finally{Set(button,"badge",previousBadge);live.SetValue(null,prior);}
  Log("Disabled sidebar preserves labeled recovery and quick access, suppresses pending badges PASS");
 }
 static void ActivityQuota(){
  // Test static flags only. Constructing Reader would start a worker process.
  var p=New("PanelPrefs");Set(p,"composerQuotaHalo",false);
  Set(p,"activityColor","quota");Set(p,"taskbarBadge",true);
  if(!(bool)p.GetType().GetMethod("Valid",flags).Invoke(p,null)||(string)Call("Reader","Flags",p)!="hb")
   throw new Exception("working quota color requires a reading independently of the idle halo");
  foreach(string key in new[]{"motion","showActivity","enabled"}){
   Set(p,key,false);
   if((string)Call("Reader","Flags",p)!=(key=="enabled"?"":"b"))throw new Exception("unneeded quota scan "+key);
   Set(p,key,true);
  }
  Set(p,"activityColor","chatgpt");Set(p,"taskbarBadge",false);
  if((string)Call("Reader","Flags",p)!="")throw new Exception("default beam without halo requested quota");
  Set(p,"composerQuotaHalo",true);
  if((string)Call("Reader","Flags",p)!="h")throw new Exception("idle halo lost its own reading");
  const long now=1800000000000L;
  var v=New("Values");Set(v,"ok",true);Set(v,"busy",true);
  Set(v,"shortResetMs",now+1800000L);Set(v,"weekResetMs",now+3600000L);
  Set(v,"shortRemaining",19.99d);Set(v,"weekRemaining",50d);
  var method=v.GetType().GetMethod("ActivityQuotaTone",flags);
  Func<string,string> tone=mode=>(string)method.Invoke(v,new object[]{mode,now});
  if(tone("auto")!="critical"||tone("week")!="ok"||tone("short")!="critical")throw new Exception("active beam period selection");
  Set(v,"shortRemaining",20d);
  if(tone("auto")!="warning")throw new Exception("quota 20% threshold");
  Set(v,"shortRemaining",49.99d);
  if(tone("short")!="warning")throw new Exception("quota just below 50%");
  Set(v,"shortResetMs",now);
  if(tone("short")!="ok")throw new Exception("expired short period did not yield to valid week");
  Set(v,"busy",false);if(tone("week")!="")throw new Exception("idle activity quota tone");
  Set(v,"busy",true);Set(v,"ok",false);if(tone("week")!="")throw new Exception("unknown scope activity tone");
  Set(v,"ok",true);Set(v,"weekResetMs",now-1L);
  if(tone("auto")!="")throw new Exception("stale activity quota tone");
  Log("Disabled reader flags, quota opt-in, active period selection, validity and color thresholds PASS");
 }
 static void InputBarGeometry(object nav){
  var live=T("PanelPrefs").GetField("Live",flags);
  var previous=live.GetValue(null);
  var defaults=New("PanelPrefs");var legacy=New("PanelPrefs");
  // Exercise stale preferences in memory only. They must not change the fixed strip.
  foreach(string field in new[]{"icons","composerGitBar","contextRing","composerQuota","speed"}){
   var prop=legacy.GetType().GetProperty(field,flags);
   if(prop!=null&&prop.CanWrite)prop.SetValue(legacy,field!="speed",null);
  }
  var values=New("Values");Set(values,"total",12345678L);Set(values,"hit",87.6d);Set(values,"speed",42.8d);
  var stale=New("Values");Set(stale,"total",12345678L);Set(stale,"hit",87.6d);Set(stale,"speed",42.8d);
  foreach(string metric in new[]{"contextPct","shortRemaining","weekRemaining"}){
   var property=stale.GetType().GetProperty(metric,flags);
   if(property!=null&&property.CanWrite)property.SetValue(stale,45d,null);
  }
  var branch=stale.GetType().GetProperty("gitLabel",flags);
  if(branch!=null&&branch.CanWrite)branch.SetValue(stale,"main",null);
  var changed=New("Values");Set(changed,"total",53709L);Set(changed,"hit",12.1d);Set(changed,"speed",17.3d);
  try{
   foreach(double z in new[]{1d,1.25,1.5,1.75,2d,2.5}){
    foreach(double gap in new[]{96d,375.2d}){
     double l=485*z,r=l+gap*z,mid=778.4*z;
     int cw=(int)Math.Round(1177.6*z),ch=(int)Math.Round(816.8*z);
     live.SetValue(null,defaults);
     var s=Call("Locate","Layout",l,r,mid,28*z,z,cw,ch);
     if(s==null)throw new Exception("usable input gap rejected "+z+" / "+gap);
     int x=(int)Get(s,"x"),w=(int)Get(s,"w"),h=(int)Get(s,"h"),y=(int)Get(s,"y");
     if(x-l<3*z||r-(x+w)<3*z||y<mid-14*z||y+h>mid+14*z||w>Math.Ceiling(172*z))throw new Exception("input safe margins "+z);
     if(gap>300&&(w!=(int)Math.Round(172*z)||h!=(int)Math.Round(24*z)))throw new Exception("wide input physical bounds "+z);
     var parts=(float[])Call("Rich","Parts",s);
     if(parts.Length!=4||parts[0]!=0||parts[3]!=1||!((int[])Call("Rich","Tabs",s)).SequenceEqual(new[]{0,1,2}))
      throw new Exception("fixed three columns "+z);
     using(var original=(Bitmap)Call("Rich","Toolbar",s,values))
     using(var delta=(Bitmap)Call("Rich","Toolbar",s,changed)){
      live.SetValue(null,legacy);
      var old=Call("Locate","Layout",l,r,mid,28*z,z,cw,ch);
      if(old==null)throw new Exception("old preference hid text");
      Set(old,"titleKey","sample");Set(old,"gitWidth",w/3);
      Call("Locate","FitProject",old,"main",nav,legacy);
      if((int)Get(old,"gitWidth")!=0||(int)Get(old,"x")!=x||(int)Get(old,"w")!=w||(int)Get(old,"h")!=h)
       throw new Exception("removed capsule changed geometry");
      using(var oldImage=(Bitmap)Call("Rich","Toolbar",old,stale)){
       if(original.Width!=w||original.Height!=h||oldImage.Size!=original.Size||delta.Size!=original.Size)
        throw new Exception("input physical size");
       int background=((Color)Get(s,"fill")).ToArgb();
       for(int i=0;i<3;i++){
        int first=(int)Math.Round(parts[i]*w),end=(int)Math.Round(parts[i+1]*w);
        bool label=false,number=false;
        for(int xx=first;xx<end;xx++)for(int yy=0;yy<h;yy++){
         int pixel=original.GetPixel(xx,yy).ToArgb();
         if(pixel!=oldImage.GetPixel(xx,yy).ToArgb())throw new Exception("obsolete icon or ring preference changed strip");
         if(yy<h*.4&&pixel!=background)label=true;
         if(yy>=h*.55&&pixel!=delta.GetPixel(xx,yy).ToArgb())number=true;
        }
        if(!label||!number)throw new Exception("missing label or numeric row in column "+i+" at "+z);
        InputHit(old,i,(first+end)/2,h);
       }
      }
     }
    }
    if(Call("Locate","Layout",10*z,80*z,100*z,28*z,z,800,600)!=null||
       Call("Locate","Layout",10*z,205*z,100*z,18*z,z,800,600)!=null)throw new Exception("crowded input gap");
   }
  }finally{live.SetValue(null,previous);}
  Log("Two text rows, three shared-popup triggers, safe margins and legacy preferences at six scales PASS");
 }
 static void InputHit(object area,int column,int x,int h){
  if((int)Call("Rich","TabAt",area,(float)x)!=column)throw new Exception("column hit "+column);
  // Exercise only the handler, never send system input or start a renderer here.
  using(var popup=(IDisposable)New("PanelHost",IntPtr.Zero)){
   Set(popup,"bar",area);
   var tap=popup.GetType().GetMethod("Tap",flags);
   foreach(int y in new[]{h/4,3*h/4}){
    if((bool)Call("PanelHost","HitsProject",area,x,y))throw new Exception("unexpected project target");
    tap.Invoke(popup,new object[]{x,y});
    if(!(bool)Get(popup,"requested")||!(bool)Get(popup,"pinned"))throw new Exception("detail did not open "+column);
    tap.Invoke(popup,new object[]{x,y});
    if((bool)Get(popup,"requested")||(bool)Get(popup,"pinned"))throw new Exception("detail did not dismiss "+column);
   }
  }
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
 [DllImport("user32.dll")] static extern int GetWindowRgn(IntPtr hwnd,IntPtr region);
 [DllImport("user32.dll")] static extern int GetWindowLong(IntPtr hwnd,int index);
 [DllImport("gdi32.dll")] static extern IntPtr CreateRectRgn(int left,int top,int right,int bottom);
 [DllImport("gdi32.dll")] static extern bool PtInRegion(IntPtr region,int x,int y);
 [DllImport("gdi32.dll")] static extern bool DeleteObject(IntPtr region);
 static bool AreaAccepts(IntPtr hwnd,int x,int y){
  // The owner in this test is hidden. Check the child style and its physical
  // region directly; a desktop hit test would inspect an unrelated window.
  if((GetWindowLong(hwnd,-16)&0x10000000)==0)return false;
  var r=CreateRectRgn(0,0,0,0);
  if(r==IntPtr.Zero)throw new Exception("region allocation");
  try{return GetWindowRgn(hwnd,r)==0||PtInRegion(r,x,y);}
  finally{DeleteObject(r);}
 }
 static object NavigationFixture(string title="unchanged-thread"){
  var nav=Call("SideGeo","Positions",1472,1021,393,45,122d,292d,74d,1.25,false,Color.Black,title);
  Set(nav,"navigationTop",190);Set(nav,"footerTop",964);
  var row=nav.GetType().GetMethod("AddNavigationRow",flags);
  foreach(int y in new[]{243,309,863})row.Invoke(nav,new object[]{10,y,355,36});
  nav.GetType().GetMethod("AddNavigationAction",flags).Invoke(nav,new object[]{322,247,32,26});
  return nav;
 }
 static bool Navigate(object sidebar,object geo,int x,int y,int previous,int current,bool inHost=true,bool own=false){
  // Bit 0 is the left button. A right-only sample (2) must have no effect.
  return (bool)sidebar.GetType().GetMethod("HandleNavigation",flags).Invoke(sidebar,
   new object[]{geo,x,y,inHost,(previous&1)!=0,(current&1)!=0,own});
 }
 static void ApplyMask(object sidebar,object geo,object body){
  var apply=sidebar.GetType().GetMethod("UpdatePanelMask",flags);
  if(!(bool)apply.Invoke(sidebar,new[]{geo,body}))throw new Exception("could not update native mask");
 }
 static bool ChangedTitle(object sidebar,object geo,bool protectedArea=false){
  return (bool)sidebar.GetType().GetMethod("ConfirmTitleChange",flags).Invoke(sidebar,new object[]{geo,protectedArea});
 }
 static object GeoInvoke(object geo,string method,params object[] args){
  var info=geo.GetType().GetMethod(method,flags);
  if(info==null)throw new Exception("missing geometry method "+method);
  return info.Invoke(geo,args);
 }
 static object ActivityScope(long sampled,double dpi=1.25){
  var frame=Call("SideGeo","Positions",1472,1021,393,45,122d,292d,74d,dpi,false,Color.Black,"");
  Set(frame,"navigationTop",190);Set(frame,"footerTop",964);Set(frame,"activitySampled",sampled);
  return frame;
 }
 static void ActivityItem(object frame,int y,string state,bool selected=false){
  GeoInvoke(frame,"AddActivityRow",12,y,366,40,selected);
  if(state!=null)GeoInvoke(frame,"AddActivityMarker",340,y+8,24,24,state);
 }
 static Array ActivityRows(object frame){
  var rows=(Array)GeoInvoke(frame,"ActivityRows");
  if(rows==null)throw new Exception("activity collection must be empty, not null");
  return rows;
 }
 static object ActivityPosition(object frame,Array rows,out Array local){
  object[] args={frame,rows,null};var box=Call("SidebarBeamHost","Position",args);
  local=(Array)args[2];return box;
 }
 static bool ActivityAllowed(object frame,object prefs,long now,bool allowed=true,bool focused=true){
  return (bool)Call("SidebarBeamHost","CanDraw",frame,prefs,allowed,focused,now);
 }
 static void SidebarPalette(){
  // Project only the values sent to the row renderer. A historical default
  // does not imply that the user explicitly requested the multicolor style.
  var prefs=New("PanelPrefs");var style=prefs.GetType().GetMethod("SidebarStyle",flags);
  foreach(bool chosen in new[]{false,true})foreach(string palette in new[]{"","gemini","sync","chatgpt","aurora"}){
   var stored=palette==""?"{}":new JavaScriptSerializer().Serialize(new{sidebarPalette=palette});
   Set(prefs,"suiteJson",stored);Set(prefs,"sidebarPaletteExplicit",chosen);
   object[] projected={null,null,0};style.Invoke(prefs,projected);
   string expected=palette==""||!chosen&&(palette=="gemini"||palette=="sync")?"chatgpt":palette;
   if((string)projected[0]!="sweep"||(string)projected[1]!=expected||(int)projected[2]!=100||
      (string)Get(prefs,"suiteJson")!=stored)throw new Exception("sidebar palette migration changed a saved choice "+palette+"/"+chosen);
  }
  Log("ChatGPT sidebar defaults, legacy implicit palette migration and explicit color preservation PASS");
 }
 static void SidebarActivity(){
  SidebarPalette();
  long stamp=Stopwatch.GetTimestamp(),limit=Stopwatch.Frequency*850L/1000L;
  var prefs=New("PanelPrefs");
  if(!(bool)Get(prefs,"sidebarRunningBeam")||(bool)Get(prefs,"sidebarRunningBeamExplicit")||(bool)Get(prefs,"sidebarPaletteExplicit"))
   throw new Exception("new sidebar defaults should be active and uncustomized");
  const string spinner="inline-flex h-fit w-fit leading-none motion-safe:animate-spin motion-reduce:hidden contain-layout contain-paint contain-style";
  if(!(bool)Call("SideGeo","IsActivitySpinner",spinner)||
     (bool)Call("SideGeo","IsActivitySpinner","motion-safe:animate-spin")||
     (bool)Call("SideGeo","IsActivitySpinner",spinner.Replace("contain-paint",""))||
     (bool)Call("SideGeo","IsHighlightedThread","data-[selected=true]:font-bold")||
     !(bool)Call("SideGeo","IsHighlightedThread","sidebar-item [--color-text:var(--color-text-emphasis)]"))
   throw new Exception("generic spinner or permanent selection rule was treated as live activity");
  var frame=ActivityScope(stamp);
  // No title, conversation identifier, project label or tooltip text enters
  // this payload. Both public rows are derived solely from marker geometry.
  ActivityItem(frame,265,"approval");
  ActivityItem(frame,210,"running",true);
  ActivityItem(frame,210,"running",true);
  ActivityItem(frame,320,null,true);
  ActivityItem(frame,375,"unread");
  ActivityItem(frame,430,"failed");
  ActivityItem(frame,485,"follow-up",true);
  var rows=ActivityRows(frame);Array local;
  var json=new JavaScriptSerializer();
  if(rows.Length!=2)throw new Exception("working, approval, inactive, unread and follow-up row matching");
  foreach(object r in rows){
   var dto=json.Deserialize<System.Collections.Generic.Dictionary<string,object>>(json.Serialize(r));
   if(dto.Count!=6||new[]{"x","y","w","h","state","selected"}.Any(k=>!dto.ContainsKey(k)))
    throw new Exception("activity payload leaked more than geometry and state");
  }
  var box=ActivityPosition(frame,rows,out local);
  if(box==null||(int)Get(box,"x")!=12||(int)Get(box,"y")!=210||(int)Get(box,"w")!=366||(int)Get(box,"h")!=95||
     local==null||local.Length!=2)throw new Exception("active row bounding box crossed sidebar limits");
  for(int i=0;i<2;i++){
   var r=local.GetValue(i);
   if((int)Get(r,"x")!=0||(int)Get(r,"y")!=55*i||(int)Get(r,"h")!=40||(int)Get(r,"w")!=366||
      (string)Get(r,"state")!=(i==0?"running":"approval")||(bool)Get(r,"selected")!=(i==0))
    throw new Exception("relative working or approval row moved or changed state");
  }
  if(!(bool)GeoInvoke(frame,"FreshActivity",stamp)||!(bool)GeoInvoke(frame,"FreshActivity",stamp+limit)||
     (bool)GeoInvoke(frame,"FreshActivity",stamp+limit+1)||(bool)GeoInvoke(frame,"FreshActivity",stamp-1)||
     !ActivityAllowed(frame,prefs,stamp)||ActivityAllowed(frame,prefs,stamp-1)||
     ActivityAllowed(frame,prefs,stamp+limit+1)||ActivityAllowed(frame,prefs,stamp,true,false)||
     ActivityAllowed(frame,prefs,stamp,false,true)||ActivityAllowed(ActivityScope(0),prefs,stamp))
   throw new Exception("stale, future, inactive or switched host painted an old activity row");
  foreach(string key in new[]{"enabled","motion","sidebarRunningBeam"}){
   Set(prefs,key,false);
   if(ActivityAllowed(frame,prefs,stamp))throw new Exception("activity not stopped by "+key);
   Set(prefs,key,true);
   if(!ActivityAllowed(frame,prefs,stamp))throw new Exception("activity did not resume after "+key);
  }
  // A visual indicator is never an extra navigation target. Its underlying
  // row remains operable while row actions and inline editing stay protected.
  if((bool)Call("SideGeo","ShouldCloseForNavigation",frame,352,230,true,false,true,false))
   throw new Exception("activity alone became clickable");
  GeoInvoke(frame,"AddNavigationRow",12,210,366,40);
  GeoInvoke(frame,"AddNavigationAction",31,218,20,24);
  if(!(bool)Call("SideGeo","ShouldCloseForNavigation",frame,352,230,true,false,true,false)||
     (bool)Call("SideGeo","ShouldCloseForNavigation",frame,38,230,true,false,true,false))
   throw new Exception("activity marker obstructed the normal conversation click");
  GeoInvoke(frame,"AddNavigationEditor",110,230);
  if(ActivityRows(frame).Length!=1||(bool)Call("SideGeo","ShouldCloseForNavigation",frame,352,230,true,false,true,false))
   throw new Exception("edited row still glows or accepts navigation");
  var mismatch=ActivityScope(stamp);
  ActivityItem(mismatch,180,"running");ActivityItem(mismatch,932,"approval");
  ActivityItem(mismatch,270,null);GeoInvoke(mismatch,"AddActivityMarker",115,278,24,24,"running");
  ActivityItem(mismatch,330,null);GeoInvoke(mismatch,"AddActivityMarker",340,345,24,24,"approval");
  ActivityItem(mismatch,395,"running");GeoInvoke(mismatch,"AddActivityMarker",340,403,24,24,"approval");
  ActivityItem(mismatch,460,"running");ActivityItem(mismatch,466,"approval");
  ActivityItem(mismatch,545,"running");GeoInvoke(mismatch,"AddActivityMarker",340,553,24,24,"failed");
  if(ActivityRows(mismatch).Length!=0||ActivityPosition(mismatch,ActivityRows(mismatch),out local)!=null)
   throw new Exception("clipped, misplaced, ambiguous or conflicting activity marker lit a row");
  foreach(double dpi in new[]{1d,1.25d,1.5d,1.75d,2d}){
   var scaled=ActivityScope(stamp,dpi);int size=(int)Math.Round(16*dpi),height=(int)Math.Round(32*dpi);
   GeoInvoke(scaled,"AddActivityRow",12,360,366,height,false);
   GeoInvoke(scaled,"AddActivityMarker",378-size-6,360+(height-size)/2,size,size,"approval");
   var scaledBox=ActivityPosition(scaled,ActivityRows(scaled),out local);
   if(scaledBox==null||local.Length!=1||(int)Get(scaledBox,"h")!=height||(int)Get(scaledBox,"y")!=360||
      (double)Get(scaledBox,"scale")!=dpi)throw new Exception("physical row scale drift "+dpi);
  }
  // The row cache may already exist when the host opens a menu or scrolls.
  foreach(string reason in new[]{"nativePopup","overlayReadFailed","buttonCovered","activityInvalidated","quota","skydive"}){
   var blocked=ActivityScope(stamp);ActivityItem(blocked,210,"running");
   if(ActivityRows(blocked).Length!=1)throw new Exception("missing row before pause "+reason);
   if(reason=="quota")GeoInvoke(blocked,"AddOverlay",143.5d,807.25d,520d,152.5d,true);
   else if(reason=="skydive"){
    if(!(bool)GeoInvoke(blocked,"UpdateSkydiveHover",360,993,true))throw new Exception("footer tooltip preemption fixture");
   }else Set(blocked,reason,true);
   if(ActivityRows(blocked).Length!=0||(bool)GeoInvoke(blocked,"FreshActivity",stamp)||
      (reason!="quota"&&reason!="buttonCovered"&&ActivityAllowed(blocked,prefs,stamp))||
      ActivityPosition(blocked,ActivityRows(blocked),out local)!=null)
    throw new Exception("cached activity remained under "+reason);
   if(reason=="skydive"){
    GeoInvoke(blocked,"UpdateSkydiveHover",78,280,true);
    if(ActivityRows(blocked).Length!=1||!ActivityAllowed(blocked,prefs,stamp))throw new Exception("activity did not recover after footer hover");
   }
  }
  var next=ActivityScope(stamp+1);
  ActivityItem(next,210,null,true);ActivityItem(next,605,"approval");
  var nextBox=ActivityPosition(next,ActivityRows(next),out local);
  if(nextBox==null||(int)Get(nextBox,"y")!=605||local.Length!=1||(string)Get(local.GetValue(0),"state")!="approval")
   throw new Exception("scrolled activity remained on an old or selected-only row");
  Log("Anonymous sidebar activity rows, running/approval matching, five DPI scales, navigation, menu pause, focus, scroll and expiry PASS");
 }
 static void VerifyTooltipHole(IntPtr handle,object body,Rectangle tip,string stage){
  // Read the region on this hidden child once, then check every physical
  // pixel shared by the tooltip and panel, not just the center of the icon.
  int x=(int)Get(body,"x"),y=(int)Get(body,"y");
  var cut=Rectangle.Intersect(tip,new Rectangle(x,y,(int)Get(body,"w"),(int)Get(body,"h")));
  if(cut.Width<1||cut.Height<1||(GetWindowLong(handle,-16)&0x10000000)==0)
   throw new Exception("tooltip must leave the rest of the panel visible "+stage);
  var r=CreateRectRgn(0,0,0,0);
  if(r==IntPtr.Zero)throw new Exception("tooltip region allocation");
  try{
   if(GetWindowRgn(handle,r)<=1)throw new Exception("missing or empty tooltip cutout "+stage);
   for(int yy=cut.Top;yy<cut.Bottom;yy++)for(int xx=cut.Left;xx<cut.Right;xx++)
    if(PtInRegion(r,xx-x,yy-y))throw new Exception("panel still covers tooltip "+stage+" at "+(xx-x)+","+(yy-y));
   if(!PtInRegion(r,cut.Right-x+40,cut.Top-y+4)||!PtInRegion(r,1,cut.Top-y-55))
    throw new Exception("tooltip exclusion reached unrelated content "+stage);
  }finally{DeleteObject(r);}
 }
 static void SkydiveHover(object sidebar,IntPtr handle,object normal){
  foreach(string label in new[]{"打开 Skydive","隐藏 Skydive","停止 Skydive","Open Skydive","Hide Skydive","Stop Skydive"})
   if(!(bool)Call("SideGeo","IsSkydiveLabel",label))throw new Exception("missing native tooltip label "+label);
  if((bool)Call("SideGeo","IsSkydiveLabel","管理用量")||(bool)Call("SideGeo","IsSkydiveLabel","打开项目"))
   throw new Exception("ordinary account action mistaken for Skydive");
  var savedPage=Get(sidebar,"community");
  foreach(double z in new[]{1d,1.25d,1.5d,1.75d,2d}){
   // Synthetic client in physical pixels. At 150%, the cropped 244 x 96
   // example ends part-way down the button. Its center is (117,86), the
   // panel begins at x=156 and cuts the tip on y=11..54. Mirror the visible
   // 73 px left half to cover the missing right end; no image is loaded.
   Func<int,int> px=n=>(int)Math.Round(n*z/1.5);
   const int cw=1472,ch=1021,split=393,top=45;
   int cx=split-px(39),cy=ch-px(34),radius=px(27);
   var tip=new Rectangle(cx-px(73),cy-px(75),px(146),px(44));
   int middle=tip.Top+tip.Height/2;
   if(z==1.5&&(tip.Left!=split-112||tip.Top!=ch-109||tip.Right-split!=34||tip.Height!=44))
    throw new Exception("cropped tooltip reference offsets");
   var geo=Call("SideGeo","Positions",cw,ch,split,top,122d,292d,74d,z,false,Color.Black,"unchanged-thread");
   var body=Get(geo,"body");
   Set(geo,"footerTop",2*cy-ch);Set(geo,"navigationTop",190);
   GeoInvoke(geo,"AddNavigationRow",10,middle-8,split-18,16);
   Func<int,int,bool,bool> hover=(x,y,inside)=>(bool)GeoInvoke(geo,"UpdateSkydiveHover",x,y,inside);
   if(hover(cx,cy,false)||hover(55,cy,true)||hover(split-px(99),cy,true))
    throw new Exception("unfocused, unrelated or adjacent quota target reserved a Skydive tooltip");
   ApplyMask(sidebar,geo,body);
   if(!AreaAccepts(handle,0,middle-top))throw new Exception("cutout before footer hover");
   // The first frame may arrive before either the launcher or the tooltip
   // is present in accessibility data. There must already be a narrow hole.
   if(!hover(cx,cy,true)||(bool)Get(geo,"nativePopup"))throw new Exception("missed pre-scan footer hover "+z);
   ApplyMask(sidebar,geo,body);VerifyTooltipHole(handle,body,tip,"pre-scan "+z);
   if(!AreaAccepts(handle,(int)(64*z),middle-top))throw new Exception("pre-scan reserved too much space");
   if(!(bool)GeoInvoke(geo,"SetSkydiveButton",cx-radius,cy-radius,px(54),px(55)))
    throw new Exception("measured footer button rejected "+z);
   hover(cx,cy,true);
   if((bool)GeoInvoke(geo,"SetSkydiveTooltip",0,0,0,0))throw new Exception("empty tooltip accepted as a measurement");
   hover(cx,cy,true);ApplyMask(sidebar,geo,body);
   VerifyTooltipHole(handle,body,tip,"unreadable bounds "+z);
   if((bool)GeoInvoke(geo,"SetSkydiveTooltip",tip.Left,tip.Top,split-tip.Left,tip.Height))
    throw new Exception("accessibility bounds clipped at panel divider treated as complete "+z);
   if(!hover(cx,cy-radius-1,true))throw new Exception("lost tooltip in transit from launcher "+z);
   ApplyMask(sidebar,geo,body);VerifyTooltipHole(handle,body,tip,"clipped native bounds "+z);
   if(!(bool)GeoInvoke(geo,"SetSkydiveTooltip",tip.X,tip.Y,tip.Width,tip.Height))
    throw new Exception("valid tooltip geometry rejected "+z);
   hover(cx,cy,true);ApplyMask(sidebar,geo,body);
   VerifyTooltipHole(handle,body,tip,"measured "+z);
   hover(cx,middle,true);ApplyMask(sidebar,geo,body);
   VerifyTooltipHole(handle,body,tip,"hover inside tooltip "+z);
   if(!(bool)GeoInvoke(geo,"InNativeOverlay",cx,middle)||
      !(bool)GeoInvoke(geo,"CoversComposer",Area(cw,ch,split+3,middle-1,8,2,z))||
      (bool)GeoInvoke(geo,"CoversComposer",Area(cw,ch,split+180,middle-1,8,2,z))||
      Navigate(sidebar,geo,cx,middle,0,1)||Navigate(sidebar,geo,cx,middle,1,0))
    throw new Exception("measured tooltip lost native click priority "+z);
   // A longer localized tooltip must use its measured extent.
   var longer=tip;longer.X-=px(24);longer.Width+=px(48);
   if(!(bool)GeoInvoke(geo,"SetSkydiveTooltip",longer.X,longer.Y,longer.Width,longer.Height))
    throw new Exception("extended tooltip bounds rejected "+z);
   hover(cx,cy,true);ApplyMask(sidebar,geo,body);
   VerifyTooltipHole(handle,body,longer,"longer label "+z);
   var next=Call("SideGeo","Positions",cw,ch,split,top,122d,292d,74d,z,false,Color.Black,"unchanged-thread");
   GeoInvoke(next,"ContinueSkydive",geo);
   if(!(bool)GeoInvoke(next,"UpdateSkydiveHover",longer.Right-1,middle,true))
    throw new Exception("new accessibility frame forgot the tip under the pointer "+z);
   ApplyMask(sidebar,next,body);VerifyTooltipHole(handle,body,longer,"next frame "+z);
   if(hover(78,280,true))throw new Exception("hover reservation persisted after leaving the footer");
   ApplyMask(sidebar,geo,body);
   if(!AreaAccepts(handle,0,middle-top)||!AreaAccepts(handle,longer.Right-split-1,middle-top)||
      !(bool)Get(sidebar,"IsOpen")||!Object.ReferenceEquals(savedPage,Get(sidebar,"community")))
    throw new Exception("tooltip exit failed to restore the existing panel "+z);
  }
  ApplyMask(sidebar,normal,Get(normal,"body"));
  Log("Skydive 34 x 44 clipped reference, pre-scan and unreadable bounds, measured and long tips, hover and restore at 100/125/150/175/200% PASS");
 }
 static async Task QuotaInteraction(Form form){
  if(form.Visible)throw new Exception("mask test must stay off screen");
  var normal=NavigationFixture();var body=Get(normal,"body");
  if(!Layout(body))throw new Exception("mask test layout");
  await Expect("globalThis.localRange==='weeklyQuota'&&!!el('overview-cache-hit')","retained period before native card");
  await Browser("window.__regionMarker=host.shadowRoot.querySelector('.pt-page')");
  var page=panel;var web=View;var surface=Get(panel,"surface");var handle=(IntPtr)Get(surface,"Handle");
  using(var sidebar=(IDisposable)New("Sidebar",form.Handle)){
   Set(sidebar,"community",page);Set(sidebar,"shown",true);Set(sidebar,"layout",normal);Set(sidebar,"pendingKey","unchanged-thread");
   SkydiveHover(sidebar,handle,normal);
   if(!Object.ReferenceEquals(web,View)||(IntPtr)Get(Get(page,"surface"),"Handle")!=handle)
    throw new Exception("tooltip hover recreated the WebView or child");
   await Expect("window.__regionMarker===root.querySelector('.pt-page')&&globalThis.localRange==='weeklyQuota'&&!!el('overview-cache-hit')","original page after tooltip hover");
   // No timer or real input. Dispatch through the same code used by the UI.
   if(Navigate(sidebar,normal,265,988,0,0)||Navigate(sidebar,normal,265,988,0,1)||
      Navigate(sidebar,normal,155,255,0,0)||Navigate(sidebar,normal,155,255,0,2)||
      Navigate(sidebar,normal,155,255,1,1)||Navigate(sidebar,normal,155,255,1,0)||
      Navigate(sidebar,normal,155,255,0,1,false)||Navigate(sidebar,normal,155,255,0,1,true,true)||
      Navigate(sidebar,normal,165,292,0,1)||Navigate(sidebar,normal,385,255,0,1)||Navigate(sidebar,normal,341,255,0,1)||
      Navigate(sidebar,normal,200,75,0,1)||Navigate(sidebar,normal,500,255,0,1))
    throw new Exception("hover, footer, right-click, held button, blank area, scrollbar or owned control closed the page");
   var popup=NavigationFixture("temporary-overlay-title");Set(popup,"nativePopup",true);
   var add=popup.GetType().GetMethod("AddOverlay",flags);
   add.Invoke(popup,new object[]{143.5d,807.25d,520d,152.5d,true});
   var nativeHit=popup.GetType().GetMethod("InNativeOverlay",flags);
   for(int x=139;x<=143;x++){
    if((bool)nativeHit.Invoke(popup,new object[]{x,878})!=(x>=140))throw new Exception("fractional 125% hover edge "+x);
   }
   if((bool)Call("SideGeo","ShouldCloseForNavigation",normal,341,255,true,false,true,false)||
      !(bool)Call("SideGeo","ShouldCloseForNavigation",normal,321,255,true,false,true,false))
    throw new Exception("row action must exclude only its own button");
   // The raw layout still contains a conversation underneath the account
   // flyout during the first pointer sample after leaving the account icon.
   if(!(bool)Call("SideGeo","ShouldCloseForNavigation",normal,180,878,true,false,true,false)||
      !(bool)popup.GetType().GetMethod("InNativeOverlay",flags).Invoke(popup,new object[]{180,878}))
    throw new Exception("race fixture must hit both the stale row and the new quota card");
   if(Navigate(sidebar,normal,265,988,0,0)||Navigate(sidebar,normal,180,878,0,1)||
      Navigate(sidebar,normal,180,878,1,0)||!(bool)Get(sidebar,"IsOpen")||
      !Object.ReferenceEquals(page,Get(sidebar,"community")))
    throw new Exception("quick move from account footer to quota card closed a stale conversation row");
   // Receiving a different object is insufficient if the scan had already
   // started before the pointer reached the footer.
   var delayed=NavigationFixture();Set(delayed,"readStarted",1L);
   if(Navigate(sidebar,delayed,180,878,0,1)||Navigate(sidebar,delayed,180,878,1,0))
    throw new Exception("out-of-order overlay scan unlocked stale clicks");
   // A native flyout may temporarily change the accessible title. Re-reading
   // its stale frame or losing the title while over the account is not a switch.
   if(ChangedTitle(sidebar,popup)||ChangedTitle(sidebar,popup)||
      ChangedTitle(sidebar,NavigationFixture("unknown"),true)||ChangedTitle(sidebar,NavigationFixture("unknown"),true)||
      ChangedTitle(sidebar,NavigationFixture(""))||ChangedTitle(sidebar,NavigationFixture(""))||
      ChangedTitle(sidebar,null)||(string)Get(sidebar,"pendingKey")!="unchanged-thread")
    throw new Exception("transient title or lost geometry registered as a switch");
   if(Navigate(sidebar,popup,180,878,0,1)||Navigate(sidebar,popup,180,878,1,0))throw new Exception("underlying conversation stole a native card click");
   if(!AreaAccepts(handle,134,833))throw new Exception("unclipped click point unavailable");
   ApplyMask(sidebar,popup,body);ApplyMask(sidebar,popup,body);
   // Client (527,878) lies inside the account card and above the content,
   // whose origin is (393,45). Both fractional edges must also be excluded.
   if(AreaAccepts(handle,134,833)||AreaAccepts(handle,0,762)||AreaAccepts(handle,270,914)||
      !AreaAccepts(handle,425,833)||!AreaAccepts(handle,134,650))throw new Exception("native card mask leaked or hid unrelated content");
   var unreadable=NavigationFixture();Set(unreadable,"overlayReadFailed",true);
   var type=unreadable.GetType();
   var input=Area(1472,1021,716,907,180,30,1.25);
   if(type.GetMethod("PanelExclusions",flags).Invoke(unreadable,new[]{body})!=null||
      !(bool)type.GetMethod("CoversComposer",flags).Invoke(unreadable,new[]{input})||
      !(bool)type.GetMethod("InNativeOverlay",flags).Invoke(unreadable,new object[]{180,878})||
      Navigate(sidebar,unreadable,180,878,0,1)||Navigate(sidebar,unreadable,88,316,0,1))
    throw new Exception("failed native popup read exposed false click targets");
   ApplyMask(sidebar,unreadable,body);
   if(AreaAccepts(handle,425,833)||!(bool)Get(sidebar,"IsOpen")||
      !Object.ReferenceEquals(page,Get(sidebar,"community"))||!Object.ReferenceEquals(web,View))
    throw new Exception("unreadable overlay must hide the panel without losing its page");
   ApplyMask(sidebar,normal,body);
   if(!AreaAccepts(handle,134,833)||!AreaAccepts(handle,425,833))throw new Exception("card region failed to restore");
   ApplyMask(sidebar,null,body);
   if(AreaAccepts(handle,134,833)||!(bool)Get(sidebar,"IsOpen"))throw new Exception("temporary geometry loss must suspend an open panel");
   ApplyMask(sidebar,normal,body);
   if(!AreaAccepts(handle,134,833))throw new Exception("panel remained hidden after geometry recovery");
   var unknown=NavigationFixture();Set(unknown,"nativePopup",true);
   add.Invoke(unknown,new object[]{0d,0d,0d,0d,true});ApplyMask(sidebar,unknown,body);
   if(AreaAccepts(handle,134,833))throw new Exception("unknown popup bounds did not yield");
   ApplyMask(sidebar,normal,body);
   if(!AreaAccepts(handle,134,833)||!(bool)Get(sidebar,"IsOpen")||!Object.ReferenceEquals(page,Get(sidebar,"community"))||
      !Object.ReferenceEquals(web,View)||(IntPtr)Get(Get(page,"surface"),"Handle")!=handle)throw new Exception("page or native handle was recreated");
   await Expect("window.__regionMarker===root.querySelector('.pt-page')&&globalThis.localRange==='weeklyQuota'&&!!el('overview-cache-hit')","page state after card departure");
   // Once outside and a fresh, unobstructed scan arrives, the very same
   // coordinate must work again. A permanent exclusion would fail here.
   var departed=NavigationFixture();
   if(Navigate(sidebar,departed,92,470,0,0)||!Navigate(sidebar,departed,180,878,0,1)||
      (bool)Get(sidebar,"IsOpen")||Get(sidebar,"community")!=null)
    throw new Exception("same-thread left click must close immediately after the card is gone");
   panel=null;
  }
  // A different visible row must close on the down edge as well, independent
  // of whether a later accessibility scan has reported a new title.
  using(var sidebar=(IDisposable)New("Sidebar",form.Handle)){
   Set(sidebar,"shown",true);Set(sidebar,"pendingKey","unchanged-thread");
   var candidate=NavigationFixture("other-thread");
   if(ChangedTitle(sidebar,candidate)||ChangedTitle(sidebar,candidate)||!ChangedTitle(sidebar,NavigationFixture("other-thread")))
    throw new Exception("keyboard navigation requires two independent confirmed frames");
   var measured=NavigationFixture();Set(measured,"nativePopup",true);
   measured.GetType().GetMethod("AddOverlay",flags).Invoke(measured,new object[]{143.5d,807.25d,520d,152.5d,true});
   if(Navigate(sidebar,normal,265,969,0,0)||Navigate(sidebar,measured,180,878,0,1)||Navigate(sidebar,measured,180,878,1,0)||
      !Navigate(sidebar,measured,88,316,0,1)||(bool)Get(sidebar,"IsOpen"))
    throw new Exception("a measured card must not block clicks on unrelated visible conversations");
  }
  // A real row click during the short footer transition should not be lost
  // just because the fresh scan arrives after the button has been released.
  using(var sidebar=(IDisposable)New("Sidebar",form.Handle)){
   Set(sidebar,"shown",true);
   if(Navigate(sidebar,normal,265,969,0,0)||Navigate(sidebar,normal,180,878,0,1)||
      Navigate(sidebar,normal,180,878,1,0)||!(bool)Get(sidebar,"IsOpen")||
      !Navigate(sidebar,NavigationFixture(),180,878,0,0)||(bool)Get(sidebar,"IsOpen"))
    throw new Exception("fresh unobstructed snapshot failed to confirm the earlier genuine click");
  }
  using(var sidebar=(IDisposable)New("Sidebar",form.Handle)){
   var sample=sidebar.GetType().GetMethod("SamplePrimary",flags);
   Func<bool,bool,bool> edge=(focus,press)=>(bool)sample.Invoke(sidebar,new object[]{focus,press});
   Set(sidebar,"shown",true);
   if(edge(false,true)||edge(true,true)||edge(true,false)||edge(false,false)||
      !edge(true,true)||edge(true,true)||edge(true,false)||!edge(true,true))
    throw new Exception("activation must accept a fresh press but never a drag from another window");
   if(!Navigate(sidebar,normal,88,316,0,1)||(bool)Get(sidebar,"IsOpen"))
    throw new Exception("first activating primary click failed to dismiss");
  }
  Log("Native weekly popup stale and measured hit tests, cutout and restoration, retained page, same/different thread primary clicks, non-navigation input PASS");
 }
 static object FallbackView(int expectedIndex,int expectedQuery){
  // Deliberately construct an in-memory legacy config. Reading a normal
  // ConfigPT file would couple the test to an installed fallback's choices.
  var cfg=New("ConfigPT");Set(cfg,"start",2);
  var v=Call("BoardView","FromHistory",cfg,true);
  string raw=(string)v.GetType().GetMethod("Request",flags).Invoke(v,new object[]{false});
  var query=new JavaScriptSerializer().Deserialize<System.Collections.Generic.Dictionary<string,object>>(raw);
  if((int)Get(v,"range")!=expectedIndex||(int)Get(Get(v,"prefs"),"start")!=expectedIndex||
     Convert.ToInt32(query["range"])!=expectedQuery||(bool)Get(v,"temporaryRange"))
   throw new Exception("fallback displayed/requested range mismatch at "+expectedIndex);
  if(expectedIndex==10&&((string)query["start"]!="2025-03-01"||(string)query["end"]!="2025-03-09"||Convert.ToInt32(query["source"])!=2))
   throw new Exception("custom range must request the exact saved dates and CLI source");
  return v;
 }
 static void RememberView(string preset,bool newer){
  var body=new JavaScriptSerializer().Serialize(new{
   preset,start=newer?"2025-03-01":"2024-05-01",end=newer?"2025-03-09":"2024-05-03",
   source=newer?"cli":"app",device=newer?"abcdef0123456789":"local",
   models=newer?new[]{"demo-model-a","demo-model-b"}:new[]{"demo-model-initial"}
  });
  if(!(bool)Call("ViewMemory","Remember",true,body))throw new Exception("isolated main view did not persist "+preset);
 }
 static void CheckRememberedView(string preset){
  var saved=Call("ViewMemory","Load",true);
  if((string)Get(saved,"preset")!=preset||(string)Get(saved,"source")!="cli"||
     (string)Get(saved,"device")!="abcdef0123456789"||(string)Get(saved,"start")!="2025-03-01"||
     (string)Get(saved,"end")!="2025-03-09"||
     !((string[])Get(saved,"models")).SequenceEqual(new[]{"demo-model-a","demo-model-b"}))
   throw new Exception("fallback overwrote other main view filters while saving "+preset);
 }
 static void FallbackHistory(){
  string demo=Environment.GetEnvironmentVariable("CODEX_HOME");
  if(String.IsNullOrEmpty(demo)||Path.GetDirectoryName(demo)!=dir||!Path.GetFileName(demo).StartsWith("demo-")||
     !(bool)Call("ViewMemory","IsTestHost"))throw new Exception("isolated fallback fixture required");
  var initial=T("ViewMemory").GetField("TestInitialPreset",flags);object oldInitial=initial.GetValue(null);
  var json=new JavaScriptSerializer();string before=json.Serialize(Call("ViewMemory","Load",true));
  // No renderer or reader has started. The temporary process-only home gives
  // this test its own record under qa-local, leaving the dashboard fixture intact.
  string scope=Path.Combine(demo,"fallback-"+Guid.NewGuid().ToString("N"));
  try{
   Environment.SetEnvironmentVariable("CODEX_HOME",scope,EnvironmentVariableTarget.Process);
   initial.SetValue(null,null);
   if((string)Get(Call("ViewMemory","Load",true),"preset")!="weeklyQuota")throw new Exception("first fallback range must be current quota cycle");
   var first=FallbackView(5,9);
   var change=first.GetType().GetMethod("Change",flags);
   if((int)change.Invoke(first,new object[]{"range:10",true})!=0||(int)Get(first,"range")!=5||
      (string)Get(Call("ViewMemory","Load",true),"preset")!="weeklyQuota")
    throw new Exception("custom selection without saved dates must leave first launch unchanged");
   var presets=new[]{"current","today","yesterday","7d","30d","weeklyQuota","all","month","24h","week"};
   var queryCodes=new[]{0,1,2,3,4,9,5,6,7,8};
   for(int i=0;i<presets.Length;i++){
    RememberView(presets[i],false);
    FallbackView(i,queryCodes[i]);
   }
   // The main page may have saved new filters after this fallback opened.
   // The write must merge into that newest record, not into its cached copy.
   var stale=FallbackView(9,8);
   RememberView("custom",true);
   FallbackView(10,10);CheckRememberedView("custom");
   change.Invoke(stale,new object[]{"range:1",true});
   if((bool)Get(stale,"saveError"))throw new Exception("fallback range persistence failed");
   CheckRememberedView("today");
   var reopened=FallbackView(1,1);Set(reopened,"tab",3);
   change.Invoke(reopened,new object[]{"initial:3",true});
   if((bool)Get(reopened,"saveError"))throw new Exception("fallback settings persistence failed");
   CheckRememberedView("7d");
   var restored=FallbackView(3,3);
   change.Invoke(restored,new object[]{"range:10",true});
   if((bool)Get(restored,"saveError")||(int)Get(restored,"range")!=10)throw new Exception("previously chosen custom range unavailable");
   CheckRememberedView("custom");FallbackView(10,10);
  }finally{
   Environment.SetEnvironmentVariable("CODEX_HOME",demo,EnvironmentVariableTarget.Process);
   initial.SetValue(null,oldInitial);
  }
  if(before!=json.Serialize(Call("ViewMemory","Load",true)))throw new Exception("fallback test polluted the dashboard fixture");
  Log("Isolated fallback: first current cycle, eleven range mappings, exact custom dates and two-way filter retention PASS");
 }
 static async Task Dashboard(Form form){
  string demo=Environment.GetEnvironmentVariable("CODEX_HOME");
  if(String.IsNullOrEmpty(demo)||Path.GetDirectoryName(demo)!=dir||!Path.GetFileName(demo).StartsWith("demo-"))throw new Exception("isolated test directory required");
  string log=Directory.GetFiles(Path.Combine(demo,"sessions"),"*.jsonl").Single();
  var initial=T("ViewMemory").GetField("TestInitialPreset",flags);
  initial.SetValue(null,"today");
  try{
   panel=(IDisposable)New("CommunityPage",form.Handle,Area(1464,1080,0,0,1464,1080,1.5),"",true);
   await Ready(()=>ReadyToDraw&&(int)Get(panel,"RecordCount")>0,"dashboard");
  }finally{initial.SetValue(null,null);}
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
  await Expect("!!root.querySelector('[data-testid=pt-option-activityColor]')&&!root.querySelector(':popover-open')","work palette control");
  await Browser("root.querySelector('[data-testid=pt-option-activityColor]').click()");
  await Expect(@"(()=>{
   const ids=['chatgpt','gemini','blue','aurora','purple','rainbow','quota'];
   const entries=Array.from(root.querySelectorAll(':popover-open button[role=option]'));
   return entries.length===ids.length&&ids.every(id=>entries.some(e=>e.dataset.testid==='pt-option-activityColor-'+id))&&entries[6].textContent.trim()==='额度状态';
  })()","seven work palettes including quota");
  await Browser("root.querySelector('[data-testid=pt-option-activityColor-quota]').click()");
  await Expect("!root.querySelector(':popover-open')&&JSON.parse(localStorage.ptPreferences).activityColor==='quota'","quota work palette persisted");
  await Browser("el('settings-cat-general').click()");
  await Expect("!!el('setting-row-enabled')","leave color settings");
  await Browser("el('settings-cat-beams').click()");
  await Expect("root.querySelector('[data-testid=pt-option-activityColor]')?.textContent.includes('额度状态')&&JSON.parse(localStorage.ptPreferences).activityColor==='quota'","reopen with selected quota palette");
  await Preference("流光配色","跟随 ChatGPT","activityColor","chatgpt");
  await Expect("JSON.parse(localStorage.ptPreferences).beamSpeed===150 && JSON.parse(localStorage.ptPreferences).beamThickness===75","theme preserves speed and thickness");
  Log("Beam controls passed in the isolated settings view.");
  await Browser("el('tab-0').click()");await Expect("el('range-summary')?.textContent.includes('重置')&&el('range').getBoundingClientRect().width>0","restored overview");
  Log("Menu, renewal, new data, seven days, cache and tab restore passed.");
  await QuotaInteraction(form);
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
    VisibilityGeometry();FallbackHistory();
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
    if(await Js("!!el('pt-popup-context')||!!el('pt-popup-quota')")!="false")throw new Exception("unexpected indicators");
    var demo=new JavaScriptSerializer().Deserialize<System.Collections.Generic.Dictionary<string,object>>(File.ReadAllText(Path.Combine(dir,"fixture.json")));
    long reset=DateTimeOffset.UtcNow.AddHours(1).ToUnixTimeMilliseconds();
    demo["context"]=new{used=35000,window=100000};
    demo["quota"]=new{week=new{remaining=44,reset},@short=new{remaining=82,reset}};
    var prefs=New("PanelPrefs");Set(prefs,"contextRing",true);Set(prefs,"composerQuota",true);Set(prefs,"quotaWindow","both");
    Set(prefs,"suiteJson","{\"language\":\"en\",\"currency\":\"EUR\"}");
    Invoke("Send",new{type="prefs",prefs,light=true});
    Invoke("Sample",demo,2);await Task.Delay(320);
    if(await Js("!!el('agy-dual-quota-ring')&&el('pt-popup-context').textContent.includes('35%')&&el('pt-popup-quota').textContent.includes('82% / 44%')&&document.documentElement.lang==='en'")!="true")throw new Exception("optional context and limits");
    await Shot("optional-rings");
    Log("PASS three metrics by default, optional context, dual halo rings and English");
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

using System;
using System.Diagnostics;
using System.Drawing;
using System.Runtime.InteropServices;
using Microsoft.Web.WebView2.Core;

// All composition objects belong to the plugin's own disabled child window.
// We never take over a visual tree owned by the desktop client.
internal sealed class BeamSurface : IDisposable {
 [ComImport,Guid("C37EA93A-E7AA-450D-B16F-9746CB0407F3"),InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
 interface IDevice {
  void Commit();
  void WaitForCommitCompletion();
  void GetFrameStatistics(IntPtr statistics);
  void CreateTargetForHwnd(IntPtr hwnd,[MarshalAs(UnmanagedType.Bool)] bool topmost,out ITarget target);
  void CreateVisual(out IVisual visual);
 }
 [ComImport,Guid("EACDD04C-117E-4E17-88F4-D1B12B0E3D89"),InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
 interface ITarget {void SetRoot(IVisual visual);}
 [ComImport,Guid("4D93059D-097B-4651-9A60-F0F25116E2F3"),InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
 interface IVisual {}
 [DllImport("dcomp.dll",PreserveSig=false,ExactSpelling=true)]
 static extern void DCompositionCreateDevice(IntPtr device,ref Guid iid,out IDevice composition);
 IDevice device;
 ITarget target;
 IVisual visual;
 CoreWebView2CompositionController controller;
 public void Attach(IntPtr surface,CoreWebView2CompositionController view){
  Guid iid=typeof(IDevice).GUID;
  DCompositionCreateDevice(IntPtr.Zero,ref iid,out device);
  device.CreateTargetForHwnd(surface,true,out target);
  device.CreateVisual(out visual);
  target.SetRoot(visual);
  controller=view;
  controller.RootVisualTarget=visual;
  device.Commit();
 }
 static void Release(object part){
  if(part!=null&&Marshal.IsComObject(part))try{Marshal.ReleaseComObject(part);}catch{}
 }
 public void Dispose(){
  try{if(controller!=null)controller.RootVisualTarget=null;}catch{}
  try{if(target!=null)target.SetRoot(null);if(device!=null)device.Commit();}catch{}
  controller=null;Release(visual);Release(target);Release(device);
  visual=null;target=null;device=null;
 }
}

// The composer decides the theme independently of the statistics panel.
// Both the GPU and the native fallback use the same sampled accent and stops.
internal static class BeamPalette {
 public static bool IsLight(Color c){return c.R*3+c.G*6+c.B>=1360;}
 // The native reader has already checked scope and expiry. Only convey the
 // semantic bucket to the working beam, never the raw quota or reset time.
 public static string QuotaTone(Spot s,PanelPrefs prefs){
  if(prefs.activityColor!="quota"||prefs.mono)return "";
  string tone=s.beamQuotaTone;
  return tone=="critical"||tone=="warning"||tone=="ok"?tone:"";
 }
 public static double[] QuotaAccent(Spot s,PanelPrefs prefs,string tone){
  if(prefs.activityColor!="quota"||prefs.mono||tone!="")return null;
  Color c=s.accent;
  return c.IsEmpty?new[]{.26,.52,.96}:new[]{c.R/255d,c.G/255d,c.B/255d};
 }
 public static bool Inside(Spot s){
  int pad=(int)Math.Ceiling(22*s.scale)+2;
  return s.swatchX>=s.frameX+pad&&s.swatchX<=s.frameX+s.frameW-pad&&
   s.swatchY>=s.frameY+pad&&s.swatchY<=s.frameY+s.frameH-pad;
 }
 static int Difference(Color a,Color b){
  return Math.Max(Math.Abs(a.R-b.R),Math.Max(Math.Abs(a.G-b.G),Math.Abs(a.B-b.B)));
 }
 public static Color Swatch(Color a,Color b,Color c,Color surface){
  if(a.IsEmpty||b.IsEmpty||c.IsEmpty||Difference(a,b)>8||Difference(c,b)>8||Difference(surface,b)<30)return Color.Empty;
  return b;
 }
 static Color Blend(Color c,Color ink,double amount){
  return Color.FromArgb((int)Math.Round(c.R+(ink.R-c.R)*amount),
   (int)Math.Round(c.G+(ink.G-c.G)*amount),(int)Math.Round(c.B+(ink.B-c.B)*amount));
 }
 static double Linear(byte channel){
  double s=channel/255.0;
  return s<=.04045?s/12.92:Math.Pow((s+.055)/1.055,2.4);
 }
 static double Y(Color c){return .2126*Linear(c.R)+.7152*Linear(c.G)+.0722*Linear(c.B);}
 static double Ratio(Color a,Color b){
  double x=Y(a)+.05,y=Y(b)+.05;
  return Math.Max(x,y)/Math.Min(x,y);
 }
 public static Color Peak(Spot s,PanelPrefs prefs){
  Color bg=s.fill.IsEmpty||s.light!=IsLight(s.fill)?(s.light?Color.White:Color.FromArgb(54,54,54)):s.fill;
  Color ink=s.light?Color.FromArgb(13,13,13):Color.White;
  Color native=s.accent;
  bool neutral=prefs.mono||native.IsEmpty||Math.Max(native.R,Math.Max(native.G,native.B))-Math.Min(native.R,Math.Min(native.G,native.B))<14;
  if(prefs.activityColor=="blue"&&!prefs.mono){
   native=s.light?Color.FromArgb(2,133,255):Color.FromArgb(51,156,255);neutral=false;
  }
  if(neutral){
   int gray=(int)Math.Round((bg.R*3+bg.G*6+bg.B)*.1);
   native=Blend(Color.FromArgb(gray,gray,gray),ink,s.light ? .77 : .84);
  }
  // Tune for the composited core. Keep hue fixed and leave the outer glow soft.
  double opacity=s.light ? .90 : .945;
  Color peak=native;
  for(int i=1;i<=50&&Ratio(bg,Blend(bg,peak,opacity))<4.5;i++)peak=Blend(native,ink,i/50.0);
  if(!neutral){
   var fixedPeak=peak;
   for(int i=1;i<=50&&Ratio(bg,Blend(bg,peak,opacity))>9;i++)peak=Blend(fixedPeak,bg,i/50.0);
  }
  return peak;
 }
 public static double[][] Stops(Spot s,PanelPrefs prefs){
  if(!prefs.mono&&prefs.activityColor!="chatgpt"&&prefs.activityColor!="blue")return null;
  var peak=Peak(s,prefs);
  var baseTone=s.light?Color.White:Color.FromArgb(54,54,54);
  var strength=new[]{.45,.79,1,.84,.52};
  var alpha=s.light ? new[]{.22,.45,.54,.47,.22} : new[]{.20,.39,.46,.41,.20};
  var values=new double[5][];
  for(int i=0;i<values.Length;i++){
   var tint=Blend(baseTone,peak,strength[i]);
   values[i]=new[]{tint.R/255.0,tint.G/255.0,tint.B/255.0,alpha[i]};
  }
  return values;
 }
}

internal sealed class BeamHost : IDisposable {
 [DllImport("gdi32.dll")]static extern IntPtr CreateRectRgn(int l,int t,int r,int b);
 [DllImport("gdi32.dll")]static extern IntPtr CreateRoundRectRgn(int l,int t,int r,int b,int width,int height);
 [DllImport("gdi32.dll")]static extern int CombineRgn(IntPtr result,IntPtr outer,IntPtr inner,int mode);
 [DllImport("user32.dll")]static extern int SetWindowRgn(IntPtr hwnd,IntPtr region,bool redraw);
 readonly IntPtr owner;
 readonly Stopwatch clock=Stopwatch.StartNew();
 readonly bool test;
 CommunityPage page;
 Spot area;
 long lastUsed,hideAt,retry;
 int revision=-1,clipPadding=-1;
 bool running,visible;
 public CommunityPage Page{get{return page;}}
 public bool Visible{get{return visible;}}
 public Action ThemeHint;
 public BeamHost(IntPtr owner,bool isolated=false){this.owner=owner;test=isolated;}
 public static int Padding(PanelPrefs prefs){
  return Math.Max(6,(int)Math.Ceiling(4.4*prefs.beamThickness/100+1.6));
 }
 // A focused percentage straddles the top edge. A single-line editor
 // reserves all but the first two DIP for its text and controls.
 static int LabelRise(Spot s){return s.frameH<60*s.scale?14:8;}
 static bool ValidQuota(Spot s,PanelPrefs prefs){
  return prefs.enabled&&prefs.composerQuotaHalo&&s!=null&&s.emptyComposer&&!s.frameCovered&&
   s.halo.HasValue&&s.halo.Value>=0&&s.halo.Value<=100;
 }
 public static Spot Position(Spot s,PanelPrefs prefs){
  if(s==null||!(s.scale>=.5&&s.scale<=4)||s.frameW<150*s.scale||s.frameH<35*s.scale||
     s.frameX<0||s.frameY<0||s.frameX+s.frameW>s.cw+1||s.frameY+s.frameH>s.ch+1||
     s.x<s.frameX||s.y<s.frameY||s.x+s.w>s.frameX+s.frameW+1||s.y+s.h>s.frameY+s.frameH+1)return null;
  int outside=(int)Math.Round(Padding(prefs)*s.scale);
  bool room=ValidQuota(s,prefs)&&HasLabelSpace(s);
  // Expand only the upper margin. The working shader and the halo still
  // target the original frame. Local coordinates are in physical pixels.
  int top=room?Math.Max(outside,Math.Min(s.frameY,(int)Math.Ceiling(LabelRise(s)*s.scale)+1)):outside;
  return new Spot{x=s.frameX-outside,y=s.frameY-top,w=s.frameW+2*outside,h=s.frameH+top+outside,
   frameX=outside,frameY=top,frameW=s.frameW,frameH=s.frameH,
   cw=s.cw,ch=s.ch,scale=s.scale,light=s.light,fill=s.fill,accent=s.accent,titleKey=s.titleKey,corner=s.corner>0?s.corner:20,
   emptyComposer=s.emptyComposer,composerFocused=s.emptyComposer&&s.composerFocused,quotaRoom=room,
   halo=s.halo,weekly=s.weekly,composerWorking=s.composerWorking,
   beamQuotaTone=BeamPalette.QuotaTone(s,prefs)};
 }
 // UI Automation checked the 84 x 16 DIP strip, including any placeholder,
 // attachments and siblings. Reject partial labels and overlapping toolbars.
 public static bool HasLabelSpace(Spot s){
  if(s==null||!s.emptyComposer||!s.composerFocused||!s.quotaRoom||s.frameCovered||
     !(s.scale>=.5&&s.scale<=4)||s.frameW<220*s.scale||s.frameH<35*s.scale)return false;
  int rise=LabelRise(s);
  return s.frameY>=Math.Ceiling(rise*s.scale)&&
   (s.frameOnly||s.y-s.frameY>=(16-rise)*s.scale||s.x+s.w<=s.frameX+s.frameW-104*s.scale);
 }
 public static bool Eligible(Spot s,bool busy,PanelPrefs prefs){
  return !busy&&ValidQuota(s,prefs)&&!s.composerWorking;
 }
 // Keep the input and its buttons available even if a graphics driver loses alpha.
 // The visible edge also rejects hit testing at the HWND level.
 public static bool Clip(IntPtr handle,Spot box,int padding){
  int extra=Math.Max(0,box.frameY-box.frameX);
  int inset=(int)Math.Ceiling((padding+Math.Min(22,(box.h-extra)/box.scale*.20))*box.scale);
  inset=Math.Max(2,Math.Min(inset,(box.h-extra-4)/2));
  int corner=Math.Max(2,(int)Math.Round(2*(box.corner+padding)*box.scale)-2*inset);
  IntPtr outer=CreateRectRgn(0,extra,box.w,box.h);
  IntPtr inner=CreateRoundRectRgn(inset,inset+extra,box.w-inset+1,box.h-inset+1,corner,corner);
  try{
   if(outer==IntPtr.Zero||inner==IntPtr.Zero||CombineRgn(outer,outer,inner,4)<=1)return false;
   if(box.emptyComposer&&box.composerFocused&&box.quotaRoom&&box.halo.HasValue){
    int edge=box.frameX+box.frameW,rise=LabelRise(box);
    int left=(int)Math.Floor(edge-104*box.scale),right=(int)Math.Ceiling(edge-20*box.scale);
    int top=box.frameY-(int)Math.Ceiling(rise*box.scale);
    int bottom=box.frameY+(int)Math.Ceiling((16-rise)*box.scale);
    if(left<=box.w/2||right>box.w||top<0||bottom>=box.h)return false;
    var label=CreateRectRgn(left,top,right,bottom);
    try{
     if(label==IntPtr.Zero||CombineRgn(outer,outer,label,2)<=1)return false;
    }finally{if(label!=IntPtr.Zero)Sys.DeleteObject(label);}
   }
   if(SetWindowRgn(handle,outer,false)==0)return false;
   outer=IntPtr.Zero;return true;
  }finally{if(inner!=IntPtr.Zero)Sys.DeleteObject(inner);if(outer!=IntPtr.Zero)Sys.DeleteObject(outer);}
 }
 public void Hide(){
  if(page==null)return;
  if(visible){page.SuspendBeam();visible=false;}
  running=false;hideAt=0;area=null;
  if(clock.ElapsedMilliseconds-lastUsed>15000||page.Failed)Release();
 }
 void Release(){
  if(page!=null){var old=page;page=null;old.Dispose();}
  visible=running=false;area=null;revision=-1;hideAt=0;
 }
 // Return true only when the compact native fallback is needed.
 public bool Tick(Spot spot,bool busy,bool allowed,IntPtr below){
  var now=clock.ElapsedMilliseconds;
  var prefs=PanelPrefs.Live;
  // A busy editor can show a focused number alongside the working beam,
  // even when animation is off. Never substitute the idle arc for a reply.
  busy=busy||(spot!=null&&spot.composerWorking);
  bool ring=Eligible(spot,busy,prefs);
  bool label=busy&&ValidQuota(spot,prefs)&&HasLabelSpace(spot);
  bool animate=busy&&prefs.showActivity&&prefs.motion;
  if(!allowed||(!ring&&!label&&(!prefs.showActivity||!prefs.motion))||!prefs.enabled||
     (!test&&(!Sys.Visible(owner)||Sys.GetForegroundWindow()!=owner))){Hide();return false;}
  // A previously visible quota must disappear at the first edit or invalid sample,
  // not after the 650 ms fade reserved for an ordinary working beam.
  if(!busy&&!ring&&(!visible||area!=null&&area.halo.HasValue)){Hide();return false;}
  if(now<retry)return animate;
  Spot next=Position(spot,prefs);
  if(next==null){Hide();return animate;}
  if(!ring&&!label){next.halo=null;next.quotaRoom=false;}
  if(area!=null&&area.titleKey!=next.titleKey)Hide();
  if(!busy&&!ring&&!visible)return false;
  try{
   if(page==null){
    page=new CommunityPage(owner,next,"",test,false,true);
    page.ThemeHint=ThemeHint;
   }
   if(page.Failed||!page.Layout(next))throw new InvalidOperationException("beam surface");
   if(busy||ring)lastUsed=now;
   if(!page.IsReady)return false;
   if(!busy&&!ring&&hideAt!=0&&now>=hideAt){Hide();return false;}
   bool changed=area==null||!area.Same(next)||area.corner!=next.corner||area.light!=next.light||revision!=PanelPrefs.Version||
    area.composerFocused!=next.composerFocused||area.frameY!=next.frameY||
    area.halo!=next.halo||area.weekly!=next.weekly||area.beamQuotaTone!=next.beamQuotaTone;
   if(changed||!visible||busy!=running){
    IntPtr h=page.surface.Handle;
    // Replacing a window region invalidates the composition surface. A new
    // color, percentage or motion setting only needs a renderer message.
    int padding=Padding(prefs);
    if(area==null||area.w!=next.w||area.h!=next.h||area.corner!=next.corner||area.scale!=next.scale||
       area.frameX!=next.frameX||area.frameY!=next.frameY||area.quotaRoom!=next.quotaRoom||clipPadding!=padding){
     if(!Clip(h,next,padding))throw new InvalidOperationException("beam clip");
     clipPadding=padding;
    }
    if((area==null||!visible||area.x!=next.x||area.y!=next.y||area.w!=next.w||area.h!=next.h)&&
       !Sys.SetWindowPos(h,below,next.x,next.y,next.w,next.h,0x10|0x40|0x200))throw new InvalidOperationException("beam position");
    page.ShowBeam(next,prefs,busy);
    if(!busy&&!ring&&hideAt==0)hideAt=now+650;
    if(busy||ring)hideAt=0;
    area=next;visible=true;running=busy;revision=PanelPrefs.Version;
   }
   return false;
  }catch{Release();retry=now+30000;return animate;}
 }
 public void Dispose(){Release();}
}

// A single windowless composition surface for all visible running rows.
// It receives no thread key, text, bitmap or native input. Clip in physical
// client pixels as well as in the browser, so even a stale frame cannot
// cover a title or the space between rows.
internal sealed class SidebarBeamHost : IDisposable {
 const int MaxRows=64;
 const int GwlStyle=-16,GwlExStyle=-20;
 const int ChildDisabled=0x48000000,TransparentNoActivate=0x08000020;
 const int ShowFlags=0x10|0x40|0x200;
 const long ResendDelay=42,IdleLifetime=15000,FrameTimeout=3000,RetryDelay=30000;
 [DllImport("gdi32.dll")]static extern IntPtr CreateRectRgn(int l,int t,int r,int b);
 [DllImport("gdi32.dll")]static extern IntPtr CreateRoundRectRgn(int l,int t,int r,int b,int width,int height);
 [DllImport("gdi32.dll")]static extern int CombineRgn(IntPtr result,IntPtr outer,IntPtr inner,int mode);
 [DllImport("user32.dll")]static extern int SetWindowRgn(IntPtr hwnd,IntPtr region,bool redraw);
 [DllImport("kernel32.dll")]static extern uint GetCurrentProcessId();
 readonly IntPtr owner;
 readonly bool test;
 readonly Stopwatch clock=Stopwatch.StartNew();
 CommunityPage page;
 Spot area;
 ActivityRow[] sent;
 int generation,revision=-1;
 long lastDemand,lastSend,blockedUntil;
 bool waiting,visible,disposed;
 public SidebarBeamHost(IntPtr owner,bool isolated=false){this.owner=owner;test=isolated;}
 public CommunityPage Page{get{return page;}}
 public bool Visible{get{return visible;}}
 public int Generation{get{return generation;}}
 public Spot Area{get{return area;}}
 public static bool CanDraw(SideGeo geo,PanelPrefs prefs,bool allowed,bool foreground,long nowTicks){
  if(!allowed||!foreground||prefs==null||!prefs.enabled||!prefs.motion||!prefs.sidebarRunningBeam||
     geo==null||geo.button==null||geo.body==null||!geo.FreshActivity(nowTicks))return false;
  var b=geo.button;
  return b.scale>=.5&&b.scale<=4&&b.cw>0&&b.ch>0&&geo.body.x>0&&geo.body.x<=b.cw;
 }
 static bool ForegroundArea(IntPtr parent,SideGeo geo){
  if(!Sys.Visible(parent)||Sys.GetForegroundWindow()!=parent||geo==null||geo.button==null)return false;
  Sys.Box actual;
  return Sys.GetClientRect(parent,out actual)&&actual.Width==geo.button.cw&&actual.Height==geo.button.ch;
 }
 public static Spot Position(SideGeo geo,ActivityRow[] rows,out ActivityRow[] local){
  local=null;
  if(geo==null||geo.button==null||geo.body==null||rows==null||rows.Length==0||rows.Length>MaxRows||
     geo.nativePopup||geo.overlayReadFailed||geo.SkydiveActive)return null;
  Spot b=geo.button;
  double z=b.scale;
  if(!(z>=.5&&z<=4)||b.ch<=0||b.cw<=0||geo.body.x<=0||geo.body.x>b.cw)return null;
  int top=Math.Max(b.y+b.h,geo.navigationTop);
  int bottom=geo.footerTop>0?Math.Min(geo.footerTop,b.ch):b.ch-(int)Math.Ceiling(46*z);
  if(top<0||bottom<=top)return null;
  int left=geo.body.x,first=bottom,right=0,last=0;
  var valid=new System.Collections.Generic.List<ActivityRow>(rows.Length);
  foreach(var r in rows){
   if(r==null||(r.state!="running"&&r.state!="approval")||
      r.x<0||r.y<top||r.w<32*z||r.h<12*z||r.h>66*z||
      r.x>geo.body.x-r.w||r.y>bottom-r.h)continue;
   left=Math.Min(left,r.x);first=Math.Min(first,r.y);right=Math.Max(right,r.x+r.w);last=Math.Max(last,r.y+r.h);
   valid.Add(r);
  }
  if(valid.Count==0)return null;
  valid.Sort((one,two)=>one.y.CompareTo(two.y));
  var box=new Spot{x=left,y=first,w=right-left,h=last-first,cw=b.cw,ch=b.ch,
   scale=z,light=b.light,fill=b.fill,accent=b.accent,corner=10,
   beamQuotaTone=(b.beamQuotaTone=="critical"||b.beamQuotaTone=="warning"||b.beamQuotaTone=="ok")?b.beamQuotaTone:""};
  if(box.w>8192||box.h>16384||(long)box.w*box.h>16777216L||geo.CoversComposer(box))return null;
  var result=new ActivityRow[valid.Count];
  for(int i=0;i<valid.Count;i++){
   var r=valid[i];
   if(i>0&&r.y<valid[i-1].y+valid[i-1].h)return null;
   result[i]=new ActivityRow{x=r.x-left,y=r.y-first,w=r.w,h=r.h,state=r.state,selected=r.selected};
  }
  local=result;return box;
 }
 static bool SameRows(ActivityRow[] a,ActivityRow[] b,bool states){
  if(a==null||b==null||a.Length!=b.Length)return false;
  for(int i=0;i<a.Length;i++){
   var x=a[i];var y=b[i];
   if(x.x!=y.x||x.y!=y.y||x.w!=y.w||x.h!=y.h||states&&(x.state!=y.state||x.selected!=y.selected))return false;
  }
  return true;
 }
 bool OwnsSurface(IntPtr h){
  uint process;
  return h!=IntPtr.Zero&&page!=null&&page.surface!=null&&page.surface.Handle==h&&
   Sys.IsWindow(h)&&Sys.GetParent(h)==owner&&Sys.GetWindowThreadProcessId(h,out process)!=0&&process==GetCurrentProcessId()&&
   (Sys.GetWindowLong(h,GwlStyle)&ChildDisabled)==ChildDisabled&&
   (Sys.GetWindowLong(h,GwlExStyle)&TransparentNoActivate)==TransparentNoActivate;
 }
 static bool Clip(IntPtr hwnd,Spot box,ActivityRow[] rows){
  var union=CreateRectRgn(0,0,0,0);
  if(union==IntPtr.Zero)return false;
  try{
   foreach(var row in rows){
    int x=row.x,y=row.y,w=row.w,h=row.h;
    int radius=Math.Max(1,Math.Min(Math.Min(w,h)/2,(int)Math.Round(10*box.scale)));
    int band=Math.Max(1,Math.Min((int)Math.Ceiling(9*box.scale),(int)Math.Floor(h*.27)));
    int innerRadius=Math.Max(1,radius-band);
    var edge=CreateRoundRectRgn(x,y,x+w+1,y+h+1,radius*2,radius*2);
    var center=CreateRoundRectRgn(x+band,y+band,x+w-band+1,y+h-band+1,innerRadius*2,innerRadius*2);
    try{
     if(edge==IntPtr.Zero||center==IntPtr.Zero||
        CombineRgn(edge,edge,center,4)<=1||CombineRgn(union,union,edge,2)<=1)return false;
    }finally{if(center!=IntPtr.Zero)Sys.DeleteObject(center);if(edge!=IntPtr.Zero)Sys.DeleteObject(edge);}
   }
   if(SetWindowRgn(hwnd,union,false)==0)return false;
   union=IntPtr.Zero;return true;
  }finally{if(union!=IntPtr.Zero)Sys.DeleteObject(union);}
 }
 void Conceal(){
  if(page!=null&&page.surface!=null){
   var h=page.surface.Handle;
   // Test the actual WS_VISIBLE bit, including when the parent was minimized.
   if(OwnsSurface(h)&&(Sys.GetWindowLong(h,GwlStyle)&0x10000000)!=0)Sys.ShowWindow(h,0);
  }
  visible=false;
 }
 void Release(){
  var old=page;page=null;area=null;sent=null;
  waiting=visible=false;revision=-1;
  if(old!=null)try{old.Dispose();}catch{}
 }
 public void Hide(){
  if(page==null)return;
  try{
   if(visible||waiting||area!=null){Conceal();page.SuspendBeam();}
   waiting=false;area=null;sent=null;
   if(page.Failed||clock.ElapsedMilliseconds-lastDemand>=IdleLifetime)Release();
  }catch{Release();}
 }
 bool Valid(SideGeo geo,PanelPrefs prefs,bool allowed){
  return CanDraw(geo,prefs,allowed,test||ForegroundArea(owner,geo),Stopwatch.GetTimestamp());
 }
 // Don't allocate row DTOs or send IPC for the ordinary unchanged tick.
 bool Unchanged(SideGeo geo,ActivityRow[] rows){
  var b=geo.button;
  if(area==null||sent==null||rows.Length!=sent.Length||area.scale!=b.scale||
     area.cw!=b.cw||area.ch!=b.ch||area.light!=b.light||area.accent!=b.accent||area.fill!=b.fill||
     area.beamQuotaTone!=(b.beamQuotaTone??"")||area.x+area.w>geo.body.x||
     area.y<Math.Max(geo.navigationTop,b.y+b.h)||
     area.y+area.h>(geo.footerTop>0?geo.footerTop:b.ch-(int)Math.Ceiling(46*b.scale)))return false;
  for(int i=0;i<rows.Length;i++){
   var row=rows[i];var old=sent[i];
   if(row==null||row.state!=old.state||row.selected!=old.selected||row.w!=old.w||row.h!=old.h||
      row.x!=area.x+old.x||row.y!=area.y+old.y)return false;
  }
  return true;
 }
 public void Tick(SideGeo geo,ActivityRow[] rows,bool allowed){
  if(disposed)return;
  var now=clock.ElapsedMilliseconds;
  var prefs=PanelPrefs.Live;
  try{
   if(now<blockedUntil||rows==null||rows.Length==0||!Valid(geo,prefs,allowed)){Hide();return;}
   ActivityRow[] local=sent;
   var next=Unchanged(geo,rows)?area:Position(geo,rows,out local);
   if(next==null){Hide();return;}
   lastDemand=now;
   if(page==null)page=new CommunityPage(owner,next,"",test,false,true,"",true);
   if(page.Failed||page.surface==null||!OwnsSurface(page.surface.Handle))throw new InvalidOperationException("sidebar surface");
   bool moved=area==null||area.x!=next.x||area.y!=next.y||area.w!=next.w||area.h!=next.h||
    Math.Abs(area.scale-next.scale)>.0001||!SameRows(sent,local,false);
   bool changed=moved||revision!=PanelPrefs.Version||area.light!=next.light||area.accent!=next.accent||
    area.fill!=next.fill||area.beamQuotaTone!=next.beamQuotaTone||!SameRows(sent,local,true);
   if(moved&&(visible||waiting)){
    Conceal();waiting=false;area=null;sent=null;
   }
   if(!page.Layout(next))throw new InvalidOperationException("sidebar layout");
   if(!page.IsReady)return;
   var handle=page.surface.Handle;
   if(changed){
    if(generation!=0&&now-lastSend<ResendDelay)return;
    if(moved&&!Clip(handle,next,local))throw new InvalidOperationException("sidebar mask");
    generation=generation==int.MaxValue?1:generation+1;
    area=next;sent=local;revision=PanelPrefs.Version;waiting=true;lastSend=now;
    page.ShowSidebarBeam(area,prefs,local,generation);
   }
   if(!waiting)return;
   if(page.SidebarFrame!=generation){
    if(now-lastSend>=FrameTimeout)throw new InvalidOperationException("sidebar paint timeout");
    return;
   }
   // Never show the previous generation at new coordinates. Check the latest
   // geometry and menu state again after the asynchronous browser paint.
   if(!Valid(geo,prefs,allowed)||geo.CoversComposer(area)){Hide();return;}
   if(!visible&&!Sys.SetWindowPos(handle,IntPtr.Zero,area.x,area.y,area.w,area.h,ShowFlags))
    throw new InvalidOperationException("sidebar reveal");
   visible=true;waiting=false;
  }catch{
   Hide();Release();blockedUntil=now+RetryDelay;
  }
 }
 public void Dispose(){disposed=true;Release();}
}

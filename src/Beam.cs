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
 int revision=-1;
 bool running,visible;
 public CommunityPage Page{get{return page;}}
 public bool Visible{get{return visible;}}
 public Action ThemeHint;
 public BeamHost(IntPtr owner,bool isolated=false){this.owner=owner;test=isolated;}
 public static int Padding(PanelPrefs prefs){
  return Math.Max(6,(int)Math.Ceiling(4.4*prefs.beamThickness/100+1.6));
 }
 public static Spot Position(Spot s,PanelPrefs prefs){
  if(s==null||s.scale<.5||s.scale>4||s.frameW<150*s.scale||s.frameH<35*s.scale||
     s.frameX<0||s.frameY<0||s.frameX+s.frameW>s.cw+1||s.frameY+s.frameH>s.ch+1||
     s.x<s.frameX||s.y<s.frameY||s.x+s.w>s.frameX+s.frameW+1||s.y+s.h>s.frameY+s.frameH+1)return null;
  int outside=(int)Math.Round(Padding(prefs)*s.scale);
  return new Spot{x=s.frameX-outside,y=s.frameY-outside,w=s.frameW+2*outside,h=s.frameH+2*outside,
   cw=s.cw,ch=s.ch,scale=s.scale,light=s.light,fill=s.fill,accent=s.accent,titleKey=s.titleKey,corner=s.corner>0?s.corner:20};
 }
 // Keep the input and its buttons available even if a graphics driver loses alpha.
 // The visible edge also rejects hit testing at the HWND level.
 public static bool Clip(IntPtr handle,Spot box,int padding){
  int inset=(int)Math.Ceiling((padding+Math.Min(22,box.h/box.scale*.20))*box.scale);
  inset=Math.Max(2,Math.Min(inset,(box.h-4)/2));
  int corner=Math.Max(2,(int)Math.Round(2*(box.corner+padding)*box.scale)-2*inset);
  IntPtr outer=CreateRectRgn(0,0,box.w,box.h);
  IntPtr inner=CreateRoundRectRgn(inset,inset,box.w-inset+1,box.h-inset+1,corner,corner);
  try{
   if(outer==IntPtr.Zero||inner==IntPtr.Zero||CombineRgn(outer,outer,inner,4)<=1)return false;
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
  if(!allowed||!prefs.showActivity||!prefs.motion||!prefs.enabled||
     (!test&&(!Sys.Visible(owner)||Sys.GetForegroundWindow()!=owner))){Hide();return false;}
  if(!busy&&!visible){Hide();return false;}
  if(now<retry)return busy;
  Spot next=Position(spot,prefs);
  if(next==null){Hide();return busy;}
  if(area!=null&&area.titleKey!=next.titleKey)Hide();
  if(!busy&&!visible)return false;
  try{
   if(page==null){
    page=new CommunityPage(owner,next,"",test,false,true);
    page.ThemeHint=ThemeHint;
   }
   if(page.Failed||!page.Layout(next))throw new InvalidOperationException("beam surface");
   if(busy)lastUsed=now;
   if(!page.IsReady)return false;
   if(!busy&&hideAt!=0&&now>=hideAt){Hide();return false;}
   bool changed=area==null||!area.Same(next)||area.corner!=next.corner||area.light!=next.light||revision!=PanelPrefs.Version;
   if(changed||!visible||busy!=running){
    IntPtr h=page.surface.Handle;
    if((area==null||area.w!=next.w||area.h!=next.h||area.corner!=next.corner||area.scale!=next.scale||revision!=PanelPrefs.Version)&&
       !Clip(h,next,Padding(prefs)))throw new InvalidOperationException("beam clip");
    if((area==null||!visible||area.x!=next.x||area.y!=next.y||area.w!=next.w||area.h!=next.h)&&
       !Sys.SetWindowPos(h,below,next.x,next.y,next.w,next.h,0x10|0x40|0x200))throw new InvalidOperationException("beam position");
    page.ShowBeam(next,prefs,busy);
    if(!busy&&hideAt==0)hideAt=now+650;
    if(busy)hideAt=0;
    area=next;visible=true;running=busy;revision=PanelPrefs.Version;
   }
   return false;
  }catch{Release();retry=now+30000;return busy;}
 }
 public void Dispose(){Release();}
}

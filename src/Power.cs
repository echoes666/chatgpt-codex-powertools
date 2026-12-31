using System;
using System.IO;
using System.Collections.Generic;
using System.Diagnostics;
using System.Drawing;
using System.Drawing.Drawing2D;
using System.Drawing.Text;
using System.Drawing.Imaging;
using System.Linq;
using System.Text;
using System.Text.RegularExpressions;
using System.Security.Cryptography;
using System.Globalization;
using System.Runtime.InteropServices;
using System.Threading;
using System.Windows.Forms;
using System.Windows.Automation;
using System.Web.Script.Serialization;
using Rect=System.Windows.Rect;
using Pt=System.Drawing.Point;
using Timer=System.Windows.Forms.Timer;
using Path=System.IO.Path;

[assembly:System.Reflection.AssemblyVersion("1.4.2.0")]
[assembly:System.Reflection.AssemblyFileVersion("1.4.2.0")]
internal static class RuntimePath {
 public static readonly string Node=Resolve();
 static string Resolve(){
  var path=Path.Combine(AppDomain.CurrentDomain.BaseDirectory,"node-runtime.txt");
  if(File.Exists(path)&&new FileInfo(path).Length<4096){
   var candidate=File.ReadAllText(path,Encoding.UTF8).Trim();
   if(Regex.IsMatch(candidate,@"^[A-Za-z]:[\\/]")&&String.Equals(Path.GetFileName(candidate),"node.exe",StringComparison.OrdinalIgnoreCase)&&File.Exists(candidate))return Path.GetFullPath(candidate);
  }
  var fallback=Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ProgramFiles),"nodejs","node.exe");
  if(File.Exists(fallback))return fallback;
  throw new FileNotFoundException("Install a supported Node.js runtime and run install.ps1 again.");
 }
}
internal static class Sys {
 [StructLayout(LayoutKind.Sequential)] public struct Box {
  public int left,top,right,bottom;
  public int Width{get{return right-left;}} public int Height{get{return bottom-top;}}
 }
 [StructLayout(LayoutKind.Sequential,Pack=1)] public struct Blend {public byte Op,Flags,Alpha,PerPixel;}
 [DllImport("user32.dll")] public static extern bool IsWindow(IntPtr h);
 [DllImport("user32.dll")] public static extern bool IsIconic(IntPtr h);
 [DllImport("user32.dll")] public static extern bool IsWindowVisible(IntPtr h);
 [DllImport("user32.dll")] public static extern bool IsChild(IntPtr p,IntPtr c);
 [DllImport("user32.dll")] public static extern IntPtr GetParent(IntPtr h);
 [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
 [DllImport("user32.dll")] public static extern IntPtr WindowFromPoint(Pt p);
 [DllImport("user32.dll")] public static extern IntPtr GetAncestor(IntPtr h,int flag);
 [DllImport("user32.dll")] public static extern uint GetDpiForWindow(IntPtr h);
 [DllImport("user32.dll")] public static extern IntPtr SetThreadDpiAwarenessContext(IntPtr c);
 [DllImport("user32.dll")] public static extern IntPtr GetWindowDpiAwarenessContext(IntPtr h);
 [DllImport("user32.dll")] public static extern bool GetWindowRect(IntPtr h,out Box r);
 [DllImport("user32.dll")] public static extern bool GetClientRect(IntPtr h,out Box r);
 [DllImport("user32.dll")] public static extern bool ClientToScreen(IntPtr h,ref Pt pt);
 [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr h,out uint pid);
 [DllImport("user32.dll")] public static extern bool ShowWindow(IntPtr h,int n);
 [DllImport("user32.dll",SetLastError=true)] public static extern bool SetWindowPos(IntPtr h,IntPtr after,int x,int y,int w,int ht,uint flags);
 [DllImport("user32.dll")] public static extern IntPtr GetDC(IntPtr h);
 [DllImport("user32.dll")] public static extern int ReleaseDC(IntPtr h,IntPtr dc);
 [DllImport("gdi32.dll")] public static extern IntPtr CreateCompatibleDC(IntPtr dc);
 [DllImport("gdi32.dll")] public static extern bool DeleteDC(IntPtr dc);
 [DllImport("gdi32.dll")] public static extern bool DeleteObject(IntPtr ob);
 [DllImport("gdi32.dll")] public static extern IntPtr SelectObject(IntPtr dc,IntPtr ob);
 [DllImport("gdi32.dll")] public static extern uint GetPixel(IntPtr dc,int x,int y);
 [DllImport("gdi32.dll",SetLastError=true)] public static extern bool BitBlt(IntPtr dst,int x,int y,int w,int h,IntPtr src,int fromX,int fromY,uint flags);
 [DllImport("user32.dll")] public static extern IntPtr GetWindow(IntPtr h,uint relation);
 [DllImport("user32.dll",SetLastError=true)] public static extern bool SetLayeredWindowAttributes(IntPtr h,uint key,byte alpha,uint flags);
 [DllImport("user32.dll",CharSet=CharSet.Unicode)] public static extern IntPtr FindWindowEx(IntPtr parent,IntPtr after,string cls,string name);
 [DllImport("user32.dll",SetLastError=true)] public static extern bool UpdateLayeredWindow(IntPtr h,IntPtr dst,ref Pt pt,ref Size size,IntPtr src,ref Pt zero,int key,ref Blend blend,int mode);
 [DllImport("user32.dll",CharSet=CharSet.Unicode)] public static extern int GetClassName(IntPtr h,StringBuilder b,int size);
 [DllImport("user32.dll")] public static extern int GetWindowLong(IntPtr hwnd,int index);
 [DllImport("dwmapi.dll")] public static extern int DwmGetWindowAttribute(IntPtr hwnd,int attr,out int value,int size);
 public static bool Visible(IntPtr h){
  if(!IsWindow(h)||!IsWindowVisible(h)||IsIconic(h))return false;
  int cloaked=0;DwmGetWindowAttribute(h,14,out cloaked,4);return cloaked==0;
 }
 public static Pt Origin(IntPtr h){Pt p=Pt.Empty;ClientToScreen(h,ref p);return p;}
 public static string Kind(IntPtr h){var s=new StringBuilder(128);GetClassName(h,s,128);return s.ToString();}
 public static bool OnHost(IntPtr host,int x,int y){var w=WindowFromPoint(new Pt(x,y));return w==host||GetAncestor(w,2)==host;}
 // Read only native control surfaces, never one of our own layered children.
 public static Color NativePixel(IntPtr host,int x,int y){
  if(GetForegroundWindow()!=host)return Color.Empty;
  var w=WindowFromPoint(new Pt(x,y));
  if(w==IntPtr.Zero||(w!=host&&GetAncestor(w,2)!=host))return Color.Empty;
  uint owner,under;
  GetWindowThreadProcessId(host,out owner);GetWindowThreadProcessId(w,out under);
  if(owner==0||under!=owner)return Color.Empty;
  return Sample(host,x,y,Color.Empty);
 }
 public static Color Sample(IntPtr host,int x,int y,Color fallback){
  if(!OnHost(host,x,y))return fallback;
  var dc=GetDC(IntPtr.Zero);
  try{uint pix=GetPixel(dc,x,y);return pix==0xffffffff?fallback:Color.FromArgb((int)(pix&255),(int)((pix>>8)&255),(int)((pix>>16)&255));}
  finally{ReleaseDC(IntPtr.Zero,dc);}
 }
 public static IntPtr FindHost(){
  var list=new List<IntPtr>();
  foreach(var p in Process.GetProcessesByName("ChatGPT")){
   using(p)try{
    var h=p.MainWindowHandle;
    if(h==IntPtr.Zero||Kind(h)!="Chrome_WidgetWin_1")continue;
    string file=p.MainModule.FileName;
    if(!Regex.IsMatch(file,@"\\WindowsApps\\OpenAI\.Codex_[^\\]+__2p2nqsd0c76g0\\app\\ChatGPT\.exe$",RegexOptions.IgnoreCase))continue;
    list.Add(h);
   }catch{}
  }
  if(list.Count==1)return list[0];
  return list.Contains(GetForegroundWindow())?GetForegroundWindow():IntPtr.Zero;
 }
}

internal class Values {
 public Dictionary<string,object> session{get;set;}
 public bool busy{get;set;}
 public long? reasoning{get;set;} public string asOf{get;set;}
 public string error{get;set;}
 public bool ok{get;set;} public long total{get;set;} public double? hit{get;set;} public double? speed{get;set;}
 public long? input{get;set;} public long? output{get;set;} public long? cached{get;set;} public int requests{get;set;}
 public string mode{get;set;} public int missing{get;set;} public int damaged{get;set;}
}
internal sealed class Spot {
 public int x,y,w,h,cw,ch,leftBoundary,rightBoundary,rowY,rowH;
 public int frameX,frameY,frameW,frameH;
 public double corner;
 public bool frameCovered;
 public Color accent=Color.Empty;
 public int swatchX,swatchY;
 public double scale;
 public string titleKey;
 public bool light;public Color fill=Color.FromArgb(54,54,54);
 public Spot Copy(){return (Spot)MemberwiseClone();}
 public bool Same(Spot o){return o!=null&&x==o.x&&y==o.y&&w==o.w&&h==o.h&&Math.Abs(scale-o.scale)<.0001&&titleKey==o.titleKey&&fill.ToArgb()==o.fill.ToArgb()&&accent.ToArgb()==o.accent.ToArgb();}
}
internal static class Locate {
 // UI Automation rounds fractional edges independently. Snap a one-pixel discrepancy
 // to the monitor's DPI, but respect intentional zoom inside the desktop application.
 public static double ScaleFor(double measured,uint dpi){
  double monitor=dpi/96.0;
  if(dpi>=72&&dpi<=480&&Math.Abs(measured-28*monitor)<=1.01)return monitor;
  return measured/28.0;
 }
 public static string Digest(string name){
  if(String.IsNullOrWhiteSpace(name))return "";
  var n=Regex.Replace(name.Trim(),@"\s+"," ");
  using(var sha=SHA256.Create())return BitConverter.ToString(sha.ComputeHash(Encoding.UTF8.GetBytes(n))).Replace("-","").ToLowerInvariant();
 }
 static readonly TreeWalker tw=TreeWalker.RawViewWalker;
 static readonly PropertyCondition edit= new PropertyCondition(AutomationElement.ControlTypeProperty,ControlType.Edit);
 static readonly Condition doc=new AndCondition(new PropertyCondition(AutomationElement.ControlTypeProperty,ControlType.Document),new NotCondition(new PropertyCondition(AutomationElement.NameProperty,"Powertools · Codex")));
 static readonly PropertyCondition menu= new PropertyCondition(AutomationElement.ControlTypeProperty,ControlType.Menu);
 static bool In(Rect a,Rect b){return !a.IsEmpty&&!b.IsEmpty&&a.Left>=b.Left-4&&a.Top>=b.Top-4&&a.Right<=b.Right+4&&a.Bottom<=b.Bottom+4;}
 public static Spot Run(IntPtr host,Color light,bool probe=false){
  bool parked=probe&&Sys.IsIconic(host);
  if(!parked&&!Sys.Visible(host))return null;
  Sys.Box client;if(!Sys.GetClientRect(host,out client))return null;
  Pt origin=Sys.Origin(host);
  var window=AutomationElement.FromHandle(host);
  var page=window.FindFirst(TreeScope.Descendants,doc);
  if(page==null)return null;
  var bound=page.Current.BoundingRectangle;
  string key=Digest(page.Current.Name);
  if(key.Length!=64||bound.IsEmpty)return null;
  if(parked){origin=new Pt((int)bound.Left,(int)bound.Top);client.left=client.top=0;client.right=(int)bound.Width;client.bottom=(int)bound.Height;}
  var all=page.FindAll(TreeScope.Descendants,edit);
  List<Spot> results=new List<Spot>();
  foreach(AutomationElement a in all){
   var e=a.Current;
   if(!e.ClassName.Contains("ProseMirror")||e.BoundingRectangle.IsEmpty||!In(e.BoundingRectangle,bound)||e.BoundingRectangle.Width<200)continue;
   var p=tw.GetParent(a);
   for(int level=0;level<3&&p!=null;level++,p=tw.GetParent(p)){
    var box=p.Current.BoundingRectangle;
    if(box.IsEmpty||box.Height>bound.Height*.82)break;
    var slots=new List<Rect>();var buttons=new List<Rect>();
    AutomationElement action=null;double far=Double.NegativeInfinity;
    var c=tw.GetFirstChild(p);
    for(int j=0;j<36&&c!=null;j++,c=tw.GetNextSibling(c)){
     var cc=c.Current;var b=cc.BoundingRectangle;
     if(b.IsEmpty||!In(b,box)||b.Top<e.BoundingRectangle.Bottom-3||b.Width<3||b.Height<5)continue;
     if(b.Width>box.Width*.85)continue;
     slots.Add(b);if(cc.ControlType==ControlType.Button){
      buttons.Add(b);
      if(b.Right>far){far=b.Right;action=c;}
     }
    }
    if(buttons.Count<3)continue;
    Rect last=buttons.OrderByDescending(b=>b.Right).First();
    double mid=last.Top+last.Height/2,scale=ScaleFor(last.Height,Sys.GetDpiForWindow(host));
    if(scale<0.55||scale>4.0)continue;
    var row=slots.Where(b=>b.Top<=mid+1&&b.Bottom>=mid-1).OrderBy(b=>b.Left).ToArray();
    if(row.Length<3||row[0].Left>box.Left+box.Width*.28||last.Right<box.Right-box.Width*.17)continue;
    double gap=0,edgeLeft=0,edgeRight=0,right=row[0].Right;
    for(int j=1;j<row.Length;j++){
     if(row[j].Left-right>gap){gap=row[j].Left-right;edgeLeft=right;edgeRight=row[j].Left;}
     right=Math.Max(right,row[j].Right);
    }
    Spot spot=Layout(edgeLeft-origin.X,edgeRight-origin.X,mid-origin.Y,last.Height,scale,client.Width,client.Height);
    if(spot==null)break;
    // The nearest container holding both the editor and the action buttons is
    // the actual composer, including its padding and any additional lines.
    spot.frameX=(int)Math.Round(box.Left)-origin.X;spot.frameY=(int)Math.Round(box.Top)-origin.Y;
    spot.frameW=(int)Math.Round(box.Right)-origin.X-spot.frameX;
    spot.frameH=(int)Math.Round(box.Bottom)-origin.Y-spot.frameY;
    spot.corner=Math.Min(21.5,box.Height/(2*scale));
    spot.titleKey=key;
    // Use the solid upper-left quadrant of the send/stop button. The icon
    // occupies its center and the animation is clipped out of this quadrant.
    if(action!=null&&last.Height>0&&Math.Abs(last.Width/last.Height-1)<.18&&
       box.Right-last.Right<20*scale&&box.Bottom-last.Bottom<20*scale){
     var button=action.Current;
     if(button.IsEnabled&&!button.IsOffscreen&&Regex.IsMatch(button.Name??"",@"^(?:发送|停止|提交|中止|Send\b|Stop\b|Submit\b)",RegexOptions.IgnoreCase)){
      spot.swatchX=(int)Math.Round(last.Left+.20*last.Width)-origin.X;
      spot.swatchY=(int)Math.Round(last.Top+.32*last.Height)-origin.Y;
     }
    }
    results.Add(spot);break;
   }
  }
  if(results.Count==0)return null;
  // The document title identifies the main thread, never assume the side chat is identical.
  var pick=results.OrderBy(s=>s.x).First();
  var place=new Rect(origin.X+pick.x,origin.Y+pick.y,pick.w,pick.h);
  var frameBox=new Rect(origin.X+pick.frameX,origin.Y+pick.frameY,pick.frameW,pick.frameH);
  foreach(AutomationElement m in page.FindAll(TreeScope.Descendants,menu)){
   Rect b=m.Current.BoundingRectangle;if(!b.IsEmpty&&b.IntersectsWith(place))return null;
   if(!b.IsEmpty&&b.IntersectsWith(frameBox))pick.frameCovered=true;
  }
  if((!parked&&(!Sys.Visible(host)||Sys.Origin(host)!=origin))||key!=Digest(page.Current.Name))return null;
  pick.fill=light;
  pick.light=BeamPalette.IsLight(pick.fill);
  return parked?pick:SampleAppearance(host,pick,origin,false);
 }
 // On a theme notification recheck just the previously validated native gap.
 // A notification is only a hint: the application can override the OS theme.
 public static Spot SampleAppearance(IntPtr host,Spot spot,Pt origin,bool quick){
  if(spot.frameCovered||Sys.GetForegroundWindow()!=host)return spot;
  int gapLeft=spot.x+spot.w,gapRight=spot.rightBoundary;
  if(gapRight-gapLeft<2)return spot;
  var fill=Sys.NativePixel(host,origin.X+(gapLeft+gapRight)/2,origin.Y+spot.y+spot.h/2-(int)Math.Round(4*spot.scale));
  if(quick&&(fill.IsEmpty||fill.ToArgb()==spot.fill.ToArgb()))return spot;
  var pick=quick?spot.Copy():spot;
  if(!fill.IsEmpty)pick.fill=fill;
  pick.light=BeamPalette.IsLight(pick.fill);
  if(quick&&pick.light!=spot.light)pick.accent=Color.Empty;
  if(BeamPalette.Inside(pick)){
   var x=origin.X+pick.swatchX;var y=origin.Y+pick.swatchY;
   var accent=BeamPalette.Swatch(Sys.NativePixel(host,x-1,y),Sys.NativePixel(host,x,y),Sys.NativePixel(host,x+1,y),pick.fill);
   if(!accent.IsEmpty)pick.accent=accent;
  }
  return pick;
 }
 public static Spot Layout(double left,double right,double mid,double rowHeight,double scale,int cw,int ch){
  int pad=(int)Math.Ceiling((right-left<164*scale?4:7)*scale),r=(int)Math.Floor(right)-pad,l=(int)Math.Ceiling(left)+pad;
  int maxSpan=PanelPrefs.Live.icons?(PanelPrefs.Live.speed?82:58):(PanelPrefs.Live.speed?234:159);
  int width=Math.Min((int)Math.Ceiling(maxSpan*scale),r-l);
  int height=Math.Min((int)Math.Round(rowHeight),(int)Math.Round(24*scale));
  if(width<Math.Ceiling((PanelPrefs.Live.icons?maxSpan:82)*scale)||height<16)return null;
  int x=r-width,y=(int)Math.Round(mid-height*.5);
  if(x<0||x+width>cw||y<0||y+height>ch)return null;
  return new Spot{x=x,y=y,w=width,h=height,scale=scale,cw=cw,ch=ch,leftBoundary=(int)Math.Ceiling(left),rightBoundary=(int)Math.Floor(right),rowY=(int)Math.Floor(mid-rowHeight/2),rowH=(int)Math.Round(rowHeight)};
 }
}

internal static class Numbers {
 public static readonly CultureInfo inv=CultureInfo.InvariantCulture;
 public static string Abbrev(long n,bool shortForm){
  if(n>=1000000000L)return (n/1000000000.0).ToString(shortForm?"0.#":"0.##",inv)+"B";
  if(n>=1000000L)return (n/1000000.0).ToString(shortForm?"0.#":"0.##",inv)+"M";
  if(n>=1000)return (n/1000.0).ToString("0.#",inv)+"k";
  return n.ToString(inv);
 }
 public static string[] Text(Values v,bool shortForm){
  string prefix=v.missing+v.damaged>0?"~":"";
  string tok=prefix+Abbrev(v.total,shortForm);
  string hit=v.hit.HasValue?v.hit.Value.ToString("0.0",inv)+"%":"—";
  string speed=v.speed.HasValue?(v.mode=="estimated"?"≈":"")+v.speed.Value.ToString("0.0",inv):"—";
  return new[]{tok,hit,speed+(shortForm?" t/s":" tok/s")};
 }
}
internal sealed class Reader : IDisposable {
 Process child;
 readonly JavaScriptSerializer json=new JavaScriptSerializer();
 public Reader(){
  var exe=RuntimePath.Node;
  var info=new ProcessStartInfo(exe,"--no-warnings \"meter.mjs\" --inline"){
   WorkingDirectory=AppDomain.CurrentDomain.BaseDirectory,UseShellExecute=false,CreateNoWindow=true,WindowStyle=ProcessWindowStyle.Hidden,
   RedirectStandardInput=true,RedirectStandardOutput=true,RedirectStandardError=true,StandardOutputEncoding=new UTF8Encoding(false)
  };
  foreach(var k in new[]{"NODE_OPTIONS","NODE_PATH","NODE_DEBUG","NODE_COMPILE_CACHE","NODE_V8_COVERAGE","CODEX_THREAD_ID"})info.EnvironmentVariables.Remove(k);
  child=Process.Start(info);child.StandardInput.AutoFlush=true;
  child.ErrorDataReceived+=(sender,e)=>{};child.BeginErrorReadLine();
 }
 public int Id{get{return child.Id;}}
 public Values Read(string hash){return ReadMode(hash,false);}
 public Values ReadMode(string hash,bool agents){
  child.StandardInput.WriteLine((agents?"detail:":"view:")+hash);
  var pending=child.StandardOutput.ReadLineAsync();
  if(!pending.Wait(10000)||String.IsNullOrEmpty(pending.Result))throw new IOException("no metrics");
  return json.Deserialize<Values>(pending.Result);
 }
 public void Dispose(){
  try{if(child!=null&&!child.HasExited){child.StandardInput.WriteLine("quit");child.StandardInput.Close();if(!child.WaitForExit(1800)&&!child.HasExited)child.Kill();}}
  catch{}finally{if(child!=null)child.Dispose();child=null;}
 }
}

internal sealed class Strip: NativeWindow,IDisposable {
 public static readonly int route=1;
 public Action<int,int> Tap;
 Bitmap opaque;
 ActivityLine activity;
 const int WS_CHILD=0x40000000,WS_DISABLED=0x08000000,WS_CLIPSIBLINGS=0x04000000;
 const int WS_EX_LAYERED=0x80000,WS_EX_NOACTIVATE=0x8000000,WS_EX_NOPARENTNOTIFY=4,WS_EX_TRANSPARENT=32;
 readonly IntPtr host;
 readonly bool passThrough;
 public Strip(IntPtr parent,string caption="Codex 用量条",bool hasChildren=false):this(parent,caption,hasChildren,false){}
 public Strip(IntPtr parent,string caption,bool hasChildren,bool passthrough){
  passThrough=passthrough;
  host=parent;
  Sys.SetThreadDpiAwarenessContext(Sys.GetWindowDpiAwarenessContext(host));
  var container=host;
  if(container==IntPtr.Zero)throw new InvalidOperationException("no renderer");
  var cp=new CreateParams{Caption=caption,ClassName=null,ClassStyle=0,Parent=container,Width=1,Height=1,X=0,Y=0,
   Style=WS_CHILD|WS_CLIPSIBLINGS|(hasChildren?0x02000000:0),ExStyle=(hasChildren?0:WS_EX_NOACTIVATE)|WS_EX_NOPARENTNOTIFY|WS_EX_LAYERED};
  if(passThrough){
   cp.Style=WS_CHILD|WS_CLIPSIBLINGS|WS_DISABLED;
   cp.ExStyle=WS_EX_NOACTIVATE|WS_EX_TRANSPARENT|WS_EX_NOPARENTNOTIFY|0x00200000;
  }
  CreateHandle(cp);
  if(!Sys.IsChild(host,Handle)||Sys.GetParent(Handle)!=container){Dispose();throw new InvalidOperationException("child");}
  if(!passThrough&&!Sys.SetLayeredWindowAttributes(Handle,0,255,2))throw new System.ComponentModel.Win32Exception(Marshal.GetLastWin32Error());
 }
 protected override void WndProc(ref Message m){
  if(m.Msg==0xf&&opaque!=null){
   base.WndProc(ref m);PaintBar();return;
  }
  if(m.Msg==0x84){m.Result=new IntPtr(passThrough?-1:1);return;}
  if(m.Msg==0x201){long xy=m.LParam.ToInt64();if(Tap!=null)Tap((int)(xy&0xffff),(int)((xy>>16)&0xffff));return;}
  if(m.Msg==0x21){m.Result=new IntPtr(3);return;}
  if(m.Msg==0x14){m.Result=new IntPtr(1);return;}
  if(m.Msg==0x10){Hide();return;}
  base.WndProc(ref m);
 }
 void PaintBar(){
  using(var g=Graphics.FromHwnd(Handle)){
   g.DrawImageUnscaled(opaque,0,0);if(activity!=null)activity.Paint(g);
  }
 }
 void DropLight(){if(activity!=null){activity.Dispose();activity=null;}}
 void DrawBand(Bitmap tile,int x,int y){
  if(Handle==IntPtr.Zero||!Sys.IsWindowVisible(Handle)||Sys.GetForegroundWindow()!=host){DropLight();return;}
  try{using(var g=Graphics.FromHwnd(Handle))g.DrawImageUnscaled(tile,x,y);}catch{DropLight();}
 }
 public void SetLight(Spot s,bool active){
  if(!active){
   if(activity!=null){DropLight();if(opaque!=null&&Sys.IsWindowVisible(Handle))PaintBar();}
   return;
  }
  if(activity!=null&&activity.Matches(s))return;
  DropLight();activity=new ActivityLine(s,DrawBand);activity.Start();
 }
 public void Hide(){DropLight();if(Handle!=IntPtr.Zero&&Sys.IsWindowVisible(Handle))Sys.ShowWindow(Handle,0);}
 public bool Display(Spot s,Bitmap bmp,bool parked=false){
  if((!Sys.Visible(host)&&!(parked&&Sys.IsIconic(host)))||!Sys.IsWindow(Handle))return false;
  {
   if(opaque!=null)opaque.Dispose();
   opaque=new Bitmap(s.w,s.h,PixelFormat.Format32bppRgb);
   if(bmp.Width!=s.w||bmp.Height!=s.h){Hide();return false;}
   using(var g=Graphics.FromImage(opaque)){g.Clear(s.fill);g.DrawImageUnscaled(bmp,0,0);}
   if(!Sys.SetWindowPos(Handle,IntPtr.Zero,s.x,s.y,s.w,s.h,0x10|0x40|0x200))return false;
   if(activity!=null&&!activity.Matches(s))DropLight();
   PaintBar();
   Sys.Box rect;var origin=Sys.Origin(host);Sys.GetWindowRect(Handle,out rect);
   if(Math.Abs(rect.left-origin.X-s.x)>2||Math.Abs(rect.top-origin.Y-s.y)>2||rect.Width!=s.w||rect.Height!=s.h){Hide();return false;}
   return true;
  }
 }
 public void Dispose(){DropLight();if(Handle!=IntPtr.Zero){Hide();DestroyHandle();}if(opaque!=null){opaque.Dispose();opaque=null;}}
}

internal sealed class Packet {
 public SideGeo nav;
 public Spot spot;
 public Values data;
 public long arrived;
 public string status;
}
internal sealed class BarApp : IDisposable {
 IntPtr host;
 readonly EventWaitHandle quit;
 readonly Timer ticker=new Timer{Interval=58};
 readonly PanelHost panels;
 readonly BeamHost beam;
 readonly Sidebar sidebar;
 Color navFill=Color.FromArgb(32,32,32);
 readonly ManualResetEvent stop=new ManualResetEvent(false);
 readonly Thread watch;
 readonly Stopwatch time=Stopwatch.StartNew();
 long themeUntil;
 bool themeSubscribed;
 Packet quickBase,quickResult;
 volatile Packet frame;
 Packet displayed;
 Strip bar;
 int barPrefs=-1;
 uint pid;
 public int exit=0;
 public BarApp(IntPtr h){
  quit=new EventWaitHandle(false,EventResetMode.ManualReset,@"Local\CodexMeterBar_Inline_1_stop");
  host=h;panels=new PanelHost(h);beam=new BeamHost(h);sidebar=new Sidebar(h);Sys.GetWindowThreadProcessId(h,out pid);
  beam.ThemeHint=CheckAppearance;
  try{Microsoft.Win32.SystemEvents.UserPreferenceChanged+=AppearanceChanged;themeSubscribed=true;}catch{}
  Sys.SetThreadDpiAwarenessContext(Sys.GetWindowDpiAwarenessContext(host));
  watch=new Thread(MainRead){Name="Codex usage layout",IsBackground=true};
  watch.SetApartmentState(ApartmentState.MTA);watch.Start();
  ticker.Tick+=OnTick;ticker.Start();
 }
 void AppearanceChanged(object sender,Microsoft.Win32.UserPreferenceChangedEventArgs e){CheckAppearance();}
 void CheckAppearance(){Interlocked.Exchange(ref themeUntil,time.ElapsedMilliseconds+2000);}
 Packet RefreshPalette(Packet current,long now){
  if(now>=Interlocked.Read(ref themeUntil)||current.spot.frameCovered||sidebar.ProtectPopup||
     now-current.arrived>850||Sys.GetForegroundWindow()!=host){
   quickBase=quickResult=null;return current;
  }
  if(!Object.ReferenceEquals(quickBase,current)){quickBase=current;quickResult=current;}
  var updated=Locate.SampleAppearance(host,quickResult.spot,Sys.Origin(host),true);
  if(updated!=quickResult.spot)quickResult=new Packet{nav=current.nav,arrived=current.arrived,status=current.status,spot=updated,data=current.data};
  return quickResult;
 }
 void MainRead(){
  Reader worker=null;string lastKey=null;bool hadAgents=false,navPosted=false;int warmTicks=0;
  long lastAt=-3000;Values latest=null;Color light=Color.FromArgb(54,54,54),lastAccent=Color.Empty;
  try{
   Sys.SetThreadDpiAwarenessContext(Sys.GetWindowDpiAwarenessContext(host));
   while(!stop.WaitOne(0)){
    Packet p=new Packet();p.status="host-hidden";
    try{
     if(Sys.Visible(host)){
      try{p.nav=SideGeo.Read(host,navFill,false);if(p.nav!=null)navFill=p.nav.button.fill;}catch{}
      if(!navPosted&&p.nav!=null){frame=new Packet{nav=p.nav,status="loading",arrived=time.ElapsedMilliseconds};navPosted=true;}
      p.status="no-composer";
      var s=Locate.Run(host,light,false);p.spot=s;
      if(s!=null){
       if(s.titleKey!=lastKey||BeamPalette.IsLight(light)!=s.light)lastAccent=Color.Empty;
       if(s.accent.IsEmpty)s.accent=lastAccent;
       else lastAccent=s.accent;
       light=s.fill;p.status="unmatched";
       bool needAgents=panels.WantsDetails; if(s.titleKey!=lastKey||latest==null||time.ElapsedMilliseconds-lastAt>=1050||(needAgents&&!hadAgents)){
        if(lastKey!=null&&lastKey!=s.titleKey)frame=new Packet{status="changing"};
        if(worker==null)worker=new Reader();
        latest=worker.ReadMode(s.titleKey,needAgents);hadAgents=needAgents;lastKey=s.titleKey;lastAt=time.ElapsedMilliseconds;
       }
       p.data=latest;
       if(latest!=null&&!latest.ok)p.status="unmatched-"+latest.error;
       if(latest!=null&&latest.ok)p.status="ready";
      }
     }
    }catch(Exception err){
     p.status="read-"+err.GetType().Name;p.data=null;
     if(err is IOException||err is InvalidOperationException){if(worker!=null)worker.Dispose();worker=null;latest=null;}
    }
    p.arrived=time.ElapsedMilliseconds;frame=p;
    if(!Sys.Visible(host)){navPosted=false;warmTicks=0;}
    if(stop.WaitOne(Sys.Visible(host)?(warmTicks++<3?175:latest!=null&&latest.busy&&Sys.GetForegroundWindow()==host?285:540):850))break;
   }
  }finally{if(worker!=null)worker.Dispose();}
 }
 void StopWith(int status){exit=status;ticker.Stop();Application.ExitThread();}
 void OnTick(object sender,EventArgs e){
  try{
   var p=frame;long now=time.ElapsedMilliseconds;
   uint currentPid;Sys.GetWindowThreadProcessId(host,out currentPid);
   if(quit.WaitOne(0)||!Sys.IsWindow(host)||currentPid!=pid){StopWith(0);return;}
   {
    bool dashboard=false;
    try{dashboard=sidebar.Tick(p!=null&&now-p.arrived<6000?p.nav:null);}catch{sidebar.Hide();}
    if(dashboard||sidebar.Reserved){if(bar!=null)bar.Hide();beam.Hide();panels.Dismiss();displayed=null;return;}
   }
   Sys.Box client;

   if(!PanelPrefs.Live.enabled||p==null||p.status!="ready"||now-p.arrived>5000||(!Sys.Visible(host)||!Sys.GetClientRect(host,out client)||client.Width!=p.spot.cw||client.Height!=p.spot.ch)){
    if(bar!=null)bar.Hide();beam.Hide();panels.Dismiss();displayed=null;return;
   }
   p=RefreshPalette(p,now);
   bool redraw=barPrefs!=PanelPrefs.Version;
   if(!Object.ReferenceEquals(p,displayed)||redraw){
    var s=p.spot;var d=p.data;
    if(bar==null||!Sys.IsWindow(bar.Handle)){
     bar=new Strip(host);panels.Attach(bar);
    }
    if(redraw||displayed==null||!s.Same(displayed.spot)||!Object.ReferenceEquals(displayed.data,d)||!Sys.IsWindowVisible(bar.Handle)){
     barPrefs=PanelPrefs.Version;
     using(var b=Rich.Toolbar(s,d))if(!bar.Display(s,b)){bar.Hide();beam.Hide();panels.Dismiss();return;}
    }
    displayed=p;
   }
   if(bar!=null)bar.SetLight(p.spot,beam.Tick(p.spot,p.data.busy,!sidebar.ProtectPopup&&!p.spot.frameCovered,bar.Handle));
   if(sidebar.ProtectPopup)panels.Dismiss();else panels.Tick(p.spot,p.data);
  }catch{
   if(bar!=null)bar.Hide();beam.Hide();panels.Dismiss();displayed=null;
  }
 }
 public void Dispose(){
  if(themeSubscribed)Microsoft.Win32.SystemEvents.UserPreferenceChanged-=AppearanceChanged;
  ticker.Stop();ticker.Dispose();quit.Dispose();stop.Set();beam.Dispose();sidebar.Dispose();panels.Dispose();if(bar!=null)bar.Dispose();
  if(watch.Join(2000))stop.Dispose();
 }
}

internal static class Program {
 [STAThread]
 static int Main(string[] args){
  try{
   bool own;string name=@"Local\CodexMeterBar_Inline_1";
   if(args.Contains("--stop")){EventWaitHandle stop;if(EventWaitHandle.TryOpenExisting(name+"_stop",out stop)){using(stop)stop.Set();}return 0;}
   {
    IntPtr h=Sys.FindHost();
    if((h==IntPtr.Zero||!Sys.Visible(h)||Sys.GetForegroundWindow()!=h)&&args.Contains("--open-app")){
     var explorer=Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.Windows),"explorer.exe");
     var start=new ProcessStartInfo(explorer,@"shell:AppsFolder\OpenAI.Codex_2p2nqsd0c76g0!App"){
      UseShellExecute=false,CreateNoWindow=true,WorkingDirectory=AppDomain.CurrentDomain.BaseDirectory};
     Process.Start(start);
     for(int n=0;n<70&&h==IntPtr.Zero;n++){Thread.Sleep(n<12?120:500);h=Sys.FindHost();}
    }
    if(h==IntPtr.Zero&&args.Contains("--attach"))for(int n=0;n<57&&h==IntPtr.Zero;n++){Thread.Sleep(n<10?130:400);h=Sys.FindHost();}
    if(h==IntPtr.Zero)return 2;
    using(var gate=new Mutex(true,name,out own)){
    if(!own)return 0;
    using(var service=new BarApp(h)){Application.Run();return service.exit;}}
   }
  }catch{
   return 1;
  }
 }
}

using System;
using System.Runtime.InteropServices;
using System.Drawing;
using System.Windows.Forms;

// One per desktop window, shared by all three triggers. A hidden warm renderer is
// retained briefly when moving between the chart and the labels, then released.
internal sealed class PanelHost : IDisposable {
 [DllImport("user32.dll")] static extern bool GetCursorPos(out Point pt);
 [DllImport("gdi32.dll")] static extern IntPtr CreateRoundRectRgn(int left,int top,int right,int bottom,int w,int h);
 [DllImport("user32.dll")] static extern int SetWindowRgn(IntPtr hwnd,IntPtr region,bool redraw);
 readonly IntPtr host;
 CommunityPage page;
 Spot bar,bounds;
 Values sent;
 long entered,lastInside,lastNear,lastFailed;
 string title;
 bool pinned,blocked,requested,activated;
 int epoch,revision=-1;
 public volatile bool WantsDetails;
 static long Now{get{return DateTime.UtcNow.Ticks/TimeSpan.TicksPerMillisecond;}}
 public PanelHost(IntPtr parent){host=parent;}
 public void Attach(Strip s){s.Tap=Tap;}
 // Kept for callers using the earlier hit-test API. Every column now opens statistics.
 public static bool HitsProject(Spot s,int x,int y){return false;}
 void Tap(int x,int y){
  if(pinned&&requested){Dismiss();return;}
  pinned=true;requested=true;blocked=false;lastInside=lastNear=Now;
 }
 static bool In(Spot s,int x,int y,int p){
  return s!=null&&x>=s.x-p&&x<s.x+s.w+p&&y>=s.y-p&&y<s.y+s.h+p;
 }
 public static Spot Position(Spot s){return Place(s,400,s.scale);}
 public static Spot Place(Spot s,int cssHeight,double scale){
  double z=scale>.5?scale:s.scale;
  int pad=Math.Max(5,(int)Math.Round(6*z));
  int w=Math.Min(s.cw-pad*2,(int)Math.Round(288*z));
  int height=Math.Min(s.y-2*pad,Math.Min((int)(s.ch*.80),(int)Math.Ceiling(cssHeight*z)));
  if(w<160||height<70)return null;
  int x=Math.Max(pad,Math.Min(s.cw-w-pad,s.x+s.w-w));
  return new Spot{x=x,y=s.y-height-pad,w=w,h=height,cw=s.cw,ch=s.ch,scale=z,light=s.light,fill=s.fill,titleKey=s.titleKey};
 }
 void Release(){
  if(page!=null){var old=page;page=null;old.Dispose();}
  activated=false;sent=null;bounds=null;
 }
 public void Dismiss(){
  if(requested||activated){
   if(page!=null&&!page.Failed)try{page.DismissStats();}catch{Release();}
   epoch++;
  }
  activated=requested=pinned=WantsDetails=false;sent=null;bounds=null;entered=0;blocked=true;
  if(Now-lastNear>30000)Release();
 }
 public void Idle(){if(page!=null&&Now-lastNear>30000)Release();}
 public void Tick(Spot s,Values v){
  long now=Now;
  if(title!=s.titleKey){Dismiss();title=s.titleKey;blocked=false;}
  bar=s;
  Point pt;
  if(Sys.GetForegroundWindow()!=host||!GetCursorPos(out pt)||!Sys.Visible(host)){
   if(requested||activated)Dismiss();
   Idle();return;
  }
  Point origin=Sys.Origin(host);int x=pt.X-origin.X,y=pt.Y-origin.Y;
  bool on=In(s,x,y,0),over=In(bounds,x,y,3);
  bool near=In(s,x,y,(int)(s.scale*45));
  if((near||over)&&!Sys.OnHost(host,pt.X,pt.Y)){Dismiss();return;}
  if(!on){blocked=false;entered=0;}
  if(on&&!blocked){
   if(entered==0)entered=now;
   lastInside=now;if(now-entered>=160)requested=true;
  }else if(over)lastInside=now;
  else if(requested&&now-lastInside>(pinned?1050:360)){Dismiss();return;}
  if(near||requested)lastNear=now;
  if(!near&&!requested){Idle();return;}
  if(page!=null&&(page.Failed||page.CloseRequested)){
   if(page.Failed){lastFailed=now;Release();}
   Dismiss();return;
  }
  var target=Position(s);if(target==null){Dismiss();return;}
  if(page==null){
   if(now-lastFailed<2500)return;
   try{page=new CommunityPage(host,target,"",false,true);page.StatsChanged=FitToContent;}catch{lastFailed=now;Release();return;}
  }
  WantsDetails=requested&&PanelPrefs.Live.subagentTelemetry;
  if(!requested)return;
  if(!page.IsReady){if(!page.Layout(target)){Release();lastFailed=now;}return;}
  if(!activated||revision!=PanelPrefs.Version){
   page.PrepareStats(s.light);revision=PanelPrefs.Version;activated=true;sent=null;
  }
  if(!Object.ReferenceEquals(sent,v)&&v.session!=null){page.Sample(v.session,epoch);sent=v;}
  ShowAt(s);
 }
 void FitToContent(){
  if(page==null||!requested||!activated||bar==null||page.Failed||page.CloseRequested)return;
  if(!Sys.Visible(host)||Sys.GetForegroundWindow()!=host){Dismiss();return;}
  try{ShowAt(bar);}catch{Dismiss();Release();}
 }
 void ShowAt(Spot s){
  if(!page.SessionPainted||page.StatsHeight<1)return;
  var next=Place(s,page.StatsHeight,page.StatsScale);
  if(next==null||!page.Layout(next)){Dismiss();Release();return;}
  if(!next.Same(bounds)||!Sys.IsWindowVisible(page.surface.Handle)){
   int diameter=Math.Max(8,(int)Math.Round(24*next.scale));
   var r=CreateRoundRectRgn(0,0,next.w+1,next.h+1,diameter,diameter);
   if(r!=IntPtr.Zero&&SetWindowRgn(page.surface.Handle,r,false)==0)Sys.DeleteObject(r);
   if(!Sys.SetWindowPos(page.surface.Handle,IntPtr.Zero,next.x,next.y,next.w,next.h,0x10|0x40|0x200)){Dismiss();return;}
   bounds=next;
  }
 }
 public void Dispose(){Release();}
}

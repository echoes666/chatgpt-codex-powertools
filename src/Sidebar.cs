// Native Windows port of the Powertools sidebar and statistics page.
// Based on Agy Powertools 2.20.29, lib/native-panels.js, MIT (see LICENSE.powertools.txt).
using System;
using System.IO;
using System.Text;
using System.Linq;
using System.Globalization;
using System.Drawing;
using System.Drawing.Drawing2D;
using System.Drawing.Imaging;
using System.Drawing.Text;
using System.Collections.Generic;
using System.Runtime.InteropServices;
using System.Web.Script.Serialization;
using System.Diagnostics;
using System.Threading;
using System.Windows.Automation;
using Rect=System.Windows.Rect;
using Pt=System.Drawing.Point;
using Ink=Rich.CardInk;
internal class BoardStats {
 public long n{get;set;} public long total{get;set;} public long? input{get;set;} public long? cached{get;set;} public long? output{get;set;}
 public int measured{get;set;} public int estimates{get;set;} public double? speed{get;set;} public double? peak{get;set;} public double? hit{get;set;}
 public int errors{get;set;} public int retries{get;set;} public string name{get;set;} public int[] health{get;set;} public int index{get;set;}
}
internal sealed class UsageCell {public long n{get;set;}public long tok{get;set;}public string caption{get;set;}}
internal sealed class Entry {
 public string time{get;set;} public string name{get;set;} public int source{get;set;} public string kind{get;set;}
 public long? total{get;set;} public long? input{get;set;} public long? cached{get;set;} public long? output{get;set;} public long? think{get;set;}
 public double? rate{get;set;} public long? ms{get;set;} public bool estimated{get;set;} public double? hit{get;set;}
}
internal sealed class BoardData {
 public int progress{get;set;} public int of{get;set;} public bool ok{get;set;} public string error{get;set;}
 public int range{get;set;} public int source{get;set;} public int model{get;set;} public string from{get;set;} public string until{get;set;} public string asOf{get;set;}
 public int missing{get;set;} public int broken{get;set;} public int sessions{get;set;} public BoardStats sum{get;set;}
 public BoardStats[] models{get;set;} public string[] names{get;set;} public BoardStats[] series{get;set;}
 public UsageCell[] heat{get;set;} public string[] ticks{get;set;} public Entry[] rows{get;set;} public int page{get;set;} public int pages{get;set;} public int events{get;set;}
}
// Only physical rectangles and display state cross the effect boundary.
// Thread identifiers, names and accessible text are deliberately absent.
internal sealed class ActivityRow {
 public int x{get;set;} public int y{get;set;} public int w{get;set;} public int h{get;set;}
 public string state{get;set;} public bool selected{get;set;}
}
internal sealed class SideGeo {
 public Spot button,body;
 public bool nativePopup,buttonCovered;
 internal long readStarted;
 internal uint measuredDpi;
 internal bool overlayReadFailed;
 List<Rect> overlays;
 bool unknownQuotaBounds;
 Rectangle skydiveButton,skydiveTooltip,skydiveArea;
 int shortcutWidth;
 internal bool SkydiveActive{get{return !skydiveArea.IsEmpty;}}
 // The host's bottom-right pill is 36 DIP wide with an 8 DIP end inset.
 // Its sibling is 40 DIP farther left. Use measured bounds whenever exposed.
 Rectangle LauncherBounds(){
  if(!skydiveButton.IsEmpty)return skydiveButton;
  if(button==null||body==null||button.scale<=0)return Rectangle.Empty;
  double z=button.scale;
  return Rectangle.FromLTRB(body.x-(int)Math.Round(44*z),button.ch-(int)Math.Round(41*z),
    body.x-(int)Math.Round(8*z),button.ch-(int)Math.Round(4*z));
 }
 public bool SetSkydiveButton(int x,int y,int w,int h){
  if(button==null||body==null)return false;
  double z=button.scale;
  if(w<20*z||w>48*z||h<20*z||h>48*z||x<0||x+w>body.x+2*z||
     Math.Abs(body.x-x-w*.5-26*z)>12*z||y<button.ch-60*z||y>=button.ch)return false;
  skydiveButton=new Rectangle(x,y,w,h);return true;
 }
 public bool SetSkydiveTooltip(int x,int y,int w,int h){
  skydiveTooltip=Rectangle.Empty;
  var anchor=LauncherBounds();if(anchor.IsEmpty)return false;
  double z=button.scale,cx=anchor.Left+anchor.Width*.5;
  // A clipped accessibility rectangle stopping at the sidebar divider is
  // not the tooltip. Keep the predictive hole in that case.
  if(w<40*z||w>324*z||h<12*z||h>74*z||x+w<=body.x||x>=cx||
     Math.Abs(x+w*.5-cx)>16*z||y+h<anchor.Top-16*z||y+h>anchor.Top+5*z)return false;
  skydiveTooltip=new Rectangle(x,y,w,h);
  skydiveArea=skydiveTooltip;
  return true;
 }
 internal void ContinueSkydive(SideGeo previous){
  if(previous==null||!previous.SkydiveActive||Object.ReferenceEquals(previous,this)||
     previous.body.x!=body.x||previous.button.ch!=button.ch||previous.button.scale!=button.scale)return;
  if(skydiveButton.IsEmpty)skydiveButton=previous.skydiveButton;
  if(shortcutWidth==0)shortcutWidth=previous.shortcutWidth;
  if(skydiveArea.IsEmpty)skydiveArea=previous.skydiveArea;
 }
 public bool UpdateSkydiveHover(int x,int y,bool inHost){
  var anchor=LauncherBounds();
  if(!inHost||anchor.IsEmpty){skydiveArea=Rectangle.Empty;return false;}
  double z=button.scale,cx=anchor.Left+anchor.Width*.5,cy=anchor.Top+anchor.Height*.5;
  double dx=(x+.5-cx)/(anchor.Width*.5),dy=(y+.5-cy)/(anchor.Height*.5);
  bool over=anchor.Contains(x,y)&&dx*dx+dy*dy<=1;
  if(!over&&SkydiveActive){
   var tip=skydiveArea;tip.Inflate(OverlayPad(body),OverlayPad(body));
   // The few pixels between the launcher and the top-side tooltip are a
   // transit corridor, not another clickable conversation.
   over=tip.Contains(x,y)||x>=anchor.Left&&x<anchor.Right&&y>=tip.Bottom&&y<cy;
  }
  if(!over){skydiveArea=Rectangle.Empty;return false;}
  if(!skydiveTooltip.IsEmpty)skydiveArea=skydiveTooltip;
  else if(skydiveArea.IsEmpty){
   // Cover the localized caption before its delayed popup enters UIA.
   // A measured shortcut adds just its own width to the centered capsule.
   int half=(int)Math.Ceiling(54*z+shortcutWidth*.5);
   skydiveArea=Rectangle.FromLTRB((int)Math.Floor(cx)-half,anchor.Top-(int)Math.Ceiling(33*z),
    (int)Math.Ceiling(cx)+half,anchor.Top-(int)Math.Floor(2*z));
  }
  return true;
 }
 List<Rectangle> navigation,navigationActions;
 List<Pt> navigationEditors;
 internal AutomationElement activityScroller;
 internal volatile bool activityInvalidated;
 internal long activitySampled;
 bool collectActivity;
 static readonly ActivityRow[] noActivity=new ActivityRow[0];
 List<ActivityRow> activityCandidates,activityIndicators;
 ActivityRow[] activityResult;
 internal static bool IsHighlightedThread(string className){
  // The conditional emphasis token is applied to the active thread. The
  // permanent data-[...selected=true] CSS rule occurs on inactive rows too.
  return (" "+(className??"")+" ").Contains(" [--color-text:var(--color-text-emphasis)] ");
 }
 public void AddActivityRow(int x,int y,int w,int h,bool selected){
  if(button==null||body==null||button.scale<=0)return;
  double z=button.scale;
  int first=Math.Max(navigationTop,button.y+button.h);
  int last=footerTop>0?footerTop:button.ch-(int)Math.Ceiling(46*z);
  if(x<0||y<first||w<body.x*.55||h<16*z||h>66*z||x>body.x-w||y>last-h)return;
  if(activityCandidates==null)activityCandidates=new List<ActivityRow>();
  foreach(var row in activityCandidates){
   if(row.x==x&&row.y==y&&row.w==w&&row.h==h){
    row.selected|=selected;activityResult=null;return;
   }
  }
  activityCandidates.Add(new ActivityRow{x=x,y=y,w=w,h=h,selected=selected});
  activityResult=null;
 }
 public void AddActivityMarker(int x,int y,int w,int h,string state){
  if(button==null||body==null||button.scale<=0)return;
  double z=button.scale;
  if(w<6*z||w>36*z||h<6*z||h>30*z||x<0||y<0||x>body.x-w||y>button.ch-h)return;
  if(activityIndicators==null)activityIndicators=new List<ActivityRow>();
  activityIndicators.Add(new ActivityRow{x=x,y=y,w=w,h=h,state=state=="running"||state=="approval"?state:""});
  activityResult=null;
 }
 bool ActivityBlocked{
  get{return activityInvalidated||nativePopup||buttonCovered||UnknownOverlay||SkydiveActive||overlays!=null&&overlays.Count!=0;}
 }
 public ActivityRow[] ActivityRows(){
  if(ActivityBlocked||activityCandidates==null||activityIndicators==null)return noActivity;
  if(activityResult!=null)return activityResult;
  double z=button.scale;
  var result=new List<ActivityRow>();
  foreach(var row in activityCandidates){
   var box=new Rectangle(row.x,row.y,row.w,row.h);
   if(navigationEditors!=null&&navigationEditors.Any(p=>box.Contains(p)))continue;
   // Never infer membership from tree order or from a row's selection.
   // Reject overlapping row bounds while the native list is being moved.
   if(activityCandidates.Any(other=>!Object.ReferenceEquals(row,other)&&
      box.IntersectsWith(new Rectangle(other.x,other.y,other.w,other.h))))continue;
   string state=null;
   foreach(var mark in activityIndicators){
    double cx=mark.x+mark.w*.5,cy=mark.y+mark.h*.5;
    if(cx<box.Right-56*z||cx>=box.Right||cx<box.Left+box.Width*.5||
       mark.y<box.Top-1||mark.y+mark.h>box.Bottom+1||Math.Abs(cy-(box.Top+box.Height*.5))>4*z)continue;
    if(mark.state==""||state!=null&&state!=mark.state){state=null;break;}
    state=mark.state;
   }
   if(state!=null)result.Add(new ActivityRow{x=row.x,y=row.y,w=row.w,h=row.h,state=state,selected=row.selected});
  }
  return activityResult=result.ToArray();
 }
 internal bool FreshActivity(long now){
  return !ActivityBlocked&&activitySampled>0&&now>=activitySampled&&now-activitySampled<=Stopwatch.Frequency*850L/1000;
 }
 internal void BindComposerAccent(IntPtr host,Spot composer,bool focused,long nowTicks){
  if(button==null||body==null)return;
  // The composer owns the calibrated color sample and its original timestamp.
  // A new sidebar layout or an inherited input color is not a new sample.
  var accent=Color.Empty;
  long ageLimit=Stopwatch.Frequency*1600L/1000;
  if(focused&&host!=IntPtr.Zero&&composer!=null&&composer.accentOwner==host&&
     composer.accentSampled>0&&nowTicks>=composer.accentSampled&&nowTicks-composer.accentSampled<=ageLimit&&
     (readStarted==0||readStarted<=nowTicks&&nowTicks-readStarted<=ageLimit)&&
     !nativePopup&&!buttonCovered&&!UnknownOverlay&&!composer.frameOnly&&!composer.frameCovered&&
     !String.IsNullOrEmpty(button.titleKey)&&composer.titleKey==button.titleKey&&
     composer.cw==button.cw&&composer.ch==button.ch&&composer.light==button.light&&
     !composer.accent.IsEmpty&&composer.accent.A==255)
   accent=composer.accent;
  // CommunityPage keeps the previous area for comparison. Replace snapshots
  // on color changes so the monitor and the row effects both see this update.
  // Keep the sidebar's native light/dark fill for the neutral fallback.
  if(button.accent!=accent){var next=button.Copy();next.accent=accent;button=next;}
  if(body.accent!=accent){var next=body.Copy();next.accent=accent;body=next;}
 }
 public int footerTop,navigationTop;
 public void AddNavigationRow(int x,int y,int w,int h){
  if(w<=0||h<=0)return;
  if(navigation==null)navigation=new List<Rectangle>();
  navigation.Add(new Rectangle(x,y,w,h));
 }
 public void AddNavigationAction(int x,int y,int w,int h){
  if(w<=0||h<=0)return;
  if(navigationActions==null)navigationActions=new List<Rectangle>();
  navigationActions.Add(new Rectangle(x,y,w,h));
 }
 internal void AddNavigationEditor(int x,int y){
  if(navigationEditors==null)navigationEditors=new List<Pt>();
  navigationEditors.Add(new Pt(x,y));
  activityResult=null;
 }
 internal Rectangle NavigationAt(int x,int y){
  if(navigation==null)return Rectangle.Empty;
  if(navigationActions!=null)foreach(var action in navigationActions)if(action.Contains(x,y))return Rectangle.Empty;
  foreach(var row in navigation)if(row.Contains(x,y)){
   // A thread being renamed retains its outer row class. Exclude that
   // entire row while an inline title editor is visible inside it.
   if(navigationEditors!=null)foreach(var center in navigationEditors)
    if(row.Contains(center))return Rectangle.Empty;
   return row;
  }
  return Rectangle.Empty;
 }
 bool UnknownOverlay{get{return overlayReadFailed||unknownQuotaBounds||(nativePopup&&(overlays==null||overlays.Count==0));}}
 int OverlayPad(Spot fallback){
  var b=button??fallback;
  return Math.Max(1,(int)Math.Ceiling(2*(b==null?1:b.scale)));
 }
 public bool InNativeOverlay(int x,int y){
  if(UnknownOverlay)return true;
  int pad=OverlayPad(body);
  if(SkydiveActive){var tip=skydiveArea;tip.Inflate(pad,pad);if(tip.Contains(x,y))return true;}
  if(overlays!=null)foreach(var r in overlays)
   if(x>=Math.Floor(r.Left)-pad&&x<Math.Ceiling(r.Right)+pad&&
      y>=Math.Floor(r.Top)-pad&&y<Math.Ceiling(r.Bottom)+pad)return true;
  return false;
 }
 public static bool ShouldCloseForNavigation(SideGeo layout,int x,int y,bool inHost,bool wasDown,bool isDown,bool ownPanel){
  if(layout==null||layout.button==null||layout.body==null||!inHost||wasDown||!isDown||ownPanel||layout.navigation==null)return false;
  var b=layout.button;
  int top=layout.navigationTop>0?layout.navigationTop:b.y+b.h;
  int bottom=layout.footerTop>0?layout.footerTop:b.ch-(int)Math.Ceiling(46*b.scale);
  if(x<0||x>=layout.body.x||y<top||y>=bottom||layout.InNativeOverlay(x,y))return false;
  if(x>=b.x&&x<b.x+b.w&&y>=b.y&&y<b.y+b.h)return false;
  return !layout.NavigationAt(x,y).IsEmpty;
 }
 // Return client-physical holes in panel-local pixels. null means a native
 // popup is known to exist, but its enclosing rectangle isn't reliable yet.
 public Rectangle[] PanelExclusions(Spot pane){
  if(UnknownOverlay)return null;
  if(pane==null||!SkydiveActive&&(overlays==null||overlays.Count==0))return new Rectangle[0];
  int pad=OverlayPad(pane);
  var holes=new List<Rectangle>();
  if(SkydiveActive){
   var cut=skydiveArea;cut.Inflate(pad,pad);
   cut.Intersect(new Rectangle(pane.x,pane.y,pane.w,pane.h));
   if(cut.Width>0&&cut.Height>0){cut.Offset(-pane.x,-pane.y);holes.Add(cut);}
  }
  if(overlays!=null)foreach(var r in overlays){
   if(!Intersects(r,pane))continue;
   var cut=Rectangle.FromLTRB(Math.Max(0,(int)Math.Floor(r.Left)-pane.x-pad),
    Math.Max(0,(int)Math.Floor(r.Top)-pane.y-pad),
    Math.Min(pane.w,(int)Math.Ceiling(r.Right)-pane.x+pad),
    Math.Min(pane.h,(int)Math.Ceiling(r.Bottom)-pane.y+pad));
   if(cut.Width>0&&cut.Height>0&&!holes.Contains(cut))holes.Add(cut);
  }
  return holes.ToArray();
 }
 public static bool ReserveForHost(SideGeo layout,int x,int y,bool inHost){
  if(layout==null)return false;
  if(layout.nativePopup||layout.UnknownOverlay||layout.SkydiveActive)return true;
  return InAccountArea(layout,x,y,inHost);
 }
 public static bool InAccountArea(SideGeo layout,int x,int y,bool inHost){
  if(!inHost||layout==null||layout.button==null||layout.body==null||x<0||y<0||x>=layout.button.cw||y>=layout.button.ch)return false;
  var b=layout.button;
  return x<layout.body.x&&y>=(layout.footerTop>0?layout.footerTop:b.ch-Math.Ceiling(46*b.scale));
 }
 static readonly string[] launcherNames={
  "Open Skydive","Hide Skydive","Stop Skydive","Show Skydive","Close Skydive",
  "打开 Skydive","隐藏 Skydive","停止 Skydive","显示 Skydive","关闭 Skydive",
  "開啟 Skydive","隱藏 Skydive","顯示 Skydive","關閉 Skydive"
 };
 public static bool IsSkydiveLabel(string name){
  if(String.IsNullOrWhiteSpace(name))return false;
  string label=name.Trim().Replace(" ","");
  return launcherNames.Any(n=>String.Equals(n.Replace(" ",""),label,StringComparison.OrdinalIgnoreCase));
 }
 static readonly Condition launcherLabel=new OrCondition(launcherNames
  .SelectMany(n=>n[0]>127?new[]{n,n.Replace(" ","")}:new[]{n})
  .Select(n=>(Condition)new PropertyCondition(AutomationElement.NameProperty,n,PropertyConditionFlags.IgnoreCase)).ToArray());
 static readonly Condition usageMenu=new OrCondition(
  new PropertyCondition(AutomationElement.ControlTypeProperty,ControlType.Menu),
  new PropertyCondition(AutomationElement.ControlTypeProperty,ControlType.MenuItem),
  new PropertyCondition(AutomationElement.ControlTypeProperty,ControlType.ToolTip),
  launcherLabel,
  new PropertyCondition(AutomationElement.NameProperty,"管理用量"),
  new PropertyCondition(AutomationElement.NameProperty,"Manage usage"),
  new PropertyCondition(AutomationElement.NameProperty,"每周限额"),
  new PropertyCondition(AutomationElement.NameProperty,"Weekly limit"));
 public static bool CanCoverApp(int bodyTop,double top,double bottom,bool menuBarItem){
  return !menuBarItem&&bottom>bodyTop+1&&top<bottom;
 }
 static bool Intersects(Rect r,Spot s){
  return s!=null&&r.Left<s.x+s.w&&r.Right>s.x&&r.Top<s.y+s.h&&r.Bottom>s.y;
 }
 // Store actual client rectangles. The composer can move when the Git pill is omitted.
 public void AddOverlay(double left,double top,double width,double height,bool quota){
  if(!(width>=2&&height>=2)||Double.IsNaN(left+top+width+height)||Double.IsInfinity(left+top+width+height)){
   if(quota)unknownQuotaBounds=true;return;
  }
  var rect=new Rect(left,top,width,height);
  if(overlays==null)overlays=new List<Rect>();
  overlays.Add(rect);
  if(Intersects(rect,button))buttonCovered=true;
 }
 public bool CoversComposer(Spot bar){
  if(bar==null)return false;
  if(UnknownOverlay)return true;
  if(SkydiveActive&&skydiveArea.IntersectsWith(new Rectangle(bar.x,bar.y,bar.w,bar.h)))return true;
  if(overlays!=null)foreach(var r in overlays)if(Intersects(r,bar))return true;
  return false;
 }
 static bool Measurable(Rect r){
  return !r.IsEmpty&&r.Width>=2&&r.Height>=2&&!Double.IsNaN(r.Left+r.Top+r.Width+r.Height)&&!Double.IsInfinity(r.Left+r.Top+r.Width+r.Height);
 }
 internal static bool IsQuotaLabel(string name){
  return name=="每周限额"||name=="Weekly limit"||name=="管理用量"||name=="Manage usage";
 }
 static bool FromOrdinaryContent(AutomationElement el,AutomationElement doc,out Rect popup){
  popup=Rect.Empty;
  Rect label=Rect.Empty;
  for(int i=0;i<16&&el!=null;i++){
   var info=el.Current;var cls=info.ClassName??"";
   if(i==0)label=info.BoundingRectangle;
   bool container=info.ControlType==ControlType.Menu||info.ControlType==ControlType.ToolTip||
    cls.IndexOf("Tooltip-",StringComparison.OrdinalIgnoreCase)>=0;
   if((i>0||container)&&info.ControlType!=ControlType.MenuItem&&
      (container||cls.IndexOf("popover",StringComparison.OrdinalIgnoreCase)>=0||
       cls.IndexOf("popper",StringComparison.OrdinalIgnoreCase)>=0||cls.Contains("floating"))){
    // Never use the text node or a single menu row as the bounds of the card.
    var card=info.BoundingRectangle;
    if(Measurable(card)&&(!Measurable(label)||card.Height>label.Height+1||i==0)){
     popup=card;return false;
    }
   }
   if(cls.Contains("sidebar-item")||cls.Contains("thread-scroll-container")||cls.Contains("ProseMirror")||cls.Contains("sidebar-navigation")||info.ControlType==ControlType.MenuBar)return true;
   if(info.ControlType==ControlType.Document)break;
   el=TreeWalker.RawViewWalker.GetParent(el);
  }
  return false;
 }
 static void ReadSkydive(AutomationElement el,SideGeo pos,Pt origin){
  var info=el.Current;var r=info.BoundingRectangle;
  if(info.ControlType==ControlType.Button){
   if(!Measurable(r)||info.IsOffscreen)return;
   int x=(int)Math.Floor(r.Left-origin.X),y=(int)Math.Floor(r.Top-origin.Y);
   if(pos.SetSkydiveButton(x,y,(int)Math.Ceiling(r.Right-origin.X)-x,(int)Math.Ceiling(r.Bottom-origin.Y)-y)){
    // Keep only the reserved width, never the key combination itself.
    int count=(info.AcceleratorKey??"").Length;
    if(count>0)pos.shortcutWidth=(int)Math.Ceiling(Math.Min(180,12+count*8)*pos.button.scale);
   }
   return;
  }
  // The rendered caption may be a text child of a portal. Its separate
  // accessibility description can be 1x1, which must not replace the hole.
  if(info.ControlType!=ControlType.ToolTip){
   Rect layer;
   if(FromOrdinaryContent(el,null,out layer)||!Measurable(layer))return;
   r=layer;
  }else if(info.IsOffscreen)return;
  if(!Measurable(r))return;
  int left=(int)Math.Floor(r.Left-origin.X),top=(int)Math.Floor(r.Top-origin.Y);
  pos.SetSkydiveTooltip(left,top,(int)Math.Ceiling(r.Right-origin.X)-left,(int)Math.Ceiling(r.Bottom-origin.Y)-top);
 }
 static bool OverlayPresent(AutomationElement doc,SideGeo pos,Pt origin){
  bool found=false;
  foreach(AutomationElement el in doc.FindAll(TreeScope.Descendants,usageMenu)){
   var e=el.Current;
   if(e.ControlType!=ControlType.Menu&&e.ControlType!=ControlType.MenuItem&&!IsQuotaLabel(e.Name)){
    // Only exact launcher labels and real tooltip nodes enter this branch.
    // A disappearing hint must not mark the whole quota scan as failed.
    try{
     if(e.ControlType==ControlType.ToolTip){
      var tip=e.BoundingRectangle;
      if(Measurable(tip)&&!e.IsOffscreen&&Intersects(new Rect(tip.Left-origin.X,tip.Top-origin.Y,tip.Width,tip.Height),pos.button))
       pos.AddOverlay(tip.Left-origin.X,tip.Top-origin.Y,tip.Width,tip.Height,false);
     }
     if(e.ControlType==ControlType.ToolTip||IsSkydiveLabel(e.Name))ReadSkydive(el,pos,origin);
    }catch{}
    continue;
   }
   // A quota label can be a MenuItem with an empty rectangle while the
   // popover fades in. Resolve the enclosing surface before generic menu rows.
   if(IsQuotaLabel(e.Name)){
    Rect popup=Rect.Empty;
    try{
     if(FromOrdinaryContent(el,doc,out popup))continue;
     var target=Measurable(popup)?popup:e.BoundingRectangle;
     if(Measurable(target)&&(target.Left-origin.X>=pos.button.cw||target.Top-origin.Y>=pos.button.ch||
        target.Bottom<=origin.Y||target.Right<=origin.X))continue;
    }catch{popup=Rect.Empty;}
    found=true;
    if(!Measurable(popup))pos.AddOverlay(0,0,0,0,true);
    else pos.AddOverlay(popup.Left-origin.X,popup.Top-origin.Y,popup.Width,popup.Height,true);
    continue;
   }
   var r=e.BoundingRectangle;if(!Measurable(r)||e.IsOffscreen)continue;
   var xx=r.Left-origin.X;var yy=r.Top-origin.Y;
   if(xx>=pos.button.cw||yy>=pos.button.ch||r.Bottom<origin.Y||r.Right<origin.X)continue;
   if(e.ControlType==ControlType.Menu||e.ControlType==ControlType.MenuItem){
    // Fixed title-bar menu headings remain visible even when the menu is closed.
    if(r.Bottom-origin.Y<=pos.body.y+1)continue;
    bool fixedItem=false;
    if(e.ControlType==ControlType.MenuItem){
     var parent=TreeWalker.RawViewWalker.GetParent(el);
     fixedItem=parent!=null&&parent.Current.ControlType==ControlType.MenuBar;
    }
    if(!CanCoverApp(pos.body.y,yy,r.Bottom-origin.Y,fixedItem))continue;
    if(xx<=pos.body.x+80*pos.button.scale||yy<100*pos.button.scale)found=true;
    pos.AddOverlay(xx,yy,r.Width,r.Height,false);
    continue;
   }
  }
  return found;
 }
 public static SideGeo Positions(int cw,int ch,int sideRight,int top,double firstRight,double secondLeft,double lineY,double scale,bool light,Color fill,string key){
  int l=(int)Math.Ceiling(firstRight+4*scale),r=(int)Math.Floor(secondLeft-4*scale);
  int w=Math.Min((int)(116*scale),r-l),h=(int)Math.Round(27*scale),x=l+(r-l-w)/2,y=(int)Math.Round(lineY-h/2.0);
  if(w<24*scale||x<0||x+w>=sideRight||y<0||y+h>=ch||sideRight<10||cw-sideRight<300||ch-top<380)return null;
  if(w<72*scale){w=Math.Min(w,(int)Math.Round(24*scale));x=l+(r-l-w)/2;}
  var b=new Spot{x=x,y=y,w=w,h=h,cw=cw,ch=ch,leftBoundary=(int)firstRight,rightBoundary=(int)secondLeft,scale=scale,light=light,fill=fill,titleKey=key};
  int bw=cw-sideRight,bh=ch-top;
  double ratio=Math.Min(scale,Math.Min(bw/620.0,bh/465.0));
  return new SideGeo{button=b,body=new Spot{x=sideRight,y=top,w=bw,h=bh,cw=cw,ch=ch,scale=ratio,light=light,fill=fill,titleKey=key}};
 }
 internal bool CanShowEntry(int cw,int ch,uint dpi,long nowTicks){
  var b=button;
  return b!=null&&body!=null&&b.cw==cw&&b.ch==ch&&body.x>0&&body.x<cw&&
   b.x>=0&&b.y>=0&&b.w>0&&b.h>0&&b.x+b.w<body.x&&b.y+b.h<=ch&&
   !buttonCovered&&!UnknownOverlay&&(measuredDpi==0||measuredDpi==dpi)&&
   (readStarted==0||nowTicks>=readStarted&&nowTicks-readStarted<=Stopwatch.Frequency*1600L/1000);
 }
 internal static SideGeo PositionHeader(int cw,int ch,int sideRight,int top,Rectangle[] controls,double lineY,double scale,bool light,Color fill,string key){
  if(controls==null||controls.Length<2||controls.Length>32||!(scale>=.6&&scale<=4)||
     !(lineY>=0&&lineY<ch)||sideRight<=0||sideRight>=cw)return null;
  int height=(int)Math.Round(27*scale),y=(int)Math.Round(lineY-height/2.0);
  // Every visible control intersecting the whole button band is an obstacle,
  // including vertically offset icons. Never use space outside the anchors.
  var row=controls.Where(r=>r.Width>0&&r.Height>0&&r.Bottom>y&&r.Top<y+height&&r.Right>0&&r.Left<sideRight)
   .OrderBy(r=>r.Left).ToArray();
  if(row.Length<2||row[0].Left>sideRight*.25||row[0].Top>=lineY||row[0].Bottom<=lineY)return null;
  int edge=row[0].Right,left=0,right=0;
  for(int i=1;i<row.Length;i++){
   var rect=row[i];
   if(rect.Left-edge>right-left){left=edge;right=rect.Left;}
   edge=Math.Max(edge,rect.Right);
  }
  return right<=left?null:Positions(cw,ch,sideRight,top,left,right,lineY,scale,light,fill,key);
 }
 static readonly Condition query=new AndCondition(new PropertyCondition(AutomationElement.ControlTypeProperty,ControlType.Button),
   new OrCondition(new[]{"搜索","Search","搜尋","Search chats","搜索聊天","查看活动","查看活动，有聊天需要关注",
    "活动视图","关闭活动视图","View activity","View activity, needs attention","Activity view","Turn off activity view",
    "查看活動","查看活動，有事項需要注意","動態檢視","關閉活動檢視","查看活動，有對話需要留意","活動檢視"}
    .Select(s=>(Condition)new PropertyCondition(AutomationElement.NameProperty,s)).ToArray()));
 static bool SidebarClass(string cls){
  return cls!=null&&(cls.Contains("sidebar-navigation")||cls.Contains("sidebar-foreground"));
 }
 static bool ToolbarClass(string cls){
  var tokens=" "+cls+" ";
  return tokens.Contains(" @container/navigation-header ")||
   tokens.Contains(" flex ")&&tokens.Contains(" items-center ")&&tokens.Contains(" gap-toolbar-action ")&&!tokens.Contains(" ms-auto ");
 }
 // Some builds flatten the toolbar and shortcut rows into a single group.
 // Only a square action in its first band can identify that merged header.
 internal static bool IsMergedHeader(Rect group,Rect anchor,double scale,string className){
  var cls=" "+(className??"")+" ";
  if(!Measurable(group)||!Measurable(anchor)||!(scale>=.6&&scale<=4)||
     !cls.Contains("sidebar-navigation")||!cls.Contains(" flex ")||cls.Contains("sidebar-item")||
     cls.Contains("threadScroller-")||group.Height<=72*scale||group.Height>180*scale)return false;
  double center=anchor.Top+anchor.Height*.5-group.Top;
  return center>=13*scale&&center<=28*scale&&Math.Abs(anchor.Width-anchor.Height)<=2&&
   anchor.Width>=24*scale&&anchor.Width<=32*scale&&anchor.Left>=group.Left+group.Width*.35&&
   anchor.Right<=group.Right+1&&anchor.Top>=group.Top-1&&anchor.Bottom<=group.Bottom+1;
 }
 static bool HeaderControls(AutomationElement row,Pt origin,int width,bool parked,List<Rectangle> controls,int depth,ref int budget,int bandTop,int bandBottom){
  var tw=TreeWalker.RawViewWalker;
  for(var node=tw.GetFirstChild(row);node!=null;node=tw.GetNextSibling(node)){
   if(--budget<0)return false;
   var info=node.Current;var r=info.BoundingRectangle;
   if(r.IsEmpty||r.Width<=0||r.Height<=0||r.Bottom-origin.Y<=bandTop||
      r.Top-origin.Y>=bandBottom||!parked&&info.IsOffscreen)continue;
   int x=(int)Math.Floor(r.Left-origin.X),y=(int)Math.Floor(r.Top-origin.Y);
   // Unwrap only non-interactive full-row layout containers. A right-hand
   // action group is one occupied block, even when its buttons have gaps.
   if(r.Width>=width*.9&&depth<2&&(info.ControlType==ControlType.Group||
      info.ControlType==ControlType.Pane||info.ControlType==ControlType.Custom)&&
      !info.IsKeyboardFocusable&&!(info.ClassName??"").Contains("ms-auto")){
    int before=controls.Count;
    if(!HeaderControls(node,origin,width,parked,controls,depth+1,ref budget,bandTop,bandBottom))return false;
    if(controls.Count>before)continue;
   }
   controls.Add(new Rectangle(x,y,(int)Math.Ceiling(r.Right-origin.X)-x,(int)Math.Ceiling(r.Bottom-origin.Y)-y));
  }
  return true;
 }
 static SideGeo HeaderAt(AutomationElement anchor,Pt origin,int cw,int ch,uint dpi,Color prior,bool parked,out AutomationElement header){
  header=null;var tw=TreeWalker.RawViewWalker;
  var info=anchor.Current;var btn=info.BoundingRectangle;
  var anchorClass=info.ClassName??"";
  if(anchorClass.Contains("sidebar-item")||anchorClass.Contains("threadScroller-")||
     anchorClass.Contains("ProseMirror")||Math.Abs(btn.Width-btn.Height)>2)return null;
  if(!Measurable(btn)||!parked&&info.IsOffscreen||btn.Height<16||btn.Height>128||
     btn.Left<origin.X-2||btn.Right>origin.X+cw||btn.Top<origin.Y-2||btn.Top-origin.Y>220)return null;
  double scale=Locate.ScaleFor(Math.Min(btn.Width,btn.Height),dpi);
  if(!(scale>=.6&&scale<=4))return null;
  AutomationElement row=null;Rect box=Rect.Empty,column=Rect.Empty;
  var node=tw.GetParent(anchor);
  for(int i=0;i<7&&node!=null;i++,node=tw.GetParent(node)){
   var a=node.Current;
   if(a.ControlType==ControlType.Document||!parked&&a.IsOffscreen)break;
   var r=a.BoundingRectangle;var cls=a.ClassName??"";
   if(!Measurable(r))continue;
   if(cls.Contains("pointer-events-none")&&cls.Contains("right-full")||cls.Contains("sidebar-item")||
      cls.Contains("threadScroller-")||cls.Contains("ProseMirror"))return null;
   bool left=r.Left>=origin.X-2&&r.Left-origin.X<=Math.Max(12,16*scale+2);
   if(row==null&&left&&a.ControlType==ControlType.Group&&IsMergedHeader(r,btn,scale,cls)){
    // Keep this exact group as the sibling anchor for ThreadScroller. Its
    // own class is not proof of the column: require the enclosing sidebar.
    row=node;box=r;column=Rect.Empty;continue;
   }
   if(left&&r.Height<=72*scale&&r.Width>=80*scale&&(row==null||ToolbarClass(cls))){
    row=node;box=r;
   }
   if(left&&SidebarClass(cls)&&r.Width>=80*scale&&r.Right<=origin.X+cw){
    column=r;if(row!=null)break;
   }
  }
  if(row==null||column.IsEmpty||box.Left<column.Left-2||box.Right>column.Right+2||
     column.Right-box.Right>24*scale||btn.Right>box.Right+2||btn.Left<box.Left-2)return null;
  double mid=btn.Top-origin.Y+btn.Height/2;
  if(mid-13.5*scale<box.Top-origin.Y-2||mid+13.5*scale>box.Bottom-origin.Y+2||
     mid-(column.Top-origin.Y)>52*scale+2)return null;
  var controls=new List<Rectangle>();int budget=32;
  int bandHeight=(int)Math.Round(27*scale),bandTop=(int)Math.Round(mid-bandHeight/2.0);
  if(!HeaderControls(row,origin,(int)Math.Round(box.Width),parked,controls,0,ref budget,bandTop,bandTop+bandHeight))return null;
  var geo=PositionHeader(cw,ch,(int)Math.Round(column.Right-origin.X),Math.Max(0,(int)Math.Ceiling(box.Top-origin.Y)),
   controls.ToArray(),mid,scale,BeamPalette.IsLight(prior),prior,"");
  if(geo!=null){header=row;geo.measuredDpi=dpi;}
  return geo;
 }
 // The Search action can be absent while the navigation header changes mode.
 // Require the navigation root, its exact toolbar token and a real square
 // action inside the right group. Do not traverse threads, editors or text.
 static AutomationElement StructuralAnchor(AutomationElement parent,Pt origin,bool parked,int depth,bool inSidebar,bool toolbar,bool actions,ref int budget){
  var tw=TreeWalker.RawViewWalker;
  if(depth>8||budget<=0)return null;
  for(var node=tw.GetFirstChild(parent);node!=null;node=tw.GetNextSibling(node)){
   if(--budget<0)return null;
   var a=node.Current;var type=a.ControlType;
   if(type==ControlType.Document||type==ControlType.Edit||type==ControlType.Text)continue;
   var r=a.BoundingRectangle;
   if(!Measurable(r)||!parked&&a.IsOffscreen||r.Top-origin.Y>220||r.Bottom<=origin.Y)continue;
   if(type==ControlType.Button){
    if(inSidebar&&toolbar&&(actions||(" "+a.ClassName+" ").Contains(" ms-auto "))&&Math.Abs(r.Width-r.Height)<=2)return node;
    continue;
   }
   var cls=a.ClassName??"";
   if(cls.Contains("sidebar-item")||cls.Contains("threadScroller-")||cls.Contains("ProseMirror"))continue;
   if(!toolbar&&r.Left-origin.X>72)continue;
   bool side=inSidebar||SidebarClass(cls);
   bool bar=toolbar||side&&ToolbarClass(cls);
   bool right=actions||bar&&cls.Contains("ms-auto")&&cls.Contains("gap-toolbar-action");
   var anchor=StructuralAnchor(node,origin,parked,depth+1,side,bar,right,ref budget);
   if(anchor!=null)return anchor;
  }
  return null;
 }
 internal static SideGeo FindHeader(AutomationElement doc,Pt origin,int cw,int ch,uint dpi,Color prior,bool parked,out AutomationElement header){
  header=null;
  var first=doc.FindFirst(TreeScope.Descendants,query);
  if(first!=null){
   try{
    var hit=HeaderAt(first,origin,cw,ch,dpi,prior,parked,out header);
    if(hit!=null)return hit;
   }catch(ElementNotAvailableException){}
  }
  int budget=38;
  var structural=StructuralAnchor(doc,origin,parked,0,false,false,false,ref budget);
  if(structural!=null){
   var hit=HeaderAt(structural,origin,cw,ch,dpi,prior,parked,out header);
   if(hit!=null)return hit;
  }
  if(first==null)return null;
  int remaining=8;
  foreach(AutomationElement candidate in doc.FindAll(TreeScope.Descendants,query)){
   if(--remaining<0)break;
   try{
    var hit=HeaderAt(candidate,origin,cw,ch,dpi,prior,parked,out header);
    if(hit!=null)return hit;
   }catch(ElementNotAvailableException){}
  }
  return null;
 }
 static readonly Condition document=new AndCondition(new PropertyCondition(AutomationElement.ControlTypeProperty,ControlType.Document),new NotCondition(new PropertyCondition(AutomationElement.NameProperty,"Powertools · Codex")));
 // Depending on whether the row owns a nested link/button, the host exposes
 // the same sidebar thread as a Button or as a Group containing its controls.
 static readonly Condition navigationElement=new OrCondition(
  new PropertyCondition(AutomationElement.ControlTypeProperty,ControlType.Button),
  new PropertyCondition(AutomationElement.ControlTypeProperty,ControlType.Edit),
  new PropertyCondition(AutomationElement.ControlTypeProperty,ControlType.Group));
 static readonly Condition activityTypes=new OrCondition(
  new PropertyCondition(AutomationElement.ControlTypeProperty,ControlType.StatusBar),
  new PropertyCondition(AutomationElement.ControlTypeProperty,ControlType.Image),
  new PropertyCondition(AutomationElement.ControlTypeProperty,ControlType.ProgressBar),
  new PropertyCondition(AutomationElement.ControlTypeProperty,ControlType.Group),
  new PropertyCondition(AutomationElement.ControlTypeProperty,ControlType.Custom));
 static readonly Condition activityElements=new OrCondition(navigationElement,activityTypes);
 // Match only known status labels in the provider. Never ask for the Name
 // of a thread, title editor, user message or generic text element.
 static Condition StatusMatches(params string[] labels){
  return new AndCondition(activityTypes,new OrCondition(labels.Select(label=>(Condition)
   new PropertyCondition(AutomationElement.NameProperty,label)).ToArray()));
 }
 static readonly Condition workingStatus=StatusMatches("正在处理","處理中","Working",
  "主聊天正在运行。侧边聊天未成功。","主要對話處理中。側邊對話失敗。","Main chat is working. Side chat failed.");
 static readonly Condition approvalStatus=StatusMatches("需要用户输入","需要輸入","Needs input","待审批","待核准","Needs approval");
 internal static bool IsActivityIcon(string className){
  var cls=" "+(className??"")+" ";
  return cls.Contains(" flex ")&&cls.Contains(" h-5 ")&&cls.Contains(" min-w-5 ")&&
   cls.Contains(" shrink-0 ")&&cls.Contains(" items-center ")&&cls.Contains(" justify-center ");
 }
 internal static bool IsActivitySpinner(string className){
  var cls=" "+(className??"")+" ";
  return cls.Contains(" motion-safe:animate-spin ")&&cls.Contains(" motion-reduce:hidden ")&&
   cls.Contains(" contain-layout ")&&cls.Contains(" contain-paint ")&&cls.Contains(" contain-style ")&&
   cls.Contains(" inline-flex ")&&cls.Contains(" h-fit ")&&cls.Contains(" w-fit ")&&cls.Contains(" leading-none ");
 }
 void AddIndicator(Rect r,Pt origin,string state){
  int x=(int)Math.Floor(r.Left-origin.X),y=(int)Math.Floor(r.Top-origin.Y);
  AddActivityMarker(x,y,(int)Math.Ceiling(r.Right-origin.X)-x,(int)Math.Ceiling(r.Bottom-origin.Y)-y,state);
 }
 void MatchStatus(AutomationElement scroll,Pt origin,Condition condition,string state){
  foreach(AutomationElement match in scroll.FindAll(TreeScope.Descendants,condition)){
   var cached=match.Cached;
   if(!cached.IsOffscreen&&Measurable(cached.BoundingRectangle)&&IsActivityIcon(cached.ClassName))
    AddIndicator(cached.BoundingRectangle,origin,state);
  }
 }
 internal static bool IsConversationRowClass(string className){
  var cls=" "+(className??"")+" ";
  return cls.Contains(" sidebar-item ")&&(cls.Contains(" pe-2 ")||cls.Contains("thread")||cls.Contains("conversation"));
 }
 internal static bool IsThreadScroller(string className){
  var cls=" "+(className??"")+" ";
  return cls.Contains(" threadScroller-")||cls.Contains(" overflow-y-auto ")&&
   cls.Contains(" contain-pane-overscroll ")&&cls.Contains(" scrollbar-stable ");
 }
 static bool InSidebarColumn(Rect r,SideGeo geo,Pt origin){
  int right=geo.body.x;double margin=Math.Max(3,4*geo.button.scale);
  return Measurable(r)&&r.Left-origin.X>=-margin&&r.Right-origin.X<=right+margin&&r.Width>=right*.55;
 }
 static AutomationElement ThreadScroller(AutomationElement header,SideGeo geo,Pt origin,out Rect clip){
  // Newer hosts group the toolbar and optional shortcut rows in a header
  // block. Its next sibling is the list. Older hosts put it by the toolbar.
  // Bound the walk to nearby nodes in the same sidebar column and descend
  // only into one qualified list, never into the surrounding document.
  var tw=TreeWalker.RawViewWalker;var b=geo.button;
  AutomationElement anchor=header,legacy=null;clip=Rect.Empty;
  int end=geo.footerTop>0?geo.footerTop:b.ch-(int)Math.Ceiling(46*b.scale);
  for(int level=0;level<3&&anchor!=null;level++){
   var sibling=tw.GetNextSibling(anchor);
   if(sibling!=null){
    var info=sibling.Current;var r=info.BoundingRectangle;
    if(InSidebarColumn(r,geo,origin)&&r.Height>=16*b.scale&&r.Top-origin.Y<end&&
       r.Bottom-origin.Y>b.y+b.h&&info.ControlType!=ControlType.Document&&!info.IsOffscreen){
     if(IsThreadScroller(info.ClassName)){clip=r;return sibling;}
     if(level==0&&r.Height>=(end-b.y-b.h)*.5){legacy=sibling;clip=r;}
    }
   }
   if(level==2)break;
   var parent=tw.GetParent(anchor);if(parent==null)break;
   var bounds=parent.Current.BoundingRectangle;
   if(!InSidebarColumn(bounds,geo,origin)||parent.Current.ControlType==ControlType.Document||
      bounds.Top-origin.Y>b.y+b.h||bounds.Bottom-origin.Y>end||bounds.Height>b.ch*.5)break;
   anchor=parent;
  }
  return legacy;
 }
 // Collect only the visible thread-row geometry. Never collect labels, titles,
 // or prompt content, and never close for a project heading or unused space.
 static void FindNavigation(AutomationElement header,SideGeo geo,Pt origin){
  Rect clip;
  var scroll=ThreadScroller(header,geo,origin,out clip);if(scroll==null)return;
  var b=geo.button;double z=b.scale;
  geo.navigationTop=Math.Max(b.y+b.h,(int)Math.Ceiling(clip.Top-origin.Y));
  int bottomEdge=(int)Math.Floor(clip.Bottom-origin.Y);
  if(b.ch-bottomEdge>=28*z&&b.ch-bottomEdge<=68*z)geo.footerTop=bottomEdge;
  int end=Math.Min(bottomEdge,geo.footerTop>0?geo.footerTop:b.ch-(int)Math.Ceiling(46*z));
  if(end<=geo.navigationTop)return;
  int edge=Math.Min(geo.body.x-(int)Math.Ceiling(10*z),(int)Math.Floor(clip.Right-origin.X));
  long sampled=Stopwatch.GetTimestamp();
  bool hasStatusIcon=false;
  var cache=new CacheRequest{TreeScope=TreeScope.Element,AutomationElementMode=AutomationElementMode.None};
  cache.Add(AutomationElement.ClassNameProperty);cache.Add(AutomationElement.BoundingRectangleProperty);cache.Add(AutomationElement.IsOffscreenProperty);
  cache.Add(AutomationElement.ControlTypeProperty);
  using(cache.Activate()){
   foreach(AutomationElement item in scroll.FindAll(TreeScope.Descendants,geo.collectActivity?activityElements:navigationElement)){
    var e=item.Cached;var r=e.BoundingRectangle;
    if(e.IsOffscreen||!Measurable(r)||r.Height>66*z)continue;
    if(e.ControlType==ControlType.Edit){
     geo.AddNavigationEditor((int)(r.Left-origin.X+r.Width/2),(int)(r.Top-origin.Y+r.Height/2));
     continue;
    }
    // Keep independently exposed action buttons out of thread hits. Use the
    // button rectangles already in this cache, never assume a fixed end gap.
    if(r.Width<clip.Width*.55){
     if(geo.collectActivity&&e.ControlType!=ControlType.Button){
      if(IsActivityIcon(e.ClassName))hasStatusIcon=true;
      else if(IsActivitySpinner(e.ClassName))geo.AddIndicator(r,origin,"running");
     }
     if(e.ControlType!=ControlType.Button||(" "+e.ClassName+" ").Contains(" before:sidebar-item "))continue;
     int ax=(int)Math.Floor(r.Left-origin.X),ay=(int)Math.Floor(r.Top-origin.Y);
     geo.AddNavigationAction(ax,ay,(int)Math.Ceiling(r.Right-origin.X)-ax,(int)Math.Ceiling(r.Bottom-origin.Y)-ay);
     continue;
    }
    if(r.Height<16*z||e.ControlType!=ControlType.Button&&e.ControlType!=ControlType.Group)continue;
    if(!IsConversationRowClass(e.ClassName))continue;
    int x=Math.Max(0,(int)Math.Ceiling(r.Left-origin.X)),y=Math.Max(geo.navigationTop,(int)Math.Ceiling(r.Top-origin.Y));
    int right=Math.Min(edge,(int)Math.Floor(r.Right-origin.X)),bottom=Math.Min(end,(int)Math.Floor(r.Bottom-origin.Y));
    geo.AddNavigationRow(x,y,right-x,bottom-y);
    // Preserve the whole native row for the beam. The click hitbox above
    // intentionally stops short of the scrollbar and can be partially visible.
    if(geo.collectActivity&&r.Top>=clip.Top&&r.Bottom<=clip.Bottom&&r.Left>=clip.Left&&r.Right<=clip.Right){
     int ax=(int)Math.Ceiling(r.Left-origin.X),ay=(int)Math.Ceiling(r.Top-origin.Y);
     geo.AddActivityRow(ax,ay,(int)Math.Floor(r.Right-origin.X)-ax,(int)Math.Floor(r.Bottom-origin.Y)-ay,
      IsHighlightedThread(e.ClassName));
    }
   }
   if(geo.collectActivity&&geo.activityCandidates!=null){
    try{
     if(hasStatusIcon){
      geo.MatchStatus(scroll,origin,workingStatus,"running");
      geo.MatchStatus(scroll,origin,approvalStatus,"approval");
     }
     geo.activitySampled=sampled;
     geo.activityScroller=scroll;
    }catch{geo.activityInvalidated=true;}
   }
  }
 }
 public static SideGeo Read(IntPtr host,Color prior,bool inspect=false){
  long started=Stopwatch.GetTimestamp();
  bool parked=inspect&&Sys.IsIconic(host);
  if(!parked&&!Sys.Visible(host))return null;
  Sys.Box client;if(!Sys.GetClientRect(host,out client))return null;
  Pt origin=Sys.Origin(host);
  var doc=AutomationElement.FromHandle(host).FindFirst(TreeScope.Descendants,document);if(doc==null)return null;
  var area=doc.Current.BoundingRectangle;
  if(area.IsEmpty)return null;
  if(parked){origin=new Pt((int)area.Left,(int)area.Top);client.left=client.top=0;client.right=(int)area.Width;client.bottom=(int)area.Height;}
  var dpi=Sys.GetDpiForWindow(host);
  AutomationElement top;
  var nav=FindHeader(doc,origin,client.Width,client.Height,dpi,prior,parked,out top);
  if(nav==null)return null;
  var tw=TreeWalker.RawViewWalker;
  var b=nav.button;double sc=b.scale;
  Color fill=parked?prior:Sys.Sample(host,origin.X+b.rightBoundary-(int)Math.Ceiling(2*sc),origin.Y+b.y+b.h/2,prior);
  nav.body.fill=b.fill=fill;nav.body.light=b.light=BeamPalette.IsLight(fill);
  // Conversation identity is unrelated to finding the toolbar. Only the
  // existing dashboard scope and navigation checks consume this digest.
  try{nav.body.titleKey=b.titleKey=Locate.Digest(doc.Current.Name);}catch{nav.body.titleKey=b.titleKey="";}
  if(!parked&&(!Sys.Visible(host)||Sys.Origin(host)!=origin||Sys.GetDpiForWindow(host)!=dpi))return null;
  if(!parked){
   nav.readStarted=started;
   try{
    var scroll=tw.GetParent(top).Current.BoundingRectangle;
    int footer=(int)Math.Floor(scroll.Bottom-origin.Y);
    if(client.Height-footer>=28*sc&&client.Height-footer<=68*sc)nav.footerTop=footer;
   }catch{}
   var prefs=PanelPrefs.Live;
   nav.collectActivity=!inspect&&prefs.enabled&&prefs.motion&&prefs.sidebarRunningBeam&&Sys.GetForegroundWindow()==host;
   try{FindNavigation(top,nav,origin);}catch{nav.activityInvalidated=true;}
   try{nav.nativePopup=OverlayPresent(doc,nav,origin);}catch{nav.overlayReadFailed=true;}
  }
  return nav;
 }
}
internal sealed class BoardPipe:IDisposable{
 readonly Process process;
 readonly JavaScriptSerializer json=new JavaScriptSerializer();
 volatile bool closing;
 public Action<BoardData> Received;
 public BoardPipe(Action<BoardData> receive){
  Received=receive;
  var exe=RuntimePath.Node;
  var start=new ProcessStartInfo(exe,"--no-warnings \"board.mjs\""){
   WorkingDirectory=AppDomain.CurrentDomain.BaseDirectory,UseShellExecute=false,WindowStyle=ProcessWindowStyle.Hidden,CreateNoWindow=true,RedirectStandardInput=true,RedirectStandardOutput=true,RedirectStandardError=true,StandardOutputEncoding=new UTF8Encoding(false)};
  foreach(var k in new[]{"NODE_OPTIONS","NODE_PATH","NODE_DEBUG","NODE_COMPILE_CACHE","NODE_V8_COVERAGE","CODEX_THREAD_ID"})start.EnvironmentVariables.Remove(k);
  process=new Process{StartInfo=start};
  process.OutputDataReceived+=(s,e)=>{
   if(closing)return;
   try{if(e.Data!=null){var r=json.Deserialize<BoardData>(e.Data);if(r!=null){receive(r);return;}}}catch{}
   receive(new BoardData{error="READ_ERROR"});
  };
  process.ErrorDataReceived+=(s,e)=>{};
  process.Start();process.StandardInput.AutoFlush=true;process.BeginOutputReadLine();process.BeginErrorReadLine();
 }
 public void Query(string cmd){process.StandardInput.WriteLine(cmd);}
 public void Dispose(){
  closing=true;
  try{if(!process.HasExited){process.StandardInput.WriteLine("quit");process.StandardInput.Close();}}catch{}
  ThreadPool.QueueUserWorkItem(delegate{
   try{if(!process.WaitForExit(1500)&&!process.HasExited)process.Kill();}catch{}finally{process.Dispose();}
  });
 }
}
internal sealed class ConfigPT{
 public bool auto{get;set;} public bool shortNum{get;set;} public bool estimate{get;set;} public int theme{get;set;}
 [ScriptIgnore] public int start{get;set;}
 public ConfigPT(){auto=true;estimate=true;start=5;}
 static string FilePath{get{return Path.Combine(PanelPrefs.Root,"display-preferences.json");}}
 public static ConfigPT Load(){
  try{if(File.Exists(FilePath)&&new FileInfo(FilePath).Length<2048){var q=new JavaScriptSerializer().Deserialize<ConfigPT>(File.ReadAllText(FilePath));
   if(q!=null&&q.theme>=0&&q.theme<=2){q.start=5;return q;}}}catch{}return new ConfigPT();
 }
 public bool Save(){
  try{File.WriteAllText(FilePath,new JavaScriptSerializer().Serialize(this),new UTF8Encoding(false));return true;}catch{return false;}
 }
}
internal sealed class Hit {
 public string id;public RectangleF r;
 public Hit(string name,float x,float y,float w,float h){id=name;r=new RectangleF(x,y,w,h);}
}
internal sealed class BoardView {
 public BoardData data;
 public ConfigPT prefs;
 public int tab,range,source,model,page,filter,bucket,menu,selected=-1,take=10,modelPage,menuPage;
 public bool reverse,busy,byCount,saveError,temporaryRange,partialFilters;
 bool isolated;
 string customStart="",customEnd="";
 public int progress,of;
 public string hover="",key="";
 public float width,height;
 public readonly List<Hit> regions=new List<Hit>();
 public static string[] titles={"概览","请求事件","错误事件","设置"};
 public static string[] ranges={"当前会话","今天","昨天","近 7 天","近 30 天","本次周期","全部时间","本月","近 24 小时","本周","上次自定义"};
 static readonly string[] presets={"current","today","yesterday","7d","30d","weeklyQuota","all","month","24h","week","custom"};
 static readonly int[] boardRanges={0,1,2,3,4,9,5,6,7,8,10};
 static readonly string[] ordinaryRanges=ranges.Take(10).ToArray();
 public string[] AvailableRanges{get{return customStart.Length>0?ranges:ordinaryRanges;}}
 public static string[] sources={"全部来源","桌面","命令行","子任务","其他来源"};
 public static string[] filters={"全部请求","命中低于 50%","有速度样本","含推理输出"};
 public static string[] themes={"跟随应用","浅色","深色"};
 public BoardView(ConfigPT cfg){prefs=cfg;range=cfg.start>=0&&cfg.start<presets.Length?cfg.start:5;isolated=ViewMemory.IsTestHost();}
 static bool HasDates(ViewMemory saved){
  DateTime start,end;
  return DateTime.TryParseExact(saved.start,"yyyy-MM-dd",CultureInfo.InvariantCulture,DateTimeStyles.None,out start)&&
    DateTime.TryParseExact(saved.end,"yyyy-MM-dd",CultureInfo.InvariantCulture,DateTimeStyles.None,out end)&&start<=end;
 }
 public static BoardView FromHistory(ConfigPT cfg,bool isolated){
  var saved=ViewMemory.Load(isolated);
  int index=Array.IndexOf(presets,saved.preset);
  bool dated=HasDates(saved);
  if(index==10&&!dated)index=-1;
  // A fallback is a presentation choice only. Opening the board never
  // writes over a date range or a filter saved by the full panel.
  cfg.start=index<0?5:index;
  return new BoardView(cfg){isolated=isolated,temporaryRange=index<0,
   customStart=dated?saved.start:"",customEnd=dated?saved.end:"",
   source=saved.source=="app"?1:saved.source=="cli"?2:0,
   partialFilters=saved.source!="all"&&saved.source!="app"&&saved.source!="cli"||
                  saved.device!="all"&&saved.device!="local"||saved.models!=null&&saved.models.Length>0};
 }
 public string Request(bool refresh){
  return new JavaScriptSerializer().Serialize(new{range=boardRanges[range],start=range==10?customStart:"",end=range==10?customEnd:"",
   key,source,model,page,take,errors=tab==2,filter=tab==1?filter:0,bucket=tab==1?bucket:0,reverse,estimate=prefs.estimate,refresh,progress=true});
 }
 public void Set(BoardData d){
  data=d;busy=false;progress=of=0;if(!d.ok)return;
  page=d.page;model=d.model;if(selected>=d.rows.Length)selected=-1;
 }
 public string HitAt(float x,float y){
  for(int i=regions.Count-1;i>=0;i--)if(regions[i].r.Contains(x,y))return regions[i].id;
  return "";
 }
 public int Change(string op,bool persist=true){
  if(op=="close")return -1;
  if(op=="refresh")return 2;
  if(op=="cancel"||String.IsNullOrEmpty(op)){menu=0;return 0;}
  int arg=0;int colon=op.IndexOf(':');string action=op;
  if(colon>0){action=op.Substring(0,colon);Int32.TryParse(op.Substring(colon+1),out arg);}
  if(action=="menu"){menu=menu==arg?0:arg;menuPage=0;return 0;}
  if(action=="list"){menuPage=Math.Max(0,menuPage+arg);return 0;}
  menu=0;
  if(action=="events"){tab=1;page=0;filter=bucket=0;selected=-1;return 1;}
  if(action=="chart"){byCount=!byCount;return 0;}
  if(action=="models"){modelPage=Math.Max(0,modelPage+arg);return 0;}
  if(action=="row"){selected=selected==arg?-1:arg;return 0;}
  if(action=="cell"){if(data==null||arg<0||arg>=data.heat.Length||data.heat[arg].n==0)return 0;tab=1;bucket=arg+1;filter=0;page=0;selected=-1;return 1;}
  if(action=="cfg"){
   if(arg==1)prefs.auto=!prefs.auto;if(arg==2)prefs.shortNum=!prefs.shortNum;
   if(arg==3)prefs.estimate=!prefs.estimate;
   if(persist)saveError=!prefs.Save();return 0;
  }
  if(action=="theme"){
   prefs.theme=arg;
   if(persist)saveError=!prefs.Save();return 0;
  }
  if(action=="range"||action=="initial"){
   if(colon<0||!Int32.TryParse(op.Substring(colon+1),out arg)||arg<0||arg>=presets.Length)return 0;
   if(arg==10){
    if(customStart.Length==0)return 0;
    if(persist){
     var latest=ViewMemory.Load(isolated);
     if(!HasDates(latest)){saveError=true;return 0;}
     customStart=latest.start;customEnd=latest.end;
    }
   }
   prefs.start=range=arg;temporaryRange=false;selected=-1;page=modelPage=model=bucket=filter=0;
   if(persist)saveError=!ViewMemory.RememberPreset(isolated,presets[arg]);
   data=null;
   return tab==3?0:1;
  }
  selected=-1;
  if(action=="page"){page=Math.Max(0,Math.Min(Math.Max(0,data.pages-1),page+arg));return 1;}
  page=0;modelPage=0;
  if(action=="order"){reverse=!reverse;return 1;}
  if(action=="unbucket"){bucket=0;return 1;}
  if(action=="filter"){filter=arg;bucket=0;return 1;}
  bucket=0;filter=0;
  if(action=="tab"){tab=arg;reverse=false;return tab==3?0:1;}
  if(action=="source"){source=arg;model=0;return 1;}
  if(action=="model"){model=arg;return 1;}
  if(action=="drill"){model=arg;tab=1;return 1;}
  return 0;
 }
}

internal sealed class Dash {
 readonly Graphics g;
 readonly BoardView v;
 readonly BoardData d;
 readonly Ink c;
 readonly bool light;
 readonly float W,H,X,R,B;
 readonly Color[] palette;
 const float gutter=14;
 float footer;
 // The upstream sidebar uses Material Symbols "tune" at 16 DIP; the page header
 // uses 18 DIP.  The source glyph has a 960-unit em, 60-unit rounded strokes
 // and staggered vertical faders, not three horizontal lines with circular dots.
 static int Snap(double value){return (int)Math.Round(value,MidpointRounding.AwayFromZero);}
 static void TuneStroke(Graphics g,SolidBrush brush,int x,int y,int w,int h){
  if(w<1||h<1)return;
  int d=Math.Min(w,h);
  if(d==1){
   g.SmoothingMode=SmoothingMode.None;g.PixelOffsetMode=PixelOffsetMode.None;
   g.FillRectangle(brush,x,y,w,h);return;
  }
  // Grid-aligned sides stay solid. Only the two rounded tips need antialiasing.
  g.SmoothingMode=SmoothingMode.AntiAlias;g.PixelOffsetMode=PixelOffsetMode.Half;
  using(var path=new GraphicsPath()){
   if(w>h){path.AddArc(x,y,d,d,90,180);path.AddArc(x+w-d,y,d,d,270,180);}
   else{path.AddArc(x,y,d,d,180,180);path.AddArc(x,y+h-d,d,d,0,180);}
   path.CloseFigure();g.FillPath(brush,path);
  }
 }
 public static void Sliders(Graphics g,float cx,float cy,float scale,Color color){
  var saved=g.Save();
  try{
   var bounds=new[]{new PointF(cx-8f*scale,cy-8f*scale),new PointF(cx+8f*scale,cy+8f*scale)};
   g.TransformPoints(CoordinateSpace.Device,CoordinateSpace.World,bounds);
   g.ResetTransform();g.PageUnit=GraphicsUnit.Pixel;
   double unit=(bounds[1].X-bounds[0].X)/960.0;
   double x=(bounds[0].X+bounds[1].X)*.5,y=(bounds[0].Y+bounds[1].Y)*.5;
   int width=Math.Max(1,Snap(60*unit)),gap=Math.Max(1,Snap(60*unit));
   int left=Snap(x-360*unit),right=Snap(x+360*unit);
   int middle=Snap(y-width*.5),delta=Snap(248*unit);
   using(var fill=new SolidBrush(color)){
    for(int i=0;i<3;i++){
     int row=middle+(i-1)*delta;
     int thumb=Snap(x+(i==0?143:i==1?-143:-23)*unit-width*.5);
     int length=Math.Max(width+2,Snap((i==1?226:225)*unit));
     int top=Snap(row+(width-length)*.5);
     if(i==1){
      TuneStroke(g,fill,left,row,thumb+width-left,width);
      TuneStroke(g,fill,thumb+width+gap,row,right-thumb-width-gap,width);
     }else{
      TuneStroke(g,fill,left,row,thumb-gap-left,width);
      TuneStroke(g,fill,thumb,row,right-thumb,width);
     }
     TuneStroke(g,fill,thumb,top,width,length);
    }
   }
  }finally{g.Restore(saved);}
 }
 public static bool HasQuick(Spot s){
  // Keep the name legible before reserving the secondary 27 DIP target.
  return PanelPrefs.Live.titlebarQuickPanel&&s.w>=(PanelPrefs.Live.sidebar?95:86)*s.scale;
 }
 public static int QuickLeft(Spot s){
  // WM_LBUTTONDOWN supplies integer client coordinates. Ceil keeps exactly
  // the prior 27 DIP hit range, including at 125% and 175%.
  return HasQuick(s)?(int)Math.Ceiling(s.w-27*s.scale):s.w;
 }
 public static bool QuickHit(Spot s,int x){return x>=QuickLeft(s)&&x<s.w;}
 public static Bitmap Button(Spot s,bool active,bool hot){
  Bitmap b=new Bitmap(s.w,s.h,PixelFormat.Format32bppRgb);
  using(var g=Graphics.FromImage(b)){g.Clear(s.fill);g.SmoothingMode=SmoothingMode.AntiAlias;g.TextRenderingHint=TextRenderingHint.AntiAliasGridFit;
   float z=(float)s.scale,w=s.w/z,h=s.h/z;g.ScaleTransform(z,z);var c=new Ink(s.light);
   if(active||hot)Rich.Box(g,active?Color.FromArgb(41,c.blue):Color.FromArgb(24,c.main),0,0,w,h,7);
   int split=QuickLeft(s);bool quick=split<s.w;
   if(quick){
    float x=w-13,mid=h/2;
    using(var p=new Pen(active?c.blue:c.main,1.3f)){
     g.DrawRectangle(p,x-6,mid-5,12,10);g.DrawLine(p,x+1,mid-5,x+1,mid+5);
     g.DrawLine(p,x-4,mid-2,x-1,mid-2);g.DrawLine(p,x-4,mid+1,x-2,mid+1);
    }
    var saved=g.Save();
    try{
     g.ResetTransform();g.PageUnit=GraphicsUnit.Pixel;g.SmoothingMode=SmoothingMode.None;
     int y1=Snap((mid-7)*z),y2=Snap((mid+7)*z);
     using(var line=new SolidBrush(Color.FromArgb(42,c.main)))
      g.FillRectangle(line,split,y1,Math.Max(1,Snap(z)),y2-y1);
    }finally{g.Restore(saved);}
    w=split/z;
   }
   // Pausing the automatic features must leave a recognizable way back to
   // settings, without rewriting the user's compact-sidebar preference.
   bool tiny=w<67||PanelPrefs.Live.enabled&&!PanelPrefs.Live.sidebar;
   float iconX=tiny?w/2:w<82?9.5f:11;
   Sliders(g,iconX,h/2,1,active?c.blue:c.main);
   if(!tiny){
    // Rich.Text renders grid-fitted device-pixel fonts; snap both edges once,
    // including the fractional-DPI reserved quick-panel region.
    int labelLeft=Snap((w<82?18:22)*z),labelRight=split-Math.Max(1,Snap(z));
    Rich.Text(g,"Powertools",labelLeft/z,0,(labelRight-labelLeft)/z,h,w<82?10.5f:quick?11.2f:12.3f,active?c.blue:c.main,1,active,true);
   }
   if(PanelPrefs.Live.enabled&&PanelPrefs.Live.taskbarBadge&&s.badge>0){
    // Reserve the clear top edge above the wordmark. The narrow, icon-only
    // variant keeps the badge in the corner outside the upper track.
    int height=(int)Math.Floor(8.5*z),width=Snap(10*z);
    int left=Math.Min(split-width,Snap((iconX+6.5f)*z));
    var saved=g.Save();
    try{
     g.ResetTransform();g.PageUnit=GraphicsUnit.Pixel;g.PixelOffsetMode=PixelOffsetMode.Half;
     g.SetClip(new Rectangle(left,0,width,height),CombineMode.Intersect);
     Rich.Box(g,c.blue,left,0,width,height,height*.5f);
     Rich.Text(g,s.badge>9?"+":s.badge.ToString(),left,0,width,height,8*z,s.light?Color.White:Color.Black,1,true,true);
    }finally{g.Restore(saved);}
   }
  }return b;
 }
 public static Bitmap Render(Spot s,BoardView view){
  Bitmap b=new Bitmap(s.w,s.h,PixelFormat.Format32bppRgb);
  using(var g=Graphics.FromImage(b)){
   g.SmoothingMode=SmoothingMode.AntiAlias;g.TextRenderingHint=TextRenderingHint.AntiAliasGridFit;
   float z=(float)s.scale;g.ScaleTransform(z,z);view.regions.Clear();view.width=s.w/z;view.height=s.h/z;
   new Dash(g,view,view.prefs.theme==0?s.light:view.prefs.theme==1).Draw();
  }return b;
 }
 Dash(Graphics graphics,BoardView view,bool isLight){
  g=graphics;v=view;d=v.data;light=isLight;c=new Ink(light);W=v.width;H=v.height;
  B=Math.Min(880,W-40);X=(W-B)/2;R=X+B;footer=H-35;
  c.bg=Rich.C(light?"#F6F7FA":"#17181B");c.muted=Rich.C(light?"#FFFFFF":"#222429");
  c.line=Rich.C(light?"#DEE2E9":"#383B43");c.dim=Rich.C(light?"#687182":"#A1A8B7");
  palette=new[]{c.blue,c.green,c.indigo,c.amber,c.red,Rich.C("#7A9CBC")};
 }
 string Num(long? n){
  return n.HasValue&&v.prefs.shortNum&&n>=10000?Numbers.Abbrev(n.Value,false):Rich.N(n);
 }
 static string Ab(long? n){return n.HasValue?Numbers.Abbrev(n.Value,false):"—";}
 void T(string s,float x,float y,float w,float h,float size=12,Color? ink=null,int align=0,bool bold=false,bool tight=false){
  Rich.Text(g,s,x,y,w,h,size,ink??c.main,align,bold,tight);
 }
 void Background(float x,float y,float w,float h,Color? fill=null,float r=11){
  Rich.Box(g,c.line,x,y,w,h,r);Rich.Box(g,fill??c.muted,x+.8f,y+.8f,w-1.6f,h-1.6f,r-.6f);
 }
 void Rule(float x,float y,float w){using(var p=new Pen(c.line,.85f))g.DrawLine(p,x,y,x+w,y);}
 void Hit(string id,float x,float y,float w,float h){v.regions.Add(new Hit(id,x,y,w,h));}
 void Btn(string id,string label,float x,float y,float w,float h,bool on=false,bool disabled=false,bool transparent=false){
  var hover=v.hover==id&&!disabled;
  if(!transparent&&!on)Background(x,y,w,h,c.muted,7);
  if(on||hover)Rich.Box(g,Color.FromArgb(on?41:24,c.blue),x,y,w,h,7);
  T(label,x+4,y,w-8,h,12,disabled?Color.FromArgb(95,c.dim):on||hover?c.blue:c.main,1,on,true);
  if(!disabled)Hit(id,x,y,w,h);
 }
 void Draw(){
  g.Clear(c.bg);
  Rich.Box(g,Color.FromArgb(31,c.blue),X,13,33,33,9);Sliders(g,X+16.5f,29.5f,18f/16f,c.blue);T("Powertools",X+43,10,127,39,18,c.main,0,true);
  float navX=R-388;
  Rich.Box(g,light?Rich.C("#E9ECF1"):Rich.C("#282B30"),navX,12,305,35,16);
  float at=navX+3;
  for(int j=0;j<4;j++){
   float w=j==1||j==2?85:64;
   if(v.tab==j)Rich.Box(g,light?Color.White:Rich.C("#454A53"),at,15,w,29,14);
   T(BoardView.titles[j],at,15,w,29,12.2f,v.tab==j?c.main:v.hover=="tab:"+j?c.blue:c.dim,1,v.tab==j);
   Hit("tab:"+j,at,14,w,31);at+=w;
  }
  for(int i=0;i<2;i++){
   string id=i==0?"refresh":"close";float left=R-72+i*39;
   if(v.hover==id)Rich.Box(g,Color.FromArgb(24,c.main),left,13,32,33,8);
   using(var pen=new Pen(i==0&&v.busy?c.blue:c.dim,1.5f)){
    pen.StartCap=pen.EndCap=LineCap.Round;
    float x=left+16,y=29.5f;
    if(i==0){g.DrawArc(pen,x-7,y-7,14,14,-55,293);g.DrawLines(pen,new[]{new PointF(x+.7f,y-3),new PointF(x+5.5f,y-4),new PointF(x+5,y-9)});}
    else{g.DrawLine(pen,x-5,y-5,x+5,y+5);g.DrawLine(pen,x+5,y-5,x-5,y+5);}
   }
   Hit(id,left,13,32,33);
  }
  Rule(0,57,W);
  if(v.tab==3)Settings();
  else {
   Filters();
   if(d==null||!d.ok){
    string msg=v.busy?"正在读取本机用量":d!=null&&d.error=="NO_WEEK"?"尚无有效的本次周期记录":d!=null&&d.error=="INVALID_DATE"?"自定义日期无效，请重新选择统计范围":d!=null&&d.error=="NO_THREAD"?"当前页面无法唯一匹配对话":d!=null&&d.error=="MULTI_SCOPE"?"存在多个档案，已停止合并": "暂时无法读取用量记录";
    T(msg,X,H*.39f,B,40,17,c.main,1,true);
    if(v.busy){
     float xx=W/2-125;Rich.Box(g,c.line,xx,H*.39f+51,250,5,2.5f);
     Rich.Box(g,c.blue,xx,H*.39f+51,250f*v.progress/Math.Max(1,v.of),5,2.5f);
     T(v.of>0?v.progress+" / "+v.of+" 份记录":"首次汇总需要几秒",X,H*.39f+66,B,24,12,c.dim,1);
    }else Btn("range:1","查看今天",W*.5f-56,H*.39f+54,112,33,true);
   }else if(v.tab==0)Overview();else Events();
  }
  Rule(X,footer,B);
  string note=v.saveError?"设置未能保存":v.temporaryRange?"备用视图暂用本次周期，已保留原统计范围":
   v.partialFilters?"备用视图仅统计本机，部分筛选未应用":v.tab==3?"设置保存在这台电脑上":
   v.busy?(v.of>0?"正在更新  "+v.progress+" / "+v.of:"正在更新…"):d==null||!d.ok?"本地数据":
   d.missing+d.broken>0?"已统计可读记录  ·  缺少 "+d.missing+" 份，损坏 "+d.broken+" 行":
   "本机记录  ·  "+Rich.N(d.sessions)+" 个会话  ·  "+Rich.N(d.sum.n)+" 次请求";
  T(note,X,footer+1,B*.65f,32,11,c.dim);
  T(d!=null&&d.ok?(PanelPrefs.Live.enabled&&v.prefs.auto?"自动刷新  ·  ":"更新于  ")+d.asOf:"Powertools  ·  Codex",R-B*.33f,footer+1,B*.33f,32,11,c.dim,2);
  if(v.menu>0)Menu();
 }
 void Filters(){
  string model=v.model>0&&d!=null&&d.names!=null&&v.model<=d.names.Length?d.names[v.model-1]:"全部模型";
  Btn("menu:1",BoardView.ranges[v.range]+"   ▾",X,71,103,30,v.menu==1);
  Btn("menu:2",BoardView.sources[v.source]+"   ▾",X+111,71,108,30,v.menu==2);
  Btn("menu:3",model+"   ▾",X+227,71,151,30,v.menu==3);
  if(d!=null&&d.ok)T(d.from+"  –  "+d.until,X+390,71,B-390,30,11.3f,c.dim,2,false,true);
 }
 void Menu(){
  string[] values=null;float x=X,y=105,w=167;string cmd="";
  if(v.menu==1){values=v.AvailableRanges;cmd="range";}
  if(v.menu==2){values=BoardView.sources;cmd="source";x+=111;}
  if(v.menu==3){values=new[]{"全部模型"}.Concat(d!=null&&d.names!=null?d.names:new string[0]).ToArray();cmd="model";x+=227;w=223;}
  if(v.menu==4){values=BoardView.filters;cmd="filter";x=R-194;y=163;w=192;}
  if(values==null)return;
  int page=Math.Min((values.Length-1)/7,v.menuPage);
  int n=Math.Min(7,values.Length-7*page);
  float h=12+31*n+(values.Length>7?33:0);
  Hit("cancel",0,0,W,H);Rich.Box(g,Color.FromArgb(44,Color.Black),x-3,y+1,w+6,h+5,11);Background(x,y,w,h,c.muted,9);
  for(int i=0;i<n;i++){int j=i+page*7;bool chosen=(cmd=="model"?v.model:cmd=="range"?v.range:cmd=="filter"?v.filter:v.source)==j;
   Btn(cmd+":"+j,values[j],x+6,y+6+31*i,w-12,30,chosen,false,true);}
  if(values.Length>7){Btn("list:-1","上一组",x+6,y+h-35,w/2-9,29,false,page==0);Btn("list:1","下一组",x+w/2+2,y+h-35,w/2-9,29,false,7*(page+1)>=values.Length);}
 }
 void Metric(int id,float x,float y,float w,float h,string label,string value,string detail,Color accent){
  Background(x,y,w,h);T(label,x+15,y+10,w-58,23,12,c.dim,0,true);
  Rich.Box(g,Color.FromArgb(28,accent),x+w-39,y+10,24,24,6);
  if(id==2)Rich.Dial(g,x+w-27,y+22,accent,d.sum.speed);
  else if(id==1)Rich.Ring(g,x+w-27,y+22,6,d.sum.hit,accent,2);
  else{using(var pen=new Pen(accent,1.4f)){for(int k=0;k<3;k++)g.DrawLine(pen,x+w-33+k*5,y+27,x+w-33+k*5,y+22-k*3);}}
  T(value,x+14,y+34,w-28,33,22,c.main,0,true,true);T(detail,x+15,y+67,w-30,20,10.8f,c.dim,0,false,true);
  if(h>=108){
   var a=d.series.Select(z=>id==0?(double)z.total:id==1?z.hit.GetValueOrDefault():z.speed.GetValueOrDefault()).ToArray();
   double max=Math.Max(.01,a.Max());
   float left=x+14,bottom=y+h-11,ww=w-28,hh=h-103;
   var pts=a.Select((val,i)=>new PointF(left+ww*i/Math.Max(1,a.Length-1),bottom-(float)(hh*val/max))).ToArray();
   using(var path=new GraphicsPath()){
    path.AddLines(pts);path.AddLine(pts.Last(),new PointF(left+ww,bottom+3));path.AddLine(left+ww,bottom+3,left,bottom+3);path.CloseFigure();
    using(var gradient=new LinearGradientBrush(new RectangleF(left,bottom-hh-1,ww,hh+5),Color.FromArgb(66,accent),Color.FromArgb(1,accent),90f))g.FillPath(gradient,path);
   }
   using(var pen=new Pen(accent,1.5f)){pen.LineJoin=LineJoin.Round;g.DrawLines(pen,pts);}
  }
 }
 void Overview(){
  var s=d.sum;float w=(B-28)/3,h=H>670?132:H>588?114:95;
  Metric(0,X,115,w,h,"累计 Token",Num(s.total),"输入 "+Ab(s.input)+"  /  输出 "+Ab(s.output),c.blue);
  Metric(1,X+w+gutter,115,w,h,"缓存命中率",Rich.P(s.hit),"缓存复用 "+Ab(s.cached)+" Token",c.green);
  Metric(2,X+2*(w+gutter),115,w,h,"平均输出速度",Rich.F(s.speed," tok/s"),"峰值 "+Rich.F(s.peak)+"  ·  "+Rich.N(s.measured)+" 次计时",c.indigo);
  float y=115+h+14, hh=H>=690?185:H>=600?151:123;
  float split=B>=705?B*.65f:B*.615f;
  Heat(X,y,split-7,hh);Distribution(X+split+7,y,B-split-7,hh);
  y+=hh+14;
  if(footer-y>=226){Health(X,y,B,91);y+=105;}
  if(footer-y>=100)Models(X,y,B,footer-y-10);else Btn("events","查看 "+Rich.N(s.n)+" 条请求  ›",X,y,B,31,true);
 }
 void Heat(float x,float y,float w,float h){
  Background(x,y,w,h);T("用量热力图",x+15,y+8,110,25,13,c.main,0,true);
  Btn("chart",v.byCount?"请求次数 ⇄":"Token ⇄",x+w-105,y+7,92,25,false,false,true);
  float left=x+16,top=y+42,ww=w-32,height=h-72;
  int cols=42;int rows=7;
  double valueMax=0;long[] vals=new long[cols*rows];
  for(int i=0;i<vals.Length;i++){
   int start=i*d.heat.Length/vals.Length,end=(i+1)*d.heat.Length/vals.Length;
   for(int z=start;z<end;z++)vals[i]+=v.byCount?d.heat[z].n:d.heat[z].tok;
   valueMax=Math.Max(valueMax,vals[i]);
  }
  string tip=null;
  for(int i=0;i<vals.Length;i++){
   int start=i*d.heat.Length/vals.Length;
   float dx=ww/cols,dy=height/rows,xx=left+(i/rows)*dx,yy=top+(i%rows)*dy;
   string id="cell:"+start;
   var color=vals[i]==0?(light?Rich.C("#E8ECF3"):Rich.C("#353941")):Color.FromArgb((int)(53+193*Math.Sqrt(vals[i]/Math.Max(1,valueMax))),c.green);
   Rich.Box(g,color,xx,yy,dx-1.65f,dy-1.8f,1.6f);
   if(v.hover==id){
    using(var pen=new Pen(c.main,1.1f))g.DrawRectangle(pen,xx,yy,dx-1.65f,dy-1.8f);
    tip=d.heat[start].caption+"    "+Rich.N(vals[i])+(v.byCount?" 次":" Token");
   }
   Hit(id,xx,yy,dx,dy);
  }
  if(tip!=null)T(tip,left,y+h-26,ww,21,11,c.main,1);
  else for(int k=0;k<5;k++)T(d.ticks[k],left+k*ww/5,y+h-26,ww/5,21,10f,c.dim,k==0?0:k==4?2:1,false,true);
 }
 void Distribution(float x,float y,float w,float h){
  Background(x,y,w,h);T("模型分布",x+14,y+8,w-30,25,13,c.main,0,true);
  float diam=Math.Min(Math.Min(105,h-57),w*.36f),left=x+15,top=y+(h-diam)/2+11;
  float a=-90;int i=0;
  if(d.sum.total>0){
   foreach(var m in d.models){
    float sweep=(float)(360d*m.total/d.sum.total);
    if(sweep>0)using(var pen=new Pen(palette[i%palette.Length],Math.Max(7,diam*.145f)))g.DrawArc(pen,left+5,top+5,diam-10,diam-10,a,Math.Max(.1f,sweep-.5f));
    a+=sweep;i++;
   }
  }else Rich.Ring(g,left+diam/2,top+diam/2,diam*.38f,0,c.dim,8);
  T(d.models.Length.ToString(),left,top,diam,diam,16,c.main,1,true);
  float tx=left+diam+13,tw=x+w-tx-13;
  int max=Math.Min(d.models.Length,h>163?3:2);if(max==0){T("暂无记录",tx,top,tw,diam,11,c.dim);return;}
  for(int k=0;k<max;k++){
   var m=d.models[k];float yy=y+(h-41*max)/2+13+41*k;
   string id="model:"+(v.model==m.index?0:m.index);
   if(v.hover==id)Rich.Box(g,Color.FromArgb(26,c.blue),tx-4,yy-1,tw+7,40,5);
   Rich.Box(g,palette[k],tx,yy+8,7,7,3.5f);T(m.name,tx+12,yy,tw-12,21,11.2f,c.main,0,false,true);
   T(d.sum.total>0?Rich.P(100d*m.total/d.sum.total):"—",tx+12,yy+19,tw-12,17,10.5f,c.dim);Hit(id,tx-2,yy,tw,39);
  }
 }
 void Health(float x,float y,float w,float h){
  Background(x,y,w,h);T("模型健康时间线",x+15,y+8,160,22,13,c.main,0,true);
  T("● 有用量记录",x+w-249,y+8,97,22,11,c.green,1);T("● 重试",x+w-145,y+8,60,22,11,c.amber,1);T("● 错误",x+w-80,y+8,66,22,11,c.red,1);
  string tip="全部模型";
  for(int i=0;i<32;i++){
   var q=d.series[i];float dx=(w-160)/32,xx=x+146+dx*i;
   Color col=q.errors>0?c.red:q.retries>0?c.amber:q.n>0?c.green:c.line;
   if(v.hover=="health:"+i){tip=Rich.N(q.n)+" 次 · "+Rich.N(q.errors+q.retries)+" 异常";col=c.blue;}
   Rich.Box(g,col,xx,y+43,dx-3,22,3);Hit("health:"+i,xx,y+40,dx,29);
  }
  T(tip,x+15,y+38,121,32,11.5f,c.dim,0,false,true);
 }
 void Models(float x,float y,float w,float h){
  Background(x,y,w,h);
  T("模型数据",x+15,y+8,110,26,13,c.main,0,true);
  Btn("events","查看请求  ›",x+w-115,y+6,100,28,false,false,true);
  int per=Math.Max(1,(int)((h-67)/32));int pages=Math.Max(1,(d.models.Length+per-1)/per);v.modelPage=Math.Min(v.modelPage,pages-1);
  if(pages>1){Btn("models:-1","‹",x+116,y+7,29,25,false,v.modelPage==0);T((v.modelPage+1)+"/"+pages,x+147,y+7,52,25,11,c.dim,1);Btn("models:1","›",x+201,y+7,29,25,false,v.modelPage>=pages-1);}
  string[] labels={"模型","请求","Token","命中率","tok/s","错误"};float[] f={0,.285f,.41f,.61f,.77f,.9f,1};
  TableLine(labels,f,x+15,y+37,w-30,23,c.dim,true);
  Rule(x+14,y+63,w-28);
  for(int i=0;i<per&&i+v.modelPage*per<d.models.Length;i++){
   var r=d.models[i+v.modelPage*per];float top=y+65+i*32;string key="drill:"+r.index;
   if(v.hover==key)Rich.Box(g,Color.FromArgb(31,c.blue),x+9,top,w-18,30,5);
   TableLine(new[]{r.name,Num(r.n),Num(r.total),Rich.P(r.hit),Rich.F(r.speed),Num(r.errors)},f,x+15,top,w-30,29,c.main,false);
   Hit(key,x+10,top,w-20,30);
  }
  if(d.models.Length==0)T("所选范围暂无请求",x+10,y+64,w-20,32,12,c.dim,1);
 }
 void TableLine(string[] values,float[] split,float x,float y,float width,float height,Color col,bool head){
  for(int j=0;j<values.Length;j++)T(values[j],x+width*split[j]+3,y,width*(split[j+1]-split[j])-7,height,head?11.1f:11.9f,col,j==0?0:2,false,true);
 }

 void Events(){
  bool errors=v.tab==2;float y=116;
  Background(X,y,B,footer-y-10);
  T((errors?"错误事件":"请求事件")+"  ·  "+Rich.N(d.events),X+15,y+12,204,29,13,c.main,0,true,true);
  Btn("order",v.reverse?"最早优先 ↑":"最新优先 ↓",R-(errors?132:283),y+10,115,29);
  if(!errors)Btn("menu:4",BoardView.filters[v.filter]+"  ▾",R-157,y+10,141,29,v.menu==4);
  if(v.bucket>0&&!errors)Btn("unbucket","清除时段 ×",X+182,y+10,100,29,true);
  float[] f=errors?new[]{0f,.25f,.58f,.79f,1f}:new[]{0f,.158f,.342f,.464f,.582f,.708f,.839f,1f};
  string[] heads=errors?new[]{"时间","模型","来源","错误类型"}:new[]{"时间","模型","输入","缓存读取","命中率","输出","速度 tok/s"};
  TableLine(heads,f,X+13,y+50,B-26,26,c.dim,true);Rule(X+12,y+80,B-24);
  float bottom=footer-65;
  if(d.rows.Length==0){
   float mid=(y+80+bottom)/2;
   T(errors?"这段时间没有记录到错误":"没有符合筛选条件的请求",X+12,mid-24,B-24,30,15,c.main,1,true);
   T(errors?"仅统计本机明确记载的错误和重试事件。":"调整日期、来源或模型后再试。",X+12,mid+9,B-24,25,11.5f,c.dim,1);
  }else{
   float lineH=Math.Min(48,(bottom-y-80)/(Math.Max(1,v.take)+(v.selected>=0?1:0)));
   float pos=y+81;
   for(int i=0;i<d.rows.Length&&pos+lineH<=bottom+3;i++){
    var e=d.rows[i];string name="row:"+i;bool issues=e.kind!="usage";
    if(v.hover==name||i==v.selected)Rich.Box(g,Color.FromArgb(i==v.selected?37:22,c.blue),X+9,pos,B-18,lineH,5);
    string err=e.kind=="retry"?"流式重试":"错误记录";
    var line=errors?new[]{e.time,e.name,BoardView.sources[e.source],err}:new[]{e.time,e.name,Num(e.input),Num(e.cached),Rich.P(e.hit),Num(e.output),issues?err:(e.estimated&&e.rate.HasValue?"≈":"")+Rich.F(e.rate)};
    TableLine(line,f,X+13,pos,B-26,lineH,issues?e.kind=="retry"?c.amber:c.red:c.main,false);
    Hit(name,X+10,pos,B-20,lineH);pos+=lineH;
    if(i==v.selected){
     string hint=BoardView.sources[e.source]+"    ·    "+(issues?err+"，未保存原始错误文本":"累计 "+Rich.N(e.total)+" Token    ·    推理 "+Rich.N(e.think)+"    ·    "+(e.ms.HasValue?"耗时 "+(e.ms.Value/1000.0).ToString("0.00")+" s":"无计时样本"));
     T(hint,X+18,pos,B-36,lineH,11.3f,c.dim,0,false,true);pos+=lineH;
    }
    Rule(X+14,pos,B-28);
   }
  }
  Rule(X+14,bottom+4,B-28);
  T("第 "+Rich.N(d.page+1)+" / "+Rich.N(d.pages)+" 页",X+17,bottom+9,170,36,11.8f,c.dim);
  Btn("page:-1000000","首页",R-288,bottom+12,53,29,false,d.page==0);
  Btn("page:-1","上一页",R-229,bottom+12,71,29,false,d.page==0);
  Btn("page:1","下一页",R-152,bottom+12,71,29,false,d.page+1>=d.pages);
  Btn("page:1000000","末页",R-75,bottom+12,59,29,false,d.page+1>=d.pages);
 }
 void Settings(){
  float y=78;
  T("显示与统计",X,y,B,24,16,c.main,0,true);y+=37;
  float h=Math.Min(78,(footer-y-18)/5);
  Background(X,y,B,h*5);
  string[] labels={"外观","统计范围","自动刷新","紧凑数字","计入估算速度"};
  string[] hints={"用量面板随 Codex 切换，或指定一种外观。","各面板共用上次选择。","仅在概览可见时，每 30 秒更新。","汇总数字使用 k、M 和 B 单位。","请求起点缺失时使用日志边界，标记为 ≈。"};
  for(int j=0;j<5;j++){
   float row=y+j*h;
   if(j>0)Rule(X+16,row,B-32);
   T(labels[j],X+18,row+h/2-22,193,22,13,c.main,0,true);
   T(hints[j],X+18,row+h/2+3,j==1?Math.Max(153,B-438):B-256,20,11.4f,c.dim,0,false,true);
   if(j<=1){
    var arr=j==0?BoardView.themes:v.AvailableRanges;
    int columns=j==0?arr.Length:(arr.Length+1)/2;
    float cw=j==0?75:Math.Min(78,(B-196)/columns),bh=j==0?27:Math.Min(27,(h-4)/2);
    for(int i=0;i<arr.Length;i++)Btn((j==0?"theme:":"initial:")+i,arr[i],R-17-cw*(columns-i%columns),
      row+(h-(j==0?bh:2*bh))/2+(i/columns)*bh,cw-3,bh,(j==0?v.prefs.theme:v.prefs.start)==i,false,true);
   }else{
    bool active=j==2?v.prefs.auto:j==3?v.prefs.shortNum:v.prefs.estimate;
    float xx=R-63,yy=row+h/2-11;
    Rich.Box(g,active?c.blue:c.line,xx,yy,42,22,11);
    Rich.Box(g,Color.White,xx+(active?22:3),yy+3,16,16,8);
    Hit("cfg:"+(j-1),xx-7,yy-7,56,36);
   }
  }
 }
}
// Apply masks only to our own child surface. The desktop/app window and
// WebView controller never change ownership or receive injected input.
internal sealed class PanelMask:IDisposable {
 [DllImport("gdi32.dll")] static extern IntPtr CreateRectRgn(int l,int t,int r,int b);
 [DllImport("gdi32.dll")] static extern int CombineRgn(IntPtr dst,IntPtr a,IntPtr b,int mode);
 [DllImport("user32.dll")] static extern int GetWindowRgn(IntPtr hwnd,IntPtr rgn);
 [DllImport("user32.dll")] static extern int SetWindowRgn(IntPtr hwnd,IntPtr rgn,bool repaint);
 [DllImport("kernel32.dll")] static extern uint GetCurrentProcessId();
 IntPtr target,original;
 bool clipped,hidden;
 int width,height;
 Rectangle[] last;
 static bool Ours(IntPtr hwnd){
  uint id;if(hwnd==IntPtr.Zero||!Sys.IsWindow(hwnd))return false;
  Sys.GetWindowThreadProcessId(hwnd,out id);
  return id==GetCurrentProcessId()&&(Sys.GetWindowLong(hwnd,-16)&0x40000000)!=0;
 }
 void Conceal(){
  if((Sys.GetWindowLong(target,-16)&0x10000000)!=0){Sys.ShowWindow(target,0);hidden=true;}
 }
 bool Reveal(){
  if(!hidden)return true;
  if(!Sys.SetWindowPos(target,IntPtr.Zero,0,0,0,0,0x257))return false;
  hidden=false;return true;
 }
 bool ClearRegion(){
  if(!clipped)return true;
  if(SetWindowRgn(target,original,true)==0)return false;
  original=IntPtr.Zero;clipped=false;last=null;return true;
 }
 public bool Reset(){
  bool ok=true;
  if(Ours(target))ok=ClearRegion()&&Reveal();
  if(original!=IntPtr.Zero)Sys.DeleteObject(original);
  original=target=IntPtr.Zero;last=null;hidden=clipped=false;return ok;
 }
 public bool Apply(IntPtr hwnd,Spot bounds,Rectangle[] exclusions){
  if(hwnd!=target){Reset();if(!Ours(hwnd))return false;target=hwnd;}
  if(!Ours(hwnd)||bounds==null)return false;
  if(exclusions==null){Conceal();return true;}
  if(exclusions.Length==0){
   if(!ClearRegion()){Conceal();return false;}return Reveal();
  }
  if(clipped&&bounds.w==width&&bounds.h==height&&last!=null&&last.SequenceEqual(exclusions))return Reveal();
  IntPtr outer=CreateRectRgn(0,0,bounds.w,bounds.h);
  try{
   if(outer==IntPtr.Zero)return false;
   if(!clipped&&original==IntPtr.Zero){
    var existing=CreateRectRgn(0,0,0,0);if(existing==IntPtr.Zero)return false;
    if(GetWindowRgn(hwnd,existing)>0)original=existing;else Sys.DeleteObject(existing);
   }
   if(original!=IntPtr.Zero&&CombineRgn(outer,outer,original,1)==0)return false;
   foreach(var rect in exclusions){
    var hole=CreateRectRgn(rect.Left,rect.Top,rect.Right,rect.Bottom);
    if(hole==IntPtr.Zero)return false;
    try{if(CombineRgn(outer,outer,hole,4)==0)return false;}finally{Sys.DeleteObject(hole);}
   }
   if(SetWindowRgn(hwnd,outer,true)==0)return false;
   outer=IntPtr.Zero;last=(Rectangle[])exclusions.Clone();width=bounds.w;height=bounds.h;clipped=true;
   return Reveal();
  }finally{
   if(outer!=IntPtr.Zero){Sys.DeleteObject(outer);Conceal();}
  }
 }
 public void Dispose(){Reset();}
}
internal sealed class Sidebar:IDisposable {
 bool quick;
 bool closeToButton;
 static Spot QuickBounds(SideGeo geo){
  var next=geo.body.Copy();
  int width=Math.Min(next.w,(int)Math.Round(940*geo.button.scale));
  if(!PanelPrefs.Live.pinOverview)next.h=Math.Min(next.h,(int)Math.Round(Math.Max(420*geo.button.scale,Math.Min(760*geo.button.scale,next.h*.76))));
  next.x+=next.w-width;next.w=width;
  next.scale=Math.Min(geo.button.scale,Math.Max(.65,width/345.0));
  return next;
 }
 // Keep the profile menu, message input and the native navigation bar clear.
 public static Spot ToolBounds(SideGeo geo,string tool,bool pinned){
  var b=geo.button;var body=geo.body.Copy();double z=b.scale;
  int pad=Math.Max(3,(int)Math.Round(5*z)),top=b.y+b.h+pad;
  int footer=geo.footerTop>0?geo.footerTop:b.ch-(int)Math.Ceiling(46*z);
  int width=body.x-2*pad,height=footer-top-pad;
  if(tool=="monitor"&&width>=200*z&&height>=215*z){
   body.scale=z;body.x=pad;body.y=top;body.w=width;body.h=height;return body;
  }
  int target=(int)Math.Round((pinned?436:568)*z);
  int available=Math.Max(1,body.w-2*pad);
  body.w=Math.Min(available,target);
  body.x=geo.body.x+geo.body.w-pad-body.w;
  body.y+=pad;body.h=Math.Max(1,body.h-2*pad);body.scale=z;
  return body;
 }
 readonly IntPtr host;
 readonly object stateLock=new object();
 BoardPipe pipe;
 CommunityPage community;
 SidebarBeamHost activityHost;
 int preferencesVersion;
 Strip button,page;
 BoardView view;
 SideGeo layout;
 SideGeo entryRefresh;
 int generation;
 bool shown,hot,drawBtn,drawPage,waiting,again;
 string request="";
 string pendingKey;
 long refreshed;
 BoardData received;
 static long Millis{get{return DateTime.UtcNow.Ticks/10000;}}
 [DllImport("user32.dll")] static extern bool GetCursorPos(out Pt pt);
 [DllImport("user32.dll")] static extern short GetAsyncKeyState(int key);
 readonly PanelMask mask=new PanelMask();
 Spot lastMaskBounds;
 readonly System.Windows.Forms.Timer navigationTimer=new System.Windows.Forms.Timer{Interval=15};
 bool leftDown,suspended;
 public Action GeometryHint;
 bool overAccount;
 long accountSince;
 SideGeo accountFrame;
 Pt? pendingPress;
 Rectangle pendingRow;
 string candidateKey;
 SideGeo candidateFrame;
 // A title in a popup is not a conversation switch. Require two independent
 // unobstructed layout observations; repeated ticks on one snapshot count once.
 internal bool ConfirmTitleChange(SideGeo current,bool protectedArea){
  string title=current==null||current.button==null?null:current.button.titleKey;
  if(!shown||current==null||protectedArea||current.nativePopup||current.SkydiveActive||current.overlayReadFailed||current.buttonCovered||
     String.IsNullOrEmpty(title)||title==pendingKey){
   candidateFrame=null;candidateKey=null;return false;
  }
  if(candidateKey!=title){candidateFrame=current;candidateKey=title;return false;}
  if(Object.ReferenceEquals(current,candidateFrame))return false;
  candidateFrame=null;candidateKey=null;return true;
 }
 public Sidebar(IntPtr hwnd){
  host=hwnd;
  navigationTimer.Tick+=delegate{WatchNavigation(layout);};
 }
 bool UpdateLauncherMask(SideGeo current,int x,int y,bool inHost){
  bool before=current.SkydiveActive;
  bool active=current.UpdateSkydiveHover(x,y,inHost);
  // This is the existing 15 ms pointer sampler. Expose the tip before the
  // delayed native popup opens, without waiting for a new UIA snapshot.
  if(before!=active&&lastMaskBounds!=null&&Object.ReferenceEquals(current,layout))
   UpdatePanelMask(current,lastMaskBounds);
  return active;
 }
 internal bool HandleNavigation(SideGeo current,int x,int y,bool inHost,bool wasDown,bool isDown,bool ownPanel){
  if(!shown||current==null)return false;
  bool launcher=UpdateLauncherMask(current,x,y,inHost);
  bool account=launcher||SideGeo.InAccountArea(current,x,y,inHost)&&!ownPanel;
  if(account&&activityHost!=null)activityHost.Hide();
  if(account!=overAccount){
   overAccount=account;
   if(account||!current.nativePopup){
    accountFrame=current;accountSince=Stopwatch.GetTimestamp();
   }
   if(GeometryHint!=null)GeometryHint();
  }
  if(account||current.overlayReadFailed){pendingPress=null;return false;}
  if(accountFrame!=null){
   // A packet can arrive after the click but have been sampled before the
   // hover. Save one real down edge until a newer overlay scan confirms it.
   if(Object.ReferenceEquals(current,accountFrame)||(current.readStarted!=0&&current.readStarted<=accountSince)){
    if(current.nativePopup)pendingPress=null;
    if(isDown&&!wasDown&&!current.nativePopup){
     pendingPress=null;
     if(SideGeo.ShouldCloseForNavigation(current,x,y,inHost,false,true,ownPanel)){
      pendingPress=new Pt(x,y);pendingRow=current.NavigationAt(x,y);
      accountFrame=current;accountSince=Stopwatch.GetTimestamp();
      if(GeometryHint!=null)GeometryHint();
     }
    }
    return false;
   }
   accountFrame=null;
   if(pendingPress.HasValue){
    var pt=pendingPress.Value;pendingPress=null;
    if(!current.nativePopup&&pendingRow==current.NavigationAt(pt.X,pt.Y)&&
       SideGeo.ShouldCloseForNavigation(current,pt.X,pt.Y,true,false,true,false)){
     Close();return true;
    }
   }
  }
  if(!SideGeo.ShouldCloseForNavigation(current,x,y,inHost,wasDown,isDown,ownPanel))return false;
  Close();return true;
 }
 internal bool SamplePrimary(bool focused,bool down){
  // Keep the real button level across activation. Pretending it was held
  // loses the first activating click, while clearing it accepts a drag-in.
  bool press=focused&&down&&!leftDown;
  leftDown=down;
  if(!focused)pendingPress=null;
  return press;
 }
 void WatchNavigation(SideGeo current){
  if(!shown||current==null||suspended)return;
  bool prior=leftDown,down=(GetAsyncKeyState(1)&0x8000)!=0;
  bool focused=Sys.GetForegroundWindow()==host;
  bool press=SamplePrimary(focused,down);
  if(!focused){if(current.SkydiveActive)UpdateLauncherMask(current,0,0,false);return;}
  Pt pt;if(!GetCursorPos(out pt))return;
  var org=Sys.Origin(host);int x=pt.X-org.X,y=pt.Y-org.Y;
  if(!press&&!overAccount&&accountFrame==null&&!current.SkydiveActive&&!SideGeo.InAccountArea(current,x,y,true))return;
  bool inHost=Sys.OnHost(host,pt.X,pt.Y);
  var under=press&&inHost?Sys.WindowFromPoint(pt):IntPtr.Zero;
  IntPtr panel=community!=null&&community.surface!=null?community.surface.Handle:page!=null?page.Handle:IntPtr.Zero;
  bool ownPanel=under!=IntPtr.Zero&&panel!=IntPtr.Zero&&(panel==under||Sys.IsChild(panel,under));
  HandleNavigation(current,x,y,inHost,prior,leftDown,ownPanel);
 }
 void BeginNavigation(){
  leftDown=(GetAsyncKeyState(1)&0x8000)!=0;
  navigationTimer.Start();
 }
 internal bool UpdatePanelMask(SideGeo current,Spot bounds){
  IntPtr panel=community!=null&&community.surface!=null?community.surface.Handle:page!=null?page.Handle:IntPtr.Zero;
  if(panel==IntPtr.Zero)return false;
  lastMaskBounds=current==null?null:bounds;
  return mask.Apply(panel,bounds,current==null?null:current.PanelExclusions(bounds));
 }
 public bool IsOpen{get{return shown;}}
 public bool Reserved{get;private set;}
 public bool ProtectPopup{get;private set;}
 void LeaveEntry(){
  if(closeToButton){closeToButton=false;CommunityPage.CancelShell();}
 }
 public void Close(){CloseCore(true);}
 void CloseCore(bool navigating){
  LeaveEntry();
  navigationTimer.Stop();mask.Reset();candidateKey=null;candidateFrame=null;suspended=false;
  overAccount=false;accountFrame=null;pendingPress=null;lastMaskBounds=null;
  if(community!=null){var active=community;community=null;if(navigating)active.CloseForNavigation();else active.Dispose();}
  if(page!=null)page.Hide();
  shown=quick=false;drawBtn=true;view=null;pendingKey=null;waiting=again=false;
  lock(stateLock){generation++;received=null;}
  if(pipe!=null){pipe.Dispose();pipe=null;}
 }
 public void Hide(){
  LeaveEntry();
  if(activityHost!=null)activityHost.Hide();
  if(button!=null)button.Hide();
  drawBtn=true;
  if(shown&&layout!=null){
   suspended=true;candidateKey=null;candidateFrame=null;pendingPress=null;
   UpdatePanelMask(null,layout.body);
  }else layout=null;
 }
 public void OpenProject(){
  OpenTool("project");
 }
 public void OpenTool(string tool){
  if(layout==null||ProtectPopup||!Sys.Visible(host)||layout.nativePopup)return;
  if(tool=="monitor"&&activityHost!=null)activityHost.Hide();
  if(shown){bool same=community!=null&&community.ActiveTool==tool;Close();if(same)return;}
  shown=true;quick=false;drawBtn=drawPage=true;
  pendingKey=layout.button.titleKey;
  try{community=new CommunityPage(host,ToolBounds(layout,tool,PanelPrefs.Live.pinOverview),pendingKey,false,false,false,tool);BeginNavigation();}
  catch{CloseCore(false);}
 }
 void Toggle(int x,int y){
  if(layout==null||!Sys.Visible(host))return;
  Sys.Box client;
  if(!Sys.GetClientRect(host,out client)||!layout.CanShowEntry(client.Width,client.Height,
      Sys.GetDpiForWindow(host),Stopwatch.GetTimestamp()))return;
  var b=layout.button;
  bool nowQuick=Dash.QuickHit(b,x);
  if(shown){bool same=nowQuick==quick&&(community==null||!community.ToolOnly);Close();if(same)return;}
  quick=nowQuick;
  BeginNavigation();
  shown=true;drawBtn=drawPage=true;pendingKey=layout.button.titleKey;
  try{community=new CommunityPage(host,quick?QuickBounds(layout):layout.body,pendingKey,false,false,false,quick?"overview":"");}
  catch{OpenFallback(layout);}
 }
 void OpenFallback(SideGeo current){
  community=null;quick=false;drawPage=true;
  view=BoardView.FromHistory(ConfigPT.Load(),ViewMemory.IsTestHost());
  view.key=pendingKey;view.take=RowCount(current.body);Load(false);
 }
 static int RowCount(Spot pos){return Math.Max(4,Math.Min(14,(int)((pos.h/pos.scale-319)/34)));}
 void Load(bool force){
  if(view==null)return;
  if(waiting){again=true;return;}
  if(pipe==null){
   int gen=++generation;
   try{pipe=new BoardPipe(d=>{lock(stateLock){if(generation==gen)received=d;}});}
   catch{view.Set(new BoardData{error="READ_ERROR"});drawPage=true;return;}
  }
  view.busy=true;drawPage=true;view.progress=view.of=0;waiting=true;request=view.Request(force);
  try{pipe.Query(request);}
  catch{pipe.Dispose();pipe=null;view.Set(new BoardData{error="READ_ERROR"});waiting=false;}
 }
 void TapPage(int x,int y){
  if(!shown||view==null||layout==null)return;
  var s=layout.body;
  string id=view.HitAt((float)(x/s.scale),(float)(y/s.scale));
  int change=view.Change(id);
  if(change<0){Close();return;}
  drawPage=true;view.hover="";
  if(change>0){
   if(id.StartsWith("range:")||id.StartsWith("source:")||id.StartsWith("model:")||id.StartsWith("tab:")||id.StartsWith("drill:")||id.StartsWith("cell:")||id=="events")view.data=null;
   Load(change==2);
  }
 }
 void TickActivity(SideGeo current,bool foreground){
  var prefs=PanelPrefs.Live;
  bool covered=community!=null&&community.ActiveTool=="monitor"&&(community.ToolOnly||prefs.pinOverview);
  if(!foreground||!prefs.enabled||!prefs.motion||!prefs.sidebarRunningBeam||covered||ProtectPopup||
     !current.FreshActivity(Stopwatch.GetTimestamp())){
   if(activityHost!=null)activityHost.Hide();return;
  }
  var rows=current.ActivityRows();
  if(rows.Length==0){if(activityHost!=null)activityHost.Hide();return;}
  if(activityHost==null)activityHost=new SidebarBeamHost(host);
  activityHost.Tick(current,rows,true);
 }
 public bool Tick(SideGeo current,Spot composer){
  Reserved=ProtectPopup=false;
  // Close wins over pinned/keep-on-switch restoration, including a simultaneous
  // conversation change or resize. Once cleared it cannot reopen on this tick.
  if(shown&&community!=null&&community.CloseRequested)Close();
  if(current==null||!Sys.Visible(host)){Hide();return false;}
  Sys.Box client;if(!Sys.GetClientRect(host,out client)||current.button.cw!=client.Width||current.button.ch!=client.Height){Hide();return false;}
  uint dpi=Sys.GetDpiForWindow(host);long now=Stopwatch.GetTimestamp();
  bool entry=current.CanShowEntry(client.Width,client.Height,dpi,now);
  bool newFrame=!Object.ReferenceEquals(layout,current);
  if(!entry&&(current.measuredDpi!=0&&current.measuredDpi!=dpi||current.readStarted>0&&
     (current.readStarted>now||now-current.readStarted>Stopwatch.Frequency*1600L/1000))){
   if(!Object.ReferenceEquals(entryRefresh,current)){
    entryRefresh=current;
    if(GeometryHint!=null)GeometryHint();
   }
   Hide();return false;
  }
  entryRefresh=null;
  if(suspended){suspended=false;leftDown=(GetAsyncKeyState(1)&0x8000)!=0;drawBtn=true;drawPage=true;}
  Pt pt=new Pt();
  bool focus=Sys.GetForegroundWindow()==host&&GetCursorPos(out pt);
  current.BindComposerAccent(host,composer,focus,Stopwatch.GetTimestamp());
  var b=current.button;var body=current.body;
  var org=Sys.Origin(host);int xx=pt.X-org.X,yy=pt.Y-org.Y;
  if(shown){current.ContinueSkydive(layout);WatchNavigation(current);}
  else current.UpdateSkydiveHover(xx,yy,focus);
  Reserved=current.CoversComposer(composer);
  ProtectPopup=SideGeo.ReserveForHost(current,xx,yy,focus);
  if(shown&&(accountFrame!=null||current.overlayReadFailed))ProtectPopup=true;
  if(ConfirmTitleChange(current,ProtectPopup)){
   bool restore=PanelPrefs.Live.enabled&&quick&&PanelPrefs.Live.pinOverview&&PanelPrefs.Live.titlebarQuickPanel;
   var tool=community==null?"":community.ActiveTool;
   bool preserve=PanelPrefs.Live.enabled&&(tool=="conversation"&&(PanelPrefs.Live.pinOverview||PanelPrefs.Live.keepOverview)
    ||tool=="monitor"&&PanelPrefs.Live.pinOverview);
   Close();
   if(preserve&&!current.nativePopup&&!current.buttonCovered){
    layout=current;OpenTool(tool);
   }else if(restore&&!current.nativePopup&&!current.buttonCovered&&Dash.HasQuick(current.button)){
    layout=current;Toggle(current.button.w-2,1);
   }
  }
  bool resize=layout==null||!current.body.Same(layout.body);
  if(layout==null||!current.button.Same(layout.button)||current.button.badge!=layout.button.badge)drawBtn=true;
  layout=current;
  if(button==null||!Sys.IsWindow(button.Handle)){
   if(button!=null)button.Dispose();button=new Strip(host,"Powertools");button.Tap=Toggle;drawBtn=true;
   button.Secondary=delegate{OpenTool("monitor");};
  }
  if(preferencesVersion!=PanelPrefs.Version){preferencesVersion=PanelPrefs.Version;drawBtn=drawPage=true;}
  bool over=focus&&xx>=b.x&&xx<b.x+b.w&&yy>=b.y&&yy<b.y+b.h;
  bool near=entry&&PanelPrefs.Live.enabled&&PanelPrefs.Live.preload&&focus&&!shown&&!ProtectPopup&&xx>=b.x-35*b.scale&&xx<b.x+b.w+35*b.scale&&yy>=b.y-10*b.scale&&yy<b.y+b.h+42*b.scale;
  if(near)near=Sys.OnHost(host,pt.X,pt.Y);
  if(!near)LeaveEntry();
  if(over!=hot){hot=over;drawBtn=true;}
  if(!entry){button.Hide();drawBtn=true;}
  else if(drawBtn||!Sys.IsWindowVisible(button.Handle)||
          newFrame&&focus&&!ProtectPopup&&!current.nativePopup&&button.NeedsRestore(b)){
   using(var bmp=Dash.Button(b,shown,hot))if(!button.Display(b,bmp)){LeaveEntry();button.Hide();if(activityHost!=null)activityHost.Hide();return false;}
   drawBtn=false;
  }
  if(near&&!closeToButton){
   closeToButton=true;
   CommunityPage.WarmShell(host,body,false);
  }
  TickActivity(current,focus);
  if(!shown)return false;
  if(community!=null){
   if(community.CloseRequested){Close();return false;}
   if(community.Expanded)quick=false;
   var active=community.ActiveTool;
   bool dock=community.ToolOnly||PanelPrefs.Live.pinOverview&&(active=="monitor"||active=="conversation");
   var bounds=dock?ToolBounds(current,active,PanelPrefs.Live.pinOverview):quick?QuickBounds(current):body;
   if(community.Layout(bounds)){UpdatePanelMask(current,bounds);return !dock||bounds.x>=current.body.x;}
   if(community.ToolOnly){CloseCore(false);return false;}
   mask.Reset();community.Dispose();OpenFallback(current);
  }
  if(resize){
   drawPage=true;int take=RowCount(body);if(take!=view.take){view.take=take;view.page=0;if(PanelPrefs.Live.enabled&&(view.tab==1||view.tab==2))Load(false);}
  }
  BoardData reply=null;lock(stateLock){reply=received;received=null;}
  if(reply!=null){
   drawPage=true;
   if(reply.of>0){view.progress=reply.progress;view.of=reply.of;}
   else{
    waiting=false;refreshed=Millis;
    if(again){again=false;Load(false);}
    else view.Set(reply);
   }
  }
  if(PanelPrefs.Live.enabled&&!waiting&&view.prefs.auto&&view.tab==0&&Millis-refreshed>30000&&focus)Load(true);
  if(page==null||!Sys.IsWindow(page.Handle)){
   if(page!=null)page.Dispose();page=new Strip(host,"Powertools · 用量概览");page.Tap=TapPage;drawPage=true;
  }
  string hover=focus?view.HitAt((float)((xx-body.x)/body.scale),(float)((yy-body.y)/body.scale)):"";
  if(hover!=view.hover){view.hover=hover;drawPage=true;}
  if(drawPage||!Sys.IsWindowVisible(page.Handle)){
   using(var bmp=Dash.Render(body,view))if(!page.Display(body,bmp)){Close();return false;}
   drawPage=false;
  }
  UpdatePanelMask(current,body);
  return true;
 }
 public void Dispose(){if(activityHost!=null)activityHost.Dispose();CloseCore(false);navigationTimer.Dispose();mask.Dispose();if(button!=null)button.Dispose();if(page!=null)page.Dispose();}
}

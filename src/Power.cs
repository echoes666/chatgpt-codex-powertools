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
using System.Windows.Automation.Text;
using System.Web.Script.Serialization;
using Rect=System.Windows.Rect;
using Pt=System.Drawing.Point;
using Timer=System.Windows.Forms.Timer;
using Path=System.IO.Path;

[assembly:System.Reflection.AssemblyVersion("2.1.0.0")]
[assembly:System.Reflection.AssemblyFileVersion("2.1.0.0")]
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
 public string gitLabel{get;set;}
 public double? contextPct{get;set;}
 public double? shortRemaining{get;set;}
 public double? weekRemaining{get;set;}
 public long? shortResetMs{get;set;}
 public long? weekResetMs{get;set;}
 public int badge{get;set;}
 public string[] unread{get;set;}
 public bool ShowWeekly(string mode){
  if(!weekRemaining.HasValue)return false;
  if(!shortRemaining.HasValue)return true;
  return mode=="week"||(mode!="short"&&weekRemaining.Value<shortRemaining.Value);
 }
 public double? Quota(string mode){return ShowWeekly(mode)?weekRemaining:shortRemaining;}
 static bool ValidWindow(double? left,long? reset,long now){
  return left.HasValue&&left.Value>=0&&left.Value<=100&&reset.HasValue&&reset.Value>now;
 }
 bool CurrentWindow(string mode,long now,out bool weekly){
  bool week=ValidWindow(weekRemaining,weekResetMs,now),shortValid=ValidWindow(shortRemaining,shortResetMs,now);
  weekly=week&&(!shortValid||ShowWeekly(mode));
  return week||shortValid;
 }
 public string ActivityQuotaTone(string mode,long now){
  bool weekly;
  if(!ok||!busy||!CurrentWindow(mode,now,out weekly))return "";
  double remaining=(weekly?weekRemaining:shortRemaining).Value;
  return remaining<20?"critical":remaining<50?"warning":"ok";
 }
 public bool BindQuota(Spot s,string mode,long now){
  s.halo=null;s.weekly=false;s.quotaExpiry=0;
  if(!s.emptyComposer||s.frameCovered||(!ok&&error!="NO_THREAD")||
     (busy||s.composerWorking)&&!(s.composerFocused&&s.quotaRoom))return false;
  bool weekly;
  if(!CurrentWindow(mode,now,out weekly))return false;
  // The separate renderer suppresses the entire label if it cannot fit the
  // window name and percentage safely. A narrow field still gets the edge.
  s.halo=weekly?weekRemaining:shortRemaining;s.weekly=weekly;
  s.quotaExpiry=weekly?weekResetMs.Value:shortResetMs.Value;
  return true;
 }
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
 public bool frameCovered,frameOnly;
 public bool emptyComposer,quotaRoom;
 public bool composerFocused,composerWorking;
 public long focusRevision,focusSampled;
 internal FocusProof focusProof;
 public long textRevision,quotaExpiry;
 public double? halo;
 public bool weekly;
 public string beamQuotaTone="";
 public int badge;
 public int gitWidth;
 public Color accent=Color.Empty;
 public IntPtr accentOwner;
 public long accentSampled;
 internal long appearanceMeasured;
 public int swatchX,swatchY;
 public double scale;
 public string titleKey;
 public bool light;public Color fill=Color.FromArgb(54,54,54);
 public Spot Copy(){return (Spot)MemberwiseClone();}
 public bool Same(Spot o){return o!=null&&x==o.x&&y==o.y&&w==o.w&&h==o.h&&gitWidth==o.gitWidth&&frameOnly==o.frameOnly&&emptyComposer==o.emptyComposer&&composerFocused==o.composerFocused&&quotaRoom==o.quotaRoom&&beamQuotaTone==o.beamQuotaTone&&Math.Abs(scale-o.scale)<.0001&&titleKey==o.titleKey&&fill.ToArgb()==o.fill.ToArgb()&&accent.ToArgb()==o.accent.ToArgb();}
}
// Published layouts are immutable. Share only a revocable focus timestamp
// across consecutive reads of the same editor, thread, and label geometry.
internal sealed class FocusProof {
 readonly long text,focus;
 readonly int x,y,w,h,cw,ch;
 readonly double scale;
 readonly bool frameOnly;
 readonly string key;
 long verified;
 public FocusProof(Spot s){
  text=s.textRevision;focus=s.focusRevision;key=s.titleKey;
  x=s.frameX;y=s.frameY;w=s.frameW;h=s.frameH;cw=s.cw;ch=s.ch;scale=s.scale;frameOnly=s.frameOnly;
  if(s.composerFocused&&s.focusSampled>0)verified=s.focusSampled;
 }
 public long Latest(Spot s){
  if(s==null||s.textRevision!=text||s.focusRevision!=focus||s.titleKey!=key||
     s.frameX!=x||s.frameY!=y||s.frameW!=w||s.frameH!=h||s.cw!=cw||s.ch!=ch||
     s.scale!=scale||s.frameOnly!=frameOnly)return 0;
  return Interlocked.Read(ref verified);
 }
 public bool Confirm(long textRevision,long focusRevision,long checkedAt){
  if(textRevision!=text||focusRevision!=focus)return false;
  long prior=Interlocked.Read(ref verified);
  // A delayed callback can neither roll time back nor revive a revoked sample.
  return prior>0&&checkedAt>=prior&&Interlocked.CompareExchange(ref verified,checkedAt,prior)==prior;
 }
 public void Revoke(){Interlocked.Exchange(ref verified,0);}
}
// Observe only caret-independent empty/non-empty state. A UIA text event carries
// no draft value. The invalidation counter protects frames already being read.
internal sealed class ComposerWatch:IDisposable {
 readonly AutoResetEvent wake;
 readonly AutomationEventHandler textChanged;
 readonly StructureChangedEventHandler structureChanged;
 readonly AutomationPropertyChangedEventHandler focusChanged;
 AutomationElement target,structureRoot;
 FocusProof proof;
 long revision,focusRevision,nextFocusCheck;
 int armed,focusState=-1;
 public long Revision{get{return Interlocked.Read(ref revision);}}
 public long FocusRevision{get{return Interlocked.Read(ref focusRevision);}}
 public ComposerWatch(AutoResetEvent wakeReader){
  wake=wakeReader;
  textChanged=(sender,e)=>Invalidate(false);
  structureChanged=(sender,e)=>Invalidate(true);
  focusChanged=(sender,e)=>{
   // A repeated notification that the same editor still has focus is not
   // a blur. Only an actual provider recheck may extend a timestamp.
   if(e!=null&&e.Property==AutomationElement.HasKeyboardFocusProperty&&
      e.NewValue is bool&&(bool)e.NewValue&&Volatile.Read(ref focusState)==1)return;
   if(e!=null&&e.Property==AutomationElement.BoundingRectangleProperty&&
      e.OldValue is Rect&&e.NewValue is Rect&&(Rect)e.OldValue==(Rect)e.NewValue)return;
   InvalidateFocus();
  };
 }
 void Revoke(){
  var previous=Interlocked.Exchange(ref proof,null);
  if(previous!=null)previous.Revoke();
 }
 void ConfirmEditor(Spot spot){
  if(!spot.composerFocused){Revoke();return;}
  var current=Volatile.Read(ref proof);
  if(current==null||current.Latest(spot)==0||!current.Confirm(spot.textRevision,spot.focusRevision,spot.focusSampled)){
   Revoke();
   current=new FocusProof(spot);Volatile.Write(ref proof,current);
  }
  spot.focusProof=current;
  if(spot.textRevision!=Revision||spot.focusRevision!=FocusRevision||Volatile.Read(ref focusState)!=1)Revoke();
 }
 public void ConfirmLayout(Spot spot){
  var current=Volatile.Read(ref proof);
  if(current!=null&&(spot==null||!spot.emptyComposer||!spot.composerFocused||!spot.quotaRoom||
     spot.frameCovered||!Object.ReferenceEquals(current,spot.focusProof)||current.Latest(spot)==0))Revoke();
 }
 public void InvalidateFocus(){
  Interlocked.Increment(ref focusRevision);
  Revoke();
  if(Interlocked.Exchange(ref focusState,-1)>=0&&Volatile.Read(ref armed)==1)
   try{wake.Set();}catch(ObjectDisposedException){}
 }
 // Some providers omit individual focus changes. Recheck only the one
 // verified, empty editor on the existing MTA worker; no global listener.
 public int FocusDelay{
  get{
   if(target==null||Volatile.Read(ref armed)!=1||Volatile.Read(ref focusState)<0)return Timeout.Infinite;
   return (int)Math.Max(0,(nextFocusCheck-Stopwatch.GetTimestamp())*1000/Stopwatch.Frequency);
  }
 }
 public void CheckFocus(){
  if(FocusDelay!=0)return;
  try{
   int expected=Volatile.Read(ref focusState);
   long stamp=Stopwatch.GetTimestamp();
   nextFocusCheck=stamp+Stopwatch.Frequency*(expected==1?110:180)/1000;
   if((target.Current.HasKeyboardFocus?1:0)!=expected)InvalidateFocus();
   else if(expected==1&&Volatile.Read(ref armed)==1&&Volatile.Read(ref focusState)==1){
    var current=Volatile.Read(ref proof);
    if(current!=null)current.Confirm(Revision,FocusRevision,stamp);
   }
  }catch{InvalidateFocus();}
 }
 void Invalidate(bool structure){
  Interlocked.Increment(ref revision);
  Revoke();
  // First input or paste invalidates a visible halo immediately. After that,
  // watch for the paragraph being rebuilt on deletion, not every keystroke.
  int previous=structure?Interlocked.Exchange(ref armed,0):Interlocked.CompareExchange(ref armed,0,1);
  if(previous==1||(structure&&previous==2))try{wake.Set();}catch(ObjectDisposedException){}
 }
 public void Detach(){
  var old=target;var root=structureRoot;target=structureRoot=null;
  if(old==null)return;
  Interlocked.Exchange(ref armed,0);Interlocked.Increment(ref revision);
  InvalidateFocus();
  try{Automation.RemoveAutomationEventHandler(TextPattern.TextChangedEvent,old,textChanged);}catch{}
  try{Automation.RemoveStructureChangedEventHandler(root,structureChanged);}catch{}
  try{Automation.RemoveAutomationPropertyChangedEventHandler(old,focusChanged);}catch{}
 }
 public bool Test(AutomationElement editor,Spot spot){
  return TestIn(editor,editor,spot);
 }
 public bool TestIn(AutomationElement editor,AutomationElement container,Spot spot){
  spot.composerFocused=false;spot.focusSampled=0;spot.focusProof=null;
  try{
   if(target==null||!Automation.Compare(target,editor)||!Automation.Compare(structureRoot,container)){
    Detach();target=editor;structureRoot=container;
    Automation.AddAutomationEventHandler(TextPattern.TextChangedEvent,target,TreeScope.Subtree,textChanged);
    Automation.AddStructureChangedEventHandler(structureRoot,TreeScope.Subtree,structureChanged);
    try{Automation.AddAutomationPropertyChangedEventHandler(target,TreeScope.Element,focusChanged,
     AutomationElement.HasKeyboardFocusProperty,AutomationElement.BoundingRectangleProperty,AutomationElement.IsOffscreenProperty);}catch{}
   }
   long before=Revision;Interlocked.Exchange(ref armed,1);
   if(!Empty(editor)){Revoke();Interlocked.CompareExchange(ref armed,2,1);return false;}
   if(before!=Revision){Interlocked.Exchange(ref armed,0);return false;}
   long focusBefore=FocusRevision,stamp=Stopwatch.GetTimestamp();
   bool focused=false;
   try{focused=editor.Current.HasKeyboardFocus;}catch{}
   Interlocked.Exchange(ref focusState,focused?1:0);
   nextFocusCheck=stamp+Stopwatch.Frequency*(focused?110:180)/1000;
   spot.focusRevision=focusBefore;spot.focusSampled=stamp;
   spot.composerFocused=focused&&focusBefore==FocusRevision;
   spot.textRevision=before;ConfirmEditor(spot);return before==Revision;
  }catch{Detach();return false;}
 }
 // Ask the provider for a boolean match. Do not request the editor's Name,
 // Value, selection, clipboard, or a string representing its document.
 static readonly PropertyCondition isBlank=new PropertyCondition(ValuePattern.ValueProperty,String.Empty);
 static readonly string[] lineBreaks={"\n","\r\n","\r"};
 static readonly PropertyCondition[] onlyBreak=lineBreaks.Select(t=>new PropertyCondition(ValuePattern.ValueProperty,t)).ToArray();
 static readonly Regex emptyMark=new Regex(@"(?:^|\s)is-editor-empty(?:\s|$)",RegexOptions.CultureInvariant);
 static readonly Regex placeholder=new Regex(@"(?:^|\s)placeholder(?:\s|$)",RegexOptions.CultureInvariant);
 static readonly Regex composerHint=new Regex(@"(?:^|\s)before:composer-placeholder(?:\s|$)",RegexOptions.CultureInvariant);
 static readonly Regex proseMirror=new Regex(@"(?:^|\s)ProseMirror(?:\s|$)",RegexOptions.CultureInvariant);
 static readonly Condition hasHint=new NotCondition(new PropertyCondition(AutomationElement.HelpTextProperty,String.Empty));
 static readonly Condition embedded=new OrCondition(new[]{ControlType.Image,ControlType.Button,ControlType.Hyperlink,
  ControlType.Edit,ControlType.Document,ControlType.List,ControlType.ComboBox}.Select(t=>(Condition)new PropertyCondition(AutomationElement.ControlTypeProperty,t)).ToArray());
 // A styled ::before placeholder has a non-content wrapper containing one
 // text leaf, followed by the empty line. User text (even a single space)
 // adds a sibling or displaces this wrapper. Never compare the hint string.
 static bool PlaceholderOnly(AutomationElement paragraph,TextPattern pattern,TextPatternRange doc,bool codex){
  var tree=TreeWalker.RawViewWalker;
  var wrap=tree.GetFirstChild(paragraph);
  if(wrap==null||wrap.Current.ControlType!=ControlType.Group)return false;
  var leaf=tree.GetFirstChild(wrap);var br=tree.GetNextSibling(wrap);
  if(leaf==null||br==null||tree.GetNextSibling(leaf)!=null||tree.GetNextSibling(br)!=null||
     tree.GetFirstChild(leaf)!=null||tree.GetFirstChild(br)!=null)return false;
  var g=wrap.Current;var t=leaf.Current;var b=br.Current;
  if(!String.IsNullOrEmpty(g.ClassName)||g.IsContentElement||g.IsControlElement||g.IsOffscreen||
     t.ControlType!=ControlType.Text||!t.IsContentElement||t.IsOffscreen||t.BoundingRectangle.IsEmpty||
     b.ControlType!=ControlType.Text||!b.BoundingRectangle.IsEmpty)return false;
  // Codex's absolutely positioned pseudo-element can span the paragraph.
  // Its text is a smaller inset rectangle; a floated hint uses equal boxes.
  var outer=g.BoundingRectangle;var glyphs=t.BoundingRectangle;
  if(outer.IsEmpty||glyphs.Width<=0||glyphs.Height<=0)return false;
  if(codex){
   if(!Regex.IsMatch(b.ClassName??"",@"(?:^|\s)ProseMirror-trailingBreak(?:\s|$)"))return false;
   outer.Inflate(1,1);
   if(!outer.Contains(glyphs))return false;
  }else if(glyphs!=outer)return false;
  var head=pattern.RangeFromChild(wrap);var hint=pattern.RangeFromChild(leaf);var tail=pattern.RangeFromChild(br);
  var start=TextPatternRangeEndpoint.Start;var end=TextPatternRangeEndpoint.End;
  if(head==null||hint==null||tail==null||head.CompareEndpoints(start,head,end)==0||
     head.CompareEndpoints(start,doc,start)!=0||head.CompareEndpoints(start,hint,start)!=0||
     head.CompareEndpoints(end,hint,end)!=0||head.CompareEndpoints(end,tail,start)>0||
     tail.CompareEndpoints(end,doc,end)!=0)return false;
  // Chromium orders the adjacent cross-node endpoints separately. The
  // caret at the empty line must sit under the hint, not after typed text.
  var rects=doc.GetBoundingRectangles();
  if(rects==null||rects.Length<2||(!codex&&rects.Length!=2))return false;
  var caret=rects[rects.Length-1];
  if(rects[0].IsEmpty||caret.IsEmpty||Math.Abs(rects[0].Left-caret.Left)>1||Math.Abs(rects[0].Top-caret.Top)>1||
     caret.Width>2||rects[0].Width<=caret.Width)return false;
  // A clipped hint also exposes its visible text run and ellipsis.
  if(codex)foreach(var rect in rects)if(rect.IsEmpty||!outer.Contains(rect))return false;
  var lf=tail.FindText("\n",false,false);
  return lf!=null&&tail.CompareEndpoints(start,lf,start)==0&&tail.CompareEndpoints(end,lf,end)==0;
 }
 static bool Empty(AutomationElement editor){
  var e=editor.Current;
  if(e.IsPassword||e.IsOffscreen||!e.IsEnabled||editor.FindFirst(TreeScope.Descendants,embedded)!=null)return false;
  object pat;
  bool valueAvailable=editor.TryGetCurrentPattern(ValuePattern.Pattern,out pat);
  bool valueEmpty=valueAvailable&&editor.FindFirst(TreeScope.Element,isBlank)!=null;
  if(!editor.TryGetCurrentPattern(TextPattern.Pattern,out pat))return valueEmpty;
  var pattern=(TextPattern)pat;
  var range=pattern.DocumentRange;
  if(range==null)return false;
  var start=TextPatternRangeEndpoint.Start;var end=TextPatternRangeEndpoint.End;
  if(range.CompareEndpoints(start,range,end)==0)return !valueAvailable||valueEmpty;
  var tree=TreeWalker.RawViewWalker;
  var first=tree.GetFirstChild(editor);
  // A bare Chromium contenteditable exposes its virtual placeholder as one
  // rectangle spanning the whole editor. Actual typed content, even a copy
  // of the hint, has a text child and its own glyph rectangle.
  if(first==null&&valueAvailable&&e.ControlType==ControlType.Edit&&e.FrameworkId=="Chrome"&&
     proseMirror.IsMatch(e.ClassName??"")&&(valueEmpty||editor.FindFirst(TreeScope.Element,hasHint)!=null)){
   var bounds=e.BoundingRectangle;var boxes=range.GetBoundingRectangles();
   if(!bounds.IsEmpty&&bounds.Width>0&&bounds.Height>0&&boxes!=null&&boxes.Length==1&&boxes[0]==bounds)return true;
  }
  // Chromium can expose the final <br> as LF in both patterns. Only
  // accept a non-empty Value if the empty marker and both boundaries agree.
  if(first!=null&&tree.GetNextSibling(first)!=null)return false;
  // Codex decorates the sole empty paragraph with both of these classes.
  // They are evidence only when the UIA ranges and raw children also agree.
  var classes=first==null?"":first.Current.ClassName??"";
  bool codex=placeholder.IsMatch(classes)&&composerHint.IsMatch(classes);
  bool paragraph=emptyMark.IsMatch(classes)||codex;
  bool marker=paragraph||emptyMark.IsMatch(e.ClassName??"");
  if(!marker&&!valueEmpty)return false;
  for(int i=0;i<lineBreaks.Length;i++){
   if(valueAvailable&&!valueEmpty&&editor.FindFirst(TreeScope.Element,onlyBreak[i])==null)continue;
   var match=range.FindText(lineBreaks[i],false,false);
   if(match!=null&&range.CompareEndpoints(start,match,start)==0&&range.CompareEndpoints(end,match,end)==0)return true;
  }
  return paragraph&&valueAvailable&&!valueEmpty&&first.Current.ControlType==ControlType.Group&&
   PlaceholderOnly(first,pattern,range,codex);
 }
 public void Dispose(){Detach();}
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
 static readonly Regex idleAction=new Regex(@"^(?:(?:发送|發送|提交)(?:消息|訊息|提示|提问)?|(?:开始新的语音聊天|開始新的語音聊天|Start (?:a )?new voice chat)|(?:使用|开启|开啓|启动|开始|開啟|啟動|開始)?(?:语音|語音|听写|聽寫|录音|錄音)(?:对话|對話|输入|輸入|模式|聊天)?|Send(?: message| prompt)?|Submit|(?:Open |Start |Enable |Use )?(?:Voice(?: mode| chat| input)?|Dictate|Record(?: audio)?))(?:$|\s*[(（])",RegexOptions.IgnoreCase|RegexOptions.CultureInvariant);
 public static bool HasQuotaRoom(double frameWidth,double frameHeight,double rowTop,double scale){
  return scale>0&&frameWidth>=420*scale&&frameHeight>=64*scale&&rowTop>=38*scale;
 }
 // The focused percentage straddles the upper edge, outside the line of
 // placeholder text. Lift it further on a compact, single-line composer.
 public static Rect BadgeBox(Rect frame,double scale){
  if(frame.IsEmpty||!(scale>=.5&&scale<=4)||frame.Width<220*scale||frame.Height<35*scale)return Rect.Empty;
  return new Rect(frame.Right-104*scale,frame.Top-(frame.Height<60*scale?14:8)*scale,84*scale,16*scale);
 }
 public static bool FocusFits(Rect frame,double scale,Rect client,Rect[] occupied){
  var room=BadgeBox(frame,scale);
  return !room.IsEmpty&&!client.IsEmpty&&client.Contains(room)&&client.Contains(frame)&&occupied!=null&&
   !occupied.Any(r=>!r.IsEmpty&&r.Width>0&&r.Height>0&&r.IntersectsWith(room));
 }
 public static bool FocusRoom(AutomationElement container,AutomationElement editor,Rect box,double scale,Rect client){
  bool clear;
  return MeasureRoom(container,editor,box,box.Bottom,scale,true,client,out clear)&&clear;
 }
 static bool Room(AutomationElement container,AutomationElement editor,Rect box,double rowTop,double scale,out bool clear){
  return MeasureRoom(container,editor,box,rowTop,scale,false,Rect.Empty,out clear);
 }
 static bool MeasureRoom(AutomationElement container,AutomationElement editor,Rect box,double rowTop,double scale,bool focused,Rect client,out bool clear){
  clear=false;
  var room=focused?BadgeBox(box,scale):new Rect(box.Right-140*scale,box.Top+9*scale,124*scale,25*scale);
  bool available=focused?!room.IsEmpty&&client.Contains(room)&&client.Contains(box):
   HasQuotaRoom(box.Width,box.Height,rowTop-box.Top,scale);
  // Attachments live outside the editor. Follow only the same bounded path
  // used for layout, excluding the input wrapper itself at each level.
  var branch=editor;
  for(int level=0;level<3;level++){
   var parent=tw.GetParent(branch);if(parent==null)return false;
   var c=tw.GetFirstChild(parent);
   for(int j=0;j<36&&c!=null;j++,c=tw.GetNextSibling(c)){
    var item=c.Current;var r=item.BoundingRectangle;
    if(r.IsEmpty||r.Width<=0||r.Height<=0||(!focused&&r.Top>=rowTop)||item.IsOffscreen||Automation.Compare(c,branch))continue;
    if((item.ClassName??"").Contains("ComposerLayoutAttachments-")&&tw.GetFirstChild(c)!=null)return false;
    if(available&&r.IntersectsWith(room))available=false;
   }
   if(c!=null)return false;
   if(Automation.Compare(parent,container)){clear=true;break;}
   branch=parent;
  }
  if(!clear||!available)return false;
  if(focused){
   // Check the immediate outer margin for nearby controls or an overlay.
   // Ignore the frame's own ancestor and never inspect any element's text.
   var parent=tw.GetParent(container);
   if(parent!=null){
    var c=tw.GetFirstChild(parent);
    for(int j=0;j<36&&c!=null;j++,c=tw.GetNextSibling(c)){
     var item=c.Current;var r=item.BoundingRectangle;
     if(r.IsEmpty||r.Width<=0||r.Height<=0||!r.IntersectsWith(room)||item.IsOffscreen||Automation.Compare(c,container))continue;
     return false;
    }
    if(c!=null)return false;
   }
  }
  // Long placeholders and virtual hints can extend under the label. In that
  // case keep just the progress edge, using rectangles, never the hint text.
  object pattern;
  if(!editor.TryGetCurrentPattern(TextPattern.Pattern,out pattern))return false;
  var range=((TextPattern)pattern).DocumentRange;
  if(range==null)return false;
  var boxes=range.GetBoundingRectangles();
  return focused?FocusFits(box,scale,client,boxes):boxes!=null&&!boxes.Any(r=>!r.IsEmpty&&r.IntersectsWith(room));
 }
 // The single-line composer has no lower band. Treat its entire edit area
 // and every visible sibling as occupied, including non-button wrappers.
 public static Spot SingleLine(Rect frame,Rect input,Rect[] occupied,Rect action,double scale,int cw,int ch,bool primary,bool home){
  if(!primary||occupied==null||occupied.Length>36||!(scale>=.75&&scale<=4)||frame.IsEmpty||
     frame.Left<0||frame.Top<0||frame.Right>cw+.5||frame.Bottom>ch+.5||
     frame.Width<220*scale||frame.Height<35*scale||frame.Height>52*scale||
     !frame.Contains(input)||input.Width<100*scale||input.Height<(home?16:30)*scale||
     !frame.Contains(action)||action.Left<input.Right||frame.Right-action.Right>22*scale||
     action.Height<18*scale||action.Height>38*scale||Math.Abs(action.Width-action.Height)>3*scale)return null;
  double mid=frame.Top+frame.Height/2;
  if(Math.Abs(input.Top+input.Height/2-mid)>3*scale||Math.Abs(action.Top+action.Height/2-mid)>4*scale)return null;
  var spans=new List<Rect>{input,action};
  bool left=false;
  foreach(var r in occupied){
   if(r.IsEmpty||r.Width<=0||r.Height<=0)continue;
   if(!In(r,frame))return null;
   if(r.Top>mid+13*scale||r.Bottom<mid-13*scale)continue;
   if(r.Right<=input.Left&&r.Left-frame.Left<=22*scale)left=true;
   spans.Add(r);
  }
  if(!left)return null;
  spans.Sort((a,b)=>a.Left.CompareTo(b.Left));
  double right=spans[0].Right,start=0,end=0;
  for(int i=1;i<spans.Count;i++){
   var r=spans[i];
   if(r.Left-right>end-start){start=right;end=r.Left;}
   right=Math.Max(right,r.Right);
  }
  int x=(int)Math.Round(frame.Left),y=(int)Math.Round(frame.Top);
  int w=(int)Math.Round(frame.Right)-x,h=(int)Math.Round(frame.Bottom)-y;
  if(x+w>cw||y+h>ch)return null;
  var spot=home?null:Layout(start,end,mid,frame.Height-4*scale,scale,cw,ch);
  if(spot==null)spot=new Spot{frameOnly=true,x=x,y=y,w=w,h=h,cw=cw,ch=ch,scale=scale};
  spot.frameX=x;spot.frameY=y;spot.frameW=w;spot.frameH=h;
  spot.corner=Math.Min(21.5,frame.Height/(2*scale));
  // Room must inspect all same-line siblings for external attachments.
  spot.rowY=y+h;spot.rowH=0;
  return spot;
 }
 static readonly Regex composerBody=new Regex(@"(?:^|\s)ComposerLayoutBody(?:[-_\s]|$)",RegexOptions.CultureInvariant);
 static readonly Regex otherComposer=new Regex(@"(?:^|\s)(?:EmbeddedComposer|DiscussionSurface|Queued|CompactSurface|CompactInput|QuickReply|SearchInput|Multiline)(?:[-_\s]|$)",RegexOptions.CultureInvariant);
 static readonly Regex homeComposer=new Regex(@"(?:^|\s)(?:HomeSingleLine|HomeDefaultSurface)(?:[-_\s]|$)",RegexOptions.CultureInvariant);
 static Rect ClientRect(Rect rect,Pt origin){
  if(!rect.IsEmpty)rect.Offset(-origin.X,-origin.Y);
  return rect;
 }
 static Spot Inline(AutomationElement editor,Pt origin,double scale,int cw,int ch,
   out AutomationElement container,out AutomationElement action,out Rect bounds){
  container=tw.GetParent(editor);action=null;bounds=Rect.Empty;
  if(container==null||!composerBody.IsMatch(container.Current.ClassName??""))return null;
  var info=editor.Current;
  if(info.IsOffscreen||!info.IsEnabled||info.IsPassword||info.FrameworkId!="Chrome")return null;
  bounds=container.Current.BoundingRectangle;
  if(bounds.IsEmpty||bounds.Height<35*scale||bounds.Height>52*scale)return null;
  var input=info.BoundingRectangle;
  bool home=false;
  var ancestor=container;
  for(int i=0;i<8&&ancestor!=null;i++,ancestor=tw.GetParent(ancestor)){
   var e=ancestor.Current;
   if(e.ControlType==ControlType.Document)break;
   var classes=e.ClassName??"";
   if(otherComposer.IsMatch(classes))return null;
   home|=homeComposer.IsMatch(classes);
  }
  int left=0,right=0;Rect last=Rect.Empty;
  var slots=new List<Rect>();
  var child=tw.GetFirstChild(container);
  for(int i=0;i<36&&child!=null;i++,child=tw.GetNextSibling(child)){
   var e=child.Current;var b=e.BoundingRectangle;
   if(b.IsEmpty||b.Width<=0||b.Height<=0||e.IsOffscreen||Automation.Compare(child,editor))continue;
   slots.Add(ClientRect(b,origin));
   if(e.ControlType!=ControlType.Button||Math.Abs(b.Top+b.Height/2-bounds.Top-bounds.Height/2)>4*scale)continue;
   if(b.Right<=input.Left)left++;
   if(b.Left>=input.Right){right++;if(last.IsEmpty||b.Right>last.Right){last=b;action=child;}}
  }
  if(child!=null||left==0||right<2||action==null)return null;
  var label=action.Current.Name??"";
  if(!idleAction.IsMatch(label)&&!Regex.IsMatch(label,@"^(?:停止(?:生成)?|中止|Stop(?: generation)?)(?:$|\s*[(（])",RegexOptions.IgnoreCase|RegexOptions.CultureInvariant))return null;
  return SingleLine(ClientRect(bounds,origin),ClientRect(input,origin),slots.ToArray(),ClientRect(last,origin),scale,cw,ch,true,home);
 }
 public static Spot Run(IntPtr host,Color light,bool probe=false){return Read(host,light,probe,null);}
 public static Spot Read(IntPtr host,Color light,bool probe,ComposerWatch monitor){
  bool parked=probe&&Sys.IsIconic(host);
  if(!parked&&!Sys.Visible(host))return null;
  Sys.Box client;if(!Sys.GetClientRect(host,out client))return null;
  Pt origin=Sys.Origin(host);
  var window=AutomationElement.FromHandle(host);
  var page=window.FindFirst(TreeScope.Descendants,doc);
  if(page==null)return null;
  var bound=page.Current.BoundingRectangle;
  string key=Digest(page.Current.Name);
  if(bound.IsEmpty)return null;
  if(parked){origin=new Pt((int)bound.Left,(int)bound.Top);client.left=client.top=0;client.right=(int)bound.Width;client.bottom=(int)bound.Height;}
  var all=page.FindAll(TreeScope.Descendants,edit);
  List<Spot> results=new List<Spot>();
  AutomationElement mainEditor=null,mainContainer=null,mainAction=null;
  AutomationElement onlyEditor=null;int visibleEditors=0;
  Rect mainBox=Rect.Empty;
  foreach(AutomationElement a in all){
   var e=a.Current;
   if(!e.ClassName.Contains("ProseMirror")||e.BoundingRectangle.IsEmpty||!In(e.BoundingRectangle,bound)||e.BoundingRectangle.Width<200)continue;
   if(!e.IsOffscreen){onlyEditor=a;visibleEditors++;}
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
    if(results.Count==0||spot.x<results.Min(q=>q.x)){
     mainEditor=a;mainContainer=p;mainAction=action;mainBox=box;
    }
    results.Add(spot);break;
   }
  }
  if(results.Count==0&&visibleEditors==1&&!parked){
   var single=Inline(onlyEditor,origin,Sys.GetDpiForWindow(host)/96.0,client.Width,client.Height,out mainContainer,out mainAction,out mainBox);
   if(single!=null){single.titleKey=key;mainEditor=onlyEditor;results.Add(single);}
  }
  if(results.Count==0)return null;
  // The document title identifies the main thread, never assume the side chat is identical.
  var pick=results.OrderBy(s=>s.x).First();
  var place=new Rect(origin.X+pick.x,origin.Y+pick.y,pick.w,pick.h);
  var frameBox=new Rect(origin.X+pick.frameX,origin.Y+pick.frameY,pick.frameW,pick.frameH);
  var badgeBox=BadgeBox(frameBox,pick.scale);
  foreach(AutomationElement m in page.FindAll(TreeScope.Descendants,menu)){
   Rect b=m.Current.BoundingRectangle;if(!b.IsEmpty&&b.IntersectsWith(place))return null;
   if(!b.IsEmpty&&(b.IntersectsWith(frameBox)||(!badgeBox.IsEmpty&&b.IntersectsWith(badgeBox))))pick.frameCovered=true;
  }
  if(monitor!=null&&mainAction!=null&&results.Count==1&&!parked&&!pick.frameCovered&&
     PanelPrefs.Live.enabled&&PanelPrefs.Live.composerQuotaHalo&&Sys.GetForegroundWindow()==host){
   try{
    var button=mainAction.Current;
    string actionName=button.Name??"";
    pick.composerWorking=Regex.IsMatch(actionName,@"^(?:停止(?:生成)?|中止|Stop(?: generation)?)(?:$|\s*[(（])",RegexOptions.IgnoreCase|RegexOptions.CultureInvariant);
    if(!button.IsOffscreen&&(idleAction.IsMatch(actionName)||pick.composerWorking)&&monitor.TestIn(mainEditor,mainContainer,pick)){
     bool clear;
     var hostBounds=new Rect(origin.X,origin.Y,client.Width,client.Height);
     pick.quotaRoom=MeasureRoom(mainContainer,mainEditor,mainBox,origin.Y+pick.rowY,pick.scale,pick.composerFocused,hostBounds,out clear);
     pick.emptyComposer=clear&&pick.textRevision==monitor.Revision;
     pick.composerFocused&=pick.emptyComposer&&pick.focusRevision==monitor.FocusRevision;
     pick.quotaRoom&=pick.composerFocused;
    }
   }catch{pick.emptyComposer=pick.composerFocused=pick.quotaRoom=false;}
  }
  if((!parked&&(!Sys.Visible(host)||Sys.Origin(host)!=origin))||key!=Digest(page.Current.Name))return null;
  pick.fill=light;
  pick.light=BeamPalette.IsLight(pick.fill);
  return parked?pick:SampleAppearance(host,pick,origin,false);
 }
 // On a theme notification recheck just the previously validated native gap.
 // A notification is only a hint: the application can override the OS theme.
 public static Spot SampleAppearance(IntPtr host,Spot spot,Pt origin,bool quick){
  if(spot.frameOnly||spot.frameCovered||Sys.GetForegroundWindow()!=host)return spot;
  int gapLeft=spot.x+spot.w,gapRight=spot.rightBoundary;
  if(gapRight-gapLeft<2)return spot;
  long sampled=Stopwatch.GetTimestamp();
  var fill=Sys.NativePixel(host,origin.X+(gapLeft+gapRight)/2,origin.Y+spot.y+spot.h/2-(int)Math.Round(4*spot.scale));
  if(quick&&(fill.IsEmpty||fill.ToArgb()==spot.fill.ToArgb()))return spot;
  var pick=quick?spot.Copy():spot;
  if(!quick)pick.appearanceMeasured=sampled;
  // The composer may keep its prior fallback color. Only a fresh, validated
  // native swatch and its surface can supply color evidence to the sidebar.
  pick.accentOwner=IntPtr.Zero;pick.accentSampled=0;
  if(!fill.IsEmpty)pick.fill=fill;
  pick.light=BeamPalette.IsLight(pick.fill);
  if(quick&&pick.light!=spot.light)pick.accent=Color.Empty;
  if(BeamPalette.Inside(pick)){
   var x=origin.X+pick.swatchX;var y=origin.Y+pick.swatchY;
   var accent=BeamPalette.Swatch(Sys.NativePixel(host,x-1,y),Sys.NativePixel(host,x,y),Sys.NativePixel(host,x+1,y),pick.fill);
   if(!accent.IsEmpty){
    pick.accent=accent;
    if(!fill.IsEmpty&&Sys.GetForegroundWindow()==host){
     pick.accentOwner=host;pick.accentSampled=sampled;
    }
   }
  }
  return pick;
 }
 public static void FitProject(Spot s,string label,SideGeo nav,PanelPrefs prefs){
  // Legacy callers may still supply a project label. The entire gap belongs
  // to the three statistics, including their existing shared hover target.
  s.gitWidth=0;
 }
 public static Spot Layout(double left,double right,double mid,double rowHeight,double scale,int cw,int ch){
  if(!(scale>0&&scale<=4&&left>=0&&right>left&&right<=cw&&rowHeight>0&&mid>=0&&mid<=ch))return null;
  int pad=(int)Math.Ceiling((right-left<164*scale?4:7)*scale),r=(int)Math.Floor(right)-pad,l=(int)Math.Ceiling(left)+pad;
  // Size in device pixels. Never extend beyond the free rectangle or crop a row.
  int width=Math.Min((int)Math.Round(172*scale),r-l);
  int height=(int)Math.Round(24*scale);
  int top=(int)Math.Ceiling(mid-rowHeight*.5),bottom=(int)Math.Floor(mid+rowHeight*.5);
  if(width<Math.Ceiling(82*scale)||height<20||bottom-top<height)return null;
  int x=r-width,y=Math.Max(top,Math.Min(bottom-height,(int)Math.Round(mid-height*.5)));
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
 public Action WhileWaiting;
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
 public static bool WantsBeamQuota(PanelPrefs p){
  return p.enabled&&p.motion&&p.showActivity&&p.activityColor=="quota";
 }
 public static string Flags(PanelPrefs p){
  if(!p.enabled)return "";
  return (p.composerQuotaHalo||WantsBeamQuota(p)?"h":"")+(p.taskbarBadge?"b":"");
 }
 public Values Read(string hash){return ReadMode(hash,false);}
 public Values ReadMode(string hash,bool agents){
  var p=PanelPrefs.Live;
  if(!p.enabled)throw new OperationCanceledException();
  string flags=Flags(p);
  if(String.IsNullOrEmpty(hash)){
   if(!p.composerQuotaHalo)return new Values{ok=false,error="NO_THREAD"};
   child.StandardInput.WriteLine("quota");
  }else child.StandardInput.WriteLine((agents?"detail:":"view:")+hash+(flags==""?"":":"+flags));
  var pending=child.StandardOutput.ReadLineAsync();
  var elapsed=Stopwatch.StartNew();
  while(!pending.Wait(45)){
   if(elapsed.ElapsedMilliseconds>=10000)throw new IOException("no metrics");
   if(WhileWaiting!=null)WhileWaiting();
  }
  if(String.IsNullOrEmpty(pending.Result))throw new IOException("no metrics");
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
 public Action Secondary;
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
  if(!passThrough&&!Sys.SetLayeredWindowAttributes(Handle,0,255,2)){
   int error=Marshal.GetLastWin32Error();Dispose();throw new System.ComponentModel.Win32Exception(error);
  }
 }
 protected override void WndProc(ref Message m){
  if(m.Msg==0xf&&opaque!=null){
   base.WndProc(ref m);PaintBar();return;
  }
  if(m.Msg==0x84){m.Result=new IntPtr(passThrough?-1:1);return;}
  if(m.Msg==0x201){long xy=m.LParam.ToInt64();if(Tap!=null)Tap((int)(xy&0xffff),(int)((xy>>16)&0xffff));return;}
  if(m.Msg==0x205&&Secondary!=null){Secondary();return;}
  if(m.Msg==0x7b&&Secondary!=null)return;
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
 public void Hide(){
  DropLight();
  // IsWindowVisible also tests the parent. Clear our own WS_VISIBLE bit
  // while the parent is hidden, before Windows can restore stale hit targets.
  if(Handle!=IntPtr.Zero&&(Sys.GetWindowLong(Handle,-16)&0x10000000)!=0)Sys.ShowWindow(Handle,0);
 }
 // Called once per fresh, unmasked sidebar measurement. Never raise a child
 // over another app, a native popup, or a different plugin surface.
 internal bool NeedsRestore(Spot s){
  if(s==null||Handle==IntPtr.Zero||passThrough||Sys.GetForegroundWindow()!=host||
     Sys.GetParent(Handle)!=host||!Sys.IsWindowVisible(Handle))return false;
  Sys.Box rect;var origin=Sys.Origin(host);
  if(!Sys.GetWindowRect(Handle,out rect))return false;
  if(Math.Abs(rect.left-origin.X-s.x)>2||Math.Abs(rect.top-origin.Y-s.y)>2||rect.Width!=s.w||rect.Height!=s.h)return true;
  var over=Sys.WindowFromPoint(new Pt(rect.left+rect.Width/2,rect.top+rect.Height/2));
  if(over==IntPtr.Zero||over==Handle||over==host||Sys.GetAncestor(over,2)!=host||
     Sys.Kind(over)!="Chrome_RenderWidgetHostHWND")return false;
  uint owner,renderer;
  Sys.GetWindowThreadProcessId(host,out owner);Sys.GetWindowThreadProcessId(over,out renderer);
  return owner!=0&&owner==renderer;
 }
 public bool Display(Spot s,Bitmap bmp,bool parked=false){
  if((!Sys.Visible(host)&&!(parked&&Sys.IsIconic(host)))||!Sys.IsWindow(Handle))return false;
  if(opaque!=null)opaque.Dispose();
  opaque=new Bitmap(s.w,s.h,PixelFormat.Format32bppRgb);
  if(bmp.Width!=s.w||bmp.Height!=s.h){Hide();return false;}
  using(var g=Graphics.FromImage(opaque)){g.Clear(s.fill);g.DrawImageUnscaled(bmp,0,0);}
  return Present(s);
 }
 // The loading screen is already opaque. Draw at native pixel dimensions
 // into the retained repaint surface instead of copying a second full frame.
 internal bool DisplaySolid(Spot s,Color background,Action<Graphics> paint){
  if(s==null||s.w<=0||s.h<=0||paint==null||passThrough||!Sys.Visible(host)||!Sys.IsWindow(Handle))return false;
  var next=new Bitmap(s.w,s.h,PixelFormat.Format32bppRgb);
  bool shown=false;
  try{
   using(var g=Graphics.FromImage(next)){g.Clear(background);paint(g);}
   var previous=opaque;opaque=next;
   if(previous!=null)previous.Dispose();
   shown=Present(s);return shown;
  }finally{
   if(!shown){
    if(Object.ReferenceEquals(opaque,next))opaque=null;
    next.Dispose();
   }
  }
 }
 bool Present(Spot s){
  if(!Sys.SetWindowPos(Handle,IntPtr.Zero,s.x,s.y,s.w,s.h,0x10|0x40|0x200))return false;
  if(activity!=null&&!activity.Matches(s))DropLight();
  PaintBar();
  Sys.Box rect;var origin=Sys.Origin(host);Sys.GetWindowRect(Handle,out rect);
  if(Math.Abs(rect.left-origin.X-s.x)>2||Math.Abs(rect.top-origin.Y-s.y)>2||rect.Width!=s.w||rect.Height!=s.h){Hide();return false;}
  return true;
 }
 public void Dispose(){DropLight();if(Handle!=IntPtr.Zero){Hide();DestroyHandle();}if(opaque!=null){opaque.Dispose();opaque=null;}}
}

internal sealed class Packet {
 public SideGeo nav;
 public SideGeo confirmedNav;
 public int enabledEpoch,entryVersion;
 public Spot spot;
 public Values data;
 public long arrived;
 public int titleProbe;
 public string status;
}
// Host state belongs to the UI thread. Only the layout worker advances the
// retry schedule. A failed read never authorizes reuse of an old position.
internal sealed class EntryRecovery {
 int version,width,height;
 uint dpi;
 bool known;
 volatile bool visible;
 int sampledVersion=-1,misses;
 long next;
 public int Version{get{return Volatile.Read(ref version);}}
 public bool Observe(bool shown,int w,int h,uint monitorDpi){
  shown=shown&&w>0&&h>0;
  bool changed=known&&(shown!=visible||shown&&(width!=w||height!=h||dpi!=monitorDpi));
  known=true;width=w;height=h;dpi=monitorDpi;
  if(changed)Interlocked.Increment(ref version);
  visible=shown;
  return changed&&shown;
 }
 public bool Current(int sampleVersion){return visible&&sampleVersion==Version;}
 public void Sample(int sampleVersion,bool valid,long started,long completed){
  if(sampleVersion!=Version)return;
  if(sampledVersion!=sampleVersion){sampledVersion=sampleVersion;misses=0;}
  if(valid){
   // Budget from the start of the measurement. Leave time for the next
   // UIA pass to complete before the 1.6 s entry deadline, without spinning.
   long cost=Math.Max(0,completed-started);
   misses=0;next=Math.Max(started+Math.Min(1100,1450-cost),completed+85);
  }else{
   misses=Math.Min(3,misses+1);
   next=completed+(misses==1?90:misses==2?240:1200);
  }
 }
 public int Delay(long now,bool duringMetrics){
  if(!visible)return Timeout.Infinite;
  if(sampledVersion!=Version)return 0;
  if(!duringMetrics&&(misses==0||misses==3))return Timeout.Infinite;
  return (int)Math.Max(0,next-now);
 }
 public int RegularDelay(long now,int nominal){
  if(!visible||sampledVersion!=Version||misses!=0)return nominal;
  return (int)Math.Min(nominal,Math.Max(85,next-now));
 }
}
// Watch only the validated, visible thread list. UIA callbacks invalidate a
// snapshot and wake the existing layout worker; no UI or disk work runs here.
internal sealed class ActivityWatch:IDisposable {
 sealed class Source {
  public AutomationElement list;
  public AutomationPropertyChangedEventHandler scroll,bounds;
  public StructureChangedEventHandler structure;
 }
 readonly AutoResetEvent wake;
 readonly Stopwatch clock=Stopwatch.StartNew();
 volatile Source source;
 volatile SideGeo current;
 long revision,changedAt=-1000,nextExtra;
 int dirty;
 public ActivityWatch(AutoResetEvent wake){this.wake=wake;}
 public long Revision{get{return Interlocked.Read(ref revision);}}
 public void Suspend(){
  // Never do provider registration/removal on the display thread.
  Interlocked.Increment(ref revision);
  var old=current;if(old!=null)old.activityInvalidated=true;
  try{wake.Set();}catch(ObjectDisposedException){}
 }
 public int PendingDelay{
  get{
   if(Volatile.Read(ref dirty)==0)return Timeout.Infinite;
   return (int)Math.Max(0,Math.Max(nextExtra,Interlocked.Read(ref changedAt)+90)-clock.ElapsedMilliseconds);
  }
 }
 public void BeginExtra(){nextExtra=clock.ElapsedMilliseconds+260;}
 void Changed(Source owner){
  if(!Object.ReferenceEquals(owner,source))return;
  Interlocked.Exchange(ref changedAt,clock.ElapsedMilliseconds);
  Interlocked.Increment(ref revision);
  var snapshot=current;if(snapshot!=null)snapshot.activityInvalidated=true;
  if(Interlocked.Exchange(ref dirty,1)==0)try{wake.Set();}catch(ObjectDisposedException){}
 }
 public void Bind(SideGeo nav,long before,bool allowed){
  try{
   if(!allowed&&nav!=null)nav.activityInvalidated=true;
   if(!allowed||nav==null||nav.activityScroller==null||nav.nativePopup||nav.overlayReadFailed||
      nav.buttonCovered||nav.ActivityRows().Length==0){Detach();return;}
   if(source==null||!Automation.Compare(source.list,nav.activityScroller)){
    Detach();
    var owner=new Source{list=nav.activityScroller};
    owner.scroll=(sender,e)=>Changed(owner);
    owner.bounds=(sender,e)=>Changed(owner);
    owner.structure=(sender,e)=>Changed(owner);
    source=owner;
    // Descendant bounds can change on every spinner animation frame. Only
    // track bounds on the viewport, not on its animated children.
    Automation.AddAutomationPropertyChangedEventHandler(owner.list,TreeScope.Subtree,owner.scroll,
     ScrollPattern.VerticalScrollPercentProperty,ScrollPattern.VerticalViewSizeProperty,AutomationElement.IsOffscreenProperty);
    Automation.AddAutomationPropertyChangedEventHandler(owner.list,TreeScope.Element,owner.bounds,AutomationElement.BoundingRectangleProperty);
    Automation.AddStructureChangedEventHandler(owner.list,TreeScope.Subtree,owner.structure);
   }
   current=nav;
   Interlocked.Exchange(ref dirty,0);
   // A scroll during enumeration invalidates both the displayed and incoming
   // snapshots. Wait out inertial movement before accepting new coordinates.
   if(Revision!=before||clock.ElapsedMilliseconds-Interlocked.Read(ref changedAt)<90){
    nav.activityInvalidated=true;Interlocked.Exchange(ref dirty,1);
   }
  }catch{if(nav!=null)nav.activityInvalidated=true;Detach();}
 }
 public void Detach(){
  var owner=source;source=null;
  var old=current;current=null;if(old!=null)old.activityInvalidated=true;
  Interlocked.Exchange(ref dirty,0);
  if(owner==null)return;
  try{Automation.RemoveAutomationPropertyChangedEventHandler(owner.list,owner.scroll);}catch{}
  try{Automation.RemoveAutomationPropertyChangedEventHandler(owner.list,owner.bounds);}catch{}
  try{Automation.RemoveStructureChangedEventHandler(owner.list,owner.structure);}catch{}
 }
 public void Dispose(){Detach();}
}
internal sealed class BarApp : IDisposable {
 // The command runs once for a stable, visible, idle chat. It re-checks the
 // recorded opt-in, creation time, identity and title after local inference.
 string translationCandidate,attemptedTitle;
 long candidateAt;
 int inFlight,titleProbe;
 static bool IdleTitle(Packet p,string key,long now){
  return p!=null&&p.status=="ready"&&p.spot!=null&&p.spot.titleKey==key&&!p.spot.frameCovered&&
   p.data!=null&&p.data.ok&&p.data.requests>0&&!p.data.busy&&now>=p.arrived&&now-p.arrived<=1800&&
   (p.nav==null||(!p.nav.nativePopup&&p.nav.button!=null&&p.nav.button.titleKey==key));
 }
 bool SameTitleHost(string key,PanelPrefs prefs,int version,long since,string scope,string lang,int probe){
  if(stop.WaitOne(0)||quit.WaitOne(0)||!Sys.Visible(host)||Sys.GetForegroundWindow()!=host)return false;
  uint currentPid;Sys.GetWindowThreadProcessId(host,out currentPid);
  var latest=frame;var shown=displayed;long now=time.ElapsedMilliseconds;
  var measured=geometry;
  if(currentPid!=pid||sidebar.IsOpen||sidebar.Reserved||sidebar.ProtectPopup||
     Superseded(latest,measured)||Superseded(shown,measured)||
     (measured!=null&&measured.nav!=null&&(measured.nav.nativePopup||measured.nav.overlayReadFailed))||
     !IdleTitle(latest,key,now)||!IdleTitle(shown,key,now))return false;
  if(probe!=0&&(latest.titleProbe!=probe||shown.titleProbe!=probe))return false;
  return PanelPrefs.Live==prefs&&PanelPrefs.Version==version&&prefs.enabled&&since>0&&
   prefs.titleSince==since&&prefs.titleScope==scope&&prefs.titleLang==lang&&
   !stop.WaitOne(0)&&!quit.WaitOne(0)&&Sys.GetForegroundWindow()==host;
 }
 void CheckNewTitle(Spot spot,Values data,PanelPrefs prefs,long now){
  if(prefs.titleSince<=0||!prefs.enabled||String.IsNullOrEmpty(prefs.titleScope)||String.IsNullOrEmpty(prefs.titleLang)||
     String.IsNullOrEmpty(spot.titleKey)||spot.frameCovered||!data.ok||data.requests<=0||data.busy||Sys.GetForegroundWindow()!=host){
   translationCandidate=null;return;
  }
  string key=spot.titleKey;
  if(translationCandidate!=key){translationCandidate=key;candidateAt=now;return;}
  if(now-candidateAt<3000||key==attemptedTitle||System.Threading.Interlocked.CompareExchange(ref inFlight,1,0)!=0)return;
  attemptedTitle=key;
  long since=prefs.titleSince;string scope=prefs.titleScope,lang=prefs.titleLang;int version=PanelPrefs.Version;
  System.Threading.ThreadPool.QueueUserWorkItem(delegate{
   try{
    Func<int,bool> allowed=probe=>SameTitleHost(key,prefs,version,since,scope,lang,probe);
    if(!allowed(0))return;
    string cli=CommunityPage.Cli();if(String.IsNullOrEmpty(cli))return;
    var js=new System.Web.Script.Serialization.JavaScriptSerializer();
    var body=js.Serialize(new{since,scope,lang});
    var payload=js.Serialize(new{op="newTitle",ticket="title-check",key,cli,body});
    using(var signal=new ManualResetEvent(false)){
     // A ready notification starts a fresh foreground read. Require both the reader
     // and the displayed frame to acknowledge it before the worker's 4 s veto.
     var gate=new object();PageWorker worker=null;
     int challenge=0;long deadline=0;bool replied=false,cancelled=false;
     Action cancel=delegate{
      if(cancelled)return;
      cancelled=true;
      if(worker!=null)worker.Query("@title-cancel");
     };
     using(worker=new PageWorker(line=>{
      lock(gate){
       if(line=="@title-ready"){
        try{
         if(challenge!=0||cancelled||signal.WaitOne(0)||!allowed(0)){cancel();return;}
         deadline=time.ElapsedMilliseconds+3500;
         challenge=Interlocked.Increment(ref titleProbe);
         wakeReader.Set();
        }catch{cancel();}
        return;
       }
       try{signal.Set();}catch(ObjectDisposedException){}
      }
     },true,false)){
      worker.Query(Convert.ToBase64String(Encoding.UTF8.GetBytes(payload)));
      long until=time.ElapsedMilliseconds+49000;
      try{
       while(!signal.WaitOne(50)){
        lock(gate){
         if(signal.WaitOne(0))break;
         if(cancelled||time.ElapsedMilliseconds>=until||!allowed(0)){cancel();break;}
         if(challenge==0||replied)continue;
         if(time.ElapsedMilliseconds>=deadline){cancel();break;}
         if(allowed(challenge)&&time.ElapsedMilliseconds<deadline){
          replied=true;
          worker.Query("@title-commit");
         }
        }
       }
      }finally{
       lock(gate){if(!signal.WaitOne(0))cancel();}
       if(cancelled)signal.WaitOne(200);
      }
     }
    }
   }catch{}finally{System.Threading.Interlocked.Exchange(ref inFlight,0);}
  });
 }
 IntPtr host;
 readonly EventWaitHandle quit;
 readonly Timer ticker=new Timer{Interval=58};
 readonly PanelHost panels;
 readonly BeamHost beam;
 readonly Sidebar sidebar;
 Color navFill=Color.FromArgb(32,32,32);
 readonly ManualResetEvent stop=new ManualResetEvent(false);
 readonly AutoResetEvent wakeReader=new AutoResetEvent(false);
 readonly AutoResetEvent wakeGeometry=new AutoResetEvent(false);
 readonly AutoResetEvent wakeComposer=new AutoResetEvent(false);
 readonly AutoResetEvent wakeActivity=new AutoResetEvent(false);
 readonly ActivityWatch activity;
 readonly EntryRecovery entry=new EntryRecovery();
 bool activityAllowed;
 volatile Packet geometry;
 readonly ComposerWatch composer;
 bool foreground;
 readonly Thread watch;
 readonly Stopwatch time=Stopwatch.StartNew();
 long themeUntil,accentAfter,nextPaletteCheck;
 bool themeSubscribed;
 Packet quickBase,quickResult;
 volatile Packet frame;
 volatile Packet displayed;
 int readerOptions=-1,enabledEpoch;
 Strip bar;
 int barPrefs=-1;
 uint pid;
 public int exit=0;
 public BarApp(IntPtr h){
  quit=new EventWaitHandle(false,EventResetMode.ManualReset,@"Local\CodexMeterBar_Inline_1_stop");
  composer=new ComposerWatch(wakeComposer);
  activity=new ActivityWatch(wakeActivity);
  host=h;panels=new PanelHost(h);beam=new BeamHost(h);sidebar=new Sidebar(h);Sys.GetWindowThreadProcessId(h,out pid);
  beam.ThemeHint=CheckAppearance;sidebar.GeometryHint=WakeGeometry;
  try{Microsoft.Win32.SystemEvents.UserPreferenceChanged+=AppearanceChanged;themeSubscribed=true;}catch{}
  Sys.SetThreadDpiAwarenessContext(Sys.GetWindowDpiAwarenessContext(host));
  watch=new Thread(MainRead){Name="Codex usage layout",IsBackground=true};
  watch.SetApartmentState(ApartmentState.MTA);watch.Start();
  ticker.Tick+=OnTick;ticker.Start();
 }
 void AppearanceChanged(object sender,Microsoft.Win32.UserPreferenceChangedEventArgs e){CheckAppearance();}
 void CheckAppearance(){
  Interlocked.Exchange(ref accentAfter,Stopwatch.GetTimestamp());
  Interlocked.Exchange(ref themeUntil,time.ElapsedMilliseconds+2000);
 }
 void WakeGeometry(){try{wakeGeometry.Set();}catch(ObjectDisposedException){}}
 // UI thread. Preserve explicit preferences and the manual sidebar entry.
 // Invalidate frames across a pause even if it ends before a slow reply.
 void ObserveOptions(PanelPrefs prefs){
  int next=prefs.enabled?1|(prefs.composerQuotaHalo?2:0)|(prefs.taskbarBadge?4:0)|(Reader.WantsBeamQuota(prefs)?8:0):0;
  if(readerOptions==next)return;
  int prior=readerOptions;readerOptions=next;
  if((prior==0)!=(next==0)){
   Interlocked.Increment(ref enabledEpoch);
   translationCandidate=null;quickBase=quickResult=null;
   if(next==0)PageWorker.ReleasePrime();
  }
  if(!prefs.enabled||!prefs.taskbarBadge)CommunityPage.Unread=null;
  if(prior!=-1||!prefs.enabled)wakeReader.Set();
 }
 bool EnabledFor(int epoch){
  return PanelPrefs.Live.enabled&&epoch==Volatile.Read(ref enabledEpoch);
 }
 static void RetireReader(ref Reader worker){
  var previous=worker;worker=null;
  if(previous!=null)ThreadPool.QueueUserWorkItem(delegate{previous.Dispose();});
 }
 // A navigation pass precedes the composer read on the same worker. Record
 // which reliable title observation that read followed, not when a possibly
 // slow metrics request finished. Popup titles do not establish a new chat.
 static SideGeo ConfirmedNavigation(SideGeo nav,Packet prior){
  if(nav!=null&&nav.button!=null&&nav.button.titleKey!=null&&!nav.nativePopup&&!nav.overlayReadFailed)return nav;
  return prior==null?null:prior.confirmedNav;
 }
 static bool Superseded(Packet stats,Packet measurement){
  var newer=measurement==null?null:measurement.confirmedNav;
  return stats!=null&&stats.spot!=null&&newer!=null&&!Object.ReferenceEquals(newer,stats.confirmedNav)&&
   stats.spot.titleKey!=newer.button.titleKey;
 }
 static bool ActivityEnabled(PanelPrefs prefs){return prefs.enabled&&prefs.motion&&prefs.sidebarRunningBeam;}
 bool CanWatchActivity(){return ActivityEnabled(PanelPrefs.Live)&&Sys.GetForegroundWindow()==host&&Sys.Visible(host);}
 // Publish only the measured sidebar geometry, never update the age or the
 // chat identity of a previous statistics packet while its worker is busy.
 SideGeo ReadSidebar(int badge){
  composer.CheckFocus();
  int version=entry.Version;
  long started=time.ElapsedMilliseconds,before=activity.Revision;
  SideGeo nav=null;
  try{
   nav=SideGeo.Read(host,navFill,false);
   if(nav!=null){navFill=nav.button.fill;var prefs=PanelPrefs.Live;if(prefs.enabled&&prefs.taskbarBadge)nav.button.badge=badge;}
  }catch{}
  if(version!=entry.Version)nav=null;
  activity.Bind(nav,before,CanWatchActivity());
  bool available=nav!=null&&nav.button!=null&&nav.CanShowEntry(nav.button.cw,nav.button.ch,nav.measuredDpi,Stopwatch.GetTimestamp());
  entry.Sample(version,available,started,time.ElapsedMilliseconds);
  geometry=new Packet{nav=nav,confirmedNav=ConfirmedNavigation(nav,geometry),arrived=started,entryVersion=version};
  composer.CheckFocus();
  return nav;
 }
 void RefreshActivity(bool geometryHint){
  if(!CanWatchActivity()){
   activity.Detach();
   if(!geometryHint)return;
  }
  if(!geometryHint&&activity.PendingDelay!=0)return;
  var prior=geometry;
  if(!Sys.Visible(host)){
   activity.Detach();geometry=null;
   long now=time.ElapsedMilliseconds;
   entry.Sample(entry.Version,false,now,now);
   return;
  }
  activity.BeginExtra();
  ReadSidebar(prior!=null&&prior.nav!=null?prior.nav.button.badge:0);
 }
 // Keep the statistics deadline unchanged. A scrollbar event never requests
 // another metrics read, editor inspection, or a second background thread.
 int WaitForRead(WaitHandle[] waiters,int delay){
  long deadline=time.ElapsedMilliseconds+delay;
  while(true){
   int left=(int)(deadline-time.ElapsedMilliseconds);
   if(left<=0)return WaitHandle.WaitTimeout;
   int pending=activity.PendingDelay;
   if(pending>=0&&left-pending<70)pending=Timeout.Infinite;
   int focusDelay=composer.FocusDelay;
   int wait=pending<0?left:Math.Min(left,pending);
   int retry=entry.Delay(time.ElapsedMilliseconds,false);
   // Fold the probe into the next regular read when it is already imminent.
   if(retry>=0&&left-retry>=100)wait=Math.Min(wait,retry);
   int reason=WaitHandle.WaitAny(waiters,focusDelay<0?wait:Math.Min(wait,focusDelay));
   if(reason!=4&&reason!=WaitHandle.WaitTimeout)return reason;
   if(time.ElapsedMilliseconds>=deadline)return WaitHandle.WaitTimeout;
   composer.CheckFocus();
   bool recover=deadline-time.ElapsedMilliseconds>=100&&entry.Delay(time.ElapsedMilliseconds,false)==0;
   if(recover||reason==4||activity.PendingDelay==0)RefreshActivity(recover);
  }
 }
 void DuringMetrics(int epoch){
  if(stop.WaitOne(0)||!EnabledFor(epoch))throw new OperationCanceledException();
  composer.CheckFocus();
  bool hint=wakeGeometry.WaitOne(0)||entry.Delay(time.ElapsedMilliseconds,true)==0;
  if(hint||wakeActivity.WaitOne(0)||activity.PendingDelay==0)RefreshActivity(hint);
 }
 Packet RefreshPalette(Packet current,long now){
  Sys.Box client;
  if(now>=Interlocked.Read(ref themeUntil)||current.spot.frameOnly||current.spot.frameCovered||sidebar.ProtectPopup||
     now<current.arrived||now-current.arrived>850||current.spot.appearanceMeasured<=0||
     Stopwatch.GetTimestamp()-current.spot.appearanceMeasured>Stopwatch.Frequency*850L/1000||
     Sys.GetForegroundWindow()!=host||!Sys.Visible(host)||!Sys.GetClientRect(host,out client)||
     client.Width!=current.spot.cw||client.Height!=current.spot.ch){
   quickBase=quickResult=null;return current;
  }
  if(!Object.ReferenceEquals(quickBase,current)){quickBase=current;quickResult=current;}
  if(now<nextPaletteCheck)return quickResult;
  nextPaletteCheck=now+145;
  var updated=Locate.SampleAppearance(host,quickResult.spot,Sys.Origin(host),true);
  if(updated!=quickResult.spot)quickResult=new Packet{nav=current.nav,confirmedNav=current.confirmedNav,enabledEpoch=current.enabledEpoch,arrived=current.arrived,status=current.status,spot=updated,data=current.data,titleProbe=current.titleProbe};
  return quickResult;
 }
 // Preserve the collision rectangle even when the native color is stale.
 // Never turn the composer's cached fallback into a new sidebar observation.
 internal static Spot SidebarAppearance(Spot spot,IntPtr owner,bool reliable,long after,long now){
  if(spot==null||spot.accent.IsEmpty&&spot.accentSampled==0&&spot.accentOwner==IntPtr.Zero)return spot;
  if(reliable&&!spot.frameCovered&&!spot.frameOnly&&!spot.accent.IsEmpty&&owner!=IntPtr.Zero&&spot.accentOwner==owner&&
     spot.accentSampled>after&&spot.accentSampled<=now&&now-spot.accentSampled<=Stopwatch.Frequency*1600L/1000)return spot;
  var safe=spot.Copy();safe.accent=Color.Empty;safe.accentSampled=0;safe.accentOwner=IntPtr.Zero;
  return safe;
 }
 void MainRead(){
  var waiters=new WaitHandle[]{stop,wakeReader,wakeGeometry,wakeComposer,wakeActivity};
  Reader worker=null;string lastKey=null;bool hadAgents=false,navPosted=false;int warmTicks=0,lastProbe=0,workerEpoch=0;
  long lastAt=-3000;Values latest=null;Color light=Color.FromArgb(54,54,54),lastAccent=Color.Empty;
  try{
   Sys.SetThreadDpiAwarenessContext(Sys.GetWindowDpiAwarenessContext(host));
   while(!stop.WaitOne(0)){
    int epoch=Volatile.Read(ref enabledEpoch);
    Packet p=new Packet{titleProbe=Volatile.Read(ref titleProbe),enabledEpoch=epoch};p.status="host-hidden";
    try{
     if(workerEpoch!=epoch||!EnabledFor(epoch)){
      composer.Detach();RetireReader(ref worker);workerEpoch=epoch;
      latest=null;lastKey=null;hadAgents=false;lastAccent=Color.Empty;CommunityPage.Unread=null;
     }
     if(Sys.Visible(host)){
      p.nav=ReadSidebar(latest!=null&&latest.ok?latest.badge:0);
      p.confirmedNav=geometry.confirmedNav;
      if(!navPosted&&p.nav!=null){frame=new Packet{nav=p.nav,status="loading",arrived=time.ElapsedMilliseconds};navPosted=true;}
      p.status="no-composer";
      var s=EnabledFor(epoch)?Locate.Read(host,light,false,composer):null;p.spot=s;
      composer.ConfirmLayout(s);
      if(s!=null&&EnabledFor(epoch)){
       // A frame with no safe toolbar slot needs only account quota.
       // Never infer a thread or display its metrics in that case.
       string readKey=s.frameOnly?"":s.titleKey;
       if(readKey!=lastKey||BeamPalette.IsLight(light)!=s.light)lastAccent=Color.Empty;
       if(s.accent.IsEmpty)s.accent=lastAccent;
       else lastAccent=s.accent;
       light=s.fill;p.status="unmatched";
       bool needAgents=!s.frameOnly&&panels.WantsDetails;
       if(String.IsNullOrEmpty(readKey)&&!s.emptyComposer){
        latest=null;lastKey=readKey;hadAgents=false;
       }else if(readKey!=lastKey||latest==null||p.titleProbe!=lastProbe||time.ElapsedMilliseconds-lastAt>=(Sys.GetForegroundWindow()==host?1050:3700)||(needAgents&&!hadAgents)){
        // Drop old chat numbers immediately, but keep the current navigation
        // geometry while the new read is in flight so pinned overview can follow.
        if(lastKey!=null&&lastKey!=readKey)frame=new Packet{status="changing",nav=p.nav,arrived=time.ElapsedMilliseconds};
        if(worker==null)worker=new Reader{WhileWaiting=()=>DuringMetrics(epoch)};
        latest=worker.ReadMode(readKey,needAgents);lastProbe=p.titleProbe;hadAgents=needAgents;lastKey=readKey;lastAt=time.ElapsedMilliseconds;
       }
       if(!EnabledFor(epoch))throw new OperationCanceledException();
       p.data=latest;
       var active=PanelPrefs.Live;
       CommunityPage.Unread=active.enabled&&active.taskbarBadge&&latest!=null&&latest.ok?latest.unread:null;
       if(latest!=null&&latest.ok){
        Locate.FitProject(s,latest.gitLabel,p.nav,active);
        if(p.nav!=null&&active.enabled&&active.taskbarBadge)p.nav.button.badge=latest.badge;
        if(Reader.WantsBeamQuota(active))s.beamQuotaTone=latest.ActivityQuotaTone(active.haloWindow,DateTimeOffset.UtcNow.ToUnixTimeMilliseconds());
       }
       if(latest!=null&&!latest.ok)p.status="unmatched-"+latest.error;
       if(latest!=null&&latest.ok)p.status="ready";
       if(active.enabled&&active.composerQuotaHalo&&s.emptyComposer&&s.textRevision==composer.Revision&&latest!=null&&
          latest.BindQuota(s,active.haloWindow,DateTimeOffset.UtcNow.ToUnixTimeMilliseconds())&&!latest.ok)p.status="quota-only";
      }
     }
    }catch(Exception err){
     p.status="read-"+err.GetType().Name;p.data=null;
     if(err is IOException||err is InvalidOperationException||err is OperationCanceledException){RetireReader(ref worker);latest=null;}
    }
    if(!EnabledFor(epoch)){
     RetireReader(ref worker);latest=null;lastKey=null;hadAgents=false;CommunityPage.Unread=null;
     p.spot=null;p.data=null;p.status="paused";
    }
    if(p.spot==null||!PanelPrefs.Live.composerQuotaHalo||Sys.GetForegroundWindow()!=host)composer.Detach();
    p.arrived=time.ElapsedMilliseconds;frame=p;
    if(!Sys.Visible(host)){activity.Detach();geometry=null;navPosted=false;warmTicks=0;}
    bool shown=Sys.Visible(host);
    int delay=shown?(warmTicks++<3?175:Sys.GetForegroundWindow()!=host?1600:latest!=null&&latest.busy?285:540):2200;
    if(shown)delay=entry.RegularDelay(time.ElapsedMilliseconds,delay);
    int reason=WaitForRead(waiters,delay);
    if(reason==0)break;
    if(reason==1)lastAt=-5000;
   }
  }finally{activity.Dispose();composer.Dispose();if(worker!=null)worker.Dispose();}
 }
 static bool CurrentQuota(Packet p,long revision,long utcNow){
  return p!=null&&p.spot!=null&&p.spot.emptyComposer&&!p.spot.frameCovered&&p.spot.textRevision==revision&&
   p.spot.halo.HasValue&&p.spot.halo.Value>=0&&p.spot.halo.Value<=100&&p.spot.quotaExpiry>utcNow&&p.data!=null&&
   (p.status=="ready"&&p.data.ok||p.status=="quota-only"&&!p.data.ok&&p.data.error=="NO_THREAD");
 }
 static bool CurrentHalo(Packet p,long revision,long utcNow){
  return CurrentQuota(p,revision,utcNow)&&!p.data.busy&&!p.spot.composerWorking;
 }
 static bool CurrentLabel(Packet p,long textRevision,long focusRevision,long utcNow,long nowTicks){
  if(!CurrentQuota(p,textRevision,utcNow)||!p.spot.composerFocused||!p.spot.quotaRoom||
     p.spot.focusRevision!=focusRevision)return false;
  var s=p.spot;
  long stamp=s.focusProof==null?s.focusSampled:s.focusProof.Latest(s);
  return stamp>0&&stamp<=nowTicks&&nowTicks-stamp<=Stopwatch.Frequency*850L/1000;
 }
 static Spot BeamVisual(Spot original,bool halo,bool label,string tone){
  if((halo||label||!original.halo.HasValue)&&original.composerFocused==label&&original.quotaRoom==label&&original.beamQuotaTone==tone)return original;
  var visual=original.Copy();visual.beamQuotaTone=tone;
  visual.composerFocused=visual.quotaRoom=label;
  if(!halo&&!label){visual.halo=null;visual.emptyComposer=false;}
  return visual;
 }
 void StopWith(int status){exit=status;ticker.Stop();Application.ExitThread();}
 void OnTick(object sender,EventArgs e){
  try{
   var prefs=PanelPrefs.Live;
   ObserveOptions(prefs);
   CommunityPage.Trim();
   bool focused=Sys.GetForegroundWindow()==host;
   bool track=focused&&ActivityEnabled(prefs);
   if(activityAllowed!=track){
    activityAllowed=track;
    if(!track){
     activity.Suspend();
    }else if(foreground)WakeGeometry();
   }
   bool gained=!foreground&&focused;
   if(foreground&&!focused){
    composer.InvalidateFocus();
    Interlocked.Exchange(ref accentAfter,Stopwatch.GetTimestamp());
    quickBase=quickResult=null;
   }
   foreground=focused;
   if(prefs.enabled)PageWorker.ExpirePrime();
   var p=frame;long now=time.ElapsedMilliseconds;
   uint currentPid;Sys.GetWindowThreadProcessId(host,out currentPid);
   if(quit.WaitOne(0)||!Sys.IsWindow(host)||currentPid!=pid){StopWith(0);return;}
   Sys.Box client=new Sys.Box();
   bool visible=Sys.Visible(host)&&Sys.GetClientRect(host,out client)&&client.Width>0&&client.Height>0;
   bool moved=entry.Observe(visible,client.Width,client.Height,visible?Sys.GetDpiForWindow(host):0);
   if(gained)wakeReader.Set();
   else if(moved)WakeGeometry();
   {
    bool dashboard=false;
    var measured=geometry;
    var nav=measured!=null&&entry.Current(measured.entryVersion)&&now-measured.arrived<6000?measured.nav:null;
    // Popup collision uses screen geometry even if a popup changes the page
    // title. Never let a later identity check erase that collision rectangle.
    var currentSpot=p==null||!EnabledFor(p.enabledEpoch)?null:p.spot;
    bool aligned=focused&&currentSpot!=null&&!Superseded(p,measured)&&
     (nav==null||nav.button!=null&&nav.button.titleKey==currentSpot.titleKey&&!nav.nativePopup&&
      !nav.overlayReadFailed&&!nav.buttonCovered&&!nav.CoversComposer(currentSpot));
    bool identified=aligned&&p.status=="ready"&&p.data!=null&&p.data.ok;
    if(aligned&&(p.status=="ready"||p.status=="quota-only")){
     p=RefreshPalette(p,now);currentSpot=p.spot;
    }
    bool trusted=identified&&nav!=null&&
     !String.IsNullOrEmpty(currentSpot.titleKey)&&currentSpot.light==nav.button.light&&
     currentSpot.cw==nav.button.cw&&currentSpot.ch==nav.button.ch;
    currentSpot=SidebarAppearance(currentSpot,host,trusted,Interlocked.Read(ref accentAfter),Stopwatch.GetTimestamp());
    try{dashboard=sidebar.Tick(nav,currentSpot);}catch{sidebar.Hide();dashboard=nav!=null&&nav.CoversComposer(currentSpot);}
    if(dashboard||sidebar.Reserved||(nav!=null&&nav.overlayReadFailed)||Superseded(p,measured)){
     if(bar!=null)bar.Hide();beam.Hide();panels.Dismiss();displayed=null;return;
    }
   }
   if(!prefs.enabled||p==null||!EnabledFor(p.enabledEpoch)||p.spot==null||(p.status!="ready"&&p.status!="quota-only")||now-p.arrived>5000||!visible||client.Width!=p.spot.cw||client.Height!=p.spot.ch){
    if(bar!=null)bar.Hide();beam.Hide();panels.Dismiss();displayed=null;return;
   }
   long utcNow=DateTimeOffset.UtcNow.ToUnixTimeMilliseconds();
   bool allowQuota=focused&&prefs.composerQuotaHalo&&!sidebar.ProtectPopup&&now>=p.arrived;
   long textRevision=composer.Revision;
   // The packet already has a hard five-second cap. A slower metrics read
   // may bridge the normal 1.6 s limit only with independent live focus proof.
   bool recent=now-p.arrived<=1600;
   bool label=allowQuota&&(recent||p.spot.focusProof!=null)&&
    CurrentLabel(p,textRevision,composer.FocusRevision,utcNow,Stopwatch.GetTimestamp());
   bool halo=allowQuota&&(recent||label)&&CurrentHalo(p,textRevision,utcNow);
   bool busy=p.data.busy||p.spot.composerWorking;
   if(p.status=="quota-only"||p.spot.frameOnly){
    // Account quota is independent of any conversation's token statistics.
    // A local stop control can signal work, never borrow another thread's state.
    if(bar!=null)bar.Hide();
    panels.Dismiss();displayed=null;
    if(halo||label)beam.Tick(BeamVisual(p.spot,halo,label,""),busy,true,IntPtr.Zero);else beam.Hide();
    return;
   }
   if(!sidebar.ProtectPopup)CheckNewTitle(p.spot,p.data,prefs,now);
   if(now>=2200&&p.nav!=null&&prefs.preload&&PanelPrefs.Live.enabled&&Sys.GetForegroundWindow()==host&&!sidebar.ProtectPopup)
    PageWorker.Prime(prefs.defaultPage);
   bool redraw=barPrefs!=PanelPrefs.Version;
   if(!Object.ReferenceEquals(p,displayed)||redraw){
    var s=p.spot;var d=p.data;
    if(bar==null||!Sys.IsWindow(bar.Handle)){
     bar=new Strip(host);panels.Attach(bar);
     bar.Secondary=delegate{panels.Dismiss();sidebar.OpenTool("draft");};
    }
    if(redraw||displayed==null||!s.Same(displayed.spot)||!Object.ReferenceEquals(displayed.data,d)||!Sys.IsWindowVisible(bar.Handle)){
     barPrefs=PanelPrefs.Version;
     using(var b=Rich.Toolbar(s,d))if(!bar.Display(s,b)){bar.Hide();beam.Hide();panels.Dismiss();return;}
    }
    displayed=p;
   }
   // The composer animation stays on the outer frame, away from the value baseline.
   if(bar!=null){
    string tone=Reader.WantsBeamQuota(prefs)?p.data.ActivityQuotaTone(prefs.haloWindow,utcNow):"";
    var visual=BeamVisual(p.spot,halo,label,tone);
    beam.Tick(visual,busy,!sidebar.ProtectPopup&&!visual.frameCovered,bar.Handle);
   }
   if(sidebar.ProtectPopup)panels.Dismiss();else panels.Tick(p.spot,p.data);
  }catch{
   if(bar!=null)bar.Hide();beam.Hide();panels.Dismiss();displayed=null;
  }
 }
 public void Dispose(){
  if(themeSubscribed)Microsoft.Win32.SystemEvents.UserPreferenceChanged-=AppearanceChanged;
  ticker.Stop();ticker.Dispose();quit.Dispose();stop.Set();PageWorker.ReleasePrime();beam.Dispose();sidebar.Dispose();panels.Dispose();if(bar!=null)bar.Dispose();
  if(watch.Join(2000)){stop.Dispose();wakeReader.Dispose();wakeGeometry.Dispose();wakeComposer.Dispose();wakeActivity.Dispose();}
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

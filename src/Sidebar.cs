// Native Windows port of the Powertools sidebar and statistics page.
// Based on Agy Powertools 2.20.29, lib/native-panels.js, MIT (see LICENSE.powertools.txt).
using System;
using System.IO;
using System.Text;
using System.Linq;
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
internal sealed class SideGeo {
 public Spot button,body;
 public bool nativePopup,buttonCovered,composerCovered;
 public int footerTop;
 public static bool ReserveForHost(SideGeo layout,int x,int y,bool inHost){
  if(layout==null)return false;
  if(layout.nativePopup)return true;
  if(!inHost||x<0||y<0||x>=layout.button.cw||y>=layout.button.ch)return false;
  var b=layout.button;
  return x<layout.body.x&&y>=(layout.footerTop>0?layout.footerTop:b.ch-Math.Ceiling(46*b.scale));
 }
 static readonly Condition usageMenu=new OrCondition(
  new PropertyCondition(AutomationElement.ControlTypeProperty,ControlType.Menu),
  new PropertyCondition(AutomationElement.ControlTypeProperty,ControlType.MenuItem),
  new PropertyCondition(AutomationElement.NameProperty,"管理用量"),
  new PropertyCondition(AutomationElement.NameProperty,"Manage usage"),
  new PropertyCondition(AutomationElement.NameProperty,"每周限额"),
  new PropertyCondition(AutomationElement.NameProperty,"Weekly limit"));
 public static bool CanCoverApp(int bodyTop,double top,double bottom,bool menuBarItem){
  return !menuBarItem&&bottom>bodyTop+1&&top<bottom;
 }
 static bool FromOrdinaryContent(AutomationElement el,AutomationElement doc){
  for(int i=0;i<16&&el!=null;i++){
   var info=el.Current;var cls=info.ClassName??"";
   if(info.ControlType==ControlType.Menu||info.ControlType==ControlType.ToolTip||cls.Contains("popover")||cls.Contains("Popper")||cls.Contains("floating"))return false;
   if(cls.Contains("sidebar-item")||cls.Contains("thread-scroll-container")||cls.Contains("ProseMirror")||cls.Contains("sidebar-navigation")||info.ControlType==ControlType.MenuBar)return true;
   if(info.ControlType==ControlType.Document)break;
   el=TreeWalker.RawViewWalker.GetParent(el);
  }
  return false;
 }
 static bool OverlayPresent(AutomationElement doc,SideGeo pos,Pt origin){
  bool found=false;
  foreach(AutomationElement el in doc.FindAll(TreeScope.Descendants,usageMenu)){
   var e=el.Current;var r=e.BoundingRectangle;if(r.IsEmpty||e.IsOffscreen||r.Width<2||r.Height<2)continue;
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
    if(xx<pos.button.x+pos.button.w&&xx+r.Width>pos.button.x&&yy<pos.button.y+pos.button.h&&yy+r.Height>pos.button.y)pos.buttonCovered=true;
    if(xx+r.Width>pos.body.x&&yy+r.Height>pos.button.ch-150*pos.button.scale)pos.composerCovered=true;
    continue;
   }
   if(xx<pos.body.x+pos.button.scale*220&&yy>pos.button.ch*.36&&!FromOrdinaryContent(el,doc))found=true;
  }
  return found;
 }
 public static SideGeo Positions(int cw,int ch,int sideRight,int top,double firstRight,double secondLeft,double lineY,double scale,bool light,Color fill,string key){
  int l=(int)Math.Ceiling(firstRight+4*scale),r=(int)Math.Floor(secondLeft-4*scale);
  int w=Math.Min((int)(116*scale),r-l),h=(int)Math.Round(27*scale),x=l+(r-l-w)/2,y=(int)Math.Round(lineY-h/2.0);
  if(w<24*scale||x<0||x+w>=sideRight||y<0||y+h>=ch||sideRight<10||cw-sideRight<300||ch-top<380)return null;
  if(w<89*scale){w=(int)(25*scale);x=l+(r-l-w)/2;}
  var b=new Spot{x=x,y=y,w=w,h=h,cw=cw,ch=ch,leftBoundary=(int)firstRight,rightBoundary=(int)secondLeft,scale=scale,light=light,fill=fill,titleKey=key};
  int bw=cw-sideRight,bh=ch-top;
  double ratio=Math.Min(scale,Math.Min(bw/620.0,bh/465.0));
  return new SideGeo{button=b,body=new Spot{x=sideRight,y=top,w=bw,h=bh,cw=cw,ch=ch,scale=ratio,light=light,fill=fill,titleKey=key}};
 }
 static readonly Condition query=new AndCondition(new PropertyCondition(AutomationElement.ControlTypeProperty,ControlType.Button),
   new OrCondition(new[]{"搜索","Search","搜尋","Search chats","搜索聊天"}.Select(s=>(Condition)new PropertyCondition(AutomationElement.NameProperty,s)).ToArray()));
 static readonly Condition document=new AndCondition(new PropertyCondition(AutomationElement.ControlTypeProperty,ControlType.Document),new NotCondition(new PropertyCondition(AutomationElement.NameProperty,"Powertools · Codex")));
 public static SideGeo Read(IntPtr host,Color prior,bool inspect=false){
  bool parked=inspect&&Sys.IsIconic(host);
  if(!parked&&!Sys.Visible(host))return null;
  Sys.Box client;if(!Sys.GetClientRect(host,out client))return null;
  Pt origin=Sys.Origin(host);
  var doc=AutomationElement.FromHandle(host).FindFirst(TreeScope.Descendants,document);if(doc==null)return null;
  var area=doc.Current.BoundingRectangle;
  if(area.IsEmpty)return null;
  if(parked){origin=new Pt((int)area.Left,(int)area.Top);client.left=client.top=0;client.right=(int)area.Width;client.bottom=(int)area.Height;}
  var search=doc.FindFirst(TreeScope.Descendants,query);
  if(search==null)return null;
  var tw=TreeWalker.RawViewWalker;
  var top=tw.GetParent(search);if(top==null)return null;
  var box=top.Current.BoundingRectangle;var btn=search.Current.BoundingRectangle;
  if(box.IsEmpty||btn.IsEmpty||Math.Abs(box.Left-origin.X)>12||btn.Height<16||btn.Height>128||btn.Top-origin.Y>220)return null;
  var ancestor=top;bool sidebar=false;
  for(int i=0;i<4&&ancestor!=null;i++,ancestor=tw.GetParent(ancestor)){
   var cls=ancestor.Current.ClassName??"";
   if(cls.Contains("sidebar-navigation")||cls.Contains("sidebar-foreground")){sidebar=true;break;}
  }
  if(!sidebar)return null;
  double mid=btn.Top+btn.Height/2.0;
  var row=new List<Rect>();
  for(var n=tw.GetFirstChild(top);n!=null&&row.Count<12;n=tw.GetNextSibling(n)){
   var b=n.Current.BoundingRectangle;
   if(!b.IsEmpty&&b.Top<mid&&b.Bottom>mid&&b.Width>=4&&b.Width<box.Width*.91)row.Add(b);
  }
  row.Sort((a,b)=>a.Left.CompareTo(b.Left));
  if(row.Count<2||row[0].Left>box.Left+box.Width*.25)return null;
  double left=row[0].Right,right=row[1].Left,sc=Locate.ScaleFor(btn.Width,Sys.GetDpiForWindow(host));
  if(sc<.6||sc>4||left>=right)return null;
  Color fill=parked?prior:Sys.Sample(host,(int)(right-2*sc),(int)mid,prior);
  bool light=fill.R*3+fill.G*6+fill.B>=1360;
  string key=Locate.Digest(doc.Current.Name);
  if(!parked&&(!Sys.Visible(host)||Sys.Origin(host)!=origin))return null;
  var nav=Positions(client.Width,client.Height,(int)Math.Round(box.Right-origin.X),Math.Max(0,(int)Math.Ceiling(box.Top-origin.Y)),left-origin.X,right-origin.X,mid-origin.Y,sc,light,fill,key);
  if(nav!=null&&!parked){
   try{
    var scroll=tw.GetParent(top).Current.BoundingRectangle;
    int footer=(int)Math.Floor(scroll.Bottom-origin.Y);
    if(client.Height-footer>=28*sc&&client.Height-footer<=68*sc)nav.footerTop=footer;
   }catch{}
   try{nav.nativePopup=OverlayPresent(doc,nav,origin);}catch{}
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
 public bool auto{get;set;} public bool shortNum{get;set;} public bool estimate{get;set;} public int start{get;set;} public int theme{get;set;}
 public ConfigPT(){auto=true;estimate=true;start=1;}
 static string FilePath{get{return Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),"Programs","CodexTokenMeter","display-preferences.json");}}
 public static ConfigPT Load(){
  try{if(File.Exists(FilePath)&&new FileInfo(FilePath).Length<2048){var q=new JavaScriptSerializer().Deserialize<ConfigPT>(File.ReadAllText(FilePath));
   if(q!=null&&q.start>=0&&q.start<=5&&q.theme>=0&&q.theme<=2)return q;}}catch{}return new ConfigPT();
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
 public bool reverse,busy,byCount,saveError;
 public int progress,of;
 public string hover="",key="";
 public float width,height;
 public readonly List<Hit> regions=new List<Hit>();
 public static string[] titles={"概览","请求事件","错误事件","设置"};
 public static string[] ranges={"当前会话","今天","昨天","近 7 天","近 30 天","本次周期"};
 public static string[] sources={"全部来源","桌面","命令行","子任务","其他来源"};
 public static string[] filters={"全部请求","命中低于 50%","有速度样本","含推理输出"};
 public static string[] themes={"跟随应用","浅色","深色"};
 public BoardView(ConfigPT cfg){prefs=cfg;range=cfg.start;}
 public string Request(bool refresh){
  return new JavaScriptSerializer().Serialize(new{range=range==5?9:range,key,source,model,page,take,errors=tab==2,filter=tab==1?filter:0,bucket=tab==1?bucket:0,reverse,estimate=prefs.estimate,refresh,progress=true});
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
  if(action=="theme"||action=="initial"){
   if(action=="theme")prefs.theme=arg;else prefs.start=arg;
   if(persist)saveError=!prefs.Save();return 0;
  }
  selected=-1;
  if(action=="page"){page=Math.Max(0,Math.Min(Math.Max(0,data.pages-1),page+arg));return 1;}
  page=0;modelPage=0;
  if(action=="order"){reverse=!reverse;return 1;}
  if(action=="unbucket"){bucket=0;return 1;}
  if(action=="filter"){filter=arg;bucket=0;return 1;}
  bucket=0;filter=0;
  if(action=="tab"){tab=arg;reverse=false;return tab==3?0:1;}
  if(action=="range"){range=arg;model=source=0;return 1;}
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
 public static void Sliders(Graphics g,float cx,float cy,float scale,Color color){
  var saved=g.Save();
  try{
   var bounds=new[]{new PointF(cx-7.5f*scale,cy),new PointF(cx+7.5f*scale,cy)};
   g.TransformPoints(CoordinateSpace.Device,CoordinateSpace.World,bounds);
   g.ResetTransform();g.PageUnit=GraphicsUnit.Pixel;
   float z=(bounds[1].X-bounds[0].X)/15;
   int left=(int)Math.Round(bounds[0].X),right=(int)Math.Round(bounds[1].X);
   int line=Math.Max(1,(int)Math.Round(1.35*z)),diameter=Math.Max(4,(int)Math.Round(4.15*z));
   int y0=(int)Math.Round(bounds[0].Y-line*.5),delta=(int)Math.Round(z*5.25);
   using(var fill=new SolidBrush(color)){
    for(int i=0;i<3;i++){
     int y=y0+(i-1)*delta;float x=(float)Math.Round((left+right)*.5+(i==1?3:-2.6)*z-diameter*.5);
     g.SmoothingMode=SmoothingMode.None;g.FillRectangle(fill,left,y,right-left,line);
     g.SmoothingMode=SmoothingMode.AntiAlias;
     g.FillEllipse(fill,x-.5f,y+(line-diameter)*.5f-.5f,diameter,diameter);
    }
   }
  }finally{g.Restore(saved);}
 }
 public static Bitmap Button(Spot s,bool active,bool hot){
  Bitmap b=new Bitmap(s.w,s.h,PixelFormat.Format32bppRgb);
  using(var g=Graphics.FromImage(b)){g.Clear(s.fill);g.SmoothingMode=SmoothingMode.AntiAlias;g.TextRenderingHint=TextRenderingHint.AntiAliasGridFit;
   float z=(float)s.scale,w=s.w/z,h=s.h/z;g.ScaleTransform(z,z);var c=new Ink(s.light);
   if(active||hot)Rich.Box(g,active?Color.FromArgb(41,c.blue):Color.FromArgb(24,c.main),0,0,w,h,7);
   bool tiny=w<86||!PanelPrefs.Live.sidebar;Sliders(g,tiny?w/2:13,h/2,1,active?c.blue:c.main);
   if(!tiny)Rich.Text(g,"Powertools",25,0,w-28,h,12.3f,active?c.blue:c.main,1,active,true);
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
  Rich.Box(g,Color.FromArgb(31,c.blue),X,13,33,33,9);Sliders(g,X+16.5f,29.5f,1.05f,c.blue);T("Powertools",X+43,10,127,39,18,c.main,0,true);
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
    string msg=v.busy?"正在读取本机用量":d!=null&&d.error=="NO_WEEK"?"尚无有效的本次周期记录":d!=null&&d.error=="NO_THREAD"?"当前页面无法唯一匹配对话":d!=null&&d.error=="MULTI_SCOPE"?"存在多个档案，已停止合并": "暂时无法读取用量记录";
    T(msg,X,H*.39f,B,40,17,c.main,1,true);
    if(v.busy){
     float xx=W/2-125;Rich.Box(g,c.line,xx,H*.39f+51,250,5,2.5f);
     Rich.Box(g,c.blue,xx,H*.39f+51,250f*v.progress/Math.Max(1,v.of),5,2.5f);
     T(v.of>0?v.progress+" / "+v.of+" 份记录":"首次汇总需要几秒",X,H*.39f+66,B,24,12,c.dim,1);
    }else Btn("range:1","查看今天",W*.5f-56,H*.39f+54,112,33,true);
   }else if(v.tab==0)Overview();else Events();
  }
  Rule(X,footer,B);
  string note=v.tab==3?(v.saveError?"设置未能保存":"设置保存在这台电脑上"):
   v.busy?(v.of>0?"正在更新  "+v.progress+" / "+v.of:"正在更新…"):d==null||!d.ok?"本地数据":
   d.missing+d.broken>0?"已统计可读记录  ·  缺少 "+d.missing+" 份，损坏 "+d.broken+" 行":
   "本机记录  ·  "+Rich.N(d.sessions)+" 个会话  ·  "+Rich.N(d.sum.n)+" 次请求";
  T(note,X,footer+1,B*.65f,32,11,c.dim);
  T(d!=null&&d.ok?(v.prefs.auto?"自动刷新  ·  ":"更新于  ")+d.asOf:"Powertools  ·  Codex",R-B*.33f,footer+1,B*.33f,32,11,c.dim,2);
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
  if(v.menu==1){values=BoardView.ranges;cmd="range";}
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
  string[] labels={"外观","默认统计范围","自动刷新","紧凑数字","计入估算速度"};
  string[] hints={"用量面板随 Codex 切换，或指定一种外观。","下次打开 Powertools 时使用。","仅在概览可见时，每 30 秒更新。","汇总数字使用 k、M 和 B 单位。","请求起点缺失时使用日志边界，标记为 ≈。"};
  for(int j=0;j<5;j++){
   float row=y+j*h;
   if(j>0)Rule(X+16,row,B-32);
   T(labels[j],X+18,row+h/2-22,193,22,13,c.main,0,true);
   T(hints[j],X+18,row+h/2+3,j==1?Math.Max(153,B-438):B-256,20,11.4f,c.dim,0,false,true);
   if(j<=1){
    var arr=j==0?BoardView.themes:BoardView.ranges;
    float cw=j==0?75:Math.Min(78,(B-196)/arr.Length);
    for(int i=0;i<arr.Length;i++)Btn((j==0?"theme:":"initial:")+i,arr[i],R-17-cw*(arr.Length-i),row+(h-27)/2,cw-3,27,(j==0?v.prefs.theme:v.prefs.start)==i,false,true);
   }else{
    bool active=j==2?v.prefs.auto:j==3?v.prefs.shortNum:v.prefs.estimate;
    float xx=R-63,yy=row+h/2-11;
    Rich.Box(g,active?c.blue:c.line,xx,yy,42,22,11);
    Rich.Box(g,Color.White,xx+(active?22:3),yy+3,16,16,8);
    Hit("cfg:"+(j-1),xx-7,yy-7,56,36);
   }
  }
  y+=5*h+22;
  if(y+78<footer){
   T("关于 Powertools",X,y,B,24,14,c.main,0,true);
   T("Codex 本地适配版    ·    基于 Agy Powertools 2.20.29 和 Codex Usage Monitor 3.7.2",X,y+29,B,22,11.8f,c.dim);
   T("仅查看当前档案本机记录。未配置账号同步、代理或联网查询。",X,y+54,B,22,11.8f,c.dim);
  }
 }
}
internal sealed class Sidebar:IDisposable {
 readonly IntPtr host;
 readonly object stateLock=new object();
 BoardPipe pipe;
 CommunityPage community;
 int preferencesVersion;
 Strip button,page;
 BoardView view;
 SideGeo layout;
 int generation;
 bool shown,hot,drawBtn,drawPage,waiting,again;
 string request="";
 string pendingKey;
 long refreshed;
 BoardData received;
 static long Millis{get{return DateTime.UtcNow.Ticks/10000;}}
 [DllImport("user32.dll")] static extern bool GetCursorPos(out Pt pt);
 public Sidebar(IntPtr hwnd){host=hwnd;}
 public bool IsOpen{get{return shown;}}
 public bool Reserved{get;private set;}
 public bool ProtectPopup{get;private set;}
 public void Close(){
  if(community!=null){var active=community;community=null;active.Dispose();}
  if(page!=null)page.Hide();
  shown=false;drawBtn=true;view=null;pendingKey=null;waiting=again=false;
  lock(stateLock){generation++;received=null;}
  if(pipe!=null){pipe.Dispose();pipe=null;}
 }
 public void Hide(){if(button!=null)button.Hide();if(shown)Close();layout=null;}
 void Toggle(int x,int y){
  if(shown){Close();return;}
  if(layout==null||!Sys.Visible(host))return;
  view=new BoardView(ConfigPT.Load());shown=true;drawBtn=drawPage=true;pendingKey=layout.button.titleKey;
  view.key=pendingKey;view.take=RowCount(layout.body);
  try{community=new CommunityPage(host,layout.body,pendingKey);}
  catch{community=null;Load(false);}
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
 public bool Tick(SideGeo current){
  Reserved=ProtectPopup=false;
  if(current==null||!Sys.Visible(host)){Hide();return false;}
  Sys.Box client;if(!Sys.GetClientRect(host,out client)||current.button.cw!=client.Width||current.button.ch!=client.Height){Hide();return false;}
  if(shown&&current.button.titleKey!=pendingKey)Close();
  bool resize=layout==null||!current.body.Same(layout.body);
  if(layout==null||!current.button.Same(layout.button))drawBtn=true;
  layout=current;
  if(button==null||!Sys.IsWindow(button.Handle)){
   if(button!=null)button.Dispose();button=new Strip(host,"Powertools");button.Tap=Toggle;drawBtn=true;
  }
  var b=layout.button;var body=layout.body;Pt pt=new Pt();
  bool focus=Sys.GetForegroundWindow()==host&&GetCursorPos(out pt);
  var org=Sys.Origin(host);int xx=pt.X-org.X,yy=pt.Y-org.Y;
  Reserved=current.composerCovered;
  ProtectPopup=SideGeo.ReserveForHost(current,xx,yy,focus);
  if(ProtectPopup){
   if(shown)Close();
   if(current.buttonCovered){button.Hide();drawBtn=true;return false;}
  }
  if(preferencesVersion!=PanelPrefs.Version){preferencesVersion=PanelPrefs.Version;drawBtn=true;}
  bool over=focus&&xx>=b.x&&xx<b.x+b.w&&yy>=b.y&&yy<b.y+b.h;
  if(over!=hot){hot=over;drawBtn=true;}
  if(drawBtn||!Sys.IsWindowVisible(button.Handle)){
   using(var bmp=Dash.Button(b,shown,hot))if(!button.Display(b,bmp)){button.Hide();return false;}
   drawBtn=false;
  }
  if(!shown)return false;
  if(community!=null){
   if(community.CloseRequested){Close();return false;}
   if(community.Layout(body))return true;
   community.Dispose();community=null;view.busy=false;Load(false);
  }
  if(resize){
   drawPage=true;int take=RowCount(body);if(take!=view.take){view.take=take;view.page=0;if(view.tab==1||view.tab==2)Load(false);}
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
  if(!waiting&&view.prefs.auto&&view.tab==0&&Millis-refreshed>30000&&focus)Load(true);
  if(page==null||!Sys.IsWindow(page.Handle)){
   if(page!=null)page.Dispose();page=new Strip(host,"Powertools · 用量概览");page.Tap=TapPage;drawPage=true;
  }
  string hover=focus?view.HitAt((float)((xx-body.x)/body.scale),(float)((yy-body.y)/body.scale)):"";
  if(hover!=view.hover){view.hover=hover;drawPage=true;}
  if(drawPage||!Sys.IsWindowVisible(page.Handle)){
   using(var bmp=Dash.Render(body,view))if(!page.Display(body,bmp)){Close();return false;}
   drawPage=false;
  }
  return true;
 }
 public void Dispose(){Close();if(button!=null)button.Dispose();if(page!=null)page.Dispose();}
}

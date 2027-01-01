// Ported from Agy Powertools 2.20.29 (MIT), native-ui.js and dashboard.mjs.
// Copyright (c) 2026 WhiteBr1ck and contributors. See LICENSE.powertools.txt.
using System;
using System.Linq;
using System.Globalization;
using System.Text;
using System.Drawing;
using System.Drawing.Drawing2D;
using System.Drawing.Imaging;
using System.Drawing.Text;
using System.Windows.Forms;
using System.Runtime.InteropServices;
using System.Collections.Generic;
using System.Diagnostics;

// The moving light is the only animated part of the toolbar. Slide an already
// rasterized strip under its clip, without touching the text or repositioning the HWND.
internal sealed class ActivityLine : IDisposable {
 readonly Timer tick=new Timer{Interval=15};
 readonly Action<Bitmap,int,int> draw;
 readonly Bitmap tile;
 readonly int span,y;
 readonly double scale;
 readonly int revision;
 readonly bool light;
 readonly Color background;
 readonly Color accent;
 int offset;
 public ActivityLine(Spot s,Action<Bitmap,int,int> paint){
  revision=PanelPrefs.Version;scale=s.scale;light=s.light;background=s.fill;accent=s.accent;
  var prefs=PanelPrefs.Live;
  var palette=new Rich.CardInk(light);string mode=prefs.activityColor;
  Color ink=mode=="chatgpt"||mode=="blue"?BeamPalette.Peak(s,prefs):mode=="purple"?palette.indigo:mode=="aurora"?palette.green:palette.blue;
  bool spectrum=mode=="rainbow"||mode=="gemini";
  int h=Math.Max(2,(int)Math.Ceiling(2*scale)),beam=(int)Math.Round(72*scale);
  draw=paint;span=s.w+beam;y=s.h-h;
  tile=new Bitmap(s.w+span,h,PixelFormat.Format32bppRgb);
  using(var g=Graphics.FromImage(tile)){
   g.Clear(background.IsEmpty?(light?Color.White:Color.FromArgb(54,54,54)):background);
   using(var pen=new Pen(Color.FromArgb(52,ink),Math.Max(1,(float)scale)))
    g.DrawLine(pen,0,h-(float)scale,tile.Width,h-(float)scale);
   using(var gradient=new LinearGradientBrush(new Point(s.w,0),new Point(s.w+beam,0),ink,ink)){
    gradient.InterpolationColors=new ColorBlend{Positions=new[]{0f,.33f,.67f,1f},Colors=new[]{Color.FromArgb(0,ink),spectrum?palette.indigo:ink,spectrum?palette.green:ink,Color.FromArgb(0,ink)}};
    g.FillRectangle(gradient,s.w,0,beam,h);
   }
  }
  tick.Tick+=Advance;
 }
 public bool Matches(Spot s){
  return s.w==tile.Width-span&&s.h==y+tile.Height&&s.light==light&&background==s.fill&&accent==s.accent&&Math.Abs(scale-s.scale)<.001&&revision==PanelPrefs.Version;
 }
 public void Paint(Graphics g){g.DrawImageUnscaled(tile,offset,y);}
 void Advance(object sender,EventArgs e){
  // Elapsed time is monotonic, so the animation never builds up a queue of late frames.
  var phase=(Stopwatch.GetTimestamp()/(double)Stopwatch.Frequency)%2.6/2.6;
  offset=(int)Math.Round(phase*span)-span;
  draw(tile,offset,y);
 }
 public void Start(){if(!tick.Enabled){tick.Start();Advance(null,EventArgs.Empty);}}
 public void Stop(){tick.Stop();}
 public void Dispose(){tick.Stop();tick.Dispose();tile.Dispose();}
}

internal static class Rich {
 static readonly CultureInfo ci=CultureInfo.InvariantCulture;
 public static string N(long? n){return n.HasValue?n.Value.ToString("N0",ci):"—";}
 public static string F(double? v,string unit=""){return v.HasValue?v.Value.ToString("0.0",ci)+unit:"—";}
 public static string P(double? v){return F(v,"%");}
 public static Color C(string c){return ColorTranslator.FromHtml(c);}
 public static void Text(Graphics g,string t,float x,float y,float w,float height,float size,Color ink,int align=0,bool bold=false,bool tight=false){
  if(String.IsNullOrEmpty(t))t="—";
  if(w<=0||height<=0)return;
  var corners=new[]{new PointF(x,y),new PointF(x+w,y+height)};
  g.TransformPoints(CoordinateSpace.Device,CoordinateSpace.World,corners);
  int left=(int)Math.Round(corners[0].X),top=(int)Math.Round(corners[0].Y);
  int right=(int)Math.Round(corners[1].X),bottom=(int)Math.Round(corners[1].Y);
  var box=Rectangle.FromLTRB(left,top,right,bottom);
  if(box.Width<=0||box.Height<=0)return;
  float sy=(corners[1].Y-corners[0].Y)/height;
  int pixels=Math.Max(9,(int)Math.Round(size*sy,MidpointRounding.AwayFromZero));
  var state=g.Save();
  try{
   g.ResetTransform();g.PageUnit=GraphicsUnit.Pixel;
   g.TextRenderingHint=TextRenderingHint.AntiAliasGridFit;
   g.TextContrast=3;
   bool cjk=t.Any(ch=>ch>0x2fff);
   string face=cjk?"Microsoft YaHei UI":size<=13&&!bold?"Segoe UI Semibold":"Segoe UI";
   int min=tight?Math.Max(8,(int)(pixels*.73f)):pixels;
   using(var brush=new SolidBrush(ink))using(var fmt=(StringFormat)StringFormat.GenericTypographic.Clone()){
    fmt.FormatFlags|=StringFormatFlags.NoWrap|StringFormatFlags.MeasureTrailingSpaces;
    fmt.Trimming=StringTrimming.None;
    for(int px=pixels;px>=min;px--){
     using(var f=new Font(face,px,bold?FontStyle.Bold:FontStyle.Regular,GraphicsUnit.Pixel)){
      var sz=g.MeasureString(t,f,PointF.Empty,fmt);
      if(px>min&&sz.Width>box.Width)continue;
      float dx=align==2?box.Right-sz.Width:align==1?left+(box.Width-sz.Width)*.5f:left;
      float dy=top+(box.Height-sz.Height)*.5f;
      g.SetClip(new Rectangle(left-1,top-1,box.Width+2,box.Height+2),CombineMode.Intersect);
      g.DrawString(t,f,brush,new PointF((float)Math.Round(dx),(float)Math.Round(dy)),fmt);
      break;
     }
    }
   }
  }finally{g.Restore(state);}
 }

 public static void Box(Graphics g,Color c,float x,float y,float w,float h,float r){
  if(w<.01||h<.01)return;r=Math.Min(r,Math.Min(w,h)*.5f);
  using(var b=new SolidBrush(c))using(var p=new GraphicsPath()){
   if(r<=0){g.FillRectangle(b,x,y,w,h);return;}
   float d=2*r;p.AddArc(x,y,d,d,180,90);p.AddArc(x+w-d,y,d,d,270,90);
   p.AddArc(x+w-d,y+h-d,d,d,0,90);p.AddArc(x,y+h-d,d,d,90,90);p.CloseFigure();g.FillPath(b,p);
  }
 }
 public static void Ring(Graphics g,float x,float y,float r,double? pct,Color c,float width=2){
  using(var p=new Pen(Color.FromArgb(48,c),width))g.DrawEllipse(p,x-r,y-r,2*r,2*r);
  if(!pct.HasValue||pct.Value<=0)return;
  using(var p=new Pen(c,width)){p.StartCap=p.EndCap=LineCap.Round;g.DrawArc(p,x-r,y-r,2*r,2*r,-90,(float)Math.Min(360,3.6*pct.Value));}
 }
 public static void Dial(Graphics g,float x,float y,Color c,double? tps){
  // PowerTools uses a log scale to preserve sensitivity around 47 tok/s.
  double deg=tps==null?-80:Math.Round(Math.Max(-105,Math.Min(105,-105+Math.Log(1+Math.Max(0,tps.Value)/15)/Math.Log(17)*210)));
  double theta=(deg-90)*Math.PI/180;
  using(var p=new Pen(c,2.15f*2/3)){
   g.DrawEllipse(p,x-6.06667f,y-6.06667f,12.13334f,12.13334f);p.StartCap=p.EndCap=LineCap.Round;p.Width=4f/3;
   g.DrawLine(p,x,y+.13333f,x+(float)Math.Cos(theta)*3.86667f,y+.13333f+(float)Math.Sin(theta)*3.86667f);
  }
  using(var b=new SolidBrush(c))g.FillEllipse(b,x-1,y-.86667f,2,2);
  using(var p=new Pen(Color.FromArgb(89,c),1.03333f)){p.StartCap=p.EndCap=LineCap.Round;g.DrawArc(p,x-4.06667f,y-4.06667f,8.13334f,8.13334f,135,270);}
 }
 public static int[] Tabs(Spot s){return new[]{0,1,2};}
 public static float[] Parts(Spot s){return new[]{0f,.35f,.68f,1f};}
 public static int TabAt(Spot s,float localX){
  var p=Parts(s);var tabs=Tabs(s);float rel=localX/s.w;
  for(int i=0;i<tabs.Length;i++)if(rel<p[i+1])return tabs[i];return tabs.Last();
 }
 static string Scaled(double n,bool compact){
  const string units="kMBTPE";
  double value=n/1000;
  int index=0;
  while(value>=(compact?999.5:999.95)&&index<units.Length-1){value/=1000;index++;}
  if(value>=999.95)return n.ToString(compact?"0e0":"0.#e0",ci);
  return value.ToString(compact&&value>=10?"0":"0.#",ci)+units[index];
 }
 static string TokenText(long n,bool compact){
  if(n<0)return "—";
  if(PanelPrefs.Live.tokenUnit=="zh"&&n>=10000&&n<1000000000000000L){
   double value=n/1e4;
   int unit=0;
   while(value>=(compact?9999.5:9999.95)&&unit<2){value/=1e4;unit++;}
   return value.ToString(compact&&value>=10?"0":"0.#",ci)+(unit==0?"万":unit==1?"亿":"万亿");
  }
  return n<1000?n.ToString(ci):Scaled(n,compact);
 }
 static string SpeedText(double? speed,bool compact){
  if(!speed.HasValue||Double.IsNaN(speed.Value)||Double.IsInfinity(speed.Value)||speed.Value<0)return "—";
  double value=speed.Value;
  if(value>0&&value<.1)return "<0.1";
  if(value>=(compact?999.5:999.95))return Scaled(value,compact);
  return value.ToString(compact&&value>=10?"0":"0.0",ci);
 }
 static string HitText(double? hit,bool compact){
  if(!hit.HasValue||!(hit.Value>=0&&hit.Value<=100))return "—";
  if(hit.Value>0&&hit.Value<.1)return compact?"<1%":"<0.1%";
  if(hit.Value>99.9&&hit.Value<100)return compact?">99%":">99.9%";
  return hit.Value.ToString(compact?"0.#":"0.0",ci)+"%";
 }
 static bool Fits(Graphics g,string text,int pixels,int width){
  bool cjk=text.Any(ch=>ch>0x2fff);
  using(var font=new Font(cjk?"Microsoft YaHei UI":"Segoe UI Semibold",pixels,FontStyle.Regular,GraphicsUnit.Pixel))
  using(var fmt=(StringFormat)StringFormat.GenericTypographic.Clone()){
   fmt.FormatFlags|=StringFormatFlags.NoWrap|StringFormatFlags.MeasureTrailingSpaces;
   var st=g.Save();
   try{
    g.ResetTransform();g.PageUnit=GraphicsUnit.Pixel;
    return g.MeasureString(text,font,PointF.Empty,fmt).Width<=width;
   }finally{g.Restore(st);}
  }
 }
 // Match Text's physical-pixel font limits. Keep the three hit areas fixed,
 // even when a value needs a shorter representation at the current DPI.
 static string FitValue(Graphics g,Values v,int column,float room,float scale){
  int width=(int)Math.Floor(room*scale);
  int normal=Math.Max(9,(int)Math.Round(11*scale,MidpointRounding.AwayFromZero));
  int minimum=Math.Max(8,(int)(normal*.73f));
  string full=column==0?TokenText(v.total,false):column==1?HitText(v.hit,false):SpeedText(v.speed,false);
  if(Fits(g,full,normal,width))return full;
  string brief=column==0?TokenText(v.total,true):column==1?HitText(v.hit,true):SpeedText(v.speed,true);
  if(brief!=full&&Fits(g,brief,normal,width))return brief;
  if(Fits(g,full,minimum,width))return full;
  if(brief!=full&&Fits(g,brief,minimum,width))return brief;
  if(column==0&&v.total>=1000){
   string shortUnit=Scaled(v.total,true);
   if(Fits(g,shortUnit,minimum,width))return shortUnit;
  }
  return "—";
 }
 public static Bitmap Toolbar(Spot s,Values v){
  var b=new Bitmap(s.w,s.h,PixelFormat.Format32bppRgb);
  using(var g=Graphics.FromImage(b)){
   g.Clear(s.fill.IsEmpty?(s.light?Color.White:Color.FromArgb(54,54,54)):s.fill);
   g.TextRenderingHint=TextRenderingHint.AntiAliasGridFit;
   float sc=(float)s.scale,w=s.w/sc;
   g.ScaleTransform(sc,sc);
   var a=new CardInk(s.light);
   var marks=Parts(s);
   string[] labels={"Token","缓存","tok/s"};
   Color[] colors={a.main,a.green,a.blue};
   // Lay out each column once, keeping the label and value on the same
   // centerline. Shorten a long value before fitting the font; never stretch it.
   for(int k=0;k<3;k++){
    float left=marks[k]*w,room=(marks[k+1]-marks[k])*w-1;
    string value=FitValue(g,v,k,room,sc);
    Text(g,labels[k],left,-1.5f,room,14,9.5f,a.dim,1,false,true);
    Text(g,value,left,10,room,14,11,colors[k],1,false,true);
   }
  }
  return b;
 }
 internal sealed class CardInk {
  public Color bg,muted,line,main,dim,blue,green,indigo,amber,red;
  public CardInk(bool light){
   bg=C(light?"#FDFDFD":"#222326");muted=C(light?"#F0F2F6":"#2D3035");line=C(light?"#D9DFE7":"#41464D");
   main=C(light?"#20252C":"#EDEEF2");dim=C(light?"#606A76":"#ABB2BC");blue=C(light?"#1863AF":"#80B7FF");green=C(light?"#08785C":"#49D8A7");
   indigo=C(light?"#6552C0":"#B7A4FA");amber=C(light?"#AA6407":"#F2BC68");red=C(light?"#B53E3E":"#FC837F");
  }
 }
}

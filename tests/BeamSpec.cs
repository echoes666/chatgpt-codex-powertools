using System;
using System.Drawing;
using System.IO;
using System.Reflection;
using System.Runtime.InteropServices;
using System.Diagnostics;
using System.Threading.Tasks;
using System.Windows.Forms;
using Microsoft.Web.WebView2.Core;

internal static class BeamSpec {
 static readonly BindingFlags all=BindingFlags.Public|BindingFlags.NonPublic|BindingFlags.Instance|BindingFlags.Static;
 static Assembly code;
 static Type TypeOf(string name){return code.GetType(name,true);}
 static object New(string name,params object[] args){return Activator.CreateInstance(TypeOf(name),all&~BindingFlags.Static,null,args,null);}
 static object Get(object o,string n){
  var f=o.GetType().GetField(n,all);
  return f==null?o.GetType().GetProperty(n,all).GetValue(o,null):f.GetValue(o);
 }
 static void Set(object o,string n,object v){
  var f=o.GetType().GetField(n,all);
  if(f!=null)f.SetValue(o,v);else o.GetType().GetProperty(n,all).SetValue(o,v,null);
 }
 static object Call(object o,string n,params object[] args){return o.GetType().GetMethod(n,all).Invoke(o,args);}
 [DllImport("user32.dll")]static extern IntPtr GetParent(IntPtr hwnd);
 [DllImport("user32.dll")]static extern int GetWindowLong(IntPtr hwnd,int index);
 [DllImport("user32.dll")]static extern int GetWindowRgn(IntPtr hwnd,IntPtr rgn);
 [DllImport("gdi32.dll")]static extern bool PtInRegion(IntPtr rgn,int x,int y);
 [DllImport("gdi32.dll")]static extern IntPtr CreateRectRgn(int l,int t,int r,int b);
 [DllImport("gdi32.dll")]static extern bool DeleteObject(IntPtr rgn);
 [DllImport("user32.dll")]static extern IntPtr GetForegroundWindow();
 static void Log(string s){File.AppendAllText("beam-test.txt",s+Environment.NewLine);}
 static void Require(bool ok,string message){if(!ok)throw new Exception(message);}
 static void SampleChecks(){
  var palette=TypeOf("BeamPalette");
  var inside=palette.GetMethod("Inside",all);
  foreach(double scale in new[]{1d,1.25,1.5,1.75,2d,2.5,3d,4d}){
   var s=Box(scale);
   int right=(int)Get(s,"frameX")+(int)Get(s,"frameW"),bottom=(int)Get(s,"frameY")+(int)Get(s,"frameH");
   Set(s,"swatchX",right-(int)Math.Round(30.4*scale));Set(s,"swatchY",bottom-(int)Math.Round(27*scale));
   Require((bool)inside.Invoke(null,new[]{s}),"missed native action button");
   Set(s,"swatchX",right-(int)Math.Round(10*scale));
   Require(!(bool)inside.Invoke(null,new[]{s}),"recursive glow sampling");
  }
  var swatch=palette.GetMethod("Swatch",all);
  Color c=Color.FromArgb(30,160,121),bg=Color.FromArgb(54,54,54);
  Require(((Color)swatch.Invoke(null,new object[]{c,c,c,bg})).ToArgb()==c.ToArgb(),"flat accent");
  foreach(var invalid in new[]{Color.Empty,bg,Color.White})
   Require(((Color)swatch.Invoke(null,new object[]{c,invalid,c,bg})).IsEmpty,"rejected mixed pixels");
  Require(((Color)swatch.Invoke(null,new object[]{bg,bg,bg,bg})).IsEmpty,"empty button area");
  Log("Native accent, occlusion, icon edges and eight sampling scales passed.");
 }
 static IDisposable owner;
 static object page;
 static int rc=11;
 static CoreWebView2 web{get{return (CoreWebView2)Get(page,"View");}}
 static CoreWebView2Controller ctrl{get{return (CoreWebView2Controller)Get(page,"controller");}}
 static async Task<string> Js(string expr){
  return await web.ExecuteScriptAsync("(()=>{const c=document.querySelector('canvas,svg');return ("+expr+");})()");
 }
 static object Box(double scale,int width=730,int height=100){
  var s=New("Spot");
  Set(s,"frameX",(int)(40*scale));Set(s,"frameY",(int)(55*scale));
  Set(s,"frameW",(int)Math.Round(width*scale));Set(s,"frameH",(int)Math.Round(height*scale));
  Set(s,"cw",(int)(900*scale));Set(s,"ch",(int)(500*scale));Set(s,"scale",scale);Set(s,"light",false);Set(s,"corner",21.5d);
  Set(s,"x",(int)(240*scale));Set(s,"y",(int)((55+height-34)*scale));
  Set(s,"w",(int)(205*scale));Set(s,"h",(int)(24*scale));Set(s,"titleKey","synthetic");
  return s;
 }
 static bool Tick(object s,bool running=true,bool allowed=true){
  return (bool)Call(owner,"Tick",s,running,allowed,IntPtr.Zero);
 }
 static async Task Capture(string name){
  using(var f=File.Create(name+".png"))await web.CapturePreviewAsync(CoreWebView2CapturePreviewImageFormat.Png,f);
 }
 static async Task WaitForFade(){
  // Shader compilation can finish after the controller is ready. Check the
  // actual fade uniform instead of treating a partly faded frame as empty.
  for(int i=0;i<160;i++){
   if(await Js("(()=>{if(c?.localName==='svg')return true;const g=c?.getContext('webgl'),p=g?.getParameter(g.CURRENT_PROGRAM);return !!p&&g.getUniform(p,g.getUniformLocation(p,'u_fade'))>=.999})()")=="true"){
    await Task.Delay(65);return;
   }
   await Task.Delay(25);
  }
  throw new Exception("the beam never reached full visibility");
 }
 static async Task ThemeChecks(object prefs,object box){
  bool gpu=await Js("c.localName==='canvas'")=="true";
  await Js("(()=>{window.originalBeam=c;window.sampleColor=()=>{if(c.localName==='svg')return c.querySelectorAll('stop')[1].getAttribute('stop-color').match(/[0-9]+/g).map(Number);const gl=c.getContext('webgl'),p=gl.getParameter(gl.CURRENT_PROGRAM);return Array.from(gl.getUniform(p,gl.getUniformLocation(p,'u_colors[2]'))).slice(0,3).map(x=>Math.round(255*x))};return true})()");
  Require(await Js("c.dataset.palette==='chatgpt'&&Math.min(...sampleColor())>=185&&Math.max(...sampleColor())-Math.min(...sampleColor())<12")=="true","dark silver");
  Set(box,"light",true);Set(box,"fill",Color.White);Set(box,"accent",Color.FromArgb(13,13,13));
  Require(!Tick(box),"light theme");await Task.Delay(210);
  Require(await Js("c===originalBeam&&Math.max(...sampleColor())<106")=="true","light graphite without rebuilding");
  await Capture("beam-paper");
  Set(box,"light",false);Set(box,"fill",Color.FromArgb(54,54,54));Set(box,"accent",Color.FromArgb(16,163,127));
  Tick(box);await Task.Delay(220);
  Require(await Js("c===originalBeam&&sampleColor()[1]>sampleColor()[0]+35&&sampleColor()[1]>sampleColor()[2]")=="true","custom green");
  await Capture("beam-green");
  Set(box,"accent",Color.FromArgb(103,76,207));Tick(box);await Task.Delay(180);
  Require(await Js("c===originalBeam&&sampleColor()[2]>sampleColor()[1]+30")=="true","accent-only change");
  Set(prefs,"mono",true);TypeOf("PanelPrefs").GetField("Version",all).SetValue(null,12);
  Tick(box);await Task.Delay(180);
  Require(await Js("c===originalBeam&&Math.max(...sampleColor())-Math.min(...sampleColor())<2")=="true","monochrome");
  Set(prefs,"mono",false);Set(prefs,"activityColor","chatgpt");TypeOf("PanelPrefs").GetField("Version",all).SetValue(null,13);
  Set(box,"accent",Color.White);Tick(box);await Task.Delay(150);
  Log("Automatic silver, graphite, color-only update and monochrome passed on "+(gpu?"WebGL":"SVG")+".");
 }
 static async Task WorkingColor(object box,string palette,string expected,string label){
  // Require the requested color on two distinct draws after the host update.
  // Never accept a stale frame, a replacement canvas or an unrelated quota label.
  int last;
  Require(int.TryParse(await Js("window.qFrame"),out last),"missing frame marker");
  Require(!Tick(box),"quota gradient fallback");
  string rgb=expected==null?"Math.min(...peak)>185":"peak.every((x,i)=>Math.abs(x-["+expected+"][i])<=1)";
  string probe="(()=>{if(c!==qCanvas)return -1;const peak=qPeak();return c.dataset.palette==='"+palette+"'&&c.dataset.active==='true'&&!document.querySelector('.pt-quota-label,.agy-quota-halo-svg')&&peak?.length===3&&"+rgb+"?window.qFrame:0})()";
  int matched=0;
  var wait=Stopwatch.StartNew();
  while(wait.ElapsedMilliseconds<3500){
   int frame;
   Require(int.TryParse(await Js(probe),out frame)&&frame>=0,label+" canvas or program lost");
   if(frame==0)matched=0;
   else if(frame>last){last=frame;if(++matched==2)return;}
   await Task.Delay(16);
  }
  throw new Exception(label+" timed out "+await Js("({palette:c?.dataset.palette,peak:qPeak(),draws:window.qFrame,same:c===qCanvas})"));
 }
 static async Task WorkingQuota(object prefs,object box){
  bool gpu=await Js("c.localName==='canvas'")=="true";
  Require(await Js(@"(()=>{
   window.qCanvas=c;window.qFrame=0;
   if(c.localName==='svg'){
    let pending;
    const observe=()=>{window.qFrame++;pending=requestAnimationFrame(observe)};
    pending=requestAnimationFrame(observe);
    window.qRelease=()=>cancelAnimationFrame(pending);
    window.qPeak=()=>c.querySelectorAll('stop')[1]?.getAttribute('stop-color')?.match(/[0-9]+/g)?.map(Number);
   }else{
    const gl=c.getContext('webgl'),draw=gl.drawArrays;
    gl.drawArrays=function(...args){draw.apply(gl,args);window.qFrame++};
    window.qRelease=()=>{gl.drawArrays=draw};
    window.qPeak=()=>{
     const program=gl.getParameter(gl.CURRENT_PROGRAM);
     if(!program)return null;
     const value=gl.getUniform(program,gl.getUniformLocation(program,'u_colors[2]'));
     return value&&Array.from(value).slice(0,3).map(x=>Math.round(x*255));
    };
   }
   return true;
  })()")=="true","failed to install frame probe");
  Set(prefs,"composerQuotaHalo",false);Set(prefs,"haloTone","monochrome");
  Set(prefs,"activityColor","quota");
  Set(box,"accent",Color.FromArgb(32,96,160));
  TypeOf("PanelPrefs").GetField("Version",all).SetValue(null,32);
  var tones=new[]{"critical","warning","ok","","invalid"};
  var peaks=new[]{"247,112,112","250,191,36","51,212,153","68,144,219","68,144,219"};
  for(int i=0;i<tones.Length;i++){
   Set(box,"beamQuotaTone",tones[i]);
   await WorkingColor(box,"quota",peaks[i],"working quota "+i);
  }
  Set(box,"beamQuotaTone","");Set(box,"accent",Color.Empty);
  await WorkingColor(box,"quota","109,187,255","no-swatch recovery");
  Set(prefs,"composerQuotaHalo",true);Set(prefs,"haloTone","semantic");
  Set(prefs,"activityColor","chatgpt");Set(box,"accent",Color.White);
  TypeOf("PanelPrefs").GetField("Version",all).SetValue(null,33);
  await WorkingColor(box,"chatgpt",null,"return to automatic palette");
  await Js("window.qRelease()");
  Log("PASS "+(gpu?"WebGL":"SVG")+" quota colors, invalid and expired fallback, no canvas replacement.");
 }
 static void CheckFrames(){
  var visible=new bool[4];double first=-1;bool moved=false;
  foreach(string id in new[]{"a","b","c","d"}){
   using(var frame=new Bitmap("beam-"+id+".png")){
    Require(frame.GetPixel(frame.Width/2,frame.Height/2).A<4,"opaque composer");
    int count=0;double center=0;
    for(int x=42;x<frame.Width-42;x+=4){
     if(frame.GetPixel(x,9).A>45){visible[0]=true;center+=x;count++;}
     if(frame.GetPixel(x,frame.Height-10).A>45){visible[1]=true;center+=frame.Width+x;count++;}
    }
    for(int y=42;y<frame.Height-42;y+=4){
     visible[2]|=frame.GetPixel(9,y).A>45;
     visible[3]|=frame.GetPixel(frame.Width-10,y).A>45;
    }
    Require(count>0,"empty perimeter");
    if(first<0)first=center/count;
    moved|=Math.Abs(first-center/count)>25;
   }
  }
  Require(moved,"no motion");
  Log("Transparent center, moving pixels, illuminated edges="+Array.FindAll(visible,x=>x).Length);
 }
 static void CheckRegion(IntPtr h,int w,int height,double scale){
  var r=CreateRectRgn(0,0,0,0);
  try{
   Require(GetWindowRgn(h,r)>1,"missing edge region");
   Require(!PtInRegion(r,w/2,height/2),"input covered");
   Require(PtInRegion(r,w/2,(int)(6*scale))&&PtInRegion(r,w-(int)(6*scale),height/2),"missing top or side edge");
  }finally{DeleteObject(r);}
 }
 static void CheckLabelClip(IntPtr handle,bool shouldInclude){
  var r=CreateRectRgn(0,0,0,0);
  try{
   var area=Get(owner,"area");var bounds=ctrl.Bounds;
   double z=(double)Get(area,"scale");
   int right=(int)Get(area,"frameX")+(int)Get(area,"frameW");
   int top=(int)Get(area,"frameY"),fh=(int)Get(area,"frameH");
   int testY=top-(int)Math.Round((fh/z<60?13:7)*z);
   Require(GetWindowRgn(handle,r)>1,"quota window shape missing");
   Require(PtInRegion(r,right-(int)Math.Round(62*z),testY)==shouldInclude,"quota label cutout");
   if(shouldInclude){
    Require(testY>=0&&PtInRegion(r,right-(int)Math.Round(98*z),testY)&&PtInRegion(r,right-(int)Math.Round(26*z),testY),"quota label clipped at its upper edge");
   }
   Require(!PtInRegion(r,bounds.Width/2,top+fh/2),"quota shape over editor");
   Require((GetWindowLong(handle,-16)&0x48000000)==0x48000000&&(GetWindowLong(handle,-20)&0x08000020)==0x08000020,"quota takes input");
   object[] query={Message.Create(handle,0x84,IntPtr.Zero,IntPtr.Zero)};
   var surface=Get(page,"surface");
   surface.GetType().GetMethod("WndProc",all|BindingFlags.DeclaredOnly).Invoke(surface,query);
   Require(((Message)query[0]).Result==new IntPtr(-1),"quota hit test must pass through");
  }finally{DeleteObject(r);}
 }
 static async Task WaitBeam(string condition,string description){
  var timer=Stopwatch.StartNew();
  while(timer.ElapsedMilliseconds<1800){
   if((bool)Get(page,"Failed"))throw new Exception("quota renderer failed "+description);
   if(await Js(condition)=="true")return;
   await Task.Delay(18);
  }
  Log("quota state "+await Js("({label:document.querySelector('.pt-quota-label')?.textContent,frame:document.querySelector('#frame')?.getBoundingClientRect(),bounds:document.querySelector('.pt-quota-label')?.getBoundingClientRect(),dpi:devicePixelRatio})"));
  throw new Exception("quota timeout "+description);
 }
 static string Number(double n){return n.ToString(System.Globalization.CultureInfo.InvariantCulture);}
 static async Task LabelBounds(IntPtr handle,string text,bool working){
  var area=Get(owner,"area");double z=(double)Get(area,"scale");
  int x=(int)Get(area,"frameX"),y=(int)Get(area,"frameY"),w=(int)Get(area,"frameW"),h=(int)Get(area,"frameH");
  string check=@"(()=>{
   const tag=document.querySelector('[data-testid=pt-quota-label]'),frame=document.getElementById('frame');
   if(!tag||!frame||tag.textContent.trim()!=='EXPECTED'||document.querySelectorAll('.pt-quota-label').length!==1)return false;
   const busy=BUSY,ring=document.querySelector('.agy-quota-halo-svg'),beam=document.querySelector('[data-testid=agy-composer-working-beam]');
   if(busy?!!ring||!beam||beam.dataset.active!=='true':!ring||!!beam)return false;
   const f=frame.getBoundingClientRect(),b=tag.getBoundingClientRect(),d=devicePixelRatio,z=SCALE;
   const near=(a,c)=>Math.abs(a-c)<=1.5;
   if(!near(f.left*d,FX)||!near(f.top*d,FY)||!near(f.width*d,FW)||!near(f.height*d,FH))return false;
   const compact=FH/z<60,off=compact?14:8,baseline=(compact?4:12)*z;
   const range=document.createRange();range.selectNodeContents(tag);
   const text=range.getBoundingClientRect(),css=getComputedStyle(tag);
   return css.pointerEvents==='none'&&Number(css.opacity)===1&&css.visibility!=='hidden'&&
    near(b.width*d,80*z)&&near(b.height*d,16*z)&&near((f.right-b.right)*d,22*z)&&near((f.top-b.top)*d,off*z)&&
    b.top*d>=-1&&b.right<=innerWidth+1&&(b.bottom-f.top)*d<=baseline+1&&
    text.width*d>24*z&&text.height>0&&text.left>=b.left-1&&text.right<=b.right+1&&
    text.top>=b.top-1.5&&text.bottom<=b.bottom+1.5&&Array.from(range.getClientRects()).every(r=>r.top>=b.top-1.5&&r.bottom<=b.bottom+1.5)&&
    tag.scrollWidth<=tag.clientWidth+1&&tag.scrollHeight<=tag.clientHeight+1;
  })()";
  await WaitBeam(check.Replace("EXPECTED",text).Replace("BUSY",working?"true":"false").Replace("SCALE",Number(z))
   .Replace("FX",Number(x)).Replace("FY",Number(y)).Replace("FW",Number(w)).Replace("FH",Number(h)),text+" "+Number(z)+"x "+(working?"working":"idle"));
  CheckLabelClip(handle,true);
 }
 static async Task LabelContrast(bool dark){
  // The real chip is rendered on a transparent surface. Read its computed CSS
  // and check it against the compositor backgrounds, not transparent black.
  string check=@"(()=>{
   const tag=document.querySelector('.pt-quota-label');
   if(!tag||document.documentElement.classList.contains('dark')!==DARK)return false;
   const sample=tag.cloneNode(false);
   sample.removeAttribute('data-testid');
   tag.parentNode.appendChild(sample);
   const linear=x=>{x/=255;return x<=.04045?x/12.92:((x+.055)/1.055)**2.4};
   const luminance=([r,g,b])=>.2126*linear(r)+.7152*linear(g)+.0722*linear(b);
   const backgrounds=DARK?[[21,21,25],[28,28,28],[54,54,54],[64,64,64]]:[[244,244,244],[247,247,247],[255,255,255]];
   try{
    for(const mode of ['semantic','monochrome'])for(const tone of ['critical','warning','ok']){
     sample.dataset.haloTone=mode;sample.dataset.tone=tone;
     const style=getComputedStyle(sample);
     const rgb=style.color.match(/[\d.]+/g)?.map(Number);
     if(!rgb||rgb.length!==3||Number(style.opacity)!==1)return false;
     if(tone==='critical'&&mode==='semantic'&&rgb.join(',')!==(DARK?'252,140,140':'185,28,28'))return false;
     const chip=style.backgroundColor.match(/[\d.]+/g)?.map(Number);
     if(!chip||chip.length!==3||(Math.max(luminance(rgb),luminance(chip))+.05)/(Math.min(luminance(rgb),luminance(chip))+.05)<4.5)return false;
     for(const background of backgrounds){
      const a=luminance(rgb),b=luminance(background);
      if((Math.max(a,b)+.05)/(Math.min(a,b)+.05)<4.5)return false;
     }
    }
    return true;
   }finally{sample.remove()}
  })()";
  Require(await Js(check.Replace("DARK",dark?"true":"false"))=="true","quota label contrast "+(dark?"dark":"light"));
 }
 static object FocusFixture(double z,int w,int h,bool compact){
  var spot=Box(z,565,98);
  int x=(int)Get(spot,"frameX"),y=(int)Get(spot,"frameY");
  Set(spot,"frameW",w);Set(spot,"frameH",h);
  Set(spot,"emptyComposer",true);Set(spot,"composerFocused",true);
  Set(spot,"frameOnly",compact);Set(spot,"corner",compact?22d:20d);
  Set(spot,"x",x+(int)Math.Round(144*z));Set(spot,"w",(int)Math.Round(165*z));
  Set(spot,"y",y+h-(int)Math.Round((compact?32:36)*z));Set(spot,"h",(int)Math.Round(24*z));
  var fits=TypeOf("Locate").GetMethod("FocusFits",all);
  var rect=fits.GetParameters()[0].ParameterType;
  Func<double,double,double,double,object> box=(l,t,width,height)=>Activator.CreateInstance(rect,new object[]{l,t,width,height});
  var frame=box(x,y,w,h);var client=box(0,0,(int)Get(spot,"cw"),(int)Get(spot,"ch"));
  var occupied=Array.CreateInstance(rect,3);
  // A 706 x 123 px frame at 125% has a 540.8 x 40 DIP editor starting
  // at (12,14.4) and controls from 62.4 DIP down. All text is synthetic.
  occupied.SetValue(box(x+12*z,y+(compact?4:14.4)*z,w-(compact?90:24)*z,(compact?36:40)*z),0);
  occupied.SetValue(box(x+w-39*z,y+h-(compact?36:34)*z,28*z,28*z),1);
  occupied.SetValue(box(x+6*z,y+h-36*z,w-12*z,30*z),2);
  Func<bool> safe=()=>(bool)fits.Invoke(null,new object[]{frame,z,client,occupied});
  Require(safe(),"legitimate empty composer rejected "+Number(z));Set(spot,"quotaRoom",safe());
  occupied.SetValue(box(x+w-70*z,y-z,5*z,3*z),2);
  Require(!safe(),"obstructing control or placeholder was ignored");
  Require(!(bool)fits.Invoke(null,new object[]{frame,z,client,null}),"missing occupied geometry accepted");
  return spot;
 }
 static void ProofChecks(object packet,object s,long now,long tick){
  // The expensive layout packet remains unchanged throughout this sequence.
  // Only successful checks of that same editor may renew its focus signal.
  var read=TypeOf("BarApp").GetMethod("CurrentLabel",all);
  Func<long,long,long,long,bool> label=(text,focus,utc,stamp)=>(bool)read.Invoke(null,new object[]{packet,text,focus,utc,stamp});
  long hz=Stopwatch.Frequency,limit=hz*850/1000;
  var proof=New("FocusProof",s);Set(s,"focusProof",proof);
  int reads=0;
  for(int ms=0;ms<=4090;ms+=10){
   long current=tick+ms*hz/1000;
   if(ms>0&&ms%110==0){
    Require((bool)Call(proof,"Confirm",5L,6L,current),"valid passive focus observation rejected");
    reads++;
   }
   Require(label(5,6,now+ms,current),"focused label went dark in a slow layout read at "+ms+"ms");
  }
  long last=(long)Call(proof,"Latest",s);
  Require(reads==37&&last==tick+4070*hz/1000&&(long)Get(s,"focusSampled")==tick,"focus checks changed the layout packet");
  Require(!(bool)Call(proof,"Confirm",5L,6L,last-1)&&(long)Call(proof,"Latest",s)==last,"late callback rolled back proof time");
  Require(label(5,6,now+4070,last+limit)&&!label(5,6,now+4070,last+limit+1)&&
   !label(5,7,now+4070,last)&&!label(6,6,now+4070,last)&&!label(5,6,now+240000,last),"stale proof kept a changed or expired quota");
  foreach(string key in new[]{"textRevision","focusRevision","frameX","frameY","frameW","frameH","cw","ch","scale","frameOnly","titleKey"}){
   var changed=Call(s,"Copy");
   if(key=="titleKey")Set(changed,key,"other-synthetic-editor");
   else if(key=="scale")Set(changed,key,1.5d);
   else if(key=="frameOnly")Set(changed,key,!(bool)Get(s,key));
   else if(key.EndsWith("Revision"))Set(changed,key,(long)Get(s,key)+1);
   else Set(changed,key,(int)Get(s,key)+2);
   Require((long)Call(proof,"Latest",changed)==0,"focus carried across "+key);
  }
  Call(proof,"Revoke");
  Require((long)Call(proof,"Latest",s)==0&&!label(5,6,now+4070,last)&&
   !(bool)Call(proof,"Confirm",5L,6L,last+1),"revoked editor was resurrected");
  foreach(bool edit in new[]{false,true}){
   var wrong=New("FocusProof",s);
   Require(!(bool)Call(wrong,"Confirm",edit?7L:5L,edit?6L:8L,last+1),"stale version renewed a different editor");
  }
  Set(s,"focusProof",null);
  Log("PASS focus proof renewal: 410 logical frames, 37 passive confirmations, 850ms cutoff, version/geometry changes, revocation and expiry.");
 }
 static void FocusPacketChecks(){
  var s=FocusFixture(1.25,706,123,false);var p=New("Packet");var v=New("Values");
  const long now=1800000000000L;long tick=Stopwatch.GetTimestamp();
  Set(p,"spot",s);Set(p,"data",v);Set(p,"status","ready");
  Set(v,"ok",true);Set(v,"weekRemaining",62.3d);Set(v,"shortRemaining",89d);
  Set(v,"weekResetMs",now+240000L);Set(v,"shortResetMs",now+120000L);
  Set(s,"focusRevision",6L);Set(s,"textRevision",5L);Set(s,"focusSampled",tick);
  var app=TypeOf("BarApp");
  Func<long,long,long,long,bool> label=(text,focus,utc,stamp)=>(bool)app.GetMethod("CurrentLabel",all).Invoke(null,new object[]{p,text,focus,utc,stamp});
  Func<bool> arc=()=>(bool)app.GetMethod("CurrentHalo",all).Invoke(null,new object[]{p,5L,now});
  Require((bool)Call(v,"BindQuota",s,"auto",now)&&(bool)Get(s,"weekly")&&arc()&&label(5,6,now,tick),"automatic focused window");
  Require(!label(6,6,now,tick)&&!label(5,7,now,tick)&&!label(5,6,now+240000,tick)&&
   !label(5,6,now,tick-1)&&!label(5,6,now,tick+Stopwatch.Frequency),"stale focus, edit or expired window retained percentage");
  ProofChecks(p,s,now,tick);
  var blurred=app.GetMethod("BeamVisual",all).Invoke(null,new object[]{s,true,false,""});
  Require(!(bool)Get(blurred,"composerFocused")&&!(bool)Get(blurred,"quotaRoom")&&(double)Get(blurred,"halo")==62.3&&
   (bool)Get(s,"composerFocused"),"lost focus must preserve original sample and idle arc only");
  Set(v,"busy",true);Set(s,"composerWorking",true);
  Require((bool)Call(v,"BindQuota",s,"short",now)&&!(bool)Get(s,"weekly")&&!arc()&&label(5,6,now,tick),"working 5h label with no idle arc");
  Set(s,"composerFocused",false);Require(!(bool)Call(v,"BindQuota",s,"short",now)&&Get(s,"halo")==null,"working blur kept quota");
  Set(v,"busy",false);Set(s,"composerWorking",false);
  Require((bool)Call(v,"BindQuota",s,"week",now)&&arc()&&!label(5,6,now,tick),"idle blur must keep the arc only");
  Set(s,"composerFocused",true);Set(s,"emptyComposer",false);
  Require(!label(5,6,now,tick)&&!arc()&&!(bool)Call(v,"BindQuota",s,"week",now),"nonempty composer exposed quota");
  Set(s,"emptyComposer",true);Set(s,"frameCovered",true);
  Require(!(bool)Call(v,"BindQuota",s,"week",now),"covered composer exposed quota");
  Set(s,"frameCovered",false);
  Require(!(bool)Call(v,"BindQuota",s,"auto",now+240000),"expired readings revived");
 }
 static async Task CaptureFocus(string name,bool number=true){
  await Js("(()=>{window.__labelPainted=false;requestAnimationFrame(()=>requestAnimationFrame(()=>window.__labelPainted=true));return true})()");
  await WaitBeam("window.__labelPainted===true","quota frame submitted");
  await Capture(name);
  if(!number)return;
  var area=Get(owner,"area");double z=(double)Get(area,"scale");
  int right=(int)Get(area,"frameX")+(int)Get(area,"frameW"),top=(int)Get(area,"frameY");
  int centerY=top-((int)Get(area,"frameH")<60*z?(int)Math.Round(6*z):0);
  bool light=(bool)Get(area,"light");
  // Inspect the actual opaque capsule interior, avoiding its rounded corners
  // and border. Requiring both paper and contrasting ink catches invisible
  // glyphs even when the DOM and the host clipping rectangle look correct.
  using(var bmp=new Bitmap(name+".png")){
   int paper=0,ink=0;
   for(int y=centerY-(int)(6*z);y<centerY+(int)(6*z);y++)
    for(int x=right-(int)(95*z);x<right-(int)(29*z);x++){
     Color px=bmp.GetPixel(x,y);
     if(px.A<220)continue;
     int l=(px.R*3+px.G*6+px.B)/10;
     if(light?l>230:l<60)paper++;
     if(light?l<135:l>150)ink++;
    }
   Require(paper>60&&ink>12,"painted quota label missing "+name+" "+paper+"/"+ink);
  }
 }
 static void StableInk(string reference,string next){
  var area=Get(owner,"area");double z=(double)Get(area,"scale");
  int right=(int)Get(area,"frameX")+(int)Get(area,"frameW"),cy=(int)Get(area,"frameY");
  using(var initial=new Bitmap(reference+".png"))
  using(var sample=new Bitmap(next+".png")){
   Require(initial.Size==sample.Size,"quota compositor surface changed size");
   // Stay inside the opaque center, excluding the rounded corners and the
   // perimeter where the moving shader is deliberately visible underneath.
   int changed=0,letters=0,background=0;
   for(int y=cy-(int)(5*z);y<cy+(int)(5*z);y++)
    for(int x=right-(int)(92*z);x<right-(int)(32*z);x++){
     var a=initial.GetPixel(x,y);var b=sample.GetPixel(x,y);
     if(a.A<250||b.A<250||Math.Abs(a.R-b.R)>2||Math.Abs(a.G-b.G)>2||Math.Abs(a.B-b.B)>2)changed++;
     if(b.G>=165)letters++;else if(b.G<60)background++;
    }
   Require(changed==0&&letters>12&&background>60,"quota text or background flickered "+next+" changed="+changed+" ink="+letters);
  }
 }
 static async Task StationaryLabel(object prefs,object s,IntPtr handle){
  const string start=@"(()=>{
   const frame=document.querySelector('#frame'),tag=frame.querySelector(':scope > .pt-quota-label'),scene=frame.querySelector(':scope > .pt-beam-scene');
   if(!tag||!scene||scene.contains(tag)||!tag.firstChild||tag.textContent!=='周 62.3%')return false;
   const text=tag.firstChild,box=tag.getBoundingClientRect(),css=getComputedStyle(tag),start=performance.now();
   const foreground=css.color,background=css.backgroundColor,stats={frames:0,busy:0,idle:0,gap:0,shift:0,writes:0,elapsed:0};
   const observer=new MutationObserver(records=>{
    for(const r of records){
     if(r.target===tag||r.target===text||Array.from(r.removedNodes).some(n=>n===tag||n.contains(tag))||
       (r.target===frame&&r.attributeName==='data-quota-visible'&&r.oldValue===null))stats.writes++;
    }
   });
   observer.observe(frame,{subtree:true,childList:true,characterData:true,attributes:true,attributeOldValue:true,attributeFilter:['data-quota-visible','hidden']});
   let id;
   const sample=()=>{
    const a=tag.getBoundingClientRect(),style=getComputedStyle(tag);
    stats.frames++;stats.elapsed=performance.now()-start;
    if(!tag.isConnected||tag.parentNode!==frame||frame.querySelectorAll('.pt-quota-label').length!==1||
       tag.firstChild!==text||text.data!=='周 62.3%'||!frame.hasAttribute('data-quota-visible')||
       a.width<=0||a.height<=0||style.visibility!=='visible'||style.display==='none'||Number(style.opacity)!==1||
       style.color!==foreground||style.backgroundColor!==background||!/^rgb\(/.test(background)||
       tag.getAnimations({subtree:true}).length!==0||[frame,document.body,document.documentElement].some(e=>{
        const c=getComputedStyle(e);return Number(c.opacity)!==1||c.visibility!=='visible'||c.display==='none'}))stats.gap++;
    if(['x','y','width','height'].some(k=>Math.abs(box[k]-a[k])>.05))stats.shift++;
    if(scene.querySelector('[data-testid=agy-composer-working-beam][data-active=true]'))stats.busy++;
    if(scene.querySelector('.agy-quota-halo-svg'))stats.idle++;
    id=requestAnimationFrame(sample);
   };
   window.__quotaAudit=stats;
   window.__stopQuotaAudit=()=>{cancelAnimationFrame(id);observer.disconnect();return stats};
   sample();return true;
  })()";
  Require(await Js(start)=="true","stationary quota node outside the animated scene");
  var controller=ctrl;var geometry=ctrl.Bounds;
  var version=TypeOf("PanelPrefs").GetField("Version",all);
  // Refresh values which round to the same visible number. Alternate native
  // accents, working status and frame-rate preferences without moving the box.
  for(int i=0;i<12;i++){
   bool busy=i%4!=0;
   Set(s,"composerWorking",busy);
   Set(s,"halo",i%2==0?62.29d:62.31d);
   Set(s,"accent",i%3==0?Color.FromArgb(16,163,127):Color.Empty);
   if(i==3||i==7){
    Set(prefs,"animationFps",i==3?30:0);
    version.SetValue(null,1+(int)version.GetValue(null));
   }
   Require(!Tick(s,busy)&&ctrl.IsVisible&&Object.ReferenceEquals(controller,ctrl)&&ctrl.Bounds==geometry,"focus update replaced the compositor");
   await LabelBounds(handle,"周 62.3%",busy);
   if(i==1||i==4||i==9){
    string name=i==1?"quota-stable-working":i==4?"quota-stable-idle":"quota-stable-working-again";
    await CaptureFocus(name);StableInk("quota-focus-long",name);
   }
  }
  await WaitBeam("window.__quotaAudit.elapsed>=1150&&window.__quotaAudit.frames>=12&&window.__quotaAudit.busy>=3&&window.__quotaAudit.idle>=2","continuous focus beyond a slow read");
  Set(prefs,"motion",false);version.SetValue(null,1+(int)version.GetValue(null));Tick(s,true);
  await WaitBeam("!!document.querySelector('.pt-quota-label')&&!document.querySelector('[data-testid=agy-composer-working-beam],.agy-quota-halo-svg')","reduced motion retains only the number");
  Set(prefs,"motion",true);version.SetValue(null,1+(int)version.GetValue(null));
  Set(s,"composerWorking",false);Set(s,"halo",62.3d);Set(s,"accent",Color.Empty);
  Tick(s,false);await LabelBounds(handle,"周 62.3%",false);
  await WaitBeam("window.__quotaAudit.idle>=3","final idle paint");
  Log("stationary label observations "+await Js("window.__stopQuotaAudit()"));
  Require(await Js("['gap','shift','writes'].every(k=>window.__quotaAudit[k]===0)")=="true","quota detached, animated, shifted or rewrote unchanged text");
  Require(!Tick(s,false,false)&&!ctrl.IsVisible,"native menu did not suspend quota");
  await WaitBeam("!document.querySelector('.pt-quota-label')","suspended quota removed");
  Tick(s,false);await LabelBounds(handle,"周 62.3%",false);
  Log("PASS stationary quota label through active beam, idle, rounded refreshes, accent changes, low-power motion and suspend/resume.");
 }
 static async Task FocusScenes(object prefs,IntPtr handle){
  Set(prefs,"motion",true);Set(prefs,"showActivity",true);Set(prefs,"activityColor","chatgpt");
  TypeOf("PanelPrefs").GetField("Version",all).SetValue(null,45);
  foreach(double scale in new[]{1d,1.5d,1.75d,2d,2.5d,1.25d}){
   ctrl.RasterizationScale=scale;
   int w=scale==1.5?705:(int)Math.Round(564.8*scale),h=scale==1.5?122:(int)Math.Round(98.4*scale);
   var s=FocusFixture(scale,w,h,false);
   Set(s,"halo",62.3d);Set(s,"weekly",true);
   Require(!Tick(s,false)&&ctrl.IsVisible,"no focused quota "+Number(scale));
   await LabelBounds(handle,"周 62.3%",false);
   if(scale==1.5)await CaptureFocus("quota-focus-long-150");
   if(scale!=1.25)continue;
   Require(w==706&&h==123,"125% reference size");
   await CaptureFocus("quota-focus-long");
   await StationaryLabel(prefs,s,handle);
   Set(s,"composerFocused",false);Tick(s,false);
   await WaitBeam("!!document.querySelector('.agy-quota-halo-svg')&&!document.querySelector('.pt-quota-label')","idle blur");
   CheckLabelClip(handle,false);await CaptureFocus("quota-focus-blurred",false);
   Set(s,"composerFocused",true);Tick(s,false);await LabelBounds(handle,"周 62.3%",false);
   Set(s,"composerWorking",true);Tick(s,true);
   await LabelBounds(handle,"周 62.3%",true);
   await Js("window.__workingFocus=document.querySelector('[data-testid=agy-composer-working-beam]')");
   await WaitBeam("window.__workingFocus?.dataset.palette==='chatgpt'","adaptive beam while showing percentage");
   await CaptureFocus("quota-focus-working");
   const string onlyBeam="!document.querySelector('.pt-quota-label,.agy-quota-halo-svg')&&window.__workingFocus===document.querySelector('[data-testid=agy-composer-working-beam]')&&window.__workingFocus.dataset.active==='true'";
   Set(s,"composerFocused",false);Tick(s,true);await WaitBeam(onlyBeam,"blur does not restart working beam");
   Set(s,"composerFocused",true);Tick(s,true);await LabelBounds(handle,"周 62.3%",true);
   Set(s,"emptyComposer",false);Tick(s,true);await WaitBeam(onlyBeam,"first character removes only the label");
   Set(s,"emptyComposer",true);Tick(s,true);await LabelBounds(handle,"周 62.3%",true);
   Set(s,"quotaRoom",false);Tick(s,true);await WaitBeam(onlyBeam,"occupied edge does not stop work");
   Set(s,"quotaRoom",true);Tick(s,true);await LabelBounds(handle,"周 62.3%",true);
   Set(s,"halo",null);Tick(s,true);await WaitBeam(onlyBeam,"invalidated quota removes visible text and leaves beam intact");
  }
  ctrl.RasterizationScale=1.5;
  var compact=FocusFixture(1.5,705,66,true);
  Set(compact,"light",true);Set(compact,"fill",Color.White);
  Set(compact,"halo",100d);Set(compact,"weekly",false);
  Tick(compact,false);await LabelBounds(handle,"5h 100.0%",false);await CaptureFocus("quota-focus-compact");
  Log("PASS focused quota label, native geometry 706x123 at 125%, 705x122 at 150%, six DPI scales, compact 44 DIP, blur, edit and concurrent working beam.");
 }
 static async Task QuotaChecks(object prefs,IntPtr handle){
  FocusPacketChecks();
  Require((bool)Get(prefs,"composerQuotaHalo"),"empty composer quota is not enabled by default");
  Require((string)Get(prefs,"haloWindow")=="auto"&&(string)Get(prefs,"haloTone")=="semantic","quota default preferences");
  Set(prefs,"haloWindow","both");Require(!(bool)Call(prefs,"Valid"),"invalid independent window");
  Set(prefs,"haloWindow","week");Set(prefs,"haloTone","monochrome");
  Require((bool)Call(prefs,"Valid")&&(string)Get(prefs,"quotaWindow")=="auto"&&!(bool)Get(prefs,"mono"),"independent halo options");
  Set(prefs,"haloWindow","auto");Set(prefs,"haloTone","semantic");
  var b=Box(1.5,766,79);
  Set(b,"frameH",119);Set(b,"corner",20d);Set(b,"emptyComposer",true);Set(b,"quotaRoom",true);Set(b,"composerFocused",true);
  Set(b,"halo",6.4d);Set(b,"weekly",true);
  Set(prefs,"beamThickness",100);Set(prefs,"motion",false);
  TypeOf("PanelPrefs").GetField("Version",all).SetValue(null,41);
  ctrl.ShouldDetectMonitorScaleChanges=false;ctrl.RasterizationScale=1.5;
  Require(!Tick(b,false)&&(bool)Get(owner,"Visible"),"no idle ring");
  await Task.Delay(280);
  CheckRegion(handle,ctrl.Bounds.Width,ctrl.Bounds.Height,1.5);
  CheckLabelClip(handle,true);
  Require(await Js("c.dataset.testid==='agy-composer-quota-halo'&&c.dataset.tone==='critical'&&c.dataset.window==='weekly'&&c.querySelector('stop').getAttribute('stop-color')==='#DC2626'")=="true","AGY critical color");
  Require(await Js("(()=>{const p=c.querySelector('.agy-quota-halo-stroke');return p.getAttribute('stroke-dasharray')==='6.40 100'&&Number(p.getAttribute('stroke-dashoffset'))===-93.6&&Number(p.getAttribute('stroke-width'))===1.65&&p.getAttribute('d').includes('A 20 20')})()")=="true","AGY 6.4% arc");
  await LabelBounds(handle,"周 6.4%",false);
  await Capture("halo-low-weekly");
  await LabelContrast(true);
  Set(b,"light",true);Set(b,"fill",Color.White);Tick(b,false);await Task.Delay(220);
  await LabelContrast(false);await Capture("halo-low-light");
  Set(b,"light",false);Set(b,"fill",Color.FromArgb(54,54,54));Tick(b,false);await Task.Delay(180);
  Log("PASS quota label contrast, both themes, semantic and monochrome, seven composer backgrounds.");
  Set(prefs,"haloTone","monochrome");TypeOf("PanelPrefs").GetField("Version",all).SetValue(null,42);
  Tick(b,false);await Task.Delay(170);
  Require(await Js("c.dataset.haloTone==='monochrome'&&!c.querySelector('linearGradient')&&document.querySelector('.pt-quota-label').dataset.haloTone==='monochrome'")=="true","independent monochrome");
  Set(prefs,"haloTone","semantic");TypeOf("PanelPrefs").GetField("Version",all).SetValue(null,43);
  Set(b,"quotaRoom",false);Tick(b,false);await Task.Delay(170);
  Require(await Js("!!document.querySelector('.agy-quota-halo-svg')&&!document.querySelector('.pt-quota-label')")=="true","unsafe label rendered");
  CheckLabelClip(handle,false);await Capture("halo-low-border-only");
  Set(b,"weekly",false);Tick(b,false);await Task.Delay(170);
  Require((bool)Get(owner,"Visible")&&ctrl.IsVisible&&await Js("c.dataset.window==='5h'&&!document.querySelector('.pt-quota-label')")=="true","narrow 5h must keep arc only");
  CheckLabelClip(handle,false);
  Set(b,"quotaRoom",true);Set(b,"halo",45d);Tick(b,false);await Task.Delay(210);
  Require(await Js("c.dataset.window==='5h'&&c.dataset.tone==='warning'&&document.querySelector('.pt-quota-label').textContent==='5h 45.0%'")=="true","short window label");
  await Capture("halo-5h");
  Set(b,"weekly",true);Set(b,"halo",100d);Tick(b,false);await Task.Delay(160);
  Require(await Js("c.dataset.tone==='ok'&&!c.querySelector('.agy-quota-halo-track')&&!c.querySelector('.agy-quota-halo-stroke').hasAttribute('stroke-dasharray')")=="true","full quota");
  await LabelBounds(handle,"周 100.0%",false);
  Set(b,"halo",0d);Tick(b,false);await Task.Delay(160);
  Require(await Js("c.querySelector('.agy-quota-halo-stroke').getAttribute('stroke-dasharray')==='4 4'&&!c.querySelector('.agy-quota-halo-glow')")=="true","empty quota");
  await LabelBounds(handle,"周 0.0%",false);
  Set(b,"emptyComposer",false);Tick(b,false);
  Require(!(bool)Get(owner,"Visible")&&!ctrl.IsVisible,"ring after first edit");
  Set(b,"emptyComposer",true);
  foreach(double? invalid in new double?[]{null,-.1d,100.01d,double.NaN,double.PositiveInfinity}){
   Set(b,"halo",invalid);Tick(b,false);Require(!(bool)Get(owner,"Visible"),"invalid sample shown");
  }
  Set(b,"halo",6.4d);Set(prefs,"motion",true);Tick(b,false);await Task.Delay(170);
  Tick(b,true);await Task.Delay(410);
  await LabelBounds(handle,"周 6.4%",true);
  Set(b,"composerFocused",false);Tick(b,true);
  await WaitBeam("!document.querySelector('.agy-quota-halo-svg,.pt-quota-label')&&!!document.querySelector('[data-testid=agy-composer-working-beam]')","unfocused work hides quota");
  await FocusScenes(prefs,handle);
  Set(b,"composerFocused",true);
  Tick(b,false,false);Require(!(bool)Get(owner,"Visible"),"native popup over halo");
  Set(prefs,"composerQuotaHalo",false);Tick(b,false);Require(!(bool)Get(owner,"Visible"),"disabled quota visible");
  ctrl.ShouldDetectMonitorScaleChanges=true;
  Log("PASS 6.4% progress arc, tag bounds, 5h, hidden on edit, invalid quota, busy priority, popup priority and hollow center.");
 }
 // These are synthetic client pixels. Never query a real sidebar or its titles.
 const int SideX=18,SideY=180,SideStep=90,SideW=525,SideH=54;
 static object SideLayout(bool light,bool moveSelection=false,int count=3){
  var geo=New("SideGeo");var button=New("Spot");var body=New("Spot");
  foreach(var part in new[]{button,body}){
   Set(part,"cw",1680);Set(part,"ch",1170);Set(part,"scale",1.5d);Set(part,"light",light);
   Set(part,"fill",light?Color.FromArgb(247,247,247):Color.FromArgb(30,30,30));
  }
  Set(button,"x",172);Set(button,"y",15);Set(button,"w",174);Set(button,"h",40);
  Set(body,"x",564);Set(body,"y",60);Set(body,"w",1116);Set(body,"h",1110);
  Set(geo,"button",button);Set(geo,"body",body);Set(geo,"navigationTop",75);Set(geo,"footerTop",1100);
  for(int i=0;i<4;i++){
   int top=SideY+i*SideStep;
   Call(geo,"AddActivityRow",SideX,top,SideW,SideH,i==(moveSelection?1:0));
   if(i<count)Call(geo,"AddActivityMarker",SideX+SideW-38,top+17,20,20,i==2?"approval":"running");
  }
  return geo;
 }
 static void SideOptions(object prefs,string effect,int fps=0,int speed=100,string palette="gemini"){
  Set(prefs,"sidebarRunningBeamExplicit",true);
  Set(prefs,"sidebarPaletteExplicit",true);
  Set(prefs,"animationFps",fps);
  Set(prefs,"suiteJson","{\"sidebarEffect\":\""+effect+"\",\"sidebarPalette\":\""+palette+"\",\"sidebarSpeed\":"+speed+"}");
  var version=TypeOf("PanelPrefs").GetField("Version",all);
  version.SetValue(null,1+(int)version.GetValue(null));
 }
 static void SideTick(object host,object geo,bool allowed=true,bool stale=false){
  Set(geo,"activitySampled",Stopwatch.GetTimestamp()-(stale?Stopwatch.Frequency*2:0L));
  Call(host,"Tick",geo,Call(geo,"ActivityRows"),allowed);
 }
 static async Task<string> SideJs(string expr){
  return await web.ExecuteScriptAsync(@"(()=>{
   const html=document.documentElement;
   const rows=Array.from(document.querySelectorAll('[data-testid=pt-sidebar-beam-row]')).sort((a,b)=>a.getBoundingClientRect().top-b.getBoundingClientRect().top);
   const css=(n,k)=>getComputedStyle(n).getPropertyValue(k).trim();
   const slide=row=>row?.querySelector('.agy-sb-beam-border .agy-sb-slide');
   const shift=row=>{const el=slide(row),t=el&&getComputedStyle(el).transform;return t&&t!=='none'?new DOMMatrixReadOnly(t).m41/el.offsetWidth:null};
   return ("+expr+");})()");
 }
 static async Task ReadySidebar(object host,object geo,string check,string stage,int timeout=3500){
  var watch=Stopwatch.StartNew();
  do{
   SideTick(host,geo);
   var view=Get(host,"Page");
   if(view!=null){
    page=view;
    if((bool)Get(view,"Failed"))throw new Exception("sidebar "+stage+" failed: "+Get(view,"Problem"));
    if((bool)Get(view,"IsReady")&&(bool)Get(host,"Visible")&&
       Convert.ToInt32(Get(view,"SidebarFrame"))==Convert.ToInt32(Get(host,"Generation"))&&
       await SideJs(check)=="true")return;
   }
   await Task.Delay(25);
  }while(watch.ElapsedMilliseconds<timeout);
  throw new Exception("sidebar did not acknowledge "+stage);
 }
 static void SidebarShape(object host,IntPtr parent,int count){
  var area=Get(host,"Area");var hwnd=((NativeWindow)Get(page,"surface")).Handle;
  int left=(int)Get(area,"x"),top=(int)Get(area,"y"),w=(int)Get(area,"w"),h=(int)Get(area,"h");
  Require(GetParent(hwnd)==parent&&ctrl.ParentWindow==hwnd,"foreign sidebar window");
  Require(ctrl is CoreWebView2CompositionController&&ctrl.DefaultBackgroundColor.A==0,"opaque sidebar");
  Require((int)Get(page,"ChildPid")==0,"sidebar telemetry worker");
  Require((GetWindowLong(hwnd,-16)&0x48000000)==0x48000000&&
          (GetWindowLong(hwnd,-20)&0x08000020)==0x08000020,"sidebar input styles");
  var surface=Get(page,"surface");
  object[] query={Message.Create(hwnd,0x84,IntPtr.Zero,IntPtr.Zero)};
  surface.GetType().GetMethod("WndProc",all|BindingFlags.DeclaredOnly).Invoke(surface,query);
  Require(((Message)query[0]).Result==new IntPtr(-1),"sidebar hit test must pass through");
  Require(left>=0&&left+w<=564&&top>=75&&top+h<=1100,"sidebar outside navigation");
  Require(ctrl.Bounds.Width==w&&ctrl.Bounds.Height==h,"sidebar physical bounds");
  IntPtr clip=CreateRectRgn(0,0,0,0);
  try{
   Require(GetWindowRgn(hwnd,clip)>1,"sidebar clip absent");
   for(int i=0;i<count;i++){
    int y=SideY+i*SideStep-top,x=SideX-left;
    Require(!PtInRegion(clip,x+SideW/2,y+SideH/2),"sidebar covers the row center");
    Require(PtInRegion(clip,x+SideW/2,y+SideH-1),"no animated bottom edge");
    if(i+1<count){
     int between=y+(SideH+SideStep)/2;
     for(int u=0;u<w;u+=3)Require(!PtInRegion(clip,u,between),"sidebar bridges unrelated rows");
    }
   }
   Require(!PtInRegion(clip,SideX-left+SideW/2,SideY+count*SideStep-top+SideH/2),"idle row included");
  }finally{DeleteObject(clip);}
 }
 static async Task AtSweep(object host,object geo,string lower,string upper){
  var sw=Stopwatch.StartNew();
  do{
   SideTick(host,geo);
   if(await SideJs("(()=>{const v=shift(rows[0]);return v!=null&&v>="+lower+"&&v<="+upper+"})()")=="true")return;
   await Task.Delay(20);
  }while(sw.ElapsedMilliseconds<4000);
  throw new Exception("no natural sweep at "+lower);
 }
 static async Task CaptureSidebar(string file){
  // CapturePreview can round its CSS viewport up to a whole DIP before
  // rasterizing. Keep all row coordinates in controller pixels and reject
  // any extra ink. Never crop, scale or resample an image for these tests.
  var bounds=ctrl.Bounds;
  Require(bounds.Width==SideW&&bounds.Height==SideStep*2+SideH,"sidebar physical capture area");
  await Capture(file);
  double dpr=double.Parse(await SideJs("devicePixelRatio"),System.Globalization.CultureInfo.InvariantCulture);
  Require(dpr>=.5&&dpr<=4&&Math.Abs(dpr-ctrl.RasterizationScale)<.0001&&ctrl.Bounds==bounds,"sidebar DPR or layout changed during capture");
  using(var bmp=new Bitmap(file+".png")){
   if(bmp.Size==bounds.Size)return;
   double paddedHeight=Math.Ceiling(bounds.Height/dpr)*dpr;
   Require(bmp.Width==bounds.Width&&bmp.Height==bounds.Height+1&&Math.Abs(bmp.Height-paddedHeight)<.0001,
    "unexpected sidebar capture "+bmp.Width+"x"+bmp.Height+" at DPR "+Number(dpr));
   for(int x=0;x<bmp.Width;x++)
    Require(bmp.GetPixel(x,bounds.Height).A==0,"painted pixel beyond sidebar at "+x+" in "+file);
   Log(file+" CSS viewport "+await SideJs("[innerWidth,innerHeight]")+" DPR="+Number(dpr)+
    " bounds="+bounds.Width+"x"+bounds.Height+" transparent final row="+bmp.Width+" pixels");
  }
 }
 static double SidebarPixels(object host,string file,int[] seen,ref int amber){
  var area=Get(host,"Area");
  int left=(int)Get(area,"x"),top=(int)Get(area,"y");
  double mass=0,weighted=0;
  using(var bmp=new Bitmap(file+".png")){
   Require(ctrl.Bounds.Width==(int)Get(area,"w")&&ctrl.Bounds.Height==(int)Get(area,"h"),"sidebar capture scale");
   for(int i=0;i<3;i++){
    int y0=SideY+i*SideStep-top,x0=SideX-left;
    for(int y=y0+SideH-9;y<y0+SideH;y++){
     for(int x=x0+6;x<x0+SideW-6;x+=2){
      // The selected row also has a static neutral outline. Count only colored light.
      var c=bmp.GetPixel(x,y);
      if(c.A<12||Math.Max(c.R,Math.Max(c.G,c.B))-Math.Min(c.R,Math.Min(c.G,c.B))<10)continue;
      seen[i]++;
      if(i==0){mass+=c.A;weighted+=(x-x0)*c.A;}
      if(i==2&&c.R>c.G&&c.G>c.B+20&&c.R>158)amber++;
     }
    }
    if(i<2)Require(bmp.GetPixel(x0+SideW/2,y0+(SideH+SideStep)/2).A<5,"paint in sidebar gap");
   }
  }
  Require(mass>0,"empty sweep frame "+file);
  return weighted/mass;
 }
 static void PulsePixels(string file){
  using(var bmp=new Bitmap(file+".png")){
   // Only inspect the unselected row, so the selection outline cannot pass as a pulse.
   int colored=0;
   for(int x=0;x<SideW;x+=2)for(int y=0;y<SideH;y++){
    var c=bmp.GetPixel(x,SideStep+y);
    if(c.A>5&&Math.Max(c.R,Math.Max(c.G,c.B))-Math.Min(c.R,Math.Min(c.G,c.B))>10)colored++;
   }
   Require(colored>12,"invisible pulse "+file);
   Log(file+" colored="+colored);
  }
 }
 // The first reveal of a child inside the hidden test form may delay delivery
 // of animation callbacks even while the compositor's CSS timeline advances.
 // Report this cold interval separately. Never count it as a steady-state sample.
 static async Task WaitSidebarClock(object host,object geo){
  var initialPage=page;
  int initialFrame=(int)Get(host,"Generation");
  Require(await SideJs(@"(()=>{
   if(document.hidden||!rows[0]?.isConnected)return false;
   const start=performance.now(),p=window.__sideReady={frames:0,firstMs:null,ratio:null};
   const io=new IntersectionObserver(entries=>{
    p.ratio=entries[0]?.intersectionRatio;if(p.ratio>0)io.disconnect();
   });
   io.observe(rows[0]);
   requestAnimationFrame(()=>{
    p.firstMs=Math.round(performance.now()-start);p.frames++;
    requestAnimationFrame(()=>p.frames++);
   });
   return true;
  })()")=="true","sidebar document not visible after reveal");
  var sw=Stopwatch.StartNew();
  bool ready=false;
  do{
   await Task.Delay(25);SideTick(host,geo);
   Require(Object.ReferenceEquals(initialPage,Get(host,"Page"))&&ctrl.IsVisible&&(bool)Get(host,"Visible")&&
    !(bool)Get(geo,"ActivityBlocked")&&(int)Get(page,"SidebarFrame")==initialFrame,"sidebar changed while warming up");
   ready=await SideJs("!document.hidden&&rows[0]?.isConnected&&window.__sideReady.frames===2&&window.__sideReady.ratio>0")=="true";
  }while(!ready&&sw.ElapsedMilliseconds<3000);
  Log("sidebar startup "+await SideJs("({...window.__sideReady,hidden:document.hidden,state:document.visibilityState})"));
  Require(ready,"sidebar clock did not start within 3s");
 }
 static async Task SideRate(object host,object geo,bool limited,string label=null){
  await WaitSidebarClock(host,geo);
  Require(await SideJs(@"(()=>{
   const probe=window.__sideProbe={times:[],callbacks:0,last:null,active:true};
   function observe(t){
    if(!probe.active)return;
    probe.callbacks++;
    const v=shift(rows[0]);if(v!==null&&v!==probe.last){probe.times.push(t);probe.last=v;}
    requestAnimationFrame(observe);
   }
   requestAnimationFrame(observe);return true;
  })()")=="true","sidebar clock probe");
  for(int k=0;k<4;k++){
   await Task.Delay(200);SideTick(host,geo);
   Require(ctrl.IsVisible&&(bool)Get(host,"Visible")&&Object.ReferenceEquals(page,Get(host,"Page")),"sidebar hidden during clock sample");
  }
  Log("sidebar "+(label??(limited?"30Hz":"native"))+" "+await SideJs(@"(()=>{
   const p=window.__sideProbe;p.active=false;
   const t=p.times,g=t.slice(1).map((n,i)=>n-t[i]).sort((a,b)=>a-b),d=t.at(-1)-t[0];
   p.rate=d>0?Math.round((t.length-1)*1000/d):0;
   return{callbacks:p.callbacks,moves:t.length,rate:p.rate,p95ms:Math.round(g[Math.floor(g.length*.95)]||0),worstMs:Math.round(g.at(-1)||0)};
  })()"));
  Require(await SideJs("!document.hidden&&window.__sideProbe.times.length>=3&&window.__sideProbe.rate>0")=="true","sidebar stalled");
  if(limited)Require(await SideJs("window.__sideProbe.rate<=39")=="true","sidebar ignored configured limit");
 }
 static string ExpectedSidebarColors(object geo){
  // The actual sidebar receives only anonymous geometry and theme colors. Use
  // the composer's five RGBA stops as the reference for all six sidebar stops.
  var stops=(double[][])TypeOf("BeamPalette").GetMethod("Stops",all).Invoke(null,new[]{Get(geo,"button"),New("PanelPrefs")});
  Require(stops!=null&&stops.Length==5,"missing composer reference");
  var data=Array.ConvertAll(stops,v=>"["+string.Join(",",Array.ConvertAll(v,n=>n.ToString("R",System.Globalization.CultureInfo.InvariantCulture)))+"]");
  return "["+string.Join(",",data)+"]";
 }
 static void ChatPixels(string file,bool light,bool green,bool pulse){
  // The selected row has a neutral outline. Measure the unselected working
  // row and the waiting row so this outline cannot mask a missing animation.
  using(var bmp=new Bitmap(file+".png")){
   Require(ctrl.Bounds.Width==SideW&&ctrl.Bounds.Height==SideStep*2+SideH,"adaptive sidebar capture scale");
   foreach(int index in new[]{light?0:1,2}){
    int samples=0,matching=0,rainbow=0,peak=0;
    for(int y=0;y<SideH;y++)for(int x=6;x<SideW-6;x+=2){
     var c=bmp.GetPixel(x,index*SideStep+y);
     if(c.A<8)continue;
     samples++;peak=Math.Max(peak,c.A);
     int max=Math.Max(c.R,Math.Max(c.G,c.B)),min=Math.Min(c.R,Math.Min(c.G,c.B));
     if(green){
      if(c.G>c.R+28&&c.G>c.B+5)matching++;
      if(c.R>c.G+14||c.B>c.G+14)rainbow++;
     }else{
      if(max-min>12)rainbow++;
      // A single pulse can expose only a dim outer color at the capture instant.
      // The sweep must also expose the much brighter/darker central color.
      if(light?max<(pulse?190:130):min>(pulse?110:170))matching++;
     }
    }
    Log(file+" row="+index+" samples="+samples+" tone="+matching+" unexpected="+rainbow+" alpha="+peak);
    Require(samples>10&&matching>(pulse?0:10)&&rainbow==0,"adaptive sidebar pixels "+file+" row "+index);
   }
  }
 }
 static async Task ChatSidebar(object host,IntPtr parent,object prefs,object normal,object light){
  Require(!(bool)Get(prefs,"sidebarPaletteExplicit")&&(string)Get(prefs,"suiteJson")=="{}","unexpected sidebar user settings");
  var green=SideLayout(false);
  Set(Get(green,"button"),"accent",Color.FromArgb(16,163,127));
  object original=null;
  foreach(string variant in new[]{"dark","accent","light","pulse-inner","pulse-outside"}){
   bool pulse=variant.StartsWith("pulse-"),paper=variant=="light"||variant=="pulse-outside";
   bool tinted=variant=="accent";
   var geo=tinted?green:paper?light:normal;
   var effect=pulse?variant:"sweep";
   if(pulse){
    // Change only the effect, without setting an explicit sidebar palette.
    Set(prefs,"suiteJson","{\"sidebarEffect\":\""+effect+"\"}");
    var version=TypeOf("PanelPrefs").GetField("Version",all);
    version.SetValue(null,1+(int)version.GetValue(null));
   }
   string condition="rows.length===3&&rows.every(r=>r.dataset.palette==='chatgpt'&&r.dataset.effect==='"+effect+"')&&"+
    "html.classList.contains('dark')==="+(paper?"false":"true")+"&&rows[2].dataset.state==='approval'";
   int previous=original==null?0:(int)Get(host,"Generation");
   await ReadySidebar(host,geo,condition,"ChatGPT "+variant,original==null?10000:3500);
   // A color-only change shares all the DOM attributes from the previous
   // revision. Wait for its own paint acknowledgement before reading colors.
   if((int)Get(host,"Generation")==previous){
    await Task.Delay(55);
    await ReadySidebar(host,geo,condition,"ChatGPT color frame "+variant);
   }
   Require((int)Get(host,"Generation")!=previous,"missing sidebar refresh "+variant);
   if(original==null){
    original=page;
    await SideRate(host,geo,false,"chatgpt");
    Require(await SideJs("(()=>{window.__chatRows=rows;window.__chatSlides=rows.map(slide);return true})()")=="true","adaptive row references");
   }
   Require(Object.ReferenceEquals(original,page),"adaptive sidebar page replaced");
   SidebarShape(host,parent,3);
   string reference=ExpectedSidebarColors(geo);
   Require(await SideJs(@"(()=>{
    const ref="+reference+@";
    if(html.dataset.agySbPalette!=='accent'||rows[2].dataset.agySbState!=='waiting')return false;
    return rows.every((r,n)=>{
     if(r!==window.__chatRows[n]||slide(r)!==window.__chatSlides[n]||css(r,'pointer-events')!=='none')return false;
     if(r.getAnimations({subtree:true}).some(a=>a.animationName==='agy-sb-hue'))return false;
     for(let k=0;k<6;k++){
      const p=k*4/5,lo=Math.floor(p),hi=Math.ceil(p),f=p-lo;
      const expected=ref[lo].map((x,i)=>(x*(1-f)+ref[hi][i]*f)*(i===3?1:255));
      const actual=css(r,'--agy-stop-'+k).match(/[\d.]+/g)?.map(Number);
      if(actual?.length!==4||actual.some((x,i)=>Math.abs(x-expected[i])>(i===3 ? .015 : 2)))return false;
     }
     return true;
    });
   })()")=="true","adaptive gradient mismatch or hue rotation "+variant);
   string node=pulse?"r.querySelector('.agy-sb-beam-border .agy-sb-p1')":"slide(r)";
   Require(await SideJs("(()=>{window.__chatMotion=rows.map(r=>css("+node+",'transform'));return window.__chatMotion.every(x=>x&&x!=='none')})()")=="true","missing adaptive motion "+variant);
   await Task.Delay(155);SideTick(host,geo);
   Require(await SideJs("rows.every((r,n)=>css("+node+",'transform')!==window.__chatMotion[n])")=="true","stationary adaptive motion "+variant);
   if(!pulse)await AtSweep(host,geo,"-.20",".17");
   var name="sidebar-chatgpt-"+variant;
   await CaptureSidebar(name);
   ChatPixels(name,paper,tinted,pulse);
  }
  Log("PASS sidebar default ChatGPT silver, graphite, native accent, waiting, no hue rotation, three effects and stable rows.");
 }
 static async Task SidebarChecks(Form form){
  var prefs=New("PanelPrefs");
  Require((bool)Get(prefs,"enabled")&&(bool)Get(prefs,"motion")&&(bool)Get(prefs,"sidebarRunningBeam"),"sidebar beam default");
  TypeOf("PanelPrefs").GetField("Live",all).SetValue(null,prefs);
  var normal=SideLayout(false);var idle=SideLayout(false,false,0);
  var light=SideLayout(true,true);
  Require(((Array)Call(normal,"ActivityRows")).Length==3&&((Array)Call(idle,"ActivityRows")).Length==0,"synthetic row classification");
  using(var host=(IDisposable)New("SidebarBeamHost",form.Handle,true)){
   SideTick(host,idle);Require(!(bool)Get(host,"Visible")&&Get(host,"Page")==null,"idle startup");
   SideTick(host,normal,false);Require(!(bool)Get(host,"Visible")&&Get(host,"Page")==null,"blocked startup");
   await ChatSidebar(host,form.Handle,prefs,normal,light);
   SideOptions(prefs,"sweep");
   string sweep="rows.length===3&&rows.every(r=>r.dataset.effect==='sweep'&&!!slide(r))";
   await ReadySidebar(host,normal,sweep,"initial sweep",10000);
   var first=page;
   SidebarShape(host,form.Handle,3);
   Require(await SideJs(@"html.classList.contains('dark')&&rows[0].dataset.selected==='true'&&rows[1].dataset.selected==='false'&&
    rows[0].dataset.state==='running'&&rows[1].dataset.state==='running'&&rows[2].dataset.state==='approval'&&
    rows[0].dataset.palette==='gemini'&&css(rows[0],'--agy-stop-0').toUpperCase()==='#4285F4'&&css(rows[2],'--agy-stop-2').toUpperCase()==='#FCD34D'&&
    rows[2].dataset.agySbState==='waiting'&&Math.abs(parseFloat(css(rows[0].querySelector('.agy-sb-edge'),'opacity'))-.98)<.01&&
    rows.every(r=>Math.abs(r.getBoundingClientRect().width*devicePixelRatio-525)<3&&css(r,'pointer-events')==='none')")=="true","sidebar tone, selection or geometry");
   await SideRate(host,normal,false);
   string[] lower={"-.22",".10",".42"},upper={"-.04",".23",".54"};
   double[] centers=new double[3];int[] seen=new int[3];int amber=0;
   for(int i=0;i<3;i++){
    string file="sidebar-sweep-"+(i+1);
    await AtSweep(host,normal,lower[i],upper[i]);
    await CaptureSidebar(file);
    centers[i]=SidebarPixels(host,file,seen,ref amber);
   }
   Require(centers[1]>centers[0]+10&&centers[2]>centers[1]+10,"sweep pixels not advancing");
   Require(seen[0]>10&&seen[1]>10&&seen[2]>10&&amber>10,"missing running or amber approval pixels");
   Log("PASS sidebar sweep across 3 frames, centers="+string.Join(",",Array.ConvertAll(centers,v=>Math.Round(v).ToString()))+" colored="+string.Join(",",seen)+" amber="+amber);
   SideOptions(prefs,"sweep",30);
   await ReadySidebar(host,normal,sweep+"&&html.dataset.sidebarFps==='30'","30Hz");
   await SideRate(host,normal,true);
   SideOptions(prefs,"sweep",0,125,"aurora");
   await ReadySidebar(host,light,sweep+"&&!html.classList.contains('dark')&&rows[0].dataset.selected==='false'&&rows[1].dataset.selected==='true'&&rows[1].dataset.palette==='aurora'&&html.dataset.sidebarFps==='0'&&slide(rows[0]).getAnimations().some(a=>a.playState==='running')","light theme, selection and native clock restored");
   Require(await SideJs("Math.abs(parseFloat(css(rows[0],'--agy-sb-beam-speed'))-1.25)<.01&&css(rows[2],'--agy-stop-2').toUpperCase()==='#FCD34D'&&Math.abs(parseFloat(css(rows[0].querySelector('.agy-sb-edge'),'opacity'))-.92)<.01")=="true","sidebar speed, light tone and approval");
   await CaptureSidebar("sidebar-light");
   foreach(string effect in new[]{"pulse-inner","pulse-outside"}){
    SideOptions(prefs,effect);
    await ReadySidebar(host,normal,"rows.length===3&&rows.every(r=>r.dataset.effect==='"+effect+"'&&!!r.querySelector('.agy-sb-p1'))","pulse "+effect);
    SidebarShape(host,form.Handle,3);
    Require(await SideJs("(()=>{const p=rows[0].querySelector('.agy-sb-beam-border .agy-sb-p1');window.__sideSpot=p&&css(p,'transform');return !!p&&css(p,'display')!=='none'})()")=="true","pulse not visible "+effect);
    await Task.Delay(285);
    Require(await SideJs("css(rows[0].querySelector('.agy-sb-beam-border .agy-sb-p1'),'transform')!==window.__sideSpot")=="true","pulse is static "+effect);
    await CaptureSidebar("sidebar-"+effect);
    PulsePixels("sidebar-"+effect);
   }
   SideTick(host,normal,false);Require(!(bool)Get(host,"Visible")&&!ctrl.IsVisible,"menu should hide sidebar");
   SideOptions(prefs,"sweep");
   await ReadySidebar(host,normal,sweep,"resume after menu");
   Require(Object.ReferenceEquals(first,page),"unnecessary sidebar restart");
   SideTick(host,normal,true,true);Require(!(bool)Get(host,"Visible"),"expired row geometry");
   await ReadySidebar(host,normal,sweep,"resume after expiry");
   foreach(string key in new[]{"activityInvalidated","nativePopup","overlayReadFailed"}){
    Set(normal,key,true);SideTick(host,normal);
    Require(!(bool)Get(host,"Visible")&&!ctrl.IsVisible,"blocked geometry "+key);
    Set(normal,key,false);await ReadySidebar(host,normal,sweep,"resume after "+key);
   }
   foreach(string key in new[]{"enabled","motion","sidebarRunningBeam"}){
    await ReadySidebar(host,normal,sweep,"restore "+key);Set(prefs,key,false);SideTick(host,normal);
    Require(!(bool)Get(host,"Visible")&&!ctrl.IsVisible,"sidebar switch "+key);Set(prefs,key,true);
   }
   await ReadySidebar(host,normal,sweep,"reopen");
   var one=SideLayout(false,false,1);
   await ReadySidebar(host,one,"rows.length===1&&rows[0].dataset.state==='running'","remove stale rows");
   SidebarShape(host,form.Handle,1);
   SideTick(host,idle);Require(!(bool)Get(host,"Visible")&&!ctrl.IsVisible,"last row ended");
   Require(!form.Visible&&(int)Get(page,"Denied")==0,"unexpected sidebar visibility or request");
   Log("PASS sidebar selected and plain rows, approval, light/dark, speed, both pulses, age, toggles, no input, disappearance.");
  }
 }
 static async Task Run(){
  var began=GetForegroundWindow();
  using(var form=new Form{ShowInTaskbar=false,ClientSize=new Size(2200,1400),Location=new Point(-7400,-4600),StartPosition=FormStartPosition.Manual}){
   try{
    var prefs=New("PanelPrefs");
    SampleChecks();
    Require((string)Get(prefs,"activityColor")=="chatgpt","expected adaptive default");
    foreach(var name in new[]{"gemini","blue","rainbow","purple","aurora","quota","chatgpt"}){
     Set(prefs,"activityColor",name);Require((bool)Call(prefs,"Valid"),"unrecognized saved color "+name);
    }
    TypeOf("PanelPrefs").GetField("Live",all).SetValue(null,prefs);
    owner=(IDisposable)New("BeamHost",form.Handle,true);
    var box=Box(1.5);
    var timer=Stopwatch.StartNew();
    Require(!Tick(box,false)&&(Get(owner,"Page")==null),"idle renderer should not exist");
    Require(!Tick(box,true,false)&&Get(owner,"Page")==null,"native menu not respected");
    Require(!Tick(box),"failed initial attach");
    page=Get(owner,"Page");
    Require(page!=null,"no surface");
    for(int j=0;j<550;j++){
     if((bool)Get(page,"Failed"))throw new Exception("setup "+Get(page,"Problem"));
     if((bool)Get(page,"IsReady"))break;
     await Task.Delay(25);
    }
    Require((bool)Get(page,"IsReady"),"no web readiness");
    Require(!Tick(box)&&(bool)Get(owner,"Visible"),"not shown");
    Log("startup ms "+timer.ElapsedMilliseconds);
    var h=((NativeWindow)Get(page,"surface")).Handle;
    Require(GetParent(h)==form.Handle&&ctrl.ParentWindow==h,"unexpected parent");
    Require(ctrl is CoreWebView2CompositionController,"must be windowless WebView");
    Require(ctrl.DefaultBackgroundColor.A==0,"non-transparent browser");
    Require((GetWindowLong(h,-16)&0x48000000)==0x48000000,"child must be disabled");
    Require((GetWindowLong(h,-20)&0x08000020)==0x08000020,"must ignore pointer and activation");
    Require((int)Get(page,"ChildPid")==0,"animation started a telemetry worker");
    CheckRegion(h,ctrl.Bounds.Width,ctrl.Bounds.Height,1.5);
    await WaitForFade();
    if((bool)Get(page,"Failed"))throw new Exception("paint "+Get(page,"Problem"));
    Log("engine "+Get(page,"BeamKind")+" "+await Js("({ready:document.readyState,visible:!document.hidden,scale:devicePixelRatio,name:c?.localName,width:c?.width?.baseVal?.value||c?.width,height:c?.height?.baseVal?.value||c?.height,palette:c?.dataset.palette})"));
    Require(await Js("c?.dataset.active==='true'&&!!c.getBoundingClientRect().width")=="true","no working beam");
    await Js("(()=>{window.checkTimes=[];window.vsyncs=0;window.tracking=true;if(c.localName==='canvas'){const gl=c.getContext('webgl'),draw=gl.drawArrays.bind(gl);gl.drawArrays=(...args)=>{if(tracking)checkTimes.push(performance.now());return draw(...args)};const sample=()=>{if(tracking){vsyncs++;requestAnimationFrame(sample)}};requestAnimationFrame(sample)}return true})()");
    await Capture("beam-a");await Task.Delay(720);await Capture("beam-b");await Task.Delay(710);await Capture("beam-c");await Task.Delay(670);await Capture("beam-d");
    if(await Js("c.localName==='canvas'")=="true"){
     await Js("window.tracking=false");
     Log("WebGL draws "+await Js("({frames:checkTimes.length,animationFrames:vsyncs,spanMs:Math.round(checkTimes.at(-1)-checkTimes[0]),drawsPerSecond:Math.round((checkTimes.length-1)*1000/(checkTimes.at(-1)-checkTimes[0]))})"));
     Require(await Js("checkTimes.length>=3")=="true","stalled renderer");
     Require(await Js("vsyncs>=3&&Math.abs(checkTimes.length-vsyncs)<=2")=="true","skipped browser animation frames");
     CheckFrames();
     Set(prefs,"animationFps",30);TypeOf("PanelPrefs").GetField("Version",all).SetValue(null,30);
     Tick(box);await Task.Delay(260);
     await Js("(()=>{window.checkTimes=[];window.tracking=true;return true})()");
     await Task.Delay(1450);
     var limited=await Js("(()=>{window.tracking=false;return Math.round((checkTimes.length-1)*1000/(checkTimes.at(-1)-checkTimes[0]))})()");
     int cap;Require(int.TryParse(limited,out cap)&&cap>=9&&cap<=37,"optional 30Hz motion governor");
     Set(prefs,"animationFps",0);TypeOf("PanelPrefs").GetField("Version",all).SetValue(null,31);Tick(box);await Task.Delay(160);
     Require(await Js("globalThis.__ptMotion?.active===false")=="true","native frame rate not restored");
     Log("optional 30 FPS measured="+cap+"; default frame clock restored PASS");
    }
    await ThemeChecks(prefs,box);
    await WorkingQuota(prefs,box);
    foreach(var z in new[]{1d,1.25d,1.5d,1.75d,2d,2.5d}){
     var next=Box(z,620,155);
     ctrl.ShouldDetectMonitorScaleChanges=false;ctrl.RasterizationScale=z;
     Require(!Tick(next),"DPI fallback");
     await Task.Delay(230);
     if((bool)Get(page,"Failed"))throw new Exception("DPI engine");
     CheckRegion(h,ctrl.Bounds.Width,ctrl.Bounds.Height,z);
     Require(await Js("Math.abs(c.getBoundingClientRect().width*devicePixelRatio-"+ctrl.Bounds.Width+")<3 && Math.abs(c.getBoundingClientRect().height*devicePixelRatio-"+ctrl.Bounds.Height+")<3")=="true","reflow "+z);
     Log("scale "+z+" correct "+ctrl.Bounds.Width+"x"+ctrl.Bounds.Height);
    }
    ctrl.ShouldDetectMonitorScaleChanges=true;
    Set(prefs,"beamSpeed",150);Set(prefs,"beamThickness",150);Set(prefs,"activityColor","aurora");
    TypeOf("PanelPrefs").GetField("Version",all).SetValue(null,1);
    Set(box,"light",true);Require(!Tick(box),"preferences");
    await Task.Delay(360);
    Require(await Js("c.dataset.speed==='150'&&c.dataset.thickness==='150'&&c.dataset.palette==='aurora'")=="true","changed palette");
    await Capture("beam-light");
    Require(!Tick(box,false),"end");await Task.Delay(810);Tick(box,false);
    Require(!(bool)Get(owner,"Visible")&&!ctrl.IsVisible,"idle after fade");
    Require(!Tick(box),"reopen");await Task.Delay(350);
    Require((bool)Get(owner,"Visible")&&ctrl.IsVisible,"no resume");
    if(await Js("c.localName==='canvas'")=="true"){
     await Js("c.getContext('webgl').getExtension('WEBGL_lose_context')?.loseContext()");
     await Task.Delay(320);
     Require(await Js("c.localName==='svg'&&!!c.querySelector('path')")=="true","SVG fallback");
     Set(box,"light",false);Set(box,"fill",Color.FromArgb(54,54,54));Set(box,"accent",Color.White);
     Set(prefs,"activityColor","chatgpt");TypeOf("PanelPrefs").GetField("Version",all).SetValue(null,2);
     Tick(box);await Task.Delay(230);
     Require(await Js("c.dataset.palette==='chatgpt' && Math.min(...c.querySelectorAll('stop')[1].getAttribute('stop-color').match(/[0-9]+/g).map(Number))>=185")=="true","SVG theme binding");
     await Capture("beam-svg");
     await WorkingQuota(prefs,box);
    }
    Tick(box,true,false);
    Require(!(bool)Get(owner,"Visible")&&!ctrl.IsVisible,"native popup priority");
    await QuotaChecks(prefs,h);
    Set(prefs,"motion",false);Tick(box);
    Require(!(bool)Get(owner,"Visible"),"reduced motion");
    Require(!form.Visible,"revealed hidden form");
    Log("PASS embedded, hollow, no input interception, fade, preferences and fallback. Foreground unchanged="+(began==GetForegroundWindow()));
    owner.Dispose();owner=null;page=null;
    await SidebarChecks(form);
    rc=0;
   }catch(Exception e){Log("FAIL "+e.GetBaseException().Message);}
   finally{if(owner!=null)owner.Dispose();Application.ExitThread();}
  }
 }
 [STAThread]static int Main(){
  code=Assembly.LoadFrom(Path.Combine(Directory.GetCurrentDirectory(),"CodexMeterBar.exe"));
  bool started=false;Application.Idle+=async(s,e)=>{if(started)return;started=true;await Run();};
  var stop=new Timer{Interval=41000};stop.Tick+=(s,e)=>{Log("timeout");Application.ExitThread();};stop.Start();Application.Run();stop.Dispose();return rc;
 }
}

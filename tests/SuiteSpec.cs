using System;
using System.Reflection;
using System.Diagnostics;
using System.IO;
using System.Threading.Tasks;
using System.Windows.Forms;
using System.Linq;
using System.Text;
using System.Drawing;
using System.Security.Cryptography;
using System.Web.Script.Serialization;
using Microsoft.Web.WebView2.Core;
class SuiteSpec {
 static Assembly lib;
 static BindingFlags flags=BindingFlags.Public|BindingFlags.NonPublic|BindingFlags.Static|BindingFlags.Instance;
 static Type T(string n){return lib.GetType(n,true);}
 static object New(string type,params object[] args){return Activator.CreateInstance(T(type),flags&~BindingFlags.Static,null,args,null);}
 static object Get(object o,string n){var f=o.GetType().GetField(n,flags);return f!=null?f.GetValue(o):o.GetType().GetProperty(n,flags).GetValue(o,null);}
 static void Set(object o,string n,object v){var f=o.GetType().GetField(n,flags);if(f!=null)f.SetValue(o,v);else o.GetType().GetProperty(n,flags).SetValue(o,v,null);}
 static IDisposable panel;
 static CoreWebView2 Web {get{return (CoreWebView2)Get(panel,"View");}}
 static void Log(string s){File.AppendAllText("suite-check.txt",s+Environment.NewLine,new UTF8Encoding(false));}
 static int exit=10;
 static async Task<string> Js(string query){
  return await Web.ExecuteScriptAsync("(()=>{const s=document.getElementById('pt-page').shadowRoot;const t=document.querySelector('.pt-workspace')?.shadowRoot;const tag=(r,n)=>r?.querySelector('[data-testid=\"'+n+'\"]');const a=n=>tag(s,n),b=n=>tag(t,n);return ("+query+");})()");
 }
 static async Task Wait(string expression,string hint){
  for(int i=0;i<165;i++){
   if((bool)Get(panel,"Failed"))throw new Exception("engine failure "+hint+" "+Get(panel,"Problem"));
   if((bool)Get(panel,"IsReady")&&await Js(expression)=="true")return;
   await Task.Delay(42);
  }
  Log("snapshot "+await Js("JSON.stringify({notice:document.getElementById('notice').innerText?.slice(0,100),tool:t?.textContent?.slice(0,125),panel:s.querySelector('.pt-page')?.innerText.slice(0,170)})"));
  throw new Exception("timeout "+hint);
 }
 static async Task Shot(string name){
  await Task.Delay(260);
  using(var fs=File.Create(name+".png"))await Web.CapturePreviewAsync(CoreWebView2CapturePreviewImageFormat.Png,fs);
 }
 static async Task Tool(string id,string content){
  await Js("a('pt-tools').click()");
  await Wait("!!b('pt-tool-"+id+"')","tool "+id);
  await Js("b('pt-tool-"+id+"').click()");
  await Wait("!!b('pt-dismiss')&&t.textContent.includes('"+content+"')",id+" body");
  if(id=="monitor")await MonitorPaint(false);
  if(id=="draft")await Wait("!!b('pt-draft-text')&&!!b('pt-enhance-open')&&!b('pt-enhance-preview')","draft editor and explicit local preview entry");
  await Shot("panel-"+id);
  await Js("b('pt-dismiss').click()");
  await Wait("document.querySelector('.pt-workspace').hidden","dismiss");
  Log("passed "+id);
 }
 static async Task ViewFile(string name,string expected){
  var worker=Get(panel,"suiteWorker");string sample=Path.Combine(Environment.GetEnvironmentVariable("CODEX_HOME"),name);
  if(!File.Exists(sample)||Path.GetDirectoryName(Path.GetDirectoryName(sample))!=Directory.GetCurrentDirectory())throw new Exception("missing test file");
  await Js("(()=>{window.peekTest='';window.chrome.webview.addEventListener('message',function read(e){if(e.data?.ticket!=='test-file')return;window.chrome.webview.removeEventListener('message',read);window.peekTest=e.data?.ok?'ok':'error';if(e.data?.ok)globalThis.__ptSuite.open('files',{result:e.data.result})});return true})()");
  var data=new JavaScriptSerializer().Serialize(new{ticket="test-file",op="peek",body="{}",selected=sample});
  worker.GetType().GetMethod("Query",flags).Invoke(worker,new object[]{Convert.ToBase64String(Encoding.UTF8.GetBytes(data))});
  await Wait("window.peekTest==='ok'&&(t?.textContent.includes('"+expected+"')||t?.querySelector('.pt-clean-html')?.shadowRoot?.textContent.includes('"+expected+"'))",name);
 }
 static async Task SearchFor(string term,bool found){
  await SetValue("b('pt-fulltext-input')",term);
  await Wait("!b('pt-fulltext-submit').disabled&&!b('pt-search-result')&&!b('pt-search-count')","changing a query clears the previous search");
  await Js("b('pt-fulltext-submit').click()");
  await Wait("!!b('pt-search-count')&&!b('pt-fulltext-submit').disabled&&"+(found?"!!b('pt-search-result')":"!b('pt-search-result')&&b('pt-search-count').textContent.includes('命中 0 轮')"),"completed synthetic search");
 }
 static async Task SearchScope(string id,bool active){
  var control="b('pt-search-"+id+"')";
  await Js(control+".click()");
  await Wait(control+".checked==="+(active?"true":"false")+"&&!b('pt-search-count')&&!b('pt-search-result')&&!b('pt-search-next')","discard matches after changing "+id);
 }
 static async Task ExportPreview(){
  const string unavailable="!b('pt-export-text')&&b('pt-export-copy')?.disabled&&b('pt-export-save')?.disabled";
  const string ready="!!b('pt-export-text')&&!b('pt-export-copy').disabled&&!b('pt-export-save').disabled";
  // Only ask for a preview of the synthetic transcript. Never invoke copy,
  // save, branch creation, client navigation, or a native file picker.
  await Js("b('pt-export-open').click()");
  await Wait("!!b('pt-export-panel')&&['progress','tools','stats'].every(k=>b('pt-export-'+k)?.checked===false)&&"+unavailable,"no automatic export");
  await Js("b('pt-export-preview').click()");
  await Wait(ready,"default Markdown preview");
  const string payload=@"(()=>{
   const txt=b('pt-export-text').textContent;
   return txt.includes('比较两种实现的运行时间')&&txt.includes('两组数据可以直接比较')&&txt.includes('把结果按模型整理')&&
    !/SAMPLE-ACTION-204|Write-Output|TEST-ACCOUNT-NOT-FOR-DISPLAY|fixture-only/.test(txt)&&
    txt.includes('已核对两组输入')===b('pt-export-progress').checked&&
    txt.includes('### 工具摘要')===b('pt-export-tools').checked&&txt.includes('### 本轮统计')===b('pt-export-stats').checked;
  })()";
  if(await Js(payload)!="true")throw new Exception("unexpected default export content");
  foreach(string id in new[]{"progress","tools","stats"}){
   await Js("b('pt-export-"+id+"').click()");
   await Wait("b('pt-export-"+id+"').checked&&"+unavailable,"invalidate stale preview "+id);
   await Js("b('pt-export-preview').click()");
   await Wait(ready,"explicitly regenerate "+id);
   if(await Js(payload)!="true")throw new Exception("export option content mismatch "+id);
  }
  await Shot("conversation-export-preview");
  await Js("b('pt-export-close').click()");
  await Wait("!b('pt-export-panel')&&!!b('pt-export-open')","close Markdown preview");
  Log("Conversation export default + progress, tool summaries and statistics; stale output invalidated and raw commands excluded PASS");
 }
 static async Task PublicPlan(bool first){
  await Wait("!!b('pt-turn-plan')&&!!b('pt-turn-plan-toggle')","public plan for selected turn");
  if(await Js("b('pt-turn-plan').open")!="true")await Js("b('pt-turn-plan-toggle').click()");
  await Wait("b('pt-turn-plan').open&&!b('pt-plan-auto').checked&&b('pt-plan-bilingual').checked&&!!b('pt-plan-translate')&&!b('pt-plan-translation')","translation is opt-in for public tasks");
  const string rows="Array.from(t.querySelectorAll('[data-testid=pt-plan-original]')).map(x=>x.textContent.trim()).join('|')";
  string expected=first?"Review the input files|Compare both results":"提取用量记录|按模型汇总|复核对照表";
  await Wait(rows+"==='"+expected+"'&&!b('pt-turn-plan').textContent.includes('SAMPLE-ACTION-204')","selected plan without another turn or command text");
  if(first&&!String.IsNullOrEmpty(Environment.GetEnvironmentVariable("PT_LANGUAGE_ROOT"))){
   await Wait("b('pt-plan-target').value==='zh-CN'&&!b('pt-plan-translate').disabled","offline plan translation ready");
   await Js("b('pt-plan-translate').click()");
   await Wait("!b('pt-plan-error')&&t.querySelectorAll('[data-testid=pt-plan-translation]').length===2&&Array.from(t.querySelectorAll('[data-testid=pt-plan-translation]')).every(e=>/[一-龥]/.test(e.textContent))&&"+rows+"==='"+expected+"'","offline bilingual public plan, original retained");
   await Shot("turn-plan-bilingual");
  }
  await Js("b('pt-turn-plan-toggle').click()");
  await Wait("!b('pt-turn-plan').open","collapse selected plan");
 }
 static async Task ReaderTrace(bool latest){
  const string beforeReply=@"(()=>{
   const time=b('pt-turn-timing'),tools=b('pt-tool-details'),first=t.querySelector('.pt-reply');
   return time?.tagName==='BUTTON'&&tools?.tagName==='BUTTON'&&!!first&&
    !!(time.compareDocumentPosition(first)&Node.DOCUMENT_POSITION_FOLLOWING)&&
    !!(tools.compareDocumentPosition(first)&Node.DOCUMENT_POSITION_FOLLOWING)&&
    t.querySelectorAll('[data-testid=pt-turn-timing]').length===1&&
    b('pt-latest-progress')?.textContent.includes('最近一轮 · 第 2 轮');
  })()";
  const string opened="['pt-turn-timing','pt-tool-details'].every(k=>b(k)?.getAttribute('aria-expanded')==='true')&&t.querySelectorAll('[data-testid=pt-turn-trace]').length===1";
  const string closed="['pt-turn-timing','pt-tool-details'].every(k=>b(k)?.getAttribute('aria-expanded')==='false')&&!b('pt-turn-trace')";
  const string privateTrace="!/Write-Output|SAMPLE-ACTION-204|example-action|turn_id/.test(b('pt-turn-trace').textContent)";
  await Wait(beforeReply,"one timing control before the reply and a separate latest-turn indicator");
  if(latest){
   const string running="b('pt-turn-timing').disabled&&b('pt-tool-details').disabled&&b('pt-turn-trace')?.querySelectorAll('[data-testid=pt-trace-item][data-status=running]').length===1";
   await Wait(opened+"&&"+running+"&&"+privateTrace,"working tool remains expanded");
   await Wait("b('pt-turn-trace').querySelectorAll('[data-testid=pt-trace-item]').length===2&&b('pt-turn-trace').querySelector('[data-testid=pt-trace-item][data-status=unknown]')?.textContent.includes('状态未记录')&&!b('pt-turn-trace').textContent.includes('unconfirmed-plan')","unacknowledged request is neither running nor complete");
   await Js("(()=>{b('pt-turn-timing').click();b('pt-tool-details').click()})()");
   await Wait(opened+"&&"+running,"working trace cannot be collapsed");
   await Wait("!!b('agy-progress-tools-toggle')&&b('pt-latest-progress').contains(b('agy-progress-tools-toggle'))","recent activity disclosure");
   if(await Js("b('agy-progress-tools-toggle').getAttribute('aria-expanded')==='false'")=="true")await Js("b('agy-progress-tools-toggle').click()");
   await Wait("b('agy-progress-tools-toggle').getAttribute('aria-expanded')==='true'&&b('agy-progress-activity')?.querySelectorAll('.pt-trail-node[data-status=running]').length===1&&b('pt-latest-progress').contains(b('agy-progress-activity'))","open latest independent activity trail");
   await Js("b('agy-progress-tools-toggle').click()");
   await Wait("!b('agy-progress-activity')&&"+opened,"latest toggle leaves the selected running trace expanded");
   return;
  }
  const string answerOnce="t.textContent.split('两组数据可以直接比较').length===2";
  await Wait(closed+"&&"+answerOnce+"&&!b('pt-turn-timing').disabled&&!b('pt-tool-details').disabled","completed tools initially folded and one answer");
  await Js("b('pt-turn-timing').click()");
  await Wait(opened+"&&"+privateTrace+"&&"+answerOnce+"&&b('pt-turn-trace').querySelectorAll('[data-testid=pt-trace-item][data-status=complete]').length===2","timing opens both recorded steps without repeating the reply");
  await Wait("b('pt-turn-trace').querySelectorAll('[data-testid=pt-trace-item]').length===2","started and completed receipts are not duplicate tool calls");
  await Js("b('pt-turn-tools').scrollIntoView({block:'center',behavior:'instant'})");
  await Shot("reader-turn-timing");
  await Js("b('pt-tool-details').click()");
  await Wait(closed+"&&"+answerOnce,"tool count collapses the same trace");
  await Js("b('pt-tool-details').click()");
  await Wait(opened+"&&"+privateTrace,"tool count reopens");
  await Js("b('pt-turn-timing').click()");
  await Wait(closed+"&&"+answerOnce,"timing collapses the same trace");
  Log("Selected timing and tool count share one public trace, protected while running; latest activity remains independent PASS");
 }
 static async Task SearchAndConversation(){
  await Js("a('pt-find').click()");
  await Wait("!!b('pt-fulltext-input')&&b('pt-fulltext-submit').disabled&&!b('pt-search-current').checked&&!b('pt-search-commands').checked","empty global search");
  await SearchFor("按模型",true);
  await SearchScope("archived",true);
  await SearchScope("archived",false);
  await SearchFor("按模型",true);
  await SearchScope("current",true);
  await SearchFor("按模型",true);
  await Js("b('pt-fulltext-clear').click()");
  await Wait("b('pt-fulltext-input').value===''&&!b('pt-search-result')&&!b('pt-search-count')&&b('pt-fulltext-submit').disabled&&b('pt-search-current').checked","clear search without dropping scope");
  await SearchFor("按模型",true);
  await Wait("b('pt-search-result').querySelector('mark')?.textContent==='按模型'&&b('pt-search-result').textContent.includes('第 2 轮')","second-turn search marker");
  await Js("b('pt-search-result').click()");
  await Wait("b('pt-search-hit')?.querySelector('mark')?.textContent==='按模型'&&t.textContent.includes('按模型整理')&&!!b('pt-agy-progress')&&b('pt-turn-1').classList.contains('selected')","jump to exact message");
  await Wait("b('pt-fork-turn')?.disabled&&!b('pt-prev-turn').disabled","unfinished reply cannot fork");
  await ReaderTrace(true);
  await PublicPlan(false);
  await ExportPreview();
  await Js("b('pt-turn-0').click()");
  await Wait("t.textContent.includes('两组数据可以直接比较')&&b('pt-prev-turn')?.disabled&&!b('pt-search-hit')&&b('pt-fork-turn')?.disabled===false","completed first reply supports forking without an earlier turn");
  await ReaderTrace(false);
  await PublicPlan(true);
  await Js("b('pt-edit-message').click()");
  await Wait("b('pt-in-place-editor')?.value.includes('比较两种实现的运行时间')&&!!b('pt-edit-continue')","first question draft");
  await Js("b('pt-edit-continue').click()");
  await Wait("b('pt-draft-text')?.value.includes('比较两种实现的运行时间')&&!Array.from(t.querySelectorAll('button')).some(e=>e.textContent.includes('从提问前创建分支')&&!e.disabled)","first question has no previous reply to branch from");
  await Js("b('pt-dismiss').click()");
  await Js("a('pt-find').click()");
  await Wait("!!b('pt-search-commands')&&!b('pt-search-commands').checked","command search not enabled globally");
  await SearchFor("SAMPLE-ACTION-204",false);
  await SearchScope("commands",true);
  await SearchFor("SAMPLE-ACTION-204",true);
  await Wait("b('pt-search-result').textContent.includes('命令')&&b('pt-search-result').textContent.includes('第 1 轮')","matched command in first turn");
  await Js("b('pt-search-result').click()");
  await Wait("b('pt-tool-details')?.getAttribute('aria-expanded')==='true'&&b('pt-tool-hit')?.querySelector('mark')?.textContent==='SAMPLE-ACTION-204'&&b('pt-turn-0')?.classList.contains('selected')&&!__ptSuite.options().searchCommands","jump to exact command without global opt-in");
  await Wait("b('pt-turn-timing').getAttribute('aria-expanded')==='true'&&b('pt-turn-trace').contains(b('pt-tool-hit'))&&!b('pt-turn-trace').textContent.includes('Write-Output')","only requested command marker in expanded trail");
  await Shot("conversation-command-match");
  await Js("b('pt-dismiss').click()");
  Log("Search scopes, clear, exact message/command jumps and completed vs unfinished branching state PASS");
 }
 static async Task PreviewZoom(string selector){
  // Measure a rendered row, not the viewport: the scroller itself is fixed.
  string row="t.querySelector('"+selector+"')";
  const string zoom="(b('pt-preview-zoom-value')?.textContent||b('pt-preview-zoom-value')?.value||'').trim()";
  await Wait(zoom+"==='100%'&&"+row+"?.getBoundingClientRect().height>0","initial zoom "+selector);
  await Js("window.__unscaledRow="+row+".getBoundingClientRect().height");
  foreach(string change in new[]{"in","out"}){
   bool larger=change=="in";
   await Js("b('pt-preview-zoom-"+change+"').click()");
   await Wait(zoom+"==='"+(larger?"115%":"85%")+"'&&"+row+".getBoundingClientRect().height"+(larger?">1.05":"<0.95")+"*window.__unscaledRow","scale actual content "+selector+" "+change);
   await Js("b('pt-preview-zoom-reset').click()");
   await Wait(zoom+"==='100%'&&Math.abs("+row+".getBoundingClientRect().height-window.__unscaledRow)<=1","restore actual document scale "+selector);
  }
 }
 static double Linear(double value){
  value/=255d;
  return value<=.04045?value/12.92:Math.Pow((value+.055)/1.055,2.4);
 }
 static double Luminance(Color color){
  return .2126*Linear(color.R)+.7152*Linear(color.G)+.0722*Linear(color.B);
 }
 static double Ratio(double a,double b){
  return (Math.Max(a,b)+.05)/(Math.Min(a,b)+.05);
 }
 static double DocumentContrast(Bitmap image,double[] row,int index){
  // DOM Range coordinates are CSS pixels, whereas CapturePreview returns the
  // physical WebView surface. Use the actual raster size at this DPI.
  double sx=image.Width/row[4],sy=image.Height/row[5];
  int l=(int)Math.Floor(row[0]*sx),r=(int)Math.Ceiling(row[2]*sx),
      top=(int)Math.Floor(row[1]*sy),bottom=(int)Math.Ceiling(row[3]*sy);
  if(l<0||top<0||r>image.Width||bottom>image.Height||r-l<12||bottom-top<5)
   throw new Exception("DOCX visible text range missing "+index);
  var pixels=new System.Collections.Generic.Dictionary<int,int>();
  for(int y=top;y<bottom;y++)for(int x=l;x<r;x++){
   int key=image.GetPixel(x,y).ToArgb(),count;
   pixels.TryGetValue(key,out count);pixels[key]=count+1;
  }
  // The page can have transparent parents or its own paper fill. Sample
  // the dominant raster color behind each individual line instead of
  // assuming that a theme variable is the effective document background.
  var paper=Color.FromArgb(pixels.OrderByDescending(pair=>pair.Value).First().Key);
  var ink=Color.FromArgb((int)row[6],(int)row[7],(int)row[8]);
  double bg=Luminance(paper),contrast=Ratio(bg,Luminance(ink));
  int legible=pixels.Where(pair=>Ratio(bg,Luminance(Color.FromArgb(pair.Key)))>=4.5).Sum(pair=>pair.Value);
  if(contrast<4.5||legible<Math.Max(8,(r-l)*(bottom-top)/200))
   throw new Exception("DOCX text "+index+" foreground "+ink.Name+" background "+paper.Name+" contrast "+contrast.ToString("F2")+" painted "+legible);
  return contrast;
 }
 static async Task DocumentThemes(){
  // Only read the Word preview's actual glyph runs. Its outline contains
  // the same titles and was readable even when the document itself was not.
  const string runs=@"(()=>{
   const scope=b('pt-doc-content'),walk=document.createTreeWalker(scope,NodeFilter.SHOW_TEXT),nodes=[];
   for(let n=walk.nextNode();n;n=walk.nextNode())if(n.nodeValue.trim())nodes.push(n);
   const canvas=document.createElement('canvas');canvas.width=canvas.height=1;
   const ctx=canvas.getContext('2d',{willReadFrequently:true});
   return ['Preview overview','Document preview test','Sample details','Only fictional content.'].map(text=>{
    const node=nodes.find(n=>n.nodeValue.trim()===text);
    if(!node)return null;
    const range=document.createRange();range.selectNodeContents(node);
    const rect=range.getBoundingClientRect(),style=getComputedStyle(node.parentElement);
    ctx.clearRect(0,0,1,1);ctx.fillStyle=style.webkitTextFillColor||style.color;ctx.fillRect(0,0,1,1);
    const rgb=ctx.getImageData(0,0,1,1).data;
    return [rect.left,rect.top,rect.right,rect.bottom,innerWidth,innerHeight,rgb[0],rgb[1],rgb[2]];
   });
  })()";
  bool previousLight=await Js("document.documentElement.style.colorScheme==='light'")=="true";
  var json=new JavaScriptSerializer();
  try{
   foreach(bool light in new[]{false,true}){
    string theme=light?"light":"dark";
    Web.PostWebMessageAsJson(json.Serialize(new{type="theme",light}));
    await Wait("document.documentElement.style.colorScheme==='"+theme+"'&&document.documentElement.classList.contains('dark')==="+(light?"false":"true")+"&&!!b('pt-doc-outline')&&!!b('pt-doc-content')","DOCX "+theme+" theme");
    await Task.Delay(260);
    var boxes=json.Deserialize<double[][]>(await Js(runs));
    if(boxes==null||boxes.Length!=4||boxes.Any(row=>row==null||row.Length!=9))throw new Exception("missing DOCX title or body runs");
    using(var capture=new MemoryStream()){
     await Web.CapturePreviewAsync(CoreWebView2CapturePreviewImageFormat.Png,capture);
     File.WriteAllBytes(light?"docx-outline-light.png":"docx-outline.png",capture.ToArray());
     capture.Position=0;
     using(var image=new Bitmap(capture)){
      var ratios=boxes.Select((row,i)=>DocumentContrast(image,row,i).ToString("F2")).ToArray();
      Log("DOCX "+theme+" title and body painted contrast PASS "+String.Join(" / ",ratios));
     }
    }
   }
  }finally{Web.PostWebMessageAsJson(json.Serialize(new{type="theme",light=previousLight}));}
  await Wait("document.documentElement.style.colorScheme==='"+(previousLight?"light":"dark")+"'&&document.documentElement.classList.contains('dark')==="+(previousLight?"false":"true")+"&&!!b('pt-doc-outline')","restore preview theme and outline");
 }
 static async Task DocumentOutline(){
  await Wait("!!b('pt-doc-outline-toggle')&&!b('pt-doc-outline-toggle').disabled","headings recognized");
  if(await Js("!!b('pt-doc-outline')?.getClientRects().length")!="true")await Js("b('pt-doc-outline-toggle').click()");
  await Wait("(()=>{const e=b('pt-doc-outline');return e?.getClientRects().length>0&&Array.from(e.querySelectorAll('button')).map(x=>x.textContent.trim()).join('|')==='Preview overview|Sample details'})()","only structured headings in document order");
  await DocumentThemes();
  await Js("b('pt-doc-outline').querySelectorAll('button')[1].click()");
  await Wait("!!t.querySelector('.pt-office-page')&&t.querySelector('.pt-office-page').textContent.includes('Only fictional content.')","outline keeps current document");
  if(await Js("!!b('pt-doc-outline')?.getClientRects().length")=="true")await Js("b('pt-doc-outline-toggle').click()");
  await Wait("!b('pt-doc-outline')?.getClientRects().length","dismiss outline");
  await SetValue("b('pt-doc-find')","Document preview test");
  await Js("b('pt-doc-find-next').click()");
  await Wait("/1\\s*\\/\\s*1/.test(t.textContent)","document paragraph search");
  Log("DOCX and table content zoom, exact reset, heading outline and in-document search PASS");
 }
 static async Task Interact(){
  await Js("globalThis.__ptSuite.open('devices')");
  await Wait("!!b('pt-refresh-devices')","manual scan control");
  await Js("b('pt-refresh-devices').click()");
  await Wait("t.textContent.includes('设备 BBBBB')","device list fixture");
  await Shot("two-devices");
  await Js("Array.from(t.querySelectorAll('button')).find(n=>n.innerText.includes('合并至概览')).click()");
  await Wait("!!a('agy-overview-device-filter')","device filter");
  await Js("b('pt-dismiss').click()");
  await Js("a('agy-overview-device-filter').click()");
  await Wait("!!Array.from(s.querySelectorAll(':popover-open button[role=option]')).find(n=>n.innerText.includes('BBBBB'))","peer filter option");
  await Js("Array.from(s.querySelectorAll(':popover-open button[role=option]')).find(n=>n.innerText.includes('BBBBB')).click()");
  await Wait("a('agy-overview-cache-hit')?.textContent.includes('50')","isolated peer 50 percent");
  await Wait("a('agy-model-statistics')?.textContent.toLowerCase().includes('gemini-carbon')","peer model safe canonical label");
  await Shot("filtered-peer");
  await Js("a('agy-tab-4').click()");
  await Wait("s.querySelector('.pt-content:not([hidden])')?.textContent.toLowerCase().includes('gemini-carbon')","imported model reaches pricing");
  await Js("Array.from(s.querySelectorAll('.pt-content:not([hidden]) button')).find(el=>el.innerText.includes('含 API 优惠')).click()");
  await Wait("__ptSuite.options().pricingMode==='promo'&&globalThis.localRange==='today'","real price tab to promo");
  await Js("Array.from(s.querySelectorAll('.pt-content:not([hidden]) button')).find(el=>el.innerText.includes('正式标准价')).click()");
  await Wait("__ptSuite.options().pricingMode==='standard'&&globalThis.localRange==='today'","real price tab to standard");
  Log("imported AGY model and actual price mode switch PASS");
  await Shot("peer-prices");
  await Js("a('agy-tab-0').click()");
  await Wait("!!a('agy-overview-device-filter')","return to merged overview");
  await Js("globalThis.__ptSuite.open('devices')");
  await Wait("!!Array.from(t.querySelectorAll('button')).find(n=>n.innerText.includes('暂停合并'))","pause merge");
  await Js("Array.from(t.querySelectorAll('button')).find(n=>n.innerText.includes('暂停合并')).click()");
  await Wait("!a('agy-overview-device-filter')&&a('agy-overview-cache-hit')?.textContent.includes('75')","local-only 75 percent");
  await Js("b('pt-dismiss').click()");
  Log("multi-device toggle, filter 50%, local 75% restored PASS");
  await Js("a('agy-range').click()");
  await Wait("!!a('agy-range-custom')","custom option");
  await Js("a('agy-range-custom').click()");
  await Wait("!!a('agy-date-range')","date control");
  await Js("a('agy-date-range').click()");
  await Wait("a('agy-date-range-popup')?.matches(':popover-open')&&s.querySelectorAll('.pt-calendar-day-button').length>=28","AGY calendar popup");
  await Shot("calendar");
  await Js("s.querySelectorAll('.pt-calendar-day-button:not(:disabled)')[1].click()");
  await Task.Delay(70);
  await Js("s.querySelectorAll('.pt-calendar-day-button:not(:disabled)')[3].click()");
  await Wait("!a('agy-date-range-popup')?.matches(':popover-open')","complete date range");
  await Js("a('agy-range').click()");
  await Wait("!!a('agy-range-today')","today option");
  await Js("a('agy-range-today').click()");
  await Wait("!!a('agy-overview-cache-hit')","today restored");
  Log("original AGY date picker, two dates and restore PASS");
  await SearchAndConversation();
  await ViewFile("sample.csv","Sample-1");
  await PreviewZoom(".pt-sheet tbody tr");
  await Js("b('pt-file-title').dispatchEvent(new MouseEvent('contextmenu',{bubbles:true,clientX:435,clientY:166}))");
  await Wait("b('pt-file-menu')?.matches(':popover-open')&&b('pt-file-menu').textContent.includes('打开方式')","document menu");
  await Js("b('pt-file-menu').hidePopover()");
  await Js("b('pt-sheet-next').click()");
  await Wait("t.textContent.includes('Sample-75')","sheet pagination");
  await Shot("csv-page-two");
  await Js("b('pt-sheet-prev').click()");
  await Wait("t.querySelector('.pt-sheet')?.textContent.includes('Sample-1')&&!t.querySelector('.pt-sheet').textContent.includes('Sample-75')","sheet previous page");
  await SetValue("b('pt-sheet-query')","Sample-73");
  await Js("b('pt-sheet-search').click()");
  await Wait("b('pt-sheet-cell')&&t.querySelector('.pt-sheet')?.textContent.includes('Sample-73')&&!t.querySelector('.pt-sheet').textContent.includes('Sample-1')","sheet filtered to synthetic row");
  await Js("Array.from(t.querySelectorAll('[data-testid=pt-sheet-cell]')).find(e=>e.textContent.trim()==='Sample-73').click()");
  await Wait("!!b('pt-preview-quote')&&!b('pt-preview-quote').disabled","selected cell is quotable");
  await Js("b('pt-preview-quote').click()");
  await Wait("b('pt-draft-text')?.value.includes('Sample-73')&&!b('pt-draft-text').value.includes('Sample-75')","selected cell quoted into a local draft only");
  await Js("b('pt-dismiss').click()");
  await ViewFile("sample.docx","Document preview test");
  await PreviewZoom("[data-testid=pt-doc-content]");
  await DocumentOutline();
  await Shot("docx-rendered");
  await Js("b('pt-dismiss').click()");
  await Js("globalThis.__ptSuite.open('files',{result:{kind:'html',name:'example.html',text:'<h1>Local page</h1><script>window.exposed=1</script><iframe></iframe><img src=bad alt=demo>'}})");
  await Wait("t.querySelector('.pt-clean-html')?.shadowRoot?.textContent.includes('Local page')&&!window.exposed&&!t.querySelector('.pt-clean-html').shadowRoot.querySelector('script,iframe,img')","inert HTML");
  await Js("b('pt-dismiss').click()");
  await ViewFile("preview.html","Local resource example");
  await Wait("(()=>{const x=t.querySelector('.pt-clean-html')?.shadowRoot;return x?.querySelector('img')?.naturalWidth===1&&x.querySelectorAll('img').length===1&&!window.exposed&&getComputedStyle(x.querySelector('h2')).color==='rgb(31, 107, 210)'})()","local CSS image and network guard");
  await Shot("local-resources");
  await Js("b('pt-dismiss').click()");
  Log("search -> message, turn selection, paginated sheet, DOCX render and static HTML PASS");
 }
 static async Task SetValue(string selector,string value,string kind="HTMLInputElement"){
  await Js("(()=>{const el="+selector+";Object.getOwnPropertyDescriptor("+kind+".prototype,'value').set.call(el,"+new JavaScriptSerializer().Serialize(value)+");el.dispatchEvent(new Event('input',{bubbles:true}));return true})()");
  await Task.Delay(50);
 }
 static async Task Toggle(string key,bool value){
  string button="a('agy-setting-row-"+key+"')?.querySelector('[role=switch]')";
  await Wait("!!"+button,"setting "+key);
  if((await Js("!!globalThis.__ptSuite.options()."+key))!=(value?"true":"false"))await Js(button+".click()");
  await Wait("globalThis.__ptSuite.options()."+key+"==="+(value?"true":"false"),key+" toggle");
 }
 static async Task HaloChoice(string control,string key,object value){
  await Wait("!!a('"+control+"')&&!s.querySelector(':popover-open')","palette menu ready "+control);
  await Js("a('"+control+"').click()");
  await Wait("!!a('"+control+"-"+value+"')","preference option "+value);
  await Js("a('"+control+"-"+value+"').click()");
  await Wait("__ptSuite.options()."+key+"==="+new JavaScriptSerializer().Serialize(value)+"&&!s.querySelector(':popover-open')","applied "+key+" "+value);
 }
 static async Task HaloControls(){
  const string window="agy-composer-halo-window",tone="agy-halo-tone-select";
  const string children="a('agy-setting-row-composerQuotaHalo')?.dataset.quotaWindows==='dual'&&!!a('agy-composer-halo-window')&&!!a('agy-halo-tone-select')";
  const string isolated="!__ptSuite.options().composerQuota&&!__ptSuite.options().contextRing&&__ptSuite.options().quotaWindow==='auto'";
  await Wait(children+"&&__ptSuite.options().composerQuotaHalo===true&&__ptSuite.options().haloWindow==='auto'&&__ptSuite.options().haloTone==='semantic'&&"+isolated,"idle halo defaults and independent popup preferences");
  await HaloChoice(window,"haloWindow","week");
  await HaloChoice(tone,"haloTone","monochrome");
  await Wait("__ptSuite.options().haloWindow==='week'&&"+isolated,"tone does not change period or inline metrics");
  await Toggle("composerQuotaHalo",false);
  await Wait("!a('agy-composer-halo-window')&&!a('agy-halo-tone-select')&&"+isolated,"hide inactive halo options");
  await Toggle("composerQuotaHalo",true);
  await Wait(children+"&&__ptSuite.options().haloWindow==='week'&&__ptSuite.options().haloTone==='monochrome'","remember independent halo settings");
  await HaloChoice(window,"haloWindow","short");
  await HaloChoice(window,"haloWindow","auto");
  await HaloChoice(tone,"haloTone","semantic");
  await Wait("__ptSuite.options().activityColor==='chatgpt'","idle palette does not modify work beam");
  await HaloChoice("pt-option-activityColor","activityColor","quota");
  await HaloChoice(tone,"haloTone","monochrome");
  await Toggle("composerQuotaHalo",false);
  await Wait("!!a('pt-beam-quota-window')&&!a('agy-halo-tone-select')&&!__ptSuite.options().composerQuotaHalo&&__ptSuite.options().activityColor==='quota'","working quota color still has a period while the idle halo is off");
  await HaloChoice("pt-beam-quota-window","haloWindow","week");
  await Toggle("composerQuotaHalo",true);
  await Wait(children+"&&__ptSuite.options().activityColor==='quota'&&__ptSuite.options().haloWindow==='week'&&__ptSuite.options().haloTone==='monochrome'&&"+isolated,"quota beam and idle halo share period but not palette");
  await HaloChoice(window,"haloWindow","auto");
  await HaloChoice(tone,"haloTone","semantic");
  await HaloChoice("pt-option-activityColor","activityColor","chatgpt");
  Log("Empty composer halo visibility, period, palette and independent detail indicators PASS");
 }
 static async Task MonitorPaint(bool light){
  // Inspect the final gradients, including the waiting row. A correctly
  // named setting or an unused custom property is insufficient.
  const string painted=@"(()=>{
   const light=__LIGHT__,monitor=t.querySelector('.pt-monitor'),native=__ptSuite.sidebarColors();
   if(!monitor||monitor.classList.contains('is-dark')===light||monitor.dataset.palette!=='chatgpt'||
      monitor.dataset.agySbPalette!=='accent'||monitor.dataset.agySbStyle!=='sweep')return false;
   const scale=light?[171,108,69,99,158]:[130,188,223,196,142];
   if(!Array.isArray(native)||native.length!==5||!native.every((p,i)=>p.length===4&&p[3]>0&&
     p.slice(0,3).every(v=>Math.abs(v*255-scale[i])<=1)))return false;
   const rows=Array.from(monitor.querySelectorAll('[data-testid=pt-chat-row][data-agy-sb-running=true]'));
   if(!['running','waiting'].every(state=>rows.some(row=>row.dataset.agySbState===state)))return false;
   const gradient=e=>{
    if(!e||!e.getClientRects().length)return false;
    const css=getComputedStyle(e),stops=Array.from(css.backgroundImage.matchAll(/rgba?\(([^)]+)\)/g),
      m=>m[1].match(/[\d.]+/g).map(Number)).filter(p=>p.length===3||p[3]>0);
    if(stops.length!==6||css.visibility==='hidden'||Number(css.opacity)===0)return false;
    return stops.every((p,i)=>{
     const x=i*4/5,a=Math.floor(x),b=Math.min(a+1,4),expected=scale[a]+(scale[b]-scale[a])*(x-a);
     return p.slice(0,3).every(c=>Math.abs(c-expected)<=2);
    });
   };
   return rows.every(row=>row.dataset.palette==='chatgpt'&&
     Array.from(row.querySelectorAll('.agy-sb-slide')).every(el=>getComputedStyle(el).filter==='none')&&
     gradient(row.querySelector('.agy-sb-plume'))&&gradient(row.querySelector('.agy-sb-edge')));
  })()";
  await Wait(painted.Replace("__LIGHT__",light?"true":"false"),"actual working and approval gradients "+(light?"light graphite":"dark silver"));
 }
 static void ApplyHostSpot(object spot){
  if(!(bool)T("CommunityPage").GetMethod("Layout",flags).Invoke(panel,new[]{spot}))throw new Exception("isolated monitor layout");
 }
 static async Task MonitorThemes(){
  // Drive the same native theme message as the application and restore its
  // original synthetic surface. No stored theme or accent is changed.
  var original=Get(panel,"area");var light=original.GetType().GetMethod("Copy",flags).Invoke(original,null);
  Set(light,"light",true);Set(light,"fill",Color.White);Set(light,"accent",Color.Empty);
  try{
   ApplyHostSpot(light);
   await MonitorPaint(true);
   await Shot("active-group-graphite");
  }finally{ApplyHostSpot(original);}
  await MonitorPaint(false);
  await Js("b('pt-dismiss').click()");
  await Wait("document.querySelector('.pt-workspace').hidden","close monitor before palette restoration check");
  await Js("globalThis.__ptSuite.open('monitor')");
  await MonitorPaint(false);
  Log("ChatGPT monitor gradients, running and approval silver/graphite, no amber override and no multicolor on reopen PASS");
 }
 static async Task SidebarAppearance(){
  const string defaults="__ptSuite.options().sidebarEffect==='sweep'&&__ptSuite.options().sidebarPalette==='chatgpt'&&__ptSuite.options().sidebarSpeed===100&&__ptSuite.options().activityColor==='chatgpt'";
  const string switched="a('agy-setting-row-sidebarRunningBeam')?.querySelector('[role=switch]')?.getAttribute('aria-checked')";
  await Wait(switched+"==='true'&&__ptSuite.options().sidebarRunningBeam===true&&"+defaults,"sidebar defaults enabled independently of the composer");
  await Toggle("sidebarRunningBeam",false);
  await Wait(switched+"==='false'&&JSON.parse(localStorage.ptPreferences).sidebarRunningBeamExplicit===true&&"+defaults,"explicit pause keeps sidebar preferences");
  await Toggle("sidebarRunningBeam",true);
  await HaloChoice("pt-option-sidebarPalette","sidebarPalette","gemini");
  await Js("globalThis.__ptSuite.open('monitor')");
  await Wait(@"(()=>{
   const plume=t.querySelector('.pt-monitor[data-agy-sb-palette=gemini] [data-agy-sb-state=running] .agy-sb-plume');
   return !!plume&&JSON.parse(localStorage.ptPreferences).sidebarPaletteExplicit===true&&
    Array.from(getComputedStyle(plume).backgroundImage.matchAll(/rgba?\(([^)]+)\)/g),m=>m[1].match(/[\d.]+/g).slice(0,3).map(Number))
     .some(rgb=>Math.max(...rgb)-Math.min(...rgb)>25);
  })()","explicit old multicolor palette paints a non-neutral gradient");
  await Js("b('pt-dismiss').click()");
  await Wait("document.querySelector('.pt-workspace').hidden","dismiss manually selected multicolor monitor");
  await HaloChoice("pt-option-sidebarEffect","sidebarEffect","pulse-inner");
  await HaloChoice("pt-option-sidebarPalette","sidebarPalette","aurora");
  await HaloChoice("pt-option-sidebarSpeed","sidebarSpeed",175);
  const string retained="__ptSuite.options().sidebarRunningBeam&&__ptSuite.options().sidebarEffect==='pulse-inner'&&__ptSuite.options().sidebarPalette==='aurora'&&__ptSuite.options().sidebarSpeed===175&&__ptSuite.options().activityColor==='chatgpt'";
  await Toggle("motion",false);
  await Wait("s.querySelector('.pt-page')?.dataset.motion==='false'&&"+retained,"global motion pauses without overwriting active-row animation");
  await Toggle("motion",true);
  await Wait("s.querySelector('.pt-page')?.dataset.motion==='true'&&"+retained,"resume after motion pause");
  await HaloChoice("pt-option-sidebarEffect","sidebarEffect","sweep");
  await HaloChoice("pt-option-sidebarPalette","sidebarPalette","chatgpt");
  await HaloChoice("pt-option-sidebarSpeed","sidebarSpeed",100);
  await Wait(defaults,"restore sidebar appearance before checking the live monitor");
  Log("Activity-row default, explicit pause, global motion pause/resume and independent palette/speed PASS");
 }
 static async Task DisabledRecovery(Form parent,object area,string key){
  const string switchOff="a('agy-setting-row-enabled')?.querySelector('[role=switch]')?.getAttribute('aria-checked')==='false'&&!__ptSuite.options().enabled";
  const string childPrefs="__ptSuite.options().activityColor==='quota'&&__ptSuite.options().preload===true&&__ptSuite.options().sidebarRunningBeam===false&&__ptSuite.options().sidebarPalette==='sync'&&__ptSuite.options().sidebarEffect==='pulse-outside'&&__ptSuite.options().sidebarSpeed===125";
  await Js("a('agy-tab-5').click()");
  await Wait("!!a('agy-settings-cat-beams')","open preferences for recovery");
  await Js("a('agy-settings-cat-beams').click()");
  await HaloChoice("pt-option-sidebarEffect","sidebarEffect","pulse-outside");
  await HaloChoice("pt-option-sidebarPalette","sidebarPalette","sync");
  await HaloChoice("pt-option-sidebarSpeed","sidebarSpeed",125);
  await Toggle("sidebarRunningBeam",false);
  await HaloChoice("pt-option-activityColor","activityColor","quota");
  await Js("a('agy-settings-cat-general').click()");
  await Wait("!!a('agy-setting-row-enabled')&&__ptSuite.options().enabled&&"+childPrefs,"power switch and child state before pause");
  await Toggle("enabled",false);
  await Wait(switchOff+"&&"+childPrefs+"&&JSON.parse(localStorage.ptPreferences).enabled===false","disabled state and retained preference");
  // Reopen with a copy of exactly the isolated renderer's accepted choices.
  // No installed preference files or user data are read or modified.
  var prefsType=T("PanelPrefs");var live=prefsType.GetField("Live",flags);var previous=live.GetValue(null);
  var paused=new JavaScriptSerializer().Deserialize(await Js("JSON.parse(localStorage.ptPreferences)"),prefsType);
  if(!(bool)prefsType.GetMethod("Valid",flags).Invoke(paused,null)||(bool)Get(paused,"enabled")||(string)Get(paused,"activityColor")!="quota")
   throw new Exception("disabled preferences do not round trip");
  if((bool)Get(paused,"sidebarRunningBeam")||!(bool)Get(paused,"sidebarRunningBeamExplicit")||!(bool)Get(paused,"sidebarPaletteExplicit"))
   throw new Exception("intentional sidebar disable/sync choices lost explicit markers");
  try{
   panel.Dispose();live.SetValue(null,paused);
   panel=(IDisposable)New("CommunityPage",parent.Handle,area,key,true);
   await Wait("!!a('agy-settings-cat-general')&&s.querySelector('.pt-page')?.dataset.motion==='false'&&"+switchOff+"&&"+childPrefs,"reopen directly in disabled settings");
   if(Get(panel,"worker")!=null||Get(panel,"firstQuery")!=null)throw new Exception("disabled page performed a background read");
   await Shot("disabled-recovery");
   await Toggle("enabled",true);
   await Wait("a('agy-setting-row-enabled')?.querySelector('[role=switch]')?.getAttribute('aria-checked')==='true'&&"+childPrefs+"&&JSON.parse(localStorage.ptPreferences).enabled===true","enable without resetting child preferences");
   await Js("a('agy-settings-cat-beams').click()");
   await Wait("a('pt-option-activityColor')?.textContent.includes('额度状态')","quota palette persisted across pause and reopen");
   await Wait("a('agy-setting-row-sidebarRunningBeam')?.querySelector('[role=switch]')?.getAttribute('aria-checked')==='false'&&"+childPrefs,"manual sidebar opt-out survives host and master switch recovery");
   await Toggle("sidebarRunningBeam",true);
   await Wait("__ptSuite.options().sidebarPalette==='sync'&&__ptSuite.options().sidebarEffect==='pulse-outside'&&__ptSuite.options().sidebarSpeed===125","explicit sync is not replaced by the default on re-enable");
   await HaloChoice("pt-option-sidebarEffect","sidebarEffect","sweep");
   await HaloChoice("pt-option-sidebarPalette","sidebarPalette","chatgpt");
   await HaloChoice("pt-option-sidebarSpeed","sidebarSpeed",100);
   await HaloChoice("pt-option-activityColor","activityColor","chatgpt");
   await Js("a('agy-tab-0').click()");
   await Wait("!!a('agy-overview-cache-hit')&&globalThis.localRange==='today'","resumed dashboard with saved date range");
   if(Get(panel,"worker")==null)throw new Exception("resumed dashboard did not reopen the reader");
  }finally{live.SetValue(null,previous);}
  Log("Disable, reopen without data reader, resume through the primary switch with saved palette and date range PASS");
 }
 static async Task ExtraTools(){
  await Js("a('agy-tab-5').click()");
  await Wait("!!a('agy-settings-cat-beams')","beams");
  await Js("a('agy-settings-cat-beams').click()");
  await HaloControls();
  await SidebarAppearance();
  await Toggle("sidebarRunningBeam",true);await Toggle("sidebarRunningGroup",true);await Toggle("sidebarTitleContext",true);
  await Js("a('agy-settings-cat-features').click()");
  await Toggle("longPaste",true);await Toggle("autoCollapse",true);
  await Js("globalThis.__ptSuite.open('monitor')");
  await Wait("!!b('pt-chat-row')?.querySelector('.agy-sb-slide')&&!!b('pt-active-chats')","AGY active group effect");
  await Wait("getComputedStyle(b('pt-chat-row').querySelector('.agy-sb-slide')).animationName==='agy-sb-sweep'","upstream sweep CSS");
  await Wait("b('pt-chat-row').dataset.agySbState==='waiting'&&b('pt-active-chats').querySelectorAll('.pt-agent-lines button').length===2","child tasks and waiting parent");
  await MonitorThemes();
  await Task.Delay(640);
  await Shot("active-group");
  await Js("b('pt-chat-row').click()");
  await Wait("!!b('pt-edit-message')&&!!b('pt-pin-overview')","selected monitor thread");
  await Js("b('pt-edit-message').click()");
  await Wait("!!b('pt-in-place-editor')","edit existing question copy");
  await SetValue("b('pt-in-place-editor')","A new draft","HTMLTextAreaElement");
  await Js("b('pt-cancel-edit').click()");
  await Wait("!b('pt-in-place-editor')&&t.textContent.includes('按模型整理')","cancel edit restores source");
  await Js("b('pt-pin-overview').click()");
  await Wait("b('pt-pin-overview').getAttribute('aria-pressed')==='true'","pin right");
  await Js("b('pt-pin-overview').click()");
  await Wait("b('pt-pin-overview').getAttribute('aria-pressed')==='false'","unpin");
  await Js("b('pt-dismiss').click()");
  await Js("globalThis.__ptSuite.open('draftOptions')");
  await Wait("!!b('pt-record-key')","shortcut capture");
  await Js("b('pt-record-key').click()");
  await Task.Delay(80);
  await Js("b('pt-record-key').dispatchEvent(new KeyboardEvent('keydown',{bubbles:true,key:'j',code:'KeyJ',ctrlKey:true,altKey:true}))");
  await Wait("globalThis.__ptSuite.options().enhanceKey==='Ctrl+Alt+J'","host shortcut");
  await Js("globalThis.__ptSuite.open('draft',{input:'Check inputs'})");
  await Wait("!!b('pt-draft-text')","draft input");
  await Js("b('pt-draft-text').dispatchEvent(new KeyboardEvent('keydown',{bubbles:true,key:'j',code:'KeyJ',ctrlKey:true,altKey:true}))");
  await Wait("b('pt-enhance-preview')?.readOnly&&b('pt-enhance-preview').value.includes('执行要求')&&b('pt-draft-text').value==='Check inputs'&&!b('pt-enhance-history').checked&&!b('pt-enhance-rules').checked&&b('pt-enhance-rules').disabled","shortcut previews without overwriting or adding unselected context");
  await Js("b('pt-enhance-cancel').click()");
  await Wait("!b('pt-enhance-preview')&&b('pt-draft-text').value==='Check inputs'","cancel preview");
  await Js("b('pt-enhance-open').click()");
  await Wait("b('pt-enhance-preview')?.value.includes('执行要求')&&b('pt-draft-text').value==='Check inputs'&&!b('pt-enhance-apply').disabled","explicit preview");
  await Js("b('pt-enhance-apply').click()");
  await Wait("!b('pt-enhance-preview')&&b('pt-draft-text').value.includes('执行要求')","apply local draft preview");
  await Js("b('pt-draft-undo').click()");
  await Wait("b('pt-draft-text').value==='Check inputs'","undo");
  await Js("(()=>{const d=new DataTransfer();d.setData('text/plain','x'.repeat(3001));b('pt-draft-text').dispatchEvent(new ClipboardEvent('paste',{clipboardData:d,cancelable:true,bubbles:true}));return true})()");
  await Wait("!!b('pt-attachment')&&b('pt-draft-text').value==='Check inputs'","long paste converted");
  await Shot("draft-attachment");
  await Js("b('pt-draft-undo').click()");
  await Wait("!b('pt-attachment')","undo paste");
  await Js("globalThis.__ptSuite.open('draft',{input:'Synthetic selection A',draftKey:'selection-81'})");
  await Wait("b('pt-draft-text')?.value==='Synthetic selection A'","first selection draft");
  await Js("globalThis.__ptSuite.open('draft',{input:'Synthetic selection B',draftKey:'selection-82'})");
  await Wait("b('pt-draft-text')?.value==='Synthetic selection B'","second selection draft");
  await Js("globalThis.__ptSuite.open('draft')");
  await Wait("b('pt-draft-text')?.value==='Check inputs'","selection drafts preserve existing draft");
  await Js("globalThis.__ptSuite.open('providers')");
  await Wait("b('pt-assignment-table')?.querySelectorAll('.pt-provider-row').length===4","feature assignments");
  await Js("globalThis.__ptSuite.open('devices')");
  await Wait("!!t.querySelector('input[aria-label=\"用户名@主机\"]')","SFTP selector");
  await Js("(()=>{const d=new DataTransfer();d.setData('text/plain','ssh -p 2233 host.invalid unwanted');t.querySelector('input[aria-label=\"用户名@主机\"]').dispatchEvent(new ClipboardEvent('paste',{clipboardData:d,cancelable:true,bubbles:true}));return true})()");
  await Wait("t.querySelector('input[aria-label=\"用户名@主机\"]').value==='host.invalid'&&t.querySelector('input[aria-label=\"SSH 端口\"]').value==='2233'","SSH paste ignores command");
  await Js("b('pt-dismiss').click()");
  await Js("a('agy-tab-0').click()");
  await Wait("!!a('agy-overview-cache-hit')","return");
  Log("monitor, in-place editing, pin, custom shortcut, undo, attachment, model assignment and SSH paste PASS");
 }
 static async Task DockedTools(Form parent,object area,string key){
  foreach(string dock in new[]{"monitor","draft","conversation"}){
   if(panel!=null)panel.Dispose();
   Set(area,"w",dock=="monitor"?357:675);Set(area,"h",985);
   panel=(IDisposable)New("CommunityPage",parent.Handle,area,key,true,false,false,dock);
   string wanted=dock=="monitor"?"pt-chat-row":dock=="draft"?"pt-draft-text":"pt-edit-message";
   await Wait("!!b('"+wanted+"')","docked "+dock);
   await Shot("docked-"+dock);
   if(Get(panel,"worker")!=null)throw new Exception("unnecessary dashboard scan in dock");
   await Wait("t.querySelector('.pt-feature-body').scrollWidth<=t.querySelector('.pt-feature-body').clientWidth+2","width in "+dock);
   await Js("b('pt-dismiss').click()");await Task.Delay(90);
   if(!(bool)Get(panel,"CloseRequested"))throw new Exception("dock dismiss");
  }
  Log("direct sidebar, draft and conversation docks no hidden dashboard scan, scroll or focus PASS");
 }
 static async Task AddedViews(){
  await Js("globalThis.__ptSuite.open('appearance')");
  await Wait("!!b('pt-theme-warm-paper')&&!!b('pt-bubble-sage')","upstream theme and tint");
  await Js("b('pt-theme-warm-paper').click()");
  await Wait("getComputedStyle(t.querySelector('.pt-page')).getPropertyValue('--background').trim().toLowerCase()==='#24221e'","original dark warm palette");
  await Js("b('pt-bubble-sage').click()");
  await Wait("getComputedStyle(b('pt-bubble-example')).getPropertyValue('--pt-bubble').trim()==='#3D7A64'","sage tint");
  await Shot("original-theme");
  await Js("b('pt-theme-morandi').click()");
  await Wait("getComputedStyle(t.querySelector('.pt-page')).getPropertyValue('--background').trim().toLowerCase()==='#181d20'","original dark morandi palette");
  await Js("b('pt-theme-pixel-mascots').click()");
  await Wait("getComputedStyle(b('pt-bubble-example'),'::after').backgroundImage.includes('data:image/svg')","pixel theme");
  await Js("b('pt-theme-default').click()");
  await Wait("globalThis.__ptSuite.options().builtinTheme==='default'","default theme restore");
  await Wait("!!b('pt-theme-name')","custom CSS editor");
  await SetValue("b('pt-theme-name')","Sample");
  await SetValue("b('pt-style-code')",".pt-box { border-radius: 19px }","HTMLTextAreaElement");
  await Wait("!b('pt-theme-create').disabled","CSS is editable");
  await Js("b('pt-theme-name').scrollIntoView({block:'center'})");
  await Js("b('pt-theme-create').click()");
  await Task.Delay(350);
  Log("theme status "+await Js("({name:b('pt-theme-name')?.value.length,pending:b('pt-theme-create')?.disabled,active:!!__ptSuite.options().customThemeId,radius:getComputedStyle(t.querySelector('.pt-box')).borderRadius,notice:t.querySelector('.pt-alert-text')?.innerText})"));
  await Wait("!!globalThis.__ptSuite.options().customThemeId&&getComputedStyle(t.querySelector('.pt-box')).borderRadius==='19px'","save and apply custom CSS");
  await Js("Array.from(t.querySelectorAll('button')).find(x=>x.innerText==='停用').click()");
  await Wait("!globalThis.__ptSuite.options().cssEnabled","deactivate style");
  await Js("b('pt-dismiss').click()");
  await Js("globalThis.__ptSuite.open('languageTools',{input:'Fix the broken document preview'})");
  await Wait("!!b('pt-translator-run')","offline translation");
  if(!String.IsNullOrEmpty(Environment.GetEnvironmentVariable("PT_LANGUAGE_ROOT"))){
   await Wait("!b('pt-translator-run').disabled","local engine available");
   await Js("b('pt-translator-run').click()");
   await Wait("b('pt-translator-result')?.textContent.includes('预览')","real offline translation");
   await Shot("offline-language");
   await Js("b('pt-enable-titles').click()");
   await Wait("!!b('pt-enable-titles-confirm')&&!globalThis.__ptSuite.options().titleSince","automatic titles need opt in");
  }
  await Js("b('pt-dismiss').click()");
  Log("upstream presets, tint, local CSS, language view and rename consent PASS");
 }
 static async Task Languages(){
  await Js("a('agy-tab-5').click()");
  await Wait("!!a('agy-settings-cat-general')","general");
  await Js("a('agy-settings-cat-general').click()");
  await Toggle("followLanguage",true);
  await Wait("globalThis.__ptSuite.options().language===globalThis.__ptSystemLang("+new JavaScriptSerializer().Serialize(System.Globalization.CultureInfo.CurrentUICulture.Name)+")","system language");
  await Toggle("followLanguage",false);
  foreach(var name in new[]{"en","zh-TW","ja","fr","de","es","ko","ru","vi","pt-BR","th","tr","zh-CN"}){
   await Wait("!!a('agy-setting-row-language')?.querySelector('button')&&!s.querySelector(':popover-open')","language button");
   await Js("a('agy-setting-row-language').querySelector('button').click()");
   string opt="Array.from(s.querySelectorAll(':popover-open button[role=option]')).find(n=>n.textContent.trim()===globalThis.__agyLanguages['"+name+"'])";
   await Wait("!!"+opt,"choose "+name);
   await Js(opt+".click()");
   await Wait("document.documentElement.lang==='"+name+"'&&globalThis.__ptSuite.options().language==='"+name+"'","apply "+name);
   if(name=="en"){
    await Wait("a('agy-tab-0').textContent==='Overview'&&a('agy-setting-row-language').textContent.includes('Language')","English labels");
    await Shot("english");
   }
  }
  await Js("a('agy-settings-cat-features').click()");
  await Wait("!!a('agy-setting-row-pricingMode')?.querySelector('button')","price preference");
  await Js("a('agy-setting-row-pricingMode').querySelector('button').click()");
  const string discount="Array.from(s.querySelectorAll(':popover-open button[role=option]')).find(n=>n.textContent.includes('优惠'))";
  await Wait("!!"+discount,"discount menu");
  await Js(discount+".click()");
  await Wait("globalThis.__ptSuite.options().pricingMode==='promo'&&globalThis.localRange==='today'","discount selection isolated from date range");
  await Js("globalThis.__ptSuite.setPricingMode('standard')");
  await Wait("globalThis.__ptSuite.options().pricingMode==='standard'&&globalThis.localRange==='today'","price callback");
  Log("price basis and dashboard time range remain independent PASS");
  foreach(string id in new[]{"contextRing","composerQuota","overviewQuota","progressOrb"}){
   string item="a('agy-setting-row-"+id+"')?.querySelector('button')";
   await Wait("!!"+item,id);
   string value=await Js(item+".getAttribute('aria-checked')");
   await Js(item+".click()");
   await Wait(item+".getAttribute('aria-checked')!=="+value,id+" toggle");
   await Js(item+".click()");
   await Wait(item+".getAttribute('aria-checked')==="+value,id+" restore");
  }
  await Js("a('agy-tab-0').click()");
  await Wait("!!a('agy-overview-cache-hit')","restore overview");
  Log("13 language controls and 4 optional switches PASS");
 }
 static string SavedPreset(){
  var snapshot=T("ViewMemory").GetMethod("Load",flags).Invoke(null,new object[]{true});
  return (string)Get(snapshot,"preset");
 }
 static async Task HistoryGeometry(string state){
  const string stable="['group','weekly','short'].every((id,i)=>{const h=a('pt-quota-'+id+'-0')?.getBoundingClientRect().height;return h>0&&Math.abs(h-window.__quotaHeights[i])<=1})";
  if(await Js(stable)!="true")throw new Exception("history changed card height at "+state);
 }
 static async Task HistoryState(string opened){
  const string visible=@"(()=>{
   const id='__period__',shown=e=>!!e?.getClientRects().length&&getComputedStyle(e).visibility!=='hidden';
   const popups=Array.from(s.querySelectorAll('[data-testid=agy-quota-burn-popover]')).filter(shown);
   if(popups.length!==(id?1:0))return false;
   return ['weekly','short'].every(k=>{
    const active=k===id,trigger=a('pt-quota-history-'+k+'-0'),chart=a('pt-quota-chart-'+k+'-0');
    if(trigger?.getAttribute('aria-expanded')!==String(active))return false;
    if(!active)return !shown(chart);
    if(!shown(chart)||!popups[0].contains(chart)||!chart.querySelector('svg[role=img]'))return false;
    const rect=chart.getBoundingClientRect(),expected=k==='weekly'?['62.0%','55.0%']:['84.0%','76.0%'];
    return expected.every(x=>chart.textContent.includes(x))&&rect.width>0&&rect.height>0&&
     rect.left>=-1&&rect.top>=-1&&rect.right<=innerWidth+1&&rect.bottom<=innerHeight+1;
   });
  })()";
  await Wait(visible.Replace("__period__",opened),"exclusive quota chart "+(opened==""?"closed":opened));
  await HistoryGeometry(opened==""?"closed":opened);
 }
 static async Task QuotaHistory(){
  await Shot("quota-closed");
  await Js("window.__quotaHeights=['group','weekly','short'].map(k=>a('pt-quota-'+k+'-0').getBoundingClientRect().height)");
  await HistoryState("");
  await Js("a('agy-quota-burn-trigger-active-0-0').click()");
  await HistoryState("weekly");
  await Shot("quota-dashboard");
  await HistoryGeometry("weekly after paint");
  await Js("a('agy-quota-burn-trigger-active-0-0').click()");
  await HistoryState("");
  await Js("a('agy-quota-burn-trigger-active-0-0').click()");
  await HistoryState("weekly");
  await Js("a('agy-quota-burn-trigger-active-0-1').click()");
  await HistoryState("short");
  // Dispatch on an element in the same shadow tree, away from both chart
  // triggers. No input is injected into Windows or any other WebView.
  await Js("(()=>{const e=a('pt-quota-plan');for(const type of ['pointerdown','pointerup'])e.dispatchEvent(new PointerEvent(type,{bubbles:true,composed:true,button:0,pointerType:'mouse'}));e.click()})()");
  await HistoryState("");
  Log("Weekly/5-hour quota chart open, toggle, switch, outside dismissal and stable card heights PASS");
 }
 static async Task QuotaPage(bool full){
  await Wait("a('pt-quota-group-0')?.querySelector('.pt-local-quota-grid')?.dataset.windows==='2'","ordinary Pro with both periods");
  await Wait("!!a('pt-quota-dashboard')&&a('pt-quota-dashboard').textContent.includes('订阅')&&/^Pro$/i.test(a('pt-quota-plan')?.textContent.trim())&&a('pt-quota-weekly-0')?.textContent.includes('周限额')&&a('pt-quota-short-0')?.textContent.includes('5 小时限额')","primary local quota view");
  await Wait("a('pt-quota-weekly-0').querySelector('[role=meter]')?.getAttribute('aria-valuenow')==='55'&&a('pt-quota-short-0').querySelector('[role=meter]')?.getAttribute('aria-valuenow')==='76'","actual remaining percentages");
  if(await Js("(()=>{const d=a('pt-quota-dashboard');return d.getBoundingClientRect().width>0&&!/(fixture-only|TEST-ACCOUNT-NOT-FOR-DISPLAY|[\\w.-]+@[\\w.-]+|登录|账号信息|账户信息)/i.test(d.outerHTML)&&!d.querySelector('input[type=email],input[type=password]')&&document.querySelector('.pt-workspace')?.hidden!==false})()")!="true")throw new Exception("quota privacy or drawer regression");
  if(full)await QuotaHistory();
 }
 static async Task NoShortQuota(string stage,bool tool=false){
  // Inspect accessible text, tooltip content and generated controls. SVG path
  // commands and legitimate five-minute cache pricing are unrelated to limits.
  const string check=@"(()=>{
   const root=__ROOT__,page=root?.querySelector('.pt-page');
   if(!page)return false;
   const bad=/(?:5|五)\s*(?:小时|小時)|(?:^|[^\d.])5\s*[-‑]?\s*(?:hours?\b|h\b)|双环|双额度环|双周期额度|短周期额度|short[- ]window|dual quota/i;
   if(bad.test(page.innerText))return false;
   const props=['aria-label','title','data-pt-tip','placeholder','aria-valuetext'];
   if(Array.from(root.querySelectorAll('[aria-label],[title],[data-pt-tip],[placeholder],[aria-valuetext]')).some(e=>props.some(p=>bad.test(e.getAttribute(p)||''))))return false;
   return !Array.from(root.querySelectorAll('[data-testid]')).some(e=>
    /^(?:pt-quota-.*short-|pt-quota-short-|agy-quota-burn-trigger-active-\d+-1$|agy-dual-quota-ring$|agy-composer-halo-window|pt-option-quotaWindow|agy-setting-row-quotaWindow|pt-beam-quota-window|pt-beam-quota-period|agy-setting-row-composerQuotaHaloWindow)/.test(e.dataset.testid));
  })()";
  if(await Js(check.Replace("__ROOT__",tool?"t":"s"))!="true")throw new Exception("short-quota text, hint or control in "+stage);
 }
 static async Task WeeklyPage(bool quick,bool valid,bool known,bool capture){
  string tab=quick?"agy-quick-tab-quota":"agy-tab-3";
  await Wait("!!a('"+tab+"')","open primary weekly-only quota tab");
  await Js("a('"+tab+"').click()");
  await Wait("a('pt-quota-dashboard')?.getAttribute('aria-busy')==='false'&&!a('pt-quota-dashboard').querySelector('[role=alert]')&&a('pt-quota-plan')?.textContent.trim()==='"+(known?"Pro Max":"暂无记录")+"'","verified subscription or explicit absence");
  await Wait(@"(()=>{
   const page=a('pt-quota-dashboard'),grid=a('pt-quota-group-0')?.querySelector('.pt-local-quota-grid'),week=a('pt-quota-weekly-0');
   if(!grid||!week||!week.textContent.includes('周限额')||grid.dataset.windows!=='1'||grid.children.length!==1||
      page.querySelectorAll('.pt-local-period').length!==1||!grid.contains(week))return false;
   const w=week.getBoundingClientRect(),g=grid.getBoundingClientRect();
   return w.width>130&&w.height>0&&Math.abs(w.left-g.left)<=1&&Math.abs(w.right-g.right)<=1&&g.right<=innerWidth+1&&
    !/fixture-only|TEST-ACCOUNT-NOT-FOR-DISPLAY|登录/.test(page.outerHTML);
  })()","the sole week fills the available quota grid");
  await NoShortQuota(quick?"weekly quick":"weekly dashboard");
  if(!valid){
   await Wait(@"(()=>{
    const p=a('pt-quota-dashboard'),w=a('pt-quota-weekly-0');
    return /待更新|暂无记录/.test(w.textContent)&&!p.textContent.includes('%')&&
     !p.querySelector('[role=meter],.pt-estimate,.pt-fill,.pt-burn-trigger,.pt-local-quota-history')&&
     !a('agy-quota-burn-popover')&&!a('pt-quota-history-weekly-0')&&!a('pt-quota-chart-weekly-0');
   })()","expired or absent readings have no inferred percentages, estimates or history");
   return;
  }
  await Wait("a('pt-quota-weekly-0').querySelector('[role=meter]')?.getAttribute('aria-valuenow')==='62.5'&&a('pt-quota-weekly-0').textContent.includes('62.5%')&&!!a('agy-quota-burn-trigger-active-0-0')","remaining week from latest measurement");
  if(quick)await QuickSurface("weekly-only quota");
  if(capture)await Shot(quick?"pro-max-quick":"pro-max-weekly");
  await Js("a('agy-quota-burn-trigger-active-0-0').click()");
  await Wait("!!a('agy-quota-burn-popover')&&a('pt-quota-history-weekly-0')?.getAttribute('aria-expanded')==='true'&&a('pt-quota-chart-weekly-0')?.querySelector('svg[role=img] title')?.textContent.includes('62.5%')","weekly-only history uses the latest weekly sample");
  await NoShortQuota("weekly-only history");
  if(capture&&!quick)await Shot("pro-max-history");
  await Js("a('agy-quota-burn-trigger-active-0-0').click()");
  await Wait("!a('agy-quota-burn-popover')&&!a('pt-quota-chart-weekly-0')","weekly-only history closed");
 }
 static async Task WeeklyOptions(){
  await Js("a('agy-tab-5').click()");
  await Wait("!!a('agy-settings-cat-beams')","weekly settings");
  await Js("a('agy-settings-cat-beams').click()");
  await Wait("a('agy-setting-row-composerQuotaHalo')?.dataset.quotaWindows==='single'&&!!a('agy-halo-tone-select')","weekly halo retains its color control only");
  await NoShortQuota("weekly halo preferences");
  await Js("a('agy-setting-row-composerQuotaHalo').scrollIntoView({block:'center',behavior:'instant'})");
  await Shot("pro-max-settings");
  await HaloChoice("pt-option-activityColor","activityColor","quota");
  await Toggle("composerQuotaHalo",false);
  await Wait("a('agy-setting-row-composerQuotaHalo')?.dataset.quotaWindows==='single'&&!a('agy-halo-tone-select')","weekly active beam without an idle halo");
  await NoShortQuota("weekly working palette");
  await Toggle("composerQuotaHalo",true);
  await HaloChoice("pt-option-activityColor","activityColor","chatgpt");
  await Js("a('agy-settings-cat-features').click()");
  await Wait("a('agy-setting-row-composerQuota')?.dataset.quotaWindows==='single'","single window in detail preferences");
  await Toggle("composerQuota",true);
  await Wait("a('agy-setting-row-composerQuota')?.dataset.quotaWindows==='single'","single window after enabling details");
  await NoShortQuota("weekly detail preferences");
  await Js("a('agy-setting-row-composerQuota').scrollIntoView({block:'center',behavior:'instant'})");
  await Shot("pro-max-settings-details");
  await Toggle("composerQuota",false);
  await Js("globalThis.__ptSuite.open('quota')");
  await Wait("t.querySelector('.pt-gauge')&&t.textContent.includes('本周剩余')","weekly-only usage details");
  await NoShortQuota("weekly usage tools",true);
  await Js("b('pt-dismiss').click()");
  await Wait("document.querySelector('.pt-workspace').hidden","close weekly details");
 }
 static async Task WeeklyCases(Form parent,object area,string key,string fixture){
  if(Path.GetDirectoryName(fixture)!=Directory.GetCurrentDirectory()||!Path.GetFileName(fixture).StartsWith("demo-"))throw new Exception("isolated quota profiles only");
  if(panel!=null){panel.Dispose();panel=null;}
  var initial=T("ViewMemory").GetField("TestInitialPreset",flags);object prior=initial.GetValue(null);
  string original=SavedPreset();
  try{
   foreach(string name in new[]{"weekly-residual","weekly-only","weekly-expired","weekly-unobserved"}){
    string home=Path.Combine(fixture,name);
    if(!File.Exists(Path.Combine(home,"state_5.sqlite"))||(File.GetAttributes(home)&FileAttributes.ReparsePoint)!=0)
     throw new Exception("missing isolated subscription fixture "+name);
    Environment.SetEnvironmentVariable("CODEX_HOME",home,EnvironmentVariableTarget.Process);
    bool valid=name=="weekly-residual"||name=="weekly-only",primary=name=="weekly-residual";
    // Keep an ordinary usage overview reachable across midnight in the two
    // cases where there is deliberately no active quota cycle to anchor it.
    initial.SetValue(null,valid?null:"7d");
    Set(area,"w",1464);Set(area,"cw",1464);Set(area,"h",1080);Set(area,"ch",1080);
    panel=(IDisposable)New("CommunityPage",parent.Handle,area,key,true);
    await Wait("!!a('agy-overview-cache-hit')&&!!a('agy-tab-3')","fresh isolated index "+name);
    await WeeklyPage(false,valid,name!="weekly-unobserved",primary);
    if(!valid){
     await Js("a('agy-tab-5').click()");
     await Wait("!!a('agy-settings-cat-beams')","empty-period settings category");
     await Js("a('agy-settings-cat-beams').click()");
     await Wait("a('agy-setting-row-composerQuotaHalo')?.dataset.quotaWindows==='none'","empty readings cannot offer a quota period");
     await NoShortQuota("settings without an active observation");
    }
    if(primary){
     await Js("a('agy-tab-4').click()");
     await Wait("a('agy-price-table')?.getBoundingClientRect().width>0&&!!a('agy-price-table').querySelector('tbody tr')","real prices after weekly quota");
     await NoShortQuota("pricing");
     await Shot("pro-max-pricing");
     await WeeklyOptions();
     panel.Dispose();
     Set(area,"w",1040);Set(area,"h",774);
     panel=(IDisposable)New("CommunityPage",parent.Handle,area,key,true,false,false,"overview");
     await Wait("!!a('agy-quick-tabs')&&!!a('agy-overview-cache-hit')","weekly quick overview");
     await WeeklyPage(true,true,true,true);
     await Js("a('agy-quick-tab-pricing').click()");
     await Wait("a('agy-quick-tab-pricing')?.getAttribute('aria-current')==='page'&&a('agy-price-table')?.getBoundingClientRect().width>0","quick price list after weekly quota");
     await NoShortQuota("quick pricing");
    }
    panel.Dispose();panel=null;
    Log("PASS "+name+" local quota scope");
   }
  }finally{
   Environment.SetEnvironmentVariable("CODEX_HOME",fixture,EnvironmentVariableTarget.Process);
   initial.SetValue(null,prior);
  }
  if(SavedPreset()!=original)throw new Exception("subscription tests altered the original period");
  Log("PASS Pro Max weekly only, live short leftovers suppressed in normal, Quick, pricing, preferences and history; no inferred empty balances.");
 }
 static async Task InitialView(Form f,object area,string key){
  const string weekly="globalThis.localRange==='weeklyQuota'&&globalThis.__ptSuite.history().preset==='weeklyQuota'&&a('agy-range')?.textContent.includes('本次周期')&&a('agy-range-summary')?.textContent.includes('重置')&&!document.getElementById('pt-page').hasAttribute('data-await-cycle')";
  const string today="globalThis.localRange==='today'&&globalThis.__ptSuite.history().preset==='today'&&a('agy-range')?.textContent.includes('今天')&&!!a('agy-overview-cache-hit')";
  await Wait(weekly,"initial current cycle with a valid weekly anchor");
  await Wait("__ptSuite.options().sidebarPalette==='chatgpt'&&!__ptSuite.options().sidebarPaletteExplicit","new monitor defaults to ChatGPT colors");
  await Js("globalThis.__ptSuite.open('monitor')");
  await MonitorPaint(false);
  await Js("b('pt-dismiss').click()");
  await Wait("document.querySelector('.pt-workspace').hidden","return from first-launch monitor");
  await Shot("weekly-default");
  await ProjectShortNames();
  await Wait("(()=>{const tabs=Array.from(s.querySelectorAll('[data-testid^=agy-tab-]'));return [0,1,2,3,4,5].every((i)=>tabs[i]===a('agy-tab-'+i))&&tabs.length===6&&tabs[2].textContent.includes('错误事件')&&tabs[3].textContent.includes('额度')})()","quota is a primary tab immediately after errors");
  await Js("a('agy-tab-3').click()");
  await QuotaPage(true);
  await Js("a('agy-tab-0').click()");
  await Wait(weekly,"return from quota to weekly overview");
  await Js("a('agy-range').click()");
  await Wait("!!a('agy-range-today')","today choice");
  await Js("a('agy-range-today').click()");
  await Wait(today,"apply today");
  for(int i=0;i<60&&SavedPreset()!="today";i++)await Task.Delay(40);
  if(SavedPreset()!="today")throw new Exception("date selection was not persisted");
  panel.Dispose();
  var live=T("PanelPrefs").GetField("Live",flags);var prior=live.GetValue(null);
  try{
   var old=New("PanelPrefs");Set(old,"suiteJson","{\"sidebarPalette\":\"gemini\"}");
   Set(old,"sidebarPaletteExplicit",false);live.SetValue(null,old);
   panel=(IDisposable)New("CommunityPage",f.Handle,area,key,true);
   await Wait(today+"&&!!a('pt-tools')","restore today's range on a new page");
   await Wait("__ptSuite.options().sidebarPalette==='chatgpt'&&!__ptSuite.options().sidebarPaletteExplicit","unmarked historical multicolor preference migrates on reopen");
  }finally{live.SetValue(null,prior);}
  Log("First launch current cycle, primary subscription and weekly/5-hour limits, private synthetic data, history and restored today PASS");
 }
 static async Task ProjectShortNames(){
  await Wait("!!a('agy-project-donut')&&!!a('agy-project-heatmap-list')&&!!a('agy-project-row-0')&&!__ptSuite.options().mask","overview project usage card");
  await Js("a('agy-project-heatmap-list').scrollIntoView({block:'center',behavior:'instant'})");
  await Wait(@"(()=>{
   const list=a('agy-project-heatmap-list'),row=a('agy-project-row-0'),label=row?.querySelector('.pt-project-row-name .pt-label');
   if(!label||label.textContent.trim()!=='星图实验室'||label.scrollWidth>label.clientWidth+1)return false;
   const rect=label.getBoundingClientRect(),nodes=Array.from(list.querySelectorAll('.pt-project-row-name .pt-label'));
   return rect.width>0&&rect.height>0&&rect.left>=0&&rect.right<=innerWidth+1&&rect.top>=0&&rect.bottom<=innerHeight+1&&
    nodes.length>0&&nodes.every(node=>!/^(?:项目\s*)?[A-Fa-f0-9]{6}$/.test(node.textContent.trim()))&&
    !/fixture-workspaces|项目\s*[A-Fa-f0-9]{6}\b/.test(list.textContent);
  })()","readable project name, no path or six-digit aliases");
  await Shot("project-shortnames");
  await Js("a('agy-overview-cache-hit').scrollIntoView({block:'start',behavior:'instant'})");
  Log("Full synthetic project name in usage statistics, no path or hash label PASS");
 }
 static async Task QuickSurface(string tab){
  await Wait(@"(()=>{
   const page=s.querySelector('.pt-page.pt-docked'),panel=page?.querySelector('.pt-qp'),view=panel?.querySelector('.pt-qp-scroll');
   if(!view||!view.clientHeight)return false;
   const bottom=page.getBoundingClientRect().bottom-parseFloat(getComputedStyle(page).borderBottomWidth);
   const colors=[page,panel,view].map(e=>getComputedStyle(e).backgroundColor);
   return Math.abs(view.getBoundingClientRect().bottom-bottom)<=1&&new Set(colors).size===1&&colors[0]!=='rgba(0, 0, 0, 0)';
  })()","quick view full-height background "+tab);
 }
 static async Task Test(){
  using(var f=new Form{ClientSize=new Size(1580,1210),ShowInTaskbar=false,Location=new Point(-7000,-4800),StartPosition=FormStartPosition.Manual}){
   try{
    string fixture=Environment.GetEnvironmentVariable("CODEX_HOME")??"";
    if(!Path.GetFileName(fixture).StartsWith("demo-")||Path.GetDirectoryName(fixture)!=Directory.GetCurrentDirectory())throw new Exception("fixture only");
    var area=New("Spot");Set(area,"w",1464);Set(area,"cw",1464);Set(area,"h",1080);Set(area,"ch",1080);Set(area,"scale",1.5d);
    string key;using(var sha=SHA256.Create()){key=BitConverter.ToString(sha.ComputeHash(Encoding.UTF8.GetBytes("Demo"))).Replace("-","").ToLowerInvariant();}
    if(SavedPreset()!="weeklyQuota")throw new Exception("fresh fixture must default to the current cycle");
    T("PageWorker").GetMethod("Prime",flags).Invoke(null,new object[]{"weeklyQuota",true});
    var primed=T("PageWorker").GetField("preload",flags).GetValue(null);
    if(primed==null)throw new Exception("failed prewarm");
    panel=(IDisposable)New("CommunityPage",f.Handle,area,key,true);
    if(!Object.ReferenceEquals(primed,Get(panel,"worker")))throw new Exception("duplicate reader");
    await Wait("!!a('pt-tools')&&!!a('agy-overview-cache-hit')","real overview");
    await InitialView(f,area,key);
    if(await Js("(()=>{const d=Date.UTC(2024,0,1),m=globalThis.__ptMoney;return m.CURRENCIES.length===16&&__ptSuite.fx().CNY===m.CURRENCY_META.CNY.fallback&&m.reference('gemini-carbon',d,'standard').input>m.reference('gemini-carbon',d,'promo').input})()")!="true")throw new Exception("price settings");
    await Js("window.addEventListener('error',e=>{window.testFailure=e.message+' @'+e.filename.split('/').pop()+'#'+e.lineno})");
    await Shot("overview-wide");
    await Js("a('agy-tab-5').click()");
    foreach(string name in new[]{"general","beams","features","accounts","system","beta"}){
     await Wait("!!a('agy-settings-cat-"+name+"')","category");
     await Js("a('agy-settings-cat-"+name+"').click()");
     await Wait("a('agy-settings-cat-"+name+"').getAttribute('aria-selected')==='true'&&!!s.querySelector('.pt-opt-row')",name);
     if(await Js("['speed','mono','icons','quotaTab','defaultPage'].every(id=>!a('agy-setting-row-'+id))")!="true")throw new Exception("retired control still visible in "+name);
     await Shot("settings-"+name);
     Log(name+" rows="+await Js("s.querySelectorAll('.pt-opt-row').length"));
    }
    Log("Fixed text display, primary quota and history preferences free of retired switches PASS");
    await Js("a('agy-tab-0').click()");await Wait("!!a('pt-progress')","sidebar tools");
    await Js("a('pt-tools').click()");await Wait("!!b('pt-tool-conversation')","open library");
    await Shot("tools");await Js("b('pt-dismiss').click()");
    await Tool("monitor","Demo");
    await Tool("conversation","按模型整理");
    await Tool("quota","28%");
    await Tool("search","当前对话");
    await Tool("appearance","界面字体");
    await Tool("devices","共享目录");
    await Tool("files","可用格式");
    await Tool("exchange","显示币种");
    await Tool("maintenance","配置迁移");
    await Tool("accounts","当前没有外部连接");
    await Tool("draft","预览本地增强");
    await Tool("providers","新建连接");
    await Tool("project","打开本机项目");
    await Tool("languageTools","中英离线翻译");
    await Tool("draftOptions","增强快捷键");
    await Tool("jobs","Codex 只读子任务");
    await Interact();
    await AddedViews();
    await Languages();
    await ExtraTools();
    if(await Js("!!window.testFailure")=="true")throw new Exception("unexpected renderer error");
    Log("local navigation and settings PASS "+Get(panel,"Denied")+" blocked");
    await DisabledRecovery(f,area,key);
    panel.Dispose();
    Set(area,"w",1040);Set(area,"h",774);
    panel=(IDisposable)New("CommunityPage",f.Handle,area,key,true,false,false,"overview");
    await Wait("!!a('agy-quick-tabs')&&!!a('agy-overview-cache-hit')","AGY quick overview");
    await Wait("a('agy-quick-close')?.getAttribute('aria-label')==='关闭'&&a('agy-quick-close').getBoundingClientRect().width>0&&a('agy-quick-close').getBoundingClientRect().right<=innerWidth+1","quick close in view");
    await Js("a('agy-quick-close').click()");
    for(int i=0;i<60&&!(bool)Get(panel,"CloseRequested");i++)await Task.Delay(35);
    if(!(bool)Get(panel,"CloseRequested")||(bool)Get(panel,"Expanded"))throw new Exception("quick close did not request dismissal");
    panel.Dispose();
    panel=(IDisposable)New("CommunityPage",f.Handle,area,key,true,false,false,"overview");
    await Wait("!!a('agy-quick-tabs')&&!!a('agy-overview-cache-hit')","reopen quick after close");
    await QuickSurface("overview");
    await Shot("quick-overview");
    foreach(string name in new[]{"requests","errors","quota","pricing","settings","overview"}){
     await Js("a('agy-quick-tab-"+name+"').click()");
     await Wait("a('agy-quick-tab-"+name+"')?.getAttribute('aria-current')==='page'&&a('agy-quick-body').childElementCount>0","quick "+name);
     await QuickSurface(name);
     if(name=="quota")await QuotaPage(false);
     if(name=="requests"){
      var compact=(CoreWebView2Controller)Get(panel,"controller");
      compact.ShouldDetectMonitorScaleChanges=false;compact.RasterizationScale=1.6;
      await Wait("s.querySelector('table.pt-requests tbody td:nth-child(5)')?.textContent.includes('250')","exact input on estimated timing");
      await Wait("Array.from(s.querySelectorAll('table.pt-requests tbody tr:first-child td')).filter(i=>i.dataset.ptLabel).length===9","small screen request labels");
      await Wait("(()=>{const table=s.querySelector('.pt-requests');return table.parentElement.scrollWidth<=table.parentElement.clientWidth+1&&table.scrollWidth<=table.clientWidth+1})()","no request table overflow");
      const string rowFits="(()=>{const r=Array.from(s.querySelectorAll('table.pt-requests tbody tr'));return r.length>0&&r.every(row=>{const b=row.getBoundingClientRect(),cells=Array.from(row.cells).map(x=>x.getBoundingClientRect());return cells.length===9&&cells.every((c,i)=>c.height>16&&c.bottom<=b.bottom+1&&c.left>=b.left-1&&c.right<=b.right+1&&!cells.some((d,j)=>i!==j&&d.top+1<c.bottom&&d.bottom>c.top+1&&d.left+1<c.right&&d.right>c.left+1))})})()";
      await Wait(rowFits,"request cells within each row and no overlap");
      await Shot("narrow-requests");
      compact.RasterizationScale=2.25;
      await Wait("innerWidth<490","compact sizing");
      await Wait(rowFits,"smallest rows no overlap");
      await Shot("extra-narrow-requests");
      compact.ShouldDetectMonitorScaleChanges=true;
      Log("9 narrow request fields, exact uncached 250 and no horizontal scrolling PASS");
     }
     await Shot("quick-"+name);
    }
    await Js("a('agy-quick-open-full').click()");
    await Wait("!!a('pt-tools')&&!!a('agy-overview-cache-hit')","expand quick");
  if(!(bool)Get(panel,"Expanded"))throw new Exception("quick expand not applied");
    Log("quick close, overview, requests, errors, quota, pricing, settings and expansion PASS");
    await DockedTools(f,area,key);
    await WeeklyCases(f,area,key,fixture);
    if(f.Visible)throw new Exception("unexpected visible parent");
    exit=0;
   }catch(Exception e){
    Log("FAIL "+e.GetBaseException().Message);
   }
   if(exit!=0)try{if(panel!=null&&Web!=null){Log("JS "+await Js("window.testFailure||'none'"));await Shot("failure");}}catch{}
   if(panel!=null)panel.Dispose();Application.ExitThread();
  }
 }
 [STAThread]static int Main(){
  lib=Assembly.LoadFrom(Path.Combine(Directory.GetCurrentDirectory(),"CodexMeterBar.exe"));
  var started=false;Application.Idle+=async(s,e)=>{if(started)return;started=true;await Test();};
  using(var timer=new Timer{Interval=93000}){timer.Tick+=(s,e)=>Application.ExitThread();timer.Start();Application.Run();}
  return exit;
 }
}

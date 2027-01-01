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
   // An observed duration and a quota window can be printed in the same
   // paragraph. Match the whole number and its local label, not the final
   // digit of a duration, and never skip the rest of an observation.
   const bad=value=>{
    if(/双环|双额度环|双周期额度|短周期额度|短窗(?:口)?|short[- ]window|dual quota/i.test(value))return true;
    const period=/(?<![\d.．０-９零一二三四五六七八九十百千])(?<!\d[,，])(?:[5五５]\s*(?:小时|小時)|(?:5|five)\s*[-‑]?\s*(?:hours?\b|h\b))/gi;
    for(const line of value.split(/\r?\n/))for(const match of line.matchAll(period)){
     const before=line.slice(0,match.index).trimEnd(),after=line.slice(match.index+match[0].length).trimStart();
     if(/^(?:限[额額]|[额額]度|配[额額]|窗口|上限|周期|剩[余餘]|重置|(?:和|与|與|或|及)\s*[周週]|(?:quota|limits?|window|allowance|remaining|reset|and weekly)\b)/i.test(after))return true;
     if(/(?:跨度|时长|時長|耗时|间隔|span|duration|elapsed)\s*[:：]?\s*$/i.test(before))continue;
     if(/(?:限[额額]|[额額]度|配[额額]|窗口|周期|quota|limits?|window|allowance)\s*[:：/·(（-]?\s*$/i.test(before)||
        /^(?:\d+(?:\.\d+)?%|[·/|]\s*(?:[周週]|weekly))/i.test(after)||
        (!before&&!after))return true;
    }
    return false;
   };
   const control=id=>/^(?:pt-quota-.*short-|pt-quota-short-|agy-quota-burn-trigger-active-\d+-1$|agy-dual-quota-ring$|agy-composer-halo-window|pt-option-quotaWindow|agy-setting-row-quotaWindow|pt-beam-quota-window|pt-beam-quota-period|agy-setting-row-composerQuotaHaloWindow)/.test(id);
   if(['15小时','跨度 71.5 小时','本机观测 · 跨度 5 小时','Local readings · Span 5 h','耗时 5 小时','5 分钟缓存'].some(bad)||
      !['5 小时限额','五小時限額','5H','5-hour limit','5 小时和周限额','短窗','双环','周限额，5 小时限额','跨度 5 小时 · 5 小时限额'].every(bad)||
      !['pt-quota-short-0','pt-quota-chart-short-0','agy-dual-quota-ring','pt-option-quotaWindow'].every(control)||
      control('pt-quota-weekly-0')||bad(page.innerText))return false;
   const props=['aria-label','title','data-pt-tip','placeholder','aria-valuetext'];
   if(Array.from(root.querySelectorAll('[aria-label],[title],[data-pt-tip],[placeholder],[aria-valuetext]')).some(e=>props.some(p=>bad(e.getAttribute(p)||''))))return false;
   return !Array.from(root.querySelectorAll('[data-testid]')).some(e=>control(e.dataset.testid));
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
  // The indexed single-pool fixture has two priced requests, too few for
  // projection. A residual second pool prevents reliable cost attribution.
  if(Path.GetFileName(Environment.GetEnvironmentVariable("CODEX_HOME"))=="weekly-only")
   await WeeklyNumbers("usage","usage","count('2.2K','2,200','2.2K')","'≈'+fx(0.00315)");
  else await WeeklyNumbers("unattributed","","'无法归属'","'暂不计价'");
  if(quick)await QuickSurface("weekly-only quota");
  if(capture)await Shot(quick?"pro-max-quick":"pro-max-weekly");
  await Js("a('agy-quota-burn-trigger-active-0-0').click()");
  await Wait("!!a('agy-quota-burn-popover')&&a('pt-quota-history-weekly-0')?.getAttribute('aria-expanded')==='true'&&a('pt-quota-chart-weekly-0')?.querySelector('svg[role=img] title')?.textContent.includes('62.5%')","weekly-only history uses the latest weekly sample");
  await NoShortQuota("weekly-only history");
  if(capture&&!quick)await Shot("pro-max-history");
  await Js("a('agy-quota-burn-trigger-active-0-0').click()");
  await Wait("!a('agy-quota-burn-popover')&&!a('pt-quota-chart-weekly-0')","weekly-only history closed");
 }
 // Exercise the real page and host bridge using only the isolated weekly-only
 // profile. Hold individual quota replies so a stale reply can arrive last.
 // All other requests, preferences and UI events still use the real host.
 sealed class QuotaReplay:IDisposable {
  sealed class Request {
   public string action{get;set;} public string op{get;set;}
   public string body{get;set;} public string ticket{get;set;}
  }
  sealed class WeekOverride {
   public string plan{get;set;} public long reset{get;set;} public double multiplier{get;set;}
  }
  sealed class Factors {
   public System.Collections.Generic.Dictionary<string,double> plans{get;set;}
   public WeekOverride[] weeks{get;set;}
  }
  sealed class Query {
   public bool enrich{get;set;} public bool history{get;set;} public string snapshotId{get;set;}
   public string historyScopeId{get;set;} public bool refresh{get;set;}
   public bool cancel{get;set;} public string requestId{get;set;}
   public Factors save{get;set;}
  }
  const long WeekMs=604800000L;
  static string Scope(char key){return new string(key,22)+"f0";}
  readonly bool captureHistory;
  public bool EarlierReadCancelled{get;private set;}
  public bool EarlierLedgerCancelled{get;private set;}
  readonly System.Collections.Generic.Dictionary<string,Query> reads=new System.Collections.Generic.Dictionary<string,Query>();
  public long Reset(int ago){return at+4*86400000L-ago*WeekMs;}
  static object EmptyHistory(){
   return new{basis="Plus",periods=new object[0],current=(object)null,previous=(object)null,
    comparisons=new{costUsd=(object)null,tokens=(object)null},flags=new string[0],incomplete=false};
  }
  static object EmptySettings(){return new{plans=new object(),weeks=new object[0]};}
  readonly System.Collections.Generic.Dictionary<string,object> emptyReplies=new System.Collections.Generic.Dictionary<string,object>();
  readonly System.Collections.Generic.Queue<Request> pending=new System.Collections.Generic.Queue<Request>();
  readonly JavaScriptSerializer json=new JavaScriptSerializer();
  readonly CoreWebView2 view;
  readonly EventHandler<CoreWebView2WebMessageReceivedEventArgs> receive;
  readonly long at=DateTimeOffset.UtcNow.ToUnixTimeMilliseconds()-5000;
  public QuotaReplay(bool history=false){
   captureHistory=history;
   if(!(bool)Get(panel,"test")||Path.GetFileName(Environment.GetEnvironmentVariable("CODEX_HOME"))!="weekly-only")
    throw new Exception("quota replay requires an isolated weekly-only test panel");
   view=Web;
   receive=(EventHandler<CoreWebView2WebMessageReceivedEventArgs>)Delegate.CreateDelegate(
    typeof(EventHandler<CoreWebView2WebMessageReceivedEventArgs>),panel,T("CommunityPage").GetMethod("Receive",flags));
   view.WebMessageReceived-=receive;
   view.WebMessageReceived+=Route;
  }
  public void Dispose(){view.WebMessageReceived-=Route;view.WebMessageReceived+=receive;}
  void Route(object sender,CoreWebView2WebMessageReceivedEventArgs args){
   if(args.Source==view.Source&&args.WebMessageAsJson.Contains("quotaOverview")){
    var request=json.Deserialize<Request>(args.TryGetWebMessageAsString());
    if(request!=null&&request.action=="suite"&&request.op=="quotaOverview"){
     var q=json.Deserialize<Query>(request.body);
     // Older metric-only cases receive a matching, empty history. Replay
     // tests for prior weeks queue that request behind the ledger instead.
     object result;Query prior;
     // An interruption is a separate message. Acknowledge only the exact read
     // it names and still deliver the deliberately late original response.
     if(q.cancel&&q.requestId!=null&&reads.TryGetValue(q.requestId,out prior)&&
        q.history==prior.history&&q.enrich==prior.enrich&&q.snapshotId==prior.snapshotId&&
        q.historyScopeId==prior.historyScopeId&&!q.refresh&&q.save==null){
      reads.Remove(q.requestId);
      if(q.history&&captureHistory&&q.snapshotId==new string('8',24))EarlierReadCancelled=true;
      if(q.enrich&&!captureHistory&&q.snapshotId==new string('a',24))EarlierLedgerCancelled=true;
      view.PostWebMessageAsJson(json.Serialize(new{type="suite",ticket=request.ticket,ok=true,result=new{q.snapshotId,cancelled=true}}));
     }else if(q.history&&!q.enrich&&q.save==null&&!captureHistory&&emptyReplies.TryGetValue(q.snapshotId??"",out result)){
      if(q.cancel)result=new{q.snapshotId,cancelled=true};
      view.PostWebMessageAsJson(json.Serialize(new{type="suite",ticket=request.ticket,ok=true,result}));
     }else pending.Enqueue(request);
     return;
    }
   }
   receive(sender,args);
  }
  async Task<string> Next(bool enrich,string id,bool history=false,string save=null,bool force=false){
   for(int i=0;pending.Count==0&&i<120;i++)await Task.Delay(20);
   if(pending.Count==0)throw new Exception("missing quota "+(history?"history":enrich?"ledger":"snapshot")+" request");
   var request=pending.Dequeue();
   var query=json.Deserialize<Query>(request.body);
   if(query.cancel||query.enrich!=enrich||query.history!=history||query.snapshotId!=id||String.IsNullOrEmpty(request.ticket))
    throw new Exception("unexpected quota request order or snapshot identity");
   if(history&&query.historyScopeId!=Scope(id[0]))throw new Exception("weekly request lost its history scope");
   if((history||enrich)&&id!=null&&save==null){
    if(!System.Text.RegularExpressions.Regex.IsMatch(query.requestId??"",@"^q-[1-9][0-9]{0,14}$")||reads.ContainsKey(query.requestId))
     throw new Exception("quota read needs a unique request ID");
    reads.Add(query.requestId,query);
   }
   if(force&&!query.refresh)throw new Exception("history retry must revalidate cached results");
   if(save==null&&query.save!=null)throw new Exception("unexpected weekly factor change");
   if(save!=null){
    var values=query.save;
    if(values==null||values.plans==null||values.weeks==null)throw new Exception("missing weekly factors");
    if(save=="manual"){
     if(values.plans.Count!=1||!values.plans.ContainsKey("Pro Max")||values.plans["Pro Max"]!=40||
        values.weeks.Length!=1||values.weeks[0].plan!="Pro"||values.weeks[0].reset!=Reset(1)||values.weeks[0].multiplier!=25)
      throw new Exception("plan and dated overrides must stay separate");
    }else if(values.plans.Count+values.weeks.Length!=0)throw new Exception("weekly factor reset did not clear both maps");
   }
   return request.ticket;
  }
  public void Reply(string ticket,char key,string kind,double remaining=62.5,string scenario=null){
   if(kind=="error"){
    view.PostWebMessageAsJson(json.Serialize(new{type="suite",ticket,ok=false,error="ACTION_FAILED"}));
    return;
   }
   bool loading=kind=="pending",partial=kind=="partial",missing=kind=="unpriced",
    stable=kind=="stable_segment",full=kind=="ok",empty=kind=="no_usage";
   var window=new System.Collections.Generic.Dictionary<string,object>{
    {"mins",10080},{"remaining",remaining},{"reset",Reset(0)},
    {"points",new[]{new{at=at-3600000,remaining=Math.Max(76d,remaining)},new{at=at,remaining}}},{"sampleCount",2},
    {"estimateReason",partial?"unpriced":kind}
   };
   if(key=='f'){
    window["points"]=new[]{new{at=at-3600000,remaining=65.5},new{at=at-2700000,remaining=66.5},
     new{at=at-1800000,remaining=65.5},new{at=at-900000,remaining=64.5},new{at=at,remaining}};
    window["sampleCount"]=5;
   }
   if(!loading&&!empty){
    window["requests"]=4;window["pricedRequests"]=partial?3:missing?0:4;
    window["tokens"]=window["observedTokens"]=36000000;
    window["partialUsage"]=false;window["partialPrice"]=partial||missing;
    if(!missing)window["pricedUsd"]=partial?12.5:18.75;
    if(!partial&&!missing)window["costUsd"]=18.75;
    if(full||partial||missing)window["estimateTokens"]=96000000;
    if(full)window["estimateUsd"]=50;
    if(stable){
     window["segmentEstimateTokens"]=108000000;window["segmentEstimateUsd"]=54;
     window["segmentRequests"]=3;window["segmentUsedPercent"]=3;
     window["segmentStart"]=at-1800000;window["segmentEnd"]=at;
    }
   }
   var payload=new System.Collections.Generic.Dictionary<string,object>{
    {"plan","Pro Max"},{"asOf",at},{"groups",new[]{new{label="Codex",weekly=window}}}
   };
   if(key!='-')payload["snapshotId"]=new string(key,24);
   if(captureHistory)payload["historyScopeId"]=Scope(key);
   if(loading&&!captureHistory){
    var answer=new System.Collections.Generic.Dictionary<string,object>(payload);
    answer["weeklyHistory"]=EmptyHistory();answer["historySettings"]=EmptySettings();
    emptyReplies[key=='-'?"":new string(key,24)]=answer;
   }
   if(scenario!=null){
    bool manual=scenario=="manual"||scenario=="anchored-manual";
    payload["weeklyHistory"]=scenario=="empty"?EmptyHistory():scenario=="quality"?QualityWeeks():
     scenario=="anchored"||scenario=="anchored-manual"?AnchoredHistory(manual):Weeks(manual,scenario=="gap");
    if(manual){
     payload["historySettings"]=new{plans=new System.Collections.Generic.Dictionary<string,double>{{"Pro Max",40}},
      weeks=new[]{new{plan="Pro",reset=Reset(1),multiplier=25}}};
    }else payload["historySettings"]=EmptySettings();
   }
   view.PostWebMessageAsJson(json.Serialize(new{type="suite",ticket,ok=true,result=payload}));
  }
  public async Task<string> Begin(char key,double remaining=62.5,bool refresh=true){
   if(refresh)await Js("window.dispatchEvent(new Event('pt-quota-refresh'))");
   Reply(await Next(false,null),key,"pending",remaining);
   return await Next(true,key=='-'?null:new string(key,24));
  }
  // The two adjacent observations deliberately changed plans. Raw capacity
  // rose from $25 to $50 while the equivalent per Plus fell from $1.25 to $1.
  // Their spent percentages (82% and 37.5%) do not determine either change.
  object Period(int ago,string plan,double reference,double fullUsd,long fullTokens,double spent,bool manual){
   long reset=Reset(ago);
   bool missing=fullTokens==0,overrideWeek=manual&&ago==1,overridePlan=manual&&ago==0;
   double multiplier=overrideWeek?25:overridePlan?40:reference;
   return new{key=reset.ToString(),plan,planKey=plan.Replace(" ","").ToLowerInvariant(),reset,
    start=reset-WeekMs,end=reset,firstAt=reset-WeekMs+1800000,lastAt=ago==0?at:reset-1800000,
    isCurrent=ago==0,multiplier,referenceMultiplier=reference,
    multiplierSource=overridePlan||overrideWeek?"manual":plan=="Plus"?"baseline":"reference",
    spentPct=spent,usedTokens=missing?240000L:(long)(fullTokens*spent/100),usedCostUsd=missing?0.1:fullUsd*spent/100,
    fullTokens=missing?(long?)null:fullTokens,fullCostUsd=missing?(double?)null:fullUsd,
    plusTokens=missing?(double?)null:fullTokens/multiplier,plusCostUsd=missing?(double?)null:fullUsd/multiplier,
    confidence=missing?"none":"high",samples=missing?1:12,
    flags=missing?new[]{"insufficient_samples"}:new string[0]};
  }
  static object Comparison(string metric,double change,bool gap){
   return new{metric,changePct=gap?(double?)null:change,
    direction=gap?"unknown":change>0?"increase":"decrease",confidence=gap?"none":"high",
    relation=gap?null:"weekly",reason=gap?"missing_week":null,flags=new string[0]};
  }
  // A complete price sample can still cover too little of the week. Four
  // fictional requests cost $0.864 over 12 matched percentage points.
  // Projecting to 100% gives $7.20, or $0.36 per Plus at a factor of 20.
  object QualityWeeks(){
   long reset=Reset(1),start=reset-WeekMs,first=start+5*3600000L,last=first+750000L;
   var flags=new[]{"short_window"};
   var previous=new{key=reset.ToString(),plan="Pro",planKey="pro",reset,start,end=reset,
    firstAt=first,lastAt=last,observedSpanMs=last-first,elapsedSpanMs=last-start,periodSpanMs=WeekMs,
    samples=5,requests=4,pricedRequests=4,isCurrent=false,multiplier=20,referenceMultiplier=20,multiplierSource="reference",
    netDropPct=12,observedSpentPct=12,unmatchedSpentPct=0,spentPct=12,costSpentPct=12,costCoveragePct=100,
    usedCostUsd=.864,fullCostUsd=7.2,plusCostUsd=.36,usedTokens=720000,fullTokens=6000000,plusTokens=300000,
    confidence="low",flags};
   var periods=new object[]{Period(0,"Pro Max",50,50,96000000,37.5,false),previous,
    Period(2,"Pro",20,25,32000000,64,false),Period(3,"Pro",20,22,30000000,57,false),
    Period(4,"Pro",20,24,31000000,52,false)};
   Func<string,object> excluded=metric=>new{metric,changePct=(double?)null,direction="unknown",confidence="low",relation="weekly",reason="short_window",flags};
   var costUsd=excluded("costUsd");
   return new{basis="Plus",periods,current=periods[0],previous,comparison=costUsd,
    comparisons=new{costUsd,tokens=excluded("tokens")},flags=new string[0],incomplete=false};
  }
  public long ShortReset{get{return Reset(2)+3*86400000L;}}
  object AnchoredPart(long reset,string plan,int reference,int factor,int spent,double cost,long tokens,long first,long last){
   bool weak=reset==ShortReset,active=reset==Reset(0);
   double firstUsed=active?12.5:weak?17.5:5;
   return new{key=reset.ToString(),reset,start=reset-WeekMs,end=reset,isCurrent=reset==Reset(0),
    firstAt=first,lastAt=last,observedSpanMs=last-first,periodSpanMs=WeekMs,elapsedSpanMs=last-reset+WeekMs,
    pairedFirstAt=first,pairedLastAt=last,pairedSpanMs=last-first,firstUsedPct=firstUsed,lastUsedPct=firstUsed+spent,
    firstRemainingPct=100-firstUsed,lastRemainingPct=100-firstUsed-spent,
    windowState=active?"active":weak?"early_reset":"closed",observationState="partial",
    plan,planKey=plan.Replace(" ","").ToLowerInvariant(),referenceMultiplier=reference,multiplier=factor,
    multiplierSource=factor==reference?"reference":"manual",samples=weak?5:12,requests=weak?4:8,pricedRequests=weak?4:8,
    netDropPct=spent,observedSpentPct=spent,spentPct=spent,unmatchedSpentPct=0,costSpentPct=spent,costCoveragePct=100,
    usedCostUsd=cost*spent/100,fullCostUsd=cost,plusCostUsd=cost/factor,
    usedTokens=tokens*spent/100,fullTokens=tokens,plusTokens=(double)tokens/factor,
    flags=weak?new[]{"short_window"}:new string[0],confidence=weak?"low":"high",
    included=!weak,costIncluded=!weak,tokenIncluded=!weak,excludedReason=weak?"short_window":null};
  }
  object SingleWeek(object period){
   var one=json.Deserialize<System.Collections.Generic.Dictionary<string,object>>(json.Serialize(period));
   one["basis"]="Plus";one["parts"]=new[]{period};one["plans"]=new[]{one["plan"]};
   one["excludedParts"]=0;one["excludedSpentPct"]=0;one["excludedReasons"]=new string[0];
   return one;
  }
  // The native card reports 37.5% used, but only 25 points of this week
  // were paired with usage. Last week contains three distinct reset IDs.
  // The healthy pieces contribute 10 and 30 points. Including the 12.5-minute
  // outlier, or taking an unweighted average, would change both chart values.
  object AnchoredHistory(bool manual){
   const long hour=3600000L;
   long start=Reset(2),end=Reset(1),shortAt=start+53*hour;
   var current=AnchoredPart(Reset(0),"Pro Max",50,manual?40:50,25,50,96000000,end+hour,at);
   var first=AnchoredPart(start+48*hour,"Pro Lite",10,10,10,8,10000000,start+hour,start+46*hour);
   var weak=AnchoredPart(ShortReset,"Pro",20,20,12,7.2,6000000,shortAt,shortAt+750000L);
   var last=AnchoredPart(end,"Pro",20,manual?25:20,30,28,36000000,start+76*hour,end-hour);
   var prior=new{basis="Plus",key=end.ToString(),reset=end,start,end,isCurrent=false,
    plan=(string)null,multiplier=(double?)null,fullCostUsd=(double?)null,fullTokens=(long?)null,
    plans=new[]{"Pro Lite","Pro"},parts=new[]{last,weak,first},excludedParts=1,excludedSpentPct=12,
    excludedReasons=new[]{"short_window"},firstAt=start+hour,lastAt=end-hour,observedSpanMs=WeekMs-2*hour,
    samples=24,requests=16,pricedRequests=16,spentPct=40,costSpentPct=40,costCoveragePct=100,
    usedCostUsd=9.2,usedTokens=11800000,plusCostUsd=manual?1.04:1.25,plusTokens=manual?1330000:1600000,
    confidence="low",flags=new[]{"partial_week","multiple_plans"}};
   var earlier=new[]{23.4,25.6,21.2,22.8,19.0}.Select((price,i)=>
    AnchoredPart(Reset(i+2),"Pro",20,20,60,price,30000000+i*2000000L,Reset(i+3)+hour,Reset(i+2)-hour)).ToArray();
   var raw=new[]{current,last,weak,first}.Concat(earlier).ToArray();
   var grouped=new[]{SingleWeek(current),prior}.Concat(earlier.Select(SingleWeek)).ToArray();
   double currentCost=manual?1.25:1,currentToken=manual?2400000:1920000;
   Func<string,double,double,bool,object> delta=(metric,now,before,week)=>new{
    metric,changePct=(now/before-1)*100,direction=now>before?"increase":"decrease",relation="weekly",
    reason=(string)null,confidence=week?"low":"medium",flags=week?prior.flags:new[]{"plan_change"}};
   var costUsd=delta("costUsd",currentCost,manual?1.12:1.4,false);
   var tokens=delta("tokens",currentToken,manual?1440000:1800000,false);
   var weekCost=delta("costUsd",currentCost,prior.plusCostUsd,true);
   var weekTokens=delta("tokens",currentToken,prior.plusTokens,true);
   var weekly=new{basis="Plus",mode="weekly",anchor=Reset(0),periods=grouped,current=grouped[0],previous=prior,
    comparison=weekCost,comparisons=new{costUsd=weekCost,tokens=weekTokens},flags=prior.flags,incomplete=false};
   return new{basis="Plus",periods=raw,current,previous=last,comparison=costUsd,comparisons=new{costUsd,tokens},
    weekly,flags=new string[0],incomplete=false};
  }
  object Weeks(bool manual,bool gap){
   var periods=new[]{
    Period(0,"Pro Max",50,50,96000000,37.5,manual),
    Period(1,"Pro",20,25,32000000,82,manual),
    Period(2,"Pro Lite",10,9,15000000,72,manual),
    Period(3,"Pro Lite",10,0,0,5,manual),
    Period(4,"Plus",1,1.15,1800000,65,manual),
    Period(5,"Plus",1,0.85,1450000,70,manual),
    Period(7,"Plus",1,1.05,1700000,55,manual)
   };
   if(gap)periods=periods.Where((p,i)=>i!=1).ToArray();
   var costUsd=Comparison("costUsd",manual?25:-20,gap);
   var tokens=Comparison("tokens",manual?87.5:20,gap);
   return new{basis="Plus",periods,current=periods[0],previous=gap?null:periods[1],
    comparison=costUsd,comparisons=new{costUsd,tokens},flags=new string[0],incomplete=false};
  }
  public async Task<string> BeginHistory(char key,bool refresh=true){
   Reply(await Begin(key,62.5,refresh),key,"ok");
   return await HistoryRequest(key);
  }
  public Task<string> HistoryRequest(char key,string save=null,bool force=false){
   return Next(false,new string(key,24),true,save,force);
  }
  public void HistoryReply(string ticket,char key,string scenario="normal"){
   Reply(ticket,key,"pending",62.5,scenario);
  }
  public void Drained(){if(pending.Count!=0)throw new Exception("unexpected quota request after completion");}
 }
 static async Task WeeklyNumbers(string state,string basis,string token,string amount,bool button=false,string currency="USD",string note=""){
  // Expected labels are independent of the page's quota component. Assert
  // both visible metrics, their common basis and the currently elected unit.
  var code=@"(()=>{
   const get=k=>a('pt-quota-'+k+'-weekly-0'),root=get('breakdown'),mode=get('mode'),n=get('estimate-tokens'),v=get('estimate-cost');
   const opts=__ptSuite.options(),fx=x=>__ptMoney.formatCurrency(x,'"+currency+@"',opts.rates||{});
   const count=(compact,exact,zh)=>opts.tokenUnit==='exact'?exact:opts.tokenUnit==='zh'?zh:compact;
   const visible=x=>x&&x.getBoundingClientRect().width>0&&x.getBoundingClientRect().height>0;
   return opts.currency==='"+currency+@"'&&root?.dataset.state==='"+state+@"'&&root.dataset.basis==='"+basis+@"'&&
    visible(n)&&visible(v)&&root.contains(n)&&root.contains(v)&&n.textContent.trim()===("+token+@")&&v.textContent.trim()===("+amount+@")&&
    (mode?.tagName==='BUTTON')==="+(button?"true":"false")+@"&&
    (!root.dataset.basis||mode?.textContent.trim()===(root.dataset.state==='usage'?'本周已用':'满额估算'))&&
    (!'"+note+@"'||(n.title+' '+v.title).includes('"+note+@"'))&&a('pt-quota-plan')?.textContent.trim()==='Pro Max'&&
    a('pt-quota-dashboard')?.querySelectorAll('.pt-local-period').length===1;
  })()";
  await Wait(code,"weekly "+state+" "+basis+" "+currency+" "+token+" "+amount);
 }
 static async Task WeeklyCurrency(string currency){
  await Js("a('agy-tab-5').click()");
  await Wait("!!a('agy-settings-cat-features')","currency preferences for weekly numbers");
  await Js("a('agy-settings-cat-features').click()");
  await HaloChoice("pt-option-currency","currency",currency);
 }
 static async Task WeeklyBreakdown(){
  const string usage="count('36M','36,000,000','3600万')",estimate="'≈'+count('96M','96,000,000','9600万')";
  const string toggle="a('pt-quota-mode-weekly-0').click()";
  using(var replay=new QuotaReplay()){
   string late=await replay.Begin('a');
   await WeeklyNumbers("loading","","'统计中…'","'计价中…'");
   replay.Reply(await replay.Begin('b'),'b',"ok");
   if(!replay.EarlierLedgerCancelled)throw new Exception("superseded quota ledger request was not cancelled");
   await WeeklyNumbers("estimate","full",estimate,"'≈'+fx(50)",true);
   replay.Reply(late,'a',"no_usage");
   await Shot("pro-max-full-estimate");
   await WeeklyNumbers("estimate","full",estimate,"'≈'+fx(50)",true);
   await Js(toggle);
   await WeeklyNumbers("usage","usage",usage,"'≈'+fx(18.75)",true);
   await NoShortQuota("weekly complete usage");
   await Shot("pro-max-used-this-week");
   await Js(toggle);
   await WeeklyNumbers("estimate","full",estimate,"'≈'+fx(50)",true);

   replay.Reply(await replay.Begin('c'),'c',"partial");
   await WeeklyNumbers("usage","usage",usage,"'部分 ≈'+fx(12.5)",true,"USD","3/4");
   await Js(toggle);
   await WeeklyNumbers("estimate","full",estimate,"'缺少报价'",true);
   replay.Reply(await replay.Begin('d'),'d',"unpriced");
   await WeeklyNumbers("usage","usage",usage,"'缺少报价'",true);
   replay.Reply(await replay.Begin('e',99.5),'e',"below_threshold",99.5);
   await WeeklyNumbers("usage","usage",usage,"'≈'+fx(18.75)",false,"USD","不足 1%");
   replay.Reply(await replay.Begin('f'),'f',"stable_segment");
   await WeeklyNumbers("estimate","segment","'≈'+count('108M','108,000,000','1.08亿')","'≈'+fx(54)",true,"USD","按稳定区间推算");
   await Js(toggle);
   await WeeklyNumbers("usage","usage",usage,"'≈'+fx(18.75)",true);
   replay.Reply(await replay.Begin('0'),'0',"no_usage");
   await WeeklyNumbers("empty","","'暂无用量'","'暂无计价'");

   // A different snapshot (including a legacy reply without an identity)
   // cannot fill this cycle. One automatic read is allowed, then a retry.
   replay.Reply(await replay.Begin('1'),'-',"ok");
   replay.Reply(await replay.Begin('2',62.5,false),'3',"ok");
   await WeeklyNumbers("changed","","'记录已更新'","'待统计'",true);
   await Js(toggle);
   replay.Reply(await replay.Begin('4',62.5,false),'4',"error");
   await WeeklyNumbers("error","","'读取失败'","'待统计'",true);
   await Js(toggle);
   replay.Reply(await replay.Begin('-',62.5,false),'-',"ok");
   await WeeklyNumbers("estimate","full",estimate,"'≈'+fx(50)",true);

   replay.Drained();
  }
  // Preference categories can issue their own real quota-probe requests.
  // Keep the replay detached while changing the isolated display currency.
  await WeeklyCurrency("CNY");
  using(var replay=new QuotaReplay()){
   await Js("a('agy-tab-3').click()");
   replay.Reply(await replay.Begin('5',62.5,false),'5',"ok");
   await WeeklyNumbers("estimate","full",estimate,"'≈'+fx(50)",true,"CNY");
   await Js(toggle);
   await WeeklyNumbers("usage","usage",usage,"'≈'+fx(18.75)",true,"CNY");
   replay.Drained();
  }
  await WeeklyCurrency("USD");
  Log("PASS weekly amounts, full and segment estimates, partial and missing prices, stale/changed/error recovery, USD and CNY");
 }
 static async Task HistoryValues(bool tokens,bool manual=false,bool previous=false){
  const string check=@"(()=>{
   const weekly=k=>a('pt-weekly-'+k),compact=x=>(x||'').replace(/\s/g,'');
   const has=(k,v)=>compact(weekly(k)?.querySelector('strong')?.textContent)===compact(v);
   const opts=__ptSuite.options(),money=x=>__ptMoney.formatCurrency(x,'USD',opts.rates||{});
   const n=(short,exact,zh)=>opts.tokenUnit==='exact'?exact:opts.tokenUnit==='zh'?zh:short;
   const tokens=__TOKENS__,manual=__MANUAL__,direction=manual||tokens?'increase':'decrease';
   const box=weekly('comparison'),pct=manual?25:20;
   if(a('pt-quota-weekly-history')?.dataset.state!=='ready'||opts.currency!=='USD'||
      weekly('tokens')?.getAttribute('aria-pressed')!==String(tokens)||
      weekly('costUsd')?.getAttribute('aria-pressed')!==String(!tokens)||
      box?.dataset.direction!==direction||!compact(box.textContent).match(new RegExp('(?:^|[^\\d.])'+pct+'(?:\\.0+)?%')))return false;
   const expected=tokens?[n('1.92M','1,920,000','192万'),n('1.6M','1,600,000','160万'),
     n('19.2M','19,200,000','1920万'),n('38.4M','38,400,000','3840万'),n('96M','96,000,000','9600万')]:
     (manual?[1.25,1,12.5,25,50]:[1,1.25,10,20,50]).map(money);
   if(tokens&&__PREVIOUS__)expected.splice(2,3,n('16M','16,000,000','1600万'),n('32M','32,000,000','3200万'),n('80M','80,000,000','8000万'));
   return ['current','previous','pro-prolite','pro-pro','pro-promax'].every((id,i)=>has(id,expected[i]));
  })()";
  await Wait(check.Replace("__TOKENS__",tokens?"true":"false").Replace("__MANUAL__",manual?"true":"false").Replace("__PREVIOUS__",previous?"true":"false"),
   "normalized Plus amounts, change and all three Pro tiers "+(tokens?"tokens":manual?"manual":"USD"));
 }
 static async Task HistoryChart(QuotaReplay replay,bool light){
  string keys=new JavaScriptSerializer().Serialize(new[]{7,5,4,3,2,1,0}.Select(i=>replay.Reset(i).ToString()).ToArray());
  const string check=@"(()=>{
   const keys=__KEYS__,light=__LIGHT__,chart=a('pt-unit-plot'),section=a('pt-quota-weekly-history');
   if(!chart||!section||chart.tagName.toLowerCase()!=='svg'||document.documentElement.style.colorScheme!==(light?'light':'dark')||
      (light?innerWidth>600:innerWidth<1000))return false;
   const children=tag=>Array.from(chart.querySelectorAll('[data-testid=pt-unit-'+tag+']'));
   const hits=children('hit'),points=children('point'),paths=children('path'),bounds=chart.getBoundingClientRect();
   // A correctly sized plot can still clip the first digit in its separate
   // y-axis SVG. Measure the rendered glyphs after each metric/width change.
   const axis=section.querySelector('.pt-unit-y-axis'),ticks=Array.from(axis?.querySelectorAll('text')||[]);
   if(!ticks.length||!ticks.every(tick=>{
    const b=tick.getBBox(),width=Math.min(axis.width.baseVal.value,axis.getBoundingClientRect().width);
    return tick.textContent.trim()&&b.width>0&&b.height>0&&b.x>=1&&b.x+b.width<=width;
   }))return false;
   if(hits.length!==7||points.length!==6||paths.length!==2||paths.some(p=>p.getTotalLength()<=0)||
      !hits.every((el,i)=>el.dataset.key===keys[i]&&el.dataset.valid===String(i!==3)&&
       (!i||hits[i-1].getBoundingClientRect().left<el.getBoundingClientRect().left))||
      points.some(p=>p.dataset.key===keys[3])||bounds.width<180||bounds.height<70||bounds.left< -1||bounds.right>innerWidth+1)return false;
   if(keys.slice().reverse().some((key,i)=>a('pt-weekly-row-'+i)?.dataset.reset!==key))return false;
   const clean=!/fixture-only|TEST-ACCOUNT-NOT-FOR-DISPLAY|[a-f0-9]{24}|[\w.-]+@[\w.-]+/.test(section.innerText);
   return clean&&[section,a('pt-unit-chart')].every(e=>e&&e.scrollWidth<=e.clientWidth+2);
  })()";
  await Wait(check.Replace("__KEYS__",keys).Replace("__LIGHT__",light?"true":"false"),
   "seven synthetic weeks, one sample gap, one calendar gap, two SVG segments "+(light?"light narrow":"dark wide"));
 }
 static async Task SelectedWeek(QuotaReplay replay,int index){
  const string check=@"(()=>{
   const reset=__RESET__,date=ms=>{const d=new Date(ms);return [d.getFullYear(),String(d.getMonth()+1).padStart(2,'0'),String(d.getDate()).padStart(2,'0')].join('/')};
   const selected=a('pt-weekly-selected'),hits=Array.from(a('pt-unit-plot')?.querySelectorAll('[data-testid=pt-unit-hit][aria-pressed=true]')||[]);
   return hits.length===1&&hits[0].dataset.key===String(reset)&&selected?.dataset.reset===String(reset)&&
    [reset,reset-604800000].some(ms=>selected.textContent.includes(date(ms)));
  })()";
  await Wait(check.Replace("__RESET__",replay.Reset(index).ToString()),"selected weekly date "+index);
 }
 static async Task ChartAction(QuotaReplay replay,int index,string action){
  const string script=@"(()=>{
   const el=Array.from(a('pt-unit-plot').querySelectorAll('[data-testid=pt-unit-hit]')).find(i=>i.dataset.key==='__RESET__');
   const type='__EVENT__',r=el.getBoundingClientRect(),opts={bubbles:true,composed:true,cancelable:true,clientX:r.left+r.width/2,clientY:r.top+r.height/2};
   if(type.startsWith('pointer'))el.dispatchEvent(new PointerEvent(type,{...opts,pointerType:'mouse'}));
   else if(type==='click')el.dispatchEvent(new MouseEvent(type,opts));
   else el.dispatchEvent(new KeyboardEvent('keydown',{...opts,key:type}));
   return true;
  })()";
  if(await Js(script.Replace("__RESET__",replay.Reset(index).ToString()).Replace("__EVENT__",action))!="true")
   throw new Exception("no matching chart hit target");
 }
 static async Task QualitySelection(QuotaReplay replay,bool tokens){
  const string check=@"(()=>{
   const weekly=k=>a('pt-weekly-'+k),plain=el=>(el?.textContent||'').replace(/[\s,]/g,'');
   const reset=__RESET__,useTokens=__TOKENS__,opts=__ptSuite.options(),money=x=>__ptMoney.formatCurrency(x,'USD',opts.rates||{});
   const n=(short,exact,zh)=>opts.tokenUnit==='exact'?exact:opts.tokenUnit==='zh'?zh:short;
   const unit=useTokens?n('300K','300000','30万'):money(.36),full=useTokens?n('6M','6000000','600万'):money(7.2);
   const section=a('pt-quota-weekly-history'),plot=a('pt-unit-plot'),evidence=weekly('observation'),change=weekly('comparison');
   if(!plot||!evidence||section?.dataset.state!=='ready'||opts.currency!=='USD'||
      weekly(useTokens?'tokens':'costUsd')?.getAttribute('aria-pressed')!=='true'||
      change?.dataset.direction!=='unknown'||change.dataset.confidence!=='low'||!plain(change).includes('不参与环比')||plain(change).includes('%')||
      weekly('selected')?.dataset.reset!==String(reset)||plain(weekly('selected')?.querySelector('strong'))!=='1×Plus='+unit||
      plain(weekly('previous')?.querySelector('strong'))!==unit||!plain(weekly('legend')).includes('不连线'))return false;
   const children=k=>Array.from(plot.querySelectorAll('[data-testid=pt-unit-'+k+']'));
   const points=children('point'),paths=children('path'),dot=points[3],hit=children('hit')[3];
   if(points.length!==5||paths.length!==1||!hit||hit.dataset.key!==String(reset)||hit.dataset.valid!=='true'||
      hit.dataset.sample!=='short_window'||hit.getAttribute('aria-pressed')!=='true'||hit.getBoundingClientRect().width<=0||
      dot.dataset.key!==hit.dataset.key||dot.dataset.sample!=='short_window'||!dot.matches('.is-short-sample.is-selected')||
      dot.getBoundingClientRect().width<=0||!points.every((p,i)=>p.dataset.key===String(reset+(i-3)*604800000)))return false;
   // The three healthy weeks form a real line. Neither adjacent edge may
   // touch the low estimate, and a line bridging straight over it also fails.
   const vertices=Array.from(paths[0].getAttribute('d').matchAll(/[ML](-?[\d.]+)\s+(-?[\d.]+)/g));
   if(paths[0].getTotalLength()<=0||vertices.length!==3||!vertices.every((v,i)=>
      Math.abs(+v[1]-points[i].cx.baseVal.value)<.02&&Math.abs(+v[2]-points[i].cy.baseVal.value)<.02)||
      dot.cy.baseVal.value<=Math.max(points[2].cy.baseVal.value,points[4].cy.baseVal.value))return false;
   const ink=getComputedStyle(dot),outline=getComputedStyle(points[0]),badge=evidence.querySelector('.pt-weekly-confidence[data-level=low]');
   if(!badge||ink.fill!==outline.fill||ink.fill===ink.stroke||ink.stroke!==getComputedStyle(badge).color||parseFloat(ink.strokeWidth)<=2)return false;
   const clock=ms=>{const d=new Date(ms);return [d.getHours(),d.getMinutes(),d.getSeconds()].map(x=>String(x).padStart(2,'0')).join(':')};
   const first=reset-604800000+18000000,time=plain(weekly('observed-time')),raw=plain(weekly('measured'));
   const pricing=plain(weekly('pricing')),math=plain(weekly('projection'));
   return evidence.dataset.sample==='short_window'&&evidence.dataset.confidence==='low'&&evidence.getBoundingClientRect().height>0&&
    plain(evidence).includes('短时样本')&&time.includes(clock(first))&&time.includes(clock(first+750000))&&time.includes('12.5分钟')&&
    raw.includes('4次请求')&&raw.includes('12个百分点')&&raw.includes('720000Token')&&raw.includes('API参考费$0.864')&&
    pricing.includes('已配对扣量的计价覆盖率100%')&&pricing.includes('不代表整周覆盖')&&
    math.includes((useTokens?'720000Token':'$0.864')+'×100÷12≈'+full)&&math.includes('1×Plus'+full+'÷20≈'+unit);
  })()";
  await Wait(check.Replace("__RESET__",replay.Reset(1).ToString()).Replace("__TOKENS__",tokens?"true":"false"),
   "selectable hollow short sample, isolated paths, evidence and Plus formula "+(tokens?"Token":"USD"));
 }
 static async Task WeeklyEstimateQuality(QuotaReplay replay){
  replay.HistoryReply(await replay.BeginHistory('e'),'e',"quality");
  await Wait("a('pt-quota-weekly-history')?.dataset.state==='ready'&&!!a('pt-unit-plot')?.querySelector('.is-short-sample')","quality replay loaded");
  await SelectedWeek(replay,0);
  await Js("a('pt-quota-weekly-history').scrollIntoView({block:'start',behavior:'instant'})");
  const string tip=@"(()=>{
   const t=a('pt-unit-tooltip'),delta=t?.querySelector('.pt-unit-tip-delta');
   return t?.getBoundingClientRect().width>0&&delta?.dataset.trend==='unknown'&&
    delta.textContent.includes('__REASON__')&&delta.textContent.includes('不参与环比')&&!delta.textContent.includes('%')&&
    t.querySelector('.pt-unit-tip-value')?.textContent===__ptMoney.formatCurrency(__AMOUNT__,'USD',__ptSuite.options().rates||{});
  })()";
  await ChartAction(replay,1,"pointerover");
  await Wait(tip.Replace("__REASON__","短时样本").Replace("__AMOUNT__","0.36"),"short observation tooltip keeps the low dollar estimate");
  await ChartAction(replay,1,"click");
  await SelectedWeek(replay,1);
  await ChartAction(replay,1,"pointerout");
  await ChartAction(replay,0,"pointerover");
  await Wait(tip.Replace("__REASON__","上期样本有限").Replace("__AMOUNT__","1"),"the next cycle cannot compare against a short prior sample");
  await ChartAction(replay,0,"pointerout");
  await Wait("!a('pt-unit-tooltip')","short observation evidence unobstructed");
  await QualitySelection(replay,false);
  await Shot("weekly-estimate-quality");
  await Js("a('pt-weekly-tokens').click()");
  await QualitySelection(replay,true);
  await Js("a('pt-weekly-costUsd').click()");
  await QualitySelection(replay,false);
  Log("PASS short weekly sample: selectable estimate, adjacent lines and comparisons suppressed, matched coverage and per-Plus USD/Token evidence");
 }
 static async Task AnchoredView(QuotaReplay replay,bool week=true,bool tokens=false,bool compact=false,bool manual=false){
  const string check=@"(()=>{
   const w=k=>a('pt-weekly-'+k),words=n=>(n?.textContent||'').replace(/[\s,]/g,''),h=a('pt-quota-weekly-history');
   const week=__WEEK__,tokens=__TOKENS__,manual=__MANUAL__,head=__HEAD__,span=604800000;
   const plot=a('pt-unit-plot'),raw=w('raw-0'),quota=a('pt-quota-weekly-0'),change=w('comparison');
   if(!plot||!raw||!quota||!change||h?.dataset.state!=='ready'||h.dataset.basis!==(week?'weekly':'reset')||
      w('basis-week')?.getAttribute('aria-pressed')!==String(week)||w('basis-reset')?.getAttribute('aria-pressed')!==String(!week)||
      w(tokens?'tokens':'costUsd')?.getAttribute('aria-pressed')!=='true'||(__NARROW__?innerWidth>600:innerWidth<1000))return false;
   // Native availability comes from the top card. Even a changed conversion
   // factor must not replace its measured percentage with a weekly estimate.
   const d=new Date(head),two=n=>String(n).padStart(2,'0');
   const when=two(d.getMonth()+1)+'/'+two(d.getDate())+two(d.getHours())+':'+two(d.getMinutes());
   if(!words(raw).includes('周限额·7天')||!words(raw).includes('已用37.5%')||
      !words(quota.querySelector('.pt-local-quota-value')).includes('剩余62.5%')||
      quota.querySelector('[role=meter]')?.getAttribute('aria-valuenow')!=='62.5'||!words(quota).includes('重置'+when))return false;
   const opts=__ptSuite.options(),usd=n=>__ptMoney.formatCurrency(n,'USD',opts.rates||{}),unit=(m,cn)=>opts.tokenUnit==='exact'?String(m*1e6):opts.tokenUnit==='zh'?cn+'万':m+'M';
   const cur=tokens?unit(1.92,192):usd(manual?1.25:1);
   const prev=tokens?(week?unit(1.6,160):unit(1.8,180)):usd(week?(manual?1.04:1.25):1.4);
   const value=k=>words(w(k)?.querySelector('strong'));
   const changePct=Number(words(change).match(/([\d.]+)%/)?.[1]);
   if(opts.currency!=='USD'||value('current')!==cur||value('previous')!==prev||
      !words(w('current')).includes(week?'本周满额预测':'本期')||!words(w('previous')).includes(week?'上周满额预测':'上期')||
      !words(change).includes(week?'相比上周':'本期较上期')||change.dataset.direction!==(tokens||manual?'increase':'decrease')||
      changePct!==(week?(manual?20.2:20):(tokens?6.7:28.6)))return false;
   const nodes=k=>Array.from(plot.querySelectorAll('[data-testid=pt-unit-'+k+']'));
   const dots=nodes('point'),hits=nodes('hit'),lines=nodes('path'),weak=plot.querySelector('.pt-unit-dot.is-short-sample');
   const axis=h.querySelector('.pt-unit-y-axis'),labels=Array.from(axis?.querySelectorAll('text')||[]);
   if(!labels.length||!labels.every(t=>{const b=t.getBBox();return b.width>0&&b.x>=1&&b.x+b.width<=Math.min(axis.width.baseVal.value,axis.getBoundingClientRect().width)})||
      h.scrollWidth>h.clientWidth+2||plot.getBoundingClientRect().width<180||hits.length!==dots.length)return false;
   if(!week)return dots.length===9&&weak?.dataset.key==='__WEAK__'&&lines.length===2&&
    !w('composition')&&w('observation')?.dataset.sample==='short_window'&&w('selected')?.dataset.reset==='__WEAK__'&&
    value('selected')==='1×Plus='+(tokens?(opts.tokenUnit==='exact'?'300000':opts.tokenUnit==='zh'?'30万':'300K'):usd(.36));
   if(change.dataset.confidence!=='low'||!words(w('confidence-note')).includes('仅部分区间计入')||
      weak||dots.length!==7||lines.length!==1||!dots.every((el,i)=>el.dataset.key===String(head-(6-i)*span))||
      !hits.every((el,i)=>el.dataset.key===dots[i].dataset.key&&el.dataset.valid==='true'))return false;
   const vertices=Array.from(lines[0].getAttribute('d').matchAll(/[ML](-?[\d.]+)\s+(-?[\d.]+)/g));
   return vertices.length===7&&vertices.every((v,i)=>Math.abs(+v[1]-dots[i].cx.baseVal.value)<.02&&Math.abs(+v[2]-dots[i].cy.baseVal.value)<.02)&&
     hits[5].getAttribute('aria-label')?.includes(prev)&&hits[6].getAttribute('aria-label')?.includes(cur);
  })()";
  await Wait(check.Replace("__HEAD__",replay.Reset(0).ToString()).Replace("__WEAK__",replay.ShortReset.ToString())
   .Replace("__WEEK__",week?"true":"false").Replace("__TOKENS__",tokens?"true":"false")
   .Replace("__NARROW__",compact?"true":"false").Replace("__MANUAL__",manual?"true":"false"),
   "native balance, weighted Plus forecast, curve and axis "+(week?"week ":"reset ")+(tokens?"tokens ":"USD ")+(compact?"narrow":manual?"custom factors":"wide"));
 }
 static async Task HistoryFactors(QuotaReplay replay,char key,bool anchored=false){
  string previous=replay.Reset(1).ToString();
  const string open="a('pt-weekly-settings').click()",apply="a('pt-weekly-apply').click()";
  string select="(()=>{const el=a('pt-weekly-period-select');Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype,'value').set.call(el,'"+previous+"');el.dispatchEvent(new Event('change',{bubbles:true}));return true})()";
  await Js(open);
  await Wait("a('pt-weekly-factor-promax')?.value===''&&a('pt-weekly-period-select')?.value==='"+replay.Reset(0)+"'","unmodified defaults and current period");
  await SetValue("a('pt-weekly-factor-promax')","0");
  await Js(apply);
  await Wait("a('pt-weekly-settings-panel')?.querySelector('[role=alert]')?.textContent.includes('0.01')","invalid plan factor rejected before saving");
  replay.Drained();
  await SetValue("a('pt-weekly-factor-promax')","40");
  await Js(select);
  await Wait("a('pt-weekly-period-select')?.value==='"+previous+"'","previous Pro plan selected");
  await SetValue("a('pt-weekly-period-factor')","25");
  await Wait("!a('pt-weekly-apply').disabled&&a('pt-weekly-factor-promax').value==='40'&&a('pt-weekly-period-factor').value==='25'","two independent factor fields");
  await Js(apply);
  replay.HistoryReply(await replay.HistoryRequest(key,"manual"),key,anchored?"anchored-manual":"manual");
  if(anchored)await AnchoredView(replay,true,false,false,true);
  else await HistoryValues(false,true);
  await Js(open);
  await Wait("a('pt-weekly-factor-promax')?.value==='40'","reopen the saved plan factor");
  await Js(select);
  await Wait("a('pt-weekly-period-factor')?.value==='25'","reopen the saved previous-week factor");
  await Js("a('pt-weekly-reset').click()");
  await Wait("a('pt-weekly-period-factor')?.value===''&&a('pt-weekly-factor-promax')?.value===''","clear both override fields locally");
  await Js(apply);
  replay.HistoryReply(await replay.HistoryRequest(key,"reset"),key,anchored?"anchored":"normal");
  if(anchored)await AnchoredView(replay);
  else await HistoryValues(false);
 }
 static async Task JoinedWeeks(QuotaReplay replay,CoreWebView2Controller controller,object original,object compact){
  var wide=original.GetType().GetMethod("Copy",flags).Invoke(original,null);
  Set(wide,"h",1196);Set(wide,"ch",1196);
  const string metric="a('pt-weekly-tokens').click()",price="a('pt-weekly-costUsd').click()";
  const string byWeek="a('pt-weekly-basis-week').click()",byReset="a('pt-weekly-basis-reset').click()";
  const string top="a('pt-quota-dashboard').scrollIntoView({block:'start',behavior:'instant'})";
  const string clear=@"(()=>{
   const q=a('pt-quota-weekly-0'),p=a('pt-unit-plot'),axis=a('pt-quota-weekly-history')?.querySelector('.pt-unit-y-axis');
   const visible=e=>{const r=e?.getBoundingClientRect();return r?.width>0&&r.height>0&&r.top>=0&&r.bottom<=innerHeight&&r.left>=0&&r.right<=innerWidth+1};
   return innerHeight>=1120&&!a('pt-unit-tooltip')&&[q,p,axis,a('pt-weekly-selected')].every(visible)&&
    !/fixture-only|TEST-ACCOUNT-NOT-FOR-DISPLAY|[\w.-]+@[\w.-]+/.test(a('pt-quota-dashboard').innerText);
  })()";
  const string parts=@"(()=>{
   const box=a('pt-weekly-composition'),rows=Array.from(box?.querySelectorAll('.pt-weekly-part')||[]);
   const included=rows.filter(r=>r.dataset.included==='true'),out=rows.find(r=>r.dataset.included==='false');
   const cost=n=>__ptMoney.formatCurrency(n,'USD',__ptSuite.options().rates||{});
   return box?.open&&rows.length===3&&included.length===2&&out?.dataset.reset==='__SHORT__'&&
    out.textContent.includes('短时样本')&&out.querySelector('.pt-weekly-inspect')?.getBoundingClientRect().width>0&&
    included.some(r=>r.dataset.reset==='__FIRST__'&&r.textContent.includes(cost(.8)))&&
    included.some(r=>r.dataset.reset==='__LAST__'&&r.textContent.includes(cost(1.4)));
  })()";
  const char id='6';
  try{
   controller.RasterizationScale=1.0;
   ApplyHostSpot(wide);
   string ticket=await replay.BeginHistory(id);
   await Wait("a('pt-quota-weekly-history')?.dataset.state==='loading'&&!a('pt-unit-plot')&&a('pt-weekly-raw-0')?.textContent.includes('37.5%')",
    "new scope shows the actual native balance before history");
   replay.HistoryReply(ticket,id,"anchored");
   await AnchoredView(replay);
   await SelectedWeek(replay,0);
   await NoShortQuota("anchored weekly balance");
   await Js(top);
   await Wait(clear,"native card, axes and anchored plot completely visible");
   await Shot("weekly-anchored-overview");

   await ChartAction(replay,1,"click");
   await SelectedWeek(replay,1);
   await Js(metric);
   controller.RasterizationScale=1.2;
   ApplyHostSpot(compact);
   await AnchoredView(replay,true,true,true);
   await SelectedWeek(replay,1);
   await Js("a('pt-weekly-refresh').click()");
   string retry=await replay.HistoryRequest(id,null,true);
   await Wait("a('pt-quota-weekly-history')?.dataset.state==='loading'&&a('pt-weekly-refresh')?.disabled&&!!a('pt-unit-plot')","same scope keeps the weekly plot while refreshing");
   replay.HistoryReply(retry,id,"anchored");
   await AnchoredView(replay,true,true,true);
   await SelectedWeek(replay,1);

   controller.RasterizationScale=1.0;
   ApplyHostSpot(wide);
   await Js(price);
   await AnchoredView(replay);
   await SelectedWeek(replay,1);
   await Js("a('pt-weekly-composition').querySelector('summary').click()");
   await Wait(parts.Replace("__SHORT__",replay.ShortReset.ToString()).Replace("__FIRST__",(replay.ShortReset-86400000L).ToString()).Replace("__LAST__",replay.Reset(1).ToString()),
    "two priced resets weighted once, short observation retained but excluded");
   await Js("a('pt-quota-weekly-history').scrollIntoView({block:'start',behavior:'instant'})");
   await Wait("a('pt-unit-plot').getBoundingClientRect().top>0&&a('pt-weekly-composition').getBoundingClientRect().bottom<innerHeight-24","plot and complete three-part evidence in view");
   await Shot("weekly-anchored-breakdown");
   await Js("a('pt-weekly-composition').querySelector('.pt-weekly-part[data-included=false] .pt-weekly-inspect').click()");
   await AnchoredView(replay,false);
   await Wait("a('pt-weekly-observation')?.textContent.includes('12.5 分钟')&&a('pt-weekly-projection')?.textContent.includes('$0.864')","short cycle original timing and amount");
   await Wait("a('pt-weekly-official')?.textContent.replace(/\\s+/g,'').includes('已用17.5%→29.5%')","drilled-in short cycle has its own reported balance readings");
   await Js(top);
   await Wait(clear+"&&a('pt-weekly-projection').getBoundingClientRect().bottom<=innerHeight","original cycle plot and explanation completely visible");
   await Shot("weekly-reset-short-sample");
   await Js(metric);
   await AnchoredView(replay,false,true);
   await Js(byWeek);
   await AnchoredView(replay,true,true);
   await SelectedWeek(replay,1);
   await Js(byReset);
   await AnchoredView(replay,false,true);
   await ChartAction(replay,0,"click");
   await SelectedWeek(replay,0);
   await Js(byWeek);
   await SelectedWeek(replay,1);
   await ChartAction(replay,0,"click");
   await Js(price);
   await AnchoredView(replay);
   await SelectedWeek(replay,0);
   await HistoryFactors(replay,id,true);
   replay.Drained();
  }finally{
   ApplyHostSpot(original);controller.RasterizationScale=1.2;
  }
  Log("PASS seven-day grouping: live quota separate from matched usage, weighted Plus USD/Token, drill into excluded short cycle, preserved selection, refresh and plan factors");
 }
 static async Task WeeklyHistory(){
  var controller=(CoreWebView2Controller)Get(panel,"controller");
  var automatic=controller.ShouldDetectMonitorScaleChanges;
  var scale=controller.RasterizationScale;
  var original=Get(panel,"area");
  var compact=original.GetType().GetMethod("Copy",flags).Invoke(original,null);
  Set(compact,"light",true);Set(compact,"fill",Color.White);Set(compact,"accent",Color.Empty);
  Set(compact,"w",648);Set(compact,"cw",648);Set(compact,"h",1176);Set(compact,"ch",1176);
  const string scroll="a('pt-quota-weekly-history').scrollIntoView({block:'start',behavior:'instant'})";
  const string retry="a('pt-weekly-retry').click()";
  using(var replay=new QuotaReplay(true)){
   try{
    controller.ShouldDetectMonitorScaleChanges=false;controller.RasterizationScale=1.2;
    await Js("a('agy-tab-3').click()");
    string earlier=await replay.BeginHistory('8',false);
    await Wait("a('pt-quota-weekly-history')?.dataset.state==='loading'&&a('pt-quota-breakdown-weekly-0')?.dataset.state==='estimate'","history does not block the current quota");
    replay.HistoryReply(await replay.BeginHistory('9'),'9');
    if(!replay.EarlierReadCancelled)throw new Exception("superseded weekly history request was not cancelled");
    await HistoryValues(false);
    replay.HistoryReply(earlier,'8',"gap");
    await Js(scroll);
    await HistoryChart(replay,false);
    await SelectedWeek(replay,0);
    await NoShortQuota("weekly comparison");
    await Shot("weekly-history-reference-dark");
    await HistoryValues(false);

    await ChartAction(replay,1,"pointerover");
    await Wait("a('pt-unit-tooltip')?.getBoundingClientRect().width>0","pointer shows the historical interval");
    await ChartAction(replay,1,"pointerout");
    await ChartAction(replay,1,"click");
    await SelectedWeek(replay,1);
    await Js("a('pt-weekly-tokens').click()");
    await HistoryValues(true,false,true);
    await SelectedWeek(replay,1);
    await ChartAction(replay,1,"Home");
    await SelectedWeek(replay,7);
    await ChartAction(replay,7,"End");
    await SelectedWeek(replay,0);
    await ChartAction(replay,0,"ArrowLeft");
    await SelectedWeek(replay,1);
    await ChartAction(replay,1,"ArrowRight");
    await SelectedWeek(replay,0);

    await ChartAction(replay,0,"Escape");
    await Wait("!a('pt-unit-tooltip')","dismiss chart details before compact preview");
    ApplyHostSpot(compact);
    await HistoryChart(replay,true);
    await HistoryValues(true);
    await Js(scroll);
    await Shot("weekly-history-tokens-light-compact");
    ApplyHostSpot(original);
    await HistoryChart(replay,false);
    await Js("a('pt-weekly-costUsd').click()");
    await HistoryValues(false);
    await Js("a('pt-weekly-ledger').querySelector('summary').click()");
    await Wait("a('pt-weekly-ledger').open&&a('pt-weekly-row-6').getBoundingClientRect().height>0","show dated details for every observed week");
    await Js("a('pt-weekly-row-2').click()");
    await SelectedWeek(replay,2);
    await Js("a('pt-weekly-row-0').click()");
    await SelectedWeek(replay,0);
    await Js("a('pt-weekly-ledger').querySelector('summary').click()");
    await HistoryFactors(replay,'9');
    await WeeklyEstimateQuality(replay);
    await JoinedWeeks(replay,controller,original,compact);

    // Do not compare against an older week just because the prior one is missing.
    replay.HistoryReply(await replay.BeginHistory('a'),'a',"gap");
    await Wait("a('pt-quota-weekly-history')?.dataset.state==='ready'&&a('pt-weekly-comparison')?.dataset.direction==='unknown'&&!/[0-9]%/.test(a('pt-weekly-comparison').textContent)","no invented percentage across a missing week");
    replay.HistoryReply(await replay.BeginHistory('b'),'c');
    await Wait("a('pt-quota-weekly-history')?.dataset.state==='changed'&&!a('pt-unit-plot')&&!!a('pt-weekly-retry')","ignore history for another snapshot");
    await Js(retry);
    replay.Reply(await replay.BeginHistory('d',false),'d',"error");
    await Wait("a('pt-quota-weekly-history')?.dataset.state==='error'&&!!a('pt-weekly-retry')","history failure has an isolated retry");
    await Js(retry);
    replay.HistoryReply(await replay.HistoryRequest('d',null,true),'d');
    await HistoryValues(false);
    replay.Drained();
   }finally{
    ApplyHostSpot(original);
    controller.RasterizationScale=scale;controller.ShouldDetectMonitorScaleChanges=automatic;
   }
  }
  Log("PASS synthetic weekly full-capacity normalization, three Pro tiers, dated corrections, gaps, SVG navigation, themes and stale response protection");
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
    if(name=="weekly-only")await WeeklyBreakdown();
    if(name=="weekly-only")await WeeklyHistory();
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

#requires -Version 7.2
[CmdletBinding()]
param(
 [string]$OutputDirectory=(Join-Path $PSScriptRoot 'build'),
 [string]$Downloads=(Join-Path $PSScriptRoot '.dependencies'),
 [switch]$Offline,[switch]$WithOfflineLanguage
)
$ErrorActionPreference='Stop'
if(!$IsWindows -or ![Environment]::Is64BitProcess){throw 'Windows x64 and 64-bit PowerShell are required.'}
$node=(Get-Command node.exe -CommandType Application|Select-Object -First 1).Source
if([int](& $node -p 'process.versions.node.split(".")[0]') -lt 24){throw 'Node.js 24 or newer is required.'}
$OutputDirectory=[IO.Path]::GetFullPath($OutputDirectory)
$Downloads=[IO.Path]::GetFullPath($Downloads)
if((Test-Path -LiteralPath $OutputDirectory) -and (Get-ChildItem -LiteralPath $OutputDirectory -Force | Select-Object -First 1)){
 throw 'Choose an empty output folder with -OutputDirectory.'
}
$stage=Join-Path $OutputDirectory 'obj'
$target=Join-Path $OutputDirectory 'plugin'
$ui=Join-Path $target 'PowerTools'
$src=Join-Path $PSScriptRoot 'src'
$tools=Join-Path $PSScriptRoot 'scripts'
@($stage,$ui,$Downloads)|ForEach-Object {[IO.Directory]::CreateDirectory($_)|Out-Null}
function Get-VerifiedPackage([string]$Url,[long]$Size,[string]$Hash){
 $file=Join-Path $Downloads ([IO.Path]::GetFileName($Url))
 if(!(Test-Path -LiteralPath $file)){
  if($Offline){throw ('Missing dependency '+[IO.Path]::GetFileName($file))}
  $tmp=$file+'.'+[guid]::NewGuid().ToString('n')+'.partial'
  Invoke-WebRequest -Uri $Url -OutFile $tmp -MaximumRetryCount 2 -TimeoutSec 90
  if((Get-Item -LiteralPath $tmp).Length -ne $Size -or (Get-FileHash -LiteralPath $tmp).Hash -ne $Hash){throw 'Download failed verification.'}
  [IO.File]::Move($tmp,$file)
 }
 if((Get-Item -LiteralPath $file).Length -ne $Size -or (Get-FileHash -LiteralPath $file).Hash -ne $Hash){throw 'Dependency failed verification.'}
 return $file
}
function Copy-VerifiedMember([string]$Package,[string]$Member,[string]$Destination){
 $archive=[IO.Compression.ZipFile]::OpenRead($Package)
 try{
  $item=$archive.GetEntry($Member)
  $limit=if($Member -cmatch '^translate-(?:en_zh|zh_en)-1_9/model/model\.bin$'){82713318}else{4000000}
  if(!$item -or $item.Length -le 0 -or $item.Length -gt $limit){throw 'Invalid package member.'}
  [IO.Compression.ZipFileExtensions]::ExtractToFile($item,$Destination,$false)
 }finally{$archive.Dispose()}
}
$agy=Get-VerifiedPackage 'https://github.com/WhiteBr1ck/agy-powertools/releases/download/v2.20.30/agy-powertools-v2.20.30.zip' 9650629 'ddb1ef8631aeffdf9ed0703b65b79e6b1fc78e2910716b4e10f3ccc59152adad'
$desktop=Get-VerifiedPackage 'https://github.com/citizenll/codex-powertools/releases/download/v0.6.1/codex-powertools-windows.zip' 2545345 'f77e8f81c4ce84ef87aff819d035b1629e0727eed9079c86bc95b0de64e20a1f'
$sdk=Get-VerifiedPackage 'https://api.nuget.org/v3-flatcontainer/microsoft.web.webview2/1.0.4402.50/microsoft.web.webview2.1.0.4402.50.nupkg' 9837338 'ce932a5fc2e49a050839434eec3d31f8ff0b7cb8e2ffcc79cb541b256f4b1f2b'
Copy-VerifiedMember $agy 'agy-powertools-v2.20.30/lib/native-ui.js' "$stage\native-ui.js"
$upstream=Join-Path $stage 'agy'
[IO.Directory]::CreateDirectory("$upstream\locales")|Out-Null
[IO.Directory]::CreateDirectory("$target\licenses\agy")|Out-Null
$allowed='atomic-fs.mjs','native-ui.js','native-panels.js','native-i18n.js','native-motion.mjs','native-sidebar-monitor.js','prompt-enhance-hotkey.mjs','prompt-enhancer.mjs','native-ssh-paste.mjs','custom-css-themes.mjs','conversation-title-translator.mjs','translator.mjs','intent-predictor.mjs','sensitive-text.mjs','zh-tw.mjs','pricing.mjs','office-preview.mjs','office-preview-vendor.js','calendar-vendor.js','usage-sync.mjs','ai-provider.mjs','external-compaction.mjs','model-context.mjs','proxy.mjs','webdav-client.mjs'
$archive=[IO.Compression.ZipFile]::OpenRead($agy)
try{
 foreach($e in $archive.Entries){
  if($e.FullName -notmatch '^agy-powertools-v2\.20\.30/lib/(.+)$'){continue}
  $rel=$Matches[1]
  if($rel -cin $allowed -or $rel -cmatch '^locales/[A-Za-z0-9-]+\.mjs$'){$to=Join-Path $upstream $rel}
  elseif($rel -cmatch '^vendor/[A-Za-z0-9-]+\.txt$'){$to=Join-Path "$target\licenses\agy" $e.Name}
  else{continue}
  if($e.Length -le 0 -or $e.Length -gt 4000000){throw 'Unexpected AGY file size'}
  [IO.Compression.ZipFileExtensions]::ExtractToFile($e,$to,$false)
 }
}finally{$archive.Dispose()}
Copy-VerifiedMember $desktop 'ui/management.js' "$stage\management.js"
Copy-VerifiedMember $desktop 'lib/cost.mjs' "$target\cost.mjs"
Copy-VerifiedMember $desktop 'lib/pricing.mjs' "$target\pricing.mjs"
Copy-VerifiedMember $sdk 'lib/net462/Microsoft.Web.WebView2.Core.dll' "$target\Microsoft.Web.WebView2.Core.dll"
Copy-VerifiedMember $sdk 'runtimes/win-x64/native/WebView2Loader.dll' "$target\WebView2Loader.dll"
$files=@(
 'board.mjs','community-data.mjs','details.mjs','fast-index.mjs','meter.mjs','powertools.mjs','session-data.mjs','usage-core.mjs',
 'project-labels.mjs','quota-page.mjs',
 'html-assets.mjs','themes.mjs','offline.mjs','translate-local.py','language-hashes.json','conversations.mjs','devices.mjs','workspace.mjs','services.mjs','indicators.mjs','remote.mjs','assistant.mjs','PowerTools/workspace.js','PowerTools/workspace.css','PowerTools/setting-rules.js',
 '.codex-plugin/plugin.json','skills/token-meter/SKILL.md','PowerTools/index.html','PowerTools/stats.html','PowerTools/beam.html','PowerTools/local.js',
 'LICENSE.powertools.txt','LICENSE.upstream.txt','licenses/LICENSE-agy','licenses/LICENSE-citizenll.txt','licenses/LICENSE-font','licenses/LICENSE-icons',
 'licenses/react-dom.txt','licenses/react.txt','licenses/scheduler.txt','licenses/WebView2-LICENSE.txt','licenses/WebView2-NOTICE.txt'
)
foreach($rel in $files){
 $dest=Join-Path $target $rel
 [IO.Directory]::CreateDirectory([IO.Path]::GetDirectoryName($dest))|Out-Null
 [IO.File]::Copy((Join-Path "$PSScriptRoot\plugin" $rel),$dest,$false)
}
foreach($doc in 'LICENSE','THIRD-PARTY.md','README.md','PRIVACY.md'){
 [IO.File]::Copy((Join-Path $PSScriptRoot $doc),(Join-Path $target $doc),$false)
}
& $node "$tools\use-citizenll.mjs" "$stage\management.js" $ui
if($LASTEXITCODE){throw 'Dashboard assembly failed.'}
& $node "$tools\extract-popup.mjs" "$stage\native-ui.js" $ui
if($LASTEXITCODE){throw 'Popup assembly failed.'}
& $node "$tools\assemble-suite.mjs" $upstream $target
if($LASTEXITCODE){throw 'AGY panels failed.'}
& "$tools\icon.ps1" -OutputDirectory $target -Intermediate $stage
& "$tools\build-native.ps1" -OutputDirectory $target -SourceDirectory $src |Out-Null
$fx=Join-Path $env:windir 'Microsoft.NET\Framework64\v4.0.30319'
$refs=@('System.dll','System.Core.dll','System.Security.dll','System.Drawing.dll','System.Windows.Forms.dll','System.Web.Extensions.dll','WPF\WindowsBase.dll','WPF\UIAutomationClient.dll','WPF\UIAutomationTypes.dll')|ForEach-Object { '/reference:'+(Join-Path $fx $_) }
& "$fx\csc.exe" /nologo /utf8output /codepage:65001 /target:winexe /optimize+ /platform:x64 "/win32manifest:$src\inline.manifest" "/win32icon:$stage\meter.ico" "/out:$target\CodexMeterBar.exe" @refs "/reference:$target\Microsoft.Web.WebView2.Core.dll" "$src\Community.cs" "$src\SessionPopup.cs" "$src\Power.cs" "$src\Rich.cs" "$src\Sidebar.cs" "$src\Beam.cs" "$src\Workspace.cs"
if($LASTEXITCODE){throw 'UI compilation failed.'}
[IO.File]::WriteAllText("$target\node-runtime.txt",$node,[Text.UTF8Encoding]::new($false))
$inventory=Get-ChildItem -LiteralPath $target -Recurse -Force -File |ForEach-Object {
 [ordered]@{path=[IO.Path]::GetRelativePath($target,$_.FullName).Replace('\','/');sha256=(Get-FileHash -LiteralPath $_.FullName).Hash}
}
$inventory|ConvertTo-Json | Set-Content -LiteralPath "$OutputDirectory\files.json" -Encoding utf8NoBOM
Write-Host "Windows package built and hashed ($($inventory.Count) files)."

if($WithOfflineLanguage){
 $language=Join-Path $OutputDirectory 'offline-language'
 [void][io.directory]::CreateDirectory($language)
 $python=(Get-Command -CommandType Application python.exe|Select-Object -First 1).Source
 if(!$python){throw 'Optional offline translation requires Python 3.11+ with CTranslate2 and SentencePiece.'}
 $sources=@(
  @('en_zh',70743021,'433e7c4f034d87fbe2353161e05f18646d7999452f801a4e1f0378522b9850ab'),
  @('zh_en',74481402,'62e7af5a3a48b530e47b7b3e5c78c2de79073ecd815750d2bf3ab35b4a67da2d')
 )
 foreach($row in $sources){
  $pair=$row[0]
  $tag='translate-'+$pair+'-1_9'
  $package=Get-VerifiedPackage ('https://argos-net.com/v1/'+$tag+'.argosmodel') $row[1] $row[2]
  [void][io.directory]::CreateDirectory("$language\$pair\model")
  foreach($part in 'metadata.json','README.md','sentencepiece.model','model/config.json','model/model.bin','model/shared_vocabulary.json'){
   Copy-VerifiedMember $package "$tag/$part" "$language\$pair\$part"
  }
 }
 [IO.File]::WriteAllText("$language\python-runtime.txt",$python,[Text.UTF8Encoding]::new($false))
 $li=Get-ChildItem -LiteralPath $language -Recurse -File |ForEach-Object{
  [ordered]@{path=[IO.Path]::GetRelativePath($language,$_.FullName).Replace('\','/');sha256=(Get-FileHash -LiteralPath $_.FullName).Hash}
 }
 $li|ConvertTo-Json|Set-Content -LiteralPath "$OutputDirectory\language-files.json" -Encoding utf8NoBOM
 $demo='{"pair":"en_zh","pieces":["Open a new chat"]}'| & $python -I -S -B -X utf8 "$target\translate-local.py" $language
 if($LASTEXITCODE -or !($demo|ConvertFrom-Json).text){throw 'Offline language engine unavailable.'}
 Write-Host 'Local translation pairs and hashes ready.'
}

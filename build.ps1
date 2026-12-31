#requires -Version 7.2
[CmdletBinding()]
param(
 [string]$OutputDirectory=(Join-Path $PSScriptRoot 'build'),
 [string]$Downloads=(Join-Path $PSScriptRoot '.dependencies'),
 [switch]$Offline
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
  if(!$item -or $item.Length -le 0 -or $item.Length -gt 4000000){throw 'Invalid package member.'}
  [IO.Compression.ZipFileExtensions]::ExtractToFile($item,$Destination,$false)
 }finally{$archive.Dispose()}
}
$agy=Get-VerifiedPackage 'https://github.com/WhiteBr1ck/agy-powertools/releases/download/v2.20.29/agy-powertools-v2.20.29.zip' 9646975 '031ffa37924b75a49a6249dd04dc13f0a2570fc2563733167b96fb2ecd14d212'
$desktop=Get-VerifiedPackage 'https://github.com/citizenll/codex-powertools/releases/download/v0.6.1/codex-powertools-windows.zip' 2545345 'f77e8f81c4ce84ef87aff819d035b1629e0727eed9079c86bc95b0de64e20a1f'
$sdk=Get-VerifiedPackage 'https://api.nuget.org/v3-flatcontainer/microsoft.web.webview2/1.0.4402.50/microsoft.web.webview2.1.0.4402.50.nupkg' 9837338 'ce932a5fc2e49a050839434eec3d31f8ff0b7cb8e2ffcc79cb541b256f4b1f2b'
Copy-VerifiedMember $agy 'agy-powertools-v2.20.29/lib/native-ui.js' "$stage\native-ui.js"
Copy-VerifiedMember $desktop 'ui/management.js' "$stage\management.js"
Copy-VerifiedMember $desktop 'lib/cost.mjs' "$target\cost.mjs"
Copy-VerifiedMember $desktop 'lib/pricing.mjs' "$target\pricing.mjs"
Copy-VerifiedMember $sdk 'lib/net462/Microsoft.Web.WebView2.Core.dll' "$target\Microsoft.Web.WebView2.Core.dll"
Copy-VerifiedMember $sdk 'runtimes/win-x64/native/WebView2Loader.dll' "$target\WebView2Loader.dll"
$files=@(
 'board.mjs','community-data.mjs','details.mjs','fast-index.mjs','meter.mjs','powertools.mjs','session-data.mjs','usage-core.mjs',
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
& "$tools\icon.ps1" -OutputDirectory $target -Intermediate $stage
& "$tools\build-native.ps1" -OutputDirectory $target -SourceDirectory $src |Out-Null
$fx=Join-Path $env:windir 'Microsoft.NET\Framework64\v4.0.30319'
$refs=@('System.dll','System.Core.dll','System.Drawing.dll','System.Windows.Forms.dll','System.Web.Extensions.dll','WPF\WindowsBase.dll','WPF\UIAutomationClient.dll','WPF\UIAutomationTypes.dll')|ForEach-Object { '/reference:'+(Join-Path $fx $_) }
& "$fx\csc.exe" /nologo /utf8output /codepage:65001 /target:winexe /optimize+ /platform:x64 "/win32manifest:$src\inline.manifest" "/win32icon:$stage\meter.ico" "/out:$target\CodexMeterBar.exe" @refs "/reference:$target\Microsoft.Web.WebView2.Core.dll" "$src\Community.cs" "$src\SessionPopup.cs" "$src\Power.cs" "$src\Rich.cs" "$src\Sidebar.cs" "$src\Beam.cs"
if($LASTEXITCODE){throw 'UI compilation failed.'}
[IO.File]::WriteAllText("$target\node-runtime.txt",$node,[Text.UTF8Encoding]::new($false))
$inventory=Get-ChildItem -LiteralPath $target -Recurse -Force -File |ForEach-Object {
 [ordered]@{path=[IO.Path]::GetRelativePath($target,$_.FullName).Replace('\','/');sha256=(Get-FileHash -LiteralPath $_.FullName).Hash}
}
$inventory|ConvertTo-Json | Set-Content -LiteralPath "$OutputDirectory\files.json" -Encoding utf8NoBOM
Write-Host "Windows package built and hashed ($($inventory.Count) files)."

#requires -Version 5.1
[CmdletBinding()]
param(
 [string]$BuildDirectory,
 [string]$InstallRoot,
 [string]$CodexExecutable,
 [switch]$StageOnly,
 [switch]$NoAttach
)
$ErrorActionPreference='Stop'
if([Environment]::OSVersion.Platform -ne 'Win32NT'){throw 'Windows required.'}
if(!$BuildDirectory){$BuildDirectory=Join-Path $PSScriptRoot 'build'}
$base=(Resolve-Path -LiteralPath $BuildDirectory).Path
$package=Join-Path $base 'plugin'
if($StageOnly){
 if($InstallRoot){throw 'StageOnly always uses a new directory under the build directory.'}
 $InstallRoot=Join-Path $base ('rehearsal-'+[guid]::NewGuid().ToString('N'))
}elseif(!$InstallRoot){
 $InstallRoot=Join-Path ([Environment]::GetFolderPath('LocalApplicationData')) 'Programs\CodexTokenMeter'
}
$InstallRoot=[IO.Path]::GetFullPath($InstallRoot)
if(Test-Path -LiteralPath $InstallRoot){throw 'Install root already exists. Your files were left unchanged.'}
if(!$StageOnly){
 if(!$CodexExecutable){
  $candidate=Get-Process -Name codex -ErrorAction SilentlyContinue|Where-Object {$_.Path -like '*\app\resources\codex.exe'}|Select-Object -First 1 -ExpandProperty Path
  if(!$candidate -and (Get-Command Get-AppxPackage -ErrorAction SilentlyContinue)){
   $app=Get-AppxPackage -Name OpenAI.Codex|Select-Object -First 1
   if($app){$candidate=Join-Path $app.InstallLocation 'app\resources\codex.exe'}
  }
  if(!$candidate){$candidate=(Get-Command codex.exe -CommandType Application|Select-Object -First 1).Source}
  $CodexExecutable=$candidate
 }
 $CodexExecutable=(Get-Item -LiteralPath $CodexExecutable).FullName
 if([IO.Path]::GetFileName($CodexExecutable) -ne 'codex.exe'){throw 'Expected the Codex CLI executable.'}
}
$node=(Get-Command -CommandType Application node.exe|Select-Object -First 1).Source
if([int](& $node -p 'parseInt(process.versions.node,10)') -lt 24){throw 'Node.js 24 or newer is required.'}
$manifest=Get-Content -LiteralPath "$base\files.json" -Raw -Encoding utf8|ConvertFrom-Json
$names=[Collections.Generic.HashSet[string]]::new([StringComparer]::OrdinalIgnoreCase)
foreach($entry in $manifest){
 $n=[string]$entry.path
 if(!$names.Add($n) -or $n -notmatch '^[A-Za-z0-9_./-]+$' -or $n.StartsWith('/') -or $n.Contains('..') -or $n -eq '.mcp.json'){throw 'Invalid package entry.'}
 $file=Get-Item -Force -LiteralPath (Join-Path $package $n)
 if($file.LinkType -or $file.PSIsContainer -or (Get-FileHash -LiteralPath $file.FullName).Hash -ne $entry.sha256){throw 'Build output changed.'}
}
foreach($name in 'CodexMeterBar.exe','MeterHost.exe','PowerTools/stats.js','PowerTools/management.js','PowerTools/beam.js','PowerTools/beam.html','PowerTools/beam.css','meter.mjs','.codex-plugin/plugin.json','node-runtime.txt',
 'PowerTools/setting-rules.js','PowerTools/workspace.js','PowerTools/workspace.css','PowerTools/agy-panels.js','PowerTools/amounts.js','PowerTools/dictionaries.js','PowerTools/calendar.js','PowerTools/docx-vendor.js',
 'workspace.mjs','assistant.mjs','conversations.mjs','devices.mjs','remote.mjs','indicators.mjs','services.mjs','office.mjs','currency.mjs','sync-format.mjs','webdav-client.mjs','ai-provider.mjs',
 'offline.mjs','translate-local.py','language-hashes.json','language-rules.mjs','PowerTools/enhance-keys.js','PowerTools/appearance.js','PowerTools/motion.js',
 'project-labels.mjs','quota-page.mjs',
 'assist-rules.mjs','themes.mjs','html-assets.mjs','custom-css-themes.mjs','atomic-fs.mjs'){
 if(!$names.Contains($name)){throw 'Incomplete plugin package.'}
}
$market=Join-Path $InstallRoot '.agents\plugins'
$target=Join-Path $InstallRoot 'plugins\codex-token-meter-power'
[IO.Directory]::CreateDirectory($market)|Out-Null
[IO.File]::Copy("$PSScriptRoot\marketplace.json","$market\marketplace.json",$false)
foreach($entry in $manifest){
 $dest=Join-Path $target $entry.path
 [IO.Directory]::CreateDirectory([IO.Path]::GetDirectoryName($dest))|Out-Null
 [IO.File]::Copy((Join-Path $package $entry.path),$dest,$false)
 if((Get-FileHash -LiteralPath $dest).Hash -ne $entry.sha256){throw 'Installation integrity check failed.'}
}
$settings=@{mcpServers=@{'local-meter'=@{command=(Join-Path $target 'MeterHost.exe');args=@();enabled=$true;startup_timeout_sec=5}}}
[IO.File]::WriteAllText("$target\node-runtime.txt",$node,[Text.UTF8Encoding]::new($false))
[IO.File]::WriteAllText("$target\.mcp.json",($settings|ConvertTo-Json -Depth 6)+[Environment]::NewLine,[Text.UTF8Encoding]::new($false))
$verified=Get-Content -Raw -Encoding UTF8 -LiteralPath "$target\.mcp.json"|ConvertFrom-Json
if($verified.mcpServers.'local-meter'.command -ne "$target\MeterHost.exe"){throw 'Invalid broker path.'}
if(Test-Path -LiteralPath "$base\language-files.json"){
 $records=Get-Content -LiteralPath "$base\language-files.json" -Raw |ConvertFrom-Json
 $language=Join-Path $InstallRoot 'LanguageData\v1'
 if($records.Count -ne 13){throw 'Incorrect optional language inventory'}
 foreach($item in $records){
  if($item.path -cnotmatch '^(?:python-runtime\.txt|(?:en_zh|zh_en)/(?:README\.md|metadata\.json|sentencepiece\.model|model/(?:config\.json|model\.bin|shared_vocabulary\.json)))$'){throw 'Unexpected optional asset'}
  $src=Join-Path "$base\offline-language" $item.path
  if((Get-FileHash -LiteralPath $src).Hash -ne $item.sha256 -or (Get-Item -LiteralPath $src).LinkType){throw 'Language pack mismatch'}
  $file=Join-Path $language $item.path
  [void][IO.Directory]::CreateDirectory([IO.Path]::GetDirectoryName($file))
  [io.file]::Copy($src,$file,$false)
  if((Get-FileHash -LiteralPath $file).Hash -ne $item.sha256){throw 'Language install mismatch'}
 }
}
if($StageOnly){Write-Host 'Staging verified. No plugin registration or UI launch.';return}
$marketResult=& $CodexExecutable plugin marketplace add $InstallRoot --json
if($LASTEXITCODE){throw 'Unable to register the local plugin marketplace.'}
$id='codex-token-meter@codex-meter-local'
$installResult=& $CodexExecutable plugin add $id --json
if($LASTEXITCODE){throw 'Plugin registration failed.'}
$state=& $CodexExecutable plugin list -m codex-meter-local --json|ConvertFrom-Json
$expected=Get-Content -LiteralPath "$target\.codex-plugin\plugin.json" -Raw|ConvertFrom-Json
if($LASTEXITCODE -or !($state.installed|Where-Object {$_.pluginId -eq $id -and $_.enabled -and $_.installed -and $_.version -eq $expected.version})){throw 'Could not verify the installed plugin.'}
if(!$NoAttach -and (Get-Process -Name ChatGPT -ErrorAction SilentlyContinue)){
 Start-Process -FilePath "$target\CodexMeterBar.exe" -WindowStyle Hidden -WorkingDirectory $target -ArgumentList '--attach'
}
Write-Host "Registered and verified $id $($expected.version)."

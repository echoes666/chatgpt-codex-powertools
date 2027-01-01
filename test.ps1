#requires -Version 7.2
[CmdletBinding()]
param([string]$BuildDirectory=(Join-Path $PSScriptRoot 'build'),[switch]$NoView)
$ErrorActionPreference='Stop'
$build=(Resolve-Path -LiteralPath $BuildDirectory).Path
$package=Join-Path $build 'plugin'
$dir=(New-Item -ItemType Directory -Path (Join-Path $build ('test-runs\'+[Guid]::NewGuid().ToString('N')))).FullName
$node=(Get-Command -CommandType Application node.exe|Select-Object -First 1).Source
$tests=Join-Path $PSScriptRoot 'tests'
$oldHome=$env:CODEX_HOME
$oldThread=$env:CODEX_THREAD_ID
$oldLanguageRoot=$env:PT_LANGUAGE_ROOT
Push-Location -LiteralPath $dir
try{
 $env:CODEX_HOME=$dir
 $env:CODEX_THREAD_ID=$null
 $env:PT_LANGUAGE_ROOT=if(Test-Path -LiteralPath "$build\offline-language\python-runtime.txt"){Join-Path $build 'offline-language'}else{$null}
 foreach($check in 'usage','view','scopes','index','preferences','prices','race','chat-boundaries','transfer','offline','themes','workspace','project-labels','quota-page','view-memory'){
  $entry=if($check -in 'view','scopes'){Join-Path $package 'meter.mjs'}else{$package}
  & $node --no-warnings (Join-Path $tests "$check.mjs") $entry
  if($LASTEXITCODE){throw "Failed suite $check"}
 }
 & $node --no-warnings (Join-Path $tests 'broker.mjs') $package
 if($LASTEXITCODE){throw 'Broker tests failed.'}
 if(!$NoView){
  foreach($name in 'CodexMeterBar.exe','Microsoft.Web.WebView2.Core.dll','WebView2Loader.dll','node-runtime.txt'){
   Copy-Item -LiteralPath (Join-Path $package $name) -Destination $dir
  }
  Copy-Item -LiteralPath (Join-Path $package 'PowerTools') -Destination $dir -Recurse
  Get-ChildItem -LiteralPath $package -File -Filter '*.mjs' |Copy-Item -Destination $dir
  Copy-Item -LiteralPath "$package\translate-local.py","$package\language-hashes.json" -Destination $dir
  $fx=Join-Path $env:windir 'Microsoft.NET\Framework64\v4.0.30319'
  $exe=Join-Path $dir 'PopupSpec.exe'
  & "$fx\csc.exe" /nologo /codepage:65001 /utf8output /target:winexe /platform:x64 /optimize+ "/win32manifest:$PSScriptRoot\src\inline.manifest" /reference:System.Drawing.dll /reference:System.Windows.Forms.dll /reference:System.Web.Extensions.dll "/reference:$dir\Microsoft.Web.WebView2.Core.dll" "/out:$exe" "$tests\PopupSpec.cs"
  if($LASTEXITCODE){throw 'Popup test compilation failed.'}
  $sample=& $node --no-warnings "$tests\fixture.mjs" $package
  if($LASTEXITCODE){throw 'Fixture failed.'}
  [IO.File]::WriteAllText("$dir\fixture.json",$sample,[Text.UTF8Encoding]::new($false))
  $demo=& $node --no-warnings "$tests\fixture.mjs" $package --dashboard
  if($LASTEXITCODE -or [IO.Path]::GetDirectoryName($demo) -ne $dir){throw 'Isolated dashboard fixture failed.'}
  $env:CODEX_HOME=$demo
  $proc=Start-Process -FilePath $exe -WorkingDirectory $dir -WindowStyle Hidden -PassThru
  if(!$proc.WaitForExit(46000)){throw 'Popup test timed out.'}
  Get-Content -LiteralPath "$dir\check.txt" -Encoding utf8
  if($proc.ExitCode){throw 'Popup test failed.'}
  $beam=Join-Path $dir 'BeamSpec.exe'
  & "$fx\csc.exe" /nologo /codepage:65001 /utf8output /target:winexe /platform:x64 /optimize+ "/win32manifest:$PSScriptRoot\src\inline.manifest" /reference:System.Drawing.dll /reference:System.Windows.Forms.dll "/reference:$dir\Microsoft.Web.WebView2.Core.dll" "/out:$beam" "$tests\BeamSpec.cs"
  if($LASTEXITCODE){throw 'Beam test compilation failed.'}
  $effect=Start-Process -FilePath $beam -WorkingDirectory $dir -WindowStyle Hidden -PassThru
  if(!$effect.WaitForExit(48000)){throw 'Beam test timed out.'}
  Get-Content -LiteralPath "$dir\beam-test.txt" -Encoding utf8
  if($effect.ExitCode){throw 'Beam test failed.'}
  $suite=Join-Path $dir 'SuiteSpec.exe'
  & "$fx\csc.exe" /nologo /codepage:65001 /utf8output /target:winexe /platform:x64 /optimize+ "/win32manifest:$PSScriptRoot\src\inline.manifest" /reference:System.Drawing.dll /reference:System.Windows.Forms.dll /reference:System.Web.Extensions.dll "/reference:$dir\Microsoft.Web.WebView2.Core.dll" "/out:$suite" "$tests\SuiteSpec.cs"
  if($LASTEXITCODE){throw 'Suite test compilation failed.'}
  $demo=& $node --no-warnings "$tests\fixture.mjs" $package --dashboard --suite --peer
  if($LASTEXITCODE -or [IO.Path]::GetDirectoryName($demo) -ne $dir){throw 'Workspace fixture failed.'}
  $env:CODEX_HOME=$demo
  $testProc=Start-Process -FilePath $suite -WorkingDirectory $dir -WindowStyle Hidden -PassThru
  if(!$testProc.WaitForExit(99000)){throw 'Suite test timed out.'}
  Get-Content -LiteralPath "$dir\suite-check.txt" -Encoding utf8
  if($testProc.ExitCode){throw 'Suite test failed.'}
 }
}finally{
 $env:CODEX_HOME=$oldHome
 $env:CODEX_THREAD_ID=$oldThread
 $env:PT_LANGUAGE_ROOT=$oldLanguageRoot
 Pop-Location
}
Write-Host 'Tests passed.'

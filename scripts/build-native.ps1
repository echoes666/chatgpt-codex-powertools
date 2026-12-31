[CmdletBinding()]
param([Parameter(Mandatory)][string]$OutputDirectory,[Parameter(Mandatory)][string]$SourceDirectory)
$ErrorActionPreference='Stop'
$vswhere=Join-Path ([Environment]::GetFolderPath('ProgramFilesX86')) 'Microsoft Visual Studio\Installer\vswhere.exe'
if(!(Test-Path -LiteralPath $vswhere)){throw 'Visual Studio Build Tools with Desktop development with C++ is required.'}
$vs= & $vswhere -latest -products '*' -requires Microsoft.VisualStudio.Component.VC.Tools.x86.x64 -property installationPath
if(!$vs){throw 'Microsoft x64 C++ tools were not found.'}
$vc=Get-ChildItem -LiteralPath (Join-Path $vs 'VC\Tools\MSVC') -Directory |Where-Object {Test-Path -LiteralPath (Join-Path $_.FullName 'bin\Hostx64\x64\cl.exe')}|Sort-Object {[version]$_.Name} -Descending|Select-Object -First 1
$kit=Get-ItemPropertyValue -LiteralPath 'HKLM:\SOFTWARE\Microsoft\Windows Kits\Installed Roots' -Name 'KitsRoot10'
$version=Get-ChildItem -LiteralPath (Join-Path $kit 'Include') -Directory|Where-Object {Test-Path -LiteralPath (Join-Path $_.FullName 'cppwinrt\winrt\Windows.Data.Json.h')}|Sort-Object {[version]$_.Name} -Descending|Select-Object -First 1
if(!$version){throw 'Install Windows SDK including C++/WinRT.'}
$includes=@('/I'+(Join-Path $vc.FullName 'include'))
$includes+=@('winrt','cppwinrt','shared','um','ucrt')|ForEach-Object {'/I'+(Join-Path $version.FullName $_)}
$libs=@('/LIBPATH:'+(Join-Path $vc.FullName 'lib\x64'))
$libs+=@('um','ucrt')|ForEach-Object {'/LIBPATH:'+(Join-Path $kit ("Lib\"+$version.Name+"\"+$_+"\x64"))}
$exe=Join-Path $OutputDirectory 'MeterHost.exe'
$obj=Join-Path (Split-Path -Parent $OutputDirectory) 'MeterHost.obj'
& (Join-Path $vc.FullName 'bin\Hostx64\x64\cl.exe') /nologo /std:c++20 /permissive- /utf-8 /EHsc /O1 /MT /W3 /guard:cf /bigobj /DUNICODE /D_UNICODE @includes (Join-Path $SourceDirectory 'MeterHost.cpp') "/Fo$obj" "/Fe$exe" /link /SUBSYSTEM:WINDOWS /DYNAMICBASE /NXCOMPAT /OPT:REF /OPT:ICF /INCREMENTAL:NO @libs windowsapp.lib user32.lib kernel32.lib
if($LASTEXITCODE){throw 'Native launcher build failed.'}
Get-Item -LiteralPath $exe|Select-Object Name,Length

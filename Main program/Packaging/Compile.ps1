$ErrorActionPreference='Stop'
$root=(Resolve-Path -LiteralPath "$PSScriptRoot\..\..").Path
$work=Join-Path $root 'Dependencies\Distribution'
[void][IO.Directory]::CreateDirectory($work)
$env:TEMP=$env:TMP=$work
$node=& "$PSScriptRoot\..\Node.ps1"
$env:NODE_DISABLE_COMPILE_CACHE='1'
$version=& $node "$PSScriptRoot\release.mjs" version
if ($LASTEXITCODE -or $version -notmatch '^\d+\.\d+\.\d+$') {throw 'Cannot determine release version'}
[IO.File]::WriteAllText("$work\version.txt",$version)
$fx="$env:WINDIR\Microsoft.NET\Framework64\v4.0.30319"
$refs=@('System.dll','System.Drawing.dll','System.Core.dll','System.Xaml.dll','System.Windows.Forms.dll','System.Web.Extensions.dll','System.IO.Compression.dll','System.IO.Compression.FileSystem.dll','WPF\PresentationCore.dll','WPF\PresentationFramework.dll','WPF\WindowsBase.dll') | ForEach-Object {"/reference:$fx\$_"}
function Build-Program([string]$Name,[string]$Entry,[string[]]$Sources,[string[]]$Extra=@(),[string]$Target='winexe') {
    $logo="$root\M42-knowledge-graph.ico"
    $metadata=@"
using System.Reflection;
[assembly: AssemblyProduct("CAgE Map")]
[assembly: AssemblyTitle("CAgE Map $Entry")]
[assembly: AssemblyVersion("$version.0")]
[assembly: AssemblyFileVersion("$version.0")]
[assembly: AssemblyInformationalVersion("$version")]
"@
    [IO.File]::WriteAllText("$work\$Entry-info.cs",$metadata)
    & "$fx\csc.exe" /nologo "/target:$Target" /platform:x64 /optimize+ /codepage:65001 "/main:$Entry" "/win32icon:$logo" "/resource:$work\version.txt,version" "/out:$Name" @refs @Extra @Sources "$work\$Entry-info.cs"
    if ($LASTEXITCODE) {throw "Compilation failed for $Name"}
}
Build-Program "$work\Update.exe" Updates @("$PSScriptRoot\Update.cs","$PSScriptRoot\Channel.cs") @("/resource:$PSScriptRoot\release-key.xml,publicKey")

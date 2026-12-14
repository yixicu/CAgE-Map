[CmdletBinding()]
param([switch]$Local)
$ErrorActionPreference='Stop'
& "$PSScriptRoot\..\Desktop\Build.ps1" -Installed
. "$PSScriptRoot\Compile.ps1"
& $node "$PSScriptRoot\stage.mjs"
if($LASTEXITCODE){throw 'Program bundling failed.'}
$stage=[IO.File]::ReadAllText("$work\stage.txt").Trim()
$desktop=Join-Path $stage 'CAgE Map.exe'
if((Get-Item -LiteralPath $desktop).VersionInfo.ProductVersion -ne $version){throw 'Desktop version mismatch.'}
$dest=Join-Path $root 'Installer'
[void][IO.Directory]::CreateDirectory($dest)
Add-Type -AssemblyName System.IO.Compression.FileSystem
$zip=[IO.File]::Open("$work\payload.zip",[IO.FileMode]::Create)
try {
    $archive=[IO.Compression.ZipArchive]::new($zip,[IO.Compression.ZipArchiveMode]::Create)
    function Add-ProgramFile([string] $Source,[string] $Name) {
        [void][IO.Compression.ZipFileExtensions]::CreateEntryFromFile($archive,$Source,$Name,[IO.Compression.CompressionLevel]::Optimal)
    }
    try {
        foreach($file in Get-ChildItem -LiteralPath "$stage\App" -Recurse -File) {
            $name=$file.FullName.Substring($stage.Length+1).Replace('\','/')
            if($name -match '(^|/)(node_modules|Test Scripts|Libraries|Runtime|\.git|Dependencies)/|\.(db|sqlite|map|pem|log|ts|ps1)$'){throw "Unexpected file $name"}
            Add-ProgramFile $file.FullName $name
        }
        Add-ProgramFile $desktop 'CAgE Map.exe'
        Add-ProgramFile $node 'App/node.exe'
    } finally {$archive.Dispose()}
} finally {$zip.Dispose()}
[IO.File]::WriteAllText("$work\desktop.sha256",(Get-FileHash -LiteralPath $desktop).Hash.ToLowerInvariant())
[IO.File]::WriteAllText("$work\node.sha256",(Get-FileHash -LiteralPath $node).Hash.ToLowerInvariant())
$resources=@("/resource:$work\payload.zip,payload","/resource:$work\node.sha256,nodeHash","/resource:$work\desktop.sha256,desktopHash",
    "/resource:$PSScriptRoot\Setup.xaml,Setup.xaml","/resource:$root\M42-knowledge-graph.ico,logo")
$exe="CAgE-Map-$version-windows-x64-setup.exe"
Build-Program "$work\$exe" Setup @("$PSScriptRoot\Setup.cs","$PSScriptRoot\Install.cs") $resources
if($Local){Write-Output "Local installer at $work\$exe";return}
Copy-Item -LiteralPath "$work\$exe" -Destination "$dest\$exe" -Force
& $node "$PSScriptRoot\release.mjs" sign
if($LASTEXITCODE){throw 'Signing failed.'}

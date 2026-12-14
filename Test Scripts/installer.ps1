param([switch]$LocalUpgrade)
$ErrorActionPreference='Stop'
$PSNativeCommandUseErrorActionPreference=$true
. "$PSScriptRoot\..\Main program\Packaging\Compile.ps1"
$env:HOME=$env:USERPROFILE=$env:APPDATA=$env:LOCALAPPDATA=$work
$env:PATH="$(Split-Path -Parent $node);$env:PATH"
$target=Join-Path $PSScriptRoot ('package-'+[guid]::NewGuid().ToString('N'))
$image=Join-Path $PSScriptRoot 'web-check\setup.png'
[void][IO.Directory]::CreateDirectory((Split-Path -Parent $image))
$exe=Join-Path $root "Installer\CAgE-Map-$version-windows-x64-setup.exe"
$source=Join-Path $root 'Main program\Packaging'
Build-Program "$work\UpdateTest.exe" UpdateTest @("$source\Update.cs","$source\Channel.cs","$PSScriptRoot\update.cs") @("/resource:$source\release-key.xml,publicKey") 'exe'
& "$work\UpdateTest.exe"
$manifest="$root\Installer\CAgE-Map-windows-x64.json"
$first=$exe
if($LocalUpgrade){
    $prior=(Get-Content -LiteralPath $manifest -Raw | ConvertFrom-Json).version
    if($prior -notmatch '^\d+\.\d+\.\d+$' -or [version]$prior -ge [version]$version){throw 'Expected an earlier signed release.'}
    $first=Join-Path $root "Installer\CAgE-Map-$prior-windows-x64-setup.exe"
    $exe=Join-Path $work "CAgE-Map-$version-windows-x64-setup.exe"
    if(!(Test-Path -LiteralPath $exe)){throw 'Build the local installer first.'}
}
& "$work\UpdateTest.exe" $manifest $first
Build-Program "$work\InstallerTest.exe" InstallerTest @("$PSScriptRoot\install.cs") @() 'exe'
Write-Host "Testing $target"
& "$work\InstallerTest.exe" $first $target first $node $image
& $node "$PSScriptRoot\staged.mjs" $target
& "$work\InstallerTest.exe" $exe $target swap $node
& $node "$PSScriptRoot\staged.mjs" $target --relocate
& $node "$PSScriptRoot\staged.mjs" $target --verify-storage
& "$work\InstallerTest.exe" $exe $target remove $node
if((Resolve-Path -LiteralPath $target).Path -eq $target -and (Split-Path -Parent $target) -eq $PSScriptRoot -and (Split-Path -Leaf $target) -match '^package-[0-9a-f]{32}$' -and !(Get-Item -LiteralPath $target).LinkType){
    Remove-Item -LiteralPath $target -Recurse -Force
}

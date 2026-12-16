param([switch]$LocalUpgrade,[switch]$KeepTestFiles,[ValidatePattern('^\d+\.\d+\.\d+$')][string]$FromVersion)
$ErrorActionPreference='Stop'
$PSNativeCommandUseErrorActionPreference=$true
. "$PSScriptRoot\..\Main program\Packaging\Compile.ps1"
$env:USERPROFILE=$env:APPDATA=$env:LOCALAPPDATA=$work
$env:PATH="$(Split-Path -Parent $node);$env:PATH"
$target=Join-Path $PSScriptRoot ('package-'+[guid]::NewGuid().ToString('N'))
$image=if($LocalUpgrade){Join-Path $work 'test-setup.png'}else{Join-Path $PSScriptRoot 'web-check\setup.png'}
[void][IO.Directory]::CreateDirectory((Split-Path -Parent $image))
$exe=Join-Path $root "Installer\CAgE-Map-$version-windows-x64-setup.exe"
$source=Join-Path $root 'Main program\Packaging'
Build-Program "$work\UpdateTest.exe" UpdateTest @("$source\Update.cs","$source\Channel.cs","$PSScriptRoot\update.cs") @("/resource:$source\release-key.xml,publicKey") 'exe'
& "$work\UpdateTest.exe"
$manifest="$root\Installer\CAgE-Map-windows-x64.json"
$first=$exe
if($FromVersion -and !$LocalUpgrade){throw 'Use -FromVersion with -LocalUpgrade.'}
if($LocalUpgrade){
    if($FromVersion){$manifest="$root\Installer\Archive\$FromVersion\CAgE-Map-windows-x64.json"}
    $prior=(Get-Content -LiteralPath $manifest -Raw | ConvertFrom-Json).version
    if($prior -notmatch '^\d+\.\d+\.\d+$' -or [version]$prior -ge [version]$version -or ($FromVersion -and $prior -ne $FromVersion)){throw 'Expected an earlier signed release.'}
    $first=Join-Path (Split-Path -Parent $manifest) "CAgE-Map-$prior-windows-x64-setup.exe"
    $exe=Join-Path $work "CAgE-Map-$version-windows-x64-setup.exe"
    if(!(Test-Path -LiteralPath $exe)){throw 'Build the local installer first.'}
}
& "$work\UpdateTest.exe" $manifest $first
Build-Program "$work\InstallerTest.exe" InstallerTest @("$PSScriptRoot\install.cs") @() 'exe'
Write-Host "Testing $target"
& "$work\InstallerTest.exe" $first $target first $node $image
& $node "$PSScriptRoot\staged.mjs" $target
& $node "$PSScriptRoot\staged.mjs" $target --relocate
function Get-TestProfileHashes {
    foreach($folder in 'Libraries','Map data','Runtime'){
        Get-ChildItem -LiteralPath (Join-Path $target $folder) -File -Recurse -Force | ForEach-Object {
            $_.FullName.Substring($target.Length+1)+' '+(Get-FileHash -LiteralPath $_.FullName).Hash
        }
    }
}
$before=@(Get-TestProfileHashes)
if(!($before -like 'Libraries\personal\document.db *') -or !($before -like 'Map data\*\document.db *')){throw 'Missing database snapshots'}
& "$work\InstallerTest.exe" $exe $target swap $node
if(Compare-Object $before @(Get-TestProfileHashes)){throw 'Upgrade or rollback changed a map or user setting'}
Write-Host "Verified $($before.Count) unchanged user files across upgrade and rollback"
& $node "$PSScriptRoot\staged.mjs" $target --verify-storage
if($KeepTestFiles){Write-Host "Isolated upgrade copy retained at $target";return}
& "$work\InstallerTest.exe" $exe $target remove $node
if((Resolve-Path -LiteralPath $target).Path -eq $target -and (Split-Path -Parent $target) -eq $PSScriptRoot -and (Split-Path -Leaf $target) -match '^package-[0-9a-f]{32}$' -and !(Get-Item -LiteralPath $target).LinkType){
    Remove-Item -LiteralPath $target -Recurse -Force
}

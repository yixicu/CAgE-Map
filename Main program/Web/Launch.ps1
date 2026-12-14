param(
    [ValidateSet('review','personal')][string]$Library='review',
    [switch]$ServerOnly
)
$ErrorActionPreference='Stop'
$root=(Resolve-Path -LiteralPath "$PSScriptRoot\..\..").Path
$runtime=Join-Path $root "Dependencies\Runtime\Desktop-$Library"
[void][IO.Directory]::CreateDirectory($runtime)
$env:TEMP=$env:TMP=$env:HOME=$env:USERPROFILE=$env:APPDATA=$env:LOCALAPPDATA=$runtime
$env:NODE_DISABLE_COMPILE_CACHE='1'
$env:NODE_OPTIONS=''
if ($ServerOnly) {
    # Explicit developer mode. The terminal owns the process until Ctrl+C.
    $env:CARNOT_LIBRARY=$Library
    $env:CAGE_DESKTOP='0'
    & (& "$PSScriptRoot\..\Node.ps1") "$PSScriptRoot\kg.mjs" serve
    exit $LASTEXITCODE
}
Start-Process -FilePath "$root\Main program\CAgE Map.exe" -ArgumentList "--$Library" -WorkingDirectory "$root\Main program"

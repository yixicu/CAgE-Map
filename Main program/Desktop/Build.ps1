[CmdletBinding()]
param([switch] $Check,[switch] $Installed)
$ErrorActionPreference='Stop'
$root=(Resolve-Path -LiteralPath "$PSScriptRoot\..\..").Path
$work="$root\Dependencies\Desktop"
$configuration=Join-Path $root 'Dependencies\tools.path'
$shared=$null
if(Test-Path -LiteralPath $configuration){
    $tools=[IO.File]::ReadAllText($configuration).Trim()
    $desktop="$tools\runtimes\carnot-desktop"
    $shared="$desktop\cargo"
    $rust="$desktop\rustup\toolchains\stable-x86_64-pc-windows-msvc\bin"
    $vc=(Get-ChildItem -LiteralPath "$tools\environments\carnot-buildtools\VC\Tools\MSVC" -Directory |
        Sort-Object {[version]$_.Name} -Descending | Select-Object -First 1).FullName
    $sdk=(Get-ItemProperty 'HKLM:\SOFTWARE\Microsoft\Windows Kits\Installed Roots').KitsRoot10
    $version=(Get-ChildItem -LiteralPath "$sdk\Lib" -Directory |
        Where-Object {Test-Path -LiteralPath "$($_.FullName)\um\x64\kernel32.lib"} |
        Sort-Object {[version]$_.Name} -Descending | Select-Object -First 1).Name
    $env:PATH="$rust;$vc\bin\Hostx64\x64;$sdk\bin\$version\x64;$env:PATH"
    $env:LIB="$vc\lib\x64;$sdk\Lib\$version\um\x64;$sdk\Lib\$version\ucrt\x64"
    $env:INCLUDE="$vc\include;$sdk\Include\$version\um;$sdk\Include\$version\ucrt;$sdk\Include\$version\shared;$sdk\Include\$version\winrt"
}else{
    # A standard x64 MSVC developer shell with an existing Rust installation.
    $shared=if($env:CARGO_HOME){$env:CARGO_HOME}else{Join-Path $HOME '.cargo'}
    $desktop=Split-Path -Parent (Get-Command cargo.exe -CommandType Application -ErrorAction Stop).Source
    if(!$env:RUSTUP_HOME){$env:RUSTUP_HOME=Join-Path $HOME '.rustup'}
    $env:RUSTUP_AUTO_INSTALL='0'
    [void](Get-Command rc.exe,link.exe -CommandType Application -ErrorAction Stop)
}
$env:TEMP=$env:TMP="$work\temp"
$env:HOME=$env:USERPROFILE=$env:APPDATA=$env:LOCALAPPDATA="$work\home"
$env:CARGO_HOME="$work\cargo"
$env:CARGO_TARGET_DIR="$work\target"
$env:CARGO_NET_OFFLINE='true'
foreach ($path in ($env:TEMP,$env:HOME,"$env:CARGO_HOME\registry")) { [void][IO.Directory]::CreateDirectory($path) }
# The shared CAgE toolchain is read-only. Cargo can only unpack the local archive cache in this project.
foreach ($name in 'cache','index') {
    if (!(Test-Path -LiteralPath "$env:CARGO_HOME\registry\$name")) {
        Copy-Item -LiteralPath "$shared\registry\$name" -Destination "$env:CARGO_HOME\registry\$name" -Recurse
    }
}
Push-Location -LiteralPath $PSScriptRoot
try {
    $mode=if ($Check) {'check'} else {'build'}
    $options=@($mode,'--offline','--release','-j','4','--quiet')
    if ($Installed) {
        $options+=@('--features','installed')
        # Do not embed the developer's absolute paths in diagnostics in a shared binary.
        $env:CARGO_ENCODED_RUSTFLAGS=(@("--remap-path-prefix=$work\cargo\registry\src=crates","--remap-path-prefix=$root=CAgE-Map","--remap-path-prefix=$desktop=toolchain") -join [char]31)
    }
    if (Test-Path -LiteralPath 'Cargo.lock') { $options+='--locked' }
    & cargo.exe @options
    if ($LASTEXITCODE) {throw 'Offline desktop build failed.'}
    if (!$Check) {
        $dest=if ($Installed) {"$work\CAgE Map.exe"} else {"$root\Main program\CAgE Map.exe"}
        Copy-Item -LiteralPath "$env:CARGO_TARGET_DIR\release\cage-map.exe" -Destination $dest -Force
        Get-FileHash -LiteralPath $dest -Algorithm SHA256 | Select-Object Path,Hash
    }
} finally { Pop-Location }

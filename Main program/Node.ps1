# Development override is local to a checkout. Installed copies resolve Node inside App.
$path=Join-Path $PSScriptRoot '..\Dependencies\node.path'
if(Test-Path -LiteralPath $path){
    $bin=[IO.File]::ReadAllText($path).Trim()
    if(!(Test-Path -LiteralPath $bin -PathType Leaf)){throw 'Check Dependencies\node.path'}
    return (Resolve-Path -LiteralPath $bin).Path
}
(Get-Command node.exe -CommandType Application -ErrorAction Stop | Select-Object -First 1).Source

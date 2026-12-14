# Overlay only the 23 map extensions onto the pinned upstream checkout.
$ErrorActionPreference='Stop'
$upstream=Join-Path $PSScriptRoot 'Trilium'
$overlay=Join-Path $PSScriptRoot 'Knowledge'
if(!(Test-Path -LiteralPath "$upstream\.git") -or (git -C $upstream rev-parse HEAD) -ne '6e61dc200e51fe4d4f3128902e90c7299af47628'){
    throw 'Initialize the Trilium submodule at the pinned revision first.'
}
$files=Get-ChildItem -LiteralPath $overlay -Filter '*.ts' -Recurse -File
if($files.Count -ne 23){throw 'Incomplete map extension sources'}
foreach($file in $files){
    $relative=[IO.Path]::GetRelativePath($overlay,$file.FullName)
    $path=Join-Path $upstream $relative
    if(Test-Path -LiteralPath $path){
        if((Get-FileHash -LiteralPath $path).Hash -ne (Get-FileHash -LiteralPath $file.FullName).Hash){
            throw "Existing extension differs. Save your changes before replacing $relative"
        }
        continue
    }
    [void][IO.Directory]::CreateDirectory((Split-Path -Parent $path))
    Copy-Item -LiteralPath $file.FullName -Destination $path
}
Write-Output "Prepared $($files.Count) graph service files."

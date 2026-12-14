param([switch]$Bundled)
$ErrorActionPreference='Stop'
$PSNativeCommandUseErrorActionPreference=$true
$root=(Resolve-Path -LiteralPath "$PSScriptRoot\..").Path
$node=& "$PSScriptRoot\..\Main program\Node.ps1"
$version=& $node "$root\Main program\Packaging\release.mjs" version
$dir=Join-Path $PSScriptRoot ('package-'+[guid]::NewGuid().ToString('N'))
$library=Join-Path $dir 'CAgE Map'
$program=Join-Path $library 'CAgE Map.exe'
$cred=Join-Path $library 'Libraries\personal\agent.json'
[void][IO.Directory]::CreateDirectory($dir)
$env:TEMP=$env:TMP=$env:HOME=$env:USERPROFILE=$env:APPDATA=$env:LOCALAPPDATA=$dir
if($Bundled){$env:PATH="$env:SystemRoot\System32;$env:SystemRoot"}
else {$env:PATH="$(Split-Path -Parent $node);$env:PATH"}
$exe=Join-Path $dir 'Setup.exe'
Copy-Item -LiteralPath "$root\Installer\CAgE-Map-$version-windows-x64-setup.exe" -Destination $exe
Write-Output "Testing $exe"
Add-Type -AssemblyName UIAutomationClient
Add-Type -AssemblyName UIAutomationTypes
function Find-TestElement([string]$Label,[string]$Role='Button') {
    $match=[Windows.Automation.AndCondition]::new(
        [Windows.Automation.PropertyCondition]::new([Windows.Automation.AutomationElement]::NameProperty,$Label),
        [Windows.Automation.PropertyCondition]::new([Windows.Automation.AutomationElement]::ControlTypeProperty,[Windows.Automation.ControlType]::$Role))
    for ($i=0;$i -lt 50;$i++) {
        $item=$tree.FindFirst([Windows.Automation.TreeScope]::Descendants,$match)
        if ($item) {return $item}
        Start-Sleep -Milliseconds 125
    }
    $tree.FindAll([Windows.Automation.TreeScope]::Descendants,[Windows.Automation.Condition]::TrueCondition) |
        Select-Object -Last 45 |ForEach-Object {Write-Output "$($_.Current.ControlType.ProgrammaticName) $($_.Current.Name)" | Out-Host}
    throw "Missing $Role $Label"
}
function Invoke-TestButton([string]$Label) {
    $button=Find-TestElement $Label
    $button.GetCurrentPattern([Windows.Automation.InvokePattern]::Pattern).Invoke()
    Start-Sleep -Milliseconds 260
}
function Set-TestField([string]$Label,[string]$Value) {
    $entry=Find-TestElement $Label 'Edit'
    $entry.GetCurrentPattern([Windows.Automation.ValuePattern]::Pattern).SetValue($Value)
}

function Start-TestSetup([switch] $Upgrade) {
    $options=@{}
    if($Upgrade){$options.ArgumentList='--upgrade "'+$library+'"'}
    $process=Start-Process -FilePath $exe -WorkingDirectory $dir -WindowStyle Hidden -PassThru @options
    for($i=0;$i -lt 90;$i++){
        $process.Refresh()
        if($process.HasExited){throw 'Setup stopped'}
        if($process.MainWindowHandle -ne 0){return $process}
        Start-Sleep -Milliseconds 100
    }
    throw 'Setup window missing'
}
function Wait-TestApp([int]$PreviousId=0) {
    for($i=0;$i -lt 200;$i++){
        $proc=Get-Process -Name 'CAgE Map' -ErrorAction SilentlyContinue | Where-Object {$_.Path -eq $program -and $_.Id -ne $PreviousId} | Select-Object -First 1
        if($proc -and $proc.MainWindowHandle -ne 0 -and (Test-Path -LiteralPath $cred)){return $proc}
        Start-Sleep -Milliseconds 100
    }
    throw 'Installed app did not start'
}
$passed=$false
try{
    $setup=Start-TestSetup
    $tree=[Windows.Automation.AutomationElement]::FromHandle($setup.MainWindowHandle)
    $selection=(Find-TestElement 'Install location' 'Edit').GetCurrentPattern([Windows.Automation.ValuePattern]::Pattern).Current.Value
    if($selection -ne $library){throw 'Wrong default location'}
    Invoke-TestButton 'Install'
    Invoke-TestButton 'Open CAgE Map'
    if(!$setup.WaitForExit(5000)){throw 'Setup did not exit'}
    if($Bundled -and !(Test-Path -LiteralPath "$library\App\node.exe")){throw 'Missing private Node'}
    if(!$Bundled -and !(Test-Path -LiteralPath "$library\App\node.path")){throw 'Expected external Node'}
    $app=Wait-TestApp
    $tree=[Windows.Automation.AutomationElement]::FromHandle($app.MainWindowHandle)
    [void](Find-TestElement 'Maps' 'ComboBox')
    Start-Sleep -Milliseconds 1200
    Invoke-TestButton 'New node'
    Set-TestField 'Title' 'Installed copy'
    Set-TestField 'Markdown' 'Keep this across an upgrade'
    Invoke-TestButton 'Save'
    [void](Find-TestElement 'Installed copy')
    Invoke-TestButton 'Settings'
    $updates=Find-TestElement 'Updates' 'Hyperlink'
    $updates.GetCurrentPattern([Windows.Automation.InvokePattern]::Pattern).Invoke()
    Invoke-TestButton 'Check for updates'
    for($i=0;$i -lt 80;$i++){
        $checker=Get-Process -Name 'Update' -ErrorAction SilentlyContinue|Where-Object {
            $_.Path -eq "$library\App\Update.exe" -and $_.MainWindowHandle -ne 0 -and $_.MainWindowTitle -like 'CAgE Map*Updates'
        }|Select-Object -First 1
        if($checker){
            $tree=[Windows.Automation.AutomationElement]::FromHandle($checker.MainWindowHandle)
            if($tree.FindFirst([Windows.Automation.TreeScope]::Children,[Windows.Automation.Condition]::TrueCondition)){break}
            $checker=$null
        }
        Start-Sleep -Milliseconds 120
    }
    if(!$checker){throw 'Missing installed update window'}
    $privateMode=Find-TestElement 'Private repository' 'CheckBox'
    $toggle=$privateMode.GetCurrentPattern([Windows.Automation.TogglePattern]::Pattern)
    if($toggle.Current.ToggleState -ne 'Off'){throw 'Public updates must be the default'}
    $toggle.Toggle()
    $secret=Find-TestElement 'GitHub token' 'Edit'
    if(!$secret.Current.IsPassword){throw 'Token input must be masked'}
    $toggle.Toggle()
    [void](Find-TestElement 'Open on GitHub')
    if(!(Find-TestElement 'Check for updates').Current.IsEnabled){throw 'Public update check requires a token'}
    if(!$checker.CloseMainWindow() -or !$checker.WaitForExit(6000)){throw 'Update window did not exit'}
    Write-Output 'Installed app and saved note verified. Update check enabled with a blank token. Credential input masked.'
    $setup=Start-TestSetup -Upgrade
    $tree=[Windows.Automation.AutomationElement]::FromHandle($setup.MainWindowHandle)
    Invoke-TestButton 'Update and reopen'
    if(!$setup.WaitForExit(22000)){throw 'Setup did not finish updating'}
    $prior=$app.Id
    if(!$app.HasExited){throw 'Old app still running'}
    $app=Wait-TestApp $prior
    $tree=[Windows.Automation.AutomationElement]::FromHandle($app.MainWindowHandle)
    [void](Find-TestElement 'Installed copy')
    $runtime=if($Bundled){"$library\App\node.exe"}else{$node}
    $result=& $runtime "$library\App\Web\kg.mjs" workspace | ConvertFrom-Json
    if(!$result.matched -or $result.library -ne 'personal'){throw 'Unexpected agent workspace'}
    $app.Refresh()
    if(!$app.CloseMainWindow() -or !$app.WaitForExit(10000)){throw 'Close did not exit'}
    if(Test-Path -LiteralPath $cred){throw 'Service still active'}
    Write-Output 'Update closed just the test copy, relaunched it and retained the note. CLI and shutdown passed.'
    $passed=$true
} finally {
    foreach($p in Get-Process -Name 'Setup','CAgE Map','Update' -ErrorAction SilentlyContinue){
        if($p.Path -eq $exe -or $p.Path -eq $program -or $p.Path -eq "$library\App\Update.exe") {
            [void]$p.CloseMainWindow()
            if(!$p.WaitForExit(5000)){$p.Kill();[void]$p.WaitForExit(5000)}
        }
    }
    if($passed -and (Resolve-Path -LiteralPath $dir).Path -eq $dir -and (Split-Path -Parent $dir) -eq $PSScriptRoot -and (Split-Path -Leaf $dir) -match '^package-[0-9a-f]{32}$'){
        # WebView2 releases its metrics files shortly after the window closes.
        for($attempt=0;$attempt -lt 12;$attempt++){
            Start-Sleep -Milliseconds 700
            try {Remove-Item -LiteralPath $dir -Recurse -Force;break}
            catch [IO.IOException] {if($attempt -eq 11){throw}}
        }
    }
}

[CmdletBinding(SupportsShouldProcess)]
param(
    [ValidateSet('Status','Enable','Disable')]
    [string]$Action = 'Status',
    [ValidatePattern('^(?:[01][0-9]|2[0-3]):[0-5][0-9]$')]
    [string]$At = '18:30'
)
$ErrorActionPreference = 'Stop'
$name = 'AshareDividends-Close-000922'
$scriptPath = Join-Path $PSScriptRoot 'Update.ps1'
$argsText = '-WindowStyle Hidden -NoLogo -NoProfile -ExecutionPolicy RemoteSigned -File "' + $scriptPath + '"'
$existing = Get-ScheduledTask -TaskName $name -ErrorAction SilentlyContinue
if ($Action -eq 'Status') {
    if (-not $existing) { Write-Output '未注册更新任务。' }
    else {
        $existing | Select-Object TaskName,State,Description
        Get-ScheduledTaskInfo -TaskName $name | Select-Object LastRunTime,LastTaskResult,NextRunTime
    }
    return
}
if ($existing -and $existing.Actions[0].Arguments -ne $argsText) {
    throw '存在同名且操作路径不同的任务，未做修改。'
}
if ($Action -eq 'Disable') {
    if ($existing -and $PSCmdlet.ShouldProcess($name,'取消本看板的收盘更新任务')) {
        Unregister-ScheduledTask -TaskName $name -Confirm:$false
    }
    return
}
$taskAction = New-ScheduledTaskAction -Execute 'powershell.exe' -Argument $argsText -WorkingDirectory $PSScriptRoot
$when = [datetime]::ParseExact($At,'HH:mm',[Globalization.CultureInfo]::InvariantCulture)
$trigger = New-ScheduledTaskTrigger -Weekly -WeeksInterval 1 -DaysOfWeek Monday,Tuesday,Wednesday,Thursday,Friday -At $when
$options = New-ScheduledTaskSettingsSet -MultipleInstances IgnoreNew -ExecutionTimeLimit (New-TimeSpan -Minutes 20) -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries
$user = [Security.Principal.WindowsIdentity]::GetCurrent().Name
$principal = New-ScheduledTaskPrincipal -UserId $user -LogonType Interactive -RunLevel Limited
if ($PSCmdlet.ShouldProcess($name,"注册每周一至周五 $At 的更新任务")) {
    Register-ScheduledTask -TaskName $name -Action $taskAction -Trigger $trigger -Settings $options -Principal $principal -Description "红利罗盘，每周一至周五 $At 更新本地快照" -Force
}

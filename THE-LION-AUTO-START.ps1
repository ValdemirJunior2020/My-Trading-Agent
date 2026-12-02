$ErrorActionPreference = 'Stop'
$root = $PSScriptRoot
$bat = Join-Path $root 'THE-LION-START.bat'
if (!(Test-Path $bat)) { throw 'Launcher not found' }
# Current Windows user is required for encrypted Robinhood credentials.
# Task runs after sign-in, including automatic sign-in if already configured.
$user = [System.Security.Principal.WindowsIdentity]::GetCurrent().Name
$action = New-ScheduledTaskAction -Execute "$env:SystemRoot\System32\cmd.exe" -Argument ('/d /c ""{0}" --startup"' -f $bat) -WorkingDirectory $root
$trigger = New-ScheduledTaskTrigger -AtLogOn -User $user
$principal = New-ScheduledTaskPrincipal -UserId $user -LogonType Interactive -RunLevel Limited
$settings = New-ScheduledTaskSettingsSet -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -StartWhenAvailable -ExecutionTimeLimit ([TimeSpan]::Zero) -MultipleInstances IgnoreNew
Register-ScheduledTask -TaskName 'THE-LION-AutoStart' -Action $action -Trigger $trigger -Principal $principal -Settings $settings -Force | Out-Null
# Remove older duplicate launcher only once the task is registered.
Remove-ItemProperty -Path 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Run' -Name NexusTradingLion -ErrorAction SilentlyContinue
Write-Host 'THE LION automatic startup registered for this Windows user. Starts at sign-in; no password stored.'

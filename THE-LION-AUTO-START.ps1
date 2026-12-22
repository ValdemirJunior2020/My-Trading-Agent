param([switch]$LiveAuto, [switch]$Live24h)
$ErrorActionPreference = 'Stop'
if ($Live24h -and !$LiveAuto) { throw '24-hour startup requires explicit -LiveAuto -Live24h' }
$root = $PSScriptRoot
$bat = Join-Path $root 'THE-LION-START.bat'
if (!(Test-Path $bat)) { throw 'Launcher not found' }
# Current Windows user is required for encrypted Robinhood credentials.
# Task runs after sign-in, including automatic sign-in if already configured.
$user = [System.Security.Principal.WindowsIdentity]::GetCurrent().Name
$startupArgs = if ($Live24h) { '--startup --live-auto --live-24h' } elseif ($LiveAuto) { '--startup --live-auto' } else { '--startup' }
$action = New-ScheduledTaskAction -Execute "$env:SystemRoot\System32\cmd.exe" -Argument ('/d /c ""{0}" {1}"' -f $bat, $startupArgs) -WorkingDirectory $root
$trigger = New-ScheduledTaskTrigger -AtLogOn -User $user
$principal = New-ScheduledTaskPrincipal -UserId $user -LogonType Interactive -RunLevel Limited
$settings = New-ScheduledTaskSettingsSet -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -StartWhenAvailable -ExecutionTimeLimit ([TimeSpan]::Zero) -MultipleInstances IgnoreNew
Register-ScheduledTask -TaskName 'THE-LION-AutoStart' -Action $action -Trigger $trigger -Principal $principal -Settings $settings -Force | Out-Null
# Remove older duplicate launcher only once the task is registered.
Remove-ItemProperty -Path 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Run' -Name NexusTradingLion -ErrorAction SilentlyContinue
Write-Host ('THE LION automatic startup registered for this Windows user. Mode: ' + $(if ($Live24h) { 'LIVE_AUTO 24-hour weekday (explicit opt-in)' } elseif ($LiveAuto) { 'LIVE_AUTO (explicit opt-in)' } else { 'supervised' }))

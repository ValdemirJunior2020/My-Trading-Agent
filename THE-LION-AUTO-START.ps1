param([switch]$LiveAuto, [switch]$OvernightSellOnly, [switch]$FractionalMarket, [switch]$PriceMemory30d)
$ErrorActionPreference = 'Stop'
if (!$LiveAuto) { throw 'Explicit -LiveAuto is required to install automatic startup' }
Write-Warning 'REAL ORDERS ENABLED at sign-in if safety gates pass.'
$root = $PSScriptRoot
$bat = Join-Path $root 'THE-LION-START.bat'
if (!(Test-Path $bat)) { throw 'Launcher not found' }
# Current Windows user is required for encrypted Robinhood credentials.
# Task runs after sign-in, including automatic sign-in if already configured.
$user = [System.Security.Principal.WindowsIdentity]::GetCurrent().Name
$startupArgs = '--startup --live-auto'
if ($OvernightSellOnly) {
 if (!$LiveAuto) { throw 'Overnight sell-only requires explicit LiveAuto' }
 $startupArgs += ' --overnight-sell-only'
}
if ($FractionalMarket) { $startupArgs += ' --fractional-market' }
if ($PriceMemory30d) { $startupArgs += ' --price-memory-30d' }
$action = New-ScheduledTaskAction -Execute "$env:SystemRoot\System32\cmd.exe" -Argument ('/d /c ""{0}" {1}"' -f $bat, $startupArgs) -WorkingDirectory $root
$trigger = New-ScheduledTaskTrigger -AtLogOn -User $user
$principal = New-ScheduledTaskPrincipal -UserId $user -LogonType Interactive -RunLevel Limited
$settings = New-ScheduledTaskSettingsSet -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -StartWhenAvailable -ExecutionTimeLimit ([TimeSpan]::Zero) -MultipleInstances IgnoreNew
Register-ScheduledTask -TaskName 'THE-LION-AutoStart' -Action $action -Trigger $trigger -Principal $principal -Settings $settings -Force | Out-Null
# Remove older duplicate launcher only once the task is registered.
Remove-ItemProperty -Path 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Run' -Name NexusTradingLion -ErrorAction SilentlyContinue
Write-Host ('THE LION automatic startup registered for this Windows user. Mode: ' + $(if ($LiveAuto) { $(if ($OvernightSellOnly) { 'Regular-hours LIVE_AUTO + nonregular SELL ONLY + continuous research' } else { 'Regular-hours LIVE_AUTO + continuous research' }) } else { 'Supervised + continuous research' }))

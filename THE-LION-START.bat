@echo off
setlocal
cd /d "%~dp0"
title THE LION - REGULAR LIVE + CONTINUOUS RESEARCH
set "LION_MODE=--live-auto"
set "LION_START=--manual"
if /i "%~1"=="--uninstall" goto uninstall
if /i "%~1"=="--startup" goto startup
if /i "%~1"=="--paper" goto paper
if /i "%~1"=="--install-autostart" goto install
if not "%~1"=="" goto usage
goto check
:startup
rem Preserve old supervised registrations. Old 24H schedules are downgraded.
set "LION_START=--startup"
set "LION_MODE="
if /i "%~2"=="--live-auto" set "LION_MODE=--live-auto"
if not "%~2"=="" if /i not "%~2"=="--live-auto" goto usage
if /i "%~3"=="--live-24h" echo Legacy 24-hour argument ignored. Overnight orders remain disabled.
if not "%~3"=="" if /i not "%~3"=="--live-24h" goto usage
if not "%~4"=="" goto usage
goto check
:paper
if not "%~2"=="" goto usage
set "LION_MODE="
goto check
:install
if not "%~2"=="" goto usage
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0THE-LION-AUTO-START.ps1" -LiveAuto
if errorlevel 1 goto fail
goto check
:check
where node >nul 2>&1
if errorlevel 1 goto fail
where npm >nul 2>&1
if errorlevel 1 goto fail
if not exist "node_modules\@modelcontextprotocol\sdk\package.json" (
 call npm install
 if errorlevel 1 goto fail
)
if not exist "lion-watchdog.mjs" goto fail
if not exist "shadow-watchdog.mjs" goto fail
if defined LION_MODE (
 echo LIVE_AUTO requested. Real orders may be submitted ONLY during regular market hours.
) else (
 echo SUPERVISED mode. Real orders disabled.
)
echo Continuous research requested. Overnight data collection and recovery do not enable overnight orders.
if not defined LION_SEC_USER_AGENT if not defined SEC_USER_AGENT echo SEC contact not configured. SEC downloads optional; other research continues.
node lion-watchdog.mjs %LION_START% %LION_MODE% --continuous-research
exit /b %errorlevel%
:uninstall
powershell -NoProfile -Command "$t=Get-ScheduledTask -TaskName 'THE-LION-AutoStart' -ErrorAction SilentlyContinue; if($t){Unregister-ScheduledTask -TaskName 'THE-LION-AutoStart' -Confirm:$false -ErrorAction Stop}; Remove-ItemProperty -Path 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Run' -Name NexusTradingLion -ErrorAction SilentlyContinue"
exit /b %errorlevel%
:usage
echo Usage: THE-LION-START.bat [--paper ^| --install-autostart ^| --uninstall]
echo Overnight real-money startup is not supported by this launcher.
exit /b 2
:fail
echo Lion launcher could not start. Review Node.js, npm, dependencies and the messages above.
pause
exit /b 1

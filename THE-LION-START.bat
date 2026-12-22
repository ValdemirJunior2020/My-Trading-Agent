@echo off
setlocal
cd /d "%~dp0"
title THE LION - LIVE + CONTINUOUS RESEARCH
set "LION_MODE=--live-auto"
set "LION_START=--manual"
set "LION_SELL_MODE="
set "LION_FRACTIONAL_MODE="
if /i "%~1"=="--uninstall" goto uninstall
if /i "%~1"=="--startup" goto startup
if /i "%~1"=="--paper" goto paper
if /i "%~1"=="--install-autostart" goto install
if /i "%~1"=="--fractional-market" goto fractionalmarket
if /i "%~1"=="--overnight-sell-only" goto sellonly
if /i "%~1"=="--regular-only" goto regularonly
if not "%~1"=="" goto usage
goto sellonly
:startup
rem Preserve old supervised registrations. Old 24H schedules are downgraded.
set "LION_START=--startup"
set "LION_MODE="
if /i "%~2"=="--live-auto" set "LION_MODE=--live-auto"
if not "%~2"=="" if /i not "%~2"=="--live-auto" goto usage
if /i "%~3"=="--live-24h" echo Legacy 24-hour argument ignored. Overnight orders remain disabled.
if /i "%~3"=="--overnight-sell-only" if defined LION_MODE set "LION_SELL_MODE=--overnight-sell-only"
if not "%~3"=="" if /i not "%~3"=="--live-24h" if not defined LION_SELL_MODE goto usage
if not "%~4"=="" goto usage
goto check
:fractionalmarket
if not "%~2"=="" goto usage
set "LION_FRACTIONAL_MODE=--fractional-market"
set "LION_SELL_MODE=--overnight-sell-only"
goto check
:sellonly
if not "%~2"=="" goto usage
set "LION_SELL_MODE=--overnight-sell-only"
goto check
:regularonly
if not "%~2"=="" goto usage
goto check
:paper
if not "%~2"=="" goto usage
set "LION_MODE="
goto check
:install
if not "%~3"=="" goto usage
if /i "%~2"=="--overnight-sell-only" goto installsell
if not "%~2"=="" goto usage
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0THE-LION-AUTO-START.ps1" -LiveAuto
if errorlevel 1 goto fail
goto check
:installsell
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0THE-LION-AUTO-START.ps1" -LiveAuto -OvernightSellOnly
if errorlevel 1 goto fail
set "LION_SELL_MODE=--overnight-sell-only"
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
 if defined LION_SELL_MODE (
  echo LIVE_AUTO requested. Regular-hours buys and sells; outside regular hours SELL ONLY.
 ) else (
  echo LIVE_AUTO requested. Real orders may be submitted ONLY during regular market hours.
 )
) else (
 echo SUPERVISED mode. Real orders disabled.
)
echo Continuous research requested. Research does not authorize real orders.
if not defined LION_SEC_USER_AGENT if not defined SEC_USER_AGENT echo SEC contact not configured. SEC downloads optional; other research continues.
if defined LION_FRACTIONAL_MODE echo Regular-hours fractional market execution explicitly requested. Market fills may slip.
node lion-watchdog.mjs %LION_START% %LION_MODE% --continuous-research %LION_SELL_MODE% %LION_FRACTIONAL_MODE%
exit /b %errorlevel%
:uninstall
powershell -NoProfile -Command "$t=Get-ScheduledTask -TaskName 'THE-LION-AutoStart' -ErrorAction SilentlyContinue; if($t){Unregister-ScheduledTask -TaskName 'THE-LION-AutoStart' -Confirm:$false -ErrorAction Stop}; Remove-ItemProperty -Path 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Run' -Name NexusTradingLion -ErrorAction SilentlyContinue"
exit /b %errorlevel%
:usage
echo Usage: THE-LION-START.bat [--paper ^| --install-autostart ^| --uninstall]
echo Default: regular live + nonregular SELL ONLY. No off-hours buys.
echo Optional: --fractional-market, --regular-only, --overnight-sell-only, or --install-autostart --overnight-sell-only
exit /b 2
:fail
echo Lion launcher could not start. Review Node.js, npm, dependencies and the messages above.
pause
exit /b 1

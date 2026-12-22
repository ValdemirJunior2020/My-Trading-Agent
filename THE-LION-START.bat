@echo off
setlocal EnableDelayedExpansion
cd /d "%~dp0"
title THE LION
set "LION_MODE="
set "LION_START=--manual"
set "LION_SELL_MODE="
set "LION_FRACTIONAL_MODE="
set "LION_MEMORY_MODE="
set "LION_INSTALL="
set "LION_PAPER="
if not "%~1"=="" goto parse
echo.
echo THE LION - select operating mode
echo S - Supervised and paper trading - real orders OFF
echo L - Full live - real orders ENABLED, fractional market, overnight SELL ONLY
echo 30-day price memory ON in live mode.
choice /C SL /N /T 15 /D S /M "Choose S or L (default S): "
if errorlevel 255 goto fail
if errorlevel 2 goto full_live
if errorlevel 1 goto parsed
goto fail
:full_live
set "LION_MODE=--live-auto"
set "LION_SELL_MODE=--overnight-sell-only"
set "LION_FRACTIONAL_MODE=--fractional-market"
set "LION_MEMORY_MODE=--price-memory-30d"
goto parsed
:parse
if "%~1"=="" goto parsed
if /i "%~1"=="--uninstall" goto uninstall
if /i "%~1"=="--startup" (set "LION_START=--startup"& shift& goto parse)
if /i "%~1"=="--paper" (set "LION_PAPER=1"& shift& goto parse)
if /i "%~1"=="--live-auto" (set "LION_MODE=--live-auto"& shift& goto parse)
if /i "%~1"=="--install-autostart" (set "LION_INSTALL=1"& shift& goto parse)
if /i "%~1"=="--overnight-sell-only" (set "LION_SELL_MODE=--overnight-sell-only"& shift& goto parse)
if /i "%~1"=="--fractional-market" (set "LION_FRACTIONAL_MODE=--fractional-market"& shift& goto parse)
if /i "%~1"=="--price-memory-30d" (set "LION_MEMORY_MODE=--price-memory-30d"& shift& goto parse)
if /i "%~1"=="--regular-only" (set "LION_SELL_MODE="& shift& goto parse)
if /i "%~1"=="--live-24h" (echo Legacy 24-hour argument ignored.& shift& goto parse)
goto usage
:parsed
if defined LION_PAPER if defined LION_MODE goto usage
if not defined LION_MODE if defined LION_SELL_MODE goto usage
if not defined LION_MODE if defined LION_FRACTIONAL_MODE goto usage
if not defined LION_MODE if defined LION_MEMORY_MODE goto usage
if defined LION_INSTALL (
 if not defined LION_MODE goto usage
 echo WARNING: REAL ORDERS ENABLED at Windows sign-in if all safety gates pass.
 set "LION_TASK_ARGS=-LiveAuto"
 if defined LION_SELL_MODE set "LION_TASK_ARGS=!LION_TASK_ARGS! -OvernightSellOnly"
 if defined LION_FRACTIONAL_MODE set "LION_TASK_ARGS=!LION_TASK_ARGS! -FractionalMarket"
 if defined LION_MEMORY_MODE set "LION_TASK_ARGS=!LION_TASK_ARGS! -PriceMemory30d"
 powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0THE-LION-AUTO-START.ps1" !LION_TASK_ARGS!
 exit /b !errorlevel!
)
where node >nul 2>&1
if errorlevel 1 goto fail
where npm >nul 2>&1
if errorlevel 1 goto fail
if not exist "node_modules\@modelcontextprotocol\sdk\package.json" (
 call npm install
 if errorlevel 1 goto fail
)
if not exist "lion-watchdog.mjs" goto fail
if defined LION_MODE (
 echo REAL ORDERS ENABLED - live safety checks apply.
 if defined LION_SELL_MODE echo Outside regular hours SELL ONLY.
 if defined LION_FRACTIONAL_MODE echo Regular-hours fractional market execution requested. Market fills may slip.
 echo 30-day price memory ON.
) else (
 echo SUPERVISED mode. Real orders disabled.
)
node lion-watchdog.mjs %LION_START% %LION_MODE% --continuous-research %LION_SELL_MODE% %LION_FRACTIONAL_MODE% %LION_MEMORY_MODE%
exit /b %errorlevel%
:uninstall
powershell -NoProfile -Command "$t=Get-ScheduledTask -TaskName 'THE-LION-AutoStart' -ErrorAction SilentlyContinue; if($t){Unregister-ScheduledTask -TaskName 'THE-LION-AutoStart' -Confirm:$false -ErrorAction Stop}; Remove-ItemProperty -Path 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Run' -Name NexusTradingLion -ErrorAction SilentlyContinue"
exit /b %errorlevel%
:usage
echo Usage: THE-LION-START.bat [--paper or --live-auto [--overnight-sell-only] [--fractional-market] [--price-memory-30d]]
echo Install auto-start: --install-autostart --live-auto [optional live flags]
echo Double-click: choose supervised or full live. Supervised is the timeout default.
exit /b 2
:fail
echo Lion launcher could not start. Review Node.js, npm and dependencies.
exit /b 1

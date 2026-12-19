@echo off
setlocal
cd /d "%~dp0"
title THE LION - LIVE AUTO - REAL MONEY
where node >nul 2>&1
if errorlevel 1 goto fail
if not exist "node_modules\@modelcontextprotocol\sdk\package.json" (
 call npm install
 if errorlevel 1 goto fail
)
if /i "%~1"=="--install-autostart" (
 powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0THE-LION-AUTO-START.ps1" -LiveAuto
 if errorlevel 1 goto fail
)
echo LIVE_AUTO requested. Real orders may be submitted during eligible market hours.
node lion-watchdog.mjs --manual --live-auto
exit /b %errorlevel%
:fail
echo LIVE_AUTO launcher failed. No new watchdog started.
pause
exit /b 1

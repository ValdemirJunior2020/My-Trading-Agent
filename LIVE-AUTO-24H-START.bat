@echo off
setlocal
cd /d "%~dp0"
if /i "%~1"=="--install-autostart" (
 powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0THE-LION-AUTO-START.ps1" -LiveAuto -Live24h
 if errorlevel 1 exit /b 1
 exit /b 0
)
echo LIVE_AUTO 24-hour weekday mode requested. Whole shares only outside regular hours. Real orders may be submitted.
node lion-watchdog.mjs --manual --live-auto --live-24h
exit /b %errorlevel%

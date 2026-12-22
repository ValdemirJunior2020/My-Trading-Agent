@echo off
setlocal
cd /d "%~dp0"
title THE LION - Market-hours watchdog
if /i "%~1"=="--uninstall" (
 reg delete "HKCU\Software\Microsoft\Windows\CurrentVersion\Run" /v NexusTradingLion /f
 exit /b
)
where node >nul 2>&1
if errorlevel 1 goto missing
where npm >nul 2>&1
if errorlevel 1 goto missing
if not exist "node_modules\@modelcontextprotocol\sdk\package.json" (
 call npm install
 if errorlevel 1 goto fail
)
if not exist "lion-watchdog.mjs" (
 echo Watchdog missing. Pull the latest Lion repository first.
 goto fail
)
if /i not "%~1"=="--startup" (
 schtasks /query /tn "THE-LION-AutoStart" >nul 2>&1
 if errorlevel 1 (
  reg add "HKCU\Software\Microsoft\Windows\CurrentVersion\Run" /v NexusTradingLion /t REG_SZ /d "\"%~f0\" --startup" /f >nul
  if errorlevel 1 goto fail
 )
)
if /i "%~1"=="--startup" (
 if /i "%~2"=="--live-auto" (
  if /i "%~3"=="--live-24h" (
   node lion-watchdog.mjs --startup --manual --live-auto --live-24h
  ) else (
   node lion-watchdog.mjs --startup --manual --live-auto
  )
 ) else (
  node lion-watchdog.mjs --startup
 )
) else (
 node lion-watchdog.mjs --manual
)
exit /b %errorlevel%
:missing
echo Node.js or npm is missing from PATH.
:fail
echo THE LION could not start. Review the messages above.
pause
exit /b 1

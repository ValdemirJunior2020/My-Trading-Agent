@echo off
setlocal
cd /d "%~dp0"
rem Does not start/stop/restart Lion and does not request credentials.
if not exist "dist\index.html" exit /b 0
if not exist ".env" copy /y ".env.example" ".env" >nul
where node >nul 2>&1 || exit /b 0
start "VWPO Paper Research" /min /belownormal node --env-file-if-exists=.env server.mjs
exit /b 0

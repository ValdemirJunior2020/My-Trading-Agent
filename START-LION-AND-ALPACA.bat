@echo off
setlocal
cd /d "%~dp0"
title THE LION + ALPACA RESEARCH
set "ALPACA_ROOT=%~dp0..\ALPACA-DAILY-TRADING\VWPO-Research-Lab"
echo ALPACA RESEARCH - simulated trading only.
if not exist "%ALPACA_ROOT%\START-VWPO.bat" goto missing_alpaca
if not exist "%ALPACA_ROOT%\.env" goto missing_alpaca
powershell -NoProfile -Command "if (Get-NetTCPConnection -LocalPort 8796 -State Listen -ErrorAction SilentlyContinue) { exit 0 }; exit 1"
if not errorlevel 1 goto alpaca_running
start "ALPACA RESEARCH" /min /belownormal /d "%ALPACA_ROOT%" "%ComSpec%" /d /c START-VWPO.bat
goto lion
:alpaca_running
echo Port 8796 already listening; leaving existing research process untouched.
goto lion
:missing_alpaca
echo ALPACA RESEARCH launcher or local configuration missing. Lion will start independently.
:lion
powershell -NoProfile -Command "if ((Get-NetTCPConnection -LocalPort 8790 -State Listen -ErrorAction SilentlyContinue) -or (Get-CimInstance Win32_Process -Filter 'Name=''node.exe''' -ErrorAction SilentlyContinue | Where-Object { $_.CommandLine -like '*lion-watchdog.mjs*' })) { exit 0 }; exit 1"
if not errorlevel 1 (echo Lion is already running or starting; no duplicate launched. & exit /b 0)
call "%~dp0THE-LION-START.bat"
exit /b %errorlevel%

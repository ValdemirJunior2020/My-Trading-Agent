@echo off
setlocal
cd /d "%~dp0"
title THE LION + ALPACA RESEARCH
rem Use the same installation path as UPDATE-ALPACA-RESEARCH.ps1.
rem An explicit ALPACA_ROOT override is optional; do not change Lion's launcher.
if not defined ALPACA_ROOT set "ALPACA_ROOT=%USERPROFILE%\Downloads\TRADING-TOOLS\ALPACA-DAILY-TRADING\VWPO-Research-Lab"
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
echo ALPACA RESEARCH launcher or local configuration missing at:
echo "%ALPACA_ROOT%"
echo Lion will start independently.
:lion
if not exist "%~dp0THE-LION-START.bat" (
 echo Lion launcher not found.
 exit /b 1
)
powershell -NoProfile -Command "if ((Get-NetTCPConnection -LocalPort 8790 -State Listen -ErrorAction SilentlyContinue) -or (Get-CimInstance Win32_Process -Filter 'Name=''node.exe''' -ErrorAction SilentlyContinue | Where-Object { $_.CommandLine -like '*lion-watchdog.mjs*' })) { exit 0 }; exit 1"
if not errorlevel 1 (echo Lion is already running or starting; no duplicate launched. & exit /b 0)
call "%~dp0THE-LION-START.bat" %*
exit /b %errorlevel%

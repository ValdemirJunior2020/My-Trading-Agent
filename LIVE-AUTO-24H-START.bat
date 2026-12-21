@echo off
setlocal
cd /d "%~dp0"
echo LIVE_AUTO 24-hour weekday mode requested. Whole shares only outside regular hours. Real orders may be submitted.
node lion-watchdog.mjs --manual --live-auto --live-24h
exit /b %errorlevel%

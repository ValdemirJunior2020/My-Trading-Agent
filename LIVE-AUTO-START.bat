@echo off
setlocal
echo REAL ORDERS ENABLED - explicit live launcher; safety gates apply.
call "%~dp0THE-LION-START.bat" --live-auto %*
exit /b %errorlevel%

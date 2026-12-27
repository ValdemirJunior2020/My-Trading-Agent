@echo off
setlocal
cd /d "%~dp0"
title VWPO Research Lab - SIMULATED ONLY
where node >nul 2>&1 || (echo Node 22+ is required. & exit /b 1)
if not exist "dist\index.html" (
  where npm >nul 2>&1 || (echo npm is required for first build. & exit /b 1)
  call npm ci --no-audit --no-fund
  if errorlevel 1 exit /b 1
  call npm run build
  if errorlevel 1 exit /b 1
)
if not exist ".env" copy /y ".env.example" ".env" >nul
start "VWPO Research server" /min /belownormal node --env-file-if-exists=.env server.mjs
powershell -NoProfile -Command "$port=8796; if(Test-Path '.env'){ $m=Get-Content '.env'|Where-Object {$_ -match '^VWPO_PORT=\d+$'}|Select-Object -Last 1; if($m){$port=[int]($m.Split('=')[1])}}; for($i=0;$i -lt 30;$i++){try{$r=Invoke-RestMethod ('http://127.0.0.1:'+ $port +'/api/health') -TimeoutSec 1; if($r.service -eq 'vwpo-research-lab'){Start-Process ('http://127.0.0.1:'+ $port +'/');exit 0}}catch{};Start-Sleep -Seconds 1};Write-Error 'Research server not ready; Lion was not modified';exit 1"
exit /b %errorlevel%

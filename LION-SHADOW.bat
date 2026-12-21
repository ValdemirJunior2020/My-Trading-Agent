@echo off
setlocal
cd /d "%~dp0"
if not defined LION_SEC_USER_AGENT if not defined SEC_USER_AGENT (
  echo SEC downloads require a contact sent to SEC.gov only. Leave blank to skip SEC.
  set /p "LION_SEC_USER_AGENT=Name and email, e.g. Jane Doe jane@example.com: "
)
node shadow-watchdog.mjs
pause

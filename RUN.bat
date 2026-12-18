@echo off
title TruthCheck - Backend Server
cd /d "%~dp0"
where node >nul 2>nul
if errorlevel 1 (
  echo.
  echo  Node.js is NOT installed on this computer.
  echo  Opening nodejs.org - download the LTS version, install it,
  echo  then double-click RUN.bat again.
  echo.
  echo  No install possible? Double-click truthcheck-offline.html instead -
  echo  it runs the demo in the browser with no Node.js needed.
  echo.
  start https://nodejs.org
  pause
  exit /b
)
echo Starting TruthCheck backend...
echo Browser will open at http://localhost:3000
echo Keep this window open. Press Ctrl+C to stop.
echo.
start "" http://localhost:3000
node server.js
echo.
echo Server stopped. If you saw EADDRINUSE, port 3000 is already in use -
echo close the other server window and run RUN.bat again.
pause

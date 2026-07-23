@echo off
REM Double-click this file to start Reel without typing any commands.
REM It starts the server and opens your browser to it automatically.
cd /d "%~dp0"
start "" cmd /c "timeout /t 2 >nul && start http://localhost:4300"
node server.js
pause

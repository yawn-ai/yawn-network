@echo off
setlocal
cd /d "%~dp0"
echo Open http://127.0.0.1:3219/ after the server starts.
node local.mjs
if errorlevel 1 pause

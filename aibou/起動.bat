@echo off
chcp 65001 >nul
cd /d "%~dp0"
where node >nul 2>nul
if errorlevel 1 (
  echo Node.js が見つかりません。https://nodejs.org/ から入れてください。
  pause
  exit /b 1
)
start "" http://127.0.0.1:8765/
node src\main.mjs
pause

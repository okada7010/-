@echo off
chcp 65001 >nul
cd /d "%~dp0"
where node >nul 2>nul
if errorlevel 1 (
  echo Node.js が見つかりません。https://nodejs.org/ から入れてください。
  pause
  exit /b 1
)
set NOVA_OPEN=1
node src\main.mjs
pause

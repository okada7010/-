@echo off
rem NOVA updater. Keep this file ASCII-only.
rem The whole script is one block, so cmd reads it at once. It is safe even if this file is replaced.
(
  cd /d "%~dp0"
  where node >nul 2>nul
  if errorlevel 1 (
    echo Node.js not found. Please install it from https://nodejs.org/ and try again.
    pause
    exit /b 1
  )
  chcp 65001 >nul
  node src\update.mjs %1
  if errorlevel 3 (
    pause
    exit /b 1
  )
  if errorlevel 2 (
    start "NOVA" "%~dp0NOVA.bat"
    exit /b 0
  )
  if errorlevel 1 (
    pause
    exit /b 1
  )
  start "NOVA" "%~dp0NOVA.bat"
  timeout /t 8
  exit /b 0
)

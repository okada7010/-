@echo off
rem NOVA launcher. Keep this file ASCII-only: Japanese here breaks on some Windows settings.
rem The whole script is one block, so cmd reads it at once. It is safe even if UPDATE.bat replaces this file.
(
  cd /d "%~dp0"
  where node >nul 2>nul
  if errorlevel 1 (
    echo Node.js not found. Please install it from https://nodejs.org/ and try again.
    echo [Node.js ga mitsukarimasen. https://nodejs.org/ kara install shite kudasai.]
    pause
    exit /b 1
  )
  chcp 65001 >nul
  set NOVA_OPEN=1
  node src\main.mjs
  rem 10 = NOVA closed itself to update (UPDATE.bat opens a new NOVA). 11 = another NOVA took over.
  if errorlevel 10 exit /b 0
  pause
  exit /b 0
)

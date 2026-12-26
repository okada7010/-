@echo off
chcp 65001 >nul
cd /d %~dp0
echo === iPhone 連携の確認（1回だけ書き出して、結果を表示します） ===
set "PY=python"
where py >nul 2>nul && set "PY=py -3"
%PY% "%~dp0iphone_sync.py" --once
pause

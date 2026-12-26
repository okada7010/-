@echo off
chcp 65001 >nul
rem iPhone 連携を常駐起動（画面は出ません。終了は iphone_sync_stop.bat）
cd /d %USERPROFILE%
where pyw >nul 2>nul && (start "" pyw -3 "%~dp0iphone_sync.py" & exit /b)
where pythonw >nul 2>nul && (start "" pythonw "%~dp0iphone_sync.py" & exit /b)
echo Python が見つかりません。python.org からインストールしてください。
pause

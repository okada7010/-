@echo off
chcp 65001 >nul
powershell -NoProfile -Command "Remove-Item -ErrorAction SilentlyContinue ([Environment]::GetFolderPath('Startup')+'\AIUsageIphoneSync.lnk')"
echo スタートアップから解除しました。
pause

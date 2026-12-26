@echo off
chcp 65001 >nul
rem Windows 起動時に iPhone 連携を自動起動（スタートアップにショートカットを作成）
powershell -NoProfile -Command "$s=(New-Object -ComObject WScript.Shell).CreateShortcut([Environment]::GetFolderPath('Startup')+'\AIUsageIphoneSync.lnk');$s.TargetPath='%~dp0iphone_sync_start.bat';$s.WorkingDirectory='%~dp0';$s.WindowStyle=7;$s.Save()"
echo スタートアップに登録しました。
pause

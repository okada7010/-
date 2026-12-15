@echo off
rem NOVA: install Whisper (faster-whisper) for local speech recognition
cd /d "%~dp0"
echo Installing faster-whisper and sherpa-onnx (voice check). This may take a few minutes...
py -m pip install --user --upgrade faster-whisper sherpa-onnx
if errorlevel 1 python -m pip install --user --upgrade faster-whisper sherpa-onnx
if errorlevel 1 (
  echo.
  echo FAILED. Check that Python is installed, then run this file again.
) else (
  echo.
  echo DONE. Start NOVA.bat. The first start downloads the Whisper model, about 1.6 GB.
)
pause

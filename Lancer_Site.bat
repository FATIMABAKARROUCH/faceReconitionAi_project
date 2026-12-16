@echo off
title FaceAttend AI - Serveur Local
cd /d "%~dp0"

set "PY_EXE=C:\Users\hp\Downloads\python.exe"
if not exist "%PY_EXE%" (
    set "PY_EXE=python"
)

echo Demarrage de FaceAttend AI sur http://127.0.0.1:8000 ...
start "" cmd /c "timeout /t 2 /nobreak >nul && start http://127.0.0.1:8000"
"%PY_EXE%" start_web.py
pause

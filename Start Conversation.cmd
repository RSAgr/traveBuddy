@echo off
setlocal
cd /d "%~dp0"
set "PYTHONUTF8=1"
set "PYTHONDONTWRITEBYTECODE=1"
set "PYEXE=python"
if exist "backend\venv\Scripts\python.exe" set "PYEXE=%CD%\backend\venv\Scripts\python.exe"
echo Starting the local TraveBuddy conversation preview. Keep this window open while testing.
"%PYEXE%" local_conversation.py --open
if errorlevel 1 pause

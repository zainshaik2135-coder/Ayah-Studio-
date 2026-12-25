@echo off
title Nano helper
cd /d "%~dp0"
set "HOME_DIR=%LOCALAPPDATA%\AyahStudio\nano-helper"
if not exist "%HOME_DIR%\venv\Scripts\python.exe" (
  echo First start: getting ready. This takes a minute.
  py -3 -m venv "%HOME_DIR%\venv" 2>nul || python -m venv "%HOME_DIR%\venv" || goto bad
  "%HOME_DIR%\venv\Scripts\python.exe" -m pip install -q -r requirements.txt || goto bad
)
"%HOME_DIR%\venv\Scripts\python.exe" -B helper.py %*
:bad
pause

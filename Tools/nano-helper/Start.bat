@echo off
title Nano helper
cd /d "%~dp0"
set "HOME_DIR=%LOCALAPPDATA%\AyahStudio\nano-helper"
if not exist "%HOME_DIR%\ready-3" (
  echo First start: getting ready. This takes a minute.
  py -3.12 -m venv --clear "%HOME_DIR%\venv" 2>nul || py -3 -m venv --clear "%HOME_DIR%\venv" 2>nul || python -m venv --clear "%HOME_DIR%\venv" || goto bad
  "%HOME_DIR%\venv\Scripts\python.exe" -m pip install -q -r requirements.txt || goto bad
  echo ok> "%HOME_DIR%\ready-3"
)
"%HOME_DIR%\venv\Scripts\python.exe" -B helper.py %*
:bad
pause
